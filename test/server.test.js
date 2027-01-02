const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

async function getAvailablePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForServer(url, child) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("Signaling server exited before starting.");
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED") throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Signaling server did not start in time.");
}

async function postJson(url, payload, headers = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload),
  });
  return { response, body: await response.json() };
}

test("the web signaling server relays a session between either client", async (t) => {
  const port = await getAvailablePort();
  const origin = `http://127.0.0.1:${port}`;
  const versionDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "topin-server-version-"));
  const version = "a".repeat(40);
  const versionFile = path.join(versionDirectory, "public-version");
  const updateStatusFile = path.join(versionDirectory, "update-status.json");
  fs.writeFileSync(versionFile, version);
  fs.writeFileSync(updateStatusFile, JSON.stringify({ percent: 40 }));
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      PORT: String(port),
      TOPIN_PUBLIC_VERSION_FILE: versionFile,
      TOPIN_PUBLIC_UPDATE_STATUS_FILE: updateStatusFile,
      TOPIN_APP_VERSION: "1.1.0",
    },
    stdio: "ignore",
  });
  t.after(() => {
    child.kill();
    fs.rmSync(versionDirectory, { recursive: true, force: true });
  });
  await waitForServer(origin, child);

  const versionResponse = await fetch(`${origin}/api/version`);
  assert.deepEqual(await versionResponse.json(), {
    webVersion: version,
    appVersion: "1.1.0",
    updateProgress: 40,
  });
  const pageResponse = await fetch(origin);
  assert.match(await pageResponse.text(), new RegExp(`<meta name="topin-web-version" content="${version}"`));

  const updatedVersion = "b".repeat(40);
  fs.writeFileSync(versionFile, updatedVersion);
  const updatedVersionResponse = await fetch(`${origin}/api/version`);
  assert.equal((await updatedVersionResponse.json()).webVersion, updatedVersion);
  const updatedPageResponse = await fetch(origin);
  assert.match(await updatedPageResponse.text(), new RegExp(`<meta name="topin-web-version" content="${updatedVersion}"`));

  const oversizedRequest = await fetch(`${origin}/api/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ room: "123456", role: "host", ignored: "x".repeat(17_000) }),
  });
  assert.equal(oversizedRequest.status, 413);

  const room = "123456";
  const hostJoin = await postJson(`${origin}/api/join`, { room, role: "host" });
  assert.equal(hostJoin.response.status, 201);
  const hostToken = hostJoin.body.token;
  assert.equal(typeof hostToken, "string");
  assert.equal(hostToken.length, 43);
  const viewerJoin = await postJson(`${origin}/api/join`, { room, role: "viewer" });
  assert.equal(viewerJoin.response.status, 200);
  const viewerToken = viewerJoin.body.token;
  assert.equal(typeof viewerToken, "string");
  assert.notEqual(viewerToken, hostToken);
  const hostAuth = { Authorization: `Bearer ${hostToken}` };
  const viewerAuth = { Authorization: `Bearer ${viewerToken}` };

  const unauthenticatedPoll = await fetch(`${origin}/api/poll?room=${room}&role=host`);
  assert.equal(unauthenticatedPoll.status, 403);
  const hostPoll = await fetch(`${origin}/api/poll?room=${room}&role=host`, { headers: hostAuth });
  assert.deepEqual((await hostPoll.json()).messages, [{ type: "peer-joined" }]);

  const replacedFirstPoll = fetch(`${origin}/api/poll?room=${room}&role=host`, { headers: hostAuth });
  await new Promise((resolve) => setTimeout(resolve, 25));
  const replacedSecondPoll = await fetch(`${origin}/api/poll?room=${room}&role=host`, { headers: hostAuth });
  assert.deepEqual((await replacedSecondPoll.json()).messages, []);
  const replacedFirstResponse = await replacedFirstPoll;
  assert.deepEqual((await replacedFirstResponse.json()).messages, []);

  const offer = { type: "offer", sdp: "test-offer" };
  const unauthorizedLeave = await postJson(`${origin}/api/leave`, { room, role: "host" }, viewerAuth);
  assert.equal(unauthorizedLeave.response.status, 403);
  const unauthorizedSignal = await postJson(
    `${origin}/api/signal`,
    { room, role: "host", type: "offer", payload: offer },
    viewerAuth,
  );
  assert.equal(unauthorizedSignal.response.status, 403);
  await postJson(`${origin}/api/signal`, { room, role: "host", type: "offer", payload: offer }, hostAuth);
  const viewerPoll = await fetch(`${origin}/api/poll?room=${room}&role=viewer`, { headers: viewerAuth });
  assert.deepEqual((await viewerPoll.json()).messages, [{ type: "offer", payload: offer }]);

  const answer = { type: "answer", sdp: "test-answer" };
  await postJson(`${origin}/api/signal`, { room, role: "viewer", type: "answer", payload: answer }, viewerAuth);
  const answerPoll = await fetch(`${origin}/api/poll?room=${room}&role=host`, { headers: hostAuth });
  assert.deepEqual((await answerPoll.json()).messages, [{ type: "answer", payload: answer }]);

  const resolution = { width: 2560, height: 1440, frameRate: 120 };
  await postJson(
    `${origin}/api/signal`,
    { room, role: "host", type: "resolution", payload: resolution },
    hostAuth,
  );
  const resolutionPoll = await fetch(`${origin}/api/poll?room=${room}&role=viewer`, { headers: viewerAuth });
  assert.deepEqual((await resolutionPoll.json()).messages, [{ type: "resolution", payload: resolution }]);

  const invalidResolution = await postJson(`${origin}/api/signal`, {
    room,
    role: "host",
    type: "resolution",
    payload: { width: 100_000, height: 1440 },
  }, hostAuth);
  assert.equal(invalidResolution.response.status, 400);

  const invalidFrameRate = await postJson(`${origin}/api/signal`, {
    room,
    role: "host",
    type: "resolution",
    payload: { width: 2560, height: 1440, frameRate: 1_001 },
  }, hostAuth);
  assert.equal(invalidFrameRate.response.status, 400);

  const viewerResolution = await postJson(`${origin}/api/signal`, {
    room,
    role: "viewer",
    type: "resolution",
    payload: resolution,
  }, viewerAuth);
  assert.equal(viewerResolution.response.status, 400);

  const viewerLeave = await postJson(`${origin}/api/leave`, { room, role: "viewer" }, viewerAuth);
  assert.equal(viewerLeave.response.status, 200);
  const peerLeftPoll = await fetch(`${origin}/api/poll?room=${room}&role=host`, { headers: hostAuth });
  assert.deepEqual((await peerLeftPoll.json()).messages, [{ type: "peer-left" }]);
  const hostLeave = await postJson(`${origin}/api/leave`, { room, role: "host" }, hostAuth);
  assert.equal(hostLeave.response.status, 200);

  const suspiciousClient = { "CF-Connecting-IP": "198.51.100.10" };
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const failedJoin = await postJson(`${origin}/api/join`, { room: "654321", role: "viewer" }, suspiciousClient);
    assert.equal(failedJoin.response.status, 404);
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const limitedJoin = await postJson(`${origin}/api/join`, { room: "654321", role: "viewer" }, suspiciousClient);
    assert.equal(limitedJoin.response.status, 429);
  }
  const blockedPoll = await fetch(`${origin}/api/poll?room=123456&role=host`, { headers: suspiciousClient });
  assert.equal(blockedPoll.status, 429);
  const stillAvailable = await fetch(`${origin}/api/version`, { headers: suspiciousClient });
  assert.equal(stillAvailable.status, 200);

  const queueRoom = "456789";
  const queueHost = { "CF-Connecting-IP": "198.51.100.20" };
  const queueViewer = { "CF-Connecting-IP": "198.51.100.21" };
  const queueHostJoin = await postJson(`${origin}/api/join`, { room: queueRoom, role: "host" }, queueHost);
  assert.equal(queueHostJoin.response.status, 201);
  const queueViewerJoin = await postJson(`${origin}/api/join`, { room: queueRoom, role: "viewer" }, queueViewer);
  assert.equal(queueViewerJoin.response.status, 200);
  const queueHostAuth = { ...queueHost, Authorization: `Bearer ${queueHostJoin.body.token}` };
  const queueViewerAuth = { ...queueViewer, Authorization: `Bearer ${queueViewerJoin.body.token}` };
  const largeSignal = { sdp: "x".repeat(12_000) };
  let queueLimitResponse;
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const signal = await postJson(`${origin}/api/signal`, {
      room: queueRoom,
      role: "viewer",
      type: "offer",
      payload: largeSignal,
    }, queueViewerAuth);
    if (signal.response.status === 429) {
      queueLimitResponse = signal.response;
      break;
    }
    assert.equal(signal.response.status, 202);
  }
  assert.equal(queueLimitResponse?.status, 429);
  const queuedMessages = await fetch(
    `${origin}/api/poll?room=${queueRoom}&role=host`,
    { headers: queueHostAuth },
  );
  assert.equal(queuedMessages.status, 200);
  const afterDrain = await postJson(`${origin}/api/signal`, {
    room: queueRoom,
    role: "viewer",
    type: "offer",
    payload: largeSignal,
  }, queueViewerAuth);
  assert.equal(afterDrain.response.status, 202);
});
