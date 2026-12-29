# Release notes · 更新记录

## 1.0.0 · 2026-12-29

### Windows 首个正式版

- **从旧版升级**。使用 0.7 便携版的用户请先运行旧目录里的 `Stop-Borealis.cmd`。已使用安装器的用户可直接升级，原有自启选择和个人偏好会保留。
- **本地自检**。双击 `Check-Borealis.cmd` 查看运行环境和连接提示。自检不显示路径、账号、额度或聊天内容，也不会发送报告。
- **使用体验**。同版本更改快捷方式和自启不再中断正在运行的主题。

- **Windows 图形安装器、便携启动器与更新助手**：提供一键用户级安装器（`Codex-Borealis-1.0.0-Setup.exe`）与免安装便携包（`Codex-Borealis-1.0.0-Windows.zip`），自动检测 Codex 自带或系统 Node.js 22+，支持登录自启、安全升级回滚，以及手动检查 GitHub Releases 并校验 SHA-256 的更新助手。
- **首页壁纸库 & Wallpaper Engine 深度支持**：支持 4 套内置场景与自选照片定时轮换，以及可选的只读 Wallpaper Engine 壁纸库浏览、MP4/WebM 动态视频播放、场景高清背景提取、比例适配与侧栏/聊天页随色联动。
- **套餐徽标与额度预测**：支持 Free、Go、Plus、Pro 套餐识别与多周期额度展示；新增纯内存实时额度预测及低余量橙色预警。
- **对话状态光环与智能省电**：发送球按生成、工具执行、等待确认、完成呈现不同动态反馈；新用户默认 60 FPS 与 18 秒闲置自动暂停，窗口失焦自动休眠。

### First stable release for Windows

- **Upgrading**. Run `Stop-Borealis.cmd` in the old folder before moving from a 0.7 portable copy. Existing managed installations retain their sign-in choice and preferences.
- **Local connection check**. Open `Check-Borealis.cmd` to check the runtime and connection. The check omits paths, account data, quotas and chats. It sends no report.
- **Quality of life**. Changing shortcuts or sign-in options with the same setup version keeps live sessions running.

- **Bilingual Windows installer, portable edition, and update assistant**: Ships `Codex-Borealis-1.0.0-Setup.exe` and `Codex-Borealis-1.0.0-Windows.zip` with automatic Codex/system Node.js 22+ discovery, sign-in launch enabled by default for new installations, staged rollback-safe upgrades, and on-demand SHA-256 verified GitHub Releases update checks.
- **Home wallpapers & Wallpaper Engine library browser**: Adds rotating built-in scenes, local photo albums, and an opt-in read-only Wallpaper Engine browser with MP4/WebM playback, scene background extraction, aspect-fit controls, and window color harmony.
- **Plan badges & session quota estimates**: Displays Codex plan badges and live quota windows with in-memory depletion/reset forecasting and optional low-time amber indicator.
- **Action orb cues & smart idle eco**: Distinguishes generation, tool calls, confirmation prompts, and completion on the send orb, defaulting new profiles to 60 fps with 18-second idle pause.

## 0.8.0-rc.2 · Offline wallpaper previews

- Optional local demo builds add two one-click wallpaper cards with static playback, motion controls, theme sampling and idle suspension. Standard builds exclude the demo media.
- 本地演示版增加两张可直接选用的离线壁纸，支持关闭动效、联动配色和闲置休眠。标准构建不收录演示素材。

## 0.8.0-rc.1 · Conversation feedback and quota estimates

- Added session-only quota estimates, an optional amber low-time warning and separate progress cues for generation, tools, user confirmation and completion.
- Paused idle thread effects and background animations. Removed per-frame composer searches. Sign-in now waits for late connections and shows recovery guidance on failure.
- 新增本次运行的额度预测和可关闭的低余量提醒。极光球可区分生成、工具执行、等待确认与完成状态。
- 对话页闲置和窗口失焦时暂停动效，生成中取消逐帧查找输入框按钮。登录时等待其他启动器建立连接，失败时给出恢复步骤。

## 0.8.0-beta.4 · Windows sign-in

- New Windows installations start Codex with Borealis at sign-in by default. Clear the checkbox for manual launch. Upgrades keep your choice. Portable ZIPs leave startup settings unchanged.
- At sign-in, Borealis waits up to 25 seconds for Codex and can reuse a compatible window opened by another launcher.
- Windows 安装器首次安装默认勾选「登录时启动 Codex 和 Borealis」，可取消。升级保留原有选择，便携版不改动启动项。
- 登录时给 Codex 预留 25 秒启动时间，其他启动器同时打开的兼容窗口也可复用。

## 0.8.0-beta.3 · Scene color and playback

- Sample muted hues and distinct secondary colors from the image. Keep single-hue artwork tonal and adapt accent contrast to the light and dark gradient stops.
- Use the project preview if the extracted layer is nearly blank. Add an optional GIF preference for scenes, pause the background GIF when idle, and keep the actual media label on repeated selections.

### 场景配色与播放

- 保留低饱和色，从画面提取有区分度的副色。单色图沿用原色相，深浅模式均根据渐变底色调整强调色对比度。
- 对接近空白的场景图层尝试回退至作品预览。新增「优先播放 GIF 预览」，支持暂停和闲置静帧。修复重新选择同一壁纸时的状态误报。

## 0.8.0-beta.2 · Plans and wallpapers

- Added plan badges, account-specific quota periods, optional credits and available reset counts. Account changes clear cached quota and usage data.
- Added four home backgrounds, local photo rotation, and an opt-in, read-only Wallpaper Engine browser supporting all downloaded Steam Workshop/local wallpapers with live MP4/WebM video playback, aspect-fit controls, Monet sidebar/chat color harmony, optional frosted chat backdrop, rotation, and follow-desktop mode on Windows.

### 套餐与壁纸

- 额度和用量总览显示套餐徽标，按实际数据展示周期、积分和可重置次数。切换账号时清除旧的额度与用量缓存。
- 新增 4 套首页背景、自选照片轮换，以及可选的 Wallpaper Engine 壁纸库浏览与动态视频播放（支持全部已下载创意工坊与本地壁纸自选、比例适配与完整柔光补边、侧栏/聊天页随壁纸取色联动或轻雾延伸、库内轮换与跟随桌面）。

## 0.8.0-beta.1 · Windows preview

- Added a bilingual per-user Windows installer, portable launcher, optional shortcuts and opt-in sign-in launch. Both editions detect compatible Codex and system Node.js runtimes.
- Added an on-demand GitHub update assistant with version filtering, verified downloads and explicit installation. Setup checks managed files and attempts rollback if the new build fails validation.
- Set new profiles to 60 fps with idle pause enabled and hourly chimes off. Existing preferences are preserved.

### Windows 测试版

- 新增中英文安装器、便携启动器、可选快捷方式与登录自启。自动检测 Codex 自带和系统安装的 Node.js。
- 新增手动检查更新、版本筛选、下载校验和安装确认。安装器检查文件清单，新版启动自检失败时尝试回滚。
- 新用户默认 60 FPS、开启闲置休眠、关闭整点报时。保留已有设置。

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
