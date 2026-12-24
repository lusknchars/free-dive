# Plug FreeDive into AI agents (MCP)

FreeDive is also an MCP server. MCP ([Model Context Protocol](https://modelcontextprotocol.io/)) is the common way to give an AI app new tools. With FreeDive plugged in, your agent can see your main screen, click, type, scroll and draw on it. You approve every click in the pill, until you [ask for fewer questions](#fewer-questions).

There are three ways. All of them give the same tools.

| | Good for | Needs |
| --- | --- | --- |
| [One line](#one-line) | Any AI app | Node.js 20.3 or newer, internet |
| [From the pill](#from-the-pill) | Computers without Node.js | The FreeDive app |
| [From a source checkout](#from-source) | Working on FreeDive | Node.js 22.12 or newer |

An AI chat in a web browser cannot start programs on your computer. Use its desktop app or its command-line version.

## One line

**[One-click buttons and ready lines for each app](https://lusknchars.github.io/free-dive/connect.html)**. Here are the same lines to copy. FreeDive does not have to be installed yet.

**Claude Code**

```sh
claude mcp add --scope user free-dive -- npx -y --allow-remote=all https://github.com/lusknchars/free-dive/releases/latest/download/free-dive-mcp.tgz
```

**Codex and the ChatGPT desktop app** (they share one settings file)

```sh
codex mcp add free-dive -- npx -y --allow-remote=all https://github.com/lusknchars/free-dive/releases/latest/download/free-dive-mcp.tgz
```

**Gemini CLI**

```sh
gemini mcp add -s user free-dive npx -y --allow-remote=all https://github.com/lusknchars/free-dive/releases/latest/download/free-dive-mcp.tgz
```

**OpenCode**

```sh
opencode mcp add free-dive --global -- npx -y --allow-remote=all https://github.com/lusknchars/free-dive/releases/latest/download/free-dive-mcp.tgz
```

**Any other app** that takes MCP servers

```json
{
  "mcpServers": {
    "free-dive": {
      "command": "npx",
      "args": ["-y", "--allow-remote=all", "https://github.com/lusknchars/free-dive/releases/latest/download/free-dive-mcp.tgz"]
    }
  }
}
```

**Claude Desktop** needs no line. Download [free-dive.mcpb](https://github.com/lusknchars/free-dive/releases/latest/download/free-dive.mcpb) and double-click it.

Restart the AI app if it was open. Then ask: “Use FreeDive to open my Downloads folder.”

- `npx` comes with Node.js. It downloads the MCP server, about 46 KB, from the latest FreeDive release each time the AI app starts it. So the server stays up to date by itself, and it needs internet at that moment.
- `--allow-remote=all` lets npm 12 and newer run a file from a web address. Older versions ignore it.
- The download holds one readable script. It finds and opens FreeDive, or offers to install it.

<a id="from-the-pill"></a>

## From the pill, without Node.js

1. Open FreeDive and click the parachute in the pill.
2. Under **Plug into your AI app**, click your app. The card lists the ones it finds on your computer: Claude Code, Claude Desktop, Cursor, ChatGPT & Codex, VS Code, Gemini CLI and LM Studio.
3. For every other app, click **Other app**. FreeDive copies the setup, and you paste it into the MCP settings of that app.
4. Restart the AI app if it was open.

These settings start FreeDive's own program, so they need neither Node.js nor internet.

## What you will see

<img src="media/ask-en.png" width="448" alt="The pill asks: Claude Code wants to use FreeDive. It can see your main screen and suggest steps. You approve every click. Not now, or Allow.">

1. **FreeDive opens and asks once.** Nothing is shared before you click **Allow**. After **Not now** the app stays out until it starts again, or until you ask it to use FreeDive after all.
2. **The pill shows who is looking.** When the agent takes a picture of your main screen, its name appears in the pill. The picture goes to that app and its AI service, so close private windows first.
3. **You approve each step.** Clicks, keys, typing and dragging wait for **Approve**. Scrolling, moving the pointer and drawing do not. If you want [fewer questions](#fewer-questions), there are two switches, both off at first.
4. **You can take over.** Move the mouse to pause, press **Esc** to stop, or press it twice to put FreeDive away. The next time an agent needs FreeDive, it asks you again.

If FreeDive is not on the computer yet, the agent offers to install it, about 150 MB, and waits for your yes.

**To cut every app off**, click the parachute, then **All settings → AI apps & agents (MCP)**, and turn off **Let AI apps use FreeDive**.

## Tools

| Tool | What it does |
| --- | --- |
| `freedive_status` | Says whether FreeDive is ready and how the last step went. `wait: true` answers when the step has ended, or after 45 seconds. |
| `freedive_start` | Opens FreeDive and asks the user for permission. The other tools do this by themselves the first time. With `install: true` it installs FreeDive, only after the user said yes. |
| `freedive_observe` | Takes a picture of the main screen. `include_ocr: true` adds the text it finds, on Windows and Linux with [Tesseract](packaging.md#desktop-features). `image_path` or `image_url` reads a picture instead of the screen. |
| `freedive_act` | Does a step: `click`, `doubleClick`, `rightClick`, `move`, `drag`, `scroll`, `type`, `key` or `wait` in `actions`, or plain words in `command`, such as “scroll down” or “new tab”. Without `live: true` it only shows a preview. `observe: true` also returns a new picture. `review` on an action names a risk in a few words, for a step that sends, buys, deletes or shares something. The pill shows it, and that step always waits for a yes of its own. |
| `freedive_annotate` | Draws on the screen without clicking: `mark`, `arrow`, `draw` and `clear`. |
| `freedive_stop` | Stops the current step, takes back open questions and clears the drawings. `clear: false` keeps them. |
| `freedive_locate` | Finds one button, icon or field from a description. Only for models that cannot see pictures: the picture goes to the Valen-Decision service, free and without a key. |
| `freedive_decide` | Answers 1 to 8 typed questions (`predicate`, `choice`, `score`, `bbox`) about the screen or a text, with the same service. With `text` alone no screen is sent, unless you add `include_screen: true`. |

Positions run from 0 to 1000 across the picture: `x` from left to right, `y` from top to bottom.

`freedive_act` answers when the step has ended, or after 45 seconds, and says how it went in `outcome`: `done`, `refused`, `stopped`, `taken_over`, `failed` or `replaced`. `waiting` and `running` mean it goes on, so ask `freedive_status` with `wait: true`.

<a id="fewer-questions"></a>

### Fewer questions

The user can turn on one of two switches in the pill. No agent can do that. While one of them is on, `freedive_status` and `freedive_observe` tell the agent how to work with it.

- **[Ask only before risky steps](getting-started.md#alone)** comes with the version after 0.7.0. The first step of an AI app waits for a yes. After that, it clicks and types by itself, and only risky steps ask: sending, deleting, paying, confirming, passwords, dragging, keys such as Enter, and a window that the user has gone to. Nobody looks at the other steps before they happen, so FreeDive asks the agent to send one small step at a time and to look at the screen after each.
- **[Approve a whole list at once](getting-started.md#lists)** lets one yes cover several steps. FreeDive then asks the agent to send steps that belong together in one call.

### Hands-free

If the user has turned on [Hands-free](getting-started.md#hands-free), which comes with the version after 0.7.0, they can answer by voice. A question about an AI app then needs “yes” and a word that only the pill shows. The pictures that FreeDive gives to an agent never contain this word, and no agent can turn hands-free on.

## How it works

- The FreeDive app opens a bridge on `127.0.0.1`, which only programs on your computer can reach. It uses a random port and a 64-character token, and keeps both in `agent-bridge.json` in its user data folder, readable only by you.
- The settings of an AI app never hold the token. So a setup you share or commit carries no secret, and turning the switch off deletes the file, which cuts off every app at once.
- The buttons in the pill edit only the `free-dive` entry and keep every other server. The first time FreeDive changes a settings file, it keeps a copy next to it ending in `.free-dive.bak`. For Codex it writes one marked block and never touches a `free-dive` table it did not write. If it cannot read a file safely, it changes nothing and shows the setup to paste yourself.
- Settings made in the pill run FreeDive's own program as Node (`ELECTRON_RUN_AS_NODE=1`).
- The server speaks MCP over stdio, versions 2024-11-05 to 2026-07-28.

<a id="from-source"></a>

## From a source checkout

`desktop/mcp.mjs` has no dependencies. You can start it from a checkout with Node.js 22.12 or newer:

```sh
claude mcp add free-dive -- node /path/to/free-dive/desktop/mcp.mjs
```

For other apps use `"command": "node"` and `"args": ["/path/to/free-dive/desktop/mcp.mjs"]`.

**Started this way, the server works without the FreeDive app, and nobody asks you first.** It takes pictures of the entire display by itself, and `freedive_act` and `freedive_annotate` only give a preview. On Linux it uses X11 with ImageMagick's `import` or `scrot`. For text on the screen, install Tesseract and the language data you need.

**What goes out.** `freedive_observe` returns the picture to the connected AI app. `freedive_locate` and `freedive_decide` send it with the question to the configured Valen address, which is a hosted service by default. For private material, set `VALEN_API_URL` to a server of your own.

### A bridge with your own port and token

To connect that server to an app you start yourself, give both the same two variables:

```sh
export FREEDIVE_MCP_PORT=8766
export FREEDIVE_MCP_TOKEN="$(openssl rand -hex 32)"
npm start
```

The bridge then opens as soon as FreeDive starts, and the switch in the settings is locked. It only listens on `127.0.0.1`, and every request needs `Authorization: Bearer <token>`. Approval, pointer takeover and **Esc** work as usual. A `command` is always read by the built-in rules, also when a cloud model is connected.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `FREEDIVE_APP` | *(found by itself)* | Full path of the FreeDive program when it is installed somewhere unusual. |
| `FREEDIVE_BRIDGE_FILE` | *(user data folder)* | Path of the `agent-bridge.json` that FreeDive writes. The server reads the port and token from it on every call. |
| `FREEDIVE_MCP_PORT` | *(off)* | Port for a bridge you manage yourself. |
| `FREEDIVE_MCP_TOKEN` | *(off)* | Token for a bridge you manage yourself. |
| `FREEDIVE_OCR_LANG` | `eng` | Language to read, by its Tesseract name, for example `eng+chi_sim`. |
| `VALEN_API_URL` | `https://api.valen-team.workers.dev` | Address of the Valen-Decision service, or of your own server. |
| `VALEN_MODEL` | `valen-2b` | Valen-Decision model, for example `valen-0.8b` or `valen-4b`. |
| `VALEN_API_KEY` | *(none)* | Key for a Valen address that needs one. |
