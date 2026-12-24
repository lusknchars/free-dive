<p align="center">
  <img src="docs/media/banner-animated.svg" width="820" alt="FreeDive">
</p>

<p align="center">
  <a href="https://github.com/lusknchars/free-dive/releases"><img src="https://img.shields.io/github/v/release/lusknchars/free-dive?include_prereleases&amp;style=flat&amp;color=ff6b4a&amp;labelColor=1E232C" alt="最新版本"></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-c2407a?style=flat&amp;labelColor=1E232C" alt="macOS、Windows 和 Linux"></a>
  <a href="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml"><img src="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-555555?style=flat&amp;labelColor=1E232C" alt="Apache 2.0"></a>
</p>

<p align="center"><b>一个悬浮小条，边说边操作整台电脑。</b><br>点击它，用中文或英文说出你想做的事，也可以打字。语音只在本机识别，每次点击都由你确认。</p>

<p align="center"><a href="README.md">English</a> · <b>简体中文</b>　<a href="#download">下载安装</a> · <a href="#agents">接入 AI 智能体</a> · <a href="#first-run">第一次使用</a> · <a href="#build">从源码运行</a> · <a href="docs/getting-started.zh-CN.md">图文指南</a></p>

<p align="center">
  <img src="docs/media/pill.gif" width="720" alt="FreeDive 小条展开、听取指令、显示每一步、发送前先询问，然后缩回原样">
  <br><sub>真实的小条，背景为纯色。其中的指令是为展示每一步而编的示例。</sub>
</p>

