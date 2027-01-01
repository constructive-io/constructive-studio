import {
  useSheetsContext,
  useSheetsMeta,
  type AdapterTableContext,
  type SheetsColumnLayout,
} from '@constructive-io/sheets';
import type { useWorkspaceDrawers } from '@constructive-workspace/chrome/sheets';
import type { WorkspaceStore } from '@constructive-workspace/core';
import {
  PageContextProvider,
  useRegisterPluginContext,
  type PluginContextAction,
} from '@constructive-workspace/page-context';
import { useConstructive, type Constructive } from '@constructive-workspace/plugin-constructive';
import { createStorage } from '@constructive-workspace/plugin-storage';
import { useMemo, type ReactNode } from 'react';

import { createConnectCardSpec } from './connect-card.tsx';
import { TABLES } from './dataset.ts';
import { createFilePickerCardSpec } from './file-picker.tsx';
import { studioQueryClient } from './runtime.ts';
import { createSettingsCardSpec } from './settings-card.tsx';
import { DEMO_DATABASE_ID, getDemoStorage } from './storage.ts';
import { createThemePickerCardSpec } from './theme-picker-card.tsx';

function formatListedRows(rows: readonly Record<string, unknown>[]): string {
  if (rows.length === 0) return 'No records found.';
  return rows
    .map((row, index) => {
      const entries = Object.entries(row)
        .filter(([, value]) => value !== undefined)
        .slice(0, 8)
        .map(([key, value]) => {
          const serialized =
            typeof value === 'string'
              ? value.length > 80
                ? `${value.slice(0, 77)}...`
                : value
              : JSON.stringify(value);
          return `${key}=${serialized}`;
        });
      return `${index + 1}. ${entries.join(', ')}`;
    })
    .join('\n');
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function findMatchingTableName(input: string, candidates: readonly string[]): string | null {
  const normalized = input.trim().toLowerCase();
  if (!normalized) return null;
  const exact = candidates.find((name) => name.toLowerCase() === normalized);
  if (exact) return exact;
  const snakeNormalized = normalized.replace(/-/g, '_');
  const bySnake = candidates.find(
    (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase() === snakeNormalized,
  );
  if (bySnake) return bySnake;
  if (snakeNormalized.endsWith('s')) {
    const singular = snakeNormalized.slice(0, -1);
    const bySingular = candidates.find(
      (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase() === singular,
    );
    if (bySingular) return bySingular;
  }
  return null;
}

function resolveTableName(input: string, candidates: readonly string[]): string {
  return findMatchingTableName(input, candidates) ?? input.trim();
}

export function StudioPageContextRoot({
  store,
  children,
}: {
  store: WorkspaceStore;
  children: ReactNode;
}) {
  const { apis } = useConstructive(store);
  const dataApi = apis.find((api) => api.name === 'api');
  const databaseId =
    typeof dataApi?.metadata?.databaseId === 'string'
      ? dataApi.metadata.databaseId
      : DEMO_DATABASE_ID;
  const scope = useMemo(
    () => ({
      api: dataApi?.url ?? 'demo://studio',
      databaseId,
    }),
    [dataApi?.url, databaseId],
  );

  return (
    <PageContextProvider scope={scope} className="h-full">
      {children}
    </PageContextProvider>
  );
}

export interface StudioWorkspacePageContextOptions {
  store: WorkspaceStore;
  drawers: ReturnType<typeof useWorkspaceDrawers>;
  client: Constructive;
  isLive: boolean;
  databaseId: string | null;
  storageEndpoint: { url: string; headers: Record<string, string> } | null;
  formsOpen: boolean;
  filesOpen: boolean;
  activeTable: string;
}

export function useStudioWorkspacePageContext({
  store,
  drawers,
  client,
  isLive,
  databaseId,
  storageEndpoint,
  formsOpen,
  filesOpen,
  activeTable,
}: StudioWorkspacePageContextOptions): void {
  const state = useMemo(
    () => ({
      view: formsOpen ? 'forms' : 'tables',
      filesOpen,
      mode: isLive ? 'live' : 'demo',
      databaseId: databaseId ?? DEMO_DATABASE_ID,
      storageEndpoint: storageEndpoint?.url ?? (isLive ? null : 'demo://storage'),
      activeTable,
    }),
    [activeTable, databaseId, filesOpen, formsOpen, isLive, storageEndpoint?.url],
  );

  const actions = useMemo<readonly PluginContextAction[]>(() => {
    const demoNames = TABLES.map((table) => table.name);
    const list: PluginContextAction[] = [
      {
        name: 'studio_select_table',
        label: 'Switch Table',
        description: 'Open a table in the Tables spreadsheet view.',
        effect: 'read',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              description: 'Table name to open (e.g. Item, Project, Contact).',
            },
          },
          required: ['table'],
        },
        execute(params) {
          const requested = asString(params.table);
          if (!requested) {
            return 'Provide a table name to open.';
          }
          const resolved = isLive
            ? requested
            : findMatchingTableName(requested, demoNames);
          if (!resolved) {
            return `Table "${requested}" does not exist. Available tables: ${demoNames.join(', ')}.`;
          }
          store.run('studio.openTable', { table: resolved });
          return {
            text: `Switched Tables view to "${resolved}".`,
            details: { table: resolved },
          };
        },
      },
      {
        name: 'forms_open_builder',
        label: 'Open Form Builder',
        description: 'Open the per-table Form Builder view, optionally targeting a table.',
        effect: 'read',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              description: 'Optional table name to bind the form to.',
            },
          },
        },
        execute(params) {
          const requested = asString(params.table);
          if (requested) {
            const resolved = isLive
              ? requested
              : findMatchingTableName(requested, demoNames);
            if (!resolved) {
              return `Table "${requested}" does not exist. Available tables: ${demoNames.join(', ')}.`;
            }
            store.run('studio.openTable', { table: resolved });
            store.run('studio.forms');
            return {
              text: `Opened Form Builder for "${resolved}".`,
              details: { table: resolved },
            };
          }
          if (!formsOpen) {
            store.run('studio.forms');
          }
          return {
            text: `Opened Form Builder for "${activeTable}".`,
            details: { table: activeTable },
          };
        },
      },
      {
        name: 'studio_toggle_files',
        label: 'Toggle Files Browser',
        description: 'Show or hide the side-by-side Storage Files browser pane.',
        effect: 'read',
        parameters: {
          type: 'object',
          properties: {
            open: {
              type: 'boolean',
              description: 'Pass true to show or false to hide; omit to toggle.',
            },
          },
        },
        execute(params) {
          const desired = typeof params.open === 'boolean' ? params.open : !filesOpen;
          if (desired !== filesOpen) {
            store.run('studio.files');
          }
          return {
            text: desired ? 'Opened the Files browser.' : 'Closed the Files browser.',
            details: { filesOpen: desired },
          };
        },
      },
      {
        name: 'studio_open_card',
        label: 'Open CardStack Drawer',
        description:
          'Open a Constructive Studio CardStack drawer: file-picker, theme-picker, settings, or connect.',
        effect: 'read',
        parameters: {
          type: 'object',
          properties: {
            card: {
              type: 'string',
              enum: ['file-picker', 'theme-picker', 'settings', 'connect'],
              description: 'Which CardStack drawer to open.',
            },
          },
          required: ['card'],
        },
        execute(params) {
          const card = asString(params.card);
          switch (card) {
            case 'file-picker':
              drawers.push(
                createFilePickerCardSpec({
                  client: isLive ? client : null,
                  storageEndpoint,
                  databaseId,
                }),
              );
              return { text: 'Opened the File Picker card.', details: { card } };
            case 'theme-picker':
              drawers.push(createThemePickerCardSpec());
              return { text: 'Opened the Theme Picker card.', details: { card } };
            case 'settings':
              drawers.push(createSettingsCardSpec(store));
              return { text: 'Opened the Studio Settings card.', details: { card } };
            case 'connect':
              drawers.push(createConnectCardSpec(store));
              return { text: 'Opened the Connect Database card.', details: { card } };
            default:
              return 'Unknown card. Choose one of: file-picker, theme-picker, settings, connect.';
          }
        },
      },
      {
        name: 'studio_close_cards',
        label: 'Close Open Cards',
        description: 'Close all open CardStack drawers.',
        effect: 'read',
        parameters: {
          type: 'object',
          properties: {},
        },
        execute() {
          drawers.clear();
          return { text: 'Closed all open CardStack cards.', details: { cleared: true } };
        },
      },
      {
        name: 'studio_list_files',
        label: 'List Storage Buckets and Files',
        description:
          'List buckets (and optionally files inside a bucket) from the dedicated Storage API.',
        effect: 'read',
        parameters: {
          type: 'object',
          properties: {
            bucketKey: {
              type: 'string',
              description: 'Optional bucket key to list files from.',
            },
          },
        },
        async execute(params) {
          const activeDbId = databaseId ?? DEMO_DATABASE_ID;
          const storage =
            isLive && storageEndpoint
              ? createStorage({
                  request: client.request.bind(client),
                  authName: () => client.sessionFor('storage')?.api ?? 'auth',
                  apiName: 'storage',
                })
              : getDemoStorage();
          const buckets = await storage.listBuckets(activeDbId);
          const bucketKey = asString(params.bucketKey);
          if (bucketKey) {
            const target = buckets.find((b) => b.key === bucketKey);
            if (!target) {
              return `Bucket "${bucketKey}" not found. Available buckets: ${buckets.map((b) => b.key).join(', ') || 'none'}.`;
            }
            const files = await storage.listFiles(activeDbId, target.id);
            return {
              text: `Bucket "${target.key}" has ${files.length} file(s): ${files.slice(0, 10).map((f) => f.filename ?? f.key).join(', ') || 'empty'}.`,
              details: {
                bucket: target.key,
                count: files.length,
                files: files.map((f) => ({
                  id: f.id,
                  key: f.key,
                  filename: f.filename,
                  mimeType: f.mimeType,
                  size: f.size,
                })),
              },
            };
          }
          return {
            text: `Storage has ${buckets.length} bucket(s): ${buckets.map((b) => `${b.key} (${b.isPublic ? 'public' : 'private'})`).join(', ') || 'none'}.`,
            details: {
              buckets: buckets.map((b) => ({
                id: b.id,
                key: b.key,
                isPublic: b.isPublic,
              })),
            },
          };
        },
      },
    ];
    return list;
  }, [activeTable, client, databaseId, drawers, filesOpen, formsOpen, isLive, storageEndpoint, store]);

  useRegisterPluginContext({
    id: 'studio:workspace',
    pluginId: 'studio',
    label: 'Workspace & Files',
    state,
    actions,
  });
}

