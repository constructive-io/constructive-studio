import {
  createError,
  toCamelCasePlural,
  toCreateMutationName,
  toDeleteMutationName,
  toUpdateMutationName,
  type MetaQuery,
  type MetaschemaTable,
} from '@constructive-io/data';
import type { SheetsExecuteFn, SheetsPutFn } from '@constructive-io/sheets';
import { buildMetaSchemaSdl, createModelBackend } from '@constructive-io/sheets/testing';
import { buildSchema, graphql } from 'graphql';

import { DEMO_DATABASE_ID, getDemoStorage, type DemoStoredFile } from './storage.ts';

type ColumnSpec = {
  name: string;
  gqlType: string;
  pgType: string;
  isArray?: boolean;
  isPrimaryKey?: boolean;
  isNotNull?: boolean;
  hasDefault?: boolean;
};

function makeField(spec: ColumnSpec) {
  return {
    name: spec.name,
    isPrimaryKey: Boolean(spec.isPrimaryKey),
    isForeignKey: false,
    isNotNull: Boolean(spec.isNotNull),
    hasDefault: Boolean(spec.hasDefault),
    description: null,
    enumValues: null,
    type: {
      gqlType: spec.gqlType,
      isArray: Boolean(spec.isArray),
      pgType: spec.isArray ? `${spec.pgType}Array` : spec.pgType,
      isNotNull: Boolean(spec.isNotNull),
      hasDefault: Boolean(spec.hasDefault),
      subtype: null,
      encoding: null,
    },
  };
}

function makeTable(
  name: string,
  columns: ColumnSpec[],
  storageMeta: Record<string, unknown> | null = null,
): MetaschemaTable {
  const fields = columns.map(makeField);
  const pk = fields.find((f) => f.isPrimaryKey)!;
  const primaryKey = { name: `${name}_pkey`, fields: [pk] };
  return {
    name,
    schemaName: 'public',
    query: {
      all: toCamelCasePlural(name),
      one: null,
      create: toCreateMutationName(name),
      update: toUpdateMutationName(name),
      delete: toDeleteMutationName(name),
    },
    fields,
    inflection: {
      tableType: name,
      allRows: toCamelCasePlural(name),
      connection: `${name}Connection`,
      filterType: `${name}Filter`,
      orderByType: `${name}OrderBy`,
    },
    indexes: [],
    constraints: { primaryKey, unique: [], foreignKey: [] },
    foreignKeyConstraints: [],
    primaryKeyConstraints: [primaryKey],
    uniqueConstraints: [],
    relations: { belongsTo: [], has: [], hasOne: [], hasMany: [], manyToMany: [] },
    storage: storageMeta,
    search: null,
    i18n: null,
    realtime: null,
    scope: null,
  } as unknown as MetaschemaTable;
}

const BUCKET_TABLE = makeTable('AppBucket', [
  { name: 'id', gqlType: 'UUID', pgType: 'uuid', isPrimaryKey: true, isNotNull: true, hasDefault: true },
  { name: 'databaseId', gqlType: 'UUID', pgType: 'uuid', isNotNull: true },
  { name: 'key', gqlType: 'String', pgType: 'text', isNotNull: true },
  { name: 'type', gqlType: 'String', pgType: 'text' },
  { name: 'isPublic', gqlType: 'Boolean', pgType: 'bool' },
  { name: 'allowCustomKeys', gqlType: 'Boolean', pgType: 'bool' },
  { name: 'allowedMimeTypes', gqlType: 'String', pgType: 'text', isArray: true },
  { name: 'maxFileSize', gqlType: 'Int', pgType: 'int4' },
  { name: 'allowedOrigins', gqlType: 'String', pgType: 'text', isArray: true },
  { name: 'description', gqlType: 'String', pgType: 'text' },
  { name: 'createdAt', gqlType: 'Datetime', pgType: 'timestamptz' },
]);

