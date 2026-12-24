import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, execute } from '@/lib/db';
import { LeaveRequest } from '@/types';
import { sendPushToUsers } from '@/lib/webPushServer';
import { expireOutdatedRequests, getBangkokNow, validateLeaveDateTime } from '@/lib/requestExpiry';
import { resolveApprovalRouting } from '@/lib/scheduleHelper';
import { getBangkokNowSql, getBangkokDateStr } from '@/lib/bangkokTime';

export async function GET(req: NextRequest) {
  try {
    await expireOutdatedRequests();
    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get('student_id');
    const status = searchParams.get('status');

    let sql = `
      SELECT 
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
      WHERE 1=1
    `;
    const params: any[] = [];

    if (studentId) {
      sql += ' AND lr.student_id = ?';
      params.push(studentId);
    }

    if (status) {
      sql += ' AND lr.overall_status = ?';
      params.push(status);
    }

    sql += ' ORDER BY lr.created_at DESC';

    const requests = await query<LeaveRequest>(sql, ...params);
    return NextResponse.json({ success: true, requests });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      student_id,
      course_id,
      category,
      reason,
      destination_name,
      destination_lat,
      destination_lng,
      attachment_path,
      leave_date,
      allowed_start_time,
      allowed_end_time,
      is_return_required,
    } = body;

    if (!student_id || !reason) {
      return NextResponse.json({ success: false, error: 'กรุณาระบุข้อมูลนักศึกษาและเหตุผลที่ขออนุญาต' }, { status: 400 });
    }

    // Lookup student and class group
    const student = await queryOne(`
      SELECT u.*, cg.advisor_teacher_id, d.head_teacher_id
      FROM users u
      LEFT JOIN class_groups cg ON u.class_group_id = cg.id
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE u.id = ?
    `, student_id);

    if (!student) {
      return NextResponse.json({ success: false, error: 'ไม่พบข้อมูลนักศึกษา' }, { status: 404 });
    }

    // Expire outdated requests, enforce cutoff (16:30 น.) & block past dates/times, then enforce max 1 active request per leave_date
    await expireOutdatedRequests();
    const targetDateStr = leave_date || getBangkokNow().todayBkk;
    const timeCheck = validateLeaveDateTime(
      targetDateStr,
      allowed_start_time || '12:30',
      allowed_end_time || '15:30'
    );
    if (!timeCheck.valid) {
      return NextResponse.json(
        { success: false, error: timeCheck.error },
        { status: 400 }
      );
    }
    const existingSameDay = await queryOne<LeaveRequest>(
      `SELECT id, request_code, overall_status, current_step
       FROM leave_requests
       WHERE student_id = ?
         AND leave_date = ?
         AND overall_status IN ('pending', 'approved', 'completed_exit')
       ORDER BY created_at DESC LIMIT 1`,
      student_id,
      targetDateStr
    );
    if (existingSameDay) {
      return NextResponse.json(
        {
          success: false,
          error: `วันที่ ${targetDateStr} มีคำร้องที่ยังไม่เสร็จสิ้นอยู่แล้ว (${existingSameDay.request_code}) กรุณารอให้คำร้องเดิมจบหรือยกเลิกก่อน หรือเลือกขอสำหรับวันอื่นครับ`,
          existingRequestId: existingSameDay.id,
        },
        { status: 409 }
      );
    }

    // Lookup course teacher for Step 1 (lunch break 12:00-13:00 or self-study/free -> skip Step 1 to advisor)
    let validCourseId: string | null = null;
    let step1TeacherId: string | null = null;
    let autoSkipReason: string | null = null;
    if (course_id) {
      const course = await queryOne(
        `SELECT id, teacher_id FROM courses_schedule WHERE id = ? AND class_group_id = ?`,
        course_id,
        student.class_group_id
      );
      if (course) {
        validCourseId = course.id;
        step1TeacherId = course.teacher_id;
      }
    }
    if (!validCourseId) {
      const routing = await resolveApprovalRouting(
        student.class_group_id,
        leave_date,
        allowed_start_time,
        allowed_end_time
      );
      if (!routing.skipStep1 && routing.matchedCourse) {
        validCourseId = routing.matchedCourse.id;
        step1TeacherId = routing.matchedCourse.teacher_id;
      } else {
        validCourseId = null;
        step1TeacherId = null;
        autoSkipReason = routing.skipReason;
      }
    }

    const step2AdvisorId = student.advisor_teacher_id || 'user-t-atthamed';
    const step3DeptHeadId = student.head_teacher_id || 'user-head-pattana';
    const step4DisciplineId = 'user-discipline-01';
    const step5DeputyId = 'user-deputy-chaiyot';

    // Generate strictly unique next request code e.g. #GP-2569-121
    const maxRow = await queryOne<{ max_seq: number | null }>(
      `SELECT MAX(CAST(SUBSTR(request_code, INSTR(request_code, '-2569-') + 6) AS INTEGER)) as max_seq FROM leave_requests WHERE request_code LIKE '#GP-2569-%'`
    );
    const nextSeq = Math.max(100, Number(maxRow?.max_seq || 0)) + 1;
    const requestCode = `#GP-2569-${String(nextSeq).padStart(3, '0')}`;
    const newId = `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    const todayStr = leave_date || getBangkokDateStr();
    const startTimeStr = allowed_start_time || '12:30';
    const endTimeStr = allowed_end_time || '15:30';
    const isReturnRequired = is_return_required !== undefined 
      ? (is_return_required ? 1 : 0) 
      : (endTimeStr.includes('ไม่กลับ') ? 0 : 1);

    const nowSql = getBangkokNowSql();
    const skipStep1 = !validCourseId;
    const initialStep = skipStep1 ? 2 : 1;
    const finalStep1TeacherId = skipStep1 ? null : step1TeacherId;
    const step1Status = skipStep1 ? 'approved' : 'pending';
    const step1Remark = skipStep1 ? (autoSkipReason || 'ไม่มีคาบเรียนที่มีครูผู้สอน (ข้ามขั้นที่ 1 อัตโนมัติ)') : null;
    const step1ActedAt = skipStep1 ? nowSql : null;

    await execute(`
      INSERT INTO leave_requests (
        id, request_code, student_id, course_id, category, reason, destination_name, destination_lat, destination_lng, attachment_path,
        leave_date, allowed_start_time, allowed_end_time, current_step, overall_status,
        step1_teacher_id, step1_status, step1_remark, step1_acted_at,
        step2_advisor_id, step3_dept_head_id, step4_discipline_id, step5_deputy_id,
        is_return_required, trip_stage
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, 'pending',
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, 'not_started'
      )
    `,
      newId, requestCode, student_id, validCourseId, category || 'personal', reason,
      destination_name || 'นอกสถานศึกษา', destination_lat || 14.1350, destination_lng || 100.9920, attachment_path || null,
      todayStr, startTimeStr, endTimeStr, initialStep,
      finalStep1TeacherId, step1Status, step1Remark, step1ActedAt,
      step2AdvisorId, step3DeptHeadId, step4DisciplineId, step5DeputyId,
      isReturnRequired
    );

    const created = await queryOne(`
      SELECT 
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
      WHERE lr.id = ?
    `, newId);

    const notifyTargetId = skipStep1 ? step2AdvisorId : finalStep1TeacherId;
    if (notifyTargetId) {
      sendPushToUsers([notifyTargetId], {
        title: `🔔 มีคำร้องขอออกใหม่: ${student.full_name}`,
        body: skipStep1
          ? `${reason} • ${destination_name || 'นอกสถานศึกษา'} (รออนุมัติขั้นที่ 2 ครูที่ปรึกษา • ข้ามขั้นที่ 1 อัตโนมัติ)`
          : `${reason} • ${destination_name || 'นอกสถานศึกษา'} (รออนุมัติขั้นที่ 1)`,
        url: '/chat',
        tag: `req-${newId}-step-1`,
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, request: created });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
