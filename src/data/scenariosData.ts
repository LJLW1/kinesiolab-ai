import type {
  AIPoseProtocol,
  CalibrationTask,
  ScenarioQuest,
} from '../types/kinesio';

const DEG = Math.PI / 180;

export const SCENARIO_QUESTS: ScenarioQuest[] = [
  {
    id: 'xuanwumen-archery',
    tag: '历史动态场景 · 运动链协同',
    title: '玄武门之变 · 马上拉弓射箭',
    subtitle: '肩带稳定 × 上肢非对称发力 × 躯干核心抗旋',
    storyHook:
      '疾驰马背上拉满硬弓的一瞬，并非靠蛮力硬拽：持弓左臂前伸顶稳，拉弦右臂后引开弓，脊柱旋转对准目标，双腿内收夹紧马腹维持动态平衡！观察左侧 3D 动态演示，逐步拆解这一经典协同运动链。',
    regionIds: ['scapula', 'shoulder', 'elbow', 'trunk', 'hip'],
    cameraPreset: 'full-front',
    evaluateScenePose: (t) => {
      const pull = 0.25 + 0.75 * Math.sin(t * Math.PI);
      return {
        // Left arm holding the bow straight out to the left (+X)
        lShoulderZ: 88 * DEG,
        lShoulderX: -12 * DEG,
        lElbowX: -6 * DEG,
        // Right arm drawing the bowstring back (abducted + elbow flexed + scapular retraction)
        rShoulderZ: -(82 + pull * 10) * DEG,
        rShoulderX: -(18 - pull * 34) * DEG,
        rElbowX: -(38 + pull * 78) * DEG,
        rForearmTwist: 95 * DEG,
        // Scapular retraction & depression on draw
        scapulaZ: -pull * 0.042,
        scapulaSpread: -pull * 0.036,
        scapulaY: -0.015,
        // Trunk rotated smoothly toward bow target
        trunkY: (18 + pull * 18) * DEG,
        // Riding stance: slight hip flexion & adduction gripping horse
        rHipX: -24 * DEG,
        lHipX: -24 * DEG,
        rKneeX: 32 * DEG,
        lKneeX: 32 * DEG,
        rHipZ: -12 * DEG,
        lHipZ: 12 * DEG,
        activeJointKey: 'scapula',
        arcAngleDeg: 35 + pull * 80,
        arcPlane: 'transverse',
        activeMuscles: ['rhomboids', 'deltoid-post', 'biceps', 'obliques', 'adductors'],
      };
    },
    steps: [
      {
        phaseTitle: '阶段 1/3 · 开弓拉弦的背侧发力引擎',
        phaseDesc: '右手拉弦向后引至满弓时，为避免手臂过早力竭，拉弦侧肩胛骨必须向脊柱中线强力夹紧，这是什么解剖学动作？',
        focusMotionId: 'scapula-retraction',
        correctPlane: 'transverse',
        correctMotionId: 'scapula-retraction',
        correctSynergy: '菱形肌与中斜方肌收缩驱动后缩，并协同下斜方肌沉肩稳定',
        planeOptions: ['transverse', 'sagittal', 'frontal'],
        motionOptions: [
          { id: 'scapula-retraction', label: '肩胛骨 · 后缩 (Retraction)' },
          { id: 'scapula-protraction', label: '肩胛骨 · 前伸 (Protraction)' },
          { id: 'scapula-elevation', label: '肩胛骨 · 上提 (Elevation)' },
          { id: 'shoulder-adduction', label: '肩关节 · 内收 (Adduction)' },
        ],
        synergyOptions: [
          '菱形肌与中斜方肌收缩驱动后缩，并协同下斜方肌沉肩稳定',
          '前锯肌发力拉动肩胛骨向外远离脊柱以增加弓距',
          '上斜方肌全力耸肩借力提起弓弦',
        ],
        explanation:
          '高水平射箭强调“背肌加力”：菱形肌与中斜方肌完成肩胛骨后缩（Retraction），同时下斜方肌抑制耸肩，让力矩沿肩带平稳传至弓弦。',
      },
      {
        phaseTitle: '阶段 2/3 · 持弓臂的肩关节空间定位',
        phaseDesc: '左手持弓向体侧平举顶住弓把（远离正中线约 90°），该肩关节的主导位置属于哪个平面与动作？',
        focusMotionId: 'shoulder-abduction',
        correctPlane: 'frontal',
        correctMotionId: 'shoulder-abduction',
        correctSynergy: '三角肌中部 + 冈上肌等长收缩，对抗弓身回弹冲击',
        planeOptions: ['frontal', 'sagittal', 'transverse'],
        motionOptions: [
          { id: 'shoulder-abduction', label: '肩关节 · 外展 (Abduction)' },
          { id: 'shoulder-flexion', label: '肩关节 · 屈 (Flexion)' },
          { id: 'shoulder-medial-rotation', label: '肩关节 · 内旋 (Medial rotation)' },
          { id: 'elbow-flexion', label: '肘关节 · 屈 (Flexion)' },
        ],
        synergyOptions: [
          '三角肌中部 + 冈上肌等长收缩，对抗弓身回弹冲击',
          '胸大肌强烈收缩将持弓臂拉向胸前',
          '背阔肌主导使手臂向体后下方伸直',
        ],
        explanation:
          '手臂在冠状面内向侧方平举约 90° 属于肩关节外展（Abduction），由冈上肌与三角肌中部协同维持力线笔直。',
      },
      {
        phaseTitle: '阶段 3/3 · 策马转身瞄准的躯干力链',
        phaseDesc: '战马奔跑中双腿髋内收夹紧马鞍稳住骨盆，上半身相对骨盆转向侧方瞄准目标，脊柱主要完成什么运动？',
        focusMotionId: 'trunk-rotation',
        correctPlane: 'transverse',
        correctMotionId: 'trunk-rotation',
        correctSynergy: '腹内外斜肌斜向肌链驱动胸椎旋转，腰椎保持核心抗晃稳定',
        planeOptions: ['transverse', 'frontal', 'sagittal'],
        motionOptions: [
          { id: 'trunk-rotation', label: '躯干 · 旋转 (Rotation)' },
          { id: 'trunk-lateral-flexion', label: '躯干 · 侧屈 (Lateral flexion)' },
          { id: 'trunk-flexion', label: '躯干 · 屈 (Flexion)' },
          { id: 'hip-extension', label: '髋关节 · 伸 (Extension)' },
        ],
        synergyOptions: [
          '腹内外斜肌斜向肌链驱动胸椎旋转，腰椎保持核心抗晃稳定',
          '腹直肌剧烈收缩使脊柱向前大幅卷曲',
          '单侧腰方肌收缩使上半身向侧方大幅倾倒',
        ],
        explanation:
          '躯干在水平面绕垂直轴完成旋转（Rotation），75% 旋转自由度由胸椎贡献，配合双下肢内收肌锁稳鞍上底座。',
      },
    ],
  },
  {
    id: 'basketball-jumpshot',
    tag: '竞技运动 · 矢状面动力链',
    title: '绝杀三分 · 跳投出手压腕',
    subtitle: '下肢蹬伸 → 肘伸推送 → 腕掌屈拨球回旋',
    storyHook:
      '最后 2 秒起跳出手！力量从踝关节蹬地发力起步，沿膝髋传导至肩前屈、肘伸展，最终由手腕“鹅颈式”清脆下压赋予篮球后旋。请逐段拆解这一经典的矢状面动力链。',
    regionIds: ['shoulder', 'elbow', 'wrist', 'foot'],
    cameraPreset: 'full-side',
    evaluateScenePose: (t) => {
      const release = Math.sin(t * Math.PI);
      return {
        rShoulderX: -(95 + release * 55) * DEG,
        lShoulderX: -(88 + release * 35) * DEG,
        rElbowX: -(105 - release * 95) * DEG,
        lElbowX: -(80 - release * 30) * DEG,
        rForearmTwist: 175 * DEG,
        rWristX: (45 - release * 115) * DEG, // Dorsiflexion cocking -> Palmar flexion flick!
        rAnkleX: release * 44 * DEG,
        lAnkleX: release * 44 * DEG,
        rKneeX: (1 - release) * 28 * DEG,
        lKneeX: (1 - release) * 28 * DEG,
        activeJointKey: 'rWrist',
        arcAngleDeg: release * 75,
        arcPlane: 'sagittal',
        activeMuscles: ['deltoid-ant', 'triceps', 'forearm-flexor', 'gastrocnemius'],
      };
    },
    steps: [
      {
        phaseTitle: '阶段 1/3 · 出手刹那的“鹅颈压腕”',
        phaseDesc: '篮球离开指尖瞬间，手腕从蓄力后仰转为快速向掌心方向折下，给球施加稳定后旋，这是腕关节的哪项运动？',
        focusMotionId: 'wrist-palmar-flexion',
        correctPlane: 'sagittal',
        correctMotionId: 'wrist-palmar-flexion',
        correctSynergy: '桡侧与尺侧腕屈肌快速向心收缩，精准控制出球弧度',
        planeOptions: ['sagittal', 'frontal', 'transverse'],
        motionOptions: [
          { id: 'wrist-palmar-flexion', label: '腕关节 · 掌屈 (Palmar flexion)' },
          { id: 'wrist-dorsiflexion', label: '腕关节 · 背伸 (Extension)' },
          { id: 'wrist-ulnar-deviation', label: '腕关节 · 尺偏 (Ulnar deviation)' },
          { id: 'forearm-supination', label: '前臂 · 旋后 (Supination)' },
        ],
        synergyOptions: [
          '桡侧与尺侧腕屈肌快速向心收缩，精准控制出球弧度',
          '桡侧腕伸肌主导将手背大幅向后拉起',
          '肱二头肌驱动前臂旋后使掌心朝天',
        ],
        explanation:
          '压腕拨球是在矢状面内由背伸迅速切换为掌屈（Palmar flexion），腕屈肌群主导最后一段精细角速度释放。',
      },
      {
        phaseTitle: '阶段 2/3 · 腾空起跳的踝部爆发蹬伸',
        phaseDesc: '双脚起跳离地瞬间，足跟高抬、脚尖向下猛力蹬地，这是踝关节的哪种运动？',
        focusMotionId: 'ankle-plantarflexion',
        correctPlane: 'sagittal',
        correctMotionId: 'ankle-plantarflexion',
        correctSynergy: '腓肠肌与比目鱼肌经跟腱爆发收缩，完成末级推力',
        planeOptions: ['sagittal', 'frontal', 'transverse'],
        motionOptions: [
          { id: 'ankle-plantarflexion', label: '足部 · 跖屈 (Plantarflexion)' },
          { id: 'ankle-dorsiflexion', label: '足部 · 背屈 (Dorsiflexion)' },
          { id: 'foot-inversion', label: '足部 · 内翻 (Inversion)' },
          { id: 'foot-eversion', label: '足部 · 外翻 (Eversion)' },
        ],
        synergyOptions: [
          '腓肠肌与比目鱼肌经跟腱爆发收缩，完成末级推力',
          '胫骨前肌用力勾起脚背以增大离地高度',
          '腓骨长短肌驱动足底向外翻转蹬地',
        ],
        explanation:
          '起跳蹬地是典型的踝关节跖屈（Plantarflexion），由小腿三头肌（腓肠肌 + 比目鱼肌）经跟腱输出爆发力。',
      },
      {
        phaseTitle: '阶段 3/3 · 投篮推臂的肘关节终末释放',
        phaseDesc: '投篮上臂高举的同时，前臂由折叠状态快速向前上方完全推直，此过程主导关节运动与原动肌是？',
        focusMotionId: 'elbow-extension',
        correctPlane: 'sagittal',
        correctMotionId: 'elbow-extension',
        correctSynergy: '肱三头肌爆发向心收缩推动前臂伸直',
        planeOptions: ['sagittal', 'frontal', 'transverse'],
        motionOptions: [
          { id: 'elbow-extension', label: '肘关节 · 伸 (Extension)' },
          { id: 'elbow-flexion', label: '肘关节 · 屈 (Flexion)' },
          { id: 'forearm-pronation', label: '前臂 · 旋前 (Pronation)' },
          { id: 'shoulder-extension', label: '肩关节 · 伸 (Extension)' },
        ],
        synergyOptions: [
          '肱三头肌爆发向心收缩推动前臂伸直',
          '肱二头肌强烈收缩拉近手腕与肩部距离',
          '旋前圆肌旋转桡骨完成向前推力',
        ],
        explanation:
          '矢状面内肘关节由屈曲推至伸直即肘伸（Elbow Extension），由上臂后侧的肱三头肌主导。',
      },
    ],
  },
  {
    id: 'ankle-sprain-clinic',
    tag: '临床急诊 · 损伤机制反演',
    title: '骨科急诊室 · 下楼踩空急性崴脚',
    subtitle: '踝穴解剖失稳机制与外侧韧带损伤解析',
    storyHook:
      '一名大学生下楼梯踩空台阶边缘，右脚瞬间剧痛肿胀来到中山一院骨科急诊。观察 3D 踝足损伤瞬间回放，用运动解剖学解释为何外侧踝扭伤占临床急性踝损伤的 85% 以上！',
    regionIds: ['foot', 'hip'],
    cameraPreset: 'foot-focus',
    evaluateScenePose: (t) => {
      const sprain = Math.sin(t * Math.PI);
      return {
        rHipX: -12 * DEG,
        rKneeX: 16 * DEG,
        rAnkleX: (15 + sprain * 32) * DEG, // Plantarflexion
        rAnkleZ: sprain * 36 * DEG, // Excessive Inversion!
        activeJointKey: 'rAnkle',
        arcAngleDeg: sprain * 36,
        arcPlane: 'frontal',
        activeMuscles: ['tibialis-ant', 'gastrocnemius', 'peroneals'],
      };
    },
    steps: [
      {
        phaseTitle: '阶段 1/2 · 踩空刹那的致命“内折”方向',
        phaseDesc: '脚掌外侧先着地失衡，足底瞬间向身体内侧剧烈翻转，猛烈拉扯外侧距腓前韧带，这属于哪种足部运动？',
        focusMotionId: 'foot-inversion',
        correctPlane: 'frontal',
        correctMotionId: 'foot-inversion',
        correctSynergy: '常叠加踝跖屈发生；康复期需重点强化外侧腓骨长短肌防再次崴脚',
        planeOptions: ['frontal', 'sagittal', 'transverse'],
        motionOptions: [
          { id: 'foot-inversion', label: '足部 · 内翻 (Inversion)' },
          { id: 'foot-eversion', label: '足部 · 外翻 (Eversion)' },
          { id: 'ankle-dorsiflexion', label: '足部 · 背屈 (Dorsiflexion)' },
          { id: 'hip-adduction', label: '髋关节 · 内收 (Adduction)' },
        ],
        synergyOptions: [
          '常叠加踝跖屈发生；康复期需重点强化外侧腓骨长短肌防再次崴脚',
          '因内侧三角韧带薄弱，外翻时更容易拉伤内踝',
          '背屈闭锁位时踝关节最松弛，因此最容易发生崴脚',
        ],
        explanation:
          '跖屈位下距骨较窄后部进入踝穴，骨性锁合下降，叠加过度内翻（Inversion）直接牵拉外侧距腓前韧带（ATFL）。',
      },
      {
        phaseTitle: '阶段 2/2 · 康复期的抗崴脚主动保护肌群',
        phaseDesc: '为了在脚踝再次失衡前主动把足底拉回水平甚至向外侧微抬，康复师会安排弹力带抗阻训练哪个方向的动作？',
        focusMotionId: 'foot-eversion',
        correctPlane: 'frontal',
        correctMotionId: 'foot-eversion',
        correctSynergy: '激活腓骨长肌与腓骨短肌，提升神经肌肉快速防内翻反射',
        planeOptions: ['frontal', 'sagittal', 'transverse'],
        motionOptions: [
          { id: 'foot-eversion', label: '足部 · 外翻 (Eversion)' },
          { id: 'foot-inversion', label: '足部 · 内翻 (Inversion)' },
          { id: 'ankle-plantarflexion', label: '足部 · 跖屈 (Plantarflexion)' },
          { id: 'ankle-dorsiflexion', label: '足部 · 背屈 (Dorsiflexion)' },
        ],
        synergyOptions: [
          '激活腓骨长肌与腓骨短肌，提升神经肌肉快速防内翻反射',
          '强化胫骨后肌使足底更用力向内翻转',
          '主要通过牵拉跟腱来限制小腿活动',
        ],
        explanation:
          '足外翻（Eversion）的原动肌为腓骨长肌与腓骨短肌，是防止外侧踝关节二次习惯性扭伤的“动态安全带”。',
      },
    ],
  },
  {
    id: 'badminton-smash',
    tag: '高速鞭打 · 水平面旋转发力',
    title: '羽球赛场 · 腾空劈杀鞭打链',
    subtitle: '肩外旋蓄力 → 极速内旋 + 前臂旋前鞭打',
    storyHook:
      '羽毛球职业选手杀球时速超 400 km/h，核心秘诀绝不是傻傻挥大臂，而是绕纵轴的“极速螺旋鞭打”：大臂内旋叠加前臂瞬间旋前！仔细观察 3D 骨架的水平面旋转传递。',
    regionIds: ['shoulder', 'elbow', 'trunk'],
    cameraPreset: 'shoulder-focus',
    evaluateScenePose: (t) => {
      const whip = Math.sin(t * Math.PI);
      return {
        rShoulderZ: -(118 - whip * 18) * DEG,
        rShoulderX: -(20 + whip * 35) * DEG,
        rShoulderY: (-75 + whip * 135) * DEG, // External rotation cocking -> rapid internal rotation!
        rElbowX: -(85 - whip * 65) * DEG,
        rForearmTwist: (30 + whip * 145) * DEG, // Supinated -> explosive Pronation!
        trunkY: (-26 + whip * 52) * DEG,
        trunkZ: -whip * 14 * DEG,
        activeJointKey: 'rShoulder',
        arcAngleDeg: whip * 135,
        arcPlane: 'transverse',
        activeMuscles: ['rotator-cuff', 'pectoralis', 'forearm-pronator', 'obliques'],
      };
    },
    steps: [
      {
        phaseTitle: '阶段 1/2 · 击球瞬间的“内旋加速”',
        phaseDesc: '引拍蓄力处于肩外旋极限后，杀球下压瞬间肱骨绕自身纵轴剧烈向内回转，这一动作发生在什么平面？',
        focusMotionId: 'shoulder-medial-rotation',
        correctPlane: 'transverse',
        correctMotionId: 'shoulder-medial-rotation',
        correctSynergy: '胸大肌、背阔肌与肩胛下肌爆发收缩释放高角速度',
        planeOptions: ['transverse', 'sagittal', 'frontal'],
        motionOptions: [
          { id: 'shoulder-medial-rotation', label: '肩关节 · 内旋 (Medial rotation)' },
          { id: 'shoulder-lateral-rotation', label: '肩关节 · 外旋 (Lateral rotation)' },
          { id: 'shoulder-abduction', label: '肩关节 · 外展 (Abduction)' },
          { id: 'shoulder-circumduction', label: '肩关节 · 环转 (Circumduction)' },
        ],
        synergyOptions: [
          '胸大肌、背阔肌与肩胛下肌爆发收缩释放高角速度',
          '冈下肌与小圆肌强烈收缩推动肱骨内旋',
          '斜方肌上部猛烈耸肩带动球拍加速',
        ],
        explanation:
          '肩关节内旋（Medial rotation）在水平面绕纵轴产生超高角速度，是鞭打类运动最主要的球速来源。',
      },
      {
        phaseTitle: '阶段 2/2 · 末梢闪动“亮拍面→压拍面”',
        phaseDesc: '配合大臂内旋，击球刹那前臂桡骨绕尺骨向内快速翻转使掌心转向击球前方，这个精准的末端鞭打动作是？',
        focusMotionId: 'forearm-pronation',
        correctPlane: 'transverse',
        correctMotionId: 'forearm-pronation',
        correctSynergy: '旋前圆肌与旋前方肌快速发力，将拍面由斜侧转正扣压',
        planeOptions: ['transverse', 'sagittal', 'frontal'],
        motionOptions: [
          { id: 'forearm-pronation', label: '前臂 · 旋前 (Pronation)' },
          { id: 'forearm-supination', label: '前臂 · 旋后 (Supination)' },
          { id: 'wrist-radial-deviation', label: '腕关节 · 桡偏 (Radial deviation)' },
          { id: 'elbow-flexion', label: '肘关节 · 屈 (Flexion)' },
        ],
        synergyOptions: [
          '旋前圆肌与旋前方肌快速发力，将拍面由斜侧转正扣压',
          '肱二头肌强烈旋后使桡尺两骨保持平行',
          '拇对掌肌发力旋转拍柄',
        ],
        explanation:
          '羽毛球杀球所谓的“手腕闪动”，生物力学实质是“前臂旋前（Pronation）”配合腕部微屈，切忌盲目猛甩纯腕屈以防腱鞘炎！',
      },
    ],
  },
];

