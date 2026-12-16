<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.svg">
    <img src="docs/media/wordmark.svg" width="390" alt="Open Skydive">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/Valen-Team/open-skydive/releases/latest"><img src="https://img.shields.io/github/v/release/Valen-Team/open-skydive?style=flat&amp;color=3964FE&amp;labelColor=1E232C" alt="最新版本"></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-3964FE?style=flat&amp;labelColor=1E232C" alt="macOS、Windows、Linux"></a>
  <a href="https://github.com/Valen-Team/open-skydive/actions/workflows/ci.yml"><img src="https://github.com/Valen-Team/open-skydive/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-555555?style=flat&amp;labelColor=1E232C" alt="Apache 2.0"></a>
</p>

<p align="center"><b>边说边操作，随时接管桌面。</b><br>用中文或英文控制桌面，也可以打字。语音在本机识别，点击前由你确认。</p>

<p align="center"><a href="README.md">English</a> · <b>简体中文</b>　<a href="#first-run">第一次使用</a> · <a href="#download">下载安装</a> · <a href="#build">运行新版</a> · <a href="docs/getting-started.zh-CN.md">图文指南</a> · <a href="#mcp">MCP</a></p>

<a id="workflows"></a>
<p align="center">
  <a href="docs/moon-beat/moon-beat.mp4?raw=true"><img src="docs/moon-beat/preview.gif" width="672" alt="给旋律加上鼓点和贝斯，在 Excalidraw 修改演出海报，再换成三个连座"></a>
  <br><strong>MOON BEAT · 加鼓点、改海报，再给临时加入的朋友换个座</strong>
  <br><a href="docs/moon-beat/moon-beat.mp4?raw=true"><b>▶ 有声合辑 · 35 秒</b></a> &nbsp;·&nbsp; <a href="docs/moon-beat/README.md#zh">原速分段与素材</a>
  <br><sub>桌面实录剪辑 · 编曲和模拟选座使用合成中文语音 · 海报编辑由脚本提交指令</sub>
</p>

## 全程语音操作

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

两段均为 Linux X11 原速实录。Open Skydive 在本机识别英文合成语音，用 OCR 定位菜单。录制时由脚本核对并批准动作，日常使用时由你确认。

