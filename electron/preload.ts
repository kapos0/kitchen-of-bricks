import { contextBridge, ipcRenderer } from 'electron';

export interface DesktopAiStatus {
  aiConfigured: boolean;
  fileKeySaved: boolean;
  maskedKey: string | null;
  keySource: 'file' | 'env' | 'none';
  configPath: string;
}

contextBridge.exposeInMainWorld('brickKitchenDesktop', {
  isElectron: true,
  openAiConfigFile: (): Promise<{ opened: boolean; filePath: string }> =>
    ipcRenderer.invoke('bk:open-ai-config-file'),
  reloadAiConfig: (): Promise<DesktopAiStatus> =>
    ipcRenderer.invoke('bk:reload-ai-config'),
  getAiStatus: (): Promise<DesktopAiStatus> =>
    ipcRenderer.invoke('bk:get-ai-status'),
  saveAiKey: (apiKey: string): Promise<{ ok: boolean; error?: string } & DesktopAiStatus> =>
    ipcRenderer.invoke('bk:save-ai-key', apiKey),
  clearAiKey: (): Promise<{ ok: boolean } & DesktopAiStatus> =>
    ipcRenderer.invoke('bk:clear-ai-key'),
  setLanguage: (lang: 'tr' | 'en'): Promise<{ lang: 'tr' | 'en' }> =>
    ipcRenderer.invoke('bk:set-language', lang),
});
