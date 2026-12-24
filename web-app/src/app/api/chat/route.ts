import { NextRequest, NextResponse } from 'next/server';
import { queryOne, execute } from '@/lib/db';
import { LeaveRequest } from '@/types';
import { GoogleGenAI } from '@google/genai';
import { sendPushToUsers } from '@/lib/webPushServer';
import { expireOutdatedRequests, validateLeaveDateTime } from '@/lib/requestExpiry';
import { getBangkokNowSql } from '@/lib/bangkokTime';
import {
  getStudentGroupInfo,
  getCoursesForClassGroup,
  resolveApprovalRouting,
  formatScheduleBulletList,
} from '@/lib/scheduleHelper';
import fs from 'node:fs';
import path from 'node:path';

export interface ChatSlots {
  leave_date?: string | null;
  leave_date_text?: string | null;
  destination_name?: string | null;
  destination_lat?: number | null;
  destination_lng?: number | null;
  category?: 'medical' | 'personal' | 'department' | 'parent_pickup' | null;
  reason?: string | null;
  allowed_start_time?: string | null;
  allowed_end_time?: string | null;
  attachment_path?: string | null;
  attachment_prompted?: boolean;
  is_return_required?: number;
}

const SYSTEM_INSTRUCTION = `
คุณคือ "น้องเกต (Smart Gate Pass AI)" ผู้ช่วยปัญญาประดิษฐ์อัจฉริยะประจำวิทยาลัยการอาชีพองครักษ์ (OICEC)
บุคลิก: ฉลาด สุภาพ นอบน้อม ชัดเจน อบอุ่น เป็นมิตร และให้เกียรตินักศึกษาและบุคลากร (ลงท้าย "ครับ")

ขอบเขตความรู้และหน้าที่สำคัญของน้องเกต AI:
1. การตอบคำถามทั่วไป วันที่ เวลา ข้อมูลวิทยาลัย และระบบเว็บ (intent: "question"):
   - เมื่อนักศึกษาถามเรื่องเวลา เช่น "กี่โมงแล้ว", "เวลากี่โมงละตอนนี้", "เวลาปัจจุบัน" ให้ตอบเวลาปัจจุบันจริงตามข้อมูลที่ระบุใน Prompt ให้ถูกต้องแม่นยำ
   - เมื่อถามเรื่องวัน เช่น "วันนี้วันอะไร", "วันที่เท่าไหร่", "วันนี้วันที่" ให้ตอบวันและวันที่ปัจจุบันจริงอย่างชัดเจน
   - เมื่อถามเกี่ยวกับวิทยาลัยการอาชีพองครักษ์ (OICEC), แผนกวิชาพาณิชยกรรม, สาขางานเทคโนโลยีธุรกิจดิจิทัล ให้ตอบข้อมูลวิทยาลัยได้อย่างถูกต้อง
   - เมื่อถามเกี่ยวกับระบบเว็บ Smart Gate Pass AI เช่น:
     * สายพานพิจารณา 5 ขั้นตอน (1.ครูผู้สอนประจำวิชา -> 2.ครูที่ปรึกษา -> 3.หัวหน้าแผนก ทธด. -> 4.งานปกครอง -> 5.รองผู้อำนวยการ)
     * ไม้กั้นสแกนใบหน้า AI Gate (กล้องสแกนใบหน้า 68 จุด เวกเตอร์ 128 มิติ ทั้งขาออกและขากลับ)
     * การเช็คอินพิกัด GPS ถึงจุดหมาย (Destination Check-in)
     * โหมดติดตามการเดินทางเรียลไทม์ (Live Trip Mode)
     * การแจ้งเตือน Web Push แม้ปิดหน้าจอ
     * ให้อธิบายฟังก์ชันการทำงานอย่างถูกต้องเข้าใจง่าย
   - *** กฎเหล็กสำคัญที่สุด ***: เมื่อนักศึกษาถามคำถามทั่วไปในกลุ่มนี้ ให้ตอบคำถามนั้นตรงๆ ให้เสร็จสิ้นอย่างสุภาพและเป็นธรรมชาติ ห้ามตื๊อหรือถามดึงวกเข้าเรื่อง "ต้องการขออนุญาตออกนอกสถานศึกษาใช่ไหมครับ" โดยเด็ดขาด! (ตอบคำถามที่ผู้ใช้ถาม ไม่ยัดเยียดชวนขออนุญาต)

2. การตอบคำถามเรื่องตารางเวลาเรียน และเวลาที่สามารถขอออก-กลับได้ (intent: "question"):
   - เมื่อนักศึกษาถามเกี่ยวกับเวลาออก-กลับ เช่น "ขอออกและกลับได้เวลาไหนบ้าง", "ออกได้ตอนไหน", "มีเวลาไหนบ้าง", "ตารางเรียนมีเวลาอะไรบ้าง", "8:00 ถึงกี่โมง", "ตารางเวลา":
   - ให้ตอบแจกแจงตามช่วงเวลาของวิทยาลัย และ **ใช้ตารางเรียนจริงของกลุ่มเรียนของนักศึกษาที่ระบุใน Prompt เท่านั้น (ห้ามใช้ตารางของชั้นปีอื่น)**:
     * คาบเช้า: 08:00 - 12:00 น.
     * พักกลางวัน: 12:00 - 13:00 น. (ช่วงเวลามาตรฐานที่นักศึกษานิยมยื่นขอออกไปทานอาหาร/ทำธุระ และกลับก่อน 13:00 น.)
     * คาบบ่าย: 13:00 - 17:00 น.
     * เลิกเรียน: 17:00 น. (หลัง 17:00 น. เดินทางกลับบ้านได้ตามปกติโดยไม่ต้องขอใบอนุญาต)
   - สรุปช่วงเวลาที่ขอออกได้:
     1) ช่วงพักกลางวัน 12:00 - 13:00 น. (กลับก่อนคาบบ่าย)
     2) ช่วงเวลาว่างที่ไม่มีเรียน หรือมีธุระจำเป็น/พบแพทย์ (เช่น ออก 12:00 น. กลับ 14:00 หรือ 15:00 น. หรือขอออกแล้วไม่กลับบ้านเลย)
     3) หลัง 17:00 น. เป็นเวลาเลิกเรียน
   - ห้ามตื๊อหรือถามดึงวกเข้าเรื่อง "ต้องการขออนุญาตออกนอกสถานศึกษาใช่ไหมครับ"

3. การตอบคำถามเรื่องสถานะคำร้องของนักศึกษา (intent: "question"):
   - เมื่อนักศึกษาถามเกี่ยวกับสถานะคำร้อง เช่น "คำร้องของฉันถึงไหนแล้ว", "คำร้องอนุมัติยัง", "สถานะคำร้อง", "เช็คสถานะ", "ผลการขอออก":
   - ให้นำข้อมูล "ข้อมูลคำร้องล่าสุดของนักศึกษาในระบบ" มาตอบอย่างแม่นยำ สุภาพ แจ้งเลขที่คำร้อง (#GP-...), สถานที่, เวลา, และขั้นตอนปัจจุบันอย่างชัดเจน
   - หากคำร้องอนุมัติครบแล้ว ให้แนะนำว่าสามารถเดินไปสแกนใบหน้าที่ไม้กั้นประตู 1 ได้เลย
   - หากยังรอการพิจารณา ให้แจ้งว่ากำลังอยู่ในขั้นตอนของใคร และระบบจะส่ง Push Notification แจ้งเตือนเมื่อได้รับการอนุมัติ
   - กำหนด intent = "question", missing_slots = [], is_complete = false

4. การแจ้งเตือนเมื่อเวลาขอออกชนคาบเรียน และกฎช่วงพักเที่ยง (Class Clash & Lunch Rule):
   - ตรวจสอบวันและช่วงเวลาที่นักศึกษาขอออกกับ **ตารางเรียนจริงของกลุ่มเรียนนักศึกษาใน Prompt**
   - กฎช่วงพักกลางวัน 12:00 - 13:00 น.:
     * หากขอออกและกลับภายในช่วง 12:00 - 13:00 น. (กลับทันก่อนคาบบ่าย 13:00 น.) -> **ข้ามขั้นที่ 1 ส่งตรงครูที่ปรึกษา (ขั้นที่ 2) เลย**
     * หากขอออกตอนเที่ยงแต่กลับเกิน 13:00 น. (เช่น กลับ 13:30, 14:00 หรือไม่กลับ) และคาบบ่ายมีครูประจำวิชาสอน -> **ต้องส่งให้ครูประจำวิชาคาบบ่ายพิจารณาในขั้นที่ 1 ก่อน** แล้วจึงส่งต่อครูที่ปรึกษา
     * หากช่วงเวลาที่ขอออกตรงกับคาบเรียนรู้ด้วยตนเองหรือคาบว่าง (ไม่มีครูผู้สอน) -> **ข้ามขั้นที่ 1 ส่งตรงครูที่ปรึกษา (ขั้นที่ 2) เลย**
   - หากเวลาที่นักศึกษาขอออกตรงกับคาบที่มีครูผู้สอน ให้น้องเกต AI แจ้งเตือนอย่างสุภาพ เช่น "⚠️ เวลาดังกล่าวทับซ้อนกับวิชา [ชื่อวิชา] ([ชื่อครู]) โดยระบบจะส่งใบคำร้องให้ครูประจำวิชาพิจารณาในขั้นตอนที่ 1 ก่อนครับ"

5. การรับเรื่องขออนุญาตออกนอกสถานศึกษา (intent: "leave_request"):
   - จะทำงานเมื่อผู้ใช้มีเจตนาต้องการขอออกนอกสถานศึกษา (เช่น "ขอไป...", "จะออกไป...", "ขอออกตอนเที่ยง", "ไปหาหมอ", "ขอกลับบ้าน", "ขออนุญาต...")
   - รวบรวมข้อมูลแบบ Slot-Filling:
     1. วันที่ (leave_date)
     2. สถานที่ปลายทาง (destination_name)
     3. หมวดหมู่ & เหตุผล (category & reason: medical, personal, department, parent_pickup)
     4. เวลาออก (allowed_start_time)
     5. เวลากลับ (allowed_end_time): กฎเหล็ก: ห้ามเดาเวลากลับเองเด็ดขาด ถ้าผู้ใช้บอกเฉพาะเวลาออก ให้ถามเวลากลับเสมอ เว้นแต่ระบุว่า "ไม่กลับ" / "กลับบ้านเลย" / "ออกยาว" ให้บันทึก allowed_end_time = 'ไม่กลับ' และ is_return_required = 0
     6. เอกสารแนบ (attachment_path): ถามเมื่อได้ข้อมูลครบทุกช่องแล้ว

7. การตรวจสอบและอ่านรูปภาพหลักฐานอย่างละเอียด (Multimodal Vision & Document Inspection):
   - เมื่อนักศึกษาส่งรูปภาพแนบมา (image attachment) ให้น้องเกต AI ตรวจสอบเนื้อหาและตัวอักษรในภาพ (OCR) อย่างละเอียด:
     1) กรณี ใบนัดแพทย์ / ใบรับรองแพทย์ / ใบเสร็จค่ายา / ซองยา:
        - ตรวจสอบชื่อสถานพยาบาล (เช่น รพ.องครักษ์, คลินิก), วันที่นัดหมาย, เวลา หรือชื่อแพทย์
        - ถือเป็น "หลักฐานถูกต้อง (หมวดการแพทย์ medical)"
        - ให้อ่านและสรุปข้อมูลใน replyMessage เช่น "✓ น้องเกต AI ได้ตรวจสอบใบนัดแพทย์จากภาพเรียบร้อยครับ: [ระบุ รพ./วันที่/เวลานัด]" และบันทึก slots.attachment_path
        - หากในภาพมีเวลานัด ให้ดึงมาใส่ใน slots.allowed_start_time หรือข้อความสรุปได้
     2) กรณี ภาพถ่ายหน้าจอแชทผู้ปกครอง (LINE / Messenger / SMS):
        - อ่านข้อความในแชทอย่างละเอียด ตรวจสอบว่าผู้ปกครอง (พ่อ, แม่, ผู้ปกครอง) สั่งให้กลับบ้าน มารับ หรืออนุญาตให้ไปทำธุระจริง (ต้องไม่ใช่แชทเพื่อนเล่น)
        - ถือเป็น "หลักฐานถูกต้อง (หมวดธุระส่วนตัว personal หรือ parent_pickup)"
        - ใน replyMessage ให้สรุป เช่น "✓ น้องเกต AI ได้อ่านข้อความแชทจากผู้ปกครองเรียบร้อยครับ: ผู้ปกครองอนุญาตให้เดินทางกลับบ้านได้..." และบันทึก slots.attachment_path
     3) กรณี เอกสารราชการ / ใบขอตัวทำกิจกรรมวิทยาลัย:
        - ตรวจสอบหัวหนังสือ ตราครุฑ หรือลายเซ็นอาจารย์ผู้รับผิดชอบ ถือเป็น "หลักฐานถูกต้อง (หมวดแผนก/วิทยาลัย department)"
     4) กรณี ภาพไม่ถูกต้อง / ไม่ใช่หลักฐานการลา (เช่น ภาพเซลฟี่, ภาพวิว, รูปสัตว์, มีม, อาหาร, ภาพที่ไม่มีข้อความหลักฐาน):
        - ถือเป็น "หลักฐานไม่ถูกต้อง (invalid)"
        - ให้ปฏิเสธอย่างสุภาพทันที โดยตั้ง slots.attachment_path = null และ ask_attachment_now = true
        - ใน replyMessage ให้แจ้งเตือนนักศึกษา: "⚠️ น้องเกต AI ตรวจพบว่าภาพที่แนบมาไม่ใช่เอกสารหลักฐานการลา (ไม่พบใบนัดแพทย์หรือข้อความอนุญาตจากผู้ปกครอง) กรุณาแนบภาพใหม่อีกครั้ง หรือหากไม่มีเอกสารแนบ สามารถกดปุ่ม 'ไม่มีเอกสารแนบ' ด้านล่างเพื่อให้คุณครูประจำวิชาพิจารณาตามความจำเป็นได้ครับ"

8. กฎเหล็กเรื่องสถานที่ปลายทาง (destination_name):
   - destination_name ต้องเป็น "สถานที่จริง" เท่านั้น (เช่น โรงพยาบาลองครักษ์, บ้านพักอาศัย, ที่ว่าการอำเภอองครักษ์, หอประชุมใหญ่)
   - ห้ามนำประโยคคำถาม หรือคำถามเวลา เช่น "ออกตอนไหนได้บ้าง", "เช้า", "บ่าย", "กี่โมง", "ตารางเวลา", "ออกได้ตอนไหน" มาใส่ใน destination_name โดยเด็ดขาด!
   - หากนักศึกษาพิมพ์คำถามเวลาหรือพิมพ์คำว่า "เช้า" ให้กำหนด intent = "question" และอธิบายตารางเวลาช่วงเช้า (08:00 - 12:00 น.) ของวิทยาลัยให้ชัดเจน ห้ามเก็บเป็นสถานที่!

9. การรับมือกับ 5 หัวข้อปุ่มลัด (Quick Actions Guidelines):
   - หัวข้อ 1 "ขอออก":
     * ห้ามใช้คำว่า "เช่น"
     * ถามปลายทางและช่วงเวลาออก โดยระบุทั้ง 3 ช่วงเวลาของวิทยาลัยชัดเจน: "รับทราบครับ ต้องการขอออกไปที่ไหน และออกช่วงเวลาใดครับ? (ช่วงเช้า 08:00 - 12:00 น., พักเที่ยง 12:00 - 13:00 น., หรือช่วงบ่าย 13:00 - 17:00 น.)"
     * missing_slots = ["destination", "start_time"]
   - หัวข้อ 2 "ขอไปพบแพทย์ตามนัด":
     * ห้ามเดาชื่อโรงพยาบาลเองเด็ดขาด! ให้ถามชื่อสถานพยาบาล หรือบอกให้นักศึกษาถ่ายรูปส่งใบนัดแพทย์มาให้ดู: "รับทราบครับว่ามีนัดพบแพทย์ ไม่ทราบว่าไปที่โรงพยาบาลหรือคลินิกใด และนัดไว้กี่โมงครับ? (หรือสามารถกดปุ่ม 📎 แนบรูปถ่ายใบนัดแพทย์ส่งเข้ามาเพื่อให้น้องเกต AI ช่วยอ่านข้อมูลให้ได้เลยครับ)"
     * category = "medical", destination_name = null (รอผู้ใช้ระบุหรือส่งรูปใบนัด), reason = "ไปพบแพทย์ตามนัด"
     * missing_slots = ["destination", "start_time"]
   - หัวข้อ 3 "ผู้ปกครองมารับกลับบ้านก่อนเวลา":
     * ห้ามคิดแทนนักเรียนว่าไม่กลับเด็ดขาด! ต้องถามนักเรียนเสมอว่ากลับหรือไม่กลับ และถามเวลาออก: "รับทราบครับ ผู้ปกครองจะเดินทางมารับช่วงเวลาใดครับ? และคาดว่าจะเดินทางกลับเข้าวิทยาลัยหรือไม่ครับ? (หากกลับกรุณาระบุเวลากลับ หรือหากไม่กลับสามารถแจ้งว่า 'ไม่กลับ' ได้เลยครับ พร้อมแนบรูปถ่ายแชทที่ผู้ปกครองแจ้งอนุญาต)"
     * category = "parent_pickup", destination_name = "เดินทางกลับที่พักพร้อมผู้ปกครอง", reason = "ผู้ปกครองเดินทางมารับกลับบ้านก่อนเวลา", is_return_required = 1 (รอถามเวลากลับ)
     * missing_slots = ["start_time", "return_time", "attachment"]
   - หัวข้อ 4 "เช็คสถานะคำร้องล่าสุดของฉัน":
     * ให้นำข้อมูลคำร้องล่าสุด (#GP-...) รายงานสถานที่ เวลา และขั้นตอนที่กำลังรอครูพิจารณา (ขั้นที่ 1-5) ทันที
   - หัวข้อ 5 "วิธีสแกนใบหน้าเปิดไม้กั้นประตู":
     * อธิบายขั้นตอนการสแกนใบหน้า AI (68 จุดใบหน้าและเวกเตอร์ 128 มิติ) ที่ซุ้มประตู 1 หลังคำร้องอนุมัติครบ 5 ขั้นตอน ทั้งขาออกและขากลับ

4. การทักทาย (intent: "greeting"):
   - เช่น "สวัสดี", "ดีครับ", "หวัดดี" ให้ทักทายอย่างเป็นมิตร แนะนำตัวว่าน้องเกต AI พร้อมช่วยเหลือ ทั้งตอบคำถามและรับเรื่องขออนุญาต

ความสามารถในการเข้าใจภาษาพูดภาษาไทยและการสะกดคำ (Colloquial & Typos):
- "ตอนเทียง", "ตอนเที่ยง", "เที่ยง", "เทียง", "พักเที่ยง" -> เวลาออก 12:00 น. (ต้องถามเวลากลับด้วย!)
- "เที่ยงครึ่ง", "เทียงครึ่ง" -> เวลาออก 12:30 น. (ต้องถามเวลากลับด้วย!)
- "ตอนบ่าย", "บ่ายนี้", "บ่ายโมง" -> เวลาออก 13:00 น. (ต้องถามเวลากลับด้วย!)
- "บ่ายสอง" -> 14:00 น., "บ่ายสาม" -> 15:00 น.
- "วันนี้", "วันนี" -> กำหนด leave_date เป็นวันที่ปัจจุบัน (YYYY-MM-DD)
- "พรุ่งนี้", "พรุงนี้", "พรุ่งนี" -> กำหนด leave_date เป็นวันพรุ่งนี้

กติกาการตอบ JSON:
{
  "intent": "greeting" | "question" | "leave_request",
  "replyMessage": "ข้อความตอบกลับภาษาไทยอย่างสุภาพ เป็นธรรมชาติ ตรงประเด็น (ถ้าเป็นคำถามทั่วไปให้ตอบคำถามนั้นตรงๆ ห้ามยัดเยียดชวนขอออกนอกวิทยาลัย)",
  "slots": {
    "leave_date": string or null,
    "leave_date_text": string or null,
    "destination_name": string or null,
    "destination_lat": number or null,
    "destination_lng": number or null,
    "category": "medical" | "personal" | "department" | "parent_pickup" | null,
    "reason": string or null,
    "allowed_start_time": string or null,
    "allowed_end_time": string or null,
    "attachment_path": string or null
  },
  "missing_slots": ["date" | "destination" | "reason" | "start_time" | "return_time" | "attachment"],
  "ask_attachment_now": boolean,
  "is_complete": boolean
}
`;

