# Paseo ThreadMap

[中文](./README.md) | **English**

A visual thread-map canvas plugin for [Paseo](https://paseo.sh) Desktop. It displays each turn of a workspace conversation as an interactive, connected card so you can overview long discussions, read streaming details side by side, send follow-ups, and create context branches across providers and models.

## Features

- **Single ThreadMap tab per workspace**: open ThreadMap from the bottom composer pill in any chat tab or from the Command Center without piling up duplicate tabs. Switch between active sessions in the current workspace directly from the toolbar dropdown.
- **Interactive infinite canvas**: pan the canvas and drag cards freely (with grabbing cursor feedback), zoom via toolbar or mouse wheel, auto-layout with **Arrange**, center on the selected card with **Locate**, and collapse or expand downstream turns.
- **Streaming detail drawer**: click anywhere on a card to highlight it and inspect its full prompt, Markdown response, images, and inline UI blocks. In-flight turns stream smoothly in place without flickering or closing the drawer. Select text inside the drawer to quote into a follow-up or create a branch.
- **Follow-ups and cross-model context branching**:
  - Click `+` on the latest card (or **Continue follow-up** at the bottom of the drawer) to draft the next turn connected right after the latest node while keeping the drawer open for reference.
  - Click the split handle on any completed card to create a new branch session with your choice of target provider, model, mode, thinking depth, and handoff scope (full history up to that turn or the most recent K turns). Source cards keep an active branch badge and jump links that stay in sync when branches are archived.
- **Dedicated plugin settings**: configure card font size, card size preset, wheel zoom mode, default handoff scope/turn count, and custom quick words. All layout and lineage data stays local in `~/.paseo/plugin-data/paseo-threadmap/`.

## Requirements

- Paseo `>= 0.18.2` (`0.19.1+` recommended)
- Interactive canvas runs on Paseo Desktop (mobile clients show a desktop-only notice)

## Installation

```bash
# Install from a local directory
paseo plugin add /path/to/paseo-threadMap

# Install from a Git repository
paseo plugin add <repository-url>
```

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `0` | Reset canvas zoom to 100% |
| `F` | Fit all visible cards in view |
| `L` | Center on the currently selected card |
| `Ctrl/Cmd + Enter` | Submit follow-up or branch draft card |

## Local development

```bash
# Install dev dependencies
npm install

# Strict TypeScript check
npx tsc --noEmit --noUnusedLocals --noUnusedParameters

# Run all unit tests
node --test tests/*.test.mjs

# Reload plugin after edits
paseo plugin reload paseo-threadmap
```

## Project structure

- `index.client.tsx` / `client/`: client panel entry, canvas and detail drawer UI, client state stores, and `client/web.ts` desktop interaction bridge
- `index.server.ts` / `server/`: timeline projection, paginated history indexing, on-demand detail loading, live sync, and context branch orchestration
- `shared/`: shared data models, Zod RPC contracts, layout algorithms, plugin icon, and settings schema
- `tests/`: unit and contract test suite using `node:test`

## Inspiration

The interaction concept of Paseo ThreadMap was inspired by [liangmianya/dsh-synapse](https://github.com/liangmianya/dsh-synapse). Building on that inspiration, Paseo ThreadMap is independently designed and implemented for Paseo's multi-session workspace and plugin architecture, adding cross-provider/model context branching, a streaming detail drawer, quote-to-branch workflows, and workspace session switching.

## License

MIT
