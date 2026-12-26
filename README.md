<div align="center">
  <img src="assets/logo.png" width="88" alt="Arkuzo Logo" />
  <h1>Arkuzo</h1>
  <p><strong>Lightweight native Windows wallpaper engine — one EXE of about 400 KB, shared WebView2, live desktop widgets, and ~0.02% GPU in games.</strong></p>

  <p>
    <img src="https://img.shields.io/github/v/release/arkuzodev/arkuzo-wallpaper-app?style=for-the-badge&label=version&color=38bdf8" alt="Latest version" />
    <img src="https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-0f172a?style=for-the-badge&logo=windows" alt="Windows 10/11" />
    <img src="https://img.shields.io/badge/.NET%204.8-WebView2-0f172a?style=for-the-badge" alt=".NET 4.8 + WebView2" />
    <img src="https://img.shields.io/badge/fullscreen%20GPU-~0.02%25-34d399?style=for-the-badge" alt="0.02% GPU when fullscreen" />
  </p>

  <p>
    <a href="#highlights">Highlights</a> •
    <a href="#showcase">Showcase</a> •
    <a href="#quick-start">Quick Start</a> •
    <a href="#desktop-widgets--adjust-mode">Desktop Widgets</a> •
    <a href="#online-workshop">Online Workshop</a> •
    <a href="#creating-custom-themes">Custom Themes</a> •
    <a href="#building-from-source">Build</a>
  </p>
</div>

<p align="center">
  <img src="docs/hero.jpg" alt="Arkuzo Space, a black hole in front of the Milky Way, with the clock, PC statistics, graphics card, weather and AI agents widgets" width="100%" />
</p>

---

## Highlights

| Feature | How Arkuzo Does It |
|---|---|
| **Single-EXE Setup** | `Arkuzo.exe` (about 500 KB) is its own installer: on a new PC it asks for a folder and downloads `WebView2Loader.dll`, `Microsoft.Web.WebView2.Core.dll`, and repo assets. If Arkuzo is already installed, it opens that one. |
| **Zero-Lag Gaming** | Universal `requestAnimationFrame` freeze gate pauses animations when fullscreen games, borderless fullscreen apps, or maximized windows cover the screen (~0.02% 3D GPU) while keeping the static wallpaper visible. |
| **Single Shared WebView2** | One shared `CoreWebView2Environment`; the Manager UI disposes its WebView2 controller when hidden to the system tray. |
| **Desktop Widgets** | **Clock**, **PC statistics**, **Graphics card** (AMD, Intel, NVIDIA), **Weather** with the next hours, **AI agents** and **Music player** on *any* wallpaper, in ten styles, each freely resizable. The Widgets page shows them all with switches and a live preview. |
| **A Theme per Display** | Give every monitor its own theme, or change themes by time, day and night, or shuffle. |
| **Your Own Videos & Pictures** | Drop an mp4, webm, mov, mkv, jpg, png, webp, gif, avif or bmp file into the window and it becomes a wallpaper. |
| **Quality & Battery** | High, Balanced or Low quality; on battery keep running, save power or pause. |
| **English & German** | The window, the widgets and the tray menu follow the Windows language or your choice in Settings. |
| **Widget Profiles** | Save whole layouts, switch between them, and share them as a small file. |
| **Theme Rotation** | A new theme after a set time, or one for the day and one for the night, by the clock or by the real sunrise and sunset in your city. |
| **Tray Controls** | Next theme, favorites, widget profiles, rotation and pause without opening the window. |
| **Backup** | Settings, favorites, profiles and your own themes in one file, also for moving to a new PC. |
| **Problem Reports** | Settings → Save report writes the log and PC details to a file, without your name, email address or location. Nothing is sent by itself. |
| **Interactive Adjust Mode** | Drag widgets directly on your live desktop with snap guides and resize per widget: pull an edge for width or height, the corner or scroll wheel for the scale (`LayoutOverlayForm`). |
| **Online Workshop** | One-click install/uninstall for optional themes (`Alpine Lake`, `Live Weather`, `Rhythm`, `Slot Canyon`, `Red Field`, `3 AM`, `El Silbón`) straight from GitHub `workshop/`, plus local HTML/WebGL/Octos folder import. |
| **Real-Time Auto-Updater** | Low-resource 2-minute ETag polling (`If-None-Match` → `304 Not Modified`), top update banner, `CHANGELOG.md` modal, and tray notifications. |

