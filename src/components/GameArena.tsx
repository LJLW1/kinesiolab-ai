import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronRight,
  Crosshair,
  Flame,
  Gamepad2,
  RotateCcw,
  Timer,
  XCircle,
  Zap,
} from 'lucide-react';
import { JOINT_MOTIONS, MOTION_BY_ID, PLANES } from '../data/anatomyData';
import { CALIBRATION_TASKS, SCENARIO_QUESTS } from '../data/scenariosData';
import type { PlaneId, RegionId } from '../types/kinesio';
import { AnatomyViewport3D } from './AnatomyViewport3D';

type GameSubMode = 'quest' | 'calibration' | 'drill';

interface GameArenaProps {
  completedQuestIds: string[];
  completedCalibrationIds: string[];
  drillBestScore: number;
  onCompleteQuest: (questId: string, scoreEarned: number) => void;
  onCompleteCalibration: (taskId: string, errorDeg: number) => void;
  onRecordDrillResult: (
    finalScore: number,
    correctCount: number,
    totalCount: number,
    misses: { expected: string; chosen: string; regionId: RegionId }[]
  ) => void;
  onAnnounce: (msg: string) => void;
}

interface DrillQuestion {
  motionId: string;
  options: { id: string; label: string }[];
}

function buildDrillQuestion(excludeId?: string): DrillQuestion {
  const pool = JOINT_MOTIONS.filter((m) => m.id !== excludeId);
  const target = pool[Math.floor(Math.random() * pool.length)];

  // Pick smart distractors: preferentially same region or same plane for clinical discrimination!
  const sameRegion = JOINT_MOTIONS.filter(
    (m) => m.id !== target.id && m.regionId === target.regionId
  );
  const otherConfusers = JOINT_MOTIONS.filter(
    (m) => m.id !== target.id && m.regionId !== target.regionId
  );

  const shuffledSame = [...sameRegion].sort(() => Math.random() - 0.5).slice(0, 2);
  const needed = 3 - shuffledSame.length;
  const shuffledOther = [...otherConfusers].sort(() => Math.random() - 0.5).slice(0, needed);

  const options = [target, ...shuffledSame, ...shuffledOther]
    .sort(() => Math.random() - 0.5)
    .map((m) => ({ id: m.id, label: `${m.nameZh} (${m.shortLabel.split(' ').slice(1).join(' ')})` }));

  return { motionId: target.id, options };
}