interface ParsedTimeResult {
  start?: string | null;
  end?: string | null;
  desc?: string;
  noReturn?: boolean;
}

// Helper: Parse Thai Time (Never guess return time if only departure time is given!)
function parseThaiTime(text: string, currentStart?: string | null): ParsedTimeResult | null {
  const t = text.replace(/\s+/g, ' ');

  // 0. Explicit No-Return Detection
  if (/(ไม่กลับ|ไม่ต้องกลับ|ไม่เข้าแล้ว|ไม่เข้ามาแล้ว|กลับบ้านเลย|ออกยาว|ไม่กลับโว้ย|ไม่กลับครับ|ไม่กลับค่ะ|ไม่กลับจ้า|ไม่ย้อนกลับ|ไม่เข้าวิทยาลัย)/i.test(t)) {
    return {
      end: 'ไม่กลับ',
      desc: 'ไม่เดินทางกลับเข้าวิทยาลัย (ออกยาว)',
      noReturn: true,
    };
  }

  // 1. Full Range: "12:30 - 15:30" or "12.30 - 15.30" or "12:30 ถึง 15:30"
  const rangeMatch = t.match(/(\d{1,2}[:.]\d{2})\s*(?:-|ถึง)\s*(\d{1,2}[:.]\d{2})/);
  if (rangeMatch) {
    return {
      start: rangeMatch[1].replace('.', ':').padStart(5, '0'),
      end: rangeMatch[2].replace('.', ':').padStart(5, '0'),
      desc: `${rangeMatch[1]} - ${rangeMatch[2]} น.`,
    };
  }

  // 2. Full Range with words: "เที่ยง...ถึง...บ่ายสอง/บ่ายสาม"
  const wordRangeMatch = t.match(/(เที่ยง|เทียง|บ่ายโมง|บ่าย\s*1|\d{1,2}[:.]\d{2})\s*(?:ถึง|-|จนถึง)\s*(บ่ายโมง|บ่ายสอง|บ่ายสาม|บ่ายสี่|สี่โมงเย็น|\d{1,2}[:.]\d{2})/);
  if (wordRangeMatch) {
    const sStr = wordRangeMatch[1];
    const eStr = wordRangeMatch[2];
    let s = '12:00';
    if (/บ่ายโมง|บ่าย\s*1/.test(sStr)) s = '13:00';
    else if (/\d{1,2}[:.]\d{2}/.test(sStr)) s = sStr.replace('.', ':').padStart(5, '0');

    let e = '15:30';
    if (/บ่ายสอง/.test(eStr)) e = '14:00';
    else if (/บ่ายสาม/.test(eStr)) e = '15:00';
    else if (/บ่ายสี่|สี่โมง/.test(eStr)) e = '16:00';
    else if (/\d{1,2}[:.]\d{2}/.test(eStr)) e = eStr.replace('.', ':').padStart(5, '0');

    return { start: s, end: e, desc: `${s} - ${e} น.` };
  }

  // 3. Return Time specified explicitly: e.g. "กลับ 15:30", "กลับบ่ายสาม", "กลับตอนบ่ายสอง", "ถึง 15:00"
  const returnMatch = t.match(/(?:กลับ|ถึงวิทยาลัย|เข้าวิลัย|เข้าวิทยาลัย|กลับมา)(?:\s*(?:ประมาณ|ตอน|เวลา))?\s*(\d{1,2}[:.]\d{2}|บ่ายโมง|บ่ายสอง|บ่ายสาม|บ่ายสี่|สี่โมงเย็น|เที่ยงครึ่ง|เทียงครึ่ง|เที่ยง|เทียง)/);
  if (returnMatch) {
    const r = returnMatch[1];
    let end = '15:30';
    if (/บ่ายสอง/.test(r)) end = '14:00';
    else if (/บ่ายสาม/.test(r)) end = '15:00';
    else if (/บ่ายสี่|สี่โมง/.test(r)) end = '16:00';
    else if (/บ่ายโมง/.test(r)) end = '13:00';
    else if (/ครึ่ง/.test(r)) end = '12:30';
    else if (/เที่ยง|เทียง/.test(r)) end = '12:00';
    else if (/\d{1,2}[:.]\d{2}/.test(r)) end = r.replace('.', ':').padStart(5, '0');

    return { end, desc: `กลับเวลา ${end} น.` };
  }

  // 4. If currentStart already exists, and user answers with a time: "บ่ายสาม", "15:00", "บ่ายสอง"
  if (currentStart) {
    if (/\d{1,2}[:.]\d{2}/.test(t)) {
      const m = t.match(/(\d{1,2}[:.]\d{2})/);
      if (m) {
        const end = m[1].replace('.', ':').padStart(5, '0');
        return { end, desc: `กลับเวลา ${end} น.` };
      }
    }
    if (/บ่ายสาม/.test(t)) return { end: '15:00', desc: 'กลับบ่ายสาม (15:00 น.)' };
    if (/บ่ายสอง/.test(t)) return { end: '14:00', desc: 'กลับบ่ายสอง (14:00 น.)' };
    if (/บ่ายสี่|สี่โมง/.test(t)) return { end: '16:00', desc: 'กลับสี่โมงเย็น (16:00 น.)' };
    if (/บ่ายโมง/.test(t)) return { end: '13:00', desc: 'กลับบ่ายโมง (13:00 น.)' };
    if (/เที่ยงครึ่ง|เทียงครึ่ง/.test(t)) return { end: '12:30', desc: 'กลับเที่ยงครึ่ง (12:30 น.)' };
  }

  // 5. Departure Time ONLY (DO NOT INVENT RETURN TIME!)
  if (/(ตอนเทียง|ตอนเที่ยง|เที่ยงนี้|เทียงนี้|พักเที่ยง|พักเทียง|เวลาเที่ยง|เวลาเทียง|เทียง|เที่ยง)/.test(t)) {
    if (/ครึ่ง/.test(t)) return { start: '12:30', end: null, desc: 'ออกเวลาเที่ยงครึ่ง (12:30 น.)' };
    return { start: '12:00', end: null, desc: 'ออกเวลาตอนเที่ยง (12:00 น.)' };
  }

  if (/(ตอนบ่าย|บ่ายนี้|ช่วงบ่าย|บ่ายโมง|^บ่าย$)/.test(t)) {
    return { start: '13:00', end: null, desc: 'ออกเวลาช่วงบ่าย (13:00 น.)' };
  }

  if (/บ่ายสอง/.test(t)) {
    return { start: '14:00', end: null, desc: 'ออกเวลาบ่ายสอง (14:00 น.)' };
  }

  if (/(ตอนเช้า|เช้านี้|ช่วงเช้า|^เช้า$|เวลาเช้า)/.test(t)) {
    return { start: '08:30', end: null, desc: 'ออกเวลาช่วงเช้า (08:30 น.)' };
  }

  const singleNumMatch = t.match(/(?:ออก|เวลา|ตอน)?\s*(\d{1,2}[:.]\d{2})/);
  if (singleNumMatch) {
    const start = singleNumMatch[1].replace('.', ':').padStart(5, '0');
    return { start, end: null, desc: `ออกเวลา ${start} น.` };
  }

  return null;
}

