import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, execute } from '@/lib/db';
import { getBangkokNow } from '@/lib/requestExpiry';
import { LeaveRequest } from '@/types';

/**
 * POST /api/requests/test-pass
 * Creates an immediately 5-step-approved test pass for the student valid 00:00-23:59 today,
 * so the student can test Gate Face Scan -> Locked GPS -> Photo Check-in at any hour.
 * Automatically replaces any previous test pass (id LIKE 'req-test-%') to avoid duplicates.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const studentId = body?.student_id;

    if (!studentId) {
      return NextResponse.json({ success: false, error: 'กรุณาระบุ student_id' }, { status: 400 });
    }

    const student = await queryOne<any>(
      `SELECT u.*, cg.advisor_teacher_id, d.head_teacher_id
       FROM users u
       LEFT JOIN class_groups cg ON u.class_group_id = cg.id
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.id = ?`,
      studentId
    );

    if (!student) {
      return NextResponse.json({ success: false, error: 'ไม่พบข้อมูลนักศึกษา' }, { status: 404 });
    }

    // Check if there is already an active (unfinished) test pass for this student
    const activeTest = await queryOne<LeaveRequest>(
      `SELECT * FROM leave_requests
       WHERE student_id = ?
         AND id LIKE 'req-test-%'
         AND overall_status IN ('approved', 'completed_exit')
         AND COALESCE(trip_stage, 'not_started') != 'completed'
       ORDER BY created_at DESC LIMIT 1`,
      studentId
    );
    if (activeTest) {
      return NextResponse.json(
        {
          success: false,
          error: `มีคำร้องทดสอบ (${activeTest.request_code}) กำลังใช้งานอยู่ กรุณาเดินทางให้จบหรือกด "ลบคำร้องทดสอบ" ก่อนสร้างใหม่ครับ`,
          request: activeTest,
        },
        { status: 409 }
      );
    }

    // Clean up any previously finished/cancelled test passes for this student before creating a fresh one
    const oldTests = await query<{ id: string }>(
      `SELECT id FROM leave_requests WHERE student_id = ? AND id LIKE 'req-test-%'`,
      studentId
    );
    for (const old of oldTests) {
      await execute(`DELETE FROM gate_exit_logs WHERE request_id = ?`, old.id);
      await execute(`DELETE FROM live_locations WHERE request_id = ?`, old.id);
      await execute(`DELETE FROM leave_requests WHERE id = ?`, old.id);
    }

    const { todayBkk } = getBangkokNow();

    const maxRow = await queryOne<{ max_seq: number | null }>(
      `SELECT MAX(CAST(SUBSTR(request_code, INSTR(request_code, '-2569-') + 6) AS INTEGER)) as max_seq
       FROM leave_requests WHERE request_code LIKE '#GP-2569-%'`
    );
    const nextSeq = Math.max(100, Number(maxRow?.max_seq || 0)) + 1;
    const requestCode = `#GP-2569-${String(nextSeq).padStart(3, '0')}`;
    const newId = `req-test-${Date.now()}`;

    const step2AdvisorId = student.advisor_teacher_id || 'user-t-atthamed';
    const step3DeptHeadId = student.head_teacher_id || 'user-head-pattana';

    await execute(
      `INSERT INTO leave_requests (
        id, request_code, student_id, course_id, category, reason,
        destination_name, destination_lat, destination_lng, attachment_path,
        leave_date, allowed_start_time, allowed_end_time,
        current_step, overall_status, synced_to_gate,
        is_return_required, trip_stage,
        step1_teacher_id, step1_status, step1_remark, step1_acted_at,
        step2_advisor_id, step2_status, step2_remark, step2_acted_at,
        step3_dept_head_id, step3_status, step3_remark, step3_acted_at,
        step4_discipline_id, step4_status, step4_remark, step4_acted_at,
        step5_deputy_id, step5_status, step5_remark, step5_acted_at,
        created_at, updated_at
      ) VALUES (
        ?, ?, ?, NULL, 'personal', ?,
        ?, 14.12075, 101.00185, NULL,
        ?, '00:00', '23:59',
        5, 'approved', 1,
        1, 'not_started',
        NULL, 'approved', 'โหมดทดสอบระบบ (อนุมัติอัตโนมัติ)', datetime('now', 'localtime'),
        ?, 'approved', 'โหมดทดสอบระบบ (อนุมัติอัตโนมัติ)', datetime('now', 'localtime'),
        ?, 'approved', 'โหมดทดสอบระบบ (อนุมัติอัตโนมัติ)', datetime('now', 'localtime'),
        'user-discipline-01', 'approved', 'โหมดทดสอบระบบ (อนุมัติอัตโนมัติ)', datetime('now', 'localtime'),
        'user-deputy-chaiyot', 'approved', 'โหมดทดสอบระบบ (อนุมัติอัตโนมัติ)', datetime('now', 'localtime'),
        datetime('now', 'localtime'), datetime('now', 'localtime')
      )`,
      newId,
      requestCode,
      studentId,
      '[ทดสอบ] คำร้องทดสอบระบบสแกนหน้าประตู & GPS (สแกนได้ทุกเวลา)',
      'โรงพยาบาลองครักษ์ (จุดทดสอบ)',
      todayBkk,
      step2AdvisorId,
      step3DeptHeadId
    );

    const created = await queryOne<LeaveRequest>(
      `SELECT lr.*,
        u.full_name as student_name, u.username as student_code, cg.group_code, cs.course_name,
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
      newId
    );

    return NextResponse.json({
      success: true,
      request: created,
    });
  } catch (error: any) {
    console.error('POST /api/requests/test-pass error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

/**
 * DELETE /api/requests/test-pass?student_id=...
 * Deletes ONLY test requests (id LIKE 'req-test-%') for the given student.
 * Real student requests are NEVER touched.
 */
export async function DELETE(req: NextRequest) {
  try {
    const studentId = req.nextUrl.searchParams.get('student_id');
    if (!studentId) {
      return NextResponse.json({ success: false, error: 'กรุณาระบุ student_id' }, { status: 400 });
    }

    const testRows = await query<{ id: string }>(
      `SELECT id FROM leave_requests WHERE student_id = ? AND id LIKE 'req-test-%'`,
      studentId
    );

    for (const row of testRows) {
      await execute(`DELETE FROM gate_exit_logs WHERE request_id = ?`, row.id);
      await execute(`DELETE FROM live_locations WHERE request_id = ?`, row.id);
      await execute(`DELETE FROM leave_requests WHERE id = ?`, row.id);
    }

    return NextResponse.json({
      success: true,
      deletedCount: testRows.length,
    });
  } catch (error: any) {
    console.error('DELETE /api/requests/test-pass error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
