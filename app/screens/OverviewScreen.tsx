import WorkspaceIcon from "../components/WorkspaceIcon";

const tools = [
  { href: "/merge", number: "01", name: "File Merger", description: "Combine PDF, Markdown and text files or ZIP archives into a single PDF, MD or TXT file.", formats: "PDF · MD · TXT · ZIP", action: "Open merger" },
  { href: "/edit", number: "02", name: "PDF Editor", description: "Reorder, rotate, remove and export pages without sending files anywhere.", formats: "PDF", action: "Open editor" },
  { href: "/convert", number: "03", name: "Universal File Converter", description: "Convert PDFs, ebooks, Office documents, text and structured data into PDF, Markdown, HTML, TXT and more.", formats: "PDF · EPUB · DOCX · XLSX · MD · CSV", action: "Convert files", featured: true },
  { href: "/text-cleaner", number: "04", name: "Text Studio", description: "Inspect Unicode, reveal hidden characters and normalize text with batch export.", formats: "TEXT → TEXT", action: "Clean text" },
  { href: "/metadata-cleaner", number: "05", name: "Metadata Cleaner", description: "Remove common embedded properties from PDFs, Office files and images before sharing.", formats: "PDF · OFFICE · IMAGE", action: "Clean metadata" },
  { href: "/renamer", number: "06", name: "Batch File Renamer", description: "Rename files with flexible rules and live previews.", formats: "ANY FILE", action: "Open tool" },
  { href: "/compare", number: "07", name: "Document Compare", description: "Compare text across PDF, Markdown and TXT documents.", formats: "PDF · MD · TXT", action: "Open tool" },
  { href: "/data", number: "08", name: "Data Converter", description: "Convert spreadsheets, delimited text and structured data.", formats: "XLSX · CSV · JSON · YAML", action: "Open tool" },
  { href: "/splitter", number: "09", name: "File Splitter", description: "Split documents by pages, headings, lines or size.", formats: "PDF · MD · TXT", action: "Open tool" },
  { href: "/rag", number: "10", name: "RAG Preprocessor", description: "Build heading-aware chunks with source metadata.", formats: "PDF · MD · TXT · JSONL", action: "Open tool" },
  { href: "/ocr", number: "11", name: "OCR Studio", description: "Recognize text in images and scanned documents.", formats: "PDF · IMAGE → TEXT", action: "Open tool" },
  { href: "/images", number: "12", name: "Image Studio", description: "Resize, compress, convert and extract images.", formats: "PNG · JPEG · WEBP · PDF", action: "Open tool" },
  { href: "/inspector", number: "13", name: "File Inspector", description: "Inspect metadata, file signatures and hashes.", formats: "ANY FILE", action: "Open tool" },
  { href: "/gif", number: "14", name: "GIF Studio", description: "Optimize, crop, resize, create and edit animated GIFs frame by frame.", formats: "GIF · PNG · JPEG · WEBP", action: "Edit GIFs" },
  { href: "/tokens", number: "15", name: "Token Counter", description: "Count and compare tokens across text, documents and ZIP collections.", formats: "PDF · MD · TXT · DOCX · EPUB · ZIP", action: "Count tokens" }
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
          <div className="landing-header-meta">
            <nav className="landing-github-links" aria-label="GitHub project links">
              <a href="https://github.com/1Jul1an/pdfeditor" target="_blank" rel="noopener noreferrer" aria-label="FileWorkspace source code on GitHub (opens in a new tab)">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .75a11.25 11.25 0 0 0-3.56 21.92c.56.1.77-.24.77-.54v-2.1c-3.13.68-3.79-1.33-3.79-1.33-.51-1.3-1.25-1.64-1.25-1.64-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 1.72 2.63 1.22 3.27.93.1-.73.39-1.22.71-1.5-2.5-.28-5.13-1.25-5.13-5.56 0-1.23.44-2.23 1.16-3.02-.12-.28-.5-1.43.11-2.98 0 0 .95-.3 3.1 1.15a10.7 10.7 0 0 1 5.64 0c2.15-1.45 3.1-1.15 3.1-1.15.61 1.55.23 2.7.11 2.98.72.79 1.16 1.79 1.16 3.02 0 4.32-2.64 5.27-5.15 5.55.4.35.76 1.03.76 2.08v3.1c0 .3.2.65.78.54A11.25 11.25 0 0 0 12 .75Z"/></svg>
                <span>Repository</span><span className="landing-external-arrow" aria-hidden="true">↗</span>
              </a>
              <a href="https://github.com/1Jul1an" target="_blank" rel="noopener noreferrer" aria-label="Julian's GitHub profile (opens in a new tab)">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/></svg>
                <span>1Jul1an</span><span className="landing-external-arrow" aria-hidden="true">↗</span>
              </a>
            </nav>
            <div className="landing-local-badge"><span className="local-indicator"/><span><strong>Local processing</strong><small>Your files stay on this device</small></span></div>
          </div>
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
            <span>15 WORKFLOWS</span>
          </div>
          <div className="landing-tool-grid">
            {tools.map((tool) => (
              <a href={tool.href} className={`landing-tool-card ${tool.featured ? "featured" : ""}`} key={tool.href}>
                <div className="tool-card-top"><span className="tool-card-icon"><WorkspaceIcon href={tool.href}/></span><span className="tool-card-number">{tool.number}</span></div>
                <div className="tool-card-copy"><h3>{tool.name}</h3><p>{tool.description}</p></div>
                <div className="tool-card-bottom"><span>{tool.formats}</span><strong>{tool.action} <b aria-hidden="true">↗</b></strong></div>
              </a>
            ))}
          </div>
        </section>

        <footer className="landing-footer">
          <div className="landing-format-list"><span>SUPPORTED</span><b>PDF</b><b>EPUB</b><b>MOBI</b><b>DOCX</b><b>XLSX</b><b>CSV</b><b>ODT</b><b>MD</b><b>TXT</b><b>HTML</b><b>GIF</b></div>
          <div className="landing-footer-links"><span>Built for local-first document work</span><a href="https://github.com/1Jul1an/pdfeditor" target="_blank" rel="noreferrer">Source code ↗</a></div>
        </footer>
      </div>
    </main>
  );
}
