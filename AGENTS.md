# Arkuzo Engineering Standard

## Core Mission
Build a **high-quality, visually polished native Windows wallpaper app with near-zero overhead** — minimal **RAM, GPU, and CPU** while active, and **~0% GPU / ~0% CPU** when covered, fullscreen, locked, or minimized to tray.

Never achieve lower resource usage by degrading visual quality. Achieve it through smart graphics engineering, clean scheduling, and strict lifecycle management.

## GPU Rules
- **~0% GPU when paused/covered/fullscreen**: Halt `requestAnimationFrame` loops and render timers immediately when paused or hidden while keeping the static frame visible.
- **No wasted 144Hz/240Hz wakeups**: When capped to 60 FPS or throttled to 24 FPS idle, use vsync-aligned `setTimeout` + `requestAnimationFrame` scheduling instead of spinning `rAF` every monitor refresh.
- **Hardware-accelerated shaders**:
  - Use pre-baked `gl.LINEAR` noise and spectrum textures instead of per-pixel procedural hash loops where visually identical.
  - Use 5-tap bilinear Gaussian blur passes, `mediump` for post-processing/blur/composite passes, and exact shader branch guards for skipped regions.
  - Use `powerPreference: 'default'` in WebGL context creation so integrated/idle power states are respected.
- **2D Canvas & Layering**:
  - Do not stack a full-screen 2D `<canvas>` over WebGL when WebGL draw calls (`gl.POINTS`, quads, instanced/batched triangles) can render the same elements.
  - Pre-bake gradients/sprites once at startup, use `setTransform` instead of per-particle `save()/restore()`, and skip 2D FX passes completely when clear/idle.

## RAM Rules
- **Single shared `CoreWebView2Environment`**: Share one WebView2 environment across all wallpaper surfaces; dispose the Manager UI WebView2 (`DisposeUi()`) whenever hidden to tray.
- **Zero GPU/memory leaks**: Reuse FBOs and textures in-place on resize (`texImage2D`), pre-allocate dynamic vertex buffers (`bufferSubData`), and avoid per-frame object/gradient allocations.
- **Lean native host**: Keep the host in `.NET 4.8` WinForms + WebView2 with minimal dependencies — no Electron or heavy background runtimes.

## CPU Rules
- **Telemetry & Audio**: Automatically pause `SystemTelemetry` and `AudioCaptureService` when all surfaces are paused/covered or the corresponding widgets/themes are disabled.
- **Zero layout thrashing (`ui/overlay.js`)**: Use `contain: layout style`, avoid double-reflow `--s: 1` resets, only run `autoFitWidgets()` when widget dimensions change, deduplicate `widgetBounds` IPC messages, and skip hidden legacy HUD updates.
- **Low-overhead networking**: Use conditional `If-None-Match` ETag polling for GitHub auto-updates and Workshop checks, and cache weather/API responses.

## Added Widgets
- **They belong to the user.** No update, theme or clean-up writes into `%LOCALAPPDATA%\Arkuzo\widgets` or changes their `own_…` settings.
- **What `docs/widgets.md` promises stays.** New fields and functions may be added, nothing is renamed, removed or drawn differently. `tests/widget-v1` is a widget from the first version and is never edited: when `tests/OwnWidgetsE2E.cs` fails on it, the change to the app is wrong. Built-in widgets never get a key that starts with `own_`.

## AI Access (MCP)
- **What AIs can do is written in `docs/ai-guide.md`**, which the `guide` tool returns. Change it together with every tool or widget function: an AI does not use what it is not told.
- **Descriptions of tools stay below 1000 characters** and name the guide. Apps cut longer ones.

## Mandatory Verification Gate
Before releasing any new wallpaper, shader, widget, or engine change:
1. Visually inspect 1920×1080 rendered screenshots to confirm full visual fidelity (no banding, tiling, missing elements, or regressions).
2. Measure real 3D GPU engine utilization, CPU usage, and memory footprint to verify near-zero overhead.

## Branches & Versions
The app updates itself from a GitHub branch: it downloads only the files that changed, checks them, and compares version numbers only. Users pick the branch under Settings → Update Branch.
- **`main` (default)**: stable. Only fixes and features the owner has confirmed working. Every push reaches new installs immediately.
- **`beta`**: testing and early features. Anything new or not yet tested on real hardware goes here first.
- **Bump the version when the app itself changes** with `release.ps1 -Version x.y.z -Notes ...`, and add a `CHANGELOG.md` entry. Without a higher number, nobody is offered the update.
- **Never bump it for Workshop themes**: every app reads the Workshop straight from `main` on GitHub, so a pushed theme (new or changed) is there at once. Commit it to `main`, merge into `beta`, leave `VERSION`, `version.json`, `CHANGELOG.md` and `Arkuzo.exe` alone. A changed theme gets a higher `version` in its own `octos.json`. Run `workshop/update-catalog.ps1` first: the Workshop only shows what is in `catalog.json`.
- **Beta is always higher than main**: main takes the next patch (1.5.2), beta the next minor (1.6.0). If main catches up, raise beta too.
- **Plain `x.y.z` only**: the updater ignores suffixes such as `-beta`.
- **After each main release, merge `main` into `beta`**. To promote a tested beta, merge `beta` into `main` and keep its version number.
