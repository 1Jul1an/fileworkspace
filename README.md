# FileWorkspace

**Version 2.3.1**

A local-first document workspace built with Next.js. File processing runs in the browser; documents are not uploaded to a backend.

## v2.3.1 build fix

The File Inspector reads PDF XMP via `Metadata.getRaw()` (raw XML) instead of the removed `getAll()` method in PDF.js 5.6.205. Missing XMP is reported as `null`. No dependency changes. Run `npm run test:inspector` for a mocked API regression test; run `npm run build` with dependencies installed for the production type check.

## Tools

- **File Merger** (`/merge`): combine PDF, Markdown (`.md`, `.markdown`) and plain text (`.txt`) files, including supported entries inside ZIP archives. Select PDF, Markdown or TXT as the single output format. Reorder, sort by name/date, remove files and add more without losing the queue.
- **PDF Editor** (`/edit`): reorder, rotate, remove and export PDF pages.
- **PDF to Markdown** (`/markdown`): extract PDF text and reconstruct headings, paragraphs and page references for RAG workflows.
- **File Converter** (`/convert`): convert EPUB and supported MOBI/AZW ebooks to Markdown or a print-ready PDF view; convert DOCX and ODT documents to Markdown.
- **Text Cleaner** (`/text-cleaner`): paste text and replace every ordinary space character with an underscore. Line breaks and tabs are left untouched; repeated spaces become repeated underscores. Copy the output directly.
- **Metadata Cleaner** (`/metadata-cleaner`): remove common embedded metadata from supported PDF, Office, OpenDocument and image files. Process multiple files and download the results individually or as a ZIP.

- **Batch File Renamer** (`/renamer`): literal or regex replacements, spaces to underscores, prefixes, suffixes, numbering and live collision-checked previews. Downloads renamed copies as ZIP; does not change originals on disk.
- **Document Compare** (`/compare`): compare PDF, Markdown and TXT by paragraph, line or word, with added/removed highlighting and downloadable diff. Optional text normalization for cross-format comparison.
- **Data Converter** (`/data`): XLSX, CSV, TSV, JSON, JSONL, YAML and Markdown tables, with a table preview and multi-sheet export.
- **File Splitter** (`/splitter`): PDFs by page groups or size; Markdown by headings; text by lines, Unicode characters or UTF-8 byte limit. Download parts individually or as ZIP.
- **RAG Preprocessor** (`/rag`): heading-aware chunking, estimated token limits, overlap, source filenames and heading paths, JSONL/JSON/MD/TXT exports.
- **OCR Studio** (`/ocr`): locally recognize scanned PDFs, JPEG, PNG, WebP and other supported browser images with selectable languages and TXT/MD export.
- **Image Studio** (`/images`): convert, resize and compress raster images, create PDFs, or extract supported embedded PDF raster images.
- **File Inspector** (`/inspector`): file signature detection, size, metadata, MD5/SHA-256/SHA-512 checksums, duplicate grouping and JSON reports.

## New tools in v2.3

### Batch File Renamer
Rules run in order: replace ordinary spaces, literal or global regular expression replacement, prefix, optional padded number, suffix. The original extension is retained. The preview flags case-insensitive collisions and common invalid Windows filenames before export. Regular expressions use JavaScript syntax; complex expressions can be expensive. Browser file inputs do not grant permission to rename original files. The ZIP contains copies with the new names, not an in-place filesystem operation.

### Document Compare
Select an original and revised document. Paragraph, line and word comparison shows removed and added regions; a replacement appears as an adjacent removal and addition. The optional normalization removes common Markdown syntax and normalizes spaces. PDF extraction is heuristic and may produce differences caused by layout rather than content. Image-only pages are not compared; an extraction warning is included when some pages lack text. Use OCR first for scanned files. Comparisons are time-bounded and can require substantial memory.

