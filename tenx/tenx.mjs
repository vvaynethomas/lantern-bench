#!/usr/bin/env node
// tenx: one prompt -> ten different playable single-file apps, verified in a real browser.
// usage: node tenx.mjs "a lighthouse whose beam finds lost things" [--out runs/NAME] [--builders claude] [--model sonnet]
//        [--timeout 300] [--count 10] [--repair 1] [--ops ops.json]
// Builders are headless agent CLIs on existing subscriptions (claude, codex). No API keys, no publishing.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const prompt = argv.find((a, i) => !a.startsWith('--') && !(argv[i - 1] || '').startsWith('--'));
if (!prompt) { console.error('usage: node tenx.mjs "<prompt>" [--out dir]'); process.exit(2); }
const slug = prompt.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28).replace(/^-|-$/g, '');
const out = path.resolve(opt('out', path.join(here, 'runs', slug + '-' + Date.now().toString(36))));
const builders = opt('builders', 'claude').split(',');
const model = opt('model', 'sonnet');
const timeoutS = +opt('timeout', 300);
const count = +opt('count', 10);
const repairs = +opt('repair', 1);
const chrome = opt('chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe');
const ops = JSON.parse(fs.readFileSync(opt('ops', path.join(here, 'ops.json')), 'utf8'));
const seedId = 'TX-' + slug.slice(0, 12).toUpperCase();
const t0 = Date.now();
const secs = () => +((Date.now() - t0) / 1000).toFixed(1);
const log = (...a) => console.log(`[t+${secs()}s]`, ...a);
fs.mkdirSync(out, { recursive: true });

// 1. SPLIT: the prompt becomes ten briefs, one distinct surrealist operator each.
function briefFor(op) {
  return `You are building ONE small, genuinely playable browser app. Write exactly one file: index.html in the current folder. Nothing else.

SEED (the one prompt everyone shares): "${prompt}"
TRANSFORMATION: ${op.name}. ${op.rule}
ANGLE (your own reading of the seed, which is deliberately different from the other nine apps built at the same time): ${op.angle}.
Do not use the most obvious reading of the seed (for example a post office, sorting desk or 'dead letter' office); nine other apps are exploring other readings. Give the app its own title, setting, palette and typography.

Requirements:
- Self-contained: inline CSS and JS only, ZERO external requests (no CDN, fonts, images, fetch). Original content only.
- It must actually be fun or interesting to use for a minute or two: a clear goal or loop, feedback, a start and an end or an endless loop with a reason to continue. Not a demo of controls.
- Distinct look and voice that fits the transformation; do not reuse a generic dark card layout.
- Works with mouse, touch and keyboard; fits a 390px wide phone and a desktop; no horizontal scroll.
- Audio, if any, only after a user click. Save progress in localStorage only if it helps.
- Visible footer exactly: "Seed ${seedId} · transformation: ${op.name.toLowerCase()}"
- Set document.title to a specific name for this app.
- Do not write comments mentioning AI or any tool. Do not create other files, do not run servers, do not read other folders.
Work quickly: write the file once, then re-read it once for bugs (unclosed tags, undefined variables, broken handlers) and fix them. Finish with one line: the app's title.`;
}
const chosen = ops.slice(0, count);
const spare = ops.slice(count);
const apps = chosen.map((op, i) => ({ id: `${String(i + 1).padStart(2, '0')}-${op.id}`, op, builder: builders[i % builders.length] }));
for (const a of apps) { fs.mkdirSync(path.join(out, a.id), { recursive: true }); fs.writeFileSync(path.join(out, a.id, 'brief.txt'), briefFor(a.op)); }
log(`split: ${apps.length} briefs written for seed "${prompt}"`);

// 2. BUILD in parallel through headless agent CLIs.
function runCli(a, extra = '') {
  const dir = path.join(out, a.id);
  const text = briefFor(a.op) + extra;
  let cmd, args;
  if (a.builder === 'claude') {
    cmd = 'claude';
    args = ['-p', '--model', model, '--permission-mode', 'acceptEdits', '--allowedTools', 'Write', 'Edit', 'Read',
      '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--disable-slash-commands', '--no-session-persistence', '--output-format', 'json'];
  } else if (a.builder === 'codex') {
    cmd = 'codex';
    args = ['exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-C', dir, '-'];
  } else throw new Error('unknown builder ' + a.builder);
  return new Promise((resolve) => {
    const s = Date.now();
    const p = spawn(cmd, args, { cwd: dir, shell: process.platform === 'win32' && cmd !== 'claude', stdio: ['pipe', 'pipe', 'pipe'] });
    let so = '', se = '';
    p.stdout.on('data', d => so += d); p.stderr.on('data', d => se += d);
    const kill = setTimeout(() => { p.kill(); resolve({ ok: false, why: 'timeout', s: (Date.now() - s) / 1000 }); }, timeoutS * 1000);
    p.on('close', code => { clearTimeout(kill); resolve({ ok: code === 0, code, s: (Date.now() - s) / 1000, tail: (so + se).slice(-300) }); });
    p.stdin.end(text);
  });
}

