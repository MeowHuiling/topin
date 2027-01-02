const hostCode = document.querySelector("#host-code");
const refreshCodeButton = document.querySelector("#refresh-code");
const startShareButton = document.querySelector("#start-share");
const joinForm = document.querySelector("#join-form");
const joinCodeInput = document.querySelector("#join-code");
const joinButton = document.querySelector("#join-button");
const joinError = document.querySelector("#join-error");
const hostError = document.querySelector("#host-error");
const sessionPanel = document.querySelector("#session-panel");
const sessionTitle = document.querySelector("#session-title");
const sessionKicker = document.querySelector("#session-kicker");
const screenVideo = document.querySelector("#screen-video");
const videoPlaceholder = document.querySelector("#video-placeholder");
const videoMessage = document.querySelector("#video-message");
const liveBadge = document.querySelector("#live-badge");
const activeCode = document.querySelector("#active-code");
const connectionState = document.querySelector("#connection-state");
const stopSessionButton = document.querySelector("#stop-session");
const pictureInPictureButton = document.querySelector("#picture-in-picture");
const sessionDuration = document.querySelector("#session-duration");
const sessionLatency = document.querySelector("#session-latency");
const sessionFps = document.querySelector("#session-fps");
const qrInvite = document.querySelector("#qr-invite");
const qrCode = document.querySelector("#qr-code");
const captureQuality = document.querySelector("#capture-quality");
const resolutionWarning = document.querySelector("#resolution-warning");
const webUpdateBanner = document.querySelector("#web-update-banner");
const webUpdateMessage = document.querySelector("#web-update-message");
const webUpdateButton = document.querySelector("#web-update-button");
const webUpdateProgress = document.querySelector("#web-update-progress");
const pageVersionLabel = document.querySelector("#page-version");
const glassOpacityInput = document.querySelector("#glass-opacity");
const glassOpacityValue = document.querySelector("#glass-opacity-value");
const translate = (key, values) => window.topinLanguage.translate(key, values);

let activeSession = null;
let remoteResolution = null;
let webUpdateAvailable = false;
let servedWebVersion = "";
let latestWebVersion = "";
let checkingWebVersion = false;
let webUpdateMessageKey = "";
let glassOpacityPersistenceAvailable = true;
let storedGlassOpacity = Number.NaN;
try {
  storedGlassOpacity = Number(window.localStorage.getItem("topin-glass-opacity"));
} catch (error) {
  glassOpacityPersistenceAvailable = false;
  console.warn("Could not read the saved glass opacity setting.", error);
}
if (storedGlassOpacity >= 35 && storedGlassOpacity <= 95) glassOpacityInput.value = String(storedGlassOpacity);

function applyGlassOpacity(value) {
  const opacity = Number(value);
  document.documentElement.style.setProperty("--glass-alpha", (opacity / 100).toFixed(2));
  glassOpacityValue.textContent = `${opacity}%`;
  if (glassOpacityPersistenceAvailable) {
    try {
      window.localStorage.setItem("topin-glass-opacity", String(opacity));
    } catch (error) {
      glassOpacityPersistenceAvailable = false;
      console.warn("Could not save the glass opacity setting.", error);
    }
  }
}

glassOpacityInput.addEventListener("input", () => applyGlassOpacity(glassOpacityInput.value));
applyGlassOpacity(glassOpacityInput.value);
const loadedWebVersion = document.querySelector('meta[name="topin-web-version"]').content;
const projectUrl = document.querySelector("#project-url");
const requestedPublicBase = new URLSearchParams(window.location.search).get("publicBase");
let publicBase = window.location.origin;
if (requestedPublicBase) {
  try {
    const candidate = new URL(requestedPublicBase);
    if (candidate.protocol === "https:" || (candidate.protocol === "http:" && candidate.hostname === "localhost")) {
      publicBase = candidate.origin;
    }
  } catch {
    publicBase = window.location.origin;
  }
}
projectUrl.href = publicBase;
projectUrl.querySelector("span").textContent = new URL(publicBase).host;

function makeRoomCode() {
  const digits = [];
  while (digits.length < 6) {
    for (const byte of crypto.getRandomValues(new Uint8Array(8))) {
      if (byte < 250) digits.push(byte % 10);
      if (digits.length === 6) break;
    }
  }
  return digits.join("");
}