### Data Converter
Supported input and output: XLSX, comma-separated CSV, tab-separated TSV, JSON, JSONL, YAML/YML and pipe-style Markdown tables. The first-row-as-header setting applies to record and Markdown exports. Object arrays use the union of keys; duplicate or blank headers get unique names. Nested values become JSON strings in tabular cells. XLSX sheets are read individually, and exporting to a non-XLSX format creates one file per worksheet (ZIP download available). XLSX export creates new value-only worksheets. Existing formulas, macros, styles, charts, merged cells and other workbook features are not preserved. CSV/TSV input values remain strings; no silent type inference. CSV output uses comma separators; Markdown supports simple pipe tables, not arbitrary Markdown documents or multiple independent table schemas. Treat untrusted CSV/TSV cells as data, not spreadsheet formulas. Legacy binary XLS is not supported.

### File Splitter
Choose a splitting mode appropriate to your selected files. PDFs are copied into new PDFs by consecutive page groups or actual serialized size, in KiB. If a single page exceeds the chosen maximum, the operation reports an error instead of creating an oversized part. Size mode can be slow for large PDFs. Markdown heading mode recognizes ATX and Setext headings outside fenced code and preserves the frontmatter as a separate leading part. Text can be split by lines, Unicode code points or UTF-8 byte size. Arbitrary line/size splits do not guarantee intact Markdown formatting. Text parts are UTF-8 exports; original file encoding is not preserved. PDF document-level forms, bookmarks and signatures may not survive copying.

### RAG Preprocessor
Chunk by Markdown heading hierarchy (including headings reconstructed from PDF) and use whitespace/paragraph boundaries for oversized sections when possible. The limit and overlap are **estimates** based on four Unicode code points per token, not a model-specific tokenizer. This is structural chunking, not embedding-based semantic chunking. Each JSON/JSONL record has `id`, `source`, `heading`, `index`, `estimatedTokens` and `text`. Markdown/TXT exports include source markers. PDF extraction retains source-page comments where available and reports pages without text; run OCR first for scans. No vector database or embedding API is needed or included.

### OCR Studio and PDF-to-Markdown OCR
Uses Tesseract.js 6 and local WebAssembly workers. Choose English, German, French, Spanish, Italian, Portuguese or Dutch (multiple languages supported). PDF pages are rendered locally to canvases with a bounded raster size before recognition. OCR Studio recognizes every PDF page; PDF to Markdown has an optional **OCR pages without text** setting that only recognizes pages lacking an extractable text layer. OCR text has no reliable semantic headings, and mixed image/text pages with an existing text layer are not automatically re-recognized. The first use of a language requires downloading trained data from Tesseract's model host; the browser caches the data when available. Worker and WASM assets are copied locally by the install/build scripts. No documents, images or recognized text are uploaded. Accuracy depends on image quality, layout and language. This is not a guaranteed offline installer or a forensic transcription service.

### Image Studio
PNG, JPEG and WebP export uses the browser's canvas encoders. Width and height are optional maxima; aspect ratio is preserved and images are not upscaled. JPEG uses a white background for transparency. Quality controls JPEG/WebP lossy encoding; PNG is lossless and quality is not adjustable. Images-to-PDF places one image per A4 page, using input order. PDF image extraction reads supported raster image operators and exports decoded pixels as PNG. It does not preserve original compressed image bytes, vector graphics, all masks or all image operators. Unsupported objects are reported when encountered. Animated image frames are not preserved. Browser memory and image dimensions impose limits.

### File Inspector
Hashes are calculated over file bytes using incremental hash-wasm functions. Matching SHA-256 values indicate byte-identical duplicate candidates. MD5 is included only for compatibility. File signatures identify common PDFs, ZIP/Office formats, images and archives; plain text detection is tentative. Metadata includes PDF properties, known Office/OpenDocument XML properties and supported image dimensions/EXIF properties. It is not a universal file parser and does not guarantee discovery of every embedded field. Reports may contain sensitive metadata; review before sharing.

## File Merger

Mix and match inputs in one queue. The original order of import is retained until you reorder or sort. Switching the output mode does not reset the queue. Export creates one downloadable file (not a print dialog).

| Input | PDF output | Markdown output | TXT output |
| --- | --- | --- | --- |
| PDF | Copies existing pages | Extracts text and reconstructs headings heuristically | Extracts plain text |
| Markdown | Text PDF with existing headings styled, basic Markdown rendering | Retains the Markdown source | Reduces common Markdown syntax to plain text |
| TXT | Plain text PDF, no inferred headings | Escapes Markdown syntax, no inferred headings | Plain text |
| ZIP | Imports supported files inside the archive | Same | Same |

