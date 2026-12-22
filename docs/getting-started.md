# Your first session with FreeDive

[简体中文](getting-started.zh-CN.md) · [Download the app](../README.md#download) · [Run from source](../README.md#build)

## 1. Meet the pill

FreeDive opens as a small pill at the bottom of your screen. The first time, this card sits above it. You can close it right away: nothing in it has to be filled in.

<img src="media/card-en.png" width="448" alt="The FreeDive card with a voice download, buttons for AI apps and a field for your own AI model, above the open pill">

| You want to | Do this |
| --- | --- |
| Type a request | Press **Control+Space**, type, press Enter. Pointing at the pill opens it too. |
| Talk | Click the pill and speak. This needs the free [speech pack](#speech), once. |
| Say yes or no | FreeDive shows each step first. Click **Approve** or **Cancel**. |
| Pause | Move the mouse. **Resume** goes on. |
| Stop | Press **Esc**. Press it twice within one second to put the pill away. |
| Bring the pill back | Press **Control+Space**, or click the FreeDive icon in the menu bar (Mac) or next to the clock (Windows and Linux). |
| Move it | Drag it to any place. It stays there next time. |
| Open the card again | Click the parachute. |

On a Mac, the first tasks ask for two [permissions](packaging.md#mac-first-launch). If one is missing, the pill has a button that opens the right settings page.

## 2. Edit a poster offline

**No account, key, speech pack or desktop permissions needed.** Click the parachute, then **Practice canvas**. The [standalone HTML](free-dive.html?raw=true) has the same exercises for a browser.

Open **♫ Moon Beat → Poster**, paste this command and press Enter.

```text
Make the poster butter yellow, move the date to August 24, and put the sticker on the record
```

Check the yellow background, **08.24** and the sticker. **Export** saves an editable `.excalidraw` file. Click **×** to return to the canvas, and close the window to get back to the pill. This exercise uses local rules. [Watch the recording](moon-beat/one-sentence.mp4?raw=true)

## 3. Find a departure time without an API key

1. Download the [sample field guide](field-guide.html?raw=true). Open it in a browser on your primary display.
2. Click the page, so that the browser gets what is typed. Press **Control+Space**, enter `find then type "Sunset Ridge"` and press Enter.
3. Check that the browser is still the window in front. **Approve** the Find shortcut and the text one after the other. Look for “Sunset Ridge” highlighted beside **17:40**.

Choose **Cancel** for a wrong target. Completed actions stay in effect.

**Only one part of the screen.** Click the parachute, then **All settings → Select area**, drag around the part you want and click **Enable desktop**. The selection limits screenshots and pointer targets. Keystrokes still go to the focused window.

<a id="model"></a>

## 4. Let a model see your screen

The built-in commands need no AI. For longer requests in your own words, FreeDive can use a model of your choice.

1. Click the parachute, then **Add**, and paste your API key (the password that an AI service gives you for its models). FreeDive recognizes keys of OpenAI, Anthropic, Gemini, DeepSeek and OpenRouter, and tests the connection.
2. For **Ollama**, **LM Studio** or another compatible service, click the link below the field instead. Ollama and LM Studio run on your own computer, without a key.
3. Keep the field guide visible, click the pill and ask `Circle the start time`. When a step is a click, check the place before you approve it.

**Privacy** — The connection test sends a fixed text. After that your provider gets pictures of your main screen or the area you selected, your commands, partial transcripts and recent actions, and may charge you. The card names the recipient before you connect. A key from the card is stored encrypted on this computer. Where the system offers no safe store, it lasts until you quit. A new connection replaces the saved one.

**Single or Dual** — **Single** is the default: one vision model plans the next step. **Dual** also sends screenshots and speech transcripts to Valen 4B by default. It checks intent, targets, risk and visible results, and a disagreement blocks the click. The extra requests can add latency and cost. Choose between them under **All settings**.

For Jev, set `FREEDIVE_DUAL_DECIDER=jev` and your own `TYPESAFE_API_KEY` in the launch environment. Restart and check that the displayed recipient is `https://api.typesafe.ai`. Installers contain neither an API key nor the internal decision proxy adapter. See [decision providers](performance.md#decision-providers) for custom models. The text planner has its own `FREEDIVE_GOAL_DECIDER` setting.

During a task, say “Revise: keep the title but use the evening slot.” A recognized revision invalidates pending approvals and starts a new plan from the current screen. To use the original planner for the second click check, set `FREEDIVE_DUAL_DECIDER=planner` in `.env` and restart.

<details>
<summary>Optional goal checks for DeepSeek Flash text mode</summary>

When goal checks are enabled, the app can verify favorite, unfavorite and reset actions locally on the practice canvas. For other tasks the verifier evaluates the goal against current OCR text or canvas state while the planner prepares the next step. The planner continues on timeout or insufficient evidence. Checks are off by default. Enabling them uses Valen unless you configure `FREEDIVE_GOAL_DECIDER=jev` and `TYPESAFE_API_KEY`. In the practice window, start a correction with `Revise:` while a task is active or paused.

</details>

## 5. Use it from an AI app

Claude Code, Cursor, ChatGPT & Codex and other AI apps can use FreeDive as their eyes and hands. Click the parachute and choose your app, or give it [one line](mcp.md#one-line). It asks before it looks at your screen, and you approve every click. [MCP guide](mcp.md)

<a id="speech"></a>

## 6. Optional English and Mandarin speech

Click the parachute, then **Download · 134 MB**. That is needed once. Then click the pill, allow the microphone and speak. White bars follow your voice, and your words appear as you say them. The audio stays on this computer. **Option+Space** (Alt+Space on Windows and Linux) starts and stops listening from any app.

With a model connected, scrolling can start while you are still finishing “Scroll down, then circle the start time.”

<a id="demos"></a>

## 7. Repeat the voice demos

[View the timestamped commands and action counts](examples/voice-commands.md). The videos were recorded before the pill, so the bar in them looks different. The first two need English menus. Windows and Linux also need Tesseract, a free program that reads text on the screen, with English data. A Mac does that by itself. **Click buttons by name (offline)** is already on in the pill. Drag the pill to a corner where it covers nothing, and click it to talk. Check each target before approval and let each command finish.

**[Edit a PPTX](media/impress-voice.mp4?raw=true)**　Open a copy of the [original deck](examples/Studio.pptx?raw=true) in LibreOffice Impress. Focus the first slide.

1. Say `Press tab, then press enter, then select all`. With the title selected, say `Type chasing light, then page down`.
2. Use **Slide → Move → Slide Down** to put the hiker after the lake. Check the highlighted item as menu order varies by version.
3. Edit the remaining titles, save and start the slide show from the beginning. Say `Page down` to advance. Compare with the [saved presentation](examples/Chasing-light.pptx?raw=true).

**[Export a JupyterLab report](media/jupyter-voice.mp4?raw=true)**　Download [Study.ipynb](examples/Study.ipynb?raw=true) into an empty directory. Use pandas and Matplotlib. The recording uses `Stocks.csv` from Matplotlib 3.10.1.

1. The download includes the helpers in the first code cell. Expand and review it, then run it if you trust the code. Click the left margin of cell `# 01`.
2. Say `Press up then press enter then select all`, followed by `Type market review, then click run, then press down, then press enter`.
3. Say `Click Run, then click Run Selected Cell` to load the data. In the empty cell, say `Press enter, then type prices, then click run, then press down, then press enter`. Check that the variable is lowercase `prices`.
4. Run the remaining cells one at a time. Look for two charts and **Saved**. Open `Report.html` and compare it with the [recorded export](examples/Report.html?raw=true).

**[Calculate averages in LibreOffice Calc](media/calc-averages.mp4?raw=true)**　Choose DeepSeek in Single mode. Open the [workbook](examples/browser-timings.xlsx?raw=true) and select **B12**. The recording uses three Mandarin requests. In English, try `Calculate the average time for Single in the selected cell`, `Press Right once and finish the task`, then `Calculate the average time for Dual in the selected cell`. Check that **C12** is selected before the last request. Look for `=AVERAGE(B6:B11)` and `=AVERAGE(C6:C11)`. For [these 12 trials](benchmarks/native-browser.json), the averages are **5665.33** and **5650.67** ms.

## Troubleshooting

- **A window won't respond.** macOS requires Accessibility and Screen Recording under Privacy & Security. Use a non-elevated window on Windows. Linux needs an X11 session, libX11 and libXtst. On Wayland, use the practice canvas or [switch to X11](packaging.md#linux-on-wayland).
- **On Linux, FreeDive says that typing would lose what you copied.** It types through the clipboard there and puts copied text back afterwards. A picture, files or part of a document would be lost, so it stops first. Copy some plain text, then try again.
- **A shortcut does nothing.** Another app or input method may own it. Click the parachute, then **All settings → System & permission check** to see the active keys, and [choose your own](packaging.md#shortcuts).
- **The connection fails.** Check network access, key, quota and model permissions. A successful test only verifies a text response.
- **It picks the wrong target.** Select a smaller area and keep nearby labels visible.
- **The speech download fails.** Check GitHub access or [install offline](packaging.md#optional-speech-pack).
