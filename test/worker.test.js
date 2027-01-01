const assert = require("node:assert/strict");
const test = require("node:test");

function createState() {
  const values = new Map();
  return {
    storage: {
      get: async (key) => values.has(key) ? structuredClone(values.get(key)) : undefined,
      put: async (key, value) => values.set(key, structuredClone(value)),
      delete: async (key) => values.delete(key),
      setAlarm: async () => {},
      deleteAlarm: async () => {},
    },
    blockConcurrencyWhile: async (callback) => callback(),
  };
}

function namespace(instance) {
  return {
    idFromName: (name) => name,
    get: () => ({
      fetch: (input, init) => instance.fetch(input instanceof Request ? input : new Request(input, init)),
    }),
  };
}

function jsonPost(url, payload, token = "", client = "192.0.2.1") {
  return new Request(url, {
    method: "POST",
    headers: {
      "CF-Connecting-IP": client,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
}

test("the hosted Worker serves the page version and authenticates a complete room session", async () => {
  const { default: worker, Room, ClientLimiter } = await import("../worker.mjs");
  const room = new Room(createState());
  const limiter = new ClientLimiter(createState());
  const env = {
    TOPIN_WEB_VERSION: "a".repeat(40),
    ROOMS: namespace(room),
    LIMITERS: namespace(limiter),
    ASSETS: {
      fetch: async () => new Response('<meta name="topin-web-version" content="__TOPIN_WEB_VERSION__">'),
    },
  };

  const home = await worker.fetch(new Request("https://topin.test/"), env);
  assert.match(await home.text(), new RegExp(`content="${"a".repeat(40)}"`));
  const version = await worker.fetch(new Request("https://topin.test/api/version"), env);
  assert.deepEqual(await version.json(), {
    webVersion: "a".repeat(40),
    appVersion: "web",
    updateProgress: null,
  });

  const roomCode = "123456";
  const hostJoin = await worker.fetch(
    jsonPost("https://topin.test/api/join", { room: roomCode, role: "host" }),
    env,
  );
  assert.equal(hostJoin.status, 201);
  const hostToken = (await hostJoin.json()).token;
  const viewerJoin = await worker.fetch(
    jsonPost("https://topin.test/api/join", { room: roomCode, role: "viewer" }, "", "192.0.2.2"),
    env,
  );
  assert.equal(viewerJoin.status, 200);
  const viewerToken = (await viewerJoin.json()).token;
  assert.notEqual(viewerToken, hostToken);

  const hostPoll = await worker.fetch(
    new Request(`https://topin.test/api/poll?room=${roomCode}&role=host`, {
      headers: { "CF-Connecting-IP": "192.0.2.1", Authorization: `Bearer ${hostToken}` },
    }),
    env,
  );
  assert.deepEqual((await hostPoll.json()).messages, [{ type: "peer-joined" }]);

  const badLeave = await worker.fetch(
    jsonPost("https://topin.test/api/leave", { room: roomCode, role: "host" }, viewerToken),
    env,
  );
  assert.equal(badLeave.status, 403);

  const pendingViewerPoll = worker.fetch(
    new Request(`https://topin.test/api/poll?room=${roomCode}&role=viewer`, {
      headers: { "CF-Connecting-IP": "192.0.2.2", Authorization: `Bearer ${viewerToken}` },
    }),
    env,
  );
  const offer = { type: "offer", sdp: "test-offer" };
  const signal = await worker.fetch(jsonPost(
    "https://topin.test/api/signal",
    { room: roomCode, role: "host", type: "offer", payload: offer },
    hostToken,
  ), env);
  assert.equal(signal.status, 202);
  const received = await pendingViewerPoll;
  assert.deepEqual((await received.json()).messages, [{ type: "offer", payload: offer }]);

  const viewerLeave = await worker.fetch(
    jsonPost("https://topin.test/api/leave", { room: roomCode, role: "viewer" }, viewerToken),
    env,
  );
  assert.equal(viewerLeave.status, 200);
  const hostAfterLeave = await worker.fetch(
    new Request(`https://topin.test/api/poll?room=${roomCode}&role=host`, {
      headers: { "CF-Connecting-IP": "192.0.2.1", Authorization: `Bearer ${hostToken}` },
    }),
    env,
  );
  assert.deepEqual((await hostAfterLeave.json()).messages, [{ type: "peer-left" }]);
});

test("the hosted Worker rejects oversized requests and applies escalating client limits", async () => {
  const { default: worker, Room, ClientLimiter } = await import("../worker.mjs");
  const env = {
    ROOMS: namespace(new Room(createState())),
    LIMITERS: namespace(new ClientLimiter(createState())),
    ASSETS: { fetch: async () => new Response("not found", { status: 404 }) },
  };
  const oversized = await worker.fetch(jsonPost(
    "https://topin.test/api/join",
    { room: "123456", role: "host", extra: "x".repeat(17_000) },
  ), env);
  assert.equal(oversized.status, 413);

  const limiter = new ClientLimiter(createState());
  const makeCheck = () => limiter.fetch(new Request("https://limiter/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ route: "join", limit: 1, windowMs: 60_000 }),
  }));
  assert.equal((await makeCheck()).status, 200);
  assert.equal((await makeCheck()).status, 429);
  assert.equal((await makeCheck()).status, 429);
  assert.equal((await makeCheck()).status, 429);
});
