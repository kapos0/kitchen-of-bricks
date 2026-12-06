import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('brickKitchenDesktop', {
  isElectron: true,
  platform: process.platform,
});