- Each source starts on a new page in PDF mode; text outputs use blank-line separators and optional filename markers (HTML comments in MD, plain labels in TXT).
- TXT has no semantic heading or rich formatting information. A warning is displayed when PDF or Markdown output is selected. No headings are invented for TXT inputs.
- Native PDF pages are copied using pdf-lib. Document-level bookmarks, forms, signatures and metadata are not guaranteed to carry over. PDF-to-text conversion uses the existing PDF to Markdown extraction engine, with automatic hyphen joining disabled. Layout reconstruction is heuristic; images are not extracted, and pages without text are reported. Entirely image-only PDFs stop a text merge with an error; no OCR is included.
- Markdown-to-PDF/TXT handles basic headings, emphasis, links and fenced code. Advanced syntax is not fully rendered; linked images are not embedded (their labels/paths remain as text). Original Markdown is retained in MD output, including any frontmatter and relative links; linked assets are not bundled. TXT input is escaped in MD output to avoid accidental headings and formatting.
- Generated PDF text uses standard PDF fonts. Characters not supported by those fonts may be rendered as images using browser fonts, with a conversion warning; those lines are not searchable. Font availability depends on the device. PDF layout uses A4 pages for text sources.
- Text decoding supports UTF-8, BOM-marked UTF-16 and a warned Windows-1252 fallback. Unsupported or unreadable files are reported; failed merges produce no partial download. Files inside ZIPs are imported, not recursively unpacked. Large inputs are limited by browser memory.

## Supported file conversion formats

| Input | Markdown | PDF |
| --- | --- | --- |
| EPUB | Yes | Yes, via browser print dialog |
| MOBI / AZW / AZW3 (where PalmDOC records are readable) | Yes | Yes, via browser print dialog |
| Word DOCX | Yes | Not in this browser-only converter |
| OpenDocument ODT | Yes | Not in this browser-only converter |

Markdown exports preserve headings, paragraphs, lists, links and tables where present. Images are extracted into an `assets/` folder and included in a ZIP when needed. A single Markdown document without image assets downloads directly as `.md`.

### MOBI limitations

The built-in parser supports unencrypted PalmDOC records with no compression or PalmDOC compression. DRM-protected files, HUFF/CDIC compression and some newer KF8-specific layouts are not supported. Kindle image resources and advanced MOBI layout metadata are not fully reconstructed. Legacy `.doc` files are not currently supported; use `.docx`, `.odt`, `.epub` or a supported `.mobi`/`.azw`/`.azw3` file instead.

### PDF export from ebooks

For EPUB/MOBI to PDF, FileWorkspace opens a print-ready browser view. Choose **Save as PDF** in the browser's print dialog. This uses the browser's text layout engine, so text remains selectable and searchable. The output follows a clean document layout rather than reproducing every original ebook page pixel-for-pixel.

## Metadata Cleaner

The Metadata Cleaner operates locally and supports these embedded metadata groups:

| Format | Cleanup performed |
| --- | --- |
| PDF | Removes the document Info dictionary, catalog/page XMP and PieceInfo references, trailer document ID, and known embedded-file date/checksum fields. |
| DOCX / DOCM | Removes standard Office core, extended and custom document properties, package relationships and thumbnail parts. |
| XLSX / XLSM | Removes standard Office core, extended and custom workbook properties, package relationships and thumbnail parts. |
| PPTX / PPTM | Removes standard Office core, extended and custom presentation properties, package relationships and thumbnail parts. |
| ODT / ODS / ODP | Clears the OpenDocument metadata element fields, removes package thumbnails and stale signature files, and cleans supported embedded-image metadata. |
| JPEG | Removes EXIF/XMP, IPTC/Photoshop and comment/application metadata segments while preserving the compressed image stream and ICC profile. |
| PNG | Removes text, EXIF, timestamp and physical-pixel-dimension metadata chunks. Color-profile and image-content chunks are preserved. |
| WebP | Removes EXIF and XMP chunks and updates the extended-header flags. |
| SVG | Removes `<metadata>` elements and XML comments. |
| TXT / MD / CSV | Copied unchanged because these formats have no standard embedded document-property block handled by this tool. |

