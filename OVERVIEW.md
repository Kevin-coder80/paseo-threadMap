Paseo ThreadMap displays a workspace session as an interactive node canvas in Paseo Desktop. Each turn in a conversation appears as a draggable card connected in sequence, so you can scan long sessions, read full turn details side by side, send follow-ups, and create context branches to explore alternate directions.

## How it works

Open ThreadMap from the bottom composer pill inside any chat tab or from the Command Center. Each workspace keeps a single ThreadMap tab; clicking the pill from another chat switches the canvas to that session, and the toolbar dropdown lets you switch between active sessions in the same workspace.

- **Canvas navigation**: drag empty space to pan, zoom with the toolbar or mouse wheel, press `0` to reset zoom, `F` to fit all visible cards, and `L` to locate the selected card. Use **Arrange** to re-lay out cards cleanly and collapse or expand downstream turns from any card's right handle.
- **Detail drawer**: click any card to open its full prompt, Markdown response, images, and inline UI blocks in the side drawer. Streaming turns update in place without closing the drawer. Select text inside the drawer to quote into a follow-up or start a branch with the quote prefilled.
- **Follow-up and context branching**: click `+` on the latest card (or **Continue follow-up** at the bottom of the drawer) to draft the next turn in the current session. Click the split handle on any completed card (or **Branch** in the drawer) to create a new session carrying either full history up to that turn or the most recent K turns, with your choice of target provider, model, mode, and thinking depth. Source cards keep a link badge showing active branches and let you jump to them.

## Requirements and settings

Requires Paseo `>=0.18.2`. The interactive canvas is available on Paseo Desktop; mobile clients show a desktop-only notice.

Open **Settings** from the canvas toolbar or Paseo plugin settings to configure:

- **Card font size**: small, medium, large, or extra large.
- **Card size**: compact, standard, or large card dimensions on the canvas.
- **Wheel zoom mode**: zoom only while holding `Ctrl`/`Cmd`, or zoom directly on mouse wheel.
- **Default handoff scope and recent turn count**: default context carried when creating a new branch.
- **Quick words**: reusable prompt chips shown in follow-up and branch draft cards.

## Data, permissions, and known limits

ThreadMap reads sessions, timelines, and provider catalogs from your local Paseo host. It stores canvas layout positions, collapsed card IDs, camera state, branch lineage, and pending branch operation records locally under `~/.paseo/plugin-data/paseo-threadmap/`. It does not send data to any external server.

Known limits:

- Branching creates a new session with structured handoff context rather than a provider-native fork.
- Opening a native session jumps to the session tab; Paseo does not expose a public turn-level scroll anchor.
- Mid-chat provider or model switching inside an existing follow-up turn is not exposed to plugins by the current Paseo plugin SDK; switch models by creating a branch.
