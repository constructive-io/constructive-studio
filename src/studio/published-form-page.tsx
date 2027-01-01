import type { FormPageContent } from '@constructive-forms/builder';
import { createMarkdownFormRegistry } from '@constructive-forms/markdown';
import { postgisFormFieldRegistry } from '@constructive-forms/postgis';
import { defaultBlockRegistry, RelationPickerBlock } from '@constructive-io/blocks-ui';
import { Button } from '@constructive-io/ui/button';
import { toast } from '@constructive-io/ui/toast';
import {
  composeRegistry,
  DocumentRenderer,
  mergeReactFormFieldRegistries,
  toBlockRegistry,
  type BlockProps,
} from 'blocks-renderer';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { TABLES } from './dataset.ts';
import {
  listFormSubmissions,
  loadPublishedStudioFormPage,
  saveFormSubmission,
  type StoredFormSubmission,
} from './form-adapter.ts';
import { getDemoMarkdownImageAdapter, sqlTableName } from './runtime.ts';

function resolveTargetTable(props: BlockProps['props']): string | undefined {
  if (typeof props.targetTable === 'string' && props.targetTable.trim()) {
    return props.targetTable;
  }
  const relation = props.relation;
  if (relation && typeof relation === 'object' && 'table' in relation) {
    const table = (relation as { table?: unknown }).table;
    if (typeof table === 'string' && table.trim()) return table;
  }
  return undefined;
}

function PublishedRelationPickerBlock(blockProps: BlockProps) {
  const targetTable = resolveTargetTable(blockProps.props);
  const existingOptions = Array.isArray(blockProps.props.options)
    ? blockProps.props.options
    : undefined;
  const options = useMemo(() => {
    if (existingOptions && existingOptions.length > 0) return existingOptions;
    if (!targetTable) return [];
    const normalized = targetTable.trim().toLowerCase();
    const table = TABLES.find(
      (entry) =>
        entry.name.toLowerCase() === normalized || sqlTableName(entry.name) === normalized,
    );
    if (!table) return [];
    return table.rows
      .map((row) => {
        const value = typeof row.id === 'string' ? row.id : '';
        const label =
          (typeof row.name === 'string' && row.name) ||
          (typeof row.title === 'string' && row.title) ||
          (typeof row.email === 'string' && row.email) ||
          value;
        return value ? { value, label } : null;
      })
      .filter((item): item is { value: string; label: string } => item !== null);
  }, [existingOptions, targetTable]);

  return (
    <RelationPickerBlock
      {...blockProps}
      props={{
        ...blockProps.props,
        options,
      }}
    />
  );
}

export function PublishedFormPage({ pathname }: { pathname: string }) {
  const normalizedSlug = pathname.replace(/\/+$/, '');
  const [content, setContent] = useState<FormPageContent | null>(null);
  const [mode, setMode] = useState<'live' | 'local'>('local');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submissions, setSubmissions] = useState<StoredFormSubmission[]>(() =>
    listFormSubmissions(normalizedSlug),
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    setSubmissions(listFormSubmissions(normalizedSlug));
    void loadPublishedStudioFormPage(normalizedSlug)
      .then((result) => {
        if (!active) return;
        setContent(result.content);
        setMode(result.mode);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [normalizedSlug]);

  const pluginRegistry = useMemo(
    () => mergeReactFormFieldRegistries(postgisFormFieldRegistry),
    [],
  );

  const registry = useMemo(() => {
    const imageAdapter = getDemoMarkdownImageAdapter();
    return composeRegistry(
      defaultBlockRegistry,
      toBlockRegistry(pluginRegistry),
      { RelationPicker: PublishedRelationPickerBlock },
      createMarkdownFormRegistry({
        allowImages: true,
        onUploadImage: async (file) => {
          const stored = await imageAdapter.upload(file);
          return {
            fileId: stored.fileId,
            alt: stored.alt,
            resolved: stored.resolved,
          };
        },
        resolveImage: (fileId, options) => imageAdapter.resolveImage(fileId, options),
      }),
    );
  }, [pluginRegistry]);

  return (
    <div className="min-h-screen bg-muted/25 text-foreground">
      <header className="flex h-13 items-center justify-between border-b border-border bg-background px-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="gap-1.5"
            onClick={() => window.location.assign('/')}
          >
            <ArrowLeft aria-hidden="true" className="size-3.5" />
            Constructive Studio
          </Button>
          <span className="font-mono text-xs text-muted-foreground">{normalizedSlug}</span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl p-4 sm:p-8">
        {loading ? (
          <div className="rounded-xl border border-border bg-background p-8 text-sm text-muted-foreground">
            Loading published form…
          </div>
        ) : loadError ? (
          <div className="space-y-3 rounded-xl border border-border bg-background p-8">
            <h1 className="text-base font-semibold">Unable to load form</h1>
            <p className="text-sm text-muted-foreground">{loadError}</p>
            <Button type="button" size="sm" onClick={() => window.location.assign('/')}>
              Return to Studio
            </Button>
          </div>
        ) : !content ? (
          <div className="space-y-3 rounded-xl border border-border bg-background p-8">
            <h1 className="text-base font-semibold">Form not published</h1>
            <p className="text-sm text-muted-foreground">
              No published form exists at <code>{normalizedSlug}</code>
              {mode === 'local' ? ' in this browser.' : '.'}
            </p>
            <Button type="button" size="sm" onClick={() => window.location.assign('/')}>
              Return to Studio
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-background p-6 shadow-xs sm:p-8">
              <DocumentRenderer
                document={content.document}
                fieldRegistry={pluginRegistry}
                registry={registry}
                onSubmit={(values) => {
                  try {
                    const entry = saveFormSubmission(normalizedSlug, values);
                    setSubmissions((prev) => [entry, ...prev]);
                    toast.success({
                      message:
                        mode === 'local'
                          ? 'Submission saved locally in this browser.'
                          : 'Submission saved.',
                    });
                  } catch (error) {
                    toast.error({
                      message:
                        error instanceof Error
                          ? `Failed to save submission: ${error.message}`
                          : 'Failed to save submission.',
                    });
                  }
                }}
              />
            </div>

            {submissions.length > 0 && (
              <div className="rounded-xl border border-border bg-background p-4 shadow-xs">
                <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold text-foreground">
                  <span className="flex items-center gap-2">
                    <CheckCircle2 aria-hidden="true" className="size-4" />
                    Saved submissions ({submissions.length})
                  </span>
                  <span className="font-normal text-muted-foreground">
                    Stored in browser localStorage
                  </span>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-muted/50 p-3 font-mono text-xs text-foreground">
                  {JSON.stringify(submissions[0]!.values, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
