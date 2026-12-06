
type ToolIconName = "merge" | "edit" | "markdown" | "convert" | "text" | "metadata";

function ToolIcon({ name }: { name: ToolIconName }) {
  const common = { width: 23, height: 23, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.65, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "merge") return <svg {...common}><path d="M7 3.5h7l4 4v13H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M14 3.5v4h4M9 12h7M9 16h7"/><path d="M3 8v11a2 2 0 0 0 2 2"/></svg>;
  if (name === "edit") return <svg {...common}><path d="M13.5 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h5"/><path d="M13 3.5v5h5M13 3.5l5 5"/><path d="m14.5 17.5 5.2-5.2 1.8 1.8-5.2 5.2-2.5.7.7-2.5Z"/></svg>;
  if (name === "markdown") return <svg {...common}><path d="M4 5.5h16v13H4z"/><path d="m7 14 2.2-3 2.2 3M9.2 11v5M14 16v-5l2 2 2-2v5"/></svg>;
  if (name === "text") return <svg {...common}><path d="M4 6h16M12 6v14M8 20h8"/><path d="M7 6l1-2h8l1 2"/></svg>;
  if (name === "metadata") return <svg {...common}><path d="M12 3 19 6v5.3c0 4.5-2.8 7.7-7 9.7-4.2-2-7-5.2-7-9.7V6l7-3Z"/><path d="m9 12 2 2 4-4"/></svg>;
  return <svg {...common}><path d="M6 3.5h8l4 4v13H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z"/><path d="M14 3.5v4h4M8 12h8M8 16h3M15 15l2 2 3-4"/></svg>;
}

const tools = [
  { href: "/merge", number: "01", name: "File Merger", description: "Combine PDF, Markdown and text files or ZIP archives into a single PDF, MD or TXT file.", formats: "PDF · MD · TXT · ZIP", icon: "merge" as const, action: "Open merger" },
  { href: "/edit", number: "02", name: "PDF Editor", description: "Reorder, rotate, remove and export pages without sending files anywhere.", formats: "PDF", icon: "edit" as const, action: "Open editor" },
  { href: "/markdown", number: "03", name: "PDF to Markdown", description: "Extract text, reconstruct headings and paragraphs, and keep page references for RAG.", formats: "PDF → MD", icon: "markdown" as const, action: "Convert PDF" },
  { href: "/convert", number: "04", name: "File Converter", description: "Convert ebooks to PDF or Markdown, and Word or OpenDocument files to Markdown.", formats: "EPUB · MOBI · DOCX · ODT", icon: "convert" as const, action: "Convert files", featured: true },
  { href: "/text-cleaner", number: "05", name: "Text Cleaner", description: "Replace spaces with underscores in pasted text and copy the result instantly.", formats: "TEXT → TEXT", icon: "text" as const, action: "Clean text" },
  { href: "/metadata-cleaner", number: "06", name: "Metadata Cleaner", description: "Remove common embedded properties from PDFs, Office files and images before sharing.", formats: "PDF · OFFICE · IMAGE", icon: "metadata" as const, action: "Clean metadata" },
  { href: "/renamer", number: "07", name: "Batch File Renamer", description: "Rename files with flexible rules and live previews.", formats: "ANY FILE", icon: "text" as const, action: "Open tool" },
  { href: "/compare", number: "08", name: "Document Compare", description: "Compare text across PDF, Markdown and TXT documents.", formats: "PDF · MD · TXT", icon: "markdown" as const, action: "Open tool" },
  { href: "/data", number: "09", name: "Data Converter", description: "Convert spreadsheets, delimited text and structured data.", formats: "XLSX · CSV · JSON · YAML", icon: "convert" as const, action: "Open tool" },
  { href: "/splitter", number: "10", name: "File Splitter", description: "Split documents by pages, headings, lines or size.", formats: "PDF · MD · TXT", icon: "merge" as const, action: "Open tool" },
  { href: "/rag", number: "11", name: "RAG Preprocessor", description: "Build heading-aware chunks with source metadata.", formats: "PDF · MD · TXT · JSONL", icon: "markdown" as const, action: "Open tool" },
  { href: "/ocr", number: "12", name: "OCR Studio", description: "Recognize text in images and scanned documents.", formats: "PDF · IMAGE → TEXT", icon: "convert" as const, action: "Open tool" },
  { href: "/images", number: "13", name: "Image Studio", description: "Resize, compress, convert and extract images.", formats: "PNG · JPEG · WEBP · PDF", icon: "edit" as const, action: "Open tool" },
  { href: "/inspector", number: "14", name: "File Inspector", description: "Inspect metadata, file signatures and hashes.", formats: "ANY FILE", icon: "metadata" as const, action: "Open tool" }
];

