const { contextBridge, ipcRenderer } = require('electron');

// v4.2.1：气泡窗口能调用的 IPC 通道白名单。
// 待读故事气泡的点击走 story-read（气泡自己就是"读完这一段"的按钮）——之前漏登记，
// 点击被 preload 直接 reject，玩家点气泡没反应、故事永久卡在第一段。
const VALID_INVOKE = ['close-bubble', 'get-current-theme', 'choice-selected', 'story-read'];

contextBridge.exposeInMainWorld('petBubble', {
  invoke: (channel, ...args) => {
    if (VALID_INVOKE.includes(channel)) return ipcRenderer.invoke(channel, ...args);
    return Promise.reject(new Error('Invalid bubble channel: ' + channel));
  },
  on: (channel, callback) => {
    if (channel === 'show-bubble' || channel === 'theme-changed' || channel === 'show-choice-bubble') {
      const fn = (_, d) => callback(d);
      ipcRenderer.on(channel, fn);
      return () => ipcRenderer.removeListener(channel, fn);
    }
    console.warn('Invalid bubble listen channel:', channel);
    return () => {};
  },
});
