# imgsfix — Site Architecture & Expansion Guide

**imgsfix** is a 100% client-side, privacy-first Progressive Web App (PWA) built with Vanilla JavaScript (ES Modules), HTML5, CSS3 design tokens (`css/style.css`), and Vite multi-page bundling (`vite.config.ts`). Every tool runs locally inside the user's browser with zero external server uploads, tracking, or accounts.

---

## 1. Directory & Route Tree

```text
/
├── index.html                        # Homepage: Hero + 9 Category Hub Cards + Global Search
├── manifest.json                     # PWA Web App Manifest
├── sw.js                             # Service Worker (offline asset & page caching)
├── vite.config.ts                    # Vite multi-page bundler (auto-discovers pages/**/*.html)
├── SITE_ARCHITECTURE.md              # Architecture map & developer onboarding guide
├── css/
│   └── style.css                     # Centralized CSS3 tokens, layout, tool & category styles
├── assets/
│   ├── cairo.css                     # Typography stylesheet
│   └── icons/                        # PWA icons
├── public/
│   └── assets/
│       └── pdfjs/                    # Local PDF.js CMaps & standard_fonts (100% offline Arabic/complex script support)
├── js/
│   ├── main.js                       # Shared core: i18n (EN/AR RTL), header/footer, BASE resolver,
│   │                                 # global TOOLS_REGISTRY search, editor bridge, download helpers
│   ├── tool-core.js                  # Legacy shared canvas bootstrap for basic tools
│   ├── enhance.js                    # Smart Image Enhance Studio (ES Module)
│   ├── resize.js                     # Dimension Resize Studio (ES Module)
│   ├── convert.js                    # Multi-Format Converter Studio (ES Module)
│   ├── compress.js                   # Client-side compression module (browser-image-compression + upng-js)
│   ├── remove-bg.js                  # Local in-browser AI background removal (@imgly/background-removal)
│   ├── editor.js                     # Full-viewport Advanced Photo Editor (Fabric.js + jsPDF)
│   ├── qr-reader.js                  # Local camera/image QR & barcode scanner (html5-qrcode)
│   ├── text-summarizer.js            # Smart Text Summarizer & Key Points Extractor (ES Module)
│   ├── word-counter.js               # Word, Character, Reading Time & SEO Keyword Analyzer (ES Module)
│   ├── text-formatter.js             # Text Formatter & Cleaner (ES Module)
│   ├── text-diff.js                  # Text Diff & Compare Tool (LCS Engine ES Module)
│   ├── fancy-text.js                 # Fancy Text & Symbols Generator (Unicode & Kashida ES Module)
│   ├── image-to-text.js              # Image to Text OCR Studio (Tesseract.js ES Module)
│   ├── passport-photo.js             # Biometric Passport & Visa Photo Editor (@imgly/background-removal + jsPDF)
│   ├── thumbnail-maker.js            # YouTube & Social Thumbnail Editor (@imgly/background-removal + Canvas CTR)
│   ├── sticker-studio.js             # 4-in-1 Stickers, Memes & Cards Studio (@imgly/background-removal + jsPDF)
│   ├── coloring-page.js              # Photo to Coloring Page Studio (@imgly/background-removal + Line-Art + jsPDF)
│   ├── wallpaper-generator.js        # 4K Generative Wallpaper & Seamless Pattern Studio (Canvas 2D + SVG, 9 Engines + Blur)
│   ├── profile-picture.js            # Profile Picture (PFP) Maker Studio (@imgly/background-removal + 46 BGs + 3D Rings + ZIP)
│   ├── mockup-studio.js              # Product & Device Mockup Studio (33 Mockups, AI Logo Cutout, Perspective/Cylindrical Warps, 36 BGs, 3000px Export)
│   ├── photo-collage.js              # Smart Photo Collage Maker (60 Layouts, 2-12 Photos, Interactive Pan/Zoom/Swap, 42 BGs, 300 DPI PDF)
│   ├── yt-thumbnail.js               # YouTube Thumbnail & Cover Grabber (MaxRes/SD/HQ/MQ Canvas Export & Thumbnail Maker Handoff)
│   ├── video-frame.js                # Pro Video Frame Grabber & Burst Capture Studio (Frame Stepping, Auto-Burst, JSZip & Thumbnail Handoff)
│   ├── audio-trimmer.js              # Audio Editor Studio (Track 1 + Multi-Layer Track 2 Sub-Lanes, Shared Auto-Ducking, Open Pan & Seconds Ruler, EQ/Pitch/Reverb, @breezystack/lamejs MP3/WAV/OGG/WebM)
│   ├── video-editor.js               # CapCut-Style Short Video & Reels Studio (3-Track Timeline, 360p Background Video Proxy Engine, Deterministic Scrub/Audio-Clock Sync, Open Pan, VFX/LUTs, mp4-muxer + WebCodecs)
│   ├── pdf-merge-split.js            # Merge, Split & Organize PDF Studio (pdf-lib + pdfjs-dist + jszip, visual reorder/rotate/range extraction + guide/FAQ/JSON-LD)
│   ├── pdf-image-converter.js        # Bidirectional Images & PDF Converter Studio (PDF -> PNG/JPG/WebP + ZIP & Images -> PDF with silent browser-image-compression/upng-js auto-compression, SVG sanitizer, guide/FAQ/JSON-LD)
│   ├── pdf-watermark.js              # PDF Watermark & Page Numbers Studio (24 AR/EN fonts, rich typography bar, Facing Pages Book Mirror, SVG sanitizer, guide/FAQ/JSON-LD)
│   ├── pdf-sign.js                   # Sign PDF Studio (Draw/Type/Upload Stamp + Remove White Background, Multi-Signer Fields, Quick Additions, 300 DPI rotated PDF embed)
│   ├── pdf-protect.js                # Protect & Flatten PDF Studio (Password Lock + Permissions via jsPDF, Form Flattening via pdf-lib, Anti-Copy Visual Lock)
│   ├── pdf-redact.js                 # Redact / Blackout Sensitive PDF Data Studio (Interactive drag-to-draw/move/resize blackout & whiteout boxes, labels, Full-Height Page View, 300 DPI permanent burn-in)
│   ├── pdf-compress.js               # Compress PDF Studio (Light/Balanced/Extreme/Custom presets, Grayscale toggle, Live Before/After comparison, Zero-Bloat guarantee, Batch ZIP)
│   ├── pdf-metadata.js               # Sanitize / Remove PDF Metadata Studio (Live Before/After privacy audit, Wipe All & Edit Custom modes, deep XMP/dates/attachments/annotations removal, Batch ZIP)
│   ├── pdf-markdown.js               # Markdown, Notes & Code to PDF Studio (XSS-safe DOMParser-free Markdown/table/checklist/syntax-highlighted code parser, Auto RTL/LTR, 4 themes, 24 AR/EN fonts, selectable vector pdf-lib export via pdf-text-engine.js)
│   ├── pdf-text-engine.js            # Pure-JS TrueType fontkit adapter & Arabic contextual shaper/BiDi visual reordering engine for selectable vector PDF export
│   ├── pdf-crop-resize.js            # Resize & Crop PDF Studio (8-handle interactive crop overlay, Auto-Crop White Margins, Portrait/Landscape orientation, A4/Letter/A3/A5/Legal/Custom lossless pdf-lib export)
│   ├── pdf-repair.js                 # Repair & Rebuild PDF Studio (Tolerant damaged-PDF inspector, live health diagnostic report, Structural Rebuild, 300/150 DPI Deep Visual Recovery, Batch ZIP)
│   ├── pdf-extract-assets.js         # Extract Images & Links from PDF Studio (Native-res image extraction, Smart Filter 32x32px & dedup, full-resolution wheel-zoom preview, safe http/https link & email audit, ZIP/CSV/TXT)
│   ├── pdf-word-to-pdf.js            # Word to PDF Studio (mammoth .docx + pure-JS .rtf + DOMParser .html + .txt, Sample File, Bulk Page Actions, Delete Page + Undo/Redo, A4/Letter/A3/A5/Custom, Auto RTL/LTR + vector/300 DPI PDF)
│   ├── pdf-to-word.js                # PDF to Word (.docx) Studio (pdfjs-dist Arabic NFKC + RTL/LTR + embedded CTM raster image extraction/toggle, strict explicit bullet detection, Sample File, Bulk Page Actions, Undo/Redo, scanned OCR detection, docx/ZIP)
│   ├── pdf-excel-to-pdf.js           # Excel / CSV to PDF Studio (SheetJS .xlsx/.xls/.ods/.csv/.tsv + smart Arabic CSV decoder, Landscape default, Fit/Split columns, tab/column filters, 4 themes, Bulk Page Actions, Delete Page, Undo/Redo, Sample File showcase)
│   ├── pdf-extract-tables.js         # Extract Tables from PDF to Excel / CSV Studio (coordinate X/Y clustering, Tight/Standard/Wide sensitivity, editable grid, column toggles, local Tesseract ara+eng OCR fallback, Bulk Page Actions, Undo/Redo, XLSX/UTF-8 BOM CSV/Clipboard)
│   ├── pdf-ppt-to-pdf.js             # PowerPoint (.pptx/.ppsx) to PDF Studio (OOXML JSZip+DOMParser renderer, theme/layout/master inheritance, Ink-Saver white background mode, 1-Slide vs Handout 2/4/6 layouts, 16:9/A4/Letter/A3/A5/Custom, Bulk Page Actions, Undo/Redo, Sample .PPTX, Merge/ZIP)
│   ├── pdf-to-pptx.js                # PDF to PowerPoint (.pptx) Studio (pdfjs-dist Arabic NFKC + two-column/split-deck layout + CTM image extraction, Editable Slides vs Exact Visual Slides, live Split/Merge Slide & Delete Element controls, 16:9/4:3/Match Page, 3 themes, Bulk Slide Actions, Undo/Redo, bilingual Sample PDF, JSZip OOXML export/ZIP)
│   ├── pdf-compare-word.js           # Compare Word (.docx) Documents Studio (OOXML JSZip+DOMParser document/styles/numbering/header/footer parser, legacy .doc & encrypted guards, multi-level LCS + cell-by-cell table diff, Auto RTL/LTR + Word-style direction icons, Side-by-Side/Unified + Minimap + 94vh Zoom Modal, PDF/HTML/TXT/Clipboard export, bilingual Sample .docx)
│   └── pdf-compare-excel.js          # Compare Excel & CSV Sheets Studio (SheetJS .xlsx/.xls/.ods/.csv/.tsv + Arabic Windows-1256 auto-decoding, encrypted workbook guard, dual worksheet selector, Key Column & Row-by-Row matching, numeric +/- deltas & decimal tolerance, Side-by-Side/Unified synced grids + Minimap + 94vh Zoom Modal, XLSX/PDF/CSV/HTML/Clipboard export, bilingual Sample .xlsx)
└── pages/
    ├── advanced-editor.html          # Standalone Advanced Photo Editor workspace
    ├── qr-reader.html                # Standalone QR & Barcode Reader
    ├── categories/                   # 9 Standalone Utility Category Hub Pages
    │   ├── images.html               # 1. Images & Design (9 Live Tools)
    │   ├── text.html                 # 2. Text Tools (4 Live Tools)
    │   ├── ai-design.html            # 3. Smart Studio (AI-Powered — 6 Live Tools)
    │   ├── media.html                # 4. Video & Audio (3 Live Tools)
    │   ├── creators.html             # 5. Creators & Social (5 Live Tools)
    │   ├── business.html             # 6. Business & E-Commerce (4 Planned Tools)
    │   ├── pdf-utils.html            # 7. PDF & Documents (20 Live + 1 Planned Tool; 48 Live · 8 Coming Soon Total)
    │   ├── utilities.html            # 8. Utilities (2 Planned Tools)
    │   └── barcode.html              # 9. QR & Barcodes (1 Live + 1 Planned Tool)
    ├── tools/                        # Standalone Single-Purpose Utilities
    │   ├── compress.html             # Image Compressor
    │   ├── resize.html               # Dimension Resizer
    │   ├── convert.html              # Multi-Format Converter (JPG/PNG/WebP/AVIF/ICO/PDF/BMP)
    │   ├── crop.html                 # Interactive Canvas Crop Studio
    │   ├── remove-bg.html            # Local AI Background Remover
    │   ├── cartoon.html              # Cartoon & Illustration Studio
    │   ├── enhance.html              # Smart Image Quality Enhancer
    │   ├── filters.html              # 60fps Photographic Filters Studio
    │   ├── text-summarizer.html      # Smart Text Summarizer & Key Points Extractor
    │   ├── word-counter.html         # Word, Character, Reading Time & SEO Keyword Analyzer
    │   ├── text-formatter.html       # Text Formatter & Cleaner
    │   ├── text-diff.html            # Text Diff & Compare Tool
    │   ├── fancy-text.html           # Fancy Text & Symbols Generator
    │   ├── image-to-text.html        # Image to Text (OCR) Studio
    │   ├── passport-photo.html       # Biometric Passport & Visa Photo Editor
    │   ├── thumbnail-maker.html      # YouTube & Social Thumbnail Editor
    │   ├── sticker-studio.html       # Stickers, Memes & Cards Studio (4-in-1)
    │   ├── coloring-page.html        # Photo to Coloring Page Studio
    │   ├── wallpaper-generator.html  # 4K Generative Wallpaper & Seamless Pattern Studio
    │   ├── profile-picture.html      # Profile Picture (PFP) Maker Studio
    │   ├── mockup-studio.html        # Product & Device Mockup Studio
    │   ├── photo-collage.html        # Smart Photo Collage Maker
    │   ├── yt-thumbnail.html         # YouTube Thumbnail & Cover Grabber
    │   ├── video-frame.html          # Pro Video Frame Grabber & Burst Capture Studio
    │   ├── audio-trimmer.html        # Audio Editor Studio
    │   ├── video-editor.html         # Pro Video & Reels Studio (3-Track Non-Linear Editor)
    │   ├── pdf-merge-split.html      # Merge, Split & Organize PDF Studio
    │   ├── pdf-image-converter.html  # Bidirectional Images & PDF Converter Studio
    │   ├── pdf-watermark.html        # PDF Watermark & Page Numbers Studio
    │   ├── pdf-sign.html             # Sign PDF Studio
    │   ├── pdf-protect.html          # Protect & Flatten PDF Studio
    │   ├── pdf-redact.html           # Redact / Blackout Sensitive PDF Data Studio
    │   ├── pdf-compress.html         # Compress PDF Studio
    │   ├── pdf-metadata.html         # Sanitize / Remove PDF Metadata Studio
    │   ├── pdf-markdown.html         # Markdown, Notes & Code to PDF Studio
    │   ├── pdf-crop-resize.html      # Resize & Crop PDF Studio
    │   ├── pdf-repair.html           # Repair & Rebuild PDF Studio
    │   ├── pdf-extract-assets.html   # Extract Images & Links from PDF Studio
    │   ├── pdf-word-to-pdf.html      # Word to PDF Studio
    │   ├── pdf-to-word.html          # PDF to Word (.docx) Studio
    │   ├── pdf-excel-to-pdf.html     # Excel / CSV to PDF Studio
    │   ├── pdf-extract-tables.html   # Extract Tables from PDF to Excel / CSV Studio
    │   ├── pdf-ppt-to-pdf.html       # PowerPoint (.pptx) to PDF & Handouts Studio
    │   ├── pdf-to-pptx.html          # PDF to PowerPoint (.pptx) Studio
    │   ├── pdf-compare-word.html     # Compare Word (.docx) Documents Studio
    │   └── pdf-compare-excel.html    # Compare Excel & CSV Sheets Studio
    └── (about, services, faq, contact, privacy-policy, terms, cookies, disclaimer, 404).html
```

