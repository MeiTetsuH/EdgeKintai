#!/usr/bin/env node
/*
 * Captures the interface states used by the intro film from a throwaway local
 * Worker (wrangler dev, isolated --persist-to state, generated setup token).
 * Every state is the real frontend talking to the real API; the film replays
 * the saved DOM with the real stylesheet.
 *
 *   node source/capture.mjs <stateDir>
 *
 * Writes assets/snap/*.html (DOM states), assets/ref/*.png (reference
 * screenshots) and assets/out/ (the generated Excel file and the A4 PDF).
 * The server clock decides "today", so the demo month is the month before
 * the day this runs.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const here = import.meta.dirname;
const root = resolve(here, '../../..');
const assets = resolve(here, '../assets');
const stateDir = resolve(process.argv[2] || resolve(here, '../.state'));
const PORT = 8797;
const origin = `https://localhost:${PORT}`;
const modules = process.env.RUNTIME_NODE_MODULES
  || `${process.env.HOME ?? ''}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules`;
const { chromium } = createRequire(import.meta.url)(`${modules}/playwright`);

for (const dir of ['snap', 'ref', 'out']) mkdirSync(resolve(assets, dir), { recursive: true });
rmSync(stateDir, { recursive: true, force: true });
mkdirSync(stateDir, { recursive: true });

// Demo credentials exist only in the throwaway state directory.
const setupToken = randomBytes(32).toString('hex');
const password = randomBytes(18).toString('base64url');

const migrate = spawnSync(process.execPath, ['scripts/migrate-database.mjs', '--local', '--persist-to', stateDir], { cwd: root, stdio: 'inherit' });
if (migrate.status !== 0) throw new Error('migration failed');

const wrangler = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(PORT), '--local-protocol', 'https',
  '--persist-to', stateDir, '--var', `SETUP_TOKEN:${setupToken}`, '--show-interactive-dev-session=false'],
{ cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0' } });
wrangler.stderr.on('data', (d) => { const s = String(d); if (/error/i.test(s)) process.stderr.write(s); });
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
for (let i = 0; ; i++) {
  try { if ((await fetch(`${origin}/health`)).ok) break; } catch { /* not up yet */ }
  if (i > 150) { wrangler.kill(); throw new Error('wrangler dev did not start'); }
  await new Promise((r) => setTimeout(r, 200));
}

const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });

// ---- demo data ---------------------------------------------------------
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
const [ty, tm, td] = today.split('-').map(Number);
const prev = tm === 1 ? { y: ty - 1, m: 12 } : { y: ty, m: tm - 1 };
const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const weekday = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hm = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

const PEOPLE = [
  { username: 'sato', display_name: '佐藤 美咲', is_admin: 1, from: '三鷹', to: '新宿', fare: 230, start: 600, remote: [1, 5], leave: [23], late: { 8: 75, 14: 40, 20: 150, 28: 60 }, seed: 11 },
  { username: 'tanaka', display_name: '田中 翔太', from: '川崎', to: '品川', fare: 230, start: 570, remote: [3], leave: [], late: { 6: 90, 15: 120, 21: 45, 27: 100, 29: 80 }, seed: 23 },
  { username: 'suzuki', display_name: '鈴木 陽菜', from: '大宮', to: '東京', fare: 580, start: 600, remote: [1, 2, 4, 5], leave: [9], late: { 13: 30 }, seed: 37 },
  { username: 'takahashi', display_name: '高橋 蓮', from: '横浜', to: '渋谷', fare: 310, start: 540, remote: [5], leave: [16, 19], late: { 7: 60, 22: 135, 26: 50 }, seed: 41 },
  { username: 'ito', display_name: '伊藤 結衣', from: '吉祥寺', to: '渋谷', fare: 230, start: 600, remote: [2, 4], leave: [], late: { 1: 45, 30: 70 }, seed: 53 },
  { username: 'watanabe', display_name: '渡辺 大和', from: '船橋', to: '東京', fare: 410, start: 585, remote: [], leave: [2], late: { 5: 180, 14: 160, 20: 140, 21: 120, 28: 150 }, seed: 67, forget: 29 },
];

function monthRecords(person, y, m, lastDay, holidays) {
  const rand = rng(person.seed * 1000 + m);
  const records = [];
  for (let d = 1; d <= lastDay; d++) {
    const dow = weekday(y, m, d);
    if (dow === 0 || dow === 6 || holidays.has(iso(y, m, d))) continue;
    if (person.leave.includes(d)) { records.push([iso(y, m, d), { work_type: 'paid_leave' }]); continue; }
    const start = person.start - [0, 5, 10, 2, 15, 0][Math.floor(rand() * 6)];
    const end = start + 540 + (person.late[d] ?? [0, 5, 10, 0, 15][Math.floor(rand() * 5)]);
    const body = { work_type: person.remote.includes(dow) ? 'remote' : 'office', clock_in: hm(start), clock_out: hm(end), break_minutes: 60 };
    if (person.forget === d) delete body.clock_out;
    records.push([iso(y, m, d), body]);
  }
  return records;
}

