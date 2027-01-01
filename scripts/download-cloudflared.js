const crypto = require("node:crypto");
const fs = require("node:fs");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const { Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { spawnSync } = require("node:child_process");

const CLOUDFLARED_RELEASE = "2026.12.2";
const TRUSTED_DOWNLOAD_HOSTS = new Set([
  "github.com",
  "release-assets.githubusercontent.com",
  "objects.githubusercontent.com",
]);
const ASSETS = {
  "win32/x64": {
    name: "cloudflared-windows-amd64.exe",
    executable: "cloudflared.exe",
    sha256: "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264",
    executableSha256: "6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264",
  },
  "darwin/x64": {
    name: "cloudflared-darwin-amd64.tgz",
    executable: "cloudflared",
    sha256: "f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97",
    executableSha256: "9baf2bba0c2d8e7cf4e78e7a452cd69a045d4c02d4b46e2267d2bb8e5230bbe7",
  },
  "darwin/arm64": {
    name: "cloudflared-darwin-arm64.tgz",
    executable: "cloudflared",
    sha256: "9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3",
    executableSha256: "fc141a98e7ea45a691b9c5b72fde614b1e5f17bf4ae3e499084a8da6d6595082",
  },
  "linux/x64": {
    name: "cloudflared-linux-amd64",
    executable: "cloudflared",
    sha256: "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2",
    executableSha256: "758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2",
  },
  "linux/arm64": {
    name: "cloudflared-linux-arm64",
    executable: "cloudflared",
    sha256: "4dcab96c353485a9b7f3919c2762f2875560553469460c821a696b6f16e2d947",
    executableSha256: "4dcab96c353485a9b7f3919c2762f2875560553469460c821a696b6f16e2d947",
  },
};

function getAsset(platform = process.platform, arch = process.env.TOPIN_TUNNEL_ARCH || process.arch) {
  const asset = ASSETS[`${platform}/${arch}`];
  if (!asset) throw new Error(`Cloudflare Tunnel binary is not configured for ${platform}/${arch}.`);
  return { ...asset };
}

function releaseAssetUrl(asset) {
  return `https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED_RELEASE}/${asset.name}`;
}

function trustedDownloadHost(hostname) {
  return TRUSTED_DOWNLOAD_HOSTS.has(hostname);
}

function isPinnedVersion(output) {
  return new RegExp(`(?:^|\\s)${CLOUDFLARED_RELEASE}(?:\\s|$)`).test(output);
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function download(url, destination, expectedSha256, redirects = 0) {
  return new Promise((resolve, reject) => {
    const parsedUrl = url instanceof URL ? url : new URL(url);
    if (parsedUrl.protocol !== "https:" || !trustedDownloadHost(parsedUrl.hostname)) {
      reject(new Error("Cloudflare Tunnel download used an untrusted HTTPS host."));
      return;
    }
    https.get(parsedUrl, (response) => {
      if ([301, 302, 307, 308].includes(response.statusCode)) {
        response.resume();
        if (!response.headers.location || redirects >= 5) {
          reject(new Error("Too many redirects while downloading Cloudflare Tunnel."));
          return;
        }
        let nextUrl;
        try {
          nextUrl = new URL(response.headers.location, parsedUrl);
        } catch {
          reject(new Error("Cloudflare Tunnel download redirected to an invalid URL."));
          return;
        }
        if (nextUrl.protocol !== "https:" || !trustedDownloadHost(nextUrl.hostname)) {
          reject(new Error("Cloudflare Tunnel download redirected to an untrusted host."));
          return;
        }
        download(nextUrl, destination, expectedSha256, redirects + 1).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Cloudflare Tunnel download failed with HTTP ${response.statusCode}.`));
        return;
      }
      const output = fs.createWriteStream(destination, { mode: 0o755 });
      const digest = crypto.createHash("sha256");
      const checksum = new Transform({
        transform(chunk, _encoding, callback) {
          digest.update(chunk);
          callback(null, chunk);
        },
      });
      pipeline(response, checksum, output).then(() => {
        const actualSha256 = digest.digest("hex");
        if (actualSha256 !== expectedSha256) {
          reject(new Error("Cloudflare Tunnel checksum verification failed."));
          return;
        }
        resolve();
      }, reject);
    }).on("error", reject);
  });
}

async function main() {
  const arch = process.env.TOPIN_TUNNEL_ARCH || process.arch;
  const asset = getAsset(process.platform, arch);
  const targetDir = path.join(__dirname, "..", "resources", "cloudflared");
  const tempFile = path.join(os.tmpdir(), `topin-${asset.name}`);
  fs.mkdirSync(targetDir, { recursive: true });
  const executablePath = path.join(targetDir, asset.executable);

  if (process.env.TOPIN_FORCE_TUNNEL_DOWNLOAD !== "1" && fs.existsSync(executablePath)) {
    if (sha256File(executablePath) === asset.executableSha256) {
      const installed = spawnSync(executablePath, ["--version"], { encoding: "utf8" });
      const installedVersion = `${installed.stdout || ""}\n${installed.stderr || ""}`;
      if (!installed.error && installed.status === 0 && isPinnedVersion(installedVersion)) {
        console.log(installed.stdout.trim());
        return;
      }
    }
  }

  try {
    await download(releaseAssetUrl(asset), tempFile, asset.sha256);
    if (asset.name.endsWith(".tgz")) {
      const extraction = spawnSync("tar", ["-xzf", tempFile, "-C", targetDir, "cloudflared"], { stdio: "inherit" });
      if (extraction.error || extraction.status !== 0) {
        throw extraction.error || new Error("Could not extract Cloudflare Tunnel.");
      }
      fs.chmodSync(executablePath, 0o755);
    } else {
      fs.copyFileSync(tempFile, executablePath);
      if (process.platform !== "win32") fs.chmodSync(executablePath, 0o755);
    }
    if (sha256File(executablePath) !== asset.executableSha256) {
      throw new Error("Cloudflare Tunnel binary checksum verification failed.");
    }

    const inspectArchitecture = process.platform === "darwin" && arch !== process.arch;
    const check = inspectArchitecture
      ? spawnSync("lipo", ["-archs", executablePath], { encoding: "utf8" })
      : spawnSync(executablePath, ["--version"], { encoding: "utf8" });
    const checkFailed = check.error
      || check.status !== 0
      || (inspectArchitecture && !check.stdout.trim().split(/\s+/).includes(arch))
      || (!inspectArchitecture && !isPinnedVersion(`${check.stdout}\n${check.stderr}`));
    if (checkFailed) {
      throw check.error || new Error("Downloaded Cloudflare Tunnel binary did not pass validation.");
    }
    console.log(inspectArchitecture ? `Verified Cloudflare Tunnel architecture: ${arch}` : check.stdout.trim());
  } finally {
    fs.rmSync(tempFile, { force: true });
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  CLOUDFLARED_RELEASE,
  getAsset,
  isPinnedVersion,
  releaseAssetUrl,
  sha256File,
  trustedDownloadHost,
};
