import React, { useEffect, useRef, useState } from 'react';
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import {
  Activity,
  AlertTriangle,
  Award,
  Camera,
  CameraOff,
  CheckCircle2,
  Cpu,
  Ghost,
  PlayCircle,
  Save,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { PLANES } from '../data/anatomyData';
import { AI_POSE_PROTOCOLS } from '../data/scenariosData';
import type { AIPoseEvaluationRecord, PoseLandmark } from '../types/kinesio';
import {
  playClinicalCue,
  speakCoachingCue,
  stopCoachingSpeech,
} from '../utils/audioCoach';
import {
  evaluatePoseFrame,
  generateSimulatedPose,
  LM,
  POSE_CONNECTIONS,
  type LiveBiomechMetrics,
} from '../utils/poseScoring';

interface AIPoseLabProps {
  initialProtocolId?: string;
  soundEnabled: boolean;
  onSaveRecord: (record: AIPoseEvaluationRecord) => void;
  onCompleteMotionExam: (avgScore: number, mode: 'webcam' | 'simulated') => void;
  onLogTrace: (category: 'AI评分' | '体感考核', detail: string) => void;
  onAnnounce: (msg: string) => void;
}

type InputMode = 'simulated' | 'webcam';

const HOLD_REQUIRED_SEC = 1.8;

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

/**
 * Draws an adaptive translucent Ghost Target Pose anchored directly onto the user's live shoulders & scale!
 */
function drawGhostTargetOverlay(
  ctx: CanvasRenderingContext2D,
  protocolId: string,
  ls: { x: number; y: number },
  rs: { x: number; y: number },
  re: { x: number; y: number },
  midHip: { x: number; y: number },
  inZone: boolean
) {
  const upperLen = Math.max(58, Math.min(135, Math.hypot(re.x - rs.x, re.y - rs.y) || 88));
  const foreLen = upperLen * 0.92;
  const shoulderSpan = Math.max(70, Math.hypot(ls.x - rs.x, ls.y - rs.y));
  const trunkLen = Math.max(95, Math.hypot((ls.x + rs.x) / 2 - midHip.x, (ls.y + rs.y) / 2 - midHip.y));

  ctx.save();
  ctx.setLineDash([7, 5]);
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.strokeStyle = inZone ? 'rgba(16, 185, 129, 0.72)' : 'rgba(45, 212, 191, 0.56)';
  ctx.fillStyle = inZone ? 'rgba(16, 185, 129, 0.9)' : 'rgba(45, 212, 191, 0.85)';

  const drawLimb = (p0: { x: number; y: number }, p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    [p1, p2].forEach((pt) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
      ctx.fill();
    });
  };

  if (protocolId === 'ai-shoulder-abduction') {
    // Ideal 120° right shoulder abduction (arm extends toward left of screen in mirrored/front view)
    const rad = (120 * Math.PI) / 180;
    const dir = rs.x <= ls.x ? -1 : 1;
    const gElbow = { x: rs.x + dir * Math.sin(rad) * upperLen, y: rs.y + Math.cos(rad) * upperLen };
    const gWrist = { x: gElbow.x + dir * Math.sin(rad) * foreLen, y: gElbow.y + Math.cos(rad) * foreLen };
    drawLimb(rs, gElbow, gWrist);
  } else if (protocolId === 'ai-elbow-flexion') {
    const dir = rs.x <= ls.x ? -1 : 1;
    const gElbow = { x: rs.x + dir * 10, y: rs.y + upperLen };
    const flexRad = (115 * Math.PI) / 180;
    const gWrist = {
      x: gElbow.x + dir * Math.sin(flexRad) * foreLen,
      y: gElbow.y + Math.cos(flexRad) * foreLen,
    };
    drawLimb(rs, gElbow, gWrist);
  } else if (protocolId === 'ai-trunk-lateral') {
    const tiltRad = (26 * Math.PI) / 180;
    const gMidSh = {
      x: midHip.x - Math.sin(tiltRad) * trunkLen,
      y: midHip.y - Math.cos(tiltRad) * trunkLen,
    };
    const gLS = { x: gMidSh.x + (shoulderSpan / 2) * Math.cos(tiltRad), y: gMidSh.y - (shoulderSpan / 2) * Math.sin(tiltRad) };
    const gRS = { x: gMidSh.x - (shoulderSpan / 2) * Math.cos(tiltRad), y: gMidSh.y + (shoulderSpan / 2) * Math.sin(tiltRad) };
    ctx.beginPath();
    ctx.moveTo(midHip.x, midHip.y);
    ctx.lineTo(gMidSh.x, gMidSh.y);
    ctx.moveTo(gLS.x, gLS.y);
    ctx.lineTo(gRS.x, gRS.y);
    ctx.stroke();
  } else if (protocolId === 'ai-archery-synergy') {
    // Left arm straight horizontal (~92°), right arm abducted & bent drawing bowstring
    const dirL = ls.x >= rs.x ? 1 : -1;
    const dirR = -dirL;
    const gLElbow = { x: ls.x + dirL * upperLen, y: ls.y - 4 };
    const gLWrist = { x: gLElbow.x + dirL * foreLen, y: gLElbow.y - 4 };
    drawLimb(ls, gLElbow, gLWrist);

    const gRElbow = { x: rs.x + dirR * upperLen * 0.95, y: rs.y - 4 };
    const gRWrist = { x: gRElbow.x - dirR * foreLen * 0.72, y: gRElbow.y - 12 };
    drawLimb(rs, gRElbow, gRWrist);
  }

  ctx.restore();
}