async function newContext({ viewport = { width: 1280, height: 900 }, scale = 2, theme = 'dark', mobile = false } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, ignoreHTTPSErrors: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo',
    colorScheme: theme, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
  await ctx.addInitScript((t) => { try { localStorage.setItem('kintai-theme', t); } catch { /* ignore */ } }, theme);
  return ctx;
}

const api = (page, method, path, body, headers = {}) => page.evaluate(async ([m, p, b, h]) => {
  const response = await fetch(p, { method: m, headers: { 'Content-Type': 'application/json', ...h }, body: b === undefined ? undefined : JSON.stringify(b) });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: response.status, json };
}, [method, path, body, headers]);
const must = (result, what) => { if (result.status >= 300) throw new Error(`${what}: ${result.status} ${JSON.stringify(result.json)}`); return result.json; };

async function seed() {
  const ctx = await newContext();
  const page = await ctx.newPage();
  await page.goto(`${origin}/`);
  const [admin, ...members] = PEOPLE;
  const defaults = (p) => ({ default_one_way_fare: p.fare, default_trip_type: 'round_trip', default_transport_mode: 'rail', default_transport_origin: p.from,
    default_transport_destination: p.to, default_clock_in: hm(p.start), default_clock_out: hm(p.start + 540), default_break_minutes: 60, default_work_type: 'office' });
  must(await api(page, 'POST', '/api/auth/setup', { setup_token: setupToken, username: admin.username, password, display_name: admin.display_name, ...defaults(admin) }), 'setup');
  must(await api(page, 'POST', '/api/auth/login', { username: admin.username, password }), 'login');
  for (const p of members) must(await api(page, 'POST', '/api/admin/users', { username: p.username, display_name: p.display_name, password, ...defaults(p) }), `create ${p.username}`);
  const monthData = must(await api(page, 'GET', `/api/attendance/${prev.y}/${prev.m}`), 'month');
  const holidayNote = JSON.stringify(monthData.holiday_data ?? monthData.holidays_source ?? null);
  console.log('holiday data', holidayNote);
  const holidays = new Set();
  const collect = (value) => {
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') {
      const date = value.date ?? value.work_date;
      if (typeof date === 'string' && (value.is_holiday === true || value.holiday_name)) holidays.add(date);
      Object.values(value).forEach(collect);
    }
  };
  collect(monthData);
  collect(must(await api(page, 'GET', `/api/attendance/${ty}/${tm}`), 'month'));
  console.log('holidays', [...holidays].join(' '));

  // The auth rate limit is 10 requests a minute per address, so the admin
  // session above is reused instead of signing in again.
  for (const p of PEOPLE) {
    const c = p === admin ? ctx : await newContext();
    const pg = p === admin ? page : await c.newPage();
    if (p !== admin) {
      await pg.goto(`${origin}/`);
      must(await api(pg, 'POST', '/api/auth/login', { username: p.username, password }), `login ${p.username}`);
    }
    const records = [...monthRecords(p, prev.y, prev.m, daysIn(prev.y, prev.m), holidays), ...monthRecords({ ...p, forget: undefined, leave: [] }, ty, tm, td - 1, holidays)];
    for (const [date, body] of records) must(await api(pg, 'PUT', `/api/attendance/${date}`, body, { 'If-None-Match': '*' }), `${p.username} ${date}`);
    console.log('seeded', p.username, records.length);
    await c.close();
  }
}

// ---- snapshots ----------------------------------------------------------
const serialize = () => {
  const live = [...document.querySelectorAll('input,select,textarea')];
  const doc = document.documentElement.cloneNode(true);
  [...doc.querySelectorAll('input,select,textarea')].forEach((copy, i) => {
    const el = live[i];
    if (el.tagName === 'SELECT') [...copy.options].forEach((o, j) => o.toggleAttribute('selected', el.options[j].selected));
    else if (el.type === 'checkbox' || el.type === 'radio') copy.toggleAttribute('checked', el.checked);
    else if (el.type === 'password') copy.removeAttribute('value');
    else if (el.tagName === 'TEXTAREA') copy.textContent = el.value;
    else copy.setAttribute('value', el.value);
  });
  doc.querySelectorAll('script, link[rel="manifest"], link[rel="icon"], link[rel="apple-touch-icon"]').forEach((n) => n.remove());
  doc.dataset.theme = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  return `<!doctype html>\n${doc.outerHTML}`;
};

async function snap(page, name, { full = false } = {}) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForTimeout(250);
  writeFileSync(resolve(assets, 'snap', `${name}.html`), await page.evaluate(serialize));
  await page.screenshot({ path: resolve(assets, 'ref', `${name}.png`), fullPage: full });
  console.log('  snap', name);
}

const at = (h, m, s) => new Date(`${today}T${pad(h)}:${pad(m)}:${pad(s)}+09:00`);

