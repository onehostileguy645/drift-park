// preload.js — единственная дверь между страницей игры и главным процессом: страница может только попросить о том, что здесь перечислено
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lan', {
  send: (what, data) => ipcRenderer.send('net', what, data),
  on: fn => ipcRenderer.on('net', (e, type, data) => fn(type, data)),
  addresses: () => ipcRenderer.invoke('addresses'),
  quit: () => ipcRenderer.send('quit'),
});
