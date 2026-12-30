import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { JOINT_MOTIONS, REGIONS } from '../data/anatomyData';
import { CALIBRATION_TASKS, HIGH_YIELD_CONFUSION_PAIRS, SCENARIO_QUESTS } from '../data/scenariosData';
import type { LearningProgress, RegionId } from '../types/kinesio';

interface ReportHubProps {
  progress: LearningProgress;
  onResetProgress: () => void;
  onAnnounce: (msg: string) => void;
}

export const ReportHub: React.FC<ReportHubProps> = ({
  progress,
  onResetProgress,
  onAnnounce,
}) => {
  const [studentName, setStudentName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [studentMajor, setStudentMajor] = useState('计算机科学与技术 / AI 运动系统教学实训');

  // Compute mastery percentage (0..100) for each of the 7 anatomical regions
  const regionScores = useMemo(() => {
    const exploredSet = new Set(progress.exploredMotionIds);
    return REGIONS.map((reg) => {
      const regionMotions = JOINT_MOTIONS.filter((m) => m.regionId === reg.id);
      const exploredCount = regionMotions.filter((m) => exploredSet.has(m.id)).length;
      const exploreRatio = regionMotions.length > 0 ? exploredCount / regionMotions.length : 0;

      const relatedQuests = SCENARIO_QUESTS.filter((q) => q.regionIds.includes(reg.id));
      const doneQuests = relatedQuests.filter((q) => progress.questCompletedIds.includes(q.id));
      const questBonus = relatedQuests.length > 0 ? (doneQuests.length / relatedQuests.length) * 28 : 14;

      const relatedCal = CALIBRATION_TASKS.filter((c) => c.regionId === reg.id);
      const doneCal = relatedCal.filter((c) => progress.calibrationCompletedIds.includes(c.id));
      const calBonus = relatedCal.length > 0 ? (doneCal.length / relatedCal.length) * 20 : 10;

      const aiRecs = progress.aiPoseRecords.filter((r) => r.regionId === reg.id);
      const aiBonus =
        aiRecs.length > 0
          ? (Math.max(...aiRecs.map((r) => r.totalScore)) / 100) * 14
          : 0;

      const missPenalty =
        progress.missedPairs
          .filter((mp) => mp.regionId === reg.id)
          .reduce((sum, mp) => sum + mp.count, 0) * 4;

      const raw = Math.round(exploreRatio * 52 + questBonus + calBonus + aiBonus - missPenalty);
      const mastery = Math.max(12, Math.min(100, raw));
      return {
        regionId: reg.id as RegionId,
        nameZh: reg.nameZh,
        exploredCount,
        totalMotions: regionMotions.length,
        mastery,
      };
    });
  }, [progress]);

  const overallReadiness = useMemo(() => {
    const avg = regionScores.reduce((s, r) => s + r.mastery, 0) / regionScores.length;
    return Math.round(avg);
  }, [regionScores]);

  // SVG 7-Axis Radar Geometry
  const radarGeometry = useMemo(() => {
    const cx = 200;
    const cy = 168;
    const maxR = 104;
    const n = regionScores.length;

    const getPoint = (idx: number, ratio: number) => {
      const angle = -Math.PI / 2 + (idx * Math.PI * 2) / n;
      return {
        x: cx + Math.cos(angle) * maxR * ratio,
        y: cy + Math.sin(angle) * maxR * ratio,
        cos: Math.cos(angle),
      };
    };

    const rings = [0.25, 0.5, 0.75, 1].map((r) =>
      regionScores
        .map((_, i) => {
          const pt = getPoint(i, r);
          return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
        })
        .join(' ')
    );

    const dataPoints = regionScores.map((rs, i) => getPoint(i, rs.mastery / 100));
    const dataPolygon = dataPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    const axes = regionScores.map((rs, i) => {
      const end = getPoint(i, 1);
      const labelPos = getPoint(i, 1.15);
      const textAnchor: 'start' | 'middle' | 'end' =
        labelPos.cos > 0.25 ? 'start' : labelPos.cos < -0.25 ? 'end' : 'middle';
      return { ...rs, end, labelPos, textAnchor };
    });

    return { cx, cy, rings, dataPoints, dataPolygon, axes };
  }, [regionScores]);

  const handleExportJSON = () => {
    const payload = {
      schemaVersion: 'kinesiolab-homework-v1',
      exportedAt: new Date().toISOString(),
      student: {
        name: studentName.trim() || '未填写姓名',
        studentId: studentId.trim() || '未填写学号',
        major: studentMajor.trim(),
      },
      summary: {
        overallReadinessScore: overallReadiness,
        exploredMotions: `${progress.exploredMotionIds.length}/${JOINT_MOTIONS.length}`,
        pathologiesSimulated: `${progress.pathologyExploredIds.length}/6`,
        questsCompleted: `${progress.questCompletedIds.length}/${SCENARIO_QUESTS.length}`,
        calibrationsCompleted: `${progress.calibrationCompletedIds.length}/${CALIBRATION_TASKS.length}`,
        rapidDrillBestScore: progress.drillBestScore,
        aiPoseEvaluationsCount: progress.aiPoseRecords.length,
        aiMotionExamPasses: progress.aiExamCompletedCount,
      },
      regionMastery: regionScores,
      aiPoseEvaluations: progress.aiPoseRecords,
      missedConfusionPairs: progress.missedPairs,
      experimentTraceLog: progress.traceLog,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KinesioLab-互动作业报告-${studentName.trim() || 'Student'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onAnnounce('已导出结构化 JSON 课后互动作业报告数据包。');
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="report-layout">
      {/* Top KPI Summary Cards */}
      <section className="kpi-grid" aria-label="学习与实训核心指标概览">
        <div className="studio-card kpi-card">
          <span className="kpi-label">综合运动学掌握度</span>
          <strong className="kpi-value mono-num">{overallReadiness}%</strong>
          <span className="kpi-sub">由 7 大解剖区域加权计算</span>
        </div>
        <div className="studio-card kpi-card">
          <span className="kpi-label">3D 解剖 + 病理仿真</span>
          <strong className="kpi-value mono-num">
            {progress.exploredMotionIds.length} / {JOINT_MOTIONS.length}
          </strong>
          <span className="kpi-sub">已对照临床病理 {progress.pathologyExploredIds.length} / 6 组</span>
        </div>
        <div className="studio-card kpi-card">
          <span className="kpi-label">场景闯关 + 角度调校</span>
          <strong className="kpi-value mono-num">
            {progress.questCompletedIds.length + progress.calibrationCompletedIds.length} /{' '}
            {SCENARIO_QUESTS.length + CALIBRATION_TASKS.length}
          </strong>
          <span className="kpi-sub">极速辨析最高分 {progress.drillBestScore}</span>
        </div>
        <div className="studio-card kpi-card">
          <span className="kpi-label">AI 动作评分 + 体感考核</span>
          <strong className="kpi-value mono-num">
            {progress.aiPoseRecords.length} 次 / {progress.aiExamCompletedCount} 通关
          </strong>
          <span className="kpi-sub">端侧关键点姿态与规范保持量化</span>
        </div>
      </section>

      {/* Main 2-Column Diagnostics Grid */}
      <div className="report-main-grid">
        {/* Left: 7-Region Mastery Radar + Semantic Data Table */}
        <section className="studio-card report-card" aria-label="七大解剖区域掌握度雷达图">
          <div className="report-card-head">
            <h2>7 大解剖区域掌握度诊断雷达</h2>
            <span className="muted-tag">实时随实训行为更新</span>
          </div>

          <div className="radar-wrap">
            <svg
              viewBox="0 0 400 336"
              className="radar-svg"
              role="img"
              aria-label="七大解剖区域掌握度雷达图，详细数值见下方数据表"
            >
              <title>人体运动系统七大解剖区域掌握度雷达图</title>
              {radarGeometry.rings.map((pts, idx) => (
                <polygon
                  key={idx}
                  points={pts}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth={idx === 3 ? 1.4 : 0.9}
                  strokeDasharray={idx === 3 ? undefined : '3 3'}
                />
              ))}
              {radarGeometry.axes.map((ax) => (
                <line
                  key={ax.regionId}
                  x1={radarGeometry.cx}
                  y1={radarGeometry.cy}
                  x2={ax.end.x}
                  y2={ax.end.y}
                  stroke="#cbd5e1"
                  strokeWidth={1}
                />
              ))}
              <polygon
                points={radarGeometry.dataPolygon}
                fill="rgba(2, 132, 199, 0.22)"
                stroke="#0284c7"
                strokeWidth={2.5}
              />
              {radarGeometry.dataPoints.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r={4.2}
                  fill="#0284c7"
                  stroke="#ffffff"
                  strokeWidth={1.8}
                />
              ))}
              {radarGeometry.axes.map((ax) => (
                <text
                  key={ax.regionId}
                  x={ax.labelPos.x}
                  y={ax.labelPos.y}
                  textAnchor={ax.textAnchor}
                  dominantBaseline="middle"
                  className="radar-label"
                >
                  {ax.nameZh.replace('的运动', '').replace('（脊柱）', '')}
                </text>
              ))}
            </svg>
          </div>

          <table className="clinical-table">
            <caption>各解剖区域知识点探索与掌握度明细</caption>
            <thead>
              <tr>
                <th scope="col">解剖区域</th>
                <th scope="col">微课探索进度</th>
                <th scope="col">综合掌握度</th>
              </tr>
            </thead>
            <tbody>
              {regionScores.map((r) => (
                <tr key={r.regionId}>
                  <th scope="row">{r.nameZh}</th>
                  <td className="mono-num">
                    {r.exploredCount} / {r.totalMotions}
                  </td>
                  <td className="mono-num">
                    <strong>{r.mastery}%</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Right: Homework Submission Export + AI Records + Confusion Matrix */}
        <div className="report-right-col">
          {/* Homework Submission Form */}
          <section className="studio-card report-card" aria-label="课后互动作业提交单">
            <div className="report-card-head">
              <h2>
                <FileText size={17} aria-hidden="true" />
                课后互动作业提交单（可打印 / 导出 LMS 数据包）
              </h2>
            </div>

            <div className="homework-form-grid">
              <div className="form-field">
                <label htmlFor="hw-name">学生姓名</label>
                <input
                  id="hw-name"
                  type="text"
                  autoComplete="name"
                  placeholder="例如：张同学"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="hw-id">学号 / 编号</label>
                <input
                  id="hw-id"
                  type="text"
                  placeholder="例如：2026CS001"
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                />
              </div>
              <div className="form-field form-field--full">
                <label htmlFor="hw-major">专业与课程班</label>
                <input
                  id="hw-major"
                  type="text"
                  value={studentMajor}
                  onChange={(e) => setStudentMajor(e.target.value)}
                />
              </div>
            </div>

            <div className="report-actions-row">
              <button type="button" className="primary-action-btn" onClick={handleExportJSON}>
                <Download size={15} aria-hidden="true" />
                导出结构化 JSON 作业数据
              </button>
              <button type="button" className="secondary-action-btn" onClick={handlePrint}>
                <Printer size={15} aria-hidden="true" />
                打印 / 另存为 PDF 报告
              </button>
              <button
                type="button"
                className="ghost-danger-btn"
                onClick={onResetProgress}
              >
                <RotateCcw size={14} aria-hidden="true" />
                重置本地实训进度
              </button>
            </div>
          </section>

          {/* AI Pose Evaluation Archive */}
          <section className="studio-card report-card" aria-label="AI 姿态评分存档">
            <div className="report-card-head">
              <h2>
                <Award size={17} aria-hidden="true" />
                AI 实时动作评分快照档案
              </h2>
            </div>

            {progress.aiPoseRecords.length === 0 ? (
              <p className="empty-hint">
                暂无保存的 AI 动作评测快照。前往「AI 动作评分实验室」完成动作测试并点击“保存本次评分快照”，即可生成结构化临床评估记录。
              </p>
            ) : (
              <table className="clinical-table">
                <caption>已保存的 AI 姿态评分实验记录</caption>
                <thead>
                  <tr>
                    <th scope="col">时间</th>
                    <th scope="col">测评项目</th>
                    <th scope="col">峰值 ROM</th>
                    <th scope="col">综合分</th>
                  </tr>
                </thead>
                <tbody>
                  {progress.aiPoseRecords.slice(0, 6).map((rec) => (
                    <tr key={rec.id}>
                      <td className="mono-num">{rec.timestamp}</td>
                      <td>
                        {rec.protocolTitle.split('·')[0].trim()}
                        <span className="mode-mini-tag">
                          {rec.mode === 'webcam' ? '摄像头' : '虚拟流'}
                        </span>
                      </td>
                      <td className="mono-num">{rec.peakAngleDeg}°</td>
                      <td className="mono-num">
                        <strong>{rec.totalScore}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* High-Frequency Confusion Matrix */}
          <section className="studio-card report-card" aria-label="高频易错解剖术语辨析库">
            <div className="report-card-head">
              <h2>
                <AlertTriangle size={17} aria-hidden="true" />
                易错解剖术语精准辨析清单
              </h2>
            </div>

            {progress.missedPairs.length > 0 && (
              <div className="personal-miss-banner">
                <CheckCircle2 size={15} aria-hidden="true" />
                <div>
                  <strong>你的个人薄弱辨析（来自极速赛记录）：</strong>
                  {progress.missedPairs
                    .slice(0, 3)
                    .map((m) => `【${m.expected} ≠ ${m.chosen}】`)
                    .join('、')}
                </div>
              </div>
            )}

            <ul className="confusion-list">
              {HIGH_YIELD_CONFUSION_PAIRS.map((item) => (
                <li key={item.pair} className="confusion-item">
                  <strong>{item.pair}</strong>
                  <p>{item.keyDiff}</p>
                </li>
              ))}
            </ul>
          </section>

          {/* Virtual Simulation Experiment Traceable Log (ilab-x standard!) */}
          <section className="studio-card report-card" aria-label="虚拟仿真全过程可追溯实验日志">
            <div className="report-card-head">
              <h2>
                <ClipboardList size={17} aria-hidden="true" />
                虚拟仿真全过程可追溯实验日志（共 {progress.traceLog.length} 条）
              </h2>
            </div>
            <ol className="trace-log-list">
              {progress.traceLog.slice(0, 8).map((ev) => (
                <li key={ev.id} className="trace-log-item">
                  <span className="trace-time mono-num">{ev.timestamp}</span>
                  <span className="trace-cat">{ev.category}</span>
                  <span className="trace-detail">{ev.detail}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
};
