import {
  createConstructiveMarkdownImageAdapter,
  type ConstructiveMarkdownImageAdapter,
} from '@constructive-io/blocks-ui/connected';
import type {
  GraphQLExecutor,
  StorageBucketSummary,
  StorageObjectStatus,
  StorageObjectSummary,
  StorageResolvedImage,
  StorageTransport,
} from '@constructive-io/data';
import type { Bucket, Storage, StoredFile } from '@constructive-workspace/plugin-storage';
import { QueryClient } from '@tanstack/react-query';
import type { MetaTable } from 'meta-to-blocks';

import { createDemoBackend } from './backend.ts';
import { ENUMS, TABLES, type Column, type ColumnType } from './dataset.ts';
import { createDemoStorageBackend } from './storage-backend.ts';
import { DEMO_DATABASE_ID, getDemoStorage } from './storage.ts';

export const studioQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function sqlTableName(typeName: string): string {
  return typeName
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
}

let sharedBackend: ReturnType<typeof createDemoBackend> | null = null;

export function getDemoBackend() {
  const origin =
    typeof location !== 'undefined' && location.origin && location.origin !== 'null'
      ? location.origin
      : 'http://localhost:5173';
  sharedBackend ??= createDemoBackend(origin);
  return sharedBackend;
}

let sharedStorageBackend: ReturnType<typeof createDemoStorageBackend> | null = null;

export function getDemoStorageBackend() {
  sharedStorageBackend ??= createDemoStorageBackend();
  return sharedStorageBackend;
}

export const demoMetaExecute: GraphQLExecutor = <TResult = unknown>(
  document: string,
  variables?: Record<string, unknown>,
) => getDemoBackend().execute<TResult>(document, variables);

const toBucketSummary = (bucket: Bucket): StorageBucketSummary => ({
  id: bucket.id,
  key: bucket.key,
  visibility: bucket.type === 'TEMP' ? 'temp' : bucket.isPublic ? 'public' : 'private',
  isPublic: bucket.isPublic,
  allowCustomKeys: Boolean(bucket.allowCustomKeys),
  allowedMimeTypes: bucket.allowedMimeTypes ?? undefined,
  maxFileSize: bucket.maxFileSize ? Number(bucket.maxFileSize) : null,
  allowedOrigins: bucket.allowedOrigins ?? undefined,
  description: bucket.description ?? null,
});

const toObjectStatus = (status: StoredFile['status']): StorageObjectStatus => {
  if (status === 'REQUESTED') return 'requested';
  if (status === 'UPLOADED') return 'uploaded';
  return 'processed';
};

const toObjectSummary = (
  file: StoredFile,
  isPublic: boolean,
  downloadUrl: string | null,
): StorageObjectSummary => ({
  id: file.id,
  bucketId: file.bucketId,
  key: file.key,
  filename: file.filename,
  mimeType: file.mimeType ?? 'application/octet-stream',
  size: typeof file.size === 'number' ? file.size : Number(file.size ?? 0),
  isPublic,
  status: toObjectStatus(file.status),
  createdAt: file.createdAt ?? new Date().toISOString(),
  downloadUrl,
});

export function createStorageTransportFromPlugin(
  storage: Storage,
  defaultDatabaseId: string,
  endpoint = 'constructive://storage',
): StorageTransport {
  const demo = 'getVersionsSync' in storage ? (storage as ReturnType<typeof getDemoStorage>) : null;
  return {
    endpoint,
    async listBuckets(input) {
      const databaseId = input?.databaseId ?? defaultDatabaseId;
      const list = await storage.listBuckets(databaseId);
      return list.map(toBucketSummary);
    },
    async listObjects(input) {
      const databaseId = input.databaseId ?? defaultDatabaseId;
      const [buckets, files] = await Promise.all([
        storage.listBuckets(databaseId),
        storage.listFiles(databaseId, input.bucketId),
      ]);
      const bucket = buckets.find((item) => item.id === input.bucketId);
      const isPublic = bucket?.isPublic ?? true;
      const query = input.query?.trim().toLowerCase() ?? '';
      const filtered = query
        ? files.filter(
            (file) =>
              (file.filename ?? '').toLowerCase().includes(query) ||
              file.key.toLowerCase().includes(query) ||
              (file.mimeType ?? '').toLowerCase().includes(query),
          )
        : files;
      const limited = input.limit ? filtered.slice(0, input.limit) : filtered;
      return Promise.all(
        limited.map(async (file) => {
          const url = await storage.downloadUrl(file.id).catch(() => null);
          return toObjectSummary(file, isPublic, url);
        }),
      );
    },
    async uploadObject(input) {
      const databaseId = input.databaseId ?? defaultDatabaseId;
      const buckets = await storage.listBuckets(databaseId);
      const chosen =
        (input.bucketKey ? buckets.find((bucket) => bucket.key === input.bucketKey) : undefined) ??
        buckets.find((bucket) => bucket.isPublic === (input.isPublic ?? true)) ??
        buckets[0];
      if (!chosen) throw new Error('No storage bucket is available.');
      const { file, deduplicated } = await storage.upload(
        databaseId,
        chosen.key,
        input.file,
        (percentage) => {
          input.onProgress?.({
            loaded: Math.round((input.file.size * percentage) / 100),
            total: input.file.size,
            percentage,
          });
        },
      );
      return {
        uploadUrl: null,
        uploadHeaders: null,
        fileId: file.id,
        key: file.key,
        deduplicated,
        expiresAt: null,
        file: {
          id: file.id,
          key: file.key,
          bucket_id: file.bucketId,
          mime: file.mimeType ?? undefined,
          size: typeof file.size === 'number' ? file.size : Number(file.size ?? 0),
          filename: file.filename ?? undefined,
        },
      };
    },
    async getDownloadUrl(fileId) {
      return storage.downloadUrl(fileId).catch(() => null);
    },
    async getImageUrls(fileIds, options) {
      const targetWidth = options?.width ?? 0;
      const entries = await Promise.all(
        fileIds.map(async (fileId) => {
          const versions = demo?.getVersionsSync(fileId);
          if (versions && versions.length > 0 && targetWidth > 0) {
            const match =
              versions.find((variant) => (variant.width ?? 0) >= targetWidth) ??
              versions[versions.length - 1];
            if (match?.url) return [fileId, match.url] as const;
          }
          const url = await storage.downloadUrl(fileId).catch(() => null);
          return url ? ([fileId, url] as const) : null;
        }),
      );
      const result = new Map<string, string>();
      for (const entry of entries) {
        if (entry) result.set(entry[0], entry[1]);
      }
      return result;
    },
    async getImageVariants(fileIds) {
      const entries = await Promise.all(
        fileIds.map(async (fileId) => {
          const url = await storage.downloadUrl(fileId).catch(() => null);
          if (!url) return null;
          const stored = demo?.getFileById(fileId);
          const variants = demo?.getVersionsSync(fileId);
          const resolved: StorageResolvedImage = {
            src: url,
            ...(variants && variants.length > 0 ? { variants, width: 1200, height: 900 } : {}),
            ...(stored?.filename ? { filename: stored.filename } : {}),
            ...(stored?.mimeType ? { mimeType: stored.mimeType } : {}),
          };
          return [fileId, resolved] as const;
        }),
      );
      const result = new Map<string, StorageResolvedImage>();
      for (const entry of entries) {
        if (entry) result.set(entry[0], entry[1]);
      }
      return result;
    },
    async deleteObject(fileId) {
      await storage.remove(fileId);
    },
  };
}

