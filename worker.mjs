const MAX_REQUEST_BODY_BYTES = 16_384;
const MAX_ROOM_QUEUE_BYTES = 256 * 1024;
const MAX_ROOM_LIFETIME_MS = 6 * 60 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const CLIENT_BLOCK_DURATION_MS = 5 * 60_000;
const RATE_LIMIT_BLOCK_THRESHOLD = 3;
const JSON_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8",
};

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });
}

function validRoom(room) {
  return typeof room === "string" && room.length === 6 && /^\d{6}$/.test(room);
}

function validRole(role) {
  return role === "host" || role === "viewer";
}

function createToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

async function readJson(request) {
  const contentLength = Number(request.headers.get("content-length")) || 0;
  if (contentLength > MAX_REQUEST_BODY_BYTES) throw new Error("Request body too large");
  if (!request.body) return {};

  const reader = request.body.getReader();
  const chunks = [];
  let bodyBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bodyBytes += value.byteLength;
    if (bodyBytes > MAX_REQUEST_BODY_BYTES) {
      await reader.cancel();
      throw new Error("Request body too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(bodyBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes) || "{}");
  } catch {
    throw new Error("Invalid JSON");
  }
}

function messageSize(message) {
  return new TextEncoder().encode(JSON.stringify(message)).byteLength;
}

async function hashClientAddress(address) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function applyRateLimit(request, env, route, limit) {
  const address = request.headers.get("CF-Connecting-IP") || "unknown";
  const id = env.LIMITERS.idFromName(await hashClientAddress(address));
  return env.LIMITERS.get(id).fetch("https://limiter/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ route, limit, windowMs: RATE_LIMIT_WINDOW_MS }),
  });
}

async function serveAssets(request, env) {
  if (!env.ASSETS) return new Response("Static assets are not configured.", { status: 503 });
  const url = new URL(request.url);
  const response = await env.ASSETS.fetch(request);
  if (!response.ok || !["/", "/index.html"].includes(url.pathname)) return response;

  const version = typeof env.TOPIN_WEB_VERSION === "string" ? env.TOPIN_WEB_VERSION : "development";
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-cache");
  headers.delete("Content-Length");
  headers.delete("ETag");
  return new Response(
    (await response.text()).replaceAll("__TOPIN_WEB_VERSION__", version),
    { status: response.status, headers },
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/api/version") {
      return jsonResponse(200, {
        webVersion: env.TOPIN_WEB_VERSION || "unknown",
        appVersion: "web",
        updateProgress: null,
      });
    }

    if (request.method === "GET" && url.pathname === "/api/poll") {
      const room = url.searchParams.get("room");
      const role = url.searchParams.get("role");
      if (!validRoom(room) || !validRole(role)) {
        return jsonResponse(404, { error: "房间或连接已失效" });
      }
      const limited = await applyRateLimit(request, env, "poll", 120);
      if (limited.status !== 200) return limited;
      const id = env.ROOMS.idFromName(room);
      return env.ROOMS.get(id).fetch(request);
    }

    if (request.method === "POST" && url.pathname.startsWith("/api/")) {
      if (!["/api/join", "/api/signal", "/api/leave"].includes(url.pathname)) {
        return jsonResponse(404, { error: "接口不存在" });
      }
      let body;
      try {
        body = await readJson(request);
      } catch (error) {
        return jsonResponse(error.message === "Request body too large" ? 413 : 400, { error: error.message });
      }
      if (!validRoom(body.room) || !validRole(body.role)) {
        return jsonResponse(400, { error: "房间码或角色无效" });
      }
      if (url.pathname !== "/api/leave") {
        const route = url.pathname === "/api/signal"
          ? "signal"
          : body.role === "host" ? "create-room" : "join";
        const limit = route === "signal" ? 120 : route === "create-room" ? 20 : 10;
        const limited = await applyRateLimit(request, env, route, limit);
        if (limited.status !== 200) return limited;
      }

      const headers = new Headers(request.headers);
      headers.delete("Content-Length");
      const forwardedRequest = new Request(request.url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      const id = env.ROOMS.idFromName(body.room);
      return env.ROOMS.get(id).fetch(forwardedRequest);
    }

    if (url.pathname.startsWith("/api/")) {
      return jsonResponse(404, { error: "接口不存在" });
    }
    return serveAssets(request, env);
  },
};

