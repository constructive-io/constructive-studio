export type ColumnType =
  | 'uuid' | 'text' | 'url' | 'bool' | 'int4' | 'numeric' | 'jsonb' | 'ltree' | 'inet'
  | 'interval' | 'int4range' | 'tstzrange' | 'timestamptz' | 'image' | 'upload'
  | 'geometry' | 'point' | 'item_category';

export type Column = {
  name: string;
  type: ColumnType;
  array?: boolean;
  required?: boolean;
  subtype?: string;
  references?: string;
  cascade?: boolean;
};

export type Table = {
  name: string;
  columns: Column[];
  rows: Record<string, unknown>[];
};

export const ENUMS = {
  item_category: ['SEATING', 'RUGS', 'STORAGE', 'TABLES', 'LIGHTING', 'FOOTWEAR'],
};

export const VIMEO_SAMPLE = 'https://vimeo.com/76979871';

const id = (group: number, n: number) =>
  `00000000-0000-4000-8${String(group).padStart(3, '0')}-${String(n).padStart(12, '0')}`;

const MIME: Record<string, string> = {
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  pdf: 'application/pdf',
  csv: 'text/csv',
};

export const mimeOf = (file: string) => MIME[file.split('.').pop()!] ?? 'application/octet-stream';

export const media = (file: string) => `/demo/${file}`;
const gallery = (name: string) => [2, 3, 4].map((n) => media(`${name}-${n}.svg`));

const c = (name: string, type: ColumnType, extra: Partial<Column> = {}): Column => ({
  name,
  type,
  ...extra,
});
const key = c('id', 'uuid', { required: true });
const range = (start: unknown, end: unknown) => ({
  start: { value: start, inclusive: true },
  end: { value: end, inclusive: false },
});

const distributors = ['Instore', 'Furniture Box', 'Ikea', 'Accent Room', 'Shoe Box'].map(
  (name, i) => ({
    id: id(1, i + 1),
    name,
    website: `https://example.com/${name.toLowerCase().replace(/ /g, '-')}`,
    country: ['US', 'DK', 'SE', 'GB', 'DE'][i],
  }),
);

type ItemSeed = [
  name: string,
  art: string,
  tags: string[],
  distributor: number,
  category: string,
  inStock: boolean,
  price: string | null,
  size: [number, number, number],
  sku: string,
  video: string | null,
  description: string,
];

const itemSeeds: ItemSeed[] = [
  [
    'Barcelona Chair',
    'chair',
    ['chair', 'leather'],
    0,
    'SEATING',
    true,
    '5400.00',
    [75, 77, 77],
    'furniture.seating.barcelona',
    VIMEO_SAMPLE,
    'Hand-tufted leather cushions on a polished, flat-bar steel frame.',
  ],
  [
    'Broken Stripe Rug',
    'rug',
    ['rug', 'furniture'],
    1,
    'RUGS',
    true,
    '890.00',
    [200, 300, 1],
    'furniture.textiles.rugs.stripe',
    '/demo/showroom.mp4',
    'Flat-woven wool with an offset stripe. Reversible, and dense enough for a hallway.',
  ],
  [
    'Nathan Yong Bookshelf',
    'shelf',
    ['shelving', 'oak'],
    2,
    'STORAGE',
    false,
    '1250.00',
    [120, 35, 190],
    'furniture.storage.bookshelf',
    '/demo/showroom.webm',
    'An open oak frame with staggered shelves that reads as a room divider.',
  ],
  [
    'Entu Side Table',
    'table',
    ['table'],
    1,
    'TABLES',
    true,
    '320.00',
    [45, 45, 52],
    'furniture.tables.side',
    null,
    'A round side table on three tapered legs.',
  ],
  [
    'Verner Panton Light',
    'lamp',
    ['panton', 'light', 'household'],
    3,
    'LIGHTING',
    true,
    null,
    [50, 50, 34],
    'lighting.pendant.panton',
    VIMEO_SAMPLE,
    'A lacquered dome pendant. Price on request.',
  ],
  [
    'Court Runner',
    'sneaker',
    ['runner', 'gray'],
    4,
    'FOOTWEAR',
    true,
    '110.00',
    [30, 11, 12],
    'apparel.footwear.runner',
    '/demo/showroom.mp4',
    'A knit upper on a ribbed sole, photographed from four angles.',
  ],
];

