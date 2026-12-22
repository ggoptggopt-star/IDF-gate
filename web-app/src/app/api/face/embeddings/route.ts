import { NextRequest, NextResponse } from 'next/server';
import { query, execute } from '@/lib/db';

export async function GET() {
  try {
    const rows = await query<any>(`
      SELECT
        fe.user_id,
        fe.embedding_vector,
        fe.snapshot_straight,
        fe.sample_image_path,
        u.full_name,
        u.username as student_code,
        cg.group_code
      FROM face_embeddings fe
      JOIN users u ON fe.user_id = u.id
      LEFT JOIN class_groups cg ON u.class_group_id = cg.id
      WHERE fe.is_active = 1 AND u.is_active = 1
      ORDER BY fe.created_at DESC
    `);

    const embeddings = rows.map((row) => {
      let parsedVector: number[] | null = null;
      if (row.embedding_vector) {
        try {
          const parsed = JSON.parse(row.embedding_vector);
          if (Array.isArray(parsed) && parsed.length === 128) {
            parsedVector = parsed;
          }
        } catch {
          parsedVector = null;
        }
      }
      return {
        user_id: row.user_id,
        full_name: row.full_name,
        student_code: row.student_code,
        group_code: row.group_code || null,
        snapshot_straight: row.snapshot_straight || row.sample_image_path || null,
        embedding_vector: parsedVector,
      };
    });

    return NextResponse.json({
      success: true,
      count: embeddings.length,
      embeddings,
    });
  } catch (error: any) {
    console.error('API GET /api/face/embeddings error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { user_id, embedding_vector } = body;

    if (!user_id || !Array.isArray(embedding_vector) || embedding_vector.length !== 128) {
      return NextResponse.json(
        { success: false, error: 'ข้อมูล user_id หรือ embedding_vector ไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    await execute(
      `UPDATE face_embeddings SET embedding_vector = ? WHERE user_id = ?`,
      JSON.stringify(embedding_vector),
      user_id
    );

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('API PATCH /api/face/embeddings error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
