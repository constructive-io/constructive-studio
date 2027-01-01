import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('constructiveStudioDesktop', {
  isDesktop: true,
  platform: process.platform,
});
