const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (json) => ipcRenderer.invoke('data:save', json),
  dataPath: () => ipcRenderer.invoke('data:path'),
  exportData: (json) => ipcRenderer.invoke('data:export', json),
  importData: () => ipcRenderer.invoke('data:import'),
  exportMobile: (json) => ipcRenderer.invoke('data:exportMobile', json),
  searchPlaces: (q) => ipcRenderer.invoke('geo:search', q),
  searchPoi: (q, lat, lon) => ipcRenderer.invoke('geo:poi', q, lat, lon),
  routeWalk: (a, b) => ipcRenderer.invoke('route:walk', a, b),
  routeTransit: (a, b, when) => ipcRenderer.invoke('route:transit', a, b, when),
  poisNearRoute: (lines, radius) => ipcRenderer.invoke('poi:nearRoute', lines, radius),
  pickAttachments: (kind) => ipcRenderer.invoke('attach:pick', kind),
  openAttachment: (file) => ipcRenderer.invoke('attach:open', file),
  readAttachment: (file) => ipcRenderer.invoke('attach:read', file),
  gcAttachments: (used) => ipcRenderer.invoke('attach:gc', used),
  searchImages: (query, fallback) => ipcRenderer.invoke('img:search', query, fallback),
  downloadImage: (url, title) => ipcRenderer.invoke('img:download', url, title),
});
