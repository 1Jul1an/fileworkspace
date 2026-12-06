"use client";

import { useMemo, useState } from "react";

export default function TextCleanerPage() {
  const [source, setSource] = useState("");
  const [copied, setCopied] = useState(false);
  const output = useMemo(() => source.replace(/ /g, "_"), [source]);
  const replacedCount = useMemo(() => (source.match(/ /g) || []).length, [source]);

  async function copyOutput() {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const fallback = document.createElement("textarea");
      fallback.value = output;
      fallback.style.position = "fixed";
      fallback.style.opacity = "0";
      document.body.appendChild(fallback);
      fallback.select();
      const successful = document.execCommand("copy");
      fallback.remove();
      setCopied(successful);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <main data-route="text-cleaner" className="app-shell">
      <section className="page-workspace text-cleaner-workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">FILEWORKSPACE / TEXT UTILITIES</p>
            <h1>Text Cleaner</h1>
            <p>Replace every regular space with an underscore. The result updates as you type.</p>
          </div>
          <a className="back-link" href="/">All tools</a>
        </header>

        <div className="text-cleaner-layout">
          <section className="panel text-cleaner-panel">
            <div className="panel-heading compact-heading">
              <div><h2>Input</h2><p>Paste or type your text here.</p></div>
              <button type="button" className="ghost-button" onClick={() => { setSource(""); setCopied(false); }} disabled={!source}>Clear</button>
            </div>
            <textarea
              className="text-cleaner-area"
              value={source}
              onChange={(event) => { setSource(event.target.value); setCopied(false); }}
              placeholder={'Paste text here…\n\nEvery regular space will become an underscore.'}
              spellCheck={false}
            />
            <div className="text-cleaner-foot"><span>{source.length.toLocaleString()} characters</span><span>{replacedCount.toLocaleString()} spaces to replace</span></div>
          </section>

          <section className="panel text-cleaner-panel text-cleaner-output-panel">
            <div className="panel-heading compact-heading">
              <div><h2>Output</h2><p>Ready to copy.</p></div>
              <span className="status-chip">Live preview</span>
            </div>
            <textarea className="text-cleaner-area output" value={output} readOnly placeholder="Your cleaned text will appear here…" spellCheck={false}/>
            <div className="text-cleaner-foot">
              <span>{output.length.toLocaleString()} characters</span>
              <button type="button" className="primary-button text-copy-button" onClick={copyOutput} disabled={!output}>{copied ? "Copied ✓" : "Copy output"}</button>
            </div>
          </section>
        </div>
        <p className="tool-footnote">Only ordinary space characters are replaced. Line breaks and tabs remain unchanged. Multiple consecutive spaces become the same number of underscores.</p>
      </section>
    </main>
  );
}
