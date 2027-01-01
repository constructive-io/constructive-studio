import { CONSTRUCTIVE_STORAGE_OBJECT_MIME } from '@constructive-io/sheets';
import { useIsTopCard, type CardInjectedProps, type CardSpec } from '@constructive-io/ui/stack';
import {
  FilePickerDrawer,
  objectDisplayName,
  type ExternalLink,
  type FilePickerDrawerView,
  type ObjectSort,
  type StorageBucket,
  type StorageObject,
  type StorageObjectStatus,
  type UploadItem,
} from '@constructive-io/ui/storage';
import { toast } from '@constructive-io/ui/toast';
import type { Constructive } from '@constructive-workspace/plugin-constructive';
import {
  createStorage,
  type Bucket,
  type Storage,
  type StoredFile,
} from '@constructive-workspace/plugin-storage';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { DEMO_DATABASE_ID, getDemoStorage } from './storage.ts';

export const FILE_PICKER_CARD_WIDTH = 920;

export interface StudioFilePickerProps {
  title?: string;
  description?: string;
  accept?: string;
  multiple?: boolean;
  defaultView?: FilePickerDrawerView;
  confirmLabel?: string;
  client?: Constructive | null;
  storageEndpoint?: { url: string; headers: Record<string, string> } | null;
  databaseId?: string | null;
  onSelect?: (objects: StorageObject[], resolvedUrls: Map<string, string>) => void;
  onSelectLink?: (link: ExternalLink) => boolean | void;
}

