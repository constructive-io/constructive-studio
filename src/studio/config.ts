import type { Constructive } from '@constructive-workspace/plugin-constructive';
import { catalogEndpoint, connectedDatabase } from '@constructive-workspace/plugin-sheets';

export interface StudioEnvConfig {
  apiUrl: string | null;
  storageUrl: string | null;
  databaseId: string | null;
  siteId: string | null;
  siteOrigin: string | null;
  token: string | null;
}

export type StudioRowHeight = 'short' | 'medium' | 'tall' | 'extraTall';

export interface StudioPreferences {
  rowHeight: StudioRowHeight;
  frozenColumns: number;
  showPrimaryKey: boolean;
}

const PREFS_STORAGE_KEY = 'constructive-studio:preferences:v1';

export const DEFAULT_STUDIO_PREFERENCES: StudioPreferences = {
  rowHeight: 'tall',
  frozenColumns: 2,
  showPrimaryKey: false,
};

function cleanEnv(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function readStudioEnv(
  env: Record<string, unknown> = (import.meta.env ?? {}) as Record<string, unknown>,
): StudioEnvConfig {
  const apiUrl = cleanEnv(env.VITE_CONSTRUCTIVE_API_URL);
  const rawStorageUrl = cleanEnv(env.VITE_CONSTRUCTIVE_STORAGE_URL);
  // Enforce the dedicated Storage API boundary: never treat the main data API as storage.
  const storageUrl = rawStorageUrl && rawStorageUrl !== apiUrl ? rawStorageUrl : null;
  return {
    apiUrl,
    storageUrl,
    databaseId: cleanEnv(env.VITE_CONSTRUCTIVE_DATABASE_ID),
    siteId: cleanEnv(env.VITE_CONSTRUCTIVE_SITE_ID),
    siteOrigin: cleanEnv(env.VITE_CONSTRUCTIVE_SITE_ORIGIN),
    token: cleanEnv(env.VITE_CONSTRUCTIVE_TOKEN),
  };
}

export function hasConfiguredBackend(env: StudioEnvConfig = readStudioEnv()): boolean {
  return Boolean(env.apiUrl);
}

export function resolveDedicatedStorageEndpoint(
  client: Constructive,
  env: StudioEnvConfig = readStudioEnv(),
): { url: string; headers: Record<string, string> } | null {
  const snapshot = client.getSnapshot();
  const dataApi = snapshot.apis.find((api) => api.name === 'api');
  const storageApi = snapshot.apis.find((api) => api.name === 'storage');
  if (storageApi && storageApi.url !== dataApi?.url) {
    return client.endpoint('storage');
  }
  if (env.storageUrl && env.storageUrl !== dataApi?.url) {
    return {
      url: env.storageUrl,
      headers: dataApi ? client.endpoint('api').headers : {},
    };
  }
  return null;
}

export function isLiveConnected(client: Constructive): boolean {
  return Boolean(catalogEndpoint(client) || connectedDatabase(client));
}

export function loadStudioPreferences(): StudioPreferences {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_STUDIO_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<StudioPreferences>;
    return {
      rowHeight:
        parsed.rowHeight === 'short' ||
        parsed.rowHeight === 'medium' ||
        parsed.rowHeight === 'tall' ||
        parsed.rowHeight === 'extraTall'
          ? parsed.rowHeight
          : DEFAULT_STUDIO_PREFERENCES.rowHeight,
      frozenColumns:
        typeof parsed.frozenColumns === 'number' && parsed.frozenColumns >= 0 && parsed.frozenColumns <= 6
          ? parsed.frozenColumns
          : DEFAULT_STUDIO_PREFERENCES.frozenColumns,
      showPrimaryKey:
        typeof parsed.showPrimaryKey === 'boolean'
          ? parsed.showPrimaryKey
          : DEFAULT_STUDIO_PREFERENCES.showPrimaryKey,
    };
  } catch {
    return DEFAULT_STUDIO_PREFERENCES;
  }
}

const listeners = new Set<() => void>();
let cachedPrefs: StudioPreferences = loadStudioPreferences();

export function getStudioPreferences(): StudioPreferences {
  return cachedPrefs;
}

export function setStudioPreferences(next: Partial<StudioPreferences>): StudioPreferences {
  cachedPrefs = { ...cachedPrefs, ...next };
  try {
    globalThis.localStorage?.setItem(PREFS_STORAGE_KEY, JSON.stringify(cachedPrefs));
  } catch {
    // Ignore storage quota / private mode failures.
  }
  for (const listener of listeners) listener();
  return cachedPrefs;
}

export function subscribeStudioPreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
