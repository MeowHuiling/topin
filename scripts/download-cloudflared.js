const fs = require("node:fs");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function getAsset() {
  const arch = process.env.TOPIN_TUNNEL_ARCH || process.arch;
  if (process.platform === "win32" && arch === "x64") {
    return { name: "cloudflared-windows-amd64.exe", executable: "cloudflared.exe" };
  }
  if (process.platform === "darwin" && arch === "x64") {
    return { name: "cloudflared-darwin-amd64.tgz", executable: "cloudflared" };
  }
  if (process.platform === "darwin" && arch === "arm64") {
    return { name: "cloudflared-darwin-arm64.tgz", executable: "cloudflared" };
  }
  if (process.platform === "linux" && arch === "x64") {
    return { name: "cloudflared-linux-amd64", executable: "cloudflared" };
  }
  if (process.platform === "linux" && arch === "arm64") {
    return { name: "cloudflared-linux-arm64", executable: "cloudflared" };
  }
  throw new Error(`Cloudflare Tunnel binary is not configured for ${process.platform}/${arch}.`);
}

function download(url, destination, redirects = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, (response) => {
      if ([301, 302, 307, 308].includes(response.statusCode)) {
        response.resume();
        if (!response.headers.location || redirects >= 5) {
          reject(new Error("Too many redirects while downloading Cloudflare Tunnel."));
          return;
        }
        const nextUrl = new URL(response.headers.location, url);
        if (nextUrl.protocol !== "https:") {
          reject(new Error("Cloudflare Tunnel download redirected to a non-HTTPS URL."));
          return;
        }
        download(nextUrl, destination, redirects + 1).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Cloudflare Tunnel download failed with HTTP ${response.statusCode}.`));
        return;
      }
      const output = fs.createWriteStream(destination, { mode: 0o755 });
      response.pipe(output);
      output.on("finish", () => output.close(resolve));
      output.on("error", reject);
    }).on("error", reject);
  });
}

async function main() {
  const arch = process.env.TOPIN_TUNNEL_ARCH || process.arch;
  const asset = getAsset();
  const targetDir = path.join(__dirname, "..", "resources", "cloudflared");
  const tempFile = path.join(os.tmpdir(), `topin-${asset.name}`);
  fs.mkdirSync(targetDir, { recursive: true });
  const executablePath = path.join(targetDir, asset.executable);

  if (process.env.TOPIN_FORCE_TUNNEL_DOWNLOAD !== "1" && fs.existsSync(executablePath)) {
    const installed = spawnSync(executablePath, ["--version"], { encoding: "utf8" });
    if (!installed.error && installed.status === 0) {
      console.log(installed.stdout.trim());
      return;
    }
  }

  try {
    await download(`https://github.com/cloudflare/cloudflared/releases/latest/download/${asset.name}`, tempFile);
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

    const inspectArchitecture = process.platform === "darwin" && arch !== process.arch;
    const check = inspectArchitecture
      ? spawnSync("lipo", ["-archs", executablePath], { encoding: "utf8" })
      : spawnSync(executablePath, ["--version"], { encoding: "utf8" });
    const checkFailed = check.error
      || check.status !== 0
      || (inspectArchitecture && !check.stdout.trim().split(/\s+/).includes(arch));
    if (checkFailed) {
      throw check.error || new Error("Downloaded Cloudflare Tunnel binary did not pass validation.");
    }
    console.log(inspectArchitecture ? `Verified Cloudflare Tunnel architecture: ${arch}` : check.stdout.trim());
  } finally {
    fs.rmSync(tempFile, { force: true });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
