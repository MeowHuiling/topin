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
const glassOpacityInput = document.querySelector("#glass-opacity");
const glassOpacityValue = document.querySelector("#glass-opacity-value");
const minimizeWindowButton = document.querySelector("#minimize-window");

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
minimizeWindowButton.addEventListener("click", () => window.topinApp.minimizeWindow());
applyGlassOpacity(glassOpacityInput.value);

function renderState(state) {
  const ready = state.status === "ready";
  statusDot.classList.toggle("ready", ready);
  statusDot.classList.toggle("error", state.status === "error");
  statusTitle.textContent = ready ? "临时网页已就绪" : state.status === "error" ? "启动遇到问题" : "正在准备投屏";
  statusMessage.textContent = state.message;
  publicLinkSection.hidden = !state.publicUrl;
  publicLink.href = state.publicUrl || "#";
  publicLink.textContent = state.publicUrl || "";
  openPageButton.disabled = !state.publicUrl;
  copyLinkButton.disabled = !state.publicUrl;
  newLinkButton.disabled = !state.localUrl;
  appVersion.textContent = `v${state.appVersion}`;
  appUpdateMessage.textContent = state.appUpdateMessage;
  appUpdateButton.hidden = !state.appUpdateAvailable;
  appUpdateButton.textContent = state.appUpdateHasInstaller ? "下载更新包" : "查看更新";
}

openPageButton.addEventListener("click", () => window.topinApp.openPage());
copyLinkButton.addEventListener("click", async () => {
  try {
    await window.topinApp.copyLink();
    copyLinkButton.textContent = "已复制";
    setTimeout(() => { copyLinkButton.textContent = "复制临时链接"; }, 1600);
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