const toBucket = (bucket: Bucket): StorageBucket => ({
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

const toStatus = (status: StoredFile['status']): StorageObjectStatus => {
  if (status === 'REQUESTED') return 'requested';
  if (status === 'UPLOADED') return 'uploaded';
  return 'processed';
};

const toObject = (
  file: StoredFile,
  isPublic: boolean,
  downloadUrl?: string | null,
): StorageObject => ({
  id: file.id,
  bucketId: file.bucketId,
  key: file.key,
  filename: file.filename,
  mimeType: file.mimeType ?? 'application/octet-stream',
  size: typeof file.size === 'number' ? file.size : Number(file.size ?? 0),
  isPublic,
  status: toStatus(file.status),
  createdAt: file.createdAt ?? new Date().toISOString(),
  downloadUrl: downloadUrl ?? null,
});

function matchesAccept(mimeType: string, filename: string, accept?: string): boolean {
  if (!accept) return true;
  const rules = accept
    .split(',')
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean);
  if (rules.length === 0) return true;
  const lowerMime = mimeType.toLowerCase();
  const lowerName = filename.toLowerCase();
  return rules.some((rule) => {
    if (rule === '*/*') return true;
    if (rule.endsWith('/*')) return lowerMime.startsWith(rule.slice(0, -1));
    if (rule.startsWith('.')) return lowerName.endsWith(rule);
    return lowerMime === rule;
  });
}

export function StudioFilePickerCard({
  card,
  title = 'Storage library',
  description = 'Browse buckets, upload files, or drag onto spreadsheet cells',
  accept,
  multiple = true,
  defaultView = 'gallery',
  confirmLabel,
  client,
  storageEndpoint,
  databaseId,
  onSelect,
  onSelectLink,
}: StudioFilePickerProps & CardInjectedProps) {
  const activeDatabaseId = databaseId || DEMO_DATABASE_ID;
  const storage: Storage = useMemo(() => {
    if (client && storageEndpoint) {
      return createStorage({
        request: client.request.bind(client),
        authName: () => client.sessionFor('storage')?.api ?? 'auth',
        apiName: 'storage',
      });
    }
    return getDemoStorage();
  }, [client, storageEndpoint]);

  const isTop = useIsTopCard(card.id);
  const containerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [buckets, setBuckets] = useState<StorageBucket[]>([]);
  const [selectedBucketId, setSelectedBucketId] = useState<string | null>(null);
  const [objects, setObjects] = useState<StorageObject[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sort, setSort] = useState<ObjectSort>({ column: 'createdAt', direction: 'desc' });
  const [query, setQuery] = useState('');
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyBucketId, setBusyBucketId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [isDraggingObject, setIsDraggingObject] = useState(false);

  const handleObjectDragStart = useCallback(
    (object: StorageObject, event: React.DragEvent<HTMLElement>) => {
      const displayName = objectDisplayName(object);
      event.dataTransfer.setData(CONSTRUCTIVE_STORAGE_OBJECT_MIME, JSON.stringify(object));
      event.dataTransfer.setData('text/plain', displayName);
      event.dataTransfer.effectAllowed = 'copy';
      setIsDraggingObject(true);
    },
    [],
  );

  useEffect(() => {
    if (!isDraggingObject) return;
    const end = () => setIsDraggingObject(false);
    window.addEventListener('dragend', end, true);
    window.addEventListener('drop', end, true);
    return () => {
      window.removeEventListener('dragend', end, true);
      window.removeEventListener('drop', end, true);
    };
  }, [isDraggingObject]);

  useLayoutEffect(() => {
    const panel = containerRef.current?.closest<HTMLElement>('[data-slot="stack-card"]');
    if (!panel) return;
    if (isDraggingObject) {
      panel.dataset.sheetsDragAside = 'true';
      panel.style.transition = 'translate 180ms cubic-bezier(0.22, 1, 0.36, 1)';
      panel.style.translate = '80% 0';
      panel.style.pointerEvents = 'none';
    } else if (panel.dataset.sheetsDragAside) {
      delete panel.dataset.sheetsDragAside;
      panel.style.translate = '';
      panel.style.pointerEvents = '';
    }
    return () => {
      if (panel.dataset.sheetsDragAside) {
        delete panel.dataset.sheetsDragAside;
        panel.style.translate = '';
        panel.style.pointerEvents = '';
      }
    };
  }, [isDraggingObject]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setError(null);
    void storage
      .listBuckets(activeDatabaseId)
      .then((list) => {
        if (!active) return;
        const mapped = list.map(toBucket);
        setBuckets(mapped);
        setSelectedBucketId((current) =>
          current && mapped.some((item) => item.id === current) ? current : (mapped[0]?.id ?? null),
        );
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [storage, activeDatabaseId, refreshTick]);

  useEffect(() => {
    if (!selectedBucketId) {
      setObjects([]);
      return;
    }
    let active = true;
    const activeBucket = buckets.find((item) => item.id === selectedBucketId);
    setBusyBucketId(selectedBucketId);
    setError(null);
    void storage
      .listFiles(activeDatabaseId, selectedBucketId)
      .then(async (files) => {
        const resolved = await Promise.all(
          files.map(async (file) => {
            const url = await storage.downloadUrl(file.id).catch(() => null);
            return toObject(file, activeBucket?.isPublic ?? true, url);
          }),
        );
        if (active) setObjects(resolved);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setBusyBucketId(null);
      });
    return () => {
      active = false;
    };
  }, [storage, activeDatabaseId, selectedBucketId, buckets, refreshTick]);

  const resolveObjectUrl = useCallback(
    async (object: StorageObject) => {
      if (object.downloadUrl) return object.downloadUrl;
      return storage.downloadUrl(object.id).catch(() => null);
    },
    [storage],
  );

  const handleUploadFiles = useCallback(
    (fileList: FileList) => {
      const bucket = buckets.find((item) => item.id === selectedBucketId);
      if (!bucket) return;
      const incoming = Array.from(fileList);
      for (const file of incoming) {
        if (!matchesAccept(file.type || 'application/octet-stream', file.name, accept)) {
          toast.error({ message: `${file.name} does not match accepted type (${accept}).` });
          continue;
        }
        const uploadId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        setUploads((current) => [
          ...current,
          { id: uploadId, filename: file.name, size: file.size, progress: 0, status: 'uploading' },
        ]);
        void storage
          .upload(activeDatabaseId, bucket.key, file, (progress) => {
            setUploads((current) =>
              current.map((item) => (item.id === uploadId ? { ...item, progress } : item)),
            );
          })
          .then(({ file: uploaded }) => {
            setUploads((current) =>
              current.map((item) =>
                item.id === uploadId ? { ...item, progress: 100, status: 'done' } : item,
              ),
            );
            setSelectedIds((current) => (multiple ? [...current, uploaded.id] : [uploaded.id]));
            setRefreshTick((tick) => tick + 1);
          })
          .catch((err: unknown) => {
            const message = err instanceof Error ? err.message : String(err);
            setUploads((current) =>
              current.map((item) =>
                item.id === uploadId ? { ...item, status: 'error', error: message } : item,
              ),
            );
          });
      }
    },
    [accept, activeDatabaseId, buckets, multiple, selectedBucketId, storage],
  );

  const handleDownload = useCallback(
    (items: StorageObject[]) => {
      for (const item of items) {
        void resolveObjectUrl(item).then((url) => {
          if (!url) return;
          const link = document.createElement('a');
          link.href = url;
          link.download = objectDisplayName(item);
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.click();
        });
      }
    },
    [resolveObjectUrl],
  );

  const handleDelete = useCallback(
    (items: StorageObject[]) => {
      void Promise.all(items.map((item) => storage.remove(item.id)))
        .then(() => {
          const removed = new Set(items.map((item) => item.id));
          setSelectedIds((current) => current.filter((id) => !removed.has(id)));
          setRefreshTick((tick) => tick + 1);
        })
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : String(err));
        });
    },
    [storage],
  );

  const handleConfirm = useCallback(
    (selected: StorageObject[]) => {
      const selectedIdSet = new Set(selectedIds);
      const allSelected =
        selectedIdSet.size > 0
          ? objects.filter(
              (item) =>
                selectedIdSet.has(item.id) &&
                matchesAccept(item.mimeType, objectDisplayName(item), accept),
            )
          : selected;
      if (allSelected.length === 0) return;
      void Promise.all(
        allSelected.map(async (item) => [item.id, (await resolveObjectUrl(item)) ?? ''] as const),
      ).then((entries) => {
        const urls = new Map(entries.filter(([, url]) => url !== ''));
        if (onSelect) {
          onSelect(allSelected, urls);
        } else {
          const names = allSelected.map(objectDisplayName).join(', ');
          toast.success({
            message:
              allSelected.length === 1
                ? `Selected ${names}`
                : `Selected ${allSelected.length} files`,
          });
        }
        card.close();
      });
    },
    [accept, card, objects, onSelect, resolveObjectUrl, selectedIds],
  );

  const handleSelectLink = useCallback(
    (link: ExternalLink) => {
      if (onSelectLink) {
        const accepted = onSelectLink(link);
        if (accepted !== false) card.close();
        return accepted;
      }
      toast.success({ message: `Attached link: ${link.url}` });
      card.close();
      return true;
    },
    [card, onSelectLink],
  );

  const visibleObjects = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const accepted = accept
      ? objects.filter((item) => matchesAccept(item.mimeType, objectDisplayName(item), accept))
      : objects;
    const filtered = normalizedQuery
      ? accepted.filter((item) => {
          const name = objectDisplayName(item).toLowerCase();
          return (
            name.includes(normalizedQuery) ||
            item.key.toLowerCase().includes(normalizedQuery) ||
            item.mimeType.toLowerCase().includes(normalizedQuery)
          );
        })
      : accepted;

    const direction = sort.direction === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sort.column) {
        case 'filename':
          return objectDisplayName(a).localeCompare(objectDisplayName(b)) * direction;
        case 'size':
          return (a.size - b.size) * direction;
        case 'mimeType':
          return a.mimeType.localeCompare(b.mimeType) * direction;
        case 'createdAt':
          return (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * direction;
      }
    });
  }, [accept, objects, query, sort]);

  useLayoutEffect(() => {
    const opener = containerRef.current?.ownerDocument.activeElement;
    if (opener instanceof HTMLElement) {
      previousFocusRef.current = opener;
    }
    return () => {
      const target = previousFocusRef.current;
      if (target && target.isConnected && !target.closest('[inert]')) {
        target.focus({ preventScroll: true });
      }
    };
  }, []);

  useLayoutEffect(() => {
    const panel = containerRef.current?.closest<HTMLElement>('[data-slot="stack-card"]');
    if (!panel) return;
    panel.setAttribute('aria-label', title);
    panel.setAttribute('tabindex', '-1');
    panel.setAttribute('role', isTop ? 'dialog' : 'region');
    if (isTop) {
      panel.setAttribute('aria-modal', 'true');
      panel.focus({ preventScroll: true });
    } else {
      panel.removeAttribute('aria-modal');
    }
  }, [isTop, title]);

  return (
    <div ref={containerRef} className="h-full">
      <FilePickerDrawer
        buckets={buckets}
        selectedBucketId={selectedBucketId}
        onSelectBucket={(bucketId) => {
          setSelectedBucketId(bucketId);
          setSelectedIds([]);
        }}
        objects={visibleObjects}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onSelectLink={handleSelectLink}
        resolveObjectUrl={resolveObjectUrl}
        defaultView={defaultView}
        sort={sort}
        onSortChange={setSort}
        query={query}
        onQueryChange={setQuery}
        multiple={multiple}
        accept={accept}
        onUploadFiles={handleUploadFiles}
        uploads={uploads}
        onDismissUpload={(id) => setUploads((current) => current.filter((item) => item.id !== id))}
        onDownload={handleDownload}
        onDelete={handleDelete}
        onConfirm={handleConfirm}
        onObjectDragStart={handleObjectDragStart}
        onClose={card.close}
        isLoading={isLoading}
        busyBucketId={busyBucketId}
        error={error}
        title={title}
        description={description}
        hideHeader
        confirmLabel={confirmLabel}
        className="h-full border-0"
      />
    </div>
  );
}

export function createFilePickerCardSpec(
  options: StudioFilePickerProps & {
    id?: string;
    cardTitle?: string;
    cardDescription?: string;
    onClose?: () => void;
  } = {},
): CardSpec<StudioFilePickerProps> {
  const {
    id = 'studio-file-picker',
    cardTitle = 'File Picker',
    cardDescription = 'Choose or drag files from Storage buckets',
    onClose,
    ...props
  } = options;
  return {
    id,
    title: cardTitle,
    description: cardDescription,
    hideHeader: true,
    width: FILE_PICKER_CARD_WIDTH,
    ...(onClose ? { onClose } : {}),
    Component: StudioFilePickerCard,
    props,
  };
}
