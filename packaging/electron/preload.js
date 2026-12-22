'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('JiuyuDesktop', {
  isDesktop: true,
  platform: process.platform,
  getInfo: () => ipcRenderer.invoke('jiuyu:get-info'),
  openWindow: opts => ipcRenderer.invoke('jiuyu:open-window', opts),
  copyText: text => ipcRenderer.invoke('jiuyu:copy-text', String(text ?? '')),
  openAvatarFolder: () => ipcRenderer.invoke('jiuyu:open-avatar-folder'),
  openExternalBrowser: url => ipcRenderer.invoke('jiuyu:open-external', String(url ?? '')),
  openLiveExternal: url => ipcRenderer.invoke('jiuyu:open-live-external', String(url ?? '')),
  setWindowSize: (width, height) => ipcRenderer.invoke('jiuyu:set-window-size', { width, height }),
  liveView: {
    supported: true,
    sync: payload => ipcRenderer.invoke('jiuyu:live-view-sync', payload),
    reload: slot => ipcRenderer.invoke('jiuyu:live-view-reload', slot),
    zoom: (slot, delta) => ipcRenderer.invoke('jiuyu:live-view-zoom', { slot, delta }),
    openLogin: platform => ipcRenderer.invoke('jiuyu:live-open-login', String(platform || 'douyin')),
    clearLogin: () => ipcRenderer.invoke('jiuyu:live-clear-login'),
    onStatus: cb => {
      if (typeof cb !== 'function') return () => {};
      const handler = (_ev, data) => cb(data);
      ipcRenderer.on('jiuyu:live-view-status', handler);
      return () => ipcRenderer.removeListener('jiuyu:live-view-status', handler);
    },
  },
  quitApp: () => ipcRenderer.invoke('jiuyu:quit-app'),
});
