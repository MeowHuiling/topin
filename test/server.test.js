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

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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

  const room = "123456";
  const hostJoin = await postJson(`${origin}/api/join`, { room, role: "host" });
  assert.equal(hostJoin.response.status, 201);
  const viewerJoin = await postJson(`${origin}/api/join`, { room, role: "viewer" });
  assert.equal(viewerJoin.response.status, 200);

  const hostPoll = await fetch(`${origin}/api/poll?room=${room}&role=host`);
  assert.deepEqual((await hostPoll.json()).messages, [{ type: "peer-joined" }]);

  const offer = { type: "offer", sdp: "test-offer" };
  await postJson(`${origin}/api/signal`, { room, role: "host", type: "offer", payload: offer });
  const viewerPoll = await fetch(`${origin}/api/poll?room=${room}&role=viewer`);
  assert.deepEqual((await viewerPoll.json()).messages, [{ type: "offer", payload: offer }]);

  const answer = { type: "answer", sdp: "test-answer" };
  await postJson(`${origin}/api/signal`, { room, role: "viewer", type: "answer", payload: answer });
  const answerPoll = await fetch(`${origin}/api/poll?room=${room}&role=host`);
  assert.deepEqual((await answerPoll.json()).messages, [{ type: "answer", payload: answer }]);

  const resolution = { width: 2560, height: 1440, frameRate: 120 };
  await postJson(`${origin}/api/signal`, { room, role: "host", type: "resolution", payload: resolution });
  const resolutionPoll = await fetch(`${origin}/api/poll?room=${room}&role=viewer`);
  assert.deepEqual((await resolutionPoll.json()).messages, [{ type: "resolution", payload: resolution }]);

  const invalidResolution = await postJson(`${origin}/api/signal`, {
    room,
    role: "host",
    type: "resolution",
    payload: { width: 100_000, height: 1440 },
  });
  assert.equal(invalidResolution.response.status, 400);

  const invalidFrameRate = await postJson(`${origin}/api/signal`, {
    room,
    role: "host",
    type: "resolution",
    payload: { width: 2560, height: 1440, frameRate: 1_001 },
  });
  assert.equal(invalidFrameRate.response.status, 400);

  const viewerResolution = await postJson(`${origin}/api/signal`, {
    room,
    role: "viewer",
    type: "resolution",
    payload: resolution,
  });
  assert.equal(viewerResolution.response.status, 400);

  const viewerLeave = await postJson(`${origin}/api/leave`, { room, role: "viewer" });
  assert.equal(viewerLeave.response.status, 200);
  const peerLeftPoll = await fetch(`${origin}/api/poll?room=${room}&role=host`);
  assert.deepEqual((await peerLeftPoll.json()).messages, [{ type: "peer-left" }]);
  const hostLeave = await postJson(`${origin}/api/leave`, { room, role: "host" });
  assert.equal(hostLeave.response.status, 200);
});