---

## 2. Categories & Tool Inventory

### 1. Images & Design (`pages/categories/images.html`) — 9 Live Tools
1. **Compress** (`pages/tools/compress.html`) — `js/compress.js`
2. **Resize Image** (`pages/tools/resize.html`) — `js/resize.js`
3. **Convert Image Format** (`pages/tools/convert.html`) — `js/convert.js`
4. **Crop** (`pages/tools/crop.html`)
5. **Remove BG** (`pages/tools/remove-bg.html`) — `js/remove-bg.js`
6. **Cartoonize** (`pages/tools/cartoon.html`)
7. **Enhance Image Quality** (`pages/tools/enhance.html`) — `js/enhance.js`
8. **Filters** (`pages/tools/filters.html`)
9. **Advanced Photo Editor** (`pages/advanced-editor.html`) — `js/editor.js`

### 2. Text Tools (`pages/categories/text.html`) — 4 Live Tools
- **Image to Text (OCR)** (`pages/tools/image-to-text.html`) — `js/image-to-text.js` *(Live)*
- **Smart Text Summarizer** (`pages/tools/text-summarizer.html`) — `js/text-summarizer.js` *(Live)*
- **Text Formatter & Cleaner** (`pages/tools/text-formatter.html`) — `js/text-formatter.js` *(Live)*
- **Text Diff & Compare** (`pages/tools/text-diff.html`) — `js/text-diff.js` *(Live)*

