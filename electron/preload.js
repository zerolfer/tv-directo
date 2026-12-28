const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("tvApp", {
  isDesktop: true,
  notify: (n) => ipcRenderer.invoke("notify", n),
  onNotifyClick: (fn) => ipcRenderer.on("notify:click", (_e, tag) => fn(tag)),
  onAdState: (fn) => ipcRenderer.on("ad:state", (_e, on) => fn(on)),
  onShortcut: (fn) => ipcRenderer.on("shortcut", (_e, key) => fn(key)),
  liveCheck: (targets) => ipcRenderer.invoke("live:check", targets),
  epg: () => ipcRenderer.invoke("epg:get"),
  ace: () => ipcRenderer.invoke("ace:base"),
  mini: (on) => ipcRenderer.invoke("mini:set", on),
  closeWindow: () => ipcRenderer.invoke("win:close"),
  win: {
    minimize: () => ipcRenderer.invoke("win:minimize"),
    maximize: () => ipcRenderer.invoke("win:maximize"),
    isMaximized: () => ipcRenderer.invoke("win:isMaximized"),
    onMax: (fn) => ipcRenderer.on("win:max", (_e, on) => fn(on)),
    drag: (t, x, y, at) => ipcRenderer.send("win:drag", t, x, y, at),
  },
  cast: {
    onDevices: (fn) => {
      ipcRenderer.on("cast:devices", (_e, list) => fn(list));
      ipcRenderer.invoke("cast:list").then(fn); // las que ya se hayan encontrado
    },
    onEnded: (fn) => ipcRenderer.on("cast:ended", () => fn()),
    start: (id) => ipcRenderer.invoke("cast:start", id),
    load: (media) => ipcRenderer.invoke("cast:load", media),
    stop: () => ipcRenderer.invoke("cast:stop"),
    mute: (on) => ipcRenderer.invoke("cast:mute", on),
  },
  update: {
    check: () => ipcRenderer.invoke("update:check"),
    install: () => ipcRenderer.invoke("update:install"),
    onFail: (fn) => ipcRenderer.on("update:fail", () => fn()),
  },
  shield: {
    get: () => ipcRenderer.invoke("shield:get"),
    set: (on) => ipcRenderer.invoke("shield:set", on),
    onChange: (fn) => ipcRenderer.on("shield:state", (_e, s) => fn(s)),
  },
});