> **下一个版本，代码已就绪：完全免手操作。** 说“FreeDive，向下滚动”，它就会去做。同意、拒绝和停止也都用说的，打开一个开关后，什么都不用碰。[使用方法](docs/getting-started.zh-CN.md#hands-free) 再打开另一个开关，FreeDive 会自己点击和输入，[只在有风险的步骤前询问](docs/getting-started.zh-CN.md#alone)。
>
> **0.7.0 新功能：** 一次同意即可执行[整个步骤列表](docs/getting-started.zh-CN.md#lists)，需要你自己打开。发送、删除、付款和密码仍会每次询问。0.6.1 让按名称点击最快提速到两倍，0.6.0 带来了悬浮小条、[一行命令接入任意 AI 智能体](#agents)和深色界面。[更新内容](CHANGELOG.md) · [升级方法](docs/packaging.md#update)
>
> **覆盖常见桌面系统的安装包：** Intel 与 Apple 芯片 Mac、x64 与 Arm 版 Windows、x64 与 Arm64 版 Linux。

<a id="agents"></a>
<a id="mcp"></a>

## 接入任意 AI 智能体

FreeDive 也是一个 MCP 服务器。MCP 是给 AI 应用添加新工具的通用方式，所以只要一行命令，你的智能体就能看到并操作你的桌面。使用 Claude Code 时，把这行粘贴到终端：

```sh
claude mcp add --scope user free-dive -- npx -y --allow-remote=all https://github.com/lusknchars/free-dive/releases/latest/download/free-dive-mcp.tgz
```

其他支持 MCP 的应用，在它的设置里加入：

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

**[一键按钮和现成命令](https://lusknchars.github.io/free-dive/connect.html)**（英文页面）适用于 Claude Desktop、Cursor、VS Code、LM Studio、ChatGPT 与 Codex、Gemini CLI 和 OpenCode。

然后重启该应用，对它说：“用 FreeDive 打开我的下载文件夹。”

<p align="center"><img src="docs/media/ask-zh.png" width="448" alt="小条询问：Claude Code 想使用 FreeDive。它可以查看你的主屏并提出操作。每次点击都会先问你。以后再说，或允许。"></p>

- **先问你。** 小条会显示是哪个应用想使用 FreeDive。点 **允许** 之前，不会分享任何内容。允许后，主屏截图会发给该应用和它背后的 AI 服务。
- **每次点击和输入都由你确认。** 步骤较多时，可以打开[一次同意整个列表](docs/getting-started.zh-CN.md#lists)（默认关闭）。移动鼠标即可暂停，按 **Esc** 停止。
- **电脑上还没有 FreeDive？** 智能体会提出帮你安装，等你同意后才开始。
- **没有 Node.js？** 这行命令需要 Node.js 20.3 或更高版本。没有的话，点小条上的降落伞，在那里选择你的应用。

[AI 应用与 MCP 完整说明](docs/mcp.md)

<a id="workflows"></a>
<p align="center">
  <a href="docs/media/freedive-writer.mp4?raw=true"><img src="docs/media/freedive-writer.gif" width="720" alt="FreeDive 用语音在 LibreOffice Writer 中写一份聚会邀请，设置标题样式并保存文件"></a>
  <br><strong>用语音在 LibreOffice Writer 里写文档、设样式、存文件</strong>
  <br><a href="docs/media/freedive-writer.mp4?raw=true"><b>▶ 有声视频 · 51 秒</b></a>
  <br><sub>用 0.6.0 录制 · Linux X11 原速实录，一次连续完成 · 开源合成语音 · 由脚本点击确认</sub>
</p>

<p align="center">
  <a href="docs/media/freedive-figma.mp4?raw=true"><img src="docs/media/freedive-figma.gif" width="720" alt="FreeDive 用语音在 Figma 桌面版里做一个手机页面：带自动布局的安卓画框、粗体标题和副标题"></a>
  <br><strong>在 Mac 上用语音在 Figma 桌面版里做一个手机页面</strong>
  <br><a href="docs/media/freedive-figma.mp4?raw=true"><b>▶ 有声视频 · 90 秒</b></a>
  <br><sub>用 0.5.0 录制，当时还没有小条和深色界面 · macOS 原速实录，一次连续完成 · 开源合成语音 · 由脚本点击确认</sub>
</p>

## 直接操作你常用的软件

FreeDive 能操作普通桌面软件，不需要专门的画布或插件。视频里它在 LibreOffice Writer（兼容 Word 的免费文字处理软件）中写了一份聚会邀请。录制使用英文语音和英文菜单：

| 你说 | FreeDive 做 |
| --- | --- |
| “Type Friday rooftop party, then click styles, then click title.” | 输入标题，打开 **Styles（样式）** 菜单并选 **Title（标题）**。 |
| “Press enter, then type June twentieth at seven, on the roof deck.” | 换行并输入日期。 |
| “Press enter, then type bring a snack and a friend.” | 输入最后一行。 |
| “Press control S, then type rooftop party, then press enter.” | 打开 **保存** 对话框，直接输入新文件名替换默认的，然后保存。 |

**真实的部分**：本地语音模型通过麦克风听每句话，本地指令解析器把它拆成步骤，再通过无障碍树（软件提供给屏幕阅读器的控件列表）找到 **Styles** 和 **Title**，最后用真实的键盘和鼠标输入完成操作。录完后脚本打开保存的 `rooftop party.odt`，核对了标题样式和三行文字。**安排好的部分**：语音是合成的（开源 [Piper](https://github.com/rhasspy/piper) 语音，基于公有领域的 [LJSpeech](https://keithito.com/LJ-Speech-Dataset/) 录音训练），每一步由脚本点 **确认执行**，录制用的桌面把菜单项间距调宽了一点。我们录了几遍，选了一遍干净的。全程没有用 API 密钥，语音识别和 OCR 都在本机运行。[自己录一遍](tools/demo/README.md)

**在 Mac 上的 Figma 里**，它用 Figma 桌面版做了一个手机页面。FreeDive 用千分比表示屏幕位置，“click five hundred, seven hundred”就是横向一半、纵向 70% 的位置。录制使用英文语音和英文界面：

| 你说 | FreeDive 做什么 |
| --- | --- |
| “Press F, then click Android compact, then click vertical.” | 选画框工具，添加 412 × 917 的 Android Compact 画框，并开启纵向自动布局。 |
| “Press T, then click five hundred five hundred, then type weekend hikes, then press escape.” | 选文字工具，在画框里点一下并输入标题，自动布局把它放在最上方。 |
| “Click font style, then click bold, then click font size, then type forty, then press enter, then press escape.” | 把标题设为 Bold、40 px。 |
| “Press T, then click five hundred, seven hundred, then type three trails near you, then press escape.” | 在标题下面加一行副标题。 |
| “Click font style, then click regular, then click font size, then type twenty, then press enter, then press escape.” | 把副标题设为 Regular、20 px。 |

**真实的部分**：本地语音模型听每句话，本地指令解析器拆出步骤，macOS 辅助功能树（应用提供给读屏软件的控件列表）找到 **Android Compact**、**Vertical**、**Font style**、**Bold** 和 **Font size**，再用真实的 macOS 按键、点击和粘贴完成操作。录完后脚本逐个选中图层，从 Figma 本身读出画框是 412 × 917 且带自动布局，两段文字都在画框里，字重和字号都对。**安排好的部分**：同样的合成语音直接送进 FreeDive 的麦克风输入，句中停顿被缩短；由脚本点 **确认执行**，并在开始前摆好 Figma 窗口、清空画布。视频里账号头像做了模糊处理，Figma 周围的桌面用纯色背景遮住。全程没有用 API 密钥。[自己录一遍](tools/demo/README.md#figma)

<a id="openai-skydive"></a>

## FreeDive 与 OpenAI Skydive 对比

Skydive 是 OpenAI 推出的工具，在 ChatGPT 应用里用语音操作电脑。它自带 AI，能完成较长的任务，中途很少询问。FreeDive 免费，还能在 Linux 和较旧的 Mac 上运行，每次点击前都会先问你。（下一张表里的 Open Skydive 是另一个项目。）

| | OpenAI Skydive | FreeDive 0.7.0 |
| --- | --- | --- |
| 说话或打字，就能操作你常用的软件 | ✓ | ✓ |
| 在屏幕上指出该点哪里 ¹ | ✓ | ✓ |
| 你还没说完，就开始执行第一步 ¹ | ✓ | ✓ |
| 移动鼠标即可接管，按 Esc 停止 | ✓ | ✓ |
| 自带 AI，能处理较长的请求 | ✓ | — |
| 点击和输入不用先问，只在有风险的步骤前询问 | ✓ | — |
| 以实时视频查看你的屏幕 | ✓ | — |
| 完整支持 Mac 和 Windows | ✓ | — |
| 免费，无需订阅，也无需账号 | — | ✓ |
| 没有每周用量限制 | — | ✓ |
| 可在 Linux 上运行 | — | ✓ |
| 可在 macOS 15 上运行，不限于 macOS 26 | — | ✓ |
| 欧盟、英国和瑞士的个人用户可以使用 | — | ✓ |
| 在你自己的电脑上把语音转成文字 | — | ✓ |
| 简短指令不联网也能用 | — | ✓ |
| 每次点击和输入都由你确认 | — | ✓ |
| AI 模型由你选，也可以不用 | — | ✓ |
| 其他 AI 应用也能使用它，例如 Claude 和 Cursor | — | ✓ |
| 开源 | — | ✓ |

¹ 在 FreeDive 中，这需要你自己添加一个 AI 模型，而且点击前仍会等你同意。

- **选 Skydive：** 如果你已经订阅了 ChatGPT Pro，希望它少问几次就完成较长的任务。
- **选 FreeDive：** 如果你想免费使用，用的是 Linux 或较旧的 Mac，住在欧盟、英国或瑞士，或者希望每次点击都由自己决定。

**价格。** Skydive 包含在 [ChatGPT Pro](https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers)（每月 100 美元起）和 ChatGPT Business 的 Premium 席位里。OpenAI 表示，最便宜的 Pro 套餐如果全部用在 Skydive 上，[每周大约能用 5 小时](https://openai.com/index/meet-skydive/)。在 2027 年 1 月 2 日之前，ChatGPT Plus 和 Business Standard 用户[每周最多可以试用一小时](https://help.openai.com/en/articles/20001753-skydive-holiday-promo)。

**欧洲。** 在欧盟、英国和瑞士，[只有 ChatGPT Business 提供 Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows)，Plus 和 Pro 都不提供。

**你的屏幕和语音。** Skydive 会把屏幕的实时视频和你的语音发送给 OpenAI。OpenAI 表示[两者都不保存](https://openai.com/index/meet-skydive/)，也[不会用来训练模型](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows)。如果安全检查发现问题，它可能会保留一份文字记录。FreeDive 在你自己的电脑上识别语音。如果你连接了在线 AI 模型或 AI 应用，主屏截图和你说的话会发给该服务，对方可能会收费。

**使用 FreeDive 前请了解。** 较长的请求需要[你自己添加的 AI 模型](docs/getting-started.zh-CN.md#model)，可以是在线服务，也可以在你自己的电脑上运行。语音功能需要下载一次，大小为 134 MB，支持英语和普通话。在 Mac 和 Windows 上控制桌面仍属实验功能，请核对每一步。Linux 需要 X11。

**尚未验证。** 我们没有把两者放在一起实测，所以这里不说哪个更快、哪个出错更少。OpenAI 的页面没有说明 Skydive 能听懂哪些语言。在 macOS 15 上，我们试过安装和启动 FreeDive，但没有试过在其他应用里点击。

以上内容于 2026 年 12 月 23 日根据 OpenAI 的公开页面核对。横线表示没有，或页面上没有说明。FreeDive 与 OpenAI 无隶属关系。

<a id="whats-different"></a>

## 与 Open Skydive 的区别

| | Open Skydive 0.4.0 | FreeDive 0.7.0 |
| --- | --- | --- |
| 打开就是悬浮小条，没有设置窗口 | — | ✓ |
| 一行命令接入 AI 智能体，无需下载源码 | — | ✓ |
| 深色界面 | — | ✓ |
| Mac 上读取屏幕文字无需额外程序 | — | ✓ |
| 一次同意整个步骤列表，发送、删除、付款和密码仍单独询问 | — | ✓ |
| Mac · Apple 芯片安装包 | ✓ | ✓ |
| Mac · Intel 安装包 | — | ✓ |
| Windows · x64 安装包 | ✓ | ✓ |
| Windows · Arm 安装包 | — | ✓ |
| Linux · x64（Debian 包和便携版） | ✓ | ✓ |
| Linux · Arm64（Debian 包和便携版） | — | ✓ |
| 一条命令构建任意安装包 | — | ✓ |
| 自动构建全部六个平台的发布版 | — | ✓ |
| 在 Linux x64、Linux Arm64、macOS 和 Windows 上运行测试 | — | ✓ |
| 发布前在真实的 Windows、Mac 和 Linux 机器上试装安装包 | — | ✓ |

FreeDive 以 0.4.0 版为起点，Open Skydive 此后又发布了更新的版本。

- **用小条代替窗口。** FreeDive 停在屏幕底部，只在使用时展开，显示你的语音、每一步操作和点击前的确认。第一次打开不需要做任何选择。
- **深色界面。** 小条、卡片和练习窗口始终是深色，不受系统设置影响。小条在任何壁纸上都清楚。

  <img src="docs/media/dark.jpg" width="720" alt="FreeDive 练习窗口的深色界面">

- **操作日常软件更顺畅。** 录制 Writer 演示时发现并修复：
  - **鼠标下的菜单项。** 鼠标悬停会改变菜单项的颜色，点击前的 OCR 复核因此读不出文字。现在 FreeDive 会把那一小块放大、转成灰度后重新读取。
  - **会打开新窗口的快捷键。** 说“press control S, then type rooftop party”时，保存对话框抢走焦点，输入会被拒绝。现在 FreeDive 会等焦点稳定后再输入到新对话框。
  - **快捷键说到一半停顿。** 语音识别可能把“press control … S”切成两句，导致单独执行“press control”。现在会合并成一句，本地模式不用 API 密钥也一样。
- **在 Mac 上操作设计软件。** 打开 macOS 辅助功能读取（`FREEDIVE_ACCESSIBILITY=1`）录制 Figma 演示时发现并修复：
  - **按名字找到 Figma 的控件。** Figma 和其他 Electron 应用一样，在读屏软件请求之前只向辅助功能接口提供窗口外框。现在 FreeDive 会主动请求；Figma 把字段命名为“Font size: 12 px”时，“click font size”也能找到它。
  - **工具快捷键和读出来的数字。** “Press F”“press T”可以切换工具。语音识别会把数字写成英文单词，现在“click five hundred, seven hundred”和“type forty”都会变成数字。
  - **列表展开时优先点列表项。** 字体样式列表展开后，“click bold”点的是列表里的选项，而不是输入框里显示的当前值。
  - **程序坞或台前调度变化时不再中断控制。** 现在只有屏幕尺寸、缩放或旋转真正变化，或锁屏时，才会结束桌面控制。
- **任意 AI 模型，或不用 AI。** 不接 AI 也能用，内置指令包括“点击 保存”“向下滚动”“新建标签页”等。更复杂的任务，点小条上的降落伞，再点 **添加**，粘贴一个密钥即可，支持 OpenAI、Anthropic、Gemini、DeepSeek、OpenRouter 和其他兼容服务。Ollama 和 LM Studio 在你自己的电脑上运行模型，免费且不离开本机。
- **接入你的 AI 应用。** 可以用[一行命令](#agents)，也可以在小条里一键添加 Claude Code、Claude Desktop、Cursor、ChatGPT 与 Codex、VS Code 和 Gemini CLI。配置里不含密码，一个开关即可断开所有应用。
- **Open Skydive 的配置照常可用。** `.env` 或启动脚本里的 `SKYDIVE_*` 设置仍会读取，已下载的语音包会直接复用，无需重新下载。
- **MCP 工具改名**，由 `skydive_*` 改为 `freedive_*`。如果智能体提示词里写了工具名，请同步更新。[MCP 指南](docs/mcp.md)
- **新名称和图标。** 完整列表见[更新记录](CHANGELOG.md)。

<a id="first-run"></a>

## 第一次使用，在 Writer 里写一段文字

需要[桌面版](#download)、免费的 [LibreOffice](https://zh-cn.libreoffice.org/download/) 和英文菜单。Windows 和 Linux 还需要带英文数据的 [Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html) 来读取屏幕文字，Mac 自带这项功能。无需 API 密钥。在 Linux X11 上效果最好，macOS 和 Windows 的桌面控制仍在实验阶段。

1. 打开 FreeDive。屏幕底部会出现小条，上方有一张小卡片。在 **语音输入** 处点 **下载 · 134 MB**，获取离线语音包。
2. 在 Writer 新建文档，点一下页面。
3. 按 **Alt+空格**（Mac 上是 Option+空格）或点击小条，依次说出[上面表格](#workflows)里的四句英文，每次一句。每一步核对后点 **确认执行**。在 Mac 上，“control S”会按 Command+S。
4. 核对 **Friday rooftop party** 是否为标题样式，以及“文档”文件夹里的 `rooftop party.odt`。

在 Mac 上，FreeDive 需要“辅助功能”和“录屏”权限。缺少时小条会提示，并提供按钮打开对应的设置页面。

键盘输入会发到当前焦点窗口，请让 Writer 保持在前台。移动鼠标可暂停，按 **Esc** 停止。

**不想安装？** [在线画布](https://lusknchars.github.io/free-dive/free-dive.html)在任何浏览器里都能用，无需账号、密钥或语音包。点 **♫ 夜航现场 → 海报**，输入 `把海报底色换成奶油黄，日期改到8月24日，把 ALL NIGHT 贴纸贴到唱片上`。

<a id="download"></a>

## 下载安装

在 [Releases 页面](https://github.com/lusknchars/free-dive/releases) 下载适合你电脑的文件。每个版本都附带 `SHA256SUMS.txt`，可用来核对下载是否完整。

| 你的电脑 | 文件 | 说明 |
| --- | --- | --- |
| Mac · Apple 芯片（M1 及更新） | `FreeDive-<版本>-mac-arm64.dmg` 或 `.pkg` | 未经 Apple 公证。第一次尝试打开后，在 **系统设置 → 隐私与安全性** 中点 **仍要打开**。[步骤](docs/packaging.md#mac-first-launch) |
| Mac · Intel | `FreeDive-<版本>-mac-x64.dmg` 或 `.pkg` | 同上。 |
| Windows · x64 | `FreeDive-<版本>-windows-x64.exe` | 安装到当前用户目录。未签名，SmartScreen 可能要求确认。 |
| Windows · Arm | `FreeDive-<版本>-windows-arm64.exe` | 骁龙等 Arm 电脑的原生版本。 |
| Linux · x64 | `free-dive_<版本>_amd64.deb` 或 `free-dive-linux-x64.tar.gz` | Debian、Ubuntu 安装包，或适用于其他发行版的便携版。 |
| Linux · Arm64 | `free-dive_<版本>_arm64.deb` 或 `free-dive-linux-arm64.tar.gz` | 同上，适用于树莓派 5 和 Arm 笔记本。 |

Linux 上控制桌面需要 X11，Wayland 下可以使用练习画布，或[切换到 X11 会话](docs/packaging.md#linux-on-wayland)。快捷键、OCR 语言等选项可写在可选的[设置文件](docs/packaging.md#settings-file)中。macOS 和 Windows 的桌面控制仍属实验功能，每一步确认前请先核对。设置里的 **只标注，不操作** 只在屏幕上画标注，从不点击。[安装、更新、校验与测试范围](docs/packaging.md)

<a id="local"></a>

### 安装后，试一次不需要密钥的桌面操作

1. 下载[徒步手册](docs/field-guide-zh.html?raw=true)，用浏览器打开，放在主屏。
2. 点一下网页，再按 **Control+空格**，光标会进入小条。
3. 输入 `查找，然后输入“日落山脊”`，按 Enter 并逐步确认。你会看到出发时间 **17:40**。

想让 FreeDive 只在屏幕的某个区域内工作，点降落伞，再选 **全部设置 → 框选工作区**。

<a id="build"></a>

## 从源码运行

在有图形界面的电脑上安装 [Node.js](https://nodejs.org) 22.12 或更高版本和 npm，再运行以下命令。

```sh
git clone https://github.com/lusknchars/free-dive.git
cd free-dive
npm ci
npx install-electron
npm start
```

**录制 Writer 演示**　用 Docker 运行 `tools/demo/voice.sh` 和 `tools/demo/record-writer.sh`。Figma 演示在 Mac 上用 `tools/demo-figma.mjs` 录制。[录制说明](tools/demo/README.md)

**使用视觉模型**

1. **添加模型**　点小条上的降落伞，再点 **添加**，粘贴密钥。想在自己的电脑上运行模型，选 **Ollama、LM Studio 或其他服务**。
2. **选择共享范围**　先关闭敏感窗口。接入模型后，FreeDive 工作时会把整个主屏的截图发给它。想少分享一些，选 **全部设置 → 框选工作区**。
3. **下指令**　点击小条说话，或直接打字。先试试 `圈出搜索框`。

FreeDive 默认使用 **单脑**，由一个模型规划每一步。**双脑** 默认还会把工作区截图和语音转写发给 Valen，核对意图、点击位置和操作结果。

**接管与退出**　点击前核对位置，键盘输入会发到当前焦点窗口。移动鼠标暂停。按一次 **Esc** 中断当前任务，一秒内按两次 **Esc** 收起 FreeDive。

<a id="privacy"></a>

**数据与费用**　使用视觉模型时，服务商会收到截图、指令、转写片段和近期操作，可能计费。若开启提前定位，打开麦克风时就会向 DeepSeek 发送一张主屏截图。[模型配置、权限与排障](docs/getting-started.zh-CN.md) · [环境变量](.env.example)

**自己构建安装包**　`npm run package:installer -- <目标>` 一次构建一个安装包，例如 `darwin-x64` 或 `win32-arm64`。脚本会自动下载并校验目标平台所需的文件。[构建指南](docs/packaging.md#build-from-source)

## 开发

- [AI 应用与 MCP](docs/mcp.md) · [测试](docs/testing.md) · [性能实测](docs/performance.md) · [构建安装包](docs/packaging.md#build-from-source) · [更新记录](CHANGELOG.md)
- 双脑模式默认把核对请求发给在线的 [Valen-Decision](https://github.com/Valen-Team/Valen) 服务。想改用其他服务器，见[环境变量](.env.example)。

## 致谢

FreeDive 由 [lusknchars](https://github.com/lusknchars) 维护。它是 Open Skydive 的修改版本，依据 Apache 2.0 许可证使用，与 OpenAI 无隶属关系。详见 [NOTICE](NOTICE)。

**使用的开源项目**　[Electron](https://www.electronjs.org/) · 离线语音识别 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) · Windows 和 Linux 上的 OCR [Tesseract](https://github.com/tesseract-ocr/tesseract) · 原生输入 [Koffi](https://koffi.dev/)。

**Writer 演示**使用 [LibreOffice](https://www.libreoffice.org/) 录制，语音来自 [Piper](https://github.com/rhasspy/piper)（`en_US-ljspeech-high`），基于公有领域的 [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/) 训练。

**Figma 演示**在 [Figma](https://www.figma.com/) 桌面版中录制，使用同一个语音。Figma 是 Figma, Inc. 的商标，FreeDive 与 Figma 没有关联。

[技术观察与局限](docs/observations.md) · [Apache 2.0 许可证](LICENSE) · [NOTICE](NOTICE)
