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
const qrInvite = document.querySelector("#qr-invite");
const qrCode = document.querySelector("#qr-code");
const captureQuality = document.querySelector("#capture-quality");

let activeSession = null;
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
  sessionKicker.textContent = isHost ? "正在分享" : "已加入房间";
  sessionTitle.textContent = isHost ? "屏幕已准备就绪" : "等待分享端画面";
  videoMessage.textContent = isHost ? "等待接收设备加入…" : "已连接房间，正在等待画面…";
  activeCode.textContent = roomCode;
  connectionState.textContent = isHost ? "等待连接" : "正在连接";
  videoPlaceholder.hidden = false;
  liveBadge.hidden = true;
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
  sessionPanel.scrollIntoView({ behavior: "smooth", block: "center" });
}

function setStatus(message) {
  connectionState.textContent = message;
}

async function postJson(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "请求失败，请重试");
  return result;
}

async function sendSignal(type, payload) {
  if (!activeSession || activeSession.stopped) return;
  await postJson("/api/signal", {
    room: activeSession.room,
    role: activeSession.role,
    type,
    payload,
  });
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
      sessionTitle.textContent = activeSession.role === "host" ? "正在分享屏幕" : "正在观看屏幕";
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
  encoding.maxBitrate = 25_000_000;
  encoding.maxFramerate = 60;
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
    if (activeSession.role === "host") {
      closePeerConnection();
      sessionTitle.textContent = "屏幕已准备就绪";
      videoMessage.textContent = "接收设备已离开，等待新的设备加入…";
      videoPlaceholder.hidden = false;
      liveBadge.hidden = true;
      setStatus("等待连接");
    } else {
      await stopSession("分享端已结束投屏");
    }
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
      const response = await fetch(`/api/poll?${query}`, { signal: session.pollAbort.signal });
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
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        frameRate: { ideal: 60, max: 60 },
      },
      audio: false,
    });
    const room = hostCode.textContent;
    await postJson("/api/join", { room, role: "host" });
    activeSession = {
      room,
      role: "host",
      stream,
      peer: null,
      pendingCandidates: [],
      remoteDescriptionSet: false,
      pollAbort: new AbortController(),
      stopped: false,
    };
    showSession("host", room);
    screenVideo.srcObject = stream;
    videoPlaceholder.hidden = true;
    liveBadge.hidden = false;
    const videoTrack = stream.getVideoTracks()[0];
    const settings = videoTrack.getSettings();
    captureQuality.textContent = settings.width && settings.height
      ? `${settings.width}×${settings.height}${settings.frameRate ? ` · ${Math.round(settings.frameRate)} FPS` : ""}`
      : "目标 4K · 60 FPS";
    videoTrack.addEventListener("ended", () => stopSession("屏幕分享已停止"), { once: true });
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
  await postJson("/api/join", { room, role: "viewer" });
  activeSession = {
    room,
    role: "viewer",
    stream: null,
    peer: null,
    pendingCandidates: [],
    remoteDescriptionSet: false,
    pollAbort: new AbortController(),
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
  session.pollAbort.abort();
  closePeerConnection();
  if (session.stream) session.stream.getTracks().forEach((track) => track.stop());
  screenVideo.srcObject = null;
  videoPlaceholder.hidden = false;
  liveBadge.hidden = true;
  qrInvite.hidden = true;
  let leaveFailed = false;
  try {
    await postJson("/api/leave", { room: session.room, role: session.role });
  } catch (error) {
    leaveFailed = true;
    console.warn("Could not notify the signaling server that this session ended.", error);
  }
  activeSession = null;
  sessionPanel.hidden = true;
  history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
  setBusy(false);
  startShareButton.disabled = false;
  const notice = leaveFailed ? "本机已停止；服务器暂时无法同步结束房间。" : message === "投屏已结束" ? "" : message;
  if (session.role === "host") showHostError(notice);
  else showError(notice);
}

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
stopSessionButton.addEventListener("click", () => stopSession());

updateRoomCode();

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
