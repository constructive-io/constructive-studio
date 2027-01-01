import {
  toCamelCasePlural,
  toCreateMutationName,
  toDeleteMutationName,
  toUpdateMutationName,
  type MetaQuery,
  type MetaschemaTable,
} from '@constructive-io/data';
import { buildMetaSchemaSdl, createModelBackend } from '@constructive-io/sheets/testing';
import { buildSchema } from 'graphql';

import { ENUMS, TABLES, type Column, type ColumnType, type Table } from './dataset.ts';
import { getDemoStorage } from './storage.ts';

const GQL: Record<ColumnType, string> = {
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

const range = (name: string, bound: string) => `
type ${name} { start: ${name}Bound end: ${name}Bound }
type ${name}Bound { value: ${bound}! inclusive: Boolean! }
input ${name}Input { start: ${name}BoundInput end: ${name}BoundInput }
input ${name}BoundInput { value: ${bound}! inclusive: Boolean! }`;
const object = (name: string, fields: string) => `
type ${name} { ${fields} }
input ${name}Input { ${fields} }`;

const OBJECTS: Record<string, string> = {
  IntRange: range('IntRange', 'Int'),
  DatetimeRange: range('DatetimeRange', 'Datetime'),
  Interval: object('Interval', 'years: Int months: Int days: Int hours: Int minutes: Int seconds: Float'),
  Point: object('Point', 'x: Float! y: Float!'),
  GeoJSON: 'type GeoJSON { geojson: JSON srid: Int }',
};

const field = (column: Column) => {
  const type = {
    gqlType: GQL[column.type],
    isArray: column.array ?? false,
    pgType: column.array ? `${column.type}Array` : column.type,
    isNotNull: column.required ?? false,
    hasDefault: column.name === 'id',
    subtype: column.subtype ?? null,
    encoding: null,
  };
  const values = ENUMS[column.type as keyof typeof ENUMS];
  return {
    name: column.name,
    isPrimaryKey: column.name === 'id',
    isForeignKey: Boolean(column.references),
    isNotNull: type.isNotNull,
    hasDefault: type.hasDefault,
    description: null,
    enumValues: values ? { name: GQL[column.type], values } : null,
    type,
  };
};

const fieldsOf = (table: Table) => table.columns.map(field);
const named = (table: Table, name: string) => fieldsOf(table).find((item) => item.name === name)!;
const plural = (name: string) => toCamelCasePlural(name);

function metaTable(table: Table): MetaschemaTable {
  const primaryKey = { name: `${table.name}_pkey`, fields: [named(table, 'id')] };
  const foreignKeys = table.columns
    .filter((column) => column.references)
    .map((column) => {
      const target = TABLES.find((other) => other.name === column.references)!;
      return {
        column,
        constraint: {
          name: `${table.name}_${column.name}_fkey`,
          fields: [named(table, column.name)],
          referencedTable: target.name,
          referencedFields: ['id'],
          refFields: [named(target, 'id')],
          refTable: { name: target.name },
        },
      };
    });
  const belongsTo = foreignKeys.map(({ column }) => ({
    fieldName: column.name.replace(/Id$/, ''),
    isUnique: false,
    type: column.references!,
    keys: [named(table, column.name)],
    references: { name: column.references! },
  }));
  const constraints = foreignKeys.map((key) => key.constraint);
  return {
    name: table.name,
    schemaName: 'public',
    query: {
      all: plural(table.name),
      one: null,
      create: toCreateMutationName(table.name),
      update: toUpdateMutationName(table.name),
      delete: toDeleteMutationName(table.name),
    },
    fields: fieldsOf(table),
    inflection: {
      tableType: table.name,
      allRows: plural(table.name),
      connection: `${table.name}Connection`,
      filterType: `${table.name}Filter`,
      orderByType: `${table.name}OrderBy`,
    },
    indexes: [],
    constraints: { primaryKey, unique: [], foreignKey: constraints },
    foreignKeyConstraints: constraints,
    primaryKeyConstraints: [primaryKey],
    uniqueConstraints: [],
    relations: { belongsTo, has: [], hasOne: [], hasMany: [], manyToMany: [] },
    storage: null,
    search: null,
    i18n: null,
    realtime: null,
    scope: null,
  } as unknown as MetaschemaTable;
}

function buildSdl(tables: MetaschemaTable[]) {
  let sdl = buildMetaSchemaSdl(tables);
  const extras: string[] = [];
  for (const [name, definition] of Object.entries(OBJECTS)) {
    sdl = sdl
      .split('\n')
      .map((line) =>
        line.startsWith(`scalar ${name}`)
          ? ''
          : line.startsWith('input ') && !line.startsWith(`input ${name}Filter `)
            ? line.replace(new RegExp(`(\\w: \\[?)${name}\\b`, 'g'), `$1${name}Input`)
            : line,
      )
      .join('\n')
      .replace(
        new RegExp(`input ${name}(List)?Filter \\{[^}]*\\}`, 'g'),
        `input ${name}$1Filter { isNull: Boolean }`,
      );
    if (name === 'GeoJSON') {
      sdl = sdl.replace(/(input [^\n]*)/g, (line) => line.replace(/\bGeoJSONInput\b/g, 'JSON'));
    }
    extras.push(definition);
  }
  for (const [name, values] of Object.entries(ENUMS)) {
    sdl = sdl.replace(`scalar ${GQL[name as ColumnType]}\n`, '');
    extras.push(`enum ${GQL[name as ColumnType]} { ${values.join(' ')} }`);
  }
  for (const scalar of ['JSON', 'Datetime']) {
    if (!sdl.includes(`scalar ${scalar}\n`)) extras.push(`scalar ${scalar}`);
  }
  return [sdl, ...extras].join('\n');
}

function hydrateMediaValue(value: unknown, origin: string): unknown {
  if (typeof value !== 'string' || !value) return value;
  if (value.startsWith('/demo/')) {
    const filename = value.slice('/demo/'.length);
    const storage = getDemoStorage();
    const stored = storage.getFileByFilename(filename);
    if (stored) {
      const versions = storage.getVersionsSync(stored.id);
      return {
        id: stored.id,
        key: stored.key,
        bucket_id: stored.bucketId,
        mime: stored.mimeType ?? 'application/octet-stream',
        size: typeof stored.size === 'number' ? stored.size : Number(stored.size ?? 0),
        filename: stored.filename ?? filename,
        ...(versions ? { versions } : {}),
      };
    }
    return `${origin}${value}`;
  }
  return value;
}

function hydrateTableRows(table: Table, origin: string): Record<string, unknown>[] {
  const mediaCols = new Set(
    table.columns
      .filter((col) => col.type === 'image' || col.type === 'upload')
      .map((col) => col.name),
  );
  return table.rows.map((rawRow) => {
    const row: Record<string, unknown> = JSON.parse(JSON.stringify(rawRow));
    for (const col of mediaCols) {
      const val = row[col];
      if (Array.isArray(val)) {
        row[col] = val.map((item) => hydrateMediaValue(item, origin));
      } else if (val != null) {
        row[col] = hydrateMediaValue(val, origin);
      }
    }
    if (
      table.name === 'Item' &&
      !row.media &&
      typeof row.videoUrl === 'string' &&
      /vimeo\.com\//i.test(row.videoUrl)
    ) {
      row.media = {
        url: row.videoUrl,
        provider: 'vimeo',
        mime: 'video/vimeo',
      };
    }
    return row;
  });
}

type Rows = Record<string, Record<string, unknown>[]>;

function applyForeignKeys(rows: Rows, before: Record<string, unknown[]>) {
  for (const table of TABLES) {
    for (const column of table.columns) {
      if (!column.references) continue;
      const left = new Set(rows[column.references]!.map((row) => row.id));
      const removed = new Set(before[column.references]!.filter((id) => !left.has(id)));
      const orphaned = (row: Record<string, unknown>) => removed.has(row[column.name]);
      if (column.cascade) {
        const list = rows[table.name]!;
        for (let i = list.length - 1; i >= 0; i--) if (orphaned(list[i]!)) list.splice(i, 1);
      } else {
        for (const row of rows[table.name]!) if (orphaned(row)) row[column.name] = null;
      }
    }
  }
}

export function createDemoBackend(origin: string) {
  const tables = TABLES.map(metaTable);
  const backend = createModelBackend({
    schema: buildSchema(buildSdl(tables)),
    meta: { _meta: { tables } } as MetaQuery,
    rows: Object.fromEntries(TABLES.map((table) => [table.name, hydrateTableRows(table, origin)])),
  });
  const execute = async <T,>(...request: Parameters<typeof backend.execute>) => {
    const before = Object.fromEntries(
      Object.entries(backend.rows).map(([name, list]) => [name, list.map((row) => row.id)]),
    );
    const result = await backend.execute<T>(...request);
    applyForeignKeys(backend.rows, before);
    return result;
  };
  return { ...backend, execute };
}