export class Room {
  constructor(state) {
    this.state = state;
    this.pollers = new Map();
    this.lock = Promise.resolve();
    this.ready = state.blockConcurrencyWhile(async () => {
      this.room = await state.storage.get("room") || null;
    });
  }

  async withLock(callback) {
    const previous = this.lock;
    let unlock;
    this.lock = new Promise((resolve) => { unlock = resolve; });
    await previous;
    try {
      return await callback();
    } finally {
      unlock();
    }
  }

  async authenticate(request, role) {
    const expectedHash = this.room?.tokens[role];
    const authorization = request.headers.get("Authorization");
    if (!expectedHash || !authorization?.startsWith("Bearer ")) return false;
    const token = authorization.slice(7);
    if (!/^[a-f0-9]{64}$/.test(token)) return false;
    return constantTimeEqual(await hashToken(token), expectedHash);
  }

  async persistRoom() {
    if (this.room) await this.state.storage.put("room", this.room);
    else await this.state.storage.delete("room");
  }

  resolvePoller(role, response) {
    const poller = this.pollers.get(role);
    if (!poller) return;
    clearTimeout(poller.timeout);
    this.pollers.delete(role);
    poller.finish(response);
  }

  async deliver(room, recipient, message) {
    const poller = this.pollers.get(recipient);
    if (poller) {
      this.resolvePoller(recipient, jsonResponse(200, { messages: [message] }));
      return true;
    }
    const size = messageSize(message);
    if (room.queuedBytes[recipient] + size > MAX_ROOM_QUEUE_BYTES) return false;
    room.queues[recipient].push(message);
    room.queuedBytes[recipient] += size;
    return true;
  }

  async sendPeerLeft(room, role) {
    if (!room[role]) return;
    if (!await this.deliver(room, role, { type: "peer-left" })) {
      room.queues[role] = [];
      room.queuedBytes[role] = 0;
      await this.deliver(room, role, { type: "peer-left" });
    }
  }

  async poll(request, roomCode, role) {
    await this.ready;
    const result = await this.withLock(async () => {
      const room = this.room;
      if (!validRoom(roomCode) || !validRole(role) || !room?.[role]) {
        return { response: jsonResponse(404, { error: "房间或连接已失效" }) };
      }
      if (!await this.authenticate(request, role)) {
        return { response: jsonResponse(403, { error: "连接凭证无效，请重新连接" }) };
      }
      const queue = room.queues[role];
      if (queue.length) {
        const messages = queue.splice(0);
        room.queuedBytes[role] = Math.max(
          0,
          room.queuedBytes[role] - messages.reduce((total, message) => total + messageSize(message), 0),
        );
        await this.persistRoom();
        return { response: jsonResponse(200, { messages }) };
      }

      this.resolvePoller(role, jsonResponse(200, { messages: [] }));
      let finish;
      const promise = new Promise((resolve) => { finish = resolve; });
      const poller = { finish, timeout: null };
      poller.timeout = setTimeout(() => {
        if (this.pollers.get(role) === poller) {
          this.pollers.delete(role);
          poller.finish(jsonResponse(200, { messages: [] }));
        }
      }, 25_000);
      this.pollers.set(role, poller);
      const onAbort = () => {
        if (this.pollers.get(role) === poller) {
          this.resolvePoller(role, new Response(null, { status: 204 }));
        }
      };
      request.signal.addEventListener("abort", onAbort, { once: true });
      promise.finally(() => request.signal.removeEventListener("abort", onAbort));
      return { promise };
    });
    return result.response || result.promise;
  }

