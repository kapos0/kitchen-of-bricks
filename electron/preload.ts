import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('brickKitchenDesktop', {
  isElectron: true,
  platform: process.platform,
  openAiConfigFile: (): Promise<{ opened: boolean; filePath: string }> =>
    ipcRenderer.invoke('bk:open-ai-config-file'),
  reloadAiConfig: (): Promise<{ aiConfigured: boolean }> =>
    ipcRenderer.invoke('bk:reload-ai-config'),
});
