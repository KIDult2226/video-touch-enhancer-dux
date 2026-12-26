// ==UserScript==
// @name         Video Touch Enhancer · Dux
// @name:zh-CN   Video Touch Enhancer · Dux
// @namespace    http://tampermonkey.net/
// @version      0.2.0
// @description  Dux / Material 3 风格的网页视频触屏手势：单击显隐控制栏、双击播放暂停、长按 2× 快进、阻尼自适应横滑进度、左右 1/4 连续 ±10s 快进快退、左侧亮度 / 中间全屏 / 右侧音量，并带 mpv Dux 风格 HUD
// @author       Zachariah (original) · Dux fork
// @match        *://*/*
// @exclude      *://www.melofi.app/*
// @icon         data:image/svg+xml;base64,PHN2ZyB0PSIxNzgyNDMyMTAzMTg1IiBjbGFzcz0iaWNvbiIgdmlld0JveD0iMCAwIDEwMjQgMTAyNCIgdmVyc2lvbj0iMS4xIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHAt aWQ9IjIxNjUiIHdpZHRoPSIyMDAiIGhlaWdodD0iMjAwIj48cGF0aCBkPSJNNTEyIDY0QzI2NS42IDY0IDY0IDI2NS42IDY0IDUxMnMyMDEuNiA0NDggNDQ4IDQ0OCA0NDgtMjAxLjYgNDQ4LTQ0OFM3NTguNCA2NCA1MTIgNjR6TTY5MS4yIDU0NGwtMjU2IDE1Ni44QzQyOC44IDcwNCA0MjIuNCA3MDQgNDE2IDcwNGMtNi40IDAtOS42IDAtMTYtMy4yQzM5MC40IDY5NC40IDM4NCA2ODQuOCAzODQgNjcyTDM4NCAzNTJjMC0xMi44IDYuNC0yMi40IDE2LTI4LjggOS42LTYuNCAyMi40LTYuNCAzMiAwbDI1NiAxNjYuNGM5LjYgNi40IDE2IDE2IDE2IDI4LjhDNzA0IDUyOCA3MDAuOCA1NDAuOCA2OTEuMiA1NDR6IiBwLWlkPSIyMTY2IiBmaWxsPSIjMjU2M0VCIj48L3BhdGg+PC9zdmc+
// @run-at       document-end
// @noframes
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @license      MIT
// ==/UserScript==

