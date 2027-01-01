import {
  createSitePageFormAdapter,
  type ConstructivePageRow,
  type ConstructiveSitePagesClient,
  type FormPageContent,
  type FormPageStoreAdapter,
  type OrmExecutable,
} from '@constructive-forms/builder';
import { api as apiSdk } from '@constructive-io/sdk';
import type { Constructive } from '@constructive-workspace/plugin-constructive';

import { readStudioEnv, type StudioEnvConfig } from './config.ts';
import { DEMO_DATABASE_ID, DEMO_SITE_ID } from './storage.ts';

function ok<T>(data: T): OrmExecutable<T> {
  return {
    execute: async () => ({ ok: true as const, data }),
  };
}

function fail<T>(error: unknown): OrmExecutable<T> {
  const err = error instanceof Error ? error : new Error(String(error));
  return {
    execute: async () => ({ ok: false as const, error: err }),
  };
}

interface PublishedPageSnapshot {
  commitId: string;
  content: unknown;
  publishedAt: string;
}

interface PersistedSitePagesState {
  pages: ConstructivePageRow[];
  activeCommitId: string | null;
  publishedSnapshots: Record<string, PublishedPageSnapshot>;
  seq: number;
}

const SITE_PAGES_STORAGE_PREFIX = 'constructive-studio:form-pages:v1:';
const FORM_SUBMISSIONS_STORAGE_PREFIX = 'constructive-studio:form-submissions:v1:';
const LIVE_FORM_ROUTES_KEY = 'constructive-studio:live-form-routes:v1';

export interface LiveFormRouteTarget {
  apiUrl: string;
  databaseId: string;
  siteId: string;
  siteOrigin?: string | null;
}