---

## Showcase

### Library
Switch themes with one click and change their options while you watch.

<p align="center">
  <img src="docs/library.jpg" alt="The library with the options of the chosen theme" width="92%" />
</p>

### Widgets
Switch widgets on, pick one of ten looks and drag them into place in the preview.

<p align="center">
  <img src="docs/widgets.jpg" alt="The Widgets page with a live preview and the ten styles" width="92%" />
</p>

Obsidian Glass takes its tint from your wallpaper. The other nine looks bring their own material, from black gothic chrome to a Windows 95 window:

<p align="center">
  <img src="docs/looks.jpg" alt="Dark Gothic, Y2K Chrome, Kawaii Pastel, Cyberpunk HUD, CRT Terminal, Soft Cloud, Frutiger Aero, Neo-Brutalist and Retro 95" width="92%" />
</p>

### Workshop
Install more themes from `workshop/` on GitHub, or add your own HTML, WebGL or Octos folder.

<p align="center">
  <img src="docs/workshop.jpg" alt="The Workshop page" width="92%" />
</p>

### Themes

<table>
  <tr>
    <td width="50%">
      <img src="wallpapers/Glasshouse/image.webp" alt="Glasshouse" />
      <p align="center"><sub><b>Glasshouse</b> — built in</sub></p>
    </td>
    <td width="50%">
      <img src="wallpapers/ArkuzoSpace/image.webp" alt="Arkuzo Space" />
      <p align="center"><sub><b>Arkuzo Space</b> — built in</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="wallpapers/EmberTide/image.webp" alt="Ember Tide" />
      <p align="center"><sub><b>Ember Tide</b> — built in</sub></p>
    </td>
    <td width="50%">
      <img src="wallpapers/LastTrain/image.webp" alt="Last Train" />
      <p align="center"><sub><b>Last Train</b> — built in</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="workshop/AlpineLake/image.webp" alt="Alpine Lake" />
      <p align="center"><sub><b>Alpine Lake</b> — Workshop, follows your weather</sub></p>
    </td>
    <td width="50%">
      <img src="workshop/LiveWeather/image.webp" alt="Live Weather" />
      <p align="center"><sub><b>Live Weather</b> — Workshop, follows your weather</sub></p>
    </td>
  </tr>
</table>

---

## Quick Start

