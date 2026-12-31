# Changelog

## [1.18.2] - 2026-12-31 (Beta)
- Arkuzo can no longer hang at the start when another program or script started it, new in 1.18.1

## [1.18.1] - 2026-12-31 (Beta)
- AI access works again right after an update. The new version got the port of the old one handed down and then found it taken, until Arkuzo was started once more
- A custom widget no longer flickers when a program keeps writing data into its folder. Only changes to its page, scripts, styles, helpers and widget.json load it again
- AIs can change a widget while its program is running. A file that is in use is named instead of "access denied"
- Settings are saved even if a virus scanner or backup is reading the file at that moment

## [1.18.0] - 2026-12-31 (Beta)
- Custom widgets can get full access to this PC: read and write files at any time, run commands and helper programs of their own, open files, programs and addresses, all without a click. A widget asks for it with `"fullAccess": true` in its widget.json, and you allow it on the Widgets page
- "Full rights for widgets" (Settings, AI access) now includes this for the widgets AIs make. Because it means more than before, it is off after the update and has to be switched on again. AIs can only use it while Arkuzo listens on 127.0.0.1
- They can also talk to programs on this PC over `127.0.0.1`, by request or WebSocket
- Custom widgets can move to the music: `"audio": true` and `arkuzo.onAudio`
- Programs of widgets never run as administrator and end with the widget. A widget that is replaced by an imported one has to be allowed again, and themes cannot use the rights of a widget
- The guide for AIs explains files, commands and helpers with examples, and AIs can send helper scripts along (.ps1, .py, .cmd and others)

## [1.17.4] - 2026-12-31 (Beta)
- Launcher: icons and names are no longer cut off in a small widget. The icons get smaller first, then the names go, and only whole rows are shown. Updates never change widgets you have added, so delete yours and add it again to get this

## [1.17.3] - 2026-12-31 (Beta)
- The guide for AIs is now all about custom widgets: the steps, design rules so that a widget fits the chosen look, tested building blocks for dragging, timers, internet and charts, and how to find a mistake

## [1.17.2] - 2026-12-31 (Beta)
- AI access: a guide for AIs with step by step recipes, a complete example widget and the source of the ready-made ones. Until now some AI apps cut the long description of widgets, so the AI saw the new functions but not how to use them

## [1.17.1] - 2026-12-31 (Beta)
- Notes look like the other widgets now: the card, font and colors of the look you chose, instead of colored paper. Notes you already added stay as they are, add them again for the new look
- Typing in a widget is readable in light looks too
- AI access: AIs are told about the ready-made widgets, typing, programs and calendars, and see whether full rights for widgets are on

## [1.17.0] - 2026-12-31 (Beta)
- Three interactive widgets ready to use, on the Widgets page: Calendar, Notes and Launcher
- Calendar: your month and your own entries, and if you like Google Calendar, Outlook or iCloud by their secret iCal address. Read only, and the address stays encrypted on this PC
- Notes: write right on the desktop
- Launcher: your programs and games with their icons, picked from the Start menu or as a file, sorted by dragging
- Custom widgets can take typed text, start programs you picked for them and show your calendars
- AI access: new switch Full rights for widgets, off at first. With it, AIs may let widgets use the internet, programs and calendars. They can also add the ready-made widgets

## [1.16.0] - 2026-12-30 (Beta)
- Custom widgets can be interactive: click, drag, scroll and hover right on the desktop, for those that ask for it with "interactive": true
- Widgets can save something for the next start, such as what you ticked off. It survives updates, profile changes and a new version of the widget, and is part of a backup
- Every custom widget can get its own font, opacity, accent and text color, and be put in a card or taken out of one
- More kinds of options for people who make widgets: several lines, date, time, headings, hints, units, and options that only show when another one is set
- Make your own now starts from a list you can tick off and sort on the desktop

## [1.15.0] - 2026-12-30 (Beta)
- Custom widgets: add your own from a .zip file or folder, or start from a working example with Make your own. They have a list of their own, take on the look you chose, and load from the internet only if you allow it. Updates never change them. How to make one: docs/widgets.md
- AI access: AI apps such as Claude Code or Cursor can control Arkuzo over MCP, from themes and widgets to displays and settings. Off until you switch it on under Settings, where you choose the address and copy one prompt that connects any AI app
- New Workshop tab: the list on the left, the chosen theme on the right, with tags, version and size, search and filters
- Library redesigned, with tags for sound, weather and interactive themes
- Themes change at once, also while paused; then they stay paused
- Arrange: a small widget behind a large one can be selected, moved and resized, and dragging is smooth on several large displays
- The menu of a widget profile is no longer covered by the widgets in the preview

