# FileWorkspace

**Version 2.7.1**

A local-first document workspace built with Next.js. File processing runs in the browser; documents are not uploaded to a backend.

## v2.7.1 – Large-document token counting and memory hardening

This replaces the initial v2.7.1 hotfix without changing the version number. Removed the previous 4-million UTF-16-unit per-document and 16-million per-batch extracted-text limits, including pasted text. Each document is counted intact: no arbitrary text splitting, silent truncation, or fallback estimates for an exact tokenizer.

- **Dedicated worker per analysis:** raw text decoding, ZIP decompression, character counting and all tokenizer calls run in a Web Worker. Tokenizers load lazily, one count at a time; model-load failures are reused within the job instead of retrying for every file. The worker and its in-memory model caches are terminated on completion, failure, cancellation or leaving the tool. There is no synchronous tokenizer fallback on the UI thread.
- **Lazy ZIP processing:** open one archive at a time and inflate only the next supported entry, using JSZip's chunk stream. Validate declared ZIP sizes before expansion and charge actual inflated bytes before keeping a chunk. A completed entry is released before moving on; only count results, names and extraction notes remain. No nested ZIP expansion. Limits remain 32 MiB per file/entry, 128 MiB compressed input batch and 128 MiB cumulative expanded/direct content, and at most 200 entries. The actual input batch is now checked up front; malformed or oversized entries are reported. This does not constitute a complete ZIP-bomb defense (including internal Office archives).
- **Cancellation:** `Cancel analysis` terminates the counting worker immediately, even during synchronous tokenization. Completed rows are preserved and totals marked partial. A fresh worker is created for the next run. Stale worker messages are discarded. `Clear text` releases the pasted input from the UI; selected files/text are otherwise deliberately retained for reruns.
- **Document extraction compatibility:** PDF, EPUB/MOBI/AZW/AZW3/DOCX/ODT and XLSX still use the existing extraction functions on the main thread (PDF.js uses its own worker). Only the current file is extracted, and its resulting text is sent to the counting worker. PDF extraction checks cancellation at page boundaries and releases its PDF.js task in `finally`. Office/ebook/spreadsheet extraction may take time and cannot be forcibly interrupted with the existing DOM-dependent pipeline. On cancel, the counting worker stops immediately, but the job waits for active extraction to settle before allowing another run. Other tools are unchanged.
- **Build:** `npm run build` now uses `next build --webpack` to match the existing default development bundler and avoid the reported Next.js 16.2 Web Worker production regression ([Next.js issue #94015](https://github.com/vercel/next.js/issues/94015), including a report on 16.2.4, the pinned version). No new dependencies. The optional Turbopack dev command is retained but its worker integration is not verified.

Resource limits are guardrails, not a memory guarantee. A full-document count can still allocate substantial memory, particularly with several model tokenizers selected. The worker retains only tokenizers needed in that run, but their dictionaries and temporary tokenization arrays can be large. Browser garbage collection and OS memory release are not instantaneous or directly controllable. Complex document extraction and transferring large strings can still briefly occupy the main thread. If the browser runs out of memory, it may terminate the entire tab; this cannot always be caught in JavaScript. No proven memory leak is claimed or ruled out.

**Verification:** `npm run test:tokens` runs the core tests and the isolated Node worker-thread regression. Tested full text over 4 million UTF-16 units, five files totaling over 16 million units, lazy real DEFLATE ZIP extraction, inflated-byte accounting, partial rows, cancellation, stale events and repeated worker creation/termination. The real worker-thread test uses mocked tokenizers and an adapted Node File/Blob message transport; all seven threads exited. This is not a browser heap benchmark. The npm registry was unreachable in the authoring environment and the local Chromium worker harness could not execute successfully, so the complete Next.js build, actual browser worker integration and real tokenizer memory profile remain unverified.

After installing dependencies, run `npm run test:tokens:real`, `npm test`, `npm run build` and serve the exported `out/` directory. For a live browser memory regression, open `/tokens`, load a large text or ZIP, run a count repeatedly with the same selected tokenizers, cancel while counting and navigate away during a run. In Chrome DevTools, verify that the UI remains responsive during counting, the worker targets disappear after each run, partial totals are labeled, and the post-GC retained heap does not grow monotonically across repeated runs. Clear selected files/text when comparing the idle baseline. Test PDF/Office extraction separately. Browser task-manager RSS alone is not proof of a leak.

## v2.7.0 – Token Counter and shared buttons

The standalone **Token Counter** (`/tokens`) counts pasted text or a collection of files. Select one or more tokenizers, then click Count tokens. Each document is counted independently; the table and total cards compare the counts for identical extracted text. Failed or unsupported files and unavailable tokenizers appear explicitly instead of being counted as zero. Partial totals are labeled. This does not change RAG chunking or add tokenization to any other tool.

- OpenAI `o200k_base` and `cl100k_base`: local text counts using [gpt-tokenizer](https://github.com/niieani/gpt-tokenizer), pinned to 3.4.0 (MIT).
- Llama 3.1 8B Instruct, Qwen3 0.6B and Mistral 7B Instruct v0.3: [Tokenizers.js](https://github.com/huggingface/tokenizers.js), pinned to `@huggingface/tokenizers@0.2.0` (Apache-2.0). Their public `tokenizer.json` and `tokenizer_config.json` are downloaded from the indicated Hugging Face model repositories on first use and cached in the worker for the current analysis. Model repositories use their own licenses and may change revisions or availability; counts reflect the loaded files and JS implementation, not a guarantee of matching every API or tokenizer runtime. Internet access is needed for those downloads. Source documents and pasted text are never sent to these repositories. No model weights or API key are needed.
- Generic estimate: ceil(Unicode code points / 4). This is only a rough proxy, including for Claude and Gemini; it is **not** a model-specific count. No fabricated provider-specific ratios.

TXT, Markdown, JSON/JSONL, CSV/TSV, YAML, HTML/XML and LOG count decoded source text (including markup and whitespace; BOM decoding and encoding fallback follow the shared text reader). PDF counts extracted text with no synthetic page markers; missing text pages are reported, and image-only PDFs must be OCRed separately. EPUB/MOBI/AZW/AZW3/DOCX/ODT reuse the existing document extraction; unsupported compression or DRM still fails explicitly. XLSX counts serialized worksheet values. Neither images nor layout nor chat/API wrapper tokens are counted. The same document can therefore have a different count after conversion or when sent via a provider's own file ingestion. Batch ZIP imports expand supported direct entries and report unsupported files; nested archives and ZIP64 are not expanded. Limits: 200 entries per batch, 32 MiB per file, 128 MiB of input/expanded data. There is no separate extracted-text length limit as of v2.7.1. These are resource guardrails, not a guarantee against malicious archives or browser memory exhaustion. As of v2.7.1 tokenization runs in a dedicated worker; complex document extraction still uses the main thread.

All 15 tools share the global primary, secondary and ghost button styling, including the previously unstyled secondary controls in the RAG Preprocessor and other workbenches. Shared file removal buttons now have compact, theme-aware destructive hover states. Existing specialized tool controls and all processing logic remain intact. The new transparent icon includes light/dark PNG and SVG assets. The sidebar, route dispatcher, landing page, and regression tests include `/tokens`.

Run `npm run test:tokens` for the counter logic and mocked adapter tests, and `npm run test:tokens:real` after installing dependencies to check real OpenAI counts. The production build and live Hugging Face adapter tests were not run in the authoring environment because npm registry DNS resolution failed.

## v2.6.1 – GIF Studio layout update

The GIF workspace now follows the same flat, minimal visual language as the document tools: a shared original/result comparison surface, an upper action bar with planned output and Apply & preview, clear editing tabs, selected compression profiles and a full-width frame workspace. On wide screens, settings sit to the right of the previews; on narrow workspaces they stack below. All controls use the existing light/dark theme tokens and small corner radii. Crop geometry, frame operations, encoding, safety limits, export formats, other tools and dependencies remain unchanged. The separate Create GIF mode is retained. The upper action bar stays accessible while scrolling in wider workspaces.

Verification: `npm run test:gif-ui` exercises the real screen handlers with a simulated codec and hook harness (file loading, preset state, target size, tab changes, apply, reset and frame selection). The eleven automated suites and TS/TSX/CSS syntax checks pass. Static Chromium previews were checked in both themes at 1440, 1024 and 390 pixels. This is not a live Next.js/React integration or WASM encoding test; the full production build remains unverified.

## v2.6.0 – GIF Studio

A new `/gif` workspace joins the existing fourteen-tool suite (fourteen visible tools, plus Overview and the legacy Markdown alias). The sidebar and overview use a transparent, theme-specific film/play icon. Existing Text Studio, branding and document tools are unchanged.

### Edit & optimize

- Drop a GIF or browse for one. Original and actual encoded result are shown side by side, with dimensions, encoded bytes, frame count, duration and percentage size difference. Settings are non-destructive until applied; download the result or make it the new source.
- **Lossless:** Gifsicle O1/O2/O3; optimizes changed regions and transparency without intentionally changing colors. Identical frames may be consolidated. The original or edited baseline is retained if lossless optimization cannot shrink it.
- **Lossy:** true Gifsicle lossy GIF compression (0–200), optional palette reduction (2–256 colors), optional dithering and metadata-extension removal. Lossless / Balanced / Small / Tiny profiles. Tiny also scales to 50%.
- **Target size:** enter KiB or choose 512 KiB, 1, 2, 5 or 10 MiB. The engine tries a bounded sequence of increasingly aggressive compression settings and reports the smallest valid result if the target cannot be reached. Additional resizing is opt-in. It never automatically drops nonidentical frames. The target is not a guarantee or a search over every possible setting.
- **Crop and resize:** drag a crop rectangle over the original preview or specify exact coordinates, resize by percentage or exact dimensions (one dimension zero preserves aspect ratio), rotate 90/180/270 degrees and flip horizontally or vertically. Cropping/rotating/resizing can alter pixels or dimensions.
- **Frames:** trim by inclusive frame range or milliseconds, remove individual or selected frames, retain every Nth frame with optional duration preservation, move/duplicate frames, reverse, ping-pong and edit individual or selected frame delays. Thumbnails load for the current page; each page contains up to 24 frames. Timing uses GIF centiseconds. Zero/very short delays may play differently across browsers. Coalescing optimized GIFs with complex palettes may be unsupported by Gifsicle.
- **Playback:** set speed (10–400%) and loop count (original, once, infinite or explicit repeats). The planned duration is shown separately from the result's parsed duration.
- **Export:** directly download the GIF, or extract selected/all source frames in edited order as a GIF/PNG ZIP with timing JSON. Frame exports use the coalesced original frames before geometric transformations or compression; use the result as source to extract transformed frames. Reports contain metadata and settings, not decoded pixel data.
- **Create GIF:** import up to 300 still PNG/JPEG/WebP/BMP images, arrange them, set canvas width and delay, and create a GIF for further edits. Animated still-image inputs use the first frame; GIF transparency is binary (alpha below 128 becomes transparent). No MP4, animated WebP or APNG animation editing yet.

### Implementation, limits and verification

GIF Studio uses `gifsicle-wasm-browser@1.5.19` ([wrapper source](https://github.com/renzhezhilu/gifsicle-wasm-browser), [Gifsicle source and license](https://github.com/kohler/gifsicle)) for GIF operations, and `gifenc@1.0.3` ([source](https://github.com/mattdesl/gifenc)) for still-image encoding. Both are pinned npm dependencies, loaded only when processing; no CDN import, file upload, native executable or extra runtime is required. Gifsicle is distributed under GPL terms: maintainers distributing the compiled engine must review and satisfy its applicable source/notice and licensing obligations; the wrapper's MIT metadata does not supersede the underlying engine's license. See [ezGIF optimization guide](https://ezgif.com/help/optimizing-gifs) and [Gifsicle manual](https://manpages.debian.org/trixie/gifsicle/gifsicle.1.en.html) for the design references.

Safety limits: 64 MiB per GIF, 1,500 frames, 16 megapixels per canvas and 180 million logical decoded pixels per animation. Frame export is limited to 300 per operation. Browser memory, especially for unoptimization and O3, may impose tighter limits. Stop after current pass is cooperative, not immediate WASM cancellation. Check output visually before sharing; metadata stripping is not forensic sanitization. Target compression deliberately allows lossy changes; no guarantee of ezGIF-equivalent results or full feature parity.

`npm run test:gif` tests a real transparent multi-frame GIF container fixture, malformed inputs, frame and timing plans, target profiles, and a mocked Gifsicle adapter. It does **not** execute the WASM codec. The full Next.js build and real browser encoding were not verified in the authoring environment because npm registry DNS resolution failed. After installing dependencies, run `npm test` and `npm run build`, then exercise a transparent animation with crop, reverse, palette reduction, lossy compression, frame extraction and still-image creation in a browser before deploying.

## v2.5.3 – Inline Unicode highlighting

Enable **Highlight unusual characters** above the editors. By default, both Input and Output display the color-coded read-only highlight view in their existing panes, with the same category filters and pagination as before. Use **Edit text** to return the input pane to its native editable text field, and **Show highlights** to return to inspection; output continues to update. With empty input, editing stays active until you explicitly show highlights. Choose **Separate preview** under Layout to keep both original text fields visible and show a dedicated preview underneath. Input / Output / Both still controls which panes are highlighted. Disabling highlighting restores the original fields. Copy output and downloads always use the underlying text, not the marker labels; the preview itself is not selectable. No changes to the Unicode or cleaning engine, no new dependencies.

## v2.5.2 – Selective Unicode highlighting

Enable **Highlight unusual characters** below the text editors to open a live, read-only color-coded preview. Choose Input, Output or Both, and expand Filters to select all, clear all or toggle any of the eleven monitored Unicode categories. Invisible code points are displayed as explicit labels, and visible lookalikes/compatibility characters are highlighted in context. Combining marks are displayed with a dotted-circle base where applicable. Hover over a highlight for its code point, name, category and UTF-16 offset. The preview is paginated in 12,000 UTF-16-unit windows (surrogate pairs stay intact); all pages can be visited, and the matching occurrence counts cover the full text. Highlight filters are independent of cleaning rules and the inspector table's filter. Input and output editors remain editable/readable as before; copy/download/export never include the visual markup. No new dependencies. Findings do not establish AI authorship.

## v2.5.1 – Text Studio workspace redesign

The Text Studio is editor-first again. The full-width input and live output share one workspace with a compact preset toolbar, one-click actions for underscores, Clean Copy and RAG Ready, and direct copy/download controls. The inspector, category rules, text operations, find/replace, encoding and batch files have separate views beneath the editors; settings and input persist when switching views. Live counts and the active preset remain visible, while detailed character positions and technical explanations are expandable. The interface uses the same theme tokens, thin borders and small radii as the rest of FileWorkspace, and stacks the editors on narrow screens. No new dependencies or Unicode-engine changes. The default remains Inspect Only. Run `npm run test:text-studio-ui` for handler/state regression tests (mocked hooks, not a browser integration test).

## v2.5.0 – Text Studio

Text Cleaner has been expanded into Text Studio; its route and icon remain unchanged. The default **Inspect only** preset never changes the input. The original **Spaces → underscores** preset replaces only ordinary spaces and preserves tabs and newlines. Choose rules per category or override individual code points. Reports include exact occurrence counts, the first 100 positions per code point (1-based line and code-point column; zero-based UTF-16 offset), input/output counts, and the selected rules. The inspector can reveal code point markers and select the first occurrence in the editor. The original marker preview was limited to 20,000 UTF-16 units; v2.5.2 replaces it with paginated highlighting. TXT/Markdown files up to 5 MiB each can be opened or batch-exported as UTF-8 copies with a JSON report. UTF-8 and BOM-marked UTF-16 are supported; invalid encodings fail explicitly. A BOM is retained for inspection. Text transforms and reports are local; no new dependencies.

### Character coverage and research

The scanner uses the JavaScript engine's Unicode properties `White_Space`, `Default_Ignorable_Code_Point`, `Cf`, `Cc`, `Bidi_Control`, `Variation_Selector`, combining marks, private use, unassigned code points, noncharacters and lone surrogates, plus explicit tag-plane/filler ranges and compatibility forms. Ordinary spaces, tabs and CR/LF are counted separately; repeated spaces and trailing whitespace are reported as patterns. Unicode names are bundled from Python's Unicode 15.1 database for common monitored ranges; remaining entries use category labels. The actual property coverage follows the browser's Unicode version. Selected Latin/Greek/Cyrillic confusables are flagged only in mixed-script words; this is not the complete UTS #39 confusables data or a full script-spoof detector.

Research documents character-based methods using alternate whitespace, zero-width encoding, confusable substitutions, variation selectors and ligatures. These are potential text-integrity signals, not proof of AI authorship. This tool does not detect or remove statistical token-choice watermarks, determine provenance, or guarantee that any text is watermark-free. OpenAI explicitly describes its text watermark as statistical, not hidden-character insertion. The inspector does not claim that a given provider uses any of the character-level techniques.

References:

- Unicode Standard Annex #44, Unicode Character Database: https://www.unicode.org/reports/tr44/
- Unicode Technical Standard #39, Unicode Security Mechanisms: https://www.unicode.org/reports/tr39/
- Sato et al., *Embarrassingly Simple Text Watermarks* (EasyMark): https://arxiv.org/abs/2310.08920
- *On the Combination and Evaluation of Structural Text Watermarking Methods*: https://link.springer.com/article/10.1007/s42979-026-04995-6
- OpenAI, *Provenance signals in content processed by OpenAI tools*: https://help.openai.com/en/articles/8912793-provenance-signals-in-content-processed-by-openai-tools

### Cleaning behavior

Presets are explicit and replace current rules. Clean Copy and RAG Ready preserve joiners, variation selectors, tags and ordinary punctuation. Aggressive cleanup, compatibility normalization, ASCII-only mode, line operations and manual category rules can alter legitimate language, emojis, code, math and Markdown. Inspect first; always review the output. The regex rule uses JavaScript global Unicode regular expressions; inputs above 100,000 UTF-16 units are rejected while regex is active, but pathological patterns can still block the browser. Base64/URL encoding and decoding and numeric/common HTML entities are supported. Encoding operations explicitly replace the editor input; they do not automatically run on batch files. Token counts are estimates, not tokenizer output. Batch export processes original queued files using the current rules, not unsaved editor edits. The report can contain information about the source's character positions, so review it before sharing.

## v2.4.3 – GitHub project links

The overview header now includes direct links to the [repository](https://github.com/1Jul1an/pdfeditor) and [Julian’s GitHub profile](https://github.com/1Jul1an) above the local-processing notice. The links use local inline icons and the existing theme colors. No new dependencies or processing changes.

## v2.4.2 – Visual identity

New transparent FileWorkspace master mark and individual icons for all 13 tools, shown in the sidebar and overview. Each has locally bundled light and dark PNG variants, selected by the application's theme. Browser favicons use the system color scheme; an Apple touch icon is included. Four tool icons (renamer, compare, data, images) additionally include their editable SVG source. No remote image requests, new dependencies or conversion changes.

## v2.4.1 – Direct PDF downloads

The former PDF-to-Markdown and File Converter workflows now share one Universal File Converter. It supports batch inputs, multiple output formats, local PDF text extraction with optional OCR, ebook and Office parsing, and structured-data conversion. The old `/markdown` URL remains as an alias to `/convert`; PDF-to-Markdown is no longer a separate navigation item.

## Tools

- **File Merger** (`/merge`): combine PDF, Markdown (`.md`, `.markdown`) and plain text (`.txt`) files, including supported entries inside ZIP archives. Select PDF, Markdown or TXT as the single output format. Reorder, sort by name/date, remove files and add more without losing the queue.
- **PDF Editor** (`/edit`): reorder, rotate, remove and export PDF pages.
- **Universal File Converter** (`/convert`): batch-convert PDFs, ebooks, Office documents, Markdown, TXT, HTML and structured data to PDF, Markdown, TXT, HTML, JSON, JSONL, YAML, CSV, TSV or XLSX where the selected input types support the requested output. The former `/markdown` URL remains as a legacy alias to the same converter screen.
- **Text Studio** (`/text-cleaner`): inspect Unicode code points, clean selected character classes, normalize text, use whitespace/line/case operations, and batch-process TXT/Markdown with JSON reports. The original spaces-to-underscores behavior is available as a preset.
- **Metadata Cleaner** (`/metadata-cleaner`): remove common embedded metadata from supported PDF, Office, OpenDocument and image files. Process multiple files and download the results individually or as a ZIP.

- **Batch File Renamer** (`/renamer`): literal or regex replacements, spaces to underscores, prefixes, suffixes, numbering and live collision-checked previews. Downloads renamed copies as ZIP; does not change originals on disk.
- **Document Compare** (`/compare`): compare PDF, Markdown and TXT by paragraph, line or word, with added/removed highlighting and downloadable diff. Optional text normalization for cross-format comparison.
- **Data Converter** (`/data`): XLSX, CSV, TSV, JSON, JSONL, YAML and Markdown tables, with a table preview and multi-sheet export.
- **File Splitter** (`/splitter`): PDFs by page groups or size; Markdown by headings; text by lines, Unicode characters or UTF-8 byte limit. Download parts individually or as ZIP.
- **RAG Preprocessor** (`/rag`): heading-aware chunking, estimated token limits, overlap, source filenames and heading paths, JSONL/JSON/MD/TXT exports.
- **OCR Studio** (`/ocr`): locally recognize scanned PDFs, JPEG, PNG, WebP and other supported browser images with selectable languages and TXT/MD export.
- **Image Studio** (`/images`): convert, resize and compress raster images, create PDFs, or extract supported embedded PDF raster images.
- **File Inspector** (`/inspector`): file signature detection, size, metadata, MD5/SHA-256/SHA-512 checksums, duplicate grouping and JSON reports.

- **GIF Studio** (`/gif`): crop, resize, optimize, edit frames, target-size compression, GIF creation and frame ZIP export.
- **Token Counter** (`/tokens`): count tokens per file or pasted text, compare selected tokenizers, and sum batches including ZIP entries.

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
Uses Tesseract.js 6 and local WebAssembly workers. Choose English, German, French, Spanish, Italian, Portuguese or Dutch (multiple languages supported). PDF pages are rendered locally to canvases with a bounded raster size before recognition. OCR Studio recognizes every PDF page; the Universal Converter has an optional **OCR pages without text** setting that only recognizes pages lacking an extractable text layer. OCR text has no reliable semantic headings, and mixed image/text pages with an existing text layer are not automatically re-recognized. The first use of a language requires downloading trained data from Tesseract's model host; the browser caches the data when available. Worker and WASM assets are copied locally by the install/build scripts. No documents, images or recognized text are uploaded. Accuracy depends on image quality, layout and language. This is not a guaranteed offline installer or a forensic transcription service.

### Image Studio
PNG, JPEG and WebP export uses the browser's canvas encoders. Width and height are optional maxima; aspect ratio is preserved and images are not upscaled. JPEG uses a white background for transparency. Quality controls JPEG/WebP lossy encoding; PNG is lossless and quality is not adjustable. Images-to-PDF places one image per A4 page, using input order. PDF image extraction reads supported raster image operators and exports decoded pixels as PNG. It does not preserve original compressed image bytes, vector graphics, all masks or all image operators. Unsupported objects are reported when encountered. Animated image frames are not preserved. Browser memory and image dimensions impose limits.

### File Inspector
Hashes are calculated over file bytes using incremental hash-wasm functions. Matching SHA-256 values indicate byte-identical duplicate candidates. MD5 is included only for compatibility. File signatures identify common PDFs, ZIP/Office formats, images and archives; plain text detection is tentative. Metadata includes PDF properties, known Office/OpenDocument XML properties and supported image dimensions/EXIF properties. It is not a universal file parser and does not guarantee discovery of every embedded field. Reports may contain sensitive metadata; review before sharing.

## File Merger

Mix and match inputs in one queue. The original order of import is retained until you reorder or sort. Switching the output mode does not reset the queue. Export creates a direct file download without a print dialog.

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

## Universal File Converter

The Universal File Converter replaces the former separate PDF-to-Markdown screen and the older ebook-only converter. Add one or more files, let the application detect their formats, select one or several output formats, and download the results individually or as a ZIP. Processing takes place in the browser. Output formats that are not meaningful for the selected input mix are disabled.

### Supported input formats

| Category | Inputs |
| --- | --- |
| PDF and ebooks | PDF, EPUB, MOBI, AZW, AZW3 |
| Office documents | DOCX, ODT |
| Text documents | Markdown (`.md`, `.markdown`), TXT, HTML |
| Structured data | XLSX, CSV, TSV, JSON, JSONL, YAML/YML; Markdown files with parseable pipe tables are also detected as tabular input |

Legacy binary Office formats (`.doc`, `.xls`, `.ppt`) are not supported. DRM-protected ebooks and unsupported MOBI/KF8 variants are not supported.

### Supported output formats

| Output | Available for | Notes |
| --- | --- | --- |
| PDF | Documents and structured data | New documents are rendered locally with pdf-lib and downloaded directly as `.pdf`; no print dialog is opened. Existing PDF inputs are copied unchanged. |
| Markdown | All supported inputs | Preserves source Markdown; extracts/reconstructs document structure; structured data becomes Markdown tables. |
| TXT | All supported inputs | Plain text; rich formatting is removed. Tables become tab-separated text. |
| HTML | All supported inputs | Creates a clean standalone HTML document; original CSS and scripts are not retained. |
| JSON / JSONL / YAML | All supported inputs | Structured inputs become records; document inputs become records containing metadata, Markdown and plain text. |
| CSV / TSV / XLSX | Structured-data inputs only | Converts tabular values. Multi-sheet or multi-table exports may create several files. |

Multiple output formats can be selected in one run. Non-PDF outputs are downloaded as one file or a ZIP with format folders. Generated PDFs are created locally with pdf-lib and added as ordinary downloadable artifacts; no print dialog is opened. Existing PDF inputs selected for PDF output are copied unchanged. If a batch contains multiple non-PDF documents, their generated content is combined into one PDF. Existing PDFs remain separate unchanged copies.

### Document conversion behavior

- PDF to Markdown uses the existing layout-aware PDF.js extraction engine. It reconstructs reading order, paragraphs and headings heuristically and can retain source-page markers. Image-only pages require optional OCR. This is extraction, not a pixel-perfect PDF reconstruction.
- EPUB, supported MOBI/AZW, DOCX and ODT are converted to Markdown using their document structure. Extracted images are included in Markdown ZIP exports when available.
- Markdown to PDF uses the direct pdf-lib text renderer with heading hierarchy and code blocks; inline emphasis, list layout, embedded images and advanced table styling may be simplified. Markdown to HTML uses the built-in renderer for headings, paragraphs, lists, links, tables, blockquotes and fenced code. Advanced Markdown extensions may be rendered as plain text or omitted from styling.
- TXT to Markdown escapes Markdown-sensitive characters. No headings or lists are inferred from plain text.
- HTML is reconstructed as Markdown from its document body. CSS layout, scripts, embedded application behavior and external resources are not reproduced.
- JSON, JSONL and YAML exports of document files contain `title`, `source_file`, `source_format`, `content_markdown`, `content_text` and `warnings`.

### Structured-data conversion behavior

XLSX, CSV, TSV, JSON, JSONL and YAML/YML are read as tables. Markdown files containing parseable pipe tables are also detected and can be converted to CSV, TSV, XLSX, JSON, JSONL or YAML; surrounding Markdown prose is not part of that table export. The first-row-as-header setting affects record and Markdown-table exports. XLSX sheets are read individually; non-XLSX multi-sheet exports create one file per sheet where the target format requires it. XLSX exports create value-based workbooks. Original formulas, macros, styles, charts, pivot tables, merged cells and other advanced workbook features are not reconstructed. Nested JSON values may be represented as serialized JSON strings in tabular cells. CSV/TSV input values are not silently type-inferred. Treat untrusted CSV/TSV cell contents as data, not spreadsheet formulas.

### MOBI limitations

The built-in parser supports unencrypted PalmDOC records with no compression or PalmDOC compression. DRM-protected files, HUFF/CDIC compression and some newer KF8-specific layouts are not supported. Kindle image resources and advanced MOBI layout metadata are not fully reconstructed.

### PDF output limitations

New PDFs are generated locally with pdf-lib and downloaded directly, without opening a browser print dialog. Text is selectable where embedded standard fonts support the characters. Some Unicode lines may be rasterized by the browser canvas fallback and are then not searchable. The renderer preserves basic text flow, Markdown headings and code blocks; complex page layouts, embedded images, advanced table styling and exact source pagination are not reproduced. Existing PDF inputs are copied byte-for-byte when PDF is selected as output; converting those PDFs to text uses the extraction pipeline instead.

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

The overview retains the v2.1 glass-accented landing page, updated for fourteen tools. The Universal File Converter now combines PDF-to-Markdown, ebook/Office conversion and structured-data conversion. Light and dark themes remain available.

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

All sixteen page entries now delegate to a single pathname-based screen dispatcher. Overview always selects the v2.1 glass-accented landing screen for `/`; the sidebar shares the same route normalization. The individual screens have unique filenames, separate from the Next.js route entries. No tool or conversion feature was removed.

To rule out a previous server on port 3000, stop it, extract into a fresh folder and run:

```bash
npm install
npm run dev:diagnostic
```

Open `http://localhost:3210/`. The sidebar should report v2.7.1. In a separate terminal run `$env:BASE_URL = "http://localhost:3210"` (PowerShell) and `npm run test:routes`. `npm run test:dispatcher` checks screen selection and entry wiring without starting Next.js. The original cause of the wrong screen has not been reproduced; this change removes the route-specific screen selection as a possible source of mismatch. A live Next.js/browser test is still required.

### Check routing

With the development server running, open a second terminal and run:

```bash
npm run test:routes
```

This checks the server-rendered route marker and active sidebar link for all sixteen routes (including the legacy `/markdown` alias), then checks the overview again. Set `BASE_URL` if the server is running on another port. The test does not exercise browser hydration.

## Run tests

```bash
npm test
# or run an individual suite
npm run test:converter
npm run test:merge
npm run test:tools
npm run test:inspector
npm run test:dispatcher
npm run test:gif
```

The tests cover universal input detection, output compatibility, same-format preservation, Markdown/TXT safety, text decoding, basic Markdown conversion, escaping, source order, renaming rules, heading segmentation, Unicode splitting, chunk overlap, delimited/table parsing, record mapping, PDF Inspector API compatibility and route dispatch. The v2.3 dependency install and production deployment were verified in Vercel. For v2.4.1, run the production build and test each selected conversion path in a real browser, especially direct PDF download, OCR, multi-output ZIP packaging and ExcelJS/YAML exports.

## v2.4.1 verification status

The repository test suite (`npm test`) covers the existing tools, the new output-format compatibility rules, Markdown/TXT safety, and route dispatch. The direct PDF export uses the already-installed `pdf-lib` dependency and the existing text-layout helper shared with the File Merger. No new runtime or dependency was added for direct downloads. A full Next.js production build was not run in the build sandbox because the npm registry could not be resolved and project dependencies could not be installed. Run `npm install` and `npm run build` in the deployment environment before promoting the release; then exercise representative PDF, EPUB, DOCX, Markdown, TXT, XLSX, CSV, JSON and YAML conversions in a browser.

## Build a static version

```bash
npm run build
```

The static site is written to `out/`. Serve that folder with any static file server, or deploy it to a static hosting provider. For local development, use `npm run dev`.

No additional runtime or conversion service is required. The JavaScript dependencies provide OCR, Excel workbook, YAML, diff, hash, EXIF and GIF processing support. `npm install` creates a new package-lock.json and copies the matching PDF.js worker plus local OCR worker/core assets. The old Bun lockfile was removed because it did not include these dependencies.