export const CALIBRATION_TASKS: CalibrationTask[] = [
  {
    id: 'cal-shoulder-abd-90',
    title: '临床体查 · 肩关节外展疼痛弧中点',
    clinicalPrompt:
      '请先选择正确的解剖运动平面，再调节量角滑块，将受试者右侧肩关节【外展】至 90°（容差 ±10°），以观察三角肌中部主导区间。',
    motionId: 'shoulder-abduction',
    targetPlane: 'frontal',
    targetAngle: 90,
    toleranceDeg: 10,
    regionId: 'shoulder',
    hint: '外展是在冠状面内向体侧远离正中线抬举。',
  },
  {
    id: 'cal-elbow-flex-90',
    title: '规范体位 · 屈肘 90° 标准查体准备位',
    clinicalPrompt:
      '肩内外旋与前臂旋前/旋后查体均需先摆好基础体位：请选择正确运动平面，将右侧【肘关节屈曲】精准调校至 90°（容差 ±8°）。',
    motionId: 'elbow-flexion',
    targetPlane: 'sagittal',
    targetAngle: 90,
    toleranceDeg: 8,
    regionId: 'elbow',
    hint: '屈肘发生在矢状面，绕冠状轴（横轴）向前折叠前臂。',
  },
  {
    id: 'cal-hip-flex-70',
    title: '神经根查体 · 屈髋 70° 关键阈值',
    clinicalPrompt:
      '在腰椎间盘突出查体评估中，请选择正确平面，将右侧【髋关节屈曲】调校至 70°（容差 ±10°）。',
    motionId: 'hip-flexion',
    targetPlane: 'sagittal',
    targetAngle: 70,
    toleranceDeg: 10,
    regionId: 'hip',
    hint: '大腿向前上方抬起属于矢状面屈髋运动。',
  },
  {
    id: 'cal-trunk-lat-25',
    title: '脊柱康复 · 躯干冠状面标准侧屈 25°',
    clinicalPrompt:
      '评估胸腰椎侧向柔韧性：请选择正确平面，将【躯干侧屈】角度精确调校至 25°（容差 ±6°）。',
    motionId: 'trunk-lateral-flexion',
    targetPlane: 'frontal',
    targetAngle: 25,
    toleranceDeg: 6,
    regionId: 'trunk',
    hint: '向身体左侧或右侧弯曲脊柱发生在冠状面，绕矢状轴（前后轴）。',
  },
  {
    id: 'cal-ankle-plantar-35',
    title: '运动医学 · 踝关节跖屈 35° 不稳警戒区',
    clinicalPrompt:
      '起跳落地与穿高跟鞋时踝穴最易失稳：请选择正确平面，将右侧【足部跖屈】调校至 35°（容差 ±7°）。',
    motionId: 'ankle-plantarflexion',
    targetPlane: 'sagittal',
    targetAngle: 35,
    toleranceDeg: 7,
    regionId: 'foot',
    hint: '踮脚/绷脚背属于矢状面跖屈，与勾脚背（背屈）相反。',
  },
  {
    id: 'cal-shoulder-extrot-60',
    title: '冻结肩筛查 · 肩关节外旋 60° 达标评估',
    clinicalPrompt:
      '冻结肩早期常表现为外旋严重受限：请选择正确平面，将屈肘位右侧【肩关节外旋】调校至 60°（容差 ±8°）。',
    motionId: 'shoulder-lateral-rotation',
    targetPlane: 'transverse',
    targetAngle: 60,
    toleranceDeg: 8,
    regionId: 'shoulder',
    hint: '绕肱骨自身纵轴的旋转属于水平面运动。',
  },
];

