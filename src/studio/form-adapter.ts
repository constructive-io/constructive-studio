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

/**
 * In-memory `ConstructiveSitePagesClient` backing `createSitePageFormAdapter`
 * when running in zero-config demo/local mode or when a connected database has
 * no site configured yet.
 */
export function createMemorySitePagesClient(siteId: string): ConstructiveSitePagesClient {
  const pages = new Map<string, ConstructivePageRow>();
  let activeCommitId: string | null = null;
  let seq = 0;

  return {
    page: {
      findMany(args) {
        const wantedSite = args.where?.siteId?.equalTo;
        const wantedSlug = args.where?.slug?.equalTo;
        let list = Array.from(pages.values());
        if (wantedSite) list = list.filter((row) => row.siteId === wantedSite);
        if (wantedSlug) list = list.filter((row) => row.slug === wantedSlug);
        if (typeof args.first === 'number') list = list.slice(0, args.first);
        return ok({ pages: { nodes: list } });
      },
      findOne(args) {
        return ok({ page: pages.get(args.id) ?? null });
      },
      create(args) {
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
        return ok({ createPage: { page: row } });
      },
      update(args) {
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
        return ok({ updatePage: { page: updated } });
      },
    },
    site: {
      findOne(args) {
        if (args.id !== siteId) return ok({ site: null });
        return ok({ site: { id: siteId, activeCommitId } });
      },
      update(args) {
        if (args.where.id !== siteId) return ok({ updateSite: { site: null } });
        activeCommitId = args.data.activeCommitId ?? null;
        return ok({ updateSite: { site: { id: siteId, activeCommitId } } });
      },
    },
    query: {
      pagePublished(args) {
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
  sharedDemoPagesClient ??= createMemorySitePagesClient(DEMO_SITE_ID);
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
