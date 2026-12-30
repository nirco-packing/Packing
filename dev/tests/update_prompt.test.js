// The in-app update card (v3.0): a newer index.html (and whatsnew.json) is faked with page.route on the local server.
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { ROOT, HTML, VERSION, phone, getBrowser, addItem, names, noHorizontalOverflow, contrastOf, shot, closeAll, assert } = require('./lib');

const [MA, MI] = VERSION.split('.').map(Number);
const V1 = `${MA}.${MI + 1}`, V2 = `${MA}.${MI + 2}`;
const withVersion = v => HTML.replace(/const APP_VERSION = '[\d.]+', APP_DATE = '[^']*'/, `const APP_VERSION = '${v}', APP_DATE = '05.01.2027'`);
const NOTES = { versions: [
  { v: V2, date: '2027-01-05', notes: ['שורה ראשונה של הגרסה הכי חדשה', 'שינוי שני'] },
  { v: V1, date: '2027-01-01', notes: ['חידוש בגרסה שאחרי הנוכחית'] },
  { v: VERSION, date: '2026-12-30', notes: ['הגרסה שכבר רצה – לא אמורה להופיע'] },
  { v: '2.22', notes: ['ישנה – לא אמורה להופיע'] },
] };

// serve: what the update check sees (?upd=), what the install reload gets (?v=), and whatsnew.json
async function fake(page, { server = V2, reload = null, notes = NOTES, status = 200, log = [] } = {}) {
  await page.unroute('**/index.html*').catch(() => {});
  await page.unroute('**/whatsnew.json*').catch(() => {});
  await page.route(u => /\/index\.html$/.test(u.pathname) && (u.searchParams.has('upd') || u.searchParams.has('v')), r => {
    const u = new URL(r.request().url());
    log.push(u.search);
    if (u.searchParams.has('upd')) {
      if (status !== 200) return r.fulfill({ status, body: 'error' });
      return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: withVersion(server) });
    }
    return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: withVersion(reload == null ? server : reload) });
  });
  await page.route(u => /\/whatsnew\.json$/.test(u.pathname), r => notes ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(notes) }) : r.fulfill({ status: 404, body: '' }));
  return log;
}
const check = page => page.evaluate(() => __packing.Upd.check());
const shown = page => page.evaluate(() => { const p = document.getElementById('updPrompt'); return !!p && p.classList.contains('show') && getComputedStyle(p).display !== 'none'; });
const running = page => page.evaluate(() => /גרסה (\d+\.\d+)/.exec(document.querySelector('#appVer').textContent)[1]);
const app = (base, opts = {}) => phone(base, { ...opts, beforeGoto: async page => { await fake(page, opts.fake || { server: VERSION }); } });

