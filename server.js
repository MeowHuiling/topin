const crypto = require("node:crypto");
const http = require("node:http");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = process.env.TOPIN_PUBLIC_DIR || path.join(__dirname, "public");
const rooms = new Map();
const joinAttempts = new Map();
const requestLimits = new Map();
const rateLimitViolations = new Map();
const blockedClients = new Map();
const JOIN_ATTEMPT_LIMIT = 10;
const JOIN_ATTEMPT_WINDOW_MS = 60_000;
const MAX_ACTIVE_ROOMS = 100;
const MAX_ROOM_QUEUE_BYTES = 256 * 1024;
const MAX_REQUEST_BODY_BYTES = 16_384;
const RATE_LIMIT_BLOCK_THRESHOLD = 3;
const CLIENT_BLOCK_DURATION_MS = 5 * 60_000;
const MAX_TRACKED_CLIENTS = 10_000;
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bodyBytes = 0;
    let tooLarge = false;
    request.on("data", (chunk) => {
      if (tooLarge) return;
      bodyBytes += chunk.length;
      if (bodyBytes > MAX_REQUEST_BODY_BYTES) {
        tooLarge = true;
        reject(new Error("Request body too large"));
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (tooLarge) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    request.on("error", reject);
  });
}

function validRoom(room) {
  return typeof room === "string" && /^\d{6}$/.test(room);
}

function createSessionToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function hasSessionToken(request, room, role) {
  const expected = room?.tokens.get(role);
  const authorization = request.headers.authorization;
  if (!expected || typeof authorization !== "string" || !authorization.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(authorization.slice(7));
  const expectedBuffer = Buffer.from(expected);
  return supplied.length === expectedBuffer.length
    && crypto.timingSafeEqual(supplied, expectedBuffer);
}

function getClientAddress(request) {
  const address = request.socket.remoteAddress || "unknown";
  const cloudflareAddress = request.headers["cf-connecting-ip"];
  const isLoopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address);
  if (isLoopback && typeof cloudflareAddress === "string" && net.isIP(cloudflareAddress.trim())) {
    return cloudflareAddress.trim().toLowerCase();
  }
  return address;
}

function isClientBlocked(address) {
  const blockedUntil = blockedClients.get(address);
  if (!blockedUntil) return false;
  if (blockedUntil <= Date.now()) {
    blockedClients.delete(address);
    return false;
  }
  return true;
}

function recordRateLimitViolation(address) {
  const now = Date.now();
  const entry = rateLimitViolations.get(address);
  if (!entry || now - entry.startedAt >= JOIN_ATTEMPT_WINDOW_MS) {
    rateLimitViolations.set(address, { startedAt: now, count: 1 });
    return;
  }
  entry.count += 1;
  if (entry.count >= RATE_LIMIT_BLOCK_THRESHOLD) {
    blockedClients.set(address, now + CLIENT_BLOCK_DURATION_MS);
    rateLimitViolations.delete(address);
    console.warn("Temporarily blocked a client after repeated API rate-limit violations.");
  }
}

