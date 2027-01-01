import { createEmptyFormDocument, FORM_PAGE_CONTENT_KIND } from '@constructive-forms/builder';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createMemorySitePagesClient,
  createStudioFormPageAdapter,
  listFormSubmissions,
  saveFormSubmission,
} from '../form-adapter.ts';
import {
  extractDocumentTableName,
  readSavedTableFormLink,
  writeSavedTableFormLink,
} from '../forms-pane.tsx';
import { DEMO_DATABASE_ID, DEMO_SITE_ID } from '../storage.ts';

describe('createStudioFormPageAdapter', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('keeps drafts isolated from published snapshots until republished', async () => {
    const { adapter, mode } = createStudioFormPageAdapter({
      siteOrigin: 'https://studio.example.com',
      env: {
        apiUrl: null,
        storageUrl: null,
        databaseId: null,
        siteId: null,
        siteOrigin: null,
      },
    });

    expect(mode).toBe('local');
    expect(adapter.routePrefix).toBe('/forms');

    const doc = createEmptyFormDocument();
    const saved = await adapter.saveFormPage({
      slug: 'catalog-items',
      content: {
        kind: FORM_PAGE_CONTENT_KIND,
        title: 'Draft v1',
        document: doc,
      },
    });

    expect(saved.slug).toBe('/forms/catalog-items');
    expect(saved.formSlug).toBe('catalog-items');
    expect(saved.commitId).toBeTruthy();

    // Unpublished draft must NOT be returned as a published form page.
    expect(await adapter.loadPublishedFormPage?.('/forms/catalog-items')).toBeNull();

    const published = await adapter.publishFormPage({
      pageId: saved.id,
      slug: saved.slug,
      commitId: saved.commitId!,
    });

    expect(published.activeCommitId).toBe(saved.commitId);
    expect(published.shareUrl).toBe('https://studio.example.com/forms/catalog-items');
    expect((await adapter.loadPublishedFormPage?.('/forms/catalog-items'))?.title).toBe('Draft v1');

    // Saving a new draft edit must NOT replace the already-published version.
    const edited = await adapter.saveFormPage({
      id: saved.id,
      slug: 'catalog-items',
      content: {
        kind: FORM_PAGE_CONTENT_KIND,
        title: 'Draft v2 (unpublished)',
        document: doc,
      },
    });
    expect(edited.content.title).toBe('Draft v2 (unpublished)');
    expect((await adapter.loadPublishedFormPage?.('/forms/catalog-items'))?.title).toBe('Draft v1');

    // Republishing updates the published snapshot.
    await adapter.publishFormPage({
      pageId: edited.id,
      slug: edited.slug,
      commitId: edited.commitId!,
    });
    expect((await adapter.loadPublishedFormPage?.('/forms/catalog-items'))?.title).toBe(
      'Draft v2 (unpublished)',
    );
  });

  it('surfaces persistence errors and rolls back when browser storage rejects a write', async () => {
    const client = createMemorySitePagesClient(DEMO_SITE_ID, { persist: true });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    });

    const result = await client.page
      .create({
        data: {
          databaseId: DEMO_DATABASE_ID,
          siteId: DEMO_SITE_ID,
          slug: '/forms/failing',
          content: {
            kind: FORM_PAGE_CONTENT_KIND,
            title: 'Failing Save',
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

    expect(result.ok).toBe(false);
    const listed = await client.page
      .findMany({
        where: { siteId: { equalTo: DEMO_SITE_ID } },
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
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.data.pages?.nodes ?? []).toHaveLength(0);
    }
  });

  it('persists form submissions in localStorage across reloads', () => {
    saveFormSubmission('/forms/intake', { name: 'Ada', email: 'ada@example.com' });
    const loaded = listFormSubmissions('/forms/intake');
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.values).toEqual({ name: 'Ada', email: 'ada@example.com' });
  });

  it('scopes saved table form links per connection and extracts imported document table names', () => {
    writeSavedTableFormLink('demo', 'item', { id: 'demo-1', slug: '/forms/demo-item' });
    writeSavedTableFormLink('live:https://api.example.com:db1:site1', 'item', {
      id: 'live-1',
      slug: '/forms/live-item',
    });

    expect(readSavedTableFormLink('demo', 'item')).toEqual({
      id: 'demo-1',
      slug: '/forms/demo-item',
    });
    expect(readSavedTableFormLink('live:https://api.example.com:db1:site1', 'item')).toEqual({
      id: 'live-1',
      slug: '/forms/live-item',
    });
    expect(readSavedTableFormLink('live:https://other.example.com:db2:site2', 'item')).toBeNull();

    const doc = createEmptyFormDocument() as unknown as {
      root?: { props?: Record<string, unknown> };
    };
    doc.root = { props: { table: 'distributor' } };
    expect(extractDocumentTableName(doc as unknown as ReturnType<typeof createEmptyFormDocument>)).toBe('distributor');
  });
});
