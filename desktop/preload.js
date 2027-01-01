const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("topinApp", {
  getState: () => ipcRenderer.invoke("topin:get-state"),
  minimizeWindow: () => ipcRenderer.invoke("topin:minimize-window"),
  openPage: () => ipcRenderer.invoke("topin:open-page"),
  copyLink: () => ipcRenderer.invoke("topin:copy-link"),
  newLink: () => ipcRenderer.invoke("topin:new-link"),
  downloadUpdate: () => ipcRenderer.invoke("topin:download-update"),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("topin:state", listener);
    return () => ipcRenderer.removeListener("topin:state", listener);
  },
});
