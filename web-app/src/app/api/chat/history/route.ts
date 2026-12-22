import { NextRequest, NextResponse } from 'next/server';
import { queryOne, execute } from '@/lib/db';

const MAX_STORED_MESSAGES = 80;

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get('user_id');
    if (!userId) {
      return NextResponse.json({ success: false, error: 'Missing user_id' }, { status: 400 });
    }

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
    const body = await req.json();
    const userId = body?.user_id;
    const rawMessages = body?.messages;

    if (!userId || typeof userId !== 'string' || !Array.isArray(rawMessages)) {
      return NextResponse.json(
        { success: false, error: 'Invalid user_id or messages' },
        { status: 400 }
      );
    }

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
