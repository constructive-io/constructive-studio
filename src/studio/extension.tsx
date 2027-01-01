import {
  API_VERSION,
  allPanes,
  arg,
  column,
  defineCommand,
  defineExtension,
  definePane,
  fixed,
  flex,
  idsIn,
  insertBeside,
  pane,
  panesIn,
  row,
  updateNode,
  updatePane,
  withIds,
  type ContentRoot,
} from '@constructive-workspace/core';
import { lazy } from 'react';

import { TABLES } from './dataset.ts';

export type StudioContext = { table?: string };

const isPrimaryPane = (kind: string) => kind === 'studio.grid' || kind === 'studio.forms';

const files = defineCommand({
  title: 'Show or hide the Files browser beside the workspace',
  run(store) {
    store.update((state) => {
      if (!state.content) return state;
      const panes = panesIn(state.content);
      const open = panes.find((node) => node.kind === 'storage.browser');
      const primary = panes.find((node) => isPrimaryPane(node.kind));
      if (open) {
        const content = updateNode(state.content, open.id, () => null) as ContentRoot | null;
        const restored =
          primary && content
            ? (updateNode(content, primary.id, (node) => ({ ...node, size: flex(5) })) as ContentRoot)
            : content;
        return { ...state, content: restored, focus: primary?.id ?? null };
      }
      if (!primary) return state;
      const taken = idsIn(state);
      const added = withIds(
        { type: 'pane', kind: 'storage.browser', context: {}, size: flex(2), frame: 'none' },
        taken,
      );
      const inserted = insertBeside(state.content, primary.id, added, 'row', taken);
      const content = updateNode(inserted, primary.id, (node) => ({
        ...node,
        size: flex(3),
      })) as ContentRoot;
      return { ...state, content, focus: added.id };
    });
  },
});

const forms = defineCommand({
  title: 'Toggle per-table Form Builder view',
  run(store) {
    store.update((state) => {
      if (!state.content) return state;
      const panes = panesIn(state.content);
      const primary = panes.find((node) => isPrimaryPane(node.kind));
      if (!primary) return state;
      const nextKind = primary.kind === 'studio.forms' ? 'studio.grid' : 'studio.forms';
      const content = updateNode(state.content, primary.id, (node) => ({
        ...node,
        kind: nextKind,
      })) as ContentRoot;
      return { ...state, content, focus: primary.id };
    });
  },
});

const openTable = defineCommand({
  title: 'Jump to a table',
  args: {
    table: arg
      .string()
      .options(() => TABLES.map((table) => table.name)),
  },
  run(store, { table }) {
    store.update((state) => {
      let next = allPanes(state)
        .filter((node) => node.kind.startsWith('studio.'))
        .reduce(
          (acc, node) =>
            updatePane(acc, node.id, (current) => ({ ...current, context: { table } })),
          state,
        );
      if (!next.content) return next;
      const formsPane = panesIn(next.content).find((node) => node.kind === 'studio.forms');
      if (formsPane) {
        const content = updateNode(next.content, formsPane.id, (node) => ({
          ...node,
          kind: 'studio.grid',
        })) as ContentRoot;
        next = { ...next, content, focus: formsPane.id };
      }
      return next;
    });
  },
});

const openPalette = defineCommand({
  title: 'Open command palette',
  run(store) {
    const isStudio = panesIn(store.getState().content).some((node) =>
      node.kind.startsWith('studio.'),
    );
    store.run('workspace.overlay', { kind: isStudio ? 'studio.palette' : 'chrome.palette' });
  },
});

/**
 * Constructive Studio 4-plugin data core:
 * Tables (spreadsheet + peeking Record card + CSV import/upsert),
 * Forms (FormBuilderStudio with createSitePageFormAdapter for /forms/<slug>),
 * Files (StorageBrowser + FilePickerDrawer on dedicated Storage API),
 * Settings (Theme Picker + org/user preferences).
 */
export default defineExtension({
  id: 'studio',
  apiVersion: API_VERSION,
  panes: {
    toolbar: definePane<StudioContext>({
      title: 'Studio toolbar',
      initialContext: {},
      frame: 'none',
      Visual: lazy(() => import('./panes.tsx').then((module) => ({ default: module.StudioToolbar }))),
    }),
    grid: definePane<StudioContext>({
      title: 'Tables',
      description: 'Browse and edit records in a spreadsheet with peeking record cards',
      initialContext: {},
      frame: 'none',
      Visual: lazy(() => import('./panes.tsx').then((module) => ({ default: module.StudioGrid }))),
    }),
    forms: definePane<StudioContext>({
      title: 'Forms',
      description: 'Build and publish per-table forms at /forms/<slug>',
      initialContext: {},
      frame: 'none',
      Visual: lazy(() => import('./forms-pane.tsx').then((module) => ({ default: module.StudioForms }))),
    }),
    palette: definePane({
      title: 'Command palette',
      initialContext: {},
      frame: 'none',
      internal: true,
      single: true,
      Visual: lazy(() => import('./palette.tsx').then((module) => ({ default: module.StudioPalette }))),
    }),
  },
  commands: { files, forms, openTable, palette: openPalette },
  keys: [
    {
      key: 'mod+k',
      command: 'studio.palette',
    },
  ],
  layouts: {
    workspace: {
      title: 'Constructive Studio',
      build: () =>
        column(
          pane('studio.toolbar', {
            id: 'studio-toolbar',
            size: fixed(52),
            targetable: false,
            closeable: false,
          }),
          row(
            pane('studio.grid', { id: 'studio-grid', size: flex(5) }),
            pane('assistant.panel', {
              id: 'studio-assistant',
              size: flex(2),
              context: { collapsed: false },
            }),
          ),
        ),
    },
  },
});
