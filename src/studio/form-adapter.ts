import {
  createSitePageFormAdapter,
  type ConstructivePageRow,
  type ConstructiveSitePagesClient,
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

interface PersistedSitePagesState {
  pages: ConstructivePageRow[];
  activeCommitId: string | null;
  seq: number;
}

const SITE_PAGES_STORAGE_PREFIX = 'constructive-studio:form-pages:v1:';

function readPersistedSitePages(storageKey: string): PersistedSitePagesState | null {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSitePagesState>;
    return {
      pages: Array.isArray(parsed.pages) ? parsed.pages : [],
      activeCommitId: typeof parsed.activeCommitId === 'string' ? parsed.activeCommitId : null,
      seq: typeof parsed.seq === 'number' ? parsed.seq : 0,
    };
  } catch {
    return null;
  }
}

function writePersistedSitePages(storageKey: string, state: PersistedSitePagesState): void {
  try {
    globalThis.localStorage?.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

/**
 * Local `ConstructiveSitePagesClient` backing `createSitePageFormAdapter`
 * when running in zero-config demo/local mode or when a connected database has
 * no site configured yet. Persists to `localStorage` so published `/forms/<slug>`
 * URLs open cleanly in new tabs.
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
  let seq = initial?.seq ?? pages.size;

  const sync = () => {
    if (!persist) return;
    writePersistedSitePages(storageKey, {
      pages: Array.from(pages.values()),
      activeCommitId,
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
        sync();
        return ok({ createPage: { page: row } });
      },
      update(args) {
        refresh();
        const existing = pages.get(args.where.id);
        if (!existing) {
          return ok({ updatePage: { page: null } });
        }
        seq += 1;
        const updated: ConstructivePageRow = {
          ...existing,
          slug: args.data.slug ?? existing.slug,
          content: args.data.content ?? existing.content,
          commitId: `commit-${seq}`,
          updatedAt: new Date().toISOString(),
        };
        pages.set(updated.id, updated);
        sync();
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
        activeCommitId = args.data.activeCommitId ?? null;
        sync();
        return ok({ updateSite: { site: { id: siteId, activeCommitId } } });
      },
    },
    query: {
      pagePublished(args) {
        refresh();
        if (!activeCommitId) return ok({ pagePublished: null });
        const match = Array.from(pages.values()).find(
          (row) => row.siteId === args.targetSiteId && row.slug === args.pageSlug,
        );
        return ok({ pagePublished: match?.content ?? null });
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
 * falls back cleanly to an in-memory `ConstructiveSitePagesClient` otherwise.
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
