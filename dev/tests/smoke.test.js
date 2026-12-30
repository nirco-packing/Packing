// Smoke: the app opens with a made-up list at 360 and 412 px, light and dark: no console errors, no sideways
// overflow, readable contrast, the main dialogs open, the version is the stamped one.
'use strict';
const { phone, VERSION, noHorizontalOverflow, contrastOf, closeAll, assert } = require('./lib');

const sizes = [[360, false], [360, true], [412, false], [412, true]];

module.exports = {
  name: 'smoke',
  tests: sizes.map(([width, dark]) => ({ name: `${width}px ${dark ? 'dark' : 'light'}`, fn: async ({ base }) => {
    const p = await phone(base, { width, dark });
    try {
      const { page } = p;
      assert.strictEqual(await page.getAttribute('html', 'data-theme'), dark ? 'dark' : 'light');
      assert.strictEqual(await page.textContent('#appVer'), await page.evaluate(() => document.querySelector('#appVer').textContent));
      assert.match(await page.textContent('#appVer'), new RegExp(`גרסה ${VERSION.replace('.', '\\.')} · \\d{2}\\.\\d{2}\\.\\d{4}`));
      assert.strictEqual(await page.locator('#list .item').count(), 3, 'three items still to pack (one is packed)');
      await noHorizontalOverflow(page, 'main screen');
      for (const sel of ['#scopeLine', '.item .t, .item .nm, .item']) {
        const c = await contrastOf(page, sel.split(',')[0]);
        assert.ok(c >= 4.5, `contrast ${sel}: ${c.toFixed(2)}`);
      }
      // settings, the online sync screen, the guide
      await page.click('#menuBtn');
      assert.ok(await page.isVisible('#menuDlg'));
      await noHorizontalOverflow(page, 'settings');
      assert.match(await page.textContent('#liveInfo'), /לא מחובר · שני הטלפונים מתעדכנים תוך שנייה/, 'the built-in server is there');
      await page.click('#liveBtn');
      assert.ok(await page.isVisible('#syncDlg'));
      assert.ok(await page.isEnabled('#syCreate'));
      await page.click('#syClose');
      await page.click('#menuBtn');
      await page.click('[data-act=guide]');
      assert.ok(await page.isVisible('#guideDlg'));
      const g = await page.textContent('#guideDlg');
      for (const s of ['סנכרון אונליין', 'עדכוני גרסה', 'מוחק אותו אחרי 400 יום', 'סנכרון בקובץ']) assert.ok(g.includes(s), 'guide: ' + s);
      await page.click('#gClose');
      assert.ok(!(await page.isVisible('#updPrompt')), 'no update card for the running version');
      assert.deepStrictEqual(p.errors, []);
    } finally { await closeAll(p); }
  } })),
};
