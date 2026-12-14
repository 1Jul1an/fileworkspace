// Exercise the actual screen's handlers and state transitions with a small hook harness.
// This complements engine tests; it is not a React DOM or Next.js integration test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(relative, resolve) {
  const file = path.join(root, relative);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {fileName:file, compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX, esModuleInterop:true}}).outputText;
  const m = {exports:{}};
  new Function('require','exports','module', code)(resolve,m.exports,m);
  return m.exports;
}
const engine = load('app/lib/text-studio.ts', n => n==='./text-unicode-names.json' ? require(path.join(root,'app/lib/text-unicode-names.json')) : require(n));
const state=[]; let cursor=0;
const hooks={useState(initial){const i=cursor++; if(!(i in state))state[i]=initial; return [state[i], next=>{state[i]=typeof next==='function'?next(state[i]):next;}];},useMemo:fn=>fn(),useRef:()=>({current:null})};
const jsx=(type,props)=>({type,props});
const screen=load('app/screens/TextCleanerScreen.tsx', n=>n==='react'?hooks:n==='react/jsx-runtime'?{jsx,jsxs:jsx,Fragment:'fragment'}:n.endsWith('text-studio')?engine:{download(){},zipOutputs(){}}).default;
function render(){cursor=0;return screen();}
function all(node,pred){if(!node||typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(n=>all(n,pred));return [...(pred(node)?[node]:[]),...all(node.props?.children,pred)];}
function text(node){if(node==null||typeof node==='boolean')return '';if(Array.isArray(node))return node.map(text).join('');return typeof node==='object'?text(node.props?.children):String(node);}
let tree=render();const find=(pred)=>{const a=all(tree,pred);assert.ok(a.length,'Expected control not found');return a[0];};
const id=s=>find(n=>n.props?.id===s);const button=s=>find(n=>n.type==='button'&&text(n.props.children)===s);
const tab=s=>{find(n=>n.type==='button'&&n.props.className?.startsWith('ts-tab')&&text(n.props.children).startsWith(s)).props.onClick();tree=render();};
const change=(node,value)=>{node.props.onChange({target:{value}});tree=render();};
change(id('ts-input'),'a b\u200b\u00a0c');assert.equal(id('ts-output').props.value,'a b\u200b\u00a0c');
button('Spaces → underscores').props.onClick();tree=render();assert.equal(id('ts-output').props.value,'a_b\u200b\u00a0c');
for(const name of ['Character rules','Text operations','Find & replace','Encoding','Batch files','Unicode inspector']){tab(name);assert.equal(id('ts-input').props.value,'a b\u200b\u00a0c');assert.equal(id('ts-output').props.value,'a_b\u200b\u00a0c');}
button('Clean copy').props.onClick();tree=render();assert.equal(id('ts-output').props.value,'a b c');
change(find(n=>n.type==='select'&&n.props['aria-label']==='Action for U+200B'),'keep');assert.equal(id('ts-output').props.value,'a b\u200b c');assert.equal(id('ts-preset').props.value,'Custom');
button('Reset rules').props.onClick();tree=render();assert.equal(id('ts-output').props.value,id('ts-input').props.value);
tab('Find & replace');const inputs=all(tree,n=>n.type==='input'&&n.props.type===undefined);assert.equal(inputs.length,2);change(inputs[0],'a');change(all(tree,n=>n.type==='input'&&n.props.type===undefined)[1],'z');button('Apply rule').props.onClick();tree=render();assert.equal(id('ts-output').props.value,'z b\u200b\u00a0c');
console.log('PASS Text Studio UI handler harness: all six views preserve input/rules, quick presets, reset, code-point override and find/replace');
// Highlighting is a view-only feature, never a transformation.
button('Reset rules').props.onClick();tree=render();
change(id('ts-input'),'a\u200bb\u00a0c');
const toggle=id('ts-highlight-toggle');toggle.props.onChange({target:{checked:true}});tree=render();
const marks=()=>all(tree,n=>n.type==='mark');
const separate=()=>all(tree,n=>n.props?.className==='ts-highlight-view');
const inline=()=>all(tree,n=>n.props?.className?.split(' ').includes('ts-highlight-inline'));
assert.equal(id('ts-highlight-layout').props.value,'inline');
assert.equal(id('ts-highlight-target').props.value,'both');
assert.equal(marks().length,4);assert.equal(inline().length,2);assert.equal(separate().length,0);
assert.equal(id('ts-input').props.hidden,true);assert.equal(id('ts-output').props.hidden,true);
assert.equal(id('ts-output').props.value,'a\u200bb\u00a0c');
button('Clear all').props.onClick();tree=render();assert.equal(marks().length,0);
find(n=>n.type==='input'&&n.props['aria-label']==='Highlight Unusual whitespace').props.onChange({target:{checked:true}});tree=render();assert.equal(marks().length,2);assert.equal(marks()[0].props['data-category'],'spaces');
button('Select all').props.onClick();tree=render();assert.equal(marks().length,4);
change(id('ts-highlight-target'),'input');assert.equal(marks().length,2);assert.equal(id('ts-output').props.hidden,false);
change(id('ts-highlight-target'),'both');assert.equal(marks().length,4);
button('Edit text').props.onClick();tree=render();assert.equal(id('ts-input').props.hidden,false);assert.equal(inline().length,1);assert.equal(marks().length,2);
change(id('ts-input'),'a\u200bb\u00a0cx');assert.equal(id('ts-input').props.hidden,false);assert.equal(id('ts-output').props.value,'a\u200bb\u00a0cx');
button('Show highlights').props.onClick();tree=render();assert.equal(id('ts-input').props.hidden,true);assert.equal(marks().length,4);
change(id('ts-highlight-layout'),'separate');assert.equal(separate().length,1);assert.equal(inline().length,0);assert.equal(marks().length,4);assert.equal(id('ts-input').props.hidden,false);assert.equal(id('ts-output').props.hidden,false);
button('Clean copy').props.onClick();tree=render();assert.equal(marks().length,2);assert.equal(id('ts-output').props.value,'ab cx');
change(id('ts-highlight-layout'),'inline');assert.equal(inline().length,2);assert.equal(separate().length,0);assert.equal(marks().length,2);
tab('Character rules');assert.equal(marks().length,2);
id('ts-highlight-toggle').props.onChange({target:{checked:false}});tree=render();assert.equal(marks().length,0);assert.equal(id('ts-output').props.value,'ab cx');assert.equal(id('ts-input').props.hidden,false);assert.equal(id('ts-output').props.hidden,false);
change(id('ts-input'),'');id('ts-highlight-toggle').props.onChange({target:{checked:true}});tree=render();assert.equal(id('ts-input').props.hidden,false);change(id('ts-input'),'new\u200b');assert.equal(id('ts-input').props.hidden,false);button('Show highlights').props.onClick();tree=render();assert.equal(id('ts-input').props.hidden,true);
console.log('PASS Text Studio highlights: inline by default, both panes, edit input, separate preview, filters, empty input, preset/tab persistence and raw output integrity');
