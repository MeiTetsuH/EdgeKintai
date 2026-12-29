# EdgeKintai intro film (2026-11-17)

**39.2 seconds · 1920 × 1080 · 60 fps · H.264 / AAC stereo · Japanese**

`EdgeKintai-Intro-ja-1080p60.mp4` introduces the product in one continuous
shot. Every interface on screen is the real 2.9.1 frontend: `capture.mjs`
drives a throwaway local Worker, saves the DOM of each state, and the film
replays those states with `public/styles.css`. Camera, cursor, captions and
the timing of reveals are added on top.

| Time | Shot |
| --- | --- |
| 00.0–03.7 | Cover: 「勤怠を、もっと軽く。」 beside the Today page (frame 0 is the poster) |
| 03.7–10.6 | Clock in at 10:00, the day runs to 19:00, clock out; worked time appears |
| 10.6–15.0 | Calendar: October fills in day by day; office, remote, leave, holiday |
| 15.0–19.5 | Monthly report: totals count up, daily details, 「Excelを作成」 |
| 19.5–25.0 | The generated .xlsx and the A4 print-out leave the window |
| 25.0–28.7 | Phone: Today and Calendar, dark to light |
| 28.7–32.5 | Admin: monthly overview, the member with an unfinished punch |
| 32.5–35.3 | Deploy: `npm run deploy:cf` and the steps it runs |
| 35.3–39.2 | Pull back to the whole board, end card |

## Accuracy

- People, routes, fares and times are demo data in an isolated `--persist-to`
  state. The window shows `kintai.example.com`, a reserved domain.
- The server decides "today", so the Today page shows the capture date
  (2026-11-16) and the demo month is the month before it.
- The spreadsheet is the file the app generated, rendered by macOS Quick Look;
  it is cropped above the totals row because Quick Look shows the `[h]:mm`
  total as a time of day. The A4 sheet is Chrome's PDF of the print layout,
  taken in the light theme.
- Phones are shown as a home-screen app: the header gets the 58 px top inset it
  reads from `env(safe-area-inset-top)`, and a status bar is drawn above it.
- Film choreography, not app behaviour: the calendar filling in day by day,
  totals counting up, rows cascading, the 10:00 → 19:00 time lapse, and the
  circular dark-to-light reveal. Clock-out asks for confirmation in a native
  dialog, which the film skips. Tab clicks cut straight to October.
- Claims on screen come from `README.md`: Workers + D1, usable on Workers Free,
  Excel and A4 output, phone layout, dark and light themes, admin overview,
  and the steps `npm run deploy:cf` performs.

## Rebuild

Needs Node 24, an installed Chrome, Playwright (path in `RUNTIME_NODE_MODULES`),
an ffmpeg binary and `uv`. Nothing here is part of `npm run verify`.

```sh
node source/capture.mjs <stateDir>                       # snapshots, .xlsx, A4 PDF
qlmanage -t -s 2400 -o <tmp> assets/out/*.xlsx           # then copy to assets/out/excel-quicklook.png
uv run --with pymupdf python -c "import pymupdf as f; f.open('assets/out/summary-a4.pdf')[0].get_pixmap(matrix=f.Matrix(3,3)).save('assets/out/summary-a4.png')"
node source/render.mjs stills <outDir> 0,6.3,13.8,22    # review frames
uv run --with numpy python source/score.py <score.wav>
FFMPEG=<ffmpeg> node source/render.mjs video <segDir> 4 6
FFMPEG=<ffmpeg> sh source/encode.sh <segDir> <score.wav> EdgeKintai-Intro-ja-1080p60.mp4
```

`capture.mjs` signs in nine times and the auth rate limit is ten a minute, so
wait a minute before running it again. At capture time the dark theme printed
dark page margins, so the film uses a light-theme PDF of the same saved state;
the print styles have since been fixed to force the light colour scheme.

`film.html` sets every frame from `render(t)`; `render.mjs` averages four
sub-frames per frame for motion blur and writes lossless segments. The film is
cut on a 96 BPM grid, and `score.py` (additive synthesis and filtered noise,
no samples) copies its cue times from `CUE` in `film.html`.

## Publishing

GitHub only renders a player for a bare `https://github.com/user-attachments/assets/…`
link on its own line. It keeps `controls` and `muted` and drops `autoplay`,
`loop` and `poster`, so the film reads without sound and frame 0 is the cover.
