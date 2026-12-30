// Runs every dev/tests/*.test.js against the repo's index.html (Packing) and prints a pass/fail table. Exit code 1 on any failure.
// Usage: dev/tests/run_all.sh [filter]   (filter = part of a suite or test name)
'use strict';
const fs = require('fs');
const path = require('path');
const { startServer, closeBrowser } = require('./lib');

(async () => {
  const filter = (process.argv[2] || '').toLowerCase();
  const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).sort();
  const { srv, base } = await startServer();
  const rows = [];
  for (const f of files) {
    const suite = require(path.join(__dirname, f));
    for (const t of suite.tests) {
      const label = `${suite.name} › ${t.name}`;
      if (filter && !label.toLowerCase().includes(filter)) continue;
      const t0 = Date.now();
      try {
        const note = await Promise.race([t.fn({ base }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout 180s')), 180000))]);
        rows.push({ label, ok: true, ms: Date.now() - t0, note: note || '' });
      } catch (e) {
        rows.push({ label, ok: false, ms: Date.now() - t0, note: String(e && e.stack || e).split('\n').slice(0, 6).join('\n      ') });
      }
      const r = rows[rows.length - 1];
      process.stdout.write(`${r.ok ? 'PASS' : 'FAIL'}  ${label}  (${r.ms} ms)\n`);
    }
    if (suite.after) await suite.after().catch(e => console.error('after ' + suite.name + ': ' + e));
  }
  await closeBrowser();
  srv.close();
  const w = Math.max(10, ...rows.map(r => r.label.length));
  console.log('\n' + 'Result'.padEnd(7) + 'Test'.padEnd(w + 2) + 'Time');
  console.log('-'.repeat(w + 18));
  rows.forEach(r => console.log((r.ok ? 'PASS' : 'FAIL').padEnd(7) + r.label.padEnd(w + 2) + (r.ms / 1000).toFixed(1) + 's' + (r.note && r.ok ? '  ' + r.note : '')));
  const failed = rows.filter(r => !r.ok);
  console.log('-'.repeat(w + 18));
  console.log(`${rows.length - failed.length} passed, ${failed.length} failed`);
  failed.forEach(r => console.log(`\nFAIL ${r.label}\n      ${r.note}`));
  process.exit(failed.length || !rows.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
