// Screen-level regression harness (no real React DOM or WASM encoding).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(relative, resolve) {
  const file=path.join(root,relative);
  const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});
  assert.equal(out.diagnostics.length,0);
  const m={exports:{}};
  new Function('require','exports','module',out.outputText)(resolve,m.exports,m);
  return m.exports;
}
const engine=load('app/lib/gif-studio.ts',require);
const fixture=require('./gif-fixture.json');
const bytes=Uint8Array.from(Buffer.from(fixture.base64,'base64'));
const info=engine.inspectGif(bytes);
const source=new File([bytes],'sample.gif',{type:'image/gif'});
const jsx=(type,props)=>({type,props});
const state=[],refs=[],effects=[];let cursor=0,pending=Promise.resolve(),scheduled=[],renderDirty=false,settingsUsed;
const hooks={useState(initial){const i=cursor++;if(!(i in state))state[i]=initial;return [state[i],next=>{state[i]=typeof next==='function'?next(state[i]):next;renderDirty=true;}];},useRef(initial){const i=cursor++;return refs[i]??(refs[i]={current:initial});},useEffect(fn,deps){const i=cursor++;if(!effects[i]||deps.some((v,j)=>v!==effects[i].deps[j]))scheduled.push(()=>{effects[i]?.cleanup?.();effects[i]={deps,cleanup:fn()};});}};
const job={busy:false,error:'',progress:'',setProgress(s){this.progress=s;},run(fn){pending=fn();return pending;}};
const runtime={gifInfo:async()=>info,processGif:async(_source,_info,frames,settings)=>{settingsUsed={...settings,frames};return {file:source,info,compression:{...settings},targetMet:true,failedAttempts:0};},frameFiles:async()=>new Map(),gifFramePng:async()=>source,makeGif:async()=>source};
const wb={Workbench:({children})=>jsx('main',{children}),Panel:({title,children})=>jsx('section',{children:[title,children]}),Field:({label,children})=>jsx('label',{children:[label,children]}),Status:()=>null,useJob:()=>job};
const screen=load('app/screens/GifScreen.tsx',n=>n==='react'?hooks:n==='react/jsx-runtime'?{jsx,jsxs:jsx,Fragment:'fragment'}:n.endsWith('gif-studio')?engine:n.endsWith('gif-runtime')?runtime:n.endsWith('ToolWorkbench')?wb:n.endsWith('WorkspaceIcon')?{__esModule:true,default:()=>null}:n.endsWith('workbench')?{bytesLabel:n=>`${n} B`,stem:n=>n.replace(/\.gif$/,''),download(){},zipOutputs(){}}:require(n)).default;
function render(){let tree;for(let i=0;i<4;i++){cursor=0;scheduled=[];renderDirty=false;tree=screen();scheduled.forEach(f=>f());if(!renderDirty)break;}return tree;}
function all(node,pred){if(!node||typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(n=>all(n,pred));return [...(pred(node)?[node]:[]),...all(node.props?.children,pred)];}
function text(node){if(node==null||typeof node==='boolean')return '';if(Array.isArray(node))return node.map(text).join('');return typeof node==='object'?text(node.props?.children):String(node);}
let tree=render();const find=pred=>{const a=all(tree,pred);assert.ok(a.length,'Expected control not found');return a[0];};const button=name=>find(n=>n.type==='button'&&text(n.props.children)===name);
const tab=name=>{button(name).props.onClick();tree=render();assert.equal(button(name).props['aria-selected'],true);};
const preset=name=>{const p=find(n=>n.type==='button'&&n.props.className==='gif-preset'&&text(n.props.children).startsWith(name));p.props.onClick();tree=render();assert.equal(find(n=>n.type==='button'&&n.props.className==='gif-preset'&&text(n.props.children).startsWith(name)).props['aria-pressed'],true);};
(async()=>{
  assert.ok(text(tree).includes('Open an animated GIF'));
  button('Create GIF').props.onClick();tree=render();assert.ok(text(tree).includes('Create animation'));button('Edit / optimize').props.onClick();tree=render();
  find(n=>n.type==='input'&&n.props.type==='file').props.onChange({target:{files:[source],value:''}});await pending;tree=render();
  assert.equal(all(tree,n=>n.props?.className==='gif-preview-grid').length,1);
  const bar=find(n=>n.props?.className==='gif-command-bar');assert.ok(text(bar).includes('Apply & preview'));
  assert.ok(text(tree).includes('No result yet'));
  preset('Small');button('512 KiB').props.onClick();tree=render();assert.equal(button('512 KiB').props['aria-pressed'],true);
  for(const name of ['Crop & resize','Frames','Playback','Export','Optimize']){tab(name);assert.ok(text(tree).includes('Apply & preview'));if(name==='Frames')assert.ok(find(n=>n.props?.className?.includes('gif-workspace--frames')));}
  assert.equal(button('512 KiB').props['aria-pressed'],true);
  button('Apply & preview').props.onClick();await pending;tree=render();assert.equal(settingsUsed.lossy,80);assert.equal(settingsUsed.colors,64);assert.equal(settingsUsed.targetKB,512);assert.ok(button('Download GIF'));
  button('Reset settings').props.onClick();tree=render();assert.equal(find(n=>n.type==='button'&&n.props.className==='gif-preset'&&text(n.props.children).startsWith('Lossless')).props['aria-pressed'],true);
  assert.ok(text(tree).includes('Settings changed'));tab('Frames');button('Select all').props.onClick();tree=render();assert.ok(text(tree).includes(`${info.frames.length} selected`));button('Clear selection').props.onClick();tree=render();assert.ok(text(tree).includes('0 selected'));
  button('Close').props.onClick();tree=render();assert.ok(text(tree).includes('Open an animated GIF'));
  console.log('PASS GIF Studio UI harness: load/maker, shared command bar, presets, target, tabs, preview, reset, frame selection and close');
})().catch(e=>{console.error(e);process.exitCode=1;});
