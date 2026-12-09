Paseo ThreadMap displays a workspace conversation as an interactive node canvas in Paseo Desktop. Each turn appears as a draggable card connected in sequence so you can scan long sessions, inspect full turn details side by side, continue follow-ups, and branch into alternate directions.

![Paseo ThreadMap canvas and streaming detail drawer](./assets/canvas-overview.png)

## How it works

Open ThreadMap from the bottom composer pill inside any chat tab or from the Command Center. Each workspace keeps a single ThreadMap tab: clicking the pill from another chat switches the canvas to that session, and the toolbar dropdown switches between active sessions in the same workspace.

| Area | What you can do |
| --- | --- |
| **Canvas navigation** | Drag empty space to pan, zoom with the toolbar or mouse wheel, press `0` to reset zoom, `F` to fit visible cards, and `L` to locate the selected card. Re-lay out cards with **Arrange**, or collapse and expand downstream turns from a card's right handle. |
| **Detail drawer** | Click anywhere on a card to read its full prompt, Markdown response, images, and inline UI blocks. Streaming turns update in place without closing the drawer. Select text inside the drawer to quote into a follow-up or start a branch with the quote prefilled. |
| **Follow-up and branching** | Click `+` on the latest card (or **Continue follow-up** at the bottom of the drawer) to draft the next turn in the current session while keeping the drawer open. Click the split handle on any completed card (or **Branch** in the drawer) to create a new session carrying full history up to that turn or the most recent K turns, using your chosen provider, model, mode, and thinking depth. Source cards display an active branch badge and jump links. |

## Requirements and settings

Requires Paseo `>=0.18.2`. The interactive canvas runs on Paseo Desktop; mobile clients show a desktop-only notice.

Open **Settings** from the canvas toolbar or Paseo plugin settings to configure:

| Setting | Options and behavior |
| --- | --- |
| **Card font size** | Small, medium, large, or extra large preview typography on canvas cards. |
| **Card size** | Compact, standard, or large card dimensions on the canvas. |
| **Wheel zoom mode** | Zoom only while holding `Ctrl`/`Cmd`, or zoom directly on mouse wheel. |
| **Default handoff scope** | Full history up to the selected turn, or the most recent K turns for new branches. |
| **Quick words** | Reusable prompt chips shown inside follow-up and branch draft cards. |

## Data, permissions, and known limits

ThreadMap reads sessions, timelines, and provider catalogs from your local Paseo host. It stores canvas layout positions, collapsed card IDs, camera state, branch lineage, and pending branch operation records locally under `~/.paseo/plugin-data/paseo-threadmap/`. When you create a branch, ThreadMap sends the selected conversation history (either full history up to that turn or the most recent K turns) to the target provider and model you chose for the new session. ThreadMap itself does not send data to any other third-party service.

- Branching creates a new session with structured handoff context rather than a provider-native fork.
- Opening a native session jumps to the session tab; Paseo does not expose a public turn-level scroll anchor.
- Mid-chat provider or model switching inside an existing follow-up turn is not exposed to plugins by the current Paseo plugin SDK; switch models by creating a branch.
