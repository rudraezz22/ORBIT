let cachedBaseUrl: string | null = null;

async function fetchBackend(input: string, init: RequestInit = {}, timeoutMs = 120000) {
  const baseUrl = await getBaseUrl();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${baseUrl}${input}`, {
      ...init,
      signal: init.signal ? init.signal : controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

export const getBaseUrl = async () => {
  if (cachedBaseUrl) return cachedBaseUrl;
  try {
    const res = await fetch('/api/port');
    const data = await res.json();
    cachedBaseUrl = `http://localhost:${data.port}`;
    return cachedBaseUrl;
  } catch {
    cachedBaseUrl = 'http://localhost:8000';
    return cachedBaseUrl;
  }
};

export const clearBaseUrlCache = () => { cachedBaseUrl = null; };

export const api = {
  ingestText: async (text: string) => {
    const res = await fetchBackend('/ingest/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }, 300000);
    if (!res.ok) throw new Error(`Failed to ingest text: ${await res.text()}`);
    return res.json();
  },
  ingestFile: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetchBackend('/ingest/file', {
      method: 'POST',
      body: formData,
    }, 300000);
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
  health: async () => {
    const res = await fetchBackend('/health', {}, 30000);
    return res.json();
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
  saveSession: async (id: string, name: string, messages: any[]) => {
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
  getDocuments: async () => {
    const res = await fetchBackend('/documents');
    if (!res.ok) throw new Error(`Failed to load documents: ${await res.text()}`);
    return res.json();
  },
  deleteDocument: async (id: string) => {
    const res = await fetchBackend(`/documents/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Failed to delete document: ${await res.text()}`);
    return res.json();
  },
};
