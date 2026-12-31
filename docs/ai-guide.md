# How to do things in Arkuzo

For AIs. This is what the `guide` tool returns. The heart of it is making widgets of your own: small web pages that live on the desktop. More of it: `guide {"topic":"widgets"}` is the whole reference with every field and function, and `guide {"topic":"calendar"}`, `"notes"` or `"launcher"` is the complete source of a finished widget to learn from.

## Make a widget of your own

If a web page can do it, a widget nearly always can: timers, trackers, lists, boards to sort, counters, charts, prices, news, dashboards, drawing, small games, animated things. It can be clicked, dragged, scrolled and typed into, remembers what the user did, can go online, start programs and show calendars. With full access it reads and writes files and runs commands and helper programs you write for it, so it can do what any program can. Do not say something is impossible before you have read "What does not work".

1. `get_state`: which look the user has, and whether `full_rights_for_widgets` is on.
2. `write_widget` with an `id` and `files`. Two files are enough: widget.json and index.html. It is on the desktop at once.
3. `set_widget {"widget":"to-do","x":0.05,"y":0.1}` moves it to a free place. `list_widgets` shows where the others are.
4. `take_screenshot` and look closely: is anything cut off, empty, too small, or on top of another widget?
5. Fix it with `write_widget` and the same id. Send only the changed files, whole. Its place and what it saved stay. Repeat until it looks finished.

To change a widget that is already there, get its files with `read_widget {"widget":"to-do"}` first. The built-in widgets, such as the clock, cannot be rewritten: `set_widget` has their options. Make your own instead.

### A complete example

It can be typed into and clicked, and remembers everything.

widget.json

```json
{
  "name": "To do",
  "description": "A list to type into and tick off",
  "version": "1.0.0",
  "width": 260,
  "height": 240,
  "frame": true,
  "interactive": true,
  "options": {
    "title": { "type": "text", "label": "Title", "value": "To do" }
  }
}
```

index.html

```html
<!DOCTYPE html>
<meta charset="utf-8">
<style>
  body { display: flex; flex-direction: column; gap: 8px; }
  h1 { margin: 0; font-size: 18px; }
  ul { flex: 1; min-height: 0; margin: 0; padding: 0; list-style: none; overflow: auto; }
  li { padding: 5px 0; cursor: pointer; }
  li.done { color: var(--muted); text-decoration: line-through; }
  input { padding: 8px 10px; border: 0; border-radius: 8px; background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); font: 13px var(--font); }
</style>
<h1></h1><ul></ul><input placeholder="Add something">
<script>
  let items = [];
  const list = document.querySelector('ul'), input = document.querySelector('input');
  function draw() {
    list.replaceChildren(...items.map(item => {
      const li = document.createElement('li');
      li.textContent = item.text;
      li.className = item.done ? 'done' : '';
      li.onclick = () => { item.done = !item.done; keep(); };
      return li;
    }));
  }
  function keep() { arkuzo.save(items); draw(); }
  // Comes when the user is done typing.
  input.onchange = () => { if (input.value.trim()) { items.push({ text: input.value.trim(), done: false }); input.value = ''; keep(); } };
  arkuzo.onSaved(saved => { items = saved || []; draw(); });

  const options = new octos.UserOptions(), title = e => { if (e.id === 'title') document.querySelector('h1').textContent = e.value; };
  options.on('load', title);
  options.on('change', title);
</script>
```

### Make it look like it belongs

- **The card is there already.** With `"frame": true` Arkuzo draws the background, the border, the rounded corners and about 16 pixels of space on every side. Do not add a background, padding, border or shadow to `body`: it shows as a second box inside the card.
- **`"frame": false`** leaves the widget free on the wallpaper, for a shape of its own: a round dial, a sticker, a game. Then draw everything yourself.
- **Colors and font come from the look:** `--text`, `--muted`, `--accent`, `--font`. The look may be dark or light and the accent may be white or gray, so never write fixed colors for text. For quiet areas and lines mix them: `color-mix(in srgb, var(--text) 10%, transparent)`. Fixed colors are fine where they mean something, such as red and green for prices.
- **Hard-edged looks** (Neo and retro ones) have no space inside the card: `[data-style^=neo] body, [data-style^=retro] body { padding: 10px; }`
- **Size:** `width` and `height` are the whole card in pixels at 100 %. 240 to 420 wide fits most. Text at least 12 px, the main number or title clearly larger, things to click at least 28 px high.
- The user can pull the edges, so let the layout stretch with flex or grid instead of fixed positions.
- `html` and `body` already fill the card, have no margin and do not scroll. Give the list inside `flex: 1; min-height: 0; overflow: auto`.
- Write it in the language of the user. Draw icons as inline SVG.

### What widget.json switches on

