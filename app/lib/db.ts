import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'path';
import {
  parseStoredMessages,
  resolveSessionName,
} from './session-record.mjs';

interface SessionRow {
  id: string;
  name: string;
  messages: string;
  created_at: number;
  updated_at: number;
}

export interface Session {
  id: string;
  name: string;
  messages: unknown[];
  created_at: number;
  updated_at: number;
}

const DB_PATH = (() => {
  const databasePath = process.env.APP_DATABASE_PATH;
  if (!databasePath || !path.isAbsolute(databasePath)) {
    throw new Error('APP_DATABASE_PATH must be set to the absolute shared SQLite path.');
  }
  return databasePath;
})();

let db: Database.Database | null = null;

function getDb() {
  if (!db) {
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        messages TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
  }
  return db;
}

function rowToSession(row: SessionRow): Session {
  return {
    id: row.id,
    name: row.name,
    messages: parseStoredMessages(row.messages),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function getAllSessions(): Session[] {
  const rows = getDb().prepare('SELECT * FROM sessions ORDER BY updated_at DESC').all() as SessionRow[];
  return rows.map(rowToSession);
}

export function getSession(id: string): Session | null {
  const row = getDb().prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
  return row ? rowToSession(row) : null;
}

/**
 * @param {string} id
 * @param {string | null} name null keeps the stored name for an existing session
 * @param {unknown[]} messages
 */
export function upsertSession(id: string, name: string | null, messages: unknown[]): Session {
  const now = Date.now();
  const existing = getDb().prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
  const messagesJson = JSON.stringify(messages);
  const resolvedName = resolveSessionName(existing?.name, name);
  if (existing) {
    getDb().prepare('UPDATE sessions SET name = ?, messages = ?, updated_at = ? WHERE id = ?').run(resolvedName, messagesJson, now, id);
  } else {
    getDb().prepare('INSERT INTO sessions (id, name, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, resolvedName, messagesJson, now, now);
  }
  return {
    id,
    name: resolvedName,
    messages,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };
}

export function deleteSession(id: string): boolean {
  const result = getDb().prepare('DELETE FROM sessions WHERE id = ?').run(id);
  return result.changes > 0;
}

export function clearSessions(): number {
  const result = getDb().prepare('DELETE FROM sessions').run();
  return result.changes;
}
