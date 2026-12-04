<div align="center">

# Paseo ThreadMap

**Unfold long AI conversations into an interactive visual map**  
A visual thread-map canvas plugin for Paseo Desktop · Overview, side-by-side streaming details, follow-ups, and cross-model context branching

<p>
  <img src="https://img.shields.io/badge/version-v1.0.0-D97706?style=flat-square" alt="Version v1.0.0" />
  <img src="https://img.shields.io/badge/Paseo-%3E%3D0.18.2-0F766E?style=flat-square" alt="Paseo >= 0.18.2" />
  <img src="https://img.shields.io/badge/Platform-Desktop-2563EB?style=flat-square" alt="Platform Desktop" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  <img src="https://img.shields.io/badge/Tests-160%20passing-16A34A?style=flat-square" alt="Tests 160 passing" />
  <img src="https://img.shields.io/badge/License-MIT-10B981?style=flat-square" alt="License MIT" />
</p>

<p>
  <a href="./README.md">中文</a> · <strong>English</strong>
</p>

<br />

<img src="./assets/canvas-overview.png" alt="Paseo ThreadMap canvas and streaming detail drawer" width="100%" />

</div>

---

## Core Capabilities

| Capability | Description |
| --- | --- |
| **Single Tab per Workspace** | Open ThreadMap from the bottom composer pill or Command Center without duplicate tabs; switch active workspace sessions directly from the toolbar dropdown |
| **Interactive Infinite Canvas** | Pan and drag cards freely with grabbing cursor feedback, zoom smoothly, auto-layout with **Arrange**, center with **Locate**, and collapse or expand downstream turns |
| **Streaming Detail Drawer** | Click anywhere on a card to inspect full Markdown, images, and inline UI blocks; active turns stream smoothly in place without flickering or closing |
| **Quote to Follow-up / Branch** | Select text inside the drawer to prefill a quoted follow-up at the latest node or spin up a dedicated context branch |
| **Cross-Provider Branching** | Branch from any completed turn with your choice of target provider, model, mode, thinking depth, and handoff scope (full history or recent K turns) |
| **Local-First & Configurable** | Customize font size, card dimensions, wheel zoom mode, default handoff scope, and quick words; all metadata stays locally in `~/.paseo/plugin-data/paseo-threadmap/` |

---

## Installation

> Requires **Paseo `>= 0.18.2`** (`0.19.1+` recommended). The interactive canvas runs on Paseo Desktop.

```bash
# Recommended: install directly from GitHub
paseo plugin add https://github.com/Kevin-coder80/paseo-threadMap

# Local development (run inside the cloned repository root)
paseo plugin add .
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :---: | --- |
| `0` | Reset canvas zoom to `100%` |
| `F` | Fit all visible cards in view |
| `L` | Center on the selected card |
| `Ctrl` / `Cmd` + `Enter` | Submit follow-up or branch draft card |

---

## Architecture

```text
paseo-threadMap/
├── index.client.tsx / client/   # Workspace panel entry, canvas & streaming detail drawer, desktop bridge (web.ts)
├── index.server.ts  / server/   # Timeline projection, paginated indexing, on-demand detail loader, live sync & branching
├── shared/                      # Shared models, Zod RPC contracts, layout algorithms, custom icon & settings schema
├── assets/                      # Static preview screenshots
└── tests/                       # 160 unit & contract tests powered by node:test
```

---

## Local Development

```bash
# Install dev dependencies
npm install

# Strict TypeScript check
npx tsc --noEmit --noUnusedLocals --noUnusedParameters

# Run all 160 unit tests
node --test tests/*.test.mjs

# Reload plugin after edits
paseo plugin reload paseo-threadmap
```

---

## Inspiration

The interaction concept of Paseo ThreadMap was inspired by <a href="https://github.com/liangmianya/dsh-synapse" target="_blank" rel="noopener noreferrer">liangmianya/dsh-synapse</a>. Building on that inspiration, Paseo ThreadMap is independently designed and implemented for Paseo's multi-session workspace and plugin architecture, adding workspace session switching, cross-provider/model context branching, a streaming detail drawer, and quote-to-branch workflows.

## License

[MIT](./package.json)
