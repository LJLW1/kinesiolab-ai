import React, { useEffect, useRef, useState } from 'react';
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import {
  Activity,
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Cpu,
  Save,
  ShieldCheck,
  Sparkles,
  Waves,
} from 'lucide-react';
import { PLANES } from '../data/anatomyData';
import { AI_POSE_PROTOCOLS } from '../data/scenariosData';
import type { AIPoseEvaluationRecord, PoseLandmark } from '../types/kinesio';
import {
  evaluatePoseFrame,
  generateSimulatedPose,
  LM,
  POSE_CONNECTIONS,
  type LiveBiomechMetrics,
} from '../utils/poseScoring';

interface AIPoseLabProps {
  initialProtocolId?: string;
  onSaveRecord: (record: AIPoseEvaluationRecord) => void;
  onAnnounce: (msg: string) => void;
}

type InputMode = 'simulated' | 'webcam';

const INITIAL_METRICS: LiveBiomechMetrics = {
  primaryAngleDeg: 0,
  secondaryAngleDeg: 0,
  trunkLeanDeg: 0,
  shoulderTiltDeg: 0,
  inTargetZone: false,
  compensationAlerts: [],
  romScore: 0,
  compensationScore: 100,
  stabilityScore: 100,
  holdScore: 0,
  totalScore: 0,
  clinicalFeedback: '等待姿态流输入...',
};

function describeCameraError(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: string }).name);
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return '浏览器或 macOS 系统拒绝了摄像头权限（请点击地址栏左侧图标允许摄像头，并检查「系统设置 → 隐私与安全性 → 摄像头」已勾选当前浏览器）';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return '未检测到可用的摄像头硬件设备';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return '摄像头正被其他软件（如会议/聊天软件）占用，请关闭后重试';
    }
    if (name === 'OverconstrainedError') {
      return '摄像头分辨率参数不匹配';
    }
  }
  return err instanceof Error ? err.message : '摄像头初始化失败';
}

async function createPoseLandmarkerWithFallback(
  onProgress: (msg: string) => void
): Promise<{ landmarker: PoseLandmarker; sourceLabel: string }> {
  const isHttp =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:');

  // 1. Check whether local offline mediapipe assets are served alongside the app
  let useLocal = false;
  if (isHttp) {
    try {
      const probe = await fetch('./mediapipe/pose_landmarker_lite.task', { method: 'HEAD' });
      useLocal = probe.ok;
    } catch {
      useLocal = false;
    }
  }

  const wasmSources = useLocal
    ? [
        './mediapipe/wasm',
        'https://kinesiolab-ai.netlify.app/mediapipe/wasm',
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm',
      ]
    : [
        'https://kinesiolab-ai.netlify.app/mediapipe/wasm',
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm',
      ];

  const modelSources = useLocal
    ? [
        './mediapipe/pose_landmarker_lite.task',
        'https://kinesiolab-ai.netlify.app/mediapipe/pose_landmarker_lite.task',
        'https://cdn.jsdelivr.net/gh/LJLW1/kinesiolab-ai@main/public/mediapipe/pose_landmarker_lite.task',
        'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
      ]
    : [
        'https://kinesiolab-ai.netlify.app/mediapipe/pose_landmarker_lite.task',
        'https://cdn.jsdelivr.net/gh/LJLW1/kinesiolab-ai@main/public/mediapipe/pose_landmarker_lite.task',
        'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
      ];

  let lastError: unknown = null;

  for (let i = 0; i < wasmSources.length; i++) {
    const wasmRoot = wasmSources[i];
    const isLocalWasm = wasmRoot.startsWith('./');
    const sourceTag = isLocalWasm ? '本地同源引擎' : '云端 CDN 引擎';
    try {
      onProgress(`摄像头画面已开启 · 正在初始化 MediaPipe ${sourceTag}...`);
      const fileset = await FilesetResolver.forVisionTasks(wasmRoot);

      const candidateModels = isLocalWasm ? [modelSources[0]] : modelSources;
      for (const modelPath of candidateModels) {
        // Try GPU first, seamlessly fall back to CPU if WebGL delegate fails
        for (const delegate of ['GPU', 'CPU'] as const) {
          try {
            const landmarker = await PoseLandmarker.createFromOptions(fileset, {
              baseOptions: {
                modelAssetPath: modelPath,
                delegate,
              },
              runningMode: 'VIDEO',
              numPoses: 1,
              minPoseDetectionConfidence: 0.4,
              minPosePresenceConfidence: 0.4,
              minTrackingConfidence: 0.4,
            });
            return {
              landmarker,
              sourceLabel: `${sourceTag} · ${delegate}`,
            };
          } catch (delegateErr) {
            lastError = delegateErr;
            if (delegate === 'GPU') {
              onProgress(`摄像头画面已开启 · GPU 代理不可用，自动切换至 CPU 端侧推理...`);
            }
          }
        }
      }
    } catch (srcErr) {
      lastError = srcErr;
    }
  }

  throw lastError ?? new Error('MediaPipe 姿态模型加载失败');
}

