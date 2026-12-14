const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root,f),'utf8');
const shell = read('app/components/AppShell.tsx');
const overview = read('app/screens/OverviewScreen.tsx');
const icons = read('app/components/WorkspaceIcon.tsx');
const expected = [...shell.matchAll(/\{ href: "([^"]+)", label:/g)].map(m=>m[1]);
assert.equal(expected.length,15);
assert.equal(new Set(expected).size,15);
for (const route of expected) {
  const name = route === '/' ? 'overview' : route.slice(1);
  assert.ok(icons.includes(`"${route}": "${name}"`));
  if(route !== '/') assert.ok(overview.includes(`href: "${route}"`));
  for(const theme of ['light','dark']) {
    const bytes=fs.readFileSync(path.join(root,'public','branding',`${name}-${theme}.png`));
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16),256);
    assert.equal(bytes.readUInt32BE(20),256);
    assert.equal(bytes[25],6); // RGBA
  }
}
assert.match(shell, /<WorkspaceIcon href=\{item.href\}/);
assert.match(overview, /<WorkspaceIcon href=\{tool.href\}/);
for(const f of ['favicon-light.png','favicon-dark.png','apple-touch-light.png']) {
  assert.ok(fs.existsSync(path.join(root,'public','branding',f)));
  assert.ok(read('app/layout.tsx').includes(f));
}
console.log('PASS branding: 15 route icons with both alpha variants, overview/sidebar wiring and favicon paths');

const header = overview.slice(overview.indexOf('<header'), overview.indexOf('</header>'));
assert.ok(header.includes('href="https://github.com/1Jul1an/pdfeditor"'));
assert.ok(header.includes('href="https://github.com/1Jul1an"'));
assert.ok(header.indexOf('landing-github-links') < header.indexOf('landing-local-badge'));
assert.equal((header.match(/rel="noopener noreferrer"/g) || []).length, 2);
console.log('PASS overview: repository and profile links above local processing');
