const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const pkg=(name)=>path.join(root,'node_modules',name);
const dest=path.join(root,'public','ocr');
fs.mkdirSync(path.join(dest,'core'),{recursive:true});
fs.copyFileSync(path.join(pkg('tesseract.js'),'dist','worker.min.js'),path.join(dest,'worker.min.js'));
for(const f of fs.readdirSync(pkg('tesseract.js-core'))){if(/\.wasm(?:\.js)?$/.test(f))fs.copyFileSync(path.join(pkg('tesseract.js-core'),f),path.join(dest,'core',f));}
fs.copyFileSync(path.join(pkg('pdfjs-dist'),'build','pdf.worker.min.mjs'),path.join(root,'public','pdf.worker.min.mjs'));
