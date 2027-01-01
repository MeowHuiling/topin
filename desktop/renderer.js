const statusDot = document.querySelector("#status-dot");
const statusTitle = document.querySelector("#status-title");
const statusMessage = document.querySelector("#status-message");
const publicLinkSection = document.querySelector("#public-link-section");
const publicLink = document.querySelector("#public-link");
const openPageButton = document.querySelector("#open-page");
const copyLinkButton = document.querySelector("#copy-link");
const newLinkButton = document.querySelector("#new-link");
const appVersion = document.querySelector("#app-version");
const appUpdateMessage = document.querySelector("#app-update-message");
const appUpdateButton = document.querySelector("#app-update-button");
const appUpdateProgress = document.querySelector("#app-update-progress");
const webUpdateProgress = document.querySelector("#web-update-progress");
const webUpdateMessage = document.querySelector("#web-update-message");
const glassOpacityInput = document.querySelector("#glass-opacity");
const glassOpacityValue = document.querySelector("#glass-opacity-value");
const minimizeWindowButton = document.querySelector("#minimize-window");
const translate = (key) => window.topinLanguage.translate(key);

let glassOpacityPersistenceAvailable = true;
let storedGlassOpacity = Number.NaN;
let currentState = null;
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
minimizeWindowButton.addEventListener("click", () => window.topinApp.minimizeWindow());
applyGlassOpacity(glassOpacityInput.value);

function renderState(state) {
  currentState = state;
  const ready = state.status === "ready";
  statusDot.classList.toggle("ready", ready);
  statusDot.classList.toggle("error", state.status === "error");
  statusTitle.textContent = ready
    ? translate("desktop.ready")
    : state.status === "error" ? translate("desktop.error") : translate("desktop.preparing");
  statusMessage.textContent = state.message;
  publicLinkSection.hidden = !state.publicUrl;
  publicLink.href = state.publicUrl || "#";
  publicLink.textContent = state.publicUrl || "";
  openPageButton.disabled = !state.publicUrl;
  copyLinkButton.disabled = !state.publicUrl;
  newLinkButton.disabled = !state.localUrl;
  appVersion.textContent = `v${state.appVersion}`;
  appUpdateMessage.textContent = state.appUpdateMessageKey
    ? translate(state.appUpdateMessageKey, state.appUpdateMessageValues || {})
    : state.appUpdateMessage;
  appUpdateButton.hidden = !state.appUpdateAvailable;
  appUpdateButton.textContent = translate(state.appUpdateDownloaded
    ? "desktop.openDownload"
    : state.appUpdateHasInstaller ? "desktop.download" : "desktop.viewRelease");
  appUpdateProgress.hidden = !Number.isFinite(state.appUpdateProgress);
  if (!appUpdateProgress.hidden) appUpdateProgress.value = state.appUpdateProgress;
  webUpdateProgress.hidden = !Number.isFinite(state.webUpdateProgress);
  if (!webUpdateProgress.hidden) webUpdateProgress.value = state.webUpdateProgress;
  webUpdateMessage.textContent = translate(
    state.webUpdateMessageKey || "desktop.webSyncDone",
    state.webUpdateMessageValues || {},
  );
}

document.addEventListener("topin-language-change", () => {
  if (currentState) renderState(currentState);
});

openPageButton.addEventListener("click", () => window.topinApp.openPage());
copyLinkButton.addEventListener("click", async () => {
  try {
    await window.topinApp.copyLink();
    copyLinkButton.textContent = translate("desktop.copyDone");
    setTimeout(() => { copyLinkButton.textContent = translate("desktop.copy"); }, 1600);
  } catch (error) {
    statusMessage.textContent = error.message;
  }
});
newLinkButton.addEventListener("click", () => window.topinApp.newLink());
appUpdateButton.addEventListener("click", async () => {
  appUpdateButton.disabled = true;
  try {
    await window.topinApp.downloadUpdate();
  } catch (error) {
    appUpdateMessage.textContent = error.message;
  } finally {
    appUpdateButton.disabled = false;
  }
});

window.topinApp.onState(renderState);
window.topinApp.getState().then(renderState);