export default function OverviewPage() {
  return (
    <main className="app-shell landing-shell" data-route="overview">
      <div className="landing-page">
        <header className="landing-masthead">
          <div className="landing-heading-copy">
            <p className="eyebrow">ONE WORKSPACE · MANY FORMATS</p>
            <h1>FileWorkspace<span>.</span></h1>
            <p>Everything you need to work with documents. Convert, organize and prepare files without leaving your browser.</p>
          </div>
          <div className="landing-local-badge"><span className="local-indicator"/><span><strong>Local processing</strong><small>Your files stay on this device</small></span></div>
        </header>

        <section className="landing-hero-glass" aria-label="FileWorkspace introduction">
          <div className="landing-hero-copy">
            <span className="hero-overline">DOCUMENT WORKSPACE / 2026</span>
            <h2>Less file handling.<br/><em>More getting things done.</em></h2>
            <p>A focused toolkit for PDFs, ebooks and office documents. No accounts, no uploads, no clutter.</p>
            <a href="/convert" className="hero-primary-link">Explore file conversion <span aria-hidden="true">↗</span></a>
          </div>
          <div className="landing-hero-art" aria-hidden="true">
            <div className="hero-orbit orbit-one"/><div className="hero-orbit orbit-two"/>
            <div className="hero-file hero-file-back"><span>EPUB</span><i/></div>
            <div className="hero-file hero-file-middle"><span>DOCX</span><i/><i/><i/></div>
            <div className="hero-file hero-file-front"><span>PDF</span><i/><i/><i/><i/></div>
            <div className="hero-format-float float-md">MD <small>Markdown</small></div>
            <div className="hero-format-float float-pdf">PDF <small>Export</small></div>
          </div>
          <div className="hero-glass-grain"/>
        </section>

        <section className="landing-tools-section">
          <div className="landing-section-heading">
            <div><p className="eyebrow">YOUR WORKSPACE</p><h2>Choose a tool</h2></div>
            <span>14 WORKFLOWS</span>
          </div>
          <div className="landing-tool-grid">
            {tools.map((tool) => (
              <a href={tool.href} className={`landing-tool-card ${tool.featured ? "featured" : ""}`} key={tool.href}>
                <div className="tool-card-top"><span className="tool-card-icon"><ToolIcon name={tool.icon}/></span><span className="tool-card-number">{tool.number}</span></div>
                <div className="tool-card-copy"><h3>{tool.name}</h3><p>{tool.description}</p></div>
                <div className="tool-card-bottom"><span>{tool.formats}</span><strong>{tool.action} <b aria-hidden="true">↗</b></strong></div>
              </a>
            ))}
          </div>
        </section>

        <footer className="landing-footer">
          <div className="landing-format-list"><span>SUPPORTED</span><b>PDF</b><b>EPUB</b><b>MOBI</b><b>DOCX</b><b>XLSX</b><b>PNG</b><b>ODT</b><b>MD</b></div>
          <div className="landing-footer-links"><span>Built for local-first document work</span><a href="https://github.com/1Jul1an/pdfeditor" target="_blank" rel="noreferrer">Source code ↗</a></div>
        </footer>
      </div>
    </main>
  );
}