module.exports = {
  name: 'update',
  tests: [
    { name: 'versions compare part by part', fn: async ({ base }) => {
      const p = await phone(base);
      try {
        const r = await p.page.evaluate(() => [__packing.verCmp('3.10', '3.9') > 0, __packing.verCmp('3.0', '2.22') > 0, __packing.verCmp('3.1', '3.1') === 0,
          Number.isNaN(__packing.verCmp('3', '3.1')), __packing.verInHtml("x const APP_VERSION = '4.12', APP_DATE")]);
        assert.deepStrictEqual(r, [true, true, true, true, '4.12']);
      } finally { await closeAll(p); }
    } },
    { name: 'card shows, notes newest first, nothing reloads', fn: async ({ base }) => {
      const p = await app(base, { width: 360 });
      const { page } = p;
      try {
        await page.evaluate(() => { window.__marker = 1; });
        await page.waitForTimeout(2300);                                   // the start check (same version): nothing
        assert.ok(!(await shown(page)), 'no card for the same version');
        await fake(page);
        await check(page);
        assert.ok(await shown(page), 'card shown');
        assert.strictEqual(await page.textContent('#updT'), `גרסה ${V2} זמינה`);
        assert.strictEqual(await page.textContent('#updSub'), 'שורה ראשונה של הגרסה הכי חדשה');
        assert.ok(await page.isHidden('#updNotes'), 'notes start folded');
        assert.deepStrictEqual(await page.$$eval('#updPrompt button', bs => bs.map(b => b.textContent)), ['⬇️ התקן', '✨ מה חדש', 'אחר כך']);
        await page.click('#updMore');
        const vs = await page.$$eval('#updNotes .upd-v b', els => els.map(e => e.textContent));
        assert.deepStrictEqual(vs, [`גרסה ${V2} · 05.01.2027`, `גרסה ${V1} · 01.01.2027`], 'only the versions after the running one, newest first');
        assert.strictEqual(await page.$$eval('#updNotes li', els => els.length), 3);
        await noHorizontalOverflow(page, 'update card 360');
        for (const s of ['#updT', '#updGo', '#updLater', '#updNotes li']) { const c = await contrastOf(page, s); assert.ok(c >= 4.5, `contrast ${s}: ${c.toFixed(2)}`); }
        assert.strictEqual(await page.evaluate(() => window.__marker), 1, 'the page was not reloaded');
        assert.strictEqual(await running(page), VERSION);
        assert.deepStrictEqual(p.errors, []);
      } finally { await closeAll(p); }
    } },
    { name: 'dark theme and the screenshot (412, light)', fn: async ({ base }) => {
      const d = await app(base, { dark: true });
      const l = await app(base, {});
      try {
        for (const p of [d, l]) {
          await fake(p.page);
          await check(p.page);
          assert.ok(await shown(p.page));
          for (const s of ['#updT', '#updSub', '#updGo', '#updMore']) { const c = await contrastOf(p.page, s); assert.ok(c >= 4.5, `contrast ${s}: ${c.toFixed(2)}`); }
        }
        const ok = await shot(l.page, 'packing_update_prompt.png');
        return ok ? 'screenshot saved' : 'screenshot skipped';
      } finally { await closeAll(d, l); }
    } },
    { name: 'אחר כך hides it for this session; same, older, broken or error: nothing', fn: async ({ base }) => {
      const p = await app(base);
      const { page } = p;
      try {
        await fake(page);
        await check(page);
        await page.click('#updLater');
        assert.ok(!(await shown(page)));
        await check(page);
        assert.ok(!(await shown(page)), 'still hidden for the same version');
        await fake(page, { server: '9.0' });
        await check(page);
        assert.ok(await shown(page), 'a still newer version shows again');
        await page.click('#updLater');
        for (const f of [{ server: VERSION }, { server: '2.5' }, { server: 'x' }, { status: 500 }]) {
          await fake(page, f);
          await check(page);
          assert.ok(!(await shown(page)), JSON.stringify(f));
        }
        await fake(page, { server: '9.1', notes: null });
        await check(page);
        assert.ok(await shown(page), 'no notes file: the card still shows');
        assert.ok(await page.isHidden('#updMore'), 'without notes there is no ✨ מה חדש');
        assert.strictEqual(await page.textContent('#updSub'), 'גרסה חדשה של האפליקציה מוכנה להתקנה.');
      } finally { await closeAll(p); }
    } },
    { name: 'install: saves, reloads into the new version, says so once', fn: async ({ base }) => {
      const p = await app(base);
      const { page } = p;
      try {
        await addItem(p, 'מטריה מתקפלת', 'p1');
        const log = await fake(page);
        await check(page);
        await Promise.all([page.waitForURL(u => /[?&]v=/.test(u.search) || true), page.click('#updGo')]);
        await page.waitForFunction(v => window.__packing && document.querySelector('#appVer').textContent.includes('גרסה ' + v), V2, { timeout: 10000 });
        assert.ok(log.some(s => s.startsWith('?v=' + V2)), 'reloaded with ?v=');
        assert.ok(!/[?&]v=/.test(new URL(page.url()).search), 'the address is tidied');
        assert.ok((await names(p)).includes('מטריה מתקפלת'), 'the list survived the install');
        await page.waitForSelector('#toast.show', { timeout: 5000 });
        assert.strictEqual(await page.textContent('#toastText'), `עודכן לגרסה ${V2} ✓`);
        await page.click('#toastAct');
        await page.waitForSelector('#newsDlg[open]');
        assert.deepStrictEqual(await page.$$eval('#nwBody .upd-v b', els => els.map(e => e.textContent.split(' · ')[0])), [`גרסה ${V2}`, `גרסה ${V1}`]);
        await page.click('#nwClose');
        assert.ok(!(await shown(page)), 'no card: this is the newest version');
      } finally { await closeAll(p); }
    } },
    { name: 'busy (a dialog open, typing): warns once, a second tap installs', fn: async ({ base }) => {
      const p = await app(base);
      const { page } = p;
      try {
        await fake(page);
        await check(page);
        await page.fill('#addName', 'משהו שעוד לא נשמר');
        await page.click('#updGo');
        assert.strictEqual(await page.textContent('#updGo'), '⬇️ התקן בכל זאת');
        assert.strictEqual(await running(page), VERSION, 'no reload yet');
        await page.click('#updGo');
        await page.waitForFunction(v => window.__packing && document.querySelector('#appVer').textContent.includes('גרסה ' + v), V2, { timeout: 10000 });
      } finally { await closeAll(p); }
    } },
    { name: 'loop guard: the old page comes back twice, the card stays away', fn: async ({ base }) => {
      const p = await app(base);
      const { page } = p;
      try {
        await fake(page, { server: V2, reload: VERSION });
        for (let i = 1; i <= 2; i++) {
          await check(page);
          assert.ok(await shown(page), 'try ' + i);
          await page.click('#updGo');
          await page.waitForFunction(() => window.__packing && !document.getElementById('updPrompt'), null, { timeout: 10000 });
          await page.waitForTimeout(300);
          assert.strictEqual(await running(page), VERSION, 'the old page came back');
        }
        await check(page);
        assert.ok(!(await shown(page)), 'after two tries: no card until the app is opened again');
      } finally { await closeAll(p); }
    } },
    { name: 'off when opened from a file (file://)', fn: async () => {
      const b = await getBrowser();
      const ctx = await b.newContext({ serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const reqs = [];
      page.on('request', r => reqs.push(r.url()));
      try {
        await page.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
        await page.waitForTimeout(2600);
        assert.ok(!reqs.some(u => /[?&]upd=|whatsnew\.json/.test(u)), 'no update check: ' + reqs.filter(u => /upd|whatsnew/.test(u)).join(', '));
        assert.strictEqual(await page.evaluate(() => typeof window.__packing), 'undefined', 'no test hook off localhost');
      } finally { await ctx.close(); }
    } },
  ],
};
