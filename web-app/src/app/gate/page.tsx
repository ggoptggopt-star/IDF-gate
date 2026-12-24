'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { GateExitLog } from '@/types';
import {
  loadFaceModels,
  detectSingleFaceFromVideo,
  extractFaceDescriptorFromImageSrc,
  findBestFaceMatch,
  STRICT_FACE_LOGIN_THRESHOLD,
  STRICT_FACE_MIN_MARGIN,
  EnrolledFaceRecord,
} from '@/lib/faceRecognition';
import {
  ChevronLeft,
  ScanFace,
  ShieldCheck,
  ShieldAlert,
  Camera,
  CameraOff,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Radio,
  Zap,
  Volume2,
  Lock,
  Unlock,
  RefreshCw,
  ExternalLink,
  Clock,
  Navigation,
  LogOut,
  Download,
} from 'lucide-react';

export default function GatePage() {
  const router = useRouter();
  const { user, isLoading, logout } = useAuth();

  // Restrict /gate strictly to Admin (and Guard)
  useEffect(() => {
    if (!isLoading) {
      if (!user) {
        router.replace('/login');
      } else if (user.role !== 'admin' && user.role !== 'guard') {
        router.replace('/');
      }
    }
  }, [user, isLoading, router]);

  // Webcam & AI state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [detectedDirection, setDetectedDirection] = useState<'auto' | 'exit' | 'return'>('auto');

  // Real Face Recognition State
  const [modelsReady, setModelsReady] = useState(false);
  const [enrolledFaces, setEnrolledFaces] = useState<EnrolledFaceRecord[]>([]);
  const enrolledFacesRef = useRef<EnrolledFaceRecord[]>([]);
  const [gateReadyCount, setGateReadyCount] = useState<number>(0);
  const [liveFaceLabel, setLiveFaceLabel] = useState<string | null>(null);

  const isScanningRef = useRef(false);
  const gateStateRef = useRef<'closed' | 'opening' | 'open' | 'closing'>('closed');
  const cooldownUntilRef = useRef<number>(0);
  const matchStreakRef = useRef<{ userId: string | null; descriptors: number[][] }>({
    userId: null,
    descriptors: [],
  });
  const unknownStreakRef = useRef<number>(0);
  const REQUIRED_GATE_STREAK = 3;

  // Verification result
  const [scanResult, setScanResult] = useState<{
    authorized: boolean;
    message: string;
    studentName?: string;
    requestCode?: string;
    requestId?: string;
    similarityScore?: number;
  } | null>(null);

  // Virtual Gate State
  const [gateState, setGateState] = useState<'closed' | 'opening' | 'open' | 'closing'>('closed');
  const [gateArmAngle, setGateArmAngle] = useState(0); // 0 = closed, 90 = open
  const [ledStatus, setLedStatus] = useState<'red' | 'green'>('red');
  const [relayPulse, setRelayPulse] = useState(false);
  const [lcdLine1, setLcdLine1] = useState('SMART GATE PASS');
  const [lcdLine2, setLcdLine2] = useState('GATE 1: READY');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [ultrasonicDistance, setUltrasonicDistance] = useState(85); // cm

  // Real-time Logs
  const [logs, setLogs] = useState<GateExitLog[]>([]);
  const [hardwareMode, setHardwareMode] = useState<'cloud' | 'lan'>('cloud');
  const [gateId, setGateId] = useState('gate1');
  const [esp32Ip, setEsp32Ip] = useState('192.168.1.105');
  const [syncToHardware, setSyncToHardware] = useState(true);
  const [esp32PingStatus, setEsp32PingStatus] = useState<{
    checking: boolean;
    online: boolean | null;
    text: string;
  }>({ checking: false, online: null, text: '' });

  const checkCloudDeviceStatus = async (silent = false) => {
    if (!silent) {
      setEsp32PingStatus({ checking: true, online: null, text: 'กำลังตรวจสอบสถานะ ESP32 บน Cloud...' });
    }
    try {
      const res = await fetch(`/api/gate/cloud-command?mode=status&gate_id=${encodeURIComponent(gateId.trim() || 'gate1')}`);
      const data = await res.json();
      if (data.success && data.online) {
        const dist = typeof data.distance_cm === 'number' ? data.distance_cm : null;
        if (dist !== null && dist < 400) setUltrasonicDistance(dist);
        setEsp32PingStatus({
          checking: false,
          online: true,
          text: `ESP32 ออนไลน์ผ่าน Cloud (${data.gate_id}${data.ip ? ` • IP: ${data.ip}` : ''} • HC-SR04: ${dist ?? '-'} cm)`,
        });
      } else {
        setEsp32PingStatus({
          checking: false,
          online: false,
          text: `รอสัญญาณจากบอร์ด ESP32 (${gateId.trim() || 'gate1'}) — เปิดไฟบอร์ดและต่อ Wi-Fi เพื่อซิงค์อัตโนมัติ`,
        });
      }
    } catch {
      if (!silent) {
        setEsp32PingStatus({
          checking: false,
          online: false,
          text: 'ไม่สามารถตรวจสอบสถานะ Cloud ได้ในขณะนี้',
        });
      }
    }
  };

  useEffect(() => {
    if (!syncToHardware || hardwareMode !== 'cloud') return;
    checkCloudDeviceStatus(true);
    const timer = setInterval(() => {
      checkCloudDeviceStatus(true);
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncToHardware, hardwareMode, gateId]);

  const handlePingEsp32 = async () => {
    if (hardwareMode === 'cloud') {
      await checkCloudDeviceStatus(false);
      return;
    }
    if (!esp32Ip.trim()) return;
    setEsp32PingStatus({ checking: true, online: null, text: 'กำลังเชื่อมต่อบอร์ด ESP32...' });
    try {
      const res = await fetch(`/api/gate/hardware?ip=${encodeURIComponent(esp32Ip.trim())}`);
      const data = await res.json();
      if (data.success && data.online) {
        const dist = typeof data.status?.distance_cm === 'number' ? data.status.distance_cm : null;
        if (dist !== null && dist < 400) setUltrasonicDistance(dist);
        setEsp32PingStatus({
          checking: false,
          online: true,
          text: `เชื่อมต่อสำเร็จ (${data.status?.mode || 'STA'} • IP: ${data.status?.ip || esp32Ip} • HC-SR04: ${dist ?? '-'} cm)`,
        });
      } else {
        setEsp32PingStatus({
          checking: false,
          online: false,
          text: data.error || 'ไม่สามารถติดต่อบอร์ด ESP32 ได้',
        });
      }
    } catch {
      setEsp32PingStatus({
        checking: false,
        online: false,
        text: 'เกิดข้อผิดพลาดในการทดสอบเชื่อมต่อบอร์ด',
      });
    }
  };

  const sendHardwareDeny = (reasonAscii: string) => {
    if (!syncToHardware) return;
    if (hardwareMode === 'cloud') {
      fetch('/api/gate/cloud-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gate_id: gateId.trim() || 'gate1',
          command: 'deny',
          reason: reasonAscii,
        }),
      }).catch(() => {});
      return;
    }
    if (!esp32Ip.trim()) return;
    fetch('/api/gate/hardware', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ip: esp32Ip.trim(),
        command: 'deny',
        reason: reasonAscii,
      }),
    }).catch(() => {});
  };

  const fetchLogs = async () => {
    try {
      const res = await fetch('/api/gate/logs');
      const data = await res.json();
      if (data.success && data.logs) {
        setLogs(data.logs);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchGateReadyCount = async () => {
    try {
      const res = await fetch('/api/requests');
      const data = await res.json();
      if (data.success && Array.isArray(data.requests)) {
        const ready = data.requests.filter(
          (r: any) =>
            (r.overall_status === 'approved' && r.synced_to_gate === 1) ||
            (r.overall_status === 'completed_exit' && r.is_return_required !== 0)
        );
        setGateReadyCount(ready.length);
      }
    } catch {}
  };

  // Load AI Face Recognition Models & Enrolled Student Face Embeddings
  useEffect(() => {
    fetchLogs();
    fetchGateReadyCount();
    const reqInterval = setInterval(fetchGateReadyCount, 5000);

    let cancelled = false;
    (async () => {
      try {
        await loadFaceModels();
        if (cancelled) return;
        setModelsReady(true);

        const res = await fetch('/api/face/embeddings');
        const data = await res.json();
        if (!cancelled && data.success && Array.isArray(data.embeddings)) {
          const list: EnrolledFaceRecord[] = [...data.embeddings];

          // Auto-backfill 128-D descriptors for legacy photo-only enrollments
          for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if ((!item.embedding_vector || item.embedding_vector.length !== 128) && item.snapshot_straight) {
              try {
                const vec = await extractFaceDescriptorFromImageSrc(item.snapshot_straight);
                if (vec && vec.length === 128) {
                  list[i] = { ...item, embedding_vector: vec };
                  fetch('/api/face/embeddings', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ user_id: item.user_id, embedding_vector: vec }),
                  }).catch(() => {});
                }
              } catch {
                // Skip if image has no detectable face
              }
            }
          }

          if (!cancelled) {
            enrolledFacesRef.current = list;
            setEnrolledFaces(list);
          }
        }
      } catch (err) {
        console.error('Face model init error:', err);
      }
    })();

    return () => {
      cancelled = true;
      clearInterval(reqInterval);
    };
  }, []);

  // Camera initialization
  const streamRef = useRef<MediaStream | null>(null);

  const startCamera = async () => {
    setCameraError(null);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        // Fallback for USB webcams that reject specific resolution constraints
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      setCameraStream(stream);
      setCameraActive(true);
    } catch (err) {
      console.warn('Webcam not accessible:', err);
      setCameraError('ไม่สามารถเปิดกล้องได้ กรุณาตรวจสอบสิทธิ์หรือการเชื่อมต่อเว็บแคม');
      setCameraActive(false);
    }
  };

  const stopCamera = () => {
    const activeStream = streamRef.current || cameraStream;
    if (activeStream) {
      activeStream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setCameraStream(null);
    }
    setCameraActive(false);
  };

  // Attach MediaStream to <video> AFTER it mounts into the DOM
  useEffect(() => {
    if (cameraActive && cameraStream && videoRef.current) {
      videoRef.current.srcObject = cameraStream;
      videoRef.current.play().catch((err) => {
        console.warn('Video play error:', err);
      });
    }
  }, [cameraActive, cameraStream]);

  // Camera starts OFF by default; clean up tracks on unmount
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  // Trigger Gate Open Sequence
  const triggerGateOpen = (
    studentName: string,
    reqCode: string,
    studentCode = '',
    direction: 'exit' | 'return' = 'exit'
  ) => {
    // 1. Relay Pulse 0.5s & Green LED
    setRelayPulse(true);
    setLedStatus('green');
    setLcdLine1(`${direction === 'return' ? 'RET' : 'EXIT'}: ${(studentCode || studentName).slice(0, 10)}`);
    setLcdLine2(`${reqCode} OK`);

    // Forward command to real ESP32 via Cloud Queue (Vercel) or Local LAN IP Proxy
    if (syncToHardware) {
      if (hardwareMode === 'cloud') {
        fetch('/api/gate/cloud-command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gate_id: gateId.trim() || 'gate1',
            command: 'open',
            student_code: studentCode || 'PASS',
            code: reqCode || '#GP-2569',
            direction,
          }),
        }).catch(() => {});
      } else if (esp32Ip.trim()) {
        fetch('/api/gate/hardware', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ip: esp32Ip.trim(),
            command: 'open',
            student_code: studentCode || 'PASS',
            code: reqCode || '#GP-2569',
            direction,
          }),
        }).catch(() => {});
      }
    }

    setTimeout(() => {
      setRelayPulse(false);
    }, 500);

    // 2. Animate Gate Arm to 90 degrees
    setGateState('open');
    setGateArmAngle(90);

    // 3. Countdown 4s then close
    setCountdown(4);
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(interval);
          closeGate();
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  };

  // Keep gateStateRef synced for Auto-Scan loop
  useEffect(() => {
    gateStateRef.current = gateState;
  }, [gateState]);

  const closeGate = () => {
    setGateState('closed');
    setGateArmAngle(0);
    setLedStatus('red');
    setLcdLine1('SMART GATE PASS');
    setLcdLine2('GATE 1: READY');
    setCountdown(null);
    setDetectedDirection('auto');
  };

  // Helper: average multiple 128-D descriptors for noise reduction
  const averageDescriptors = (vectors: number[][]): number[] => {
    const avg = new Array(128).fill(0);
    for (const vec of vectors) {
      for (let d = 0; d < 128; d++) avg[d] += vec[d] / vectors.length;
    }
    return avg;
  };

  // Verify a real 128-D face descriptor directly on the server (/api/gate/verify-face)
  const verifyDescriptorOnServer = async (
    descriptor: number[],
    fallbackStudent?: EnrolledFaceRecord | null
  ) => {
    if (isScanningRef.current) return;
    isScanningRef.current = true;
    setIsScanning(true);
    setScanResult(null);

    try {
      const enrolled = enrolledFacesRef.current.filter(
        (e) => e.embedding_vector && e.embedding_vector.length === 128
      );

      if (enrolled.length === 0) {
        setScanResult({
          authorized: false,
          message: 'ยังไม่มีข้อมูลใบหน้านักเรียนที่ลงทะเบียนในระบบ (ให้นักเรียนลงทะเบียนใบหน้าก่อน)',
        });
        setLedStatus('red');
        setLcdLine1('NO FACE DATA');
        setLcdLine2('ENROLL FIRST');
        cooldownUntilRef.current = Date.now() + 4000;
        return;
      }

      // Send real 128-D descriptor to server — server performs authoritative 128-D match & auth check
      const res = await fetch('/api/gate/verify-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          descriptor,
          direction: 'auto',
          guard_id: user?.id,
        }),
      });

      const data = await res.json();

      if (res.status === 401 || res.status === 403) {
        setScanResult({
          authorized: false,
          message: data.error || 'เซสชันเจ้าหน้าที่หมดอายุ กรุณาเข้าสู่ระบบใหม่',
        });
        cooldownUntilRef.current = Date.now() + 4000;
        return;
      }

      if (data.direction === 'exit' || data.direction === 'return') {
        setDetectedDirection(data.direction);
      }

      if (data.success && data.authorized) {
        setScanResult({
          authorized: true,
          message: `${data.student.full_name}: ${data.message}`,
          studentName: data.student.full_name,
          requestCode: data.request.request_code,
          requestId: data.request.id,
          similarityScore: Math.round((data.similarity_score || 0) * 1000) / 10,
        });

        cooldownUntilRef.current = Date.now() + 6500;
        triggerGateOpen(
          data.student?.full_name || 'STUDENT',
          data.request?.request_code || '#PASS-AI',
          data.student?.student_code || fallbackStudent?.student_code || '',
          data.direction === 'return' ? 'return' : 'exit'
        );
        await Promise.all([fetchLogs(), fetchGateReadyCount()]);
      } else {
        const displayName = data.student?.full_name || fallbackStudent?.full_name;
        const isUnknownFace = !data.student;
        setScanResult({
          authorized: false,
          message: displayName
            ? `${displayName}: ${data.reason || 'ยังไม่มีคำร้องที่อนุมัติครบ 5 ขั้น'}`
            : data.reason || 'ไม่พบข้อมูลใบหน้าในระบบ (บุคคลภายนอกหรือยังไม่ได้ลงทะเบียนใบหน้า)',
          studentName: displayName,
          similarityScore:
            typeof data.similarity_score === 'number'
              ? Math.round(data.similarity_score * 1000) / 10
              : undefined,
        });

        cooldownUntilRef.current = Date.now() + (isUnknownFace ? 3500 : 4500);
        setLedStatus('red');
        setLcdLine1(isUnknownFace ? 'UNKNOWN FACE' : 'ACCESS DENIED');
        setLcdLine2(
          isUnknownFace
            ? 'ACCESS DENIED'
            : data.reason
            ? data.reason.slice(0, 16)
            : 'NO ACTIVE PASS'
        );
        sendHardwareDeny(isUnknownFace ? 'UNKNOWN FACE' : 'NO ACTIVE PASS');
        setTimeout(() => {
          if (gateStateRef.current === 'closed') {
            setLcdLine1('SMART GATE PASS');
            setLcdLine2('GATE 1: READY');
          }
        }, 3000);
      }
    } catch (err) {
      console.error('Face verification error:', err);
      cooldownUntilRef.current = Date.now() + 3000;
    } finally {
      matchStreakRef.current = { userId: null, descriptors: [] };
      unknownStreakRef.current = 0;
      isScanningRef.current = false;
      setIsScanning(false);
    }
  };

  // Manual Face Scan Button Handler (collects 3 high-quality frames then verifies on server)
  const handleVerifyScan = async () => {
    if (!cameraActive || !videoRef.current) {
      setScanResult({
        authorized: false,
        message: 'กรุณากดปุ่ม "เปิดกล้อง" ด้านบนก่อนสแกนใบหน้าครับ',
      });
      return;
    }
    if (!modelsReady) {
      setScanResult({
        authorized: false,
        message: 'กำลังโหลดโมเดล AI จดจำใบหน้า กรุณารอสักครู่ครับ...',
      });
      return;
    }

    isScanningRef.current = false; // Allow immediate manual trigger
    const captured: number[][] = [];
    const videoEl = videoRef.current;
    const minFaceWidth = (videoEl.videoWidth || 640) * 0.15;

    for (let i = 0; i < REQUIRED_GATE_STREAK; i++) {
      const det = await detectSingleFaceFromVideo(videoEl);
      if (!det) {
        setScanResult({
          authorized: false,
          message: 'ไม่พบใบหน้าหน้ากล้อง กรุณายืนให้เห็นใบหน้าชัดเจนในกรอบครับ',
        });
        return;
      }
      if (det.score < 0.70 || det.box.width < minFaceWidth) {
        setScanResult({
          authorized: false,
          message: 'ใบหน้าอยู่ไกลหรือเบลอเกินไป กรุณาขยับเข้ามาใกล้กล้องและให้แสงสว่างเพียงพอครับ',
        });
        return;
      }
      captured.push(Array.from(det.descriptor));
      if (i < REQUIRED_GATE_STREAK - 1) {
        await new Promise((r) => setTimeout(r, 250));
      }
    }

    const avgDesc = averageDescriptors(captured);
    await verifyDescriptorOnServer(avgDesc);
  };

  // Real-time Auto-Scan & Bounding Box Loop when Camera is ON (Strict 3-frame confirmation)
  useEffect(() => {
    if (!cameraActive || !modelsReady) {
      setLiveFaceLabel(null);
      matchStreakRef.current = { userId: null, descriptors: [] };
      unknownStreakRef.current = 0;
      if (overlayCanvasRef.current) {
        const ctx = overlayCanvasRef.current.getContext('2d');
        ctx?.clearRect(0, 0, overlayCanvasRef.current.width, overlayCanvasRef.current.height);
      }
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const runLoop = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = overlayCanvasRef.current;

      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        try {
          const det = await detectSingleFaceFromVideo(video);
          if (cancelled) return;

          if (canvas) {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, canvas.width, canvas.height);

              if (det) {
                const { x, y, width, height } = det.box;
                const minFaceWidth = video.videoWidth * 0.15;
                const isGoodQuality = det.score >= 0.70 && width >= minFaceWidth;

                if (!isGoodQuality) {
                  matchStreakRef.current = { userId: null, descriptors: [] };
                  unknownStreakRef.current = 0;
                  const warnText = 'ขยับหน้าเข้ามาใกล้กล้องอีกนิด';
                  setLiveFaceLabel(warnText);
                  ctx.strokeStyle = '#f59e0b';
                  ctx.lineWidth = 3;
                  ctx.strokeRect(x, y, width, height);
                  ctx.font = 'bold 14px sans-serif';
                  const textW = ctx.measureText(warnText).width;
                  ctx.fillStyle = 'rgba(245, 158, 11, 0.92)';
                  ctx.fillRect(x, Math.max(0, y - 24), textW + 14, 22);
                  ctx.fillStyle = '#ffffff';
                  ctx.fillText(warnText, x + 7, Math.max(15, y - 8));
                } else {
                  const enrolled = enrolledFacesRef.current.filter(
                    (e) => e.embedding_vector && e.embedding_vector.length === 128
                  );
                  const match = findBestFaceMatch(
                    det.descriptor,
                    enrolled,
                    STRICT_FACE_LOGIN_THRESHOLD,
                    STRICT_FACE_MIN_MARGIN
                  );
                  const isKnown = Boolean(match.matched && match.student);

                  const canScanNow =
                    !isScanningRef.current &&
                    gateStateRef.current === 'closed' &&
                    Date.now() > cooldownUntilRef.current;

                  let labelText = '';
                  let boxColor = '#f43f5e';
                  let bgColor = 'rgba(244, 63, 94, 0.9)';

                  if (isKnown && match.student) {
                    unknownStreakRef.current = 0;
                    if (canScanNow) {
                      if (matchStreakRef.current.userId === match.student.user_id) {
                        matchStreakRef.current.descriptors.push(Array.from(det.descriptor));
                      } else {
                        matchStreakRef.current = {
                          userId: match.student.user_id,
                          descriptors: [Array.from(det.descriptor)],
                        };
                      }
                    }

                    const streakLen = matchStreakRef.current.descriptors.length;
                    if (canScanNow && streakLen < REQUIRED_GATE_STREAK) {
                      boxColor = '#0ea5e9';
                      bgColor = 'rgba(14, 165, 233, 0.92)';
                      labelText = `กำลังยืนยัน (${streakLen}/${REQUIRED_GATE_STREAK}) ${match.student.full_name}`;
                    } else {
                      boxColor = '#10b981';
                      bgColor = 'rgba(16, 185, 129, 0.92)';
                      labelText = `${match.student.full_name} (${Math.round(match.similarityScore * 100)}%)`;
                    }

                    setLiveFaceLabel(labelText);
                    ctx.strokeStyle = boxColor;
                    ctx.lineWidth = 3;
                    ctx.strokeRect(x, y, width, height);
                    ctx.font = 'bold 14px sans-serif';
                    const textW = ctx.measureText(labelText).width;
                    ctx.fillStyle = bgColor;
                    ctx.fillRect(x, Math.max(0, y - 24), textW + 14, 22);
                    ctx.fillStyle = '#ffffff';
                    ctx.fillText(labelText, x + 7, Math.max(15, y - 8));

                    if (canScanNow && streakLen >= REQUIRED_GATE_STREAK) {
                      const avgDesc = averageDescriptors(matchStreakRef.current.descriptors);
                      await verifyDescriptorOnServer(avgDesc, match.student);
                    }
                  } else {
                    matchStreakRef.current = { userId: null, descriptors: [] };
                    if (canScanNow) {
                      unknownStreakRef.current += 1;
                    }
                    labelText = 'ไม่พบใบหน้าในระบบ';
                    setLiveFaceLabel(labelText);
                    ctx.strokeStyle = boxColor;
                    ctx.lineWidth = 3;
                    ctx.strokeRect(x, y, width, height);
                    ctx.font = 'bold 14px sans-serif';
                    const textW = ctx.measureText(labelText).width;
                    ctx.fillStyle = bgColor;
                    ctx.fillRect(x, Math.max(0, y - 24), textW + 14, 22);
                    ctx.fillStyle = '#ffffff';
                    ctx.fillText(labelText, x + 7, Math.max(15, y - 8));

                    if (canScanNow && unknownStreakRef.current >= REQUIRED_GATE_STREAK) {
                      await verifyDescriptorOnServer(Array.from(det.descriptor), null);
                    }
                  }
                }
              } else {
                matchStreakRef.current = { userId: null, descriptors: [] };
                unknownStreakRef.current = 0;
                setLiveFaceLabel(null);
              }
            }
          }
        } catch (err) {
          console.warn('Auto-scan frame error:', err);
        }
      }

      if (!cancelled) {
        timerId = setTimeout(runLoop, 450);
      }
    };

    timerId = setTimeout(runLoop, 450);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [cameraActive, modelsReady]);

  const exportGateLogsCsv = () => {
    const headers = ['เวลาผ่านประตู', 'รหัสคำร้อง', 'ชื่อนักศึกษา', 'ทิศทาง', 'ประเภทการเปิด', 'ความแม่นยำ (%)'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = logs.map((log) => [
      log.gate_opened_at || '',
      log.request_code || '-',
      log.student_name || 'Manual Override',
      log.direction === 'exit' ? 'ขาออก (Exit)' : 'ขากลับ (Return)',
      log.trigger_type === 'ai_auto' ? 'AI Face Scan' : 'Guard Manual',
      log.similarity_score ? `${(log.similarity_score * 100).toFixed(1)}%` : '-',
    ]);
    const csvContent = '\uFEFF' + [headers.map(esc).join(','), ...rows.map((row) => row.map(esc).join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SmartGatePass_GateLogs_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Guard Emergency Manual Override
  const handleManualOverride = async () => {
    if (confirm('ยืนยันเปิดไม้กั้นฉุกเฉินด้วยคำสั่งเจ้าหน้าที่ รปภ. (Manual Release)?')) {
      try {
        const res = await fetch('/api/gate/logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guard_id: user?.id || 'user-guard-gate1',
          }),
        });
        const data = await res.json();
        if (data.success) {
          triggerGateOpen('MANUAL OVERRIDE', '#GUARD-RELEASE');
          await fetchLogs();
        }
      } catch (err) {
        console.error(err);
      }
    }
  };

  if (isLoading || !user || (user.role !== 'admin' && user.role !== 'guard')) {
    return null;
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-4 md:space-y-6 w-full mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between pt-2 gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-slate-900 text-emerald-400 flex items-center justify-center shadow-sm shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base md:text-lg font-bold text-slate-900 leading-tight">
              แผงควบคุม Admin • สแกนใบหน้า & ไม้กั้นอัตโนมัติ
            </h1>
            <p className="text-[11px] md:text-xs text-slate-500">ป้อมยามประตู 1 • วิทยาลัยการอาชีพองครักษ์</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-full border border-emerald-200 text-xs font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>AI Online</span>
          </div>
          <button
            type="button"
            onClick={() => {
              logout();
              router.replace('/login');
            }}
            className="flex items-center gap-1 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-full border border-rose-200 text-xs font-bold transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </div>

      {/* Responsive 2-Column Dashboard on Desktop/Tablet */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Left Column: Camera Scanner & Controls */}
        <div className="space-y-4">
          {/* Auto Direction Status & Camera Control Toolbar */}
          <div className="bg-slate-900 text-white rounded-2xl p-3 shadow-sm border border-slate-800 text-xs space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-300">ทิศทางการผ่าน:</span>
              <span
                className={`px-3 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1.5 border ${
                  detectedDirection === 'exit'
                    ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                    : detectedDirection === 'return'
                    ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-800 text-cyan-300 border-slate-700'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                <span>
                  {detectedDirection === 'exit'
                    ? 'ตรวจพบอัตโนมัติ: ขาออก (Exit)'
                    : detectedDirection === 'return'
                    ? 'ตรวจพบอัตโนมัติ: ขากลับ (Return)'
                    : 'ตรวจจับอัตโนมัติ (ขาออก / ขากลับ)'}
                </span>
              </span>
            </div>

            {/* Camera On/Off Toggle Control */}
            <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    cameraActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                  }`}
                />
                <span className="text-[11px] font-semibold text-slate-300">
                  {cameraActive ? 'กล้องเว็บแคมเปิดใช้งานอยู่' : 'กล้องเว็บแคมปิดอยู่'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => (cameraActive ? stopCamera() : startCamera())}
                className={`px-4 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-sm ${
                  cameraActive
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {cameraActive ? (
                  <>
                    <CameraOff className="w-3.5 h-3.5" />
                    <span>ปิดกล้อง</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-3.5 h-3.5" />
                    <span>เปิดกล้อง</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Part 1: Live Webcam Viewfinder & Target */}
          <div className="bg-slate-900 rounded-3xl p-3 border border-slate-800 shadow-md relative overflow-hidden">
            <div className="aspect-video bg-black rounded-2xl overflow-hidden relative flex items-center justify-center">
              {cameraActive ? (
                <>
                  <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                  <canvas
                    ref={overlayCanvasRef}
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                  />
                </>
              ) : (
                <div className="text-center text-slate-400 text-xs p-4 flex flex-col items-center">
                  <CameraOff className="w-8 h-8 mb-2 opacity-50" />
                  <span className="font-semibold text-slate-300">
                    {cameraError || 'กล้องปิดอยู่'}
                  </span>
                  <span className="text-[11px] text-slate-500 mt-1">
                    กดปุ่ม &quot;เปิดกล้อง&quot; ด้านบนเพื่อเริ่มสแกนใบหน้าอัตโนมัติ
                  </span>
                </div>
              )}

              {/* Holographic Face Frame Target */}
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div
                  className={`w-36 h-48 rounded-[40px] border-2 border-dashed transition-all duration-300 flex items-center justify-center ${
                    gateState === 'open'
                      ? 'border-emerald-400 bg-emerald-500/10 scale-105'
                      : isScanning
                      ? 'border-cyan-400 animate-pulse'
                      : scanResult?.authorized === false
                      ? 'border-rose-500 bg-rose-500/10'
                      : 'border-blue-400/80'
                  }`}
                >
                  <div className="w-4 h-4 border-t-2 border-l-2 border-white absolute top-4 left-4"></div>
                  <div className="w-4 h-4 border-t-2 border-r-2 border-white absolute top-4 right-4"></div>
                  <div className="w-4 h-4 border-b-2 border-l-2 border-white absolute bottom-4 left-4"></div>
                  <div className="w-4 h-4 border-b-2 border-r-2 border-white absolute bottom-4 right-4"></div>

                  {isScanning && (
                    <div className="absolute inset-x-0 h-0.5 bg-cyan-400 shadow-[0_0_15px_#22d3ee] animate-bounce"></div>
                  )}
                </div>
              </div>

              {/* Live Floating Tag */}
              <div className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-black/70 backdrop-blur-md text-white text-[10px] font-mono flex items-center gap-1.5">
                <span className={`w-1.5 h-1.5 rounded-full ${cameraActive ? 'bg-emerald-400 animate-ping' : 'bg-slate-400'}`}></span>
                <span>
                  {!modelsReady
                    ? 'LOADING AI MODEL...'
                    : cameraActive
                    ? liveFaceLabel || 'AUTO-SCAN READY'
                    : 'STANDBY'}
                </span>
              </div>

              {/* Enrolled Faces & Ready Passes Counter */}
              <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-black/70 backdrop-blur-md text-slate-200 text-[10px] font-medium flex items-center gap-2">
                <span>👤 ใบหน้า: {enrolledFaces.filter((e) => e.embedding_vector?.length === 128).length}</span>
                <span className="text-slate-500">|</span>
                <span className="text-emerald-300 font-bold">🎫 พร้อมผ่าน: {gateReadyCount}</span>
              </div>

              {/* Result Alert Pill */}
              {scanResult && (
                <div
                  className={`absolute bottom-2 inset-x-3 p-2.5 rounded-xl text-xs font-bold text-center backdrop-blur-md shadow-lg flex items-center justify-center gap-2 ${
                    scanResult.authorized
                      ? 'bg-emerald-900/90 text-emerald-200 border border-emerald-500'
                      : 'bg-rose-950/90 text-rose-200 border border-rose-500'
                  }`}
                >
                  {scanResult.authorized ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-400" />
                  )}
                  <span>{scanResult.message}</span>
                  {scanResult.similarityScore && (
                    <span className="text-[10px] opacity-80 font-mono">({scanResult.similarityScore}%)</span>
                  )}
                </div>
              )}
            </div>

            {/* Rider Live Trip Mode Link if authorized for exit */}
            {scanResult?.authorized && scanResult.requestId && detectedDirection === 'exit' && (
              <div className="mt-2.5 p-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg flex items-center justify-between animate-fadeIn">
                <div className="flex items-center gap-2">
                  <Navigation className="w-5 h-5 animate-pulse text-emerald-200" />
                  <div className="text-left">
                    <div className="font-bold text-xs">สแกนผ่านเรียบร้อย!</div>
                    <div className="text-[10px] text-emerald-100">อนุญาตผ่านประตูแล้ว • กดเพื่อดูพิกัดการเดินทางสด</div>
                  </div>
                </div>
                <Link
                  href={`/trip/${scanResult.requestId}`}
                  className="px-3 py-1.5 rounded-xl bg-white text-emerald-800 font-bold text-xs shadow-sm hover:bg-emerald-50 active:scale-95 transition-all flex items-center gap-1 shrink-0"
                >
                  <span>เปิดทันที</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}

            {/* Scan Action Button */}
            <div className="mt-3">
              <button
                onClick={() => handleVerifyScan()}
                disabled={isScanning}
                className="w-full py-3 bg-[#0077D7] hover:bg-[#0066CC] active:scale-[0.99] text-white font-bold text-xs rounded-2xl flex items-center justify-center gap-2 shadow-md transition-all"
              >
                <ScanFace className="w-4 h-4" />
                <span>{isScanning ? 'กำลังวิเคราะห์ใบหน้า...' : 'กดสแกนใบหน้าตรวจสิทธิ์ (Scan Face)'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Barrier Gate Simulation & Logs */}
        <div className="space-y-4">
          {/* Part 2: Interactive Virtual Gate Simulator */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#0066CC]" />
                <h3 className="text-xs font-bold text-slate-800">
                  Interactive Virtual Barrier Gate (จำลองไม้กั้น)
                </h3>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                  gateState === 'open'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 animate-pulse'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {gateState === 'open' ? '🟢 ไม้กั้นเปิด (90°)' : '🔴 ไม้กั้นปิด (0°)'}
              </span>
            </div>

            {/* Gate Canvas Animation */}
            <div className="h-44 bg-gradient-to-b from-slate-100 to-slate-200 rounded-2xl relative overflow-hidden border border-slate-300/80 flex items-end justify-center pb-3">
              {/* Street Road Surface */}
              <div className="absolute inset-x-0 bottom-0 h-10 bg-slate-800 border-t-2 border-dashed border-amber-400/80"></div>

              {/* Barrier Housing Post (Base Cabinet) */}
              <div className="relative z-10 flex items-end">
                <div className="w-14 h-28 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-600 rounded-t-xl shadow-lg border-2 border-amber-700 flex flex-col items-center justify-between p-1.5 relative">
                  {/* Traffic LED indicator on cabinet */}
                  <div className="w-4 h-9 bg-slate-900 rounded-md p-1 flex flex-col items-center justify-between">
                    <span
                      className={`w-2 h-2 rounded-full transition-all ${
                        ledStatus === 'red' ? 'bg-rose-500 shadow-[0_0_8px_#f43f5e]' : 'bg-rose-950'
                      }`}
                    ></span>
                    <span
                      className={`w-2 h-2 rounded-full transition-all ${
                        ledStatus === 'green' ? 'bg-emerald-400 shadow-[0_0_8px_#10b981]' : 'bg-emerald-950'
                      }`}
                    ></span>
                  </div>

                  {/* TowerPro SG90 Servo Pivot point */}
                  <div className="w-6 h-6 rounded-full bg-slate-800 border-2 border-white flex items-center justify-center relative">
                    <div className="w-2 h-2 rounded-full bg-amber-400"></div>

                    {/* Barrier Arm (Boom Pole) with Red/White Stripes */}
                    <div
                      style={{
                        transformOrigin: '0% 50%',
                        transform: `rotate(-${gateArmAngle}deg)`,
                        transition: 'transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1)',
                      }}
                      className="absolute left-3 w-48 h-3.5 rounded-r-md border border-slate-700 shadow-md flex overflow-hidden z-20"
                    >
                      {/* Stripes */}
                      <div className="w-8 h-full bg-rose-600"></div>
                      <div className="w-8 h-full bg-white"></div>
                      <div className="w-8 h-full bg-rose-600"></div>
                      <div className="w-8 h-full bg-white"></div>
                      <div className="w-8 h-full bg-rose-600"></div>
                      <div className="w-8 h-full bg-white"></div>
                    </div>
                  </div>

                  <span className="text-[8px] font-mono font-bold text-amber-950 tracking-tighter">OICEC</span>
                </div>
              </div>

              {/* Safety Distance Sensor Indicator */}
              <div className="absolute right-4 bottom-12 bg-white/90 backdrop-blur-md px-2.5 py-1.5 rounded-xl border border-slate-300 text-[10px] font-mono text-slate-700 shadow-xs">
                <span className="text-slate-400 block text-[9px]">HC-SR04 SENSOR:</span>
                <span className="font-bold text-emerald-600">{ultrasonicDistance} cm (ปลอดภัย)</span>
              </div>

              {/* Countdown Toast */}
              {countdown !== null && (
                <div className="absolute top-3 inset-x-0 mx-auto w-max px-3 py-1 bg-slate-900/90 text-white rounded-full text-xs font-bold border border-slate-700 shadow-lg animate-pulse flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" />
                  <span>ไม้กั้นจะปิดลงอัตโนมัติใน {countdown} วินาที...</span>
                </div>
              )}
            </div>

            {/* LCD 16x2 Display Simulation (Green Backlight) */}
            <div className="bg-[#1a3821] text-[#7bfd9a] p-3 rounded-2xl font-mono text-xs border-2 border-[#122818] shadow-inner space-y-1">
              <div className="flex justify-between text-[10px] text-[#4f9c64] border-b border-[#24522e] pb-0.5">
                <span>LCD 1602A (I2C 0x27)</span>
                <span>ESP32 DEV-V1</span>
              </div>
              <p className="tracking-widest font-bold truncate">{lcdLine1.padEnd(16, ' ')}</p>
              <p className="tracking-widest font-bold truncate">{lcdLine2.padEnd(16, ' ')}</p>
            </div>

            {/* Relay Pulse & Hardware Link Status */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-slate-600 flex items-center gap-1">
                  <Zap className={`w-3.5 h-3.5 ${relayPulse ? 'text-amber-500 fill-amber-500' : 'text-slate-400'}`} />
                  <span>Relay Pulse:</span>
                </span>
                <span className={`font-bold ${relayPulse ? 'text-amber-600' : 'text-slate-400'}`}>
                  {relayPulse ? 'ACTIVE (0.5s)' : 'STANDBY'}
                </span>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-slate-600 flex items-center gap-1">
                  <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                  <span>Piezo Buzzer:</span>
                </span>
                <span className="font-bold text-slate-700">
                  {gateState === 'open' ? 'BEEP 1x' : scanResult?.authorized === false ? 'ALARM 3x' : 'QUIET'}
                </span>
              </div>
            </div>

            {/* ESP32 Hardware Integration Box */}
            <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700">การเชื่อมต่อบอร์ด ESP32 จริง:</span>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncToHardware}
                    onChange={(e) => setSyncToHardware(e.target.checked)}
                    className="w-3.5 h-3.5 text-blue-600 rounded"
                  />
                  <span className="text-[11px] text-slate-600 font-medium">ส่งคำสั่งไปยังบอร์ด</span>
                </label>
              </div>

              {syncToHardware && (
                <div className="space-y-2">
                  {/* Mode Switcher: Cloud Sync (Vercel) vs Local LAN IP */}
                  <div className="grid grid-cols-2 gap-1.5 bg-slate-200/70 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setHardwareMode('cloud');
                        setEsp32PingStatus({ checking: false, online: null, text: '' });
                      }}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        hardwareMode === 'cloud'
                          ? 'bg-[#0066CC] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      ☁️ Cloud Sync (Vercel)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHardwareMode('lan');
                        setEsp32PingStatus({ checking: false, online: null, text: '' });
                      }}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        hardwareMode === 'lan'
                          ? 'bg-slate-800 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      📡 Local LAN IP
                    </button>
                  </div>

                  {hardwareMode === 'cloud' ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={gateId}
                        onChange={(e) => setGateId(e.target.value)}
                        placeholder="รหัสประตู เช่น gate1"
                        className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={handlePingEsp32}
                        disabled={esp32PingStatus.checking}
                        className="px-3 py-1.5 bg-[#0066CC] hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer shrink-0"
                      >
                        {esp32PingStatus.checking ? '...' : 'เช็คสถานะ'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={esp32Ip}
                        onChange={(e) => setEsp32Ip(e.target.value)}
                        placeholder="IP บอร์ด ESP32 เช่น 192.168.1.105 หรือ 192.168.4.1"
                        className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setEsp32Ip('192.168.4.1')}
                        className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-[#0066CC] border border-blue-200 rounded-xl text-[11px] font-bold cursor-pointer shrink-0"
                        title="ใช้ IP มาตรฐานของโหมด AP (OICEC_GATE_AP)"
                      >
                        AP Mode
                      </button>
                      <button
                        type="button"
                        onClick={handlePingEsp32}
                        disabled={esp32PingStatus.checking}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer shrink-0"
                      >
                        {esp32PingStatus.checking ? '...' : 'Ping'}
                      </button>
                    </div>
                  )}

                  {esp32PingStatus.text && (
                    <div
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium border ${
                        esp32PingStatus.online === true
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : esp32PingStatus.online === false
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {esp32PingStatus.online === true ? '🟢 ' : esp32PingStatus.online === false ? '🔴 ' : '⏳ '}
                      {esp32PingStatus.text}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Part 3: Guard Control Panel & Real-time Logs */}
          <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800">แผงควบคุมเจ้าหน้าที่ รปภ. (Guard Panel)</h3>
              <span className="text-[10px] text-slate-400">ป้อมยาม 1 วก.องครักษ์</span>
            </div>

            {/* Emergency Manual Release Button */}
            <button
              onClick={handleManualOverride}
              className="w-full py-3 bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white font-bold text-xs rounded-2xl flex items-center justify-center gap-2 shadow-sm transition-all"
            >
              <Unlock className="w-4 h-4" />
              <span>🚨 เปิดไม้กั้นฉุกเฉิน (Emergency Manual Release)</span>
            </button>

            {/* Real-time Exit Logs Table */}
            <div className="pt-2">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-700">ประวัติการผ่านไม้กั้น Real-time (Audit Trail):</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={exportGateLogsCsv}
                    className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={fetchLogs}
                    className="text-[11px] text-[#0066CC] font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>รีเฟรช</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto no-scrollbar">
                {logs.length === 0 ? (
                  <p className="text-center text-slate-400 text-xs py-3">ยังไม่มีประวัติการสแกน</p>
                ) : (
                  logs.map((log) => (
                    <div
                      key={log.id}
                      className="bg-slate-50 rounded-xl p-2.5 border border-slate-100 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-800">
                          {log.student_name || (log.trigger_type === 'guard_manual' ? 'คำสั่งเจ้าหน้าที่ รปภ.' : 'ไม่ระบุนาม')}
                        </span>
                        <p className="text-[10px] text-slate-400">
                          {log.gate_opened_at} • {log.direction === 'exit' ? 'ขาออก' : 'ขากลับ'} •{' '}
                          {log.trigger_type === 'ai_auto' ? 'AI Auto' : 'Manual'}
                        </p>
                      </div>

                      <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold rounded-full">
                        เปิดสำเร็จ ✓
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
