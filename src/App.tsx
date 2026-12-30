import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpenCheck,
  Cpu,
  Gamepad2,
  Info,
  Layers,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnatomySandbox } from './components/AnatomySandbox';
import { GameArena } from './components/GameArena';
import { AIPoseLab } from './components/AIPoseLab';
import { ReportHub } from './components/ReportHub';
import type {
  AIPoseEvaluationRecord,
  ExperimentTraceEvent,
  LearningProgress,
  RegionId,
  StudioTab,
} from './types/kinesio';
import { playClinicalCue } from './utils/audioCoach';

const STORAGE_KEY = 'kinesiolab_ai_progress_v2';

const DEFAULT_PROGRESS: LearningProgress = {
  exploredMotionIds: ['shoulder-abduction'],
  pathologyExploredIds: [],
  questCompletedIds: [],
  questScoreTotal: 0,
  questAttemptCount: 0,
  calibrationCompletedIds: [],
  calibrationBestErrorAvg: null,
  drillBestScore: 0,
  drillCorrectCount: 0,
  drillTotalCount: 0,
  missedPairs: [],
  aiPoseRecords: [],
  aiExamCompletedCount: 0,
  traceLog: [
    {
      id: 'init',
      timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      category: '3D微课',
      detail: '进入 KinesioLab AI 虚拟仿真实验平台，初始化三维运动学引擎',
    },
  ],
};

function loadSavedProgress(): LearningProgress {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<LearningProgress>;
    return { ...DEFAULT_PROGRESS, ...parsed };
  } catch {
    return DEFAULT_PROGRESS;
  }
}

