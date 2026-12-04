const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("tvApp", {
  isDesktop: true,
  notify: (n) => ipcRenderer.invoke("notify", n),
  onNotifyClick: (fn) => ipcRenderer.on("notify:click", (_e, tag) => fn(tag)),
  onAdState: (fn) => ipcRenderer.on("ad:state", (_e, on) => fn(on)),
  onShortcut: (fn) => ipcRenderer.on("shortcut", (_e, key) => fn(key)),
  liveCheck: (targets) => ipcRenderer.invoke("live:check", targets),
  epg: () => ipcRenderer.invoke("epg:get"),
  mini: (on) => ipcRenderer.invoke("mini:set", on),
  shield: {
    get: () => ipcRenderer.invoke("shield:get"),
    set: (on) => ipcRenderer.invoke("shield:set", on),
    onChange: (fn) => ipcRenderer.on("shield:state", (_e, s) => fn(s)),
  },
});
