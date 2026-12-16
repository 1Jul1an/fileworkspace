const assert = require('node:assert/strict');
const base = process.env.BASE_URL || 'http://localhost:3000';
const routes = [['/', 'overview', '/'], ...['merge','edit','convert','text-cleaner','metadata-cleaner','renamer','compare','data','splitter','rag','ocr','images','inspector','gif','tokens'].map(x => ['/'+x,x,'/'+x]), ['/markdown','convert','/convert'], ['/', 'overview', '/']];
(async () => {
  for (const [path, name, activeHref] of routes) {
    const response = await fetch(new URL(path, base), { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(60000) });
    assert.equal(response.status, 200, path + ' HTTP status');
    const html = (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const markers = [...html.matchAll(/<main\b[^>]*\bdata-route="([^"]+)"/g)].map(x => x[1]);
    assert.deepEqual(markers, [name], path + ' rendered main');
    const active = [...html.matchAll(/<a\b[^>]*\baria-current="page"[^>]*>/g)].map(x => x[0]);
    assert.equal(active.length, 1, path + ' active navigation count');
    assert.ok(active[0].includes(`href="${activeHref}"`), path + ' active navigation destination');
    console.log('PASS', path, name);
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