export interface StudioTablePageContextOptions {
  table: string;
  availableTables: readonly string[];
  columns: SheetsColumnLayout;
  isLive: boolean;
  databaseId: string | null;
}

export function useStudioTablePageContext({
  table,
  availableTables,
  columns,
  isLive,
  databaseId,
}: StudioTablePageContextOptions): void {
  const sheetsCtx = useSheetsContext();
  const meta = useSheetsMeta();

  const availableTablesKey = availableTables.join('\0');
  const hiddenColumnsKey = columns.hidden.join('\0');

  const state = useMemo(
    () => ({
      activeTable: table,
      selectedTable: table,
      availableTables: availableTablesKey ? availableTablesKey.split('\0') : [],
      mode: isLive ? 'live' : 'demo',
      databaseId: databaseId ?? DEMO_DATABASE_ID,
      hiddenColumns: hiddenColumnsKey ? hiddenColumnsKey.split('\0') : [],
      rowHeight: columns.rowHeight,
      frozenCount: columns.frozenCount,
    }),
    [availableTablesKey, columns.frozenCount, columns.rowHeight, databaseId, hiddenColumnsKey, isLive, table],
  );

  const actions = useMemo<readonly PluginContextAction[]>(() => {
    const candidates = availableTablesKey ? availableTablesKey.split('\0') : [];
    const resolveContext = async (requestedTable?: string): Promise<AdapterTableContext> => {
      const targetName = requestedTable
        ? resolveTableName(requestedTable, candidates)
        : table;
      const metaData =
        meta.data ?? (await sheetsCtx.config.adapter.fetchMeta(sheetsCtx.execute));
      const model = await sheetsCtx.config.adapter.fetchTableModel(
        sheetsCtx.execute,
        metaData,
        targetName,
      );
      return { model, tableName: targetName };
    };

    const list: PluginContextAction[] = [
      {
        name: 'studio_list_records',
        label: 'List Table Records',
        description:
          'Read records from the active table (or a specified table) under the current user session and RLS.',
        effect: 'read',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              description: 'Optional table name; defaults to the active table.',
            },
            limit: {
              type: 'number',
              description: 'Maximum rows to return (default 10, max 50).',
            },
          },
        },
        async execute(params) {
          const ctx = await resolveContext(asString(params.table));
          const rawLimit = typeof params.limit === 'number' ? params.limit : 10;
          const limit = Math.max(1, Math.min(50, Math.floor(rawLimit)));
          const result = await sheetsCtx.config.adapter.listRows(
            ctx,
            { limit },
            sheetsCtx.execute,
          );
          const header = `Loaded ${result.rows.length} record(s) from "${ctx.tableName}"${
            typeof result.totalCount === 'number' ? ` (total: ${result.totalCount})` : ''
          }.`;
          const rowsText = formatListedRows(result.rows as Record<string, unknown>[]);
          return {
            text: `${header}\n${rowsText}`,
            details: {
              table: ctx.tableName,
              totalCount: result.totalCount,
              rows: result.rows,
            },
          };
        },
      },
      {
        name: 'studio_create_record',
        label: 'Create Record',
        description:
          'Create a new record in the active table (or a specified table) under the signed-in user session and RLS.',
        effect: 'write',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              description: 'Optional table name; defaults to the active table.',
            },
            data: {
              type: 'object',
              description: 'Column values for the new record.',
            },
          },
          required: ['data'],
        },
        async execute(params) {
          const data = asRecord(params.data);
          if (!data || Object.keys(data).length === 0) {
            return 'Provide a non-empty `data` object for the new record.';
          }
          const ctx = await resolveContext(asString(params.table));
          const created = await sheetsCtx.config.adapter.createRow(
            ctx,
            data,
            sheetsCtx.execute,
          );
          await studioQueryClient.invalidateQueries();
          return {
            text: `Created record in "${ctx.tableName}".`,
            details: { table: ctx.tableName, record: created },
          };
        },
      },
      {
        name: 'studio_update_record',
        label: 'Update Record',
        description:
          'Update a single record by primary key ID in the active table (or a specified table) under user RLS.',
        effect: 'write',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              description: 'Optional table name; defaults to the active table.',
            },
            id: {
              type: 'string',
              description: 'Primary key ID of the record to update.',
            },
            patch: {
              type: 'object',
              description: 'Column values to update.',
            },
          },
          required: ['id', 'patch'],
        },
        async execute(params) {
          const id = asString(params.id);
          const patch = asRecord(params.patch);
          if (!id || !patch || Object.keys(patch).length === 0) {
            return 'Provide both `id` and a non-empty `patch` object.';
          }
          const ctx = await resolveContext(asString(params.table));
          const updated = await sheetsCtx.config.adapter.updateRow(
            ctx,
            id,
            patch,
            sheetsCtx.execute,
          );
          await studioQueryClient.invalidateQueries();
          return {
            text: `Updated record "${id}" in "${ctx.tableName}".`,
            details: { table: ctx.tableName, id, record: updated },
          };
        },
      },
      {
        name: 'studio_bulk_update_records',
        label: 'Bulk Update Records',
        description:
          'Bulk update multiple records by ID with the same patch under user RLS (requires confirmation). Always specify the target table explicitly.',
        effect: 'write',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              description: 'Target table name (required so confirmation is bound to a specific table).',
            },
            ids: {
              type: 'array',
              items: { type: 'string' },
              description: 'Primary key IDs of the records to update.',
            },
            patch: {
              type: 'object',
              description: 'Column values to apply to every selected record.',
            },
          },
          required: ['table', 'ids', 'patch'],
        },
        async execute(params, execCtx) {
          const targetTable = asString(params.table);
          if (!targetTable) {
            return 'Provide an explicit `table` name for bulk updates so confirmation targets the intended table.';
          }
          const ids = asStringArray(params.ids);
          const patch = asRecord(params.patch);
          if (ids.length === 0 || !patch || Object.keys(patch).length === 0) {
            return 'Provide a non-empty `ids` array and a non-empty `patch` object.';
          }
          const ctx = await resolveContext(targetTable);
          const updatedIds: string[] = [];
          let stopped = false;
          let failedId: string | null = null;
          let failureMessage: string | null = null;
          try {
            for (const id of ids) {
              if (execCtx?.signal?.aborted) {
                stopped = true;
                break;
              }
              try {
                await sheetsCtx.config.adapter.updateRow(ctx, id, patch, sheetsCtx.execute);
                updatedIds.push(id);
              } catch (err) {
                failedId = id;
                failureMessage = err instanceof Error ? err.message : String(err);
                break;
              }
            }
          } finally {
            if (updatedIds.length > 0) {
              await studioQueryClient.invalidateQueries();
            }
          }
          if (failedId) {
            const remainingIds = ids.slice(updatedIds.length + 1);
            return {
              text: `Bulk update failed on "${failedId}" in "${ctx.tableName}" (${failureMessage}). Committed ${updatedIds.length} record(s): ${updatedIds.join(', ') || 'none'}.`,
              details: {
                table: ctx.tableName,
                updatedIds,
                failedId,
                remainingIds,
                error: failureMessage,
              },
            };
          }
          if (stopped) {
            const remainingIds = ids.slice(updatedIds.length);
            return {
              text: `Stopped bulk update in "${ctx.tableName}" after ${updatedIds.length} record(s): ${updatedIds.join(', ') || 'none'}. Skipped ${remainingIds.length} record(s).`,
              details: { table: ctx.tableName, updatedIds, remainingIds, stopped: true },
            };
          }
          return {
            text: `Bulk updated ${updatedIds.length} record(s) in "${ctx.tableName}".`,
            details: { table: ctx.tableName, updatedIds },
          };
        },
      },
      {
        name: 'studio_delete_records',
        label: 'Delete Records',
        description:
          'Delete one or more records by primary key ID from a specified table under user RLS (requires confirmation). Always specify the target table explicitly.',
        effect: 'destructive',
        parameters: {
          type: 'object',
          properties: {
            table: {
              type: 'string',
              description: 'Target table name (required so confirmation is bound to a specific table).',
            },
            ids: {
              type: 'array',
              items: { type: 'string' },
              description: 'Primary key IDs of the records to delete.',
            },
          },
          required: ['table', 'ids'],
        },
        async execute(params, execCtx) {
          const targetTable = asString(params.table);
          if (!targetTable) {
            return 'Provide an explicit `table` name for deletes so confirmation targets the intended table.';
          }
          const ids = asStringArray(params.ids);
          const singleId = asString(params.id);
          const targets = ids.length > 0 ? ids : singleId ? [singleId] : [];
          if (targets.length === 0) {
            return 'Provide at least one record ID in `ids` to delete.';
          }
          const ctx = await resolveContext(targetTable);
          const deletedIds: string[] = [];
          let stopped = false;
          let failedId: string | null = null;
          let failureMessage: string | null = null;
          try {
            for (const id of targets) {
              if (execCtx?.signal?.aborted) {
                stopped = true;
                break;
              }
              try {
                await sheetsCtx.config.adapter.deleteRow(ctx, id, sheetsCtx.execute);
                deletedIds.push(id);
              } catch (err) {
                failedId = id;
                failureMessage = err instanceof Error ? err.message : String(err);
                break;
              }
            }
          } finally {
            if (deletedIds.length > 0) {
              await studioQueryClient.invalidateQueries();
            }
          }
          if (failedId) {
            const remainingIds = targets.slice(deletedIds.length + 1);
            return {
              text: `Delete failed on "${failedId}" in "${ctx.tableName}" (${failureMessage}). Deleted ${deletedIds.length} record(s): ${deletedIds.join(', ') || 'none'}.`,
              details: {
                table: ctx.tableName,
                deletedIds,
                failedId,
                remainingIds,
                error: failureMessage,
              },
            };
          }
          if (stopped) {
            const remainingIds = targets.slice(deletedIds.length);
            return {
              text: `Stopped delete in "${ctx.tableName}" after ${deletedIds.length} record(s): ${deletedIds.join(', ') || 'none'}. Skipped ${remainingIds.length} record(s).`,
              details: { table: ctx.tableName, deletedIds, remainingIds, stopped: true },
            };
          }
          return {
            text: `Deleted ${deletedIds.length} record(s) from "${ctx.tableName}".`,
            details: { table: ctx.tableName, deletedIds },
          };
        },
      },
    ];
    return list;
  }, [availableTablesKey, meta.data, sheetsCtx.config.adapter, sheetsCtx.execute, table]);

  useRegisterPluginContext({
    id: 'studio:tables',
    pluginId: 'studio-tables',
    label: 'Tables',
    state,
    actions,
  });
}

export interface StudioFormsPageContextOptions {
  tableName: string;
  availableTables: readonly string[];
  formSlug?: string;
  formPageId?: string;
  adapterMode: 'live' | 'local';
}

export function useStudioFormsPageContext({
  tableName,
  availableTables,
  formSlug,
  formPageId,
  adapterMode,
}: StudioFormsPageContextOptions): void {
  const availableTablesKey = availableTables.join('\0');
  const state = useMemo(
    () => ({
      activeTable: tableName,
      selectedTable: tableName,
      availableTables: availableTablesKey ? availableTablesKey.split('\0') : [],
      formSlug: formSlug ?? null,
      formPageId: formPageId ?? null,
      adapterMode,
    }),
    [adapterMode, availableTablesKey, formPageId, formSlug, tableName],
  );

  useRegisterPluginContext({
    id: 'studio:forms',
    pluginId: 'studio-forms',
    label: 'Forms',
    state,
  });
}