const FILE_TABLE = makeTable(
  'AppFile',
  [
    { name: 'id', gqlType: 'UUID', pgType: 'uuid', isPrimaryKey: true, isNotNull: true, hasDefault: true },
    { name: 'databaseId', gqlType: 'UUID', pgType: 'uuid', isNotNull: true },
    { name: 'bucketId', gqlType: 'UUID', pgType: 'uuid', isNotNull: true },
    { name: 'key', gqlType: 'String', pgType: 'text', isNotNull: true },
    { name: 'filename', gqlType: 'String', pgType: 'text' },
    { name: 'mimeType', gqlType: 'String', pgType: 'text' },
    { name: 'size', gqlType: 'Int', pgType: 'int4' },
    { name: 'status', gqlType: 'String', pgType: 'text' },
    { name: 'isPublic', gqlType: 'Boolean', pgType: 'bool' },
    { name: 'downloadUrl', gqlType: 'String', pgType: 'text' },
    { name: 'versions', gqlType: 'JSON', pgType: 'jsonb' },
    { name: 'createdAt', gqlType: 'Datetime', pgType: 'timestamptz' },
  ],
  {
    isFilesTable: true,
    bucketsType: 'AppBucket',
    downloadUrlField: 'downloadUrl',
    upload: {
      mutation: 'uploadAppFile',
      inputType: 'UploadAppFileInput',
      payloadType: 'UploadAppFilePayload',
    },
  },
);

const STORAGE_TABLES = [BUCKET_TABLE, FILE_TABLE];

