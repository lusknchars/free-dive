# Changelog

FreeDive is a fork of [Open Skydive](https://github.com/Valen-Team/open-skydive) 0.4.0 (commit `cc2df15`). This file lists what FreeDive changes. For earlier history, see the Open Skydive repository.

## 0.8.0 · a new look, total hands-free, and fewer questions

**Updating?** Install the new version over the old one. Your settings stay, but the app is in English only for now. On a Mac, quit FreeDive first. macOS may ask for its permissions again. [Steps for each system](https://github.com/lusknchars/free-dive/blob/main/docs/packaging.md#update)

### A new look

- **One calm look everywhere.** The pill, its cards, every window and the project page are now very round, dark grey cards with smooth letters (Inter). Every button and shortcut from before is still there, except the one for Chinese at the top of the window.
- **A wave of small squares shows what FreeDive does.** It follows your voice, runs from side to side while FreeDive thinks, moves one way while it works, turns orange when FreeDive needs your yes, stands still when you pause it and runs once in teal when it is done. Words and icons always say the same. At rest there is no wave, and nothing is drawn.
- **A new logo:** a mouse pointer that dives into the wave. It takes the place of the parachute in the app icon, the menu bar, the pill and the guides.
- **The menu bar icon opens a small card** with the same entries. The menu of the system is still there with a right-click, and on Linux.
- **The practice canvas has left the app.** The large window with a poster to try things on is now only on the [practice page](https://lusknchars.github.io/free-dive/free-dive.html), which runs in any browser. The app itself is the pill with its card, and one small window for the setup. A line `FREEDIVE_START=window` in your settings file does nothing any more.
- **English on every computer.** The app no longer offers Chinese for now, also not on a computer set to Chinese. Commands in Mandarin work as before.
- **The old videos and pictures are gone** from the project page and the guides, because they showed the old look.
- **Less motion when you want it.** With reduced motion switched on in your system, the wave stands still. High contrast and the keyboard work in every new part.

### Hands-free

- **Nothing to touch any more.** Click the logo once and switch on **Hands-free**. From then on, say “FreeDive” and what to do, such as “FreeDive, scroll down” or “FreeDive, click on Save”. For eight seconds after a command, the next one needs no name. A short pause inside a command is fine, as in “press control … S”. This is off until you turn it on. [How it works](https://github.com/lusknchars/free-dive/blob/main/docs/getting-started.md#hands-free)
- **Yes, no and stop work by voice.** The pill shows what to say. “Stop” works at once and never needs the name.
- **What you say yourself is your yes.** FreeDive still asks before it clicks a button that sends, deletes, buys or confirms something, before passwords and dangerous lines in a terminal, and when it cannot tell what a button does. Every step from an AI app or an AI model asks as before, unless you turn on **Ask only before risky steps**.
- **A word that only you can see.** Risky steps, and every question about an AI app, need “yes” and a word that the pill shows, such as “yes maple”. So a video, a phone call or an AI app cannot say yes for you. The word is not in the pictures that FreeDive gives to an AI app.
- **It listens on your computer, and only for its name.** Everything else is dropped at once: it is not shown, saved or sent. The microphone button closes it, and a hidden pill or a locked screen does not listen.
- **Quick, and light on the computer.** On a Mac with Apple silicon, FreeDive acts 0.45 to 0.66 seconds after the last word, and it uses about 5 % of one processor core while it waits. We measured this with computer voices.
- **More ways to say it**, also without hands-free: “click on the Save button”, “open the File menu”, “hit the return key”, “undo that”.

### Ask only before risky steps

- **FreeDive can now work without asking, except before risky steps.** Click the logo and switch on **Ask only before risky steps**. It then clicks and types by itself, for your own commands, for your AI model and for AI apps. This is off until you turn it on. [How it works](https://github.com/lusknchars/free-dive/blob/main/docs/getting-started.md#alone)
- **These steps still ask every time:** sending, sharing, deleting, paying, passwords and codes, buttons that confirm something, dragging, and keys such as Enter that can do the same. FreeDive also asks when it cannot tell what is there, such as a button with only a picture.
- **You see that it is on, and you can end it at once.** An orange dot on the pill shows it all the time. “Stop” or **Esc** ends a task, and moving the mouse pauses it.
- **An AI app asks once before its first step.** It asks again after you say no, stop it or take over, and when you have gone to another window. No AI app and no voice can turn the switch on.
- **It can click the wrong thing.** Nobody looks at the usual steps before they happen, so use it for work that you can undo.
- **A question now always waits for you.** Before, with some choices under **All settings** and an AI model that sees pictures, a plain click ran 2.5 seconds after the question unless you stopped it. That is gone, and so is the old option **Click without asking me (risky)**. The new switch takes its place.
- **A better look before each step.** This helps one yes for a whole list, too. A small cross or picture at the end of a name now counts as a button of its own, so it asks. And there are fewer needless questions: about a quarter fewer in our test with button names in 41 languages. On a Mac, FreeDive now also knows the names next to empty boxes to tick, and looks a second time, twice as close, before it says that it cannot tell what is there.
- **One yes for a whole list has moved.** You find **Approve a whole list at once** under **All settings → Speech and action options**. The small card shows it only while it is on.

### A free AI on your own computer

- **Longer requests in your own words.** For these, FreeDive can download a small AI model (3.7 GB). It costs nothing, needs no account and no key, and works without the internet. Pictures of your screen stay on your computer. You still approve every click and everything it types. In a text that is already there, it adds lines and corrects words, and leaves the rest alone. Before words go away, the question shows which ones, and afterwards FreeDive reads the text again. New words that landed in a wrong place are taken back. Ask “Where can I change the language?”, and it circles the place instead. It makes mistakes, and it is slow without a strong graphics chip. [What it needs](https://github.com/lusknchars/free-dive/blob/main/docs/getting-started.md#own-ai)

### Reading the screen

- **Nothing to install on Windows any more.** To find “Save”, FreeDive now uses the text recognition that is part of Windows 10 and 11. Before, it needed the extra program Tesseract. It reads the languages that you have added to Windows. For English and Chinese at the same time, it still uses Tesseract.
- **It is quicker there, too.** One look at the screen takes a third of the time that Tesseract needs, and the last look right before a click a tenth.
- **A Mac finds the names of buttons that it overlooked before.** Apple's text recognition misses many short names that stand alone on a wide screen. FreeDive now shows it the screen in parts, and if a name is still missing, it looks again, twice as close. In our test on a full HD screen, the first look finds 422 of 432 names, before it was 351. [How we measured](https://github.com/lusknchars/free-dive/blob/main/docs/performance.md#reading-the-screen)
- **Numbers keep their decimal point.** Text recognition now and then takes a sign for another one, such as 12:50 for 12.50, and is sure of it all the same. FreeDive now compares each number with the others in its column. In 144 test invoices on a Mac, 6,326 of 6,374 amounts were right. AI models that cannot see pictures also learn to check a number that looks wrong before they copy it. Windows and Linux read small amounts less well (about 86 and 77 of 100 in the same test), so check those before you use them.
- **Short rows of a list no longer get lost on a Mac.** In our test with lists in small letters, the reader missed 21 of 268 rows. AI models and agents that work with the words on the screen now get a closer look. It misses one, and takes 0.4 seconds.
- **Rows in a code editor or a terminal stay whole on a Mac.** There, a space is as wide as a letter, and FreeDive took many of these spaces for the gap between two columns.

### Fixes

- **No word out of nothing.** After a click on the microphone, speech recognition could hear a letter in plain silence, and FreeDive took it for the start of your command. Now it rests until there is a sound.
- **On a Mac, a click right after your yes now also works on red buttons and in texts.** A click on the pill gives it the keyboard. macOS then used the next click on a red button such as “Replace”, or into a text, only to bring that app to the front. FreeDive said that the step was done, but nothing had happened. Now FreeDive brings the app to the front first, and it clicks only when macOS says that the pill is out of the way.
- **On a Mac, a click right after a keyboard shortcut is a plain click.** On macOS 26, the first click after a shortcut such as Command+S counted as a click with the Command key held down, so it did not put the cursor into a text. Now every click says for itself which keys are down.
- **Menus that are still opening.** For “click File then click Save As”, FreeDive looks for “Save As” while the menu is still moving. The name was then no longer where FreeDive had found it, and the whole task ended with “Target moved”. Now FreeDive looks for it again, up to two more times. If you had said yes to the first place, it asks again.
- **Hands-free keeps hearing well.** After 30 seconds of listening, a part of the sound could get lost, most of all on a busy computer. FreeDive then missed words or heard them wrong. Now nearly all of it arrives.
- **A short pause in a command.** Speech recognition can cut “press enter, then type … hello” into two sentences, and then FreeDive did not type the text. Now it joins them, also when the first part already stands in the pill as a question. It can also write a comma for a pause, as in “press control, S”. That works now too, and so do steps without “then”: “click File, click Save As, type rooftop, press Enter”. And “type” also works when it is heard as “typed” or “tight”.
- **The end of a command arrives.** Hands-free no longer loses the last letter of a shortcut, such as the S in “press control S”. A softly spoken “then” after a pause goes on with the same command.
- **Days and months get their capital letter** in a text that you speak. Before, “June twentieth” could come out as “june twentieth”.
- **A clean first start on a Mac.** Right after the installation, a cut-off piece of the large window could show for a moment in the place of the card. Now nothing shows until the card is ready.
- **FreeDive says why it stopped.** If it can no longer tell when you use the mouse yourself, it stops, and the pill comes back with the reason. Before, the practice canvas opened. And when a start from the page for the setup fails, you now always see its message.
- **On a Mac, the pill also shows above apps in full screen.** At a quick start, macOS kept the pill behind them. Now it is in front, and your app stays in full screen when you open FreeDive once more, for example with Spotlight. The Dock can still show FreeDive's symbol among the apps that you used last, as it does with every app.
- **On a Mac, your app has the keyboard again after the start.** When FreeDive had started, or when you closed its page for the setup, the Finder often got the keyboard. Now the app that you used before gets it back, so “type hello” goes there at once.
- **A blinking text cursor is no change of the screen.** When the cursor blinked right where the next click goes, FreeDive often asked the AI for a new plan, or stopped with “The screen keeps changing”.
- **A click on Approve leaves the plan alone.** While you click on Approve, the pill has the keyboard, and your app shows its text cursor and its selected words differently. FreeDive could take that for a change of the screen. Then it asked the AI for a new plan, or stopped with “The screen keeps changing” or “Another window came to the front”. Now it first gives your app the keyboard back, and compares after that.
- **FreeDive no longer closes by itself on Windows.** After a click on Approve, FreeDive gives the keyboard back to your app. In our tests it sometimes vanished at that moment, without a word. Now it hands the keyboard over in another way.
- **Your yes counts for the page that you saw.** Some AIs move the pointer first and ask for the click after that. If the page changed while that question was open, the click could go out on the new page. Now FreeDive compares the whole page once more, and makes a new plan if it is another one.
- **A slow computer is no hand on the mouse.** When a computer was busy, FreeDive could take its own mouse move for yours and pause the task.
- **Clearer questions.** For a click by name, the pill now names the button it wants to click. Before, it showed only the position.
- **No question left behind.** When an AI app took a step back at once, the pill could still show its question. Now it goes away.
- **Menu names on Linux and Intel Macs.** In many menu bars the names stand close together, and FreeDive took them for one long name. Now “click File” finds its menu. Where large letters stand very close together, it can still miss.
- **Small letters and colored buttons on Linux and Intel Macs.** Tesseract now gets the screen as sharp as it is, with dark letters on white. Before, it got a smaller picture, and on a full HD screen most small names were lost in it. In our test with made-up windows of 1920 × 1080 pixels, FreeDive now finds 268 of 276 names. Version 0.7.0 found 100. When FreeDive misses a name, it looks again, twice as close.
- **White names on colored buttons, and menu names with dots.** On Linux and Intel Macs, “click Send” now also finds a white name on a colored button or in a thin colored bar. In our test with 43 public web pages, this finds 89 more of 1,277 short names. And on every system, “click Save As” finds “Save As...”.
- **Fewer failed clicks after your yes.** Right before a click by name, FreeDive looks for the name once more, while the button already lights up under the pointer. On Linux and Intel Macs it often missed a name in a thin frame then, and the click could fail, as on “Yes” when Windows asks about replacing a file. Now it reads the name without the frame. In our test with 680 names on drawn buttons, this quick look finds 657. Version 0.7.0 found 111.
- **Names on Intel Macs without Tesseract.** Reading a button by its name no longer runs out of time. It still takes 3 to 12 seconds there.
- **The same field, another text.** An AI may now write a second text into a field that it has just used. Before, FreeDive took that for a repeated step and stopped. The same text twice still stops it. A click right after a double click on the same place also counts as a new step now.
- **Long pages.** An AI can now scroll through a long page as often as it needs to. Before, the third step of the same kind in a row counted as a repetition, and FreeDive stopped, although the page had moved.
- **Clicks beside a light gray field.** Many forms on web pages have such fields. FreeDive refused every click beside one with “The screen keeps changing”. Now it clicks.
- **Clicks in an empty place.** With an AI model that sees your screen, your yes now also counts for a click where nothing is, such as in a new document. Before, FreeDive took such a place for a mistake and did not click.

Not tried yet: people's own voices with a real microphone, and the free AI on a PC with a strong graphics chip.

## 0.7.0 · one yes for a whole list

**Updating?** Install the new version over the old one. All your settings stay. On a Mac, quit FreeDive first. macOS may ask for its permissions again. [Steps for each system](https://github.com/lusknchars/free-dive/blob/main/docs/packaging.md#update)

- **One yes can cover a whole list of steps.** Click the parachute and switch on **Approve a whole list at once**. When several steps come together, from an AI app or from your own words, the pill shows them all, and you click **Approve all** once. This is off until you turn it on. [How it works](https://github.com/lusknchars/free-dive/blob/main/docs/getting-started.md#lists)
- **Some steps still ask every time:** sending, sharing, deleting, paying, passwords and codes, buttons that confirm something, and keys such as Enter that can do the same. The list marks them with “asks again”.
- **FreeDive looks before each click that your yes covers.** It reads the words at that place, on your computer. It asks you after all if the place has changed, or if it cannot tell what is there.
- **AI apps know about it.** While the option is on, FreeDive asks them to send steps that belong together in one call. They can also mark a step that sends or buys something, and that step always asks. No AI app can turn the option on.
- **Tesseract is found at once.** After you install it, FreeDive needs no restart any more. There is a [short guide](https://github.com/lusknchars/free-dive/blob/main/docs/packaging.md#tesseract) for each system.
- **Marks in the right place on Windows.** The rings that show where a click will go sat a little too high on a screen with a taskbar. The clicks themselves were right.

Windows and Macs with an Intel chip need Tesseract for the new option. On Debian and Ubuntu it normally comes with FreeDive. Without it, FreeDive asks before each step as before, and the switch says so.

## 0.6.1 · faster clicks

**Updating?** Install the new version over the old one. All your settings stay. On a Mac, quit FreeDive first. macOS may ask for its permissions again. [Steps for each system](https://github.com/lusknchars/free-dive/blob/main/docs/packaging.md#update)

- **Clicks by name are up to twice as fast.** From one click to the next, FreeDive now needs 0.29 seconds on a Mac with Apple silicon, and 0.40 seconds with Tesseract, the reader for Windows and Linux. In 0.6.0 it was 0.65 seconds. We measured all three on the same Mac. They count FreeDive's own time only, without your approval and without taking the pictures of the screen. [How we measured](https://github.com/lusknchars/free-dive/blob/main/docs/performance.md#faster-clicks)
- **A Mac reads the screen by itself.** FreeDive uses the text recognition that is part of macOS. It works on your computer, without the internet, and you need no Tesseract for it any more. It is fast on Apple silicon. On an Intel Mac it can take seconds, so there FreeDive uses Tesseract first, if it is installed. Windows and Linux still need Tesseract for clicks by name.
- **Less waiting at each click.** FreeDive presses as soon as the pointer has arrived. On a Mac and on Windows its own part of a click takes 26 instead of 59 milliseconds.
- **A quicker last look.** Right before a click, FreeDive reads only the spot under the pointer to see that the name is still there. Before, it read the whole screen a second time when anything on it had changed.
- **Menus that open slowly.** FreeDive looks for a name up to three times before it says that it cannot find it.
- **AI apps on a Mac** get the words on the screen from FreeDive, too. Before, `include_ocr` needed Tesseract.

Every click still waits for your approval. Pressing sooner follows a later version of [Open Skydive](https://github.com/Valen-Team/open-skydive). Thank you to its authors.

## 0.6.0 · the floating pill

**Updating from 0.5.0?** Install the new version over the old one. Your model connection, language, settings file and speech pack stay, and AI apps you have set up keep working after a restart. On a Mac, quit FreeDive first. macOS may ask for its permissions again. [Steps for each system](https://github.com/lusknchars/free-dive/blob/main/docs/packaging.md#update)

### A small pill instead of a setup window

- **FreeDive is now a small pill** at the bottom of your screen. Point at it and it opens. Click it and it listens, with bars that follow your voice. It shows each step, asks before a click, and shrinks again. Drag it to any place and it stays there.
- **No setup.** The pill works right away with built-in offline commands such as “click Save”, “scroll down” or “new tab”. One small card offers the three things worth doing once: voice, your AI app and your own AI model. You can skip all of them.
- **It is there when you need it.** **Control+Space** puts the cursor into the pill, **Alt+Space** (Option+Space on a Mac) starts listening, **Esc** stops, and **Esc** twice puts the pill away. An icon in the menu bar or system tray brings it back. After sleep or a locked screen it returns by itself.
- **The big window is now the practice canvas.** Click the parachute, then **Practice canvas**. To open it at every start, put `FREEDIVE_START=window` into your settings file.
- **Permissions come when they are needed.** On a Mac, the pill has a button that opens the right settings page.
- **New look.** Smooth animations, new icons and the open font Bricolage Grotesque. If your computer is set to reduce motion, the pill keeps still.

### Plug into any AI agent with one line

- **One line** adds FreeDive to Claude Code, Codex, Gemini CLI, OpenCode or any other app that takes MCP servers: `npx -y --allow-remote=all https://github.com/lusknchars/free-dive/releases/latest/download/free-dive-mcp.tgz`
- **[One-click buttons](https://lusknchars.github.io/free-dive/connect.html)** for Claude Desktop, Cursor, VS Code and LM Studio, and the ready line for the others.
- **Or from the pill, without Node.js.** The card has a button for each AI app on your computer: Claude Code, Claude Desktop, Cursor, ChatGPT & Codex, VS Code, Gemini CLI and LM Studio.
- **It asks first.** The AI app opens FreeDive by itself, and the pill asks once: **Not now** or **Allow**. Nothing is shared before that. The pill names the app that looks at your screen, and you approve every click and everything it types. If FreeDive is not on the computer yet, the agent offers to install it.
- **The agent knows what happened.** Each step comes back with its result: done, refused, stopped or taken over by you. `freedive_status` and `freedive_start` are new. All other tools keep their names.
- **No password in the settings of AI apps.** They only name a private file of FreeDive. One switch, **Let AI apps use FreeDive**, cuts every app off.
- **Your files are safe.** FreeDive changes only its own entry in the settings of an AI app, keeps a copy the first time and leaves a file alone when it cannot read it safely.

### Dark look

- FreeDive is always dark now: the pill, its card, the practice window, the menus and the connect page. There is nothing to switch.
- On/off boxes are now switches, and small grey texts are easier to read.

### Any AI model, or none

- **One key is enough.** Paste a key for OpenAI, Anthropic, Google Gemini, DeepSeek or OpenRouter and FreeDive recognizes the service. Any other OpenAI-compatible service works with its address.
- **Ollama and LM Studio** run a model on your own computer, free and private.
- **Find models** lists the models your key or local server offers, so you pick a name instead of typing it.
- **Errors in plain words:** wrong key, no credit, service down or no server running. Each service links to its own key page.

### Fixes

- **Ubuntu 24.04 and newer:** the Debian package now sets up the sandbox helper that these versions ask for. Without it FreeDive can end at once.
- **Windows:** the installer closes an open FreeDive first. 0.5.0 could not replace a running copy.
- **Windows:** typing, clicking and dragging are more reliable, and pressing **Allow** gives the keyboard back to the app you were in.
- **Notepad on Windows 11:** text now arrives exactly as written. Before, FreeDive could mix up many of the letters.
- **“You took over” only when you did.** A hand that still moves the mouse a little after a click on **Approve** no longer stops a step. On Windows, FreeDive sometimes took the click itself for typing.
- **Linux:** a step could stop by itself right after a click on **Approve**, because FreeDive took its own window for the one to work in.
- **Linux:** FreeDive types after you copied something, too. Before, it refused as soon as any text was on the clipboard. Your copied text is back afterwards, with its format if it came from a web page. With a picture, files or part of a document on the clipboard, FreeDive stops and tells you, so you don't lose them.
- **Linux:** new text replaces highlighted text in every app. In many simple editors and Save dialogs it was added in front of the old text instead.
- **Voice in one click.** The download needs no other programs any more. Windows 10 and small Linux systems could not open the speech pack before. If a download was interrupted, press the button again and it repairs itself.
- **Sharper pictures on scaled screens**, for example a laptop set to 150 %, so small buttons and texts are read more reliably. A second screen that does not report its name no longer stops FreeDive.
- **More exact clicks and fewer lost answers** with OpenAI-compatible models.
- **Slow computers:** a task no longer ends because taking a picture of the screen took a moment.
- **Mac:** “next tab” steps from a model press Control+Tab. Command+Tab opened the app switcher.
- **Mac without the Screen Recording permission:** the pill and your AI app now say what is missing.
- **Questions name the real keys**, such as “Press Ctrl+S” or “Press ⌘S”.
- **Opening FreeDive twice** wakes the running one instead of starting a second.

Several of these fixes follow later versions of [Open Skydive](https://github.com/Valen-Team/open-skydive), the project FreeDive is based on. Thank you to its authors.

### Checked before it goes out

- Each release is now installed on five fresh machines with Windows, macOS and Linux, and used with real mouse clicks. An AI app is plugged in with the line above, and a release needs all five to pass. [What was checked](https://github.com/lusknchars/free-dive/blob/main/docs/packaging.md#what-we-checked-for-060)

## 0.5.0 · first FreeDive release

### Faster steps after you speak

Measured on the Writer demo below, with the same voice recordings: the four commands take 5.4 s of work after approval instead of 7.3 s. Speech recognition time is not counted and did not change. See [performance](docs/performance.md#named-controls-and-step-gaps).

- **Named buttons and menus come from the accessibility tree.** “Click styles” used to need a screenshot and an OCR pass of about 300 to 400 ms. On Linux FreeDive now asks the desktop's accessibility service (AT-SPI) for a visible control with that exact name, which takes about 160 ms. It runs in its own helper process with a 600 ms limit. OCR still decides when the tree has no single match, is slow, or is missing. The check after hovering uses the same source as the first look.
- **The tree's point is where you would click.** On a wide menu row the point sits near the words, like OCR, and never under FreeDive's own control bar. A zero-height copy of a menu bar that LibreOffice keeps for itself is ignored.
- **No fixed pause after keys that stay in the window.** Backspace, Delete, arrows, Tab, Home, End, Page Up/Down, select all and copy no longer wait half a second for focus to settle. Backspace to the next step went from 646 ms to 48 ms.
- **Shorter wait once a dialog has taken focus.** After a shortcut such as Ctrl+S, FreeDive waits 250 ms of quiet once focus has moved, instead of 500 ms. Ctrl+S to the next step went from 815 ms to 495 ms.
- **Shorter pointer glide.** At normal speed the visible pointer move is capped at 600 ms instead of 1.4 s. Slow mode keeps the old cap.
- **macOS reader, opt-in.** The same lookup through the macOS accessibility API (AX) is included but off by default until it has been checked against real Mac apps. Set `FREEDIVE_ACCESSIBILITY=1` to try it. Windows keeps using OCR.
- `FREEDIVE_BENCH=1` runs the Writer demo without recording and writes per-step times to `freedive-writer.bench.json`. `FREEDIVE_TIMINGS=1` now also logs `locateTree` and `locateOcr`.

### New look

- New app icon and wordmark: a frosted-glass parachute on a sky-blue tile. The README opens with a banner. The wordmark uses Inter (SIL Open Font License), credited in `NOTICE`.
- The README banner is animated: the parachute drops in and sways, a sheen crosses the glass and the name slides in. It is a 25 KB SVG; it asks browsers to keep it still for people who turn on reduced motion, and tools that ignore animation show the static banner. `node tools/animate-logo.mjs --video <dir>` rebuilds it and renders an MP4 and a GIF.

### Voice control of everyday apps

These came up while recording FreeDive writing and saving a document in LibreOffice Writer by voice.

- **Menu items under the pointer are found again.** Before each OCR click, FreeDive hovers the target and reads the screen again. A hovered menu item changes colors, so Tesseract could no longer read it and the click was cancelled. FreeDive now re-reads that small spot, enlarged three times and in grayscale, and only accepts the same label in the same place.
- **Typing goes into the dialog a shortcut opened.** In “press control S, then type rooftop party, then press enter”, the typing step was planned for the document window, so it was refused once the Save dialog took focus. In local mode FreeDive now waits up to two seconds for focus to settle after a shortcut when more steps follow.
- **A pause inside a shortcut no longer splits it.** Speech recognition can cut “press control … S” into two sentences, and “press control” then failed as an unsupported shortcut. FreeDive now treats a command ending in a bare modifier as unfinished and joins it with the next sentence. Sentences ending in “click” or “then” were already joined, but only when a model was preparing a plan, so it did not work in local mode without an API key. Now it does.

### Design apps on a Mac

These came up while recording FreeDive building a phone screen in the Figma desktop app by voice, with the macOS accessibility reader turned on (`FREEDIVE_ACCESSIBILITY=1`). It stays opt-in.

- **Electron apps share their controls.** Figma, Slack, VS Code and other Electron or Chromium apps give the macOS accessibility API only their window frame until a screen reader asks for more. The reader now asks once per app. The app builds its tree in the background, so the first lookup in it can still fall back to OCR.
- **A field named with its value.** Web apps often name a field after its label and its value, such as “Font size: 12 px”. “Click font size” now finds it, on macOS and on Linux.
- **A sidebar with no size is searched.** Figma reports its whole right sidebar as a wrapper with zero width and height. The reader skipped it as off screen; it now checks the controls inside one by one.
- **An open list wins over the field above it.** With Figma's font style list open, the current style shows twice: in the field and in the list. “Click bold” gave up as ambiguous; it now picks the list entry. The reader marks text drawn inside a combo box's own outline as its current value.
- **The check after hovering stays on the approved point.** Hovering a font in Figma's list previews it in the field, so the same name can appear twice. The tree check now only confirms that the approved point still has a control with that name under it, and never moves it.
- **Tool keys.** “Press F”, “press T” and “press shift A” pick tools in design apps. A single letter or digit and Shift+letter are now allowed keys, for the local parser and for vision models. The macOS fallback key table covers every letter and digit.
- **Spoken numbers.** Speech recognition writes numbers as words. “Click five hundred, seven hundred” now clicks that point, and “type forty” types 40. Other text keeps its words. When recognition drops the comma, a run is read as the fewest numbers it can be: “five hundred five hundred” is 500 and 500.
- **The Dock and Stage Manager no longer end control.** macOS reports a display change when the Dock or Stage Manager resizes the work area, and when color or refresh settings change. Each one ended desktop control halfway through a command. Now only a change to the display's size, scale or rotation does.
- **A locked screen ends control.** Locking the screen now ends desktop control and stops listening, as sleep already did.

### Demo

- New README video next to the Writer one: FreeDive builds a phone screen in the Figma desktop app on a Mac by voice, an Android Compact frame with auto layout, a bold title and a subtitle. `tools/demo-figma.mjs` records it on your own Mac, blurs the account picture, hides the desktop around Figma and checks the result in Figma's accessibility tree.
- `tools/demo/voice.sh` takes a lines file, and its takes cycle through three speeds.
- New README video: FreeDive types a heading, sets the Title style, adds two lines and saves `rooftop party.odt` in LibreOffice Writer, all by voice and offline. It replaces the Open Skydive demos, which are no longer in the README. The setup guide still walks through them.
- The README credits section is shorter: the Open Skydive contributor list is gone, and `NOTICE` keeps the license attribution.
- `tools/demo/` records it again in Docker: `voice.sh` makes the voice with Piper and the public-domain LJSpeech voice, and `record-writer.sh` records and checks the saved file.

### Runs on more computers

- Installers for six targets: Mac with Apple silicon and Intel, Windows on x64 and Arm, Linux on x64 and Arm64. Open Skydive 0.4.0 shipped three.
- Windows on Arm gets its own installer, which refuses to run on x64 PCs. The x64 installer still runs on Arm through emulation.
- Debian packages and portable archives for Linux Arm64, including Raspberry Pi 5.
- The Debian package starts on a bare Ubuntu 24.04. It asked for the old sound library name first, and apt picked a stand-in library that Electron cannot use. Checked in clean Ubuntu 24.04, Ubuntu 22.04 and Debian 12 containers.

### Simpler builds

- `npm run package:installer -- <target>` now builds any target on a supported machine in one step.
- The pinned Electron build is downloaded automatically and checked against Electron's published checksums.
- For cross builds, `tools/fetch-native.mjs` fetches the target's native modules (Koffi and Sherpa ONNX) and checks each against the integrity hash in `package-lock.json`.
- The packaged runtime smoke test runs only when the build machine matches the target, and says so when skipped.

### Releases and testing

- New release workflow: pushing a `v*` tag builds all six targets on GitHub Actions, writes `SHA256SUMS.txt` and opens a draft release for review.
- Continuous integration now also runs the test suite on macOS and on Linux Arm64.

### Settings

- **Choose your own shortcuts.** Control+Space and Alt+Space clash with some input methods and with the Windows window menu. Set `FREEDIVE_SHORTCUT` and `FREEDIVE_VOICE_SHORTCUT` to other keys, a list of keys, or `off`. A mistyped key is skipped instead of stopping the app.
- **A settings file for installed apps.** Installed apps had nowhere to keep `FREEDIVE_` settings, and a Mac app opened from the Dock does not see shell variables. FreeDive now also reads them from `settings.env` in its user folder.
- The **System & permission check** shows the active shortcuts and where the settings file lives.
- Clearer guidance for Linux on Wayland, including how to check your session and switch to X11.

### Fixes

- **Mac shortcuts follow your keyboard layout.** They used fixed US key positions, so on a French AZERTY keyboard Command+A pressed Command+Q and quit the app, and on German QWERTZ Command+Z pressed Command+Y. A letter your layout cannot type is now refused instead of guessed.
- **Screenshots work with several monitors on Linux.** X11 offers one picture of the whole desktop, which used to fail every time. FreeDive now cuts out the primary display after checking the picture covers every monitor.
- **Local OCR finds Tesseract when the app is opened from the Dock or Start menu.** It also looks in Homebrew, MacPorts and `Program Files\Tesseract-OCR`, and `FREEDIVE_TESSERACT` can name the program directly.
- **Every desktop error has English text.** 47 messages, such as screen recording, keyboard focus and microphone errors, appeared in Chinese in the English interface. A new test keeps the list complete.
- **Windows installers build outside a login shell.** NSIS crashed without a UTF-8 locale.

### Name and identity

- Renamed to FreeDive with a new icon. Bundle id `io.github.lusknchars.free-dive`, Debian package `free-dive`, MCP command `free-dive-mcp`.
- Settings use the `FREEDIVE_` prefix. Old `SKYDIVE_*` names in `.env` files and launchers are still read; a `FREEDIVE_*` value wins when both are set.
- An Open Skydive speech pack in `~/.cache/open-skydive` is reused instead of downloaded again.
- MCP tools are renamed from `skydive_*` to `freedive_*` (`freedive_observe`, `freedive_locate`, `freedive_decide`, `freedive_act`, `freedive_annotate`, `freedive_stop`).
- Added `NOTICE` with attribution to Open Skydive. Every package includes it.

### Known limit

- On Linux X11, typing goes through the clipboard, which also takes the primary selection. A text field with highlighted text, such as the suggested name in a GTK Save dialog, drops the highlight before the paste lands, so the text is added instead of replaced. Say “press backspace” first to clear the highlighted text. “Select all” does not help here, because the field drops that highlight too.
