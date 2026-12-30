import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Eye, Layers, Pause, Play, RotateCcw, ShieldAlert, Sparkles, User } from 'lucide-react';
import type {
  CameraPresetId,
  JointPoseState,
  MuscleGroupId,
  PlaneId,
  RegionId,
} from '../types/kinesio';
import { PLANES } from '../data/anatomyData';

interface AnatomyViewport3DProps {
  pose: JointPoseState;
  cameraPreset: CameraPresetId;
  activePlane?: PlaneId;
  showPlaneByDefault?: boolean;
  showMusclesByDefault?: boolean;
  titleBadge?: string;
  subtitleBadge?: string;
  pathologyBadge?: string;
  angleValueLabel?: string;
  romMaxLabel?: string;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  onPickRegion?: (regionId: RegionId) => void;
  compact?: boolean;
  hidePlaneHelper?: boolean;
}

interface CameraTargetSpec {
  pos: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: Record<CameraPresetId, CameraTargetSpec> = {
  'full-front': { pos: [0.18, 1.25, 2.72], target: [0, 1.0, 0] },
  'full-back': { pos: [-0.15, 1.28, -2.55], target: [0, 1.05, 0] },
  'full-side': { pos: [-2.45, 1.22, 0.52], target: [-0.08, 1.02, 0] },
  'shoulder-focus': { pos: [-0.72, 1.44, 1.82], target: [-0.26, 1.32, 0.02] },
  'elbow-focus': { pos: [-0.78, 1.24, 1.34], target: [-0.24, 1.12, 0.14] },
  'wrist-focus': { pos: [-0.62, 1.12, 0.92], target: [-0.24, 1.06, 0.25] },
  'trunk-focus': { pos: [0.1, 1.36, 1.72], target: [0, 1.18, 0] },
  'hip-focus': { pos: [-0.42, 0.88, 1.56], target: [-0.1, 0.78, 0.04] },
  'scapula-focus': { pos: [0.14, 1.46, -1.32], target: [0, 1.38, -0.08] },
  'foot-focus': { pos: [-0.56, 0.36, 0.92], target: [-0.11, 0.18, 0.06] },
};

function createGridPlaneTexture(hexColor: string, label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);
    ctx.fillStyle = `${hexColor}22`;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = `${hexColor}66`;
    ctx.lineWidth = 1.5;
    const step = 32;
    for (let i = 0; i <= 512; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    ctx.strokeStyle = hexColor;
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, 504, 504);