// 3. VERIFY: actually load each app in Chrome and use it.
const server = http.createServer((req, res) => {
  const f = path.join(out, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(out) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : 'text/plain' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: chrome });

async function verify(a) {
  const f = path.join(out, a.id, 'index.html');
  const res = { id: a.id, checks: {}, failures: [] };
  if (!fs.existsSync(f)) { res.failures.push('no index.html written'); return res; }
  const html = fs.readFileSync(f, 'utf8');
  res.bytes = html.length;
  const fail = m => res.failures.push(m);
  if (html.length < 2500) fail('suspiciously small (' + html.length + ' bytes)');
  if (!html.includes(`Seed ${seedId}`)) fail('required footer missing');
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const errs = [], ext = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => m.type() === 'error' && !/favicon|Failed to load resource.*404/.test(m.text()) && errs.push(m.text()));
  page.on('request', r => { const u = r.url(); if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) ext.push(u); });
  await page.goto(`${base}/${a.id}/index.html`, { waitUntil: 'load' }).catch(e => fail('load: ' + e.message));
  await page.waitForTimeout(700);
  const snap = () => page.evaluate(() => ({ text: document.body.innerText, html: document.body.innerHTML, canvases: [...document.querySelectorAll('canvas')].map(c => { try { const x = c.getContext('2d'); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0, h = 0; for (let i = 0; i < d.length; i += 97) { h = (h * 31 + d[i]) | 0; if (i % 4 === 3 && d[i]) n++; } return n + ':' + h; } catch { return 'x'; } }).join(','), title: document.title }));
  const s0 = await snap();
  await page.screenshot({ path: path.join(out, a.id, 'shot-start.png') });
  // interaction smoke: pass any start gate (click start-like buttons), then click around, press keys, then observe change
  for (let g = 0; g < 3; g++) { const b = await page.$('button:visible, [role=button]:visible, a.btn:visible, input[type=button]:visible'); const cands = await page.$$('button:visible'); let hit = null; for (const c of cands) { const t = ((await c.innerText().catch(() => '')) || '').toLowerCase(); if (/start|play|begin|open|enter|go|new|deal|post|let|ready|wake|sound on/.test(t) && !/mute|off|reset|clear/.test(t)) { hit = c; break; } } if (!hit) break; await hit.click({ timeout: 800 }).catch(() => { }); await page.waitForTimeout(250); }
  const s0b = await snap();
  // click up to 8 things that look clickable (cards, tiles, scraps), by their real positions
  const pts = await page.evaluate(() => { const out = []; for (const el of document.querySelectorAll('body *')) { const cs = getComputedStyle(el); if (cs.cursor !== 'pointer' && !el.matches('button,[role=button],[onclick],canvas,svg [data-id]')) continue; const r = el.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue; out.push([Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]); if (out.length >= 8) break; } return out; });
  for (const [x, y] of pts) { await page.mouse.click(x, y).catch(() => { }); await page.waitForTimeout(150); }
  for (const [x, y] of [[450, 350], [300, 300], [600, 400], [450, 500]]) { await page.mouse.click(x, y).catch(() => { }); await page.waitForTimeout(120); }
  for (const k of ['Enter', 'Space', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'a', 'Enter']) { await page.keyboard.press(k).catch(() => { }); await page.waitForTimeout(80); }
  await page.mouse.move(200, 200); await page.mouse.down(); await page.mouse.move(500, 400, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(900);
  const s1 = await snap();
  await page.screenshot({ path: path.join(out, a.id, 'shot-play.png') });
  const changed = s0.html !== s1.html || s0.canvases !== s1.canvases || s0.text !== s1.text || s0b.html !== s1.html || s0b.canvases !== s1.canvases;
  res.title = s1.title; res.checks = { rendered: s0.text.length > 30 || /[1-9]/.test(s0.canvases.replace(/:-?\d+/g, '')), responds: changed, pageErrors: errs.length, externalRequests: ext.length };
  if (!(s0.text.length > 30 || /[1-9]/.test(s0.canvases.replace(/:-?\d+/g, '')))) fail('blank on load');
  if (!changed) fail('no visible response to clicks, keys or drag');
  for (const e of errs.slice(0, 3)) fail('console/page error: ' + e.slice(0, 140));
  for (const e of ext.slice(0, 3)) fail('external request: ' + e.slice(0, 100));
  if (!s1.title || /^(untitled|document)$/i.test(s1.title)) fail('no document title');
  // mobile overflow
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(300);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  res.checks.mobileOverflowPx = over; if (over > 4) fail('horizontal overflow on 390px (' + over + 'px)');
  await page.close();
  res.pass = res.failures.length === 0;
  return res;
}

