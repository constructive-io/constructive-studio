// @vitest-environment jsdom
import {
  createColumnLayout,
  createMemoryViewStorage,
  SheetsProvider,
  type SheetsConfig,
} from '@constructive-io/sheets';
import { createPostGraphileAdapter } from '@constructive-io/sheets/containers';
import assistant, {
  createAssistantService,
  requiresConfirmation,
  wrapPluginToolsForAssistant,
} from '@constructive-workspace/assistant';
import chrome from '@constructive-workspace/chrome';
import { createSheetsWorkspaceStore } from '@constructive-workspace/chrome/sheets';
import { pane, panesIn } from '@constructive-workspace/core';
import { usePageContext, type UsePageContextResult } from '@constructive-workspace/page-context';
import constructive, { constructiveOf } from '@constructive-workspace/plugin-constructive';
import sheets from '@constructive-workspace/plugin-sheets';
import storage from '@constructive-workspace/plugin-storage';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  StudioPageContextRoot,
  useStudioFormsPageContext,
  useStudioTablePageContext,
  useStudioWorkspacePageContext,
} from '../assistant-context.tsx';
import { createDemoBackend } from '../backend.ts';
import { TABLES } from '../dataset.ts';
import studio from '../extension.tsx';
import { studioQueryClient } from '../runtime.ts';
import { DEMO_DATABASE_ID } from '../storage.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function createStore() {
  const store = createSheetsWorkspaceStore({
    extensions: [chrome, constructive, sheets, storage, assistant, studio],
    sheet: pane('studio.grid'),
    services: {
      assistant: createAssistantService(),
    },
  });
  store.run('workspace.layout', { name: 'studio.workspace' });
  return store;
}

