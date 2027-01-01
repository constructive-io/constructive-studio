import { app, BrowserWindow, Menu, net, protocol, shell } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { existsSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const APP_NAME = 'Constructive Studio';
const RENDERER_SCHEME = 'constructive-studio';
const RENDERER_HOST = 'app';
const DEV_RENDERER_URL = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined;
const RENDERER_URL = DEV_RENDERER_URL || `${RENDERER_SCHEME}://${RENDERER_HOST}/`;
const RENDERER_ORIGIN = new URL(RENDERER_URL).origin;

const DIST_DIR = resolve(__dirname, '../../dist');
const PRELOAD_PATH = join(__dirname, 'preload.cjs');

protocol.registerSchemesAsPrivileged([
  {
    scheme: RENDERER_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function isSameAppOrigin(raw: string): boolean {
  try {
    return new URL(raw).origin === RENDERER_ORIGIN;
  } catch {
    return false;
  }
}

function serveRenderer(request: Request): Promise<Response> | Response {
  const url = new URL(request.url);
  if (url.host !== RENDERER_HOST) {
    return new Response(null, { status: 404 });
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return new Response(null, { status: 400 });
  }

  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const candidate = resolve(DIST_DIR, relative);
  if (candidate !== DIST_DIR && !candidate.startsWith(DIST_DIR + sep)) {
    return new Response(null, { status: 404 });
  }

  let target = candidate;
  if (!existsSync(target) || !statSync(target).isFile()) {
    target = join(DIST_DIR, 'index.html');
  }

  return net.fetch(pathToFileURL(target).href);
}

function installMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [isMac ? { role: 'close' as const } : { role: 'quit' as const }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' as const },
        { role: 'redo' as const },
        { type: 'separator' as const },
        { role: 'cut' as const },
        { role: 'copy' as const },
        { role: 'paste' as const },
        ...(isMac
          ? [{ role: 'pasteAndMatchStyle' as const }, { role: 'delete' as const }, { role: 'selectAll' as const }]
          : [{ role: 'delete' as const }, { type: 'separator' as const }, { role: 'selectAll' as const }]),
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' as const },
        { role: 'forceReload' as const },
        { role: 'toggleDevTools' as const },
        { type: 'separator' as const },
        { role: 'resetZoom' as const },
        { role: 'zoomIn' as const },
        { role: 'zoomOut' as const },
        { type: 'separator' as const },
        { role: 'togglefullscreen' as const },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' as const },
        { role: 'zoom' as const },
        ...(isMac
          ? [{ type: 'separator' as const }, { role: 'front' as const }]
          : [{ role: 'close' as const }]),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

let mainWindow: BrowserWindow | null = null;
let pendingDeepLink: string | null = null;

function resolveDeepLink(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== `${RENDERER_SCHEME}:` || parsed.host !== RENDERER_HOST) {
      return null;
    }
    return new URL(`${parsed.pathname}${parsed.search}${parsed.hash}`, RENDERER_URL).href;
  } catch {
    return null;
  }
}

function isPublishedFormUrl(raw: string): boolean {
  try {
    return new URL(raw).pathname.startsWith('/forms/');
  } catch {
    return false;
  }
}

function handleDeepLink(raw: string): void {
  const target = resolveDeepLink(raw);
  if (!target) return;
  if (isPublishedFormUrl(target)) {
    if (app.isReady()) {
      createWindow(target, false);
    } else {
      pendingDeepLink = target;
    }
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    void mainWindow.loadURL(target);
  } else if (app.isReady()) {
    createWindow(target, true);
  } else {
    pendingDeepLink = target;
  }
}

function createWindow(initialUrl?: string, trackAsMain = true): BrowserWindow {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: APP_NAME,
    show: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (trackAsMain) {
    mainWindow = win;
    win.on('closed', () => {
      if (mainWindow === win) mainWindow = null;
    });
  }

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSameAppOrigin(url)) {
      return { action: 'allow' };
    }
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (isSameAppOrigin(url)) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
  });

  void win.loadURL(initialUrl ?? RENDERER_URL);
  return win;
}

app.setName(APP_NAME);

for (const arg of process.argv.slice(1)) {
  const resolved = resolveDeepLink(arg);
  if (resolved) {
    pendingDeepLink = resolved;
    break;
  }
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

void app.whenReady().then(() => {
  if (!app.isPackaged && process.platform === 'darwin' && app.dock) {
    const devIcon = resolve(__dirname, '../../assets/icon-dev.png');
    if (existsSync(devIcon)) {
      app.dock.setIcon(devIcon);
    }
  }

  protocol.handle(RENDERER_SCHEME, serveRenderer);
  installMenu();

  const initialUrl = pendingDeepLink ?? undefined;
  pendingDeepLink = null;
  createWindow(initialUrl, !initialUrl || !isPublishedFormUrl(initialUrl));

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      const target = pendingDeepLink ?? undefined;
      pendingDeepLink = null;
      createWindow(target, true);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
