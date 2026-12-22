import { NextRequest, NextResponse } from 'next/server';
import { queryOne, execute } from '@/lib/db';
import { LeaveRequest } from '@/types';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    let student_id: string | undefined;
    try {
      const body = await req.json();
      student_id = body?.student_id;
    } catch {
      // Allow empty body
    }

    const request = await queryOne<LeaveRequest>(`SELECT * FROM leave_requests WHERE id = ?`, id);
    if (!request) {
      return NextResponse.json({ success: false, error: 'ไม่พบคำร้องขออนุญาตในระบบ' }, { status: 404 });
    }

    if (student_id && request.student_id !== student_id) {
      return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์ยกเลิกคำร้องของผู้อื่น' }, { status: 403 });
    }

    if (request.overall_status === 'cancelled') {
      return NextResponse.json({ success: false, error: 'คำร้องนี้ถูกยกเลิกไปแล้วครับ' }, { status: 400 });
    }

    const isBeforeFirstHumanReview =
      request.current_step === 1 ||
      (request.current_step === 2 && !request.step1_teacher_id);

    if (request.overall_status !== 'pending' || !isBeforeFirstHumanReview) {
      return NextResponse.json(
        {
          success: false,
          error: 'ไม่สามารถยกเลิกคำร้องได้ เนื่องจากผู้อนุมัติได้ดำเนินการพิจารณาไปแล้วครับ',
        },
        { status: 400 }
      );
    }

    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);

    await execute(
      `UPDATE leave_requests
       SET overall_status = 'cancelled',
           updated_at = ?
       WHERE id = ?`,
      nowStr,
      id
    );

    const updated = await queryOne<LeaveRequest>(
      `SELECT 
        lr.*,
        u.full_name as student_name,
        u.username as student_code,
        cg.group_code,
        cs.course_name,
        u1.full_name as step1_approver_name,
        u2.full_name as step2_approver_name,
        u3.full_name as step3_approver_name,
        u4.full_name as step4_approver_name,
        u5.full_name as step5_approver_name
      FROM leave_requests lr
      JOIN users u ON lr.student_id = u.id
      LEFT JOIN class_groups cg ON u.class_group_id = cg.id
      LEFT JOIN courses_schedule cs ON lr.course_id = cs.id
      LEFT JOIN users u1 ON lr.step1_teacher_id = u1.id
      LEFT JOIN users u2 ON lr.step2_advisor_id = u2.id
      LEFT JOIN users u3 ON lr.step3_dept_head_id = u3.id
      LEFT JOIN users u4 ON lr.step4_discipline_id = u4.id
      LEFT JOIN users u5 ON lr.step5_deputy_id = u5.id
      WHERE lr.id = ?`,
      id
    );

    return NextResponse.json({
      success: true,
      message: `ยกเลิกคำร้อง ${request.request_code} เรียบร้อยแล้ว`,
      request: updated,
    });
  } catch (error: any) {
    console.error('API /api/requests/[id]/cancel error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