function updateRoomCode() {
  hostCode.textContent = makeRoomCode();
}

function showError(message) {
  joinError.textContent = message;
}

function showHostError(message) {
  hostError.textContent = message;
}

function setBusy(isBusy) {
  startShareButton.disabled = isBusy;
  refreshCodeButton.disabled = isBusy;
  joinButton.disabled = isBusy;
  joinCodeInput.disabled = isBusy;
}

function showSession(role, roomCode) {
  const isHost = role === "host";
  sessionPanel.hidden = false;
  sessionKicker.textContent = translate(isHost ? "session.kickerHost" : "session.kickerViewer");
  sessionTitle.textContent = translate(isHost ? "session.titleHost" : "session.titleViewer");
  videoMessage.textContent = translate(isHost ? "video.waitingHost" : "video.waitingViewer");
  activeCode.textContent = roomCode;
  connectionState.textContent = isHost ? "等待连接" : "正在连接";
  videoPlaceholder.hidden = false;
  liveBadge.hidden = true;
  pictureInPictureButton.hidden = !document.pictureInPictureEnabled;
  pictureInPictureButton.textContent = translate("session.pip");
  resolutionWarning.hidden = true;
  remoteResolution = null;
  screenVideo.srcObject = null;
  qrInvite.hidden = !isHost;
  if (isHost) {
    try {
      const invite = new URL("/", publicBase);
      invite.searchParams.set("room", roomCode);
      qrCode.innerHTML = window.createRoomQrSvg(invite.toString());
    } catch (error) {
      qrCode.textContent = error.message;
    }
  }
  startSessionHud(activeSession);
  sessionPanel.scrollIntoView({ behavior: "smooth", block: "center" });
}

function setStatus(message) {
  connectionState.textContent = message;
}

function getDisplayResolution() {
  const scale = window.devicePixelRatio || 1;
  return {
    width: Math.round(window.screen.width * scale),
    height: Math.round(window.screen.height * scale),
  };
}

function updateResolutionWarning(resolution) {
  if (resolution) remoteResolution = resolution;
  if (activeSession?.role !== "viewer" || !remoteResolution) {
    resolutionWarning.hidden = true;
    return;
  }

  const display = getDisplayResolution();
  const sourcePixels = remoteResolution.width * remoteResolution.height;
  const displayPixels = display.width * display.height;
  const warnings = [];
  if (sourcePixels < displayPixels * 0.9) {
    warnings.push(`分享设备画面为 ${remoteResolution.width}×${remoteResolution.height}，低于本设备约 ${display.width}×${display.height} 的显示能力，画面细节可能较少。`);
  } else if (sourcePixels > displayPixels * 1.1) {
    warnings.push(`分享设备画面为 ${remoteResolution.width}×${remoteResolution.height}，高于本设备约 ${display.width}×${display.height} 的显示分辨率，画面会缩放显示。`);
  }
  if (Number.isFinite(remoteResolution.frameRate) && Number.isFinite(activeSession.receivedFps)
    && remoteResolution.frameRate - activeSession.receivedFps > Math.max(5, remoteResolution.frameRate * 0.12)) {
    warnings.push(`分享端约 ${Math.round(remoteResolution.frameRate)} FPS，本设备当前接收约 ${Math.round(activeSession.receivedFps)} FPS；帧率差异可能受设备性能或网络影响。`);
  }
  if (warnings.length === 0) {
    resolutionWarning.hidden = true;
    return;
  }
  resolutionWarning.textContent = warnings.join(" ");
  resolutionWarning.hidden = false;
}

function formatDuration(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const remainder = String(seconds % 60).padStart(2, "0");
  return `${hours}:${minutes}:${remainder}`;
}

function renderSessionHud(session) {
  if (!session || activeSession !== session) return;
  sessionDuration.textContent = translate("session.elapsed", {
    duration: formatDuration(Date.now() - session.startedAt),
  });
  sessionLatency.textContent = Number.isFinite(session.latencyMs)
    ? translate("session.latency", { value: Math.round(session.latencyMs) })
    : translate("session.noLatency");
  const fps = session.role === "host" ? session.sourceFrameRate : session.receivedFps;
  sessionFps.textContent = Number.isFinite(fps)
    ? translate(session.role === "host" ? "session.captureFps" : "session.receiveFps", { value: Math.round(fps) })
    : translate("session.noFps");
}