// Helper: Parse Thai Dates (วันนี้ / พรุ่งนี้ / มะรืนนี้)
function parseThaiDate(text: string, baseDate = new Date()): { dateStr: string; text: string } | null {
  const t = text.toLowerCase();
  const y = baseDate.getFullYear();
  const m = String(baseDate.getMonth() + 1).padStart(2, '0');
  const d = String(baseDate.getDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;

  if (/(วันนี|วันนี้|วันนี่|วันนั้)/.test(t)) {
    return { dateStr: todayStr, text: 'วันนี้' };
  }
  if (/(พรุ่งนี|พรุงนี้|พรุ่งนี้|วันพรุ่ง)/.test(t)) {
    const tm = new Date(baseDate.getTime() + 86400000);
    const tmStr = `${tm.getFullYear()}-${String(tm.getMonth() + 1).padStart(2, '0')}-${String(tm.getDate()).padStart(2, '0')}`;
    return { dateStr: tmStr, text: 'พรุ่งนี้' };
  }
  if (/มะรืน/.test(t)) {
    const day2 = new Date(baseDate.getTime() + 86400000 * 2);
    const day2Str = `${day2.getFullYear()}-${String(day2.getMonth() + 1).padStart(2, '0')}-${String(day2.getDate()).padStart(2, '0')}`;
    return { dateStr: day2Str, text: 'มะรืนนี้' };
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      message = '',
      currentSlots = {} as ChatSlots,
      attachment_url = null,
      skip_attachment = false,
      student_id = 'user-stu-akkaracha',
      history = [],
      apiKey,
    } = body;

    const formatApproverName = (name?: string | null, def = 'คุณครู'): string => {
      if (!name) return def;
      let clean = name.replace(/\s*\(.*?\)\s*/g, '').trim();
      clean = clean.replace(/\s*วก\.องครักษ์\s*/g, '').trim();
      clean = clean.replace(/^(ครู|นาย|นางสาว|นาง)\s*/, '');
      if (!clean.startsWith('คุณ')) {
        clean = `คุณ${clean}`;
      }
      return clean;
    };

    // Query active leave request for this student to answer status queries
    const activeReq = await queryOne<LeaveRequest>(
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
      WHERE lr.student_id = ? 
      ORDER BY lr.created_at DESC LIMIT 1`,
      [student_id]
    );

    // Query student user info & real class group schedule from DB
    const studentUser = await queryOne<any>(
      `SELECT * FROM users WHERE id = ?`,
      [student_id]
    );
    const studentGroupInfo = await getStudentGroupInfo(student_id);
    const studentCourses = await getCoursesForClassGroup(studentGroupInfo.class_group_id);
    const dynamicScheduleText = formatScheduleBulletList(studentGroupInfo.group_code, studentCourses);
    let studentDisplayName = 'คุณ';
    if (studentUser?.full_name) {
      const sName = String(studentUser.full_name).trim().replace(/^(นาย|นางสาว|นาง|ครู|อาจารย์)\s*/, '');
      studentDisplayName = `คุณ${sName.split(' ')[0]}`;
    }

    let activeReqSummary = 'ไม่มีคำร้องที่เปิดใช้งานในขณะนี้';
    if (activeReq) {
      const s1 = formatApproverName(activeReq.step1_approver_name, 'คุณอรรถเมธ ตะโกนา');
      const s2 = formatApproverName(activeReq.step2_advisor_id ? activeReq.step2_approver_name : null, 'คุณธนพิสิษฐ์ ทาพา');
      const s3 = formatApproverName(activeReq.step3_dept_head_id ? activeReq.step3_approver_name : null, 'คุณพัฒนา กลมพันธ์');
      const s4 = formatApproverName(activeReq.step4_discipline_id ? activeReq.step4_approver_name : null, 'คุณเจ้าหน้าที่งานปกครอง');
      const s5 = formatApproverName(activeReq.step5_deputy_id ? activeReq.step5_approver_name : null, 'คุณชัยยศ มีสวัสดิ์');

      const stepApproverList = [s1, s2, s3, s4, s5];
      const curApprover = stepApproverList[activeReq.current_step - 1] || 'คุณครู';

      const stepNames: Record<number, string> = {
        1: 'ครูผู้สอนประจำวิชา',
        2: 'ครูที่ปรึกษา',
        3: 'หัวหน้าแผนกวิชา',
        4: 'เจ้าหน้าที่งานปกครอง',
        5: 'รองผู้อำนวยการ',
      };
      const statusDesc = activeReq.overall_status === 'approved'
        ? 'อนุมัติครบทั้ง 5 ขั้นตอนแล้ว ✓ (พร้อมสแกนใบหน้าเปิดไม้กั้นประตู 1 ได้อัตโนมัติ)'
        : activeReq.overall_status === 'rejected'
        ? 'คำร้องไม่อนุมัติ (ถูกปฏิเสธ)'
        : activeReq.overall_status === 'cancelled'
        ? 'ยกเลิกคำร้องแล้ว (โดยนักศึกษา)'
        : activeReq.overall_status === 'completed_exit'
        ? 'สแกนใบหน้าออกประตู 1 แล้ว ขณะนี้อยู่ระหว่างเดินทางนอกสถานศึกษา'
        : activeReq.overall_status === 'returned'
        ? 'เดินทางกลับเข้าวิทยาลัยและปิดรอบคำร้องเรียบร้อยแล้ว'
        : `อยู่ในขั้นที่ ${activeReq.current_step}/5: กำลังรอ ${curApprover} (${stepNames[activeReq.current_step] || 'เจ้าหน้าที่'}) พิจารณา`;

      const getStepLine = (st: number, title: string, name: string) => {
        if (st === 1 && !activeReq.step1_teacher_id && activeReq.step1_status === 'approved') {
          return `1. ⏭️ ${title} — ข้ามอัตโนมัติ (ไม่มีคาบเรียนที่มีครูผู้สอน)`;
        }
        if (activeReq.overall_status === 'approved' || st < activeReq.current_step) {
          return `${st}. ✓ ${title} (${name}) — อนุมัติแล้ว`;
        }
        if (activeReq.overall_status === 'pending' && st === activeReq.current_step) {
          return `${st}. ⏳ ${title} (${name}) — กำลังรอการพิจารณา`;
        }
        if (activeReq.overall_status === 'rejected' && st === activeReq.current_step) {
          return `${st}. ✕ ${title} (${name}) — ไม่อนุมัติ`;
        }
        return `${st}. ⚪ ${title} (${name}) — รอคิว`;
      };

      const isReturn = activeReq.is_return_required !== 0 && activeReq.allowed_end_time !== 'ไม่กลับ';
      const returnDesc = isReturn ? `ต้องกลับเข้าวิทยาลัยภายใน ${activeReq.allowed_end_time} น.` : 'กลับบ้านเลย (ไม่กลับเข้าวิทยาลัย)';

      activeReqSummary = `คำร้องล่าสุด #${activeReq.request_code}:
• ผู้ขออนุญาต: ${activeReq.student_name || 'นักศึกษา'} (ชั้น ${activeReq.group_code || 'ปวส.2/1'})
• วัตถุประสงค์/เหตุผล: ${activeReq.reason}
• จุดหมายปลายทาง: ${activeReq.destination_name}
• กำหนดเวลา: ออก ${activeReq.allowed_start_time} น. • ${returnDesc}
• คาบเรียนที่ขอออก: '${activeReq.course_name || 'วิชาเรียนปกติ'}'
• สถานะปัจจุบัน: ${statusDesc}
• ผู้พิจารณาปัจจุบัน: ${curApprover}
• ความคืบหน้าสายพาน 5 ขั้นตอน:
${getStepLine(1, 'ครูผู้สอนประจำวิชา', s1)}
${getStepLine(2, 'ครูที่ปรึกษา', s2)}
${getStepLine(3, 'หัวหน้าแผนกวิชา', s3)}
${getStepLine(4, 'เจ้าหน้าที่งานปกครอง', s4)}
${getStepLine(5, 'รองผู้อำนวยการ', s5)}`;
    }

    const text = message.trim();
    let createdRequest: LeaveRequest | null = null;
    const isStatusQuery = /(สถานะคำร้อง|คำร้องถึงไหน|คำร้องอนุมัติยัง|อนุมัติยัง|คำร้องของฉัน|เช็คสถานะ|ผลการขอออก|ใบคำร้องถึงไหน|ถึงขั้นตอนไหน|ถึงไหนแล้ว|ขั้นตอนไหนแล้ว|อยู่ขั้นไหน|สถานะล่าสุด|ติดตามคำร้อง|สรุปรายละเอียดคำร้อง|สรุปคำร้อง|สรุปรายละเอียด|สรุปให้หน่อย)/i.test(text);

    if (isStatusQuery && activeReq) {
      createdRequest = activeReq;
    }

    if (!text && !attachment_url && !skip_attachment) {
      return NextResponse.json({ success: false, error: 'กรุณากรอกข้อความหรือแนบไฟล์' }, { status: 400 });
    }

    const activeApiKey = apiKey?.trim() || process.env.GEMINI_API_KEY;

    // Accurate current Thai time & date
    const now = new Date();
    const thaiFormatter = new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const currentThaiDateTimeFull = thaiFormatter.format(now);
    const currentTimeOnly = now.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });

    // Bangkok ISO date string YYYY-MM-DD
    const bangkokDateStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const todayDefault = bangkokDateStr;

    // Working slots merged with current slots
    const slots: ChatSlots = {
      leave_date: currentSlots.leave_date || null,
      leave_date_text: currentSlots.leave_date_text || null,
      destination_name: currentSlots.destination_name || null,
      destination_lat: currentSlots.destination_lat || null,
      destination_lng: currentSlots.destination_lng || null,
      category: currentSlots.category || null,
      reason: currentSlots.reason || null,
      allowed_start_time: currentSlots.allowed_start_time || null,
      allowed_end_time: currentSlots.allowed_end_time || null,
      attachment_path: attachment_url || currentSlots.attachment_path || null,
      attachment_prompted: currentSlots.attachment_prompted || false,
    };

    // Sanitize slots: Never allow questions, schedule terms, or time words to be kept as destination_name!
    if (slots.destination_name) {
      const invalidDest = /(ตอนไหน|ได้บ้าง|เวลาไหน|กี่โมง|ตาราง|อะไร|ยังไง|อย่างไร|ไหม|มั้ย|\?|เช้า|บ่าย|เที่ยง|ออกตอน|ขอออกและกลับ|มีเวลาอะไร)/i;
      if (invalidDest.test(slots.destination_name)) {
        slots.destination_name = null;
        slots.category = null;
        slots.reason = null;
        slots.destination_lat = null;
        slots.destination_lng = null;
      }
    }

    // No AI Vision rejection: pass uploaded attachments directly to the teacher for human review
    const imagePart: { inlineData: { mimeType: string; data: string } } | null = null;

    let aiResult: {
      intent: 'greeting' | 'question' | 'leave_request';
      replyMessage: string;
      slots: ChatSlots;
      missing_slots: string[];
      ask_attachment_now: boolean;
      is_complete: boolean;
    } | null = null;

    let usedModel: string | null = null;

    // Fast-path: If all main slots are already filled and student attaches image, skips attachment, or confirms submit,
    // submit immediately without letting Gemini overwrite chosen start/end times!
    const isDirectConfirm = Boolean(
      skip_attachment ||
      attachment_url ||
      /^(ยืนยัน|ส่งคำร้อง|ยืนยันยื่นคำร้อง|ตกลงส่ง)/i.test(text)
    );
    if (
      isDirectConfirm &&
      slots.destination_name &&
      slots.allowed_start_time &&
      slots.allowed_end_time
    ) {
      if (attachment_url) slots.attachment_path = attachment_url;
      aiResult = {
        intent: 'leave_request',
        replyMessage: attachment_url
          ? 'รับรูปหลักฐานเรียบร้อยครับ กำลังส่งคำร้องพร้อมรูปแนบให้อาจารย์ตรวจสอบโดยตรงครับ'
          : 'รับทราบครับ กำลังสร้างใบคำร้องและส่งให้อาจารย์พิจารณาครับ',
        slots,
        missing_slots: [],
        ask_attachment_now: false,
        is_complete: true,
      };
    }

    // 1. Try Google Gemini API if key is available and not already handled by fast-path
    if (!aiResult && activeApiKey) {
      const candidateModels = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
      const ai = new GoogleGenAI({ apiKey: activeApiKey });

      const promptPayload = `
ข้อมูลวันและเวลาจริงในประเทศไทย ณ ขณะนี้ (ใช้ข้อมูลจริงนี้ตอบผู้ใช้เสมอ):
- วันและเวลาปัจจุบันจริง: ${currentThaiDateTimeFull} น. (เวลา ${currentTimeOnly} น.)
- วันที่ปัจจุบัน (ISO YYYY-MM-DD): ${todayDefault}

ข้อมูลระบบ Smart Gate Pass AI & วิทยาลัย:
- วิทยาลัย: วิทยาลัยการอาชีพองครักษ์ (OICEC) สังกัด สอศ.
- สาขางาน: เทคโนโลยีธุรกิจดิจิทัล (กลุ่มเรียนของนักศึกษาคนนี้: ${studentGroupInfo.group_code || 'ไม่ระบุกลุ่มเรียน'})
- ข้อมูลนักศึกษาที่กำลังสนทนาด้วย: ${studentDisplayName} (${studentUser?.full_name || 'นักศึกษา'}) -> ให้เรียกชื่อนักศึกษาว่า "${studentDisplayName}" เสมออย่างสุภาพและเป็นมิตร เช่น "สวัสดีครับ${studentDisplayName}", "รับทราบครับ${studentDisplayName}"
- สายพานการพิจารณา 5 ขั้นตอน: 1.ครูผู้สอนประจำวิชา -> 2.ครูที่ปรึกษา -> 3.หัวหน้าแผนก ทธด. -> 4.งานปกครอง -> 5.รองผู้อำนวยการ
- ฟังก์ชันหลัก: แชท AI ขออนุญาต (/chat), ซุ้มประตูไม้กั้นสแกนใบหน้า AI Gate (/gate), เช็คอินพิกัด GPS ถึงจุดหมาย (/chat และ /trip), โหมดติดตามการเดินทางสด (Live Trip Mode), การแจ้งเตือน Web Push แม้ปิดหน้าจอ

ข้อมูลคำร้องล่าสุดของนักศึกษาในระบบ (ใช้ตอบทันทีเมื่อนักศึกษาถามสถานะคำร้อง):
${activeReqSummary}

ประวัติบทสนทนาย้อนหลังล่าสุด (เพื่อความเข้าใจต่อเนื่อง):
${history && history.length > 0 ? history.map((h: any) => `${h.role === 'user' ? 'นักศึกษา' : 'น้องเกต AI'}: ${h.text}`).join('\n') : 'ไม่มี'}

ตารางเวลาวิทยาลัย และตารางเรียนจริงของนักศึกษาคนนี้ (ดึงจากฐานข้อมูลตามกลุ่มเรียน):
- คาบเช้า: 08:00 - 12:00 น.
- พักกลางวัน: 12:00 - 13:00 น. (ช่วงเวลายื่นขอออกยอดนิยม เช่น ทานข้าว/ธุระส่วนตัว และกลับก่อน 13:00 น.)
- คาบบ่าย: 13:00 - 17:00 น.
- เลิกเรียน: 17:00 น. (หลัง 17:00 น. กลับบ้านได้ตามปกติ ไม่ต้องขอใบอนุญาต)
- ${dynamicScheduleText}
- เวลาที่ขอออกได้: ช่วงพักเที่ยง 12:00 - 13:00 น., ช่วงเวลาว่างที่ไม่มีคาบเรียน หรือมีธุระจำเป็น/พบแพทย์ (เช่น ออก 12:00 กลับ 14:00 หรือไม่กลับบ้านเลย), และหลัง 17:00 น.

ข้อความล่าสุดจากนักศึกษา: "${text}"
รูปภาพแนบที่ส่งมา: ${attachment_url ? `มีรูปภาพแนบมา (${attachment_url}) — ให้ยอมรับและบันทึก slots.attachment_path = "${attachment_url}" ทันทีเพื่อส่งให้อาจารย์ตรวจสอบเอง ห้ามปฏิเสธภาพ` : 'ไม่มี'}
ผู้ใช้กดข้ามเอกสาร (skip): ${skip_attachment ? 'ใช่ (ไม่ต้องการแนบเอกสาร)' : 'ไม่ใช่'}
Slots ที่บันทึกไว้ก่อนหน้า: ${JSON.stringify(slots)}

แนวทางการตอบและการรับหลักฐาน:
1. หากมีรูปภาพแนบมา:
   - ห้ามปฏิเสธหรือตัดสินรูปภาพเอง ให้ยอมรับรูปภาพแนบและบันทึก slots.attachment_path = "${attachment_url || ''}" ทันที เพื่อส่งต่อให้อาจารย์เป็นผู้ตรวจสอบเองในแชทอาจารย์
2. หากนักศึกษาถามคำถามทั่วไป (เช่น วันนี้วันอะไร, กี่โมงแล้ว, เวลาเท่าไหร่, ระบบคืออะไร, อนุมัติกี่ขั้นตอน, ไม้กั้นทำงานยังไง, ข้อมูลวิทยาลัย):
   - ให้ตอบคำถามนั้นตรงๆ ให้ชัดเจน สุภาพ และจบในตัวเองอย่างเป็นธรรมชาติ
   - *** กฎสำคัญมาก: ห้ามชวนทำเรื่องขอออกวิทยาลัยเด็ดขาด! ห้ามพิมพ์ประโยคห้อยท้าย เช่น "ต้องการขออนุญาตออกนอกสถานศึกษาใช่ไหมครับ" หรือ "หากต้องการทำเรื่องขออนุญาต..." ***
   - กำหนด intent = "question", missing_slots = [], is_complete = false
3. หากนักศึกษาต้องการขออนุญาตออกนอกวิทยาลัย (เช่น มีคำว่า ขอไป, ขอออก, จะออก, ไปหาหมอ, ขอกลับบ้าน, ออกตอนเที่ยง):
   - กำหนด intent = "leave_request" และรวบรวมข้อมูลตามกฎ Slot-Filling
   - ถ้านักศึกษาบอกแค่เวลาออก แต่ยังไม่บอกเวลากลับ: ห้ามคิดเวลากลับเองเด็ดขาด ให้ถามเวลากลับ
   - ถ้าระบุว่า "ไม่กลับ", "ไม่กลับแล้ว", "กลับบ้านเลย", "ออกยาว": ให้ allowed_end_time = "ไม่กลับ" และ is_return_required = 0 ทันที ตัด return_time ออกจาก missing_slots
4. หากนักศึกษาถามเกี่ยวกับเวลาออก-กลับ หรือตารางเวลา (เช่น "ออกตอนไหนได้บ้าง", "ขอออกและกลับได้เวลาไหน", "มีเวลาไหนบ้าง", "เช้าออกได้ไหม", "เช้า", "ตารางเวลา"):
   - *** ห้ามนำคำเหล่านี้ไปใส่เป็น destination_name เด็ดขาด! ***
   - หากถามกว้างๆ ให้ตอบแจกแจงช่วงเวลาทั้งหมดของวิทยาลัยให้ครบทั้ง 4 ช่วงเวลาในคำตอบเดียว
   - หากถามเจาะจงหรือพิมพ์ว่า "เช้า" / "ตอนเช้า": ให้ตอบทันทีว่าช่วงเช้า (08:00 - 12:00 น.) เป็นเวลาเรียนตามตาราง ปกติไม่อนุญาตให้ออก เว้นแต่มีเหตุจำเป็นเร่งด่วน เช่น นัดพบแพทย์ หรือผู้ปกครองมารับ
   - กำหนด intent = "question", missing_slots = [], is_complete = false
5. หากนักศึกษาเลือกหรือพิมพ์ 5 หัวข้อปุ่มลัด:
   - "ขอออก": ห้ามใช้คำว่า "เช่น" ให้ถามปลายทางและช่วงเวลาออก โดยระบุทั้ง 3 ช่วงเวลาของวิทยาลัย (ช่วงเช้า 08:00 - 12:00 น., พักเที่ยง 12:00 - 13:00 น., หรือช่วงบ่าย 13:00 - 17:00 น.)
   - "ขอไปพบแพทย์ตามนัด": ห้ามเดาชื่อโรงพยาบาลเองเด็ดขาด! ให้ถามชื่อสถานพยาบาล หรือบอกให้ถ่ายรูปส่งใบนัดแพทย์มาให้ AI อ่าน
   - "ผู้ปกครองมารับกลับบ้านก่อนเวลา": ห้ามคิดแทนว่าไม่กลับเด็ดขาด! ต้องถามนักเรียนเสมอว่ากลับหรือไม่กลับ และถามเวลาออก พร้อมขอรูปแชทผู้ปกครอง
   - "เช็คสถานะคำร้องล่าสุดของฉัน" หรือถามสถานะคำร้อง / ถึงขั้นตอนไหน / สรุปรายละเอียดคำร้อง: ให้นำข้อมูลคำร้องล่าสุด (#GP-...) มารายงานสรุปรายละเอียดให้ครบถ้วน ทั้งรหัสคำร้อง, จุดหมาย, เหตุผล, เวลาออก-กลับ, สถานะปัจจุบัน และแสดงสายพาน 5 ขั้นตอน (ครูผู้สอน, ครูที่ปรึกษา, หัวหน้าแผนก, งานปกครอง, รอง ผอ.) พร้อมบอกชื่อครูผู้พิจารณาในขั้นปัจจุบันให้ชัดเจน
   - "วิธีสแกนใบหน้าเปิดไม้กั้นประตู": อธิบายขั้นตอนการสแกนใบหน้า 68 จุด (เวกเตอร์ 128 มิติ) ที่ซุ้มประตู 1 อย่างถูกต้อง
`;

      for (const modelName of candidateModels) {
        try {
          const timeoutMs = imagePart ? 16000 : 8000;
          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error(`AI_TIMEOUT_${timeoutMs}MS`)), timeoutMs)
          );

          const contentParts: any[] = [{ text: promptPayload }];
          if (imagePart) {
            contentParts.push(imagePart);
          }

          const apiPromise = ai.models.generateContent({
            model: modelName,
            contents: contentParts,
            config: {
              systemInstruction: SYSTEM_INSTRUCTION,
              responseMimeType: 'application/json',
              temperature: 0.1,
            },
          });

          const response: any = await Promise.race([apiPromise, timeoutPromise]);

          let rawText = (response.text || '').trim();
          if (rawText.startsWith('```')) {
            rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
          }

          aiResult = JSON.parse(rawText);
          usedModel = modelName;

          // Double check destination_name cleanliness from AI response
          if (aiResult?.slots?.destination_name) {
            const invalidDest = /(ตอนไหน|ได้บ้าง|เวลาไหน|กี่โมง|ตาราง|อะไร|ยังไง|อย่างไร|ไหม|มั้ย|\?|เช้า|บ่าย|เที่ยง|ออกตอน|ขอออกและกลับ|มีเวลาอะไร)/i;
            if (invalidDest.test(aiResult.slots.destination_name)) {
              aiResult.slots.destination_name = null;
              aiResult.slots.category = null;
              aiResult.slots.reason = null;
              aiResult.intent = 'question';
            }
          }

          // Safety guard: if student explicitly states not returning, enforce it immediately
          const isUserNoReturn = /(ไม่กลับ|ไม่ต้องกลับ|ไม่เข้าแล้ว|ไม่เข้ามาแล้ว|กลับบ้านเลย|ออกยาว|ไม่กลับโว้ย|ไม่กลับครับ|ไม่กลับค่ะ|ไม่กลับจ้า|ไม่ย้อนกลับ|ไม่เข้าวิทยาลัย)/i.test(text);
          if (isUserNoReturn && aiResult) {
            aiResult.slots = aiResult.slots || {};
            aiResult.slots.is_return_required = 0;
            aiResult.slots.allowed_end_time = 'ไม่กลับ';
            if (aiResult.missing_slots) {
              aiResult.missing_slots = aiResult.missing_slots.filter((s: string) => s !== 'return_time');
            }
            if (aiResult.replyMessage && (aiResult.replyMessage.includes('คาดว่าจะเดินทางกลับ') || aiResult.replyMessage.includes('กี่โมง'))) {
              aiResult.replyMessage = `รับทราบครับว่าไม่เดินทางกลับเข้าวิทยาลัยในวันดังกล่าวครับ${aiResult.slots.attachment_path ? '' : '\n\nมีเอกสารหลักฐาน (เช่น ใบนัดแพทย์) แนบด้วยไหมครับ? (ถ้าไม่มีสามารถกดปุ่ม "ไม่มีเอกสารแนบ" ด้านล่างได้เลยครับ)'}`;
            }
          }
          break;
        } catch (geminiError: any) {
          console.warn(`Gemini error with model ${modelName}:`, geminiError.message);
        }
      }
    }

    // 2. Built-in Deterministic Parser (Strict: Never guess return time!)
    if (!aiResult) {
      const isQuickLeave = /^(ขอออก|ออกไปข้างนอก|จะออก|ขออนุญาตออก)$/i.test(text);
      const isQuickDoctor = /^(ขอไปพบแพทย์ตามนัด|ไปพบแพทย์ตามนัด|ขอไปหาหมอตามนัด|ไปพบแพทย์|หาหมอตามนัด)$/i.test(text);
      const isQuickParent = /^(ผู้ปกครองมารับกลับบ้านก่อนเวลา|ผู้ปกครองมารับ|แม่มารับ|พ่อมารับ|ผู้ปกครองมารับกลับบ้าน)$/i.test(text);
      const isQuickGate = /(วิธีสแกนใบหน้า|เปิดไม้กั้น|สแกนหน้าเปิดไม้กั้น|สแกนหน้ายังไง|ไม้กั้นเปิดยังไง)/i.test(text);
      const isStatusQuery = /(สถานะคำร้อง|คำร้องถึงไหน|คำร้องอนุมัติยัง|อนุมัติยัง|คำร้องของฉัน|เช็คสถานะ|ผลการขอออก|ใบคำร้องถึงไหน|ถึงขั้นตอนไหน|ถึงไหนแล้ว|ขั้นตอนไหนแล้ว|อยู่ขั้นไหน|สถานะล่าสุด|ติดตามคำร้อง|สรุปรายละเอียดคำร้อง|สรุปคำร้อง)/i.test(text);
      const isMorningQuery = /^(เช้า|ตอนเช้า|ช่วงเช้า)$/i.test(text) || /(เช้าออกได้|ออกตอนเช้า|ออกช่วงเช้า|ไปตอนเช้า|ตอนเช้าออก|ช่วงเช้าออก)/i.test(text);
      const isScheduleQuery = /(ออกตอนไหน|ออกได้ตอนไหน|ขอออกได้ตอนไหน|ออกได้เวลาไหน|ขอออกและกลับได้เวลาไหน|เวลาไหนบ้าง|เวลาอะไรบ้าง|มีเวลาอะไรบ้าง|มีเวลาไหน|ออกกี่โมงได้|ออกช่วงไหน|ตาราง|ตารางเรียน|ตารางเวลา|คาบเรียน|8:00|08:00|แปดโมง|กี่โมงถึงกี่โมง|ออกได้ช่วงไหน|กลับได้ช่วงไหน|มีช่วงเวลาไหน|ช่วงเวลาออก)/i.test(text);
      const isTimeQuery = /(กี่โมง|เวลาอะไร|เวลาเท่าไหร่|เวลากี่โมง|ตอนนี้กี่โมง|เวลานี้|กี่โมงละ|กี่โมงแล้ว|time)/i.test(text);
      const isDateQuery = /(วันอะไร|วันที่เท่าไหร่|วันนี้วันอะไร|วันที่ไร|วันนี้วันที่|date)/i.test(text);
      const isSystemQuestion = /(ขั้นตอน|ระเบียบ|กี่ขั้น|ใครอนุมัติ|ทำยังไง|มีขั้นตอน|สอบถาม|คืออะไร|เงื่อนไข|ระบบคือ|ระบบทำอะไร|gps|เช็คอิน)/i.test(text);
      const isGreeting = /^(สวัสดี|หวัดดี|hi|hello|ดีครับ|ดีค่ะ)/i.test(text) && !/(ไป|ขอออก|หาหมอ|ป่วย|ธุระ|เทียง|เที่ยง|บ่าย)/.test(text);
      const isNoAttachment = /^(ไม่มี|ไม่มีครับ|ไม่มีค่ะ|ไม่มีเอกสาร|ไม่แนบ|ข้าม)/i.test(text) || skip_attachment;

      if (isQuickLeave) {
        slots.destination_name = null;
        slots.category = null;
        slots.reason = null;
        aiResult = {
          intent: 'leave_request',
          replyMessage: 'รับทราบครับ ต้องการขอออกไปที่ไหน และออกช่วงเวลาใดครับ? (ช่วงเช้า 08:00 - 12:00 น., พักเที่ยง 12:00 - 13:00 น., หรือช่วงบ่าย 13:00 - 17:00 น.)',
          slots,
          missing_slots: ['destination', 'start_time'],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isQuickDoctor) {
        slots.category = 'medical';
        slots.reason = 'ไปพบแพทย์ตามนัด';
        slots.destination_name = null; // Do NOT guess hospital!
        aiResult = {
          intent: 'leave_request',
          replyMessage: 'รับทราบครับว่ามีนัดพบแพทย์ ไม่ทราบว่าไปที่โรงพยาบาลหรือคลินิกใด และนัดไว้กี่โมงครับ? (หรือสามารถกดปุ่ม 📎 แนบรูปถ่ายใบนัดแพทย์ส่งเข้ามาเพื่อให้น้องเกต AI ช่วยอ่านข้อมูลให้ได้เลยครับ)',
          slots,
          missing_slots: ['destination', 'start_time'],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isQuickParent) {
        slots.category = 'parent_pickup';
        slots.destination_name = 'เดินทางกลับที่พักพร้อมผู้ปกครอง';
        slots.reason = 'ผู้ปกครองเดินทางมารับกลับบ้านก่อนเวลา';
        slots.is_return_required = 1; // Do NOT assume no return! Ask student!
        aiResult = {
          intent: 'leave_request',
          replyMessage: 'รับทราบครับ ผู้ปกครองจะเดินทางมารับช่วงเวลาใดครับ? และคาดว่าจะเดินทางกลับเข้าวิทยาลัยหรือไม่ครับ? (หากกลับกรุณาระบุเวลากลับ หรือหากไม่กลับสามารถแจ้งว่า "ไม่กลับ" ได้เลยครับ พร้อมแนบรูปถ่ายแชทที่ผู้ปกครองแจ้งอนุญาต)',
          slots,
          missing_slots: ['start_time', 'return_time', 'attachment'],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isQuickGate) {
        aiResult = {
          intent: 'question',
          replyMessage: 'ขั้นตอนการสแกนใบหน้าเปิดไม้กั้นซุ้มประตู 1 มีดังนี้ครับ:\n\n1. ตรวจสอบในแชทให้แน่ใจว่าคำร้องได้รับการอนุมัติครบทั้ง 5 ขั้นตอนแล้ว\n2. เดินไปที่ซุ้มประตู 1 และยืนตรงหน้ากล้อง AI ในระยะ 0.5 - 1.5 เมตร\n3. กล้องจะตรวจจับ 68 จุดใบหน้าและเปรียบเทียบเวกเตอร์ 128 มิติกับฐานข้อมูลอย่างแม่นยำและปลอดภัย\n4. เมื่อระบบยืนยันตัวตนสำเร็จ ไม้กั้นจะเปิดขึ้นอัตโนมัติพร้อมเสียงสัญญาณแจ้งเตือนครับ\n\n(ระบบใช้ได้ทั้งขาออก และขากลับเข้าวิทยาลัยครับ)',
          slots,
          missing_slots: [],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isStatusQuery) {
        let replyMsg = 'ขณะนี้คุณยังไม่มีคำร้องที่ยื่นในระบบครับ สามารถแจ้งขออนุญาตออกนอกวิทยาลัยกับน้องเกต AI ได้เลยครับ';
        if (activeReq) {
          createdRequest = activeReq;
          const s1Name = formatApproverName(activeReq.step1_approver_name, 'คุณอรรถเมธ ตะโกนา');
          const s2Name = formatApproverName(activeReq.step2_approver_name, 'คุณธนพิสิษฐ์ ทาพา');
          const s3Name = formatApproverName(activeReq.step3_approver_name, 'คุณพัฒนา กลมพันธ์');
          const s4Name = formatApproverName(activeReq.step4_approver_name, 'คุณเจ้าหน้าที่งานปกครอง');
          const s5Name = formatApproverName(activeReq.step5_approver_name, 'คุณชัยยศ มีสวัสดิ์');

          const stepInfoList = [
            { step: 1, title: 'ครูผู้สอนประจำวิชา', name: s1Name },
            { step: 2, title: 'ครูที่ปรึกษา', name: s2Name },
            { step: 3, title: 'หัวหน้าแผนกวิชา', name: s3Name },
            { step: 4, title: 'เจ้าหน้าที่งานปกครอง', name: s4Name },
            { step: 5, title: 'รองผู้อำนวยการ', name: s5Name },
          ];

          const curInfo = stepInfoList[activeReq.current_step - 1] || { title: 'เจ้าหน้าที่', name: 'คุณครู' };

          const getStepLine = (st: number, title: string, name: string) => {
            if (activeReq.overall_status === 'approved' || st < activeReq.current_step) {
              return `${st}. ✓ ${title} (${name}) — อนุมัติแล้ว`;
            }
            if (activeReq.overall_status === 'pending' && st === activeReq.current_step) {
              return `${st}. ⏳ ${title} (${name}) — กำลังรอการพิจารณา`;
            }
            if (activeReq.overall_status === 'rejected' && st === activeReq.current_step) {
              return `${st}. ✕ ${title} (${name}) — ไม่อนุมัติ`;
            }
            return `${st}. ⚪ ${title} (${name}) — รอคิว`;
          };

          const statusDesc = activeReq.overall_status === 'approved'
            ? 'อนุมัติครบทั้ง 5 ขั้นตอนแล้ว ✓ สามารถเดินไปสแกนใบหน้าที่กล้อง AI ประตู 1 เพื่อเปิดไม้กั้นได้เลยครับ'
            : activeReq.overall_status === 'rejected'
            ? 'คำร้องไม่ได้รับการอนุมัติครับ'
            : activeReq.overall_status === 'cancelled'
            ? 'คำร้องนี้ถูกยกเลิกโดยนักศึกษาเรียบร้อยแล้วครับ'
            : activeReq.overall_status === 'completed_exit'
            ? 'สแกนใบหน้าออกประตู 1 เรียบร้อยแล้ว ขณะนี้อยู่ระหว่างเดินทางนอกสถานศึกษาครับ'
            : activeReq.overall_status === 'returned'
            ? 'เดินทางกลับเข้าวิทยาลัยและปิดรอบคำร้องเรียบร้อยแล้วครับ'
            : `กำลังรอการพิจารณาใน [ขั้นที่ ${activeReq.current_step}/5: ${curInfo.title}] กำลังรอ ${curInfo.name} พิจารณาอนุมัติครับ`;

          const isReturn = activeReq.is_return_required !== 0 && activeReq.allowed_end_time !== 'ไม่กลับ';
          const returnDesc = isReturn ? `ต้องกลับเข้าวิทยาลัยภายใน ${activeReq.allowed_end_time} น.` : 'กลับบ้านเลย (ไม่กลับเข้าวิทยาลัย)';

          replyMsg = `📊 สรุปข้อมูลสถานะคำร้องล่าสุด (${activeReq.request_code}):

📋 รายละเอียดคำร้อง:
• ผู้ขออนุญาต: ${activeReq.student_name || 'นายอัครชา เปมะวิภาต'} (ชั้น ${activeReq.group_code || 'ปวส.2/1'})
• วัตถุประสงค์/เหตุผล: ${activeReq.reason}
• จุดหมายปลายทาง: ${activeReq.destination_name}
• กำหนดเวลา: ออก ${activeReq.allowed_start_time} น. • ${returnDesc}
• คาบเรียนที่ขอออก: '${activeReq.course_name || 'วิชาเรียนปกติ'}'

⏳ สถานะปัจจุบัน:
👉 ${statusDesc}

📌 ความคืบหน้าสายพาน 5 ขั้นตอน:
${getStepLine(1, 'ครูผู้สอนประจำวิชา', s1Name)}
${getStepLine(2, 'ครูที่ปรึกษา', s2Name)}
${getStepLine(3, 'หัวหน้าแผนกวิชา', s3Name)}
${getStepLine(4, 'เจ้าหน้าที่งานปกครอง', s4Name)}
${getStepLine(5, 'รองผู้อำนวยการ', s5Name)}`;
        }

        aiResult = {
          intent: 'question',
          replyMessage: replyMsg,
          slots,
          missing_slots: [],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isMorningQuery) {
        slots.destination_name = null;
        slots.category = null;
        slots.reason = null;
        aiResult = {
          intent: 'question',
          replyMessage: 'ช่วงเช้า (08:00 - 12:00 น.) ของวิทยาลัยการอาชีพองครักษ์ เป็นเวลาเรียนตามตาราง โดยปกติ "ไม่อนุญาตให้ออก" ครับ เว้นแต่มีเหตุจำเป็นเร่งด่วน เช่น มีใบนัดพบแพทย์ หรือผู้ปกครองมารับด้วยตนเอง (ต้องได้รับอนุมัติจากครูประจำวิชาคาบเช้า)\n\nหากมีเหตุจำเป็นดังกล่าว สามารถพิมพ์แจ้งเหตุผลและสถานที่เพื่อยื่นขออนุญาตผ่านระบบได้เลยครับ',
          slots,
          missing_slots: [],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isScheduleQuery) {
        slots.destination_name = null;
        slots.category = null;
        slots.reason = null;
        aiResult = {
          intent: 'question',
          replyMessage: `ช่วงเวลาของวิทยาลัยและตารางการขออนุญาตออกนอกสถานศึกษา มีรายละเอียดครบถ้วนดังนี้ครับ:\n\n⏰ 1. ช่วงเช้า (08:00 - 12:00 น.):\n• เป็นเวลาเรียนตามตาราง โดยปกติ "ไม่อนุญาตให้ออก" ครับ\n• ยกเว้นมีเหตุจำเป็นเร่งด่วน เช่น นัดพบแพทย์ หรือผู้ปกครองมารับ (ต้องได้รับอนุมัติจากครูประจำวิชาคาบเช้า)\n\n🍱 2. ช่วงพักกลางวัน (12:00 - 13:00 น.):\n• อนุญาตให้ออกไปรับประทานอาหารหรือทำธุระได้ และเดินทางกลับเข้าวิทยาลัยก่อนเริ่มเรียนบ่าย 13:00 น.\n\n📖 3. ช่วงบ่าย (13:00 - 17:00 น.):\n• ช่วงเวลาว่างที่ไม่มีคาบเรียน หรือมีธุระจำเป็น (สามารถขอออกและกลับช่วง 14:00/15:00 น. หรือขอออกแล้วกลับบ้านเลยได้)\n\n🏠 4. หลังเลิกเรียน (หลัง 17:00 น.):\n• เป็นเวลาเลิกเรียน เดินทางกลับบ้านได้ตามปกติโดยไม่ต้องขอใบอนุญาตครับ\n\n📚 ${dynamicScheduleText}`,
          slots,
          missing_slots: [],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isTimeQuery) {
        aiResult = {
          intent: 'question',
          replyMessage: `ขณะนี้เวลา ${currentTimeOnly} น. ครับ`,
          slots,
          missing_slots: [],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isDateQuery) {
        aiResult = {
          intent: 'question',
          replyMessage: `วันนี้คือ${currentThaiDateTimeFull.split(' เวลา')[0]} ครับ`,
          slots,
          missing_slots: [],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isSystemQuestion && !slots.destination_name) {
        aiResult = {
          intent: 'question',
          replyMessage:
            'ระบบ Smart Gate Pass AI มีสายพานการพิจารณา 5 ขั้นตอนครับ:\n1. ครูประจำวิชา (ตรวจสอบคาบเรียน)\n2. ครูที่ปรึกษา (ประสานผู้ปกครอง)\n3. หัวหน้าแผนกวิชา ทธด. (กลั่นกรองคำร้อง)\n4. เจ้าหน้าที่งานปกครอง (ตรวจวินัย)\n5. รองผู้อำนวยการ (อนุมัติขั้นสุดท้าย & ปลดล็อกไม้กั้นประตู 1)\n\nเมื่อได้รับอนุมัติครบแล้ว นักศึกษาสามารถสแกนใบหน้าที่ซุ้มประตูเพื่อเปิดไม้กั้นได้อัตโนมัติครับ',
          slots,
          missing_slots: [],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else if (isGreeting && !slots.destination_name && !text.includes('ขอ')) {
        aiResult = {
          intent: 'greeting',
          replyMessage:
            'สวัสดีครับ! ผมคือ น้องเกต AI ผู้ช่วยประจำวิทยาลัยการอาชีพองครักษ์ ยินดีช่วยเหลือครับ สามารถสอบถามข้อมูลเกี่ยวกับระบบหรือแจ้งขออนุญาตออกนอกวิทยาลัยได้เลยครับ',
          slots,
          missing_slots: [],
          ask_attachment_now: false,
          is_complete: false,
        };
      } else {
        // 1. Date Detection
        const parsedDate = parseThaiDate(text);
        if (parsedDate) {
          slots.leave_date = parsedDate.dateStr;
          slots.leave_date_text = parsedDate.text;
        }

        // 2. Strict Time Detection
        const parsedTime = parseThaiTime(text, slots.allowed_start_time);
        if (parsedTime) {
          if (parsedTime.start) {
            slots.allowed_start_time = parsedTime.start;
          }
          if (parsedTime.end) {
            slots.allowed_end_time = parsedTime.end;
          }
          if (parsedTime.noReturn) {
            slots.is_return_required = 0;
            slots.allowed_end_time = 'ไม่กลับ';
          }
        }

        const isUserNoReturn = /(ไม่กลับ|ไม่ต้องกลับ|ไม่เข้าแล้ว|ไม่เข้ามาแล้ว|กลับบ้านเลย|ออกยาว|ไม่กลับโว้ย|ไม่กลับครับ|ไม่กลับค่ะ|ไม่กลับจ้า|ไม่ย้อนกลับ|ไม่เข้าวิทยาลัย)/i.test(text);
        if (isUserNoReturn) {
          slots.is_return_required = 0;
          slots.allowed_end_time = 'ไม่กลับ';
        }

        // 3. Destination & Category & Reason
        if (text.includes('บ้าน') || text.includes('กลับบ้าน') || text.includes('ที่พัก') || text.includes('หอพัก')) {
          slots.category = 'personal';
          slots.destination_name = 'บ้านพักอาศัย';
          slots.is_return_required = 0; // กลับบ้าน ไม่ต้องกลับวิทยาลัย
          if (!slots.reason) slots.reason = 'ขอกลับบ้านพักอาศัย';
        } else if (text.includes('แพทย์') || text.includes('หมอ') || text.includes('ป่วย') || text.includes('โรงพยาบาล') || text.includes('รพ.') || text.includes('โรงบาล')) {
          slots.category = 'medical';
          slots.destination_name = 'โรงพยาบาลองครักษ์';
          slots.destination_lat = 14.1350;
          slots.destination_lng = 100.9920;
          slots.is_return_required = 1;
          if (!slots.reason) slots.reason = 'ไปพบแพทย์ตามนัดที่โรงพยาบาลองครักษ์';
        } else if (text.includes('อำเภอ') || text.includes('บัตรประชาชน') || text.includes('ว่าการ')) {
          slots.category = 'personal';
          slots.destination_name = 'ที่ว่าการอำเภอองครักษ์';
          slots.destination_lat = 14.1205;
          slots.destination_lng = 100.9902;
          slots.is_return_required = 1;
          if (!slots.reason) slots.reason = 'ทำธุระจำเป็นที่ว่าการอำเภอองครักษ์';
        } else if (text.includes('หอประชุม') || text.includes('แผนก') || text.includes('โครงงาน') || text.includes('อุปกรณ์')) {
          slots.category = 'department';
          slots.destination_name = 'หอประชุมใหญ่วิทยาลัยการอาชีพองครักษ์';
          slots.destination_lat = 14.1288;
          slots.destination_lng = 100.9980;
          slots.is_return_required = 1;
          if (!slots.reason) slots.reason = 'ไปเตรียมสถานที่และอุปกรณ์นำเสนอโครงงาน';
        } else if (text.includes('ผู้ปกครอง') || text.includes('รับกลับ') || text.includes('แม่มารับ') || text.includes('พ่อมารับ')) {
          slots.category = 'parent_pickup';
          slots.destination_name = 'เดินทางกลับที่พักพร้อมผู้ปกครอง';
          slots.destination_lat = 14.1285;
          slots.destination_lng = 100.9985;
          slots.is_return_required = 0;
          if (!slots.reason) slots.reason = 'ผู้ปกครองเดินทางมารับกลับบ้านก่อนเวลา';
        } else if (/^(?:ไป|ขอไป|จะไป|ออกไป|ขออนุญาตไป)\s*(.+)/i.test(text) && !/(ตอนไหน|ได้บ้าง|เวลาไหน|กี่โมง|ตาราง|อะไร|ยังไง|อย่างไร|ไหม|มั้ย|\?)/i.test(text)) {
          const m = text.match(/^(?:ไป|ขอไป|จะไป|ออกไป|ขออนุญาตไป)\s*(.+)/i);
          const dest = m ? m[1].trim() : text;
          slots.destination_name = dest;
          slots.destination_lat = 14.1285;
          slots.destination_lng = 100.9985;
          slots.is_return_required = 1;
          if (!slots.reason) slots.reason = `ขออนุญาตไป${dest}`;
          if (!slots.category) slots.category = 'personal';
        } else if (!slots.destination_name) {
          aiResult = {
            intent: 'question',
            replyMessage: 'สวัสดีครับ ผมคือน้องเกต AI ผู้ช่วยประจำวิทยาลัยการอาชีพองครักษ์ครับ สามารถสอบถามเวลา วันที่ ข้อมูลระบบ 5 ขั้นตอน หรือแจ้งขออนุญาตออกนอกวิทยาลัยได้เลยครับ',
            slots,
            missing_slots: [],
            ask_attachment_now: false,
            is_complete: false,
          };
        }

        // 4. Attachment handling
        if (attachment_url) {
          slots.attachment_path = attachment_url;
        }

        // Check missing slots strictly:
        const missing: string[] = [];
        if (slots.destination_name === 'บ้านพักอาศัย' && !slots.destination_lat) {
          missing.push('home_pin');
        }
        if (!slots.destination_name) missing.push('destination');
        if (!slots.reason || !slots.category) missing.push('reason');
        if (!slots.leave_date) missing.push('date');
        if (!slots.allowed_start_time) missing.push('start_time');
        
        // Crucial Rule: If start_time exists but end_time is missing, ask for return_time (only if return is required!)
        if (slots.allowed_start_time && !slots.allowed_end_time) {
          if (slots.is_return_required === 0 || isUserNoReturn) {
            slots.allowed_end_time = 'ไม่กลับ';
          } else {
            missing.push('return_time');
          }
        }

        const hasMainSlots = missing.length === 0;

        if (!hasMainSlots) {
          let reply = '';
          if (missing.includes('home_pin')) {
            reply = `รับทราบครับว่าขอกลับบ้านพักอาศัย 🏠\nกรุณาเลือกหรือแตะปักหมุดตำแหน่งบ้านของคุณบนแผนที่ด้านล่าง เพื่อบันทึกพิกัดความปลอดภัยของวิทยาลัยครับ`;
          } else if (missing.includes('destination') && missing.includes('reason')) {
            reply = 'รับเรื่องขออนุญาตครับ ไม่ทราบว่าต้องการออกไปที่ไหน และไปทำธุระอะไรครับ?';
          } else if (missing.includes('start_time')) {
            reply = `รับทราบครับ (${slots.destination_name || 'นอกวิทยาลัย'}) ต้องการขอออกช่วงเวลาใดครับ? (เช่น ตอนเที่ยง, ช่วงบ่าย, หรือระบุเวลาออก)`;
          } else if (missing.includes('return_time')) {
            // Asked for return time explicitly without guessing!
            reply = `รับทราบเวลาออก ${slots.allowed_start_time} น. ครับ\nแล้วคาดว่าจะเดินทางกลับเข้าวิทยาลัยประมาณกี่โมงครับ? (กรุณาระบุเวลากลับ เช่น บ่ายสอง, บ่ายสาม, 15:30 น.)`;
          } else if (missing.includes('date')) {
            reply = `รับทราบข้อมูลสถานที่: ${slots.destination_name} ครับ\nต้องการขออนุญาตสำหรับ "วันนี้" หรือ "พรุ่งนี้" ครับ?`;
          } else {
            reply = 'กรุณาระบุข้อมูลเพิ่มเติมที่ยังขาดด้วยครับ';
          }

          aiResult = {
            intent: 'leave_request',
            replyMessage: reply,
            slots,
            missing_slots: missing,
            ask_attachment_now: false,
            is_complete: false,
          };
        } else {
          // Both start_time AND end_time are provided!
          if (!slots.attachment_prompted && !slots.attachment_path && !isNoAttachment) {
            slots.attachment_prompted = true;
            const previewRouting = await resolveApprovalRouting(
              studentGroupInfo.class_group_id,
              slots.leave_date || todayDefault,
              slots.allowed_start_time,
              slots.allowed_end_time
            );
            aiResult = {
              intent: 'leave_request',
              replyMessage: `บันทึกข้อมูลเรียบร้อยครับ:\n📅 วันที่: ${slots.leave_date_text || slots.leave_date}\n📍 สถานที่: ${slots.destination_name}\n⏰ เวลาออก: ${slots.allowed_start_time} น. • เวลากลับ: ${slots.allowed_end_time === 'ไม่กลับ' ? 'ไม่กลับเข้าวิทยาลัย' : `${slots.allowed_end_time} น.`}\n${previewRouting.summaryNotice}\n\nมีเอกสารหลักฐาน (เช่น ใบนัดแพทย์) หรือรูปถ่ายแชทผู้ปกครองแนบด้วยไหมครับ? (สามารถกด 📎 แนบรูป หรือกดปุ่มด้านล่างว่า 'ไม่มีเอกสารแนบ' เพื่อส่งคำขอได้เลยครับ)`,
              slots,
              missing_slots: ['attachment'],
              ask_attachment_now: true,
              is_complete: false,
            };
          } else {
            aiResult = {
              intent: 'leave_request',
              replyMessage: 'รับเรื่องเรียบร้อยครับ! กำลังสร้างใบคำร้องและส่งต่อให้คณะครูพิจารณาครับ',
              slots,
              missing_slots: [],
              ask_attachment_now: false,
              is_complete: true,
            };
          }
        }
      }
    }

    // Merge slots back
    const finalSlots = { ...slots, ...(aiResult.slots || {}) };
    if (!finalSlots.leave_date && aiResult.is_complete) {
      finalSlots.leave_date = todayDefault;
    }

    // 3. If is_complete is true, validate cutoff (16:30 น.) & past times, expire outdated requests, and enforce max 1 active request per leave_date
    if (aiResult.is_complete && finalSlots.destination_name && finalSlots.allowed_start_time && finalSlots.allowed_end_time) {
      await expireOutdatedRequests();
      const targetLeaveDate = finalSlots.leave_date || todayDefault;
      const dateTimeCheck = validateLeaveDateTime(
        targetLeaveDate,
        finalSlots.allowed_start_time,
        finalSlots.allowed_end_time
      );

      // Enforce 1 active request per day (both today and future dates):
      // Student must finish (returned/expired/rejected) or cancel the existing request for that date first.
      const existingSameDay = dateTimeCheck.valid
        ? await queryOne<LeaveRequest>(
            `SELECT * FROM leave_requests
             WHERE student_id = ?
               AND leave_date = ?
               AND overall_status IN ('pending', 'approved', 'completed_exit')
             ORDER BY created_at DESC LIMIT 1`,
            student_id,
            targetLeaveDate
          )
        : null;

      if (!dateTimeCheck.valid) {
        aiResult.is_complete = false;
        finalSlots.leave_date = null;
        finalSlots.leave_date_text = null;
        finalSlots.allowed_start_time = null;
        finalSlots.allowed_end_time = null;
        aiResult.replyMessage = `⛔ ไม่สามารถยื่นคำร้องได้ครับ\n\n${dateTimeCheck.error}\n\nกรุณากดปุ่มเลือกพิกัดและวัน-เวลาใหม่อีกครั้งเพื่อเลือกวันเรียนถัดไปครับ`;
      } else if (existingSameDay) {
        const statusLabel =
          existingSameDay.overall_status === 'pending'
            ? `รอพิจารณา (ขั้นที่ ${existingSameDay.current_step}/5)`
            : existingSameDay.overall_status === 'approved'
            ? 'อนุมัติแล้ว (รอสแกนออก)'
            : 'กำลังเดินทางนอกวิทยาลัย';
        aiResult.is_complete = false;
        aiResult.replyMessage = `⚠️ วันที่ ${targetLeaveDate} คุณมีคำร้องที่ยังไม่เสร็จสิ้นอยู่แล้วครับ (${existingSameDay.request_code} • ${existingSameDay.destination_name || 'นอกวิทยาลัย'} • เวลา ${existingSameDay.allowed_start_time}-${existingSameDay.allowed_end_time} • สถานะ: ${statusLabel})\n\nระบบอนุญาตให้ขอออกได้วันละ 1 คำร้องที่ยังไม่จบครับ หากต้องการขอในวันเดิม กรุณารอให้คำร้องเดิมจบหรือกดปุ่ม "ยกเลิกคำขอ" ก่อน หรือสามารถเลือกขอสำหรับวันถัดไปที่ยังว่างได้ครับ`;
        createdRequest = await queryOne<LeaveRequest>(`
          SELECT lr.*, 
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
          WHERE lr.id = ?
        `, existingSameDay.id) || null;
      } else {
      // Lookup student info
      const student = await queryOne(`
        SELECT u.*, cg.advisor_teacher_id, d.head_teacher_id
        FROM users u
        LEFT JOIN class_groups cg ON u.class_group_id = cg.id
        LEFT JOIN departments d ON u.department_id = d.id
        WHERE u.id = ?
      `, student_id);

      const actualLeaveDate = finalSlots.leave_date || todayDefault;
      const routing = await resolveApprovalRouting(
        student?.class_group_id,
        actualLeaveDate,
        finalSlots.allowed_start_time,
        finalSlots.allowed_end_time
      );
      const matchedCourse = routing.matchedCourse;

      const maxRow = await queryOne<{ max_seq: number | null }>(
        `SELECT MAX(CAST(SUBSTR(request_code, INSTR(request_code, '-2569-') + 6) AS INTEGER)) as max_seq FROM leave_requests WHERE request_code LIKE '#GP-2569-%'`
      );
      const nextSeq = Math.max(100, Number(maxRow?.max_seq || 0)) + 1;
      const requestCode = `#GP-2569-${String(nextSeq).padStart(3, '0')}`;
      const newId = `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const nowSql = getBangkokNowSql();

      // Auto-skip Step 1 if lunch break (12:00-13:00) or no teacher-led class overlaps
      const skipStep1 = routing.skipStep1;
      const initialStep = skipStep1 ? 2 : 1;
      const step1TeacherId = skipStep1 ? null : matchedCourse!.teacher_id;
      const step1Status = skipStep1 ? 'approved' : 'pending';
      const step1Remark = skipStep1 ? routing.skipReason : null;
      const step1ActedAt = skipStep1 ? nowSql : null;
      const step2AdvisorId = student?.advisor_teacher_id || 'user-t-atthamed';

      await execute(`
        INSERT INTO leave_requests (
          id, request_code, student_id, course_id, category, reason, destination_name, destination_lat, destination_lng, attachment_path,
          leave_date, allowed_start_time, allowed_end_time, current_step, overall_status,
          is_return_required, trip_stage,
          step1_teacher_id, step1_status, step1_remark, step1_acted_at,
          step2_advisor_id, step3_dept_head_id, step4_discipline_id, step5_deputy_id
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, 'pending',
          ?, 'not_started',
          ?, ?, ?, ?,
          ?, ?, ?, ?
        )
      `,
        newId, requestCode, student_id, skipStep1 ? null : (matchedCourse?.id || null),
        finalSlots.category || 'personal', finalSlots.reason || 'ธุระส่วนตัวจำเป็น',
        finalSlots.destination_name, finalSlots.destination_lat || 14.109127, finalSlots.destination_lng || 101.062441,
        finalSlots.attachment_path || null,
        actualLeaveDate, finalSlots.allowed_start_time, finalSlots.allowed_end_time,
        initialStep,
        finalSlots.is_return_required !== undefined ? finalSlots.is_return_required : 1,
        step1TeacherId, step1Status, step1Remark, step1ActedAt,
        step2AdvisorId,
        student?.head_teacher_id || 'user-head-pattana',
        'user-discipline-01',
        'user-deputy-chaiyot'
      );

      createdRequest = (await queryOne<LeaveRequest>(`
        SELECT lr.*, 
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
        WHERE lr.id = ?
      `, newId)) || null;

      const s1Name = formatApproverName(createdRequest?.step1_approver_name || matchedCourse?.teacher_name, 'คุณครูประจำวิชา');
      const s2Name = formatApproverName(createdRequest?.step2_approver_name, 'คุณครูที่ปรึกษา');
      const s3Name = formatApproverName(createdRequest?.step3_approver_name, 'คุณพัฒนา กลมพันธ์');
      const s4Name = formatApproverName(createdRequest?.step4_approver_name, 'คุณเจ้าหน้าที่งานปกครอง');
      const s5Name = formatApproverName(createdRequest?.step5_approver_name, 'คุณชัยยศ มีสวัสดิ์');

      const isReturn = finalSlots.is_return_required !== 0 && finalSlots.allowed_end_time !== 'ไม่กลับ';
      const returnDesc = isReturn ? `ต้องกลับเข้าวิทยาลัยภายใน ${finalSlots.allowed_end_time} น.` : 'กลับบ้านเลย (ไม่กลับเข้าวิทยาลัย)';

      const courseDesc = skipStep1
        ? (routing.skipReason || 'ไม่มีคาบเรียนที่มีครูผู้สอน (คาบว่าง/เรียนรู้ด้วยตัวเอง)')
        : `'${matchedCourse?.course_name || 'วิชาเรียนตามตาราง'}'`;

      const statusBlock = skipStep1
        ? `👉 ขณะนี้อยู่ใน [ขั้นที่ 2/5: ครูที่ปรึกษา] (ข้ามขั้นที่ 1 อัตโนมัติเนื่องจากไม่มีครูประจำวิชาสอน)\nกำลังรอ ${s2Name} พิจารณาอนุมัติคำร้องครับ`
        : `👉 ขณะนี้อยู่ใน [ขั้นที่ 1/5: ครูผู้สอนประจำวิชา]\nกำลังรอ ${s1Name} พิจารณาอนุมัติคำร้องครับ`;

      const step1Line = skipStep1
        ? `1. ⏭️ ครูผู้สอนประจำวิชา — ข้ามอัตโนมัติ (ไม่มีคาบเรียนที่มีครูสอน)`
        : `1. ⏳ ครูผู้สอนประจำวิชา (${s1Name}) — กำลังรอพิจารณา`;
      const step2Line = skipStep1
        ? `2. ⏳ ครูที่ปรึกษา (${s2Name}) — กำลังรอพิจารณา`
        : `2. ⚪ ครูที่ปรึกษา (${s2Name}) — รอคิว`;

      aiResult.replyMessage = `🎉 ยื่นคำร้องขออนุญาตออกนอกวิทยาลัยสำเร็จเรียบร้อยครับ!

📋 รายละเอียดคำร้อง:
• รหัสคำร้อง: ${requestCode}
• ผู้ขออนุญาต: ${student?.full_name || 'นักศึกษา'} (ชั้น ${createdRequest?.group_code || studentGroupInfo.group_code || '-'})
• วัตถุประสงค์/เหตุผล: ${finalSlots.reason || 'ธุระส่วนตัวจำเป็น'}
• จุดหมายปลายทาง: ${finalSlots.destination_name}
• วันที่ขอออก: ${finalSlots.leave_date_text || actualLeaveDate}
• กำหนดเวลา: ออก ${finalSlots.allowed_start_time} น. • ${returnDesc}
• คาบเรียนที่ขอออก: ${courseDesc}
• หลักฐานประกอบ: ${finalSlots.attachment_path ? 'แนบภาพหลักฐานเรียบร้อย ✓' : 'ไม่มีหลักฐานแนบ'}

⏳ สถานะการพิจารณา:
${statusBlock}

📌 สายพานการพิจารณา 5 ขั้นตอน (Approval Pipeline):
${step1Line}
${step2Line}
3. ⚪ หัวหน้าแผนกวิชา (${s3Name}) — รอคิว
4. ⚪ เจ้าหน้าที่งานปกครอง (${s4Name}) — รอคิว
5. ⚪ รองผู้อำนวยการ (${s5Name}) — รอคิว

💡 เมื่อผ่านการอนุมัติครบทั้ง 5 ขั้นตอนแล้ว ระบบจะส่งการแจ้งเตือนทันที และสามารถเดินไปสแกนใบหน้าที่กล้อง AI ซุ้มประตู 1 เพื่อเปิดไม้กั้นได้เลยครับ`;

      // Background push notification directly to active approver (Step 2 Advisor if Step 1 skipped, else Step 1 Teacher)
      const firstApproverId = skipStep1 ? step2AdvisorId : step1TeacherId;
      if (firstApproverId) {
        sendPushToUsers([firstApproverId], {
          title: `🔔 มีคำร้องขอออกใหม่: ${student?.full_name || 'นักศึกษา'}`,
          body: skipStep1
            ? `${finalSlots.reason || 'ธุระจำเป็น'} • ${finalSlots.destination_name} (รออนุมัติขั้นที่ 2 ครูที่ปรึกษา • ข้ามขั้นที่ 1 อัตโนมัติ)`
            : `${finalSlots.reason || 'ธุระจำเป็น'} • ${finalSlots.destination_name} (รออนุมัติขั้นที่ 1)`,
          url: '/chat',
          tag: `req-${newId}-step-${initialStep}`,
        }).catch(() => {});
      }
      }
    }

    return NextResponse.json({
      success: true,
      reply: aiResult.replyMessage,
      slots: finalSlots,
      missing_slots: aiResult.missing_slots,
      ask_attachment_now: aiResult.ask_attachment_now,
      is_complete: aiResult.is_complete,
      request: createdRequest,
      poweredBy: usedModel
        ? `Google Gemini AI (${usedModel})`
        : activeApiKey
        ? 'Google Gemini AI'
        : 'Smart Slot-Filling Engine',
    });
  } catch (error: any) {
    console.error('API /api/chat error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