function rateLimitAllowed(address, route, limit, windowMs = JOIN_ATTEMPT_WINDOW_MS) {
  const key = `${address}:${route}`;
  const now = Date.now();
  const entry = requestLimits.get(key);
  if (!entry || now - entry.startedAt >= windowMs) {
    requestLimits.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (entry.count >= limit) {
    recordRateLimitViolation(address);
    return false;
  }
  entry.count += 1;
  return true;
}

function currentPublicVersion() {
  const versionFile = process.env.TOPIN_PUBLIC_VERSION_FILE;
  if (!versionFile || !fs.existsSync(versionFile)) return "unknown";
  const version = fs.readFileSync(versionFile, "utf8").trim();
  return /^[a-f0-9]{40}$/.test(version) ? version : "unknown";
}

function currentPublicUpdateProgress() {
  const statusFile = process.env.TOPIN_PUBLIC_UPDATE_STATUS_FILE;
  if (!statusFile || !fs.existsSync(statusFile)) return null;
  try {
    const { percent } = JSON.parse(fs.readFileSync(statusFile, "utf8"));
    return Number.isFinite(percent) && percent >= 0 && percent <= 100 ? percent : null;
  } catch {
    return null;
  }
}

function cleanRoom(roomCode) {
  const room = rooms.get(roomCode);
  if (room && !room.host && !room.viewer && room.pollers.size === 0) {
    rooms.delete(roomCode);
  }
}

function joinAttemptAllowed(address) {
  const now = Date.now();
  const attempt = joinAttempts.get(address);
  if (!attempt || now - attempt.startedAt >= JOIN_ATTEMPT_WINDOW_MS) {
    return true;
  }
  return attempt.count < JOIN_ATTEMPT_LIMIT;
}

function recordFailedJoin(address) {
  const now = Date.now();
  const attempt = joinAttempts.get(address);
  if (!attempt || now - attempt.startedAt >= JOIN_ATTEMPT_WINDOW_MS) {
    joinAttempts.set(address, { startedAt: now, count: 1 });
    return;
  }
  attempt.count += 1;
}

function deliver(room, recipient, message) {
  const poller = room.pollers.get(recipient);
  if (poller) {
    clearTimeout(poller.timeout);
    room.pollers.delete(recipient);
    sendJson(poller.response, 200, { messages: [message] });
  } else {
    const serializedSize = Buffer.byteLength(JSON.stringify(message));
    const queuedBytes = room.queuedBytes.get(recipient);
    if (queuedBytes + serializedSize > MAX_ROOM_QUEUE_BYTES) return false;
    room.queues.get(recipient).push(message);
    room.queuedBytes.set(recipient, queuedBytes + serializedSize);
  }
  return true;
}

function leave(roomCode, role) {
  const room = rooms.get(roomCode);
  if (!room || !room[role]) return;

  room[role] = false;
  room.tokens.delete(role);
  const otherRole = role === "host" ? "viewer" : "host";
  if (room[otherRole]) deliver(room, otherRole, { type: "peer-left" });
  const poller = room.pollers.get(role);
  if (poller) {
    clearTimeout(poller.timeout);
    poller.response.end();
    room.pollers.delete(role);
  }
  room.queues.get(role).length = 0;
  room.queuedBytes.set(role, 0);
  cleanRoom(roomCode);
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  const clientAddress = getClientAddress(request);
  if (
    ["/api/join", "/api/signal", "/api/poll"].includes(url.pathname)
    && isClientBlocked(clientAddress)
  ) {
    return sendJson(response, 429, { error: "请求过于频繁，连接已暂时限制，请稍后重试" });
  }

  if (request.method === "GET" && url.pathname === "/api/version") {
    return sendJson(response, 200, {
      webVersion: currentPublicVersion(),
      appVersion: process.env.TOPIN_APP_VERSION || "web",
      updateProgress: currentPublicUpdateProgress(),
    });
  }

  if (request.method === "GET" && url.pathname === "/api/poll") {
    if (!rateLimitAllowed(clientAddress, "poll", 120)) {
      return sendJson(response, 429, { error: "请求过于频繁，请稍后重试" });
    }
    const roomCode = url.searchParams.get("room");
    const role = url.searchParams.get("role");
    const room = rooms.get(roomCode);
    if (!validRoom(roomCode) || !["host", "viewer"].includes(role) || !room?.[role]) {
      return sendJson(response, 404, { error: "房间或连接已失效" });
    }
    if (!hasSessionToken(request, room, role)) {
      return sendJson(response, 403, { error: "连接凭证无效，请重新连接" });
    }

    const queue = room.queues.get(role);
    if (queue.length) {
      const messages = queue.splice(0);
      room.queuedBytes.set(
        role,
        Math.max(0, room.queuedBytes.get(role) - messages.reduce(
          (total, message) => total + Buffer.byteLength(JSON.stringify(message)),
          0,
        )),
      );
      return sendJson(response, 200, { messages });
    }

    const existingPoller = room.pollers.get(role);
    if (existingPoller) {
      clearTimeout(existingPoller.timeout);
      sendJson(existingPoller.response, 200, { messages: [] });
    }
    const poller = { response, timeout: null };
    poller.timeout = setTimeout(() => {
      if (room.pollers.get(role) !== poller) return;
      room.pollers.delete(role);
      sendJson(response, 200, { messages: [] });
    }, 25_000);
    room.pollers.set(role, poller);
    response.on("close", () => {
      clearTimeout(poller.timeout);
      if (room.pollers.get(role) === poller) room.pollers.delete(role);
    });
    return;
  }

  if (request.method === "POST" && url.pathname.startsWith("/api/")) {
    try {
      const body = await readJson(request);
      const { room: roomCode, role } = body;
      if (!validRoom(roomCode) || !["host", "viewer"].includes(role)) {
        return sendJson(response, 400, { error: "房间码或角色无效" });
      }

      if (url.pathname === "/api/join") {
        if (role === "host") {
          if (!rateLimitAllowed(clientAddress, "create-room", 20)) {
            return sendJson(response, 429, { error: "创建房间过于频繁，请稍后重试" });
          }
          if (rooms.has(roomCode)) return sendJson(response, 409, { error: "房间码已被使用，请换一个" });
          if (rooms.size >= MAX_ACTIVE_ROOMS) {
            return sendJson(response, 503, { error: "当前连接数过多，请稍后重试" });
          }
          const room = {
            host: true,
            viewer: false,
            tokens: new Map([["host", createSessionToken()]]),
            createdAt: Date.now(),
            pollers: new Map(),
            queues: new Map([["host", []], ["viewer", []]]),
            queuedBytes: new Map([["host", 0], ["viewer", 0]]),
          };
          rooms.set(roomCode, room);
          return sendJson(response, 201, {
            ok: true,
            peerConnected: false,
            token: room.tokens.get("host"),
          });
        }

        if (!joinAttemptAllowed(clientAddress)) {
          recordRateLimitViolation(clientAddress);
          return sendJson(response, 429, { error: "尝试次数过多，请稍后再试" });
        }
        const room = rooms.get(roomCode);
        if (!room?.host) {
          recordFailedJoin(clientAddress);
          return sendJson(response, 404, { error: "找不到房间，请确认分享端已开启" });
        }
        if (room.viewer) {
          recordFailedJoin(clientAddress);
          return sendJson(response, 409, { error: "当前房间已连接接收设备" });
        }
        const token = createSessionToken();
        room.viewer = true;
        if (!deliver(room, "host", { type: "peer-joined" })) {
          room.viewer = false;
          recordFailedJoin(clientAddress);
          return sendJson(response, 429, { error: "房间信令队列已满，请稍后重试" });
        }
        room.tokens.set("viewer", token);
        return sendJson(response, 200, { ok: true, peerConnected: true, token });
      }

      if (url.pathname === "/api/signal") {
        if (!rateLimitAllowed(clientAddress, "signal", 120)) {
          return sendJson(response, 429, { error: "信令请求过于频繁，请稍后重试" });
        }
        const room = rooms.get(roomCode);
        const recipient = role === "host" ? "viewer" : "host";
        const { type, payload } = body;
        if (!room?.[role]) return sendJson(response, 409, { error: "接收设备尚未连接" });
        if (!hasSessionToken(request, room, role)) {
          return sendJson(response, 403, { error: "连接凭证无效，请重新连接" });
        }
        if (!room[recipient]) return sendJson(response, 409, { error: "接收设备尚未连接" });
        if (!["offer", "answer", "candidate", "resolution"].includes(type)) {
          return sendJson(response, 400, { error: "不支持的信令类型" });
        }
        if (type === "resolution") {
          const { width, height, frameRate } = payload || {};
          if (role !== "host" || !Number.isInteger(width) || !Number.isInteger(height)
            || width < 1 || height < 1 || width > 16_384 || height > 16_384
            || (frameRate !== undefined && (!Number.isFinite(frameRate) || frameRate <= 0 || frameRate > 1_000))) {
            return sendJson(response, 400, { error: "分享设备分辨率无效" });
          }
        }
        if (!deliver(room, recipient, { type, payload })) {
          recordRateLimitViolation(clientAddress);
          return sendJson(response, 429, { error: "房间信令队列已满，请稍后重试" });
        }
        return sendJson(response, 202, { ok: true });
      }

      if (url.pathname === "/api/leave") {
        const room = rooms.get(roomCode);
        if (!room?.[role] || !hasSessionToken(request, room, role)) {
          return sendJson(response, 403, { error: "连接凭证无效，请重新连接" });
        }
        leave(roomCode, role);
        return sendJson(response, 200, { ok: true });
      }
      return sendJson(response, 404, { error: "接口不存在" });
    } catch (error) {
      return sendJson(response, error.message === "Request body too large" ? 413 : 400, { error: error.message });
    }
  }

  if (request.method !== "GET") return sendJson(response, 405, { error: "方法不支持" });

  const requestedPath = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const filePath = path.resolve(PUBLIC_DIR, requestedPath);
  if (!filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) return sendJson(response, 404, { error: "页面不存在" });

  fs.readFile(filePath, (error, content) => {
    if (error) return sendJson(response, 404, { error: "页面不存在" });
    response.writeHead(200, {
      "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    if (path.basename(filePath) === "index.html") {
      response.end(content.toString("utf8").replaceAll("__TOPIN_WEB_VERSION__", currentPublicVersion()));
      return;
    }
    response.end(content);
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Topin is running at http://localhost:${PORT}`);
});

setInterval(() => {
  const now = Date.now();
  for (const [address, attempt] of joinAttempts) {
    if (now - attempt.startedAt >= JOIN_ATTEMPT_WINDOW_MS) joinAttempts.delete(address);
  }
  for (const [key, limit] of requestLimits) {
    if (now - limit.startedAt >= JOIN_ATTEMPT_WINDOW_MS) requestLimits.delete(key);
  }
  for (const [address, event] of rateLimitViolations) {
    if (now - event.startedAt >= JOIN_ATTEMPT_WINDOW_MS) rateLimitViolations.delete(address);
  }
  for (const [address, blockedUntil] of blockedClients) {
    if (blockedUntil <= now) blockedClients.delete(address);
  }
  for (const collection of [joinAttempts, requestLimits, rateLimitViolations, blockedClients]) {
    while (collection.size > MAX_TRACKED_CLIENTS) {
      collection.delete(collection.keys().next().value);
    }
  }
}, JOIN_ATTEMPT_WINDOW_MS).unref();

setInterval(() => {
  for (const [roomCode, room] of rooms) {
    if (room.host && !room.viewer && Date.now() - room.createdAt > 6 * 60 * 60 * 1000) {
      leave(roomCode, "host");
    }
  }
}, 60 * 60 * 1000).unref();
