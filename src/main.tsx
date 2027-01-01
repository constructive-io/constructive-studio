import './index.css';

import { PortalRoot } from '@constructive-io/ui/portal';
import { Toaster } from '@constructive-io/ui/sonner';
import assistant, { createAssistantService } from '@constructive-workspace/assistant';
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

import { StudioPageContextRoot } from './studio/assistant-context.tsx';
import { hasConfiguredBackend, readStudioEnv } from './studio/config.ts';
import studio from './studio/extension.tsx';
import { PublishedFormPage } from './studio/published-form-page.tsx';
import { DEMO_DATABASE_ID, getDemoStorage } from './studio/storage.ts';

initThemeMode();

const isPublishedFormRoute =
  typeof window !== 'undefined' && window.location.pathname.startsWith('/forms/');

if (isPublishedFormRoute) {
  createRoot(document.getElementById('root')!).render(
    <>
      <PublishedFormPage pathname={window.location.pathname} />
      <Toaster />
      <PortalRoot />
    </>,
  );
} else {
  const env = readStudioEnv();
  const demoStorage = { databaseId: DEMO_DATABASE_ID, storage: getDemoStorage() };
  const assistantService = createAssistantService();

  const connected = () => Boolean(catalogEndpoint(constructiveOf(store)));

  const store = createSheetsWorkspaceStore({
    extensions: [chrome, constructive, sheets, storage, assistant, studio],
    sheet: pane('studio.grid'),
    services: {
      assistant: assistantService,
      // Only expose demo storage when not connected to a live Constructive backend.
      get storageDemo() {
        return connected() ? undefined : demoStorage;
      },
    },
  });

  store.run('workspace.layout', { name: 'studio.workspace' });

  if (hasConfiguredBackend(env) && env.apiUrl) {
    void connectSheets(store, {
      url: env.apiUrl,
      databaseId: env.databaseId ?? undefined,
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
        // Fall back to local demo mode if env auto-connect fails.
      });
  }

  createRoot(document.getElementById('root')!).render(
    <StudioPageContextRoot store={store}>
      <SheetsWorkspace store={store} />
      <Toaster />
      <PortalRoot />
    </StudioPageContextRoot>,
  );
}
