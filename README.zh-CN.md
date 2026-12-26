<div align="center">

# Codex Borealis

**为 OpenAI Codex 桌面端打造的陶瓷哑光 4×2 画室主题、WebGL2 极光丝绒球、可交互 3D 摆件与实时额度面板。**

[![Version](https://img.shields.io/badge/version-0.7.0--beta.2-c25e28?style=flat-square)](./package.json)
[![License: GPL-3.0-only](https://img.shields.io/badge/license-GPL--3.0--only-2b76a8?style=flat-square)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-16775f?style=flat-square)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm-0%20运行时依赖-7552ac?style=flat-square)](./package.json)
[![Platform](https://img.shields.io/badge/平台-Windows-3159f4?style=flat-square)](#快速开始)

[English](./README.md) · **简体中文**

<br />

<img src="./docs/media/hero-demo.webp" alt="Codex Borealis 动态演示，3D 极光丝绒球、陶瓷摆件、圆波切换 4x2 昼夜配色与 7 天热力图" width="920" />

</div>

> **Windows 公测版** · [**下载 `v0.7.0-beta.2` 成品包（.zip）**](https://github.com/TsunamiFisher/codex-borealis/releases/tag/v0.7.0-beta.2) · [快速开始](#快速开始) · [更新记录](./CHANGELOG.md)
>
> 从 beta.1 升级时，先在旧目录运行 `Stop-Borealis.cmd`，再把新版本解压到单独的目录。

---

## 核心特性

- **4 × 2 = 8 种昼夜独立画室配色**：暖陶阳光、晴空丁香、冰霜薄荷、深海极光夜，每套配色均可独立切换**浅色 / 深色 / 随画室**，支持从点击处扩散的圆波过渡动画。
- **3D 极光丝绒球 & 纯色流体轻装模式**：自带眼神跟随、打字/发送互动与 4 套球皮材质；也可一键切换为无眼睛、极低占用的**纯色流体**球。
- **5 个可玩 3D 陶瓷挂件**：保留原版 4 个挂件（四芒星、花括号、双环、⌘ 键帽），并新增一体化无缝建模的 **ChatGPT 陶瓷灵感结**；均支持点击弹跳旋转、360° 零重力拖拽，右上角随时一键归位。
- **实时额度与多周期热力图**。通过本机 Codex app-server 查看 5 小时和每周剩余额度、账户累计用量及区间单日峰值。按**近 7 天分时段、近 30 天、近 26 周**查看会话活动。切换时间范围时，账户累计用量保持不变。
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

### 环境要求
- **Windows 10 / 11** + 已安装 **OpenAI Codex 桌面端**
- **Node.js 22+**（零第三方依赖，无需 `npm install`）

### 一键启动（推荐）
1. 下载 [`Codex-Borealis-0.7.0-beta.2-Windows.zip`](https://github.com/TsunamiFisher/codex-borealis/releases/tag/v0.7.0-beta.2)，完整解压后进入项目目录。保留 `bin/`、`src/`、`vendor/` 和两个脚本的相对位置。也可以直接克隆本仓库。
2. **如果你之前已经普通打开了 Codex**，请先彻底退出 Codex（含右下角系统托盘图标），避免未开启本地调试口导致无法接入。
3. 双击 **`Start-Borealis.cmd`**，会自动拉起 Codex 桌面端并启用 Borealis。
4. 想退出并还原原版 Codex（或恢复旧 Prism）时，双击 **`Stop-Borealis.cmd`** 即可。

> 如果你平时通过 **Codex Prism** 启动 Codex，无需退出，直接双击 `Start-Borealis.cmd` 即可自动复用端口并无缝接管。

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

| 遇到的情况 | 处理方法 |
|---|---|
| 找不到 Node.js | 打开新终端，运行 `node -v` 确认版本。自定义安装时，可将环境变量 `CODEX_BOREALIS_NODE` 设为 `node.exe` 的完整路径。 |
| 提示 Codex 未开启调试端口 | 保存工作，从系统托盘退出 Codex，再双击 `Start-Borealis.cmd`。 |
| 启动后看不到主题 | 如果主题已暂停，按 `Alt + Shift + B` 恢复。也可以在解压目录运行 `node bin/codex-borealis.mjs status` 检查连接状态，请勿公开完整输出。 |

## 隐私与安全说明

- 热力图按本地会话文件名统计会话开始时间，统计过程不打开会话正文。额度与 Token 由本机 Codex app-server 提供。累计值属于账户，单日峰值按当前所选范围计算。
- 插件运行在 Codex 窗口内，发送球会在内存中检查草稿是否为空。请只运行可信来源的版本。使用本机调试端口时请勿转发或共享。停止插件后，完全退出 Codex 才会关闭此次启动的调试连接。
- 运行时读取本机 Codex 图标，缺失时使用备用图形。压缩包未附带 OpenAI 可执行文件。
- 先运行 Stop-Borealis.cmd 再移除安装目录。偏好、日志和状态保存在 ~/.codex-borealis/，界面偏好还在窗口本地存储中保留一份。反馈问题时请遮盖个人信息。

---

## 开源协议、致谢与免责声明

本项目基于 **GNU General Public License v3.0（`GPL-3.0-only`）** 开源，完整署名见 [`LICENSE`](./LICENSE) 与 [`NOTICE`](./NOTICE)。

- **上游 Borealis 主题引擎（`v0.2.3`）**：移植自 [RMvdesi/prism-borealis-console](https://github.com/RMvdesi/prism-borealis-console)（`GPL-3.0-only`），在 `vendor/borealis/` 中保留其 WebGL2 丝绒球、流光背景、3D 陶瓷挂件、陶瓷音效合成器、首页模块与基础样式，并将对话页氛围底效、迷你极光发送球与完工礼花适配至 Codex 桌面端。
- **字体**：*Google Sans Flex*（`SIL Open Font License 1.1`）。
- **材质贴图**：*ambientCG / Poly Haven*（`CC0 1.0 Universal`）。
- **Windows 本地 CDP 与 App-Server 接入模式**：参考自 `codex-quota-capsule`（`MIT License`）。

> **免责声明**：本项目为非官方社区开源移植作品，与 OpenAI、RMvdesi 或 Google LLC 均无任何官方关联或背书。
