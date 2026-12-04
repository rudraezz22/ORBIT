import { NextRequest, NextResponse } from 'next/server';
import { getAllSessions, upsertSession, clearSessions } from '@/lib/db';
import { normalizeSessionMessages } from '@/lib/session-record.mjs';

export async function GET() {
  try {
    const sessions = getAllSessions();
    return NextResponse.json(sessions);
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { id, name, messages } = await req.json();
    if (typeof id !== 'string' || !id.trim()) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }
    if (name !== undefined && name !== null && typeof name !== 'string') {
      return NextResponse.json({ error: 'name must be a string' }, { status: 400 });
    }
    const normalizedMessages = messages === undefined
      ? []
      : normalizeSessionMessages(messages);
    if (normalizedMessages === null) {
      return NextResponse.json({ error: 'messages must be an array' }, { status: 400 });
    }
    const session = upsertSession(id, name ?? null, normalizedMessages);
    return NextResponse.json(session);
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  try {
    const deleted = clearSessions();
    return NextResponse.json({ success: true, deleted });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