| In widget.json | In the page | Needs |
|---|---|---|
| `"interactive": true` | `click`, `:hover`, pointer events, scrolling, typing in `<input>` and `<textarea>` | nothing |
| | `arkuzo.save(data)`, `arkuzo.onSaved(fn)` | nothing |
| `"options": {...}` | `octos.UserOptions`: settings the user finds in Arkuzo. Types: text, textarea, checkbox, range, select, color, date, time | nothing |
| `"pc": true` | `arkuzo.onTelemetry(fn)`: processor, memory, graphics card, network | nothing |
| `"internet": ["api.example.com"]` | `fetch` and pictures from exactly these sites | the right to go online, see Rights |
| `"apps": true` | `arkuzo.onApps(fn)`, `arkuzo.open(id)` right after a click | programs, `set_widget_access` with `add_programs` |
| `"calendar": true` | `arkuzo.onCalendar(fn)` | a calendar, `set_widget_access` with `add_calendar` |
| `"audio": true` | `arkuzo.onAudio(fn)`: `{ active, level, bass, mid, treble, beat, bands }` of the music, many times a second, 16 `bands` from 0 to 1 | nothing |
| `"fullAccess": true` | `arkuzo.files`, `arkuzo.run`, `arkuzo.start`: files, commands, helpers of its own, without a click | full access, see Rights |

At the start the page always gets things in this order: the look, `onSaved` (with `null` the first time), one `load` for each option, then programs, calendars and PC readings. So by the first `load` you know what was saved. Do not save before `onSaved` was called.

Good to know:

- **Typing:** `change` comes once at the end, whether the user pressed Enter, Escape or clicked elsewhere. Take the text there; a button for adding is not needed.
- **After a pause** waiting timers run at once. For a new day compare the date in a timer and at every click.
- **Clicks** count in the whole rectangle of the widget, also in the empty corners of a round one.
- **Sound** works with `new Audio('data:...')` and `AudioContext`. Play it only when the user expects it, such as at the end of a timer.

### Building blocks

Drag something, here a dial. The mouse stays inside the widget while the button is held, so `pointerup` always comes:

```js
dial.onpointerdown = e => { dial.setPointerCapture(e.pointerId); turn(e); };
dial.onpointermove = e => { if (e.buttons) turn(e); };
dial.onpointerup = () => arkuzo.save(state);
function turn(e) {
  const box = dial.getBoundingClientRect();
  const angle = Math.atan2(e.clientX - box.x - box.width / 2, box.y + box.height / 2 - e.clientY);
  state.value = Math.round(((angle / (2 * Math.PI) + 1) % 1) * 60);
  draw();
}
```

Count down. Timers stand still while the wallpaper is covered or paused, so save the moment it ends and never count ticks:

```js
function tick() { const left = Math.max(0, state.end - Date.now()); show(left); if (left) setTimeout(tick, 1000 - Date.now() % 1000); }
```

Load from the internet. Keep the last answer, so that something is there without a connection, and do not ask more often than needed:

```js
async function load() {
  try {
    const answer = await fetch('https://api.example.com/prices');
    if (!answer.ok) throw new Error(answer.status);
    data = await answer.json();
    arkuzo.save(data);
  } catch (e) { note.textContent = 'Offline'; }
  draw();
}
load();
setInterval(load, 15 * 60000);
```

Use a site that needs no key and allows requests from any page (CORS), and list every host it uses, also the one it redirects to.

A line chart that stretches with the widget:

```js
function chart(values) {      // <svg id="line" viewBox="0 0 100 40" preserveAspectRatio="none"><path fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
  const low = Math.min(...values), span = Math.max(...values) - low || 1;
  document.querySelector('#line path').setAttribute('d', values.map((v, i) => (i ? 'L' : 'M') + (i / (values.length - 1 || 1) * 100).toFixed(1) + ' ' + (38 - (v - low) / span * 36).toFixed(1)).join(''));
}
```

Move something all the time, such as a game on a `<canvas>`: run `requestAnimationFrame` only while something moves, and stop it afterwards. A widget that always repaints costs power all day.

### Files, commands and helpers

With `"fullAccess": true` a widget works like a program of the user. Everything returns a promise and fails with a readable error, so use `try` and show what went wrong.

```js
const files = arkuzo.files;
await files.write('log.txt', 'one line\n', { append: true });       // a plain name lies in the widget's own folder for files
const text = await files.read('~/Documents/todo.txt');              // ~ and %APPDATA% work, full paths too
const list = await files.list('~/Downloads');                       // [{ name, path, folder, size, changed }]
await files.write('C:/pictures/a.png', base64, { base64: true });   // read(path, { base64: true }) for bytes

const r = await arkuzo.run('git', ['-C', folder, 'status', '--short']);   // { code, out, err }
const s = await arkuzo.run('helper.ps1', ['-Days', '7'], { input: text });
arkuzo.start('https://example.com');                                // opens it like a double click: file, folder, program or address
```

A helper that comes with the widget: send `helper.ps1`, `helper.py` or `helper.js` along in `files` of `write_widget` and name it in `run`. PowerShell is on every PC; `.py` and `.js` need Python and Node.js, so check with `run('python', ['--version'])` first. One that stays and talks to the page:

