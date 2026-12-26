# Your first session with FreeDive

[Download the app](../README.md#download) · [Run from source](../README.md#build)

## 1. Meet the pill

FreeDive opens as a small pill at the bottom of your screen. The first time, this card sits above it. You can close it right away: nothing in it has to be filled in.

<img src="media/card-en.png" width="448" alt="The FreeDive card above the open pill. From top to bottom: a switch for hands-free, a switch to ask only before risky steps, the voice download, buttons for AI apps and a button to add your own AI model">

| You want to | Do this |
| --- | --- |
| Type a request | Press **Control+Space**, type, press Enter. Pointing at the pill opens it too. |
| Talk | Click the pill and speak. This needs the free [speech pack](#speech), once. |
| Touch nothing at all | Turn on [hands-free](#hands-free) and just say its name. |
| Say yes or no | FreeDive shows each step first. Click **Approve** or **Cancel**. |
| Get fewer questions | Let it ask [only before risky steps](#alone), or say one yes for [a whole list](#lists). |
| Pause | Move the mouse. **Resume** goes on. |
| Stop | Press **Esc**. Press it twice within one second to put the pill away. |
| Bring the pill back | Press **Control+Space**, or click the FreeDive icon in the menu bar (Mac) or next to the clock (Windows and Linux). |
| Move it | Drag it to any place. It stays there next time. |
| Open the card again | Click the logo. |

On a Mac, the first tasks ask for two [permissions](packaging.md#mac-first-launch). If one is missing, the pill has a button that opens the right settings page.

<a id="hands-free"></a>

### Hands-free: nothing to touch

Your voice starts a command, answers the questions of FreeDive and stops it. Turn this on once: click the logo, then switch on **Hands-free**. If the [speech pack](#speech) is missing, FreeDive gets it first (134 MB).

| You say | FreeDive does |
| --- | --- |
| “FreeDive, scroll down.” | It scrolls right away. |
| “New tab.” | For eight seconds after a command, the next one needs no name. |
| “FreeDive, click on Save.” | It finds the button by its name and clicks it. |
| “FreeDive, type npm run build, then press enter.” | It does one step after the other. |
| “Stop.” | It stops at once. This never needs the name. |
| “FreeDive, continue.” | It goes on after you have moved the mouse. |
| “Yes.” or “No.” | It takes this as your answer. The pill always shows what to say. |

<img src="media/free-en.png" width="448" alt="The pill asks: Claude, Click “Send”. This can send something. Say “yes maple” or “no”. The buttons are Cancel and Approve.">

- **What you say is your yes.** Your own command runs without a second question. FreeDive still asks before it clicks a button that sends, deletes, buys or confirms something, before passwords and dangerous lines in a terminal, and when it cannot tell what a button does. It also asks about every step that an AI app or an AI model suggests, unless you turn on [Ask only before risky steps](#alone).
- **Some answers need a word that only you can see.** For risky steps, and for every question about an AI app, the pill shows a word. Say both, for example “yes maple”. A video, a phone call or somebody in the next room does not know that word. “No” and “stop” always work alone.
- **It listens only for its name.** The microphone stays open while the pill is on the screen. Your computer does the listening, without the internet. Whatever is not meant for FreeDive is dropped at once: it is not shown, saved or sent. On a Mac, the orange dot at the top of the screen shows that the microphone is open.
- **You can close its ears.** Click the microphone button in the pill, or put the pill away. On a locked screen it does not listen either.

**What to know before you turn it on**

- Your hands are needed once: for this switch and, on a Mac, for the [permissions](packaging.md#mac-first-launch). After a restart of the computer, open FreeDive again, or add it to the apps that start with your computer.
- Anyone who can talk to your computer can give it harmless commands, such as scrolling.
- Say the name at the start of a sentence. In the middle of one it does not count.
- A short pause inside a command is fine, as in “press control … S”. A text to type ends at the first pause of about half a second, so say it in one go.
- “Press enter” is your own decision, too. In a chat it sends the message.
- Without an [AI model](#model), FreeDive knows short commands: scroll, click something by its name, type, press a key, copy, save, undo, find, new tab. It cannot open an app by its name yet.
- To click a button by its name, FreeDive has to read the screen. A Mac and Windows do that by themselves. Linux needs [Tesseract](packaging.md#tesseract), as it does without hands-free.
- On a Mac with Apple silicon it acts about half a second after your last word, and it uses about 5 % of one processor core while it waits. We measured this with computer voices, not with people yet.

<a id="alone"></a>

### Ask only before risky steps

FreeDive asks before every click and before it types. With this switch, it does the usual steps by itself and asks only before the risky ones. That holds for your own commands, for your [AI model](#model) and for [AI apps](mcp.md). It is off until you turn it on: click the logo, then switch on **Ask only before risky steps**. An orange dot on the pill shows that it is on.

| FreeDive does this by itself | It still asks before this |
| --- | --- |
| Clicking on menus, tabs, fields and buttons such as “Settings” or “Save” | Clicking on something that sends, shares, deletes, buys or confirms |
| Typing into a field | Typing passwords and codes, and typing over a whole text |
| Keys such as Tab, the arrows, Ctrl+C and Ctrl+S | Enter, Space, Delete and other keys that can send or delete something |
| Scrolling and moving the pointer | Dragging |
| | Anything it does not recognize, such as a button with only a picture |

- **An AI app asks once before its first step.** After your yes, it goes on by itself. It asks again when you have gone to another window, and after you say no, stop it, take over with the mouse or give FreeDive a command of your own.
- **FreeDive looks before it clicks or types.** It reads the words at that place, on your computer, and decides by them.
- **You stay in charge.** “Stop” or **Esc** ends it at once. Moving the mouse pauses it.
- **With [hands-free](#hands-free), nothing is left to touch.** Your voice starts the work, and it answers the few questions that are left.

**What to know before you turn it on**

- **It can click the wrong thing.** An AI can misread a picture, and nobody looks at the usual steps before they happen. Use it for work that you can undo.
- FreeDive goes by the words on the screen. It knows the risky ones in 36 languages, but a button with a misleading name can still fool it.
- On a page with a password field, it asks before it types into the other fields, too. It cannot tell for sure where the cursor is.
- It has to read the screen, just as [one yes for a whole list](#lists) does. If your language is missing, or Tesseract on Linux or on a Mac with an Intel chip, FreeDive asks before each step as usual, and the switch says so.
- Only you can turn it on, with a click in FreeDive. No AI app and no voice can.

<a id="lists"></a>

### One yes for a whole list of steps

FreeDive asks before every click and before it types. For longer jobs, one yes can cover a whole list. This is off until you turn it on: click the logo, then **All settings → Speech and action options**, switch on **Approve a whole list at once** and click **Apply**.

<img src="media/list-en.png" width="448" alt="The pill shows five numbered steps from Claude Code and asks: Do these 5 steps? The last one, Click Send, is marked: asks again. The buttons are Cancel and Approve all.">

Read the list, then click **Approve all** or **Cancel**. Such a list comes from an AI app that sends several steps together, or from your own words, for example “click File then click Rename”.

- **Some steps still ask every time:** sending, sharing, deleting, paying, passwords and codes, and buttons that confirm something. Dragging asks too, and so do keys that can do the same, such as Enter, Space and Delete. The list marks these steps with “asks again”.
- **FreeDive looks before each click that your yes covers.** It reads the words at that place, on your computer. It asks you after all if the place has changed, if another window is in front, or if it cannot tell what is there, such as a button with only a picture.
- **You stay in charge.** Move the mouse to pause, or press **Esc** to stop. The steps that are left then need a new yes.

**What to know before you turn it on**

- FreeDive goes by the words on the screen. It knows the risky ones in 36 languages, but a button with a misleading name can still fool it. Use this for work that you can undo.
- It has to read the screen. Windows and a Mac with Apple silicon do that by themselves. Linux and a Mac with an Intel chip need [Tesseract](packaging.md#tesseract), a free program. On Debian and Ubuntu it normally comes with FreeDive, on an Intel Mac you install it once. Without it, FreeDive asks before each step as usual, and the switch says so.
- If your computer is set to a language with letters of its own, such as Chinese, Russian or Arabic, name that language in the [settings file](packaging.md#settings-file) with `FREEDIVE_OCR_LANG`, for example `FREEDIVE_OCR_LANG=eng+rus`. Until then, FreeDive asks before each step.
- Your own AI model looks at the screen again after a step or two, so it still asks more often. For that, there is [Ask only before risky steps](#alone). While that one is on, this option is hidden, because it is not needed.

## 2. Edit a poster in your browser

**No account, key, speech pack or desktop permissions needed.** Open the [practice page](https://lusknchars.github.io/free-dive/free-dive.html) in your browser. There is nothing to install. You can also [download it as one file](free-dive.html?raw=true).

Open **♫ Moon Beat → Poster**, paste this command and press Enter.

```text
Make the poster butter yellow, move the date to August 24, and put the sticker on the record
```

Check the yellow background, **08.24** and the sticker. **Export** saves an editable `.excalidraw` file. Click **×** to return to the canvas. This exercise uses local rules. [Three more things to try](moon-beat/README.md)

## 3. Find a departure time without an API key

1. Download the [sample field guide](field-guide.html?raw=true). Open it in a browser on your primary display.
2. Click the page, so that the browser gets what is typed. Press **Control+Space**, enter `find then type "Sunset Ridge"` and press Enter.
3. Check that the browser is still the window in front. **Approve** the Find shortcut and the text one after the other. Look for “Sunset Ridge” highlighted beside **17:40**.

Choose **Cancel** for a wrong target. Completed actions stay in effect.

**Only one part of the screen.** Click the logo, then **All settings → Select area**, drag around the part you want and click **Apply**. The selection limits screenshots and pointer targets. Keystrokes still go to the focused window.

<a id="model"></a>

## 4. Let a model see your screen

The built-in commands need no AI. For longer requests in your own words, FreeDive can use a model of your choice, or a [free AI on your own computer](#own-ai).

1. Click the logo, then **Add**, and paste your API key (the password that an AI service gives you for its models). FreeDive recognizes keys of OpenAI, Anthropic, Gemini, DeepSeek and OpenRouter, and tests the connection.
2. For **Ollama**, **LM Studio** or another compatible service, click the link below the field instead. Ollama and LM Studio run on your own computer, without a key.
3. Keep the field guide visible, click the pill and ask `Circle the start time`. When a step is a click, check the place before you approve it.

**Privacy** — The connection test sends a fixed text. After that your provider gets pictures of your main screen or the area you selected, your commands, partial transcripts and recent actions, and may charge you. The card names the recipient before you connect. A key from the card is stored encrypted on this computer. Where the system offers no safe store, it lasts until you quit. A new connection replaces the saved one.

**Single or Dual** — **Single** is the default: one vision model plans the next step. **Dual** also sends screenshots and speech transcripts to Valen 4B by default. It checks intent, targets, risk and visible results, and a disagreement blocks the click. The extra requests can add latency and cost. Choose between them under **All settings**.

For Jev, set `FREEDIVE_DUAL_DECIDER=jev` and your own `TYPESAFE_API_KEY` in the launch environment. Restart and check that the displayed recipient is `https://api.typesafe.ai`. Installers contain neither an API key nor the internal decision proxy adapter. See [decision providers](performance.md#decision-providers) for custom models. The text planner has its own `FREEDIVE_GOAL_DECIDER` setting.

During a task, say “Revise: keep the title but use the evening slot.” A recognized revision invalidates pending approvals and starts a new plan from the current screen. To use the original planner for the second click check, set `FREEDIVE_DUAL_DECIDER=planner` in `.env` and restart.

<details>
<summary>Optional goal checks for DeepSeek Flash text mode</summary>

When goal checks are enabled, the verifier evaluates the goal against current OCR text while the planner prepares the next step. The planner continues on timeout or insufficient evidence. Checks are off by default. Enabling them uses Valen unless you configure `FREEDIVE_GOAL_DECIDER=jev` and `TYPESAFE_API_KEY`.

</details>

<a id="own-ai"></a>

### A free AI on your own computer

*This comes with the version after 0.7.0. If you want it now, [run FreeDive from source](../README.md#build).*

FreeDive can download a small AI model that runs on your computer. It costs nothing and needs no account and no key. Click the logo, then **Download · 3.7 GB** next to **Free AI on this computer**. It starts by itself when it is ready. If you stop the download, it goes on from there later.

Then ask in your own words, for example “Make this page dark, my eyes hurt” or “Look up the article about coffee and open it”. You approve every click and everything it types, as always. A question such as “Where can I change the language?” gets a ring around the place and a short answer, without a click.

- **Everything stays on this computer.** The AI works without the internet. Only the download needs it: the program comes from GitHub, and the model from Hugging Face, a website for AI models.
- **What it needs:** a Mac with an Apple chip and macOS 13.3 or newer, or a PC with Windows or Linux (Ubuntu 22.04 or newer). The computer should have 12 GB of memory, better 16. While the AI works, it uses about 4.5 GB of it on a Mac, and it used 6 GB on the Windows computer we tried. After five minutes without a request it gives nearly all of that back.
- **A PC with an ARM processor** also needs a graphics chip that the AI can use, and with Linux it needs Ubuntu 24.04 or newer. FreeDive checks that before the big download.
- **How long it takes:** on a Mac with an M4 Pro chip, 5 to 7 seconds for each look at the screen. Most requests need two to five looks. Without a strong graphics chip, or if the AI cannot use it, one look takes a minute or longer. On computers with four processor cores it was mostly one to two minutes. After five minutes FreeDive gives up.
- **It makes mistakes.** We tried it with English requests: 18 of 22 came out right on web pages, and 15 of 18 in a simple text editor. Sometimes it says that it is done when it is not. So check the result, and use it for things that you can undo.
- **Look at the ring before you approve.** It shows where FreeDive wants to click. It can be a little off, and once it was on another window. Click **Cancel** then.
- **In a text that is already there,** it adds lines, corrects words and takes lines out, and leaves the rest as it is. Taking out a whole line was its weak spot in our tries, so look at the result before you go on. On Windows and Linux, it needs [Tesseract](packaging.md#tesseract) to correct words or take lines out. Without Tesseract, a new line can also land in the wrong place.
- **A longer text comes line by line.** FreeDive asks for each line and for each Enter in between, because in many apps Enter sends a message.
- **An open menu can close when you click Approve** (Windows and Linux). FreeDive then looks at the screen again. On Linux the first click only closes the menu, so click **Approve** once more.
- **Keep the screen still.** FreeDive looks again whenever something on the screen changes. A video that plays next to your work stops it. While it looks, you can move the mouse. If you click or type yourself, it pauses until you click **Resume**.
- **To remove it,** click the logo, then **Remove it**.

The model is [Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) (Apache 2.0 license). The program that runs it is [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT license).

## 5. Use it from an AI app

Claude Code, Cursor, ChatGPT & Codex and other AI apps can use FreeDive as their eyes and hands. Click the logo and choose your app, or give it [one line](mcp.md#one-line). It asks before it looks at your screen, and you approve every click, unless you turn on [one yes for a whole list](#lists) or [Ask only before risky steps](#alone). [MCP guide](mcp.md)

<a id="speech"></a>

## 6. Optional English and Mandarin speech

Click the logo, then **Download · 134 MB**. That is needed once. Then click the pill, allow the microphone and speak. A wave of small squares follows your voice, and your words appear as you say them. The audio stays on this computer. **Option+Space** (Alt+Space on Windows and Linux) starts and stops listening from any app.

With a model connected, scrolling can start while you are still finishing “Scroll down, then circle the start time.”

<a id="demos"></a>

## 7. Repeat the voice demos

[View the commands and action counts of the first two](examples/voice-commands.md). They need English menus. Linux also needs Tesseract, a free program that reads text on the screen, with English data. Macs and Windows do that by themselves. **Click buttons by name (offline)** is already on in the pill. Drag the pill to a corner where it covers nothing, and click it to talk. Check each target before approval and let each command finish.

**Edit a PPTX**　Open a copy of the [original deck](examples/Studio.pptx?raw=true) in LibreOffice Impress. Focus the first slide.

1. Say `Press tab, then press enter, then select all`. With the title selected, say `Type chasing light, then page down`.
2. Use **Slide → Move → Slide Down** to put the hiker after the lake. Check the highlighted item as menu order varies by version.
3. Edit the remaining titles, save and start the slide show from the beginning. Say `Page down` to advance. Compare with the [saved presentation](examples/Chasing-light.pptx?raw=true).

**Export a JupyterLab report**　Download [Study.ipynb](examples/Study.ipynb?raw=true) into an empty directory. Use pandas and Matplotlib. Our run used `Stocks.csv` from Matplotlib 3.10.1.

1. The download includes the helpers in the first code cell. Expand and review it, then run it if you trust the code. Click the left margin of cell `# 01`.
2. Say `Press up then press enter then select all`, followed by `Type market review, then click run, then press down, then press enter`.
3. Say `Click Run, then click Run Selected Cell` to load the data. In the empty cell, say `Press enter, then type prices, then click run, then press down, then press enter`. Check that the variable is lowercase `prices`.
4. Run the remaining cells one at a time. Look for two charts and **Saved**. Open `Report.html` and compare it with [our export](examples/Report.html?raw=true).

**Calculate averages in LibreOffice Calc**　Choose DeepSeek in Single mode. Open the [workbook](examples/browser-timings.xlsx?raw=true) and select **B12**. Our run used three Mandarin requests. In English, try `Calculate the average time for Single in the selected cell`, `Press Right once and finish the task`, then `Calculate the average time for Dual in the selected cell`. Check that **C12** is selected before the last request. Look for `=AVERAGE(B6:B11)` and `=AVERAGE(C6:C11)`. For [these 12 trials](benchmarks/native-browser.json), the averages are **5665.33** and **5650.67** ms.

## Troubleshooting

- **A window won't respond.** macOS requires Accessibility and Screen Recording under Privacy & Security. Use a non-elevated window on Windows. Linux needs an X11 session, libX11 and libXtst. On Wayland, [switch to X11](packaging.md#linux-on-wayland).
- **On Linux, FreeDive says that typing would lose what you copied.** It types through the clipboard there and puts copied text back afterwards. A picture, files or part of a document would be lost, so it stops first. Copy some plain text, then try again.
- **A shortcut does nothing.** Another app or input method may own it. Click the logo, then **All settings → System & permission check** to see the active keys, and [choose your own](packaging.md#shortcuts).
- **The connection fails.** Check network access, key, quota and model permissions. A successful test only verifies a text response.
- **It picks the wrong target.** Select a smaller area and keep nearby labels visible.
- **The speech download fails.** Check GitHub access or [install offline](packaging.md#optional-speech-pack).
