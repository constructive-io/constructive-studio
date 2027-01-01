import assistant, { createAssistantService } from '@constructive-workspace/assistant';
import chrome from '@constructive-workspace/chrome';
import { createSheetsWorkspaceStore } from '@constructive-workspace/chrome/sheets';
import { pane, panesIn } from '@constructive-workspace/core';
import constructive from '@constructive-workspace/plugin-constructive';
import sheets from '@constructive-workspace/plugin-sheets';
import storage from '@constructive-workspace/plugin-storage';
import { describe, expect, it } from 'vitest';

import studio from '../extension.tsx';

describe('Constructive Studio data core and assistant workspace', () => {
  const createTestStore = () => {
    const store = createSheetsWorkspaceStore({
      extensions: [chrome, constructive, sheets, storage, assistant, studio],
      sheet: pane('studio.grid'),
      services: {
        assistant: createAssistantService(),
      },
    });
    store.run('workspace.layout', { name: 'studio.workspace' });
    return store;
  };

  it('boots with Tables toolbar, grid, and Assistant panel, excluding admin panes', () => {
    const store = createTestStore();
    const kinds = panesIn(store.getState().content).map((node) => node.kind);
    expect(kinds).toEqual(['studio.toolbar', 'studio.grid', 'assistant.panel']);
    expect(kinds).not.toContain('constructive.apis');
    expect(kinds).not.toContain('studio.schema');
    expect(store.registry.panes.has('studio.schema')).toBe(false);
    expect(store.registry.panes.has('studio.sites')).toBe(false);
  });

  it('toggles per-table Forms, side-by-side Files browser, and collapsible Assistant panel', () => {
    const store = createTestStore();

    store.run('studio.forms');
    expect(panesIn(store.getState().content).map((node) => node.kind)).toContain('studio.forms');

    store.run('studio.files');
    expect(panesIn(store.getState().content).map((node) => node.kind)).toContain('storage.browser');

    store.run('assistant.toggle');
    const collapsedPane = panesIn(store.getState().content).find(
      (node) => node.kind === 'assistant.panel',
    );
    expect((collapsedPane?.context as { collapsed?: boolean } | undefined)?.collapsed).toBe(true);

    store.run('assistant.toggle');
    const expandedPane = panesIn(store.getState().content).find(
      (node) => node.kind === 'assistant.panel',
    );
    expect((expandedPane?.context as { collapsed?: boolean } | undefined)?.collapsed).toBe(false);

    store.run('studio.openTable', { table: 'Project' });
    const panes = panesIn(store.getState().content);
    expect(panes.map((node) => node.kind)).toContain('studio.grid');
    expect(panes.find((node) => node.kind === 'studio.grid')?.context).toEqual({
      table: 'Project',
    });
  });
});
