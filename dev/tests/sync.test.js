// Live sync (v3.0) against the real packing-sync Worker, run locally: pairing by QR link (one time, 10 minutes),
// live updates both ways over WebSocket, the HTTP fallback, offline edits and per-field merging, retiring the key,
// switching lists, leaving, the WhatsApp file next to live sync, and what the server stores. Made-up names only.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { listState, item, items, names, addItem, until, closeAll, noErrors, shot, noHorizontalOverflow, contrastOf } = require('./lib');
const { syncPhone, dbg, live, openQr, hashOf, joinLink, pairTwo, roomOf, T, stopServer, assert } = require('./sync_lib');

const itemOf = async (p, id) => (await items(p)).find(i => i.id === id);
const toastText = p => p.page.textContent('#toastText');
async function edit(p, id, fn) {
  await p.page.click(`#list .item[data-id="${id}"] .info`);
  await p.page.waitForSelector('#editDlg[open]');
  await fn(p.page);
  await p.page.click('#eSave');
}
const members = async (srv, room) => (await srv.sql(room, 'SELECT COUNT(*) AS n FROM members'))[0].n;

module.exports = {
  name: 'sync',
  after: stopServer,
  tests: [
    T('QR screen: stays open on a tap outside, keeps the screen on, says why it closed (screenshot 412 light)', async ({ base, srv }) => {
      const A = await syncPhone(base, srv, { wakeLog: true });
      try {
        await openQr(A);
        const page = A.page;
        assert.match(await page.textContent('#syExp'), /הקישור עובד פעם אחת, עוד (10:00|9:5\d) דקות/);
        assert.deepStrictEqual(await page.evaluate(() => window.__wake), ['request:screen'], 'the screen is kept on');
        await noHorizontalOverflow(page, 'QR dialog');
        const c = await contrastOf(page, '#syStat');
        assert.ok(c >= 4.5, 'contrast of the status line ' + c.toFixed(2));
        const saved = await shot(page, 'packing_sync_qr.png');
        // a thumb on the dim edge while showing the phone
        await page.mouse.click(4, 4);
        await page.mouse.click(400, 900);
        await page.waitForTimeout(200);
        assert.ok(await page.isVisible('#syncDlg'), 'a tap outside does not close it');
        // the phone let go of the lock (screen off / app in the background), then came back: asked again
        await page.evaluate(() => { window.__lastLock.release(); document.dispatchEvent(new Event('visibilitychange')); });
        await until(async () => (await page.evaluate(() => window.__wake)).filter(x => x === 'request:screen').length === 2, 3000, 'lock asked again');
        // Back (Esc on a computer): closes, says why, lets the screen sleep
        await page.keyboard.press('Escape');
        await until(async () => !(await page.isVisible('#syncDlg')), 3000, 'closed by Back');
        assert.match(await toastText(A), /מסך הקוד נסגר \(נלחץ חזרה\)\. הקוד עדיין בתוקף: ☰ ← סנכרון אונליין/);
        assert.strictEqual((await page.evaluate(() => window.__wake)).slice(-1)[0], 'release');
        // opened again: the same code, the lock again; closed by its own button: no toast
        await page.evaluate(() => document.querySelector('#toast').classList.remove('show'));
        await page.click('#menuBtn'); await page.click('#liveBtn');
        assert.ok(await page.isVisible('#syInv'), 'the code is still there');
        assert.strictEqual((await page.evaluate(() => window.__wake)).slice(-1)[0], 'request:screen');
        await page.click('#syClose');
        await page.waitForTimeout(300);
        assert.ok(!(await page.isVisible('#toast.show')), 'closed by its own button: no toast');
        assert.strictEqual((await page.evaluate(() => window.__wake)).slice(-1)[0], 'release');
        noErrors(A);
        return saved ? 'screenshot saved' : 'screenshot skipped';
      } finally { await closeAll(A); }
    }),

    T('pairing by QR link: the second phone gets the list; the link works once; an expired link is refused', async ({ base, srv }) => {
      const A = await syncPhone(base, srv, { wakeLog: true, state: listState({ sid: 'sidPairA' }) });
      let B, C, D;
      try {
        const link = await openQr(A);
        assert.match(link, /^http:\/\/127\.0\.0\.1:\d+\/#sync=[A-Za-z0-9_-]{43}&i=[A-Za-z0-9_-]{24}&s=http/);
        B = await joinLink(base, srv, link);                                  // a brand-new phone, scanning the code
        assert.deepStrictEqual(await names(B), await names(A), 'B has the whole list');
        assert.strictEqual(await B.page.evaluate(() => __packing.state.owner), 'p2');
        await until(async () => (await dbg(A)).phones === 2, 8000, 'A: two phones');
        assert.match(await A.page.textContent('#syStat'), /✓ מחובר בזמן אמת · שני טלפונים/);
        assert.match(await toastText(A), /הטלפון השני חובר/);
        assert.ok(await A.page.isHidden('#syInv'), 'the used code is gone from the screen');
        assert.strictEqual((await A.page.evaluate(() => window.__wake)).slice(-1)[0], 'release', 'and the screen may sleep again');
        await A.page.click('#syClose');
        // the same link again, on a third phone with its own list
        C = await syncPhone(base, srv, { state: listState({ sid: 'sidPairC', items: [item('c1', 'כרית לצוואר', 'p1')] }), hash: hashOf(link) });
        await C.page.waitForSelector('#confirmDlg[open]');
        await C.page.click('#cYes');
        await until(async () => /הקישור כבר נוצל או שפג תוקפו/.test(await toastText(C)), 8000, 'refused');
        assert.strictEqual(await C.page.evaluate(() => __packing.state.sync), null, 'C stays as it was');
        assert.deepStrictEqual(await names(C), ['כרית לצוואר']);
        // a new link, ten minutes later
        const link2 = await openQr(A);
        await srv.sql(await roomOf(A), 'UPDATE invites SET exp = ? WHERE used IS NULL', Date.now() - 1);
        D = await joinLink(base, srv, link2, { expectFail: true });
        await until(async () => /הקישור כבר נוצל או שפג תוקפו/.test(await toastText(D)), 8000, 'expired link refused');
        assert.strictEqual(await D.page.evaluate(() => __packing.state.sync), null);
        assert.strictEqual(await members(srv, await roomOf(A)), 2, 'still A and B only');
        noErrors(A, B, C, D);
      } finally { await closeAll(A, B, C, D); }
    }),

    T('live updates both ways over WebSocket, without reloading', async ({ base, srv }) => {
      const { A, B } = await pairTwo(base, srv);
      try {
        assert.strictEqual((await dbg(A)).status, 'live');
        assert.strictEqual((await dbg(B)).status, 'live');
        await B.page.evaluate(() => { window.__marker = 1; });
        let t0 = Date.now();
        await addItem(A, 'כובע רחב שוליים', 'p2');
        await until(async () => (await names(B)).includes('כובע רחב שוליים'), 5000, 'A → B');
        const ab = Date.now() - t0;
        assert.ok(await B.page.isVisible('#list .item >> text=כובע רחב שוליים'), 'on B\'s screen');
        const id = (await items(B)).find(i => i.name === 'כובע רחב שוליים').id;
        t0 = Date.now();
        await B.page.click(`#list .item[data-id="${id}"] .pk`);
        await until(async () => (await itemOf(A, id)).packed, 5000, 'B → A');
        const ba = Date.now() - t0;
        await edit(A, 'it2', async page => { await page.click('#eBag [data-bag="p1"]'); });   // moved to the other suitcase
        await until(async () => (await itemOf(B, 'it2')).bag === 'p1', 5000, 'move arrives');
        assert.strictEqual(await B.page.evaluate(() => window.__marker), 1, 'B never reloaded');
        assert.strictEqual(await B.page.textContent('#syncChip'), '✓ מסונכרן');
        noErrors(A, B);
        return `A→B ${ab} ms, B→A ${ba} ms`;
      } finally { await closeAll(A, B); }
    }),

    T('HTTP fallback: a network that blocks WebSockets checks every 3 s', async ({ base, srv }) => {
      const { A, B } = await pairTwo(base, srv, { noWsB: true });
      try {
        assert.strictEqual((await dbg(B)).status, 'poll');
        assert.strictEqual((await dbg(B)).httpMode, true);
        assert.strictEqual((await dbg(A)).status, 'live');
        assert.match(await B.page.textContent('#syncChip'), /✓ מסונכרן/);
        await addItem(A, 'מתאם חשמל', 'p1');
        await until(async () => (await names(B)).includes('מתאם חשמל'), 8000, 'A → B by polling');
        await addItem(B, 'שקיות כביסה', 'p2');
        await until(async () => (await names(A)).includes('שקיות כביסה'), 5000, 'B → A (HTTP put, WebSocket push)');
        noErrors(A, B);
      } finally { await closeAll(A, B); }
    }),

    T('offline edits, reconnect, conflicting edits merge per field (newest wins)', async ({ base, srv }) => {
      const { A, B } = await pairTwo(base, srv);
      try {
        await B.offline();
        await until(async () => ['offline', 'connecting'].includes((await dbg(B)).status), 5000, 'B offline');
        assert.match(await B.page.textContent('#syncChip'), /לא מקוון|מתחבר/);
        // the same item, different fields: both survive
        await edit(B, 'it1', async page => { await page.fill('#eName', 'מברשת שיניים חשמלית'); });
        await edit(A, 'it1', async page => { await page.click('[data-estep="1"]'); });
        // the same field: the later change wins (A first, B after it, while offline)
        await edit(A, 'it4', async page => { await page.fill('#eName', 'נעלי ריצה'); });
        await B.page.waitForTimeout(30);
        await edit(B, 'it4', async page => { await page.fill('#eName', 'סנדלים'); });
        await addItem(B, 'משחק קלפים', 'p2');                                // made while offline
        assert.match(await B.page.textContent('#syncChip'), /ממתין|מתחבר/, 'B shows that changes are waiting');
        await until(async () => (await itemOf(A, 'it1')).qty === 2, 3000, 'A has its own change');
        await B.online();
        await until(async () => (await dbg(B)).status === 'live', 12000, 'B back');
        const want = { name: 'מברשת שיניים חשמלית', qty: 2 };
        for (const p of [A, B]) {
          await until(async () => { const i = await itemOf(p, 'it1'); return i.name === want.name && i.qty === want.qty; }, 8000, 'it1 merged');
          await until(async () => (await itemOf(p, 'it4')).name === 'סנדלים', 8000, 'it4: newest wins');
          await until(async () => (await names(p)).includes('משחק קלפים'), 8000, 'offline add arrives');
        }
        assert.deepStrictEqual(await items(A), await items(B), 'both phones end up identical');
        noErrors(A, B);
      } finally { await closeAll(A, B); }
    }),

    T('new key (retire): the old link stops, the other phone is told, a new link reconnects it', async ({ base, srv }) => {
      const { A, B } = await pairTwo(base, srv);
      try {
        const oldRoom = await roomOf(A);
        await A.page.click('#menuBtn'); await A.page.click('#liveBtn');
        await A.page.click('#syRotate');
        await A.page.click('#cYes');
        await until(async () => (await dbg(B)).status === 'retired', 8000, 'B told at once');
        assert.strictEqual(await B.page.textContent('#syncChip'), '⚠ הקישור הוחלף');
        const [old] = await srv.sql(oldRoom, 'SELECT data, retired FROM room');
        assert.ok(old.retired > 0 && old.data === null, 'the old room is closed and empty');
        await A.page.waitForSelector('#syQr[data-link]', { state: 'attached' });
        await until(() => A.page.isVisible('#syInv'), 8000, 'a new code right away');
        const link = await A.page.getAttribute('#syQr', 'data-link');
        assert.notStrictEqual(await roomOf(A), oldRoom);
        await A.page.click('#syClose');
        await B.page.evaluate(h => { location.hash = h; }, hashOf(link));        // B opens the new link
        await until(async () => (await dbg(B)).status === 'live' && (await dbg(B)).room === (await roomOf(A)), 10000, 'B on the new key');
        await addItem(A, 'פנס ראש', 'p1');
        await until(async () => (await names(B)).includes('פנס ראש'), 5000, 'live again');
        noErrors(A, B);
      } finally { await closeAll(A, B); }
    }),

    T('switching lists: the phone leaves the old one; leaving (disconnect) frees the place', async ({ base, srv }) => {
      const { A, B } = await pairTwo(base, srv);
      const C = await syncPhone(base, srv, { state: listState({ sid: 'sidSwitchC', items: [item('c1', 'שמיכת טיולים', 'p1')] }) });
      try {
        const X = await roomOf(A);
        const linkY = await openQr(C);
        const Y = await roomOf(C);
        await B.page.evaluate(h => { location.hash = h; }, hashOf(linkY));
        await B.page.waitForSelector('#confirmDlg[open]');
        assert.match(await B.page.textContent('#cTitle'), /לעבור לרשימה המשותפת שבקישור/);
        await B.page.click('#cYes');
        await until(async () => (await dbg(B)).room === Y && (await dbg(B)).status === 'live', 10000, 'B on list Y');
        await until(async () => (await names(B)).includes('שמיכת טיולים') && (await names(C)).includes('דרכון'), 8000, 'merged with Y');
        await until(async () => (await members(srv, X)) === 1, 5000, 'B left list X');
        await until(async () => (await dbg(A)).phones === 1, 5000, 'A hears it');
        await A.page.click('#menuBtn'); await A.page.click('#liveBtn');
        assert.match(await A.page.textContent('#syStat'), /רק הטלפון הזה/);
        assert.strictEqual(await A.page.textContent('#syInvite'), '📱 חיבור הטלפון השני');
        await A.page.click('#syClose');
        // C disconnects: Y keeps only B
        await C.page.click('#syClose');
        await C.page.click('#menuBtn'); await C.page.click('#liveBtn');
        await C.page.click('#syDisc'); await C.page.click('#cYes');
        assert.strictEqual(await C.page.evaluate(() => __packing.state.sync), null);
        assert.ok((await names(C)).includes('שמיכת טיולים'), 'the list stays on the phone');
        await until(async () => (await members(srv, Y)) === 1, 5000, 'C left Y');
        await until(async () => (await dbg(B)).phones === 1, 5000, 'B hears it');
        // the last phone out deletes the list on the server
        await B.page.click('#menuBtn'); await B.page.click('#liveBtn');
        await B.page.click('#syDisc'); await B.page.click('#cYes');
        await until(async () => (await srv.sql(Y, "SELECT name FROM sqlite_master WHERE name = 'room'")).length === 0, 5000, 'Y deleted');
        noErrors(A, B, C);
      } finally { await closeAll(A, B, C); }
    }),

    T('the WhatsApp file still works next to live sync', async ({ base, srv }) => {
      const { A, B } = await pairTwo(base, srv);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'packing-live-file-'));
      try {
        await B.offline();
        await addItem(A, 'כפכפים', 'p2');
        await A.page.click('#menuBtn');
        const [dl] = await Promise.all([A.page.waitForEvent('download'), A.page.click('#menuDlg [data-act=share]')]);
        const file = path.join(dir, 'packing-live.json');
        await dl.saveAs(file);
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.ok(!('sync' in d) && !fs.readFileSync(file, 'utf8').includes(await A.page.evaluate(() => __packing.state.sync.key)), 'the file for the other phone has no key');
        await B.page.setInputFiles('#fileIn', file);                       // no internet on B: the file brings it
        await B.page.waitForSelector('#importDlg[open]');
        await B.page.click('#iMerge');
        assert.ok((await names(B)).includes('כפכפים'));
        await B.online();
        await until(async () => (await dbg(B)).status === 'live', 12000, 'B back');
        await addItem(B, 'קרם הגנה', 'p1');
        await until(async () => (await names(A)).includes('קרם הגנה'), 5000, 'live still works');
        assert.deepStrictEqual(await items(A), await items(B));
        noErrors(A, B);
      } finally { await closeAll(A, B); fs.rmSync(dir, { recursive: true, force: true }); }
    }),

    T('the server holds only ciphertext and hashes', async ({ base, srv }) => {
      const { A, B } = await pairTwo(base, srv);
      try {
        await addItem(A, 'יומן מסע סודי', 'p1');
        await until(async () => (await names(B)).includes('יומן מסע סודי'), 5000, 'arrived');
        const room = await roomOf(A);
        let dump = '';
        for (const t of ['room', 'members', 'invites']) dump += JSON.stringify(await srv.sql(room, `SELECT * FROM ${t}`));
        const s = await A.page.evaluate(() => __packing.state.sync);
        const sb = await B.page.evaluate(() => __packing.state.sync);
        for (const needle of ['יומן', 'סודי', 'דרכון', 'דנה', 'עומר', s.key, s.dev, s.sec, sb.dev, sb.sec])
          assert.ok(!dump.includes(needle), 'the server must not hold ' + (needle.length > 12 ? 'a key or password' : needle));
        const [r] = await srv.sql(room, 'SELECT data FROM room');
        assert.match(r.data, /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/, 'one encrypted copy');
        noErrors(A, B);
      } finally { await closeAll(A, B); }
    }),
  ],
};
