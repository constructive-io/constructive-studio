import { Button } from '@constructive-io/ui/button';
import { Label } from '@constructive-io/ui/label';
import { Separator } from '@constructive-io/ui/separator';
import { type CardInjectedProps, type CardSpec } from '@constructive-io/ui/stack';
import { Switch } from '@constructive-io/ui/switch';
import { useThemeMode, type ThemeMode } from '@constructive-workspace/chrome/theme';
import type { WorkspaceStore } from '@constructive-workspace/core';
import { useConstructive } from '@constructive-workspace/plugin-constructive';
import { Database, Monitor, Moon, Palette, Settings2, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';

import {
  getStudioPreferences,
  isLiveConnected,
  resolveDedicatedStorageEndpoint,
  setStudioPreferences,
  subscribeStudioPreferences,
  type StudioRowHeight,
} from './config.ts';
import { createConnectCardSpec } from './connect-card.tsx';
import { createThemePickerCardSpec, STANDARD_CARD_WIDTH } from './theme-picker-card.tsx';

export interface StudioSettingsCardProps {
  store: WorkspaceStore;
}

const MODE_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: typeof Sun }> = [
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'dark', label: 'Dark', icon: Moon },
  { mode: 'system', label: 'System', icon: Monitor },
];

const ROW_HEIGHT_OPTIONS: Array<{ value: StudioRowHeight; label: string }> = [
  { value: 'short', label: 'Short' },
  { value: 'medium', label: 'Medium' },
  { value: 'tall', label: 'Tall' },
];

export function StudioSettingsCard({ card, store }: StudioSettingsCardProps & CardInjectedProps) {
  const { themeMode, setThemeMode } = useThemeMode();
  const { client, apis, sessions } = useConstructive(store);
  const prefs = useSyncExternalStore(
    subscribeStudioPreferences,
    getStudioPreferences,
    getStudioPreferences,
  );
  const live = isLiveConnected(client);
  const dataApi = apis.find((api) => api.name === 'api');
  const storageEndpoint = resolveDedicatedStorageEndpoint(client);

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground">
          <Settings2 aria-hidden="true" className="size-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">Studio Settings</h2>
          <p className="text-xs text-muted-foreground">
            Theme, table preferences, and workspace connection.
          </p>
        </div>
      </div>

      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">Appearance</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 text-xs"
            onClick={() => card.push(createThemePickerCardSpec())}
          >
            <Palette aria-hidden="true" className="size-3.5" />
            Theme Picker
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {MODE_OPTIONS.map(({ mode, label, icon: Icon }) => {
            const active = themeMode === mode;
            return (
              <Button
                key={mode}
                type="button"
                size="sm"
                variant={active ? 'default' : 'outline'}
                className="gap-1.5"
                onClick={() => setThemeMode(mode)}
              >
                <Icon aria-hidden="true" className="size-3.5" />
                {label}
              </Button>
            );
          })}
        </div>
      </section>

      <Separator />

      <section className="space-y-3">
        <span className="text-xs font-medium text-muted-foreground">Table Preferences</span>

        <div className="space-y-1.5">
          <Label className="text-xs">Default row height</Label>
          <div className="grid grid-cols-3 gap-2">
            {ROW_HEIGHT_OPTIONS.map((option) => (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={prefs.rowHeight === option.value ? 'default' : 'outline'}
                onClick={() => setStudioPreferences({ rowHeight: option.value })}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-medium text-foreground">Show primary key column</p>
            <p className="text-[11px] text-muted-foreground">
              Display UUID <code>id</code> columns in the spreadsheet grid.
            </p>
          </div>
          <Switch
            checked={prefs.showPrimaryKey}
            onCheckedChange={(checked) => setStudioPreferences({ showPrimaryKey: checked })}
          />
        </div>
      </section>

      <Separator />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">Workspace &amp; Account</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 text-xs"
            onClick={() => card.push(createConnectCardSpec(store))}
          >
            <Database aria-hidden="true" className="size-3.5" />
            {live ? 'Manage connection' : 'Connect'}
          </Button>
        </div>

        <div className="space-y-2 rounded-lg border border-border p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Mode</span>
            <span className="font-medium text-foreground">
              {live ? 'Live Constructive' : 'Local Demo'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Account</span>
            <span className="truncate font-medium text-foreground">
              {sessions[0]?.email ?? sessions[0]?.userId ?? (live ? 'Anonymous' : 'Demo user')}
            </span>
          </div>
          {dataApi && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Data API</span>
              <span className="truncate font-mono text-[11px] text-foreground">{dataApi.url}</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Storage API</span>
            <span className="truncate font-mono text-[11px] text-foreground">
              {storageEndpoint?.url ?? (live ? 'Not configured' : 'demo://storage')}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

export function createSettingsCardSpec(store: WorkspaceStore): CardSpec<StudioSettingsCardProps> {
  return {
    id: 'studio-settings',
    title: 'Settings',
    description: 'Theme picker, table preferences, and workspace account',
    width: STANDARD_CARD_WIDTH,
    Component: StudioSettingsCard,
    props: { store },
  };
}
