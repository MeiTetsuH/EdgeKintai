#!/usr/bin/env node
/*
 * Renders film.html deterministically: the page exposes render(t), so each
 * frame is set explicitly and photographed; nothing depends on wall-clock time.
 *
 *   node source/render.mjs stills <outDir> 0,4.6,12.9        # review frames (seconds)
 *   FFMPEG=<ffmpeg> node source/render.mjs video <outDir> [sub=4] [workers=6]
 *
 * `sub` sub-frames are averaged into each frame (180° shutter motion blur).
 * `video` writes lossless RGB segments (seg-NN.mkv); encode.sh joins them.
 * The saved app states load /styles.css, which is served from public/.
 */
import { spawn } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, resolve } from 'node:path';

const here = import.meta.dirname;
const film = resolve(here, '..');
const pub = resolve(here, '../../../public');
const modules = process.env.RUNTIME_NODE_MODULES
  || `${process.env.HOME ?? ''}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`;
const { chromium } = createRequire(import.meta.url)(`${modules}/playwright`);
const [mode, outArg, ...rest] = process.argv.slice(2);
const outDir = resolve(outArg || '.');
await mkdir(outDir, { recursive: true });

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.js': 'text/javascript' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const [base, rel] = path.startsWith('/film/') ? [film, path.slice(6)] : [pub, path.slice(1)];
    const file = resolve(base, rel);
    if (!file.startsWith(`${base}/`)) throw new Error('outside root');
    res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.statusCode = 404; res.end(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/film/source/film.html`;

// One browser per worker: screenshots are serialised inside a browser process.
const browsers = [];
async function openPage() {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: ['--force-color-profile=srgb', '--hide-scrollbars'],
  });
  browsers.push(browser);
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'ja-JP', colorScheme: 'dark' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) console.error('console', m.text()); });
  await page.goto(url);
  await page.evaluate(() => window.ready);
  return page;
}

try {
  if (mode === 'stills') {
    const page = await openPage();
    for (const value of rest[0].split(',')) {
      const t = Number(value);
      await page.evaluate((time) => window.render(time), t);
      await page.screenshot({ path: resolve(outDir, `t${t.toFixed(2).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 88 });
    }
  } else if (mode === 'video') {
    const sub = Number(rest[0] || 4), workers = Number(rest[1] || 6);
    const ffmpeg = process.env.FFMPEG;
    if (!ffmpeg) throw new Error('Set FFMPEG to an ffmpeg binary');
    const probe = await openPage();
    const { fps, duration } = await probe.evaluate(() => ({ fps: window.FPS, duration: window.DURATION }));
    await probe.context().browser().close();
    const frames = Math.round(duration * fps);
    const per = Math.ceil(frames / workers);
    const started = Date.now();
    let done = 0;
    await Promise.all(Array.from({ length: workers }, async (_, w) => {
      const from = w * per, to = Math.min(frames, from + per);
      if (from >= to) return;
      const page = await openPage();
      const filters = sub > 1 ? ['-vf', `tmix=frames=${sub},select='eq(mod(n\\,${sub})\\,${sub - 1})'`, '-fps_mode', 'passthrough'] : [];
      const enc = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps * sub), '-c:v', 'png', '-i', '-',
        ...filters, '-c:v', 'libx264rgb', '-preset', 'veryfast', '-qp', '0', resolve(outDir, `seg-${String(w).padStart(2, '0')}.mkv`)],
      { stdio: ['pipe', 'inherit', 'inherit'] });
      const closed = new Promise((ok, fail) => enc.on('close', (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg exit ${code}`)))));
      for (let f = from; f < to; f++) {
        for (let k = 0; k < sub; k++) {
          const t = (f + (sub > 1 ? (k / sub) * 0.5 : 0)) / fps; // shutter open for half the frame interval
          await page.evaluate((time) => window.render(time), t);
          const png = await page.screenshot({ type: 'png' });
          if (!enc.stdin.write(png)) await new Promise((r) => enc.stdin.once('drain', r));
        }
        if (++done % 240 === 0) console.log(`  ${done}/${frames} frames, ${((Date.now() - started) / 1000).toFixed(0)}s`);
      }
      enc.stdin.end();
      await closed;
      await page.context().browser().close();
    }));
    console.log(`rendered ${frames} frames in ${((Date.now() - started) / 1000).toFixed(0)}s`);
  } else {
    throw new Error('mode must be stills or video');
  }
} finally {
  await Promise.all(browsers.map((b) => b.close().catch(() => {})));
  server.close();
}