export function rememberLiveFormRoute(slug: string, target: LiveFormRouteTarget): void {
  try {
    const raw = globalThis.localStorage?.getItem(LIVE_FORM_ROUTES_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, LiveFormRouteTarget>) : {};
    map[slug] = target;
    globalThis.localStorage?.setItem(LIVE_FORM_ROUTES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors for optional route target cache.
  }
}

export function readLiveFormRoute(slug: string): LiveFormRouteTarget | null {
  try {
    const raw = globalThis.localStorage?.getItem(LIVE_FORM_ROUTES_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, LiveFormRouteTarget>;
    const entry = map[slug];
    return entry && entry.apiUrl && entry.databaseId && entry.siteId ? entry : null;
  } catch {
    return null;
  }
}

export interface StoredFormSubmission {
  id: string;
  submittedAt: string;
  values: Record<string, unknown>;
}

function readPersistedSitePages(storageKey: string): PersistedSitePagesState | null {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSitePagesState>;
    const pages = Array.isArray(parsed.pages) ? parsed.pages : [];
    const activeCommitId =
      typeof parsed.activeCommitId === 'string' ? parsed.activeCommitId : null;
    const publishedSnapshots: Record<string, PublishedPageSnapshot> =
      parsed.publishedSnapshots && typeof parsed.publishedSnapshots === 'object'
        ? { ...(parsed.publishedSnapshots as Record<string, PublishedPageSnapshot>) }
        : {};
    if (activeCommitId && Object.keys(publishedSnapshots).length === 0) {
      for (const row of pages) {
        if (row.commitId === activeCommitId && row.slug) {
          publishedSnapshots[row.slug] = {
            commitId: activeCommitId,
            content: row.content,
            publishedAt: row.updatedAt ?? new Date().toISOString(),
          };
        }
      }
    }
    return {
      pages,
      activeCommitId,
      publishedSnapshots,
      seq: typeof parsed.seq === 'number' ? parsed.seq : 0,
    };
  } catch {
    return null;
  }
}

function writePersistedSitePages(storageKey: string, state: PersistedSitePagesState): void {
  if (!globalThis.localStorage) return;
  globalThis.localStorage.setItem(storageKey, JSON.stringify(state));
}

export function listFormSubmissions(slug: string): StoredFormSubmission[] {
  try {
    const raw = globalThis.localStorage?.getItem(`${FORM_SUBMISSIONS_STORAGE_PREFIX}${slug}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredFormSubmission[]) : [];
  } catch {
    return [];
  }
}

export function saveFormSubmission(
  slug: string,
  values: Record<string, unknown>,
): StoredFormSubmission {
  const entry: StoredFormSubmission = {
    id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    submittedAt: new Date().toISOString(),
    values,
  };
  const existing = listFormSubmissions(slug);
  const next = [entry, ...existing].slice(0, 50);
  if (globalThis.localStorage) {
    globalThis.localStorage.setItem(`${FORM_SUBMISSIONS_STORAGE_PREFIX}${slug}`, JSON.stringify(next));
  }
  return entry;
}

/**
 * Local `ConstructiveSitePagesClient` backing `createSitePageFormAdapter`
 * when running in zero-config demo/local mode or when a connected database has
 * no site configured yet. Keeps published snapshots separate from draft edits
 * and surfaces persistence errors instead of swallowing them.
 */
export function createMemorySitePagesClient(
  siteId: string,
  options: { persist?: boolean } = {},
): ConstructiveSitePagesClient {
  const storageKey = `${SITE_PAGES_STORAGE_PREFIX}${siteId}`;
  const persist = options.persist ?? false;
  const initial = persist ? readPersistedSitePages(storageKey) : null;
  const pages = new Map<string, ConstructivePageRow>(
    (initial?.pages ?? []).map((row) => [row.id, row]),
  );
  let activeCommitId: string | null = initial?.activeCommitId ?? null;
  let publishedSnapshots: Record<string, PublishedPageSnapshot> = {
    ...(initial?.publishedSnapshots ?? {}),
  };
  let seq = initial?.seq ?? pages.size;

  const sync = () => {
    if (!persist) return;
    writePersistedSitePages(storageKey, {
      pages: Array.from(pages.values()),
      activeCommitId,
      publishedSnapshots,
      seq,
    });
  };

  const refresh = () => {
    if (!persist) return;
    const latest = readPersistedSitePages(storageKey);
    if (!latest) return;
    pages.clear();
    for (const row of latest.pages) {
      pages.set(row.id, row);
    }
    activeCommitId = latest.activeCommitId;
    publishedSnapshots = { ...latest.publishedSnapshots };
    seq = Math.max(seq, latest.seq);
  };

  return {
    page: {
      findMany(args) {
        refresh();
        const wantedSite = args.where?.siteId?.equalTo;
        const wantedSlug = args.where?.slug?.equalTo;
        let list = Array.from(pages.values());
        if (wantedSite) list = list.filter((row) => row.siteId === wantedSite);
        if (wantedSlug) list = list.filter((row) => row.slug === wantedSlug);
        if (typeof args.first === 'number') list = list.slice(0, args.first);
        return ok({ pages: { nodes: list } });
      },
      findOne(args) {
        refresh();
        return ok({ page: pages.get(args.id) ?? null });
      },
      create(args) {
        refresh();
        const prevSeq = seq;
        seq += 1;
        const row: ConstructivePageRow = {
          id: `form-page-${seq}`,
          siteId: args.data.siteId,
          slug: args.data.slug,
          commitId: `commit-${seq}`,
          content: args.data.content,
          updatedAt: new Date().toISOString(),
        };
        pages.set(row.id, row);
        try {
          sync();
        } catch (error) {
          pages.delete(row.id);
          seq = prevSeq;
          return fail(error);
        }
        return ok({ createPage: { page: row } });
      },
      update(args) {
        refresh();
        const existing = pages.get(args.where.id);
        if (!existing) {
          return ok({ updatePage: { page: null } });
        }
        const prevSeq = seq;
        seq += 1;
        const updated: ConstructivePageRow = {
          ...existing,
          slug: args.data.slug ?? existing.slug,
          content: args.data.content ?? existing.content,
          commitId: `commit-${seq}`,
          updatedAt: new Date().toISOString(),
        };
        pages.set(updated.id, updated);
        try {
          sync();
        } catch (error) {
          pages.set(existing.id, existing);
          seq = prevSeq;
          return fail(error);
        }
        return ok({ updatePage: { page: updated } });
      },
    },
    site: {
      findOne(args) {
        refresh();
        if (args.id !== siteId) return ok({ site: null });
        return ok({ site: { id: siteId, activeCommitId } });
      },
      update(args) {
        refresh();
        if (args.where.id !== siteId) return ok({ updateSite: { site: null } });
        const prevCommitId = activeCommitId;
        const prevSnapshots = { ...publishedSnapshots };
        activeCommitId = args.data.activeCommitId ?? null;
        if (activeCommitId) {
          for (const row of pages.values()) {
            if (row.siteId === siteId && row.commitId === activeCommitId && row.slug) {
              publishedSnapshots[row.slug] = {
                commitId: activeCommitId,
                content: structuredClone(row.content),
                publishedAt: new Date().toISOString(),
              };
            }
          }
        }
        try {
          sync();
        } catch (error) {
          activeCommitId = prevCommitId;
          publishedSnapshots = prevSnapshots;
          return fail(error);
        }
        return ok({ updateSite: { site: { id: siteId, activeCommitId } } });
      },
    },
    query: {
      pagePublished(args) {
        refresh();
        if (args.targetSiteId !== siteId || !args.pageSlug) return ok({ pagePublished: null });
        const snapshot = publishedSnapshots[args.pageSlug];
        return ok({ pagePublished: snapshot ? snapshot.content : null });
      },
    },
  };
}

let sharedDemoPagesClient: ConstructiveSitePagesClient | null = null;

export function getDemoFormPageAdapter(origin?: string): FormPageStoreAdapter {
  sharedDemoPagesClient ??= createMemorySitePagesClient(DEMO_SITE_ID, { persist: true });
  const resolvedOrigin =
    origin ??
    (typeof location !== 'undefined' && location.origin && location.origin !== 'null'
      ? location.origin
      : 'https://studio.constructive.local');
  return createSitePageFormAdapter({
    client: sharedDemoPagesClient,
    databaseId: DEMO_DATABASE_ID,
    siteId: DEMO_SITE_ID,
    siteOrigin: resolvedOrigin,
    routePrefix: '/forms',
  });
}

/**
 * Create a `FormPageStoreAdapter` wired through `createSitePageFormAdapter`
 * for `/forms/<slug>` publishing. Uses the generated `@constructive-io/sdk`
 * client when connected to a Constructive API with a configured `siteId`, and
 * falls back cleanly to a local `ConstructiveSitePagesClient` otherwise.
 */
export function createStudioFormPageAdapter(options: {
  client?: Constructive;
  databaseId?: string | null;
  siteId?: string | null;
  siteOrigin?: string | null;
  env?: StudioEnvConfig;
}): { adapter: FormPageStoreAdapter; mode: 'live' | 'local' } {
  const env = options.env ?? readStudioEnv();
  const databaseId = options.databaseId ?? env.databaseId;
  const siteId = options.siteId ?? env.siteId;
  const fallbackOrigin =
    typeof location !== 'undefined' && location.origin && location.origin !== 'null'
      ? location.origin
      : 'https://studio.constructive.local';
  const siteOrigin = options.siteOrigin ?? env.siteOrigin ?? fallbackOrigin;

  if (options.client && databaseId && siteId) {
    const api = options.client.getSnapshot().apis.find((item) => item.name === 'api');
    if (api) {
      const endpoint = options.client.endpoint('api');
      const sdkClient = apiSdk.createClient({
        endpoint: endpoint.url,
        headers: endpoint.headers,
      });
      return {
        mode: 'live',
        adapter: createSitePageFormAdapter({
          client: sdkClient as unknown as ConstructiveSitePagesClient,
          databaseId,
          siteId,
          siteOrigin,
          routePrefix: '/forms',
        }),
      };
    }
  }

  return {
    mode: 'local',
    adapter: getDemoFormPageAdapter(siteOrigin),
  };
}

/**
 * Load only the published snapshot of a `/forms/<slug>` page. Uses the live
 * Constructive site when `VITE_CONSTRUCTIVE_API_URL`, `VITE_CONSTRUCTIVE_DATABASE_ID`,
 * and `VITE_CONSTRUCTIVE_SITE_ID` are configured; otherwise reads the local
 * published snapshot store.
 */
export async function loadPublishedStudioFormPage(
  slug: string,
  env: StudioEnvConfig = readStudioEnv(),
): Promise<{ content: FormPageContent | null; mode: 'live' | 'local' }> {
  const remembered = readLiveFormRoute(slug);
  const target: LiveFormRouteTarget | null =
    remembered ??
    (env.apiUrl && env.databaseId && env.siteId
      ? {
          apiUrl: env.apiUrl,
          databaseId: env.databaseId,
          siteId: env.siteId,
          siteOrigin: env.siteOrigin,
        }
      : null);

  if (target) {
    const sdkClient = apiSdk.createClient({
      endpoint: target.apiUrl,
    });
    const adapter = createSitePageFormAdapter({
      client: sdkClient as unknown as ConstructiveSitePagesClient,
      databaseId: target.databaseId,
      siteId: target.siteId,
      siteOrigin: target.siteOrigin ?? undefined,
      routePrefix: '/forms',
    });
    const content = (await adapter.loadPublishedFormPage?.(slug)) ?? null;
    return { content, mode: 'live' };
  }

  const adapter = getDemoFormPageAdapter();
  const content = (await adapter.loadPublishedFormPage?.(slug)) ?? null;
  return { content, mode: 'local' };
}
