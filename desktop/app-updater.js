const fs = require("node:fs");
const path = require("node:path");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const RELEASE_API = "https://api.github.com/repos/MeowHuiling/topin/releases/latest";

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value || "");
  if (!match) throw new Error(`Unsupported Topin version: ${value || "unknown"}`);
  return match.slice(1).map(Number);
}

function compareVersions(left, right) {
  const leftParts = parseVersion(left);
  const rightParts = parseVersion(right);
  for (let index = 0; index < leftParts.length; index += 1) {
    if (leftParts[index] !== rightParts[index]) return leftParts[index] - rightParts[index];
  }
  return 0;
}

function getInstallerName(version, platform, arch) {
  if (platform === "win32" && arch === "x64") return `Topin.Setup.${version}.exe`;
  if (platform === "darwin") {
    return arch === "arm64" ? `Topin-${version}-arm64.dmg` : `Topin-${version}.dmg`;
  }
  if (platform === "linux") {
    return arch === "arm64" ? `Topin-${version}-arm64.AppImage` : `Topin-${version}.AppImage`;
  }
  return null;
}

function validateGitHubUrl(value, prefix) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== "github.com" || !url.pathname.startsWith(prefix)) {
    throw new Error("GitHub returned an unsafe release URL");
  }
  return url.toString();
}

async function checkForAppUpdate({
  currentVersion,
  platform = process.platform,
  arch = process.arch,
  fetchImpl = fetch,
}) {
  const response = await fetchImpl(RELEASE_API, {
    headers: { "User-Agent": "Topin-Desktop" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);

  const release = await response.json();
  const latestVersion = release.tag_name?.replace(/^v/, "");
  const comparison = compareVersions(latestVersion, currentVersion);
  const available = comparison > 0;
  const releaseUrl = validateGitHubUrl(release.html_url, "/MeowHuiling/topin/releases/");
  const installerName = getInstallerName(latestVersion, platform, arch);
  const asset = available && installerName
    ? release.assets?.find((item) => item.name === installerName)
    : null;

  return {
    available,
    currentVersion,
    latestVersion,
    releaseUrl,
    installerName: asset?.name || "",
    installerUrl: asset
      ? validateGitHubUrl(asset.browser_download_url, `/MeowHuiling/topin/releases/download/${release.tag_name}/`)
      : "",
  };
}

async function downloadInstaller({
  installerUrl,
  installerName,
  downloadsDirectory,
  fetchImpl = fetch,
  onProgress = () => {},
}) {
  const url = new URL(installerUrl);
  if (
    url.protocol !== "https:"
    || url.hostname !== "github.com"
    || !url.pathname.startsWith("/MeowHuiling/topin/releases/download/")
    || !/^Topin[.A-Za-z0-9_-]*\.(?:exe|dmg|AppImage)$/.test(installerName)
  ) {
    throw new Error("GitHub returned an unsafe installer download");
  }

  const response = await fetchImpl(url, {
    headers: { "User-Agent": "Topin-Desktop" },
    signal: AbortSignal.timeout(15 * 60 * 1000),
  });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
  if (!response.body) throw new Error("GitHub returned an empty installer download");
  const responseHost = new URL(response.url || url).hostname;
  if (responseHost !== "github.com" && !responseHost.endsWith(".githubusercontent.com")) {
    throw new Error("GitHub redirected the installer to an untrusted host");
  }

  fs.mkdirSync(downloadsDirectory, { recursive: true });
  const destination = path.join(downloadsDirectory, `Topin-update-${Date.now()}-${installerName}`);
  const temporary = `${destination}.part`;
  const total = Number(response.headers.get("content-length")) || 0;
  let received = 0;
  const progress = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      onProgress({
        received,
        total,
        percent: total > 0 ? Math.min(100, Math.round(received / total * 100)) : null,
      });
      callback(null, chunk);
    },
  });

  try {
    await pipeline(Readable.fromWeb(response.body), progress, fs.createWriteStream(temporary, { flags: "wx" }));
    fs.renameSync(temporary, destination);
    return destination;
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

module.exports = { checkForAppUpdate, compareVersions, downloadInstaller };