    // Subtle center crosshair
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(256, 16);
    ctx.lineTo(256, 496);
    ctx.moveTo(16, 256);
    ctx.lineTo(496, 256);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, 22, 486);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createPlatformTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = 256;
    const cy = 256;
    const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 248);
    grad.addColorStop(0, 'rgba(14, 165, 233, 0.22)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.55)');
    grad.addColorStop(1, 'rgba(8, 16, 30, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 1.5;
    [60, 120, 180, 235].forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });

    for (let deg = 0; deg < 360; deg += 30) {
      const rad = (deg * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * 45, cy + Math.sin(rad) * 45);
      ctx.lineTo(cx + Math.cos(rad) * 238, cy + Math.sin(rad) * 238);
      ctx.strokeStyle = deg % 90 === 0 ? 'rgba(56,189,248,0.42)' : 'rgba(56,189,248,0.14)';
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

interface RigRefs {
  pelvisGroup: THREE.Group;
  trunkGroup: THREE.Group;
  rScapulaGroup: THREE.Group;
  lScapulaGroup: THREE.Group;
  rShoulderPivot: THREE.Group;
  lShoulderPivot: THREE.Group;
  rElbowPivot: THREE.Group;
  lElbowPivot: THREE.Group;
  rForearmTwist: THREE.Group;
  lForearmTwist: THREE.Group;
  rRadiusBone: THREE.Mesh;
  rWristPivot: THREE.Group;
  rHandCluster: THREE.Group;
  rThumbPivot: THREE.Group;
  rHipPivot: THREE.Group;
  lHipPivot: THREE.Group;
  rKneePivot: THREE.Group;
  lKneePivot: THREE.Group;
  rAnklePivot: THREE.Group;
  lAnklePivot: THREE.Group;
  jointAnchors: Record<string, THREE.Object3D>;
  jointRings: Record<string, THREE.Mesh>;
  pickableJoints: { mesh: THREE.Object3D; regionId: RegionId }[];
  skinShells: THREE.Mesh[];
  muscles: Partial<Record<MuscleGroupId, THREE.Mesh[]>>;
  planeGroup: THREE.Group;
  sagittalPlane: THREE.Mesh;
  frontalPlane: THREE.Mesh;
  transversePlane: THREE.Mesh;
  axisRod: THREE.Group;
  goniometerMesh: THREE.Mesh;
}

export const AnatomyViewport3D: React.FC<AnatomyViewport3DProps> = ({
  pose,
  cameraPreset,
  activePlane = 'sagittal',
  showPlaneByDefault = true,
  showMusclesByDefault = true,
  titleBadge,
  subtitleBadge,
  pathologyBadge,
  angleValueLabel,
  romMaxLabel,
  isPlaying,
  onTogglePlay,
  onPickRegion,
  compact = false,
  hidePlaneHelper = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<RigRefs | null>(null);
  const poseRef = useRef<JointPoseState>(pose);
  const showPlaneRef = useRef<boolean>(showPlaneByDefault);
  const showAllPlanesRef = useRef<boolean>(false);
  const showMusclesRef = useRef<boolean>(showMusclesByDefault);
  const showSkinRef = useRef<boolean>(true);
  const activePlaneRef = useRef<PlaneId>(activePlane);
  const hidePlaneHelperRef = useRef<boolean>(hidePlaneHelper);
  const onPickRegionRef = useRef(onPickRegion);

  const cameraLerpRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS[cameraPreset].pos),
    target: new THREE.Vector3(...CAMERA_PRESETS[cameraPreset].target),
  });

  const [showPlane, setShowPlane] = useState(showPlaneByDefault);
  const [showAllPlanes, setShowAllPlanes] = useState(false);
  const [showMuscles, setShowMuscles] = useState(showMusclesByDefault);
  const [showSkin, setShowSkin] = useState(true);
  const [activeCamButton, setActiveCamButton] = useState<string>('auto');

  useEffect(() => {
    poseRef.current = pose;
  }, [pose]);

  useEffect(() => {
    onPickRegionRef.current = onPickRegion;
  }, [onPickRegion]);

  useEffect(() => {
    activePlaneRef.current = activePlane;
  }, [activePlane]);

  useEffect(() => {
    hidePlaneHelperRef.current = hidePlaneHelper;
  }, [hidePlaneHelper]);

  useEffect(() => {
    showPlaneRef.current = showPlane;
  }, [showPlane]);

  useEffect(() => {
    showAllPlanesRef.current = showAllPlanes;
  }, [showAllPlanes]);

  useEffect(() => {
    showMusclesRef.current = showMuscles;
  }, [showMuscles]);

  useEffect(() => {
    showSkinRef.current = showSkin;
  }, [showSkin]);

  const moveCameraTo = (preset: CameraPresetId, tag = 'auto') => {
    const spec = CAMERA_PRESETS[preset] ?? CAMERA_PRESETS['full-front'];
    cameraLerpRef.current.pos.set(...spec.pos);
    cameraLerpRef.current.target.set(...spec.target);
    cameraLerpRef.current.active = true;
    setActiveCamButton(tag);
  };

  useEffect(() => {
    moveCameraTo(cameraPreset, 'auto');
  }, [cameraPreset]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#08101e');
    scene.fog = new THREE.FogExp2('#08101e', 0.085);

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 30);
    const initialSpec = CAMERA_PRESETS[cameraPreset];
    camera.position.set(...initialSpec.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.65;
    controls.maxDistance = 4.6;
    controls.target.set(...initialSpec.target);
    controls.update();

    const stopAutoLerp = () => {
      cameraLerpRef.current.active = false;
    };
    controls.addEventListener('start', stopAutoLerp);

    // Clinical 3-point lighting
    const hemi = new THREE.HemisphereLight('#e0f2fe', '#0f172a', 1.1);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#f8fafc', 1.75);
    keyLight.position.set(2.2, 3.6, 2.8);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 1.15);
    rimLight.position.set(-2.6, 2.0, -2.2);
    scene.add(rimLight);

    const fillLight = new THREE.PointLight('#2dd4bf', 0.7, 8);
    fillLight.position.set(-1.5, 1.3, 1.6);
    scene.add(fillLight);

    // Measurement platform at y = 0
    const platformGeo = new THREE.CircleGeometry(1.08, 64);
    const platformMat = new THREE.MeshBasicMaterial({
      map: createPlatformTexture(),
      transparent: true,
      depthWrite: false,
    });
    const platform = new THREE.Mesh(platformGeo, platformMat);
    platform.rotation.x = -Math.PI / 2;
    platform.position.y = 0.004;
    scene.add(platform);

    // Shared clinical materials
    const boneMat = new THREE.MeshStandardMaterial({
      color: '#e6edf5',
      roughness: 0.34,
      metalness: 0.08,
    });
    const cartilageMat = new THREE.MeshStandardMaterial({
      color: '#7dd3fc',
      roughness: 0.25,
      metalness: 0.15,
      emissive: '#0369a1',
      emissiveIntensity: 0.25,
    });
    const shellMat = new THREE.MeshPhysicalMaterial({
      color: '#93c5fd',
      roughness: 0.22,
      metalness: 0.02,
      transparent: true,
      opacity: 0.17,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const muscleBaseMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.55,
      metalness: 0.05,
      transparent: true,
      opacity: 0.34,
    });
    const jointRingBaseMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    });

    const musclesMap: Partial<Record<MuscleGroupId, THREE.Mesh[]>> = {};
    const registerMuscle = (
      id: MuscleGroupId,
      parent: THREE.Object3D,
      geo: THREE.BufferGeometry,
      pos: [number, number, number],
      rot: [number, number, number] = [0, 0, 0],
      scale: [number, number, number] = [1, 1, 1]
    ) => {
      const m = new THREE.Mesh(geo, muscleBaseMat.clone());
      m.position.set(...pos);
      m.rotation.set(...rot);
      m.scale.set(...scale);
      parent.add(m);
      if (!musclesMap[id]) musclesMap[id] = [];
      musclesMap[id]!.push(m);
      return m;
    };

    const jointAnchors: Record<string, THREE.Object3D> = {};
    const jointRings: Record<string, THREE.Mesh> = {};
    const pickableJoints: { mesh: THREE.Object3D; regionId: RegionId }[] = [];
    const skinShells: THREE.Mesh[] = [];
    const JOINT_KEY_TO_REGION: Record<string, RegionId> = {
      rShoulder: 'shoulder',
      rElbow: 'elbow',
      rWrist: 'wrist',
      trunk: 'trunk',
      rHip: 'hip',
      scapula: 'scapula',
      rAnkle: 'foot',
    };
    const addJointRing = (key: string, parent: THREE.Object3D, radius: number) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.0045, 10, 32),
        jointRingBaseMat.clone()
      );
      parent.add(ring);
      jointAnchors[key] = parent;
      jointRings[key] = ring;
      const regionId = JOINT_KEY_TO_REGION[key];
      if (regionId) {
        const hitSphere = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 1.15, 10, 10),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        parent.add(hitSphere);
        pickableJoints.push({ mesh: hitSphere, regionId });
      }
    };

    // ==================== BUILD ANATOMICAL RIG ====================
    const root = new THREE.Group();
    scene.add(root);

    // Pelvis (y = 0.96)
    const pelvisGroup = new THREE.Group();
    pelvisGroup.position.set(0, 0.96, 0);
    root.add(pelvisGroup);

    const pelvisBone = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.11, 0.13, 18), boneMat);
    pelvisBone.scale.set(1.05, 1, 0.68);
    pelvisGroup.add(pelvisBone);

    const iliacL = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), boneMat);
    iliacL.scale.set(0.65, 0.85, 1.05);
    iliacL.position.set(0.115, 0.04, -0.01);
    pelvisGroup.add(iliacL);

    const iliacR = iliacL.clone();
    iliacR.position.x = -0.115;
    pelvisGroup.add(iliacR);

    const pelvisShell = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.155, 0.17, 24), shellMat);
    pelvisShell.scale.set(1.08, 1, 0.72);
    pelvisGroup.add(pelvisShell);
    skinShells.push(pelvisShell);

    // Trunk Group (pivots at L5)
    const trunkGroup = new THREE.Group();
    trunkGroup.position.set(0, 0.06, 0);
    pelvisGroup.add(trunkGroup);
    addJointRing('trunk', trunkGroup, 0.13);

    // Vertebral column (9 glowing discs from lumbar to thoracic)
    for (let i = 0; i < 9; i++) {
      const y = 0.04 + i * 0.052;
      const vBone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028 - i * 0.0008, 0.03 - i * 0.0008, 0.032, 12),
        boneMat
      );
      vBone.position.set(0, y, -0.035 + Math.sin(i * 0.5) * 0.008);
      trunkGroup.add(vBone);

      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.012, 12), cartilageMat);
      disc.position.set(0, y + 0.024, -0.035 + Math.sin(i * 0.5) * 0.008);
      trunkGroup.add(disc);
    }

    // Sternum + 6 pairs of anatomical rib arcs
    const sternum = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.17, 0.014), boneMat);
    sternum.position.set(0, 0.36, 0.095);
    trunkGroup.add(sternum);

    for (let r = 0; r < 6; r++) {
      const ry = 0.24 + r * 0.042;
      const radiusX = 0.125 + Math.sin((r / 5) * Math.PI) * 0.028;
      const rib = new THREE.Mesh(new THREE.TorusGeometry(radiusX, 0.0065, 8, 28, Math.PI * 1.65), boneMat);
      rib.rotation.x = Math.PI / 2;
      rib.rotation.z = Math.PI * 0.675;
      rib.scale.set(1, 0.72, 1);
      rib.position.set(0, ry, 0.022);
      trunkGroup.add(rib);
    }

    // Translucent torso shell
    const torsoShell = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.49, 28), shellMat);
    torsoShell.scale.set(1.06, 1, 0.68);
    torsoShell.position.set(0, 0.27, 0.01);
    trunkGroup.add(torsoShell);
    skinShells.push(torsoShell);

    // Trunk muscles
    registerMuscle('abs', trunkGroup, new THREE.CapsuleGeometry(0.042, 0.18, 8, 12), [-0.045, 0.14, 0.088], [0, 0, 0], [0.85, 1, 0.42]);
    registerMuscle('abs', trunkGroup, new THREE.CapsuleGeometry(0.042, 0.18, 8, 12), [0.045, 0.14, 0.088], [0, 0, 0], [0.85, 1, 0.42]);
    registerMuscle('obliques', trunkGroup, new THREE.CapsuleGeometry(0.045, 0.16, 8, 12), [-0.125, 0.14, 0.02], [0, 0, 0.14], [0.55, 1, 0.85]);
    registerMuscle('obliques', trunkGroup, new THREE.CapsuleGeometry(0.045, 0.16, 8, 12), [0.125, 0.14, 0.02], [0, 0, -0.14], [0.55, 1, 0.85]);
    registerMuscle('erector-spinae', trunkGroup, new THREE.CapsuleGeometry(0.032, 0.26, 8, 12), [-0.042, 0.2, -0.085], [0, 0, 0], [0.85, 1, 0.55]);
    registerMuscle('erector-spinae', trunkGroup, new THREE.CapsuleGeometry(0.032, 0.26, 8, 12), [0.042, 0.2, -0.085], [0, 0, 0], [0.85, 1, 0.55]);
    registerMuscle('pectoralis', trunkGroup, new THREE.SphereGeometry(0.088, 14, 12), [-0.095, 0.38, 0.088], [0, 0.25, 0], [1.08, 0.72, 0.42]);
    registerMuscle('latissimus', trunkGroup, new THREE.CapsuleGeometry(0.055, 0.18, 8, 12), [-0.12, 0.28, -0.068], [0, 0, -0.25], [0.85, 1, 0.42]);
    registerMuscle('serratus', trunkGroup, new THREE.CapsuleGeometry(0.038, 0.13, 8, 12), [-0.145, 0.3, 0.01], [0, 0, 0.2], [0.45, 1, 0.9]);
    registerMuscle('trapezius-upper', trunkGroup, new THREE.CapsuleGeometry(0.038, 0.12, 8, 12), [-0.085, 0.49, -0.048], [0, 0, 0.92], [0.7, 1, 0.5]);
    registerMuscle('trapezius-upper', trunkGroup, new THREE.CapsuleGeometry(0.038, 0.12, 8, 12), [0.085, 0.49, -0.048], [0, 0, -0.92], [0.7, 1, 0.5]);
    registerMuscle('trapezius-lower', trunkGroup, new THREE.ConeGeometry(0.095, 0.22, 12), [0, 0.3, -0.095], [Math.PI, 0, 0], [1, 1, 0.22]);
    registerMuscle('rhomboids', trunkGroup, new THREE.BoxGeometry(0.075, 0.11, 0.018), [-0.055, 0.38, -0.095], [0, 0, 0.16]);
    registerMuscle('rhomboids', trunkGroup, new THREE.BoxGeometry(0.075, 0.11, 0.018), [0.055, 0.38, -0.095], [0, 0, -0.16]);

    // Neck & Head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, 0.095, 14), boneMat);
    neck.position.set(0, 0.535, -0.005);
    trunkGroup.add(neck);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.65, 0.005);
    trunkGroup.add(headGroup);

    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.098, 22, 18), boneMat);
    cranium.scale.set(0.86, 1.08, 0.96);
    headGroup.add(cranium);

    const headShell = new THREE.Mesh(new THREE.SphereGeometry(0.112, 22, 18), shellMat);
    headShell.scale.set(0.88, 1.1, 0.98);
    headGroup.add(headShell);
    skinShells.push(headShell);

    // Subtle facial direction visor so anterior (+Z) is immediately readable
    const visor = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.005, 8, 20, Math.PI * 0.72),
      cartilageMat
    );
    visor.position.set(0, 0.015, 0.042);
    visor.rotation.x = Math.PI / 2;
    visor.rotation.z = -Math.PI * 0.86;
    headGroup.add(visor);

    // ==================== SCAPULAE & ARMS ====================
    const buildScapulaMesh = (side: -1 | 1) => {
      const grp = new THREE.Group();
      // Triangular scapular blade on posterior thorax
      const shape = new THREE.Shape();
      shape.moveTo(0, 0.065);
      shape.lineTo(side * 0.095, 0.045);
      shape.lineTo(side * 0.02, -0.088);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.014, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004 });
      const blade = new THREE.Mesh(geo, boneMat);
      blade.position.set(side * 0.055, 0.41, -0.115);
      blade.rotation.y = side * -0.22;
      grp.add(blade);

      // Scapular spine ridge (bright cyan highlight on posterior view!)
      const spineRidge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.018), cartilageMat);
      spineRidge.position.set(side * 0.11, 0.445, -0.118);
      spineRidge.rotation.z = side * 0.22;
      grp.add(spineRidge);

      // Clavicle on anterior upper chest
      const clavicle = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.011, 0.17, 10), boneMat);
      clavicle.rotation.z = Math.PI / 2;
      clavicle.rotation.y = side * 0.28;
      clavicle.position.set(side * 0.105, 0.465, 0.072);
      grp.add(clavicle);

      return grp;
    };

    const rScapulaGroup = buildScapulaMesh(-1);
    const lScapulaGroup = buildScapulaMesh(1);
    trunkGroup.add(rScapulaGroup);
    trunkGroup.add(lScapulaGroup);

    const scapulaAnchor = new THREE.Object3D();
    scapulaAnchor.position.set(0, 0.41, -0.11);
    trunkGroup.add(scapulaAnchor);
    addJointRing('scapula', scapulaAnchor, 0.11);

    // Helper to build an arm (right side = -1 has full muscles, dual-bone radius/ulna & opposable thumb!)
    const buildArm = (side: -1 | 1, parent: THREE.Object3D) => {
      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(side * 0.215, 0.445, 0.0);
      parent.add(shoulderPivot);

      const shoulderSphere = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 14), cartilageMat);
      shoulderPivot.add(shoulderSphere);
      if (side === -1) addJointRing('rShoulder', shoulderPivot, 0.068);

      // Humerus
      const humerus = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.28, 12), boneMat);
      humerus.position.set(0, -0.15, 0);
      shoulderPivot.add(humerus);

      const upperArmShell = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.21, 10, 16), shellMat);
      upperArmShell.position.set(0, -0.15, 0);
      shoulderPivot.add(upperArmShell);
      skinShells.push(upperArmShell);

      if (side === -1) {
        registerMuscle('deltoid-ant', shoulderPivot, new THREE.SphereGeometry(0.046, 12, 10), [0.012, -0.025, 0.036], [0, 0, 0], [0.85, 1.25, 0.65]);
        registerMuscle('deltoid-mid', shoulderPivot, new THREE.SphereGeometry(0.048, 12, 10), [-0.036, -0.03, 0], [0, 0, 0.2], [0.65, 1.3, 0.85]);
        registerMuscle('deltoid-post', shoulderPivot, new THREE.SphereGeometry(0.044, 12, 10), [0.01, -0.025, -0.035], [0, 0, 0], [0.85, 1.2, 0.65]);
        registerMuscle('rotator-cuff', shoulderPivot, new THREE.TorusGeometry(0.046, 0.01, 8, 20), [0, -0.01, 0], [Math.PI / 2, 0, 0]);
        registerMuscle('biceps', shoulderPivot, new THREE.CapsuleGeometry(0.026, 0.13, 8, 12), [0, -0.155, 0.028]);
        registerMuscle('triceps', shoulderPivot, new THREE.CapsuleGeometry(0.028, 0.14, 8, 12), [0, -0.155, -0.028]);
      }

      // Elbow Pivot
      const elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -0.3, 0);
      shoulderPivot.add(elbowPivot);

      const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 12), cartilageMat);
      elbowPivot.add(elbowCap);
      if (side === -1) addJointRing('rElbow', elbowPivot, 0.052);

      // Stationary Ulna (medial side: +X for right arm, -X for left arm)
      const ulna = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.009, 0.255, 10), boneMat);
      ulna.position.set(-side * 0.014, -0.13, 0);
      elbowPivot.add(ulna);

      // Forearm Twist Group (rotates around Y to animate authentic pronation/supination!)
      const forearmTwist = new THREE.Group();
      elbowPivot.add(forearmTwist);

      // Dynamic Radius bone (starts lateral at side*0.015; crosses over ulna visually on pronation!)
      const radiusBone = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.013, 0.255, 10), boneMat);
      radiusBone.position.set(side * 0.015, -0.13, 0.004);
      forearmTwist.add(radiusBone);

      const forearmShell = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.027, 0.25, 16), shellMat);
      forearmShell.position.set(0, -0.13, 0);
      forearmTwist.add(forearmShell);
      skinShells.push(forearmShell);

      if (side === -1) {
        registerMuscle('forearm-pronator', elbowPivot, new THREE.CapsuleGeometry(0.018, 0.11, 8, 10), [0, -0.085, 0.024], [0, 0, -0.58]);
        registerMuscle('forearm-flexor', forearmTwist, new THREE.CapsuleGeometry(0.02, 0.13, 8, 10), [0.008, -0.115, 0.022]);
        registerMuscle('forearm-extensor', forearmTwist, new THREE.CapsuleGeometry(0.02, 0.13, 8, 10), [-0.008, -0.115, -0.022]);
      }

      // Wrist Pivot
      const wristPivot = new THREE.Group();
      wristPivot.position.set(0, -0.265, 0);
      forearmTwist.add(wristPivot);

      const carpal = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), cartilageMat);
      carpal.scale.set(1.25, 0.72, 0.78);
      wristPivot.add(carpal);
      if (side === -1) addJointRing('rWrist', wristPivot, 0.044);

      const handCluster = new THREE.Group();
      wristPivot.add(handCluster);

      // Palm
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.075, 0.02), boneMat);
      palm.position.set(0, -0.048, 0);
      handCluster.add(palm);

      // Palmar indicator strip (+Z is anatomical palm!)
      const palmPad = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.058, 0.006), cartilageMat);
      palmPad.position.set(0, -0.048, 0.011);
      handCluster.add(palmPad);

      // 4 articulated fingers (pinky medial = -side*0.025, index lateral = side*0.025)
      const fingerLengths = [0.062, 0.07, 0.064, 0.05];
      const fingerXs = [side * 0.024, side * 0.008, -side * 0.008, -side * 0.024];
      fingerLengths.forEach((len, idx) => {
        const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0062, len, 6, 8), boneMat);
        f.position.set(fingerXs[idx], -0.088 - len / 2, 0);
        handCluster.add(f);
      });

      // Opposable Thumb on radial (lateral = side) side!
      const thumbPivot = new THREE.Group();
      thumbPivot.position.set(side * 0.036, -0.036, 0.006);
      handCluster.add(thumbPivot);

      const thumbBone = new THREE.Mesh(new THREE.CapsuleGeometry(0.0075, 0.05, 6, 8), cartilageMat);
      thumbBone.position.set(side * 0.016, -0.024, 0.008);
      thumbBone.rotation.z = side * 0.52;
      thumbPivot.add(thumbBone);

      if (side === -1) {
        registerMuscle('thumb-thenar', handCluster, new THREE.SphereGeometry(0.02, 10, 10), [-0.02, -0.038, 0.014], [0, 0, 0], [0.9, 1.25, 0.65]);
      }

      return {
        shoulderPivot,
        elbowPivot,
        forearmTwist,
        radiusBone,
        wristPivot,
        handCluster,
        thumbPivot,
      };
    };

    const rArm = buildArm(-1, rScapulaGroup);
    const lArm = buildArm(1, lScapulaGroup);

    // ==================== LEGS & FEET ====================
    const buildLeg = (side: -1 | 1) => {
      const hipPivot = new THREE.Group();
      hipPivot.position.set(side * 0.105, -0.045, 0);
      pelvisGroup.add(hipPivot);

      const hipSphere = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 14), cartilageMat);
      hipPivot.add(hipSphere);
      if (side === -1) addJointRing('rHip', hipPivot, 0.072);

      // Femur
      const femur = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.41, 14), boneMat);
      femur.position.set(0, -0.215, 0);
      hipPivot.add(femur);

      const thighShell = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.054, 0.4, 20), shellMat);
      thighShell.position.set(0, -0.21, 0);
      hipPivot.add(thighShell);
      skinShells.push(thighShell);

      if (side === -1) {
        registerMuscle('hip-flexors', hipPivot, new THREE.CapsuleGeometry(0.028, 0.13, 8, 12), [0.01, -0.06, 0.048], [0.22, 0, 0]);
        registerMuscle('quadriceps', hipPivot, new THREE.CapsuleGeometry(0.044, 0.24, 8, 12), [0, -0.21, 0.042]);
        registerMuscle('hamstrings', hipPivot, new THREE.CapsuleGeometry(0.042, 0.24, 8, 12), [0, -0.22, -0.042]);
        registerMuscle('glute-max', hipPivot, new THREE.SphereGeometry(0.068, 14, 12), [-0.01, -0.01, -0.062], [0, 0, 0], [1.05, 1.0, 0.72]);
        registerMuscle('glute-med', hipPivot, new THREE.SphereGeometry(0.052, 12, 10), [-0.055, 0.02, -0.01], [0, 0, 0], [0.65, 1.15, 0.9]);
        registerMuscle('adductors', hipPivot, new THREE.CapsuleGeometry(0.036, 0.18, 8, 12), [0.046, -0.15, 0.005], [0, 0, -0.18]);
      }

      // Knee Pivot
      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.43, 0);
      hipPivot.add(kneePivot);

      const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 12), cartilageMat);
      kneePivot.add(kneeJoint);

      // Patella on anterior (+Z)
      const patella = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), boneMat);
      patella.scale.set(1, 1.05, 0.55);
      patella.position.set(0, 0.005, 0.04);
      kneePivot.add(patella);

      // Tibia + Fibula
      const tibia = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.016, 0.4, 12), boneMat);
      tibia.position.set(-side * 0.006, -0.205, 0);
      kneePivot.add(tibia);

      const fibula = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.008, 0.39, 10), boneMat);
      fibula.position.set(side * 0.02, -0.205, -0.005);
      kneePivot.add(fibula);

      const shinShell = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.034, 0.39, 18), shellMat);
      shinShell.position.set(0, -0.205, 0);
      kneePivot.add(shinShell);
      skinShells.push(shinShell);

      if (side === -1) {
        registerMuscle('tibialis-ant', kneePivot, new THREE.CapsuleGeometry(0.022, 0.21, 8, 10), [-0.014, -0.18, 0.032]);
        registerMuscle('gastrocnemius', kneePivot, new THREE.CapsuleGeometry(0.036, 0.16, 8, 12), [0, -0.145, -0.04]);
        registerMuscle('peroneals', kneePivot, new THREE.CapsuleGeometry(0.018, 0.2, 8, 10), [-0.034, -0.19, 0]);
      }

      // Ankle Pivot
      const anklePivot = new THREE.Group();
      anklePivot.position.set(0, -0.42, 0);
      kneePivot.add(anklePivot);

      const talus = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), cartilageMat);
      anklePivot.add(talus);
      if (side === -1) addJointRing('rAnkle', anklePivot, 0.052);

      // Sculpted Foot pointing forward (+Z)
      const footBody = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.042, 0.195), boneMat);
      footBody.position.set(0, -0.028, 0.062);
      anklePivot.add(footBody);

      const toeBox = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.042, 6, 10), boneMat);
      toeBox.rotation.z = Math.PI / 2;
      toeBox.position.set(0, -0.034, 0.155);
      anklePivot.add(toeBox);

      // Luminous sole indicator strip (makes Inversion / Eversion unmistakable!)
      const soleStrip = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.008, 0.185), cartilageMat);
      soleStrip.position.set(0, -0.052, 0.065);
      anklePivot.add(soleStrip);

      return { hipPivot, kneePivot, anklePivot };
    };

    const rLeg = buildLeg(-1);
    const lLeg = buildLeg(1);

    // ==================== 3D ANATOMICAL PLANES & AXIS ====================
    const planeGroup = new THREE.Group();
    scene.add(planeGroup);

    const planeGeo = new THREE.PlaneGeometry(0.76, 0.76);

    // Sagittal Plane (YZ plane) -> rotate Y by 90 deg
    const sagittalPlane = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({
        map: createGridPlaneTexture(PLANES.sagittal.color, '矢状面 SAGITTAL'),
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    sagittalPlane.rotation.y = Math.PI / 2;
    planeGroup.add(sagittalPlane);

    // Frontal Plane (XY plane) -> default facing Z
    const frontalPlane = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({
        map: createGridPlaneTexture(PLANES.frontal.color, '冠状面 FRONTAL'),
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    planeGroup.add(frontalPlane);

    // Transverse Plane (XZ plane) -> rotate X by 90 deg
    const transversePlane = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({
        map: createGridPlaneTexture(PLANES.transverse.color, '水平面 TRANSVERSE'),
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    transversePlane.rotation.x = Math.PI / 2;
    planeGroup.add(transversePlane);

    // Rotation Axis Arrow Rod (aligned perpendicular to active plane!)
    const axisRod = new THREE.Group();
    const rodMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
    const rodShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.68, 12), rodMat);
    axisRod.add(rodShaft);
    const coneTop = new THREE.Mesh(new THREE.ConeGeometry(0.017, 0.045, 12), rodMat);
    coneTop.position.y = 0.355;
    axisRod.add(coneTop);
    const coneBot = new THREE.Mesh(new THREE.ConeGeometry(0.017, 0.045, 12), rodMat);
    coneBot.position.y = -0.355;
    coneBot.rotation.z = Math.PI;
    axisRod.add(coneBot);
    planeGroup.add(axisRod);

    // Dynamic 3D Goniometer Sector Mesh
    const goniometerMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const goniometerMesh = new THREE.Mesh(new THREE.CircleGeometry(0.24, 32, 0, Math.PI / 3), goniometerMat);
    planeGroup.add(goniometerMesh);

    rigRef.current = {
      pelvisGroup,
      trunkGroup,
      rScapulaGroup,
      lScapulaGroup,
      rShoulderPivot: rArm.shoulderPivot,
      lShoulderPivot: lArm.shoulderPivot,
      rElbowPivot: rArm.elbowPivot,
      lElbowPivot: lArm.elbowPivot,
      rForearmTwist: rArm.forearmTwist,
      lForearmTwist: lArm.forearmTwist,
      rRadiusBone: rArm.radiusBone,
      rWristPivot: rArm.wristPivot,
      rHandCluster: rArm.handCluster,
      rThumbPivot: rArm.thumbPivot,
      rHipPivot: rLeg.hipPivot,
      lHipPivot: lLeg.hipPivot,
      rKneePivot: rLeg.kneePivot,
      lKneePivot: lLeg.kneePivot,
      rAnklePivot: rLeg.anklePivot,
      lAnklePivot: lLeg.anklePivot,
      jointAnchors,
      jointRings,
      pickableJoints,
      skinShells,
      muscles: musclesMap,
      planeGroup,
      sagittalPlane,
      frontalPlane,
      transversePlane,
      axisRod,
      goniometerMesh,
    };

    // Raycaster for 3D Direct Joint Pin-Inspection (Click a joint to jump to its region!)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (!onPickRegionRef.current || !rigRef.current) return;
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const targets = rigRef.current.pickableJoints.map((item) => item.mesh);
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const matched = rigRef.current.pickableJoints.find((item) => item.mesh === hits[0].object);
        if (matched) {
          onPickRegionRef.current(matched.regionId);
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver for crisp layout adaptation
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(200, entry.contentRect.width);
        const h = Math.max(200, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    const worldPosVec = new THREE.Vector3();
    let lastArcAngle = -1;
    let frameId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      const rig = rigRef.current;
      const p = poseRef.current;

      if (rig) {
        // Apply kinematic rotations smoothly
        const lerpVal = (cur: number, target: number) => THREE.MathUtils.lerp(cur, target, 0.22);

        rig.trunkGroup.rotation.x = lerpVal(rig.trunkGroup.rotation.x, p.trunkX ?? 0);
        rig.trunkGroup.rotation.y = lerpVal(rig.trunkGroup.rotation.y, p.trunkY ?? 0);
        rig.trunkGroup.rotation.z = lerpVal(rig.trunkGroup.rotation.z, p.trunkZ ?? 0);

        // Scapulae translations
        const sY = p.scapulaY ?? 0;
        const sZ = p.scapulaZ ?? 0;
        const sSpread = p.scapulaSpread ?? 0;
        rig.rScapulaGroup.position.set(
          lerpVal(rig.rScapulaGroup.position.x, -sSpread),
          lerpVal(rig.rScapulaGroup.position.y, sY),
          lerpVal(rig.rScapulaGroup.position.z, sZ)
        );
        rig.lScapulaGroup.position.set(
          lerpVal(rig.lScapulaGroup.position.x, sSpread),
          lerpVal(rig.lScapulaGroup.position.y, sY),
          lerpVal(rig.lScapulaGroup.position.z, sZ)
        );

        // Right arm
        rig.rShoulderPivot.rotation.set(
          lerpVal(rig.rShoulderPivot.rotation.x, p.rShoulderX ?? 0),
          lerpVal(rig.rShoulderPivot.rotation.y, p.rShoulderY ?? 0),
          lerpVal(rig.rShoulderPivot.rotation.z, p.rShoulderZ ?? 0)
        );
        rig.rElbowPivot.rotation.x = lerpVal(rig.rElbowPivot.rotation.x, p.rElbowX ?? 0);
        const targetTwist = p.rForearmTwist ?? 0;
        rig.rForearmTwist.rotation.y = lerpVal(rig.rForearmTwist.rotation.y, targetTwist);

        // Authentic subtle radius crossing tilt during pronation
        const pronationRatio = THREE.MathUtils.clamp((rig.rForearmTwist.rotation.y / Math.PI), 0, 1);
        rig.rRadiusBone.rotation.z = pronationRatio * 0.12;
        rig.rRadiusBone.position.x = -0.015 + pronationRatio * 0.008;

        rig.rWristPivot.rotation.x = lerpVal(rig.rWristPivot.rotation.x, p.rWristX ?? 0);
        rig.rWristPivot.rotation.z = lerpVal(rig.rWristPivot.rotation.z, p.rWristZ ?? 0);
        rig.rHandCluster.position.x = lerpVal(rig.rHandCluster.position.x, (p.rHandGlide ?? 0) * 0.016);

        // Thumb opposition sweep across palm
        const opp = p.rThumbOppose ?? 0;
        rig.rThumbPivot.rotation.y = lerpVal(rig.rThumbPivot.rotation.y, opp * 1.15);
        rig.rThumbPivot.rotation.z = lerpVal(rig.rThumbPivot.rotation.z, opp * 0.68);

        // Left arm
        rig.lShoulderPivot.rotation.set(
          lerpVal(rig.lShoulderPivot.rotation.x, p.lShoulderX ?? 0),
          lerpVal(rig.lShoulderPivot.rotation.y, p.lShoulderY ?? 0),
          lerpVal(rig.lShoulderPivot.rotation.z, p.lShoulderZ ?? 0)
        );
        rig.lElbowPivot.rotation.x = lerpVal(rig.lElbowPivot.rotation.x, p.lElbowX ?? 0);
        rig.lForearmTwist.rotation.y = lerpVal(rig.lForearmTwist.rotation.y, p.lForearmTwist ?? 0);

        // Right leg
        rig.rHipPivot.rotation.set(
          lerpVal(rig.rHipPivot.rotation.x, p.rHipX ?? 0),
          lerpVal(rig.rHipPivot.rotation.y, p.rHipY ?? 0),
          lerpVal(rig.rHipPivot.rotation.z, p.rHipZ ?? 0)
        );
        rig.rKneePivot.rotation.x = lerpVal(rig.rKneePivot.rotation.x, p.rKneeX ?? 0);
        rig.rAnklePivot.rotation.x = lerpVal(rig.rAnklePivot.rotation.x, p.rAnkleX ?? 0);
        rig.rAnklePivot.rotation.z = lerpVal(rig.rAnklePivot.rotation.z, p.rAnkleZ ?? 0);

        // Left leg
        rig.lHipPivot.rotation.set(
          lerpVal(rig.lHipPivot.rotation.x, p.lHipX ?? 0),
          lerpVal(rig.lHipPivot.rotation.y, p.lHipY ?? 0),
          lerpVal(rig.lHipPivot.rotation.z, p.lHipZ ?? 0)
        );
        rig.lKneePivot.rotation.x = lerpVal(rig.lKneePivot.rotation.x, p.lKneeX ?? 0);
        rig.lAnklePivot.rotation.x = lerpVal(rig.lAnklePivot.rotation.x, p.lAnkleX ?? 0);
        rig.lAnklePivot.rotation.z = lerpVal(rig.lAnklePivot.rotation.z, p.lAnkleZ ?? 0);

        // Toggle Layer Dissection: Skin Shell layer
        rig.skinShells.forEach((sh) => {
          sh.visible = showSkinRef.current;
        });

        // Highlight active joint ring with clinical pulse (turns crimson during pathology alert!)
        const activeKey = p.activeJointKey ?? 'rShoulder';
        const isPathologyAlert = Boolean(p.pathologyAlert);
        const pulse = 0.65 + 0.35 * Math.sin(elapsed * (isPathologyAlert ? 7.2 : 4.2));
        Object.entries(rig.jointRings).forEach(([k, ring]) => {
          const mat = ring.material as THREE.MeshBasicMaterial;
          if (k === activeKey) {
            mat.color.set(isPathologyAlert ? '#f43f5e' : '#22d3ee');
            mat.opacity = 0.85 * pulse + 0.15;
            ring.scale.setScalar((isPathologyAlert ? 1.18 : 1.06) + 0.1 * pulse);
          } else {
            mat.color.set('#38bdf8');
            mat.opacity = 0.16;
            ring.scale.setScalar(1);
          }
        });

        // Dual-color Reciprocal Inhibition: Agonists (Coral-Red contracting) vs Antagonists (Ice-Blue elongating)
        const activeMuscleSet = new Set(p.activeMuscles ?? []);
        const antagonistMuscleSet = new Set(p.antagonistMuscles ?? []);
        Object.entries(rig.muscles).forEach(([mId, meshes]) => {
          if (!meshes) return;
          const isAgonist = showMusclesRef.current && activeMuscleSet.has(mId as MuscleGroupId);
          const isAntagonist =
            showMusclesRef.current && !isAgonist && antagonistMuscleSet.has(mId as MuscleGroupId);
          meshes.forEach((mesh) => {
            mesh.visible = showMusclesRef.current;
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (isAgonist) {
              mat.color.set('#fb7185');
              mat.emissive.set('#e11d48');
              mat.emissiveIntensity = 0.55 + 0.3 * pulse;
              mat.opacity = 0.9;
            } else if (isAntagonist) {
              mat.color.set('#38bdf8');
              mat.emissive.set('#0284c7');
              mat.emissiveIntensity = 0.36 + 0.14 * pulse;
              mat.opacity = 0.72;
            } else {
              mat.color.set('#475569');
              mat.emissive.set('#000000');
              mat.emissiveIntensity = 0;
              mat.opacity = 0.16;
            }
          });
        });

        // Position Anatomical Plane & Axis at active joint
        const anchor = rig.jointAnchors[activeKey];
        if (anchor) {
          anchor.getWorldPosition(worldPosVec);
          rig.planeGroup.position.lerp(worldPosVec, 0.25);
        }

        const allowPlanes = !hidePlaneHelperRef.current && (showPlaneRef.current || showAllPlanesRef.current);
        rig.planeGroup.visible = allowPlanes;

        if (allowPlanes) {
          const currentPlane = p.arcPlane ?? activePlaneRef.current;
          rig.sagittalPlane.visible = showAllPlanesRef.current || currentPlane === 'sagittal' || currentPlane === 'multi';
          rig.frontalPlane.visible = showAllPlanesRef.current || currentPlane === 'frontal' || currentPlane === 'multi';
          rig.transversePlane.visible = showAllPlanesRef.current || currentPlane === 'transverse';

          // Align axis rod perpendicular to active plane
          rig.axisRod.visible = !showAllPlanesRef.current && currentPlane !== 'multi';
          if (currentPlane === 'sagittal') {
            rig.axisRod.rotation.set(0, 0, Math.PI / 2); // X-axis (Transverse/Coronal axis)
            (rig.goniometerMesh.material as THREE.MeshBasicMaterial).color.set(PLANES.sagittal.color);
            rig.goniometerMesh.rotation.set(0, Math.PI / 2, 0);
          } else if (currentPlane === 'frontal') {
            rig.axisRod.rotation.set(Math.PI / 2, 0, 0); // Z-axis (Anteroposterior/Sagittal axis)
            (rig.goniometerMesh.material as THREE.MeshBasicMaterial).color.set(PLANES.frontal.color);
            rig.goniometerMesh.rotation.set(0, 0, 0);
          } else if (currentPlane === 'transverse') {
            rig.axisRod.rotation.set(0, 0, 0); // Y-axis (Vertical/Longitudinal axis)
            (rig.goniometerMesh.material as THREE.MeshBasicMaterial).color.set(PLANES.transverse.color);
            rig.goniometerMesh.rotation.set(Math.PI / 2, 0, 0);
          } else {
            (rig.goniometerMesh.material as THREE.MeshBasicMaterial).color.set(PLANES.multi.color);
            rig.goniometerMesh.rotation.set(0, 0, 0);
          }

          // Update 3D goniometer sector arc if angle changed
          const roundedArc = Math.round(Math.max(4, Math.min(358, p.arcAngleDeg ?? 45)));
          if (Math.abs(roundedArc - lastArcAngle) >= 2) {
            lastArcAngle = roundedArc;
            rig.goniometerMesh.geometry.dispose();
            rig.goniometerMesh.geometry = new THREE.CircleGeometry(
              0.24,
              28,
              -Math.PI / 2,
              (roundedArc * Math.PI) / 180
            );
          }
          rig.goniometerMesh.visible = !showAllPlanesRef.current && (p.arcAngleDeg ?? 0) > 2;
        }
      }

      // Smooth camera transition
      if (cameraLerpRef.current.active) {
        camera.position.lerp(cameraLerpRef.current.pos, 0.085);
        controls.target.lerp(cameraLerpRef.current.target, 0.085);
        if (
          camera.position.distanceTo(cameraLerpRef.current.pos) < 0.015 &&
          controls.target.distanceTo(cameraLerpRef.current.target) < 0.015
        ) {
          cameraLerpRef.current.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.removeEventListener('start', stopAutoLerp);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const planeMeta = PLANES[activePlane];

  return (
    <div className={`viewport-stage ${compact ? 'viewport-stage--compact' : ''}`}>
      <div
        ref={containerRef}
        className="viewport-canvas-host"
        role="img"
        aria-label={titleBadge ? `三维交互解剖模型：${titleBadge}` : '三维交互式人体关节生物力学模型'}
      />

      {/* Top-Left Clinical Telemetry Overlay */}
      <div className="viewport-hud-tl">
        {titleBadge && (
          <div className="viewport-title-chip">
            <span className="viewport-live-dot" aria-hidden="true" />
            <div>
              <div className="viewport-title-main">{titleBadge}</div>
              {subtitleBadge && (
                <div className="viewport-title-sub" lang="en">
                  {subtitleBadge}
                </div>
              )}
            </div>
          </div>
        )}
        {pathologyBadge && (
          <div className="viewport-pathology-chip" role="status">
            <ShieldAlert size={13} aria-hidden="true" />
            <span>病理仿真：{pathologyBadge}</span>
          </div>
        )}
        {!hidePlaneHelper && (
          <div
            className="viewport-plane-chip"
            style={{ borderColor: `${planeMeta.color}66` }}
          >
            <span
              className="plane-swatch"
              style={{ backgroundColor: planeMeta.color }}
              aria-hidden="true"
            />
            <span>
              {planeMeta.nameZh} · {planeMeta.axisZh}
            </span>
          </div>
        )}
      </div>

      {/* Top-Right Angle Readout */}
      {angleValueLabel && (
        <div className="viewport-hud-tr" aria-live="off">
          <span className="telemetry-kicker">实时关节角 ROM</span>
          <span className="telemetry-value">{angleValueLabel}</span>
          {romMaxLabel && <span className="telemetry-sub">生理范围 {romMaxLabel}</span>}
        </div>
      )}

      {/* Bottom Camera & Layer Toolbar */}
      <div className="viewport-toolbar" role="toolbar" aria-label="三维视口视角与图层控制">
        <div className="viewport-toolbar-group">
          <button
            type="button"
            className={`vp-btn ${activeCamButton === 'auto' ? 'is-active' : ''}`}
            onClick={() => moveCameraTo(cameraPreset, 'auto')}
          >
            <Eye size={14} aria-hidden="true" />
            聚焦关节
          </button>
          <button
            type="button"
            className={`vp-btn ${activeCamButton === 'front' ? 'is-active' : ''}`}
            onClick={() => moveCameraTo('full-front', 'front')}
          >
            正面
          </button>
          <button
            type="button"
            className={`vp-btn ${activeCamButton === 'side' ? 'is-active' : ''}`}
            onClick={() => moveCameraTo('full-side', 'side')}
          >
            侧面
          </button>
          <button
            type="button"
            className={`vp-btn ${activeCamButton === 'back' ? 'is-active' : ''}`}
            onClick={() => moveCameraTo('full-back', 'back')}
          >
            背面
          </button>
        </div>

        <div className="viewport-toolbar-group">
          {pathologyBadge && (
          <div className="viewport-pathology-chip" role="status">
            <ShieldAlert size={13} aria-hidden="true" />
            <span>病理仿真：{pathologyBadge}</span>
          </div>
        )}
        {!hidePlaneHelper && (
            <>
              <button
                type="button"
                className={`vp-btn ${showPlane && !showAllPlanes ? 'is-active' : ''}`}
                aria-pressed={showPlane}
                onClick={() => {
                  setShowAllPlanes(false);
                  setShowPlane((v) => !v);
                }}
              >
                <Layers size={14} aria-hidden="true" />
                解剖平面
              </button>
              <button
                type="button"
                className={`vp-btn ${showAllPlanes ? 'is-active' : ''}`}
                aria-pressed={showAllPlanes}
                onClick={() => {
                  setShowAllPlanes((v) => !v);
                  setShowPlane(true);
                }}
              >
                三平面叠加
              </button>
            </>
          )}
          <button
            type="button"
            className={`vp-btn ${showSkin ? 'is-active' : ''}`}
            aria-pressed={showSkin}
            onClick={() => setShowSkin((v) => !v)}
          >
            <User size={14} aria-hidden="true" />
            体表层
          </button>
          <button
            type="button"
            className={`vp-btn ${showMuscles ? 'is-active' : ''}`}
            aria-pressed={showMuscles}
            onClick={() => setShowMuscles((v) => !v)}
          >
            <Sparkles size={14} aria-hidden="true" />
            肌群层
          </button>
          {onTogglePlay && (
            <button
              type="button"
              className="vp-btn vp-btn--accent"
              onClick={onTogglePlay}
              aria-label={isPlaying ? '暂停三维演示动画' : '播放三维演示动画'}
            >
              {isPlaying ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              {isPlaying ? '暂停' : '播放'}
            </button>
          )}
          <button
            type="button"
            className="vp-btn"
            onClick={() => moveCameraTo(cameraPreset, 'auto')}
            aria-label="重置三维视角"
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