## [1.14.6] - 2026-12-29 (Beta)
- Same as 1.13.6 on Main: the Workshop theme Last Field

## [1.13.6] - 2026-12-29
- New Workshop theme Last Field: a quiet hill by moonlight with soft silver grass, blood on white flowers and a sword nobody will come back for. In the valley two samurai armies fight while a castle burns. The battle, the blood, the wind and the petals can be changed, and wind, crickets and distant war drums can be switched on

## [1.14.5] - 2026-12-27 (Beta)
- Same as 1.13.5 on Main: the Workshop theme Cold Can

## [1.13.5] - 2026-12-27
- New Workshop theme Cold Can: an energy drink can in 3D, floating in a frozen splash of its own drink with rock, ice or blueberries and coconut around it. Choose between four cans and five kinds of background. Made by a fan, not connected with the brands

## [1.14.4] - 2026-12-27 (Beta)
- Same as 1.13.4 on Main: a real night sky for Live Weather, the Workshop themes Dead Air and Forlorn Hope, the music player only while music plays

## [1.13.4] - 2026-12-27
- Live Weather has a real night sky: the Milky Way, twinkling stars, a falling star now and then, and the moon in its phase of tonight. Storms at night are no longer nearly black, rainy days have more depth, clear days get thin high clouds, and the shadows on the clouds are smooth
- New Workshop theme Dead Air: a valley of power lines at night, and one pylon too many. Siren Head comes nearer, step by thundering step; choose a dry night, heavy rain or a thunderstorm. The sounds can be switched off
- New Workshop theme Forlorn Hope: a trench above a war torn beach, and a castle on a white cliff that nobody reaches. The trench and the war can be switched off
- The music player is on the desktop only while music plays

## [1.14.3] - 2026-12-26 (Beta)
- Same as 1.13.3 on Main: three built-in themes, Ember Tide and Last Train in the Workshop, a smoother El Silbón

## [1.13.3] - 2026-12-26
- Arkuzo now comes with three themes: Arkuzo Space, Glasshouse and Live Weather
- Ember Tide and Last Train are Workshop themes now. If you already have them, they stay in your library with your settings
- El Silbón: he walks smoothly

## [1.14.2] - 2026-12-26 (Beta)
- Same as 1.13.2 on Main: the Workshop theme Dead Oak

## [1.13.2] - 2026-12-26
- New Workshop theme Dead Oak: a storm lantern swings from a dead oak deep in the forest. Every time the flame ducks, Slender Man stands somewhere else, and nearer; the forest sounds can be switched off

## [1.14.1] - 2026-12-26 (Beta)
- Same as 1.13.1 on Main: the Workshop themes Drowned Village and Storm Watch

## [1.13.1] - 2026-12-26
- New Workshop theme Drowned Village: an old bell tower in a still mountain lake, with its village under the water. Every full hour the bell strikes and rings spread across the lake; the bell can be switched off
- New Workshop theme Storm Watch: a huge storm cloud turns above the prairie, lightning glows inside it, and grass and wind pump move with the real wind at your place

## [1.14.0] - 2026-12-26 (Beta)
- Same as 1.13.0 on Main; new features to try out arrive here first

## [1.13.0] - 2026-12-26
- Four new Workshop themes. El Silbón: the Whistler of the Venezuelan plains walks a maize field at night, far away at first and closer with every whistle; the sound can be switched off
- Slot Canyon: a narrow sandstone canyon with one beam of sun that crosses the sand like a sundial
- Red Field: red spider lilies in dark mist that follow your day, and 3 AM: a sleeping city in the fog
- Widgets can be pulled wider, narrower, taller and shorter, in the preview and on the desktop, and their contents rearrange to fit
- New widget: the profile switcher shows your saved widget profiles as buttons on the desktop
- Widgets snap to the rim, the middle of the screen and each other in the preview of the Widgets page
- Day and night themes can follow the real sunrise and sunset in your city
- The tray icon changes the theme, favorites, widget profile and rotation without opening the window
- Backup: settings, favorites, widget profiles and your own themes in one file, also for moving to a new PC
- Arkuzo can be removed in Windows Settings under Apps; your settings are kept unless you tick the box
- Arkuzo.exe sets itself up: it asks for a folder, notices an Arkuzo that is already installed, and adds it to the Start menu
- Setup, update and repair windows look like the app, and the update dialog shows the wallpaper
- The wallpaper comes back when you go to the desktop while a game is still open
- After a theme update the new version shows at once, not parts of the old one