const TAB_ITEMS: { id: StudioTab; label: string; title: string; icon: React.ReactNode }[] = [
  {
    id: 'sandbox',
    label: '3D 解剖微课',
    title: '3D 解剖微课实验室 | KinesioLab AI',
    icon: <BookOpenCheck size={16} aria-hidden="true" />,
  },
  {
    id: 'game',
    label: '场景闯关与作业',
    title: '场景化教学小游戏与互动作业 | KinesioLab AI',
    icon: <Gamepad2 size={16} aria-hidden="true" />,
  },
  {
    id: 'ai-pose',
    label: 'AI 动作评分',
    title: 'AI 实时视觉姿态评分实验室 | KinesioLab AI',
    icon: <Cpu size={16} aria-hidden="true" />,
  },
  {
    id: 'report',
    label: '学情与作业报告',
    title: '学情诊断与课后互动作业报告 | KinesioLab AI',
    icon: <BarChart3 size={16} aria-hidden="true" />,
  },
];

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<StudioTab>('sandbox');
  const [aiProtocolJumpId, setAiProtocolJumpId] = useState<string | undefined>(undefined);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [progress, setProgress] = useState<LearningProgress>(() => loadSavedProgress());
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');

  const archDialogRef = useRef<HTMLDialogElement | null>(null);
  const tabButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const meta = TAB_ITEMS.find((t) => t.id === activeTab);
    if (meta) {
      document.title = meta.title;
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Ignore storage quota or sandboxed file:// restriction
    }
  }, [progress]);

  useEffect(() => {
    const dialog = archDialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const announce = useCallback((msg: string) => {
    setLiveAnnouncement('');
    window.setTimeout(() => setLiveAnnouncement(msg), 30);
  }, []);

  const appendTrace = useCallback(
    (category: ExperimentTraceEvent['category'], detail: string) => {
      const evt: ExperimentTraceEvent = {
        id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        category,
        detail,
      };
      setProgress((prev) => ({
        ...prev,
        traceLog: [evt, ...prev.traceLog].slice(0, 40),
      }));
    },
    []
  );

  const handleExploreMotion = useCallback((motionId: string) => {
    setProgress((prev) => {
      if (prev.exploredMotionIds.includes(motionId)) return prev;
      return {
        ...prev,
        exploredMotionIds: [...prev.exploredMotionIds, motionId],
      };
    });
  }, []);

  const handleExplorePathology = useCallback((motionId: string, conditionName: string) => {
    setProgress((prev) => {
      const already = prev.pathologyExploredIds.includes(motionId);
      const nextIds = already ? prev.pathologyExploredIds : [...prev.pathologyExploredIds, motionId];
      const evt: ExperimentTraceEvent = {
        id: `tr-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        category: '病理仿真',
        detail: `切换临床病理对照模式：${conditionName}`,
      };
      return {
        ...prev,
        pathologyExploredIds: nextIds,
        traceLog: [evt, ...prev.traceLog].slice(0, 40),
      };
    });
  }, []);

  const handleCompleteQuest = useCallback(
    (questId: string, scoreEarned: number) => {
      playClinicalCue('success', soundEnabled);
      setProgress((prev) => ({
        ...prev,
        questCompletedIds: prev.questCompletedIds.includes(questId)
          ? prev.questCompletedIds
          : [...prev.questCompletedIds, questId],
        questScoreTotal: prev.questScoreTotal + scoreEarned,
        questAttemptCount: prev.questAttemptCount + 1,
        traceLog: [
          {
            id: `tr-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
            category: '场景闯关' as const,
            detail: `通关场景运动链拆解（${questId}），本关得分 ${scoreEarned} 分`,
          },
          ...prev.traceLog,
        ].slice(0, 40),
      }));
    },
    [soundEnabled]
  );

  const handleCompleteCalibration = useCallback(
    (taskId: string, errorDeg: number) => {
      playClinicalCue('success', soundEnabled);
      setProgress((prev) => {
        const nextIds = prev.calibrationCompletedIds.includes(taskId)
          ? prev.calibrationCompletedIds
          : [...prev.calibrationCompletedIds, taskId];
        const nextAvg =
          prev.calibrationBestErrorAvg === null
            ? errorDeg
            : Number(((prev.calibrationBestErrorAvg + errorDeg) / 2).toFixed(1));
        return {
          ...prev,
          calibrationCompletedIds: nextIds,
          calibrationBestErrorAvg: nextAvg,
          traceLog: [
            {
              id: `tr-${Date.now()}`,
              timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
              category: '场景闯关' as const,
              detail: `完成生物力学角度校准（${taskId}），角度误差 ${errorDeg.toFixed(0)}°`,
            },
            ...prev.traceLog,
          ].slice(0, 40),
        };
      });
    },
    [soundEnabled]
  );

  const handleRecordDrillResult = useCallback(
    (
      finalScore: number,
      correctCount: number,
      totalCount: number,
      misses: { expected: string; chosen: string; regionId: RegionId }[]
    ) => {
      setProgress((prev) => {
        const merged = [...prev.missedPairs];
        misses.forEach((m) => {
          const existing = merged.find(
            (x) => x.expected === m.expected && x.chosen === m.chosen
          );
          if (existing) {
            existing.count += 1;
          } else {
            merged.push({ ...m, count: 1 });
          }
        });
        merged.sort((a, b) => b.count - a.count);
        return {
          ...prev,
          drillBestScore: Math.max(prev.drillBestScore, finalScore),
          drillCorrectCount: prev.drillCorrectCount + correctCount,
          drillTotalCount: prev.drillTotalCount + totalCount,
          missedPairs: merged.slice(0, 12),
          traceLog: [
            {
              id: `tr-${Date.now()}`,
              timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
              category: '场景闯关' as const,
              detail: `完成 60s 临床辨析极速赛：得分 ${finalScore}（命中 ${correctCount}/${totalCount}）`,
            },
            ...prev.traceLog,
          ].slice(0, 40),
        };
      });
    },
    []
  );

  const handleSaveAIPoseRecord = useCallback((record: AIPoseEvaluationRecord) => {
    setProgress((prev) => ({
      ...prev,
      aiPoseRecords: [record, ...prev.aiPoseRecords].slice(0, 20),
      traceLog: [
        {
          id: `tr-${Date.now()}`,
          timestamp: record.timestamp,
          category: 'AI评分' as const,
          detail: `保存 AI 评分快照【${record.protocolTitle.split('·')[0].trim()}】：${record.totalScore} 分（峰值 ${record.peakAngleDeg}°）`,
        },
        ...prev.traceLog,
      ].slice(0, 40),
    }));
  }, []);

  const handleCompleteMotionExam = useCallback(
    (avgScore: number, mode: 'webcam' | 'simulated') => {
      setProgress((prev) => ({
        ...prev,
        aiExamCompletedCount: prev.aiExamCompletedCount + 1,
        traceLog: [
          {
            id: `tr-${Date.now()}`,
            timestamp: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
            category: '体感考核' as const,
            detail: `通关 4 关 AI 体感规范化考核（${mode === 'webcam' ? '真实摄像头' : '虚拟流'}），综合均分 ${avgScore} 分`,
          },
          ...prev.traceLog,
        ].slice(0, 40),
      }));
    },
    []
  );

  const handleResetProgress = useCallback(() => {
    setProgress(DEFAULT_PROGRESS);
    announce('本地学习与作业进度已重置。');
  }, [announce]);

  const handleJumpToAIPose = useCallback(
    (protocolId?: string) => {
      setAiProtocolJumpId(protocolId);
      setActiveTab('ai-pose');
      announce('已切换至 AI 实时视觉动作评分实验室');
    },
    [announce]
  );

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % TAB_ITEMS.length;
      setActiveTab(TAB_ITEMS[next].id);
      tabButtonRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (idx - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
      setActiveTab(TAB_ITEMS[prev].id);
      tabButtonRefs.current[prev]?.focus();
    }
  };

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link visually-hidden">
        跳转到主工作区
      </a>

      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Top Clinical Studio Header */}
      <header className="studio-header">
        <div className="header-inner">
          <div className="brand-block">
            <div className="brand-emblem" aria-hidden="true">
              <Activity size={20} />
            </div>
            <div>
              <h1 className="brand-title">
                KinesioLab <span className="brand-ai">AI</span>
              </h1>
              <p className="brand-subtitle">
                运动系统三维交互微课 · 临床病理仿真 · 端侧 AI 动作评分原型
              </p>
            </div>
          </div>

          <nav className="primary-nav" aria-label="主工作区模块导航">
            <div className="nav-tablist" role="tablist">
              {TAB_ITEMS.map((item, idx) => {
                const selected = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      tabButtonRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`tab-${item.id}`}
                    aria-selected={selected}
                    aria-controls={`panel-${item.id}`}
                    tabIndex={selected ? 0 : -1}
                    className={`nav-tab-btn ${selected ? 'is-active' : ''}`}
                    onClick={() => setActiveTab(item.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="icon-toggle-btn"
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? '关闭交互提示音效' : '开启交互提示音效'}
              onClick={() => setSoundEnabled((v) => !v)}
            >
              {soundEnabled ? <Volume2 size={15} aria-hidden="true" /> : <VolumeX size={15} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="arch-info-btn"
              onClick={() => archDialogRef.current?.showModal()}
            >
              <Info size={15} aria-hidden="true" />
              <span>作品说明与架构</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Studio Content */}
      <main id="main-content" className="studio-main" tabIndex={-1}>
        <div
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          className="panel-container"
        >
          {activeTab === 'sandbox' && (
            <AnatomySandbox
              exploredMotionIds={progress.exploredMotionIds}
              onExploreMotion={handleExploreMotion}
              onExplorePathology={handleExplorePathology}
              onJumpToAIPose={handleJumpToAIPose}
            />
          )}

          {activeTab === 'game' && (
            <GameArena
              completedQuestIds={progress.questCompletedIds}
              completedCalibrationIds={progress.calibrationCompletedIds}
              drillBestScore={progress.drillBestScore}
              onCompleteQuest={handleCompleteQuest}
              onCompleteCalibration={handleCompleteCalibration}
              onRecordDrillResult={handleRecordDrillResult}
              onAnnounce={announce}
            />
          )}

          {activeTab === 'ai-pose' && (
            <AIPoseLab
              initialProtocolId={aiProtocolJumpId}
              soundEnabled={soundEnabled}
              onSaveRecord={handleSaveAIPoseRecord}
              onCompleteMotionExam={handleCompleteMotionExam}
              onLogTrace={appendTrace}
              onAnnounce={announce}
            />
          )}

          {activeTab === 'report' && (
            <ReportHub
              progress={progress}
              onResetProgress={handleResetProgress}
              onAnnounce={announce}
            />
          )}
        </div>
      </main>

      <footer className="studio-footer">
        <div className="footer-inner">
          <span>
            <Layers size={13} aria-hidden="true" /> 覆盖《关节的运动》全 7 大解剖区域 · 37 项标准运动 · 6 组临床病理对照仿真
          </span>
          <span>
            面向「AI+运动系统教学」项目任务 A 演示原型 · 端侧 MediaPipe 姿态识别 + 幽灵模板引导 + 可追溯实验报告
          </span>
        </div>
      </footer>

      {/* Native <dialog> for Architecture & Design Brief */}
      <dialog
        ref={archDialogRef}
        className="arch-dialog"
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby="arch-dialog-title"
      >
        <div className="arch-dialog-header">
          <div>
            <span className="quest-tag">任务 A 筛选作品 · 技术与教学设计说明</span>
            <h1 id="arch-dialog-title">KinesioLab AI · 系统架构与项目契合说明</h1>
          </div>
          <button
            type="button"
            className="dialog-close-btn"
            autoFocus
            aria-label="关闭作品说明窗口"
            onClick={() => archDialogRef.current?.close()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="arch-dialog-body">
          <section className="arch-section">
            <h2>1. 对标行业前沿与项目四大研发方向</h2>
            <ul>
              <li>
                <strong>3D 逐层解剖与临床病理仿真（对标 Complete Anatomy / BioDigital）：</strong>
                支持体表层与肌群层逐层剥离、原动肌（珊瑚红）× 拮抗肌（冰蓝）交互抑制双色动态可视化、3D 模型直接点击拾取关节，并内置 6 组典型骨科/神经科病理对照（肩峰撞击疼痛弧、冻结肩外旋受限、创伤肘粘连、桡神经垂腕、翼状肩胛、腓总神经足下垂）。
              </li>
              <li>
                <strong>场景化互动闯关与 4 关体感连闯考核：</strong>
                融合“玄武门骑射拉弓 / 跳投压腕 / 急诊崴脚 / 羽球劈杀”运动链拆解、“生物力学角度调校师”、“60 秒盲测极速辨析”以及摄像头“4 关体感连闯考核”，打破死记硬背。
              </li>
              <li>
                <strong>端侧 AI 姿态评分与幽灵引导模板（对标前沿远程康复引擎）：</strong>
                同源离线部署 MediaPipe Pose Landmarker（本地 WASM/WebGL 推理，画面零上传，国内免翻墙秒开），叠加自适应半透明「幽灵标准动作模板」、1.8 秒达标保持进度环计数状态机与中文 Web Speech API 语音私教实时纠错。
              </li>
              <li>
                <strong>全过程可追溯实验日志与二期硬件接口：</strong>
                参考国家级虚拟仿真实验教学平台（ilab-x）标准，记录全过程交互轨迹并支持一键导出 JSON/PDF；标准化关节角时序流可直接扩展对接穿戴式 IMU / sEMG 传感器与医学模拟教学机器人。
              </li>
            </ul>
          </section>

          <section className="arch-section">
            <h2>2. 在线演示与开源仓库</h2>
            <p>
              主在线体验（Netlify HTTPS）：<strong>https://kinesiolab-ai.netlify.app</strong> · 开源仓库：<strong>https://github.com/LJLW1/kinesiolab-ai</strong>
            </p>
            <p className="arch-note">
              注：本项目内全部医学解剖知识点及正常活动度区间均依据运动解剖学教材与参考图整理，入围后可无缝替换或对接医院教学团队复核后的临床题库与评分标准。
            </p>
          </section>
        </div>

        <form method="dialog" className="arch-dialog-footer">
          <button type="submit" className="primary-action-btn primary-action-btn--inline">
            返回实训平台继续体验
          </button>
        </form>
      </dialog>
    </div>
  );
};

export default App;
