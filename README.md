# AI Parasite Detector Prototype

A dependency-free web prototype for screening parasite-like patterns in microscopy images.

## Run

```bash
python3 app.py
```

Open `http://localhost:8501`.

## Share the site

The live site is published at <https://edwinquin.github.io/AI-Parasite-Detector/>. Changes pushed to `main` are deployed automatically with GitHub Pages.

## Important

This prototype uses in-browser image heuristics for demonstration only. It is not a trained parasite detection model and must not be used for clinical diagnosis.

Images are processed in the browser and saved, together with their analysis results, in a local IndexedDB database in that browser. They are not uploaded to a server. Use the Saved images section to reopen or delete stored images. Clearing this browser's site data will remove the saved images.
