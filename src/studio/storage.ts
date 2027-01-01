import type { StorageImageVariant } from '@constructive-io/data';
import type { Bucket, BucketSettings, Storage, StoredFile } from '@constructive-workspace/plugin-storage';

import { BUCKETS, mimeOf } from './dataset.ts';

export const DEMO_DATABASE_ID = '00000000-0000-4000-8000-000000000000';
export const DEMO_SITE_ID = '00000000-0000-4000-8000-000000000001';

export interface DemoStoredFile extends StoredFile {
  isPublic: boolean;
  versions?: StorageImageVariant[];
}

export interface DemoStorage extends Storage {
  getBuckets(): readonly Bucket[];
  getFiles(): readonly DemoStoredFile[];
  getFileById(fileId: string): DemoStoredFile | undefined;
  getFileByFilename(filename: string): DemoStoredFile | undefined;
  getUrlSync(fileId: string): string | null;
  getVersionsSync(fileId: string): StorageImageVariant[] | undefined;
  requestUpload(input: {
    bucketKey?: string | null;
    isPublic?: boolean | null;
    contentHash: string;
    contentType: string;
    size: number;
    filename?: string | null;
  }): {
    file: DemoStoredFile;
    bucket: Bucket;
    deduplicated: boolean;
  };
  completeUpload(fileId: string, body: Blob): DemoStoredFile | null;
}

const columns = (settings: BucketSettings) => ({
  allowCustomKeys: settings.allowCustomKeys,
  allowedMimeTypes: settings.allowedMimeTypes.length ? settings.allowedMimeTypes : null,
  allowedOrigins: settings.allowedOrigins.length ? settings.allowedOrigins : null,
  maxFileSize: settings.maxFileSize === null ? null : String(settings.maxFileSize),
  description: settings.description.trim() || null,
});

