const { app, BrowserWindow, clipboard, ipcMain, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { checkForAppUpdate, downloadInstaller } = require("./app-updater");
const { PUBLIC_ASSETS, syncPublicAssets } = require("./public-updater");

let mainWindow;
let serverProcess;
let tunnelProcess;
let serverPort;
let publicDirectory;
let publicVersionFile;
let publicUpdateStatusFile;
let publicUrl;
let tunnelOutput = "";
let tunnelStartupTimeout;
let isQuitting = false;
let refreshingAssets = false;
let autoUpdateWarning = "";
let appUpdateInfo;
let appUpdateDownloadPath = "";
let downloadedUpdateVersion = "";
let state = {
  status: "starting",
  localUrl: "",
  publicUrl: "",
  message: "正在启动本机投屏服务…",
  appVersion: app.getVersion(),
  appUpdateAvailable: false,
  appUpdateHasInstaller: false,
  appUpdateDownloaded: false,
  appUpdateProgress: null,
  latestAppVersion: "",
  appUpdateMessageKey: "desktop.checking",
};

function updateState(nextState) {
  state = { ...state, ...nextState };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("topin:state", state);
  }
}

function getResourcePath(...parts) {
  if (app.isPackaged) return path.join(process.resourcesPath, ...parts);
  if (parts[0] === "topin-server") return path.join(__dirname, "..", ...parts.slice(1));
  if (parts[0] === "cloudflared") {
    return path.join(__dirname, "..", "resources", ...parts);
  }
  return path.join(__dirname, "..", ...parts);
}

function findAvailablePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 20_000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (!serverProcess || serverProcess.exitCode !== null) {
        reject(new Error("本机投屏服务意外停止。"));
        return;
      }
      const request = http.get(url, (response) => {
        response.resume();
        if (response.statusCode === 200) resolve();
        else retry();
      });
      request.setTimeout(1_000, () => request.destroy());
      request.on("error", retry);
    };
    const retry = () => {
      if (Date.now() - startedAt >= timeoutMs) {
        reject(new Error("本机投屏服务启动超时。"));
        return;
      }
      setTimeout(check, 250);
    };
    check();
  });
}

