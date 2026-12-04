<div align="center">

# Paseo ThreadMap（脉络图）

**把长对话展开成一张可视化思考地图**  
Paseo 桌面端会话画布插件 · 脉络总览、流式对照、末节点追问与跨模型上下文分叉

<p>
  <img src="https://img.shields.io/badge/version-v1.0.0-D97706?style=flat-square" alt="Version v1.0.0" />
  <img src="https://img.shields.io/badge/Paseo-%3E%3D0.18.2-0F766E?style=flat-square" alt="Paseo >= 0.18.2" />
  <img src="https://img.shields.io/badge/Platform-Desktop-2563EB?style=flat-square" alt="Platform Desktop" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  <img src="https://img.shields.io/badge/Tests-160%20passing-16A34A?style=flat-square" alt="Tests 160 passing" />
  <img src="https://img.shields.io/badge/License-MIT-10B981?style=flat-square" alt="License MIT" />
</p>

<p>
  <strong>中文</strong> · <a href="./README.en.md">English</a>
</p>

<br />

<img src="./assets/canvas-overview.png" alt="Paseo ThreadMap 画布与详情抽屉预览" width="100%" />

</div>

---

## 核心能力

| 模块 | 能力说明 |
| --- | --- |
| **工作区唯一脉络图 Tab** | 从任意聊天底部「脉络图」按钮或命令面板进入，同一工作区复用单个标签页，顶部工具栏支持一键切换活跃会话 |
| **交互式无限画布** | 自由拖动画布与卡片（带抓手光标反馈）、滚轮/按钮缩放、一键「整理」自动排布、一键「定位」居中及下游折叠展开 |
| **流式右侧详情抽屉** | 点击卡片任意区域高亮并展开完整 Markdown、图片与内联卡片；回复中原地流式更新，不闪烁、不意外关闭 |
| **划词直达追问 / 分叉** | 在详情抽屉中划选任意片段，一键「引用追问」预填到末节点草稿，或「划词建分支」开启新探索路径 |
| **跨 Provider / 模型分叉** | 从任意已完成轮次创建上下文分支，自由指定目标 Provider、模型、模式、思考深度与交接范围（完整历史 / 最近 K 轮） |
| **本地隐私与偏好设置** | 支持卡片字号、尺寸、滚轮模式、默认交接范围与自定义常用词；全部数据仅存于本机 `~/.paseo/plugin-data/paseo-threadmap/` |

---

## 快速安装

> 需要 **Paseo `>= 0.18.2`**（推荐 `0.19.1+`），交互画布运行于 Paseo 桌面端。

```bash
# 推荐：直接从 GitHub 仓库安装
paseo plugin add https://github.com/Kevin-coder80/paseo-threadMap

# 本地开发调试（在项目根目录执行）
paseo plugin add .
```

---

## 常用快捷键

| 快捷键 | 作用 |
| :---: | --- |
| `0` | 重置画布缩放至 `100%` |
| `F` | 适配视图，全览所有可见卡片 |
| `L` | 居中定位当前选中卡片 |
| `Ctrl` / `Cmd` + `Enter` | 在画布追问 / 分支草稿卡中直接发送 |

---

## 架构概览

```text
paseo-threadMap/
├── index.client.tsx / client/   # 工作区面板入口、画布与流式详情抽屉、桌面交互桥接 (web.ts)
├── index.server.ts  / server/   # 时间线投影、分页索引、按需详情加载、实时同步与分支编排
├── shared/                      # 共享模型、Zod RPC 契约、自动布局算法、自定义图标与偏好设置
├── assets/                      # 静态截图资源
└── tests/                       # 基于 node:test 的 160 项契约与核心逻辑单元测试
```

---

## 本地开发与验证

```bash
# 安装开发依赖
npm install

# 严格 TypeScript 类型检查
npx tsc --noEmit --noUnusedLocals --noUnusedParameters

# 运行全部 160 项单元测试
node --test tests/*.test.mjs

# 修改代码后热重载插件
paseo plugin reload paseo-threadmap
```

---

## 致谢（Inspiration）

本插件的产品交互灵感来源于 <a href="https://github.com/liangmianya/dsh-synapse" target="_blank" rel="noopener noreferrer">liangmianya/dsh-synapse</a>，在此向原作者致谢。我们在其启发之上，面向 Paseo 的多会话工作区与插件体系进行了独立设计与全新实现，并扩展了工作区会话切换、跨 Provider / 模型上下文分支、流式详情抽屉与划词引用等能力。

## License

[MIT](./package.json)