describe('Constructive Studio assistant & page-context wiring', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('registers live table, form, and workspace/file context and executes typed actions', async () => {
    const store = createStore();
    const backend = createDemoBackend('http://localhost:5173');
    const sheetsConfig: SheetsConfig = {
      adapter: createPostGraphileAdapter(),
      endpoint: 'demo://studio-test',
      databaseId: DEMO_DATABASE_ID,
      auth: { mode: 'embedded', getToken: () => null },
      execute: backend.execute,
      queryClient: studioQueryClient,
      views: createMemoryViewStorage(),
    };

    const drawers = {
      push: vi.fn(),
      pop: vi.fn(),
      replaceTop: vi.fn(),
      clear: vi.fn(),
    };

    let pageCtx!: UsePageContextResult;

    function Harness() {
      const client = constructiveOf(store);
      useStudioWorkspacePageContext({
        store,
        drawers,
        client,
        isLive: false,
        databaseId: DEMO_DATABASE_ID,
        storageEndpoint: null,
        formsOpen: false,
        filesOpen: false,
        activeTable: 'Project',
      });
      useStudioTablePageContext({
        table: 'Project',
        availableTables: TABLES.map((t) => t.name),
        columns: createColumnLayout(),
        isLive: false,
        databaseId: DEMO_DATABASE_ID,
      });
      useStudioFormsPageContext({
        tableName: 'project',
        availableTables: TABLES.map((t) => t.name),
        formSlug: '/forms/project',
        adapterMode: 'local',
      });
      pageCtx = usePageContext();
      return null;
    }

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    await act(async () => {
      root.render(
        <StudioPageContextRoot store={store}>
          <SheetsProvider config={sheetsConfig}>
            <Harness />
          </SheetsProvider>
        </StudioPageContextRoot>,
      );
    });

    const snapshot = pageCtx.scan();
    expect(snapshot.dom.scope.api).toBe('demo://studio');
    expect(snapshot.dom.scope.databaseId).toBe(DEMO_DATABASE_ID);
    expect(snapshot.plugins.map((p) => p.pluginId)).toEqual(
      expect.arrayContaining(['studio', 'studio-tables', 'studio-forms']),
    );

    const actionNames = pageCtx.actions.map((a) => a.name);
    expect(actionNames).toEqual(
      expect.arrayContaining([
        'studio_select_table',
        'forms_open_builder',
        'studio_toggle_files',
        'studio_open_card',
        'studio_close_cards',
        'studio_list_files',
        'studio_list_records',
        'studio_create_record',
        'studio_update_record',
        'studio_bulk_update_records',
        'studio_delete_records',
      ]),
    );

    // Reject nonexistent demo tables cleanly without switching views
    const missingTableResult = await pageCtx.invokeAction('forms_open_builder', {
      table: 'contacts',
    });
    expect((missingTableResult.content[0] as { text: string }).text).toContain('does not exist');
    expect(panesIn(store.getState().content).map((n) => n.kind)).not.toContain('studio.forms');

    // Execute table switch action
    await act(async () => {
      await pageCtx.invokeAction('studio_select_table', { table: 'Task' });
    });
    expect(
      panesIn(store.getState().content).find((n) => n.kind === 'studio.grid')?.context,
    ).toEqual({ table: 'Task' });

    // Execute Form Builder open action
    await act(async () => {
      await pageCtx.invokeAction('forms_open_builder', { table: 'Item' });
    });
    expect(panesIn(store.getState().content).map((n) => n.kind)).toContain('studio.forms');

    // Execute CardStack open & close actions
    await act(async () => {
      await pageCtx.invokeAction('studio_open_card', { card: 'file-picker' });
      await pageCtx.invokeAction('studio_close_cards', {});
    });
    expect(drawers.push).toHaveBeenCalledTimes(1);
    expect(drawers.clear).toHaveBeenCalledTimes(1);

    // Execute Storage listing action
    const filesResult = await pageCtx.invokeAction('studio_list_files', {});
    expect(filesResult.content[0]?.type).toBe('text');
    expect((filesResult.content[0] as { text: string }).text).toContain('bucket');

    // Execute live adapter read + create + update actions
    const listResult = await pageCtx.invokeAction('studio_list_records', {
      table: 'Project',
      limit: 5,
    });
    const listText = (listResult.content[0] as { text: string }).text;
    expect(listText).toContain('Project');
    expect(listText).toContain(`id=${backend.rows.Project![0]!.id}`);

    const initialCount = backend.rows.Project!.length;
    const createResult = await pageCtx.invokeAction('studio_create_record', {
      table: 'Project',
      data: { name: 'Assistant Created Project' },
    });
    expect((createResult.content[0] as { text: string }).text).toContain('Created record');
    expect(backend.rows.Project!.length).toBe(initialCount + 1);

    const createdId = backend.rows.Project![backend.rows.Project!.length - 1]!.id as string;
    await pageCtx.invokeAction('studio_update_record', {
      table: 'Project',
      id: createdId,
      patch: { name: 'Assistant Renamed Project' },
    });
    expect(backend.rows.Project!.find((r) => r.id === createdId)?.name).toBe(
      'Assistant Renamed Project',
    );

    // Require explicit table on bulk update and delete
    const missingBulkTable = await pageCtx.invokeAction('studio_bulk_update_records', {
      ids: [createdId],
      patch: { name: 'Ignored' },
    });
    expect((missingBulkTable.content[0] as { text: string }).text).toContain('explicit `table`');

    // Respect AbortSignal cancellation before batch writes
    const abortController = new AbortController();
    abortController.abort();
    const abortedBatch = await pageCtx.invokeAction(
      'studio_bulk_update_records',
      { table: 'Project', ids: [createdId], patch: { name: 'Should Not Apply' } },
      { signal: abortController.signal },
    );
    expect((abortedBatch.content[0] as { text: string }).text).toContain('Stopped bulk update');
    expect(backend.rows.Project!.find((r) => r.id === createdId)?.name).toBe(
      'Assistant Renamed Project',
    );

    // Report committed IDs and refresh grid on partial batch failure
    const invalidateSpy = vi.spyOn(studioQueryClient, 'invalidateQueries');
    const partialBatch = await pageCtx.invokeAction('studio_bulk_update_records', {
      table: 'Project',
      ids: [createdId, '00000000-0000-4000-8000-000000000999'],
      patch: { name: 'Partially Committed' },
    });
    expect((partialBatch.content[0] as { text: string }).text).toContain('Committed 1 record');
    expect((partialBatch.content[0] as { text: string }).text).toContain(createdId);
    expect(invalidateSpy).toHaveBeenCalled();
    invalidateSpy.mockRestore();

    // Verify destructive and bulk actions require explicit confirmation
    const deleteAction = pageCtx.actions.find((a) => a.name === 'studio_delete_records')!;
    const bulkAction = pageCtx.actions.find((a) => a.name === 'studio_bulk_update_records')!;
    const readAction = pageCtx.actions.find((a) => a.name === 'studio_list_records')!;
    expect(requiresConfirmation(deleteAction, { ids: [createdId] })).toBe(true);
    expect(requiresConfirmation(bulkAction, { ids: [createdId, 'other'], patch: { name: 'x' } })).toBe(
      true,
    );
    expect(requiresConfirmation(readAction, {})).toBe(false);

    // Wrapped tools attach decision schema and block cancelled deletes
    const wrapped = wrapPluginToolsForAssistant(pageCtx.actions);
    const wrappedDelete = wrapped.find((tool) => tool.name === 'studio_delete_records')!;
    expect(wrappedDelete.decision).toBeDefined();

    const cancelled = await wrappedDelete.execute(
      'tc-cancel',
      { table: 'Project', ids: [createdId] },
      { approved: false, reason: 'User declined' },
    );
    expect((cancelled.content[0] as { text: string }).text).toContain('Cancelled');
    expect(backend.rows.Project!.some((r) => r.id === createdId)).toBe(true);

    const approved = await wrappedDelete.execute(
      'tc-approve',
      { table: 'Project', ids: [createdId] },
      { approved: true },
    );
    expect((approved.content[0] as { text: string }).text).toContain('Deleted 1 record');
    expect(backend.rows.Project!.some((r) => r.id === createdId)).toBe(false);

    // Verify RLS guard when requireSignedInForWrites is enabled
    const rlsWrapped = wrapPluginToolsForAssistant(pageCtx.actions, {
      requireSignedInForWrites: true,
      getSession: () => ({ signedIn: false }),
    });
    const rlsCreate = rlsWrapped.find((tool) => tool.name === 'studio_create_record')!;
    const blocked = await rlsCreate.execute(
      'tc-rls',
      { table: 'Project', data: { name: 'Blocked' } },
      undefined,
    );
    expect((blocked.content[0] as { text: string }).text).toContain('Sign in before running');
  });
});
