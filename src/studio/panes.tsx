import { isSystemTable } from '@constructive-io/data';
import {
  CONSTRUCTIVE_STORAGE_OBJECT_MIME,
  createColumnLayout,
  createMemoryViewStorage,
  pickDefaultTable,
  renderCardStackRecordDrawer,
  Sheets,
  SheetsProvider,
  SheetsTablePicker,
  useSheetsMeta,
  type SheetsColumnLayout,
  type SheetsConfig,
} from '@constructive-io/sheets';
import { createPostGraphileAdapter } from '@constructive-io/sheets/containers';
import { Badge } from '@constructive-io/ui/badge';
import { Button } from '@constructive-io/ui/button';
import { Kbd } from '@constructive-io/ui/kbd';
import { useWorkspaceDrawers } from '@constructive-workspace/chrome/sheets';
import { panesIn, type PaneProps } from '@constructive-workspace/core';
import { useWorkspace } from '@constructive-workspace/core/react';
import { useConstructive, type Constructive } from '@constructive-workspace/plugin-constructive';
import {
  Database,
  FolderOpen,
  Images,
  LayoutTemplate,
  Palette,
  Search,
  Settings2,
  Table2,
} from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import {
  getStudioPreferences,
  isLiveConnected,
  resolveDedicatedStorageEndpoint,
  subscribeStudioPreferences,
} from './config.ts';
import { createConnectCardSpec } from './connect-card.tsx';
import { TABLES } from './dataset.ts';
import type { StudioContext } from './extension.tsx';
import { createFilePickerCardSpec } from './file-picker.tsx';
import { getDemoBackend, getDemoStorageBackend, studioQueryClient } from './runtime.ts';
import { createSettingsCardSpec } from './settings-card.tsx';
import { DEMO_DATABASE_ID } from './storage.ts';
import { createThemePickerCardSpec, STANDARD_CARD_WIDTH } from './theme-picker-card.tsx';

const demoTables = TABLES.map((table) => ({ name: table.name }));
const selectedDemoTable = (context: StudioContext) => context.table ?? demoTables[0]!.name;

function buildLiveSheetsConfig(client: Constructive): SheetsConfig | null {
  const { apis } = client.getSnapshot();
  const data = apis.find((api) => api.name === 'api');
  if (!data) return null;
  const storageEndpoint = resolveDedicatedStorageEndpoint(client);
  const databaseId = data.metadata?.databaseId;
  return {
    adapter: createPostGraphileAdapter(),
    endpoint: data.url,
    ...(typeof databaseId === 'string' ? { databaseId } : {}),
    ...(storageEndpoint ? { storage: { endpoint: storageEndpoint.url } } : {}),
    auth: {
      mode: 'embedded',
      getToken: () =>
        client.endpoint('api').headers.Authorization?.slice('Bearer '.length) ?? null,
      getIdentityKey: () => client.sessionFor('api')?.userId ?? null,
    },
    queryClient: studioQueryClient,
    views: createMemoryViewStorage(),
  };
}

let demoSheetsConfig: SheetsConfig | null = null;
function getDemoSheetsConfig(): SheetsConfig {
  if (demoSheetsConfig) return demoSheetsConfig;
  const backend = getDemoBackend();
  const storageBackend = getDemoStorageBackend();
  demoSheetsConfig = {
    adapter: createPostGraphileAdapter(),
    endpoint: 'demo://studio',
    databaseId: DEMO_DATABASE_ID,
    auth: { mode: 'embedded', getToken: () => null },
    execute: backend.execute,
    storage: { endpoint: storageBackend.endpoint, execute: storageBackend.execute },
    transport: { put: storageBackend.put },
    queryClient: studioQueryClient,
    views: createMemoryViewStorage(),
  };
  return demoSheetsConfig;
}

const recordDrawer = renderCardStackRecordDrawer({
  width: STANDARD_CARD_WIDTH,
  mediaVariant: 'banner',
  showMediaVariantToggle: true,
  showGridVariantToggle: true,
});

const columnLayouts = new Map<string, SheetsColumnLayout>();

function makeDefaultLayout(): SheetsColumnLayout {
  const prefs = getStudioPreferences();
  return {
    ...createColumnLayout(),
    hidden: prefs.showPrimaryKey ? [] : ['id'],
    frozenCount: prefs.frozenColumns,
    rowHeight: prefs.rowHeight,
  };
}

