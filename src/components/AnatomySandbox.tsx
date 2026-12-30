import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Sliders,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import { JOINT_MOTIONS, MOTION_BY_ID, PLANES, REGIONS } from '../data/anatomyData';
import type { PlaneId, RegionId } from '../types/kinesio';
import { AnatomyViewport3D } from './AnatomyViewport3D';

interface AnatomySandboxProps {
  exploredMotionIds: string[];
  onExploreMotion: (motionId: string) => void;
  onExplorePathology: (motionId: string, conditionName: string) => void;
  onJumpToAIPose: (protocolId?: string) => void;
}

const REGION_TO_AI_PROTOCOL: Partial<Record<RegionId, string>> = {
  shoulder: 'ai-shoulder-abduction',
  elbow: 'ai-elbow-flexion',
  trunk: 'ai-trunk-lateral',
  scapula: 'ai-archery-synergy',
};

export const AnatomySandbox: React.FC<AnatomySandboxProps> = ({
  exploredMotionIds,
  onExploreMotion,
  onExplorePathology,
  onJumpToAIPose,
}) => {
  const [selectedRegion, setSelectedRegion] = useState<RegionId>('shoulder');
  const [selectedMotionId, setSelectedMotionId] = useState<string>('shoulder-abduction');
  const [planeFilter, setPlaneFilter] = useState<PlaneId | 'all'>('all');
  const [pathologyMode, setPathologyMode] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    return true;
  });
  const [speed, setSpeed] = useState<number>(1);
  const [progress, setProgress] = useState<number>(0.65);

  const activeMotion = MOTION_BY_ID[selectedMotionId] ?? JOINT_MOTIONS[0];
  const activePlaneMeta = PLANES[activeMotion.plane];

  const regionMotions = useMemo(() => {
    return JOINT_MOTIONS.filter((m) => {
      if (planeFilter !== 'all') {
        return m.plane === planeFilter;
      }
      return m.regionId === selectedRegion;
    });
  }, [selectedRegion, planeFilter]);

  useEffect(() => {
    onExploreMotion(activeMotion.id);
    if (!activeMotion.pathology) {
      setPathologyMode(false);
    }
  }, [activeMotion.id, activeMotion.pathology, onExploreMotion]);

  useEffect(() => {
    if (pathologyMode && activeMotion.pathology) {
      onExplorePathology(activeMotion.id, activeMotion.pathology.conditionName);
    }
  }, [pathologyMode, activeMotion.id, activeMotion.pathology, onExplorePathology]);

  // Smooth ping-pong animation loop when playing
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let start = performance.now();
    const isLoop = activeMotion.plane === 'multi' && activeMotion.id.includes('circumduction');

    const tick = (now: number) => {
      const dt = ((now - start) / 1000) * speed;
      if (isLoop) {
        setProgress((dt * 0.36) % 1);
      } else {
        // Smooth eased hold at peak so learners can inspect maximal ROM clearly
        const raw = 0.5 - 0.5 * Math.cos(dt * 1.65);
        const eased = Math.min(1, Math.max(0, raw * 1.18 - 0.09));
        setProgress(eased);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, activeMotion.id, activeMotion.plane]);

  const isPathologyActive = pathologyMode && Boolean(activeMotion.pathology);

  const currentPose = useMemo(() => {
    if (isPathologyActive && activeMotion.pathology) {
      return activeMotion.pathology.evaluatePathologyPose(progress);
    }
    const basePose = activeMotion.evaluatePose(progress);
    return {
      ...basePose,
      antagonistMuscles: basePose.antagonistMuscles ?? activeMotion.antagonistMuscles,
    };
  }, [activeMotion, progress, isPathologyActive]);

  const currentNumericVal = useMemo(() => {
    if (isPathologyActive && activeMotion.pathology) {
      const val = activeMotion.pathology.maxRomDeg * progress;
      return `${val.toFixed(0)}${activeMotion.unit}`;
    }
    const val = activeMotion.romMin + (activeMotion.romMax - activeMotion.romMin) * progress;
    return `${val.toFixed(activeMotion.unit === 'cm' ? 1 : 0)}${activeMotion.unit}`;
  }, [activeMotion, progress, isPathologyActive]);

  const exploredSet = useMemo(() => new Set(exploredMotionIds), [exploredMotionIds]);

  const handleSelectRegion = (regionId: RegionId) => {
    setPlaneFilter('all');
    setSelectedRegion(regionId);
    const first = JOINT_MOTIONS.find((m) => m.regionId === regionId);
    if (first) setSelectedMotionId(first.id);
  };

  const handlePlaneFilter = (plane: PlaneId | 'all') => {
    setPlaneFilter(plane);
    if (plane !== 'all') {
      const first = JOINT_MOTIONS.find((m) => m.plane === plane);
      if (first) {
        setSelectedRegion(first.regionId);
        setSelectedMotionId(first.id);
      }
    }
  };

  const matchedAIProtocol = REGION_TO_AI_PROTOCOL[activeMotion.regionId];

  return (
    <div className="sandbox-layout">
      {/* Top Anatomical Planes Quick Reference Strip */}
      <section className="planes-strip" aria-label="运动的平面与轴快速筛选">
        <div className="planes-strip-header">
          <div className="planes-strip-title">
            <Compass size={16} aria-hidden="true" />
            <span>运动的平面与轴（点击可按解剖平面筛选全身动作）</span>
          </div>
          <span className="progress-pill">
            已探索知识点 <strong>{exploredMotionIds.length}</strong> / {JOINT_MOTIONS.length}
          </span>
        </div>
        <div className="plane-pills-row">
          <button
            type="button"
            className={`plane-filter-btn ${planeFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => handlePlaneFilter('all')}
          >
            按 7 大解剖区域浏览
          </button>
          {(['sagittal', 'frontal', 'transverse', 'multi'] as PlaneId[]).map((pid) => {
            const p = PLANES[pid];
            return (
              <button
                key={pid}
                type="button"
                className={`plane-filter-btn ${planeFilter === pid ? 'is-active' : ''}`}
                style={{ '--plane-accent': p.color } as React.CSSProperties}
                onClick={() => handlePlaneFilter(pid)}
              >
                <span className="plane-dot" style={{ backgroundColor: p.color }} aria-hidden="true" />
                <span>{p.nameZh}</span>
                <span className="plane-axis-tag">{p.axisZh}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main 3-Column Studio Grid */}
      <div className="sandbox-grid">
        {/* Left Rail: Regions + Motion List */}
        <aside className="studio-card sandbox-rail" aria-label="解剖部位与运动列表">
          {planeFilter === 'all' ? (
            <>
              <h2 className="card-section-title">解剖部位（7 大系统区域）</h2>
              <div className="region-chip-list">
                {REGIONS.map((region) => {
                  const motionsInRegion = JOINT_MOTIONS.filter((m) => m.regionId === region.id);
                  const doneCount = motionsInRegion.filter((m) => exploredSet.has(m.id)).length;
                  const active = selectedRegion === region.id;
                  return (
                    <button
                      key={region.id}
                      type="button"
                      className={`region-item-btn ${active ? 'is-active' : ''}`}
                      onClick={() => handleSelectRegion(region.id)}
                    >
                      <div className="region-item-top">
                        <span className="region-item-zh">{region.nameZh}</span>
                        <span className="region-item-count">
                          {doneCount}/{motionsInRegion.length}
                        </span>
                      </div>
                      <span className="region-item-en" lang="en">
                        {region.nameEn}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="plane-filter-banner" style={{ borderColor: `${PLANES[planeFilter].color}55` }}>
              <div className="plane-filter-banner-title">
                <span
                  className="plane-dot"
                  style={{ backgroundColor: PLANES[planeFilter].color }}
                  aria-hidden="true"
                />
                <strong>{PLANES[planeFilter].nameZh}</strong>（<span lang="en">{PLANES[planeFilter].nameEn}</span>）
              </div>
              <p>{PLANES[planeFilter].summary}</p>
            </div>
          )}

          <h3 className="card-section-subtitle">
            {planeFilter === 'all'
              ? `${REGIONS.find((r) => r.id === selectedRegion)?.nameZh} · 运动目录`
              : `${PLANES[planeFilter].nameZh} · 全部关联运动 (${regionMotions.length})`}
          </h3>
          <div className="motion-list">
            {regionMotions.map((motion) => {
              const isSelected = motion.id === activeMotion.id;
              const isExplored = exploredSet.has(motion.id);
              const pm = PLANES[motion.plane];
              return (
                <button
                  key={motion.id}
                  type="button"
                  className={`motion-list-btn ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => {
                    setSelectedMotionId(motion.id);
                    setSelectedRegion(motion.regionId);
                  }}
                >
                  <div className="motion-list-left">
                    <span
                      className="motion-plane-bar"
                      style={{ backgroundColor: pm.color }}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="motion-list-name">
                        {planeFilter === 'all' ? motion.shortLabel : motion.nameZh}
                        {motion.pathology && <span className="pathology-mini-tag">含病理</span>}
                      </div>
                      <div className="motion-list-meta">
                        {pm.nameZh} · ROM {motion.romMin}–{motion.romMax}
                        {motion.unit}
                      </div>
                    </div>
                  </div>
                  {isExplored && (
                    <CheckCircle2
                      size={15}
                      className="explored-icon"
                      aria-label="已学习"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center Stage: 3D Interactive Viewport + Pathology Switch + Goniometer Scrubber */}
        <section className="sandbox-center" aria-label="三维关节运动演示视口">
          {activeMotion.pathology && (
            <div className="pathology-toggle-bar" role="group" aria-label="正常生理与临床病理仿真对比">
              <div className="pathology-toggle-info">
                <Stethoscope size={15} aria-hidden="true" />
                <span>
                  {isPathologyActive
                    ? `正在演示临床病理：${activeMotion.pathology.conditionName}（${activeMotion.pathology.clinicalSign}）`
                    : `本关节支持临床病理仿真对照：${activeMotion.pathology.conditionName}`}
                </span>
              </div>
              <div className="pathology-segmented">
                <button
                  type="button"
                  className={`seg-btn ${!isPathologyActive ? 'is-active' : ''}`}
                  onClick={() => setPathologyMode(false)}
                >
                  健康生理态
                </button>
                <button
                  type="button"
                  className={`seg-btn seg-btn--path ${isPathologyActive ? 'is-active' : ''}`}
                  onClick={() => setPathologyMode(true)}
                >
                  临床病理态
                </button>
              </div>
            </div>
          )}

          <AnatomyViewport3D
            pose={currentPose}
            cameraPreset={activeMotion.cameraPreset}
            activePlane={activeMotion.plane}
            titleBadge={activeMotion.nameZh}
            subtitleBadge={activeMotion.nameEn}
            pathologyBadge={
              isPathologyActive && activeMotion.pathology
                ? activeMotion.pathology.conditionName
                : undefined
            }
            angleValueLabel={currentNumericVal}
            romMaxLabel={
              isPathologyActive && activeMotion.pathology
                ? `受限 ≤${activeMotion.pathology.maxRomDeg}${activeMotion.unit}`
                : `${activeMotion.romMin}–${activeMotion.romMax}${activeMotion.unit}`
            }
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((v) => !v)}
            onPickRegion={handleSelectRegion}
          />

          {/* Manual Goniometer Scrubber Bar + Muscle Color Legend */}
          <div className="studio-card scrubber-bar">
            <div className="scrubber-top">
              <label htmlFor="rom-scrubber" className="scrubber-label">
                <Sliders size={15} aria-hidden="true" />
                <span>手动关节角度量角器（拖动逐帧观察骨骼、原动肌与拮抗肌交互抑制）</span>
              </label>
              <div className="speed-pills" role="group" aria-label="演示动画倍速">
                {[0.5, 1, 1.5].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    className={`speed-pill ${speed === sp ? 'is-active' : ''}`}
                    onClick={() => setSpeed(sp)}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
            </div>
            <div className="scrubber-input-row">
              <span className="mono-num">{activeMotion.romMin}{activeMotion.unit}</span>
              <input
                id="rom-scrubber"
                type="range"
                min={0}
                max={100}
                value={Math.round(progress * 100)}
                onChange={(e) => {
                  setIsPlaying(false);
                  setProgress(Number(e.target.value) / 100);
                }}
                className="clinical-slider"
              />
              <span className="mono-num">
                {isPathologyActive && activeMotion.pathology
                  ? `${activeMotion.pathology.maxRomDeg}${activeMotion.unit}`
                  : `${activeMotion.romMax}${activeMotion.unit}`}
              </span>
              <span className="scrubber-readout">{currentNumericVal}</span>
            </div>
            <div className="viewport-legend-row">
              <span>
                <i className="legend-dot legend-dot--agonist" aria-hidden="true" />
                珊瑚红：原动肌主动收缩
              </span>
              <span>
                <i className="legend-dot legend-dot--antagonist" aria-hidden="true" />
                冰蓝：拮抗肌离心伸展
              </span>
              <span>💡 提示：直接点击 3D 人体模型的任意发光关节环即可快速切换解剖部位</span>
            </div>
          </div>
        </section>

        {/* Right Monograph Inspector */}
        <aside className="studio-card monograph-panel" aria-label="临床解剖与生物力学解析">
          <div className="monograph-header">
            <span
              className="plane-badge-pill"
              style={{
                backgroundColor: `${activePlaneMeta.color}1a`,
                color: activePlaneMeta.color,
                borderColor: `${activePlaneMeta.color}55`,
              }}
            >
              {activePlaneMeta.nameZh} · {activeMotion.axisZh}
            </span>
            <h2 className="monograph-title">{activeMotion.nameZh}</h2>
            <p className="monograph-en" lang="en">
              {activeMotion.nameEn} · {activeMotion.axisEn}
            </p>
          </div>

          <div className="rom-gauge-box">
            <div className="rom-gauge-row">
              <span>正常生理活动度 (ROM)</span>
              <strong className="mono-num">
                {activeMotion.romMin} – {activeMotion.romMax}
                {activeMotion.unit}
              </strong>
            </div>
            <div className="rom-track" aria-hidden="true">
              <div
                className="rom-fill"
                style={{
                  width: `${Math.max(4, progress * 100)}%`,
                  backgroundColor: activePlaneMeta.color,
                }}
              />
            </div>
          </div>

          <div className="monograph-block">
            <h3 className="monograph-block-title">
              <Activity size={15} aria-hidden="true" />
              原动肌与拮抗肌协同
            </h3>
            <div className="muscle-group-row">
              <span className="muscle-label muscle-label--agonist">原动肌</span>
              <div className="tag-wrap">
                {activeMotion.agonists.map((ag) => (
                  <span key={ag} className="clinical-tag clinical-tag--agonist">
                    {ag}
                  </span>
                ))}
              </div>
            </div>
            <div className="muscle-group-row">
              <span className="muscle-label muscle-label--antagonist">拮抗肌</span>
              <div className="tag-wrap">
                {activeMotion.antagonists.map((ant) => (
                  <span key={ant} className="clinical-tag">
                    {ant}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="monograph-block">
            <h3 className="monograph-block-title">
              <BookOpen size={15} aria-hidden="true" />
              生物力学机制与日常场景
            </h3>
            <p className="monograph-text">{activeMotion.biomechanicsDesc}</p>
            <p className="monograph-example">
              <strong>典型动作：</strong>
              {activeMotion.dailyExample}
            </p>
          </div>

          {isPathologyActive && activeMotion.pathology && (
            <div className="monograph-callout monograph-callout--pathology">
              <div className="callout-head">
                <Stethoscope size={14} aria-hidden="true" />
                <span>病理生物力学机制：{activeMotion.pathology.conditionName}</span>
              </div>
              <p>{activeMotion.pathology.mechanism}</p>
            </div>
          )}

          <div className="monograph-callout monograph-callout--clinical">
            <div className="callout-head">
              <Sparkles size={14} aria-hidden="true" />
              <span>临床与体格检查要点</span>
            </div>
            <p>{activeMotion.clinicalPearl}</p>
          </div>

          <div className="monograph-callout monograph-callout--warn">
            <div className="callout-head">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>高频易混淆警示</span>
            </div>
            <p>{activeMotion.commonMistake}</p>
          </div>

          {matchedAIProtocol && (
            <button
              type="button"
              className="primary-action-btn"
              onClick={() => onJumpToAIPose(matchedAIProtocol)}
            >
              <span>前往 AI 视觉实验室实测此关节</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          )}
        </aside>
      </div>
    </div>
  );
};