1. Download **`Arkuzo.exe`** from the [latest release](https://github.com/arkuzodev/arkuzo-wallpaper-app/releases/latest).
2. Double-click **`Arkuzo.exe`**.
   - Choose a folder. The setup fetches the WebView2 runtime DLLs and the latest `ui/` + `wallpapers/` from `main`, copies `Arkuzo.exe` there and adds it to the Start menu. The downloaded file is no longer needed.
   - To remove Arkuzo, open Windows Settings → Apps. Your settings and added wallpapers are kept unless you tick the box, and files that are not from Arkuzo are never touched.
3. **Arkuzo Space** launches behind your desktop icons immediately, and Arkuzo sits quietly in your system tray.

> **Requirements:** Windows 10/11, .NET Framework 4.8 (built into Windows), and Microsoft Edge WebView2 Runtime (pre-installed on Windows 11).

---

## Desktop Widgets & Adjust Mode

Every wallpaper in Arkuzo—pre-installed, Workshop, or imported—supports optional **Desktop Widgets**:

- **Clock**: Clean time & date typography with automatic left/center/right alignment based on screen position. Twenty clock styles, from thin and serif digits to a flip board, a dial and the time in words, with your color, 12 or 24 hours and an optional date.
- **PC Statistics**: Native C# telemetry for CPU, RAM, GPU load & temperature, Network throughput, Disk free space, and optional Top Processes.
- **Graphics card**: Load, memory, temperature, fan and power for AMD, Intel and NVIDIA. Values a card does not report are left out.
- **AI agents**: Coding assistants that are running on this PC.
- **Music player**: Current song with controls and lyrics.
- **Profile switcher**: Your saved widget profiles as buttons on the desktop. A click changes to one, and the switcher stays where it is.
- **Weather**: Current temperature, conditions, feels-like, wind, humidity, the day's high and low, and the next ten hours as a line with chance of rain, via Open-Meteo (30-min cache) with a built-in **City Search** and **Device Location** button.

Switch widgets on and off on the **Widgets** page and drag them into place in its preview, where they snap to the rim, the middle and each other, or click **Arrange on the desktop** to reveal your live desktop wallpaper with interactive drag bounds, snap guides, and resizing per widget. In both places, pull an edge to make a widget wider, narrower, taller or shorter; its contents rearrange to fit. The corner scales it, and a double-click on an edge brings back the usual shape. Click **Finish** to lock your layout.

---

## Real-Time Auto-Updater & Dev Mode

- **Background Checks**: Checks `VERSION` / `version.json` on GitHub every 2 minutes using HTTP `ETag` (`304 Not Modified` costs virtually zero bandwidth).
- **Update UI**: Shows a persistent top update bar and a modal with `CHANGELOG.md` notes. Dismissing the modal hides it for the current session and re-surfaces it on restart.
- **Local Development**: Launch with `.\run-dev.bat` (passes `--no-update`) so local edits and unpushed builds are never overwritten by an older GitHub release.

---

## Online Workshop

These themes come with the app:

- [Glasshouse](wallpapers/Glasshouse/) — An overgrown Victorian greenhouse above a flooded floor. Light follows the clock and rain, snow, fog and storms follow your local weather, or set both yourself. The fountain can be switched off.
- [Arkuzo Space](wallpapers/ArkuzoSpace/) — A black hole bends the Milky Way behind its glowing disk. Four scenes, each with its own view and sky.
- [Ember Tide](wallpapers/EmberTide/) — Breakers burst against sea stacks and waterfalls run down a basalt cliff in a rainstorm, at first light or under the moon. The glowing ring can beat with your music or be switched off.
- [Last Train](wallpapers/LastTrain/) — A red train crosses a snowy alpine valley. Light and weather can follow your day, from blue hour to a moonlit night or a snowstorm.

These can be added from the Workshop page ([`workshop/`](workshop/) in this repository):

- [Alpine Lake](workshop/AlpineLake/) — A cabin on a mountain lake. Sky, light, rain, snow and storms follow your local weather, or set them yourself.
- [Live Weather](workshop/LiveWeather/) — Above a sea of clouds, with sunbeams, rain, snow and thunderstorms from your local weather.
- [Rhythm](workshop/Rhythm/) — Bass, mids and highs shape a plasma ring or an aurora over a dark horizon, in any colors you like.
- [Slot Canyon](workshop/SlotCanyon/) — A narrow sandstone canyon with one beam of sun that crosses the sand like a sundial. At night the moon takes over.
- [Red Field](workshop/RedField/) — Red spider lilies in dark mist. Gusts run through the field, petals drift by, and the light follows your day: pale in the morning, almost black at night.
- [3 AM](workshop/ThreeAM/) — A sleeping city in the fog, seen from a dark room high above it. A slow camera moves past the towers, and the fog rises and sinks along their walls. In the evening the windows light up, then go dark one after the other until only a few are left at three.
- [Drowned Village](workshop/DrownedVillage/) — An old bell tower stands in a still mountain lake, with the roofs of its village under the water. Fog drifts by, and every full hour the bell strikes and rings spread across the lake. The bell can be turned off.
- [Storm Watch](workshop/StormWatch/) — A huge storm cloud turns slowly above the prairie, with lightning glowing inside it. The grass bends and the wind pump turns with the real wind at your place.
- [El Silbón](workshop/ElSilbon/) — The Whistler of the Venezuelan plains walks a maize field at night. A loud whistle means he is far away. When it grows faint, he is close. The whistle can be switched off.
- [Dead Oak](workshop/DeadOak/) — A storm lantern swings from a dead oak deep in the forest. Each time the flame ducks, Slender Man is somewhere else, and nearer. The forest sounds can be switched off.

Themes that do not come from this repository can only load common fonts and libraries, unless you switch on **Allow internet access** for them.

To add a new theme to the Workshop, drop a folder containing `index.html`, `octos.json`, and a preview (`image.webp` or `image.png`) into `workshop/` and push to `main`.

---

## Creating Custom Themes

Any HTML, CSS, Canvas, or WebGL folder with an `index.html` and optional `octos.json` can be added by dropping the folder or a `.zip` of it onto the Arkuzo window, or via **Workshop → Add folder**. The library follows changes on disk, so no restart is needed. Windows blocks drag and drop while Arkuzo runs as administrator.

### `octos.json` Example

```json
{
  "name": "My Theme",
  "author": "YourName",
  "version": "1.0.0",
  "audio": true,
  "description": "Custom WebGL or Canvas wallpaper.",
  "entry": "index.html",
  "image": "image.png",
  "options": {
    "accent": { "type": "color", "label": "Accent Color", "value": "#38bdf8" },
    "speed": { "type": "range", "label": "Speed", "min": 0, "max": 100, "step": 5, "value": 50 }
  }
}
```

### `window.arkuzo` JS Bridge API

| Method | Payload |
|---|---|
| `window.arkuzo.onTelemetry(fn)` | `{ host, cpuName, cpu, memUsed, memTotal, gpu: { name, load, temp, memUsed, memTotal }, disks, down, up, uptime, top }` |
| `window.arkuzo.onAudio(fn)` | `{ active, bass, mid, treble, peak, bands }` (64 FFT bands, enabled when `"audio": true` in `octos.json`, or while a checkbox is on when it names that option, as in `"audio": "pulse"`) |
| `window.arkuzo.onOverlay(fn)` | Universal widget visibility, normalized positions, scales, glass opacity, and weather location |
| `window.arkuzo.onPause(fn)` | `boolean` — `true` when paused for fullscreen/maximized apps |
| `window.arkuzo.onIdle(fn)` | `boolean` — `true` during user idle state |
| `window.arkuzo.getOptions()` | Current `octos.json` option values |
| `window.octos.UserOptions` | Octos compatibility shim (`on('load' \| 'change', fn)`, `requestOptions()`) |

---

## Building from Source

Requires Windows 10/11 with .NET Framework 4.8 (`csc.exe` built into Windows):

```powershell
# Fetch WebView2 NuGet dependencies (if missing) and compile Arkuzo.exe
.\build.ps1

# Run locally without auto-updater overwriting dev builds
.\run-dev.bat
```

### Publishing a Release

```powershell
.\release.ps1 -Version "1.8.1" -Notes @("New feature or fix", "Another improvement")
```

### Project Structure

```text
arkuzo-wallpaper-app/
├── src/                    # C# 5.0 native engine (WallpaperHost, ManagerForm, LayoutOverlayForm, Telemetry, AudioCapture, AutoUpdater, WorkshopService, LocationService, Bootstrap)
├── ui/                     # Manager window (index.html, app.js, style.css) + Shadow DOM widget overlay (overlay.js)
├── wallpapers/             # Themes that come with the app (ArkuzoSpace, EmberTide, Glasshouse, LastTrain)
├── workshop/               # Workshop themes (AlpineLake, DeadOak, DrownedVillage, ElSilbon, LiveWeather, RedField, Rhythm, SlotCanyon, StormWatch, ThreeAM)
├── assets/                 # Silver Arkuzo icon & logo
├── build.ps1               # Compiles Arkuzo.exe via csc.exe
├── run-dev.bat             # Launches Arkuzo.exe --no-update
└── release.ps1             # Bumps VERSION/version.json, builds Arkuzo.exe, packages dist/Arkuzo-win-x64.zip
```