export const AI_POSE_PROTOCOLS: AIPoseProtocol[] = [
  {
    id: 'ai-shoulder-abduction',
    title: '肩关节外展 · 规范化 ROM 与防代偿测评',
    subtitle: '冠状面 90°–150° · 同步检测耸肩与躯干侧屈代偿',
    regionId: 'shoulder',
    plane: 'frontal',
    targetMinDeg: 95,
    targetMaxDeg: 150,
    idealDeg: 120,
    instruction: '正面面向摄像头站立或坐直，保持躯干垂直与双肩水平，将右臂沿身体侧方（冠状面）平稳抬举至 95°–150° 并保持 2–3 秒。',
    compensationRule: '实时监测躯干倾角（阈值 > 8° 告警）与双肩高低差（阈值 > 6° 判定耸肩代偿）。',
    formulaLatex: 'θ_abd = arccos( (v_trunk · v_humerus) / (|v_trunk| |v_humerus|) )',
  },
  {
    id: 'ai-elbow-flexion',
    title: '肘关节屈曲 · 精准角度与平稳度测评',
    subtitle: '矢状面 90°–135° · 实时向量夹角 + 抖动方差评估',
    regionId: 'elbow',
    plane: 'sagittal',
    targetMinDeg: 90,
    targetMaxDeg: 135,
    idealDeg: 115,
    instruction: '大臂贴近躯干，平稳屈曲右肘将前臂抬起至 90°–135°（目标 115°），注意手腕保持自然中立，不要前后甩动上臂。',
    compensationRule: '实时追踪肩-肘-腕三点夹角，同时评估动作保持期内的角速度抖动标准差（Stability）。',
    formulaLatex: 'θ_elbow = 180° - arccos( (v_SE · v_EW) / (|v_SE| |v_EW|) )',
  },
  {
    id: 'ai-trunk-lateral',
    title: '躯干标准侧屈 · 冠状面核心控制测评',
    subtitle: '冠状面 18°–34° · 脊柱中轴倾角追踪',
    regionId: 'trunk',
    plane: 'frontal',
    targetMinDeg: 18,
    targetMaxDeg: 34,
    idealDeg: 26,
    instruction: '双脚与肩同宽正面面向镜头，保持骨盆不动，脊柱沿冠状面向右侧缓慢屈曲 18°–34° 并稳住呼吸。',
    compensationRule: '检测髋部中点到肩部中点向量相对重力铅垂线的偏转角，过猛侧倾 (>38°) 或晃动将扣减稳定性分。',
    formulaLatex: 'θ_lat = arctan2( |x_midShoulder - x_midHip|, |y_midHip - y_midShoulder| )',
  },
  {
    id: 'ai-archery-synergy',
    title: '复合协同 · 「拉弓射箭」双上肢协同评分',
    subtitle: '持弓臂外展平举 × 拉弦臂屈肘后引 × 核心中立',
    regionId: 'scapula',
    plane: 'multi',
    targetMinDeg: 80,
    targetMaxDeg: 110,
    idealDeg: 92,
    instruction: '模拟玄武门射箭姿态：左臂向左侧水平外展伸直（约 90° 持弓），右臂侧抬并屈肘向后拉弦，同时保持躯干挺直不歪斜！',
    compensationRule: '同时校验左肩外展平举精度、右肘屈曲拉弦角、以及躯干核心垂直稳定度，输出协同总分。',
    formulaLatex: 'Score_syn = 0.45·f(θ_L_abd) + 0.35·f(θ_R_elbow) + 0.20·g(Δθ_trunk)',
  },
];

