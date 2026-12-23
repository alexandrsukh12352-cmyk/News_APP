const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("svodkaDesktop", {
  minimize() {
    ipcRenderer.send("window-minimize");
  },
  maximize() {
    ipcRenderer.send("window-maximize");
  },
  close() {
    ipcRenderer.send("window-close");
  },
  onUpdate(callback) {
    const listener = (_event, message) => callback(String(message || ""));
    ipcRenderer.on("update-status", listener);
    return () => ipcRenderer.removeListener("update-status", listener);
  },
});