### 3. Smart Studio (AI-Powered) (`pages/categories/ai-design.html`) — 6 Live Tools
- **Passport & Visa Photo Editor** (`pages/tools/passport-photo.html`) — `js/passport-photo.js` *(Live)*
- **Stickers, Memes & Cards Studio** (`pages/tools/sticker-studio.html`) — `js/sticker-studio.js` *(Live — Die-Cut Sticker Maker · Meme & Comic Maker · Greeting & Quote Cards · Store Promo Badges)*
- **Photo to Coloring Page** (`pages/tools/coloring-page.html`) — `js/coloring-page.js` *(Live)*
- **Wallpaper & Pattern Generator** (`pages/tools/wallpaper-generator.html`) — `js/wallpaper-generator.js` *(Live)*
- **Product & Device Mockup Studio** (`pages/tools/mockup-studio.html`) — `js/mockup-studio.js` *(Live)*
- **Smart Photo Collage Maker** (`pages/tools/photo-collage.html`) — `js/photo-collage.js` *(Live)*

### 4. Video & Audio (`pages/categories/media.html`) — 3 Live Tools
- **Pro Video & Reels Studio** (`pages/tools/video-editor.html`) — `js/video-editor.js` *(Live)*
- **Audio Editor Studio** (`pages/tools/audio-trimmer.html`) — `js/audio-trimmer.js` *(Live)*
- **Pro Video Frame Grabber** (`pages/tools/video-frame.html`) — `js/video-frame.js` *(Live)*

