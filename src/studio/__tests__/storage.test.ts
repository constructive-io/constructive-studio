import { describe, expect, it } from 'vitest';

import { createDemoStorage, DEMO_DATABASE_ID } from '../storage.ts';

describe('demo storage bucket validation', () => {
  it('rejects duplicate bucket keys', async () => {
    const storage = createDemoStorage();
    await storage.createBucket(DEMO_DATABASE_ID, 'avatars', true);
    await expect(storage.createBucket(DEMO_DATABASE_ID, 'avatars', false)).rejects.toThrow(
      /already exists/i,
    );
  });

  it('enforces maxFileSize and allowedMimeTypes in upload and requestUpload', async () => {
    const storage = createDemoStorage();
    const bucket = await storage.createBucket(DEMO_DATABASE_ID, 'strict-images', true, undefined, {
      maxFileSize: 10,
      allowedMimeTypes: ['image/*'],
      allowCustomKeys: false,
      allowedOrigins: [],
      description: '',
    });

    const oversized = new File(['012345678901234'], 'big.png', { type: 'image/png' });
    await expect(storage.upload(DEMO_DATABASE_ID, bucket.key, oversized)).rejects.toThrow(
      /exceeds the 10 byte limit/i,
    );

    const wrongMime = new File(['hi'], 'notes.txt', { type: 'text/plain' });
    await expect(storage.upload(DEMO_DATABASE_ID, bucket.key, wrongMime)).rejects.toThrow(
      /not allowed/i,
    );

    expect(() =>
      storage.requestUpload({
        bucketKey: bucket.key,
        filename: 'big.png',
        contentType: 'image/png',
        size: 100,
        contentHash: 'abc123456789',
      }),
    ).toThrow(/exceeds the 10 byte limit/i);

    expect(() =>
      storage.requestUpload({
        bucketKey: bucket.key,
        filename: 'notes.txt',
        contentType: 'text/plain',
        size: 2,
        contentHash: 'def123456789',
      }),
    ).toThrow(/not allowed/i);
  });
});