async function updateSessionHud(session) {
  if (!session || activeSession !== session || session.stopped) return;
  renderSessionHud(session);
  if (session.peer && !session.statsPending) {
    session.statsPending = true;
    try {
      const reports = await session.peer.getStats();
      if (activeSession !== session) return;
      const stats = [...reports.values()];
      const selectedPair = stats.find((report) => report.type === "candidate-pair"
        && report.state === "succeeded" && report.selected === true);
      const nominatedPair = stats.find((report) => report.type === "candidate-pair"
        && report.state === "succeeded" && report.nominated === true);
      const anyPair = stats.find((report) => report.type === "candidate-pair"
        && report.state === "succeeded" && Number.isFinite(report.currentRoundTripTime));
      const remoteInbound = stats.find((report) => report.type === "remote-inbound-rtp"
        && (report.kind === "video" || report.mediaType === "video"));
      const roundTripSeconds = selectedPair?.currentRoundTripTime
        ?? nominatedPair?.currentRoundTripTime
        ?? anyPair?.currentRoundTripTime
        ?? remoteInbound?.roundTripTime;
      session.latencyMs = Number.isFinite(roundTripSeconds) ? roundTripSeconds * 1000 : null;
      if (session.role === "viewer") {
        const inboundVideo = stats.find((report) => report.type === "inbound-rtp"
          && (report.kind === "video" || report.mediaType === "video"));
        if (Number.isFinite(inboundVideo?.framesPerSecond)) {
          session.receivedFps = inboundVideo.framesPerSecond;
        } else if (Number.isFinite(inboundVideo?.framesReceived)) {
          const now = performance.now();
          if (Number.isFinite(session.previousFramesReceived) && session.previousStatsAt) {
            session.receivedFps = Math.max(0,
              (inboundVideo.framesReceived - session.previousFramesReceived) * 1000 / (now - session.previousStatsAt));
          }
          session.previousFramesReceived = inboundVideo.framesReceived;
          session.previousStatsAt = now;
        }
        updateResolutionWarning();
      }
    } catch (error) {
      if (activeSession === session && !session.stopped) {
        console.warn("Could not read live casting connection statistics.", error);
      }
    } finally {
      session.statsPending = false;
    }
  }
  renderSessionHud(session);
}

function startSessionHud(session) {
  if (!session) return;
  clearInterval(session.hudTimer);
  void updateSessionHud(session);
  session.hudTimer = setInterval(() => {
    if (document.hidden) return;
    void updateSessionHud(session);
  }, 1500);
}

document.addEventListener("topin-language-change", () => {
  if (webUpdateMessageKey) showWebUpdate(webUpdateMessageKey);
  if (!activeSession) return;
  const isHost = activeSession.role === "host";
  sessionKicker.textContent = translate(isHost ? "session.kickerHost" : "session.kickerViewer");
  sessionTitle.textContent = activeSession.peer?.connectionState === "connected"
    ? translate(isHost ? "session.connectedHost" : "session.connectedViewer")
    : translate(isHost ? "session.titleHost" : "session.titleViewer");
  pictureInPictureButton.textContent = document.pictureInPictureElement === screenVideo
    ? translate("session.pipExit")
    : translate("session.pip");
  renderSessionHud(activeSession);
});

function showWebUpdate(messageKey) {
  webUpdateAvailable = true;
  webUpdateMessageKey = messageKey;
  webUpdateBanner.hidden = false;
  webUpdateMessage.textContent = translate(messageKey);
  webUpdateButton.disabled = Boolean(activeSession) || !latestWebVersion || latestWebVersion !== servedWebVersion;
  webUpdateButton.textContent = activeSession
    ? translate("web.afterCast")
    : latestWebVersion === servedWebVersion ? translate("web.updateButton") : translate("web.wait");
}

function updateWebUpdateProgress(percent) {
  const wasUpdating = !webUpdateProgress.hidden;
  if (!Number.isFinite(percent)) {
    webUpdateProgress.hidden = true;
    if (wasUpdating) void checkWebPageVersion();
    return;
  }
  webUpdateProgress.hidden = false;
  webUpdateProgress.value = percent;
  webUpdateMessage.textContent = translate("web.syncing", { percent: `${Math.round(percent)}%` });
}

