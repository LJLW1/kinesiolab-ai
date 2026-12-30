import type { AIPoseProtocol, PoseLandmark } from '../types/kinesio';

// MediaPipe Pose 33 Landmark indices
export const LM = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

export const POSE_CONNECTIONS: [number, number][] = [
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.LEFT_KNEE, LM.LEFT_ANKLE],
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  [LM.RIGHT_KNEE, LM.RIGHT_ANKLE],
];

export function computeAngle2D(a: PoseLandmark, b: PoseLandmark, c: PoseLandmark): number {
  const ux = a.x - b.x;
  const uy = a.y - b.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const magU = Math.hypot(ux, uy);
  const magV = Math.hypot(vx, vy);
  if (magU < 1e-5 || magV < 1e-5) return 0;
  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (magU * magV)));
  return (Math.acos(cos) * 180) / Math.PI;
}

export interface LiveBiomechMetrics {
  primaryAngleDeg: number;
  secondaryAngleDeg: number;
  trunkLeanDeg: number;
  shoulderTiltDeg: number;
  inTargetZone: boolean;
  compensationAlerts: string[];
  romScore: number;
  compensationScore: number;
  stabilityScore: number;
  holdScore: number;
  totalScore: number;
  clinicalFeedback: string;
}

export function evaluatePoseFrame(
  landmarks: PoseLandmark[],
  protocol: AIPoseProtocol,
  angleHistory: number[],
  inZoneRatio: number
): LiveBiomechMetrics {
  const ls = landmarks[LM.LEFT_SHOULDER];
  const rs = landmarks[LM.RIGHT_SHOULDER];
  const le = landmarks[LM.LEFT_ELBOW];
  const re = landmarks[LM.RIGHT_ELBOW];
  const lw = landmarks[LM.LEFT_WRIST];
  const rw = landmarks[LM.RIGHT_WRIST];
  const lh = landmarks[LM.LEFT_HIP];
  const rh = landmarks[LM.RIGHT_HIP];

  // Seated laptop framing support: if hips are cropped below frame, synthesize vertical torso reference
  const hipsVisible =
    (lh.visibility ?? 1) >= 0.35 &&
    (rh.visibility ?? 1) >= 0.35 &&
    lh.y <= 0.98 &&
    rh.y <= 0.98;

  const effLH: PoseLandmark = hipsVisible ? lh : { x: ls.x, y: ls.y + 0.32, z: ls.z, visibility: 0.9 };
  const effRH: PoseLandmark = hipsVisible ? rh : { x: rs.x, y: rs.y + 0.32, z: rs.z, visibility: 0.9 };

  const midShoulder = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2, z: 0 };
  const midHip = { x: (effLH.x + effRH.x) / 2, y: (effLH.y + effRH.y) / 2, z: 0 };

  // Trunk lean angle relative to gravity vertical (in degrees); fallback to shoulder-to-nose vertical when seated
  const nose = landmarks[LM.NOSE];
  const trunkLeanDeg = hipsVisible
    ? (Math.atan2(Math.abs(midShoulder.x - midHip.x), Math.max(0.001, midHip.y - midShoulder.y)) *
        180) /
      Math.PI
    : (Math.atan2(Math.abs(nose.x - midShoulder.x), Math.max(0.001, midShoulder.y - nose.y)) *
        180) /
      Math.PI;

  // Shoulder horizontal tilt (elevation asymmetry / shrugging indicator)
  const shoulderTiltDeg =
    (Math.atan2(Math.abs(ls.y - rs.y), Math.max(0.001, Math.abs(ls.x - rs.x))) * 180) / Math.PI;

  let primaryAngleDeg = 0;
  let secondaryAngleDeg = 0;
  const compensationAlerts: string[] = [];

  if (protocol.id === 'ai-shoulder-abduction') {
    // Angle between trunk downward vector (RS -> effRH) and humerus (RS -> RE)
    primaryAngleDeg = computeAngle2D(effRH, rs, re);
    secondaryAngleDeg = computeAngle2D(effLH, ls, le);
    if (trunkLeanDeg > 8.5) {
      compensationAlerts.push(`躯干侧屈代偿 (${trunkLeanDeg.toFixed(1)}° > 8.5°)`);
    }
    if (shoulderTiltDeg > 6.5) {
      compensationAlerts.push(`斜方肌耸肩代偿 (${shoulderTiltDeg.toFixed(1)}° > 6.5°)`);
    }
  } else if (protocol.id === 'ai-elbow-flexion') {
    // Flexion angle = 180° - interior angle at elbow (0° straight, 145° full flexion)
    const interior = computeAngle2D(rs, re, rw);
    primaryAngleDeg = Math.max(0, 180 - interior);
    secondaryAngleDeg = computeAngle2D(effRH, rs, re); // Check upper arm drift
    if (secondaryAngleDeg > 32) {
      compensationAlerts.push(`上臂借力前摆/外飘 (${secondaryAngleDeg.toFixed(1)}°)`);
    }
    if (trunkLeanDeg > 9) {
      compensationAlerts.push(`躯干后仰代偿 (${trunkLeanDeg.toFixed(1)}°)`);
    }
  } else if (protocol.id === 'ai-trunk-lateral') {
    primaryAngleDeg = trunkLeanDeg;
    secondaryAngleDeg = shoulderTiltDeg;
    if (primaryAngleDeg > 38) {
      compensationAlerts.push(`过度侧屈超出生理安全阈值 (${primaryAngleDeg.toFixed(1)}°)`);
    }
  } else {
    // ai-archery-synergy: Left arm abduction ~90° (elbow straight) + Right elbow flexion draw
    const leftAbd = computeAngle2D(effLH, ls, le);
    const leftElbowBend = Math.max(0, 180 - computeAngle2D(ls, le, lw));
    const rightElbowFlex = Math.max(0, 180 - computeAngle2D(rs, re, rw));
    primaryAngleDeg = leftAbd;
    secondaryAngleDeg = rightElbowFlex;
    if (trunkLeanDeg > 7.5) {
      compensationAlerts.push(`射箭核心晃动/躯干偏斜 (${trunkLeanDeg.toFixed(1)}°)`);
    }
    if (leftElbowBend > 28) {
      compensationAlerts.push(`持弓左臂肘部弯曲 (${leftElbowBend.toFixed(0)}° > 28°)`);
    }
    if (rightElbowFlex < 55) {
      compensationAlerts.push(`拉弦侧屈肘后引不足 (${rightElbowFlex.toFixed(0)}° < 55°)`);
    }
  }

  const inTargetZone =
    primaryAngleDeg >= protocol.targetMinDeg && primaryAngleDeg <= protocol.targetMaxDeg;

  // 1. ROM Score (0-100, weight 40%)
  let romScore = 100;
  if (inTargetZone) {
    const distFromIdeal = Math.abs(primaryAngleDeg - protocol.idealDeg);
    const halfSpan = Math.max(10, (protocol.targetMaxDeg - protocol.targetMinDeg) / 2);
    romScore = Math.max(82, 100 - (distFromIdeal / halfSpan) * 16);
  } else {
    const deficit =
      primaryAngleDeg < protocol.targetMinDeg
        ? protocol.targetMinDeg - primaryAngleDeg
        : primaryAngleDeg - protocol.targetMaxDeg;
    romScore = Math.max(20, 82 - deficit * 1.65);
  }

  // Bonus synergy coupling for archery
  if (protocol.id === 'ai-archery-synergy') {
    const drawScore =
      secondaryAngleDeg >= 75 && secondaryAngleDeg <= 135
        ? 100
        : Math.max(35, 100 - Math.abs(secondaryAngleDeg - 105) * 1.2);
    romScore = romScore * 0.55 + drawScore * 0.45;
  }

  // 2. Compensation Control Score (0-100, weight 30%)
  let compensationScore = 100;
  if (protocol.id !== 'ai-trunk-lateral') {
    compensationScore -= Math.max(0, trunkLeanDeg - 5.5) * 4.5;
    compensationScore -= Math.max(0, shoulderTiltDeg - 4.5) * 5.2;
  } else {
    compensationScore -= Math.max(0, primaryAngleDeg - 36) * 4;
  }
  compensationScore = Math.max(25, Math.min(100, compensationScore));

  // 3. Trajectory Stability Score (0-100, weight 15%) from rolling std-dev
  let stabilityScore = 95;
  if (angleHistory.length >= 10) {
    const recent = angleHistory.slice(-24);
    const diffs: number[] = [];
    for (let i = 1; i < recent.length; i++) {
      diffs.push(Math.abs(recent[i] - recent[i - 1]));
    }
    const avgJitter = diffs.reduce((s, v) => s + v, 0) / diffs.length;
    stabilityScore = Math.max(40, Math.min(100, 100 - Math.max(0, avgJitter - 1.1) * 11));
  }

  // 4. Target Zone Hold Score (0-100, weight 15%)
  const holdScore = Math.max(30, Math.min(100, 35 + inZoneRatio * 65));

  const totalScore = Math.round(
    romScore * 0.4 + compensationScore * 0.3 + stabilityScore * 0.15 + holdScore * 0.15
  );

  let clinicalFeedback = '';
  if (compensationAlerts.length > 0) {
    clinicalFeedback = `检测到姿态代偿：${compensationAlerts.join('；')}。建议先微收核心、下沉肩胛骨后再平稳完成目标角度。`;
  } else if (inTargetZone && totalScore >= 88) {
    clinicalFeedback = `规范优秀！目标关节稳定落在临床达标窗（${protocol.targetMinDeg}°–${protocol.targetMaxDeg}°），无明显躯干或肩带代偿。`;
  } else if (primaryAngleDeg < protocol.targetMinDeg) {
    clinicalFeedback = `当前活动度偏小（${primaryAngleDeg.toFixed(1)}°），请平稳加大关节运动幅度至 ${protocol.targetMinDeg}° 以上。`;
  } else if (primaryAngleDeg > protocol.targetMaxDeg) {
    clinicalFeedback = `当前角度略超过本次规范训练区间上限（${protocol.targetMaxDeg}°），注意控制终末段关节稳定性。`;
  } else {
    clinicalFeedback = `动作方向正确，继续保持 2–3 秒稳定姿态以提升平稳度与达标保持得分。`;
  }

  return {
    primaryAngleDeg,
    secondaryAngleDeg,
    trunkLeanDeg,
    shoulderTiltDeg,
    inTargetZone,
    compensationAlerts,
    romScore: Math.round(romScore),
    compensationScore: Math.round(compensationScore),
    stabilityScore: Math.round(stabilityScore),
    holdScore: Math.round(holdScore),
    totalScore,
    clinicalFeedback,
  };
}

