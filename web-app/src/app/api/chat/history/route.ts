import { NextRequest, NextResponse } from 'next/server';
import { queryOne, execute } from '@/lib/db';
import { requireAuth } from '@/lib/auth';

const MAX_STORED_MESSAGES = 80;

export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if (auth.error) return auth.error;

    const requestedUserId = req.nextUrl.searchParams.get('user_id');
    if (requestedUserId && requestedUserId !== auth.session.id && auth.session.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    const userId =
      auth.session.role === 'admin' && requestedUserId ? requestedUserId : auth.session.id;

    const row = await queryOne<{ messages_json: string; updated_at: string }>(
      `SELECT messages_json, updated_at FROM chat_histories WHERE user_id = ?`,
      userId
    );

    if (!row) {
      return NextResponse.json({ success: true, messages: [], updatedAt: null });
    }

    let messages: any[] = [];
    try {
      const parsed = JSON.parse(row.messages_json);
      if (Array.isArray(parsed)) messages = parsed;
    } catch {
      messages = [];
    }

    return NextResponse.json({
      success: true,
      messages,
      updatedAt: row.updated_at,
    });
  } catch (error: any) {
    console.error('GET /api/chat/history error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if (auth.error) return auth.error;

    const body = await req.json();
    const requestedUserId = body?.user_id;
    const rawMessages = body?.messages;

    if (!Array.isArray(rawMessages)) {
      return NextResponse.json(
        { success: false, error: 'Invalid messages' },
        { status: 400 }
      );
    }

    if (requestedUserId && requestedUserId !== auth.session.id && auth.session.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
    const userId =
      auth.session.role === 'admin' && typeof requestedUserId === 'string' && requestedUserId.trim()
        ? requestedUserId.trim()
        : auth.session.id;

    const trimmed = rawMessages.slice(-MAX_STORED_MESSAGES);
    const jsonStr = JSON.stringify(trimmed);
    const updatedAt = new Date().toISOString();

    await execute(
      `INSERT INTO chat_histories (user_id, messages_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         messages_json = excluded.messages_json,
         updated_at = excluded.updated_at`,
      userId,
      jsonStr,
      updatedAt
    );

    return NextResponse.json({
      success: true,
      count: trimmed.length,
      updatedAt,
    });
  } catch (error: any) {
    console.error('PUT /api/chat/history error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