  async handleJoin(body) {
    return this.withLock(async () => {
      const roomCode = body.room;
      const role = body.role;
      if (!validRoom(roomCode) || !validRole(role)) {
        return jsonResponse(400, { error: "房间码或角色无效" });
      }
      if (role === "host") {
        if (this.room) return jsonResponse(409, { error: "房间码已被使用，请换一个" });
        const token = createToken();
        this.room = {
          host: true,
          viewer: false,
          tokens: { host: await hashToken(token), viewer: "" },
          createdAt: Date.now(),
          queues: { host: [], viewer: [] },
          queuedBytes: { host: 0, viewer: 0 },
        };
        await this.persistRoom();
        await this.state.storage.setAlarm(this.room.createdAt + MAX_ROOM_LIFETIME_MS);
        return jsonResponse(201, { ok: true, peerConnected: false, token });
      }

      if (!this.room?.host) return jsonResponse(404, { error: "找不到房间，请确认分享端已开启" });
      if (this.room.viewer) return jsonResponse(409, { error: "当前房间已连接接收设备" });
      const token = createToken();
      this.room.viewer = true;
      this.room.tokens.viewer = await hashToken(token);
      if (!await this.deliver(this.room, "host", { type: "peer-joined" })) {
        this.room.viewer = false;
        this.room.tokens.viewer = "";
        return jsonResponse(429, { error: "房间信令队列已满，请稍后重试" });
      }
      await this.persistRoom();
      return jsonResponse(200, { ok: true, peerConnected: true, token });
    });
  }

  async handleSignal(request, body) {
    return this.withLock(async () => {
      const room = this.room;
      const role = body.role;
      if (!room?.[role]) return jsonResponse(409, { error: "接收设备尚未连接" });
      if (!await this.authenticate(request, role)) {
        return jsonResponse(403, { error: "连接凭证无效，请重新连接" });
      }
      const recipient = role === "host" ? "viewer" : "host";
      if (!room[recipient]) return jsonResponse(409, { error: "接收设备尚未连接" });
      if (!["offer", "answer", "candidate", "resolution"].includes(body.type)) {
        return jsonResponse(400, { error: "不支持的信令类型" });
      }
      if (body.type === "resolution") {
        const { width, height, frameRate } = body.payload || {};
        if (role !== "host" || !Number.isInteger(width) || !Number.isInteger(height)
          || width < 1 || height < 1 || width > 16_384 || height > 16_384
          || (frameRate !== undefined && (!Number.isFinite(frameRate) || frameRate <= 0 || frameRate > 1_000))) {
          return jsonResponse(400, { error: "分享设备分辨率无效" });
        }
      }
      if (!await this.deliver(room, recipient, { type: body.type, payload: body.payload })) {
        return jsonResponse(429, { error: "房间信令队列已满，请稍后重试" });
      }
      await this.persistRoom();
      return jsonResponse(202, { ok: true });
    });
  }

  async handleLeave(request, body) {
    return this.withLock(async () => {
      const room = this.room;
      const role = body.role;
      if (!room?.[role] || !await this.authenticate(request, role)) {
        return jsonResponse(403, { error: "连接凭证无效，请重新连接" });
      }
      room[role] = false;
      room.tokens[role] = "";
      room.queues[role] = [];
      room.queuedBytes[role] = 0;
      this.resolvePoller(role, jsonResponse(200, { messages: [] }));
      const otherRole = role === "host" ? "viewer" : "host";
      await this.sendPeerLeft(room, otherRole);
      if (!room.host && !room.viewer) {
        this.room = null;
        await this.persistRoom();
        await this.state.storage.deleteAlarm();
      } else {
        await this.persistRoom();
      }
      return jsonResponse(200, { ok: true });
    });
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/api/poll") {
      return this.poll(request, url.searchParams.get("room"), url.searchParams.get("role"));
    }
    if (request.method !== "POST") return jsonResponse(405, { error: "方法不支持" });