### Metadata Cleaner limitations

Metadata formats are not interchangeable. The cleaner removes known metadata structures for the formats listed above; it is not a universal forensic sanitizer and cannot promise removal of every custom or application-specific field.

- Legacy binary Office files (`.xls`, `.doc`, `.ppt`) are not supported. Use `.xlsx`, `.docx` or `.pptx` instead.
- Comments, tracked changes, document content, spreadsheet cells, slide content and other user-authored material are not removed as metadata.
- Metadata inside unsupported embedded objects, arbitrary attachments, external links, file-system attributes, NTFS alternate data streams, cloud revision history or server-side records is outside the browser's reach.
- Editing a digitally signed PDF or Office/OpenDocument package can invalidate its existing digital signatures. The cleaner removes OpenDocument signature files where present.
- Text, Markdown and CSV files are copied unchanged; file-system timestamps and ownership are not embedded document properties and are not changed.
- Always inspect the cleaned copy before sharing sensitive material.

## Interface

The overview restores the v2.1 glass-accented landing page, updated for all fourteen tools and the universal File Merger. Light and dark themes remain available. The same light/dark design and glass-accented overview remain in v2.3.

## Privacy and processing

All supported processing runs in the user's browser. Files are not uploaded to a FileWorkspace backend. The browser may need sufficient memory for large PDFs, Office packages or batches of images.

## Run locally

Requires Node.js 22 (recommended) and npm. No Python, Rust, Go, .NET or Docker is required.

```bash
npm install
npm run dev
```

Open the local address printed by Next.js. The default development command uses Webpack and regular Next.js development routing (static export remains enabled for production builds). Internal links perform normal browser document navigation to avoid relying on the client router cache. If testing an upgrade, extract it to a new directory and stop the previous development server first.

### Routing recovery (v2.2.2)

All fifteen page entries now delegate to a single pathname-based screen dispatcher. Overview always selects the v2.1 glass-accented landing screen for `/`; the sidebar shares the same route normalization. The individual screens have unique filenames, separate from the Next.js route entries. No tool or conversion feature was removed.

To rule out a previous server on port 3000, stop it, extract into a fresh folder and run:

```bash
npm install
npm run dev:diagnostic
```

Open `http://localhost:3210/`. The sidebar should report v2.3.1. In a separate terminal run `$env:BASE_URL = "http://localhost:3210"` (PowerShell) and `npm run test:routes`. `npm run test:dispatcher` checks screen selection and entry wiring without starting Next.js. The original cause of the wrong screen has not been reproduced; this change removes the route-specific screen selection as a possible source of mismatch. A live Next.js/browser test is still required.

### Check routing

With the development server running, open a second terminal and run:

```bash
npm run test:routes
```

This checks the server-rendered route marker and active sidebar link for all fifteen routes, then checks the overview again. Set `BASE_URL` if the server is running on another port. The test does not exercise browser hydration.

## Run tests

```bash
npm run test:merge
npm run test:tools
npm run test:dispatcher
```

The tests cover format detection, text decoding, basic Markdown conversion, escaping, source order, renaming rules, heading segmentation, Unicode splitting, chunk overlap, delimited/table parsing, record mapping and route dispatch. The v2.3 dependency install, full Next.js build and real browser integration tests could not be completed in the development sandbox because the npm registry was unreachable. OCR, ExcelJS, hash, PDF-image and diff library integrations still need end-to-end testing.

## Build a static version

```bash
npm run build
```

The static site is written to `out/`. Serve that folder with any static file server, or deploy it to a static hosting provider. For local development, use `npm run dev`.

No additional runtime or conversion service is required. v2.3 adds JavaScript packages for OCR, Excel workbooks, YAML, diffs, hashes and EXIF inspection. `npm install` creates a new package-lock.json and copies the matching PDF.js worker plus local OCR worker/core assets. The old Bun lockfile was removed because it did not include these dependencies.
