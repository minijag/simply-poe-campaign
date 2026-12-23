const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("atlas", {
  run: (cmd, ...args) => ipcRenderer.invoke("command", cmd, ...args),
  on: (event, cb) => {
    if (["update", "review", "toast", "leave"].includes(event))
      ipcRenderer.on(event, (_, data) => cb(data));
  },
});
