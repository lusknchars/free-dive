# Use FreeDive from other agents (MCP)

The FreeDive source tree includes a zero-dependency stdio [Model Context Protocol](https://modelcontextprotocol.io/) server (`desktop/mcp.mjs`) so coding agents such as **Claude Code**, **Codex** and **Cursor** can observe the screen, locate any UI element or icon via **Valen-Decision** (free API, no key required), ask structured screen questions, draw live annotations, and trigger desktop actions through FreeDive's approval gate.

## Easiest: set it up from the app

1. Open FreeDive and go to **Settings → AI apps & agents (MCP)**. From the start screen, click **Use FreeDive from Claude, Cursor or another AI app**.
2. Click **Add to Claude Desktop**, **Add to Cursor** or **Add to Codex**. A button is grayed out when that app is not installed. For **Claude Code**, **VS Code** or any other MCP app, click its copy button and paste the result where the note says.
3. Restart the AI app. In FreeDive, click **Control my computer**.
4. In the AI app, ask for something like “Use FreeDive to open my Downloads folder”. You still approve each click in FreeDive.

How it works:

- Adding an app turns on **Let AI apps use FreeDive**. The app then opens a bridge on `127.0.0.1` with a random port and a 64-character token, and saves both in `agent-bridge.json` in FreeDive's user data folder (readable only by you).
- The AI app's config only names that file (`FREEDIVE_BRIDGE_FILE`), never the token. A config you share or commit carries no secret. Turning the switch off deletes the file, which cuts off every AI app at once.
- The config runs FreeDive's own program as Node (`ELECTRON_RUN_AS_NODE=1`), so installed builds need no separate Node.js.
- One-click setup edits only the `free-dive` entry and keeps every other server. The first time it changes a config file, it keeps a copy next to it ending in `.free-dive.bak`. For Codex it writes one marked block and never touches a `free-dive` table it did not write. If a file cannot be read safely, nothing is changed and FreeDive shows the setup to paste yourself.
- `freedive_status` tells the AI app whether FreeDive is open and whether screen control is on.

When `FREEDIVE_MCP_PORT` and `FREEDIVE_MCP_TOKEN` are set, they manage the bridge instead and the switch is locked.

## Quick setup (standalone, zero API key)

Use a checkout containing `desktop/mcp.mjs` and Node.js 22.12+. Installers built from this version on include the server too; the copy buttons in the app give the exact command for your install. On Linux, standalone capture uses X11 with ImageMagick's `import` or `scrot`. For OCR, install Tesseract and the language data you need.

**Screen sharing.** Standalone capture can read the entire display. Observation returns the image to the connected MCP client. Locate and visual decision requests send the image and prompts to the configured Valen endpoint, which defaults to a hosted service. For a text-only decision, provide `text` and omit image inputs and screen capture. Set `include_screen: true` to attach the screen to a text prompt. Use a local endpoint for private material.

### Claude Code

```sh
claude mcp add free-dive -- node /path/to/free-dive/desktop/mcp.mjs
```

### Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.free-dive]
command = "node"
args = ["/path/to/free-dive/desktop/mcp.mjs"]
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "free-dive": {
      "command": "node",
      "args": ["/path/to/free-dive/desktop/mcp.mjs"]
    }
  }
}
```

## Tools

| Tool | What it does |
| --- | --- |
| `freedive_status` | Reports whether the FreeDive app is reachable, whether screen control is on and whether Guide only is on. Call it first. |
| `freedive_observe` | Captures the primary display (or reads `image_path` / `image_url`), returns an MCP image block and optional local Tesseract OCR labels (`include_ocr: true`). |
| `freedive_locate` | Locates any UI element, icon or button by description via **Valen-Decision** `bbox` and returns normalized `0..1000` coordinates `(x, y, width, height)` plus confidence. Set `annotate: true` to circle it on screen when connected to the desktop bridge. |
| `freedive_decide` | Asks 1–8 typed questions (`predicate`, `choice`, `score`, `bbox`) about the current screen in a single forward pass via **Valen-Decision**. |
| `freedive_annotate` | Draws click-through visual overlays (`mark`, `arrow`, `draw`, `clear`) without clicking. Dry-run when standalone; live on screen when connected to the desktop bridge. |
| `freedive_act` | Validates desktop actions (`click`, `doubleClick`, `rightClick`, `move`, `drag`, `scroll`, `type`, `key`, `wait`) or natural English/Chinese local commands (`command`). Runs in **dry-run** by default; set `live: true` with an active desktop bridge to execute through FreeDive's approval gate and pointer takeover monitor. |
| `freedive_stop` | Cancels pending MCP requests. When connected, stops the active desktop task and clears overlays through the bridge. |

## Live desktop bridge (annotations & approved control)

The in-app switch above is the simple way. To manage the bridge yourself instead (keeping Guide-only mode, click approval, pointer takeover and double-`Esc` exit intact), start the desktop app with a loopback port and random Bearer token:

```sh
export FREEDIVE_MCP_PORT=8766
export FREEDIVE_MCP_TOKEN="$(openssl rand -hex 32)"
npm start
```

In the app, choose **Annotate desktop** or **Control my computer** and select a working area. Keep **Guide only** enabled for annotations. To run a command that clicks a text label, enable **Click buttons by name (offline)** and turn off **Guide only**. Commands use the local parser even when a cloud model is selected. After taking over, submit a new command to continue.

Pass the same two environment variables (`FREEDIVE_MCP_PORT` and `FREEDIVE_MCP_TOKEN`) to the MCP server process. The bridge binds strictly to `127.0.0.1` and requires `Authorization: Bearer <token>` on every request.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `VALEN_API_URL` | `https://api.valen-team.workers.dev` | Valen-Decision base URL (free API, keyed API, or local ONNX / GGUF / vLLM / SGLang server). |
| `VALEN_MODEL` | `valen-2b` | Default Valen-Decision model ID (`valen-0.8b`, `valen-2b`, `valen-4b`, or local model). |
| `VALEN_API_KEY` | *(none)* | Optional Bearer token when using a keyed Valen endpoint. |
| `FREEDIVE_OCR_LANG` | `eng` | Default Tesseract language code (e.g. `eng+chi_sim`). |
| `FREEDIVE_MCP_PORT` | *(disabled)* | Loopback port for the FreeDive desktop bridge (`127.0.0.1`). |
| `FREEDIVE_MCP_TOKEN` | *(disabled)* | Shared Bearer secret for the desktop bridge. |
| `FREEDIVE_BRIDGE_FILE` | *(none)* | Path to the `agent-bridge.json` written by the in-app switch. The MCP server reads the port and token from it on every call. |
