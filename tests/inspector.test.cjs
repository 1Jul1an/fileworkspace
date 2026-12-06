const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const {createHash} = require('node:crypto');
const source = fs.readFileSync(path.join(__dirname, '../app/lib/inspector.ts'), 'utf8');
const {outputText} = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true}});
let metadata;
let destroyed = 0;
const create = algorithm => async () => {const hash = createHash(algorithm); return {update: bytes => hash.update(bytes), digest: () => hash.digest('hex')};};
const dependencies = {
  'jszip': {},
  './workbench': {extension: name => name.split('.').pop(), openPdf: async () => ({numPages: 2, getMetadata: async () => ({info: {Title: 'Example'}, metadata}), destroy: async () => {destroyed++;}})},
  'hash-wasm': {createMD5: create('md5'), createSHA256: create('sha256'), createSHA512: create('sha512')}
};
const m = {exports:{}};
vm.runInNewContext(outputText, {module:m,exports:m.exports,require: name => {assert.ok(name in dependencies, name);return dependencies[name];}, TextDecoder, Uint8Array, Date});
(async () => {
  const file = new File(['%PDF-1.7\n'], 'example.pdf', {type:'application/pdf'});
  metadata = {getRaw: () => '<xmp>example</xmp>'};
  const withXmp = await m.exports.inspectFile(file);
  assert.equal(withXmp.detected, 'PDF');
  assert.equal(withXmp.metadata.pages, 2);
  assert.equal(withXmp.metadata.info.Title, 'Example');
  assert.equal(withXmp.metadata.xmp, '<xmp>example</xmp>');
  assert.equal(withXmp.warnings.length, 0);
  metadata = null;
  const withoutXmp = await m.exports.inspectFile(file);
  assert.equal(withoutXmp.metadata.xmp, null);
  assert.equal(withoutXmp.warnings.length, 0);
  assert.equal(destroyed, 2);
  console.log('PASS PDF Inspector: current API, missing XMP, cleanup (mocked PDF.js)');
})().catch(error => {console.error(error);process.exitCode = 1;});
