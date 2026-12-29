<div align="center">

# Codex Borealis

**为 OpenAI Codex 桌面端打造的陶瓷哑光 4×2 画室主题、WebGL2 极光丝绒球、可交互 3D 摆件与实时额度面板。**

[![Version](https://img.shields.io/badge/version-1.0.0-c25e28?style=flat-square)](./package.json)
[![License: GPL-3.0-only](https://img.shields.io/badge/license-GPL--3.0--only-2b76a8?style=flat-square)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-自动检测%2022%2B-16775f?style=flat-square)](#快速开始)
[![Dependencies](https://img.shields.io/badge/npm-0%20运行时依赖-7552ac?style=flat-square)](./package.json)
[![Platform](https://img.shields.io/badge/平台-Windows-3159f4?style=flat-square)](#快速开始)

[English](./README.md) · **简体中文**

<br />

<img src="./docs/media/hero-demo.webp" alt="Codex Borealis 动态演示，3D 极光丝绒球、陶瓷摆件、圆波切换 4x2 昼夜配色与 7 天热力图" width="920" />

</div>

> [**下载 Windows 安装器**](https://github.com/TsunamiFisher/codex-borealis/releases/download/v1.0.0/Codex-Borealis-1.0.0-Setup.exe) · [**便携版 ZIP**](https://github.com/TsunamiFisher/codex-borealis/releases/download/v1.0.0/Codex-Borealis-1.0.0-Windows.zip) · [校验文件与发布说明](https://github.com/TsunamiFisher/codex-borealis/releases/tag/v1.0.0) · [快速开始](#快速开始) · [更新记录](./CHANGELOG.md)
>
> 首次使用推荐安装器，默认登录自启，可取消。已使用安装器的用户可直接升级。从旧便携版迁移，请先在旧目录运行 `Stop-Borealis.cmd`。

---

## 核心特性

- **4 × 2 = 8 种昼夜独立画室配色**：暖陶阳光、晴空丁香、冰霜薄荷、深海极光夜，每套配色均可独立切换**浅色 / 深色 / 随画室**，支持从点击处扩散的圆波过渡动画。
- **3D 极光丝绒球 & 纯色流体轻装模式**：自带眼神跟随、打字/发送互动与 4 套球皮材质；也可一键切换为无眼睛、极低占用的**纯色流体**球。
- **5 个可玩 3D 陶瓷挂件**：保留原版 4 个挂件（四芒星、花括号、双环、⌘ 键帽），并新增一体化无缝建模的 **ChatGPT 陶瓷灵感结**；均支持点击弹跳旋转、360° 零重力拖拽，右上角随时一键归位。
- **套餐与实时额度**。额度面板和用量总览显示本机 Codex 提供的套餐，如 Free、Go、Plus 或 Pro。额度周期、积分余额和可重置次数按实际返回的数据展示。未识别的套餐隐藏徽标。
- **多周期热力图**。按**近 7 天分时段、近 30 天、近 26 周**查看会话活动和区间单日峰值。切换时间范围时，账户累计用量保持不变。
- **首页壁纸**。打开「设置 → 壁纸」，可以轮换四套内置背景、选用自己的照片，或浏览本机的 Wallpaper Engine 壁纸库。新用户默认使用原生流光。
- **对话页灵动特效 & 迷你极光发送球**：对话背景支持鼠标避让点阵 + 底部双层柔色流体波浪；输入框右下角升级为原版同款 WebGL2 迷你极光球（闲置自动 0 帧休眠、打字亮起、生成旋转、追加引导变宽药丸）；自带完工彩纸、真实陶瓷点击音效与整点轻音报时。
- **全窗口 & `dot` 深度适配**：侧栏、对话气泡、代码块、7 页设置抽屉及 `dot` 页面全面融入陶瓷色调，深浅色全覆盖。
- **零依赖独立运行 & 与 Codex Prism 和平共存**：无需安装任何 npm 包即可独立使用；如果电脑同时装了 Codex Prism，开启 Borealis 会自动暂停旧 Prism 后台动画，关闭时请求恢复原配色。
- **高刷 / 省电自由切换**：支持**满血高刷（不锁帧）/ 流畅 60 帧 / 省电 30 帧**三档，并可自由开关 18 秒闲置自动休眠。

---

## 界面预览

动图和首页截图在独立测试窗口中运行 Borealis 主题，输入框为模拟界面。额度、Token 用量和会话统计均为虚构示例。

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="./docs/media/preview-home-light.webp" alt="暖陶阳光浅色首页与近 7 天活跃热力图" />
      <br />
      <sub><b>暖陶阳光（浅色）</b> · 5 个 3D 陶瓷摆件与近 7 天活跃脉搏热力图</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="./docs/media/preview-home-dark.webp" alt="深海极光夜与 7 页设置抽屉" />
      <br />
      <sub><b>深海极光夜（深色）</b> · 7 页陶瓷设置抽屉</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="./docs/media/preview-thread-dock.webp" alt="对话页氛围底效、迷你极光发送球与右上角快捷面板" width="840" />
      <br />
      <sub><b>对话页体验</b> · 氛围点阵底波、WebGL2 迷你极光发送球与快捷面板</sub>
    </td>
  </tr>
</table>

---

## 快速开始

**Windows 10 / 11**，需安装 Codex 桌面端。图形工具使用 .NET Framework 4.8。Borealis 会查找 Codex 自带的 Node.js，再尝试系统环境。检测到支持 WebSocket 的 Node.js 22+ 即可使用，无需 Prism、npm 或额外安装运行时。没有兼容版本时，请安装 [Node.js](https://nodejs.org/)。

安装器和启动器暂未进行数字签名，Windows 可能提示发布者未知。请从本仓库下载。在下载目录打开 PowerShell，运行以下命令，将输出与发布页的同名 `.sha256` 文件比较。校验值不一致时请勿运行。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Codex-Borealis-1.0.0-Setup.exe
```

### 推荐使用安装器
1. 在 [Releases](https://github.com/TsunamiFisher/codex-borealis/releases) 下载 `Codex-Borealis-1.0.0-Setup.exe`，核对同版本的 `.sha256` 文件后打开安装器。
2. 确认两项检测均为绿色，选择安装位置和快捷方式。安装仅对当前用户生效。首次安装默认勾选**登录时启动 Codex 和 Borealis**。想手动启动时可取消勾选。升级沿用之前的选择，重新打开安装器可修改设置或卸载。使用同版本安装器修改快捷方式或自启时，当前会话会继续运行。
3. 如果 Codex 是普通启动的，请先保存工作并从托盘完全退出。点击 **启动 Borealis**，之后可通过 **Codex Borealis** 快捷方式启动。已有可用 Prism 连接时可以复用。

<details>
<summary>查看安装器示例</summary>

<img src="./docs/media/setup-zh.png" width="540" alt="中文安装助手，展示 Codex、Node.js 检测结果和可选的登录自启" />

</details>

### 便携版
完整解压 `Codex-Borealis-1.0.0-Windows.zip`，在目录里双击 `Borealis.exe` 或 `Start-Borealis.cmd`。便携版不创建快捷方式或登录启动项。源码用户可运行 `Start-Borealis.cmd`。

### v1.0.0 新特性指南
- **额度预测**：**通用与关于 → 额度预测** 默认开启。最近 30 分钟的额度样本仅存在内存中。至少观察 5 分钟且确认多次消耗后，额度面板会估算剩余时间或提示预计可用到重置。若预计半小时内用尽且早于重置，底栏对应圆点会变成橙色。估算随任务负载变化，数据过期、额度重置或切换账户都会清空趋势。
- **对话发送球状态提示**：生成时发送球显示四瓣柔光，识别到工具执行时显示双色转环，等待确认时显示琥珀色光圈，完成时绿环短暂亮起。具体状态取决于 Codex 桌面端提供的界面标记，请通过原生按钮处理审批。
- **智能闲置省电**：默认 18 秒无操作后，普通对话暂停动效，生成中的对话降低动画帧率；窗口失焦时暂停动效，并遵循系统的减少动态效果设置。
- **登录自启复用**：如果登录时 Codex 已经打开，Borealis 会等待约 20 秒以便复用兼容连接。若仍未连接，请按提示保存工作、从托盘完全退出 Codex，再打开 **Codex Borealis** 快捷方式。

### 更换首页壁纸
- **自动轮换**内置 4 套背景。可手动切换，或按本地时钟每 5 分钟、15 分钟、每小时、每天轮换。选择 1–8 张 JPG、PNG 或 WebP 可替换相册，每张上限 20 MB。只选一张即可固定背景。
- **Wallpaper Engine** 自动只读扫描本机所有 Steam 库盘符中已下载的创意工坊（`431960`）、自定义与内置壁纸，无需启动 Wallpaper Engine 即可在设置面板中按关键词/类型搜索挑选、库内定时轮换或跟随桌面当前壁纸；支持 MP4/WebM 动态视频播放（暂停或闲置时自动休眠）、比例适配（铺满裁切 / 完整柔光补边、居中/偏上/偏下对齐）以及全窗随色联动或轻雾延伸至聊天页，不运行网页脚本、不修改桌面壁纸。
- **场景壁纸** 默认从本地场景包读取高清背景或内嵌视频。静态图不包含原场景特效。若提取出近乎空白的图层，会尝试使用作品预览。打开「优先播放 GIF 预览」可让有 GIF 的场景优先展示动态缩略图，清晰度会降低。GIF 和视频在暂停或闲置时会停下。壁纸取色保留低饱和的明暗变化，单色图沿用原色相。

### 更新、停止与卸载
- 首页设置 → **通用与关于 → 打开更新助手**，或者开始菜单 **Borealis - Updates**。仅在点击「检查更新」后访问公开 GitHub Releases。稳定版跳过预发布版。助手校验安装器大小与 GitHub 公布的 SHA-256，需手动确认打开和安装。没有校验值时仅提供发布页。便携版用户也可手动下载新 ZIP，解压到独立目录。
- 用 `Stop-Borealis.cmd` 或开始菜单 **Borealis - Stop** 停止当前副本。安装版重新运行安装器可更改选项或卸载，原有偏好会保留。便携版请先停止，再移除自己的解压目录。
- 请把私人文件放在程序目录之外。检测到额外文件、内容变化或链接时，安装器会停止操作。升级时先在同一磁盘准备新文件，启动自检失败会尝试恢复旧版。
- 新用户默认 60 FPS、18 秒闲置暂停，整点报时默认关闭。已保存的偏好优先。

### 从源码构建
在 Windows 上使用 PowerShell 7 和系统自带的 .NET Framework 4.8 编译器运行 `pwsh -NoProfile -File ./installer/build.ps1 -Test`。测试需要 PATH 中有 Node.js 22+。生成文件在 `dist/`。可选的 `node tests/ui-smoke.mjs` 使用独立的本机 Edge 空白窗口测试界面。

### 命令行用法

```bash
# 自动启动 Codex 桌面端（或复用已有调试口）并启用 Borealis
node bin/codex-borealis.mjs launch

# 仅启动后台守护并挂载到已开启调试口的 Codex 窗口
node bin/codex-borealis.mjs start

# 停止守护并干净还原原版 Codex / Prism
node bin/codex-borealis.mjs stop

# 重启守护以加载最新代码
node bin/codex-borealis.mjs restart

# 查看运行状态、实时挂载详情与已保存配置
node bin/codex-borealis.mjs status

# 运行内置单元测试
npm test
```

### 常用快捷键与操作
| 入口 | 功能 |
|---|---|
| **`Alt + Shift + B`** | 随时一键开/关 Borealis（关闭后顶栏会保留一个 `Borealis` 开关方便再开） |
| **首页右上角工具栏** | 一键重置摆件与球体位置 · 暂停/继续动效 · 关闭主题 · 打开 7 页设置面板 |
| **对话页右上角图标** | 打开快捷面板（切换 4×2 配色、昼夜极性及各项对话页动效开关） |
| **首页底部标尺栏** | 点击额度或 Token 展开实时浮岛卡片 · 点击色点触发圆波换肤 |

---

## 常见问题

在程序目录双击 **`Check-Borealis.cmd`** 即可查看本机自检结果。安装版用户可以右键快捷方式，选择「打开文件所在的位置」。自检会检查 Codex、Node.js 和本机服务连接，不会打开聊天、显示个人路径或用量，也不会上传报告。反馈问题时只需提供自检窗口里的文字。

| 遇到的情况 | 处理方法 |
|---|---|
| 找不到 Node.js | 打开新终端，运行 `node -v` 确认版本。自定义安装时，可将环境变量 `CODEX_BOREALIS_NODE` 设为 `node.exe` 的完整路径。 |
| 提示 Codex 未开启调试端口 | 保存工作，从系统托盘退出 Codex，再双击 `Start-Borealis.cmd`。 |
| 启动后看不到主题 | 如果主题已暂停，按 `Alt + Shift + B` 恢复。也可以在解压目录运行 `node bin/codex-borealis.mjs status` 检查连接状态，请勿公开完整输出。 |

## 隐私与安全说明

- 自选照片的缩小副本保存在此设备的 Codex 窗口存储中，同一桌面配置下的其他账号也可能看到。卸载前可在「壁纸 → 自动轮换 → 恢复内置」清空副本，原图不受影响。Wallpaper Engine 预览不会写入相册。Borealis 不上传壁纸。
- 热力图按本地会话文件名统计会话开始时间，统计过程不打开会话正文。额度与 Token 由本机 Codex app-server 提供。累计值属于账户，单日峰值按当前所选范围计算。
- 插件运行在 Codex 窗口内，发送球会在内存中检查草稿是否为空。请只运行可信来源的版本。使用本机调试端口时请勿转发或共享。停止插件后，完全退出 Codex 才会关闭此次启动的调试连接。
- 运行时读取本机 Codex 图标，缺失时使用备用图形。压缩包未附带 OpenAI 可执行文件。
- 安装位置记录在 `%LOCALAPPDATA%\CodexBorealis\managed-path.txt`。偏好、日志和状态保存在 `~/.codex-borealis/`，窗口本地存储也会保留一份界面偏好。请勿公开完整诊断输出。更新检查不上传会话、额度、偏好或本机路径。

---

## 开源协议、致谢与免责声明

本项目基于 **GNU General Public License v3.0（`GPL-3.0-only`）** 开源，完整署名见 [`LICENSE`](./LICENSE) 与 [`NOTICE`](./NOTICE)。

- **上游 Borealis 主题引擎（`v0.2.3`）**：移植自 [RMvdesi/prism-borealis-console](https://github.com/RMvdesi/prism-borealis-console)（`GPL-3.0-only`），在 `vendor/borealis/` 中保留其 WebGL2 丝绒球、流光背景、3D 陶瓷挂件、陶瓷音效合成器、首页模块与基础样式，并将对话页氛围底效、迷你极光发送球与完工礼花适配至 Codex 桌面端。
- **字体**：*Google Sans Flex*（`SIL Open Font License 1.1`）。
- **材质贴图**：*ambientCG / Poly Haven*（`CC0 1.0 Universal`）。
- **Windows 本地 CDP 与 App-Server 接入模式**：参考自 `codex-quota-capsule`（`MIT License`）。

> **免责声明**：本项目为非官方社区开源移植作品，与 OpenAI、RMvdesi 或 Google LLC 均无任何官方关联或背书。
