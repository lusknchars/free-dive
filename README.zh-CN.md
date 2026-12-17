<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.svg">
    <img src="docs/media/wordmark.svg" width="300" alt="FreeDive">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/lusknchars/free-dive/releases"><img src="https://img.shields.io/github/v/release/lusknchars/free-dive?include_prereleases&amp;style=flat&amp;color=ff6b4a&amp;labelColor=1E232C" alt="最新版本"></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-c2407a?style=flat&amp;labelColor=1E232C" alt="macOS、Windows 和 Linux"></a>
  <a href="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml"><img src="https://github.com/lusknchars/free-dive/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-555555?style=flat&amp;labelColor=1E232C" alt="Apache 2.0"></a>
</p>

<p align="center"><b>边说边操作，随时接管桌面。</b><br>用中文或英文控制桌面，也可以打字。语音在本机识别，点击前由你确认。</p>

<p align="center"><a href="README.md">English</a> · <b>简体中文</b>　<a href="#first-run">第一次使用</a> · <a href="#download">下载安装</a> · <a href="#build">从源码运行</a> · <a href="docs/getting-started.zh-CN.md">图文指南</a> · <a href="#mcp">MCP</a></p>

> **FreeDive 是 [Open Skydive](https://github.com/Valen-Team/open-skydive)（Valen Team 出品）的社区分支。** 保留 Open Skydive 的全部功能，并为常见桌面提供安装包：Intel 与 Apple 芯片 Mac、x64 与 Arm 版 Windows、x64 与 Arm64 版 Linux。[查看改动](#whats-different)

<a id="workflows"></a>
<p align="center">
  <a href="docs/media/freedive-writer.mp4?raw=true"><img src="docs/media/freedive-writer.gif" width="720" alt="FreeDive 用语音在 LibreOffice Writer 中写一份聚会邀请，设置标题样式并保存文件"></a>
  <br><strong>用语音在 LibreOffice Writer 里写文档、设样式、存文件</strong>
  <br><a href="docs/media/freedive-writer.mp4?raw=true"><b>▶ 有声视频 · 55 秒</b></a>
  <br><sub>Linux X11 原速实录，一次连续完成 · 开源合成语音 · 由脚本点击确认</sub>
</p>

## 直接操作你常用的软件

FreeDive 能操作普通桌面软件，不需要专门的画布或插件。视频里它在 LibreOffice Writer（兼容 Word 的免费文字处理软件）中写了一份聚会邀请。录制使用英文语音和英文菜单：

| 你说 | FreeDive 做 |
| --- | --- |
| “Type Friday rooftop party, then click styles, then click title.” | 输入标题，打开 **Styles（样式）** 菜单并选 **Title（标题）**。 |
| “Press enter, then type June twentieth at seven, on the roof deck.” | 换行并输入日期。 |
| “Press enter, then type bring a snack and a friend.” | 输入最后一行。 |
| “Press control S, then press backspace, then type rooftop party, then press enter.” | 打开 **保存** 对话框，删掉默认文件名，输入新文件名并保存。 |

**真实的部分**：本地语音模型通过麦克风听每句话，本地指令解析器把它拆成步骤，本地 OCR（读取屏幕文字）找到 **Styles** 和 **Title**，再用真实的键盘和鼠标输入完成操作。录完后脚本打开保存的 `rooftop party.odt`，核对了标题样式和三行文字。**安排好的部分**：语音是合成的（开源 [Piper](https://github.com/rhasspy/piper) 语音，基于公有领域的 [LJSpeech](https://keithito.com/LJ-Speech-Dataset/) 录音训练），每一步由脚本点 **确认执行**，录制用的桌面把菜单项间距调宽了一点，方便 OCR 逐个识别。我们录了几遍，选了一遍干净的。全程没有用 API 密钥，语音识别和 OCR 都在本机运行。[自己录一遍](tools/demo/README.md)

<details>
<summary><b>Open Skydive 的更多演示</b>：编曲和海报、Impress 幻灯片、JupyterLab 图表</summary>
<br>
<p align="center">
  <a href="docs/moon-beat/moon-beat.mp4?raw=true"><img src="docs/moon-beat/preview.gif" width="672" alt="给旋律加上鼓点和贝斯，在 Excalidraw 修改演出海报，再换成三个连座"></a>
  <br><strong>MOON BEAT · 加鼓点、改海报，再给临时加入的朋友换个座</strong>
  <br><a href="docs/moon-beat/moon-beat.mp4?raw=true"><b>▶ 有声合辑 · 35 秒</b></a> &nbsp;·&nbsp; <a href="docs/moon-beat/README.md#zh">原速分段与素材</a>
  <br><sub>Open Skydive 团队录制的桌面实录剪辑 · 编曲和模拟选座使用合成中文语音 · 海报编辑由脚本提交指令</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/media/impress-voice.mp4?raw=true"><img src="docs/media/impress-voice.gif" width="440" alt="在 LibreOffice Impress 中口述标题、重排照片并放映演示文稿"></a>
      <br><a href="docs/media/impress-voice.mp4?raw=true"><strong>▶ PPT 编辑 · 94 秒</strong></a>
      <br><sub>17 条口令 · 37 个动作</sub>
      <p>在 Impress 口述四页标题，重排照片，保存后逐页放映。</p>
      <a href="docs/examples/Studio.pptx?raw=true">下载原稿</a> · <a href="docs/examples/Chasing-light.pptx?raw=true">查看成稿</a>
    </td>
    <td width="50%" valign="top">
      <a href="docs/media/jupyter-voice.mp4?raw=true"><img src="docs/media/jupyter-voice.gif" width="440" alt="在 JupyterLab 逐格运行代码，导出苹果与微软的股价对比图表"></a>
      <br><a href="docs/media/jupyter-voice.mp4?raw=true"><strong>▶ 股价分析 · 67 秒</strong></a>
      <br><sub>7 条口令 · 21 个动作</sub>
      <p>在 JupyterLab 逐格运行代码，导出苹果与微软 22 年的股价对比图。</p>
      <a href="docs/examples/Study.ipynb?raw=true">Notebook</a> · <a href="docs/examples/Report.html?raw=true">报告</a>
    </td>
  </tr>
</table>

以上由 Open Skydive 团队在 Linux X11 原速录制，使用英文合成语音和本地 OCR，由脚本批准动作。[按时间查看全部 24 条口令](docs/examples/voice-commands.md) · [跟着视频操作](docs/getting-started.zh-CN.md#demos)

</details>

<a id="whats-different"></a>

## 与 Open Skydive 的区别

| | Open Skydive 0.4.0 | FreeDive 0.5.0 |
| --- | --- | --- |
| Mac · Apple 芯片安装包 | ✓ | ✓ |
| Mac · Intel 安装包 | — | ✓ |
| Windows · x64 安装包 | ✓ | ✓ |
| Windows · Arm 安装包 | — | ✓ |
| Linux · x64（Debian 包和便携版） | ✓ | ✓ |
| Linux · Arm64（Debian 包和便携版） | — | ✓ |
| 一条命令构建任意安装包 | — | ✓ |
| 自动构建全部六个平台的发布版 | — | ✓ |
| 在 Linux x64、Linux Arm64 和 macOS 上运行测试 | — | ✓ |

- **操作日常软件更顺畅。** 录制 Writer 演示时发现并修复：
  - **鼠标下的菜单项。** 鼠标悬停会改变菜单项的颜色，点击前的 OCR 复核因此读不出文字。现在 FreeDive 会把那一小块放大、转成灰度后重新读取。
  - **会打开新窗口的快捷键。** 说“press control S, then type rooftop party”时，保存对话框抢走焦点，输入会被拒绝。现在 FreeDive 会等焦点稳定后再输入到新对话框。
  - **快捷键说到一半停顿。** 语音识别可能把“press control … S”切成两句，导致单独执行“press control”。现在会合并成一句，本地模式不用 API 密钥也一样。
- **原有配置照常可用。** `.env` 或启动脚本里的 `SKYDIVE_*` 设置仍会读取，已下载的语音包会直接复用，无需重新下载。
- **MCP 工具改名**，由 `skydive_*` 改为 `freedive_*`。如果智能体提示词里写了工具名，请同步更新。[MCP 指南](docs/mcp.md)
- **新名称和图标。** 完整列表见[更新记录](CHANGELOG.md)。

<a id="first-run"></a>

## 第一次使用，在 Writer 里写一段文字

需要[桌面版](#download)、免费的 [LibreOffice](https://zh-cn.libreoffice.org/download/)、带英文数据的 [Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html)（用于 OCR）和英文菜单。无需 API 密钥。在 Linux X11 上效果最好，macOS 和 Windows 的桌面控制仍在实验阶段。

1. 打开 FreeDive，下载约 134 MB 的离线语音包。
2. 进入练习画布，点 **控制电脑**。选 **本地指令**，打开 **本地文字定位**，关闭 **只标注，不操作**，再点 **开启主屏控制**。
3. 在 Writer 新建文档，点一下页面，然后点 FreeDive 浮动条上的麦克风。
4. 依次说出[上面表格](#workflows)里的四句英文。每一步核对后点 **确认执行**。在 Mac 上，“control S”会按 Command+S。
5. 核对 **Friday rooftop party** 是否为标题样式，以及“文档”文件夹里的 `rooftop party.odt`。

键盘输入会发到当前焦点窗口，请让 Writer 保持在前台。移动鼠标可暂停，按 **Esc** 停止。

**不想安装？** [在线画布](https://lusknchars.github.io/free-dive/free-dive.html)在任何浏览器里都能用，无需账号、密钥或语音包。点 **♫ 夜航现场 → 海报**，输入 `把海报底色换成奶油黄，日期改到8月24日，把 ALL NIGHT 贴纸贴到唱片上`。

<a id="download"></a>

## 下载安装

在 [Releases 页面](https://github.com/lusknchars/free-dive/releases) 下载适合你电脑的文件。每个版本都附带 `SHA256SUMS.txt`，可用来核对下载是否完整。

| 你的电脑 | 文件 | 说明 |
| --- | --- | --- |
| Mac · Apple 芯片（M1 及更新） | `FreeDive-<版本>-mac-arm64.dmg` 或 `.pkg` | 仅临时签名，未经 Apple 公证。首次打开请 **右键 → 打开**。 |
| Mac · Intel | `FreeDive-<版本>-mac-x64.dmg` 或 `.pkg` | 同上。 |
| Windows · x64 | `FreeDive-<版本>-windows-x64.exe` | 安装到当前用户目录。未签名，SmartScreen 可能要求确认。 |
| Windows · Arm | `FreeDive-<版本>-windows-arm64.exe` | 骁龙等 Arm 电脑的原生版本。 |
| Linux · x64 | `free-dive_<版本>_amd64.deb` 或 `free-dive-linux-x64.tar.gz` | Debian、Ubuntu 安装包，或适用于其他发行版的便携版。 |
| Linux · Arm64 | `free-dive_<版本>_arm64.deb` 或 `free-dive-linux-arm64.tar.gz` | 同上，适用于树莓派 5 和 Arm 笔记本。 |

Linux 上控制桌面需要 X11，Wayland 下可以使用练习画布，或[切换到 X11 会话](docs/packaging.md#linux-on-wayland)。快捷键、OCR 语言等选项可写在可选的[设置文件](docs/packaging.md#settings-file)中。macOS 和 Windows 的桌面控制仍属实验功能，请先从 **只标注，不操作** 开始。[安装、校验与测试范围](docs/packaging.md)

<a id="local"></a>

### 安装后，试一次不需要密钥的桌面操作

1. 下载[徒步手册](docs/field-guide-zh.html?raw=true)，用浏览器打开。在应用画布点 **控制电脑 → 框选工作区**，框住网页。
2. 选 **本地指令**，关闭 **只标注，不操作**，点 **开启主屏控制**。
3. 点击网页让它获得焦点。在浮动条输入 `查找，然后输入“日落山脊”`，按 Enter 并逐步确认。你会看到出发时间 **17:40**。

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

**录制 Writer 演示**　用 Docker 运行 `tools/demo/voice.sh` 和 `tools/demo/record-writer.sh`。[录制说明](tools/demo/README.md)

**复现 PPT 和 JupyterLab**　从练习画布进入 **控制电脑**，选 **本地指令** 并启用 **本地文字定位**。准备好语音包、英文菜单和 Tesseract 英文数据即可，无需 API 密钥。[分步操作](docs/getting-started.zh-CN.md#demos)

**使用视觉模型**

1. **选模式**　先选 **单脑**，填写 DeepSeek API 密钥。**双脑** 默认还会把工作区截图和语音转写发给 Valen，核对意图、点击位置和操作结果。
2. **选范围**　先关闭敏感窗口。点 **允许截图并开启桌面控制** 会共享整个主屏。只想分享某个区域，请改从 **更多设置 → 模型连接** 填写密钥，再框选工作区。
3. **下指令**　可以直接打字。想用语音，先下载约 134 MB 的中英文语音包，再点麦克风。让目标窗口获得焦点，先试试 `圈出搜索框`。

**接管与退出**　点击前核对位置，键盘输入会发到当前焦点窗口。移动鼠标暂停。按一次 **Esc** 中断当前任务，一秒内按两次 **Esc** 退出桌面控制。

<a id="privacy"></a>

**数据与费用**　使用视觉模型时，服务商会收到截图、指令、转写片段和近期操作，可能计费。若开启提前定位，打开麦克风时就会向 DeepSeek 发送一张主屏截图。[模型配置、权限与排障](docs/getting-started.zh-CN.md) · [环境变量](.env.example)

**自己构建安装包**　`npm run package:installer -- <目标>` 一次构建一个安装包，例如 `darwin-x64` 或 `win32-arm64`。脚本会自动下载并校验目标平台所需的文件。[构建指南](docs/packaging.md#build-from-source)

<a id="mcp"></a>

## 开发与集成

- [用 MCP 接入 Claude Code、Codex 或 Cursor](docs/mcp.md) · [测试](docs/testing.md) · [性能实测](docs/performance.md) · [构建安装包](docs/packaging.md#build-from-source) · [更新记录](CHANGELOG.md)
- 双脑模式使用 Valen Team 的 [Valen-Decision](https://github.com/Valen-Team/Valen)。另见 [Roller](https://github.com/Valen-Team/Roller)。

## 致谢

FreeDive 由 [lusknchars](https://github.com/lusknchars) 维护。

它基于 [Open Skydive](https://github.com/Valen-Team/open-skydive) 开发。Open Skydive 是 [Valen Team](https://github.com/Valen-Team) 打造的 [OpenAI Skydive](https://openai.com/index/meet-skydive/) 独立开源替代方案。FreeDive 与 Valen Team 和 OpenAI 均无隶属关系。感谢 Open Skydive 的各位贡献者，这个分支延续了你们的工作：

<table>
  <tr>
    <td align="center"><a href="https://github.com/Liuziyu77"><img src="https://github.com/Liuziyu77.png?size=128" width="64" height="64" alt="Liuziyu77"><br><sub><b>Liuziyu77</b></sub></a></td>
    <td align="center"><a href="https://github.com/SYuan03"><img src="https://github.com/SYuan03.png?size=128" width="64" height="64" alt="SYuan03"><br><sub><b>SYuan03</b></sub></a></td>
    <td align="center"><a href="https://github.com/yuhangzang"><img src="https://github.com/yuhangzang.png?size=128" width="64" height="64" alt="yuhangzang"><br><sub><b>yuhangzang</b></sub></a></td>
    <td align="center"><a href="https://github.com/caseclose"><img src="https://github.com/caseclose.png?size=128" width="64" height="64" alt="caseclose"><br><sub><b>caseclose</b></sub></a></td>
    <td align="center"><a href="https://github.com/qiaowoo"><img src="https://github.com/qiaowoo.png?size=128" width="64" height="64" alt="qiaowoo"><br><sub><b>qiaowoo</b></sub></a></td>
    <td align="center"><a href="https://github.com/cbbtoagi"><img src="https://github.com/cbbtoagi.png?size=128" width="64" height="64" alt="cbbtoagi"><br><sub><b>cbbtoagi</b></sub></a></td>
  </tr>
</table>

**使用的开源项目**　[Electron](https://www.electronjs.org/) · 离线语音识别 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) · OCR [Tesseract](https://github.com/tesseract-ocr/tesseract) · 原生输入 [Koffi](https://koffi.dev/) · 双脑核对 [Valen](https://github.com/Valen-Team/Valen)。

**Writer 演示**使用 [LibreOffice](https://www.libreoffice.org/) 录制，语音来自 [Piper](https://github.com/rhasspy/piper)（`en_US-ljspeech-high`），基于公有领域的 [LJ Speech Dataset](https://keithito.com/LJ-Speech-Dataset/) 训练。

[技术观察与局限](docs/observations.md) · [Apache 2.0 许可证](LICENSE) · [NOTICE](NOTICE)