const items = itemSeeds.map(
  (
    [name, art, tags, distributor, category, inStock, price, [width, depth, height], sku, video, description],
    i,
  ) => ({
    id: id(2, i + 1),
    thumbnail: media(`${art}-1.svg`),
    name,
    tags,
    distributorId: id(1, distributor + 1),
    category,
    inStock,
    price,
    dimensions: { width, depth, height, unit: 'cm' },
    images: gallery(art),
    videoUrl: video?.startsWith('/') ? null : video,
    media: video?.startsWith('/') ? video : null,
    description,
    availableWindow: range(`2026-0${i + 1}-01T09:00:00+00:00`, `2026-1${i % 3}-15T17:00:00+00:00`),
    skuPath: sku,
  }),
);

const square = (x: number, y: number, d: number) => [
  [
    [x, y],
    [x + d, y],
    [x + d, y + d],
    [x, y + d],
    [x, y],
  ],
];
const geo = (type: string, coordinates: unknown) => ({ srid: 4326, geojson: { type, coordinates } });

const places: [string, number, number, string[], string][] = [
  ['Mission Showroom', -122.4194, 37.7599, ['showroom', 'flagship'], 'chair'],
  ['Harbor Warehouse', -122.2711, 37.8044, ['warehouse'], 'shelf'],
  ['Lighting Studio', -122.3999, 37.7849, ['studio', 'light'], 'lamp'],
];

const locations = places.map(([name, x, y, tags, art], i) => ({
  id: id(3, i + 1),
  photo: media(`${art}-1.svg`),
  name,
  tags,
  gallery: gallery(art),
  center: geo('Point', [x, y]),
  route: geo('LineString', [
    [x, y],
    [x + 0.012, y + 0.006],
    [x + 0.02, y + 0.018],
  ]),
  area: geo('Polygon', square(x - 0.005, y - 0.005, 0.01)),
  pin: { x, y },
}));

const languages = [
  ['en', 'English', 'English', false],
  ['es', 'Spanish', 'Español', false],
  ['ar', 'Arabic', 'العربية', true],
  ['he', 'Hebrew', 'עברית', true],
  ['ja', 'Japanese', '日本語', false],
].map(([code, name, nativeName, rtl], i) => ({
  id: id(4, i + 1),
  code,
  name,
  nativeName,
  isRtl: rtl,
}));

const translations = [
  [0, 'Barcelona Chair', 'A chair for waiting rooms worth waiting in.'],
  [1, 'Silla Barcelona', 'Una silla para salas de espera memorables.'],
  [2, 'كرسي برشلونة', 'كرسي جلدي بإطار فولاذي مصقول.'],
  [3, 'כיסא ברצלונה', 'כיסא עור על מסגרת פלדה מלוטשת.'],
  [4, 'バルセロナチェア', '磨き上げたスチールフレームの革張りチェア。'],
].map(([language, title, body], i) => ({
  id: id(5, i + 1),
  title,
  languageId: id(4, (language as number) + 1),
  itemId: id(2, 1),
  body,
}));

const projects = [
  ['Autumn collection', ['catalog', 'seasonal'], 'catalogue.pdf'],
  ['Winter sales', ['campaign'], 'stock-report.csv'],
  ['Showroom refresh', ['interiors', 'video'], 'showroom.mp4'],
].map(([name, tags, file], i) => ({
  id: id(6, i + 1),
  name,
  tags,
  attachment: media(file as string),
  budgetRange: range(1000 * (i + 1), 5000 * (i + 1)),
  schedule: range(`2026-0${i + 3}-01T00:00:00+00:00`, `2026-0${i + 6}-01T00:00:00+00:00`),
  settings: { visibility: i ? 'team' : 'public', notify: i !== 1 },
}));

function interval(iso: string) {
  const unit = (pattern: RegExp) => Number(pattern.exec(iso)?.[1] ?? 0);
  return {
    years: 0,
    months: 0,
    days: unit(/(\d+)D/),
    hours: unit(/(\d+)H/),
    minutes: unit(/(\d+)M/),
    seconds: 0,
  };
}

