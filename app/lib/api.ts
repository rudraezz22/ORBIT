import { parseBackendHealth } from './backend-health.mjs';
import { parseDocumentsResponse } from './document-list.mjs';

let cachedBaseUrl: { value: string; expiresAt: number } | null = null;
const BASE_URL_CACHE_MS = 15000;
const DOCUMENT_INGESTION_TIMEOUT_MS = 90 * 60 * 1000;

async function fetchBackend(input: string, init: RequestInit = {}, timeoutMs = 120000) {
  const baseUrl = await getBaseUrl();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const callerSignal = init.signal;
  const abortFromCaller = () => controller.abort(callerSignal?.reason);
  if (callerSignal?.aborted) {
    abortFromCaller();
  } else {
    callerSignal?.addEventListener('abort', abortFromCaller, { once: true });
  }
  try {
    return await fetch(`${baseUrl}${input}`, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }
}

export const getBaseUrl = async () => {
  if (cachedBaseUrl && cachedBaseUrl.expiresAt > Date.now()) {
    return cachedBaseUrl.value;
  }
  try {
    const response = await fetch('/api/port', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Backend port lookup failed: ${response.status}`);
    const data: { port?: unknown } = await response.json();
    if (
      typeof data.port !== 'number'
      || !Number.isInteger(data.port)
      || data.port < 1
      || data.port > 65535
    ) {
      throw new Error('Backend port lookup returned an invalid port.');
    }
    cachedBaseUrl = {
      value: `http://127.0.0.1:${data.port}`,
      expiresAt: Date.now() + BASE_URL_CACHE_MS,
    };
    return cachedBaseUrl.value;
  } catch {
    cachedBaseUrl = {
      value: 'http://127.0.0.1:8000',
      expiresAt: Date.now() + BASE_URL_CACHE_MS,
    };
    return cachedBaseUrl.value;
  }
};

export const clearBaseUrlCache = () => { cachedBaseUrl = null; };

export const api = {
  ingestText: async (text: string) => {
    const res = await fetchBackend('/ingest/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }, DOCUMENT_INGESTION_TIMEOUT_MS);
    if (!res.ok) throw new Error(`Failed to ingest text: ${await res.text()}`);
    return res.json();
  },
  ingestFile: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetchBackend('/ingest/file', {
      method: 'POST',
      body: formData,
    }, DOCUMENT_INGESTION_TIMEOUT_MS);
    if (!res.ok) throw new Error(`Failed to ingest file: ${await res.text()}`);
    return res.json();
  },
  getGraph: async () => {
    const res = await fetchBackend('/graph/visualize');
    if (!res.ok) throw new Error(`Failed to get graph: ${await res.text()}`);
    return res.json();
  },
  generateTitle: async (text: string) => {
    const res = await fetchBackend('/generate-title', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }, 90000);
    if (!res.ok) return { title: text.slice(0, 35) + (text.length > 35 ? '...' : '') };
    return res.json();
  },
  reset: async () => {
    const res = await fetchBackend('/reset', { method: 'DELETE' }, 300000);
    if (!res.ok) throw new Error(`Failed to reset: ${await res.text()}`);
    return res.json();
  },
  setModel: async (model: string) => {
    const res = await fetchBackend('/config/model', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    }, 30000);
    if (!res.ok) throw new Error(`Failed to set model: ${await res.text()}`);
    return res.json();
  },
  health: async (signal?: AbortSignal) => {
    const res = await fetchBackend('/health', { signal }, 5000);
    if (!res.ok) throw new Error(`Backend health check failed: ${res.status}`);
    return parseBackendHealth(await res.json());
  },
  getSessions: async () => {
    const res = await fetch('/api/sessions');
    if (!res.ok) throw new Error('Failed to fetch sessions');
    return res.json();
  },
  getSession: async (id: string) => {
    const res = await fetch(`/api/sessions/${id}`);
    if (!res.ok) return null;
    return res.json();
  },
  saveSession: async (id: string, name: string | null, messages: unknown[]) => {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, name, messages }),
    });
    if (!res.ok) throw new Error('Failed to save session');
    return res.json();
  },
  deleteSessionApi: async (id: string) => {
    const res = await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Failed to delete session');
    return res.json();
  },
  clearSessions: async () => {
    const res = await fetch('/api/sessions', { method: 'DELETE' });
    if (!res.ok) throw new Error('Failed to clear sessions');
    return res.json();
  },
  getDocuments: async (signal?: AbortSignal) => {
    const res = await fetchBackend('/documents', { signal }, 10000);
    if (!res.ok) throw new Error(`Failed to load documents: ${await res.text()}`);
    return { documents: parseDocumentsResponse(await res.json()) };
  },
  deleteDocument: async (id: string) => {
    const res = await fetchBackend(`/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Failed to delete document: ${await res.text()}`);
    return res.json();
  },
};
