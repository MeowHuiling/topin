const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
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
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore",
  });
  t.after(() => child.kill());
  await waitForServer(origin, child);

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
});