function StudioTable({ table }: { table: string }) {
  const prefs = useSyncExternalStore(
    subscribeStudioPreferences,
    getStudioPreferences,
    getStudioPreferences,
  );
  const [columns, setColumns] = useState<SheetsColumnLayout>(
    () => columnLayouts.get(table) ?? makeDefaultLayout(),
  );

  useEffect(() => {
    setColumns((current) => {
      const hidden = prefs.showPrimaryKey
        ? current.hidden.filter((name) => name !== 'id')
        : current.hidden.includes('id')
          ? current.hidden
          : ['id', ...current.hidden];
      const next: SheetsColumnLayout = {
        ...current,
        rowHeight: prefs.rowHeight,
        hidden,
      };
      columnLayouts.set(table, next);
      return next;
    });
  }, [prefs.rowHeight, prefs.showPrimaryKey, table]);

  const handleColumnsChange = (next: SheetsColumnLayout) => {
    columnLayouts.set(table, next);
    setColumns(next);
  };

  return (
    <Sheets
      tableName={table}
      columns={columns}
      onColumnsChange={handleColumnsChange}
      infiniteScroll
      renderRecordDrawer={recordDrawer}
    />
  );
}

function StudioResolvedTable({
  preferredTable,
  isLive,
}: {
  preferredTable?: string;
  isLive: boolean;
}) {
  const meta = useSheetsMeta();
  const resolvedTable = useMemo(() => {
    if (!isLive) return preferredTable ?? demoTables[0]!.name;
    const liveTables = (meta.data?._meta?.tables ?? []).flatMap((table) =>
      table?.name ? [{ name: table.name, system: isSystemTable(table) }] : [],
    );
    return pickDefaultTable(liveTables, preferredTable);
  }, [isLive, meta.data, preferredTable]);

  if (!resolvedTable) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        {meta.isLoading ? 'Loading tables from _meta…' : 'No tables found in this database.'}
      </div>
    );
  }

  return <StudioTable key={resolvedTable} table={resolvedTable} />;
}

function StudioLiveTablePicker({
  preferredTable,
  onSelect,
}: {
  preferredTable?: string;
  onSelect: (table: string) => void;
}) {
  const meta = useSheetsMeta();
  const liveTables = useMemo(
    () =>
      (meta.data?._meta?.tables ?? []).flatMap((table) =>
        table?.name ? [{ name: table.name, system: isSystemTable(table) }] : [],
      ),
    [meta.data],
  );
  const selected = pickDefaultTable(liveTables, preferredTable) ?? '';
  return (
    <SheetsTablePicker
      tables={liveTables}
      selected={selected}
      className="max-w-44 shrink"
      onSelect={onSelect}
    />
  );
}

