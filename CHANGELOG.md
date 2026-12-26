# Release notes · 更新记录

## 0.7.0-beta.2 · 2026-12-26

### Windows 公测版

- 首页和对话页支持 8 种昼夜配色、3D 摆件、发送球和用量面板。中英文说明附动态演示和三张预览图。
- 检测到普通模式的 Codex 桌面主窗口时，给出退出托盘后重试的提示。过滤内置命令行和渲染进程，避免误报。
- 启动时核对窗口中的版本、后台进程和加载状态。连接失败返回错误。
- 停止脚本会向对应的后台实例请求退出，等待确认。过期的进程号不会触发终止操作。
- 发送球遵循原生按钮的禁用状态。移除原生按钮时同步清理小球。
- 修正 30 天热力图、区间会话数、单日峰值、刷新时间和窄窗口布局。保留账户累计用量。
- 修复部分窗口中首页输入框发生重复位移的问题。

从 beta.1 升级时请先运行旧版 Stop-Borealis.cmd。Windows 公测包不包含 Node.js。

### Windows public beta

- Explore eight light and dark looks, interactive 3D objects, the send orb and the usage panel. Both guides include an animated demo and three previews.
- The launcher detects a desktop window started without debugging and explains how to relaunch it. It ignores bundled command-line and renderer processes.
- Startup verifies the loaded version, background process and window state. Stop targets the active instance and ignores stale process IDs.
- The send orb follows the native button's disabled state and disappears with the button.
- The usage panel distinguishes the account total from the selected period. This update fixes the 30-day view, session counts, daily peaks, refresh times and narrow layouts.
- The home composer no longer shifts twice in affected windows.

### Installation · 安装

Windows 10 / 11 · Codex Desktop · Node.js 22+

If you use beta.1, run the old `Stop-Borealis.cmd` first. Extract the full ZIP and run `Start-Borealis.cmd`. Node.js is a separate prerequisite.

从 beta.1 升级时先在原目录运行 `Stop-Borealis.cmd`。完整解压后双击 `Start-Borealis.cmd`。请自行安装 Node.js 22 或更高版本。

### Verification · 校验

Run this command in the download directory and compare the result with the accompanying `.sha256` file before extracting.

解压前在下载目录打开 PowerShell，运行以下命令，核对结果是否与同名 `.sha256` 文件中的校验值一致。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Codex-Borealis-0.7.0-beta.2-Windows.zip
```

### Test coverage · 测试范围

The current Windows desktop was tested with an existing Prism connection. First launch on a clean Windows installation without Prism still needs verification.

本机已验证复用 Prism 连接。尚未在未安装 Prism 的全新 Windows 环境中验证首次启动。