export const GameArena: React.FC<GameArenaProps> = ({
  completedQuestIds,
  completedCalibrationIds,
  drillBestScore,
  onCompleteQuest,
  onCompleteCalibration,
  onRecordDrillResult,
  onAnnounce,
}) => {
  const [subMode, setSubMode] = useState<GameSubMode>('quest');

  // Shared 3D animation clock for Quest & Drill
  const [animPhase, setAnimPhase] = useState(0.5);
  const [isPlaying, setIsPlaying] = useState(true);

  useEffect(() => {
    if (!isPlaying || subMode === 'calibration') return;
    let rafId = 0;
    const start = performance.now();
    const loop = (now: number) => {
      const t = (now - start) / 1000;
      const p = 0.5 - 0.5 * Math.cos(t * 1.7);
      setAnimPhase(p);
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, subMode]);

  // ==================== SUB-MODE 1: SCENARIO KINEMATIC QUEST ====================
  const [questIdx, setQuestIdx] = useState(0);
  const [stepIdx, setStepIdx] = useState(0);
  const [pickedPlane, setPickedPlane] = useState<PlaneId | null>(null);
  const [pickedMotion, setPickedMotion] = useState<string | null>(null);
  const [pickedSynergy, setPickedSynergy] = useState<string | null>(null);
  const [questSubmitted, setQuestSubmitted] = useState(false);
  const [questCombo, setQuestCombo] = useState(0);
  const [questRunScore, setQuestRunScore] = useState(0);
  const [questFinishedBanner, setQuestFinishedBanner] = useState(false);

  const activeQuest = SCENARIO_QUESTS[questIdx];
  const activeStep = activeQuest.steps[stepIdx];

  const resetQuestStep = () => {
    setPickedPlane(null);
    setPickedMotion(null);
    setPickedSynergy(null);
    setQuestSubmitted(false);
  };

  const selectQuest = (index: number) => {
    setQuestIdx(index);
    setStepIdx(0);
    setQuestRunScore(0);
    setQuestFinishedBanner(false);
    resetQuestStep();
  };

  const handleSubmitQuestStep = () => {
    if (!pickedPlane || !pickedMotion || !pickedSynergy || questSubmitted) return;
    setQuestSubmitted(true);
    const planeOk = pickedPlane === activeStep.correctPlane;
    const motionOk = pickedMotion === activeStep.correctMotionId;
    const synergyOk = pickedSynergy === activeStep.correctSynergy;
    const correctCount = Number(planeOk) + Number(motionOk) + Number(synergyOk);
    const allCorrect = correctCount === 3;

    const earned = allCorrect ? 100 + questCombo * 20 : correctCount * 25;
    const nextScore = questRunScore + earned;
    setQuestRunScore(nextScore);
    setQuestCombo(allCorrect ? questCombo + 1 : 0);
    onAnnounce(
      allCorrect
        ? `运动链拆解全部正确！获得 ${earned} 分。`
        : `命中 ${correctCount} / 3 项，请查看下方生物力学解析。`
    );

    if (stepIdx === activeQuest.steps.length - 1) {
      onCompleteQuest(activeQuest.id, nextScore);
      setQuestFinishedBanner(true);
    }
  };

  const handleNextQuestStep = () => {
    if (stepIdx < activeQuest.steps.length - 1) {
      setStepIdx((s) => s + 1);
      resetQuestStep();
    } else {
      const nextQ = (questIdx + 1) % SCENARIO_QUESTS.length;
      selectQuest(nextQ);
    }
  };

  // ==================== SUB-MODE 2: BIOMECHANICS ROM CALIBRATION ====================
  const [calIdx, setCalIdx] = useState(0);
  const [calPlane, setCalPlane] = useState<PlaneId>('sagittal');
  const [calAngle, setCalAngle] = useState(30);
  const [calResult, setCalResult] = useState<{
    grade: 'S' | 'A' | 'B' | 'RETRY';
    planeOk: boolean;
    errorDeg: number;
    message: string;
  } | null>(null);

  const activeCalTask = CALIBRATION_TASKS[calIdx];
  const activeCalMotion = MOTION_BY_ID[activeCalTask.motionId];

  const selectCalTask = (index: number) => {
    setCalIdx(index);
    setCalPlane('sagittal');
    setCalAngle(25);
    setCalResult(null);
  };

  const calProgress = useMemo(() => {
    const span = Math.max(1, activeCalMotion.romMax - activeCalMotion.romMin);
    return Math.max(0, Math.min(1, (calAngle - activeCalMotion.romMin) / span));
  }, [calAngle, activeCalMotion]);

  const handleSubmitCalibration = () => {
    const planeOk = calPlane === activeCalTask.targetPlane;
    const errorDeg = Math.abs(calAngle - activeCalTask.targetAngle);
    const angleOk = errorDeg <= activeCalTask.toleranceDeg;

    let grade: 'S' | 'A' | 'B' | 'RETRY' = 'RETRY';
    let message = '';

    if (planeOk && errorDeg <= activeCalTask.toleranceDeg * 0.45) {
      grade = 'S';
      message = `精准级 S！解剖平面正确，关节角度误差仅 ${errorDeg.toFixed(0)}°，达到临床规范查体标准。`;
    } else if (planeOk && angleOk) {
      grade = 'A';
      message = `优秀级 A！平面正确，角度误差 ${errorDeg.toFixed(0)}° 落在临床容差（±${activeCalTask.toleranceDeg}°）内。`;
    } else if (angleOk && !planeOk) {
      grade = 'B';
      message = `角度已达标（误差 ${errorDeg.toFixed(0)}°），但运动平面选错了！正确平面应为【${PLANES[activeCalTask.targetPlane].nameZh}】。`;
    } else {
      grade = 'RETRY';
      message = `校准偏差较大：${!planeOk ? `平面应为【${PLANES[activeCalTask.targetPlane].nameZh}】；` : ''}目标角度为 ${activeCalTask.targetAngle}°（当前 ${calAngle}°，误差 ${errorDeg.toFixed(0)}°）。`;
    }

    setCalResult({ grade, planeOk, errorDeg, message });
    onAnnounce(message);
    if (grade === 'S' || grade === 'A') {
      onCompleteCalibration(activeCalTask.id, errorDeg);
    }
  };

  // ==================== SUB-MODE 3: 60s RAPID DIAGNOSTIC DRILL ====================
  const [drillActive, setDrillActive] = useState(false);
  const [drillFinished, setDrillFinished] = useState(false);
  const [drillHardMode, setDrillHardMode] = useState(false);
  const [drillTimeLeft, setDrillTimeLeft] = useState(60);
  const [drillScore, setDrillScore] = useState(0);
  const [drillStreak, setDrillStreak] = useState(0);
  const [drillCorrect, setDrillCorrect] = useState(0);
  const [drillTotal, setDrillTotal] = useState(0);
  const [drillMisses, setDrillMisses] = useState<
    { expected: string; chosen: string; regionId: RegionId }[]
  >([]);
  const [drillFeedback, setDrillFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [drillQuestion, setDrillQuestion] = useState<DrillQuestion>(() => buildDrillQuestion());

  useEffect(() => {
    if (!drillActive) return;
    const interval = window.setInterval(() => {
      setDrillTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          setDrillActive(false);
          setDrillFinished(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [drillActive]);

  // Persist drill result when finished
  useEffect(() => {
    if (drillFinished && drillTotal > 0) {
      onRecordDrillResult(drillScore, drillCorrect, drillTotal, drillMisses);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drillFinished]);

  const startDrill = () => {
    setDrillActive(true);
    setDrillFinished(false);
    setDrillTimeLeft(60);
    setDrillScore(0);
    setDrillStreak(0);
    setDrillCorrect(0);
    setDrillTotal(0);
    setDrillMisses([]);
    setDrillFeedback(null);
    setDrillQuestion(buildDrillQuestion());
    onAnnounce('60 秒临床辨析极速赛已开始！');
  };

  const handleAnswerDrill = (chosenId: string) => {
    if (!drillActive) return;
    const targetMotion = MOTION_BY_ID[drillQuestion.motionId];
    const chosenMotion = MOTION_BY_ID[chosenId];
    const isOk = chosenId === drillQuestion.motionId;

    setDrillTotal((t) => t + 1);
    if (isOk) {
      const bonus = (drillHardMode ? 140 : 100) + drillStreak * 20;
      setDrillScore((s) => s + bonus);
      setDrillStreak((st) => st + 1);
      setDrillCorrect((c) => c + 1);
      setDrillFeedback({
        ok: true,
        text: `正确！+${bonus} 分 · ${targetMotion.nameZh}（${PLANES[targetMotion.plane].nameZh}）`,
      });
    } else {
      setDrillStreak(0);
      setDrillMisses((prev) => [
        ...prev,
        {
          expected: targetMotion.nameZh,
          chosen: chosenMotion?.nameZh ?? chosenId,
          regionId: targetMotion.regionId,
        },
      ]);
      setDrillFeedback({
        ok: false,
        text: `易错提示：正确为【${targetMotion.nameZh}】！${targetMotion.commonMistake}`,
      });
    }
    setDrillQuestion(buildDrillQuestion(drillQuestion.motionId));
  };

  // Compute current 3D pose depending on sub-mode
  const stageData = useMemo(() => {
    if (subMode === 'quest') {
      return {
        pose: activeQuest.evaluateScenePose(animPhase),
        cameraPreset: activeQuest.cameraPreset,
        activePlane: activeStep.correctPlane,
        titleBadge: activeQuest.title,
        subtitleBadge: activeQuest.tag,
        angleLabel: `${Math.round(activeQuest.evaluateScenePose(animPhase).arcAngleDeg ?? 0)}°`,
        hidePlane: !questSubmitted,
      };
    }
    if (subMode === 'calibration') {
      const pose = activeCalMotion.evaluatePose(calProgress);
      return {
        pose: { ...pose, arcPlane: calPlane, arcAngleDeg: calAngle },
        cameraPreset: activeCalMotion.cameraPreset,
        activePlane: calPlane,
        titleBadge: `校准目标 · ${activeCalMotion.nameZh}`,
        subtitleBadge: activeCalMotion.nameEn,
        angleLabel: `${calAngle}°`,
        hidePlane: false,
      };
    }
    const drillMotion = MOTION_BY_ID[drillQuestion.motionId];
    const pose = drillMotion.evaluatePose(animPhase);
    return {
      pose,
      cameraPreset: drillMotion.cameraPreset,
      activePlane: drillMotion.plane,
      titleBadge: drillActive ? '临床未知动作 · 请辨析' : drillMotion.nameZh,
      subtitleBadge: drillActive ? 'Diagnostic Challenge' : drillMotion.nameEn,
      angleLabel: `${Math.round(pose.arcAngleDeg ?? 0)}°`,
      hidePlane: drillHardMode && drillActive,
    };
  }, [
    subMode,
    activeQuest,
    activeStep,
    animPhase,
    questSubmitted,
    activeCalMotion,
    calProgress,
    calPlane,
    calAngle,
    drillQuestion.motionId,
    drillActive,
    drillHardMode,
  ]);

  return (
    <div className="game-layout">
      {/* Mode Switcher Sub-Header */}
      <div className="game-mode-bar" role="tablist" aria-label="教学小游戏与互动作业模式">
        <button
          type="button"
          role="tab"
          aria-selected={subMode === 'quest'}
          className={`game-mode-pill ${subMode === 'quest' ? 'is-active' : ''}`}
          onClick={() => setSubMode('quest')}
        >
          <Gamepad2 size={16} aria-hidden="true" />
          <div>
            <strong>关卡一 · 场景运动链拆解</strong>
            <span>玄武门骑射 / 跳投 / 急诊崴脚 ({completedQuestIds.length}/{SCENARIO_QUESTS.length})</span>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subMode === 'calibration'}
          className={`game-mode-pill ${subMode === 'calibration' ? 'is-active' : ''}`}
          onClick={() => setSubMode('calibration')}
        >
          <Crosshair size={16} aria-hidden="true" />
          <div>
            <strong>关卡二 · 生物力学调校师</strong>
            <span>平面选择 + 精确 ROM 实操 ({completedCalibrationIds.length}/{CALIBRATION_TASKS.length})</span>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subMode === 'drill'}
          className={`game-mode-pill ${subMode === 'drill' ? 'is-active' : ''}`}
          onClick={() => setSubMode('drill')}
        >
          <Zap size={16} aria-hidden="true" />
          <div>
            <strong>关卡三 · 60s 临床辨析极速赛</strong>
            <span>高频易错术语抢答 · 历史最高 {drillBestScore} 分</span>
          </div>
        </button>
      </div>

      {/* Main Two-Column Arena */}
      <div className="arena-grid">
        {/* Left: Live 3D Stage */}
        <div className="arena-viewport-col">
          <AnatomyViewport3D
            pose={stageData.pose}
            cameraPreset={stageData.cameraPreset}
            activePlane={stageData.activePlane}
            titleBadge={stageData.titleBadge}
            subtitleBadge={stageData.subtitleBadge}
            angleValueLabel={stageData.angleLabel}
            isPlaying={subMode === 'calibration' ? undefined : isPlaying}
            onTogglePlay={subMode === 'calibration' ? undefined : () => setIsPlaying((v) => !v)}
            hidePlaneHelper={stageData.hidePlane}
          />
        </div>

        {/* Right: Interactive Challenge Panel */}
        <div className="studio-card arena-panel">
          {/* ============ MODE 1: SCENARIO QUEST ============ */}
          {subMode === 'quest' && (
            <div className="quest-panel-inner">
              <div className="scenario-selector-row">
                {SCENARIO_QUESTS.map((q, idx) => {
                  const done = completedQuestIds.includes(q.id);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      className={`scenario-tab-btn ${idx === questIdx ? 'is-active' : ''}`}
                      onClick={() => selectQuest(idx)}
                    >
                      <span>{q.title.split('·')[0].trim()}</span>
                      {done && <CheckCircle2 size={13} className="explored-icon" aria-label="已通关" />}
                    </button>
                  );
                })}
              </div>

              <div className="quest-story-box">
                <div className="quest-meta-row">
                  <span className="quest-tag">{activeQuest.tag}</span>
                  <span className="combo-badge">
                    <Flame size={14} aria-hidden="true" />
                    连击 {questCombo} · 本关得分 {questRunScore}
                  </span>
                </div>
                <h2 className="quest-title">{activeQuest.title}</h2>
                <p className="quest-story-text">{activeQuest.storyHook}</p>
              </div>

              <div className="quest-step-card">
                <div className="step-progress-header">
                  <strong>{activeStep.phaseTitle}</strong>
                  <span className="mono-num">
                    Step {stepIdx + 1} / {activeQuest.steps.length}
                  </span>
                </div>
                <p className="step-prompt">{activeStep.phaseDesc}</p>

                {/* Slot 1: Plane */}
                <fieldset className="builder-fieldset">
                  <legend className="builder-legend">1. 选择主导运动平面</legend>
                  <div className="builder-options-row">
                    {activeStep.planeOptions.map((pid) => {
                      const pm = PLANES[pid];
                      const selected = pickedPlane === pid;
                      const showRight = questSubmitted && pid === activeStep.correctPlane;
                      const showWrong = questSubmitted && selected && !showRight;
                      return (
                        <button
                          key={pid}
                          type="button"
                          disabled={questSubmitted}
                          className={`choice-chip ${selected ? 'is-selected' : ''} ${
                            showRight ? 'is-correct' : ''
                          } ${showWrong ? 'is-wrong' : ''}`}
                          onClick={() => setPickedPlane(pid)}
                        >
                          <span className="plane-dot" style={{ backgroundColor: pm.color }} aria-hidden="true" />
                          {pm.nameZh}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {/* Slot 2: Motion Term */}
                <fieldset className="builder-fieldset">
                  <legend className="builder-legend">2. 匹配标准解剖学运动术语</legend>
                  <div className="builder-options-grid">
                    {activeStep.motionOptions.map((opt) => {
                      const selected = pickedMotion === opt.id;
                      const showRight = questSubmitted && opt.id === activeStep.correctMotionId;
                      const showWrong = questSubmitted && selected && !showRight;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={questSubmitted}
                          className={`choice-card-btn ${selected ? 'is-selected' : ''} ${
                            showRight ? 'is-correct' : ''
                          } ${showWrong ? 'is-wrong' : ''}`}
                          onClick={() => setPickedMotion(opt.id)}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {/* Slot 3: Muscle Synergy */}
                <fieldset className="builder-fieldset">
                  <legend className="builder-legend">3. 选择正确的肌肉协同与发力机制</legend>
                  <div className="builder-options-stack">
                    {activeStep.synergyOptions.map((syn) => {
                      const selected = pickedSynergy === syn;
                      const showRight = questSubmitted && syn === activeStep.correctSynergy;
                      const showWrong = questSubmitted && selected && !showRight;
                      return (
                        <button
                          key={syn}
                          type="button"
                          disabled={questSubmitted}
                          className={`choice-card-btn ${selected ? 'is-selected' : ''} ${
                            showRight ? 'is-correct' : ''
                          } ${showWrong ? 'is-wrong' : ''}`}
                          onClick={() => setPickedSynergy(syn)}
                        >
                          {syn}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {!questSubmitted ? (
                  <button
                    type="button"
                    className="primary-action-btn"
                    disabled={!pickedPlane || !pickedMotion || !pickedSynergy}
                    onClick={handleSubmitQuestStep}
                  >
                    提交运动链拆解方案
                  </button>
                ) : (
                  <div className="feedback-box">
                    <div className="feedback-head">
                      <CheckCircle2 size={16} aria-hidden="true" />
                      <strong>生物力学解析（已开启三维解剖平面验证）</strong>
                    </div>
                    <p>{activeStep.explanation}</p>
                    {questFinishedBanner && (
                      <div className="quest-complete-banner">
                        <Award size={16} aria-hidden="true" />
                        <span>
                          恭喜通关《{activeQuest.title}》！得分 {questRunScore} 分已自动记入课后作业报告。
                        </span>
                      </div>
                    )}
                    <button
                      type="button"
                      className="primary-action-btn"
                      onClick={handleNextQuestStep}
                    >
                      <span>
                        {stepIdx < activeQuest.steps.length - 1 ? '进入下一动作阶段' : '挑战下一个临床场景'}
                      </span>
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============ MODE 2: ROM CALIBRATION ============ */}
          {subMode === 'calibration' && (
            <div className="cal-panel-inner">
              <div className="scenario-selector-row">
                {CALIBRATION_TASKS.map((t, idx) => {
                  const done = completedCalibrationIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className={`scenario-tab-btn ${idx === calIdx ? 'is-active' : ''}`}
                      onClick={() => selectCalTask(idx)}
                    >
                      <span>任务 {idx + 1}</span>
                      {done && <CheckCircle2 size={13} className="explored-icon" aria-label="已达标" />}
                    </button>
                  );
                })}
              </div>

              <div className="quest-story-box">
                <span className="quest-tag">临床体格检查 · 精准量角调校</span>
                <h2 className="quest-title">{activeCalTask.title}</h2>
                <p className="quest-story-text">{activeCalTask.clinicalPrompt}</p>
                <p className="cal-hint">💡 提示：{activeCalTask.hint}</p>
              </div>

              <fieldset className="builder-fieldset">
                <legend className="builder-legend">步骤 1 · 锁定解剖运动平面（左侧 3D 平面实时切换）</legend>
                <div className="builder-options-row">
                  {(['sagittal', 'frontal', 'transverse'] as PlaneId[]).map((pid) => {
                    const pm = PLANES[pid];
                    return (
                      <button
                        key={pid}
                        type="button"
                        className={`choice-chip ${calPlane === pid ? 'is-selected' : ''}`}
                        onClick={() => {
                          setCalPlane(pid);
                          setCalResult(null);
                        }}
                      >
                        <span className="plane-dot" style={{ backgroundColor: pm.color }} aria-hidden="true" />
                        {pm.nameZh}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="cal-slider-card">
                <div className="cal-slider-head">
                  <label htmlFor="cal-angle-slider">
                    步骤 2 · 拖动调节【{activeCalMotion.nameZh}】角度
                  </label>
                  <span className="cal-big-angle mono-num">{calAngle}°</span>
                </div>
                <input
                  id="cal-angle-slider"
                  type="range"
                  min={activeCalMotion.romMin}
                  max={activeCalMotion.romMax}
                  value={calAngle}
                  onChange={(e) => {
                    setCalAngle(Number(e.target.value));
                    setCalResult(null);
                  }}
                  className="clinical-slider"
                />
                <div className="cal-range-labels">
                  <span>生理下限 {activeCalMotion.romMin}°</span>
                  <span>容差 ±{activeCalTask.toleranceDeg}°</span>
                  <span>生理上限 {activeCalMotion.romMax}°</span>
                </div>
              </div>

              <button
                type="button"
                className="primary-action-btn"
                onClick={handleSubmitCalibration}
              >
                提交临床角度校准并评分
              </button>

              {calResult && (
                <div
                  className={`feedback-box ${
                    calResult.grade === 'RETRY' ? 'feedback-box--warn' : 'feedback-box--ok'
                  }`}
                >
                  <div className="feedback-head">
                    {calResult.grade === 'RETRY' ? (
                      <XCircle size={16} aria-hidden="true" />
                    ) : (
                      <Award size={16} aria-hidden="true" />
                    )}
                    <strong>
                      评级：{calResult.grade}（角度误差 {calResult.errorDeg.toFixed(0)}°）
                    </strong>
                  </div>
                  <p>{calResult.message}</p>
                  <button
                    type="button"
                    className="secondary-action-btn"
                    onClick={() => selectCalTask((calIdx + 1) % CALIBRATION_TASKS.length)}
                  >
                    下一道体查调校任务 →
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ============ MODE 3: 60s RAPID DRILL ============ */}
          {subMode === 'drill' && (
            <div className="drill-panel-inner">
              <div className="drill-stats-row">
                <div className="drill-stat-pill">
                  <Timer size={15} aria-hidden="true" />
                  <span>剩余</span>
                  <strong className="mono-num">{drillTimeLeft}s</strong>
                </div>
                <div className="drill-stat-pill">
                  <Award size={15} aria-hidden="true" />
                  <span>得分</span>
                  <strong className="mono-num">{drillScore}</strong>
                </div>
                <div className="drill-stat-pill">
                  <Flame size={15} aria-hidden="true" />
                  <span>连击</span>
                  <strong className="mono-num">{drillStreak}</strong>
                </div>
              </div>

              {!drillActive && !drillFinished && (
                <div className="drill-intro-card">
                  <h2>60 秒临床动作辨析极速赛</h2>
                  <p>
                    观察左侧 3D 人体模型动态示范，从 4 个极具迷惑性的医学选项中迅速识别准确解剖术语（覆盖肩、肘、前臂、腕手、躯干、髋、肩胛骨与足踝全 37 项动作）。错题将自动归集到学情诊断中心！
                  </p>
                  <label className="hard-mode-toggle">
                    <input
                      type="checkbox"
                      checked={drillHardMode}
                      onChange={(e) => setDrillHardMode(e.target.checked)}
                    />
                    <span>开启临床盲测困难模式（隐藏 3D 平面提示，每题基础分 +40%）</span>
                  </label>
                  <button type="button" className="primary-action-btn" onClick={startDrill}>
                    <Zap size={16} aria-hidden="true" />
                    立即开始 60 秒挑战
                  </button>
                </div>
              )}

              {drillActive && (
                <div className="drill-active-box">
                  <p className="drill-prompt-line">
                    左侧 3D 模型正在示范哪个标准解剖学动作？
                    {drillHardMode && <span className="hard-badge">盲测模式 · 1.4x</span>}
                  </p>
                  <div className="drill-options-stack">
                    {drillQuestion.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="drill-option-btn"
                        onClick={() => handleAnswerDrill(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {drillFeedback && (
                    <div
                      className={`drill-toast ${
                        drillFeedback.ok ? 'drill-toast--ok' : 'drill-toast--err'
                      }`}
                    >
                      {drillFeedback.text}
                    </div>
                  )}
                </div>
              )}

              {drillFinished && (
                <div className="drill-summary-card">
                  <Award size={28} className="summary-trophy" aria-hidden="true" />
                  <h2>极速辨析挑战结束！</h2>
                  <div className="drill-summary-metrics">
                    <div>
                      <span>最终得分</span>
                      <strong className="mono-num">{drillScore}</strong>
                    </div>
                    <div>
                      <span>正确率</span>
                      <strong className="mono-num">
                        {drillTotal > 0 ? Math.round((drillCorrect / drillTotal) * 100) : 0}%
                      </strong>
                    </div>
                    <div>
                      <span>作答题数</span>
                      <strong className="mono-num">
                        {drillCorrect} / {drillTotal}
                      </strong>
                    </div>
                  </div>
                  {drillMisses.length > 0 ? (
                    <div className="drill-miss-box">
                      <strong>本轮易错对比（已自动同步至“学情与作业报告”）：</strong>
                      <ul>
                        {drillMisses.slice(0, 4).map((m, i) => (
                          <li key={i}>
                            标准答案 <b>{m.expected}</b>（误选：{m.chosen}）
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="perfect-note">太强了！本轮零失误完成临床解剖术语极速辨析！</p>
                  )}
                  <button type="button" className="primary-action-btn" onClick={startDrill}>
                    <RotateCcw size={15} aria-hidden="true" />
                    再来一局刷高分
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
