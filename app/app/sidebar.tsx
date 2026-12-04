'use client';

import { useState, useEffect, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { classifyBackendHealth } from '@/lib/backend-health.mjs';
import { newChatPath } from '@/lib/chat-session.mjs';

interface ChatSession {
  id: string;
  name: string;
  messages: unknown[];
}

const navItems = [
  { path: '/chat', label: 'Chat', icon: '💬' },
  { path: '/ingest', label: 'Knowledge', icon: '📥' },
  { path: '/graph', label: 'Graph', icon: '🔗' },
  { path: '/settings', label: 'Settings', icon: '⚙' },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [connected, setConnected] = useState<boolean | null>(null);
  const [aiWarning, setAiWarning] = useState(false);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    let controller: AbortController | undefined;

    const checkHealth = async () => {
      controller = new AbortController();
      try {
        const health = await api.health(controller.signal);
        if (!active || controller.signal.aborted) return;
        const status = classifyBackendHealth(health);
        setConnected(status.connected);
        setAiWarning(status.aiWarning);
      } catch (error) {
        if (!active || controller.signal.aborted) return;
        console.warn('Backend health check failed.', error);
        const status = classifyBackendHealth(null);
        setConnected(status.connected);
        setAiWarning(status.aiWarning);
      } finally {
        if (active) timer = window.setTimeout(checkHealth, 15000);
      }
    };

    void checkHealth();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
      controller?.abort();
    };
  }, []);

  const refreshSessions = useCallback(async () => {
    try {
      const data = await api.getSessions();
      setSessions(data);
    } catch { /* silent */ }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refreshSessions(); }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname, refreshSessions]);

  useEffect(() => {
    window.addEventListener('sessions-updated', refreshSessions);
    return () => window.removeEventListener('sessions-updated', refreshSessions);
  }, [refreshSessions]);

  const newChat = async () => {
    setMenuOpenId(null);
    setEditingId(null);
    try {
      const data = await api.getSessions();
      setSessions(data);
    } catch { /* keep existing sidebar list */ }
    router.push(newChatPath());
  };

  const selectSession = (id: string) => {
    setMenuOpenId(null);
    router.push(`/chat?id=${id}`);
  };

  const startRename = (id: string, currentName: string) => {
    setEditingId(id);
    setEditName(currentName);
    setMenuOpenId(null);
  };

  const commitRename = async () => {
    if (!editingId || !editName.trim()) { setEditingId(null); return; }
    const s = sessions.find(s => s.id === editingId);
    if (s) {
      try {
        await api.saveSession(editingId, editName.trim(), s.messages);
        setSessions(prev => prev.map(s => s.id === editingId ? { ...s, name: editName.trim() } : s));
      } catch { /* silent */ }
    }
    setEditingId(null);
  };

  const deleteSession = async (id: string) => {
    setMenuOpenId(null);
    try {
      await api.deleteSessionApi(id);
      setSessions(prev => prev.filter(s => s.id !== id));
      if (pathname.startsWith('/chat')) router.push('/chat');
    } catch { /* silent */ }
  };

  return (
    <aside className="w-64 bg-bg-secondary border-r border-border-primary flex flex-col shrink-0 h-full">
      <div className="p-5 border-b border-border-primary">
        <h2 className="text-lg font-semibold text-text-primary">ORBIT</h2>
        <p className="text-xs text-text-muted mt-0.5">Offline Retrieval Intelligence</p>
        <div className="mt-3 flex items-center gap-2" aria-live="polite">
          <span className={`inline-block w-2 h-2 rounded-full ${
            connected === null
              ? 'bg-text-muted'
              : connected
                ? 'bg-accent-green'
                : 'bg-accent-red'
          }`} />
          <span className="text-xs text-text-secondary">
            {connected === null ? 'Checking…' : connected ? 'Connected' : 'Disconnected'}
          </span>
        </div>
        {connected && aiWarning && (
          <p className="mt-1 text-xs text-amber-400" role="status">AI service warning</p>
        )}
      </div>

      <button
        onClick={newChat}
        className="mx-3 mt-3 px-3 py-2 bg-accent hover:bg-accent-hover text-white rounded-lg text-sm font-medium transition-colors"
      >
        + New Chat
      </button>

      <nav className="p-3 space-y-1 mt-2">
        {navItems.map(item => {
          const active = pathname === item.path || (item.path === '/chat' && (pathname === '/' || pathname.startsWith('/chat')));
          return (
            <button
              key={item.path}
              onClick={() => router.push(item.path)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? 'bg-accent/10 text-accent border border-accent/20'
                  : 'text-text-secondary hover:bg-bg-tertiary hover:text-text-primary'
              }`}
            >
              <span className="text-base">{item.icon}</span>
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1 border-t border-border-primary">
        <p className="text-xs text-text-muted uppercase tracking-wider px-1 pt-2 pb-1">Sessions</p>
        {sessions.length === 0 ? (
          <p className="text-xs text-text-muted px-2 py-3 text-center">No sessions yet</p>
        ) : (
          sessions.map(s => (
            <div key={s.id} className="relative group">
              {editingId === s.id ? (
                <input
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={e => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setEditingId(null); }}
                  className="w-full px-2 py-1.5 bg-bg-primary border border-accent rounded text-sm text-text-primary focus:outline-none"
                  autoFocus
                />
              ) : (
                <button
                  onClick={() => selectSession(s.id)}
                  className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-sm text-text-secondary hover:bg-bg-tertiary hover:text-text-primary transition-colors truncate"
                >
                  <span className="truncate">{s.name}</span>
                  <span
                    className="opacity-0 group-hover:opacity-100 text-text-muted hover:text-text-primary text-base leading-none px-1"
                    onClick={(e) => { e.stopPropagation(); setMenuOpenId(menuOpenId === s.id ? null : s.id); }}
                  >
                    ⋮
                  </span>
                </button>
              )}
              {menuOpenId === s.id && (
                <div className="absolute right-0 top-full mt-1 w-36 bg-bg-secondary border border-border-primary rounded-lg shadow-xl z-50 py-1">
                  <button
                    onClick={() => startRename(s.id, s.name)}
                    className="w-full text-left px-3 py-1.5 text-sm text-text-primary hover:bg-bg-tertiary transition-colors"
                  >
                    Rename
                  </button>
                  <button
                    onClick={() => deleteSession(s.id)}
                    className="w-full text-left px-3 py-1.5 text-sm text-red-400 hover:bg-bg-tertiary transition-colors"
                  >
                    Delete
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

    </aside>
  );
}
