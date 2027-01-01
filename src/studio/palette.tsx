import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@constructive-io/ui/command';
import { Kbd } from '@constructive-io/ui/kbd';
import { useWorkspaceDrawers } from '@constructive-workspace/chrome/sheets';
import { useThemeMode, type ThemeMode } from '@constructive-workspace/chrome/theme';
import { panesIn, type PaneProps } from '@constructive-workspace/core';
import { useWorkspace } from '@constructive-workspace/core/react';
import {
  Bot,
  Check,
  Database,
  FolderOpen,
  Images,
  LayoutTemplate,
  Monitor,
  Moon,
  Palette,
  Settings2,
  Sun,
  Table2,
} from 'lucide-react';
import { useState } from 'react';

import { createConnectCardSpec } from './connect-card.tsx';
import { TABLES } from './dataset.ts';
import { createFilePickerCardSpec } from './file-picker.tsx';
import { sqlTableName } from './runtime.ts';
import { createSettingsCardSpec } from './settings-card.tsx';
import { createThemePickerCardSpec } from './theme-picker-card.tsx';

const THEME_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: typeof Sun }> = [
  { mode: 'light', label: 'Light theme', icon: Sun },
  { mode: 'dark', label: 'Dark theme', icon: Moon },
  { mode: 'system', label: 'System theme', icon: Monitor },
];

export function StudioPalette({ store }: PaneProps) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const drawers = useWorkspaceDrawers();
  const { themeMode, setThemeMode } = useThemeMode();
  const formsOpen = useWorkspace((state) =>
    panesIn(state.content).some((node) => node.kind === 'studio.forms'),
  );
  const filesOpen = useWorkspace((state) =>
    panesIn(state.content).some((node) => node.kind === 'storage.browser'),
  );
  const assistantOpen = useWorkspace((state) =>
    panesIn(state.content).some(
      (node) =>
        node.kind === 'assistant.panel' &&
        !(node.context as { collapsed?: boolean } | undefined)?.collapsed,
    ),
  );

  const close = () => {
    if (store.getState().overlay.at(-1)?.kind === 'studio.palette') {
      store.run('workspace.dismiss');
    }
  };

  const runAndClose = (action: () => void) => {
    close();
    action();
  };

  return (
    <div ref={setContainer} className="fixed inset-0 z-[var(--z-layer-toast)]">
      {container && (
        <CommandDialog
          open
          container={container}
          overlayClassName="fixed inset-0 z-[var(--z-layer-toast)] bg-black/32 backdrop-blur-sm"
          onOpenChange={(open) => {
            if (!open) close();
          }}
          label="Command palette"
          className="overflow-hidden"
        >
          <CommandInput
            aria-label="Jump to table, form, file, or setting"
            placeholder="Jump to a table, form, file, or setting…"
          />
          <CommandList
            className="min-h-0 max-h-[min(520px,65vh)] border-t bg-popover"
            label="Studio actions"
          >
            <CommandEmpty>No matching table or command.</CommandEmpty>

            <CommandGroup heading="Tables">
              {TABLES.map((table) => {
                const sqlName = sqlTableName(table.name);
                return (
                  <CommandItem
                    key={table.name}
                    value={`table:${table.name}`}
                    keywords={[table.name, sqlName, 'table', 'sheet', 'grid']}
                    className="gap-2"
                    onSelect={() =>
                      runAndClose(() => store.run('studio.openTable', { table: table.name }))
                    }
                  >
                    <Table2 aria-hidden="true" className="size-3.5 text-muted-foreground" />
                    <span className="min-w-0 truncate">{table.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{sqlName}</span>
                    <span className="ms-auto shrink-0 text-xs text-muted-foreground">
                      {table.rows.length} rows
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup heading="Studio">
              <CommandItem
                value="studio:forms"
                keywords={['form', 'forms', 'builder', 'publish', 'slug']}
                className="gap-2"
                onSelect={() => runAndClose(() => store.run('studio.forms'))}
              >
                <LayoutTemplate aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 truncate">
                  {formsOpen ? 'Switch to Tables grid' : 'Open Form Builder'}
                </span>
                <CommandShortcut>{formsOpen ? 'Active' : 'Forms'}</CommandShortcut>
              </CommandItem>
              <CommandItem
                value="studio:files"
                keywords={['files', 'storage', 'buckets', 'media', 'uploads']}
                className="gap-2"
                onSelect={() => runAndClose(() => store.run('studio.files'))}
              >
                <FolderOpen aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 truncate">
                  {filesOpen ? 'Hide Files browser' : 'Open Files browser'}
                </span>
                {filesOpen && <CommandShortcut>Open</CommandShortcut>}
              </CommandItem>
              <CommandItem
                value="studio:assistant"
                keywords={['assistant', 'chat', 'ai', 'agent', 'agentic-kit', 'context']}
                className="gap-2"
                onSelect={() => runAndClose(() => store.run('assistant.toggle'))}
              >
                <Bot aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 truncate">
                  {assistantOpen ? 'Collapse Assistant panel' : 'Expand Assistant panel'}
                </span>
                <CommandShortcut>⇧⌘A</CommandShortcut>
              </CommandItem>
              <CommandItem
                value="studio:file-picker"
                keywords={['file picker', 'picker', 'media', 'gallery', 'upload', 'drag', 'storage']}
                className="gap-2"
                onSelect={() => runAndClose(() => drawers.push(createFilePickerCardSpec()))}
              >
                <Images aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 truncate">Open File Picker</span>
              </CommandItem>
              <CommandItem
                value="studio:theme-picker"
                keywords={['theme', 'color', 'picker', 'palette', 'tokens', 'presets']}
                className="gap-2"
                onSelect={() => runAndClose(() => drawers.push(createThemePickerCardSpec()))}
              >
                <Palette aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 truncate">Open Theme Picker</span>
              </CommandItem>
              <CommandItem
                value="studio:settings"
                keywords={['settings', 'preferences', 'density', 'account', 'org']}
                className="gap-2"
                onSelect={() => runAndClose(() => drawers.push(createSettingsCardSpec(store)))}
              >
                <Settings2 aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 truncate">Open Studio Settings</span>
              </CommandItem>
              <CommandItem
                value="studio:connect"
                keywords={['connect', 'database', 'auth', 'sign in', 'endpoint']}
                className="gap-2"
                onSelect={() => runAndClose(() => drawers.push(createConnectCardSpec(store)))}
              >
                <Database aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span className="min-w-0 truncate">Connect Constructive database</span>
              </CommandItem>
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup heading="Theme">
              {THEME_OPTIONS.map(({ mode, label, icon: Icon }) => {
                const active = themeMode === mode;
                return (
                  <CommandItem
                    key={mode}
                    value={`theme:${mode}`}
                    keywords={['theme', 'appearance', mode, label]}
                    className="gap-2"
                    onSelect={() => runAndClose(() => setThemeMode(mode))}
                  >
                    <Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                    <span className="min-w-0 truncate">{label}</span>
                    {active && (
                      <Check aria-hidden="true" className="ms-auto size-3.5 text-foreground" />
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>

          <footer className="relative flex justify-end gap-3 border-t px-3 py-2 text-2xs text-muted-foreground">
            <span>
              <Kbd>↑</Kbd> <Kbd>↓</Kbd> Navigate
            </span>
            <span>
              <Kbd>Enter</Kbd> Select
            </span>
            <span>
              <Kbd>Esc</Kbd> Close
            </span>
          </footer>
        </CommandDialog>
      )}
    </div>
  );
}
