const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  CLOUDFLARED_RELEASE,
  getAsset,
  isPinnedVersion,
  releaseAssetUrl,
  sha256File,
  trustedDownloadHost,
} = require("../scripts/download-cloudflared");

test("Cloudflare Tunnel assets are pinned to a version and SHA-256 digest", () => {
  for (const [platform, arch] of [
    ["win32", "x64"],
    ["darwin", "x64"],
    ["darwin", "arm64"],
    ["linux", "x64"],
    ["linux", "arm64"],
  ]) {
    const asset = getAsset(platform, arch);
    assert.match(asset.sha256, /^[a-f0-9]{64}$/);
    assert.match(asset.executableSha256, /^[a-f0-9]{64}$/);
    assert.equal(
      releaseAssetUrl(asset),
      `https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED_RELEASE}/${asset.name}`,
    );
  }
  assert.throws(() => getAsset("linux", "ia32"), /not configured/);
});

test("Cloudflare Tunnel download redirects are restricted to GitHub hosts", () => {
  assert.equal(trustedDownloadHost("github.com"), true);
  assert.equal(trustedDownloadHost("release-assets.githubusercontent.com"), true);
  assert.equal(trustedDownloadHost("github.com.attacker.invalid"), false);
  assert.equal(trustedDownloadHost("example.invalid"), false);
});

test("the cached Cloudflare Tunnel binary must match the pinned release version exactly", () => {
  assert.equal(isPinnedVersion(`cloudflared version ${CLOUDFLARED_RELEASE} (built)`), true);
  assert.equal(isPinnedVersion(`cloudflared version ${CLOUDFLARED_RELEASE}0 (built)`), false);
});

test("cached Cloudflare Tunnel binaries are verified by SHA-256", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "topin-cloudflared-check-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const binaryPath = path.join(directory, "cloudflared");
  fs.writeFileSync(binaryPath, "verified binary");
  assert.equal(sha256File(binaryPath), "86fd6fb55a10988213329d914da3f5fbbc213ee143b46148ed21b60d9454e3dc");
});