### 5. Creators & Social (`pages/categories/creators.html`) — 5 Live Tools
- **YouTube & Social Thumbnail Editor** (`pages/tools/thumbnail-maker.html`) — `js/thumbnail-maker.js` *(Live)*
- **YouTube Thumbnail & Cover Grabber** (`pages/tools/yt-thumbnail.html`) — `js/yt-thumbnail.js` *(Live)*
- **Profile Picture (PFP) Maker** (`pages/tools/profile-picture.html`) — `js/profile-picture.js` *(Live)*
- **Fancy Text Generator** (`pages/tools/fancy-text.html`) — `js/fancy-text.js` *(Live)*
- **Word & Character Counter** (`pages/tools/word-counter.html`) — `js/word-counter.js` *(Live)*

### 6. Business & E-Commerce (`pages/categories/business.html`) — 4 Planned Tools
- WhatsApp Link Generator *(Coming Soon)*
- Invoice & Receipt Generator *(Coming Soon)*
- Instant Resume / CV Builder *(Coming Soon)*
- Cover Letter & Official Letter Builder *(Coming Soon)*

### 7. PDF & Documents (`pages/categories/pdf-utils.html`) — 20 Live + 1 Planned Tool *(48 Live, 8 Coming Soon Sitewide)*
- **Merge, Split & Organize PDF** (`pages/tools/pdf-merge-split.html`) — `js/pdf-merge-split.js` *(Live)*
- **Images & PDF Converter** (`pages/tools/pdf-image-converter.html`) — `js/pdf-image-converter.js` *(Live)*
- **PDF Watermark & Page Numbers** (`pages/tools/pdf-watermark.html`) — `js/pdf-watermark.js` *(Live)*
- **Sign PDF** (`pages/tools/pdf-sign.html`) — `js/pdf-sign.js` *(Live)*
- **Protect & Flatten PDF** (`pages/tools/pdf-protect.html`) — `js/pdf-protect.js` *(Live)*
- **Redact / Blackout Sensitive PDF Data** (`pages/tools/pdf-redact.html`) — `js/pdf-redact.js` *(Live)*
- **Compress PDF** (`pages/tools/pdf-compress.html`) — `js/pdf-compress.js` *(Live)*
- **Sanitize / Remove PDF Metadata** (`pages/tools/pdf-metadata.html`) — `js/pdf-metadata.js` *(Live)*
- **Markdown, Notes & Code to PDF** (`pages/tools/pdf-markdown.html`) — `js/pdf-markdown.js` & `js/pdf-text-engine.js` *(Live)*
- **Resize & Crop PDF** (`pages/tools/pdf-crop-resize.html`) — `js/pdf-crop-resize.js` *(Live)*
- **Repair & Rebuild PDF** (`pages/tools/pdf-repair.html`) — `js/pdf-repair.js` *(Live)*
- **Extract Images & Links from PDF** (`pages/tools/pdf-extract-assets.html`) — `js/pdf-extract-assets.js` *(Live)*
- **Word to PDF** (`pages/tools/pdf-word-to-pdf.html`) — `js/pdf-word-to-pdf.js` & `js/pdf-text-engine.js` *(Live — includes Sample File, Bulk Page Actions, Delete Page, Undo/Redo)*
- **PDF to Word (.docx)** (`pages/tools/pdf-to-word.html`) — `js/pdf-to-word.js` *(Live — includes CTM raster ImageRun extraction & toggle, Sample File, Bulk Page Actions, strict explicit bullet detection, Undo/Redo)*
- **Excel / CSV to PDF** (`pages/tools/pdf-excel-to-pdf.html`) — `js/pdf-excel-to-pdf.js` & `js/pdf-text-engine.js` *(Live — SheetJS .xlsx/.xls/.ods/.csv/.tsv, Arabic CSV decoder, Landscape default, Fit/Split columns, sheet & column filters, 4 table themes, Bulk Page Actions, Delete Page, Undo/Redo, Sample File showcase)*
- **Extract Tables from PDF to Excel / CSV** (`pages/tools/pdf-extract-tables.html`) — `js/pdf-extract-tables.js` & `js/pdf-text-engine.js` *(Live — coordinate table detection, Tight/Standard/Wide sensitivity, editable grid, column toggles, local Tesseract OCR fallback, Bulk Page Actions, Undo/Redo, .xlsx/.csv/Clipboard)*
- **PowerPoint (.pptx) to PDF** (`pages/tools/pdf-ppt-to-pdf.html`) — `js/pdf-ppt-to-pdf.js` *(Live — OOXML .pptx/.ppsx parser, Ink-Saver white background print toggle, 1-Slide vs Handout 2/4/6 layouts, Widescreen 16:9 & A4/Letter/A3/A5/Custom, Bulk Page Actions, Undo/Redo, localized 4-slide Sample .pptx, Merge PDF/ZIP)*
- **PDF to PowerPoint (.pptx)** (`pages/tools/pdf-to-pptx.html`) — `js/pdf-to-pptx.js` *(Live — Editable Text & Images vs Exact Visual Slides, live Slide Preview with Split/Merge Slide & Delete Element, CTM embedded picture extraction, Arabic NFKC + RTL/LTR, 16:9/4:3/Match Page, 3 themes, Bulk Slide Actions, Undo/Redo, bilingual 3-page Sample PDF, JSZip OOXML .pptx/ZIP)*
- **Compare Word (.docx) Documents** (`pages/tools/pdf-compare-word.html`) — `js/pdf-compare-word.js` & `js/pdf-text-engine.js` *(Live — OOXML JSZip+DOMParser document/styles/numbering/header/footer parser, legacy .doc & encrypted .docx guards, multi-level LCS + cell-by-cell table diff, Side-by-Side/Unified views, clickable minimap, 94vh zoom modal, PDF/HTML/TXT/Clipboard export, bilingual Sample .docx)*
- **Compare Excel & CSV Sheets** (`pages/tools/pdf-compare-excel.html`) — `js/pdf-compare-excel.js` *(Live — SheetJS .xlsx/.xls/.ods/.csv/.tsv + Arabic Windows-1256 auto-decoding, encrypted workbook guard, worksheet dropdown selectors, Key Column & Row-by-Row matching, exact numeric +/- delta badges, decimal tolerance < 0.001, Side-by-Side synced grids & Unified Diff Table, clickable minimap, 94vh zoom modal, XLSX/PDF/CSV/HTML/Clipboard export, bilingual Sample .xlsx)*
- Compare PDF Files *(Coming Soon)*

