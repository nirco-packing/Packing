// Items: add to one suitcase or to both, pack, move between the two suitcases (edit dialog and multi-select),
// and the WhatsApp file sync (export on one phone, merge on the other). Made-up names only.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { phone, listState, item, items, names, addItem, until, closeAll, noErrors, assert } = require('./lib');

const byName = async (p, n) => (await items(p)).find(i => i.name === n);

module.exports = {
  name: 'items',
  tests: [
    { name: 'add to one suitcase, to both, and pack', fn: async ({ base }) => {
      const p = await phone(base);
      try {
        await addItem(p, 'כובע שמש', 'p2');
        assert.strictEqual((await byName(p, 'כובע שמש')).bag, 'p2');
        await addItem(p, 'משקפי שמש', 'both');
        const both = (await items(p)).filter(i => i.name === 'משקפי שמש').map(i => i.bag).sort();
        assert.deepStrictEqual(both, ['p1', 'p2'], 'one item in each suitcase');
        const id = (await byName(p, 'כובע שמש')).id;
        await p.page.click(`#list .item[data-id="${id}"] .pk`);
        assert.strictEqual((await byName(p, 'כובע שמש')).packed, true);
        noErrors(p);
      } finally { await closeAll(p); }
    } },
    { name: 'move between the suitcases (edit dialog, multi-select)', fn: async ({ base }) => {
      const p = await phone(base);
      try {
        // edit dialog: the packed charger moves to the other suitcase and is no longer packed there
        await p.page.click('#showSeg [data-show-set=done]');
        await p.page.click('#list .item[data-id="it3"] .info');
        assert.ok(await p.page.isVisible('#editDlg'));
        await p.page.click('#eBag [data-bag="p2"]');
        assert.ok(await p.page.isVisible('#eHint'), 'warns that packed is reset');
        await p.page.click('#eSave');
        const ch = await byName(p, 'מטען לטלפון');
        assert.strictEqual(ch.bag, 'p2');
        assert.strictEqual(ch.packed, false);
        // multi-select: two items to the first suitcase
        await p.page.click('#showSeg [data-show-set=todo]');
        await p.page.click('#moreBtn');
        const multi = p.page.locator('#moreDlg button', { hasText: 'בחירה מרובה' });
        await multi.click();
        await p.page.click('#list .item[data-id="it2"]');
        await p.page.click('#list .item[data-id="it4"]');
        await p.page.click('#selMove');
        await p.page.click('#mvBody [data-mp="p1"][data-mb="main"]');
        assert.strictEqual((await byName(p, 'דרכון')).bag, 'p1');
        assert.strictEqual((await byName(p, 'נעלי הליכה')).bag, 'p1');
        noErrors(p);
      } finally { await closeAll(p); }
    } },
    { name: 'file sync: export on one phone, merge on the other (both ways)', fn: async ({ base }) => {
      const A = await phone(base, { state: listState({ owner: 'p1', sid: 'sidFileA' }) });
      const B = await phone(base, { state: listState({ owner: 'p2', sid: 'sidFileB', items: [item('it1', 'מברשת שיניים', 'p1'), item('b1', 'ספר לטיסה', 'p2')] }) });
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'packing-file-'));
      const send = async (from, to) => {
        await from.page.click('#menuBtn');
        const [dl] = await Promise.all([from.page.waitForEvent('download'), from.page.click('#menuDlg [data-act=share]')]);
        const file = path.join(dir, 'packing-' + Date.now() + '.json');
        await dl.saveAs(file);
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.strictEqual(d.app, 'packing');
        assert.strictEqual(d.kind, 'sync', 'a file for the other phone');
        assert.ok(!('sync' in d), 'a file for the other phone never carries the online list key');
        await to.page.setInputFiles('#fileIn', file);
        await to.page.waitForSelector('#importDlg[open]');
        await to.page.click('#iMerge');
        await to.page.waitForTimeout(200);
      };
      try {
        await addItem(A, 'שמשייה', 'p1');
        await send(A, B);
        assert.ok((await names(B)).includes('שמשייה'), 'B got the new item');
        assert.ok((await names(B)).includes('דרכון'));
        await addItem(B, 'בקבוק מים', 'p2');
        await send(B, A);
        assert.deepStrictEqual(await names(A), await names(B), 'both phones have the same list');
        assert.ok((await names(A)).includes('ספר לטיסה'));
        noErrors(A, B);
      } finally { await closeAll(A, B); fs.rmSync(dir, { recursive: true, force: true }); }
    } },
  ],
};
