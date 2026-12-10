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
  quitApp: () => ipcRenderer.invoke('jiuyu:quit-app'),
});
