# KinesioLab AI · 人体运动系统三维交互教学与 AI 动作评测平台

围绕「AI+运动系统教学」项目任务 A 打造的交互式教学小游戏与课后互动作业原型，融合 **Three.js 3D 交互解剖微课**、**场景化运动链闯关小游戏**、**浏览器端侧实时 AI 姿态识别与规范化评分** 以及 **可导出课后作业学情报告**。

## 在线体验链接

- **主在线演示地址（Netlify HTTPS · 支持实时摄像头 AI 姿态评分）**：https://kinesiolab-ai.netlify.app
- **备用在线演示地址（GitHub Pages）**：https://ljlw1.github.io/kinesiolab-ai/

## 本地开发与构建

```bash
npm install
npm run dev
```

- **标准 Web 部署包（含同源 MediaPipe 离线姿态模型）**：
  ```bash
  npm run build
  ```
- **单文件离线演示版（支持邮件附件直接双击打开）**：
  ```bash
  npm run build:single
  ```

详细教学设计理念、医学知识点覆盖范围与二期软硬件扩展架构请参见 [`作品说明文档.md`](./作品说明文档.md)。