/**
 * Generates realistic 33-point normalized skeleton stream in browser
 * when user tests without a physical webcam (with toggleable compensation defect!).
 */
export function generateSimulatedPose(
  protocolId: string,
  timeSec: number,
  injectCompensation: boolean
): PoseLandmark[] {
  const pts: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 1,
  }));

  // Smooth breathing / movement cycle (hold near peak for clinical realism)
  const rawWave = 0.5 - 0.5 * Math.cos(timeSec * 1.15);
  const phase = Math.min(1, Math.max(0, rawWave * 1.25 - 0.1));
  const microNoise = Math.sin(timeSec * 11.3) * (injectCompensation ? 0.008 : 0.0018);

  const hipY = 0.64;
  const shoulderBaseY = 0.34;
  let trunkShiftX = 0;
  let rightShrugY = 0;

  if (protocolId === 'ai-trunk-lateral') {
    const leanRad = (phase * (injectCompensation ? 43 : 27) * Math.PI) / 180;
    trunkShiftX = -Math.sin(leanRad) * 0.28;
  } else if (injectCompensation) {
    // Inject classic clinical compensation: contralateral trunk lean + right trapezius shrug!
    trunkShiftX = phase * 0.072 + microNoise;
    rightShrugY = -phase * 0.044;
  }

  const midHipX = 0.5;
  const midShX = 0.5 + trunkShiftX;
  const midShY = shoulderBaseY + Math.abs(trunkShiftX) * 0.12;

  const ls: PoseLandmark = { x: midShX + 0.115, y: midShY, z: 0, visibility: 1 };
  const rs: PoseLandmark = { x: midShX - 0.115, y: midShY + rightShrugY, z: 0, visibility: 1 };
  const lh: PoseLandmark = { x: midHipX + 0.082, y: hipY, z: 0, visibility: 1 };
  const rh: PoseLandmark = { x: midHipX - 0.082, y: hipY, z: 0, visibility: 1 };

  pts[LM.NOSE] = { x: midShX + trunkShiftX * 0.15, y: midShY - 0.135, z: 0, visibility: 1 };
  pts[LM.LEFT_SHOULDER] = ls;
  pts[LM.RIGHT_SHOULDER] = rs;
  pts[LM.LEFT_HIP] = lh;
  pts[LM.RIGHT_HIP] = rh;

  // Lower body stable stance
  pts[LM.LEFT_KNEE] = { x: lh.x + 0.015, y: 0.81, z: 0, visibility: 1 };
  pts[LM.RIGHT_KNEE] = { x: rh.x - 0.015, y: 0.81, z: 0, visibility: 1 };
  pts[LM.LEFT_ANKLE] = { x: lh.x + 0.02, y: 0.94, z: 0, visibility: 1 };
  pts[LM.RIGHT_ANKLE] = { x: rh.x - 0.02, y: 0.94, z: 0, visibility: 1 };

  const upperLen = 0.165;
  const foreLen = 0.155;

  // Default relaxed left arm
  let le: PoseLandmark = { x: ls.x + 0.03, y: ls.y + upperLen, z: 0, visibility: 1 };
  let lw: PoseLandmark = { x: le.x + 0.015, y: le.y + foreLen, z: 0, visibility: 1 };

  // Default relaxed right arm
  let re: PoseLandmark = { x: rs.x - 0.03, y: rs.y + upperLen, z: 0, visibility: 1 };
  let rw: PoseLandmark = { x: re.x - 0.015, y: re.y + foreLen, z: 0, visibility: 1 };

  if (protocolId === 'ai-shoulder-abduction') {
    const abdDeg = 18 + phase * (injectCompensation ? 94 : 112) + microNoise * 120;
    const rad = (abdDeg * Math.PI) / 180;
    re = {
      x: rs.x - Math.sin(rad) * upperLen,
      y: rs.y + Math.cos(rad) * upperLen,
      z: 0,
      visibility: 1,
    };
    rw = {
      x: re.x - Math.sin(rad) * foreLen,
      y: re.y + Math.cos(rad) * foreLen,
      z: 0,
      visibility: 1,
    };
  } else if (protocolId === 'ai-elbow-flexion') {
    const driftRad = ((injectCompensation ? 36 * phase : 8) * Math.PI) / 180;
    re = {
      x: rs.x - Math.sin(driftRad) * upperLen,
      y: rs.y + Math.cos(driftRad) * upperLen,
      z: 0,
      visibility: 1,
    };
    const flexDeg = 12 + phase * 108 + microNoise * 140;
    const foreAngleFromDown = driftRad + (flexDeg * Math.PI) / 180;
    rw = {
      x: re.x - Math.sin(foreAngleFromDown) * foreLen,
      y: re.y + Math.cos(foreAngleFromDown) * foreLen,
      z: 0,
      visibility: 1,
    };
  } else if (protocolId === 'ai-trunk-lateral') {
    const tilt = (phase * (injectCompensation ? 43 : 27) * Math.PI) / 180;
    le = { x: ls.x + Math.sin(tilt + 0.15) * upperLen, y: ls.y + Math.cos(tilt + 0.15) * upperLen, z: 0, visibility: 1 };
    lw = { x: le.x + 0.02, y: le.y + foreLen * 0.95, z: 0, visibility: 1 };
    re = { x: rs.x - 0.02, y: rs.y + upperLen, z: 0, visibility: 1 };
    rw = { x: re.x - 0.01, y: re.y + foreLen, z: 0, visibility: 1 };
  } else if (protocolId === 'ai-archery-synergy') {
    // Left arm straight out at ~92° holding bow
    const lAbd = ((22 + phase * 70) * Math.PI) / 180;
    le = { x: ls.x + Math.sin(lAbd) * upperLen, y: ls.y + Math.cos(lAbd) * upperLen, z: 0, visibility: 1 };
    lw = { x: le.x + Math.sin(lAbd) * foreLen, y: le.y + Math.cos(lAbd) * foreLen, z: 0, visibility: 1 };
    // Right arm abducted & drawing string back with flexed elbow
    const rAbd = ((24 + phase * 68) * Math.PI) / 180;
    re = { x: rs.x - Math.sin(rAbd) * upperLen, y: rs.y + Math.cos(rAbd) * upperLen, z: 0, visibility: 1 };
    const drawFlex = ((injectCompensation ? 42 : 108) * phase * Math.PI) / 180;
    rw = {
      x: re.x + Math.sin(drawFlex) * foreLen * 0.88,
      y: re.y + Math.cos(drawFlex) * foreLen * 0.25 - 0.02,
      z: 0,
      visibility: 1,
    };
  }

  pts[LM.LEFT_ELBOW] = le;
  pts[LM.LEFT_WRIST] = lw;
  pts[LM.RIGHT_ELBOW] = re;
  pts[LM.RIGHT_WRIST] = rw;

  return pts;
}
