const statusDot = document.querySelector("#status-dot");
const statusTitle = document.querySelector("#status-title");
const statusMessage = document.querySelector("#status-message");
const publicLinkSection = document.querySelector("#public-link-section");
const publicLink = document.querySelector("#public-link");
const openPageButton = document.querySelector("#open-page");
const copyLinkButton = document.querySelector("#copy-link");
const newLinkButton = document.querySelector("#new-link");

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

window.topinApp.onState(renderState);
window.topinApp.getState().then(renderState);
