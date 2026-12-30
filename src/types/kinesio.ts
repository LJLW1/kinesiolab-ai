export type PlaneId = 'sagittal' | 'frontal' | 'transverse' | 'multi';

export type RegionId =
  | 'shoulder'
  | 'elbow'
  | 'wrist'
  | 'trunk'
  | 'hip'
  | 'scapula'
  | 'foot';

export type StudioTab = 'sandbox' | 'game' | 'ai-pose' | 'report';

export type CameraPresetId =
  | 'full-front'
  | 'full-back'
  | 'full-side'
  | 'shoulder-focus'
  | 'elbow-focus'
  | 'wrist-focus'
  | 'trunk-focus'
  | 'hip-focus'
  | 'scapula-focus'
  | 'foot-focus';

export type MuscleGroupId =
  | 'deltoid-ant'
  | 'deltoid-mid'
  | 'deltoid-post'
  | 'pectoralis'
  | 'latissimus'
  | 'rotator-cuff'
  | 'biceps'
  | 'triceps'
  | 'forearm-pronator'
  | 'forearm-flexor'
  | 'forearm-extensor'
  | 'thumb-thenar'
  | 'abs'
  | 'erector-spinae'
  | 'obliques'
  | 'trapezius-upper'
  | 'trapezius-lower'
  | 'rhomboids'
  | 'serratus'
  | 'hip-flexors'
  | 'glute-max'
  | 'glute-med'
  | 'adductors'
  | 'quadriceps'
  | 'hamstrings'
  | 'tibialis-ant'
  | 'gastrocnemius'
  | 'peroneals';

export interface JointPoseState {
  // Right arm (primary showcase limb)
  rShoulderX?: number; // Flexion (-) / Extension (+) in Three.js rad
  rShoulderY?: number; // Medial/Lateral rotation
  rShoulderZ?: number; // Abduction (+) / Adduction (-)
  rElbowX?: number; // Flexion (-)
  rForearmTwist?: number; // Pronation (+) / Supination (-)
  rWristX?: number; // Palmar flexion / Dorsiflexion
  rWristZ?: number; // Ulnar / Radial deviation
  rThumbOppose?: number; // 0..1 thumb opposition
  rHandGlide?: number; // -1..1 intercarpal gliding visual shift

  // Left arm (for bilateral or scenario poses)
  lShoulderX?: number;
  lShoulderY?: number;
  lShoulderZ?: number;
  lElbowX?: number;
  lForearmTwist?: number;
  lWristX?: number;
  lWristZ?: number;

  // Trunk / Spine
  trunkX?: number; // Flexion (+) / Extension (-)
  trunkY?: number; // Axial rotation
  trunkZ?: number; // Lateral flexion

  // Scapulae (offset in meters)
  scapulaY?: number; // Elevation (+) / Depression (-)
  scapulaZ?: number; // Protraction (+) / Retraction (-)
  scapulaSpread?: number; // Abduction/Adduction lateral slide

  // Right leg (primary showcase lower limb)
  rHipX?: number; // Flexion (-) / Extension (+)
  rHipY?: number; // Medial / Lateral rotation
  rHipZ?: number; // Abduction (+) / Adduction (-)
  rKneeX?: number; // Flexion (+)
  rAnkleX?: number; // Dorsiflexion (-) / Plantarflexion (+)
  rAnkleZ?: number; // Inversion (+) / Eversion (-)

  // Left leg
  lHipX?: number;
  lHipY?: number;
  lHipZ?: number;
  lKneeX?: number;
  lAnkleX?: number;
  lAnkleZ?: number;

  // Visual helpers
  activeJointKey?:
    | 'rShoulder'
    | 'rElbow'
    | 'rWrist'
    | 'trunk'
    | 'rHip'
    | 'scapula'
    | 'rAnkle';
  arcAngleDeg?: number;
  arcPlane?: PlaneId;
  activeMuscles?: MuscleGroupId[];
  antagonistMuscles?: MuscleGroupId[];
  pathologyAlert?: boolean;
}

