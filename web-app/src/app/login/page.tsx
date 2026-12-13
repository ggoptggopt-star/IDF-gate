'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { ScanFace, Lock, User, ShieldCheck, MessageCircle, ArrowRight, Camera, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';
import BankingFaceKycModal from '@/components/BankingFaceKycModal';
import {
  loadFaceModels,
  detectSingleFaceFromVideo,
  extractFaceDescriptorFromImageSrc,
  findBestFaceMatch,
  STRICT_FACE_LOGIN_THRESHOLD,
  STRICT_FACE_MIN_MARGIN,
  EnrolledFaceRecord,
} from '@/lib/faceRecognition';

export default function LoginPage() {
  const router = useRouter();
  const { user, isLoading, login, loginWithFace, users } = useAuth();

  const [activeTab, setActiveTab] = useState<'login' | 'enroll'>('login');
  const [username, setUsername] = useState('6731901001'); // Default demo: นายอัครชา
  const [password, setPassword] = useState('123456');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Auto redirect if already logged in on this device
  useEffect(() => {
    if (!isLoading && user) {
      if (user.role === 'admin' || user.role === 'guard') {
        router.replace('/gate');
      } else if (user.role === 'student') {
        router.replace('/chat');
      } else {
        router.replace('/chat');
      }
    }
  }, [user, isLoading, router]);

  // Face ID modal state (Real 128-D Webcam Face Recognition)
  const [showFaceModal, setShowFaceModal] = useState(false);
  const [faceScanState, setFaceScanState] = useState<'scanning' | 'matched' | 'failed'>('scanning');
  const [faceScanMessage, setFaceScanMessage] = useState('กำลังเปิดกล้องและโหลดโมเดล AI...');
  const [matchedStudentName, setMatchedStudentName] = useState('');
  const faceLoginVideoRef = useRef<HTMLVideoElement | null>(null);
  const faceLoginStreamRef = useRef<MediaStream | null>(null);
  const faceLoginActiveRef = useRef<boolean>(false);

  // Enroll camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [enrollStudentCode, setEnrollStudentCode] = useState('6731901001');
  const [enrollStep, setEnrollStep] = useState(1);
  const [enrollSuccess, setEnrollSuccess] = useState(false);
  const [showBankingKycModal, setShowBankingKycModal] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const ok = await login(username, password, rememberMe);
    setLoading(false);

    if (ok) {
      if (username.trim() === 'admin_sys' || username.trim() === 'guard_gate1') {
        router.push('/gate');
      } else {
        router.push('/chat');
      }
    } else {
      setError('รหัสนักศึกษา/บุคลากร หรือรหัสผ่านไม่ถูกต้อง');
    }
  };

  const stopFaceLoginCamera = () => {
    faceLoginActiveRef.current = false;
    if (faceLoginStreamRef.current) {
      faceLoginStreamRef.current.getTracks().forEach((t) => t.stop());
      faceLoginStreamRef.current = null;
    }
  };

  const closeFaceModal = () => {
    stopFaceLoginCamera();
    setShowFaceModal(false);
  };

  const startFaceScan = async () => {
    setShowFaceModal(true);
    setFaceScanState('scanning');
    setFaceScanMessage('กำลังเปิดกล้องเว็บแคมและโหลดโมเดล AI...');
    setMatchedStudentName('');
    faceLoginActiveRef.current = true;

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      if (!faceLoginActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      faceLoginStreamRef.current = stream;
      if (faceLoginVideoRef.current) {
        faceLoginVideoRef.current.srcObject = stream;
        await faceLoginVideoRef.current.play().catch(() => {});
      }

      await loadFaceModels();
      const embRes = await fetch('/api/face/embeddings');
      const embData = await embRes.json();
      const list: EnrolledFaceRecord[] = embData.success && Array.isArray(embData.embeddings) ? [...embData.embeddings] : [];

      for (let i = 0; i < list.length; i++) {
        if ((!list[i].embedding_vector || list[i].embedding_vector!.length !== 128) && list[i].snapshot_straight) {
          try {
            const vec = await extractFaceDescriptorFromImageSrc(list[i].snapshot_straight!);
            if (vec && vec.length === 128) {
              list[i] = { ...list[i], embedding_vector: vec };
              fetch('/api/face/embeddings', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: list[i].user_id, embedding_vector: vec }),
              }).catch(() => {});
            }
          } catch {}
        }
      }

      const validEnrolled = list.filter((e) => e.embedding_vector && e.embedding_vector.length === 128);
      if (validEnrolled.length === 0) {
        stopFaceLoginCamera();
        setFaceScanState('failed');
        setFaceScanMessage('ยังไม่มีข้อมูลใบหน้าที่ลงทะเบียนในระบบ กรุณาลงทะเบียนใบหน้าก่อนครับ');
        return;
      }

      setFaceScanMessage('กรุณามองตรงไปที่กล้องและขยับหน้าให้อยู่ในกรอบ...');

      // Strict multi-frame verification: require 3 consecutive matching frames of the same person
      const REQUIRED_STREAK = 3;
      let streakUserId: string | null = null;
      let streakDescriptors: number[][] = [];

      for (let attempt = 0; attempt < 20 && faceLoginActiveRef.current; attempt++) {
        await new Promise((r) => setTimeout(r, 450));
        if (!faceLoginActiveRef.current || !faceLoginVideoRef.current) break;

        const videoEl = faceLoginVideoRef.current;
        const det = await detectSingleFaceFromVideo(videoEl);
        if (!det) {
          streakUserId = null;
          streakDescriptors = [];
          setFaceScanMessage('กำลังค้นหาใบหน้า กรุณามองตรงไปที่กล้อง...');
          continue;
        }

        // Reject blurry / low-confidence or too-small distant faces
        const minFaceWidth = (videoEl.videoWidth || 640) * 0.18;
        if (det.score < 0.70 || det.box.width < minFaceWidth) {
          streakUserId = null;
          streakDescriptors = [];
          setFaceScanMessage('กรุณาขยับใบหน้าเข้ามาใกล้กล้องและให้แสงสว่างเพียงพอ...');
          continue;
        }

        const match = findBestFaceMatch(
          det.descriptor,
          validEnrolled,
          STRICT_FACE_LOGIN_THRESHOLD,
          STRICT_FACE_MIN_MARGIN
        );

        if (match.matched && match.student) {
          if (streakUserId === match.student.user_id) {
            streakDescriptors.push(Array.from(det.descriptor));
          } else {
            streakUserId = match.student.user_id;
            streakDescriptors = [Array.from(det.descriptor)];
          }

          if (streakDescriptors.length < REQUIRED_STREAK) {
            setFaceScanMessage(
              `กำลังยืนยันตัวตน (${streakDescriptors.length}/${REQUIRED_STREAK}) กรุณานิ่งสักครู่...`
            );
            continue;
          }

          // Average the 3 consecutive 128-D descriptors for noise reduction & send to server
          const avgDescriptor = new Array(128).fill(0);
          for (const vec of streakDescriptors) {
            for (let d = 0; d < 128; d++) avgDescriptor[d] += vec[d] / streakDescriptors.length;
          }

          const matchedId = match.student.user_id;
          const matchedName = match.student.full_name;
          const matchedUser = users.find((u) => u.id === matchedId);

          setFaceScanMessage('กำลังตรวจสอบสิทธิ์กับเซิร์ฟเวอร์...');
          const ok = await loginWithFace(matchedId, rememberMe, avgDescriptor);
          if (!faceLoginActiveRef.current) return;

          if (ok) {
            stopFaceLoginCamera();
            setMatchedStudentName(matchedName);
            setFaceScanState('matched');
            setFaceScanMessage(`ยืนยันใบหน้าสำเร็จ (${Math.round(match.similarityScore * 100)}%)`);
            setTimeout(() => {
              setShowFaceModal(false);
              if (matchedUser?.role === 'admin' || matchedUser?.role === 'guard') {
                router.push('/gate');
              } else {
                router.push('/chat');
              }
            }, 900);
            return;
          } else {
            // Server rejected face match — reset streak and keep scanning / fail
            streakUserId = null;
            streakDescriptors = [];
            setFaceScanMessage('ใบหน้าไม่ตรงกับข้อมูลยืนยันบนเซิร์ฟเวอร์ กำลังตรวจสอบซ้ำ...');
          }
        } else {
          streakUserId = null;
          streakDescriptors = [];
          setFaceScanMessage('พบใบหน้าแต่ยังไม่ตรงกับบัญชีในระบบ กำลังตรวจสอบซ้ำ...');
        }
      }

      if (faceLoginActiveRef.current) {
        stopFaceLoginCamera();
        setFaceScanState('failed');
        setFaceScanMessage('ไม่พบใบหน้าที่ตรงกับบัญชีในระบบ กรุณาลองใหม่หรือล็อกอินด้วยรหัสผ่าน');
      }
    } catch (err) {
      console.error('Face ID login error:', err);
      stopFaceLoginCamera();
      setFaceScanState('failed');
      setFaceScanMessage('ไม่สามารถเปิดกล้องเว็บแคมได้ กรุณาตรวจสอบสิทธิ์การใช้กล้อง');
    }
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.warn('Camera access not available or permission denied:', err);
    }
  };

  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
    }
  };

  useEffect(() => {
    if (activeTab === 'enroll') {
      startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [activeTab]);

  return (
    <div className="min-h-screen bg-[#F4F7FB] flex flex-col justify-between p-4 max-w-md mx-auto">
      {/* Header Profile Emblem */}
      <div className="pt-6 pb-2 text-center flex flex-col items-center">
        {/* Glow AI Face Circle */}
        <div className="relative mb-3">
          <div className="w-20 h-20 rounded-full bg-gradient-to-b from-[#00A3FF] to-[#0055B3] p-[3px] shadow-[0_0_25px_rgba(0,163,255,0.4)] flex items-center justify-center">
            <div className="w-full h-full rounded-full bg-[#03152B] flex items-center justify-center relative overflow-hidden">
              <ScanFace className="w-10 h-10 text-cyan-400 animate-pulse" />
            </div>
          </div>
          <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 bg-[#10B981] text-white text-[10px] font-bold px-2 py-0.5 rounded-full border border-white shadow-sm whitespace-nowrap">
            AI FACE
          </span>
        </div>

        <h1 className="text-2xl font-bold text-slate-800 tracking-tight">Smart Gate Pass AI</h1>
        <p className="text-[#0066CC] font-semibold text-sm mt-0.5">วิทยาลัยการอาชีพองครักษ์ (OICEC)</p>
        <p className="text-slate-500 text-xs mt-1">ระบบขออนุญาตออกนอกสถานศึกษา & เปิดไม้กั้นด้วยใบหน้า</p>
      </div>

      {/* Main Card */}
      <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100 my-4">
        {/* Switcher Tabs */}
        <div className="bg-slate-100 p-1 rounded-2xl grid grid-cols-2 mb-6">
          <button
            type="button"
            onClick={() => setActiveTab('login')}
            className={`py-2 text-xs font-semibold rounded-xl transition-all ${
              activeTab === 'login'
                ? 'bg-white text-[#0066CC] shadow-sm font-bold'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            เข้าสู่ระบบ
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('enroll')}
            className={`py-2 text-xs font-semibold rounded-xl transition-all ${
              activeTab === 'enroll'
                ? 'bg-white text-[#0066CC] shadow-sm font-bold'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            ลงทะเบียนใบหน้า
          </button>
        </div>

        {activeTab === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            {error && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-600 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                รหัสนักศึกษา / บุคลากร
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="เช่น 6731901001 หรือ teacher_pattana"
                  required
                  className="w-full pl-10 pr-3 py-3 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0066CC]/20 focus:border-[#0066CC] transition-all"
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-medium text-slate-700">รหัสผ่าน</label>
                <button
                  type="button"
                  onClick={() => alert('รหัสผ่านเริ่มต้นคือ 123456')}
                  className="text-[11px] text-[#0066CC] hover:underline"
                >
                  ลืมรหัสผ่าน?
                </button>
              </div>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full pl-10 pr-3 py-3 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0066CC]/20 focus:border-[#0066CC] transition-all"
                />
              </div>
            </div>

            {/* Remember Device Toggle */}
            <div className="flex items-center justify-between py-0.5 px-1">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#0066CC] focus:ring-[#0066CC]"
                />
                <span className="text-xs text-slate-600 font-medium">จดจำบัญชีในอุปกรณ์นี้ (ไม่ต้องล็อกอินซ้ำ)</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 bg-[#0077D7] hover:bg-[#0066CC] text-white font-medium text-xs rounded-2xl flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99]"
            >
              <span>{loading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบขออนุญาต'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={startFaceScan}
              className="w-full py-3 bg-[#EBF3FC] hover:bg-[#DEEEFC] text-[#0066CC] border border-[#B8D7F9] font-medium text-xs rounded-2xl flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
            >
              <ScanFace className="w-4 h-4 text-[#0066CC]" />
              <span>สแกนใบหน้าเพื่อเข้าสู่ระบบ (Face ID)</span>
            </button>

            {/* Demo Quick Sign-in Card */}
            <div className="pt-3 border-t border-slate-100">
              <p className="text-[11px] font-semibold text-slate-500 mb-2 text-center">หรือแตะเลือกบัญชีเพื่อทดสอบระบบ (1 คลิก):</p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => { setUsername('6731901001'); setPassword('123456'); }}
                  className="p-2 text-left bg-blue-50/70 hover:bg-blue-100/70 border border-blue-200/60 rounded-xl transition-all cursor-pointer"
                >
                  <p className="text-[11px] font-bold text-blue-800">🎓 นศ. อัครชา (ปวส.2)</p>
                  <p className="text-[10px] text-blue-600">รหัส: 6731901001</p>
                </button>
                <button
                  type="button"
                  onClick={() => { setUsername('teacher_atthamed'); setPassword('123456'); }}
                  className="p-2 text-left bg-emerald-50/70 hover:bg-emerald-100/70 border border-emerald-200/60 rounded-xl transition-all cursor-pointer"
                >
                  <p className="text-[11px] font-bold text-emerald-800">👨‍🏫 ครูอรรถเมธ (ขั้น 1)</p>
                  <p className="text-[10px] text-emerald-600">ครูผู้สอนประจำวิชา</p>
                </button>
                <button
                  type="button"
                  onClick={() => { setUsername('teacher_thanaphisit'); setPassword('123456'); }}
                  className="p-2 text-left bg-teal-50/70 hover:bg-teal-100/70 border border-teal-200/60 rounded-xl transition-all cursor-pointer"
                >
                  <p className="text-[11px] font-bold text-teal-800">🧑‍🏫 ครูธนพิสิษฐ์ (ขั้น 2)</p>
                  <p className="text-[10px] text-teal-600">ครูที่ปรึกษา</p>
                </button>
                <button
                  type="button"
                  onClick={() => { setUsername('teacher_pattana'); setPassword('123456'); }}
                  className="p-2 text-left bg-amber-50/70 hover:bg-amber-100/70 border border-amber-200/60 rounded-xl transition-all cursor-pointer"
                >
                  <p className="text-[11px] font-bold text-amber-800">👔 หน.แผนก พัฒนา (ขั้น 3)</p>
                  <p className="text-[10px] text-amber-600">หัวหน้าแผนก ทธด.</p>
                </button>
                <button
                  type="button"
                  onClick={() => { setUsername('discipline_01'); setPassword('123456'); }}
                  className="p-2 text-left bg-rose-50/70 hover:bg-rose-100/70 border border-rose-200/60 rounded-xl transition-all cursor-pointer"
                >
                  <p className="text-[11px] font-bold text-rose-800">🛡️ งานปกครอง (ขั้น 4)</p>
                  <p className="text-[10px] text-rose-600">รหัส: discipline_01</p>
                </button>
                <button
                  type="button"
                  onClick={() => { setUsername('deputy_dir_01'); setPassword('123456'); }}
                  className="p-2 text-left bg-purple-50/70 hover:bg-purple-100/70 border border-purple-200/60 rounded-xl transition-all cursor-pointer"
                >
                  <p className="text-[11px] font-bold text-purple-800">🎖️ รอง ผอ. ชัยยศ (ขั้น 5)</p>
                  <p className="text-[10px] text-purple-600">ผู้อนุมัติปลดล็อกไม้กั้น</p>
                </button>
                <button
                  type="button"
                  onClick={() => { setUsername('admin_sys'); setPassword('123456'); }}
                  className="col-span-2 p-2.5 text-left bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-xl transition-all cursor-pointer flex items-center justify-between"
                >
                  <div>
                    <p className="text-[11px] font-bold text-white">⚙️ ผู้ดูแลระบบ (Admin)</p>
                    <p className="text-[10px] text-slate-300">หน้าสแกนใบหน้า & ควบคุมไม้กั้นประตู 1 (รหัส: admin_sys)</p>
                  </div>
                  <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 rounded-full text-[10px] font-bold shrink-0">
                    Admin Gate
                  </span>
                </button>
              </div>
            </div>
          </form>
        ) : (
          /* Enrollment Tab */
          <div className="space-y-4">
            <div className="text-center">
              <p className="text-xs text-slate-600">ลงทะเบียนข้อมูลใบหน้าสำหรับ AI Face Recognition</p>
              <p className="text-[11px] text-slate-400 mt-0.5">เปิดกล้องหน้าตรง เก็บภาพ 3 มุมเพื่อความแม่นยำ</p>
            </div>

            <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-900 flex items-center justify-center border border-slate-200">
              {cameraStream ? (
                <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
              ) : (
                <div className="flex flex-col items-center justify-center text-slate-400 p-4 text-center">
                  <Camera className="w-8 h-8 mb-2 opacity-50" />
                  <span className="text-[11px]">ไม่พบกล้องเว็บแคม หรือยังไม่ได้อนุญาตการใช้กล้อง</span>
                </div>
              )}

              {/* Overlay Face Guide */}
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-32 h-44 border-2 border-cyan-400/80 rounded-[40px] border-dashed animate-pulse"></div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">รหัสนักศึกษาที่จะลงทะเบียน</label>
              <input
                type="text"
                value={enrollStudentCode}
                onChange={(e) => setEnrollStudentCode(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                placeholder="เช่น 6731901001"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowBankingKycModal(true)}
              className="w-full py-3.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white font-bold text-xs rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-blue-500/25 active:scale-[0.98] transition-all"
            >
              <Sparkles className="w-4 h-4 text-cyan-200 animate-spin" />
              <span>เริ่มสแกน e-KYC (หันซ้าย-ขวา-ยิ้ม-กะพริบตา)</span>
            </button>

            {enrollSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs text-center flex items-center justify-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>บันทึกและสกัด Feature Vector เรียบร้อย!</span>
              </div>
            )}
          </div>
        )}

        {/* School Link Divider */}
        <div className="relative my-6 text-center">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-200"></div>
          </div>
          <span className="relative bg-white px-3 text-[11px] text-slate-400 font-medium">
            เชื่อมต่อระบบสถานศึกษา
          </span>
        </div>

        {/* Integration Buttons */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => alert('จำลองการเชื่อมโยงระบบฐานข้อมูล ศธ.02')}
            className="py-2.5 px-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-2xl flex items-center justify-center gap-2 text-slate-700 text-xs font-medium transition-all"
          >
            <ShieldCheck className="w-4 h-4 text-blue-600" />
            <span>ระบบ ศธ.02</span>
          </button>

          <button
            type="button"
            onClick={() => alert('จำลองการแจ้งเตือนผู้ปกครองผ่าน LINE Messaging API')}
            className="py-2.5 px-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-2xl flex items-center justify-center gap-2 text-slate-700 text-xs font-medium transition-all"
          >
            <MessageCircle className="w-4 h-4 text-[#06C755]" />
            <span>แจ้งผู้ปกครอง</span>
          </button>
        </div>
      </div>

      {/* Footer */}
      <footer className="text-center py-3">
        <p className="text-[11px] text-slate-400">
          พัฒนาเพื่อความปลอดภัยในสถานศึกษา • <span className="text-[#0066CC] font-medium">งานปกครอง วก.องครักษ์</span>
        </p>
      </footer>

      {/* Real 128-D Face ID Login Modal */}
      {showFaceModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 max-w-xs w-full text-center shadow-xl animate-scaleUp space-y-3">
            {faceScanState === 'scanning' ? (
              <div className="relative aspect-square w-48 mx-auto rounded-full overflow-hidden border-4 border-blue-500 bg-black shadow-md">
                <video
                  ref={faceLoginVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                <div className="absolute inset-0 border-4 border-cyan-400/50 rounded-full animate-pulse pointer-events-none" />
              </div>
            ) : (
              <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
                <div
                  className={`w-full h-full rounded-full border-4 flex items-center justify-center ${
                    faceScanState === 'matched'
                      ? 'border-emerald-500 bg-emerald-50'
                      : 'border-rose-400 bg-rose-50'
                  }`}
                >
                  {faceScanState === 'matched' ? (
                    <CheckCircle2 className="w-12 h-12 text-emerald-500" />
                  ) : (
                    <AlertCircle className="w-12 h-12 text-rose-500" />
                  )}
                </div>
              </div>
            )}

            <div>
              <h3 className="font-bold text-slate-800 text-base">
                {faceScanState === 'scanning' && 'กำลังสแกนใบหน้าจริง (128-D)...'}
                {faceScanState === 'matched' && 'ยืนยันตัวตนสำเร็จ!'}
                {faceScanState === 'failed' && 'ไม่พบใบหน้าในระบบ'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                {faceScanState === 'matched'
                  ? `ยินดีต้อนรับ ${matchedStudentName}`
                  : faceScanMessage}
              </p>
            </div>

            {faceScanState !== 'matched' && (
              <button
                type="button"
                onClick={closeFaceModal}
                className="w-full py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs rounded-xl font-semibold cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            )}
          </div>
        </div>
      )}

      {/* Banking Face e-KYC Modal */}
      <BankingFaceKycModal
        isOpen={showBankingKycModal}
        onClose={() => setShowBankingKycModal(false)}
        userId={users.find((u) => u.username === enrollStudentCode)?.id || 'user-stu-akkaracha'}
        studentName={users.find((u) => u.username === enrollStudentCode)?.full_name || 'นายอัครชา เปมะวิภาต'}
        onSuccess={() => {
          setShowBankingKycModal(false);
          setActiveTab('login');
        }}
      />
    </div>
  );
}
