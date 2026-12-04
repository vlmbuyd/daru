# Daru / 다루

Local-first React + TypeScript + Electron calendar prototype. macOS is the target platform. Browser storage is a separate test adapter and does not synchronize with desktop data.

## Run
Node.js 24:
```sh
npm ci
npm test
npm start
```
`npm run build` validates types and builds. `npm run pack:mac` on macOS prepares arm64/x64 DMG and ZIP candidates. No signing or notarization credentials are included. Native installation is not yet verified.

## Features
One schedule page with a view dropdown: day, 5-day (default), week, month and agenda. T opens today's day view, W the week, M the month; ← → move by period. Shortcuts are ignored while an input has text or Hangul is composing. Asia/Seoul dates, Korean labels.

Timeline: opens near the current time and scrolls in one place (no hour pager). Click a slot to add, drag a card to move it, drag its top or bottom edge to change start or end, drop a panel task onto a slot or the all-day row to schedule it. Cards keep their look while dragging. Alt+arrows move by 15 minutes or a day; Alt+Shift+arrows change the length. Pinch, Ctrl+wheel or the +/− buttons change hour height; an hour range can be folded. Overlapping items sit side by side. The month view shows events, important items and deadlines, with a per-item toggle; every other item is reachable through the day's agenda.

Quick input: a small button at the bottom right, or start typing anywhere on the canvas (the first Hangul jamo is kept). Clear lines save immediately. Ambiguous dates or AM/PM, missing dates and overlaps stop for a short review that keeps the original text. Multi-line input is saved all at once or not at all. Existing items are never moved to resolve a conflict.

Task panel: 전체, 오늘, 이번 주, 날짜 없음, 시간 미정 filters; grouping by list, tag or priority; completed items folded away; collapsible. Categories are optional and colors are editable; deadline, priority and time state are shown apart from color.

Local MCP server (`electron/mcp.cjs`, stdio) for Claude Desktop and Claude Code: `daru_list`, `daru_add`, `daru_update`, `daru_complete`. It uses the same rules as quick input (src/core.ts) and the same locked, conflict-checked store as the app, so neither side overwrites the other; the open app reloads when the file changes. No delete tool. Settings show the exact config to copy. Dev: `npm run mcp` with `DARU_DATA_DIR`.

Stats: actual study minutes from records only, with planned study time shown separately and a four-week trend.

Desktop data is stored in Electron userData/records.json with serialized atomic writes and one backup. The browser preview uses this browser's localStorage only. No encryption or cross-device synchronization is claimed. Desktop global shortcut defaults to CommandOrControl+Alt+Shift+D and can be recorded or removed in Settings.

## Verification
Automated: date and Korean input parsing, review and all-or-nothing saves, fold-aware timeline geometry, model suggestion limits, file persistence, shortcut controller, update gating, and a jsdom flow covering quick input, review, restart, complete/undo, editor focus, keyboard move and resize, panel filters, delete/undo, ⌘1–⌘5 view keys (plain letters always go to quick input), early-hours fold and zoom. Pointer drag, resize and panel drops were checked by hand in a browser with fake data; the packaged app, its MCP server and file sharing with MCP were checked with fake data. Still manual: macOS trackpad pinch, real Korean IME, global shortcut from another app, DMG install, signing and notarization, ChatGPT with a real account, an update through a real published release, Claude Desktop registration.

## Releases and updates
Pushes run CI. A `v*` tag matching package.json builds ad-hoc signed arm64 and x64 DMG/ZIP plus SHA256SUMS.txt and creates a draft release. Installed apps see a release only after the owner publishes the draft.

Unsigned builds update themselves (`electron/selfUpdate.cjs`): check the public GitHub releases feed (no token), pick `Daru-<version>-<arch>.zip`, verify SHA-256 from SHA256SUMS.txt in the same release, unpack, check bundle id, version and code signature integrity, then swap the bundle after quit and reopen, restoring the old bundle on failure. Drafts, prereleases and downgrades are ignored. This trusts the GitHub repository and TLS; it is weaker than Developer ID signing. Signed builds (`electron-builder.signed.cjs`, gated by `DARU_SIGNED_RELEASE_ENABLED` and Apple credentials) use electron-updater instead.

Claude subscriptions: the app never collects or stores Claude.ai credentials or session tokens, per Anthropic's terms. Claude reaches Daru through the local MCP server with Claude's own login. Do not substitute paid API usage or reuse browser session credentials.

Electron global shortcuts: https://www.electronjs.org/docs/latest/api/global-shortcut
Electron context isolation: https://www.electronjs.org/docs/latest/tutorial/context-isolation/
