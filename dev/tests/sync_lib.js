// Shared helpers for the live-sync suites (sync*.test.js): phones (browser contexts) against the real packing-sync
// Worker, run locally with Wrangler's test harness from the sibling repo ../packing-sync (or $PACKING_SYNC_DIR,
// with its `npm install` done). Without it those tests report "skipped". Made-up names only.
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, phone, listState, until, assert } = require('./lib');

const SYNC_DIR = process.env.PACKING_SYNC_DIR || path.resolve(ROOT, '..', 'packing-sync');
const haveServer = () => fs.existsSync(path.join(SYNC_DIR, 'tests', 'helpers.js')) && fs.existsSync(path.join(SYNC_DIR, 'node_modules', 'wrangler'));
let srvP = null;
function server() {
  if (!srvP) srvP = (async () => (await import(path.join(SYNC_DIR, 'tests', 'helpers.js'))).startServer())();
  return srvP;
}
async function stopServer() { if (srvP) { const s = await srvP; srvP = null; await s.close(); } }

// a phone whose live connection can be cut (flight mode) and whose WebSockets can be blocked
async function syncPhone(base, srv, opts = {}) {
  const net = { down: false, socks: [] };
  const p = await phone(base, { ...opts, syncServer: srv.base, beforeGoto: async (page, ctx) => {
    if (!opts.noWebSocket) await ctx.routeWebSocket(u => u.href.startsWith(srv.base.replace(/^http/, 'ws')), ws => {
      if (net.down) { ws.close({ code: 1006 }); return; }
      ws.connectToServer();
      net.socks.push(ws);
    });
    if (opts.beforeGoto) await opts.beforeGoto(page, ctx);
  } });
  p.net = net;
  p.offline = async () => { net.down = true; await p.ctx.setOffline(true); for (const s of net.socks.splice(0)) await s.close({ code: 1006 }).catch(() => {}); };
  p.online = async () => { net.down = false; await p.ctx.setOffline(false); };
  return p;
}
const dbg = p => p.page.evaluate(() => __packing.Sync._debug());
const live = (p, ms = 10000) => until(async () => ['live', 'poll'].includes((await dbg(p)).status), ms, 'live status');

// A: ☰ → 🔗 סנכרון אונליין → (create, or 📱 a new link) → the QR; returns the link
async function openQr(p) {
  await p.page.click('#menuBtn');
  await p.page.click('#liveBtn');
  if (await p.page.isVisible('#syCreate')) await p.page.click('#syCreate');
  else if (await p.page.isVisible('#syInvite')) await p.page.click('#syInvite');
  await p.page.waitForSelector('#syQr[data-link]', { state: 'attached', timeout: 15000 });
  await until(() => p.page.isVisible('#syInv'), 5000, 'QR visible');
  return p.page.getAttribute('#syQr', 'data-link');
}
const hashOf = link => link.slice(link.indexOf('#'));
// B opens the link (a new phone = a new context, as when the camera app opens it); a brand-new phone picks its owner
async function joinLink(base, srv, link, opts = {}) {
  const state = opts.state === undefined ? null : opts.state;
  const p = await syncPhone(base, srv, { ...opts, state, hash: hashOf(link) });
  if (opts.expectFail) return p;
  if (state === null) {
    await p.page.waitForSelector('#setupDlg[open] #suLoaded:not([hidden])', { timeout: 15000 });
    await p.page.click(`#suOwner [data-owner="${opts.owner || 'p2'}"]`);
    await p.page.click('#suSave');
  }
  await live(p);
  return p;
}
async function pairTwo(base, srv, o = {}) {
  const A = await syncPhone(base, srv, { state: o.stateA || listState({ sid: 'sidLiveA' }), wakeLog: o.wakeLog, noWebSocket: o.noWsA });
  const link = await openQr(A);
  const B = await joinLink(base, srv, link, { noWebSocket: o.noWsB, state: o.stateB });
  await until(async () => (await dbg(A)).phones === 2, 8000, 'A sees two phones');
  await A.page.click('#syClose');
  return { A, B, link };
}
const roomOf = p => p.page.evaluate(() => __packing.Sync._debug().room);
const T = (name, fn) => ({ name, fn: async ctx => {
  if (!haveServer()) return 'skipped: packing-sync not found next to the repo (set PACKING_SYNC_DIR)';
  const srv = await server();
  return fn({ ...ctx, srv });
} });

module.exports = { SYNC_DIR, haveServer, server, stopServer, syncPhone, dbg, live, openQr, hashOf, joinLink, pairTwo, roomOf, T, assert };
