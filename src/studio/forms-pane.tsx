import { FormBuilderStudio } from '@constructive-forms/builder';
import {
  createMarkdownFormRegistry,
  type MarkdownImageSelection,
} from '@constructive-forms/markdown';
import { postgisFormFieldRegistry } from '@constructive-forms/postgis';
import { defaultBlockRegistry, RelationPickerBlock } from '@constructive-io/blocks-ui';
import { createConstructiveMarkdownImageAdapter } from '@constructive-io/blocks-ui/connected';
import { isSystemTable } from '@constructive-io/data';
import { SheetsProvider, useSheetsMeta } from '@constructive-io/sheets';
import { toast } from '@constructive-io/ui/toast';
import { useWorkspaceDrawers } from '@constructive-workspace/chrome/sheets';
import type { PaneProps } from '@constructive-workspace/core';
import { pageContext } from '@constructive-workspace/page-context';
import { useConstructive } from '@constructive-workspace/plugin-constructive';
import { createStorage } from '@constructive-workspace/plugin-storage';
import {
  composeRegistry,
  mergeReactFormFieldRegistries,
  toBlockRegistry,
  type BlockProps,
} from 'blocks-renderer';
import type { UIDocument } from 'blocks-schema';
import type { MetaTable } from 'meta-to-blocks';
import { useCallback, useMemo } from 'react';

import { useStudioFormsPageContext } from './assistant-context.tsx';
import { readStudioEnv, resolveDedicatedStorageEndpoint } from './config.ts';
import { TABLES } from './dataset.ts';
import type { StudioContext } from './extension.tsx';
import { createFilePickerCardSpec } from './file-picker.tsx';
import { createStudioFormPageAdapter, rememberLiveFormRoute } from './form-adapter.ts';
import { buildLiveSheetsConfig } from './panes.tsx';
import {
  createStorageTransportFromPlugin,
  DEMO_META_TABLES,
  getDemoMarkdownImageAdapter,
  sqlTableName,
} from './runtime.ts';

function resolveTargetTable(props: BlockProps['props']): string | undefined {
  if (typeof props.targetTable === 'string' && props.targetTable.trim()) {
    return props.targetTable;
  }
  const relation = props.relation;
  if (relation && typeof relation === 'object' && 'table' in relation) {
    const table = (relation as { table?: unknown }).table;
    if (typeof table === 'string' && table.trim()) return table;
  }
  return undefined;
}

function getDemoRelationOptions(targetTable?: string) {
  if (!targetTable) return [];
  const normalized = targetTable.trim().toLowerCase();
  const table = TABLES.find(
    (entry) =>
      entry.name.toLowerCase() === normalized || sqlTableName(entry.name) === normalized,
  );
  if (!table) return [];
  return table.rows
    .map((row) => {
      const value = typeof row.id === 'string' ? row.id : '';
      const label =
        (typeof row.name === 'string' && row.name) ||
        (typeof row.title === 'string' && row.title) ||
        (typeof row.email === 'string' && row.email) ||
        value;
      return value ? { value, label } : null;
    })
    .filter((item): item is { value: string; label: string } => item !== null);
}

function StudioRelationPickerBlock(blockProps: BlockProps) {
  const targetTable = resolveTargetTable(blockProps.props);
  const existingOptions = Array.isArray(blockProps.props.options)
    ? blockProps.props.options
    : undefined;
  const options =
    existingOptions && existingOptions.length > 0
      ? existingOptions
      : getDemoRelationOptions(targetTable);
  return (
    <RelationPickerBlock
      {...blockProps}
      props={{
        ...blockProps.props,
        options,
      }}
    />
  );
}

export const TABLE_FORM_LINKS_KEY = 'constructive-studio:table-form-links:v2';

export interface SavedTableFormLink {
  id: string;
  slug: string;
}

export function buildTableFormScopeKey(scope: string, tableName: string): string {
  return `${scope}::${tableName.toLowerCase()}`;
}

