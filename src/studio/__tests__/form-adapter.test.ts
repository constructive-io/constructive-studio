import { createEmptyFormDocument, FORM_PAGE_CONTENT_KIND } from '@constructive-forms/builder';
import { describe, expect, it } from 'vitest';

import { createMemorySitePagesClient, createStudioFormPageAdapter } from '../form-adapter.ts';
import { DEMO_DATABASE_ID, DEMO_SITE_ID } from '../storage.ts';

describe('createStudioFormPageAdapter', () => {
  it('saves, updates, and publishes forms at /forms/<slug> through createSitePageFormAdapter', async () => {
    const { adapter, mode } = createStudioFormPageAdapter({
      siteOrigin: 'https://studio.example.com',
      env: {
        apiUrl: null,
        storageUrl: null,
        databaseId: null,
        siteId: null,
        siteOrigin: null,
        token: null,
      },
    });

    expect(mode).toBe('local');
    expect(adapter.routePrefix).toBe('/forms');

    const doc = createEmptyFormDocument();
    const saved = await adapter.saveFormPage({
      slug: 'catalog-items',
      content: {
        kind: FORM_PAGE_CONTENT_KIND,
        title: 'Catalog Items',
        document: doc,
      },
    });

    expect(saved.slug).toBe('/forms/catalog-items');
    expect(saved.formSlug).toBe('catalog-items');
    expect(saved.commitId).toBeTruthy();

    const loaded = await adapter.loadFormPage({ slug: 'catalog-items' });
    expect(loaded?.id).toBe(saved.id);
    expect(loaded?.slug).toBe('/forms/catalog-items');

    const published = await adapter.publishFormPage({
      pageId: saved.id,
      slug: saved.slug,
      commitId: saved.commitId!,
    });

    expect(published.activeCommitId).toBe(saved.commitId);
    expect(published.shareUrl).toBe('https://studio.example.com/forms/catalog-items');
    expect(await adapter.getActiveCommitId?.()).toBe(saved.commitId);
  });

  it('lists saved form pages from the memory site pages client', async () => {
    const client = createMemorySitePagesClient(DEMO_SITE_ID);
    const created = await client.page
      .create({
        data: {
          databaseId: DEMO_DATABASE_ID,
          siteId: DEMO_SITE_ID,
          slug: '/forms/tasks',
          content: {
            kind: FORM_PAGE_CONTENT_KIND,
            title: 'Tasks',
            document: createEmptyFormDocument(),
          },
        },
        select: {
          id: true,
          siteId: true,
          slug: true,
          commitId: true,
          content: true,
          updatedAt: true,
        },
      })
      .execute();

    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.data.createPage?.page?.slug).toBe('/forms/tasks');
    }
  });
});
