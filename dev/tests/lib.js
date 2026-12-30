// Shared helpers for the Packing dev tests: a tiny static server on 127.0.0.1, "phones" (Chromium browser contexts)
// with a made-up list seeded in their storage, console-error capture and layout checks. Made-up names only.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');            // the repo root (index.html lives here)
const OUT = process.env.SHOTS_DIR || '/mnt/user-data/outputs';
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const VERSION = /const APP_VERSION = '(\d+\.\d+)'/.exec(HTML)[1];

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.css': 'text/css', '.txt': 'text/plain; charset=utf-8' };

function startServer(root = ROOT) {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      let p = decodeURIComponent(u.pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(root, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}/` }));
  });
}

let browser = null;
async function getBrowser() { if (!browser) browser = await chromium.launch(); return browser; }
async function closeBrowser() { if (browser) { await browser.close(); browser = null; } }

// a made-up list, in the app's own storage shape
const T0 = 1767000000000;
function item(id, name, bag = 'p1', o = {}) {
  const t = o.t || T0, ts = {};
  for (const f of ['name', 'cat', 'qty', 'bag', 'packed', 'deleted', 'skip', 'box']) ts[f] = t;
  return { id, name, cat: o.cat || 'other', qty: o.qty || 1, bag, packed: !!o.packed, deleted: false, skip: false, box: o.box || 'main', ts, updatedAt: t };
}
function listState({ owner = 'p1', names = { p1: 'דנה', p2: 'עומר' }, count = 2, sid = 'sidDemo1', items = null, sync = null } = {}) {
  return {
    version: 3, owner, users: { count, names, ts: { count: 1, p1: 1, p2: 1 }, sid, links: {} },
    items: items || [item('it1', 'מברשת שיניים', 'p1', { cat: 'toiletries' }), item('it2', 'דרכון', 'p2', { cat: 'docs' }),
      item('it3', 'מטען לטלפון', 'p1', { cat: 'electronics', packed: true }), item('it4', 'נעלי הליכה', 'p2', { cat: 'shoes' })],
    lastExport: null,
    bags: { p1: { carry: false, back: false }, p2: { carry: false, back: false }, shared: false, ts: 0, t: {} },
    sync, savedAt: Date.now(),
  };
}

// one phone. opts: { width, height, dark, state (null = brand new phone), hash, syncServer, noWebSocket, wakeLog, mobile, beforeGoto }
async function phone(base, opts = {}) {
  const b = await getBrowser();
  const ctx = await b.newContext({
    viewport: { width: opts.width || 412, height: opts.height || 915 }, deviceScaleFactor: opts.dsf || 1,
    colorScheme: opts.dark ? 'dark' : 'light', locale: 'he-IL', timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block',
    acceptDownloads: true, isMobile: !!opts.mobile, hasTouch: !!opts.mobile,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|WebSocket connection to/.test(m.text())) errors.push('console: ' + m.text()); });
  // nothing leaves the machine: only the local app server (and the local sync server) are reachable
  const allowed = [base, opts.syncServer].filter(Boolean);
  await ctx.route(u => !allowed.some(a => u.href.startsWith(a)), r => r.abort());
  const seed = {};
  if (opts.state !== null) seed['mizvadot:state'] = JSON.stringify(opts.state || listState());
  seed['packing-theme'] = opts.dark ? 'dark' : 'light';
  if (!opts.freshVersion) seed['packing-lastRunVersion'] = VERSION;
  if (opts.syncServer) seed.packingSyncServer = opts.syncServer.replace(/\/$/, '');
  await ctx.addInitScript(({ seed, noWs, wakeLog }) => {
    try {
      if (!sessionStorage.getItem('__seeded')) {
        localStorage.clear();
        for (const k in seed) localStorage.setItem(k, seed[k]);
        sessionStorage.setItem('__seeded', '1');
      }
    } catch (_) {}
    if (noWs) {
      // a network that blocks live connections: every WebSocket fails before it opens
      window.WebSocket = class { constructor() { this.readyState = 0; setTimeout(() => { this.readyState = 3; this.onerror && this.onerror({}); this.onclose && this.onclose({ code: 1006 }); }, 50); } send() { throw new Error('closed'); } close() {} };
    }
    if (wakeLog) {
      // headless Chromium has no screen to keep on: record what the app asks for
      window.__wake = [];
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async type => {
        const l = { type, released: false, _h: [], addEventListener(ev, f) { if (ev === 'release') this._h.push(f); },
          release() { if (!this.released) { this.released = true; window.__wake.push('release'); this._h.forEach(f => f()); } return Promise.resolve(); } };
        window.__wake.push('request:' + type); window.__lastLock = l; return l; } } });
    }
  }, { seed, noWs: !!opts.noWebSocket, wakeLog: !!opts.wakeLog });
  if (opts.beforeGoto) await opts.beforeGoto(page, ctx);
  await page.goto(base + 'index.html' + (opts.hash || ''), { waitUntil: 'load' });
  await page.waitForFunction(() => window.__packing && document.querySelector('#appVer').textContent);
  await page.waitForTimeout(opts.settle || 250);
  return { page, ctx, errors, close: () => ctx.close() };
}

const st = (p, fn, arg) => p.page.evaluate(fn, arg);
const items = p => p.page.evaluate(() => __packing.state.items.filter(i => !i.deleted).map(i => ({ id: i.id, name: i.name, bag: i.bag, packed: i.packed, qty: i.qty })).sort((a, b) => a.id < b.id ? -1 : 1));
const names = async p => (await items(p)).map(i => i.name).sort();
async function until(fn, ms = 8000, what = 'condition') {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timed out waiting for ' + what);
    await new Promise(r => setTimeout(r, 100));
  }
}
const noErrors = (...ps) => ps.forEach((p, i) => assert.deepStrictEqual(p.errors, [], `console errors on phone ${i + 1}`));
const closeAll = async (...ps) => { for (const p of ps) if (p) await p.close().catch(() => {}); };

async function addItem(p, name, bag) {
  await p.page.fill('#addName', name);
  if (bag) await p.page.click(`#addBag [data-bag="${bag}"]`);
  await p.page.click('#addBtn');
  await p.page.waitForTimeout(100);
}

async function noHorizontalOverflow(page, label) {
  const o = await page.evaluate(() => {
    const w = document.documentElement.clientWidth, bad = [];
    if (document.documentElement.scrollWidth > w + 1) bad.push('document ' + document.documentElement.scrollWidth + '>' + w);
    document.querySelectorAll('body *').forEach(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || el.closest('#printArea, #pMeasure, dialog:not([open]), [hidden]')) return;
      if (r.right > w + 1 || r.left < -1) {
        let p = el.parentElement, clipped = false;
        while (p) { const cs = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(cs.overflowX) && p !== document.documentElement && p !== document.body) { clipped = true; break; } p = p.parentElement; }
        if (!clipped) bad.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + [...el.classList].join('.')) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
      }
    });
    return bad.slice(0, 8);
  });
  assert.deepStrictEqual(o, [], `${label}: horizontal overflow: ${o.join(', ')}`);
}

// WCAG contrast of an element's text against its (first opaque) background
async function contrastOf(page, selector) {
  return page.evaluate(sel => {
    const el = document.querySelector(sel); if (!el) return 0;
    const parse = c => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] === undefined ? 1 : m[3] }; };
    const lum = ({ r, g, b }) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    let bg = null, p = el;
    while (p && p.nodeType === 1) { const c = parse(getComputedStyle(p).backgroundColor); if (c.a > 0.9) { bg = c; break; } p = p.parentElement; }
    bg = bg || parse(getComputedStyle(document.body).backgroundColor);
    const fg = parse(getComputedStyle(el).color);
    const L1 = lum(fg), L2 = lum(bg);
    return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  }, selector);
}

async function shot(page, file) {
  await page.waitForTimeout(350);
  try { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, file) }); return true; } catch (_) { return false; }
}

module.exports = { ROOT, OUT, HTML, VERSION, T0, startServer, getBrowser, closeBrowser, item, listState, phone, st, items, names, until, noErrors, closeAll,
  addItem, noHorizontalOverflow, contrastOf, shot, assert };