export function readSavedTableFormLink(
  scope: string,
  tableName?: string,
): SavedTableFormLink | null {
  if (!tableName) return null;
  try {
    const raw = globalThis.localStorage?.getItem(TABLE_FORM_LINKS_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, SavedTableFormLink>;
    const entry = map[buildTableFormScopeKey(scope, tableName)];
    return entry && typeof entry.id === 'string' && typeof entry.slug === 'string' ? entry : null;
  } catch {
    return null;
  }
}

export function writeSavedTableFormLink(
  scope: string,
  tableName: string,
  link: SavedTableFormLink,
): void {
  try {
    const raw = globalThis.localStorage?.getItem(TABLE_FORM_LINKS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, SavedTableFormLink>) : {};
    map[buildTableFormScopeKey(scope, tableName)] = link;
    globalThis.localStorage?.setItem(TABLE_FORM_LINKS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors for optional convenience link cache.
  }
}

export function extractDocumentTableName(document: UIDocument): string | null {
  const docRecord = document as unknown as {
    meta?: Record<string, unknown>;
    root?: { props?: Record<string, unknown> };
    nodes?: Record<string, { type?: string; props?: Record<string, unknown> }>;
    content?: Array<{ type?: string; props?: Record<string, unknown> }>;
  };
  for (const value of [docRecord.meta?.table, docRecord.meta?.tableName]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  const rootProps = docRecord.root?.props;
  for (const value of [rootProps?.table, rootProps?.tableName]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  if (docRecord.nodes && typeof docRecord.nodes === 'object') {
    for (const node of Object.values(docRecord.nodes)) {
      const table = node?.props?.table ?? node?.props?.tableName;
      if (typeof table === 'string' && table.trim()) return table.trim();
    }
  }
  if (Array.isArray(docRecord.content)) {
    for (const node of docRecord.content) {
      const table = node?.props?.table ?? node?.props?.tableName;
      if (typeof table === 'string' && table.trim()) return table.trim();
    }
  }
  return null;
}

function FormsStudioBody({
  tables,
  selectedTableName,
  scopeKey,
  pane,
  store,
  live,
  databaseId,
  storageEndpoint,
  env,
}: {
  tables: readonly MetaTable[];
  selectedTableName?: string;
  scopeKey: string;
  pane: PaneProps<StudioContext>['pane'];
  store: PaneProps<StudioContext>['store'];
  live: boolean;
  databaseId: string | null;
  storageEndpoint: { url: string; headers: Record<string, string> } | null;
  env: ReturnType<typeof readStudioEnv>;
}) {
  const drawers = useWorkspaceDrawers();
  const { client } = useConstructive(store);

  const { adapter: pageAdapter, mode: formAdapterMode } = useMemo(
    () =>
      createStudioFormPageAdapter({
        client: live ? client : undefined,
        databaseId,
        siteId: env.siteId,
        siteOrigin: env.siteOrigin,
        env,
      }),
    [client, databaseId, env, live],
  );

  const imageAdapter = useMemo(() => {
    if (live && storageEndpoint && databaseId) {
      const storage = createStorage({
        request: client.request.bind(client),
        authName: () => client.sessionFor('storage')?.api ?? 'auth',
        apiName: 'storage',
      });
      return createConstructiveMarkdownImageAdapter({
        transport: createStorageTransportFromPlugin(storage, databaseId, storageEndpoint.url),
        databaseId,
        isPublic: true,
      });
    }
    return getDemoMarkdownImageAdapter();
  }, [client, databaseId, live, storageEndpoint]);

  const initialTable: MetaTable | undefined = useMemo(() => {
    const rawTarget = selectedTableName ?? pane.context.table;
    if (!rawTarget) return tables[0];
    const normalizedSql = sqlTableName(rawTarget);
    return (
      tables.find(
        (table) =>
          table.name === rawTarget ||
          table.name.toLowerCase() === rawTarget.toLowerCase() ||
          table.name === normalizedSql,
      ) ?? tables[0]
    );
  }, [pane.context.table, selectedTableName, tables]);

  const savedLink = useMemo(
    () => readSavedTableFormLink(scopeKey, initialTable?.name),
    [initialTable?.name, scopeKey],
  );
  const initialPageId = savedLink?.id;
  const initialPageSlug =
    savedLink?.slug ??
    (initialTable ? `/forms/${initialTable.name.replace(/_/g, '-')}` : undefined);

  const onChooseImage = useCallback(
    ({ accept }: { accept: string }) =>
      new Promise<MarkdownImageSelection | null>((resolve) => {
        let settled = false;
        const finish = (selection: MarkdownImageSelection | null) => {
          if (settled) return;
          settled = true;
          resolve(selection);
        };
        drawers.push(
          createFilePickerCardSpec({
            id: `form-markdown-picker-${Date.now()}`,
            cardTitle: 'File Picker',
            cardDescription: 'Choose an image from Storage',
            title: 'Insert Storage image',
            description: 'Select an image from Storage buckets or upload a new file',
            accept,
            multiple: false,
            confirmLabel: 'Insert image',
            client: live ? client : null,
            storageEndpoint,
            databaseId,
            onSelect: (objects) => {
              const chosen = objects[0];
              if (!chosen) {
                finish(null);
                return;
              }
              void imageAdapter
                .select(chosen)
                .then((stored) =>
                  finish({
                    fileId: stored.fileId,
                    alt: stored.alt,
                    resolved: stored.resolved,
                  }),
                )
                .catch(() => finish(null));
            },
            onSelectLink: (link) => {
              finish({ src: link.url, alt: link.url });
              return true;
            },
            onClose: () => finish(null),
          }),
        );
      }),
    [client, databaseId, drawers, imageAdapter, live, storageEndpoint],
  );

  const pluginRegistry = useMemo(
    () => mergeReactFormFieldRegistries(postgisFormFieldRegistry),
    [],
  );

  const registry = useMemo(
    () =>
      composeRegistry(
        defaultBlockRegistry,
        toBlockRegistry(pluginRegistry),
        { RelationPicker: StudioRelationPickerBlock },
        createMarkdownFormRegistry({
          allowImages: true,
          onUploadImage: async (file) => {
            const stored = await imageAdapter.upload(file);
            return {
              fileId: stored.fileId,
              alt: stored.alt,
              resolved: stored.resolved,
            };
          },
          onChooseImage,
          resolveImage: (fileId, options) => imageAdapter.resolveImage(fileId, options),
        }),
      ),
    [imageAdapter, onChooseImage, pluginRegistry],
  );

  const handlePageSaved = useCallback(
    (record: { id: string; slug: string; content: { document: UIDocument } }) => {
      const targetTable =
        extractDocumentTableName(record.content.document) ?? initialTable?.name;
      if (targetTable) {
        writeSavedTableFormLink(scopeKey, targetTable, { id: record.id, slug: record.slug });
      }
      toast.success({
        message: `Saved form to ${record.slug}${formAdapterMode === 'local' ? ' (local)' : ''}`,
      });
    },
    [formAdapterMode, initialTable?.name, scopeKey],
  );

  const handlePagePublished = useCallback(
    (result: { shareUrl: string | null }, record: { slug: string }) => {
      if (formAdapterMode === 'live' && databaseId && env.siteId) {
        const apiUrl = client.getSnapshot().apis.find((item) => item.name === 'api')?.url;
        if (apiUrl) {
          rememberLiveFormRoute(record.slug, {
            apiUrl,
            databaseId,
            siteId: env.siteId,
            siteOrigin: env.siteOrigin,
          });
        }
      }
      toast.success({
        message: result.shareUrl
          ? `Published ${record.slug} at ${result.shareUrl}`
          : `Published ${record.slug}`,
      });
    },
    [client, databaseId, env.siteId, env.siteOrigin, formAdapterMode],
  );

  const handleSave = useCallback((_document: UIDocument, _table: MetaTable) => {
    // Persistence is handled through `pageAdapter` (`createSitePageFormAdapter`).
  }, []);

  const availableTableNames = useMemo(() => tables.map((table) => table.name), [tables]);

  useStudioFormsPageContext({
    tableName: initialTable?.name ?? '',
    availableTables: availableTableNames,
    formSlug: initialPageSlug,
    formPageId: initialPageId,
    adapterMode: formAdapterMode,
  });

  if (!initialTable) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        No tables available to build a form.
      </div>
    );
  }

  return (
    <div
      className="flex h-full min-h-0 flex-1 flex-col bg-background"
      {...pageContext.view({ view: 'studio.forms', label: 'Forms' })}
    >
      <FormBuilderStudio
        key={`${scopeKey}:${initialTable.name}`}
        className="min-h-0 flex-1"
        initialTable={initialTable}
        tables={tables}
        schemaName={initialTable.schemaName ?? 'public'}
        pluginRegistry={pluginRegistry}
        registry={registry}
        pageAdapter={pageAdapter}
        initialPageId={initialPageId}
        initialPageSlug={initialPageSlug}
        routePrefix="/forms"
        onSave={handleSave}
        onPageSaved={handlePageSaved}
        onPagePublished={handlePagePublished}
      />
    </div>
  );
}

function LiveStudioForms(props: {
  pane: PaneProps<StudioContext>['pane'];
  store: PaneProps<StudioContext>['store'];
  scopeKey: string;
  databaseId: string | null;
  storageEndpoint: { url: string; headers: Record<string, string> } | null;
  env: ReturnType<typeof readStudioEnv>;
}) {
  const meta = useSheetsMeta();
  const liveMetaTables: MetaTable[] = useMemo(() => {
    const raw = meta.data?._meta?.tables ?? [];
    return raw
      .filter((table): table is NonNullable<typeof table> => Boolean(table?.name) && !isSystemTable(table!))
      .map((table) => table as unknown as MetaTable);
  }, [meta.data]);

  if (meta.isLoading && liveMetaTables.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        Loading live _meta tables for Form Builder…
      </div>
    );
  }

  return (
    <FormsStudioBody
      tables={liveMetaTables}
      selectedTableName={props.pane.context.table}
      scopeKey={props.scopeKey}
      pane={props.pane}
      store={props.store}
      live
      databaseId={props.databaseId}
      storageEndpoint={props.storageEndpoint}
      env={props.env}
    />
  );
}

export function StudioForms({ pane, store }: PaneProps<StudioContext>) {
  const { client, apis, sessions } = useConstructive(store);
  const env = useMemo(() => readStudioEnv(), []);
  const liveConfig = useMemo(() => buildLiveSheetsConfig(client), [apis, client, sessions]);
  const dataApi = apis.find((api) => api.name === 'api');
  const databaseId =
    (typeof dataApi?.metadata?.databaseId === 'string' ? dataApi.metadata.databaseId : null) ??
    env.databaseId;
  const storageEndpoint = useMemo(
    () => (liveConfig ? resolveDedicatedStorageEndpoint(client, env) : null),
    [client, env, liveConfig],
  );
  const scopeKey = liveConfig
    ? `live:${dataApi?.url ?? ''}:${databaseId ?? ''}:${env.siteId ?? ''}`
    : 'demo';

  if (liveConfig) {
    return (
      <SheetsProvider key={scopeKey} config={liveConfig}>
        <LiveStudioForms
          pane={pane}
          store={store}
          scopeKey={scopeKey}
          databaseId={databaseId}
          storageEndpoint={storageEndpoint}
          env={env}
        />
      </SheetsProvider>
    );
  }

  return (
    <FormsStudioBody
      tables={DEMO_META_TABLES}
      selectedTableName={pane.context.table}
      scopeKey={scopeKey}
      pane={pane}
      store={store}
      live={false}
      databaseId={databaseId}
      storageEndpoint={null}
      env={env}
    />
  );
}