async function login(page) {
  await page.goto(`${origin}/`);
  await page.locator('#login-form').waitFor({ state: 'visible' });
  await page.fill('#login-username', PEOPLE[0].username);
  await page.fill('#login-password', password);
  await page.locator('#login-form button[type=submit]').click();
  await page.locator('#page-today.is-active').waitFor();
}

async function goMonth(page, name, selector) {
  await page.locator(`.nav-button[data-page="${name}"]`).click();
  await page.locator(`#page-${name}:not([hidden])`).waitFor();
  await page.locator(`[data-month-target="${name}"][data-month-delta="-1"]`).click();
  await page.locator(selector).first().waitFor();
  await page.waitForTimeout(500);
}

async function captureDesktop() {
  const ctx = await newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('  pageerror', e.message));
  // Clock-out asks for confirmation in a native dialog.
  page.on('dialog', (d) => { console.log('  dialog', d.message()); void d.accept(); });
  await page.clock.install({ time: at(9, 59, 30) });

  // login screen, before anyone signs in
  await page.goto(`${origin}/`);
  await page.locator('#login-form').waitFor({ state: 'visible' });
  await snap(page, 'login');

  await login(page);
  await page.clock.pauseAt(at(9, 59, 52));
  await page.waitForTimeout(400);
  await snap(page, 'today-before');

  await page.clock.pauseAt(at(10, 0, 2));
  await page.waitForTimeout(300);
  await page.locator('#clock-time-now-btn').click();
  console.log('  clock-in time', await page.inputValue('#clock-in-time'));
  await page.locator('#clock-in-button').click();
  await page.locator('#today-record-badge', { hasText: '勤務中' }).waitFor();
  await page.clock.pauseAt(at(10, 0, 4));
  await page.waitForTimeout(400);
  await snap(page, 'today-working');

  await page.clock.pauseAt(at(19, 0, 3));
  await page.waitForTimeout(600);
  await snap(page, 'today-evening');
  await page.locator('#clock-time-now-btn').click();
  console.log('  clock-out time', await page.inputValue('#clock-in-time'));
  await page.locator('#clock-out-button').click();
  await page.locator('#today-record-out', { hasText: '19:00' }).waitFor();
  await page.clock.pauseAt(at(19, 0, 5));
  await page.waitForTimeout(400);
  await snap(page, 'today-done');

  await goMonth(page, 'calendar', '#calendar-grid .type-badge');
  await snap(page, 'calendar', { full: true });

  await goMonth(page, 'summary', '#summary-table-body tr');
  await page.evaluate(() => { document.getElementById('summary-extra').open = true; });
  await snap(page, 'summary', { full: true });

  const download = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await page.locator('#download-excel-button').click();
  const file = await download;
  if (file) { await file.saveAs(resolve(assets, 'out', file.suggestedFilename())); console.log('  excel', file.suggestedFilename()); }
  else {
    await page.locator('#excel-download-link').waitFor({ timeout: 5000 }).catch(() => {});
    console.log('  excel: no download event');
  }
  await page.waitForTimeout(400);
  await snap(page, 'summary-excel-ready', { full: true });

  await page.evaluate(() => { window.print = () => {}; });
  await page.locator('#print-summary-button').click();
  await page.waitForTimeout(300);
  await page.emulateMedia({ media: 'print', colorScheme: 'light' });
  await page.pdf({ path: resolve(assets, 'out', 'summary-a4.pdf'), preferCSSPageSize: true, printBackground: false });
  writeFileSync(resolve(assets, 'snap', 'summary-print.html'), await page.evaluate(serialize));
  await page.emulateMedia({ media: 'screen', colorScheme: 'dark' });

  await goMonth(page, 'admin', '#page-admin table tbody tr');
  await snap(page, 'admin', { full: true });

  await page.locator('.nav-button[data-page="settings"]').click();
  await page.locator('#page-settings:not([hidden])').waitFor();
  await page.waitForTimeout(400);
  await snap(page, 'settings', { full: true });
  await ctx.close();
}

async function capturePhone(theme) {
  const ctx = await newContext({ viewport: { width: 390, height: 844 }, scale: 3, theme, mobile: true });
  const page = await ctx.newPage();
  await page.clock.install({ time: at(19, 0, 20) });
  await login(page);
  await page.clock.pauseAt(at(19, 0, 30));
  await page.waitForTimeout(400);
  await snap(page, `phone-today-${theme}`, { full: true });
  await goMonth(page, 'calendar', '#calendar-grid .type-badge');
  await snap(page, `phone-calendar-${theme}`, { full: true });
  await goMonth(page, 'summary', '#summary-table-body tr');
  await snap(page, `phone-summary-${theme}`, { full: true });
  await ctx.close();
}

try {
  await seed();
  await captureDesktop();
  await capturePhone('dark');
  await capturePhone('light');
  writeFileSync(resolve(assets, 'meta.json'), JSON.stringify({ capturedOn: today, demoMonth: prev, people: PEOPLE.map((p) => p.display_name) }, null, 2));
} finally {
  await browser.close();
  wrangler.kill('SIGINT');
}
