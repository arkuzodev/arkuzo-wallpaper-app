# How to do things in Arkuzo

For AIs. This is what the `guide` tool returns. More of it: `guide {"topic":"widgets"}` is the whole reference for making widgets, and `guide {"topic":"calendar"}`, `"notes"` or `"launcher"` is the complete source of a finished widget to learn from.

## First

1. `get_state` shows the version, the displays, which widgets are on, and `full_rights_for_widgets`.
2. Do what the user asked for.
3. `take_screenshot` and look at it. Fix what does not look right, then tell the user.

## What you can do

| The user wants | Tools |
|---|---|
| Another wallpaper, or different options for it | `list_themes`, `apply_theme`, `set_theme_options`, `list_workshop`, `install_workshop_theme` |
| Their own video, picture or theme | `import_files` |
| A clock, weather, music, PC readings | `list_widgets`, `set_widget` |
| A calendar, notes, a launcher for programs and games | `add_ready_widget` |
| Any other widget: timer, habit list, to-do, counter, prices, quotes, a small game | `write_widget` |
| A widget that goes online, starts programs or shows calendars | `set_widget_access` |
| Another look, size or arrangement | `set_widget_look`, `set_widget`, `widget_profile` |
| An open window on the desktop | `list_windows`, `pin_window` |

## Rights

`full_rights_for_widgets` is a switch only the user can turn on: Arkuzo, Settings, AI access, "Full rights for widgets".

- **On:** `set_widget_access` and `list_programs` work, and a widget you write may use the sites its widget.json names at once.
- **Off:** you can still add and write widgets, also interactive ones that save data. Only internet, programs and calendars are then set by the user, on the Widgets page. Say so, and go on with the rest.

## Recipe: a launcher with the user's programs

```
add_ready_widget   {"name":"launcher"}
list_programs      {"search":"steam"}
set_widget_access  {"widget":"launcher","add_programs":["Steam","Spotify"]}
set_widget         {"widget":"launcher","display":"Display 1","x":0.7,"y":0.6}
take_screenshot    {}
```

`add_programs` takes names exactly as `list_programs` gives them, or full paths of .exe, .lnk and .url files. The user starts a program by clicking it on the desktop. You cannot start one yourself.

## Recipe: a calendar with Google Calendar

```
add_ready_widget   {"name":"calendar"}
set_widget_access  {"widget":"calendar","add_calendar":"https://calendar.google.com/calendar/ical/.../basic.ics"}
list_widgets       {}
```

Ask the user for the address first. They find it at calendar.google.com on a PC: Settings, their calendar on the left, "Integrate calendar", "Secret address in iCal format". Outlook and iCloud have one as well. It is as good as a password: do not repeat it. `list_widgets` shows the name of the calendar or what went wrong. Events are read only. The user can type entries of their own into the widget.

## Recipe: a widget of your own

Call `write_widget` with an `id` and `files`. Two files are enough. This one can be typed into, clicked, and remembers everything:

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
  body { display: flex; flex-direction: column; gap: 8px; height: 100vh; }
  h1 { margin: 0; font-size: 18px; }
  ul { flex: 1; margin: 0; padding: 0; list-style: none; overflow: auto; }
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

Then place it with `set_widget {"widget":"to-do","x":0.05,"y":0.1}`, using the id you gave it, and look at it with `take_screenshot`.

To make it do more, put these into widget.json. How each works in the page, with code, is in `guide {"topic":"widgets"}`:

| In widget.json | In the page | Needs |
|---|---|---|
| `"interactive": true` | `click`, pointer events, scrolling, typing in `<input>` and `<textarea>`, `arkuzo.save`, `arkuzo.onSaved` | nothing |
| `"options": {...}` | `octos.UserOptions`, settings the user finds in Arkuzo | nothing |
| `"pc": true` | `arkuzo.onTelemetry`: processor, memory, graphics card, network | nothing |
| `"internet": ["api.example.com"]` | `fetch` from exactly these sites | the right to go online |
| `"apps": true` | `arkuzo.onApps`, `arkuzo.open(id)` right after a click | programs, `set_widget_access` with `add_programs` |
| `"calendar": true` | `arkuzo.onCalendar` | a calendar, `set_widget_access` with `add_calendar` |

## Recipe: change a widget that is there

`read_widget {"widget":"to-do"}` gives its files. Send only the changed ones, whole, with `write_widget` and the same id. What it saved and its place stay. The built-in widgets, such as the clock, cannot be rewritten: `set_widget` has their options.

## What does not work

- Starting a program, a command or a script by yourself, reading files of the PC from a widget, changing events in a connected calendar.
- In a widget: `<select>` and date fields (their menu does not open), `draggable`, `localStorage`, `alert`, keys other than typing in a field, scripts and fonts from sites it may not use.
- Giving Arkuzo administrator rights or installing its updates.

## When something is wrong

- **The widget is empty:** an error in its script, or a site that is not listed under `internet` or not allowed. Keep it simple, change it and take another screenshot.
- **Text is cut off:** make `height` larger, or let the layout scroll.
- **It covers another one:** `list_widgets` has the place of each, as shares of the display.
- **A tool named here is missing:** Arkuzo is older than this guide, or your app still has the old list. Ask the user to restart Arkuzo from its icon next to the clock and to connect the server again.
