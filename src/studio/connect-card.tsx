import { Alert, AlertDescription } from '@constructive-io/ui/alert';
import { Button } from '@constructive-io/ui/button';
import { Input } from '@constructive-io/ui/input';
import { Label } from '@constructive-io/ui/label';
import { type CardInjectedProps, type CardSpec } from '@constructive-io/ui/stack';
import { toast } from '@constructive-io/ui/toast';
import type { WorkspaceStore } from '@constructive-workspace/core';
import { checkApi, useConstructive } from '@constructive-workspace/plugin-constructive';
import {
  clearConnectedDatabase,
  connectionEntry,
  connectSheets,
  PRESETS,
  type ConnectInput,
} from '@constructive-workspace/plugin-sheets';
import { Database, LogOut } from 'lucide-react';
import { useId, useState } from 'react';

import { isLiveConnected, readStudioEnv } from './config.ts';
import { STANDARD_CARD_WIDTH } from './theme-picker-card.tsx';

export interface ConnectCardProps {
  store: WorkspaceStore;
}

export function ConnectCard({ card, store }: ConnectCardProps & CardInjectedProps) {
  const { client, sessions } = useConstructive(store);
  const env = readStudioEnv();
  const live = isLiveConnected(client);
  const id = useId();

  const [input, setInput] = useState<ConnectInput>(() => ({
    url: connectionEntry(client) ?? env.apiUrl ?? '',
    databaseId: env.databaseId ?? '',
  }));
  const [storageUrl, setStorageUrl] = useState<string>(() => env.storageUrl ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await connectSheets(store, {
        url: input.url.trim(),
        databaseId: input.databaseId?.trim() || undefined,
        email: input.email?.trim() || undefined,
        password: input.password || undefined,
        token: input.token?.trim() || undefined,
      });
      const trimmedStorage = storageUrl.trim();
      if (trimmedStorage && trimmedStorage !== input.url.trim()) {
        const auth = client.sessionFor('api')?.api;
        client.setApi(
          checkApi({
            name: 'storage',
            url: trimmedStorage,
            metadata: {
              ...(input.databaseId?.trim() ? { databaseId: input.databaseId.trim() } : {}),
              ...(auth ? { auth } : {}),
            },
          }),
        );
      }
      store.run('workspace.layout', { name: 'sheets.workspace' });
      toast.success({
        message: `Connected${result.signedIn ? ' and signed in' : ''}${result.storage || trimmedStorage ? '' : ' (no dedicated storage API reported)'}`,
      });
      card.close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      for (const session of sessions) {
        await client.signOut(session.api).catch(() => undefined);
      }
      clearConnectedDatabase(client);
      if (client.getSnapshot().apis.some((api) => api.name === 'sheets-platform')) {
        client.removeApi('sheets-platform');
      }
      if (client.getSnapshot().apis.some((api) => api.name === 'auth')) {
        client.removeApi('auth');
      }
      store.run('workspace.layout', { name: 'studio.workspace' });
      toast.success({ message: 'Switched back to local demo mode.' });
      card.close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex h-full flex-col gap-4 overflow-y-auto p-5" onSubmit={(e) => void handleSubmit(e)}>
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/60 text-foreground">
          <Database aria-hidden="true" className="size-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">Connect Constructive</h2>
          <p className="text-xs text-muted-foreground">
            Sign in to a Constructive endpoint. Tenant tables load from <code>_meta</code> and files
            use the dedicated Storage API.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => (
          <Button
            key={preset.label}
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setInput((current) => ({ ...current, url: preset.url }))}
          >
            {preset.label}
          </Button>
        ))}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-url`} className="text-xs">
          GraphQL endpoint
        </Label>
        <Input
          id={`${id}-url`}
          type="url"
          placeholder="https://api.constructive.rocks/graphql"
          autoComplete="off"
          value={input.url}
          onChange={(event) => setInput((current) => ({ ...current, url: event.target.value }))}
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-storage`} className="text-xs">
          Dedicated Storage API URL (optional)
        </Label>
        <Input
          id={`${id}-storage`}
          type="url"
          placeholder="Auto-discovered when omitted"
          autoComplete="off"
          value={storageUrl}
          onChange={(event) => setStorageUrl(event.target.value)}
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-database`} className="text-xs">
          Database ID (optional)
        </Label>
        <Input
          id={`${id}-database`}
          type="text"
          placeholder="Select after sign-in or paste UUID"
          autoComplete="off"
          value={input.databaseId ?? ''}
          onChange={(event) =>
            setInput((current) => ({ ...current, databaseId: event.target.value }))
          }
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-email`} className="text-xs">
            Email
          </Label>
          <Input
            id={`${id}-email`}
            type="email"
            placeholder="you@company.com"
            autoComplete="email"
            value={input.email ?? ''}
            onChange={(event) => setInput((current) => ({ ...current, email: event.target.value }))}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-password`} className="text-xs">
            Password
          </Label>
          <Input
            id={`${id}-password`}
            type="password"
            placeholder="••••••••"
            autoComplete="current-password"
            value={input.password ?? ''}
            onChange={(event) =>
              setInput((current) => ({ ...current, password: event.target.value }))
            }
          />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-token`} className="text-xs">
          Or access token
        </Label>
        <Input
          id={`${id}-token`}
          type="password"
          placeholder="Bearer token or API key"
          autoComplete="off"
          value={input.token ?? ''}
          onChange={(event) => setInput((current) => ({ ...current, token: event.target.value }))}
        />
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <p role="status" className="text-xs text-muted-foreground">
        {sessions[0]
          ? `Signed in as ${sessions[0].email ?? sessions[0].userId}`
          : live
            ? 'Connected (anonymous)'
            : 'Currently running in local demo mode'}
      </p>

      <div className="mt-auto flex items-center gap-2 pt-2">
        <Button type="submit" disabled={busy || !input.url.trim()} className="flex-1">
          {busy ? 'Connecting…' : 'Connect'}
        </Button>
        {live && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            className="gap-1.5"
            onClick={() => void handleDisconnect()}
          >
            <LogOut aria-hidden="true" className="size-3.5" />
            Demo mode
          </Button>
        )}
      </div>
    </form>
  );
}

export function createConnectCardSpec(store: WorkspaceStore): CardSpec<ConnectCardProps> {
  return {
    id: 'studio-connect',
    title: 'Connect Constructive',
    description: 'Sign in and discover tenant _meta and Storage APIs',
    width: STANDARD_CARD_WIDTH,
    Component: ConnectCard,
    props: { store },
  };
}