[按时间查看全部 24 条口令](docs/examples/voice-commands.md) · [跟着视频操作](docs/getting-started.zh-CN.md#demos)

<a id="first-run"></a>

## 第一次使用，先改一张海报

1. 打开[在线画布](https://valen-team.github.io/open-skydive/demo/)或[下载离线 HTML](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/open-skydive.html)。无需账号、密钥、语音包或桌面权限。
2. 点 **♫ 夜航现场 → 海报**，粘贴下面的指令，按 **Enter**。

   ```text
   把海报底色换成奶油黄，日期改到8月24日，把 ALL NIGHT 贴纸贴到唱片上
   ```

3. 核对黄色底色、**08.24** 和唱片上的贴纸。点 **导出**，保存可编辑的海报。

画布只操作页面内的内容。要操作其他窗口，安装桌面版或运行新版源码。

<a id="download"></a>

## 下载安装

**v0.4.0 安装版** 打开后进入练习画布。要复现两段全语音实录，或使用单脑、双脑模式，请[运行新版源码](#build)。

| 平台 | 下载 v0.4.0 | 安装和验证范围 |
| --- | --- | --- |
| macOS · Apple 芯片 | [DMG](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/Open-Skydive-0.4.0-mac-arm64.dmg) · [PKG](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/Open-Skydive-0.4.0-mac-arm64.pkg) | 将应用拖入「应用程序」或运行安装器，任选一种。应用只有临时签名，未经 Apple 公证。 |
| Windows · x64 | [EXE](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/Open-Skydive-0.4.0-windows-x64.exe) | 安装到当前用户目录。未签名，已核对安装包内容和 x64 组件，尚未在 Windows 实机运行。 |
| Linux · x64 | [Debian / Ubuntu](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/open-skydive_0.4.0_amd64.deb) · [便携版](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/open-skydive-linux-x64.tar.gz) | 未签名。控制桌面需要 X11。Wayland 下可以使用练习画布。 |

[SHA-256 校验和](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/SHA256SUMS.txt) · [安装、签名与测试范围](docs/packaging.md) · [其他版本](https://github.com/Valen-Team/open-skydive/releases)

<a id="local"></a>

### 安装后，试一次不需要密钥的桌面操作

1. 下载[徒步手册](docs/field-guide-zh.html?raw=true)，用浏览器打开。在应用画布点 **控制电脑 → 框选工作区**，框住网页。
2. 选 **本地指令**，关闭 **只标注，不操作**，点 **开启主屏控制**。
3. 点击网页让它获得焦点。在浮动条输入 `查找，然后输入“日落山脊”`，按 Enter 并逐步确认。你会看到出发时间 **17:40**。

<a id="build"></a>

## 运行新版，复现桌面演示

在有图形界面的电脑上安装 Node.js 22.12 或更高版本和 npm，再运行以下命令。macOS 和 Windows 的桌面控制仍属实验功能。

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

**复现 PPT 和 JupyterLab**　从练习画布进入 **控制电脑**，选 **本地指令** 并启用 **本地文字定位**。准备好语音包、英文菜单和 Tesseract 英文数据即可，无需 API 密钥。[分步操作](docs/getting-started.zh-CN.md#demos)

**使用视觉模型**

1. **选模式**　先选 **单脑**，填写 DeepSeek API 密钥。**双脑** 默认还会把工作区截图和语音转写发给 Valen，核对意图、点击位置和操作结果。
2. **选范围**　先关闭敏感窗口。点 **允许截图并开启桌面控制** 会共享整个主屏。只想分享某个区域，请改从 **更多设置 → 模型连接** 填写密钥，再框选工作区。
3. **下指令**　可以直接打字。想用语音，先下载约 134 MB 的中英文语音包，再点麦克风。让目标窗口获得焦点，先试试 `圈出搜索框`。

**接管与退出**　点击前核对位置，键盘输入会发到当前焦点窗口。移动鼠标暂停。新版按一次 **Esc** 中断当前任务，一秒内按两次 **Esc** 退出桌面控制。

<a id="privacy"></a>

**数据与费用**　使用视觉模型时，服务商会收到截图、指令、转写片段和近期操作，可能计费。若开启提前定位，打开麦克风时就会向 DeepSeek 发送一张主屏截图。[模型配置、权限与排障](docs/getting-started.zh-CN.md) · [环境变量](.env.example)

<a id="mcp"></a>

## 开发与集成

- [用 MCP 接入 Claude Code、Codex 或 Cursor](docs/mcp.md) · [测试](docs/testing.md) · [性能实测](docs/performance.md) · [构建安装包](docs/packaging.md#build-from-source)
- [项目文档](https://valen-team.github.io/zh-Hans/open-skydive/) · [Hugging Face](https://huggingface.co/spaces/Valen-Team/Open-Skydive?lang=zh) · [Valen-Decision](https://github.com/Valen-Team/Valen) · [Roller](https://github.com/Valen-Team/Roller)

Open Skydive 是 [Valen Team](https://github.com/Valen-Team) 独立开发的 [OpenAI Skydive](https://openai.com/index/meet-skydive/) 开源替代方案，与 OpenAI 无隶属关系。[技术观察与局限](docs/observations.md) · [Apache 2.0 许可证](LICENSE)

## 社区交流

### 加入微信群

欢迎扫码加入 **Open Skydive 交流群**！分享你用语音完成的桌面操作、交流使用技巧，或告诉我们你希望下一个版本支持什么。

<p align="center">
  <a href="docs/media/wechat-group.png"><img src="docs/media/wechat-group-compact.svg" width="172" height="172" alt="用微信扫码加入 Open Skydive 交流群"></a>
  <br><sub>请在 2026 年 12 月 22 日前扫码。若已过期，欢迎在 <a href="https://github.com/Valen-Team/open-skydive/issues">Issues</a> 留言提醒我们更新。</sub>
</p>

### 贡献者

感谢每一位为 Open Skydive 编写代码、完善文档和测试桌面操作的朋友！[查看全部贡献者](https://github.com/Valen-Team/open-skydive/graphs/contributors)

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