function buildStorageSdl(): string {
  const base = buildMetaSchemaSdl(STORAGE_TABLES);
  const uploadTypes = `
input UploadAppFileInput {
  contentHash: String!
  contentType: String!
  size: Int!
  filename: String
  bucketKey: String
  isPublic: Boolean
  databaseId: UUID
}

type UploadAppFilePayload {
  uploadUrl: String
  uploadHeaders: JSON
  fileId: UUID!
  key: String!
  deduplicated: Boolean!
  expiresAt: Datetime
  file: JSON!
}
`;
  const withMutation = base.replace(
    /type Mutation \{/,
    'type Mutation {\n  uploadAppFile(input: UploadAppFileInput!): UploadAppFilePayload',
  );
  const scalars = ['JSON', 'Datetime']
    .filter((scalar) => !withMutation.includes(`scalar ${scalar}\n`))
    .map((scalar) => `scalar ${scalar}`)
    .join('\n');
  return [withMutation, scalars, uploadTypes].filter(Boolean).join('\n');
}

function fileProjection(file: DemoStoredFile) {
  return {
    id: file.id,
    key: file.key,
    bucket_id: file.bucketId,
    mime: file.mimeType ?? 'application/octet-stream',
    size: typeof file.size === 'number' ? file.size : Number(file.size ?? 0),
    ...(file.filename ? { filename: file.filename } : {}),
    ...(file.versions ? { versions: file.versions } : {}),
  };
}

export function createDemoStorageBackend() {
  const storage = getDemoStorage();
  const schema = buildSchema(buildStorageSdl());
  const meta = { _meta: { tables: STORAGE_TABLES } } as unknown as MetaQuery;
  const rows: Record<string, Record<string, unknown>[]> = {
    AppBucket: [],
    AppFile: [],
  };

  const syncRows = () => {
    rows.AppBucket = storage.getBuckets().map((bucket) => ({
      id: bucket.id,
      databaseId: DEMO_DATABASE_ID,
      key: bucket.key,
      type: bucket.type,
      isPublic: bucket.isPublic,
      allowCustomKeys: Boolean(bucket.allowCustomKeys),
      allowedMimeTypes: bucket.allowedMimeTypes ?? null,
      maxFileSize: bucket.maxFileSize ? Number(bucket.maxFileSize) : null,
      allowedOrigins: bucket.allowedOrigins ?? null,
      description: bucket.description ?? null,
      createdAt: new Date(Date.UTC(2026, 3, 1, 9, 0)).toISOString(),
    }));
    rows.AppFile = storage.getFiles().map((file) => ({
      id: file.id,
      databaseId: DEMO_DATABASE_ID,
      bucketId: file.bucketId,
      key: file.key,
      filename: file.filename ?? null,
      mimeType: file.mimeType ?? 'application/octet-stream',
      size: typeof file.size === 'number' ? file.size : Number(file.size ?? 0),
      status: String(file.status).toLowerCase(),
      isPublic: file.isPublic,
      downloadUrl: storage.getUrlSync(file.id),
      versions: storage.getVersionsSync(file.id) ?? null,
      createdAt: file.createdAt ?? new Date().toISOString(),
    }));
  };

  syncRows();
  const modelBackend = createModelBackend({ schema, meta, rows });

  const execute: SheetsExecuteFn = async <T,>(
    document: unknown,
    variables?: Record<string, unknown>,
  ): Promise<T> => {
    const source = String(document);
    syncRows();

    if (/\buploadAppFile\s*\(/.test(source)) {
      const result = await graphql({
        schema,
        source,
        variableValues: variables,
        rootValue: {
          uploadAppFile: (args: {
            input: {
              contentHash: string;
              contentType: string;
              size: number;
              filename?: string | null;
              bucketKey?: string | null;
              isPublic?: boolean | null;
            };
          }) => {
            const { file, deduplicated } = storage.requestUpload(args.input);
            syncRows();
            if (deduplicated) {
              return {
                uploadUrl: null,
                uploadHeaders: null,
                fileId: file.id,
                key: file.key,
                deduplicated: true,
                expiresAt: null,
                file: fileProjection(file),
              };
            }
            return {
              uploadUrl: `demo://put/${file.id}`,
              uploadHeaders: { 'Content-Type': args.input.contentType || 'application/octet-stream' },
              fileId: file.id,
              key: file.key,
              deduplicated: false,
              expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
              file: fileProjection(file),
            };
          },
        },
      });
      if (result.errors?.length) throw createError.graphql(result.errors[0]!.message);
      return result.data as T;
    }

    if (/\bdeleteAppFile\s*\(/.test(source)) {
      const input = (variables?.input ?? {}) as { id?: string };
      if (input.id) await storage.remove(input.id);
      syncRows();
    }

    const res = await modelBackend.execute<T>(document as string, variables);
    const byId = new Map<string, string>();
    const byKey = new Map<string, string>();
    for (const file of storage.getFiles()) {
      const url = storage.getUrlSync(file.id);
      if (url) {
        byId.set(file.id, url);
        if (!byKey.has(file.key)) byKey.set(file.key, url);
      }
    }
    const rewriteMockUrls = (node: unknown, parentId?: string): unknown => {
      if (typeof node === 'string') {
        const match = /^https:\/\/storage\.mock\/download\/([^?]+)/.exec(node);
        if (match) {
          if (parentId && byId.has(parentId)) return byId.get(parentId)!;
          const key = decodeURIComponent(match[1]!);
          return byKey.get(key) ?? node;
        }
        return node;
      }
      if (Array.isArray(node)) return node.map((item) => rewriteMockUrls(item));
      if (node && typeof node === 'object') {
        const record = node as Record<string, unknown>;
        const nodeId = typeof record.id === 'string' ? record.id : undefined;
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(record)) {
          out[k] = rewriteMockUrls(v, nodeId);
        }
        return out;
      }
      return node;
    };
    return rewriteMockUrls(res) as T;
  };

  const put: SheetsPutFn = async (url, body, options) => {
    const match = /^demo:\/\/put\/(.+)$/.exec(url);
    if (!match) {
      throw new Error(`Unsupported demo PUT target: ${url}`);
    }
    const fileId = match[1]!;
    options.onProgress?.({ loaded: Math.round(body.size * 0.5), total: body.size, percentage: 50 });
    storage.completeUpload(fileId, body);
    syncRows();
    options.onProgress?.({ loaded: body.size, total: body.size, percentage: 100 });
    return { status: 200, statusText: 'OK', body: '' };
  };

  return { endpoint: 'demo://storage', execute, put };
}