export const AIPoseLab: React.FC<AIPoseLabProps> = ({
  initialProtocolId,
  soundEnabled,
  onSaveRecord,
  onCompleteMotionExam,
  onLogTrace,
  onAnnounce,
}) => {
  const [protocolId, setProtocolId] = useState<string>(
    initialProtocolId && AI_POSE_PROTOCOLS.some((p) => p.id === initialProtocolId)
      ? initialProtocolId
      : AI_POSE_PROTOCOLS[0].id
  );
  const [inputMode, setInputMode] = useState<InputMode>('simulated');
  const [injectCompensation, setInjectCompensation] = useState<boolean>(false);
  const [showGhostOverlay, setShowGhostOverlay] = useState<boolean>(true);
  const [voiceCoachEnabled, setVoiceCoachEnabled] = useState<boolean>(false);

  // 4-Stage Interactive Motion Exam Mode (Kinect-style Gamified Assessment!)
  const [examMode, setExamMode] = useState<boolean>(false);
  const [examStageIdx, setExamStageIdx] = useState<number>(0);
  const [examScores, setExamScores] = useState<number[]>([]);
  const [examFinished, setExamFinished] = useState<boolean>(false);

  const [repCount, setRepCount] = useState<number>(0);
  const [holdSecDisplay, setHoldSecDisplay] = useState<number>(0);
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
  const showGhostRef = useRef(showGhostOverlay);
  const voiceRef = useRef(voiceCoachEnabled);
  const soundRef = useRef(soundEnabled);
  const examModeRef = useRef(examMode);
  const examStageRef = useRef(examStageIdx);
  const examScoresRef = useRef(examScores);

  // Hold-ring & Rep state machine refs
  const holdAccumSecRef = useRef<number>(0);
  const repCooldownUntilRef = useRef<number>(0);
  const lastTickTimeRef = useRef<number>(performance.now());

  useEffect(() => {
    if (initialProtocolId && AI_POSE_PROTOCOLS.some((p) => p.id === initialProtocolId)) {
      setProtocolId(initialProtocolId);
    }
  }, [initialProtocolId]);

  useEffect(() => {
    protocolRef.current = protocol;
    setPeakAngle(0);
    setHoldSecDisplay(0);
    holdAccumSecRef.current = 0;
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

  useEffect(() => {
    showGhostRef.current = showGhostOverlay;
  }, [showGhostOverlay]);

  useEffect(() => {
    voiceRef.current = voiceCoachEnabled;
    if (!voiceCoachEnabled) stopCoachingSpeech();
  }, [voiceCoachEnabled]);

  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    examModeRef.current = examMode;
  }, [examMode]);

  useEffect(() => {
    examStageRef.current = examStageIdx;
  }, [examStageIdx]);

  useEffect(() => {
    examScoresRef.current = examScores;
  }, [examScores]);

  const emaAngleRef = useRef<number | null>(null);
  const angleHistoryRef = useRef<number[]>([]);
  const trunkHistoryRef = useRef<number[]>([]);
  const inZoneFramesRef = useRef<number>(0);
  const totalFramesRef = useRef<number>(0);

  const startFourStageExam = () => {
    setExamMode(true);
    setExamFinished(false);
    setExamStageIdx(0);
    setExamScores([]);
    setRepCount(0);
    setInjectCompensation(false);
    setProtocolId(AI_POSE_PROTOCOLS[0].id);
    holdAccumSecRef.current = 0;
    repCooldownUntilRef.current = performance.now() + 800;
    playClinicalCue('click', soundEnabled);
    speakCoachingCue(
      '已进入四关体感规范化考核，第一关，肩关节外展，请跟随幽灵模板抬起右臂并保持两秒',
      voiceCoachEnabled,
      500
    );
    onLogTrace('体感考核', `启动 4 关体感连闯考核（${inputMode === 'webcam' ? '真实摄像头' : '虚拟传感器流'}）`);
    onAnnounce('已启动 4 关体感规范化考核！');
  };

  const exitFourStageExam = () => {
    setExamMode(false);
    setExamFinished(false);
    stopCoachingSpeech();
  };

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

    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        });
      } catch {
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

    lastVideoTimeRef.current = -1;
    lastLandmarksRef.current = null;
    setInputMode('webcam');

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

      if (!streamRef.current) return;

      setWebcamStatus('active');
      setWebcamMessage(
        '端侧 MediaPipe 33 点实时姿态追踪已就绪！跟随画面中的半透明青绿「幽灵模板」摆出动作并保持约 2 秒即可达标计数。'
      );
      onLogTrace('AI评分', '成功启用端侧真实摄像头 MediaPipe 33 点姿态追踪');
      onAnnounce('摄像头与端侧 AI 姿态识别已就绪');
    } catch (modelErr) {
      modelReadyRef.current = false;
      const reason = modelErr instanceof Error ? modelErr.message : '姿态模型初始化异常';
      setWebcamStatus('error');
      setWebcamMessage(
        `摄像头画面已开启，但端侧 AI 模型加载未完成（${reason}）。请检查网络连接或切换回虚拟传感器流。`
      );
    }
  };

  useEffect(() => {
    return () => {
      stopCoachingSpeech();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (landmarkerRef.current) {
        landmarkerRef.current.close();
        landmarkerRef.current = null;
      }
    };
  }, []);

  // Main Real-time Video + Inference + Ghost Overlay + Hold Ring + Oscilloscope Loop
  useEffect(() => {
    let rafId = 0;
    const t0 = performance.now();
    lastTickTimeRef.current = t0;
    let lastUiCommit = 0;
    let frameCount = 0;
    let fpsWindowStart = performance.now();

    const drawCanvasFrame = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      landmarks: PoseLandmark[] | null,
      liveMetrics: LiveBiomechMetrics | null,
      isSimulated: boolean,
      holdRatio: number
    ) => {
      ctx.clearRect(0, 0, w, h);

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

          ctx.save();
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(video, w - drawX - drawW, drawY, drawW, drawH);
          ctx.restore();

          ctx.fillStyle = 'rgba(8, 16, 30, 0.16)';
          ctx.fillRect(0, 0, w, h);
        }
      }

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
      const re = toPx(landmarks[LM.RIGHT_ELBOW]);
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

      // 0. Adaptive Ghost Target Pose Overlay (Industry-standard telerehab guidance!)
      if (showGhostRef.current) {
        drawGhostTargetOverlay(
          ctx,
          protocolRef.current.id,
          ls,
          rs,
          re,
          midHip,
          liveMetrics.inTargetZone && liveMetrics.compensationAlerts.length === 0
        );
      }

      // 1. Vertical Gravity Plumb Line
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

      if (liveMetrics.shoulderTiltDeg > 6.5) {
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(ls.x, ls.y);
        ctx.lineTo(rs.x, rs.y);
        ctx.stroke();
      }
      ctx.restore();

      // 2. Skeletal Bones
      ctx.lineCap = 'round';
      POSE_CONNECTIONS.forEach(([aIdx, bIdx]) => {
        const lmA = landmarks[aIdx];
        const lmB = landmarks[bIdx];
        if ((lmA.visibility ?? 1) < 0.28 || (lmB.visibility ?? 1) < 0.28) return;
        const a = toPx(lmA);
        const b = toPx(lmB);
        ctx.strokeStyle =
          liveMetrics.inTargetZone && liveMetrics.compensationAlerts.length === 0
            ? 'rgba(52, 211, 153, 0.92)'
            : 'rgba(56, 189, 248, 0.88)';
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
      let pB = re;
      if (curProto.id === 'ai-elbow-flexion') {
        pivot = re;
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

      const labelX = Math.max(54, Math.min(w - 72, pivot.x - 48));
      const labelY = Math.max(48, Math.min(h - 54, pivot.y - 24));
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

      // 4. Keypoint Nodes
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

      // 5. Circular Hold-Progress Ring (Bottom-Right corner inside canvas)
      const ringX = w - 54;
      const ringY = h - (liveMetrics.compensationAlerts.length > 0 ? 84 : 46);
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.beginPath();
      ctx.arc(ringX, ringY, 30, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(ringX, ringY, 24, 0, Math.PI * 2);
      ctx.stroke();

      if (holdRatio > 0.02) {
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ringX, ringY, 24, -Math.PI / 2, -Math.PI / 2 + holdRatio * Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = holdRatio > 0.02 ? '#34d399' : '#cbd5e1';
      ctx.font = '700 11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(holdRatio * 100)}%`, ringX, ringY - 4);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 9px system-ui, sans-serif';
      ctx.fillText('保持达标', ringX, ringY + 9);
      ctx.restore();

      // 6. Compensation Warning Banner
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
      const dtSec = Math.min(0.1, Math.max(0.001, (now - lastTickTimeRef.current) / 1000));
      lastTickTimeRef.current = now;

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
              // Ignore transient frame jitter
            }
          }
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

        // Hold-Ring & Rep Counter State Machine
        const cleanHold =
          smoothedMetrics.inTargetZone &&
          smoothedMetrics.compensationAlerts.length === 0 &&
          now >= repCooldownUntilRef.current;

        if (cleanHold) {
          holdAccumSecRef.current = Math.min(HOLD_REQUIRED_SEC, holdAccumSecRef.current + dtSec);
          if (holdAccumSecRef.current >= HOLD_REQUIRED_SEC) {
            holdAccumSecRef.current = 0;
            repCooldownUntilRef.current = now + 2200;
            playClinicalCue('rep', soundRef.current);
            setRepCount((c) => c + 1);

            if (examModeRef.current) {
              const curStage = examStageRef.current;
              const stageScore = Math.max(78, smoothedMetrics.totalScore);
              const nextScores = [...examScoresRef.current, stageScore];
              setExamScores(nextScores);

              if (curStage < AI_POSE_PROTOCOLS.length - 1) {
                const nextIdx = curStage + 1;
                setExamStageIdx(nextIdx);
                setProtocolId(AI_POSE_PROTOCOLS[nextIdx].id);
                speakCoachingCue(
                  `第${curStage + 1}关通过！进入下一关，${AI_POSE_PROTOCOLS[nextIdx].title.split('·')[0]}`,
                  voiceRef.current,
                  400
                );
                onAnnounce(`体感考核第 ${curStage + 1} 关通过！得分 ${stageScore} 分`);
              } else {
                const avg = Math.round(
                  nextScores.reduce((s, v) => s + v, 0) / nextScores.length
                );
                setExamFinished(true);
                setExamMode(false);
                playClinicalCue('success', soundRef.current);
                speakCoachingCue(
                  `恭喜全部四关体感规范化考核通关，综合平均分${avg}分`,
                  voiceRef.current,
                  400
                );
                onCompleteMotionExam(avg, inputModeRef.current);
                onAnnounce(`四关体感规范化考核全部通关，综合均分 ${avg} 分！`);
              }
            } else {
              speakCoachingCue(
                `太棒了，完成一次规范动作，综合得分${smoothedMetrics.totalScore}分`,
                voiceRef.current,
                1600
              );
            }
          }
        } else {
          holdAccumSecRef.current = Math.max(0, holdAccumSecRef.current - dtSec * 1.4);
          if (voiceRef.current) {
            if (smoothedMetrics.compensationAlerts.length > 0) {
              speakCoachingCue('注意检测到姿态代偿，请挺直腰背并沉肩', true, 4200);
            } else if (smoothedMetrics.primaryAngleDeg < protocolRef.current.targetMinDeg - 14) {
              speakCoachingCue('请继续平稳抬高到幽灵模板位置', true, 4800);
            }
          }
        }
      }

      const holdRatio = Math.max(0, Math.min(1, holdAccumSecRef.current / HOLD_REQUIRED_SEC));

      const overlay = overlayCanvasRef.current;
      if (overlay) {
        const ctx = overlay.getContext('2d');
        if (ctx) {
          drawCanvasFrame(
            ctx,
            overlay.width,
            overlay.height,
            landmarks,
            smoothedMetrics,
            isSim,
            holdRatio
          );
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
        setHoldSecDisplay(Number(holdAccumSecRef.current.toFixed(1)));
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [onAnnounce, onCompleteMotionExam]);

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
    playClinicalCue('success', soundEnabled);
    setSavedToast(`已保存【${protocol.title}】评分快照（${rec.totalScore} 分）至学情报告！`);
    onAnnounce(`已保存 AI 动作评分快照，综合得分 ${rec.totalScore} 分。`);
    window.setTimeout(() => setSavedToast(''), 4000);
  };

  const planeMeta = PLANES[protocol.plane];

  return (
    <div className="ai-lab-layout">
      {/* Top Privacy + Controls + Protocol Selector */}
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
            <button
              type="button"
              className={`secondary-action-btn ${showGhostOverlay ? 'is-toggle-on' : ''}`}
              aria-pressed={showGhostOverlay}
              onClick={() => setShowGhostOverlay((v) => !v)}
            >
              <Ghost size={15} aria-hidden="true" />
              幽灵引导模板 {showGhostOverlay ? '开' : '关'}
            </button>

            <button
              type="button"
              className={`secondary-action-btn ${voiceCoachEnabled ? 'is-toggle-on' : ''}`}
              aria-pressed={voiceCoachEnabled}
              onClick={() => setVoiceCoachEnabled((v) => !v)}
            >
              {voiceCoachEnabled ? (
                <Volume2 size={15} aria-hidden="true" />
              ) : (
                <VolumeX size={15} aria-hidden="true" />
              )}
              语音私教 {voiceCoachEnabled ? '开' : '关'}
            </button>

            {examMode ? (
              <button type="button" className="danger-outline-btn" onClick={exitFourStageExam}>
                退出体感连闯考核
              </button>
            ) : (
              <button
                type="button"
                className="exam-cta-btn"
                onClick={startFourStageExam}
              >
                <PlayCircle size={15} aria-hidden="true" />
                4 关体感连闯考核
              </button>
            )}

            {inputMode === 'webcam' ? (
              <button type="button" className="danger-outline-btn" onClick={stopWebcam}>
                <CameraOff size={15} aria-hidden="true" />
                关闭摄像头
              </button>
            ) : (
              <button
                type="button"
                className="primary-action-btn primary-action-btn--inline"
                disabled={webcamStatus === 'loading'}
                onClick={startWebcamAI}
              >
                <Camera size={15} aria-hidden="true" />
                {webcamStatus === 'loading' ? '启动中...' : '开启真实摄像头'}
              </button>
            )}
          </div>
        </div>

        {/* 4-Stage Interactive Motion Exam Progress Strip */}
        {examMode && (
          <div className="exam-banner" role="status">
            <div className="exam-banner-left">
              <Award size={17} aria-hidden="true" />
              <div>
                <strong>
                  体感规范化连闯考核 · 第 {examStageIdx + 1} / {AI_POSE_PROTOCOLS.length} 关：
                  {protocol.title.split('·')[0].trim()}
                </strong>
                <span>
                  请跟随青绿色幽灵模板完成动作并无代偿保持 {HOLD_REQUIRED_SEC}s（当前保持 {holdSecDisplay}s）
                </span>
              </div>
            </div>
            <div className="exam-dots">
              {AI_POSE_PROTOCOLS.map((p, i) => (
                <span
                  key={p.id}
                  className={`exam-step-pill ${
                    i < examStageIdx ? 'is-done' : i === examStageIdx ? 'is-current' : ''
                  }`}
                >
                  {i + 1}. {p.title.split('·')[0].trim()}
                </span>
              ))}
            </div>
          </div>
        )}

        {examFinished && (
          <div className="exam-banner exam-banner--done" role="status">
            <div className="exam-banner-left">
              <Award size={18} aria-hidden="true" />
              <div>
                <strong>
                  🎉 恭喜通关全部 4 关 AI 体感规范化考核！综合均分：
                  {examScores.length > 0
                    ? Math.round(examScores.reduce((a, b) => a + b, 0) / examScores.length)
                    : 90}{' '}
                  分（已自动记入学情报告与实验过程日志）
                </strong>
              </div>
            </div>
            <button type="button" className="secondary-action-btn" onClick={startFourStageExam}>
              再测一轮
            </button>
          </div>
        )}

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
                disabled={examMode}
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
              aria-label={`实时骨骼关键点、幽灵引导模板与角度评分视图：${protocol.title}`}
            />

            <div className="ai-canvas-hud-top">
              <span className="ai-badge-live">
                <Cpu size={13} aria-hidden="true" />
                {inputMode === 'webcam'
                  ? engineBadge
                  : 'AI 虚拟受试者传感器流（零摄像头演示）'}
              </span>
              <span className="ai-badge-fps mono-num">
                达标计数 {repCount} 次 · {fpsDisplay} FPS
              </span>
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
                  <span>规范达标计数</span>
                  <strong className="mono-num">{repCount} 次</strong>
                </div>
                <div>
                  <span>躯干/肩倾角</span>
                  <strong className="mono-num">
                    {metrics.trunkLeanDeg.toFixed(0)}° / {metrics.shoulderTiltDeg.toFixed(0)}°
                  </strong>
                </div>
              </div>
            </div>
          </div>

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
