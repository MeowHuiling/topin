const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { checkForAppUpdate, compareVersions, downloadInstaller } = require("../desktop/app-updater");

function release(version, assets = []) {
  return new Response(JSON.stringify({
    tag_name: `v${version}`,
    html_url: `https://github.com/MeowHuiling/topin/releases/tag/v${version}`,
    assets: assets.map((name) => ({
      name,
      browser_download_url: `https://github.com/MeowHuiling/topin/releases/download/v${version}/${name}`,
      digest: `sha256:${"a".repeat(64)}`,
    })),
  }));
}

test("compareVersions handles numeric components", () => {
  assert.equal(compareVersions("1.1.10", "1.1.9"), 1);
  assert.equal(compareVersions("1.1.0", "1.1.0"), 0);
  assert.equal(compareVersions("1.0.99", "1.1.0"), -1);
});

test("checkForAppUpdate selects the current platform installer without forcing an update", async () => {
  const result = await checkForAppUpdate({
    currentVersion: "1.1.3",
    platform: "darwin",
    arch: "arm64",
    fetchImpl: async () => release("1.1.12", ["Topin-1.1.12-arm64.dmg"]),
  });

  assert.equal(result.available, true);
  assert.equal(result.latestVersion, "1.1.12");
  assert.equal(result.installerUrl, "https://github.com/MeowHuiling/topin/releases/download/v1.1.12/Topin-1.1.12-arm64.dmg");
  assert.equal(result.installerSha256, "a".repeat(64));
});

test("checkForAppUpdate reports the installed version as current", async () => {
  const result = await checkForAppUpdate({
    currentVersion: "1.1.12",
    platform: "win32",
    arch: "x64",
    fetchImpl: async () => release("1.1.12", []),
  });

  assert.equal(result.available, false);
  assert.equal(result.installerUrl, "");
});

test("checkForAppUpdate rejects release assets outside the trusted repository", async () => {
  await assert.rejects(checkForAppUpdate({
    currentVersion: "1.1.3",
    platform: "linux",
    arch: "x64",
    fetchImpl: async () => new Response(JSON.stringify({
      tag_name: "v1.1.12",
      html_url: "https://github.com/MeowHuiling/topin/releases/tag/v1.1.12",
      assets: [{
        name: "Topin-1.1.12.AppImage",
        browser_download_url: "https://example.invalid/app.AppImage",
        digest: `sha256:${"a".repeat(64)}`,
      }],
    })),
  }), /unsafe release URL/);
});

test("checkForAppUpdate refuses installer assets without a valid SHA-256 digest", async () => {
  await assert.rejects(checkForAppUpdate({
    currentVersion: "1.1.3",
    platform: "linux",
    arch: "x64",
    fetchImpl: async () => new Response(JSON.stringify({
      tag_name: "v1.1.12",
      html_url: "https://github.com/MeowHuiling/topin/releases/tag/v1.1.12",
      assets: [{
        name: "Topin-1.1.12.AppImage",
        browser_download_url: "https://github.com/MeowHuiling/topin/releases/download/v1.1.12/Topin-1.1.12.AppImage",
      }],
    })),
  }), /valid SHA-256 digest/);
});

test("downloadInstaller reports progress and saves only trusted release assets", async (t) => {
  const downloadsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "topin-installer-"));
  t.after(() => fs.rmSync(downloadsDirectory, { recursive: true, force: true }));
  const progress = [];
  const content = Buffer.from("installer");
  const installerPath = await downloadInstaller({
    installerUrl: "https://github.com/MeowHuiling/topin/releases/download/v1.1.12/Topin-1.1.12.dmg",
    installerName: "Topin-1.1.12.dmg",
    installerSha256: crypto.createHash("sha256").update(content).digest("hex"),
    downloadsDirectory,
    fetchImpl: async () => new Response(content, {
      headers: { "content-length": "9" },
    }),
    onProgress: (value) => progress.push(value.percent),
  });

  assert.equal(fs.readFileSync(installerPath, "utf8"), "installer");
  assert.deepEqual(progress, [100]);
  await assert.rejects(downloadInstaller({
    installerUrl: "https://example.invalid/Topin-1.1.12.dmg",
    installerName: "Topin-1.1.12.dmg",
    installerSha256: "a".repeat(64),
    downloadsDirectory,
  }), /unsafe installer download/);
  await assert.rejects(downloadInstaller({
    installerUrl: "https://github.com/MeowHuiling/topin/releases/download/v1.1.12/Topin-1.1.12.dmg",
    installerName: "Topin-1.1.12.dmg",
    installerSha256: "a".repeat(64),
    downloadsDirectory,
    fetchImpl: async () => new Response(content),
  }), /SHA-256 verification failed/);
  assert.equal(fs.readdirSync(downloadsDirectory).length, 1);
});