function startServer() {
  const serverPath = getResourcePath("topin-server", "server.js");
  serverProcess = spawn(process.execPath, [serverPath], {
    cwd: path.dirname(serverPath),
    env: {
      ...process.env,
      PORT: String(serverPort),
      ELECTRON_RUN_AS_NODE: "1",
      TOPIN_PUBLIC_DIR: publicDirectory,
      TOPIN_PUBLIC_VERSION_FILE: publicVersionFile,
      TOPIN_PUBLIC_UPDATE_STATUS_FILE: publicUpdateStatusFile,
      TOPIN_APP_VERSION: app.getVersion(),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverProcess.stdout.on("data", (chunk) => console.log(chunk.toString().trim()));
  serverProcess.stderr.on("data", (chunk) => console.error(chunk.toString().trim()));
  serverProcess.on("error", (error) => {
    updateState({ status: "error", message: `本机投屏服务启动失败：${error.message}` });
  });
  serverProcess.on("exit", (code) => {
    if (!isQuitting && code !== 0) {
      updateState({ status: "error", message: "本机投屏服务已停止，请重新启动软件。" });
    }
  });
}

function findTunnelBinary() {
  const filename = process.platform === "win32" ? "cloudflared.exe" : "cloudflared";
  return getResourcePath("cloudflared", filename);
}

function initializePublicDirectory() {
  const bundledPublic = getResourcePath("topin-server", "public");
  publicDirectory = path.join(app.getPath("userData"), "current-public");
  publicVersionFile = path.join(app.getPath("userData"), "public-version");
  publicUpdateStatusFile = path.join(app.getPath("userData"), "public-update-status.json");
  fs.mkdirSync(publicDirectory, { recursive: true });
  fs.writeFileSync(publicUpdateStatusFile, JSON.stringify({ percent: null }));

  for (const filename of PUBLIC_ASSETS) {
    const installedFile = path.join(publicDirectory, filename);
    if (!fs.existsSync(installedFile)) {
      fs.copyFileSync(path.join(bundledPublic, filename), installedFile);
    }
  }
}

async function syncLatestPublicAssets() {
  if (refreshingAssets) return false;
  refreshingAssets = true;
  try {
    const currentCommit = fs.existsSync(publicVersionFile) ? fs.readFileSync(publicVersionFile, "utf8").trim() : "";
    const result = await syncPublicAssets({
      publicDirectory,
      currentCommit,
      onProgress: (progress) => {
        fs.writeFileSync(publicUpdateStatusFile, JSON.stringify({ percent: progress.percent }));
        updateState({
          webUpdateProgress: progress.percent,
          webUpdateMessageKey: "desktop.webSync",
          webUpdateMessageValues: { percent: progress.percent },
        });
      },
    });
    fs.writeFileSync(publicVersionFile, result.commit);
    autoUpdateWarning = "";
    return result.changed;
  } finally {
    refreshingAssets = false;
    fs.writeFileSync(publicUpdateStatusFile, JSON.stringify({ percent: null }));
    updateState({ webUpdateProgress: null, webUpdateMessageKey: "desktop.webSyncDone" });
  }
}

async function checkForAppUpdates() {
  try {
    appUpdateInfo = await checkForAppUpdate({ currentVersion: app.getVersion() });
    updateState({
      appUpdateAvailable: appUpdateInfo.available,
      latestAppVersion: appUpdateInfo.latestVersion,
      appUpdateHasInstaller: Boolean(appUpdateInfo.installerUrl),
      appUpdateDownloaded: Boolean(
        appUpdateDownloadPath && downloadedUpdateVersion === appUpdateInfo.latestVersion,
      ),
      appUpdateProgress: null,
      appUpdateMessageKey: appUpdateInfo.available ? "desktop.updateAvailable" : "desktop.current",
      appUpdateMessageValues: { version: appUpdateInfo.available ? appUpdateInfo.latestVersion : app.getVersion() },
    });
  } catch (error) {
    console.warn("Could not check for a Topin desktop update.", error);
    updateState({ appUpdateMessageKey: "desktop.checkFailed", appUpdateMessageValues: { error: error.message } });
  }
}

async function downloadAppUpdate() {
  if (!appUpdateInfo?.available || !appUpdateInfo.installerUrl || !appUpdateInfo.installerName) {
    throw new Error("当前没有可下载的软件更新。");
  }
  updateState({
    appUpdateProgress: 0,
    appUpdateMessageKey: "desktop.updateDownloading",
    appUpdateMessageValues: { percent: "0%" },
  });
  const downloadedPath = await downloadInstaller({
    installerUrl: appUpdateInfo.installerUrl,
    installerName: appUpdateInfo.installerName,
    installerSha256: appUpdateInfo.installerSha256,
    downloadsDirectory: app.getPath("downloads"),
    onProgress: ({ percent }) => {
      updateState({
        appUpdateProgress: percent,
        appUpdateMessageKey: "desktop.updateDownloading",
        appUpdateMessageValues: { percent: percent === null ? "…" : `${percent}%` },
      });
    },
  });
  appUpdateDownloadPath = downloadedPath;
  downloadedUpdateVersion = appUpdateInfo.latestVersion;
  updateState({
    appUpdateDownloaded: true,
    appUpdateProgress: 100,
    appUpdateMessageKey: "desktop.updateDownloaded",
    appUpdateMessageValues: { file: path.basename(downloadedPath) },
  });
}

function startTunnel() {
  clearTimeout(tunnelStartupTimeout);
  if (tunnelProcess) {
    const previousTunnel = tunnelProcess;
    tunnelProcess = null;
    previousTunnel.intentionalStop = true;
    previousTunnel.kill();
  }
  publicUrl = "";
  tunnelOutput = "";
  updateState({ status: "tunneling", publicUrl: "", message: "正在创建临时 HTTPS 网页…" });

  const executable = findTunnelBinary();
  const currentTunnel = spawn(executable, [
    "tunnel",
    "--no-autoupdate",
    "--url",
    `http://127.0.0.1:${serverPort}`,
  ], { stdio: ["ignore", "pipe", "pipe"] });
  tunnelProcess = currentTunnel;
  tunnelStartupTimeout = setTimeout(() => {
    if (tunnelProcess !== currentTunnel || publicUrl) return;
    updateState({
      status: "error",
      message: "临时网页启动超时，请检查网络后重试。",
    });
  }, 60_000);
  tunnelStartupTimeout.unref();

  const handleOutput = (chunk) => {
    if (tunnelProcess !== currentTunnel) return;
    tunnelOutput = `${tunnelOutput}${chunk.toString()}`.slice(-16_384);
    const match = tunnelOutput.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (match && !publicUrl) {
      publicUrl = match[0];
      clearTimeout(tunnelStartupTimeout);
      updateState({
        status: "ready",
        publicUrl,
        message: autoUpdateWarning || "临时网页已就绪。网页会自动检查 GitHub 更新。",
      });
    }
  };
  currentTunnel.stdout.on("data", handleOutput);
  currentTunnel.stderr.on("data", handleOutput);
  currentTunnel.on("error", (error) => {
    if (tunnelProcess !== currentTunnel) return;
    clearTimeout(tunnelStartupTimeout);
    publicUrl = "";
    updateState({
      status: "error",
      message: `无法启动临时网页：${error.message}`,
    });
  });
  currentTunnel.on("exit", () => {
    if (!isQuitting && !currentTunnel.intentionalStop) {
      clearTimeout(tunnelStartupTimeout);
      publicUrl = "";
      updateState({
        status: "error",
        publicUrl: "",
        message: "临时网页已断开，请检查网络后重新生成链接。",
      });
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 580,
    height: 640,
    minWidth: 480,
    minHeight: 560,
    title: "Topin",
    backgroundColor: "#f7f8fb",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.loadFile(path.join(__dirname, "index.html"));
  mainWindow.on("closed", () => { mainWindow = null; });
}

ipcMain.handle("topin:get-state", () => state);
ipcMain.handle("topin:minimize-window", () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});
ipcMain.handle("topin:open-page", async () => {
  if (!publicUrl) throw new Error("临时网页还未就绪。");
  const localUrl = new URL(`http://127.0.0.1:${serverPort}/`);
  localUrl.searchParams.set("publicBase", publicUrl);
  await shell.openExternal(localUrl.toString());
});
ipcMain.handle("topin:copy-link", async () => {
  if (!publicUrl) throw new Error("临时网页还未就绪。");
  clipboard.writeText(publicUrl);
  return true;
});
ipcMain.handle("topin:new-link", () => startTunnel());
ipcMain.handle("topin:download-update", async () => {
  if (!appUpdateInfo?.available) throw new Error("当前没有可用的软件更新。");
  if (!appUpdateInfo.installerUrl) {
    await shell.openExternal(appUpdateInfo.releaseUrl);
    return;
  }
  if (appUpdateDownloadPath) {
    if (downloadedUpdateVersion === appUpdateInfo.latestVersion) {
      shell.showItemInFolder(appUpdateDownloadPath);
      return;
    }
  }
  try {
    await downloadAppUpdate();
  } catch (error) {
    updateState({
      appUpdateProgress: null,
      appUpdateMessageKey: "desktop.updateFailed",
      appUpdateMessageValues: { error: error.message },
    });
    throw error;
  }
});

app.whenReady().then(async () => {
  createWindow();
  void checkForAppUpdates();
  setInterval(checkForAppUpdates, 30 * 60 * 1000).unref();
  try {
    initializePublicDirectory();
    serverPort = await findAvailablePort();
    startServer();
    const localUrl = `http://127.0.0.1:${serverPort}/`;
    await waitForServer(localUrl);
    updateState({ status: "tunneling", localUrl, message: "本机页面已就绪，正在检查更新并生成临时网址…" });
    try {
      await syncLatestPublicAssets();
    } catch (error) {
      autoUpdateWarning = `网页自动更新暂不可用，正在使用软件内版本：${error.message}`;
      console.warn(autoUpdateWarning);
    }
    startTunnel();
    setInterval(async () => {
      try {
        const changed = await syncLatestPublicAssets();
        if (changed) {
          updateState({
            status: publicUrl ? "ready" : state.status,
            message: publicUrl
              ? "网页已更新；当前临时链接继续有效。连接中的投屏不会被中断。"
              : "网页已更新。",
          });
        } else if (publicUrl && state.status === "error") {
          updateState({ status: "ready", message: "临时网页已就绪。网页会自动检查 GitHub 更新。" });
        }
      } catch (error) {
        autoUpdateWarning = `网页自动更新检查失败：${error.message}`;
        console.warn(autoUpdateWarning);
        updateState({
          status: publicUrl ? "ready" : "error",
          message: publicUrl ? autoUpdateWarning : `暂时无法检查网页更新：${error.message}`,
        });
      }
    }, 5 * 60 * 1000).unref();
  } catch (error) {
    console.error(error);
    updateState({ status: "error", message: error.message });
  }
});

app.on("before-quit", () => {
  isQuitting = true;
  clearTimeout(tunnelStartupTimeout);
  if (tunnelProcess) tunnelProcess.kill();
  if (serverProcess) serverProcess.kill();
});

app.on("window-all-closed", () => app.quit());
