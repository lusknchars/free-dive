# 第一次使用 FreeDive

[English](getting-started.md) · [下载桌面版](../README.zh-CN.md#download) · [从源码运行](../README.zh-CN.md#build)

## 1. 认识小条

FreeDive 打开后是屏幕底部的一个小条。第一次打开时，上方会有这张卡片。可以直接关掉，里面没有必填的内容。

<img src="media/card-zh.png" width="448" alt="FreeDive 卡片：下载语音、添加到 AI 应用、使用自己的 AI 模型、一次批准整个步骤列表的开关，下方是展开的小条">

| 你想 | 这样做 |
| --- | --- |
| 打字下指令 | 按 **Control+空格**，输入后按 Enter。把鼠标移到小条上也会展开。 |
| 说话 | 点击小条，直接说。需要先下载一次免费的[语音包](#speech)。 |
| 什么都不碰 | 打开[完全免手操作](#hands-free)，叫它的名字就行。 |
| 同意或拒绝 | 每一步都会先给你看。点 **确认执行** 或 **取消**。也可以一次同意[整个列表](#lists)。 |
| 暂停 | 移动鼠标。点 **继续执行** 接着做。 |
| 停止 | 按 **Esc**。一秒内按两次会收起小条。 |
| 找回小条 | 按 **Control+空格**，或点菜单栏（Mac）或时钟旁（Windows、Linux）的 FreeDive 图标。 |
| 换个位置 | 拖到任何地方，下次仍在那里。 |
| 再次打开卡片 | 点降落伞。 |

在 Mac 上，第一次执行任务时会请求两项[权限](packaging.md#mac-first-launch)。如果缺少权限，小条上会有按钮，直接打开对应的设置页面。

<a id="hands-free"></a>

### 完全免手操作：什么都不用碰

*这项功能随 0.7.0 之后的版本发布。想现在就用，可以[从源码运行](../README.zh-CN.md#build)。*

用声音就能下指令、回答 FreeDive 的问题、让它停下。只需打开一次：点降落伞，再打开 **完全免手操作**。如果还没有[语音包](#speech)，FreeDive 会先下载（134 MB）。

| 你说 | FreeDive 会 |
| --- | --- |
| “FreeDive，向下滚动。” | 立刻滚动。 |
| “新建标签页。” | 完成一条指令后的八秒内，下一条不用再叫名字。 |
| “FreeDive，点击 保存。” | 按名称找到按钮并点击。 |
| “停。” | 立刻停止，不用叫名字。 |
| “FreeDive，继续。” | 你移动过鼠标后，接着做。 |
| “是。”或“不。” | 当作你的回答。该说什么，小条上都会写明。 |

<img src="media/free-zh.png" width="448" alt="小条询问：Claude，点击“发送”。可能会发送内容。说“是，老虎”或“不”。按钮是取消和确认执行。">

- **你说的话就是同意。** 你自己的指令不会再问一遍。但点击会发送、删除、购买或确认某件事的按钮之前，输入密码或终端里的危险命令之前，以及看不出按钮用途时，FreeDive 仍会先问你。AI 应用或 AI 模型提出的每一步也都会问。
- **有些回答需要一个只有你看得到的词。** 有风险的步骤，以及来自 AI 应用的所有步骤，小条都会显示一个词。两个一起说，例如“是，老虎”。视频、电话或隔壁房间的人都不知道这个词。“不”和“停”随时可以单独说。
- **它只听自己的名字。** 小条在屏幕上时，麦克风保持打开。识别在你的电脑上完成，不需要联网。不是对 FreeDive 说的话会立刻丢弃，不显示、不保存、不发送。在 Mac 上，屏幕顶部的橙色圆点表示麦克风已打开。
- **你可以让它不听。** 点小条上的麦克风按钮，或收起小条。锁屏时它也不会听。

**打开之前请了解**

- 只有一次需要动手：打开这个开关；在 Mac 上还要允许[权限](packaging.md#mac-first-launch)。电脑重启后需要再次打开 FreeDive，也可以把它加入开机启动的应用。
- 能对着你的电脑说话的人，都可以让它做无害的操作，例如滚动。
- 名字要放在句子开头，放在中间不算。
- “按回车”也由你自己决定，在聊天窗口里它会直接发出消息。
- 没有 [AI 模型](#model)时，FreeDive 只懂简短的指令：滚动、按名称点击、输入文字、按键、撤销、查找、新建标签页。它还不能按名称打开应用。
- 按名称点击按钮需要读取屏幕文字。在 Windows、Linux 和 Intel 芯片的 Mac 上需要 [Tesseract](packaging.md#tesseract)，这一点与平时相同。
- 在 Apple 芯片的 Mac 上，你说完最后一个字约半秒后它就开始操作，等待时约占用一个处理器核心的 5 %。这是用合成的英文语音测得的，还没有用真人声音测试。

<a id="lists"></a>

### 一次同意整个步骤列表

FreeDive 在每次点击和输入前都会先问你。步骤较多时，可以一次同意整个列表。这项功能默认关闭，需要你自己打开：点降落伞，再打开 **一次批准整个步骤列表**。

<img src="media/list-zh.png" width="448" alt="小条列出 Claude Code 的五个步骤，并询问：执行这 5 步？最后一步“点击 发送”标有“会再问你”。按钮是取消和全部允许。">

看完列表，点 **全部允许** 或 **取消**。这样的列表来自一次发来多个步骤的 AI 应用，或你自己的一句话，例如“点击 文件，然后点击 重命名”。

- **有些步骤仍会每次询问：** 发送、分享、删除、付款、密码和验证码，以及确认某件事的按钮。拖动也会询问，Enter、空格、Delete 等能起同样作用的按键也一样。列表会给这些步骤标上“会再问你”。
- **每次点击前，FreeDive 都会先看一眼。** 它在本机读取那个位置的文字。如果那里变了、前面换了另一个窗口，或看不出是什么（例如只有图标的按钮），它还是会问你。
- **你随时可以接管。** 移动鼠标暂停，按 **Esc** 停止。剩下的步骤需要你重新同意。

**打开之前请了解**

- FreeDive 根据屏幕上的文字判断。它认识 36 种语言里的相关词语，但名称有误导性的按钮仍可能骗过它。请只用于可以撤销的工作。
- 它需要读取屏幕文字。Apple 芯片的 Mac 自带这项能力，其他电脑需要免费程序 [Tesseract](packaging.md#tesseract)。在 Debian 和 Ubuntu 上它通常随 FreeDive 一起安装，Windows 和 Intel 芯片的 Mac 只需自己安装一次。没有的话，FreeDive 照常每一步都问，开关下方也会说明。
- 电脑的系统语言是中文、俄文、阿拉伯文等有自己文字的语言时，请在[设置文件](packaging.md#settings-file)里用 `FREEDIVE_OCR_LANG` 写明，例如 `FREEDIVE_OCR_LANG=eng+chi_sim`。在此之前，FreeDive 每一步都会问。
- 你自己的 AI 模型每做一两步就会重新看屏幕，所以仍会多次询问。

## 2. 离线改一张海报

**无需账号、密钥、语音包或桌面权限。** 点降落伞，再点 **练习画布**。[单文件 HTML](free-dive.html?raw=true) 可以在浏览器里做同样的练习。

打开 **♫ 夜航现场 → 海报**，粘贴这句话并按 Enter。

```text
把海报底色换成奶油黄，日期改到8月24日，把 ALL NIGHT 贴纸贴到唱片上
```

检查底色、**08.24** 和唱片上的贴纸。点 **导出** 保存可编辑的 `.excalidraw` 文件，点 **×** 返回画布，关闭窗口就回到小条。这个练习使用本地规则。[看操作实录](moon-beat/one-sentence.mp4?raw=true)

## 3. 不用密钥，在浏览器里查找出发时间

1. 下载[示例徒步手册](field-guide-zh.html?raw=true)，用浏览器打开，放在主屏。
2. 点一下网页，让浏览器接收键盘输入。按 **Control+空格**，输入 `查找，然后输入“日落山脊”`，按 Enter。
3. 核对浏览器仍在最前面，分别点 **确认执行** 允许查找快捷键和文字输入。浏览器应高亮“日落山脊”，出发时间是 **17:40**。

目标不对就点 **取消**。已发出的操作无法撤回。

**只用屏幕的一部分**　点降落伞，再选 **全部设置 → 框选工作区**，框住需要的范围，点 **开启主屏控制**。框选限制截图和指针范围，键盘输入仍发往焦点窗口。

<a id="model"></a>

## 4. 让模型看屏幕

内置指令不需要 AI。想用自己的话提更长的要求，可以接入你选择的模型。

1. 点降落伞，再点 **添加**，粘贴 API 密钥（AI 服务发给你的一串密码，用来调用它的模型）。FreeDive 能认出 OpenAI、Anthropic、Gemini、DeepSeek 和 OpenRouter 的密钥，并测试连接。
2. 使用 **Ollama**、**LM Studio** 或其他兼容服务时，点输入框下方的链接。Ollama 和 LM Studio 在你自己的电脑上运行，不需要密钥。
3. 让屏幕显示上面的徒步手册，点击小条，说 `圈出出发时间`。如果某一步是点击，确认前请核对位置。

**数据与费用**　测试连接只发固定短文本。之后，服务商会收到主屏或所选区域的截图、你的指令、转写片段和近期操作，并可能计费。连接之前，卡片会写明接收方。在卡片里添加的密钥会加密保存在本机。如果系统没有安全的存储，密钥只在本次运行有效。新连接会替换已保存的连接。

**单脑与双脑**　默认是 **单脑**，由一个视觉模型直接规划下一步。**双脑** 默认还会把截图和语音转写发送给 Valen 4B，用于判断语音意图、核对点击目标、评估风险和检查操作结果。两边定位不一致时会取消点击。额外请求可能增加延迟和费用。可在 **全部设置** 里切换。

使用 Jev 时，启动前设置环境变量 `FREEDIVE_DUAL_DECIDER=jev` 和自己的 `TYPESAFE_API_KEY`，重启后核对接收方为 `https://api.typesafe.ai`。安装包不含内部代理适配器，也不附带密钥。也可以接入[其他决策模型](performance.md#decision-providers)。这项选择独立于文字规划器的 `FREEDIVE_GOAL_DECIDER`。参见[双脑实测及速度分析](dual-decision.zh-CN.md)。

任务中可以说「改口，标题照旧，改选晚场」。一旦识别为修改，待确认的旧动作就会失效，应用按新要求重新观察界面。若希望由同一规划模型复核点击，在 `.env` 设置 `FREEDIVE_DUAL_DECIDER=planner` 后重启。

<details>
<summary>DeepSeek Flash 文本模式的可选核验</summary>

开启「用决策模型核对任务结果」后，应用可在本地检查练习画布上的收藏、取消收藏和重置。其他任务由核验模型根据目标和当前 OCR 文字或画布状态判断，同时规划模型准备下一步。证据不足或超时就由规划模型继续。此选项默认关闭。启用后默认使用 Valen，也可配置 `FREEDIVE_GOAL_DECIDER=jev` 和 `TYPESAFE_API_KEY`。执行中或暂停后，可在练习窗口用「改口」修改任务。

</details>

## 5. 在 AI 应用里使用

Claude Code、Cursor、ChatGPT & Codex 等 AI 应用可以通过 FreeDive 看屏幕、动手操作。点降落伞，选你的应用，或者给它[一行命令](mcp.md#one-line)。看屏幕之前它会先问你，每次点击也由你确认。[MCP 说明（英文）](mcp.md)

<a id="speech"></a>

## 6. 可选的中英语音

点降落伞，再点 **下载 · 134 MB**，只需下载一次。然后点击小条，允许使用麦克风，直接说。白色竖条会随你的声音起伏，识别出的文字会同时显示。音频在本机识别。在任何应用里按 **Option+空格**（Windows 和 Linux 上是 Alt+空格）都可以开始或停止收音。

接入模型后，说“向下滚动，然后圈出出发时间”，说后半句时页面就可能开始滚动。

<a id="demos"></a>

## 7. 跟着实录用语音操作

[按时间查看两段视频的全部口令和动作数](examples/voice-commands.md)。视频录制于小条推出之前，画面中的控制条和现在不同。前两段需要英文菜单。Windows 和 Linux 还需要带英文数据的 Tesseract（识别屏幕文字的免费程序），Mac 自带这项功能。小条里 **本地文字定位** 已默认开启。把小条拖到不挡内容的角落，点击它开始说话。每次说一条，核对目标并确认，等动作完成再继续。

**[编辑 PPTX](media/impress-voice.mp4?raw=true)**　用 LibreOffice Impress 打开[原稿副本](examples/Studio.pptx?raw=true)，让第一页的画布获得焦点。

1. 说 `Press tab, then press enter, then select all`，选中标题后说 `Type chasing light, then page down`。
2. 通过 **Slide → Move → Slide Down** 把徒步照片移到湖景之后。菜单顺序会因版本而异，请核对高亮项。
3. 逐页改标题，保存后从头放映。说 `Page down` 翻页，对照[实录保存的文件](examples/Chasing-light.pptx?raw=true)。

**[在 JupyterLab 导出报告](media/jupyter-voice.mp4?raw=true)**　把 [Study.ipynb](examples/Study.ipynb?raw=true) 下载到空目录。需要 pandas 和 Matplotlib，实录使用 Matplotlib 3.10.1 附带的 `Stocks.csv`。

1. 下载版把辅助函数放在最上面的代码格。展开检查，确认可信后运行。点选 `# 01` 左侧的空白区域。
2. 说 `Press up then press enter then select all`，再说 `Type market review, then click run, then press down, then press enter`。
3. 说 `Click Run, then click Run Selected Cell` 读入数据。在空白单元格中用 `Press enter, then type prices, then click run, then press down, then press enter` 查看原始数据。确认变量名为小写 `prices`。
4. 继续逐格运行，等待两张图和 **Saved** 提示。用浏览器打开生成的 `Report.html`，对照[实录导出的报告](examples/Report.html?raw=true)。

**[LibreOffice Calc 计算平均值](media/calc-averages.mp4?raw=true)**　选择 DeepSeek 单脑模式，打开[练习表格](examples/browser-timings.xlsx?raw=true)，选中 **B12**。依次说「计算单脑的平均耗时并填入当前单元格」「按一下右方向键就结束任务」「计算双脑的平均耗时并填入当前单元格」。第三句之前确认选中 **C12**。两条公式应为 `=AVERAGE(B6:B11)` 和 `=AVERAGE(C6:C11)`，结果分别为 **5665.33** 和 **5650.67** 毫秒。数据来自[12 次实测](benchmarks/native-browser.json)。

## 遇到问题

- **无法控制窗口**　macOS 在“隐私与安全性”中允许辅助功能和录屏。Windows 先使用普通权限窗口。Linux 需要 X11 会话、libX11 和 libXtst。Wayland 下可用练习画布，或[切换到 X11 会话](packaging.md#linux-on-wayland)。
- **Linux 上提示输入会丢失复制的内容**　FreeDive 在 Linux 上通过剪贴板输入文字，之后会放回你复制的文字。图片、文件或文档的一部分无法放回，所以会先停下。复制一段纯文本后再试。
- **快捷键没反应**　可能被其他应用或输入法占用。点降落伞，在 **全部设置 → 环境与权限自检** 中查看当前快捷键，再[自定义快捷键](packaging.md#shortcuts)。
- **连接失败**　检查网络、密钥、额度和模型权限。测试成功只代表模型能回复文字。
- **定位不准**　缩小选区并保留目标周围的文字。
- **语音包下载失败**　检查 GitHub 连接，或按[离线安装说明](packaging.md#optional-speech-pack)操作。