async function buildAndVerify(a) {
  const rec = { id: a.id, op: a.op.id, builder: a.builder, attempts: [] };
  let r = await runCli(a);
  rec.attempts.push({ build_s: r.s, ok: r.ok, why: r.why }); rec.built_at = secs();
  let v = await verify(a); rec.verified_at = secs();
  for (let n = 0; n < repairs && !v.pass; n++) {
    log(`${a.id}: failed (${v.failures.join('; ')}) -> repair ${n + 1}`);
    r = await runCli(a, `\n\nREPAIR: your previous index.html failed these automated checks in a real browser: ${v.failures.join('; ')}. Fix index.html in place (keep the same app), then stop.`);
    rec.attempts.push({ build_s: r.s, repair: true, ok: r.ok }); v = await verify(a); rec.verified_at = secs();
  }
  rec.verify = v; rec.pass = v.pass;
  log(`${a.id}: ${v.pass ? 'PASS' : 'FAIL'} "${v.title || ''}" built ${rec.built_at}s verified ${rec.verified_at}s${v.pass ? '' : ' :: ' + v.failures.join('; ')}`);
  return rec;
}

log(`building ${apps.length} in parallel with ${builders.join('+')} (${model})`);
const results = await Promise.all(apps.map(a => argv.includes('--verify-only') ? verify(a).then(v => ({ id: a.id, op: a.op.id, builder: a.builder, attempts: [], built_at: 0, verified_at: secs(), verify: v, pass: v.pass })) : buildAndVerify(a)));

// 4. PAGE: one place to open them from.
const passed = results.filter(r => r.pass).length;
const elapsed = secs();
const manifest = { schema: 'tenx/manifest-1', prompt, seed: seedId, builders, model, generated: new Date().toISOString(), elapsed_seconds: elapsed, built: apps.length, passing: passed,
  apps: results.map(r => ({ id: r.id, title: r.verify.title || null, transformation: r.op, builder: r.builder, pass: r.pass, failures: r.verify.failures, built_at_s: r.built_at, verified_at_s: r.verified_at, attempts: r.attempts.length, bytes: r.verify.bytes, path: `${r.id}/index.html` })) };
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cards = manifest.apps.map(a => `<a class="c ${a.pass ? '' : 'bad'}" href="${a.path}"><img loading=lazy src="${a.id}/shot-play.png" alt=""><b>${esc(a.title || a.id)}</b><i>${esc(a.transformation)}</i><span>${a.pass ? 'plays · ' + a.verified_at_s + 's' : 'failed: ' + esc(a.failures.join('; ').slice(0, 160))}</span></a>`).join('');
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>${esc(prompt)} · ten apps</title>
<style>body{margin:0;background:#111418;color:#e8e4da;font:16px Georgia,serif;padding:22px}h1{font-size:1.2rem;font-weight:400}h1 em{color:#f2c14e}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px}.c{display:block;border:1px solid #3b4350;border-radius:10px;overflow:hidden;color:inherit;text-decoration:none;background:#1a1f26}a.c:hover{border-color:#f2c14e}.c img{width:100%;aspect-ratio:9/7;object-fit:cover;display:block;background:#000}.c b,.c i,.c span{display:block;padding:2px 12px}.c b{padding-top:10px;color:#f2c14e}.c i{color:#92a4b8}.c span{padding-bottom:10px;font-size:.85rem}.bad{opacity:.6}</style>
<h1>One prompt: <em>${esc(prompt)}</em> — ${passed} of ${apps.length} apps verified in a real browser, ${elapsed}s end to end. <a style="color:#92a4b8" href="manifest.json">manifest</a></h1><div class=g>${cards}</div>`);
await browser.close(); server.close();
log(`DONE ${passed}/${apps.length} pass in ${elapsed}s -> ${path.join(out, 'index.html')}`);