async function refreshWebUpdateProgress() {
  try {
    const response = await fetch("/api/version", { cache: "no-store" });
    if (!response.ok) return;
    updateWebUpdateProgress((await response.json()).updateProgress);
  } catch (error) {
    console.warn("Could not read webpage update progress.", error);
  }
}

function reloadToLatestWebPage(force = false) {
  if (activeSession || !latestWebVersion || latestWebVersion !== servedWebVersion) return;
  const reloadKey = `topin-web-reloaded-${latestWebVersion}`;
  if (!force && sessionStorage.getItem(reloadKey) === latestWebVersion) return;
  sessionStorage.setItem(reloadKey, latestWebVersion);
  window.location.replace(window.location.href);
}

async function checkWebPageVersion() {
  if (checkingWebVersion) return;
  checkingWebVersion = true;
  try {
    const localResponse = await fetch("/api/version", { cache: "no-store" });
    if (!localResponse.ok) throw new Error("无法读取当前网页版本");
    const versionInfo = await localResponse.json();
    updateWebUpdateProgress(versionInfo.updateProgress);
    const localVersion = versionInfo.webVersion;
    if (typeof localVersion !== "string" || !/^[a-f0-9]{40}$/.test(localVersion)) {
      webUpdateBanner.hidden = true;
      return;
    }
    servedWebVersion = localVersion;
    pageVersionLabel.textContent = versionInfo.appVersion === "web"
      ? localVersion.slice(0, 7)
      : `${localVersion.slice(0, 7)} · 桌面 v${versionInfo.appVersion}`;

    const remoteResponse = await fetch("https://api.github.com/repos/MeowHuiling/topin/commits/main", {
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (!remoteResponse.ok) throw new Error(`GitHub 返回 HTTP ${remoteResponse.status}`);
    const latest = (await remoteResponse.json()).sha;
    if (typeof latest !== "string" || !/^[a-f0-9]{40}$/.test(latest)) {
      throw new Error("GitHub 返回了无效版本号");
    }
    latestWebVersion = latest;

    if (localVersion !== latest || loadedWebVersion !== latest) {
      showWebUpdate(localVersion !== latest ? "web.detected" : "web.outdated");
      if (localVersion === latest) reloadToLatestWebPage();
    } else {
      webUpdateAvailable = false;
      webUpdateBanner.hidden = true;
    }
  } catch (error) {
    console.warn("Could not check the current casting page version.", error);
  } finally {
    checkingWebVersion = false;
  }
}

webUpdateButton.addEventListener("click", () => {
  if (activeSession) {
    showWebUpdate("web.active");
    return;
  }
  reloadToLatestWebPage(true);
});

window.addEventListener("resize", () => updateResolutionWarning());

async function postJson(path, payload, token = "") {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "请求失败，请重试");
  return result;
}

async function sendSignal(type, payload) {
  if (!activeSession || activeSession.stopped) return;
  const session = activeSession;
  await postJson("/api/signal", {
    room: session.room,
    role: session.role,
    type,
    payload,
  }, session.token);
}

function closePeerConnection() {
  if (!activeSession?.peer) return;
  clearTimeout(activeSession.connectionTimeout);
  activeSession.peer.onicecandidate = null;
  activeSession.peer.ontrack = null;
  activeSession.peer.onconnectionstatechange = null;
  activeSession.peer.close();
  activeSession.peer = null;
  activeSession.pendingCandidates = [];
  activeSession.remoteDescriptionSet = false;
}

function createPeerConnection() {
  if (!activeSession || activeSession.peer) return activeSession?.peer;
  const peer = new RTCPeerConnection({
    iceServers: [
      { urls: "stun:stun.cloudflare.com:3478" },
      { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
    ],
  });
  activeSession.peer = peer;
  activeSession.remoteDescriptionSet = false;
  activeSession.connectionTimeout = setTimeout(() => {
    if (!activeSession || activeSession.peer !== peer || peer.connectionState === "connected") return;
    const message = "连接超时。请确认两台设备都已联网；受限网络可尝试连接同一 Wi‑Fi。";
    setStatus(message);
    if (activeSession.role === "viewer") {
      videoMessage.textContent = message;
      videoPlaceholder.hidden = false;
    } else {
      showHostError(message);
    }
  }, 20_000);

  peer.onicecandidate = ({ candidate }) => {
    if (candidate) sendSignal("candidate", candidate.toJSON()).catch(showConnectionError);
  };
  peer.onconnectionstatechange = () => {
    if (!activeSession || activeSession.peer !== peer) return;
    if (peer.connectionState === "connected") {
      clearTimeout(activeSession.connectionTimeout);
      showHostError("");
      setStatus("已建立点对点连接");
      sessionTitle.textContent = translate(activeSession.role === "host"
        ? "session.connectedHost"
        : "session.connectedViewer");
    } else if (peer.connectionState === "connecting") {
      setStatus("正在建立连接…");
    } else if (peer.connectionState === "failed") {
      clearTimeout(activeSession.connectionTimeout);
      const message = "设备间连接失败。请确认分享端正在投屏，并尝试让两台设备连接同一 Wi‑Fi。";
      setStatus(message);
      if (activeSession.role === "viewer") {
        videoMessage.textContent = message;
        videoPlaceholder.hidden = false;
      } else {
        showHostError(message);
      }
    }
  };
  peer.ontrack = ({ streams }) => {
    if (streams[0]) {
      screenVideo.srcObject = streams[0];
      videoPlaceholder.hidden = true;
      liveBadge.hidden = false;
    }
  };

  if (activeSession.role === "host" && activeSession.stream) {
    for (const track of activeSession.stream.getTracks()) peer.addTrack(track, activeSession.stream);
  }
  return peer;
}

async function requestHighQualityVideo(peer) {
  const sender = peer.getSenders().find((item) => item.track?.kind === "video");
  if (!sender) return;
  const parameters = sender.getParameters();
  const encoding = parameters.encodings?.[0];
  if (!encoding) return;
  const sourceFrameRate = sender.track.getSettings().frameRate;
  if (Number.isFinite(sourceFrameRate) && sourceFrameRate > 0) {
    encoding.maxFramerate = Math.ceil(sourceFrameRate);
  } else {
    delete encoding.maxFramerate;
  }
  encoding.scaleResolutionDownBy = 1;
  try {
    await sender.setParameters(parameters);
  } catch (error) {
    console.warn("The browser could not apply the requested high-resolution video settings.", error);
  }
}

async function addRemoteCandidate(candidate) {
  if (!activeSession?.peer || !activeSession.remoteDescriptionSet) {
    activeSession.pendingCandidates.push(candidate);
    return;
  }
  await activeSession.peer.addIceCandidate(candidate);
}

async function applyPendingCandidates() {
  const candidates = activeSession.pendingCandidates.splice(0);
  for (const candidate of candidates) {
    await activeSession.peer.addIceCandidate(candidate);
  }
}

async function negotiateHost() {
  if (!activeSession || activeSession.role !== "host") return;
  try {
    const peer = createPeerConnection();
    await requestHighQualityVideo(peer);
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    await sendSignal("offer", peer.localDescription);
    const trackSettings = activeSession.stream.getVideoTracks()[0]?.getSettings();
    if (trackSettings?.width && trackSettings?.height) {
      const resolution = { width: trackSettings.width, height: trackSettings.height };
      if (Number.isFinite(trackSettings.frameRate) && trackSettings.frameRate > 0) {
        resolution.frameRate = trackSettings.frameRate;
      }
      await sendSignal("resolution", resolution);
    }
    setStatus("正在连接接收设备…");
    videoMessage.textContent = "正在建立安全连接…";
  } catch (error) {
    showConnectionError(error);
  }
}

async function handleSignal(message) {
  if (!activeSession) return;
  if (message.type === "peer-joined" && activeSession.role === "host") {
    await negotiateHost();
    return;
  }
  if (message.type === "peer-left") {
    const notice = translate(activeSession.role === "host"
      ? "session.viewerStopped"
      : "session.hostStopped");
    await stopSession(notice);
    return;
  }

  if (message.type === "resolution" && activeSession.role === "viewer") {
    updateResolutionWarning(message.payload);
    return;
  }

  if (message.type === "offer" && activeSession.role === "viewer") {
    const peer = createPeerConnection();
    await peer.setRemoteDescription(message.payload);
    activeSession.remoteDescriptionSet = true;
    await applyPendingCandidates();
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    await sendSignal("answer", peer.localDescription);
    setStatus("正在接收画面…");
    return;
  }
  if (message.type === "answer" && activeSession.role === "host") {
    if (!activeSession.peer) return;
    await activeSession.peer.setRemoteDescription(message.payload);
    activeSession.remoteDescriptionSet = true;
    await applyPendingCandidates();
    return;
  }
  if (message.type === "candidate") {
    await addRemoteCandidate(message.payload);
  }
}

async function pollSignals() {
  while (activeSession && !activeSession.stopped) {
    const session = activeSession;
    try {
      const query = new URLSearchParams({ room: session.room, role: session.role });
      const response = await fetch(`/api/poll?${query}`, {
        headers: { Authorization: `Bearer ${session.token}` },
        signal: session.pollAbort.signal,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "房间连接已失效");
      for (const message of result.messages) await handleSignal(message);
    } catch (error) {
      if (error.name === "AbortError" || session.stopped) return;
      showConnectionError(error);
      return;
    }
  }
}

function showConnectionError(error) {
  if (!activeSession) return;
  setStatus(error.message || "连接发生错误");
  if (activeSession.role === "viewer") {
    videoMessage.textContent = error.message || "连接发生错误";
    videoPlaceholder.hidden = false;
  } else {
    showHostError(error.message || "连接发生错误");
  }
}

async function startHost() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    if (!window.isSecureContext) {
      throw new Error("浏览器安全限制阻止了屏幕分享，请使用 HTTPS 打开网页");
    }
    throw new Error("此浏览器不支持网页屏幕分享。请改用最新版桌面版 Chrome 或 Edge；手机和平板适合扫码接收。");
  }

  startShareButton.disabled = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 120 },
      },
      audio: false,
    });
    const room = hostCode.textContent;
    const joined = await postJson("/api/join", { room, role: "host" });
    const videoTrack = stream.getVideoTracks()[0];
    const initialSettings = videoTrack.getSettings();
    activeSession = {
      room,
      role: "host",
      token: joined.token,
      stream,
      sourceFrameRate: Number.isFinite(initialSettings.frameRate) && initialSettings.frameRate > 0
        ? initialSettings.frameRate
        : null,
      peer: null,
      pendingCandidates: [],
      remoteDescriptionSet: false,
      pollAbort: new AbortController(),
      startedAt: Date.now(),
      latencyMs: null,
      receivedFps: null,
      statsPending: false,
      stopped: false,
    };
    showSession("host", room);
    screenVideo.srcObject = stream;
    videoPlaceholder.hidden = true;
    liveBadge.hidden = false;
    const settings = videoTrack.getSettings();
    captureQuality.textContent = settings.width && settings.height
      ? `${settings.width}×${settings.height}${settings.frameRate ? ` · ${Math.round(settings.frameRate)} FPS` : ""}`
      : "自动匹配当前屏幕分辨率";
    videoTrack.addEventListener("resize", () => {
      if (activeSession?.role !== "host") return;
      const currentSettings = videoTrack.getSettings();
      if (currentSettings.width && currentSettings.height) {
        activeSession.sourceFrameRate = Number.isFinite(currentSettings.frameRate) && currentSettings.frameRate > 0
          ? currentSettings.frameRate
          : null;
        captureQuality.textContent = `${currentSettings.width}×${currentSettings.height}${currentSettings.frameRate ? ` · ${Math.round(currentSettings.frameRate)} FPS` : ""}`;
        if (activeSession?.peer?.connectionState === "connected") {
          const resolution = { width: currentSettings.width, height: currentSettings.height };
          if (Number.isFinite(currentSettings.frameRate) && currentSettings.frameRate > 0) {
            resolution.frameRate = currentSettings.frameRate;
          }
          sendSignal("resolution", resolution)
            .catch(showConnectionError);
        }
      }
    });
    videoTrack.addEventListener("ended", () => stopSession(translate("session.screenStopped")), { once: true });
    setBusy(true);
    pollSignals();
  } catch (error) {
    if (stream) stream.getTracks().forEach((track) => track.stop());
    startShareButton.disabled = false;
    if (error.name === "NotAllowedError") {
      throw new Error("屏幕分享未获授权，或你取消了屏幕选择");
    }
    throw error;
  }
}

