const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
function load(relative, requireStub = require) {
  const file = path.join(root, relative);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  const mod = {exports:{}};
  vm.runInNewContext(code, {exports:mod.exports,module:mod,require:requireStub});
  return mod.exports;
}
const routeLib = load('app/lib/routes.ts');
let pathname = '/';
const stubScreen = function OverviewScreen() {};
const jsx = (type, props, key) => ({type,props,key});
const router = load('app/components/WorkspaceRouter.tsx', name => {
  if (name === 'react/jsx-runtime') return {jsx,jsxs:jsx};
  if (name === 'next/navigation') return {usePathname:()=>pathname};
  if (name === '../lib/routes') return routeLib;
  if (name === '../screens/OverviewScreen') return {__esModule:true,default:stubScreen};
  if (name === 'next/dynamic') return loader => ({loader});
  throw Error('Unexpected import '+name);
}).default;
const expected = {'/':'OverviewScreen','/merge':'MergeScreen','/edit':'EditScreen','/markdown':'ConvertScreen','/convert':'ConvertScreen','/text-cleaner':'TextCleanerScreen','/metadata-cleaner':'MetadataCleanerScreen','/renamer':'RenamerScreen','/compare':'CompareScreen','/data':'DataScreen','/splitter':'SplitterScreen','/rag':'RagScreen','/ocr':'OcrScreen','/images':'ImageScreen','/inspector':'InspectorScreen','/gif':'GifScreen','/tokens':'TokenScreen'};
for (const [route,screen] of Object.entries(expected)) {
  const entry = path.join(root,'app',route.slice(1),'page.tsx');
  assert.equal(fs.readFileSync(entry,'utf8').trim(),'export { default } from "@/app/components/WorkspaceRouter";');
  const screenSource=fs.readFileSync(path.join(root,'app/screens',screen+'.tsx'),'utf8');
  const marker=route==='/'?'overview':route==='/markdown'?'convert':route.slice(1);
  assert.ok(screenSource.includes(`data-route="${marker}"`)||screenSource.includes(`<Workbench route="${marker}"`));
  for (const value of [route, route === '/' ? '/' : route+'/']) {
    pathname=value;
    assert.equal(routeLib.workspaceRoute(pathname),route);
    const result=router();
    assert.equal(result.key,route);
    if (route === '/') assert.equal(result.type,stubScreen);
    else assert.ok(result.type.loader.toString().includes(`../screens/${screen}`),route+' selects '+screen);
  }
  console.log('PASS',route,screen);
}
pathname='/does-not-exist';
assert.equal(routeLib.workspaceRoute(pathname),null);
assert.equal(router().props['data-route'],'not-found');
pathname='/';
assert.equal(router().type,stubScreen);
console.log('PASS unknown path and return to overview');