    let body;
    try {
      body = await readJson(request);
    } catch (error) {
      return jsonResponse(error.message === "Request body too large" ? 413 : 400, { error: error.message });
    }
    if (!validRoom(body.room) || !validRole(body.role)) {
      return jsonResponse(400, { error: "房间码或角色无效" });
    }
    if (url.pathname === "/api/join") return this.handleJoin(body);
    if (url.pathname === "/api/signal") return this.handleSignal(request, body);
    if (url.pathname === "/api/leave") return this.handleLeave(request, body);
    return jsonResponse(404, { error: "接口不存在" });
  }

  async alarm() {
    await this.ready;
    await this.withLock(async () => {
      if (!this.room) return;
      const remaining = this.room.createdAt + MAX_ROOM_LIFETIME_MS - Date.now();
      if (remaining > 0) {
        await this.state.storage.setAlarm(Date.now() + remaining);
        return;
      }
      await this.sendPeerLeft(this.room, "host");
      await this.sendPeerLeft(this.room, "viewer");
      this.resolvePoller("host", jsonResponse(200, { messages: [] }));
      this.resolvePoller("viewer", jsonResponse(200, { messages: [] }));
      this.room = null;
      await this.persistRoom();
      await this.state.storage.deleteAlarm();
    });
  }
}

export class ClientLimiter {
  constructor(state) {
    this.state = state;
    this.lock = Promise.resolve();
    this.ready = state.blockConcurrencyWhile(async () => {
      this.entries = await state.storage.get("entries") || {};
      this.blockedUntil = await state.storage.get("blockedUntil") || 0;
      this.violations = await state.storage.get("violations") || { startedAt: 0, count: 0 };
    });
  }

  async withLock(callback) {
    const previous = this.lock;
    let unlock;
    this.lock = new Promise((resolve) => { unlock = resolve; });
    await previous;
    try {
      return await callback();
    } finally {
      unlock();
    }
  }

  async fetch(request) {
    await this.ready;
    let input;
    try {
      input = await request.json();
    } catch {
      return jsonResponse(400, { error: "限流请求无效" });
    }
    if (typeof input.route !== "string" || !Number.isInteger(input.limit)
      || input.limit < 1 || !Number.isInteger(input.windowMs) || input.windowMs < 1) {
      return jsonResponse(400, { error: "限流请求无效" });
    }

    return this.withLock(async () => {
      const now = Date.now();
      if (this.blockedUntil > now) {
        return jsonResponse(429, { error: "请求过于频繁，连接已暂时限制，请稍后重试" });
      }
      let entry = this.entries[input.route];
      if (!entry || now - entry.startedAt >= input.windowMs) {
        entry = { startedAt: now, count: 0 };
      }
      if (entry.count >= input.limit) {
        if (now - this.violations.startedAt >= RATE_LIMIT_WINDOW_MS) {
          this.violations = { startedAt: now, count: 1 };
        } else {
          this.violations.count += 1;
        }
        if (this.violations.count >= RATE_LIMIT_BLOCK_THRESHOLD) {
          this.blockedUntil = now + CLIENT_BLOCK_DURATION_MS;
          this.violations = { startedAt: now, count: 0 };
        }
        this.entries[input.route] = entry;
        await this.state.storage.put("entries", this.entries);
        await this.state.storage.put("blockedUntil", this.blockedUntil);
        await this.state.storage.put("violations", this.violations);
        return jsonResponse(429, { error: "请求过于频繁，请稍后重试" });
      }
      entry.count += 1;
      this.entries[input.route] = entry;
      await this.state.storage.put("entries", this.entries);
      return jsonResponse(200, { ok: true });
    });
  }
}
