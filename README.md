# Paseo ThreadMap（脉络图）

**中文** | [English](./README.en.md)

[Paseo](https://paseo.sh) 桌面端的会话脉络图插件。将工作区内的多轮对话以可视化画布卡片呈现，方便总览长对话结构、对照阅读流式详情、在末节点继续追问，以及从任意已完成轮次跨 Provider / 模型创建上下文分支。

## 核心功能

- **工作区唯一「脉络图」标签页**：从任意聊天窗口底部的「脉络图」按钮或命令面板打开，不重复堆叠标签；顶部工具栏内置会话下拉切换器，随时切换当前工作区内的活跃会话。
- **交互式画布**：自由拖拽画布与卡片（带抓手光标反馈）、滚轮/按钮缩放、一键「整理」自动排布、一键「定位」居中选中卡片、折叠/展开后续节点。
- **流式右侧详情抽屉**：点击卡片任意区域即可高亮并展开完整问答、Markdown、图片及内联界面块；新轮次回复时原地平滑流式刷新，不闪烁、不意外关闭；支持划词「引用追问」与「划词建分支」。
- **末节点追问与跨模型上下文分支**：
  - 点击末节点 `+` 或抽屉底部「继续追加」，在末节点右侧生成带连线的追问草稿卡（保留抽屉方便对照输入）。
  - 点击任意已完成轮次的分叉按钮，可自由选择目标 Provider、模型、模式、思考深度及上下文交接范围（完整历史或最近 K 轮）创建分支；源卡片保留「已分叉 N →」跳转入口，分支归档后计数自动更新。
- **独立偏好设置**：支持配置卡片字号、卡片尺寸、滚轮缩放方式、默认交接范围/轮数及自定义常用词，所有数据仅保存在本机 `~/.paseo/plugin-data/paseo-threadmap/`。

## 环境要求

- Paseo `>= 0.18.2`（推荐 `0.19.1+`）
- 交互画布适用于 Paseo 桌面端（移动端会显示友好提示）

## 安装方式

```bash
# 从本地目录安装调试
paseo plugin add /path/to/paseo-threadMap

# 从 Git 仓库安装
paseo plugin add <repository-url>
```

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `0` | 重置画布缩放到 100% |
| `F` | 适配视图，全览所有可见卡片 |
| `L` | 居中定位当前选中卡片 |
| `Ctrl/Cmd + Enter` | 在画布追问 / 分支草稿卡中发送消息 |

## 本地开发与验证

```bash
# 安装开发依赖
npm install

# 严格类型检查
npx tsc --noEmit --noUnusedLocals --noUnusedParameters

# 运行全部单元测试
node --test tests/*.test.mjs

# 修改代码后重载插件
paseo plugin reload paseo-threadmap
```

## 目录结构

- `index.client.tsx` / `client/`：客户端面板入口、画布与详情抽屉 UI、状态管理及 `client/web.ts` 桌面交互桥接
- `index.server.ts` / `server/`：时间线投影、历史分页索引、按需详情加载、实时同步与上下文分支编排
- `shared/`：共享数据模型、Zod RPC 契约、自动布局算法、图标与设置定义
- `tests/`：基于 `node:test` 的核心逻辑与契约单测

## 致谢（Inspiration）

本插件的交互灵感来源于 [liangmianya/dsh-synapse](https://github.com/liangmianya/dsh-synapse)，在此向原作者致谢。我们在其启发的基础上，面向 Paseo 的多会话工作区与插件架构进行了独立设计与重新实现，并扩展了跨 Provider/模型上下文分支、流式详情抽屉、划词引用与工作区会话切换等功能。

## License

MIT
