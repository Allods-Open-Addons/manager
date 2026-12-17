const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("manager", {
  catalog: () => ipcRenderer.invoke("registry:refresh"),
  gameState: () => ipcRenderer.invoke("game:state"),
  library: () => ipcRenderer.invoke("game:scan"),
  select: () => ipcRenderer.invoke("game:choose"),
});