let sharedDemoTransport: StorageTransport | null = null;

export function getDemoStorageTransport(): StorageTransport {
  sharedDemoTransport ??= createStorageTransportFromPlugin(
    getDemoStorage(),
    DEMO_DATABASE_ID,
    'demo://storage',
  );
  return sharedDemoTransport;
}

let sharedMarkdownImageAdapter: ConstructiveMarkdownImageAdapter | null = null;

export function getDemoMarkdownImageAdapter(): ConstructiveMarkdownImageAdapter {
  sharedMarkdownImageAdapter ??= createConstructiveMarkdownImageAdapter({
    transport: getDemoStorageTransport(),
    databaseId: DEMO_DATABASE_ID,
    bucketKey: 'public-media',
    isPublic: true,
  });
  return sharedMarkdownImageAdapter;
}

const META_GQL_TYPES: Record<ColumnType, string> = {
  uuid: 'UUID',
  text: 'String',
  url: 'String',
  bool: 'Boolean',
  int4: 'Int',
  numeric: 'BigFloat',
  jsonb: 'JSON',
  ltree: 'LTree',
  inet: 'InternetAddress',
  interval: 'Interval',
  int4range: 'IntRange',
  tstzrange: 'DatetimeRange',
  timestamptz: 'Datetime',
  image: 'Image',
  upload: 'Upload',
  geometry: 'GeoJSON',
  point: 'Point',
  item_category: 'ItemCategory',
};

const toSnakeCase = (value: string) => value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

function toMetaField(column: Column) {
  const enumValues = ENUMS[column.type as keyof typeof ENUMS];
  const isImageOrUpload = column.type === 'image' || column.type === 'upload';
  return {
    name: column.name,
    columnName: toSnakeCase(column.name),
    isPrimaryKey: column.name === 'id',
    isForeignKey: Boolean(column.references),
    isNotNull: Boolean(column.required || column.name === 'id'),
    hasDefault: column.name === 'id',
    type: {
      gqlType: META_GQL_TYPES[column.type],
      pgType:
        column.type === 'geometry'
          ? `geometry(${column.subtype ?? 'Geometry'},4326)`
          : column.type,
      isArray: Boolean(column.array),
      subtype: column.subtype ?? null,
    },
    ...(enumValues
      ? { enumValues: { name: META_GQL_TYPES[column.type], values: [...enumValues] } }
      : {}),
    ...(isImageOrUpload
      ? {
          file: {
            kind: column.type === 'image' ? ('image' as const) : ('upload' as const),
            isMultiple: Boolean(column.array),
            isPublic: column.type === 'image',
          },
        }
      : {}),
  };
}

export const DEMO_META_TABLES: readonly MetaTable[] = TABLES.map((table) => {
  const fields = table.columns.map(toMetaField);
  const foreignKey = table.columns
    .filter((column) => Boolean(column.references))
    .map((column) => {
      const metaField = fields.find((field) => field.name === column.name);
      return {
        name: `${table.name}_${column.name}_fkey`,
        fields: metaField ? [metaField] : [],
        referencedTable: column.references!,
        referencedFields: ['id'],
        refTable: { name: column.references! },
      };
    });
  return {
    name: sqlTableName(table.name),
    schemaName: 'public',
    fields,
    ...(foreignKey.length > 0 ? { constraints: { foreignKey } } : {}),
  };
});
