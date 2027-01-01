import { FormBuilderStudio } from '@constructive-forms/builder';
import {
  createMarkdownFormRegistry,
  type MarkdownImageSelection,
} from '@constructive-forms/markdown';
import { postgisFormFieldRegistry } from '@constructive-forms/postgis';
import { defaultBlockRegistry, RelationPickerBlock } from '@constructive-io/blocks-ui';
import { createConstructiveMarkdownImageAdapter } from '@constructive-io/blocks-ui/connected';
import { toast } from '@constructive-io/ui/toast';
import { useWorkspaceDrawers } from '@constructive-workspace/chrome/sheets';
import type { PaneProps } from '@constructive-workspace/core';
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

import { isLiveConnected, readStudioEnv, resolveDedicatedStorageEndpoint } from './config.ts';
import { TABLES } from './dataset.ts';
import type { StudioContext } from './extension.tsx';
import { createFilePickerCardSpec } from './file-picker.tsx';
import { createStudioFormPageAdapter } from './form-adapter.ts';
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

const TABLE_FORM_LINKS_KEY = 'constructive-studio:table-form-links:v1';

interface SavedTableFormLink {
  id: string;
  slug: string;
}

function readSavedTableFormLink(tableName?: string): SavedTableFormLink | null {
  if (!tableName) return null;
  try {
    const raw = globalThis.localStorage?.getItem(TABLE_FORM_LINKS_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, SavedTableFormLink>;
    const entry = map[tableName];
    return entry && typeof entry.id === 'string' && typeof entry.slug === 'string' ? entry : null;
  } catch {
    return null;
  }
}

function writeSavedTableFormLink(tableName: string, link: SavedTableFormLink): void {
  try {
    const raw = globalThis.localStorage?.getItem(TABLE_FORM_LINKS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, SavedTableFormLink>) : {};
    map[tableName] = link;
    globalThis.localStorage?.setItem(TABLE_FORM_LINKS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors.
  }
}

export function StudioForms({ pane, store }: PaneProps<StudioContext>) {
  const drawers = useWorkspaceDrawers();
  const { client, apis } = useConstructive(store);
  const env = useMemo(() => readStudioEnv(), []);
  const live = isLiveConnected(client);
  const dataApi = apis.find((api) => api.name === 'api');
  const databaseId =
    (typeof dataApi?.metadata?.databaseId === 'string' ? dataApi.metadata.databaseId : null) ??
    env.databaseId;
  const storageEndpoint = useMemo(
    () => (live ? resolveDedicatedStorageEndpoint(client, env) : null),
    [client, env, live],
  );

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
    const targetName = pane.context.table ? sqlTableName(pane.context.table) : undefined;
    return (
      DEMO_META_TABLES.find((table) => table.name === targetName) ?? DEMO_META_TABLES[0]
    );
  }, [pane.context.table]);

  const savedLink = useMemo(
    () => readSavedTableFormLink(initialTable?.name),
    [initialTable?.name],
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
    [databaseId, drawers, imageAdapter, storageEndpoint],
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
    (record: { id: string; slug: string }) => {
      if (initialTable?.name) {
        writeSavedTableFormLink(initialTable.name, { id: record.id, slug: record.slug });
      }
      toast.success({
        message: `Saved form to ${record.slug}${formAdapterMode === 'local' ? ' (local)' : ''}`,
      });
    },
    [formAdapterMode, initialTable?.name],
  );

  const handlePagePublished = useCallback(
    (result: { shareUrl: string | null }, record: { slug: string }) => {
      toast.success({
        message: result.shareUrl
          ? `Published ${record.slug} at ${result.shareUrl}`
          : `Published ${record.slug}`,
      });
    },
    [],
  );

  const handleSave = useCallback((_document: UIDocument, _table: MetaTable) => {
    // Persistence is handled through `pageAdapter` (`createSitePageFormAdapter`).
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background">
      <FormBuilderStudio
        key={initialTable?.name ?? 'default'}
        className="min-h-0 flex-1"
        initialTable={initialTable}
        tables={DEMO_META_TABLES}
        schemaName="public"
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