```js
const watch = arkuzo.run('watch.ps1', [], { onOutput: (text, isError) => add(text) });
watch.send('refresh\n');     // its standard input; watch.end() closes it, watch.stop() ends it
watch.then(r => show('ended with ' + r.code));
```

- Start a `.ps1` with `[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)` and read its input with `[Console]::In.ReadToEnd()` or `.ReadLine()`, or ä and € arrive broken.
- `onOutput` gets pieces, not lines: collect them and split at `\n`.
- A program that runs already: `fetch("http://127.0.0.1:8123/...")` and `new WebSocket("ws://127.0.0.1:8123")` work on any port. A web server has to answer with `Access-Control-Allow-Origin: *`, and it sees the origin `null`. Any web page can call such a server, so let it ask for a secret. For a helper of your own, `run` with `send` and `onOutput` is simpler and needs no port.
- For `cmd` commands: `run('cmd', ['/d', '/c', 'dir'])`. Arguments go in a list, never glued into one string.
- Keep arguments short, together below 1000 characters. Longer text goes into `input`.
- Programs have no window, the rights of the user, never those of an administrator, and end with the widget. Use `arkuzo.start` for what the user should see or what should stay open. At most 16 at a time, files up to 32 MB.
- Let programs write their logs and state into the folder for files, not next to widget.json: `write_widget` cannot replace a file that is open.
- A helper goes on while the wallpaper is covered. Let it wait for something instead of looking all the time.
- Show what comes from files and programs with `textContent`. With `innerHTML`, a file from a stranger could run commands.
- Do not build commands or paths from options or from what `onSaved` gives: these pass through the page of the theme, which could change them. Keep important settings in a file of your own.
- Delete or overwrite files of the user only when that is what they asked for.

## Rights

`full_rights_for_widgets` is a switch only the user can turn on: Arkuzo, Settings, AI access, "Full rights for widgets".

- **On:** a widget you write gets what its widget.json asks for at once: the sites under `internet`, and everything with `fullAccess`. `set_widget_access` and `list_programs` work. Full access needs Arkuzo to listen on 127.0.0.1, which it does unless the user picked another address.
- **Off:** you can still write any widget, also interactive ones that save data. Only full access, internet, programs and calendars are then allowed by the user, on the Widgets page. Say so, and go on with the rest.

## What does not work

- In a widget: `<select>` and date fields (their menu does not open; use buttons, or an option in widget.json), `draggable` (use pointer events), `localStorage` (use `arkuzo.save`), `alert`, the right mouse button, keys other than typing in a field, scripts and fonts from sites it may not use.
- Reading files and running commands without `"fullAccess": true`. Changing events in a connected calendar.
- `write_widget` takes text files only. Draw pictures as SVG or on a canvas.
- `arkuzo.open` without a click; `arkuzo.start` with full access does not need one. Giving Arkuzo administrator rights or installing its updates.

## When something is wrong

- **The widget is empty:** an error in its script, or a site that is not listed under `internet` or not allowed. Put `<script>onerror = e => { document.body.textContent = e; };</script>` as a script of its own before the other one, take a screenshot and read the error, then take it out again.
- **Text is cut off:** make `height` larger, or let the list scroll.
- **A box inside the card:** `body` has a background or padding of its own.
- **It covers another one:** `list_widgets` has the place of each, as shares of the display.
- **A tool named here is missing:** Arkuzo is older than this guide, or your app still has the old list. Ask the user to restart Arkuzo from its icon next to the clock and to connect the server again.

## Everything else

| The user wants | Tools |
|---|---|
| A clock, weather, music, PC readings as they come with Arkuzo | `list_widgets`, `set_widget` |
| The ready-made calendar, notes, or launcher for programs and games | `add_ready_widget` |
| Another look, size or arrangement | `set_widget_look`, `set_widget`, `widget_profile` |
| Another wallpaper, or different options for it | `list_themes`, `apply_theme`, `set_theme_options`, `list_workshop`, `install_workshop_theme` |
| Their own video, picture or theme | `import_files` |
| An open window on the desktop | `list_windows`, `pin_window` |

The launcher with the user's programs. `add_programs` takes names exactly as `list_programs` gives them, or full paths of .exe, .lnk and .url files:

```
add_ready_widget   {"name":"launcher"}
list_programs      {"search":"steam"}
set_widget_access  {"widget":"launcher","add_programs":["Steam","Spotify"]}
set_widget         {"widget":"launcher","options":{"names":false,"size":40}}     without names, smaller icons
```

The calendar with Google Calendar:

```
add_ready_widget   {"name":"calendar"}
set_widget_access  {"widget":"calendar","add_calendar":"https://calendar.google.com/calendar/ical/.../basic.ics"}
list_widgets       {}
```

Ask the user for the address first. They find it at calendar.google.com on a PC: Settings, their calendar on the left, "Integrate calendar", "Secret address in iCal format". Outlook and iCloud have one as well. It is as good as a password: do not repeat it. `list_widgets` shows the name of the calendar or what went wrong.
