# Make your own widget

A widget is a folder with a `widget.json` and a web page. Arkuzo puts it on the desktop next to its own widgets: it can be moved, resized, saved in widget profiles, and it stands still when nobody can see it.

**The quick way:** open Arkuzo, go to Widgets and click *Make your own*. The folder of a working example opens: a list to tick off and sort on the desktop. Save a file while the Arkuzo window is open and the widget changes at once.

**Ready to use:** Arkuzo comes with a calendar, notes and a launcher. *Add* puts a copy on the desktop that is yours to change, and a good place to look things up.

**To share one,** zip the folder. Others click *Add a widget*, or drop the file on the Arkuzo window.

## widget.json

```json
{
  "name": "Train times",
  "description": "The next three departures",
  "author": "You",
  "version": "1.0.0",
  "width": 300,
  "height": 160,
  "frame": true,
  "pc": false,
  "interactive": false,
  "internet": ["api.example.com"],
  "options": {
    "station": { "type": "text", "label": "Station", "value": "Berlin Hbf" },
    "rows": { "type": "range", "label": "Rows", "min": 1, "max": 5, "step": 1, "value": 3 }
  }
}
```

| Field | What it does |
|---|---|
| `name` | Shown in Arkuzo. A widget with the same name replaces the older copy when it is added. |
| `entry` | The page to show. `index.html` if left out. |
| `width`, `height` | The size at 100 %, frame included. |
| `frame` | `true` puts the widget in the card of the look the user chose, which has its own background and about 16 pixels of space inside. `false` leaves it free on the wallpaper. |
| `pc` | `true` if it needs the PC readings. |
| `interactive` | `true` lets clicks, drags and the mouse wheel through to the page. See [Clicks and drags](#clicks-and-drags). |
| `audio` | `true`: `arkuzo.onAudio(fn)` gets `{ active, level, bass, mid, treble, beat, bands, wave }` of what the PC plays, with 16 bands. |
| `fullAccess` | `true`: files, commands and helpers of its own, see [Full access](#full-access). The user has to allow it. |
| `internet` | The sites it loads from: `"api.example.com"`, `"*.example.com"`, or `"*"` for any. The user has to allow it once. |
| `apps` | `true` if it starts programs the user picks. See [Programs](#programs). |
| `calendar` | `true` if it shows the calendars the user connects. See [Calendars](#calendars). |
| `options` | Settings shown in Arkuzo. See [Options](#options). |

## Options

| Type | What the user gets | Value |
|---|---|---|
| `text` | One line | text |
| `textarea` | Several lines | text, lines split by `\n` |
| `checkbox` | A switch | `true` or `false` |
| `range` | A slider, with `min`, `max`, `step` and `unit` (such as `"km"`) | number |
| `select` | A list, with `options`: a list of texts | the chosen text |
| `color` | A color picker | `#7dd3fc` |
| `date`, `time` | A date or a time of day | `2027-01-31`, `18:30` |
| `heading` | A title between options, with only a `label` | none |

Every option can also have:

- `hint`: a short explanation below it.
- `showIf`: shows it only when another option is on or filled in (`"showIf": "alarm"`), or has a certain value (`"showIf": "mode=Countdown"`).

**Without any work from you**, the user can give each added widget its own font, opacity, accent and text color, and put it in a card or take it out of one. Use `--accent`, `--text`, `--muted` and `--font`, and all of that works.

## In the page

```js
// The options from widget.json: once at the start, then with every change.
const options = new octos.UserOptions();
options.on('load', e => console.log(e.id, e.value));
options.on('change', e => console.log(e.id, e.value));

// Processor, memory, graphics card and network. Needs "pc": true.
arkuzo.onTelemetry(pc => console.log(pc.cpu, pc.memUsed, pc.memTotal, pc.gpu && pc.gpu.load));

// The look the user chose: { style, text, muted, accent, font, language }
arkuzo.onLook(look => console.log(look.style));
```

The look is also there as CSS variables, so most widgets need no code for it: `--text`, `--muted`, `--accent` and `--font`. The background is transparent.

The page keeps its own size when the user makes the widget larger or smaller: it is enlarged as a whole and stays sharp. When the user pulls an edge, the page gets wider or taller, so use a layout that can stretch.

## Clicks and drags

With `"interactive": true`, the page gets the mouse on the desktop as in a browser: `click`, `:hover`, sliders, scrolling and pointer events.

```js
button.onclick = () => count++;

// A drag. The capture keeps it going when the mouse leaves the element.
box.onpointerdown = e => box.setPointerCapture(e.pointerId);
box.onpointermove = e => { if (e.buttons) box.style.left = e.clientX + 'px'; };

// Keep something for the next start, up to 64000 characters as JSON.
arkuzo.save({ count });

// What was saved last. Called once at the start, with null the first time.
arkuzo.onSaved(data => { if (data) count = data.count; });
```

- **Typing works in `<input>` and `<textarea>`.** When one is clicked, Arkuzo lays a text box over it that looks the same. The page gets `input` events while the user types and `change` at the end. Enter or Escape closes it, Ctrl+Enter in one with several lines. There are no other key presses.
- During a drag the mouse stays inside the widget: at the edge it goes no further, and `pointerup` always comes. The right mouse button stays with Windows.
- Leave out what opens a window of its own, such as `<select>` or a date field, and the drag and drop of HTML (`draggable`).
- Desktop icons that lie on an interactive widget cannot be clicked.
- The page gets the look first, then `onSaved`, then the `load` of each option, then programs, calendars and PC readings.
- Wait for `onSaved` before you save, or you replace what is there. What a widget saves survives updates, profile changes and a new version of the widget. Do not keep passwords in it: a theme could read them.

## Programs

With `"apps": true` and `"interactive": true`, the user picks programs, games and shortcuts for the widget on the Widgets page. The page learns only their names and icons.

```js
// At the start and whenever the user changes the list.
arkuzo.onApps(apps => {
  list.replaceChildren(...apps.map(app => {
    const b = document.createElement('button'), icon = new Image();
    icon.src = app.icon;
    b.append(icon, app.name);
    b.onclick = () => arkuzo.open(app.id);
    return b;
  }));
});
```

`arkuzo.open` works only right after the user has clicked the widget, once per click, and only for programs on its list. Up to 40.

## Calendars

With `"calendar": true`, the user can connect calendars by their secret iCal address, such as the one from Google Calendar. The page gets the events, never the address, and cannot change anything.

```js
// At the start and whenever something in the calendars has changed.
arkuzo.onCalendar(cal => {
  const from = new Date(), to = new Date(+from + 7 * 864e5);
  cal.events(from, to);   // [{ id, title, location, start, end, allDay, calendar, color }], sorted, repeats included
  cal.calendars;          // [{ id, name, color, error }]
});
```

`start` and `end` are Dates. `end` is the first moment after the event. Arkuzo asks for news every 20 minutes. Up to 8 calendars.

The events pass through the page of the theme, as what you save does: a theme could read them, so the user should only use themes from people they trust while calendars are connected. A widget with `internet` could send away what it sees here, so ask for only one of the two if you can.

## Full access

With `"fullAccess": true`, and once the user has allowed it on the Widgets page, a widget may do what the user may: read, change and delete files and run any program, at any time and without a click. An AI can allow it while "Full rights for widgets" is on.

```js
await arkuzo.files.read(path);                     // text; read(path, { base64: true }) for bytes
await arkuzo.files.write(path, text);              // makes missing folders; { append: true }, { base64: true }
await arkuzo.files.list(path);                     // [{ name, path, folder, size, changed }]
await arkuzo.run('helper.ps1', ['a', 'b']);        // { code, out, err }; options: input, cwd, onOutput(text, isError)
await arkuzo.start('C:/notes.txt');                // like a double click; also folders, programs and addresses
```

- **Paths:** a plain name lies in `%LOCALAPPDATA%\Arkuzo\widget-files\<widget>`, which goes to the Recycle Bin with the widget. `~`, `%APPDATA%` and full paths work. Files up to 32 MB.
- **Programs:** a file in the folder of the widget comes first, then what Windows finds under the name. `.ps1` runs in PowerShell, `.py` in Python, `.js` in Node.js, the last two if they are installed. Up to 16 at a time, arguments together below 1000 characters.
- **While it runs:** `const p = arkuzo.run(...)` has `p.send(text)`, `p.end()` and `p.stop()`. Programs have no window and end when the widget is reloaded, switched off or deleted. What `arkuzo.start` opened stays.
- **Programs on this PC:** `fetch` and `WebSocket` reach `127.0.0.1` and `localhost` on every port. A web server has to send `Access-Control-Allow-Origin: *`.
- **Never as administrator,** even when Arkuzo runs as one.
- **A copy from elsewhere asks again:** when a widget is replaced by an imported one, the user has to allow it anew.
- **Everything can fail,** and then the promise is rejected with an `Error` that says why. In the window of Arkuzo, where widgets are only shown, it always is.
- Show what you read with `textContent`, and do not build commands from options or from what you saved with `arkuzo.save`: a theme could change those.

## Good to know

- **A change loads the widget again** when it is in widget.json, a page, a script, a style or a helper. Data and pictures do not, so read those again yourself. Programs should still keep their state somewhere else, best in the folder for files of [Full access](#full-access).
- **An installer** can put a finished widget into `%LOCALAPPDATA%\Arkuzo\widgets\<name>`. It cannot give it rights or pick programs for it. With `"fullAccess": true` the user allows it once on the Widgets page, and then the widget starts its program itself with `arkuzo.run` or `arkuzo.start`.
- **Timers, `requestAnimationFrame` and CSS animations stop** while the wallpaper is paused or covered. You do not have to do anything. Draw only when something changes: a widget that repaints all the time costs power all day.
- **Without `"interactive": true`, a widget is for looking at.** Clicks on the desktop do not reach it.
- **Everything has to be in the folder.** Scripts, fonts and pictures from other sites only load if the site is listed under `internet` and the user has allowed it.
- **A widget runs on its own.** It cannot see the wallpaper, other widgets, Arkuzo or, without `fullAccess`, your files, and it has no `localStorage` (use `arkuzo.save`). It cannot open other pages or windows.
- **Updates leave widgets alone.** Arkuzo never writes into their folder on its own, and everything on this page stays as it is in later versions.
- **Rights, programs and calendars stay on this PC.** They are not part of a backup or a widget profile and have to be picked again on another one.
- Up to 24 added widgets, each up to 200 MB and 2000 files. They live in `%LOCALAPPDATA%\Arkuzo\widgets`.