### 8. Utilities (`pages/categories/utilities.html`) — 2 Planned Tools
- Password Generator *(Coming Soon)*
- Pomodoro Focus Timer *(Coming Soon)*

### 9. QR & Barcodes (`pages/categories/barcode.html`) — 1 Live + 1 Planned
- **QR & Barcode Reader** (`pages/qr-reader.html`) — `js/qr-reader.js` *(Live)*
- Custom QR Code Generator *(Coming Soon)*

---

## 3. How to Add & Activate a New Tool

Follow these steps whenever promoting a `"Coming Soon"` tool to a live standalone utility:

1. **Create the Tool Page (`pages/tools/<slug>.html`)**:
   - Include `/assets/cairo.css` and `/css/style.css` in `<head>`.
   - Set `<nav class="breadcrumb">` with `Home` (`../../index.html`), `Tools` (`../../index.html#categories`), `<Category>` (`../categories/<category>.html`), and `<Tool Title>`.
   - Preserve the standardized `.tool-shell` / `.tool-panel` / `.tool-stage` layout (`460px` fixed desktop `.tool-stage-body`, `320px` mobile).
   - Load `/js/main.js` followed by `<script type="module" src="/js/<slug>.js"></script>`.
2. **Create the Tool Module (`js/<slug>.js`)**:
   - Use Vanilla JS (ES Modules) and attach to `window.imgsfix` helpers (`t`, `toast`, `triggerDownload`, `registerEditorBridgeSource` if image-based).
   - Enforce strict file validation, canvas size guards (`16384px` / `64MP`), filename sanitization, `URL.createObjectURL` revocation, and zero unsafe `innerHTML`.
