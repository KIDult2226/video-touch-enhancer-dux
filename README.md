# Video Touch Enhancer · Dux

基于上游 [Video Touch Enhancer 0.0.53](https://github.com/zwb101325/video-touch-enhancer)（作者 Zachariah，MIT）的 **Dux / Material 3** 改造版。手势语义、灵敏度与视觉 HUD 对齐 Y900 mpv 的 `touch-gestures.lua` / `dux_ui.lua` 标准。

## 手势与行为（默认）

| 手势 | 行为 | HUD 反馈 |
| --- | --- | --- |
| **单击** | 显示 / 隐藏站点控制栏（保留上游兼容逻辑） | — |
| **双击** | 播放 / 暂停（双击判定 300ms，与 mpv 对齐） | 播放状态：播放中 / 已暂停 |
| **长按 500ms** | 临时以 `2.0×` 快进，松手恢复原速（与 mpv `long_click_time=500` 对齐） | 长按快进 `2.0×` |
| **横向拖动** | 阻尼自适应 seek：整屏跨度约 `90s`（与视频总时长解耦），`norm^1.5` 阻尼；超长片跨度下限 3% 总时长、短片上限 50% 总时长；拖动中 50ms 节流 `fastSeek` 预览，松手精确跳转 | 播放进度时间 + 进度条 |
| **画面左右 1/4 点击** | 左 1/4 快退 10s、右 1/4 快进 10s，可连续点击叠加，不触发单击/双击判定 | 快进 / 快退 `±10 秒` + 进度条 |
| **左侧 1/3 竖向** | 上滑增亮 / 下滑减亮；3 屏高完成 5–100%（与 Y900 mpv `brightness_range=3`、`brightness_min=5` 对齐） | 亮度百分比 + 进度条 |
| **中间 1/3 竖向** | 下滑进入全屏 / 上滑退出全屏；阈值 60px（与 Y900 mpv `fullscreen_drag_distance=60` 对齐） | 显示：全屏 / 窗口 |
| **右侧 1/3 竖向** | 上滑增音 / 下滑减音；一屏高 = 100%，默认最大 130%（与 mpv `volume-max=130` 对齐） | 音量百分比 + 进度条；静音时显示“静音”和静音图标 |

触控起点即计入滑动位移（不会像旧实现那样丢掉越过阈值前的 15–20px）。

## 相对上游的关键改动

### 1. 音量手势修复与增强

- `0–100%` 直接设置 `video.volume`。
- `>100%` 时才按需创建 Web Audio `GainNode`；**仅同源 / blob / data / 设置过 `crossOrigin`（允许 CORS）的媒体** 才接入，避免跨域媒体（如 YouTube）接入 Web Audio 后被静音。
- 跨域且无 CORS 的媒体：尝试超过 100% 时自动限制到 100%，HUD 显示 `音量 · 已达上限`，不会造成无声。
- 静音状态保持静音（与 mpv 的 `mute` / `volume` 分离一致），HUD 显示 `静音` 并切换静音图标。
- 默认上限从 200% 调整为 mpv 风格的 130%，可在设置面板中调整。

### 2. 手势引擎对齐 mpv

- 纵向区域从左右两半改为 **左 / 中 / 右三等分**，新增中间区域全屏手势；按钮菜单「跳转时长」默认 10s。
- 横向 seek 从「一屏 = 全长」改为 **阻尼自适应秒级映射**：参考 [Fushi `VideoHorizontalSeekGesture`](https://github.com/hajisensai/Fushi/blob/develop/fushi/lib/src/media/video/video_horizontal_seek_gesture.dart)（`norm^gamma`，gamma=1.5）和 [VLC 非线性曲线](https://github.com/yashoncode/meetube/blob/main/docs/mobile-port/GESTURES.md)，拖过整屏对应固定时长跨度，与总时长解耦；小位移压得更小，可做逐秒微调，长距离仍能快速跨片。400px 宽屏、2 小时影片实测：拖 20px ≈ 2.4s、80px ≈ 19.3s、满屏 = 216s。
- 新增画面左右各 1/4 边缘点击 ±10s 快进快退，连续点击可叠加，与中间区域单击显隐 / 双击暂停互不干扰。
- 设置面板「横向滑动」新增整屏跨度、阻尼指数、超长片跨度下限、短片跨度上限、边缘点击开关与步长，全部可调。
- 单击仍通过模拟鼠标事件 / 站点特定 class 切换原生控制栏，兼容原有网站。

### 3. Dux / Material 3 视觉

- 用 **Dux HUD 卡片** 替换原黑色胶囊 toast：
  - 360px 宽、30px 圆角、54px 图标圆底（`primary_container` / `on_primary_container`）、13px 标签 + 25px 数值、8px 进度条、40% 高度定位、模糊背景与阴影；带淡入/缩放过渡。
  - 音量 / 亮度 / 进度 / 静音 / 全屏 / 长按 / 播放状态都有对应 HUD。
- 设置面板整体重做为 Dux 深色 Material 3：深色卡片、分段圆角、圆角开关与滑块、深色下拉框、响应式小屏布局。
- 左侧锁定 / 右侧菜单及快进快退按钮同步换成暗色毛玻璃圆形按钮。
- 配色 token 集中在样式开头 `--vte-*` CSS 变量（默认使用 mpv Dux 蓝 `#94c4ff` / `#00497d` / `#d1e4ff`），可整体替换为 matugen 配色。

![设置面板](screenshots/settings.png)

### 4. 设置面板

- 脚本管理器菜单「设置」打开。
- 新增/调整：
  - 纵向区域：左侧、中间（新增）、右侧动作均可配置，支持无操作 / 亮度 / 音量 / 全屏。
  - 音量灵敏度（默认 `100%` = 一屏 100%）。
  - 亮度滑动距离（默认 `3 屏`）。
  - 全屏滑动阈值（默认 `60px`）。
  - 最低亮度（默认 `5%`）、最高亮度（默认 `100%`）、最大音量（默认 `130%`）。
  - 长按速度默认 `2.0×`、长按触发延迟默认 `500ms`、双击判定默认 `300ms`。
  - 横向滑动：整屏跨度默认 `90s`、阻尼指数 `1.5`、超长片跨度下限 `3%`、短片上限 `50%`；左右 1/4 边缘点击默认开启、步长 `10s`。
- 配置存储键改为 `vte-dux-settings-v2`（v0.2.0 新阻尼/边缘参数独立生效），与上游 `vte-settings-v2` 隔离；旧版脚本可同时保留。

## 截图

| HUD | 说明 |
| --- | --- |
| ![音量](screenshots/volume.png) | 右侧上滑增音到 130%（Web Audio 增益，同源/允许 CORS 时） |
| ![音量普通](screenshots/volume-normal.png) | 音量 70% |
| ![音量上限](screenshots/volume-cap.png) | 跨域无 CORS：自动限制 100% 并提示 |
| ![静音](screenshots/volume-muted.png) | 静音状态：显示“静音”与静音图标 |
| ![亮度](screenshots/brightness.png) | 左侧下滑减亮 |
| ![进度](screenshots/seek.png) | 横向拖动 seek |
| ![长按快进](screenshots/longpress.png) | 长按 2.0× 快进 |
| ![播放状态](screenshots/play.png) | 双击播放 / 暂停 |
| ![全屏](screenshots/fullscreen.png) | 中间下滑进入全屏 |
| ![设置首页](screenshots/settings.png) | Dux 设置面板 |
| ![设置纵向](screenshots/settings-vertical.png) | 纵向滑动设置（左 / 中 / 右三区） |

## 安装

1. 安装 **Tampermonkey** / **Violentmonkey** 等用户脚本管理器。
2. 新建用户脚本，粘贴 `main.user.js` 内容，或直接导入本文件。
3. 打开任意带视频的页面；脚本仅在可见视频区域且满足上游尺寸条件时生效（`@noframes`，不在 iframe 内运行）。

本地构建产物位于：
- `main.user.js`
- `~/Downloads/Video-Touch-Enhancer-Dux.user.js`（便于直接导入的副本，如已生成）

## 兼容性 / 已知限制

- 亮度手势只调整视频元素的 CSS `filter: brightness()`，不影响系统亮度。
- 跨域且无 CORS 的媒体无法安全做 >100% Web Audio 增益，因此限制 100%；这与上游不同，但避免“调到 100% 以上后整段静音”的风险。
- 视频元素尺寸仍沿用上游阈值（≥ 200×120）；被判定为广告容器或位于跨域 iframe 中的播放器不接管。
- 部分站点自绘控制层会拦截指针事件（沿用上游 `isWidgetTarget` 判断放行原生控件）。

## 开发 / 验证

- 使用 `node node_modules/eslint/bin/eslint.js main.user.js` 通过 ESLint 检查，并通过 `new Function()` 语法检查。
- 在 Chromium 本地测试页（FFmpeg `testsrc` 12 秒视频）验证了：触控滑动音量（含 WebAudio 1.3 增益与回落）、亮度、横滑 seek、长按 2×、双击播放/暂停、单击显隐控制栏、中间区域全屏进入/退出、跨域音量上限与静音 HUD、设置面板读写/重置/关闭。
- 上游项目：[zwb101325/video-touch-enhancer](https://github.com/zwb101325/video-touch-enhancer)；许可证见 `LICENSE`（MIT，Copyright (c) 2026 zwb101325）。