export const AIPoseLab: React.FC<AIPoseLabProps> = ({
  initialProtocolId,
  onSaveRecord,
  onAnnounce,
}) => {
  const [protocolId, setProtocolId] = useState<string>(
    initialProtocolId && AI_POSE_PROTOCOLS.some((p) => p.id === initialProtocolId)
      ? initialProtocolId
      : AI_POSE_PROTOCOLS[0].id
  );
  const [inputMode, setInputMode] = useState<InputMode>('simulated');
  const [injectCompensation, setInjectCompensation] = useState<boolean>(false);
  const [webcamStatus, setWebcamStatus] = useState<'idle' | 'loading' | 'active' | 'error'>('idle');
  const [webcamMessage, setWebcamMessage] = useState<string>('');
  const [engineBadge, setEngineBadge] = useState<string>('MediaPipe 33-Keypoint 实时推理');
  const [metrics, setMetrics] = useState<LiveBiomechMetrics>(INITIAL_METRICS);
  const [peakAngle, setPeakAngle] = useState<number>(0);
  const [savedToast, setSavedToast] = useState<string>('');
  const [fpsDisplay, setFpsDisplay] = useState<number>(60);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const modelReadyRef = useRef<boolean>(false);
  const lastVideoTimeRef = useRef<number>(-1);
  const lastTimestampMsRef = useRef<number>(0);
  const lastLandmarksRef = useRef<{ pts: PoseLandmark[]; seenAt: number } | null>(null);

  const protocol = AI_POSE_PROTOCOLS.find((p) => p.id === protocolId) ?? AI_POSE_PROTOCOLS[0];
  const protocolRef = useRef(protocol);
  const injectCompRef = useRef(injectCompensation);
  const inputModeRef = useRef(inputMode);

  useEffect(() => {
    if (initialProtocolId && AI_POSE_PROTOCOLS.some((p) => p.id === initialProtocolId)) {
      setProtocolId(initialProtocolId);
    }
  }, [initialProtocolId]);

  useEffect(() => {
    protocolRef.current = protocol;
    setPeakAngle(0);
    angleHistoryRef.current = [];
    trunkHistoryRef.current = [];
    inZoneFramesRef.current = 0;
    totalFramesRef.current = 0;
    emaAngleRef.current = null;
  }, [protocol]);

  useEffect(() => {
    injectCompRef.current = injectCompensation;
  }, [injectCompensation]);

  useEffect(() => {
    inputModeRef.current = inputMode;
  }, [inputMode]);

  const emaAngleRef = useRef<number | null>(null);
  const angleHistoryRef = useRef<number[]>([]);
  const trunkHistoryRef = useRef<number[]>([]);
  const inZoneFramesRef = useRef<number>(0);
  const totalFramesRef = useRef<number>(0);

  const stopWebcam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    lastVideoTimeRef.current = -1;
    lastLandmarksRef.current = null;
    setWebcamStatus('idle');
    setWebcamMessage('');
    setInputMode('simulated');
  };

  const startWebcamAI = async () => {
    if (typeof window === 'undefined') return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setWebcamStatus('error');
      setWebcamMessage(
        window.location.protocol === 'file:'
          ? '当前浏览器禁止在本地文件（file://）下调用摄像头。请改用 Chrome/Edge 打开，或直接访问在线 HTTPS 演示链接！'
          : '当前浏览器环境未提供摄像头接口（需在 HTTPS 或 localhost 安全上下文下访问）。你仍可使用下方「AI 虚拟受试者传感器流」完整体验全部评分算法。'
      );
      return;
    }

    setWebcamStatus('loading');
    setWebcamMessage('正在向浏览器申请摄像头权限（画面全程留在本地，绝不上传服务器）...');

    // Step 1: Acquire camera stream FIRST so user sees their live video right away!
    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        });
      } catch {
        // Retry with minimal constraints if ideal resolution/facingMode is rejected
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
    } catch (camErr) {
      setWebcamStatus('error');
      setWebcamMessage(`无法打开摄像头：${describeCameraError(camErr)}。`);
      return;
    }

    streamRef.current = stream;

    try {
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await new Promise<void>((resolve) => {
          if (video.readyState >= 1 && video.videoWidth > 0) {
            resolve();
            return;
          }
          const onMeta = () => {
            video.removeEventListener('loadedmetadata', onMeta);
            resolve();
          };
          video.addEventListener('loadedmetadata', onMeta);
          window.setTimeout(resolve, 1500);
        });
        await video.play();
      }
    } catch (playErr) {
      stopWebcam();
      setWebcamStatus('error');
      setWebcamMessage(`摄像头视频流播放失败：${describeCameraError(playErr)}。`);
      return;
    }

    // Immediately show live webcam feed while MediaPipe initializes!
    lastVideoTimeRef.current = -1;
    lastLandmarksRef.current = null;
    setInputMode('webcam');

    // Step 2: Load MediaPipe Pose Landmarker (Local offline first -> CDN fallback, GPU -> CPU fallback)
    try {
      if (!landmarkerRef.current) {
        const { landmarker, sourceLabel } = await createPoseLandmarkerWithFallback((msg) => {
          setWebcamMessage(msg);
        });
        landmarkerRef.current = landmarker;
        modelReadyRef.current = true;
        setEngineBadge(`MediaPipe 33点实时追踪 (${sourceLabel})`);
      } else {
        modelReadyRef.current = true;
      }

      // Guard in case user clicked "关闭摄像头" while model was loading
      if (!streamRef.current) return;

      setWebcamStatus('active');
      setWebcamMessage(
        '端侧 MediaPipe 33 点实时姿态追踪已就绪！请面向摄像头保持上半身清晰入镜（坐姿/站姿均可自动适配）。'
      );
      onAnnounce('摄像头与端侧 AI 姿态识别已就绪');
    } catch (modelErr) {
      modelReadyRef.current = false;
      const reason = modelErr instanceof Error ? modelErr.message : '姿态模型初始化异常';
      setWebcamStatus('error');
      setWebcamMessage(
        `摄像头画面已开启，但端侧 AI 模型加载未完成（${reason}）。请检查网络连接或使用本地服务预览；也可关闭摄像头切换回虚拟传感器流。`
      );
    }
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
    };
  }, []);

  // Main Real-time Video + Inference + Skeleton Overlay + Oscilloscope Loop
  useEffect(() => {
    let rafId = 0;
    const t0 = performance.now();
    let lastUiCommit = 0;
    let frameCount = 0;
    let fpsWindowStart = performance.now();

    const drawCanvasFrame = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      landmarks: PoseLandmark[] | null,
      liveMetrics: LiveBiomechMetrics | null,
      isSimulated: boolean
    ) => {
      ctx.clearRect(0, 0, w, h);

      // Compute cover transform so mirrored video & skeleton landmarks align with zero stretching!
      let drawX = 0;
      let drawY = 0;
      let drawW = w;
      let drawH = h;

      if (isSimulated) {
        const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, w * 0.72);
        bgGrad.addColorStop(0, '#10213d');
        bgGrad.addColorStop(1, '#070e1c');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.lineWidth = 1;
        for (let x = 0; x < w; x += 32) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
        for (let y = 0; y < h; y += 32) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#070e1c';
        ctx.fillRect(0, 0, w, h);

        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          const vRatio = video.videoWidth / video.videoHeight;
          const cRatio = w / h;
          if (vRatio > cRatio) {
            drawH = h;
            drawW = h * vRatio;
            drawX = (w - drawW) / 2;
            drawY = 0;
          } else {
            drawW = w;
            drawH = w / vRatio;
            drawX = 0;
            drawY = (h - drawH) / 2;
          }

          // Mirror live webcam horizontally for intuitive mirror feedback
          ctx.save();
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(video, w - drawX - drawW, drawY, drawW, drawH);
          ctx.restore();

          ctx.fillStyle = 'rgba(8, 16, 30, 0.16)';
          ctx.fillRect(0, 0, w, h);
        }
      }

      // If webcam is live but model is still loading or user not yet detected in frame
      if (!landmarks || !liveMetrics) {
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(w * 0.5 - 210, h - 54, 420, 38, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#e0f2fe';
        ctx.font = '600 13px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          modelReadyRef.current
            ? '摄像头已就绪 · 请面向镜头并略微后退，让头部与双肩入镜'
            : '摄像头画面已连接 · 正在加载端侧 AI 姿态引擎...',
          w * 0.5,
          h - 35
        );
        ctx.restore();
        return;
      }

      const toPx = (lm: PoseLandmark) => ({
        x: drawX + (isSimulated ? lm.x : 1 - lm.x) * drawW,
        y: drawY + lm.y * drawH,
      });

      const ls = toPx(landmarks[LM.LEFT_SHOULDER]);
      const rs = toPx(landmarks[LM.RIGHT_SHOULDER]);
      const lhRaw = landmarks[LM.LEFT_HIP];
      const rhRaw = landmarks[LM.RIGHT_HIP];
      const hipsVisible =
        (lhRaw.visibility ?? 1) >= 0.35 &&
        (rhRaw.visibility ?? 1) >= 0.35 &&
        lhRaw.y <= 0.98 &&
        rhRaw.y <= 0.98;

      const lh = hipsVisible ? toPx(lhRaw) : { x: ls.x, y: ls.y + 120 };
      const rh = hipsVisible ? toPx(rhRaw) : { x: rs.x, y: rs.y + 120 };
      const midSh = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
      const midHip = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };

      // 1. Vertical Gravity Plumb Line (Compensation reference)
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle =
        liveMetrics.trunkLeanDeg > 8.5 && protocolRef.current.id !== 'ai-trunk-lateral'
          ? 'rgba(244, 63, 94, 0.92)'
          : 'rgba(148, 163, 184, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(midHip.x, midHip.y + 20);
      ctx.lineTo(midHip.x, midSh.y - 60);
      ctx.stroke();

      // Trunk actual midline
      ctx.setLineDash([]);
      ctx.strokeStyle =
        liveMetrics.trunkLeanDeg > 8.5 && protocolRef.current.id !== 'ai-trunk-lateral'
          ? '#f43f5e'
          : '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(midHip.x, midHip.y);
      ctx.lineTo(midSh.x, midSh.y);
      ctx.stroke();

      // Shoulder horizontal imbalance highlight
      if (liveMetrics.shoulderTiltDeg > 6.5) {
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(ls.x, ls.y);
        ctx.lineTo(rs.x, rs.y);
        ctx.stroke();
      }
      ctx.restore();

      // 2. Skeletal Bones (only draw segments with visible endpoints)
      ctx.lineCap = 'round';
      POSE_CONNECTIONS.forEach(([aIdx, bIdx]) => {
        const lmA = landmarks[aIdx];
        const lmB = landmarks[bIdx];
        if ((lmA.visibility ?? 1) < 0.28 || (lmB.visibility ?? 1) < 0.28) return;
        const a = toPx(lmA);
        const b = toPx(lmB);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.88)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      });

      // 3. Active Goniometer Sector Arc at Primary Joint
      const curProto = protocolRef.current;
      let pivot = rs;
      let pA = rh;
      let pB = toPx(landmarks[LM.RIGHT_ELBOW]);
      if (curProto.id === 'ai-elbow-flexion') {
        pivot = toPx(landmarks[LM.RIGHT_ELBOW]);
        pA = rs;
        pB = toPx(landmarks[LM.RIGHT_WRIST]);
      } else if (curProto.id === 'ai-trunk-lateral') {
        pivot = midHip;
        pA = { x: midHip.x, y: midHip.y - 120 };
        pB = midSh;
      } else if (curProto.id === 'ai-archery-synergy') {
        pivot = ls;
        pA = lh;
        pB = toPx(landmarks[LM.LEFT_ELBOW]);
      }

      const ang1 = Math.atan2(pA.y - pivot.y, pA.x - pivot.x);
      const ang2 = Math.atan2(pB.y - pivot.y, pB.x - pivot.x);
      let diff = ang2 - ang1;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      ctx.save();
      ctx.fillStyle = liveMetrics.inTargetZone
        ? 'rgba(16, 185, 129, 0.34)'
        : 'rgba(6, 182, 212, 0.28)';
      ctx.strokeStyle = liveMetrics.inTargetZone ? '#10b981' : '#22d3ee';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(pivot.x, pivot.y);
      ctx.arc(pivot.x, pivot.y, 42, ang1, ang1 + diff, diff < 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Angle callout pill near joint
      const labelX = Math.max(54, Math.min(w - 72, pivot.x - 48));
      const labelY = Math.max(46, Math.min(h - 54, pivot.y - 24));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = liveMetrics.inTargetZone ? '#10b981' : '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(labelX - 38, labelY - 15, 76, 28, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${liveMetrics.primaryAngleDeg.toFixed(1)}°`, labelX, labelY - 1);
      ctx.restore();

      // 4. Keypoint Nodes + Head Halo (only in simulated mode draw synthetic circle head)
      if (isSimulated) {
        const nose = toPx(landmarks[LM.NOSE]);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(nose.x, nose.y, 22, 0, Math.PI * 2);
        ctx.stroke();
      }

      const keyIds = [
        LM.LEFT_SHOULDER,
        LM.RIGHT_SHOULDER,
        LM.LEFT_ELBOW,
        LM.RIGHT_ELBOW,
        LM.LEFT_WRIST,
        LM.RIGHT_WRIST,
        LM.LEFT_HIP,
        LM.RIGHT_HIP,
        LM.LEFT_KNEE,
        LM.RIGHT_KNEE,
        LM.LEFT_ANKLE,
        LM.RIGHT_ANKLE,
      ];
      keyIds.forEach((id) => {
        const lm = landmarks[id];
        if ((lm.visibility ?? 1) < 0.28) return;
        const pt = toPx(lm);
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      // Compensation Warning Banner inside stage if alerts exist
      if (liveMetrics.compensationAlerts.length > 0) {
        ctx.fillStyle = 'rgba(225, 29, 72, 0.9)';
        ctx.beginPath();
        ctx.roundRect(14, h - 44, w - 28, 32, 8);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 13px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`⚠ 代偿告警：${liveMetrics.compensationAlerts[0]}`, 26, h - 28);
      }
    };

    const drawOscilloscope = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const curProto = protocolRef.current;
      const history = angleHistoryRef.current;
      const trunkHist = trunkHistoryRef.current;
      ctx.clearRect(0, 0, w, h);

      ctx.fillStyle = '#0b1324';
      ctx.fillRect(0, 0, w, h);

      const maxDeg = curProto.id === 'ai-trunk-lateral' ? 50 : 170;
      const mapY = (deg: number) => h - 12 - (Math.min(maxDeg, Math.max(0, deg)) / maxDeg) * (h - 22);

      // Green clinical target corridor
      const yTop = mapY(curProto.targetMaxDeg);
      const yBot = mapY(curProto.targetMinDeg);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
      ctx.fillRect(0, yTop, w, yBot - yTop);

      ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, yTop);
      ctx.lineTo(w, yTop);
      ctx.moveTo(0, yBot);
      ctx.lineTo(w, yBot);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#34d399';
      ctx.font = '600 11px ui-monospace, monospace';
      ctx.fillText(`目标窗 ${curProto.targetMinDeg}°–${curProto.targetMaxDeg}°`, 8, Math.max(12, yTop + 12));

      if (history.length > 1) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        const stepX = w / 120;
        history.forEach((val, idx) => {
          const x = idx * stepX;
          const y = mapY(val);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }

      if (trunkHist.length > 1 && curProto.id !== 'ai-trunk-lateral') {
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.78)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        const stepX = w / 120;
        trunkHist.forEach((val, idx) => {
          const x = idx * stepX;
          const y = mapY(val * 2.2);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      frameCount++;
      if (now - fpsWindowStart >= 800) {
        setFpsDisplay(Math.round((frameCount * 1000) / (now - fpsWindowStart)));
        frameCount = 0;
        fpsWindowStart = now;
      }

      const isSim = inputModeRef.current === 'simulated';
      let landmarks: PoseLandmark[] | null = null;

      if (isSim) {
        landmarks = generateSimulatedPose(
          protocolRef.current.id,
          (now - t0) / 1000,
          injectCompRef.current
        );
      } else {
        const video = videoRef.current;
        if (
          landmarkerRef.current &&
          modelReadyRef.current &&
          video &&
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          video.videoHeight > 0
        ) {
          if (video.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = video.currentTime;
            const ts = Math.max(lastTimestampMsRef.current + 1, Math.round(now));
            lastTimestampMsRef.current = ts;
            try {
              const res = landmarkerRef.current.detectForVideo(video, ts);
              if (res.landmarks && res.landmarks.length > 0) {
                const detected = res.landmarks[0] as PoseLandmark[];
                lastLandmarksRef.current = { pts: detected, seenAt: now };
              }
            } catch {
              // Ignore transient video frame timestamp jitter without breaking video rendering
            }
          }
          // Hold last valid pose briefly (250ms) between 30fps video frames so 60fps canvas never flickers
          if (lastLandmarksRef.current && now - lastLandmarksRef.current.seenAt < 280) {
            landmarks = lastLandmarksRef.current.pts;
          }
        }
      }

      let smoothedMetrics: LiveBiomechMetrics | null = null;

      if (landmarks) {
        const rawMetrics = evaluatePoseFrame(
          landmarks,
          protocolRef.current,
          angleHistoryRef.current,
          totalFramesRef.current > 0 ? inZoneFramesRef.current / totalFramesRef.current : 0
        );

        const smoothed =
          emaAngleRef.current === null
            ? rawMetrics.primaryAngleDeg
            : emaAngleRef.current * 0.72 + rawMetrics.primaryAngleDeg * 0.28;
        emaAngleRef.current = smoothed;

        smoothedMetrics = {
          ...rawMetrics,
          primaryAngleDeg: smoothed,
        };

        angleHistoryRef.current.push(smoothed);
        if (angleHistoryRef.current.length > 120) angleHistoryRef.current.shift();

        trunkHistoryRef.current.push(smoothedMetrics.trunkLeanDeg);
        if (trunkHistoryRef.current.length > 120) trunkHistoryRef.current.shift();

        totalFramesRef.current = Math.min(240, totalFramesRef.current + 1);
        if (smoothedMetrics.inTargetZone) {
          inZoneFramesRef.current = Math.min(totalFramesRef.current, inZoneFramesRef.current + 1);
        } else if (inZoneFramesRef.current > 0 && totalFramesRef.current >= 240) {
          inZoneFramesRef.current = Math.max(0, inZoneFramesRef.current - 0.35);
        }
      }

      // ALWAYS draw canvas every frame (so live webcam feed is NEVER blank or frozen!)
      const overlay = overlayCanvasRef.current;
      if (overlay) {
        const ctx = overlay.getContext('2d');
        if (ctx) {
          drawCanvasFrame(ctx, overlay.width, overlay.height, landmarks, smoothedMetrics, isSim);
        }
      }

      const wave = waveCanvasRef.current;
      if (wave) {
        const wctx = wave.getContext('2d');
        if (wctx) {
          drawOscilloscope(wctx, wave.width, wave.height);
        }
      }

      if (smoothedMetrics && now - lastUiCommit >= 85) {
        lastUiCommit = now;
        setMetrics(smoothedMetrics);
        setPeakAngle((prev) => Math.max(prev, smoothedMetrics.primaryAngleDeg));
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleSaveSnapshot = () => {
    const rec: AIPoseEvaluationRecord = {
      id: `ai-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      protocolId: protocol.id,
      protocolTitle: protocol.title,
      regionId: protocol.regionId,
      mode: inputMode,
      totalScore: metrics.totalScore,
      romScore: metrics.romScore,
      compensationScore: metrics.compensationScore,
      stabilityScore: metrics.stabilityScore,
      holdScore: metrics.holdScore,
      peakAngleDeg: Number(peakAngle.toFixed(1)),
      targetRange: `${protocol.targetMinDeg}°–${protocol.targetMaxDeg}°`,
      compensationAlerts: [...metrics.compensationAlerts],
      feedback: metrics.clinicalFeedback,
    };
    onSaveRecord(rec);
    setSavedToast(`已保存【${protocol.title}】评分快照（${rec.totalScore} 分）至学情报告！`);
    onAnnounce(`已保存 AI 动作评分快照，综合得分 ${rec.totalScore} 分。`);
    window.setTimeout(() => setSavedToast(''), 4000);
  };

  const planeMeta = PLANES[protocol.plane];

  return (
    <div className="ai-lab-layout">
      {/* Top Privacy + Protocol Selector Banner */}
      <div className="studio-card ai-lab-header">
        <div className="ai-lab-header-top">
          <div>
            <div className="privacy-pill">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>端侧本地推理 · 医疗隐私合规（所有视频帧仅在浏览器 WASM/WebGL 处理，绝不上传服务器）</span>
            </div>
            <h2 className="ai-lab-title">AI 实时视觉姿态估计与规范化操作评分实验室</h2>
          </div>

          <div className="ai-source-controls">
            {inputMode === 'webcam' ? (
              <button type="button" className="danger-outline-btn" onClick={stopWebcam}>
                <CameraOff size={15} aria-hidden="true" />
                关闭摄像头（切换虚拟传感器）
              </button>
            ) : (
              <button
                type="button"
                className="primary-action-btn primary-action-btn--inline"
                disabled={webcamStatus === 'loading'}
                onClick={startWebcamAI}
              >
                <Camera size={15} aria-hidden="true" />
                {webcamStatus === 'loading' ? '正在启动摄像头与模型...' : '开启真实摄像头 AI 识别'}
              </button>
            )}
          </div>
        </div>

        {webcamMessage && (
          <div
            className={`ai-status-banner ${
              webcamStatus === 'error' ? 'ai-status-banner--warn' : 'ai-status-banner--ok'
            }`}
          >
            {webcamStatus === 'error' ? (
              <AlertTriangle size={15} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={15} aria-hidden="true" />
            )}
            <span>{webcamMessage}</span>
          </div>
        )}

        {/* 4 Assessment Protocols */}
        <div className="protocol-selector-grid">
          {AI_POSE_PROTOCOLS.map((p) => {
            const active = p.id === protocol.id;
            return (
              <button
                key={p.id}
                type="button"
                className={`protocol-card-btn ${active ? 'is-active' : ''}`}
                onClick={() => setProtocolId(p.id)}
              >
                <div className="protocol-card-top">
                  <strong>{p.title.split('·')[0].trim()}</strong>
                  <span className="mono-num">
                    {p.targetMinDeg}°–{p.targetMaxDeg}°
                  </span>
                </div>
                <span className="protocol-card-sub">{p.subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-Column Telemetry Workspace */}
      <div className="ai-workspace-grid">
        {/* Left: Live Video / Virtual Sensor Canvas + Oscilloscope */}
        <div className="ai-stage-col">
          <div className="ai-canvas-frame">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="webcam-decoder-video"
              aria-hidden="true"
            />
            <canvas
              ref={overlayCanvasRef}
              width={640}
              height={380}
              className="ai-overlay-canvas"
              role="img"
              aria-label={`实时骨骼关键点与角度评分视图：${protocol.title}`}
            />

            <div className="ai-canvas-hud-top">
              <span className="ai-badge-live">
                <Cpu size={13} aria-hidden="true" />
                {inputMode === 'webcam'
                  ? engineBadge
                  : 'AI 虚拟受试者传感器流（零摄像头演示）'}
              </span>
              <span className="ai-badge-fps mono-num">{fpsDisplay} FPS · EMA α=0.28</span>
            </div>

            {inputMode === 'simulated' && (
              <div className="ai-sim-toggle-bar">
                <span className="ai-sim-hint">虚拟受试者工况切换：</span>
                <button
                  type="button"
                  className={`sim-chip ${!injectCompensation ? 'is-active' : ''}`}
                  onClick={() => setInjectCompensation(false)}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  标准规范示范
                </button>
                <button
                  type="button"
                  className={`sim-chip sim-chip--warn ${injectCompensation ? 'is-active' : ''}`}
                  onClick={() => setInjectCompensation(true)}
                >
                  <AlertTriangle size={13} aria-hidden="true" />
                  注入耸肩/歪斜代偿缺陷
                </button>
              </div>
            )}
          </div>

          {/* Real-time Waveform Oscilloscope */}
          <div className="studio-card oscilloscope-card">
            <div className="osc-header">
              <div className="osc-title">
                <Waves size={15} aria-hidden="true" />
                <span>实时关节角时间序列示波器（EMA 低通滤波）</span>
              </div>
              <div className="osc-legend">
                <span className="legend-item">
                  <i className="legend-swatch legend-swatch--cyan" aria-hidden="true" />
                  主关节角
                </span>
                <span className="legend-item">
                  <i className="legend-swatch legend-swatch--green" aria-hidden="true" />
                  临床达标窗
                </span>
                <span className="legend-item">
                  <i className="legend-swatch legend-swatch--rose" aria-hidden="true" />
                  躯干代偿倾角
                </span>
              </div>
            </div>
            <canvas
              ref={waveCanvasRef}
              width={640}
              height={112}
              className="osc-canvas"
              role="img"
              aria-label="实时关节角度与躯干代偿倾角波形图"
            />
          </div>
        </div>

        {/* Right: Explainable 4-Dimension AI Scoring Engine */}
        <aside className="studio-card ai-score-panel" aria-label="可解释 AI 规范化操作评分面板">
          <div className="score-hero-row">
            <div
              className={`score-ring-box ${
                metrics.totalScore >= 85
                  ? 'is-high'
                  : metrics.totalScore >= 70
                    ? 'is-mid'
                    : 'is-low'
              }`}
            >
              <span className="score-ring-num mono-num">{metrics.totalScore}</span>
              <span className="score-ring-label">综合规范分</span>
            </div>

            <div className="score-hero-meta">
              <span
                className="plane-badge-pill"
                style={{
                  backgroundColor: `${planeMeta.color}1a`,
                  color: planeMeta.color,
                  borderColor: `${planeMeta.color}55`,
                }}
              >
                {planeMeta.nameZh}测评
              </span>
              <h3>{protocol.title}</h3>
              <div className="live-telemetry-grid">
                <div>
                  <span>当前关节角</span>
                  <strong className="mono-num">{metrics.primaryAngleDeg.toFixed(1)}°</strong>
                </div>
                <div>
                  <span>本次峰值 ROM</span>
                  <strong className="mono-num">{peakAngle.toFixed(1)}°</strong>
                </div>
                <div>
                  <span>躯干偏斜角</span>
                  <strong className="mono-num">{metrics.trunkLeanDeg.toFixed(1)}°</strong>
                </div>
                <div>
                  <span>双肩倾角差</span>
                  <strong className="mono-num">{metrics.shoulderTiltDeg.toFixed(1)}°</strong>
                </div>
              </div>
            </div>
          </div>

          {/* 4 Weighted Explainable Dimensions */}
          <div className="subscores-box">
            <h4 className="subscores-title">
              <Activity size={14} aria-hidden="true" />
              可解释四维生物力学评分权重
            </h4>
            {[
              { label: 'ROM 活动度达标（权重 40%）', value: metrics.romScore, color: '#0284c7' },
              { label: '无代偿姿态规范（权重 30%）', value: metrics.compensationScore, color: '#0d9488' },
              { label: '运动轨迹平稳度（权重 15%）', value: metrics.stabilityScore, color: '#6366f1' },
              { label: '目标窗保持时长（权重 15%）', value: metrics.holdScore, color: '#d97706' },
            ].map((item) => (
              <div key={item.label} className="subscore-row">
                <div className="subscore-label-row">
                  <span>{item.label}</span>
                  <strong className="mono-num">{item.value} / 100</strong>
                </div>
                <div className="subscore-track">
                  <div
                    className="subscore-fill"
                    style={{ width: `${item.value}%`, backgroundColor: item.color }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Live Clinical Feedback */}
          <div
            className={`monograph-callout ${
              metrics.compensationAlerts.length > 0
                ? 'monograph-callout--warn'
                : 'monograph-callout--clinical'
            }`}
          >
            <div className="callout-head">
              {metrics.compensationAlerts.length > 0 ? (
                <AlertTriangle size={14} aria-hidden="true" />
              ) : (
                <CheckCircle2 size={14} aria-hidden="true" />
              )}
              <span>AI 实时临床评语与动作处方</span>
            </div>
            <p>{metrics.clinicalFeedback}</p>
          </div>

          {/* Algorithm Formula Transparency */}
          <div className="formula-card">
            <div className="formula-label">实时向量夹角解算公式（端侧透明算法）</div>
            <code className="formula-code" lang="en">
              {protocol.formulaLatex}
            </code>
            <p className="formula-rule">{protocol.instruction}</p>
            <p className="formula-rule-sub">代偿监测：{protocol.compensationRule}</p>
          </div>

          <button type="button" className="primary-action-btn" onClick={handleSaveSnapshot}>
            <Save size={15} aria-hidden="true" />
            保存本次 AI 评分快照至课后作业报告
          </button>

          {savedToast && (
            <div className="saved-toast" role="status">
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{savedToast}</span>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
