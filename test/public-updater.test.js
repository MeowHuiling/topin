const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { syncPublicAssets } = require("../desktop/public-updater");

function response(body, status = 200) {
  const result = new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  if (Buffer.isBuffer(body)) {
    return {
      ok: status >= 200 && status < 300,
      status,
      arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
    };
  }
  return result;
}

test("syncPublicAssets installs a complete new page version and preserves it when a download fails", async (t) => {
  const publicDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "topin-public-update-"));
  t.after(() => fs.rmSync(publicDirectory, { recursive: true, force: true }));

  const commit = "a".repeat(40);
  const fetchImpl = async (url) => {
    if (url.endsWith("/commits/main")) return response({ sha: commit });
    const filename = new URL(url).pathname.split("/").pop();
    return response(Buffer.from(`${commit}:${filename}`));
  };
  const result = await syncPublicAssets({ publicDirectory, fetchImpl });
  assert.deepEqual(result, { changed: true, commit });
  for (const filename of ["index.html", "styles.css", "app.js", "qr.js", "language.js"]) {
    assert.equal(fs.readFileSync(path.join(publicDirectory, filename), "utf8"), `${commit}:${filename}`);
  }

  const nextCommit = "b".repeat(40);
  const failingFetch = async (url) => {
    if (url.endsWith("/commits/main")) return response({ sha: nextCommit });
    if (url.endsWith("/app.js")) return response("unavailable", 503);
    const filename = new URL(url).pathname.split("/").pop();
    return response(Buffer.from(`${nextCommit}:${filename}`));
  };
  await assert.rejects(syncPublicAssets({ publicDirectory, currentCommit: commit, fetchImpl: failingFetch }), /HTTP 503/);
  assert.equal(fs.readFileSync(path.join(publicDirectory, "app.js"), "utf8"), `${commit}:app.js`);
});

test("syncPublicAssets skips downloads when the cached commit is current", async (t) => {
  const publicDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "topin-public-current-"));
  t.after(() => fs.rmSync(publicDirectory, { recursive: true, force: true }));
  const commit = "c".repeat(40);
  for (const filename of ["index.html", "styles.css", "app.js", "qr.js", "language.js"]) {
    fs.writeFileSync(path.join(publicDirectory, filename), "cached");
  }

  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(url);
    return response({ sha: commit });
  };
  const result = await syncPublicAssets({ publicDirectory, currentCommit: commit, fetchImpl });
  assert.deepEqual(result, { changed: false, commit });
  assert.equal(requests.length, 1);
});
