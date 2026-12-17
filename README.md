# Arkuzo Wallpaper App

Lightweight native Windows wallpaper engine powered by a single shared WebView2 environment, pure C# system telemetry, automatic fullscreen pause (`TrySuspendAsync`), and a frameless obsidian glass Manager UI.

## Features
- **Arkuzo Space**: 144 Hz gravitationally lensed black hole with turbulent plasma filaments, directional backlit nebula cliffs, multi-pass GPU bloom, clock, and native PC telemetry (CPU, RAM, GPU, network, disks, top processes).
- **Vanta Clouds**: Offline 3D animated clouds wallpaper.
- **Custom Wallpapers**: Import any local HTML, WebGL, or Octos-compatible (`octos.json`) wallpaper folder.
- **Lightweight Architecture**: Single shared `CoreWebView2Environment`; the Manager UI disposes its WebView2 controller when hidden to the system tray, and the desktop renderer automatically suspends when fullscreen or maximized apps cover the screen.
- **Built-in Auto-Updater & Single-EXE Bootstrap**: Runs standalone from just `Arkuzo.exe` (automatically fetches WebView2 DLLs and latest repo assets on first launch), checks GitHub (`arkuzodev/arkuzo-wallpaper-app`) on launch, displays a changelog popup when a new version is available, and downloads, installs, and restarts automatically.

## Build
Requires Windows 10/11 with .NET Framework 4.8 (`csc.exe` built into Windows) and the Edge WebView2 Runtime:

```powershell
.\build.ps1
```

`build.ps1` automatically fetches `Microsoft.Web.WebView2` (`net462` / `win-x64`) from NuGet if not present and compiles `Arkuzo.exe`.

## Publishing an Update
To bump the version, rebuild `Arkuzo.exe`, and generate `dist\Arkuzo-win-x64.zip` for a GitHub Release:

```powershell
.\release.ps1 -Version "1.1.0" -Notes @("New feature or fix", "Another improvement")
```