async function joinRoom(room) {
  const joined = await postJson("/api/join", { room, role: "viewer" });
  activeSession = {
    room,
    role: "viewer",
    token: joined.token,
    stream: null,
    peer: null,
    pendingCandidates: [],
    remoteDescriptionSet: false,
    pollAbort: new AbortController(),
    startedAt: Date.now(),
    latencyMs: null,
    receivedFps: null,
    statsPending: false,
    stopped: false,
  };
  showSession("viewer", room);
  setBusy(true);
  pollSignals();
}

async function stopSession(message = "投屏已结束") {
  const session = activeSession;
  if (!session) return;
  session.stopped = true;
  clearInterval(session.hudTimer);
  session.pollAbort.abort();
  closePeerConnection();
  if (session.stream) session.stream.getTracks().forEach((track) => track.stop());
  screenVideo.srcObject = null;
  videoPlaceholder.hidden = false;
  liveBadge.hidden = true;
  qrInvite.hidden = true;
  let leaveFailed = false;
  try {
    await postJson("/api/leave", { room: session.room, role: session.role }, session.token);
  } catch (error) {
    leaveFailed = true;
    console.warn("Could not notify the signaling server that this session ended.", error);
  }
  activeSession = null;
  sessionPanel.hidden = true;
  history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
  setBusy(false);
  joinCodeInput.value = "";
  startShareButton.disabled = false;
  const notice = leaveFailed
    ? translate("session.leaveFailed")
    : message === "投屏已结束" ? "" : message;
  if (session.role === "host") showHostError(notice);
  else showError(notice);
  updateRoomCode();
  if (webUpdateAvailable) void checkWebPageVersion();
}

