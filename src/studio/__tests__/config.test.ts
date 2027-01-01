import { createConstructive } from '@constructive-workspace/plugin-constructive';
import { describe, expect, it } from 'vitest';

import {
  hasConfiguredBackend,
  readStudioEnv,
  resolveDedicatedStorageEndpoint,
} from '../config.ts';

describe('Studio config and dedicated Storage API boundary', () => {
  it('defaults to local demo mode when no backend URL is configured', () => {
    const env = readStudioEnv({});
    expect(hasConfiguredBackend(env)).toBe(false);
    expect(env.apiUrl).toBeNull();
    expect(env.storageUrl).toBeNull();
  });

  it('rejects reusing the main data API URL as the dedicated Storage API URL', () => {
    const env = readStudioEnv({
      VITE_CONSTRUCTIVE_API_URL: 'https://api.example.com/graphql',
      VITE_CONSTRUCTIVE_STORAGE_URL: 'https://api.example.com/graphql',
    });
    expect(hasConfiguredBackend(env)).toBe(true);
    expect(env.storageUrl).toBeNull();
  });

  it('resolves a dedicated storage endpoint separate from the data API', () => {
    const client = createConstructive();
    client.setApi({ name: 'api', url: 'https://api.example.com/graphql' });
    client.setApi({ name: 'storage', url: 'https://storage.example.com/graphql' });

    const endpoint = resolveDedicatedStorageEndpoint(client, readStudioEnv({}));
    expect(endpoint?.url).toBe('https://storage.example.com/graphql');
  });

  it('returns null when storage API matches the main data API', () => {
    const client = createConstructive();
    client.setApi({ name: 'api', url: 'https://api.example.com/graphql' });
    client.setApi({ name: 'storage', url: 'https://api.example.com/graphql' });

    const endpoint = resolveDedicatedStorageEndpoint(client, readStudioEnv({}));
    expect(endpoint).toBeNull();
  });
});