function absoluteUrl(url: string): string {
  if (url.startsWith('blob:') || url.startsWith('data:') || /^https?:\/\//i.test(url)) return url;
  if (typeof location !== 'undefined' && location.origin && location.origin !== 'null') {
    return new URL(url, location.origin).href;
  }
  return url;
}

export function buildImageVersions(
  url: string,
  mimeType: string,
  size: number,
): StorageImageVariant[] | undefined {
  if (!mimeType.startsWith('image/')) return undefined;
  const resolved = absoluteUrl(url);
  const canAppendQuery = /^https?:\/\//i.test(resolved);
  const baseSize = Math.max(size || 12_000, 1_024);
  const specs = [
    { name: 'thumb', width: 320, height: 240, scale: 0.22 },
    { name: 'medium', width: 640, height: 480, scale: 0.55 },
    { name: 'large', width: 1200, height: 900, scale: 0.92 },
  ] as const;
  return specs.map(({ name, width, height, scale }) => ({
    name,
    width,
    height,
    format: 'webp',
    mimeType: 'image/webp',
    size: Math.round(baseSize * scale),
    url: canAppendQuery
      ? `${resolved}${resolved.includes('?') ? '&' : '?'}w=${width}&fmt=webp`
      : resolved,
  }));
}

export function createDemoStorage(): DemoStorage {
  let next = 0;
  const id = () => `00000000-0000-4000-8999-${String(++next).padStart(12, '0')}`;
  const buckets: Bucket[] = [];
  const files: DemoStoredFile[] = [];
  const urls = new Map<string, string>();
  const hashes = new Map<string, string>();

  const addBucket = (key: string, isPublic: boolean, description: string | null) => {
    const bucket: Bucket = {
      id: id(),
      key,
      isPublic,
      physicalName: `demo-${key}`,
      type: isPublic ? 'PUBLIC' : 'PRIVATE',
      allowCustomKeys: false,
      description,
    };
    buckets.push(bucket);
    return bucket;
  };

  const addFile = (
    bucket: Bucket,
    filename: string,
    mimeType: string,
    size: number,
    url: string,
    status: StoredFile['status'] = 'PROCESSED',
    key = filename,
  ): DemoStoredFile => {
    const fileId = id();
    const uniqueKey = files.some((item) => item.key === key) ? `${fileId.slice(-12)}/${key}` : key;
    const file: DemoStoredFile = {
      id: fileId,
      bucketId: bucket.id,
      key: uniqueKey,
      filename,
      mimeType,
      size,
      status,
      isPublic: bucket.isPublic,
      rejectionReason: null,
      createdAt: new Date(Date.UTC(2026, 3, 1, 9, next)).toISOString(),
      versions: url ? buildImageVersions(url, mimeType, size) : undefined,
    };
    files.unshift(file);
    if (url) urls.set(file.id, url);
    return file;
  };

  const seededFiles = new Set<string>();
  for (const seed of BUCKETS) {
    const bucket = addBucket(seed.key, seed.isPublic, seed.description);
    for (const name of seed.files) {
      seededFiles.add(name);
      const mime = mimeOf(name);
      const file = addFile(bucket, name, mime, 0, `/demo/${name}`);
      if (typeof fetch === 'function' && typeof location !== 'undefined' && /^https?:/i.test(location.protocol)) {
        void fetch(`/demo/${name}`)
          .then((response) => (response.ok ? response.blob() : null))
          .then((blob) => {
            if (!blob) return;
            file.size = blob.size;
            file.versions = buildImageVersions(`/demo/${name}`, mime, blob.size);
          })
          .catch(() => undefined);
      }
    }
    for (const link of seed.links) {
      addFile(bucket, link.filename, 'text/uri-list', link.url.length, link.url);
    }
  }

  const publicBucket = buckets.find((bucket) => bucket.key === 'public-media') ?? buckets[0];
  if (publicBucket) {
    const extraCatalogImages = [
      'chair-2.svg', 'chair-3.svg', 'chair-4.svg',
      'rug-1.svg', 'rug-3.svg', 'rug-4.svg',
      'shelf-2.svg', 'shelf-3.svg', 'shelf-4.svg',
      'table-2.svg', 'table-3.svg', 'table-4.svg',
      'lamp-2.svg', 'lamp-3.svg', 'lamp-4.svg',
      'sneaker-2.svg', 'sneaker-3.svg', 'sneaker-4.svg',
    ];
    for (const name of extraCatalogImages) {
      if (seededFiles.has(name)) continue;
      seededFiles.add(name);
      const mime = mimeOf(name);
      addFile(publicBucket, name, mime, 0, `/demo/${name}`);
    }
  }

  const validateBucketUpload = (
    bucket: Bucket,
    filename: string,
    mimeType: string,
    size: number,
  ) => {
    const maxBytes = bucket.maxFileSize ? Number(bucket.maxFileSize) : null;
    if (maxBytes && Number.isFinite(maxBytes) && size > maxBytes) {
      throw new Error(`"${filename}" exceeds the ${maxBytes} byte limit of "${bucket.key}".`);
    }
    const allowed = bucket.allowedMimeTypes;
    if (allowed && allowed.length > 0) {
      const normalized = (mimeType || 'application/octet-stream').toLowerCase();
      const permitted = allowed.some((rule) => {
        const clean = rule.trim().toLowerCase();
        if (!clean || clean === '*/*') return true;
        if (clean.endsWith('/*')) return normalized.startsWith(clean.slice(0, -1));
        return normalized === clean;
      });
      if (!permitted) {
        throw new Error(`File type "${normalized}" is not allowed in bucket "${bucket.key}".`);
      }
    }
  };

  return {
    getBuckets() {
      return buckets;
    },
    getFiles() {
      return files;
    },
    getFileById(fileId) {
      return files.find((file) => file.id === fileId);
    },
    getFileByFilename(filename) {
      return files.find((file) => file.filename === filename || file.key === filename);
    },
    getUrlSync(fileId) {
      const raw = urls.get(fileId);
      return raw ? absoluteUrl(raw) : null;
    },
    getVersionsSync(fileId) {
      const file = files.find((item) => item.id === fileId);
      if (!file) return undefined;
      if (file.versions) return file.versions;
      const raw = urls.get(fileId);
      if (!raw || !file.mimeType) return undefined;
      file.versions = buildImageVersions(raw, file.mimeType, Number(file.size ?? 0));
      return file.versions;
    },
    requestUpload(input) {
      const bucket =
        (input.bucketKey ? buckets.find((item) => item.key === input.bucketKey) : undefined) ??
        buckets.find((item) => item.isPublic === (input.isPublic !== false)) ??
        buckets[0];
      if (!bucket) throw new Error('No storage bucket is available.');
      const filename = input.filename || `${input.contentHash.slice(0, 12)}`;
      const contentType = input.contentType || 'application/octet-stream';
      validateBucketUpload(bucket, filename, contentType, input.size);
      const existingId = hashes.get(`${bucket.id}:${input.contentHash}`);
      const existing = existingId ? files.find((item) => item.id === existingId) : undefined;
      if (existing && existing.status !== 'REQUESTED') {
        return { file: existing, bucket, deduplicated: true };
      }
      const file = addFile(
        bucket,
        filename,
        contentType,
        input.size,
        '',
        'REQUESTED',
        `uploads/${filename}`,
      );
      hashes.set(`${bucket.id}:${input.contentHash}`, file.id);
      return { file, bucket, deduplicated: false };
    },
    completeUpload(fileId, body) {
      const file = files.find((item) => item.id === fileId);
      if (!file) return null;
      const url = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(body) : `demo://blob/${fileId}`;
      urls.set(file.id, url);
      file.size = body.size;
      file.status = 'PROCESSED';
      if (file.mimeType) {
        file.versions = buildImageVersions(url, file.mimeType, body.size);
      }
      return file;
    },
    async listBuckets() {
      return [...buckets];
    },
    async listFiles(_databaseId, bucketId) {
      return files.filter((file) => file.bucketId === bucketId);
    },
    async createBucket(_databaseId, key, isPublic, _signal, settings) {
      const normalizedKey = key.trim();
      if (!normalizedKey) {
        throw new Error('Bucket name cannot be empty.');
      }
      if (buckets.some((item) => item.key.toLowerCase() === normalizedKey.toLowerCase())) {
        throw new Error(`Bucket "${normalizedKey}" already exists.`);
      }
      const bucket = addBucket(normalizedKey, isPublic, null);
      return Object.assign(bucket, settings && columns(settings));
    },
    async updateBucket(bucketId, settings) {
      const bucket = buckets.find((item) => item.id === bucketId);
      if (!bucket) throw new Error('Bucket not found.');
      Object.assign(
        bucket,
        columns(settings),
        settings.isPublic === undefined
          ? {}
          : { isPublic: settings.isPublic, type: settings.isPublic ? 'PUBLIC' : 'PRIVATE' },
      );
    },
    async upload(_databaseId, bucketKey, blob, onProgress) {
      const bucket = buckets.find((item) => item.key === bucketKey);
      if (!bucket) throw new Error(`Bucket "${bucketKey}" not found.`);
      const contentType = blob.type || 'application/octet-stream';
      validateBucketUpload(bucket, blob.name, contentType, blob.size);
      onProgress?.(35);
      const url = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(blob) : `demo://blob/${Date.now()}`;
      const file = addFile(
        bucket,
        blob.name,
        contentType,
        blob.size,
        url,
        'PROCESSED',
        `uploads/${blob.name}`,
      );
      onProgress?.(100);
      return { file, deduplicated: false };
    },
    async downloadUrl(fileId) {
      const url = urls.get(fileId);
      if (!url) throw new Error('File not found.');
      return absoluteUrl(url);
    },
    async remove(fileId) {
      const index = files.findIndex((item) => item.id === fileId);
      if (index !== -1) files.splice(index, 1);
      urls.delete(fileId);
    },
  };
}

let sharedDemoStorage: DemoStorage | null = null;

export function getDemoStorage(): DemoStorage {
  sharedDemoStorage ??= createDemoStorage();
  return sharedDemoStorage;
}