export const HIGH_YIELD_CONFUSION_PAIRS = [
  {
    pair: '肩关节内旋 vs 前臂旋前',
    keyDiff: '内旋绕“肱骨纵轴”转动整个上臂；旋前发生于前臂桡尺关节，桡骨跨过尺骨交叉翻掌。',
    regionId: 'shoulder' as const,
  },
  {
    pair: '足部背屈 vs 跖屈',
    keyDiff: '勾脚背（足尖向上、踝穴最稳闭锁位）= 背屈；踮脚绷脚面（踝穴较松、易崴脚位）= 跖屈。',
    regionId: 'foot' as const,
  },
  {
    pair: '腕关节尺偏 vs 桡偏',
    keyDiff: '小指侧=尺骨→向小指偏为尺偏（幅度更大 35°）；拇指侧=桡骨→向拇指偏为桡偏（20°）。',
    regionId: 'wrist' as const,
  },
  {
    pair: '肩胛骨前伸 vs 后缩',
    keyDiff: '前伸=肩胛骨远离脊柱（前锯肌/出拳送肩）；后缩=向脊柱夹紧（菱形肌/射箭开弓）。',
    regionId: 'scapula' as const,
  },
  {
    pair: '屈膝 90° 髋内旋 vs 髋外旋',
    keyDiff: '看大腿股骨前侧转向而非小腿去向！小腿向外撇反而是股骨头向内旋（髋内旋）。',
    regionId: 'hip' as const,
  },
];