## [1.12.0] - 2026-12-25 (Beta)
- New widget: the profile switcher shows your saved widget profiles as buttons on the desktop, and a click changes to one
- Widgets snap to the rim, the middle of the screen and each other in the preview of the Widgets page
- Arkuzo.exe sets itself up: it asks for a folder, notices an Arkuzo that is already installed, and adds it to the Start menu
- Setup, update and repair windows look like the app
- The update dialog shows the wallpaper, and the download progress stays visible below long notes
- Everything from 1.10.2 on Main

## [1.10.2] - 2026-12-25
- The panel on the right scrolls again on the Widgets page, and in small windows on the Library page: its lower part could not be reached

## [1.11.0] - 2026-12-25 (Beta)
- Same as 1.10.1 on Main; new features to try out arrive here first

## [1.10.1] - 2026-12-25
- Twenty clock styles for the Clock widget: thin, bold, wide, serif and dotted digits, a flip board, a dial, a ring, the day as a line and the time in words
- The clock in any color, with 12 or 24 hours, and with or without the date
- Glasshouse has a switch for the fountain: off shows the pool without it, at every time of day and in every weather
- The Widgets page shows your real desktop: its size, its wallpaper as it looks now and the real readings, so widgets sit where they sit on the screen
- Shared widget profiles include the clock style

## [1.10.0] - 2026-12-25 (Beta)
- Same as 1.9.1 on Main; new features to try out arrive here first

## [1.9.1] - 2026-12-25
- New app window: it takes its light from your wallpaper, all pages share one frame, and everything works with the keyboard
- The app window has real depth: raised panels and buttons, sunk fields and sliders, a framed desktop preview, and small icons everywhere
- More details: what each theme reacts to, how many themes you have, which display you arrange, what is installed, and pictures of your own files
- The app window is animated: pages slide, the wallpaper picture travels between Library and Widgets, themes, menus and dialogs fade in. Windows' "Animation effects" switch turns it off
- All ten widget looks reworked: one clear layout, new frames, black Dark Gothic with chrome thorns, and Y2K Chrome in silver and white only
- Weather shows the next ten hours and the day's high and low
- The opened music player matches the look of the widgets
- Share widget profiles as a small file and import those of others
- Save a problem report from Settings, without your name, email address or location
- Alpine Lake has new mountains and forest, real lightning, sharper clouds and calmer grass
- Live Weather clouds are sharp and full of detail, without jagged edges
- Smaller download: built-in themes are no longer stored twice
- Windows shows the name, publisher and version of Arkuzo.exe
- From this version on, an older Arkuzo.exe that is started on its own still gets offered the newest version
- Displays that are plugged in or changed while Arkuzo is still starting get their wallpaper too, and one display with a problem no longer stops the others
- Imported themes stay without internet access inside embedded pages as well, and cannot point to pictures outside their folder
- Imported themes only learn your place for the weather while the Weather widget is on their display
- The Weather widget tries again soon after the internet is back
- Themes with CSS animations rest behind fullscreen apps as well
- Settings that could not be saved because another program held the file are saved later, and Workshop updates never leave a theme half replaced
- Closing Arkuzo or opening it from the tray during Adjust Mode keeps your changes

## [1.9.0] - 2026-12-24 (Beta)
- Same as 1.8.0 on Main; new features to try out arrive here first

## [1.8.0] - 2026-12-24
- Redesigned widget styles with real materials, a graphics card widget, and a new Widgets page with a live preview
- Widget profiles save your whole layout, including pinned windows
- Delete themes one by one or all at once, and restore them later
- Glasshouse, Last Train and Ember Tide are built in, and Arkuzo Space has new views and skies
- Use your own videos and pictures as wallpapers
- Give every display its own theme, or change themes by time, day and night, or shuffle
- Quality presets, and a battery mode that saves power or pauses
- German and English interface
- Updates download only changed files, are checked, and are undone if something goes wrong
- Damaged settings or themes no longer stop the app from starting

## [1.7.3] - 2026-12-21 (Beta)
- Preview all ten widget styles in the gallery and resize decorated widgets within screen bounds
- Add engraved silver and black damask to Dark Gothic, refine Y2K Chrome and restore the original Obsidian Glass look
- Bundle widget fonts for offline use

## [1.7.2] - 2026-12-20 (Beta)
- Keep manual pause active when changing wallpapers, settings or widget layouts
- Resume only uncovered displays and stop audio capture and telemetry when no display needs them
- Suspend music, clock and weather timers while paused and refresh clocks on resume

## [1.7.1] - 2026-12-19 (Beta)
- Add Galaxy Music Player in Widgets and move or resize it in Adjust Mode
- Click the track for playback controls and synced lyrics, or the cover for full screen
- Enable music video covers for matching tracks