export function StudioGrid({ pane, store }: PaneProps<StudioContext>) {
  const { client, apis, sessions } = useConstructive(store);
  const live = isLiveConnected(client);
  const liveConfig = useMemo(
    () => (live ? buildLiveSheetsConfig(client) : null),
    [apis, client, live, sessions],
  );
  const config = liveConfig ?? getDemoSheetsConfig();
  const providerKey = liveConfig
    ? JSON.stringify([liveConfig.endpoint, liveConfig.databaseId, sessions[0]?.userId ?? null])
    : 'demo';

  // Temporarily lift `inert` from WorkspaceDrawerProvider's grid wrapper and disable
  // hit-testing on the CardStack backdrop while a storage object is dragged out of
  // FilePickerDrawer so spreadsheet cells receive dragover/drop.
  useEffect(() => {
    let releasedInert: HTMLElement[] = [];
    let releasedBackdrops: Array<{ el: HTMLElement; prev: string }> = [];
    const restore = () => {
      for (const el of releasedInert) {
        el.setAttribute('inert', '');
      }
      releasedInert = [];
      for (const { el, prev } of releasedBackdrops) {
        el.style.pointerEvents = prev;
      }
      releasedBackdrops = [];
    };
    const onDragStart = (event: DragEvent) => {
      if (!event.dataTransfer?.types?.includes(CONSTRUCTIVE_STORAGE_OBJECT_MIME)) return;
      restore();
      const inertNodes = document.querySelectorAll<HTMLElement>('[inert]');
      for (const el of inertNodes) {
        if (el.querySelector('[data-slot="sheets-root"], [role="grid"]')) {
          el.removeAttribute('inert');
          releasedInert.push(el);
        }
      }
      const overlays = document.querySelectorAll<HTMLElement>(
        '[data-slot="stack-backdrop"], [data-slot="stack-viewport"]',
      );
      for (const el of overlays) {
        releasedBackdrops.push({ el, prev: el.style.pointerEvents });
        el.style.pointerEvents = 'none';
      }
    };
    window.addEventListener('dragstart', onDragStart, false);
    window.addEventListener('dragend', restore, true);
    window.addEventListener('drop', restore, true);
    return () => {
      restore();
      window.removeEventListener('dragstart', onDragStart, false);
      window.removeEventListener('dragend', restore, true);
      window.removeEventListener('drop', restore, true);
    };
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetsProvider key={providerKey} config={config}>
        <StudioResolvedTable preferredTable={pane.context.table} isLive={Boolean(liveConfig)} />
      </SheetsProvider>
    </div>
  );
}

export function StudioToolbar({ pane, store }: PaneProps<StudioContext>) {
  const drawers = useWorkspaceDrawers();
  const { client, apis, sessions } = useConstructive(store);
  const live = isLiveConnected(client);
  const liveConfig = useMemo(
    () => (live ? buildLiveSheetsConfig(client) : null),
    [apis, client, live, sessions],
  );
  const dataApi = apis.find((api) => api.name === 'api');
  const databaseId =
    typeof dataApi?.metadata?.databaseId === 'string' ? dataApi.metadata.databaseId : null;
  const storageEndpoint = live ? resolveDedicatedStorageEndpoint(client) : null;

  const formsOpen = useWorkspace((state) =>
    panesIn(state.content).some((node) => node.kind === 'studio.forms'),
  );
  const filesOpen = useWorkspace((state) =>
    panesIn(state.content).some((node) => node.kind === 'storage.browser'),
  );

  return (
    <div className="flex h-full items-center gap-2 border-b border-border bg-background px-3">
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-semibold tracking-tight text-foreground">
          Constructive Studio
        </span>
        <Badge variant="secondary" className="hidden text-[11px] font-normal sm:inline-flex">
          {live ? 'Live' : 'Demo'}
        </Badge>
      </div>

      {liveConfig ? (
        <SheetsProvider key={liveConfig.endpoint} config={liveConfig}>
          <StudioLiveTablePicker
            preferredTable={pane.context.table}
            onSelect={(table) => store.run('studio.openTable', { table })}
          />
        </SheetsProvider>
      ) : (
        <SheetsTablePicker
          tables={demoTables}
          selected={selectedDemoTable(pane.context)}
          className="max-w-44 shrink"
          onSelect={(table) => store.run('studio.openTable', { table })}
        />
      )}

      <Button
        className="ml-auto gap-1.5 text-muted-foreground"
        size="sm"
        variant="outline"
        onClick={() => store.run('workspace.overlay', { kind: 'studio.palette' })}
      >
        <Search aria-hidden="true" className="size-3.5" />
        <span className="hidden md:inline">Search</span>
        <Kbd>⌘K</Kbd>
      </Button>

      <Button
        className="gap-1.5"
        size="sm"
        variant={!formsOpen ? 'secondary' : 'ghost'}
        aria-pressed={!formsOpen}
        onClick={() => {
          if (formsOpen) store.run('studio.forms');
        }}
      >
        <Table2 aria-hidden="true" className="size-3.5" />
        <span className="hidden sm:inline">Tables</span>
      </Button>

      <Button
        className="gap-1.5"
        size="sm"
        variant={formsOpen ? 'secondary' : 'ghost'}
        aria-pressed={formsOpen}
        onClick={() => store.run('studio.forms')}
      >
        <LayoutTemplate aria-hidden="true" className="size-3.5" />
        <span className="hidden sm:inline">Forms</span>
      </Button>

      <Button
        className="gap-1.5"
        size="sm"
        variant={filesOpen ? 'secondary' : 'ghost'}
        aria-pressed={filesOpen}
        onClick={() => store.run('studio.files')}
      >
        <FolderOpen aria-hidden="true" className="size-3.5" />
        <span className="hidden sm:inline">Files</span>
      </Button>

      <Button
        className="gap-1.5"
        size="sm"
        variant="ghost"
        onClick={() =>
          drawers.push(
            createFilePickerCardSpec({
              client: live ? client : null,
              storageEndpoint,
              databaseId,
            }),
          )
        }
      >
        <Images aria-hidden="true" className="size-3.5" />
        <span className="hidden lg:inline">Picker</span>
      </Button>

      <Button
        className="gap-1.5"
        size="sm"
        variant="ghost"
        onClick={() => drawers.push(createThemePickerCardSpec())}
      >
        <Palette aria-hidden="true" className="size-3.5" />
        <span className="hidden xl:inline">Theme</span>
      </Button>

      <Button
        className="gap-1.5"
        size="sm"
        variant="ghost"
        onClick={() => drawers.push(createSettingsCardSpec(store))}
      >
        <Settings2 aria-hidden="true" className="size-3.5" />
        <span className="hidden lg:inline">Settings</span>
      </Button>

      <Button
        className="gap-1.5"
        size="sm"
        variant="outline"
        onClick={() => drawers.push(createConnectCardSpec(store))}
      >
        <Database aria-hidden="true" className="size-3.5" />
        <span className="hidden sm:inline">{live ? 'Connected' : 'Connect'}</span>
      </Button>
    </div>
  );
}
