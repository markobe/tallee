# Tallee brand

The logo is **tally marks**: four strokes and a mint slash, the oldest way people kept count. The slash uses the results colour.

| File | Use |
| --- | --- |
| `icon.svg` | The app icon as a square tile (graphite #16181C, strokes #E8EAED, slash mint #7FD6B0). |
| `icon-foreground.svg` | The mark alone on Android's 108 dp adaptive-icon grid, transparent. |
| `wordmark-on-dark.svg` | "tallee" in Inter SemiBold as outlines, mint slash through the "ll". |
| `wordmark-on-light.svg` | The same for light backgrounds (graphite text, darker mint #2E8B66). |

Every raster icon in `src-tauri/icons/` (Android adaptive and legacy, desktop, iOS) is drawn by [`tools/brand/make_icons.py`](../../../tools/brand/make_icons.py). To change the logo, change that script and run it with Inter SemiBold:

```sh
pip install pillow fonttools brotli
python3 -I tools/brand/make_icons.py path/to/Inter-SemiBold.woff2
```

The Android build copies `src-tauri/icons/android/` into the generated project (see `.github/workflows/android.yml`).