## [1.7.0] - 2026-12-19 (Beta)
- New switch in Settings: Grant administrator rights, off by default, so apps that run as administrator, such as Task Manager, can be pinned
- Pinning an administrator app without it now shows a message that points to the switch
- Apps that draw on the Windows 11 background material, such as Task Manager, keep a solid background while pinned

## [1.6.2] - 2026-12-19 (Beta)
- Pinned windows stay locked in place after Adjust Mode and can no longer be dragged by their title bar
- The blue frame, snapping and outline in Adjust Mode now fit the visible window exactly
- Removed the extra ring and shadow Windows 11 drew around pinned windows

## [1.6.1] - 2026-12-19 (Beta)
- Pinned windows show their full title bar again instead of having the top cut off
- Drag a pinned window by its own title bar: the outline follows and the window stays where you drop it

## [1.6.0] - 2026-12-19 (Beta)
- Multi-monitor Adjust Mode: drag widgets and pinned app windows from one screen to another, with snapping on each screen
- Each widget remembers its monitor and returns to the main screen if that monitor is unplugged
- Pinned windows get smooth rounded contours, and browsers keep their title bar

## [1.5.2] - 2026-12-19
- Choose your update branch in Settings: Main (default) or Beta (For Testing and Early Features), and switch back at any time

## [1.5.0] - 2026-12-19
- Custom Desktop Window Widgets in Adjust Mode: click or drag any open or minimized Windows app (with live app icons) onto your desktop as a frameless, resizable, snap-aligned widget
- All-edge & all-corner resizing with magnetic snaplines, quick × button to unpin & minimize, and clean style restoration on unpin or exit
- Auto-launches pinned desktop apps only when the desktop gains focus and restores them cleanly after Win+D
- New Settings toggle: Hide pinned windows from the Windows taskbar & Alt+Tab (enabled by default)
- Zero-bar frameless layout and reliable minimizing for WinUI3/WhatsApp, SDL2/Steam, Electron & Chromium windows

## [1.4.4] - 2026-12-19
- Major GPU optimization: cut active GPU usage by over 50% with zero visual quality loss
- Live Weather v2.0.1: hardware-filtered 3D cloud noise texture, pre-baked weather sprites, batched raindrop transforms & clear-sky FX skip (~64% lower GPU in storms)
- Arkuzo Space: WebGL pinpoint stars & meteors (removed redundant 1080p 2D canvas), hardware bilinear plasma noise texture & mediump bloom passes
- Rhythm v2.0.1: 16x1 linear spectrum texture, shader branch guards, 5-tap bilinear bloom, FBO/buffer reuse & 24 FPS silent-idle throttling
- Vsync-aligned frame scheduler across all wallpapers (eliminates wasted 144Hz/240Hz compositor wakeups) & zero-reflow desktop widget overlay

## [1.3.0] - 2026-12-18
- Universal Desktop Widgets: add optional Clock, PC Statistics, and Weather Statistics to any wallpaper
- Interactive Adjust Widget Positions mode: drag widgets directly on your live desktop with snap guides
- Per-widget resizing: drag the bottom-right corner or use the scroll wheel in Adjust Mode
- Fixed duplicate clock in Live Weather and improved screen autofit clamping

## [1.2.1] - 2026-12-18
- Deprecated and removed obsolete Vanta Clouds (replaced by Live Weather in the Online Workshop)
- Only Arkuzo Space is now pre-installed out of the box

## [1.2.0] - 2026-12-18
- Fixed out-of-focus pausing: wallpaper now stays animated behind normal windows and only pauses for fullscreen apps, games, or maximized windows
- Added Live Weather theme to the Online Workshop (near-realistic volumetric 3D clouds synced to real-time local weather)
- Added Location Picker with city search and quick Device Location button in settings

## [1.1.0] - 2026-12-17
- Online Workshop tab to install optional themes from GitHub
- New Rhythm theme: audio-reactive heartbeat wave that moves with your music
- Major GPU optimization: static frame when out of focus (~0% GPU), resumes on desktop
- Added run-dev.bat and version downgrade protection

## [1.0.0] - 2026-12-17
- Initial release of Arkuzo Wallpaper Engine
- 144 Hz gravitationally lensed black hole wallpaper with standalone native PC telemetry
- Built-in Vanta Clouds wallpaper with offline support
- Frameless obsidian glass Manager UI with live theme & option controls
- Automatic fullscreen pause with WebView2 TrySuspendAsync
- Built-in GitHub auto-updater with real-time update bar and changelog popup