export interface PathologySimulation {
  conditionName: string;
  clinicalSign: string;
  maxRomDeg: number;
  mechanism: string;
  evaluatePathologyPose: (progress: number) => JointPoseState;
}

export interface PlaneMeta {
  id: PlaneId;
  nameZh: string;
  nameEn: string;
  axisZh: string;
  axisEn: string;
  color: string;
  summary: string;
  typicalMotions: string[];
}

export interface RegionMeta {
  id: RegionId;
  nameZh: string;
  nameEn: string;
  subtitle: string;
  defaultCamera: CameraPresetId;
}

export interface JointMotionSpec {
  id: string;
  regionId: RegionId;
  nameZh: string;
  nameEn: string;
  shortLabel: string;
  plane: PlaneId;
  axisZh: string;
  axisEn: string;
  romMin: number;
  romMax: number;
  unit: string;
  defaultTargetDeg: number;
  agonists: string[];
  antagonists: string[];
  activeMuscles: MuscleGroupId[];
  antagonistMuscles?: MuscleGroupId[];
  pathology?: PathologySimulation;
  biomechanicsDesc: string;
  clinicalPearl: string;
  commonMistake: string;
  dailyExample: string;
  cameraPreset: CameraPresetId;
  evaluatePose: (progress: number) => JointPoseState;
}

export interface ScenarioQuestionStep {
  phaseTitle: string;
  phaseDesc: string;
  focusMotionId: string;
  correctPlane: PlaneId;
  correctMotionId: string;
  correctSynergy: string;
  planeOptions: PlaneId[];
  motionOptions: { id: string; label: string }[];
  synergyOptions: string[];
  explanation: string;
}

export interface ScenarioQuest {
  id: string;
  tag: string;
  title: string;
  subtitle: string;
  storyHook: string;
  regionIds: RegionId[];
  cameraPreset: CameraPresetId;
  evaluateScenePose: (t: number) => JointPoseState;
  steps: ScenarioQuestionStep[];
}

export interface CalibrationTask {
  id: string;
  title: string;
  clinicalPrompt: string;
  motionId: string;
  targetPlane: PlaneId;
  targetAngle: number;
  toleranceDeg: number;
  regionId: RegionId;
  hint: string;
}

export interface PoseLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface AIPoseProtocol {
  id: string;
  title: string;
  subtitle: string;
  regionId: RegionId;
  plane: PlaneId;
  targetMinDeg: number;
  targetMaxDeg: number;
  idealDeg: number;
  instruction: string;
  compensationRule: string;
  formulaLatex: string;
}

export interface AIPoseEvaluationRecord {
  id: string;
  timestamp: string;
  protocolId: string;
  protocolTitle: string;
  regionId: RegionId;
  mode: 'webcam' | 'simulated';
  totalScore: number;
  romScore: number;
  compensationScore: number;
  stabilityScore: number;
  holdScore: number;
  peakAngleDeg: number;
  targetRange: string;
  compensationAlerts: string[];
  feedback: string;
}

export interface ExperimentTraceEvent {
  id: string;
  timestamp: string;
  category: '3D微课' | '病理仿真' | '场景闯关' | 'AI评分' | '体感考核';
  detail: string;
}

export interface LearningProgress {
  exploredMotionIds: string[];
  pathologyExploredIds: string[];
  questCompletedIds: string[];
  questScoreTotal: number;
  questAttemptCount: number;
  calibrationCompletedIds: string[];
  calibrationBestErrorAvg: number | null;
  drillBestScore: number;
  drillCorrectCount: number;
  drillTotalCount: number;
  missedPairs: { expected: string; chosen: string; regionId: RegionId; count: number }[];
  aiPoseRecords: AIPoseEvaluationRecord[];
  aiExamCompletedCount: number;
  traceLog: ExperimentTraceEvent[];
}
