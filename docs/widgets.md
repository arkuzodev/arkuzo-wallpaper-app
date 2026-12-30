# Make your own widget

A widget is a folder with a `widget.json` and a web page. Arkuzo puts it on the desktop next to its own widgets: it can be moved, resized, saved in widget profiles, and it stands still when nobody can see it.

**The quick way:** open Arkuzo, go to Widgets and click *Make your own*. The folder of a working example opens: a list to tick off and sort on the desktop. Save a file while the Arkuzo window is open and the widget changes at once.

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
| `frame` | `true` puts the widget in the card of the look the user chose. `false` leaves it free on the wallpaper. |
| `pc` | `true` if it needs the PC readings. |
| `interactive` | `true` lets clicks, drags and the mouse wheel through to the page. See [Clicks and drags](#clicks-and-drags). |
| `internet` | The sites it loads from: `"api.example.com"`, `"*.example.com"`, or `"*"` for any. The user has to allow it once. |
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

- **There is no keyboard.** Let the user type in an option instead, as the example does with its tasks.
- A drag stops at the edge of the widget. The right mouse button stays with Windows.
- Leave out what opens a window of its own, such as `<select>` or a date field, and the drag and drop of HTML (`draggable`).
- Desktop icons that lie on an interactive widget cannot be clicked.
- Wait for `onSaved` before you save, or you replace what is there. What a widget saves survives updates, profile changes and a new version of the widget. Do not keep passwords in it: a theme could read them.

## Good to know

- **Timers, `requestAnimationFrame` and CSS animations stop** while the wallpaper is paused or covered. You do not have to do anything. Draw only when something changes: a widget that repaints all the time costs power all day.
- **Without `"interactive": true`, a widget is for looking at.** Clicks on the desktop do not reach it.
- **Everything has to be in the folder.** Scripts, fonts and pictures from other sites only load if the site is listed under `internet` and the user has allowed it.
- **A widget runs on its own.** It cannot see the wallpaper, other widgets, Arkuzo or your files, and it has no `localStorage` (use `arkuzo.save`). It cannot open other pages or windows.
- **Updates leave widgets alone.** Arkuzo never writes into their folder on its own, and everything on this page stays as it is in later versions.
- Up to 24 added widgets, each up to 200 MB and 2000 files. They live in `%LOCALAPPDATA%\Arkuzo\widgets`.