3. **Register I18N Keys & Search Metadata (`js/main.js`)**:
   - Ensure UTF-8 English (`I18N.en`) and Arabic (`I18N.ar`) keys exist for the tool title, description, and UI controls.
   - Update the tool's entry in `TOOLS_REGISTRY` inside `js/main.js`: change `url` to `'pages/tools/<slug>.html'` and `status` to `'live'`.
4. **Activate the Card in `pages/categories/<category>.html`**:
   - Remove `.is-soon` from `.tool-card`, switch `.tool-status-badge` from `is-soon` (`status_soon`) to `is-live` (`status_live`), and add `<a class="btn btn-primary btn-sm" href="../tools/<slug>.html" data-i18n="open_tool">Open Tool</a>`.
   - Update the category meta counter pill (`cat_*_meta` in `js/main.js` and the category page).
5. **Verify Build**:
   - `vite.config.ts` automatically scans `pages/**/*.html`, so run `npm run build` and `tsc --noEmit` to confirm bundling.

---

## 4. Strict Engineering & Security Rules

1. **100% Client-Side PWA**: Zero external APIs, server uploads, tracking scripts, or cloud storage. All processing occurs in-browser via Canvas, Web Workers, WASM, or Web APIs.
2. **Vanilla Stack Only**: Vanilla JavaScript (ES Modules), HTML5, CSS3 variables (`css/style.css`), and Vite. Never introduce React, Vue, Angular, or Tailwind CSS.
3. **XSS & Input Safety**: Always use `textContent` and `document.createElement` / `createElementNS` for dynamic UI rendering. Never pass user-controlled or untrusted strings to `innerHTML`.
4. **Memory & Canvas Hygiene**: Validate file sizes/MIME types/dimensions (`max 50MB / 16,384px / 64MP`), sanitize download filenames, and always revoke `URL.createObjectURL` instances on reload, clear, and `beforeunload`.
5. **Consistent Stage & Bilingual RTL**: Maintain fixed-height `.tool-stage-body`, keep `#btnDownload` directly clickable, preserve `.editor-bridge-bar` for image tools, and support full English (LTR) and Arabic (RTL) switching.

