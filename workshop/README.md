# Arkuzo Online Workshop Themes

1. Put the theme folder here.
2. Run `workshop/update-catalog.ps1`. It writes `catalog.json`, the list the app reads. `release.ps1` runs it too.
3. Push both to `main` on GitHub (`arkuzodev/arkuzo-wallpaper-app`).

Users then see the theme in the **Workshop** tab. After a change to a theme, raise its `version` and run the script again. `python tests/catalog.py` checks that the list matches the folders.

The moving preview is `https://arkuzo.lol/app/loops/<folder>-wide.mp4`. Without one, the app shows the picture.

## Theme Folder Structure
```text
workshop/
  MyThemeName/
    index.html       (required)
    octos.json       (recommended: name, author, description, category, tags, image, options)
    image.webp       (recommended: 16:9 preview, named in octos.json; PNG works too)
    ...any js/css/assets
```

`tags` says what the theme can do, not what it shows: `Interactive`, `3D models`, `WebGL 2`, `120 FPS`. The app adds `Sound`, `Weather` and `Audio reactive` by itself, from the settings: `volume`, `weather` or a choice `Auto (Live)`, and `pulse` or `sensitivity`. A click on a tag filters the Workshop. `category` is one word for the kind of theme, such as `Horror`; the Library shows it below the name and the search finds it. New words need a German line in `ui/lang/de.js`.

A theme that Arkuzo already installs (in `wallpapers/`) does not belong here as well.
