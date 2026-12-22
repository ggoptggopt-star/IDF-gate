import { query, execute } from '@/lib/db';
import { sendPushToUsers } from '@/lib/webPushServer';

export const RETURN_GRACE_MINUTES = 30;
export const SCHOOL_DISMISSAL_MINUTES = 16 * 60 + 30; // 16:30 น. (cutoff for same-day requests)

export function validateLeaveDateTime(
  leaveDate?: string | null,
  startTime?: string | null,
  endTime?: string | null
): { valid: boolean; error?: string } {
  const { todayBkk, nowMinutes } = getBangkokNow();
  const targetDate = (leaveDate || todayBkk).trim();

  if (targetDate < todayBkk) {
    return {
      valid: false,
      error: `ไม่สามารถยื่นคำร้องย้อนหลังได้ (${targetDate}) กรุณาเลือกวันเรียนถัดไปครับ`,
    };
  }

  if (targetDate === todayBkk) {
    if (nowMinutes >= SCHOOL_DISMISSAL_MINUTES) {
      return {
        valid: false,
        error:
          'เลยเวลาเลิกเรียนของวันนี้แล้ว (หลัง 16:30 น.) ไม่สามารถยื่นคำร้องขอออกสำหรับวันนี้ได้ กรุณาเลือกขออนุญาตสำหรับวันเรียนถัดไปครับ',
      };
    }

    const startMin = parseTimeToMinutes(startTime);
    const endMin = parseTimeToMinutes(endTime);

    if (endMin !== null && nowMinutes >= endMin) {
      return {
        valid: false,
        error: `ช่วงเวลาที่เลือก (${startTime || '-'} - ${endTime} น.) ผ่านไปแล้ว ไม่สามารถยื่นคำร้องย้อนหลังได้ กรุณาเลือกช่วงเวลาหลังจากนี้หรือวันเรียนถัดไปครับ`,
      };
    }

    if (startMin !== null && nowMinutes > startMin + 15) {
      return {
        valid: false,
        error: `เวลาขอออก (${startTime} น.) ผ่านไปแล้ว กรุณาเลือกเวลาปัจจุบันหรือเวลาหลังจากนี้ครับ`,
      };
    }
  }

  return { valid: true };
}

export function getBangkokNow(): {
  todayBkk: string;
  nowMinutes: number;
  nowSql: string;
} {
  const now = new Date();
  const todayBkk = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(now)
    .split(':');

  const h = parseInt(timeParts[0] || '0', 10);
  const m = parseInt(timeParts[1] || '0', 10);
  const nowMinutes = h * 60 + m;
  const nowSql = now.toISOString().replace('T', ' ').substring(0, 19);

  return { todayBkk, nowMinutes, nowSql };
}

export function parseTimeToMinutes(timeStr?: string | null): number | null {
  if (!timeStr) return null;
  const match = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const wrapped = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

interface CandidateRequest {
  id: string;
  request_code: string;
  student_id: string;
  leave_date: string | null;
  allowed_end_time: string | null;
  overall_status: string;
  is_return_required: number | null;
  late_notified_at: string | null;
}

/**
 * Auto-expire outdated pending/approved requests (past leave_date or past allowed_end_time today)
 * and notify students who exited and exceeded allowed_end_time (with a 30-minute return grace period).
 */
export async function expireOutdatedRequests(): Promise<{ expiredCount: number; lateNotifiedCount: number }> {
  let expiredCount = 0;
  let lateNotifiedCount = 0;

  try {
    const { todayBkk, nowMinutes, nowSql } = getBangkokNow();

    const rows = await query<CandidateRequest>(`
      SELECT id, request_code, student_id, leave_date, allowed_end_time, overall_status, is_return_required, late_notified_at
      FROM leave_requests
      WHERE overall_status IN ('pending', 'approved', 'completed_exit')
    `);

    for (const row of rows) {
      const endMin = parseTimeToMinutes(row.allowed_end_time);

      if (row.overall_status === 'pending' || row.overall_status === 'approved') {
        const isPastDate = Boolean(row.leave_date && row.leave_date < todayBkk);
        const isPastTimeToday = Boolean(
          row.leave_date === todayBkk && endMin !== null && nowMinutes > endMin
        );

        if (isPastDate || isPastTimeToday) {
          await execute(
            `UPDATE leave_requests SET overall_status = 'expired', updated_at = ? WHERE id = ?`,
            nowSql,
            row.id
          );
          expiredCount++;

          const reasonDetail = isPastDate
            ? `คำร้องสำหรับวันที่ ${row.leave_date} เลยกำหนดวันใช้งานแล้ว`
            : `เลยเวลาสิ้นสุดที่ขออนุญาต (${row.allowed_end_time} น.) แล้ว คำร้องจึงหมดอายุอัตโนมัติ`;

          sendPushToUsers([row.student_id], {
            title: `⏰ คำร้อง ${row.request_code} หมดอายุแล้ว`,
            body: reasonDetail,
            url: '/chat',
            tag: `expired-${row.id}`,
          }).catch(() => {});
        }
      } else if (row.overall_status === 'completed_exit') {
        // Student already exited and hasn't returned yet:
        // Do NOT expire while outside — allow 30-minute grace period and alert student!
        if (row.is_return_required === 0 || endMin === null) continue;

        const graceEndMin = endMin + RETURN_GRACE_MINUTES;
        const isPastReturnTime = Boolean(
          (row.leave_date && row.leave_date < todayBkk) ||
            (row.leave_date === todayBkk && nowMinutes > endMin)
        );
        const isPastGrace = Boolean(
          (row.leave_date && row.leave_date < todayBkk) ||
            (row.leave_date === todayBkk && nowMinutes > graceEndMin)
        );

        if (isPastReturnTime && !row.late_notified_at) {
          await execute(
            `UPDATE leave_requests SET late_notified_at = ?, updated_at = ? WHERE id = ?`,
            nowSql,
            nowSql,
            row.id
          );
          lateNotifiedCount++;

          const graceDeadlineStr = formatMinutesToHHMM(graceEndMin);
          sendPushToUsers([row.student_id], {
            title: isPastGrace
              ? `🚨 เกินเวลากลับและระยะผ่อนผัน 30 นาที (${row.request_code})`
              : `⚠️ เลยเวลากลับเข้าวิทยาลัยแล้ว (${row.request_code})`,
            body: isPastGrace
              ? `เลยเวลากลับ (${row.allowed_end_time} น. + ผ่อนผัน 30 นาที) กรุณารีบกลับเข้าวิทยาลัยและรายงานตัวทันที`
              : `กำหนดกลับ ${row.allowed_end_time} น. กรุณารีบเดินทางกลับและสแกนใบหน้าภายใน ${graceDeadlineStr} น. (มาช้าได้ไม่เกิน 30 นาที)`,
            url: `/trip/${row.id}`,
            tag: `late-return-${row.id}`,
          }).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.warn('expireOutdatedRequests warning:', err);
  }

  return { expiredCount, lateNotifiedCount };
}
