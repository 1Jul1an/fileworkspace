const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const screen = fs.readFileSync(path.join(root, "app/screens/ConvertScreen.tsx"), "utf8");
const helper = fs.readFileSync(path.join(root, "app/lib/merge-pdf.ts"), "utf8");
const shell = fs.readFileSync(path.join(root, "app/components/AppShell.tsx"), "utf8");

assert.match(screen, /import \{ PDFDocument \} from "pdf-lib"/);
assert.match(screen, /import \{ appendTextPdf \} from "\.\.\/lib\/merge-pdf"/);
assert.match(screen, /PDFDocument\.create\(\)/);
assert.match(screen, /new Blob\(\[pdfBuffer\], \{ type: "application\/pdf" \}\)/);
assert.match(screen, /function downloadBlob\(blob: Blob, fileName: string\)/);
assert.doesNotMatch(screen, /window\.print\s*\(/);
assert.doesNotMatch(screen, /window\.open\(\s*["']\s*["']\s*,\s*["']_blank/);
assert.match(helper, /export async function appendTextPdf/);
assert.ok(shell.includes(`data-workspace-version="${require("../package.json").version}"`));
console.log("PASS direct PDF export: pdf-lib Blob, direct download, no print-dialog code, version marker");
