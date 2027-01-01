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
    installerUrl: asset
      ? validateGitHubUrl(asset.browser_download_url, `/MeowHuiling/topin/releases/download/${release.tag_name}/`)
      : "",
  };
}

module.exports = { checkForAppUpdate, compareVersions };
