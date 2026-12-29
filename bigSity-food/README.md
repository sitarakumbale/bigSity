# bigSity

A shared restaurant list (Part 1) for two people: map + list views, separate 1–5 ratings in half stars, dishes, a want-to-go list, Google Maps import, syncing between your phones, and a view-only link for friends. Part 2 (weekly local events) comes later.

**To put it online, follow [SETUP.md](SETUP.md).**

## Run it on your computer

From the `Side Quests` folder:

```powershell
python bigSity/bigSity-food/serve.py
```

Then open http://localhost:5173 in Chrome or Edge. Stop the server with Ctrl+C.

Until `app/js/config.js` has your Supabase details, data is saved only in that browser. Once it does, the app asks you to sign in and everything syncs.

## Import from Google Maps

1. Go to takeout.google.com, click **Deselect all**, then tick **Saved** (and optionally **Maps (your places)**).
2. Download and unzip the export.
3. In the app: **+ → Import from Google Maps** (or Settings), and pick the `.csv` files from the `Saved` folder, plus `Saved Places.json` / `Reviews.json` if you want them.

## What's where

- `app/index.html`, `app/css/app.css`: layout and Bistro theme
- `app/js/app.js`: screens and interactions
- `app/js/gate.js`: sign-in, starting or joining a list, moving saved places into the shared list
- `app/js/store.js`: saving data, on this device or synced through Supabase, plus the friends' view
- `app/js/config.js`: your Supabase project URL and public key
- `app/js/map.js`, `app/js/mapstyle.js`: the map, pins, grey dots, Bistro map colors
- `app/js/places.js`: restaurant search and details (OpenStreetMap, free, no account)
- `app/js/importer.js`: Google Takeout import
- `app/icons/`: app icons, made by `tools/make_icons.py`
- `supabase/schema.sql`: database tables and who-can-see-what rules
- `../.github/workflows/pages.yml` (at the top of the bigSity repository): publishes `app/` to GitHub Pages on every push
- `serve.py`: local server (no caching, so changes show up right away)
- `tools/make_test_app.py`, `tools/mock-supabase.js`: test copy of the app with a fake Supabase (port 5174)
- `mockups/`: theme, icon and logo explorations
