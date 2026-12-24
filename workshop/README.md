# Arkuzo Online Workshop Themes

Drop any optional wallpaper theme folder here and push it to `main` on GitHub (`arkuzodev/arkuzo-wallpaper-app`).
Users will immediately see it inside the **Workshop** tab and can install or uninstall it with one click.

## Theme Folder Structure
```text
workshop/
  MyThemeName/
    index.html       (required)
    octos.json       (recommended: name, author, description, image, options)
    image.webp       (recommended: 16:9 preview, named in octos.json; PNG works too)
    ...any js/css/assets
```

A theme that Arkuzo already installs (in `wallpapers/`) does not belong here as well.
