import { Button } from '@constructive-io/ui/button';
import {
  ColorThemePickerField,
  completeFormTheme,
  type FormTheme,
} from '@constructive-io/ui/color-theme-picker';
import { type CardInjectedProps, type CardSpec } from '@constructive-io/ui/stack';
import { useThemeMode, type ThemeMode } from '@constructive-workspace/chrome/theme';
import { Monitor, Moon, Palette, Sun } from 'lucide-react';
import { useState } from 'react';

export const STANDARD_CARD_WIDTH = 440;

const THEME_STORAGE_KEY = 'constructive-studio:form-theme:v1';

const DEFAULT_FORM_THEME: FormTheme = completeFormTheme({
  preset: 'constructive',
  mode: 'system',
  radius: 'md',
  surface: 'elevated',
  inputStyle: 'outline',
  fontFamily: 'sans',
  fontScale: 'md',
  headingWeight: 'semibold',
  headerLayout: 'left',
  headerCoverTone: 'accent',
});

function loadStoredTheme(): FormTheme {
  try {
    const raw = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_FORM_THEME;
    return completeFormTheme(JSON.parse(raw) as Partial<FormTheme>);
  } catch {
    return DEFAULT_FORM_THEME;
  }
}

const MODE_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: typeof Sun }> = [
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'dark', label: 'Dark', icon: Moon },
  { mode: 'system', label: 'System', icon: Monitor },
];

export function ThemePickerCard(_props: CardInjectedProps) {
  const { themeMode, setThemeMode } = useThemeMode();
  const [theme, setTheme] = useState<FormTheme>(loadStoredTheme);

  const handleThemeChange = (next: FormTheme) => {
    setTheme(next);
    try {
      globalThis.localStorage?.setItem(THEME_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage failures.
    }
  };

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground">
          <Palette aria-hidden="true" className="size-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">Theme Picker</h2>
          <p className="text-xs text-muted-foreground">
            Switch workspace appearance and customize surface, radius, and typography tokens.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-xs font-medium text-muted-foreground">Appearance</span>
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
      </div>

      <ColorThemePickerField
        id="studio-theme-picker"
        value={theme}
        onChange={handleThemeChange}
        customizable
        showPreview
      />
    </div>
  );
}

export function createThemePickerCardSpec(): CardSpec<Record<string, never>> {
  return {
    id: 'studio-theme-picker',
    title: 'Theme Picker',
    description: 'Workspace appearance and theme tokens',
    width: STANDARD_CARD_WIDTH,
    Component: ThemePickerCard,
    props: {},
  };
}