pictureInPictureButton.addEventListener("click", async () => {
  try {
    if (document.pictureInPictureElement === screenVideo) {
      await document.exitPictureInPicture();
    } else {
      await screenVideo.requestPictureInPicture();
    }
  } catch (error) {
    const message = `无法开启画面小窗：${error.message}`;
    if (activeSession?.role === "host") showHostError(message);
    else showError(message);
  }
});
screenVideo.addEventListener("enterpictureinpicture", () => {
  pictureInPictureButton.textContent = translate("session.pipExit");
});
screenVideo.addEventListener("leavepictureinpicture", () => {
  pictureInPictureButton.textContent = translate("session.pip");
});

refreshCodeButton.addEventListener("click", updateRoomCode);
startShareButton.addEventListener("click", async () => {
  try {
    showHostError("");
    await startHost();
  } catch (error) {
    showHostError(error.message);
  }
});
joinCodeInput.addEventListener("input", () => {
  joinCodeInput.value = joinCodeInput.value.replace(/\D/g, "");
  showError("");
});
joinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const room = joinCodeInput.value.trim();
  if (!/^\d{6}$/.test(room)) {
    showError("请输入 6 位数字连接码");
    joinCodeInput.focus();
    return;
  }
  joinButton.disabled = true;
  showError("");
  try {
    await joinRoom(room);
  } catch (error) {
    showError(error.message);
  } finally {
    joinButton.disabled = Boolean(activeSession);
  }
});
stopSessionButton.addEventListener("click", () => {
  if (window.confirm(translate("session.stopConfirm"))) void stopSession();
});

updateRoomCode();
setInterval(() => {
  if (!activeSession) updateRoomCode();
}, 15_000);
setInterval(() => {
  if (!webUpdateBanner.hidden) void refreshWebUpdateProgress();
}, 1500);
void checkWebPageVersion();
setInterval(checkWebPageVersion, 5 * 60 * 1000);

const inviteCode = new URLSearchParams(window.location.search).get("room");
if (inviteCode !== null) {
  if (/^\d{6}$/.test(inviteCode)) {
    joinCodeInput.value = inviteCode;
    joinCodeInput.disabled = true;
    joinButton.disabled = true;
    joinRoom(inviteCode)
      .then(() => history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`))
      .catch((error) => {
        showError(error.message);
        joinCodeInput.disabled = false;
        joinButton.disabled = false;
      });
  } else {
    showError("扫码链接中的连接码无效");
  }
}