const tasks = [
  ['Shoot gallery photography', 0, [3, 5, 8], 'P2DT4H'],
  ['Cut showroom video', 2, [1, 2], 'PT6H30M'],
  ['Translate product copy', 0, [2, 2, 3], 'P1D'],
  ['Price the pendant light', 1, [1], 'PT45M'],
].map(([title, project, points, estimate], i) => ({
  id: id(7, i + 1),
  title,
  projectId: id(6, (project as number) + 1),
  done: i === 3,
  labels: i % 2 ? ['video', 'media'] : ['photo'],
  storyPoints: points,
  estimate: interval(estimate as string),
  window: range(`2026-04-0${i + 1}T09:00:00+00:00`, `2026-04-1${i + 1}T17:00:00+00:00`),
  reportedFrom: ['192.168.1.20', '10.0.0.7', '2001:db8::1', '172.16.4.0/24'][i],
  metadata: {
    priority: ['high', 'medium', 'low', 'low'][i],
    checklist: [{ step: 'draft', ok: true }],
  },
}));

export const TABLES: Table[] = [
  {
    name: 'Item',
    columns: [
      key,
      c('thumbnail', 'image'),
      c('name', 'text', { required: true }),
      c('tags', 'text', { array: true }),
      c('distributorId', 'uuid', { references: 'Distributor' }),
      c('category', 'item_category'),
      c('inStock', 'bool'),
      c('price', 'numeric'),
      c('images', 'image', { array: true }),
      c('videoUrl', 'url'),
      c('media', 'upload'),
      c('dimensions', 'jsonb'),
      c('description', 'text'),
      c('availableWindow', 'tstzrange'),
      c('skuPath', 'ltree'),
    ],
    rows: items,
  },
  {
    name: 'Distributor',
    columns: [
      key,
      c('name', 'text', { required: true }),
      c('website', 'url'),
      c('country', 'text'),
    ],
    rows: distributors,
  },
  {
    name: 'Location',
    columns: [
      key,
      c('photo', 'image'),
      c('name', 'text', { required: true }),
      c('tags', 'text', { array: true }),
      c('gallery', 'image', { array: true }),
      c('center', 'geometry', { subtype: 'Point' }),
      c('route', 'geometry', { subtype: 'LineString' }),
      c('area', 'geometry', { subtype: 'Polygon' }),
      c('pin', 'point'),
    ],
    rows: locations,
  },
  {
    name: 'Language',
    columns: [
      key,
      c('code', 'text', { required: true }),
      c('name', 'text'),
      c('nativeName', 'text'),
      c('isRtl', 'bool'),
    ],
    rows: languages,
  },
  {
    name: 'Translation',
    columns: [
      key,
      c('title', 'text', { required: true }),
      c('languageId', 'uuid', { references: 'Language', cascade: true }),
      c('itemId', 'uuid', { references: 'Item', cascade: true }),
      c('body', 'text'),
    ],
    rows: translations,
  },
  {
    name: 'Project',
    columns: [
      key,
      c('name', 'text', { required: true }),
      c('tags', 'text', { array: true }),
      c('attachment', 'upload'),
      c('budgetRange', 'int4range'),
      c('schedule', 'tstzrange'),
      c('settings', 'jsonb'),
    ],
    rows: projects,
  },
  {
    name: 'Task',
    columns: [
      key,
      c('title', 'text', { required: true }),
      c('projectId', 'uuid', { references: 'Project', cascade: true }),
      c('done', 'bool'),
      c('labels', 'text', { array: true }),
      c('storyPoints', 'int4', { array: true }),
      c('estimate', 'interval'),
      c('window', 'tstzrange'),
      c('reportedFrom', 'inet'),
      c('metadata', 'jsonb'),
    ],
    rows: tasks,
  },
];

export const BUCKETS = [
  {
    key: 'project-assets',
    isPublic: false,
    description: 'Working files for projects',
    files: ['chair-1.svg', 'rug-2.svg', 'logo-mark.svg', 'showroom.mp4', 'showroom.webm'],
    links: [] as { filename: string; url: string }[],
  },
  {
    key: 'public-media',
    isPublic: true,
    description: 'Published images, vectors and video',
    files: ['shelf-1.svg', 'lamp-1.svg', 'sneaker-1.svg', 'table-1.svg', 'showroom.mp4'],
    links: [{ filename: 'the-new-vimeo-player.url', url: VIMEO_SAMPLE }],
  },
  {
    key: 'reports',
    isPublic: false,
    description: 'Exports and documents',
    files: ['catalogue.pdf', 'stock-report.csv'],
    links: [],
  },
];