(function() {
    "use strict";

    // ============================================================
    // #region 安全兼容
    // ============================================================

    // 部分网站不允许 unsafeWindow，做一层兜底
    const win = (typeof unsafeWindow !== "undefined") ? unsafeWindow : window;

    const ttPolicy = (() => {
        try {
            const tt = win.trustedTypes || (typeof trustedTypes !== "undefined" ? trustedTypes : null);
            if (tt && typeof tt.createPolicy === "function") {
                return tt.createPolicy("touch-enhancer-html", { createHTML: (s) => s });
            }
        } catch {
            // CSP 的 trusted-types 指令限制了 policy 名单时会走到这里
        }
        return null;
    })();


    function setHTML(element, html) {
        if (!element) return;
        const value = (html == null) ? "" : String(html);
        try {
            element.innerHTML = ttPolicy ? ttPolicy.createHTML(value) : value;
        } catch {
            // 极端情况下（强制 Trusted Types 且 policy 被拒）退化为纯文本，至少不让脚本崩溃
            try { element.textContent = ""; } catch {}
        }
    }

    // #endregion



    // ============================================================
    // #region 参数配置
    // ============================================================

    const SETTINGS_KEY = "vte-dux-settings-v2";
    const HUD_ID = "vte-hud";
    const SHIELD_ID = "vte-shield";
    const SETTINGS_PANEL_ID = "vte-settings-panel";
    const STYLE_ID = "vte-style";

    const BUTTON_CLASS = "vte-side-button";
    const LEFT_BUTTON_ID = "vte-left-button";
    const LEFT_BACKWARD_BUTTON_ID = "vte-left-backward-button";
    const LEFT_FORWARD_BUTTON_ID = "vte-left-forward-button";
    const RIGHT_BUTTON_ID = "vte-right-button";
    const RIGHT_BACKWARD_BUTTON_ID = "vte-right-backward-button";
    const RIGHT_FORWARD_BUTTON_ID = "vte-right-forward-button";
    const LEFT_BUTTON_IDS = [LEFT_BUTTON_ID, LEFT_BACKWARD_BUTTON_ID, LEFT_FORWARD_BUTTON_ID];
    const RIGHT_BUTTON_IDS = [RIGHT_BUTTON_ID, RIGHT_BACKWARD_BUTTON_ID, RIGHT_FORWARD_BUTTON_ID];

    const MIN_BUTTON_SIZE = 40;
    const MAX_BUTTON_SIZE = 60;
    const HUD_DURATION = 1200;
    const HUD_SHORT_DURATION = 800;
    const BUTTON_EXPAND_DURATION = 180;
    const MIN_VIDEO_WIDTH = 200;
    const MIN_VIDEO_HEIGHT = 120;
    const SHIELD_Z_INDEX = "45";
    const NATIVE_CLICK_BLOCK_DURATION = 500;

    const VERTICAL_ACTIONS = {
        none: "无操作",
        brightness: "调节亮度",
        volume: "调节音量",
        fullscreen: "切换全屏"
    };

    const BUTTON_ACTIONS = {
        none: "无操作",
        lock: "锁定按钮",
        menu: "菜单按钮"
    };

    const DEFAULT_SETTINGS = {
        // 单击
        pbDuration: 3,

        // 双击
        doubleTapPause: true,
        clickTimeout: 300,

        // 长按（mpv 默认 2.0× 快进，long_click_time=500ms）
        longPressSpeed: true,
        targetSpeed: 2.0,
        pressDelay: 500,

        // 横向滑动：阻尼自适应（秒级微调 + 长距离快进），类似 VLC / Fushi 非线性曲线
        horizontalSwipeSeek: true,
        seekFullSpan: 90,           // 拖过整屏约 90 秒（与视频总时长解耦）
        seekDamping: 1.5,           // 阻尼指数：>1 时小位移更精细，满屏跨度不变
        seekSpanFloorFrac: 0.03,    // 超长片跨度下限 = 3% 总时长
        seekSpanCeilFrac: 0.5,      // 短片跨度上限 = 50% 总时长

        // 画面左右 1/4 边缘点击连续快进 / 快退（mpv 风格 ±10s）
        edgeSeekEnabled: true,
        edgeSeekStep: 10,           // 秒

        // 纵向滑动（左 / 中 / 右三个区域；下滑/上滑方向与 mpv 一致）
        verticalSwipeLeft: "brightness",
        verticalSwipeMiddle: "fullscreen",
        verticalSwipeRight: "volume",
        verticalSens: 100,          // 一屏高 = 100% 音量
        brightnessRange: 3,         // 3 屏高完成 0–100% 亮度（mpv brightness_range=3）
        fullscreenDragDistance: 60, // 逻辑像素阈值
        minBrightness: 5,           // 与 Y900 mpv brightness_min=5 对齐
        maxBrightness: 100,
        maxVolume: 130,             // 与 mpv volume-max=130 对齐

        // 按钮区域
        leftButtonAction: "lock",
        rightButtonAction: "menu",
        buttonSizeRatio: 5,
        buttonSideRatio: 5,
        btnSeekStep: 10,
    };

    let userSettings = loadSettings();
    const controllers = new Map();
    const audioStores = new WeakMap();
    let rafId = null;
    let scanTimer = null;

    // #endregion



    // ============================================================
    // #region CSS样式
    // ============================================================

    if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = /*css*/`
        /* Dux / Material 3 配色变量（深色）。改这里即可整体换色。 */
        .vte-hud,
        .vte-side-button,
        #vte-settings-panel {
            --vte-surface: #0c0e12;
            --vte-surface-container-low: #131519;
            --vte-surface-container: #171a1e;
            --vte-surface-container-high: #1d2024;
            --vte-surface-container-highest: #25292e;
            --vte-surface-variant: #2a2e33;
            --vte-on-surface: #e2e2e9;
            --vte-on-surface-variant: #c4c6d0;
            --vte-outline: #8e9099;
            --vte-outline-variant: #44474f;
            --vte-primary: #94c4ff;
            --vte-on-primary: #003258;
            --vte-primary-container: #00497d;
            --vte-on-primary-container: #d1e4ff;
            --vte-error: #ffb4ab;
            --vte-scrim: rgba(0, 0, 0, 0.52);
            --vte-font: "Noto Sans CJK SC", "Noto Sans SC", "HarmonyOS Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        }


        /* #region HUD（mpv Dux 风格） */
        #vte-hud {
            position: absolute;
            z-index: 100001;
            left: 50%;
            top: 40%;
            width: min(360px, calc(100% - 32px));
            box-sizing: border-box;
            transform: translate(-50%, -50%) scale(0.96);
            opacity: 0;
            pointer-events: none;
            user-select: none;
            font-family: var(--vte-font);
            color: var(--vte-on-surface);
            transition: opacity 0.16s ease, transform 0.18s cubic-bezier(0.2, 0, 0, 1);
            will-change: opacity, transform;
        }

        #vte-hud.vte-hud-visible {
            opacity: 1;
            transform: translate(-50%, -50%) scale(1);
        }

        .vte-hud-card {
            display: flex;
            align-items: center;
            gap: 18px;
            min-height: 112px;
            padding: 22px 24px 22px 22px;
            box-sizing: border-box;
            border-radius: 30px;
            background: rgba(29, 32, 36, 0.96);
            border: 1px solid rgba(68, 71, 79, 0.55);
            box-shadow: 0 18px 44px rgba(0, 0, 0, 0.48), 0 2px 8px rgba(0, 0, 0, 0.28);
            backdrop-filter: blur(18px) saturate(1.2);
            -webkit-backdrop-filter: blur(18px) saturate(1.2);
        }

        #vte-hud.vte-hud-no-bar .vte-hud-card {
            min-height: 96px;
            padding-top: 20px;
            padding-bottom: 20px;
        }

        .vte-hud-icon {
            display: flex;
            align-items: center;
            justify-content: center;
            flex: 0 0 54px;
            width: 54px;
            height: 54px;
            border-radius: 50%;
            background: var(--vte-primary-container);
            color: var(--vte-on-primary-container);
        }

        .vte-hud-icon svg {
            display: block;
            width: 30px;
            height: 30px;
        }

        .vte-hud-body {
            display: flex;
            flex: 1;
            flex-direction: column;
            min-width: 0;
            gap: 2px;
        }

        .vte-hud-label {
            overflow: hidden;
            color: var(--vte-on-surface-variant);
            font-size: 13px;
            line-height: 1.25;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .vte-hud-value {
            overflow: hidden;
            color: var(--vte-on-surface);
            font-size: 25px;
            font-weight: 700;
            line-height: 1.25;
            letter-spacing: -0.01em;
            font-variant-numeric: tabular-nums;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .vte-hud-bar {
            height: 8px;
            margin-top: 10px;
            overflow: hidden;
            border-radius: 999px;
            background: var(--vte-surface-variant);
        }

        .vte-hud-fill {
            width: 0%;
            height: 100%;
            border-radius: 999px;
            background: var(--vte-primary);
            transition: width 0.06s linear;
        }

        #vte-hud.vte-hud-no-bar .vte-hud-bar {
            display: none;
        }

        @media (max-width: 460px) {
            #vte-hud {
                width: calc(100% - 24px);
            }

            .vte-hud-card {
                min-height: 96px;
                gap: 14px;
                padding: 16px 18px;
                border-radius: 26px;
            }

            .vte-hud-icon {
                flex-basis: 46px;
                width: 46px;
                height: 46px;
            }

            .vte-hud-icon svg {
                width: 26px;
                height: 26px;
            }

            .vte-hud-value {
                font-size: 22px;
            }
        }
        /* #endregion */


        /* #region 播放器侧边按钮 */
        .vte-side-button {
            font-family: var(--vte-font);
        }

        .${BUTTON_CLASS} svg {
            width: 55%;
            height: 55%;
            display: block;
            pointer-events: none;
        }

        .vte-side-button:hover {
            border-color: rgba(148, 196, 255, 0.6) !important;
            color: var(--vte-primary) !important;
        }
        /* #endregion */


        /* #region 设置面板 */
        #vte-settings-panel,
        #vte-settings-panel * {
            box-sizing: border-box;
        }

        .vte-card-wrap {
            width: min(560px, calc(100vw - 48px));
            max-height: min(760px, calc(100vh - 48px));
            overflow: hidden;
            border: 1px solid rgba(68, 71, 79, 0.6);
            border-radius: 32px;
            color: var(--vte-on-surface);
            background: var(--vte-surface-container-low);
            box-shadow: 0 28px 90px rgba(0, 0, 0, 0.55);
        }

        .vte-card {
            max-height: min(760px, calc(100vh - 48px));
            overflow: auto;
            padding: 26px;
        }

        .vte-card::-webkit-scrollbar {
            width: 10px;
        }

        .vte-card::-webkit-scrollbar-thumb {
            border-radius: 999px;
            background: rgba(196, 198, 208, 0.24);
        }

        .vte-header {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 14px;
            padding-bottom: 20px;
        }

        .vte-title {
            min-width: 0;
            color: var(--vte-on-surface);
            font-size: 24px;
            font-weight: 750;
            line-height: 1.2;
            letter-spacing: -0.02em;
        }

        .vte-subtitle {
            margin-top: 5px;
            color: var(--vte-on-surface-variant);
            font-size: 13px;
            line-height: 1.4;
        }

        .vte-title,
        .vte-summary-title,
        .vte-label {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .vte-button {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            border: 1px solid transparent;
            border-radius: 999px;
            padding: 10px 20px;
            cursor: pointer;
            color: var(--vte-on-surface);
            background: var(--vte-surface-container-high);
            font-family: inherit;
            font-size: 14px;
            font-weight: 600;
            line-height: 1.2;
            transition: background 0.18s ease, border-color 0.18s ease, color 0.18s ease;
        }

        .vte-button:hover {
            background: var(--vte-surface-container-highest);
        }

        #vte-close-button {
            flex: 0 0 auto;
            width: 44px;
            height: 44px;
            padding: 0;
            color: var(--vte-on-surface);
            background: var(--vte-surface-container-high);
        }

        #vte-close-button svg {
            width: 22px;
            height: 22px;
            pointer-events: none;
        }

        #vte-reset-button {
            color: var(--vte-on-surface-variant);
            background: transparent;
            border-color: var(--vte-outline-variant);
        }

        #vte-reset-button:hover {
            color: var(--vte-on-surface);
            background: var(--vte-surface-container-high);
        }

        #vte-finish-button {
            color: var(--vte-on-primary);
            background: var(--vte-primary);
            font-weight: 700;
        }

        #vte-finish-button:hover {
            background: #b5d4ff;
        }

        .vte-section {
            position: relative;
            margin-bottom: 12px;
            overflow: hidden;
            border: 1px solid rgba(68, 71, 79, 0.42);
            border-radius: 22px;
            background: var(--vte-surface-container);
        }

        .vte-section > summary {
            display: flex;
            align-items: center;
            justify-content: space-between;
            min-height: 62px;
            padding: 0 20px;
            cursor: pointer;
            list-style: none;
            color: var(--vte-on-surface);
            font-size: 17px;
            font-weight: 700;
            user-select: none;
        }

        .vte-section > summary::-webkit-details-marker {
            display: none;
        }

        .vte-summary-arrow {
            display: flex;
            align-items: center;
            justify-content: center;
            flex: 0 0 auto;
            width: 20px;
            height: 20px;
            color: var(--vte-on-surface-variant);
            transition: transform 0.16s ease;
            pointer-events: none;
        }

        .vte-summary-arrow svg {
            width: 18px;
            height: 18px;
            display: block;
        }

        .vte-section[open] > summary .vte-summary-arrow {
            transform: rotate(90deg);
        }

        .vte-summary {
            display: flex;
            align-items: center;
            gap: 12px;
            min-width: 0;
        }

        .vte-summary-icon {
            display: flex;
            align-items: center;
            justify-content: center;
            flex: 0 0 auto;
            width: 38px;
            height: 38px;
            border-radius: 50%;
        }

        .vte-summary-icon svg {
            width: 21px;
            height: 21px;
            display: block;
        }

        .vte-summary-icon-purple {
            color: #d0bcff;
            background: rgba(208, 188, 255, 0.16);
        }

        .vte-summary-icon-blue {
            color: var(--vte-primary);
            background: rgba(148, 196, 255, 0.16);
        }

        .vte-summary-icon-green {
            color: #8fd7a3;
            background: rgba(126, 201, 146, 0.16);
        }

        .vte-summary-icon-orange {
            color: #ffb769;
            background: rgba(255, 183, 105, 0.16);
        }

        .vte-summary-icon-red {
            color: var(--vte-error);
            background: rgba(255, 180, 171, 0.16);
        }

        .vte-summary-title {
            min-width: 0;
        }

        .vte-section[open] {
            padding-bottom: 14px;
        }

        .vte-section[open] > summary {
            padding-bottom: 6px;
        }

        .vte-row {
            display: grid;
            grid-template-columns: 1fr auto;
            align-items: center;
            gap: 12px;
            min-height: 54px;
            margin: 0 16px 8px;
            padding: 0 16px;
            border: 1px solid rgba(68, 71, 79, 0.32);
            border-radius: 16px;
            background: var(--vte-surface-container-high);
        }

        .vte-section .vte-row:last-child {
            margin-bottom: 0;
        }

        .vte-label {
            min-width: 0;
            color: var(--vte-on-surface);
            font-size: 14px;
            font-weight: 500;
        }

        .vte-switch-row {
            position: relative;
            width: 42px;
            height: 24px;
            flex: 0 0 auto;
        }

        .vte-switch-row input {
            display: none;
        }

        .vte-slider {
            position: absolute;
            inset: 0;
            cursor: pointer;
            border-radius: 999px;
            background: var(--vte-surface-variant);
            box-shadow: inset 0 0 0 1px rgba(142, 144, 153, 0.35);
            transition: background 0.18s ease;
        }

        .vte-slider::before {
            content: "";
            position: absolute;
            width: 18px;
            height: 18px;
            left: 3px;
            top: 3px;
            border-radius: 50%;
            background: var(--vte-on-surface-variant);
            transition: transform 0.18s cubic-bezier(0.2, 0, 0, 1), background 0.18s ease, width 0.18s ease, height 0.18s ease;
        }

        .vte-switch-row input:checked + .vte-slider {
            background: var(--vte-primary);
            box-shadow: none;
        }

        .vte-switch-row input:checked + .vte-slider::before {
            width: 20px;
            height: 20px;
            left: 2px;
            top: 2px;
            background: var(--vte-on-primary);
            transform: translateX(18px);
        }

        .vte-select-row {
            min-width: 0;
        }

        .vte-select-control {
            width: 150px;
            height: 36px;
            padding: 0 30px 0 12px;
            border: 1px solid var(--vte-outline-variant);
            border-radius: 12px;
            outline: none;
            color: var(--vte-on-surface);
            background: var(--vte-surface-variant);
            font-family: inherit;
            font-size: 13px;
            cursor: pointer;
        }

        .vte-select-control:focus {
            border-color: var(--vte-primary);
        }

        .vte-select-control option {
            color: var(--vte-on-surface);
            background: var(--vte-surface-container-high);
        }

        .vte-number-setting-row {
            grid-template-columns: minmax(110px, 1fr) minmax(170px, 1.15fr);
        }

        .vte-number-row {
            width: 100%;
            min-width: 0;
            height: 40px;
            display: grid;
            grid-template-columns: minmax(0, 1fr) 64px;
            align-items: center;
            column-gap: 10px;
        }

        .vte-number-control {
            width: 100%;
            height: 28px;
            margin: 0;
            accent-color: var(--vte-primary);
            cursor: pointer;
        }

        .vte-number-txt {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 64px;
            height: 30px;
            border-radius: 999px;
            color: var(--vte-on-surface);
            background: var(--vte-surface-variant);
            font-size: 13px;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
            user-select: none;
        }

        .vte-footer {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 10px;
            padding-top: 6px;
        }

        @media (max-width: 540px) {
            .vte-card-wrap {
                width: calc(100vw - 24px);
                border-radius: 26px;
            }

            .vte-card {
                padding: 18px;
            }

            .vte-header {
                padding-bottom: 14px;
            }

            .vte-title {
                font-size: 21px;
            }

            .vte-row {
                margin: 0 10px 8px;
                padding: 0 12px;
            }

            .vte-number-setting-row {
                grid-template-columns: 1fr;
                padding-top: 10px;
                padding-bottom: 10px;
                gap: 6px;
            }

            .vte-select-control {
                width: 132px;
            }
        }
        /* #endregion */
        `;
        (document.head || document.documentElement).appendChild(style);
    }

    // #endregion



    // ============================================================
    // #region 图标
    // ============================================================

    const playIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M8 5v14l11-7z" fill="currentColor" />
        </svg>`;

    const pauseIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" fill="currentColor" />
        </svg>`;

    const fullscreenIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" fill="currentColor" />
        </svg>`;

    const fullscreenExitIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z" fill="currentColor" />
        </svg>`;

    const brightnessIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M20 8.69V4h-4.69L12 .69 8.69 4H4v4.69L.69 12 4 15.31V20h4.69L12 23.31 15.31 20H20v-4.69L23.31 12 20 8.69zM12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6 6 2.69 6 6-2.69 6-6 6z" fill="currentColor" />
        </svg>`;

    const volumeIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M13.5 4.06c0-1.336-1.616-2.005-2.56-1.06l-4.5 4.5H4.508c-1.141 0-2.318.664-2.66 1.905A9.76 9.76 0 0 0 1.5 12c0 .898.121 1.768.35 2.595.341 1.24 1.518 1.905 2.659 1.905h1.93l4.5 4.5c.945.945 2.561.276 2.561-1.06V4.06Z" fill="currentColor" />
            <path d="M15.9 8.2 A4.5 4.5 0 0 1 15.9 15.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            <path d="M19.1 5.7 A8.25 8.25 0 0 1 19.1 18.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>`;

    const volumeOffIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" fill="currentColor" />
        </svg>`;

    const lockIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z" fill="currentColor" />
        </svg>`;

    const unlockIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm0 12H6V10h12v10z" fill="currentColor" />
        </svg>`;

    const menuIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" fill="currentColor" />
        </svg>`;

    const closeIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" fill="currentColor" />
        </svg>`;

    const forwardIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z" fill="currentColor" />
        </svg>`;

    const backwardIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z" fill="currentColor" />
        </svg>`;

    const arrowIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M8.5 5L15.5 12L8.5 19" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>`;

    const singleTapIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2.4"/>
            <path d="M12 3V6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
            <path d="M12 18V21" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
            <path d="M3 12H6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
            <path d="M18 12H21" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
        </svg>`;

    const doubleTapIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M7 6.5L12 11L17 6.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M7 14.5L12 19L17 14.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        `;

    const longPressIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M12 4V16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
            <path d="M8 12L12 16L16 12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M6 19V21H18V19" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>`;

    const horizontalSwipeIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <path d="M3 11H21" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
            <path d="M7 7L3 11L7 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M17 7L21 11L17 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>`;

    const verticalSwipeIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <g transform="rotate(90 12 12)">
                <path d="M3 11H21" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M7 7L3 11L7 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M17 7L21 11L17 15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            </g>
        </svg>`;


    const buttonAreaIcon = `
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
            <rect x="3" y="5" width="18" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2.4"/>
            <circle cx="8.5" cy="12" r="1.8" fill="currentColor"/>
            <circle cx="15.5" cy="12" r="1.8" fill="currentColor"/>
        </svg>`;

    // #endregion



    // ============================================================
    // #region 工具类函数
    // ============================================================

    function clamp(value, min, max) {
        return Math.min(Number(max), Math.max(Number(min), Number(value)));
    }


    function formatNumberText(value, step, unit = "") {
        const number = Number(value);
        const decimals = String(step).match(/\.(\d+)/)?.[1].length ?? 0;

        let text;

        if (!Number.isFinite(number)) {
            text = "0";
        } else if (decimals <= 0) {
            text = String(Math.round(number));
        } else {
            text = number.toFixed(decimals).replace(/\.?0+$/, "");
        }

        return `${text}${unit}`;
    }


    function formatTime(seconds) {
        seconds = Math.max(0, Math.round(Number.isFinite(Number(seconds)) ? Number(seconds) : 0));
        const hr = Math.floor(seconds / 3600);
        const min = Math.floor((seconds % 3600) / 60);
        const sec = seconds % 60;

        if (hr > 0) {
            return `${hr}:${min.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
        }
        return `${min}:${sec.toString().padStart(2, "0")}`;
    }


    function formatSpeed(speed) {
        const value = Number(speed) || 1;
        if (Math.abs(value - Math.round(value)) < 0.005) return `${value.toFixed(1)}×`;
        return `${String(Number(value.toFixed(2)))}×`;
    }


    function getFullscreenElement() {
        return document.fullscreenElement
            || document.webkitFullscreenElement
            || document.mozFullScreenElement
            || document.msFullscreenElement
            || null;
    }


    function isPlayerFullscreen(c) {
        const fe = getFullscreenElement();
        if (fe && (fe === c.video || fe.contains(c.video))) return true;
        return !!(c.video && c.video.webkitDisplayingFullscreen);
    }


    function getGestureZone(shield, clientX) {
        const rect = shield.getBoundingClientRect();
        const ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
        if (ratio < 1 / 3) return "left";
        if (ratio > 2 / 3) return "right";
        return "middle";
    }


    function getVerticalActionFor(zone) {
        if (zone === "left") return userSettings.verticalSwipeLeft;
        if (zone === "middle") return userSettings.verticalSwipeMiddle;
        return userSettings.verticalSwipeRight;
    }


    function blockNativeEvent(e) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
    }


    function resetTimeout(timer, callback, delay) {
        clearTimeout(timer);
        return setTimeout(callback, delay);
    }


    function getVideoContainer(video) {
        for (let node = video?.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
            for (const child of node.children) {
                if (child === video || child.contains(video)) continue;
                return node;
            }
        }

        return video?.parentElement || null;
    }


    function getVideoRelatedElements(video) {
        return [
            video,
            video?.parentElement,
            getVideoContainer(video),
            video?.closest("[id*='player' i], [class*='player' i], [id*='video' i], [class*='video' i]")
        ];
    }

    // #endregion



    // ============================================================
    // #region 设置数据
    // ============================================================

    function deepMerge(defaultValue, userValue) {
        if (!userValue || typeof userValue !== "object") return JSON.parse(JSON.stringify(defaultValue));

        const result = {};
        for (const key of Object.keys(defaultValue)) {
            if (defaultValue[key] && typeof defaultValue[key] === "object" && !Array.isArray(defaultValue[key])) {
                result[key] = deepMerge(defaultValue[key], userValue[key]);
            } else {
                result[key] = userValue[key] ?? defaultValue[key];
            }
        }
        return result;
    }


    function loadSettings() {
        return deepMerge(DEFAULT_SETTINGS, GM_getValue(SETTINGS_KEY, DEFAULT_SETTINGS));
    }


    function saveSettings() {
        GM_setValue(SETTINGS_KEY, userSettings);
    }

    // #endregion



    // ============================================================
    // #region 设置面板
    // ============================================================

    function buildSummaryRow(title, icon, colorClass) {
        return `
            <div class="vte-summary">
                <span class="vte-summary-icon ${colorClass}">${icon}</span>
                <span class="vte-summary-title">${title}</span>
            </div>
            <span class="vte-summary-arrow">${arrowIcon}</span>
        `;
    }


    function buildSwitchRow(label, key) {
        const checked = userSettings[key] ? "checked" : "";
        return `
            <div class="vte-row">
                <span class="vte-label">${label}</span>
                <label class="vte-switch-row" data-setting-key="${key}">
                    <input class="vte-switch-control" type="checkbox" ${checked} >
                    <span class="vte-slider"></span>
                </label>
            </div>
        `;
    }


    function buildSelectRow(label, key, options) {
        const value = userSettings[key] ?? DEFAULT_SETTINGS[key];
        const optionHtml = Object.entries(options).map(([optionValue, label]) => {
            const selected = optionValue === value ? "selected" : "";
            return `<option value="${optionValue}" ${selected}>${label}</option>`;
        }).join("");

        return `
            <div class="vte-row">
                <span class="vte-label">${label}</span>
                <div class="vte-select-row" data-setting-key="${key}">
                    <select class="vte-select-control">${optionHtml}</select>
                </div>
            </div>
        `;
    }


    function buildNumberRow(label, key, min, max, step, unit = "") {
        const value = userSettings[key] ?? DEFAULT_SETTINGS[key];
        return `
            <div class="vte-row vte-number-setting-row">
                <span class="vte-label">${label}</span>
                <div class="vte-number-row" data-setting-key="${key}" data-unit="${unit}">
                    <input class="vte-number-control" type="range" min="${min}" max="${max}" step="${step}" value="${value}">
                    <span class="vte-number-txt">${formatNumberText(value, step, unit)}</span>
                </div>
            </div>
        `;
    }


    function updateSettingsPanel(panel) {
        panel.querySelectorAll(".vte-switch-row").forEach((switchRow) => {
            const key = switchRow.dataset.settingKey;
            switchRow.querySelector(".vte-switch-control").checked = userSettings[key];
        });

        panel.querySelectorAll(".vte-select-row").forEach((selectRow) => {
            const key = selectRow.dataset.settingKey;
            selectRow.querySelector(".vte-select-control").value = userSettings[key];
        });

        panel.querySelectorAll(".vte-number-row").forEach((numberRow) => {
            const key = numberRow.dataset.settingKey;
            const step = numberRow.querySelector(".vte-number-control").step;
            const unit = numberRow.dataset.unit;
            numberRow.querySelector(".vte-number-control").value = userSettings[key];
            numberRow.querySelector(".vte-number-txt").textContent = formatNumberText(userSettings[key], step, unit);
        });
    }


    function createSettingsPanel() {
        let panel = document.querySelector("#" + SETTINGS_PANEL_ID);
        if (!panel) {
            panel = document.createElement("div");
            panel.id = SETTINGS_PANEL_ID;
            setHTML(panel, `
                <div class="vte-card-wrap">
                    <div class="vte-card">
                        <div class="vte-header">
                            <div class="vte-header-copy">
                                <div class="vte-title">触屏手势</div>
                                <div class="vte-subtitle">Dux · Material 3 · mpv 手势标准</div>
                            </div>
                            <button id="vte-close-button" class="vte-button" type="button" data-action="close">${closeIcon}</button>
                        </div>

                        <details class="vte-section">
                            <summary>${buildSummaryRow("单击", singleTapIcon, "vte-summary-icon-purple")}</summary>
                            ${buildNumberRow("进度条显示时长", "pbDuration", 1, 10, 1, "s")}
                        </details>

                        <details class="vte-section">
                            <summary>${buildSummaryRow("双击", doubleTapIcon, "vte-summary-icon-purple")}</summary>
                            ${buildSwitchRow("双击暂停", "doubleTapPause")}
                            ${buildNumberRow("双击判定间隔", "clickTimeout", 100, 1000, 100, "ms")}
                        </details>

                        <details class="vte-section">
                            <summary>${buildSummaryRow("长按", longPressIcon, "vte-summary-icon-blue")}</summary>
                            ${buildSwitchRow("长按倍速", "longPressSpeed")}
                            ${buildNumberRow("长按播放速度", "targetSpeed", 0.25, 10, 0.25, "×")}
                            ${buildNumberRow("长按触发延迟", "pressDelay", 100, 1000, 100, "ms")}
                        </details>

                        <details class="vte-section" open>
                            <summary>${buildSummaryRow("横向滑动", horizontalSwipeIcon, "vte-summary-icon-green")}</summary>
                            ${buildSwitchRow("横向滑动快进", "horizontalSwipeSeek")}
                            ${buildNumberRow("整屏跨度", "seekFullSpan", 15, 300, 15, "s")}
                            ${buildNumberRow("阻尼指数", "seekDamping", 1, 2.5, 0.1, "")}
                            ${buildNumberRow("超长片跨度下限", "seekSpanFloorFrac", 0, 0.1, 0.01, "")}
                            ${buildNumberRow("短片跨度上限", "seekSpanCeilFrac", 0.1, 1, 0.1, "")}
                            ${buildSwitchRow("左右 1/4 点击快进步进", "edgeSeekEnabled")}
                            ${buildNumberRow("边缘点击步长", "edgeSeekStep", 5, 30, 5, "s")}
                        </details>

                        <details class="vte-section">
                            <summary>${buildSummaryRow("纵向滑动", verticalSwipeIcon, "vte-summary-icon-orange")}</summary>
                            ${buildSelectRow("左侧（上滑增亮）", "verticalSwipeLeft", VERTICAL_ACTIONS)}
                            ${buildSelectRow("中间（下滑全屏）", "verticalSwipeMiddle", VERTICAL_ACTIONS)}
                            ${buildSelectRow("右侧（上滑增音）", "verticalSwipeRight", VERTICAL_ACTIONS)}
                            ${buildNumberRow("音量灵敏度", "verticalSens", 20, 300, 10, "%")}
                            ${buildNumberRow("亮度滑动距离", "brightnessRange", 1, 6, 0.5, " 屏")}
                            ${buildNumberRow("全屏滑动阈值", "fullscreenDragDistance", 20, 200, 10, "px")}
                            ${buildNumberRow("最低亮度", "minBrightness", 0, 50, 5, "%")}
                            ${buildNumberRow("最高亮度", "maxBrightness", 20, 300, 10, "%")}
                            ${buildNumberRow("最大音量", "maxVolume", 20, 300, 10, "%")}
                        </details>

                        <details class="vte-section">
                            <summary>${buildSummaryRow("按钮区域", buttonAreaIcon, "vte-summary-icon-red")}</summary>
                            ${buildSelectRow("左侧", "leftButtonAction", BUTTON_ACTIONS)}
                            ${buildSelectRow("右侧", "rightButtonAction", BUTTON_ACTIONS)}
                            ${buildNumberRow("按钮大小", "buttonSizeRatio", 1, 10, 0.5, "%")}
                            ${buildNumberRow("按钮边距", "buttonSideRatio", 1, 10, 0.5, "%")}
                            ${buildNumberRow("跳转时长", "btnSeekStep", 1, 30, 1, "s")}
                        </details>

                        <div class="vte-footer">
                            <button id="vte-reset-button" class="vte-button" type="button" data-action="reset">恢复默认</button>
                            <button id="vte-finish-button" class="vte-button" type="button" data-action="close">完成</button>
                        </div>
                    </div>
                </div>
            `);
            panel.style.cssText = `
                position: fixed;
                z-index: 2147483647;
                inset: 0;

                display: flex;
                align-items: center;
                justify-content: center;
                padding: 24px;

                background: rgba(0, 0, 0, 0.52);
                backdrop-filter: blur(16px);
                -webkit-backdrop-filter: blur(16px);
                font-family: "Noto Sans CJK SC", "Noto Sans SC", "HarmonyOS Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
            `;

            // 关闭面板，重置面板
            panel.addEventListener("click", (e) => {
                if (e.target.dataset.action === "close" || e.target === panel) {
                    panel.style.display = "none";
                    return;
                }

                if (e.target.dataset.action === "reset") {
                    userSettings = deepMerge(DEFAULT_SETTINGS, {});
                    saveSettings();
                    updateSettingsPanel(panel);
                    controllers.forEach((controller) => setupButtons(controller));
                    return;
                }

            });

            // 开关行，选择行
            panel.addEventListener("change", (e) => {
                const switchRow = e.target.closest(".vte-switch-row");
                if (switchRow) {
                    const key = switchRow.dataset.settingKey;
                    userSettings[key] = e.target.checked;
                    saveSettings();
                    controllers.forEach((controller) => setupButtons(controller));
                    return;
                }

                const selectRow = e.target.closest(".vte-select-row");
                if (selectRow) {
                    const key = selectRow.dataset.settingKey;
                    userSettings[key] = e.target.value;
                    saveSettings();
                    controllers.forEach((controller) => setupButtons(controller));
                    return;
                }
            });

            // 数值行
            panel.addEventListener("input", (e) => {
                const numberRow = e.target.closest(".vte-number-row");
                if (numberRow) {
                    const key = numberRow.dataset.settingKey;
                    const value = clamp(e.target.value, e.target.min, e.target.max);
                    userSettings[key] = value;
                    numberRow.querySelector(".vte-number-txt").textContent = formatNumberText(value, e.target.step, numberRow.dataset.unit);
                    saveSettings();
                    controllers.forEach((controller) => setupButtons(controller));
                    return;
                }
            });

            document.body.appendChild(panel);
        }
        panel.style.display = "flex";
        return panel;
    }

    GM_registerMenuCommand("设置", createSettingsPanel);

    // #endregion



    // ============================================================
    // #region HUD（Dux / Material 3 卡片）
    // ============================================================

    function createHud(c) {
        let hud = c.shield.querySelector("#" + HUD_ID);
        if (!hud) {
            hud = document.createElement("div");
            hud.id = HUD_ID;
            hud.className = "vte-hud vte-hud-no-bar";
            hud.setAttribute("aria-hidden", "true");
            setHTML(hud, `
                <div class="vte-hud-card">
                    <div class="vte-hud-icon"></div>
                    <div class="vte-hud-body">
                        <div class="vte-hud-label"></div>
                        <div class="vte-hud-value"></div>
                        <div class="vte-hud-bar"><div class="vte-hud-fill"></div></div>
                    </div>
                </div>
            `);
            c.shield.appendChild(hud);
        }
        return hud;
    }


    function showHud(c, options = {}) {
        if (!c?.shield) return;
        const {
            icon = "",
            label = "",
            value = "",
            frac = null,
            bar = false,
            persist = false,
            duration = HUD_DURATION,
        } = options;

        const hud = createHud(c);
        const iconEl = hud.querySelector(".vte-hud-icon");
        const labelEl = hud.querySelector(".vte-hud-label");
        const valueEl = hud.querySelector(".vte-hud-value");
        const fillEl = hud.querySelector(".vte-hud-fill");

        if (iconEl) setHTML(iconEl, icon);
        if (labelEl) labelEl.textContent = label;
        if (valueEl) valueEl.textContent = value;

        const hasBar = !!bar && frac !== null && Number.isFinite(Number(frac));
        hud.classList.toggle("vte-hud-no-bar", !hasBar);
        if (fillEl) {
            fillEl.style.width = hasBar ? `${clamp(Number(frac), 0, 1) * 100}%` : "0%";
        }

        clearTimeout(c.hudTimer);
        c.hudTimer = null;
        c.hudVisible = true;
        hud.setAttribute("aria-hidden", "false");
        hud.classList.add("vte-hud-visible");

        if (!persist) {
            c.hudTimer = setTimeout(() => hideHud(c), duration);
        }
    }


    function scheduleHideHud(c, delay = HUD_DURATION) {
        if (!c) return;
        clearTimeout(c.hudTimer);
        c.hudTimer = setTimeout(() => hideHud(c), delay);
    }


    function hideHud(c) {
        if (!c) return;
        clearTimeout(c.hudTimer);
        c.hudTimer = null;
        c.hudVisible = false;
        const hud = c.shield?.querySelector("#" + HUD_ID);
        if (hud) {
            hud.classList.remove("vte-hud-visible");
            hud.setAttribute("aria-hidden", "true");
        }
    }

    // #endregion



    // ============================================================
    // #region 按钮
    // ============================================================

    function createButton(c, id, action) {
        let button = c.shield.querySelector("#" + id);
        if (!button) {
            button = document.createElement("button");
            button.id = id;
            button.className = BUTTON_CLASS;
            button.type = "button";
            button.style.cssText = `
                position: absolute;
                z-index: 100002;
                top: 50%;
                transform: translateY(-50%);

                display: none;
                align-items: center;
                justify-content: center;
                border: 1px solid rgba(68, 71, 79, 0.55);
                border-radius: 999px;

                color: var(--vte-on-surface);
                background: rgba(29, 32, 36, 0.92);
                backdrop-filter: blur(14px) saturate(1.2);
                -webkit-backdrop-filter: blur(14px) saturate(1.2);
                box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
                opacity: 0;

                line-height: 1;

                cursor: pointer;
                pointer-events: none;
                user-select: none;
                touch-action: manipulation;
                transition: opacity ${Number(BUTTON_EXPAND_DURATION)/1000}s ease,
                            transform ${Number(BUTTON_EXPAND_DURATION)/1000}s ease;
            `;

            button.addEventListener("pointerdown", blockNativeEvent, true);
            button.addEventListener("pointerup", blockNativeEvent, true);
            button.addEventListener("click", (e) => {
                blockNativeEvent(e);
                if (!c.isLocked) showPBTemp(c);
                if (button.dataset.action == "lock") {
                    onLockButtonClick(c);
                } else if (button.dataset.action == "menu") {
                    onMenuButtonClick(c, button);
                } else if (button.dataset.action == "backward") {
                    onQuickSeek(c, -userSettings.btnSeekStep);
                } else if (button.dataset.action == "forward") {
                    onQuickSeek(c, userSettings.btnSeekStep);
                }
            }, true);

            c.shield.appendChild(button);
        }

        button.dataset.action = action;
        return button;
    }


    function setButtonVisible(button, visible, offsetY = 0) {
        if (button.dataset.visibleState === String(visible) && button.dataset.offsetY === String(offsetY)) return;
        button.dataset.visibleState = String(visible);
        button.dataset.offsetY = String(offsetY);

        clearTimeout(button.hideTimer);

        if (visible) {
            button.style.display = "flex";
            requestAnimationFrame(() => {
                button.style.opacity = "1";
                button.style.pointerEvents = "auto";
                button.style.transform = `translateY(calc(-50% + ${offsetY}px))`;
            });
        } else {
            button.style.opacity = "0";
            button.style.pointerEvents = "none";
            button.style.transform = "translateY(-50%)";
            button.hideTimer = setTimeout(() => { if (button.style.opacity === "0") button.style.display = "none"; }, BUTTON_EXPAND_DURATION);
        }
    }


    // 仅更新几何尺寸（每帧调用，开销低）
    function updateButtonsLayout(c) {
        const buttonSizeRatio = userSettings.buttonSizeRatio ?? DEFAULT_SETTINGS.buttonSizeRatio;
        const buttonSideRatio = userSettings.buttonSideRatio ?? DEFAULT_SETTINGS.buttonSideRatio;   
        const buttonSize = clamp(c.shield.clientWidth * buttonSizeRatio / 100, MIN_BUTTON_SIZE, MAX_BUTTON_SIZE);
        const buttonSide = c.shield.clientWidth * buttonSideRatio / 100;

        c.shield.querySelectorAll("." + BUTTON_CLASS).forEach((button) => {
            button.style.width = `${buttonSize}px`;
            button.style.height = `${buttonSize}px`;
            button.style.left = LEFT_BUTTON_IDS.includes(button.id) ? `${buttonSide}px` : "";
            button.style.right = RIGHT_BUTTON_IDS.includes(button.id) ? `${buttonSide}px` : "";
        });
    }


    // 更新图标与显隐状态（状态变化时调用）
    function updateButtonsState(c) {
        const buttonSizeRatio = userSettings.buttonSizeRatio ?? DEFAULT_SETTINGS.buttonSizeRatio;
        const buttonSize = clamp(c.shield.clientWidth * buttonSizeRatio / 100, MIN_BUTTON_SIZE, MAX_BUTTON_SIZE);
        const showMainButton = c.isLocked || c.isPBVisible;

        c.shield.querySelectorAll("." + BUTTON_CLASS).forEach((button) => {
            const isExpanded = c.expandedButtonIds.has(button.id);
            if (button.dataset.action == "lock") {
                setHTML(button, c.isLocked ? lockIcon : unlockIcon);
                setButtonVisible(button, showMainButton);
            } else if (button.dataset.action == "menu") {
                setHTML(button, isExpanded ? closeIcon : menuIcon);
                setButtonVisible(button, showMainButton);
            } else if (button.dataset.action == "backward") {
                setHTML(button, backwardIcon);
                setButtonVisible(button, showMainButton && isExpanded, -buttonSize * 1.25);
            } else if (button.dataset.action == "forward") {
                setHTML(button, forwardIcon);
                setButtonVisible(button, showMainButton && isExpanded, buttonSize * 1.25);
            } else {
                setHTML(button, "");
                setButtonVisible(button, false);
            }
        });
    }


    function setupButtons(c) {
        if (!c.shield) return;

        let leftAction = userSettings.leftButtonAction ?? DEFAULT_SETTINGS.leftButtonAction;
        let rightAction = userSettings.rightButtonAction ?? DEFAULT_SETTINGS.rightButtonAction;

        if (c.isLocked && leftAction !== "lock" && rightAction !== "lock") { c.isLocked = false; }
        if (leftAction !== "menu") LEFT_BUTTON_IDS.forEach((id) => c.expandedButtonIds.delete(id));
        if (rightAction !== "menu") RIGHT_BUTTON_IDS.forEach((id) => c.expandedButtonIds.delete(id));

        createButton(c, LEFT_BUTTON_ID, leftAction);
        createButton(c, LEFT_BACKWARD_BUTTON_ID, "backward");
        createButton(c, LEFT_FORWARD_BUTTON_ID, "forward");
        createButton(c, RIGHT_BUTTON_ID, rightAction);
        createButton(c, RIGHT_BACKWARD_BUTTON_ID, "backward");
        createButton(c, RIGHT_FORWARD_BUTTON_ID, "forward");
        updateButtonsLayout(c);
        updateButtonsState(c);
    }

    // #endregion



    // ============================================================
    // #region 全屏手势（中间区域：下滑进入 / 上滑退出）
    // ============================================================

    function getFullscreenTarget(c) {
        const video = c.video;
        if (!video) return null;
        const selectors = [
            ".html5-video-player", "#movie_player", ".dplayer",
            "[class*='video-player' i]", "[id*='video-player' i]",
            "[class*='player' i]", "[id*='player' i]"
        ];
        for (const selector of selectors) {
            const node = video.closest(selector);
            if (node && node !== document.body && node !== document.documentElement) return node;
        }
        return getVideoContainer(video) || video.parentElement || video;
    }


    function showFullscreenHud(c, fullscreen, failed = false) {
        if (failed) {
            showHud(c, {
                icon: fullscreenIcon,
                label: "显示",
                value: "全屏不可用",
                bar: false,
                duration: HUD_DURATION,
            });
            return;
        }
        showHud(c, {
            icon: fullscreen ? fullscreenExitIcon : fullscreenIcon,
            label: "显示",
            value: fullscreen ? "全屏" : "窗口",
            bar: false,
            duration: HUD_DURATION,
        });
    }


    function requestFullscreenFor(c) {
        const video = c.video;
        const target = getFullscreenTarget(c);
        try {
            const request = target?.requestFullscreen || target?.webkitRequestFullscreen || target?.mozRequestFullScreen || target?.msRequestFullscreen;
            if (request) {
                const result = request.call(target);
                if (result && typeof result.then === "function") {
                    result.then(() => showFullscreenHud(c, true)).catch(() => showFullscreenHud(c, true, true));
                } else {
                    showFullscreenHud(c, true);
                }
                return true;
            }
            if (video && typeof video.webkitEnterFullscreen === "function") {
                video.webkitEnterFullscreen();
                showFullscreenHud(c, true);
                return true;
            }
        } catch {}
        showFullscreenHud(c, true, true);
        return false;
    }


    function exitFullscreenFor(c) {
        try {
            const exit = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
            const fe = getFullscreenElement();
            if (fe && exit) {
                const result = exit.call(document);
                if (result && typeof result.then === "function") {
                    result.then(() => showFullscreenHud(c, false)).catch(() => showFullscreenHud(c, false));
                } else {
                    showFullscreenHud(c, false);
                }
                return true;
            }
            if (c.video?.webkitDisplayingFullscreen && typeof c.video.webkitExitFullscreen === "function") {
                c.video.webkitExitFullscreen();
                showFullscreenHud(c, false);
                return true;
            }
        } catch {}
        showFullscreenHud(c, false);
        return false;
    }


    function getFullscreenDragThreshold() {
        return clamp(Number(userSettings.fullscreenDragDistance) || 60, 20, 300);
    }


    function previewFullscreenGesture(c, deltaY) {
        const threshold = getFullscreenDragThreshold();
        const isFullscreen = isPlayerFullscreen(c);
        const want = deltaY >= threshold ? true : (deltaY <= -threshold ? false : null);
        if (want === null || want === isFullscreen) {
            if (c.fullscreenPreviewShown) {
                c.fullscreenPreviewShown = false;
                hideHud(c);
            }
            return;
        }
        c.fullscreenPreviewShown = true;
        showFullscreenHud(c, want);
        clearTimeout(c.hudTimer);
        c.hudTimer = null;
    }


    function finishFullscreenGesture(c, deltaY) {
        const threshold = getFullscreenDragThreshold();
        const isFullscreen = isPlayerFullscreen(c);
        c.fullscreenPreviewShown = false;
        if (deltaY === null || !Number.isFinite(deltaY)) {
            hideHud(c);
            return;
        }
        if (deltaY >= threshold && !isFullscreen) {
            requestFullscreenFor(c);
        } else if (deltaY <= -threshold && isFullscreen) {
            exitFullscreenFor(c);
        } else {
            hideHud(c);
        }
    }

    // #endregion



    // ============================================================
    // #region 锁定按钮
    // ============================================================

    function finishCurrentGesture(c) {
        clearTimeout(c.pressTimer);
        clearTimeout(c.clickTimer);
        c.clickTimer = null;

        if (c.video && c.gestureType != "") {
            if (c.gestureType == "speed") {
                onLongPressEnd(c);
            } else if (c.gestureType == "seek") {
                onSeekEnd(c);
            } else if (c.gestureType == "brightness") {
                onBrightnessEnd(c);
            } else if (c.gestureType == "volume") {
                onVolumeEnd(c);
            } else if (c.gestureType == "fullscreen") {
                finishFullscreenGesture(c, null);
            }
        }

        c.isDown = false;
        c.gestureType = "";
    }


    function onLockButtonClick(c) {
        c.isLocked = !c.isLocked;
        if (c.isLocked) {
            c.shield.style.pointerEvents = "auto";
            finishCurrentGesture(c);
            hidePB(c);
            setMouseCursorVisible(c, false);
            showHud(c, {
                icon: lockIcon,
                label: "手势区域",
                value: "已锁定",
                bar: false,
                duration: HUD_DURATION,
            });
        } else {
            c.shield.style.pointerEvents = "none";
            setMouseCursorVisible(c, null);
            showPBTemp(c);
            showHud(c, {
                icon: unlockIcon,
                label: "手势区域",
                value: "已解锁",
                bar: false,
                duration: HUD_DURATION,
            });
        }
        updateButtonsState(c);
    }

    // #endregion



    // ============================================================
    // #region 菜单按钮
    // ============================================================

    function onMenuButtonClick(c, button) {
        const buttonIds = button.id === LEFT_BUTTON_ID ? LEFT_BUTTON_IDS : RIGHT_BUTTON_IDS;
        const method = c.expandedButtonIds.has(button.id) ? "delete" : "add";
        buttonIds.forEach((id) => c.expandedButtonIds[method](id));
        updateButtonsState(c);
    }


    function onQuickSeek(c, seconds) {
        if (!c.video) return;
        const duration = Number.isFinite(c.video.duration) ? c.video.duration : Infinity;
        c.video.currentTime = clamp(c.video.currentTime + seconds, 0, duration);

        showHud(c, {
            icon: seconds > 0 ? forwardIcon : backwardIcon,
            label: seconds > 0 ? "快进" : "快退",
            value: `${seconds > 0 ? "+" : "−"}${Math.abs(seconds)} 秒`,
            bar: false,
            duration: HUD_SHORT_DURATION,
        });
    }

    // #endregion



    // ============================================================
    // #region 鼠标指针
    // ============================================================

    function setMouseCursorVisible(c, visible) {
        if (!c?.video) return;

        visible = null; // 新增：禁用脚本对鼠标指针显隐的控制, 目前有bug

        const elements = [
            c.video,
            c.video.parentElement,
            c.shield,
        ];

        elements.forEach((element) => {
            if (!(element instanceof Element)) return;

            if (visible === true) {
                element.classList.add("vte-cursor-visible");
                element.classList.remove("vte-cursor-hidden");
            } else if (visible === false) {
                element.classList.remove("vte-cursor-visible");
                element.classList.add("vte-cursor-hidden");
            } else if (visible === null) {
                element.classList.remove("vte-cursor-visible");
                element.classList.remove("vte-cursor-hidden");
            }
        });

        if (visible === null) {
            clearTimeout(c.cursorTimer);
            c.cursorTimer = null;
        }
    }


    function showMouseCursorTemp(c) {
        setMouseCursorVisible(c, true);
        c.cursorTimer = resetTimeout(c.cursorTimer, () => setMouseCursorVisible(c, false), 500);
    }

    // #endregion



    // ============================================================
    // #region 单指单击：进度条
    // ============================================================

    function sendMouseEvent(element, type, x = 0, y = 0) {
        if (!element) return;
        try {
            element.dispatchEvent(new win.MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                composed: true,
                view: win,
                clientX: x,
                clientY: y,
            }));
        } catch {}
    }

    
    // 作为模拟鼠标事件被 isTrusted 校验拦截时的原生控制栏兜底方案。
    function toggleNativePB(video, visible) {
        const ytPlayer = video.closest(".html5-video-player, #movie_player");
        if (ytPlayer) {
            ytPlayer.classList.toggle("ytp-autohide", !visible);
        }

        const dPlayer = video.closest(".dplayer");
        if (dPlayer) {
            dPlayer.classList.toggle("dplayer-hide-controller", !visible);
        }
    }


    function showPB(c) {
        if (!c.video) return;
        c.isPBVisible = true;
        updateButtonsState(c);
        setMouseCursorVisible(c, true);

        clearInterval(c.pbKeepTimer);
        clearTimeout(c.pbHideTimer);
        c.pbKeepTimer = null;
        c.pbHideTimer = null;

        const moveMouse = () => {
            const rect = c.video.getBoundingClientRect();
            const x = rect.left + rect.width / 2;
            const y = rect.top + rect.height * 0.1;
            getVideoRelatedElements(c.video).forEach((target) => sendMouseEvent(target, "mousemove", x, y));
            toggleNativePB(c.video, true);
        };

        moveMouse();
        c.pbKeepTimer = setInterval(moveMouse, 1000);
    }


    function hidePB(c) {
        if (!c.video) return;
        c.isPBVisible = false;
        updateButtonsState(c);
        setMouseCursorVisible(c, false);

        clearInterval(c.pbKeepTimer);
        clearTimeout(c.pbHideTimer);
        c.pbKeepTimer = null;
        c.pbHideTimer = null;

        const rect = c.video.getBoundingClientRect();
        const x = rect.right + 10;
        const y = rect.bottom + 10;
        getVideoRelatedElements(c.video).forEach((target) => {
            sendMouseEvent(target, "mouseleave", x, y);
            sendMouseEvent(target, "mouseout", x, y);
        });
        toggleNativePB(c.video, false);
    }


    function showPBTemp(c) {
        showPB(c);
        c.pbHideTimer = resetTimeout(c.pbHideTimer, () => hidePB(c), userSettings.pbDuration * 1000);
    }

    // #endregion



    // ============================================================
    // #region 单指双击：播放暂停
    // ============================================================

    function onDoubleTap(c) {
        if (!c.video) return;
        const video = c.video;
        const willPlay = video.paused;
        if (willPlay) {
            const p = video.play();
            if (p && typeof p.catch === "function") p.catch(() => {});
        } else {
            video.pause();
        }
        showHud(c, {
            icon: willPlay ? playIcon : pauseIcon,
            label: "播放状态",
            value: willPlay ? "播放中" : "已暂停",
            bar: false,
            duration: HUD_SHORT_DURATION,
        });
    }

    // #endregion



    // ============================================================
    // #region 单指长按：倍速播放（默认 2.0×，松手恢复）
    // ============================================================

    function onLongPressStart(c) {
        if (!c.video) return;
        c.originalSpeed = Number.isFinite(c.video.playbackRate) && c.video.playbackRate > 0 ? c.video.playbackRate : 1;
        const speed = Number(userSettings.targetSpeed) || 2;
        c.video.playbackRate = speed;
        showHud(c, {
            icon: forwardIcon,
            label: "长按快进",
            value: formatSpeed(speed),
            bar: false,
            persist: true,
        });
    }


    function onLongPressEnd(c) {
        if (!c.video) return;
        if (c.originalSpeed) {
            c.video.playbackRate = c.originalSpeed;
            c.originalSpeed = null;
        }
        hideHud(c);
    }

    // #endregion



    // ============================================================
    // #region 横向滑动：阻尼自适应调节进度（拖动中 50ms 节流预览）
    // ============================================================

    function applySeek(c, time, fast) {
        if (!c.video) return;
        const duration = Number(c.video.duration);
        const target = clamp(time, 0, Number.isFinite(duration) ? duration : time);
        try {
            if (fast && typeof c.video.fastSeek === "function") c.video.fastSeek(target);
            else c.video.currentTime = target;
        } catch {
            try { c.video.currentTime = target; } catch {}
        }
    }


    function showSeekHud(c, time, duration, persist) {
        showHud(c, {
            icon: forwardIcon,
            label: "播放进度",
            value: `${formatTime(time)} / ${formatTime(duration)}`,
            frac: duration > 0 ? clamp(time / duration, 0, 1) : 0,
            bar: true,
            persist,
        });
    }


    // 与视频总时长解耦的阻尼自适应映射：短位移做秒级微调，长位移依然能快速跨片
    // 参考 Fushi VideoHorizontalSeekGesture (norm^gamma) 与 VLC 非线性滑动曲线
    function resolveSeekSpan(duration) {
        const base = clamp(Number(userSettings.seekFullSpan) || 90, 5, 600);
        const floorFrac = clamp(Number(userSettings.seekSpanFloorFrac) || 0, 0, 0.2);
        const ceilFrac = clamp(Number(userSettings.seekSpanCeilFrac) || 0.5, 0.05, 1);
        const floor = Math.min(duration, Math.max(15, duration * floorFrac));
        const ceil = Math.min(duration, Math.max(floor, duration * ceilFrac));
        return clamp(base, floor, ceil);
    }


    function seekDeltaFromDrag(dragDx, width, duration, position) {
        if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(width) || width <= 0) return 0;
        const span = resolveSeekSpan(duration);
        const gamma = clamp(Number(userSettings.seekDamping) || 1.5, 1, 3);
        const magnitude = Math.pow(clamp(Math.abs(dragDx) / width, 0, 1), gamma) * span;
        const delta = dragDx < 0 ? -magnitude : magnitude;
        const target = clamp(position + delta, 0, duration);
        return target - position;
    }


    function onSeekStart(c, clientX) {
        if (!c.video) return;
        const duration = Number(c.video.duration);
        if (!Number.isFinite(duration) || duration <= 0) return;
        c.seekOriginX = clientX;
        c.seekOriginTime = Number(c.video.currentTime);
        c.seekTarget = c.seekOriginTime;
        showSeekHud(c, c.seekTarget, duration, true);
    }


    function onSeek(c, clientX) {
        if (!c.video) return;
        const duration = Number(c.video.duration);
        if (!Number.isFinite(duration) || duration <= 0) return;
        const width = Math.max(1, c.shield.getBoundingClientRect().width);
        const delta = seekDeltaFromDrag(clientX - c.seekOriginX, width, duration, c.seekOriginTime);
        c.seekTarget = clamp(c.seekOriginTime + delta, 0, duration);
        showSeekHud(c, c.seekTarget, duration, true);

        if (!c.seekTimer) {
            c.seekTimer = setTimeout(() => {
                c.seekTimer = null;
                if (c.isDown && c.gestureType === "seek" && Number.isFinite(c.seekTarget)) {
                    applySeek(c, c.seekTarget, true);
                }
            }, 50);
        }
    }


    // 边缘点击快进/快退：mpv 风格 ±10s，可连续点击叠加
    function onEdgeSeek(c, direction) {
        if (!c.video) return false;
        const duration = Number(c.video.duration);
        if (!Number.isFinite(duration) || duration <= 0) return false;
        const step = clamp(Number(userSettings.edgeSeekStep) || 10, 1, 120);
        const target = clamp(c.video.currentTime + direction * step, 0, duration);
        applySeek(c, target, false);
        showHud(c, {
            icon: direction > 0 ? forwardIcon : backwardIcon,
            label: direction > 0 ? "快进" : "快退",
            value: `${direction > 0 ? "+" : "−"}${step} 秒`,
            frac: target / duration,
            bar: true,
            duration: HUD_SHORT_DURATION,
        });
        return true;
    }


    function onSeekEnd(c) {
        if (!c.video) return;
        clearTimeout(c.seekTimer);
        c.seekTimer = null;
        const duration = Number(c.video.duration);
        if (Number.isFinite(c.seekTarget)) {
            applySeek(c, c.seekTarget, false);
            if (Number.isFinite(duration) && duration > 0) showSeekHud(c, c.seekTarget, duration, false);
            else scheduleHideHud(c, HUD_DURATION);
        } else {
            scheduleHideHud(c, HUD_DURATION);
        }
    }

    // #endregion



    // ============================================================
    // #region 纵向滑动：调节亮度
    // ============================================================

    function getCurrentBrightnessPercent(video) {
        const filter = video?.style?.filter || "";
        const match = filter.match(/brightness\(\s*([\d.]+)(%?)\s*\)/i);
        if (!match) return 100;
        const raw = parseFloat(match[1]);
        if (!Number.isFinite(raw)) return 100;
        return match[2] ? raw : raw * 100;
    }


    function setBrightnessPercent(video, percent) {
        const factor = Math.round(clamp(percent, 0, 4000) / 100 * 1000) / 1000;
        const filter = video.style.filter || "";
        const pattern = /brightness\(\s*([\d.]+)(%?)\s*\)/i;
        if (pattern.test(filter)) {
            video.style.filter = filter.replace(pattern, `brightness(${factor})`);
        } else {
            const trimmed = filter.trim();
            video.style.filter = trimmed ? `${trimmed} brightness(${factor})` : `brightness(${factor})`;
        }
    }


    function getBrightnessBounds() {
        const min = clamp(Number(userSettings.minBrightness) || 0, 0, 100);
        const max = Math.max(min, clamp(Number(userSettings.maxBrightness) || 100, 1, 400));
        return { min, max };
    }


    function showBrightnessHud(c, percent, persist) {
        const pct = Math.round(percent);
        showHud(c, {
            icon: brightnessIcon,
            label: "亮度",
            value: `${pct}%`,
            frac: clamp(pct / 100, 0, 1),
            bar: true,
            persist,
        });
    }


    function onBrightnessStart(c, clientY) {
        const { min, max } = getBrightnessBounds();
        c.prevY = clientY;
        c.startVal = clamp(getCurrentBrightnessPercent(c.video), min, max);
    }


    function onBrightness(c, clientY) {
        if (!c.video) return;
        const height = Math.max(1, c.shield.getBoundingClientRect().height);
        const range = Math.max(0.5, Number(userSettings.brightnessRange) || 3);
        const { min, max } = getBrightnessBounds();
        c.startVal = clamp(c.startVal + (c.prevY - clientY) / height / range * 100, min, max);
        c.prevY = clientY;
        setBrightnessPercent(c.video, c.startVal);
        showBrightnessHud(c, c.startVal, true);
    }


    function onBrightnessEnd(c) {
        scheduleHideHud(c, HUD_DURATION);
    }

    // #endregion



    // ============================================================
    // #region 纵向滑动：调节音量
    // ============================================================

    // 跨域且未开启 CORS 的媒体一旦接入 Web Audio 会被静音；
    // 只有同源 / blob / 带 CORS 的媒体才允许 >100% 增益，否则限制在 100%。
    function canUseWebAudioGain(video) {
        if (!video) return false;
        if (video.crossOrigin === "anonymous" || video.crossOrigin === "use-credentials") return true;
        try {
            const src = video.currentSrc || video.src || "";
            if (!src) return false;
            if (src.startsWith("blob:") || src.startsWith("data:")) return true;
            const url = new URL(src, location.href);
            return url.origin === location.origin;
        } catch {
            return false;
        }
    }


    function getGainNode(c) {
        if (c.gainNode) return c.gainNode;

        const stored = audioStores.get(c.video);
        if (stored) {
            c.ctx = stored.ctx;
            c.sourceNode = stored.sourceNode;
            c.gainNode = stored.gainNode;
            return c.gainNode;
        }

        if (!canUseWebAudioGain(c.video)) return null;

        try {
            const AudioCtx = win.AudioContext || win.webkitAudioContext;
            if (!AudioCtx) return null;
            c.ctx = c.ctx || new AudioCtx();
            if (c.ctx.state === "suspended") {
                const resumed = c.ctx.resume();
                if (resumed && typeof resumed.catch === "function") resumed.catch(() => {});
            }
            c.sourceNode = c.ctx.createMediaElementSource(c.video);
            c.gainNode = c.ctx.createGain();
            c.gainNode.gain.value = 1;
            c.sourceNode.connect(c.gainNode);
            c.gainNode.connect(c.ctx.destination);
            audioStores.set(c.video, {
                ctx: c.ctx,
                sourceNode: c.sourceNode,
                gainNode: c.gainNode,
            });
            return c.gainNode;
        } catch {
            c.gainNode = null;
            return null;
        }
    }


    function getEffectiveVolumePercent(c) {
        if (!c.video) return 0;
        if (!c.gainNode) {
            const stored = audioStores.get(c.video);
            if (stored) {
                c.ctx = stored.ctx;
                c.sourceNode = stored.sourceNode;
                c.gainNode = stored.gainNode;
            }
        }
        const base = Number.isFinite(c.video.volume) ? c.video.volume : 1;
        const gainValue = c.gainNode?.gain && Number.isFinite(c.gainNode.gain.value) ? c.gainNode.gain.value : 1;
        return clamp(base * gainValue, 0, 10) * 100;
    }


    function setEffectiveVolumePercent(c, desiredPercent) {
        const video = c.video;
        const maxVolume = Math.max(20, Number(userSettings.maxVolume) || 130);
        const target = clamp(desiredPercent, 0, maxVolume);

        if (target <= 100) {
            video.volume = clamp(target / 100, 0, 1);
            if (c.gainNode) c.gainNode.gain.value = 1;
            return { actual: target, capped: false };
        }

        if (!canUseWebAudioGain(video)) {
            video.volume = 1;
            if (c.gainNode) c.gainNode.gain.value = 1;
            return { actual: 100, capped: true };
        }

        const gainNode = getGainNode(c);
        if (!gainNode) {
            video.volume = 1;
            return { actual: 100, capped: true };
        }

        video.volume = 1;
        gainNode.gain.value = clamp(target / 100, 1, maxVolume / 100);
        return { actual: target, capped: false };
    }


    function showVolumeHud(c, percent, capped, persist) {
        const muted = !!c.video?.muted || percent <= 0.5;
        const pct = Math.round(percent);
        showHud(c, {
            icon: muted ? volumeOffIcon : volumeIcon,
            label: muted ? "静音" : (capped ? "音量 · 已达上限" : "音量"),
            value: `${pct}%`,
            frac: clamp(pct / 100, 0, 1),
            bar: true,
            persist,
        });
    }


    function onVolumeStart(c, clientY) {
        c.prevY = clientY;
        c.startVal = getEffectiveVolumePercent(c);
    }


    function onVolume(c, clientY) {
        if (!c.video) return;
        const height = Math.max(1, c.shield.getBoundingClientRect().height);
        const sens = Math.max(10, Number(userSettings.verticalSens) || 100);
        const desired = c.startVal + (c.prevY - clientY) / height * sens;
        c.prevY = clientY;
        const { actual, capped } = setEffectiveVolumePercent(c, desired);
        c.startVal = actual;
        showVolumeHud(c, actual, capped, true);
    }


    function onVolumeEnd(c) {
        scheduleHideHud(c, HUD_DURATION);
    }

    // #endregion



    // ============================================================
    // #region 手势识别与分发
    // ============================================================

    function handleDown(c, e) {
        blockNativeEvent(e);
        if (c.isLocked) return;
        if (!e.isPrimary || e.button == 2) return;

        const video = c.video;
        if (!video) return;

        c.isDown = true;
        c.gestureType = "";
        c.startX = e.clientX;
        c.startY = e.clientY;
        c.fullscreenDeltaY = 0;
        c.fullscreenPreviewShown = false;

        // 启动长按计时器（mpv 默认 300ms 后进入 2× 快进）
        if (userSettings.longPressSpeed) {
            const pressDelay = clamp(Number(userSettings.pressDelay) || 300, 100, 2000);
            c.pressTimer = setTimeout(() => {
                if (c.gestureType == "") {
                    c.gestureType = "speed";
                    onLongPressStart(c);
                }
            }, pressDelay);
        }
    }


    function handleMove(c, e) {
        blockNativeEvent(e);
        if (c.isLocked) return;
        if (!c.isDown) return;

        const video = c.video;
        if (!video) return;

        c.deltaX = e.clientX - c.startX;
        c.deltaY = c.startY - e.clientY;
        c.absX = Math.abs(c.deltaX);
        c.absY = Math.abs(c.deltaY);

        // 手势未确定，判断滑动方向
        if (c.gestureType == "" && (c.absX > 15 || c.absY > 15)) {
            clearTimeout(c.pressTimer);

            if (c.absX > c.absY) {
                if (userSettings.horizontalSwipeSeek) {
                    c.gestureType = "seek";
                    onSeekStart(c, c.startX);
                } else {
                    c.gestureType = "none";
                }
            } else {
                const zone = getGestureZone(c.shield, c.startX);
                const action = getVerticalActionFor(zone);

                if (action == "brightness") {
                    c.gestureType = "brightness";
                    onBrightnessStart(c, c.startY);
                } else if (action == "volume") {
                    c.gestureType = "volume";
                    onVolumeStart(c, c.startY);
                } else if (action == "fullscreen") {
                    c.gestureType = "fullscreen";
                    c.fullscreenDeltaY = 0;
                } else {
                    c.gestureType = "none";
                }
            }
        }

        // 手势已确定，持续更新
        if (c.gestureType == "seek") {
            onSeek(c, e.clientX);
        } else if (c.gestureType == "brightness") {
            onBrightness(c, e.clientY);
        } else if (c.gestureType == "volume") {
            onVolume(c, e.clientY);
        } else if (c.gestureType == "fullscreen") {
            c.fullscreenDeltaY = e.clientY - c.startY;
            previewFullscreenGesture(c, c.fullscreenDeltaY);
        }
    }


    function handleUp(c, e) {
        blockNativeEvent(e);
        if (c.isLocked) return;
        clearTimeout(c.pressTimer);

        const video = c.video;
        if (!video) {
            c.isDown = false;
            c.gestureType = "";
            return;
        }

        c.deltaX = e.clientX - c.startX;
        c.deltaY = c.startY - e.clientY;
        c.absX = Math.abs(c.deltaX);
        c.absY = Math.abs(c.deltaY);

        // 无滑动、无长按 → 边缘快进/快退、单击显隐或双击暂停
        if (c.gestureType == "" && (c.absX < 10 && c.absY < 10)) {
            const rect = c.shield.getBoundingClientRect();
            const relX = (c.startX - rect.left) / Math.max(1, rect.width);
            const edgeDir = userSettings.edgeSeekEnabled && relX >= 0 && relX <= 1
                ? (relX <= 0.25 ? -1 : relX >= 0.75 ? 1 : 0)
                : 0;
            if (edgeDir && onEdgeSeek(c, edgeDir)) {
                // 边缘连续点击即刻生效，不进入单击/双击判定
            } else {
                const clickTimeout = clamp(Number(userSettings.clickTimeout) || 220, 100, 1000);
                if (!c.clickTimer) {
                    c.clickTimer = setTimeout(() => {
                        c.clickTimer = null;
                        c.isPBVisible ? hidePB(c) : showPBTemp(c);
                    }, clickTimeout);
                } else {
                    clearTimeout(c.clickTimer);
                    c.clickTimer = null;
                    if (userSettings.doubleTapPause) onDoubleTap(c);
                }
            }
        }

        // 手势结束收尾
        if (c.gestureType == "speed") {
            onLongPressEnd(c);
        } else if (c.gestureType == "seek") {
            onSeekEnd(c);
        } else if (c.gestureType == "brightness") {
            onBrightnessEnd(c);
        } else if (c.gestureType == "volume") {
            onVolumeEnd(c);
        } else if (c.gestureType == "fullscreen") {
            c.fullscreenDeltaY = e.clientY - c.startY;
            finishFullscreenGesture(c, c.fullscreenDeltaY);
        }

        c.isDown = false;
        c.gestureType = "";
    }

    // #endregion



    // ============================================================
    // #region 控件命中与放行判断
    // ============================================================

    function isVteElement(element) {
        if (!(element instanceof Element)) return false;
        return !!element.closest(`#${SHIELD_ID}, #${SETTINGS_PANEL_ID}`);
    }


    function isSubtitleElement(element) {
        if (!(element instanceof Element)) return false;

        // 如果它本身是按钮/链接/输入控件，不要当字幕排除，避免误伤字幕开关按钮。
        if (element.closest("button, a[href], input, select, textarea, [role='button'], [role='link'], [tabindex]:not([tabindex='-1'])")) return false;

        return !!element.closest([
            "[id*='caption' i]",
            "[class*='caption' i]",
            "[data-purpose*='caption' i]",
            "[id*='subtitle' i]",
            "[class*='subtitle' i]",
            "[data-purpose*='subtitle' i]",
            "[id*='text-track' i]",
            "[class*='text-track' i]",
            "[class*='shaka-text' i]",
            "[class*='ytp-caption' i]",
            "[class*='vjs-text-track' i]"
        ].join(","));
    }


    function isVisibleElement(element) {
        if (!(element instanceof Element)) return false;

        const rect = element.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return false;
        if (rect.right <= 0 || rect.left >= window.innerWidth) return false;
        if (rect.bottom <= 0 || rect.top >= window.innerHeight) return false;
        if (getComputedStyle(element).pointerEvents === "none") return false;

        for (let node = element; node && node instanceof Element; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.display === "none") return false;
            if (style.visibility === "hidden" || style.visibility === "collapse") return false;
            if (Number(style.opacity) <= 0.05) return false;
        }

        return true;
    }


    function isSameSizeAsVideoArea(c, element) {
        if (!c?.video || !(element instanceof Element)) return false;

        const videoRect = c.video.getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        const tolerance = 100;

        return Math.abs(rect.width - videoRect.width) <= tolerance * 2 &&
            Math.abs(rect.height - videoRect.height) <= tolerance * 2 &&
            Math.abs(rect.left - videoRect.left) <= tolerance &&
            Math.abs(rect.right - videoRect.right) <= tolerance &&
            Math.abs(rect.top - videoRect.top) <= tolerance &&
            Math.abs(rect.bottom - videoRect.bottom) <= tolerance;
    }


    function overlapsVideoArea(c, element) {
        if (!c?.video || !(element instanceof Element)) return false;

        const videoRect = c.video.getBoundingClientRect();
        const rect = element.getBoundingClientRect();

        return rect.right > videoRect.left &&
            rect.left < videoRect.right &&
            rect.bottom > videoRect.top &&
            rect.top < videoRect.bottom;
    }


    // 判断当前点击是否命中了视频区域内应放行的原生控件。
    function isWidgetTarget(c, e) {
        const elements = document.elementsFromPoint(e.clientX, e.clientY);
        for (const element of elements) {
            if (!(element instanceof Element)) continue;                    // 排除非 DOM 元素
            if (isVteElement(element)) continue;                            // 排除脚本自己创建的元素
            if (element === c.video || element.contains(c.video)) continue; // 排除 video 本身，以及包含 video 的容器
            if (isSubtitleElement(element)) continue;                       // 排除字幕显示层
            if (!isVisibleElement(element)) continue;                       // 排除不可见或不能接收指针事件的元素
            if (isSameSizeAsVideoArea(c, element)) continue;                // 排除尺寸和位置几乎等同于视频区域的覆盖层
            if (!overlapsVideoArea(c, element)) continue;                   // 排除没有和视频区域重叠的元素
            return true; 
        }
        return false; 
    }

    // #endregion



    // ============================================================
    // #region 全局事件接管
    // ============================================================

    let activeController = null;
    let activePointerId = null;
    let lastMouseController = null;
    let blockNativeClickUntil = 0;


    // 根据坐标找到当前视频区域对应的控制器。
    function getControllerAtPoint(x, y) {
        const list = Array.from(controllers.values()).reverse();

        for (const c of list) {
            if (!c?.shield || c.shield.style.display === "none") continue;
            const rect = c.shield.getBoundingClientRect();
            if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return c;
        }

        return null;
    }


    function onPointerDown(e) {
        if (!e.isPrimary || e.button === 2) return;
        if (isVteElement(e.target)) return;
        
        const c = getControllerAtPoint(e.clientX, e.clientY);
        if (!c) return;

        if (isWidgetTarget(c, e)) return;

        activeController = c;
        activePointerId = e.pointerId;
        blockNativeClickUntil = Date.now() + NATIVE_CLICK_BLOCK_DURATION;

        handleDown(c, e);
    }


    function onPointerMove(e) {
        if (!activeController) return;
        if (e.pointerId !== activePointerId) return;
        handleMove(activeController, e);
    }


    function onPointerEnd(e) {
        if (!activeController) return;
        if (e.pointerId !== activePointerId) return;

        const c = activeController;
        const hadGesture = c.gestureType !== "";

        handleUp(c, e);
        if (hadGesture) blockNativeClickUntil = Date.now() + NATIVE_CLICK_BLOCK_DURATION;

        activeController = null;
        activePointerId = null;
    }


    function onMouseMove(e) {
        if (!(e.target instanceof Element)) return;

        const hitShield = e.target.closest(`#${SHIELD_ID}`);
        const c = hitShield ? Array.from(controllers.values()).find((c) => c.shield === hitShield) : getControllerAtPoint(e.clientX, e.clientY);
        const isSideButton = !!e.target.closest(`.${BUTTON_CLASS}`);

        if (lastMouseController && lastMouseController !== c && !lastMouseController.isDown && !lastMouseController.isLocked)
            hidePB(lastMouseController);
        lastMouseController = c;

        if (!c) return;

        if (c.isLocked) {
            blockNativeEvent(e);
            if (c.isPBVisible) hidePB(c);
            showMouseCursorTemp(c);
            return;
        }

        if (isSideButton) {
            showPB(c);
            return;
        }

        if (c.isDown || e.isTrusted === false) return;
        if (isWidgetTarget(c, e)) return;

        showPBTemp(c);
    }


    function onMouseClick(e) {
        if (!(e.target instanceof Element)) return;
        if (e.target.closest(`.${BUTTON_CLASS}`)) return;

        const hitShield = e.target.closest(`#${SHIELD_ID}`);
        const c = hitShield ? Array.from(controllers.values()).find((controller) => controller.shield === hitShield) : getControllerAtPoint(e.clientX, e.clientY);

        if (!c) return;

        if (c.isLocked) {
            blockNativeEvent(e);
            if (c.isPBVisible) hidePB(c);
            showMouseCursorTemp(c);
            return;
        }

        if (isWidgetTarget(c, e)) return;
        if (Date.now() > blockNativeClickUntil) return;
        blockNativeEvent(e);
    }


    function bindGestureEvents() {
        if (bindGestureEvents.bound) return;
        bindGestureEvents.bound = true;

        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("pointermove", onPointerMove, true);
        document.addEventListener("pointerup", onPointerEnd, true);
        document.addEventListener("pointercancel", onPointerEnd, true);

        document.addEventListener("mousemove", onMouseMove, true);
        document.addEventListener("mousedown", onMouseClick, true);
        document.addEventListener("mouseup", onMouseClick, true);

        document.addEventListener("click", onMouseClick, true);
        document.addEventListener("dblclick", onMouseClick, true);
        document.addEventListener("auxclick", (e) => { if (getControllerAtPoint(e.clientX, e.clientY)) blockNativeEvent(e); }, true);
        document.addEventListener("contextmenu", (e) => { if (getControllerAtPoint(e.clientX, e.clientY)) blockNativeEvent(e); }, true);
    }

    // #endregion



    // ============================================================
    // #region 控制器 controller
    // ============================================================

    function setTouchAction(c) {
        getVideoRelatedElements(c.video).forEach((element) => {
            if (!(element instanceof HTMLElement)) return;
            if (element.dataset.vteOldTouchAction == null) {
                element.dataset.vteOldTouchAction = element.style.touchAction || "";
            }
            element.style.touchAction = "none";
        });
    }


    function restoreTouchAction(c) {
        getVideoRelatedElements(c.video).forEach((element) => {
            if (!(element instanceof HTMLElement)) return;
            element.style.touchAction = element.dataset.vteOldTouchAction || "";
            delete element.dataset.vteOldTouchAction;
        });
    }


    function createController(video) {
        const shield = document.createElement("div");
        shield.id = SHIELD_ID;
        shield.style.cssText = `
            position: fixed;
            z-index: ${SHIELD_Z_INDEX};
            top: 0;
            left: 0;
            width: 0;
            height: 0;
            pointer-events: none;
            overflow: visible;
        `;

        const c = {
            video,
            shield,

            isLocked: false,
            isPBVisible: true,
            expandedButtonIds: new Set(),

            // 手势会话状态
            isDown: false,
            gestureType: "",
            startX: 0, startY: 0,
            deltaX: 0, deltaY: 0,
            absX: 0, absY: 0,
            prevX: 0, prevY: 0,
            startVal: 0,
            originalSpeed: null,
            seekOriginX: 0, seekOriginTime: 0,
            seekTarget: null,
            fullscreenDeltaY: 0,
            fullscreenPreviewShown: false,

            // 计时器
            pressTimer: null,
            clickTimer: null,
            hudTimer: null,
            seekTimer: null,
            pbKeepTimer: null,
            pbHideTimer: null,
            cursorTimer: null,

            // 全屏状态记忆
            wasFullscreen: false,

            // 音频
            ctx: null,
            sourceNode: null,
            gainNode: null,
        };

        setTouchAction(c);
        document.body.appendChild(shield);
        setupButtons(c);
        return c;
    }


    function teardownController(c) {
        clearTimeout(c.pressTimer);
        clearTimeout(c.clickTimer);
        clearTimeout(c.hudTimer);
        clearTimeout(c.seekTimer);
        clearInterval(c.pbKeepTimer);
        clearTimeout(c.pbHideTimer);
        clearTimeout(c.cursorTimer);
        if (c.gestureType === "speed" && c.originalSpeed && c.video) {
            c.video.playbackRate = c.originalSpeed;
        }
        hideHud(c);
        setMouseCursorVisible(c, null);
        restoreTouchAction(c);
        c.shield?.remove();
    }


    function getVisibleRect(video) {
        const rect = video.getBoundingClientRect();
        const left = clamp(rect.left, 0, window.innerWidth);
        const right = clamp(rect.right, 0, window.innerWidth);
        const top = clamp(rect.top, 0, window.innerHeight);
        const bottom = clamp(rect.bottom, 0, window.innerHeight);
        return {
            rect,
            width: Math.max(0, right - left),
            height: Math.max(0, bottom - top)
        };
    }


    function isAdLikeVideo(video) {
        let node = video;
        for (let i = 0; node && i < 5; i += 1, node = node.parentElement) {
            const text = `${node.id || ""} ${node.className || ""}`;
            if (/(^|[\s_-])(ad|ads|advert|advertisement|promotion|sponsor)([\s_-]|$)/i.test(text)) return true;
        }
        return false;
    }


    function isVideoEligible(video) {
        if (!video || !video.isConnected) return false;
        if (isAdLikeVideo(video)) return false;

        const style = win.getComputedStyle(video);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;

        const { rect, width, height } = getVisibleRect(video);
        if (rect.width < MIN_VIDEO_WIDTH || rect.height < MIN_VIDEO_HEIGHT) return false;
        if (width < MIN_VIDEO_WIDTH || height < MIN_VIDEO_HEIGHT) return false;
        if (video.readyState === 0 && !video.currentSrc && !video.src) return false;

        return true;
    }


    function getVideoScore(video) {
        const { width, height } = getVisibleRect(video);
        let score = width * height;
        if (!video.paused && !video.ended) score += 100000000;
        if (video === document.pictureInPictureElement) score += 50000000;
        if (Number.isFinite(video.duration) && video.duration > 60) score += 10000;
        return score;
    }


    function selectPrimaryVideo() {
        let selectedVideo = null;
        let selectedScore = -1;

        document.querySelectorAll("video").forEach((video) => {
            if (!isVideoEligible(video)) return;
            const score = getVideoScore(video);
            if (score > selectedScore) {
                selectedVideo = video;
                selectedScore = score;
            }
        });

        return selectedVideo;
    }

    // #endregion



    // ============================================================
    // #region 初始化
    // ============================================================

    function syncLayout() {
        if (controllers.size === 0) {
            rafId = null;
            return;
        }

        const fe = getFullscreenElement();

        controllers.forEach((c) => {
            const video = c.video;
            if (!video.isConnected) return;

            const inFullscreen = isPlayerFullscreen(c);

            if (inFullscreen) {
                // 全屏：把遮罩挂进全屏元素内部（否则不会被渲染），铺满
                const host = (fe === video && video.parentElement) ? video.parentElement : fe;
                if (c.shield.parentElement !== host) host.appendChild(c.shield);
                c.shield.style.position = "absolute";
                c.shield.style.left = "0";
                c.shield.style.top = "0";
                c.shield.style.width = "100%";
                c.shield.style.height = "100%";
                c.shield.style.display = "";
            } else {
                // 普通：固定定位，实时贴合视频在视口中的位置
                if (c.shield.parentElement !== document.body) document.body.appendChild(c.shield);
                const rect = video.getBoundingClientRect();
                const tooSmall = rect.width < MIN_VIDEO_WIDTH || rect.height < MIN_VIDEO_HEIGHT;
                const offscreen = rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth;
                c.shield.style.display = (tooSmall || offscreen) ? "none" : "";
                c.shield.style.position = "fixed";
                c.shield.style.left = `${rect.left}px`;
                c.shield.style.top = `${rect.top}px`;
                c.shield.style.width = `${rect.width}px`;
                c.shield.style.height = `${rect.height}px`;
            }

            updateButtonsLayout(c);

            // 全屏状态变化时刷新按钮尺寸/偏移
            if (c.wasFullscreen !== inFullscreen) {
                c.wasFullscreen = inFullscreen;
                updateButtonsState(c);
            }
        });

        rafId = requestAnimationFrame(syncLayout);
    }


    function scan() {
        const primaryVideo = selectPrimaryVideo();

        controllers.forEach((c, video) => {
            if (!video.isConnected || video !== primaryVideo) {
                teardownController(c);
                controllers.delete(video);
            }
        });

        if (primaryVideo && !controllers.has(primaryVideo)) 
            controllers.set(primaryVideo, createController(primaryVideo));

        if (controllers.size > 0 && rafId == null) 
            rafId = requestAnimationFrame(syncLayout);
    }


    function scheduleScan() {
        if (scanTimer) return;
        scanTimer = setTimeout(() => { scanTimer = null; scan(); }, 250);
    }


    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setInterval(scheduleScan, 3000);

    window.addEventListener("resize", scheduleScan);
    window.addEventListener("pageshow", scheduleScan);
    window.addEventListener("popstate", scheduleScan);
    window.addEventListener("load", scan);

    bindGestureEvents();
    scan();

    // #endregion

})();