---

## 5. Video & Audio Studio Engine Architecture

### Video Editor (`js/video-editor.js` · `pages/tools/video-editor.html`)
- **360p Background Video Proxy Engine**: Videos exceeding `480px` short-side or `15s` duration are queued asynchronously in a sequential local worker queue using `VideoEncoder` + `mp4-muxer` (`fastStart: 'in-memory'`, `360p` short-side even dimensions, `24fps`, `900kbps`, keyframes every `0.5s`) while showing the non-blocking `#veProxyPill` status badge. Live canvas preview seamlessly swaps to `proxyVideoEl` once ready, while final MP4 export (`exportMode = true`) strictly reads the original full-resolution `videoEl`. Proxy Object URLs and temporary decoder/canvas allocations are cleaned up on clip removal, relink, and reset.
- **Deterministic Scrubbing & Audio-Clock Sync**: Live preview skips drawing unready/seeking frames (`scheduleSeekRepaint`) so fast scrubs never flash stale frames, and active playback locks visual sync to `audioCtx.currentTime` alongside `requestVideoFrameCallback` where supported.
- **Always-Visible Horizontal Timeline Pan (`#vePanRow`)**: Docked cleanly beneath `.ve-tl-stage` (`flex: 0 0 auto`) on both desktop and mobile and active across all zoom levels (`>= 1x`) so creators can pan beyond active clips freely.

### Audio Editor (`js/audio-trimmer.js` · `pages/tools/audio-trimmer.html`)
- **Multi-Layer Track 2 (`state.track2.clips = []`)**: Track 2 holds multiple independent music, SFX, or mic clips with up to 3 stacked sub-lanes computed dynamically on collision. Each clip supports independent `trimIn`/`trimOut`, `timelineStart` drag with cross-track magnetic snapping, edge trim handles, razor split, delete, mute, gain, and fade-in/out curves, while sharing real-time & offline Smart Auto-Ducking driven by Track 1 activity. `.aproj` v2 serialization preserves backwards compatibility with v1 single-clip Track 2 files.
- **Timeline Pan Bar, Seconds Ruler & Compact Header**: `#atPanRow` sits permanently beneath `.ae-timeline-scroll` for horizontal panning at every zoom level (`1x+`), the ruler labels clear seconds ticks (`0s`, `0.5s`, `1s`, `10s`, `60s`, `90s`), and `#atProjectTitle` uses a fixed `90px–150px` ellipsis width so long titles never crowd transport controls.

