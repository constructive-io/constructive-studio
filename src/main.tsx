import './index.css';

import { PortalRoot } from '@constructive-io/ui/portal';
import { Toaster } from '@constructive-io/ui/sonner';
import chrome from '@constructive-workspace/chrome';
import {
  createSheetsWorkspaceStore,
  SheetsWorkspace,
} from '@constructive-workspace/chrome/sheets';
import { initThemeMode } from '@constructive-workspace/chrome/theme';
import { pane } from '@constructive-workspace/core';
import constructive, { checkApi, constructiveOf } from '@constructive-workspace/plugin-constructive';
import sheets, { catalogEndpoint, connectSheets } from '@constructive-workspace/plugin-sheets';
import storage from '@constructive-workspace/plugin-storage';
import { createRoot } from 'react-dom/client';

import { hasConfiguredBackend, readStudioEnv } from './studio/config.ts';
import studio from './studio/extension.tsx';
import { DEMO_DATABASE_ID, getDemoStorage } from './studio/storage.ts';

initThemeMode();

const env = readStudioEnv();
const demoStorage = { databaseId: DEMO_DATABASE_ID, storage: getDemoStorage() };

const connected = () => Boolean(catalogEndpoint(constructiveOf(store)));

const store = createSheetsWorkspaceStore({
  extensions: [chrome, constructive, sheets, storage, studio],
  sheet: pane('studio.grid'),
  services: {
    // Only expose demo storage when not connected to a live Constructive backend.
    get storageDemo() {
      return connected() ? undefined : demoStorage;
    },
  },
});

if (hasConfiguredBackend(env) && env.apiUrl) {
  store.run('workspace.layout', { name: 'sheets.workspace' });
  void connectSheets(store, {
    url: env.apiUrl,
    databaseId: env.databaseId ?? undefined,
    token: env.token ?? undefined,
  })
    .then(() => {
      if (env.storageUrl) {
        const client = constructiveOf(store);
        const auth = client.sessionFor('api')?.api;
        client.setApi(
          checkApi({
            name: 'storage',
            url: env.storageUrl,
            metadata: {
              ...(env.databaseId ? { databaseId: env.databaseId } : {}),
              ...(auth ? { auth } : {}),
            },
          }),
        );
      }
    })
    .catch(() => {
      // Leave the live connect form visible if env auto-connect fails.
    });
} else {
  store.run('workspace.layout', {
    name: connected() ? 'sheets.workspace' : 'studio.workspace',
  });
}

createRoot(document.getElementById('root')!).render(
  <>
    <SheetsWorkspace store={store} />
    <Toaster />
    <PortalRoot />
  </>,
);
