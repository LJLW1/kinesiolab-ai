import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpenCheck,
  Cpu,
  Gamepad2,
  Info,
  Layers,
  X,
} from 'lucide-react';
import { AnatomySandbox } from './components/AnatomySandbox';
import { GameArena } from './components/GameArena';
import { AIPoseLab } from './components/AIPoseLab';
import { ReportHub } from './components/ReportHub';
import type {
  AIPoseEvaluationRecord,
  LearningProgress,
  RegionId,
  StudioTab,
} from './types/kinesio';

const STORAGE_KEY = 'kinesiolab_ai_progress_v1';

const DEFAULT_PROGRESS: LearningProgress = {
  exploredMotionIds: ['shoulder-abduction'],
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
  const [progress, setProgress] = useState<LearningProgress>(() => loadSavedProgress());
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');

  const archDialogRef = useRef<HTMLDialogElement | null>(null);
  const tabButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Update page <title> on SPA tab change
  useEffect(() => {
    const meta = TAB_ITEMS.find((t) => t.id === activeTab);
    if (meta) {
      document.title = meta.title;
    }
  }, [activeTab]);

  // Persist learning progress safely
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Ignore storage quota or sandboxed file:// restriction
    }
  }, [progress]);

  // Progressive enhancement fallback for <dialog closedby="any"> where unsupported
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

  const handleExploreMotion = useCallback((motionId: string) => {
    setProgress((prev) => {
      if (prev.exploredMotionIds.includes(motionId)) return prev;
      return {
        ...prev,
        exploredMotionIds: [...prev.exploredMotionIds, motionId],
      };
    });
  }, []);

  const handleCompleteQuest = useCallback((questId: string, scoreEarned: number) => {
    setProgress((prev) => ({
      ...prev,
      questCompletedIds: prev.questCompletedIds.includes(questId)
        ? prev.questCompletedIds
        : [...prev.questCompletedIds, questId],
      questScoreTotal: prev.questScoreTotal + scoreEarned,
      questAttemptCount: prev.questAttemptCount + 1,
    }));
  }, []);

  const handleCompleteCalibration = useCallback((taskId: string, errorDeg: number) => {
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
      };
    });
  }, []);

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
        };
      });
    },
    []
  );

  const handleSaveAIPoseRecord = useCallback((record: AIPoseEvaluationRecord) => {
    setProgress((prev) => ({
      ...prev,
      aiPoseRecords: [record, ...prev.aiPoseRecords].slice(0, 20),
    }));
  }, []);

  const handleResetProgress = useCallback(() => {
    setProgress(DEFAULT_PROGRESS);
    announce('本地学习与作业进度已重置。');
  }, [announce]);

  const handleJumpToAIPose = useCallback((protocolId?: string) => {
    setAiProtocolJumpId(protocolId);
    setActiveTab('ai-pose');
    announce('已切换至 AI 实时视觉动作评分实验室');
  }, [announce]);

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

      {/* Centralized Polite Announcer */}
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
                运动系统三维交互微课 · 场景化教学小游戏 · 端侧 AI 动作评分原型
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
              onSaveRecord={handleSaveAIPoseRecord}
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
            <Layers size={13} aria-hidden="true" /> 覆盖《关节的运动》全 7 大解剖区域 · 37 项标准运动 · 3 大解剖平面与轴
          </span>
          <span>
            面向「AI+运动系统教学」项目任务 A 演示原型 · 支持零安装离线体验与端侧摄像头 AI 评测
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
            <h2>1. 紧扣「AI+运动系统教学」四大研发方向</h2>
            <ul>
              <li>
                <strong>关节运动微课（3D 交互实验室）：</strong>
                使用 Three.js 程序化构建带内部骨骼（脊柱椎间盘、肋弓、翼状肩胛骨、双骨前臂尺桡交叉、可对掌拇指与足底指示层）的 3D 生物力学模型，动态呈现矢状面/冠状面/水平面切片、垂直旋转轴矢量、量角扇形与原动肌脉冲高亮，完整覆盖参考图 7 大部位 37 项标准运动。
              </li>
              <li>
                <strong>教学小游戏与课后互动作业（三阶闯关）：</strong>
                首创“玄武门骑射拉弓 / 三分跳投压腕 / 骨科急诊踩空崴脚 / 羽球劈杀”等动态场景运动链拆解，叠加“临床角度调校师”与“60 秒盲测极速辨析”，避免枯燥背诵解剖名词。
              </li>
              <li>
                <strong>动作识别与规范化操作 AI 评分：</strong>
                集成浏览器端侧 MediaPipe Pose Landmarker（本地 WASM/WebGL 推理，画面零外传，契合医疗数据隐私与伦理合规要求），并内置零硬件门槛的“AI 虚拟受试者传感器流”与“耸肩/躯干歪斜代偿缺陷注入器”，实时解算向量夹角、EMA 滤波波形与四维可解释临床评分。
              </li>
              <li>
                <strong>二期硬件与教学机器人接口预留：</strong>
                学情中心与姿态引擎均输出标准 JSON 关节角度与代偿时序协议，后续可无缝接入穿戴式 IMU 九轴传感器、表面肌电（sEMG）或医学模拟教学机器人 ROS2 节点。
              </li>
            </ul>
          </section>

          <section className="arch-section">
            <h2>2. 核心技术栈与演示说明</h2>
            <p>
              采用 React 19 + TypeScript + Three.js + Canvas 2D 示波器 + 端侧 MediaPipe Tasks Vision 构建，并通过单文件打包支持「在线链接部署」与「本地双击直接运行」双重交付形态。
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
