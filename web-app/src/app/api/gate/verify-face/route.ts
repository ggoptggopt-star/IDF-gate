import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, execute } from '@/lib/db';
import { requireRoles } from '@/lib/auth';
import { getBangkokNowSql } from '@/lib/bangkokTime';
import { LeaveRequest } from '@/types';
import { sendPushToUsers } from '@/lib/webPushServer';
import {
  expireOutdatedRequests,
  getBangkokNow,
  parseTimeToMinutes,
  formatMinutesToHHMM,
  RETURN_GRACE_MINUTES,
} from '@/lib/requestExpiry';

const GATE_FACE_MATCH_THRESHOLD = 0.40;
const GATE_FACE_MIN_MARGIN = 0.06;

function euclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireRoles(req, ['admin', 'guard']);
    if (auth.error) return auth.error;

    await expireOutdatedRequests();
    const body = await req.json();
    const {
      descriptor,
      direction = 'auto', // 'auto', 'exit', or 'return'
      trigger_type = 'ai_auto',
      guard_id,
    } = body;

    if (!Array.isArray(descriptor) || descriptor.length !== 128) {
      return NextResponse.json(
        { success: false, authorized: false, reason: 'ข้อมูลเวกเตอร์ใบหน้า 128 มิติไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const numericDescriptor = descriptor.map(Number);
    if (numericDescriptor.some((v) => !Number.isFinite(v))) {
      return NextResponse.json(
        { success: false, authorized: false, reason: 'ค่าเวกเตอร์ใบหน้าไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const norm = Math.sqrt(numericDescriptor.reduce((acc, v) => acc + v * v, 0));
    if (norm < 0.2 || norm > 3.0) {
      return NextResponse.json(
        { success: false, authorized: false, reason: 'ค่าเวกเตอร์ใบหน้าไม่อยู่ในช่วงปกติ' },
        { status: 400 }
      );
    }

    const enrolledRows = await query<{ user_id: string; embedding_vector: string }>(`
      SELECT fe.user_id, fe.embedding_vector
      FROM face_embeddings fe
      JOIN users u ON fe.user_id = u.id
      WHERE fe.is_active = 1 AND u.is_active = 1 AND fe.embedding_vector IS NOT NULL
    `);

    let bestUserId: string | null = null;
    let bestDistance = Infinity;
    let secondBestDistance = Infinity;

    for (const row of enrolledRows) {
      try {
        const parsed = JSON.parse(row.embedding_vector);
        if (!Array.isArray(parsed) || parsed.length !== 128) continue;
        const vec = parsed.map(Number);
        if (vec.some((v) => !Number.isFinite(v))) continue;
        const dist = euclideanDistance(numericDescriptor, vec);
        if (dist < bestDistance) {
          if (bestUserId && bestUserId !== row.user_id) {
            secondBestDistance = bestDistance;
          }
          bestDistance = dist;
          bestUserId = row.user_id;
        } else if (bestUserId && row.user_id !== bestUserId && dist < secondBestDistance) {
          secondBestDistance = dist;
        }
      } catch {
        continue;
      }
    }

    const similarity_score = Number.isFinite(bestDistance)
      ? Math.max(0, Math.min(0.999, Number((1 - bestDistance * 0.7).toFixed(4))))
      : 0;

    const hasSufficientMargin =
      !Number.isFinite(secondBestDistance) || secondBestDistance - bestDistance >= GATE_FACE_MIN_MARGIN;

    if (!bestUserId || bestDistance > GATE_FACE_MATCH_THRESHOLD || !hasSufficientMargin) {
      return NextResponse.json({
        success: true,
        authorized: false,
        reason: 'ไม่พบข้อมูลใบหน้าในระบบ (บุคคลภายนอกหรือยังไม่ได้ลงทะเบียนใบหน้า)',
        similarity_score,
      });
    }

    const targetStudentId = bestUserId;
    const resolvedGuardId = guard_id || auth.session.id;

    // Lookup student
    const student = await queryOne(`
      SELECT u.*, cg.group_code
      FROM users u
      LEFT JOIN class_groups cg ON u.class_group_id = cg.id
      WHERE u.id = ?
    `, targetStudentId);

    if (!student) {
      return NextResponse.json({ success: false, authorized: false, reason: 'ไม่พบบัญชีนักศึกษาในระบบ' }, { status: 404 });
    }

    // Prioritize active gate-ready requests (approved + synced_to_gate, or completed_exit waiting for return)
    // so cancelled/expired/older requests never shadow an active pass!
    const request =
      await queryOne<LeaveRequest>(
        `SELECT * FROM leave_requests
         WHERE student_id = ?
           AND (
             overall_status = 'completed_exit'
             OR (overall_status = 'approved' AND synced_to_gate = 1)
           )
         ORDER BY
           CASE WHEN overall_status = 'completed_exit' THEN 0 ELSE 1 END,
           updated_at DESC,
           created_at DESC
         LIMIT 1`,
        targetStudentId
      ) ||
      await queryOne<LeaveRequest>(
        `SELECT * FROM leave_requests
         WHERE student_id = ?
         ORDER BY updated_at DESC, created_at DESC
         LIMIT 1`,
        targetStudentId
      );

    const nowStr = getBangkokNowSql();
    const newLogId = `log-${Date.now()}`;

    // Automatically resolve direction based on latest request status when direction === 'auto'
    const resolvedDirection: 'exit' | 'return' =
      direction === 'auto'
        ? request?.overall_status === 'completed_exit'
          ? 'return'
          : 'exit'
        : direction === 'return'
        ? 'return'
        : 'exit';

    // Authorization evaluation based on resolvedDirection:
    let isAuthorized = false;
    let reasonText = 'คำร้องยังไม่ได้รับการอนุมัติครบ 5 ขั้นตอน';

    if (resolvedDirection === 'exit') {
      // Exit scan requirements:
      if (request && request.overall_status === 'approved' && request.synced_to_gate === 1) {
        // 1. Enforce leave_date matches today (Asia/Bangkok)
        const now = new Date();
        const { todayBkk, nowMinutes: currentTotalMinutes } = getBangkokNow();
        const endTotalMinutes = parseTimeToMinutes(request.allowed_end_time);

        if (request.leave_date && request.leave_date !== todayBkk) {
          isAuthorized = false;
          reasonText =
            request.leave_date > todayBkk
              ? `คำร้องนี้สำหรับวันที่ ${request.leave_date} (ยังไม่ถึงวันที่ขออนุญาต)`
              : `คำร้องนี้หมดอายุแล้ว (สำหรับวันที่ ${request.leave_date})`;
        } else if (endTotalMinutes !== null && currentTotalMinutes > endTotalMinutes) {
          isAuthorized = false;
          reasonText = `คำร้องนี้หมดอายุแล้ว (เลยเวลาสิ้นสุด ${request.allowed_end_time} น.)`;
        } else if (request.allowed_start_time) {
          const startTotalMinutes = parseTimeToMinutes(request.allowed_start_time);
          if (startTotalMinutes !== null) {
            // Allow scanning starting 5 minutes before scheduled start time for gate queue buffer
            if (currentTotalMinutes < startTotalMinutes - 5) {
              isAuthorized = false;
              reasonText = `ยังไม่ถึงเวลาที่ขออนุญาต (สแกนได้ตั้งแต่เวลา ${request.allowed_start_time} น.)`;
            } else {
              isAuthorized = true;
            }
          } else {
            isAuthorized = true;
          }
        } else {
          isAuthorized = true;
        }
      } else if (!request) {
        reasonText = 'ไม่พบประวัติการยื่นคำร้องขออนุญาตออกนอกสถานศึกษา';
      } else if (request.overall_status === 'expired') {
        reasonText = `คำร้องนี้หมดอายุแล้ว (สำหรับวันที่ ${request.leave_date || '-'} เวลา ${request.allowed_start_time || '-'} - ${request.allowed_end_time || '-'} น.)`;
      } else if (request.overall_status === 'completed_exit') {
        reasonText = 'นักศึกษาได้สแกนผ่านประตูขาออกไปแล้ว (สถานะ: ออกนอกสถานศึกษาแล้ว)';
      } else if (request.overall_status === 'returned') {
        reasonText = 'คำร้องนี้สิ้นสุดการเดินทางเรียบร้อยแล้ว (รายงานตัวกลับแล้ว)';
      } else if (request.overall_status === 'cancelled') {
        reasonText = 'คำร้องนี้ถูกยกเลิกโดยนักศึกษาแล้ว';
      } else if (request.overall_status === 'rejected') {
        reasonText = `คำร้องถูกปฏิเสธ: ${request.step1_remark || 'ไม่อนุญาต'}`;
      } else if (request.overall_status === 'pending') {
        reasonText = `คำร้องอยู่ระหว่างการพิจารณา (ขั้นที่ ${request.current_step}/5)`;
      }
    } else {
      // Return scan requirements (allow 30-min grace period & still allow return scan while flagging late):
      if (request && (request.overall_status === 'completed_exit' || (request.overall_status === 'approved' && request.synced_to_gate === 1))) {
        if (request.is_return_required === 0) {
          reasonText = 'คำร้องนี้ระบุไม่ต้องเดินทางกลับเข้าสถานศึกษา (ออกยาว/กลับบ้าน)';
        } else {
          isAuthorized = true;
        }
      } else if (!request) {
        reasonText = 'ไม่พบประวัติการยื่นคำร้องขออนุญาต';
      } else if (request.overall_status === 'expired') {
        reasonText = 'คำร้องนี้หมดอายุแล้ว ไม่พบประวัติการสแกนขาออก';
      } else if (request.overall_status === 'returned') {
        reasonText = 'นักศึกษาได้รายงานตัวกลับเข้าสถานศึกษาเรียบร้อยแล้ว';
      } else if (request.overall_status === 'cancelled') {
        reasonText = 'คำร้องนี้ถูกยกเลิกโดยนักศึกษาแล้ว';
      } else if (request.overall_status === 'rejected') {
        reasonText = `คำร้องถูกปฏิเสธ: ${request.step1_remark || 'ไม่อนุญาต'}`;
      } else if (request.overall_status === 'pending') {
        reasonText = `คำร้องอยู่ระหว่างการพิจารณา (ขั้นที่ ${request.current_step}/5)`;
      } else {
        reasonText = 'ไม่พบประวัติการสแกนขาออก หรือคำร้องไม่ถูกต้อง';
      }
    }

    if (!isAuthorized || !request) {
      return NextResponse.json({
        success: true,
        authorized: false,
        direction: resolvedDirection,
        reason: reasonText,
        similarity_score,
        student: {
          id: student.id,
          full_name: student.full_name,
          student_code: student.username,
          group_code: student.group_code,
        },
        request: request || null,
      });
    }

    // Student IS authorized!
    // Update request status based on resolvedDirection:
    const nextStatus = resolvedDirection === 'exit' ? 'completed_exit' : 'returned';
    const nextTripStage = resolvedDirection === 'exit' ? 'heading_to_dest' : 'completed';

    await execute(`
      UPDATE leave_requests
      SET overall_status = ?,
          trip_stage = ?,
          return_arrived_at = CASE WHEN ? = 'return' THEN ? ELSE return_arrived_at END,
          updated_at = ?
      WHERE id = ?
    `, nextStatus, nextTripStage, resolvedDirection, nowStr, nowStr, request.id);

    // Insert log
    await execute(`
      INSERT INTO gate_exit_logs (
        id, request_id, student_id, direction, gps_lat, gps_lng, similarity_score, trigger_type, triggered_by_guard_id, gate_opened_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
    `,
      newLogId,
      request.id,
      student.id,
      resolvedDirection,
      14.1285,
      100.9985,
      similarity_score,
      trigger_type,
      resolvedGuardId || null,
      nowStr
    );

    // Compute return lateness info (30-min grace period)
    let returnStatusNote = '';
    if (resolvedDirection === 'return') {
      const { todayBkk, nowMinutes } = getBangkokNow();
      const endMin = parseTimeToMinutes(request.allowed_end_time);
      if (endMin !== null) {
        const graceEndMin = endMin + RETURN_GRACE_MINUTES;
        const isPastReturn = (request.leave_date && request.leave_date < todayBkk) || (request.leave_date === todayBkk && nowMinutes > endMin);
        const isPastGrace = (request.leave_date && request.leave_date < todayBkk) || (request.leave_date === todayBkk && nowMinutes > graceEndMin);
        if (isPastGrace) {
          returnStatusNote = ` (กลับเกินระยะผ่อนผัน ${RETURN_GRACE_MINUTES} นาที • เกิน ${formatMinutesToHHMM(graceEndMin)} น.)`;
        } else if (isPastReturn) {
          const lateMins = Math.max(1, nowMinutes - endMin);
          returnStatusNote = ` (มาช้า ${lateMins} นาที • อยู่ในระยะผ่อนผัน ${RETURN_GRACE_MINUTES} นาที)`;
        }
      }
    }

    // Push background notification to student and related approvers
    const notifTitle = resolvedDirection === 'exit'
      ? `🚪 ไม้กั้นเปิด: นักศึกษาเดินทางออกนอกสถานศึกษาแล้ว`
      : `🏁 ไม้กั้นเปิด: นักศึกษารายงานตัวกลับเข้าสถานศึกษาแล้ว${returnStatusNote ? ' (สาย)' : ''}`;
    const notifBody = `${student.full_name} (${student.username}) สแกนใบหน้าสำเร็จ (${(similarity_score * 100).toFixed(1)}%) รหัส: ${request.request_code}${returnStatusNote}`;

    const involvedUsers = [
      student.id,
      request.step1_teacher_id,
      request.step2_advisor_id,
      request.step4_discipline_id,
      'user-guard-01',
    ].filter(Boolean) as string[];

    sendPushToUsers(involvedUsers, {
      title: notifTitle,
      body: notifBody,
      url: `/gate`,
      tag: `gate-${resolvedDirection}-${request.id}`,
    }).catch((e) => console.error('Push error on gate verification:', e));

    return NextResponse.json({
      success: true,
      authorized: true,
      message:
        resolvedDirection === 'exit'
          ? 'อนุญาตให้ออกนอกสถานศึกษาได้ (ขาออก) ไม้กั้นกำลังเปิด'
          : `รายงานตัวกลับเข้าสถานศึกษาสำเร็จ (ขากลับ) ไม้กั้นกำลังเปิด${returnStatusNote}`,
      similarity_score,
      student: {
        id: student.id,
        full_name: student.full_name,
        student_code: student.username,
        group_code: student.group_code,
      },
      request: {
        ...request,
        overall_status: nextStatus,
        trip_stage: nextTripStage,
      },
      direction: resolvedDirection,
      gate_opened_at: nowStr,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
