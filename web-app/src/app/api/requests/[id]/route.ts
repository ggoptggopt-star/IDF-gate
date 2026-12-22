import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { LeaveRequest, GateExitLog } from '@/types';
import { expireOutdatedRequests } from '@/lib/requestExpiry';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await expireOutdatedRequests();
    const { id } = await params;

    const request = await queryOne<LeaveRequest>(
      `SELECT 
        lr.*,
        u.full_name as student_name,
        u.username as student_code,
        cg.group_code,
        cs.course_name,
        cs.course_code,
        cs.start_time as course_start_time,
        cs.end_time as course_end_time,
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

    if (!request) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบข้อมูลใบคำร้องนี้ในระบบ' },
        { status: 404 }
      );
    }

    const gateLogs = await query<GateExitLog>(
      `SELECT * FROM gate_exit_logs WHERE request_id = ? ORDER BY gate_opened_at ASC`,
      id
    );

    return NextResponse.json({
      success: true,
      request,
      gateLogs,
    });
  } catch (error: any) {
    console.error('API GET /api/requests/[id] error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
