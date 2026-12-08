import { exportMarkdownToVectorPdf } from './pdf-text-engine.js';

(function () {
  'use strict';

  var MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB text/code/markdown import guard
  var MAX_CANVAS_DIM = 12000;
  var MAX_CANVAS_PIXELS = 64000000;
  var MAX_HISTORY = 50;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var CODE_FONT_FAMILY = 'ui-monospace, "Cascadia Code", Consolas, monospace';

  var ALLOWED_IMPORT_EXTS = {
    md: '', markdown: '', txt: '',
    js: 'js', mjs: 'js', cjs: 'js',
    ts: 'ts', tsx: 'tsx', jsx: 'jsx',
    py: 'python', html: 'html', htm: 'html',
    css: 'css', scss: 'scss', json: 'json',
    csv: 'csv', xml: 'xml', sql: 'sql',
    sh: 'sh', bash: 'bash',
    java: 'java', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', c: 'c', h: 'c', hpp: 'cpp',
    yml: 'yaml', yaml: 'yaml', log: 'log'
  };

  /* Unified 24-Font Library (12 Arabic + 12 English) */
  var FONT_LIBRARY = [
    { id: 'cairo',      group: 'ar', label: 'Cairo',                family: 'Cairo',                weight: '600', css: '"Cairo", system-ui, sans-serif',               sample: 'مثال' },
    { id: 'tajawal',    group: 'ar', label: 'Tajawal',              family: 'Tajawal',              weight: '600', css: '"Tajawal", "Cairo", sans-serif',               sample: 'مثال' },
    { id: 'changa',     group: 'ar', label: 'Changa',               family: 'Changa',               weight: '600', css: '"Changa", "Cairo", sans-serif',                sample: 'مثال' },
    { id: 'almarai',    group: 'ar', label: 'Almarai',              family: 'Almarai',              weight: '700', css: '"Almarai", "Cairo", sans-serif',               sample: 'مثال' },
    { id: 'ibm_ar',     group: 'ar', label: 'IBM Plex Sans Arabic', family: 'IBM Plex Sans Arabic', weight: '600', css: '"IBM Plex Sans Arabic", "Cairo", sans-serif',  sample: 'مثال' },
    { id: 'readex',     group: 'ar', label: 'Readex Pro',           family: 'Readex Pro',           weight: '600', css: '"Readex Pro", "Cairo", sans-serif',            sample: 'مثال' },
    { id: 'amiri',      group: 'ar', label: 'Amiri',                family: 'Amiri',                weight: '600', css: '"Amiri", "Cairo", serif',                      sample: 'مثال' },
    { id: 'aref_ruqaa', group: 'ar', label: 'Aref Ruqaa',           family: 'Aref Ruqaa',           weight: '700', css: '"Aref Ruqaa", "Amiri", "Cairo", serif',        sample: 'مثال' },
    { id: 'lalezar',    group: 'ar', label: 'Lalezar',              family: 'Lalezar',              weight: '400', css: '"Lalezar", "Cairo", sans-serif',               sample: 'مثال' },
    { id: 'reem_kufi',  group: 'ar', label: 'Reem Kufi',            family: 'Reem Kufi',            weight: '700', css: '"Reem Kufi", "Cairo", sans-serif',             sample: 'مثال' },
    { id: 'el_messiri', group: 'ar', label: 'El Messiri',           family: 'El Messiri',           weight: '700', css: '"El Messiri", "Cairo", sans-serif',            sample: 'مثال' },
    { id: 'lemonada',   group: 'ar', label: 'Lemonada',             family: 'Lemonada',             weight: '600', css: '"Lemonada", "Cairo", sans-serif',              sample: 'مثال' },
    { id: 'impact',     group: 'en', label: 'Impact',               family: 'Impact',               weight: '700', css: 'Impact, "Cairo", sans-serif',                  sample: 'Sample' },
    { id: 'anton',      group: 'en', label: 'Anton',                family: 'Anton',                weight: '400', css: '"Anton", "Cairo", sans-serif',                 sample: 'Sample' },
    { id: 'bebas',      group: 'en', label: 'Bebas Neue',           family: 'Bebas Neue',           weight: '400', css: '"Bebas Neue", "Cairo", sans-serif',            sample: 'Sample' },
    { id: 'montserrat', group: 'en', label: 'Montserrat',           family: 'Montserrat',           weight: '600', css: '"Montserrat", "Cairo", system-ui, sans-serif', sample: 'Sample' },
    { id: 'oswald',     group: 'en', label: 'Oswald',               family: 'Oswald',               weight: '600', css: '"Oswald", "Cairo", sans-serif',                sample: 'Sample' },
    { id: 'poppins',    group: 'en', label: 'Poppins',              family: 'Poppins',              weight: '600', css: '"Poppins", "Cairo", system-ui, sans-serif',    sample: 'Sample' },
    { id: 'roboto',     group: 'en', label: 'Roboto',               family: 'Roboto',               weight: '500', css: '"Roboto", "Cairo", system-ui, sans-serif',     sample: 'Sample' },
    { id: 'luckiest',   group: 'en', label: 'Luckiest Guy',         family: 'Luckiest Guy',         weight: '400', css: '"Luckiest Guy", "Cairo", sans-serif',          sample: 'Sample' },
    { id: 'bangers',    group: 'en', label: 'Bangers',              family: 'Bangers',              weight: '400', css: '"Bangers", "Cairo", sans-serif',               sample: 'Sample' },
    { id: 'playfair',   group: 'en', label: 'Playfair Display',     family: 'Playfair Display',     weight: '700', css: '"Playfair Display", Georgia, "Cairo", serif',  sample: 'Sample' },
    { id: 'pacifico',   group: 'en', label: 'Pacifico',             family: 'Pacifico',             weight: '400', css: '"Pacifico", Georgia, "Cairo", cursive',        sample: 'Sample' },
    { id: 'marker',     group: 'en', label: 'Permanent Marker',     family: 'Permanent Marker',     weight: '400', css: '"Permanent Marker", "Cairo", cursive',         sample: 'Sample' }
  ];

  var THEMES = {
    classic: {
      id: 'classic',
      paperBg: '#ffffff',
      text: '#0f172a',
      muted: '#475569',
      accent: '#1a5fff',
      border: '#cbd5e1',
      quoteBg: 'rgba(26, 95, 255, 0.06)',
      thBg: 'rgba(26, 95, 255, 0.08)',
      codeBg: '#0f172a',
      codeFg: '#e2e8f0',
      codeBorder: '#1e293b',
      codeGutterFg: 'rgba(148, 163, 184, 0.72)',
      codeGutterBorder: 'rgba(148, 163, 184, 0.22)',
      inlineCodeBg: 'rgba(15, 23, 42, 0.08)',
      inlineCodeFg: '#0f172a'
    },
    academic: {
      id: 'academic',
      paperBg: '#ffffff',
      text: '#1e293b',
      muted: '#475569',
      accent: '#0f3460',
      border: '#cbd5e1',
      quoteBg: '#f1f5f9',
      thBg: 'rgba(15, 52, 96, 0.09)',
      codeBg: '#f8fafc',
      codeFg: '#1e293b',
      codeBorder: '#cbd5e1',
      codeGutterFg: '#64748b',
      codeGutterBorder: '#cbd5e1',
      inlineCodeBg: '#e2e8f0',
      inlineCodeFg: '#0f172a'
    },
    warm: {
      id: 'warm',
      paperBg: '#fbf6ec',
      text: '#292524',
      muted: '#57534e',
      accent: '#9a3412',
      border: '#dfd3bc',
      quoteBg: 'rgba(154, 52, 18, 0.07)',
      thBg: 'rgba(154, 52, 18, 0.09)',
      codeBg: '#292524',
      codeFg: '#f5f5f4',
      codeBorder: '#44403c',
      codeGutterFg: 'rgba(214, 211, 209, 0.68)',
      codeGutterBorder: 'rgba(214, 211, 209, 0.2)',
      inlineCodeBg: 'rgba(120, 53, 15, 0.1)',
      inlineCodeFg: '#7c2d12'
    },
    darkcode: {
      id: 'darkcode',
      paperBg: '#0f172a',
      text: '#e2e8f0',
      muted: '#94a3b8',
      accent: '#38bdf8',
      border: '#334155',
      quoteBg: 'rgba(56, 189, 248, 0.09)',
      thBg: 'rgba(56, 189, 248, 0.14)',
      codeBg: '#020617',
      codeFg: '#f1f5f9',
      codeBorder: '#1e293b',
      codeGutterFg: 'rgba(148, 163, 184, 0.72)',
      codeGutterBorder: 'rgba(148, 163, 184, 0.22)',
      inlineCodeBg: 'rgba(56, 189, 248, 0.16)',
      inlineCodeFg: '#7dd3fc'
    }
  };

  var PAPER_SIZES = {
    a4:     { pxW: 794, pxH: 1123, ptW: 595.28, ptH: 841.89 },
    letter: { pxW: 816, pxH: 1056, ptW: 612,    ptH: 792 }
  };

  var MARGINS_PX = {
    narrow: 45, // ~12mm at 96 DPI
    medium: 76, // ~20mm at 96 DPI
    wide: 106   // ~28mm at 96 DPI
  };

  var LINE_HEIGHTS = {
    compact: 1.38,
    normal: 1.62,
    relaxed: 1.9
  };

  var CODE_KEYWORDS = new Set([
    'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'switch', 'case',
    'break', 'continue', 'import', 'from', 'export', 'default', 'class', 'extends', 'new', 'try',
    'catch', 'finally', 'throw', 'async', 'await', 'def', 'elif', 'lambda', 'with', 'as', 'in',
    'not', 'and', 'or', 'true', 'false', 'null', 'undefined', 'None', 'True', 'False', 'SELECT',
    'FROM', 'WHERE', 'JOIN', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE',
    'TABLE', 'public', 'private', 'protected', 'static', 'void', 'int', 'float', 'double', 'char',
    'string', 'boolean', 'struct', 'enum', 'namespace', 'include', 'important'
  ]);

  /* ----- Helpers: API, Translation, Sanitization, Cleanup ----- */
  function api() {
    return window.imgsfix || null;
  }

  function tr(key, fallback) {
    var a = api();
    if (a && typeof a.t === 'function') {
      var val = a.t(key);
      if (val && val !== key) return val;
    }
    return fallback !== undefined ? fallback : key;
  }

  function showToast(msg, type) {
    var a = api();
    if (a && typeof a.toast === 'function') {
      a.toast(msg, type);
    }
  }

  function isAr() {
    var a = api();
    return a ? a.lang === 'ar' : document.documentElement.lang === 'ar';
  }

  function safeStorageGet(key) {
    try {
      return window.localStorage ? window.localStorage.getItem(key) : null;
    } catch (_e) {
      return null;
    }
  }

  function safeStorageSet(key, val) {
    try {
      if (window.localStorage) window.localStorage.setItem(key, String(val));
    } catch (_e) {}
  }

  function sanitizeFilename(raw, fallback) {
    var base = String(raw || fallback || 'markdown-document')
      .replace(/\.pdf$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/\.\.+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'markdown-document';
  }

  function isSafeHttpUrl(rawUrl) {
    var s = String(rawUrl || '').trim();
    if (!s) return null;
    try {
      var parsed = new URL(s);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href;
      }
    } catch (_e) {}
    return null;
  }

  function toArabicIndic(n) {
    var map = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    return String(n).replace(/\d/g, function (d) {
      return map[Number(d)];
    });
  }

  function detectParagraphDir(text) {
    if (state.dir !== 'auto') return state.dir;
    var s = String(text || '');
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if ((code >= 0x0600 && code <= 0x06FF) || (code >= 0x0750 && code <= 0x077F) || (code >= 0x08A0 && code <= 0x08FF) || (code >= 0x0590 && code <= 0x05FF)) {
        return 'rtl';
      }
      if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
        return 'ltr';
      }
    }
    return isAr() ? 'rtl' : 'ltr';
  }

  function getFontObj(id) {
    for (var i = 0; i < FONT_LIBRARY.length; i++) {
      if (FONT_LIBRARY[i].id === id) return FONT_LIBRARY[i];
    }
    return FONT_LIBRARY[0];
  }

  function zeroCanvas(c) {
    if (!c) return;
    c.width = 0;
    c.height = 0;
  }

  var activeObjectUrls = new Set();

  function trackObjectUrl(blob) {
    var url = URL.createObjectURL(blob);
    activeObjectUrls.add(url);
    return url;
  }

  function releaseObjectUrl(url) {
    if (!url) return;
    activeObjectUrls.delete(url);
    try { URL.revokeObjectURL(url); } catch (_e) {}
  }

  function revokeAllObjectUrls() {
    activeObjectUrls.forEach(function (url) {
      try { URL.revokeObjectURL(url); } catch (_e) {}
    });
    activeObjectUrls.clear();
  }

  function yieldUiThread() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  function createSvgIcon(paths, size) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    var px = String(size || 15);
    svg.setAttribute('width', px);
    svg.setAttribute('height', px);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < paths.length; i++) {
      var p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', paths[i]);
      svg.appendChild(p);
    }
    return svg;
  }

  var ICONS = {
    zoom: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.3-4.3', 'M11 8v6', 'M8 11h6']
  };

  /* ----- Default Sample Templates ----- */
  var SAMPLE_EN = [
    '# Project Brief & Study Summary',
    '',
    'This document turns **plain notes**, *formatted Markdown*, checklists, tables, and `code blocks` into crisp A4 or US Letter PDFs **100% locally in your browser**.',
    'Intentional line breaks stay intact across paragraphs and notes.',
    '',
    '> Zero uploads, zero tracking, and instant bilingual Arabic/English formatting.',
    '> Multi-line blockquotes also preserve every single line break cleanly.',
    '',
    '## Key Action Checklist',
    '',
    '- [x] Review quarterly budget and privacy rules',
    '- [x] Highlight headings, **important terms**, and ~~old numbers~~',
    '- [ ] Export clean handout PDF for the team',
    '',
    '### Schedule Overview',
    '',
    '| Milestone | Owner | Status |',
    '| --- | --- | --- |',
    '| Draft Notes | Product Team | Ready |',
    '| Bilingual Review | Localization | Approved |',
    '| Final Print PDF | Browser Export | Done |',
    '',
    '```js',
    '// 100% Client-Side PDF Helper',
    'function greet(name) {',
    '  const label = "Private by design";',
    '',
    '  return `${label}: ${name}`;',
    '}',
    '```',
    '',
    '---page---',
    '',
    '# صفحة ثانية — ملاحظات ثنائية اللغة',
    '',
    'يمكنك كتابة الفقرات **بالعربية** أو الإنجليزية داخل نفس المستند مع ضبط الاتجاه التلقائي لكل فقرة وفواصل صفحات يدوية عبر `---page---`.',
    '',
    '- تنظيم العناوين والقوائم المرقّمة والمنقّطة بضغطة واحدة',
    '- اختيار الثيم المناسب للطباعة أو المذاكرة أو الأكواد البرمجية',
    '- إضافة أرقام الصفحات والترويسة الاختيارية تلقائياً'
  ].join('\n');

  var SAMPLE_AR = [
    '# ملخص المشروع وملاحظات الدراسة',
    '',
    'تحوّل هذه الأداة **الملاحظات العادية** ونصوص *Markdown* وقوائم المهام والجداول و`الأكواد البرمجية` إلى ملفات PDF واضحة مقاس A4 أو Letter **محلياً 100% داخل المتصفح**.',
    'كما تحافظ على فواصل الأسطر المقصودة داخل الفقرات والملاحظات دون دمجها.',
    '',
    '> خصوصية كاملة دون رفع أي ملف إلى الإنترنت، مع دعم تلقائي للعربية والإنجليزية معاً.',
    '> وتحتفظ الاقتباسات متعددة الأسطر بكل سطر منفصل وبوضوح تام.',
    '',
    '## قائمة المهام الأساسية',
    '',
    '- [x] مراجعة المسودة النهائية وتنسيق العناوين',
    '- [x] تمييز **النقاط المهمة** وشطب ~~الملاحظات الملغاة~~',
    '- [ ] حفظ نسخة PDF جاهزة للطباعة والمشاركة',
    '',
    '### جدول المتابعة',
    '',
    '| المرحلة | المسؤول | الحالة |',
    '| --- | --- | --- |',
    '| كتابة الملاحظات | فريق المحتوى | مكتمل |',
    '| المراجعة اللغوية | التحرير | معتمد |',
    '| التصدير النهائي | المتصفح محلياً | جاهز |',
    '',
    '```js',
    '// دالة سريعة لتجهيز الملخص',
    'function formatSummary(title, count) {',
    '  const status = "جاهز للطباعة";',
    '',
    '  return `${title} (${count}): ${status}`;',
    '}',
    '```',
    '',
    '---page---',
    '',
    '# Page 2 — Bilingual Notes & Code Support',
    '',
    'With **Auto Direction** active, English paragraphs automatically align left-to-right while Arabic paragraphs stay right-to-left on the exact same PDF sheet.',
    '',
    '1. One-click toolbar buttons for **Bold**, Headings, Tables, and Page Breaks',
    '2. Four built-in document themes including **Warm Study Note** and **Dark Code**',
    '3. Crisp 300 DPI PDF download with optional top header and page numbering'
  ].join('\n');

  /* ----- DOM References ----- */
  var dom = {
    shell: document.getElementById('pmkShell'),
    fileInput: document.getElementById('pmkFileInput'),
    btnImport: document.getElementById('btnPmkImport'),
    btnSample: document.getElementById('btnPmkSample'),
    btnUndo: document.getElementById('btnPmkUndo'),
    btnRedo: document.getElementById('btnPmkRedo'),
    btnClear: document.getElementById('btnPmkClear'),
    fmtBar: document.getElementById('pmkFmtBar'),
    editorDrop: document.getElementById('pmkEditorDrop'),
    textarea: document.getElementById('pmkTextarea'),
    statWords: document.getElementById('pmkStatWords'),
    statChars: document.getElementById('pmkStatChars'),
    statPages: document.getElementById('pmkStatPages'),

    btnMobViewEditor: document.getElementById('btnPmkMobViewEditor'),
    btnMobViewPreview: document.getElementById('btnPmkMobViewPreview'),

    previewCount: document.getElementById('pmkPreviewCount'),
    previewZoom: document.getElementById('pmkPreviewZoom'),
    btnOpenModal: document.getElementById('btnPmkOpenModal'),
    previewScroll: document.getElementById('pmkPreviewScroll'),
    pagesHost: document.getElementById('pmkPagesHost'),
    measureStage: document.getElementById('pmkMeasureStage'),

    dock: document.getElementById('pmkDock'),
    btnDockToggle: document.getElementById('btnPmkDockToggle'),
    btnSheetClose: document.getElementById('btnPmkSheetClose'),
    topMobDownload: document.getElementById('btnPmkTopMobDownload'),
    btnTabStyle: document.getElementById('btnPmkTabStyle'),
    btnTabPage: document.getElementById('btnPmkTabPage'),
    paneStyle: document.getElementById('pmkPaneStyle'),
    panePage: document.getElementById('pmkPanePage'),

    themeGrid: document.getElementById('pmkThemeGrid'),
    dirSwitch: document.getElementById('pmkDirSwitch'),
    selFont: document.getElementById('selPmkFont'),
    rngFontSize: document.getElementById('rngPmkFontSize'),
    valFontSize: document.getElementById('valPmkFontSize'),
    spacingSwitch: document.getElementById('pmkSpacingSwitch'),
    chkCodeLines: document.getElementById('chkPmkCodeLines'),

    paperSwitch: document.getElementById('pmkPaperSwitch'),
    orientSwitch: document.getElementById('pmkOrientSwitch'),
    marginSwitch: document.getElementById('pmkMarginSwitch'),
    inpHeader: document.getElementById('inpPmkHeader'),
    btnClearHeader: document.getElementById('btnPmkClearHeader'),
    chkPageNums: document.getElementById('chkPmkPageNums'),

    inpOutName: document.getElementById('inpPmkOutName'),
    progressBox: document.getElementById('pmkProgressBox'),
    progressText: document.getElementById('pmkProgressText'),
    progressFill: document.getElementById('pmkProgressFill'),
    btnCancel: document.getElementById('btnPmkCancel'),
    btnDownload: document.getElementById('btnPmkDownload'),

    mobImport: document.getElementById('btnPmkMobImport'),
    mobUndo: document.getElementById('btnPmkMobUndo'),
    mobDownload: document.getElementById('btnPmkMobDownload'),

    modal: document.getElementById('pmkPreviewModal'),
    modalTitle: document.getElementById('pmkModalTitle'),
    modalBody: document.getElementById('pmkModalBody'),
    modalStage: document.getElementById('pmkModalStage'),
    modalCanvas: document.getElementById('pmkModalCanvas'),
    modalCounter: document.getElementById('pmkModalCounter'),
    btnModalZoomOut: document.getElementById('btnPmkModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPmkModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPmkModalZoomIn'),
    btnModalClose: document.getElementById('btnPmkModalClose'),
    btnModalPrev: document.getElementById('btnPmkModalPrev'),
    btnModalNext: document.getElementById('btnPmkModalNext')
  };

  /* ----- Workspace State ----- */
  var state = {
    text: '',
    activeTab: 'style',
    themeId: 'classic',
    dir: 'auto',
    fontId: 'cairo',
    fontSize: 15,
    spacing: 'normal',
    paper: 'a4',
    orient: 'portrait',
    margin: 'medium',
    headerText: '',
    pageNums: true,
    codeLineNumbers: true,
    previewZoom: 1,
    mobView: 'editor',
    outNameEdited: false,
    isBusy: false,
    cancelExport: false,

    pages: [],
    modalOpen: false,
    modalPageIdx: 0,
    modalZoomMode: 'fit',
    modalZoomScale: 1
  };

  var undoStack = [];
  var redoStack = [];
  var renderTimer = null;
  var scrollHydrateTimer = null;
  var measureCanvasEl = null;
  var measureCtx = null;

  function getMeasureCtx() {
    if (!measureCtx) {
      measureCanvasEl = document.createElement('canvas');
      measureCanvasEl.width = 16;
      measureCanvasEl.height = 16;
      measureCtx = measureCanvasEl.getContext('2d');
    }
    return measureCtx;
  }

  /* ----- Safe Undo / Redo History ----- */
  function captureSnapshot(overrideText, overrideLines) {
    return {
      text: String(overrideText !== undefined ? overrideText : state.text),
      codeLineNumbers: overrideLines !== undefined ? Boolean(overrideLines) : Boolean(state.codeLineNumbers)
    };
  }

  function snapshotsEqual(a, b) {
    return Boolean(a && b && a.text === b.text && Boolean(a.codeLineNumbers) === Boolean(b.codeLineNumbers));
  }

  function applySnapshot(snap) {
    if (!snap) return;
    state.text = snap.text;
    state.codeLineNumbers = Boolean(snap.codeLineNumbers);
    safeStorageSet('imgsfix_pmk_code_lines', state.codeLineNumbers ? '1' : '0');
    if (dom.textarea) dom.textarea.value = state.text;
    syncControlsFromState();
  }

  function pushUndo(prevArg) {
    var snapshot = (prevArg && typeof prevArg === 'object')
      ? captureSnapshot(prevArg.text, prevArg.codeLineNumbers)
      : captureSnapshot(prevArg, state.codeLineNumbers);
    if (undoStack.length && snapshotsEqual(undoStack[undoStack.length - 1], snapshot)) return;
    undoStack.push(snapshot);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    var hasUndo = undoStack.length > 0 && !state.isBusy;
    var hasRedo = redoStack.length > 0 && !state.isBusy;
    if (dom.btnUndo) dom.btnUndo.disabled = !hasUndo;
    if (dom.btnRedo) dom.btnRedo.disabled = !hasRedo;
    if (dom.mobUndo) dom.mobUndo.disabled = !hasUndo;
  }

  function performUndo() {
    if (!undoStack.length || state.isBusy) return;
    redoStack.push(captureSnapshot());
    applySnapshot(undoStack.pop());
    updateHistoryButtons();
    schedulePreviewRender(true);
  }

  function performRedo() {
    if (!redoStack.length || state.isBusy) return;
    undoStack.push(captureSnapshot());
    applySnapshot(redoStack.pop());
    updateHistoryButtons();
    schedulePreviewRender(true);
  }

  /* ----- Font Population & Preloading ----- */
  function populateFontSelect() {
    if (!dom.selFont) return;
    while (dom.selFont.firstChild) dom.selFont.removeChild(dom.selFont.firstChild);

    var grpAr = document.createElement('optgroup');
    grpAr.label = isAr() ? 'خطوط عربية (12)' : 'Arabic Fonts (12)';
    var grpEn = document.createElement('optgroup');
    grpEn.label = isAr() ? 'خطوط إنجليزية (12)' : 'English Fonts (12)';

    for (var i = 0; i < FONT_LIBRARY.length; i++) {
      var f = FONT_LIBRARY[i];
      var opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = f.label + ' — ' + f.sample;
      opt.style.fontFamily = f.css;
      if (f.id === state.fontId) opt.selected = true;
      if (f.group === 'ar') grpAr.appendChild(opt);
      else grpEn.appendChild(opt);
    }

    dom.selFont.appendChild(grpAr);
    dom.selFont.appendChild(grpEn);
    dom.selFont.value = state.fontId;
  }

  /* ----- Safe Inline Markdown Tokenizer (Safe DOM Node Construction Only) ----- */
  function tokenizeInline(text) {
    var src = String(text || '');
    if (!src) return [{ kind: 'text', text: '' }];
    var tokens = [];
    var re = /(`[^`\n]+`|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_|~~[^~\n]+~~|\[[^\]\n]+\]\([^\s)]+\))/g;
    var lastIdx = 0;
    var match;

    while ((match = re.exec(src)) !== null) {
      if (match.index > lastIdx) {
        tokens.push({ kind: 'text', text: src.slice(lastIdx, match.index) });
      }
      var seg = match[0];
      if (seg.charAt(0) === '`') {
        tokens.push({ kind: 'code', text: seg.slice(1, -1) });
      } else if (seg.slice(0, 3) === '***') {
        tokens.push({ kind: 'bolditalic', text: seg.slice(3, -3) });
      } else if (seg.slice(0, 2) === '**' || seg.slice(0, 2) === '__') {
        tokens.push({ kind: 'bold', text: seg.slice(2, -2) });
      } else if (seg.slice(0, 2) === '~~') {
        tokens.push({ kind: 'strike', text: seg.slice(2, -2) });
      } else if (seg.charAt(0) === '*' || seg.charAt(0) === '_') {
        tokens.push({ kind: 'italic', text: seg.slice(1, -1) });
      } else if (seg.charAt(0) === '[') {
        var splitIdx = seg.indexOf('](');
        var label = seg.slice(1, splitIdx);
        var url = seg.slice(splitIdx + 2, -1);
        var safeUrl = isSafeHttpUrl(url);
        tokens.push({ kind: safeUrl ? 'link' : 'text', text: label, url: safeUrl });
      }
      lastIdx = re.lastIndex;
    }

    if (lastIdx < src.length) {
      tokens.push({ kind: 'text', text: src.slice(lastIdx) });
    }
    if (!tokens.length) {
      tokens.push({ kind: 'text', text: src });
    }
    return tokens;
  }

  /* ----- Safe Code Syntax Tokenizer (Preserves Every Character & Space Verbatim) ----- */
  function tokenizeCodeLine(line, commentState) {
    var src = String(line !== undefined && line !== null ? line : '');
    if (!src) return [];

    // Handle active multi-line /* ... */ block comments cleanly
    if (commentState && commentState.inBlock) {
      var closePos = src.indexOf('*/');
      if (closePos === -1) {
        return [{ type: 'cmt', text: src }];
      }
      commentState.inBlock = false;
      var cmtPart = src.slice(0, closePos + 2);
      var restPart = src.slice(closePos + 2);
      var restTokens = restPart ? tokenizeCodeLine(restPart, commentState) : [];
      return [{ type: 'cmt', text: cmtPart }].concat(restTokens);
    }

    var out = [];
    var trimmed = src.trim();
    if (trimmed.indexOf('//') === 0 || trimmed.indexOf('#') === 0 || trimmed.indexOf('-- ') === 0) {
      return [{ type: 'cmt', text: src }];
    }

    var re = /(\/\*[\s\S]*?\*\/|\/\*[\s\S]*$|"(\\.|[^"\\])*"|'(\\.|[^'\\])*'|`(\\.|[^`\\])*`|\/\/.*$|@[A-Za-z-]+|#[0-9A-Fa-f]{3,8}\b|--[A-Za-z0-9_-]+|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|ms|s)?\b|\b[A-Za-z_][A-Za-z0-9_-]*\b)/g;
    var last = 0;
    var m;
    while ((m = re.exec(src)) !== null) {
      if (m.index > last) {
        out.push({ type: 'plain', text: src.slice(last, m.index) });
      }
      var tok = m[0];
      if (tok.indexOf('/*') === 0) {
        if (tok.slice(-2) !== '*/' && commentState) commentState.inBlock = true;
        out.push({ type: 'cmt', text: tok });
      } else if (tok.indexOf('//') === 0) {
        out.push({ type: 'cmt', text: tok });
      } else if (tok.charAt(0) === '"' || tok.charAt(0) === '\'' || tok.charAt(0) === '`') {
        out.push({ type: 'str', text: tok });
      } else if (tok.charAt(0) === '@' || tok.indexOf('--') === 0) {
        out.push({ type: 'kw', text: tok });
      } else if (tok.charAt(0) === '#' || /^\d/.test(tok)) {
        out.push({ type: 'num', text: tok });
      } else if (CODE_KEYWORDS.has(tok)) {
        out.push({ type: 'kw', text: tok });
      } else {
        out.push({ type: 'plain', text: tok });
      }
      last = re.lastIndex;
    }
    if (last < src.length) {
      out.push({ type: 'plain', text: src.slice(last) });
    }
    return out;
  }

  /* ----- Safe Block Markdown Parser ----- */
  function parseTableRow(line) {
    var s = line.trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
    return s.split('|').map(function (c) { return c.trim(); });
  }

  function isTableSeparator(line) {
    var trimmed = line.trim();
    return /^\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed) || /^\|?\s*:?-{2,}:?\s*\|?$/.test(trimmed);
  }

      // Smart Duplicate-Number Guard: detect and strip consistent editor-copied gutter prefixes (e.g. "1 | ...", "12: ...", sequential "12  ...")
  function stripDuplicateCodeLineNumbers(rawLines) {
    var nonEmptyCount = 0;
    for (var k = 0; k < rawLines.length; k++) {
      if (/\S/.test(rawLines[k])) nonEmptyCount++;
    }
    if (nonEmptyCount < 2) return rawLines;

    var patterns = [
      { kind: 'pipe', re: /^\s*(\d+)\s*\|\s?(.*)$/ },
      { kind: 'colon', re: /^\s*(\d+):\s+(.*)$/ },
      { kind: 'spaces', re: /^\s*(\d+)\s{2,}(.*)$/ }
    ];

    for (var p = 0; p < patterns.length; p++) {
      var spec = patterns[p];
      var nums = [];
      var stripped = [];
      var matchedCount = 0;
      var mismatch = false;

      for (var i = 0; i < rawLines.length; i++) {
        var ln = rawLines[i];
        if (!/\S/.test(ln)) {
          stripped.push('');
          continue;
        }
        var m = ln.match(spec.re);
        if (!m) {
          mismatch = true;
          break;
        }
        matchedCount++;
        nums.push(parseInt(m[1], 10));
        stripped.push(m[2]);
      }

      if (mismatch || matchedCount < 2 || matchedCount !== nonEmptyCount) continue;

      var strictPlusOne = 0;
      var validAsc = true;
      for (var n = 1; n < nums.length; n++) {
        var diff = nums[n] - nums[n - 1];
        if (diff <= 0 || diff > 4) {
          validAsc = false;
          break;
        }
        if (diff === 1) strictPlusOne++;
      }
      if (!validAsc) continue;

      if (spec.kind !== 'pipe') {
        var minSequential = Math.max(1, Math.floor((nums.length - 1) * 0.7));
        if (strictPlusOne < minSequential) continue;
      }

      return stripped;
    }

    return rawLines;
  }

  function parseMarkdownBlocks(rawText) {
    var lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
    var blocks = [];
    var i = 0;
    var pendingBreakLine = -1;

    while (i < lines.length) {
      var line = lines[i];
      var trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Explicit manual page break: ---page--- or \pagebreak
      if (/^(?:---page---|\\pagebreak)$/i.test(trimmed)) {
        pendingBreakLine = i;
        blocks.push({ type: 'pagebreak', srcLine: i });
        i++;
        continue;
      }

      var blockStartLine = i;
      var breakAbove = pendingBreakLine;
      pendingBreakLine = -1;

      // Fenced Code Block (``` or ````), preserving EVERY newline, blank line, and leading whitespace
      var fenceMatch = trimmed.match(/^(`{3,})\s*([A-Za-z0-9_+.-]*)$/);
      if (fenceMatch) {
        var fenceToken = fenceMatch[1];
        var lang = fenceMatch[2] || 'code';
        var rawCodeLines = [];
        i++;
        while (i < lines.length) {
          var clRaw = lines[i];
          var clTrim = clRaw.trim();
          if (clTrim.indexOf(fenceToken) === 0 && /^`+$/.test(clTrim) && clTrim.length >= fenceToken.length) {
            i++;
            break;
          }
          // Expand tabs consistently for exact DOM <-> Canvas fidelity while keeping leading spaces verbatim
          rawCodeLines.push(clRaw.replace(/\t/g, '    '));
          i++;
        }

        var cleanedCodeLines = state.codeLineNumbers ? stripDuplicateCodeLineNumbers(rawCodeLines) : rawCodeLines;
        var codeLines = [];
        var cmtState = { inBlock: false };
        for (var ci = 0; ci < cleanedCodeLines.length; ci++) {
          var expanded = cleanedCodeLines[ci];
          codeLines.push({
            text: expanded,
            tokens: tokenizeCodeLine(expanded, cmtState),
            lineNum: ci + 1
          });
        }
        if (!codeLines.length) {
          codeLines.push({ text: '', tokens: [], lineNum: 1 });
        }
        blocks.push({
          type: 'code',
          lang: lang,
          lines: codeLines,
          lineDigits: Math.max(2, String(codeLines.length).length),
          srcLine: blockStartLine,
          breakLineAbove: breakAbove
        });
        continue;
      }

      // Horizontal divider (---, ***, ___)
      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        blocks.push({ type: 'hr', srcLine: blockStartLine, breakLineAbove: breakAbove });
        i++;
        continue;
      }

      // Heading (#, ##, ###, ...)
      var hMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (hMatch) {
        var lvl = Math.min(3, hMatch[1].length);
        var hText = hMatch[2].trim();
        blocks.push({
          type: 'heading',
          level: lvl,
          lines: [{ text: hText, runs: tokenizeInline(hText), dir: detectParagraphDir(hText) }],
          dir: detectParagraphDir(hText),
          srcLine: blockStartLine,
          breakLineAbove: breakAbove
        });
        i++;
        continue;
      }

      // Table (header + separator + rows)
      if (trimmed.indexOf('|') !== -1 && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        var headers = parseTableRow(lines[i]);
        var rows = [];
        i += 2;
        while (i < lines.length && lines[i].trim() && lines[i].indexOf('|') !== -1) {
          if (/^---page---$/i.test(lines[i].trim())) break;
          rows.push(parseTableRow(lines[i]));
          i++;
        }
        var colCount = headers.length;
        for (var r = 0; r < rows.length; r++) {
          if (rows[r].length > colCount) colCount = rows[r].length;
        }
        while (headers.length < colCount) headers.push('');
        for (var r2 = 0; r2 < rows.length; r2++) {
          while (rows[r2].length < colCount) rows[r2].push('');
        }
        blocks.push({
          type: 'table',
          headers: headers,
          rows: rows,
          dir: detectParagraphDir(headers.join(' ')),
          srcLine: blockStartLine,
          breakLineAbove: breakAbove
        });
        continue;
      }

      // Blockquote (> ...) preserving intentional line breaks
      if (/^>\s?/.test(trimmed)) {
        var qLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
          var qContent = lines[i].replace(/^\s*>\s?/, '').replace(/\s+$/, '');
          qLines.push({
            text: qContent,
            runs: tokenizeInline(qContent),
            dir: detectParagraphDir(qContent)
          });
          i++;
        }
        var qSample = qLines.map(function (ql) { return ql.text; }).join('\n');
        blocks.push({
          type: 'quote',
          lines: qLines,
          dir: detectParagraphDir(qSample),
          srcLine: blockStartLine,
          breakLineAbove: breakAbove
        });
        continue;
      }

      // Task Checklist (- [ ] / - [x] / * [ ])
      if (/^[-*+]\s+\[([ xX])\]\s+/.test(trimmed)) {
        var taskItems = [];
        while (i < lines.length) {
          var tm = lines[i].trim().match(/^[-*+]\s+\[([ xX])\]\s+(.+)$/);
          if (!tm) break;
          taskItems.push({
            checked: tm[1].toLowerCase() === 'x',
            text: tm[2],
            runs: tokenizeInline(tm[2]),
            dir: detectParagraphDir(tm[2])
          });
          i++;
        }
        blocks.push({ type: 'tasklist', items: taskItems, srcLine: blockStartLine, breakLineAbove: breakAbove });
        continue;
      }

      // Unordered List (- / * / +)
      if (/^[-*+]\s+/.test(trimmed)) {
        var ulItems = [];
        while (i < lines.length) {
          var um = lines[i].trim().match(/^[-*+]\s+(.+)$/);
          if (!um || /^\[([ xX])\]\s+/.test(um[1])) break;
          ulItems.push({
            text: um[1],
            runs: tokenizeInline(um[1]),
            dir: detectParagraphDir(um[1])
          });
          i++;
        }
        blocks.push({ type: 'ul', items: ulItems, srcLine: blockStartLine, breakLineAbove: breakAbove });
        continue;
      }

      // Ordered List (1. / 2. ...)
      if (/^\d+[.)]\s+/.test(trimmed)) {
        var olItems = [];
        while (i < lines.length) {
          var om = lines[i].trim().match(/^\d+[.)]\s+(.+)$/);
          if (!om) break;
          olItems.push({
            text: om[1],
            runs: tokenizeInline(om[1]),
            dir: detectParagraphDir(om[1])
          });
          i++;
        }
        blocks.push({ type: 'ol', items: olItems, srcLine: blockStartLine, breakLineAbove: breakAbove });
        continue;
      }

      // Paragraph / Plain Text preserving intentional \n line breaks and leading indentation
      var pFirst = line.replace(/\t/g, '    ').replace(/\s+$/, '');
      var pLines = [{
        text: pFirst,
        runs: tokenizeInline(pFirst),
        dir: detectParagraphDir(pFirst)
      }];
      i++;
      while (i < lines.length) {
        var rawNext = lines[i];
        var nxt = rawNext.trim();
        if (!nxt) break;
        if (
          /^(?:---page---|\\pagebreak|`{3,}|-{3,}|\*{3,}|_{3,}|#{1,6}\s|>\s?|[-*+]\s|\d+[.)]\s)/.test(nxt) ||
          (nxt.indexOf('|') !== -1 && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
        ) {
          break;
        }
        var pClean = rawNext.replace(/\t/g, '    ').replace(/\s+$/, '');
        pLines.push({
          text: pClean,
          runs: tokenizeInline(pClean),
          dir: detectParagraphDir(pClean)
        });
        i++;
      }
      var pSample = pLines.map(function (pl) { return pl.text; }).join('\n');
      blocks.push({
        type: 'paragraph',
        lines: pLines,
        dir: detectParagraphDir(pSample),
        srcLine: blockStartLine,
        breakLineAbove: breakAbove
      });
    }

    return blocks;
  }

  /* ----- Unified Canvas Line Wrapping (100% Consistent Across Pagination & Export) ----- */
  function buildFontStr(fontObj, px, isBold, isItalic, isCode) {
    if (isCode) {
      return '500 ' + (px * 0.88).toFixed(2) + 'px ' + CODE_FONT_FAMILY;
    }
    return (isItalic ? 'italic ' : '') + (isBold ? '700 ' : '400 ') + px.toFixed(2) + 'px ' + fontObj.css;
  }

  function wrapPlainPreserveSpaces(ctx, text, maxW, fontStr) {
    var src = String(text !== undefined && text !== null ? text : '');
    if (!src) return [''];
    ctx.font = fontStr;
    if (ctx.measureText(src).width <= maxW) return [src];

    var tokens = src.split(/(\s+)/);
    var out = [];
    var current = '';

    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (!tok) continue;
      var cand = current + tok;
      if (current && ctx.measureText(cand).width > maxW) {
        out.push(current);
        current = /^\s+$/.test(tok) && out.length > 0 ? '' : tok;
        while (current && ctx.measureText(current).width > maxW && current.length > 1) {
          var cut = Math.max(1, Math.floor((maxW / ctx.measureText(current).width) * current.length));
          out.push(current.slice(0, cut));
          current = current.slice(cut);
        }
      } else {
        current = cand;
      }
    }
    if (current || !out.length) {
      out.push(current);
    }
    return out;
  }

  function wrapRunsLine(ctx, runs, dir, maxW, fontObj, basePx, isBoldBlock, isItalicBlock) {
    if (!runs || !runs.length || (runs.length === 1 && runs[0].kind === 'text' && runs[0].text === '')) {
      return [{ dir: dir, isEmpty: true, segments: [{ kind: 'text', text: '' }] }];
    }

    // Fast path for single plain/uniform run so Arabic ligatures & native text stay completely unified
    if (runs.length === 1 && runs[0].kind === 'text') {
      var fontStr = buildFontStr(fontObj, basePx, isBoldBlock, isItalicBlock, false);
      var wrapped = wrapPlainPreserveSpaces(ctx, runs[0].text, maxW, fontStr);
      return wrapped.map(function (ln) {
        return {
          dir: dir,
          isEmpty: ln === '',
          segments: [{ kind: 'text', text: ln }]
        };
      });
    }

    // Mixed inline styles: split each run on whitespace tokens and pack into visual lines within maxW
    var flatParts = [];
    for (var r = 0; r < runs.length; r++) {
      var run = runs[r];
      var pieces = String(run.text || '').split(/(\s+)/);
      for (var p = 0; p < pieces.length; p++) {
        if (!pieces[p]) continue;
        flatParts.push({
          kind: run.kind,
          url: run.url || null,
          text: pieces[p]
        });
      }
    }

    var visualLines = [];
    var curSegs = [];
    var curW = 0;

    function segFontAndWidth(seg) {
      var isCode = seg.kind === 'code';
      var isB = isBoldBlock || seg.kind === 'bold' || seg.kind === 'bolditalic';
      var isI = isItalicBlock || seg.kind === 'italic' || seg.kind === 'bolditalic';
      ctx.font = buildFontStr(fontObj, basePx, isB, isI, isCode);
      return ctx.measureText(seg.text).width + (isCode ? 8 : 0);
    }

    for (var idx = 0; idx < flatParts.length; idx++) {
      var part = flatParts[idx];
      var pw = segFontAndWidth(part);

      if (curSegs.length && curW + pw > maxW) {
        visualLines.push({ dir: dir, isEmpty: false, segments: curSegs });
        curSegs = [];
        curW = 0;
        if (/^\s+$/.test(part.text)) continue;
      }

      if (!curSegs.length && pw > maxW && part.text.length > 1) {
        var rem = part.text;
        while (rem.length > 1 && segFontAndWidth({ kind: part.kind, text: rem }) > maxW) {
          var fullW = segFontAndWidth({ kind: part.kind, text: rem });
          var take = Math.max(1, Math.floor((maxW / fullW) * rem.length));
          var sliceSeg = { kind: part.kind, url: part.url, text: rem.slice(0, take) };
          visualLines.push({ dir: dir, isEmpty: false, segments: [sliceSeg] });
          rem = rem.slice(take);
        }
        if (rem) {
          var tailSeg = { kind: part.kind, url: part.url, text: rem };
          curSegs.push(tailSeg);
          curW = segFontAndWidth(tailSeg);
        }
      } else {
        curSegs.push(part);
        curW += pw;
      }
    }

    if (curSegs.length || !visualLines.length) {
      visualLines.push({ dir: dir, isEmpty: !curSegs.length, segments: curSegs.length ? curSegs : [{ kind: 'text', text: '' }] });
    }
    return visualLines;
  }

  function wrapLogicalLines(ctx, lineObjs, maxW, fontObj, basePx, isBoldBlock, isItalicBlock) {
    var visual = [];
    for (var i = 0; i < lineObjs.length; i++) {
      var lo = lineObjs[i];
      var sub = wrapRunsLine(ctx, lo.runs, lo.dir, maxW, fontObj, basePx, isBoldBlock, isItalicBlock);
      for (var s = 0; s < sub.length; s++) {
        visual.push(sub[s]);
      }
    }
    return visual;
  }

  function getCodeGutterWidthPx(ctx, codePx, lineDigits) {
    ctx.font = '500 ' + codePx.toFixed(2) + 'px ' + CODE_FONT_FAMILY;
    var digits = Math.max(2, lineDigits || 2);
    return Math.ceil(ctx.measureText('8'.repeat(digits)).width) + 16;
  }

  function wrapCodeLines(ctx, codeLines, maxW, codePx) {
    var codeFont = '400 ' + codePx.toFixed(2) + 'px ' + CODE_FONT_FAMILY;
    ctx.font = codeFont;
    var out = [];

    for (var i = 0; i < codeLines.length; i++) {
      var entry = codeLines[i];
      var src = entry.text;
      var origLineNum = entry.lineNum || (i + 1);
      if (!src) {
        out.push({ text: '', tokens: [], lineNum: origLineNum });
        continue;
      }

      var w = ctx.measureText(src).width;
      if (w <= maxW) {
        out.push({ text: src, tokens: entry.tokens, lineNum: origLineNum });
        continue;
      }

      // Wrap while strictly preserving leading spaces & exact syntax tokens slice-by-slice
      var tokens = entry.tokens && entry.tokens.length ? entry.tokens : [{ type: 'plain', text: src }];
      var charTypes = [];
      for (var t = 0; t < tokens.length; t++) {
        var tt = tokens[t];
        for (var k = 0; k < tt.text.length; k++) {
          charTypes.push(tt.type);
        }
      }

      var pos = 0;
      while (pos < src.length) {
        var partLineNum = pos === 0 ? origLineNum : null;
        var remaining = src.slice(pos);
        if (ctx.measureText(remaining).width <= maxW) {
          out.push(sliceCodeLineEntry(src, charTypes, pos, src.length, partLineNum));
          break;
        }
        var est = Math.max(1, Math.min(remaining.length, Math.floor((maxW / ctx.measureText(remaining).width) * remaining.length)));
        while (est < remaining.length && ctx.measureText(remaining.slice(0, est + 1)).width <= maxW) {
          est++;
        }
        while (est > 1 && ctx.measureText(remaining.slice(0, est)).width > maxW) {
          est--;
        }
        // Prefer breaking on whitespace when not cutting leading indentation cleanly
        if (est > 4) {
          var spaceIdx = remaining.lastIndexOf(' ', est);
          if (spaceIdx > 2 && /\S/.test(remaining.slice(0, spaceIdx))) {
            est = spaceIdx + 1;
          }
        }
        out.push(sliceCodeLineEntry(src, charTypes, pos, pos + est, partLineNum));
        pos += est;
      }
    }
    return out;
  }

  function sliceCodeLineEntry(src, charTypes, start, end, lineNum) {
    var sub = src.slice(start, end);
    var tokens = [];
    var curType = charTypes[start] || 'plain';
    var buf = '';
    for (var i = start; i < end; i++) {
      var tp = charTypes[i] || 'plain';
      if (tp !== curType) {
        if (buf) tokens.push({ type: curType, text: buf });
        curType = tp;
        buf = src.charAt(i);
      } else {
        buf += src.charAt(i);
      }
    }
    if (buf) tokens.push({ type: curType, text: buf });
    return { text: sub, tokens: tokens, lineNum: lineNum || null };
  }

  /* ----- Sheet Geometry & Deterministic Line-by-Line Pagination Engine ----- */
  function getPageMetrics() {
    var base = PAPER_SIZES[state.paper] || PAPER_SIZES.a4;
    var isLand = state.orient === 'landscape';
    var pxW = isLand ? base.pxH : base.pxW;
    var pxH = isLand ? base.pxW : base.pxH;
    var ptW = isLand ? base.ptH : base.ptW;
    var ptH = isLand ? base.ptW : base.ptH;
    var margin = MARGINS_PX[state.margin] || MARGINS_PX.medium;
    var headerH = state.headerText.trim() ? 36 : 0;
    var footerH = state.pageNums ? 40 : 0;
    var rawContentH = pxH - margin * 2 - headerH - footerH;
    return {
      pxW: pxW,
      pxH: pxH,
      ptW: ptW,
      ptH: ptH,
      margin: margin,
      headerH: headerH,
      footerH: footerH,
      contentW: pxW - margin * 2,
      contentH: rawContentH,
      safeContentH: Math.max(80, rawContentH - 8)
    };
  }

  function paginateDocument(blocks, metrics) {
    var ctx = getMeasureCtx();
    var fontObj = getFontObj(state.fontId);
    var basePx = state.fontSize;
    var lhRatio = LINE_HEIGHTS[state.spacing] || 1.62;
    var linePx = basePx * lhRatio;
    var safeH = metrics.safeContentH;
    var contentW = metrics.contentW;

    var rawPages = [[]];
    var curY = 0;

    function startNewPage() {
      rawPages.push([]);
      curY = 0;
    }

    function pushSlice(slice, h) {
      rawPages[rawPages.length - 1].push(slice);
      curY += h;
    }

    for (var i = 0; i < blocks.length; i++) {
      var blk = blocks[i];

      if (blk.type === 'pagebreak') {
        if (rawPages[rawPages.length - 1].length > 0 || i < blocks.length - 1) {
          startNewPage();
        }
        continue;
      }

      if (blk.type === 'hr') {
        var hrH = basePx * 1.15;
        if (curY > 0 && curY + hrH > safeH) startNewPage();
        pushSlice({ type: 'hr', srcLine: blk.srcLine, breakLineAbove: blk.breakLineAbove }, hrH);
        continue;
      }

      if (blk.type === 'heading') {
        var hScale = blk.level === 1 ? 1.72 : (blk.level === 2 ? 1.34 : 1.12);
        var hPx = basePx * hScale;
        var hLine = hPx * 1.26;
        var hVisual = wrapLogicalLines(ctx, blk.lines, contentW, fontObj, hPx, true, false);
        var topGap = blk.level > 1 ? basePx * 0.28 : 0;
        var botGap = blk.level === 1 ? basePx * 0.55 : basePx * 0.35;
        var hTotal = topGap + hVisual.length * hLine + botGap;
        if (curY > 0 && curY + hTotal > safeH) startNewPage();
        pushSlice({
          type: 'heading',
          level: blk.level,
          dir: blk.dir,
          visualLines: hVisual,
          srcLine: blk.srcLine,
          breakLineAbove: blk.breakLineAbove
        }, hTotal);
        continue;
      }

      if (blk.type === 'paragraph') {
        var pVisual = wrapLogicalLines(ctx, blk.lines, contentW, fontObj, basePx, false, false);
        var pPos = 0;
        var pBottomGap = basePx * 0.55;

        while (pPos < pVisual.length) {
          var availP = safeH - curY;
          if (availP < linePx && curY > 0) {
            startNewPage();
            availP = safeH;
          }
          var maxPLines = Math.max(1, Math.floor((availP - pBottomGap) / linePx));
          if (pPos + maxPLines >= pVisual.length) {
            maxPLines = pVisual.length - pPos;
          } else {
            maxPLines = Math.max(1, Math.floor(availP / linePx));
          }
          var pSliceLines = pVisual.slice(pPos, pPos + maxPLines);
          var isPLast = (pPos + maxPLines) >= pVisual.length;
          var pH = pSliceLines.length * linePx + (isPLast ? pBottomGap : 0);

          pushSlice({
            type: 'paragraph',
            dir: blk.dir,
            visualLines: pSliceLines,
            isLastSlice: isPLast,
            srcLine: pPos === 0 ? blk.srcLine : -1,
            breakLineAbove: pPos === 0 ? blk.breakLineAbove : -1
          }, pH);

          pPos += maxPLines;
          if (pPos < pVisual.length) startNewPage();
        }
        continue;
      }

      if (blk.type === 'quote') {
        var qPadX = basePx * 0.85;
        var qPadY = basePx * 0.58;
        var qVisual = wrapLogicalLines(ctx, blk.lines, contentW - qPadX * 2 - 4, fontObj, basePx, false, false);
        var qPos = 0;
        var qBoxOverhead = qPadY * 2;
        var qGapAfter = basePx * 0.6;

        while (qPos < qVisual.length) {
          var availQ = safeH - curY;
          if (curY > 0 && availQ < qBoxOverhead + linePx) {
            startNewPage();
            availQ = safeH;
          }
          var usableQ = Math.max(linePx, availQ - qBoxOverhead - qGapAfter);
          var maxQLines = Math.max(1, Math.floor(usableQ / linePx));
          var qSliceLines = qVisual.slice(qPos, qPos + maxQLines);
          var isQLast = (qPos + maxQLines) >= qVisual.length;
          var qH = qSliceLines.length * linePx + qBoxOverhead + (isQLast ? qGapAfter : 4);

          pushSlice({
            type: 'quote',
            dir: blk.dir,
            visualLines: qSliceLines,
            isFirstSlice: qPos === 0,
            isLastSlice: isQLast,
            srcLine: qPos === 0 ? blk.srcLine : -1,
            breakLineAbove: qPos === 0 ? blk.breakLineAbove : -1
          }, qH);

          qPos += maxQLines;
          if (qPos < qVisual.length) startNewPage();
        }
        continue;
      }

      if (blk.type === 'code') {
        var codePx = basePx * 0.84;
        var codeLinePx = codePx * 1.52;
        var codePad = 10;
        var headH = 22;
        var gutterW = state.codeLineNumbers ? getCodeGutterWidthPx(ctx, codePx, blk.lineDigits) : 0;
        var codeTextMaxW = state.codeLineNumbers ? Math.max(40, contentW - 2 - gutterW - 21) : (contentW - 22);
        var wrappedCode = wrapCodeLines(ctx, blk.lines, codeTextMaxW, codePx);
        var cPos = 0;
        var cGapAfter = basePx * 0.65;

        while (cPos < wrappedCode.length) {
          var isFirstCode = cPos === 0;
          var sliceHeadH = isFirstCode ? headH : 0;
          var boxOverhead = sliceHeadH + codePad * 1.8;
          var availC = safeH - curY;

          if (curY > 0 && availC < boxOverhead + codeLinePx) {
            startNewPage();
            availC = safeH;
          }

          var usableCodeH = Math.max(codeLinePx, availC - boxOverhead - 4);
          var maxCodeLines = Math.max(1, Math.floor(usableCodeH / codeLinePx));
          if (cPos + maxCodeLines >= wrappedCode.length && curY + boxOverhead + (wrappedCode.length - cPos) * codeLinePx + cGapAfter > safeH && (wrappedCode.length - cPos) > 1) {
            maxCodeLines = Math.max(1, Math.floor((availC - boxOverhead - cGapAfter) / codeLinePx));
          }

          var cSlice = wrappedCode.slice(cPos, cPos + maxCodeLines);
          var isLastCode = (cPos + maxCodeLines) >= wrappedCode.length;
          var sliceH = boxOverhead + cSlice.length * codeLinePx + (isLastCode ? cGapAfter : 6);

          pushSlice({
            type: 'code',
            lang: blk.lang,
            lines: cSlice,
            lineDigits: blk.lineDigits || 2,
            gutterW: gutterW,
            showHead: isFirstCode,
            isFirstSlice: isFirstCode,
            isLastSlice: isLastCode,
            srcLine: isFirstCode ? blk.srcLine : -1,
            breakLineAbove: isFirstCode ? blk.breakLineAbove : -1
          }, sliceH);

          cPos += cSlice.length;
          if (cPos < wrappedCode.length) startNewPage();
        }
        continue;
      }

      if (blk.type === 'ul' || blk.type === 'ol' || blk.type === 'tasklist') {
        var indent = basePx * 1.45;
        var itemGap = basePx * 0.25;
        var listGapAfter = basePx * 0.45;
        var preppedItems = [];

        for (var li = 0; li < blk.items.length; li++) {
          var itm = blk.items[li];
          var itmVisual = wrapRunsLine(ctx, itm.runs, itm.dir, contentW - indent, fontObj, basePx, false, false);
          preppedItems.push({
            checked: Boolean(itm.checked),
            dir: itm.dir,
            visualLines: itmVisual,
            h: itmVisual.length * linePx + itemGap
          });
        }

        var lPos = 0;
        while (lPos < preppedItems.length) {
          var availL = safeH - curY;
          if (curY > 0 && availL < preppedItems[lPos].h) {
            startNewPage();
            availL = safeH;
          }

          var chunkItems = [];
          var chunkH = 0;
          var startIdx = lPos + 1;
          var isFirstList = lPos === 0;
          while (lPos < preppedItems.length) {
            var nextItm = preppedItems[lPos];
            if (chunkItems.length > 0 && chunkH + nextItm.h > availL) break;
            chunkItems.push(nextItm);
            chunkH += nextItm.h;
            lPos++;
          }
          var isLastList = lPos >= preppedItems.length;
          pushSlice({
            type: blk.type,
            startIndex: startIdx,
            items: chunkItems,
            isLastSlice: isLastList,
            srcLine: isFirstList ? blk.srcLine : -1,
            breakLineAbove: isFirstList ? blk.breakLineAbove : -1
          }, chunkH + (isLastList ? listGapAfter : 4));

          if (lPos < preppedItems.length) startNewPage();
        }
        continue;
      }

      if (blk.type === 'table') {
        var cols = Math.max(1, blk.headers.length);
        var colW = contentW / cols;
        var tblPx = basePx * 0.9;
        var cellPadX = 8;
        var cellPadY = 6;
        var tblLinePx = tblPx * 1.4;
        var hdrFont = buildFontStr(fontObj, tblPx, true, false, false);
        var bodyFont = buildFontStr(fontObj, tblPx, false, false, false);

        function prepTableRow(rowCells, fontStr) {
          var maxL = 1;
          var cells = [];
          for (var c = 0; c < cols; c++) {
            var plain = tokenizeInline(rowCells[c] || '').map(function (rn) { return rn.text; }).join('');
            var wLines = wrapPlainPreserveSpaces(ctx, plain, Math.max(20, colW - cellPadX * 2), fontStr);
            cells.push(wLines);
            if (wLines.length > maxL) maxL = wLines.length;
          }
          return {
            raw: rowCells,
            wrappedCells: cells,
            h: maxL * tblLinePx + cellPadY * 2
          };
        }

        var hdrRowObj = prepTableRow(blk.headers, hdrFont);
        var bodyRowObjs = blk.rows.map(function (r) { return prepTableRow(r, bodyFont); });
        var rPos = 0;
        var tblGapAfter = basePx * 0.65;

        if (!bodyRowObjs.length) {
          if (curY > 0 && curY + hdrRowObj.h + tblGapAfter > safeH) startNewPage();
          pushSlice({
            type: 'table',
            dir: blk.dir,
            headerObj: hdrRowObj,
            rowObjs: [],
            isLastSlice: true,
            srcLine: blk.srcLine,
            breakLineAbove: blk.breakLineAbove
          }, hdrRowObj.h + tblGapAfter);
          continue;
        }

        while (rPos < bodyRowObjs.length) {
          var availT = safeH - curY;
          if (curY > 0 && availT < hdrRowObj.h + bodyRowObjs[rPos].h) {
            startNewPage();
            availT = safeH;
          }
          var sliceRows = [];
          var sliceTblH = hdrRowObj.h;
          var isFirstTbl = rPos === 0;
          while (rPos < bodyRowObjs.length) {
            var nextRow = bodyRowObjs[rPos];
            if (sliceRows.length > 0 && sliceTblH + nextRow.h > availT) break;
            sliceRows.push(nextRow);
            sliceTblH += nextRow.h;
            rPos++;
          }
          var isLastTbl = rPos >= bodyRowObjs.length;
          pushSlice({
            type: 'table',
            dir: blk.dir,
            headerObj: hdrRowObj,
            rowObjs: sliceRows,
            isLastSlice: isLastTbl,
            srcLine: isFirstTbl ? blk.srcLine : -1,
            breakLineAbove: isFirstTbl ? blk.breakLineAbove : -1
          }, sliceTblH + (isLastTbl ? tblGapAfter : 6));

          if (rPos < bodyRowObjs.length) startNewPage();
        }
      }
    }

    var total = rawPages.length || 1;
    var pages = [];
    for (var p = 0; p < total; p++) {
      pages.push({
        pageNum: p + 1,
        totalPages: total,
        blocks: rawPages[p] || []
      });
    }
    return pages;
  }

  /* ----- Safe DOM Element Builder for Live Preview ----- */
  function appendVisualLineRunsToEl(parentEl, visualLine) {
    var segs = visualLine && visualLine.segments ? visualLine.segments : [];
    for (var i = 0; i < segs.length; i++) {
      var r = segs[i];
      if (r.kind === 'text') {
        parentEl.appendChild(document.createTextNode(r.text));
      } else if (r.kind === 'bold') {
        var b = document.createElement('strong');
        b.textContent = r.text;
        parentEl.appendChild(b);
      } else if (r.kind === 'italic') {
        var em = document.createElement('em');
        em.textContent = r.text;
        parentEl.appendChild(em);
      } else if (r.kind === 'bolditalic') {
        var bi = document.createElement('strong');
        var biEm = document.createElement('em');
        biEm.textContent = r.text;
        bi.appendChild(biEm);
        parentEl.appendChild(bi);
      } else if (r.kind === 'strike') {
        var s = document.createElement('s');
        s.textContent = r.text;
        parentEl.appendChild(s);
      } else if (r.kind === 'code') {
        var c = document.createElement('code');
        c.className = 'pmk-doc-inline-code';
        c.textContent = r.text;
        parentEl.appendChild(c);
      } else if (r.kind === 'link' && r.url) {
        var a = document.createElement('a');
        a.className = 'pmk-doc-link';
        a.setAttribute('href', r.url);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        a.textContent = r.text;
        parentEl.appendChild(a);
      }
    }
  }

  function appendVisualLinesBlock(parentEl, visualLines, useLineDivs, lineClassName) {
    for (var i = 0; i < visualLines.length; i++) {
      var vl = visualLines[i];
      if (useLineDivs) {
        var div = document.createElement('div');
        if (lineClassName) div.className = lineClassName;
        div.setAttribute('dir', vl.dir);
        appendVisualLineRunsToEl(div, vl);
        parentEl.appendChild(div);
      } else {
        if (i > 0) parentEl.appendChild(document.createElement('br'));
        appendVisualLineRunsToEl(parentEl, vl);
      }
    }
  }

  function buildDomBlock(block) {
    if (block.type === 'heading') {
      var h = document.createElement('h' + block.level);
      h.className = 'pmk-doc-h' + block.level;
      h.setAttribute('dir', block.dir);
      appendVisualLinesBlock(h, block.visualLines, false, '');
      return h;
    }

    if (block.type === 'paragraph') {
      var p = document.createElement('p');
      p.className = 'pmk-doc-p' + (block.isLastSlice === false ? ' is-cont-part' : '');
      p.setAttribute('dir', block.dir);
      appendVisualLinesBlock(p, block.visualLines, false, '');
      return p;
    }

    if (block.type === 'quote') {
      var q = document.createElement('blockquote');
      q.className = 'pmk-doc-quote';
      q.setAttribute('dir', block.dir);
      appendVisualLinesBlock(q, block.visualLines, true, 'pmk-doc-quote-line');
      return q;
    }

    if (block.type === 'hr') {
      var hr = document.createElement('hr');
      hr.className = 'pmk-doc-hr';
      return hr;
    }

    if (block.type === 'ul' || block.type === 'ol') {
      var list = document.createElement(block.type === 'ol' ? 'ol' : 'ul');
      list.className = 'pmk-doc-list ' + (block.type === 'ol' ? 'is-ol' : 'is-ul');
      if (block.type === 'ol' && block.startIndex > 1) {
        list.setAttribute('start', String(block.startIndex));
      }
      var firstDir = block.items.length ? block.items[0].dir : 'ltr';
      list.setAttribute('dir', firstDir);
      for (var i = 0; i < block.items.length; i++) {
        var li = document.createElement('li');
        li.setAttribute('dir', block.items[i].dir);
        appendVisualLinesBlock(li, block.items[i].visualLines, false, '');
        list.appendChild(li);
      }
      return list;
    }

    if (block.type === 'tasklist') {
      var tList = document.createElement('ul');
      tList.className = 'pmk-doc-list is-task';
      var tDir = block.items.length ? block.items[0].dir : 'ltr';
      tList.setAttribute('dir', tDir);
      for (var k = 0; k < block.items.length; k++) {
        var item = block.items[k];
        var tLi = document.createElement('li');
        tLi.className = 'pmk-doc-task-row';
        tLi.setAttribute('dir', item.dir);

        var chk = document.createElement('span');
        chk.className = 'pmk-doc-check' + (item.checked ? ' is-checked' : '');
        chk.textContent = item.checked ? '✓' : '';

        var txtSpan = document.createElement('span');
        appendVisualLinesBlock(txtSpan, item.visualLines, false, '');

        tLi.appendChild(chk);
        tLi.appendChild(txtSpan);
        tList.appendChild(tLi);
      }
      return tList;
    }

    if (block.type === 'code') {
      var wrap = document.createElement('div');
      wrap.className = 'pmk-doc-code-wrap' + (block.isLastSlice === false ? ' is-cont-part' : '');
      wrap.setAttribute('dir', 'ltr');

      if (block.showHead) {
        var head = document.createElement('div');
        head.className = 'pmk-doc-code-head';
        var langEl = document.createElement('span');
        langEl.textContent = block.lang || 'code';
        head.appendChild(langEl);
        wrap.appendChild(head);
      }

      var showNums = Boolean(state.codeLineNumbers && block.gutterW > 0);
      var pre = document.createElement('pre');
      pre.className = 'pmk-doc-code-pre' + (showNums ? ' has-line-nums' : '');
      pre.setAttribute('dir', 'ltr');
      if (showNums) {
        pre.style.setProperty('--code-gutter-w', block.gutterW + 'px');
      }

      for (var ln = 0; ln < block.lines.length; ln++) {
        var lineEntry = block.lines[ln];
        var toks = lineEntry.tokens || [];
        if (showNums) {
          var rowDiv = document.createElement('div');
          rowDiv.className = 'pmk-doc-code-row';
          rowDiv.setAttribute('dir', 'ltr');

          var gutterEl = document.createElement('span');
          gutterEl.className = 'pmk-doc-code-gutter';
          gutterEl.setAttribute('aria-hidden', 'true');
          gutterEl.textContent = lineEntry.lineNum ? String(lineEntry.lineNum) : '';

          var codeSpan = document.createElement('span');
          codeSpan.className = 'pmk-doc-code-text';
          codeSpan.setAttribute('dir', 'ltr');
          for (var t1 = 0; t1 < toks.length; t1++) {
            var tk1 = toks[t1];
            if (tk1.type === 'plain') {
              codeSpan.appendChild(document.createTextNode(tk1.text));
            } else {
              var sp1 = document.createElement('span');
              sp1.className = 'pmk-tok-' + tk1.type;
              sp1.textContent = tk1.text;
              codeSpan.appendChild(sp1);
            }
          }

          rowDiv.appendChild(gutterEl);
          rowDiv.appendChild(codeSpan);
          pre.appendChild(rowDiv);
        } else {
          var lineDiv = document.createElement('div');
          lineDiv.className = 'pmk-doc-code-line';
          lineDiv.setAttribute('dir', 'ltr');
          for (var t = 0; t < toks.length; t++) {
            var tk = toks[t];
            if (tk.type === 'plain') {
              lineDiv.appendChild(document.createTextNode(tk.text));
            } else {
              var sp = document.createElement('span');
              sp.className = 'pmk-tok-' + tk.type;
              sp.textContent = tk.text;
              lineDiv.appendChild(sp);
            }
          }
          pre.appendChild(lineDiv);
        }
      }

      wrap.appendChild(pre);
      return wrap;
    }

    if (block.type === 'table') {
      var tw = document.createElement('div');
      tw.className = 'pmk-doc-table-wrap';
      tw.setAttribute('dir', block.dir);

      var tbl = document.createElement('table');
      tbl.className = 'pmk-doc-table';

      var thead = document.createElement('thead');
      var hTr = document.createElement('tr');
      var hdrRaw = block.headerObj.raw || [];
      for (var c = 0; c < hdrRaw.length; c++) {
        var th = document.createElement('th');
        th.textContent = tokenizeInline(hdrRaw[c] || '').map(function (rn) { return rn.text; }).join('');
        hTr.appendChild(th);
      }
      thead.appendChild(hTr);
      tbl.appendChild(thead);

      var tbody = document.createElement('tbody');
      for (var r = 0; r < block.rowObjs.length; r++) {
        var bTr = document.createElement('tr');
        var rowRaw = block.rowObjs[r].raw || [];
        for (var c2 = 0; c2 < rowRaw.length; c2++) {
          var td = document.createElement('td');
          td.textContent = tokenizeInline(rowRaw[c2] || '').map(function (rn) { return rn.text; }).join('');
          bTr.appendChild(td);
        }
        tbody.appendChild(bTr);
      }
      tbl.appendChild(tbody);
      tw.appendChild(tbl);
      return tw;
    }

    return null;
  }

  function applyThemeVars(el) {
    var t = THEMES[state.themeId] || THEMES.classic;
    var font = getFontObj(state.fontId);
    el.style.background = t.paperBg;
    el.style.color = t.text;
    el.style.fontFamily = font.css;
    el.style.fontSize = state.fontSize + 'px';
    el.style.lineHeight = String(LINE_HEIGHTS[state.spacing] || 1.62);
    el.style.setProperty('--doc-accent', t.accent);
    el.style.setProperty('--doc-border', t.border);
    el.style.setProperty('--doc-quote-bg', t.quoteBg);
    el.style.setProperty('--doc-th-bg', t.thBg);
    el.style.setProperty('--doc-code-bg', t.codeBg);
    el.style.setProperty('--doc-code-fg', t.codeFg);
    el.style.setProperty('--doc-code-border', t.codeBorder);
    el.style.setProperty('--doc-code-gutter-fg', t.codeGutterFg || 'rgba(148, 163, 184, 0.72)');
    el.style.setProperty('--doc-code-gutter-border', t.codeGutterBorder || 'rgba(148, 163, 184, 0.22)');
    el.style.setProperty('--doc-inline-code-bg', t.inlineCodeBg);
    el.style.setProperty('--doc-inline-code-fg', t.inlineCodeFg);
  }

  function formatFooterNumber(pageNum, totalPages) {
    if (state.dir === 'rtl' || (state.dir === 'auto' && isAr())) {
      return 'صفحة ' + toArabicIndic(pageNum) + ' من ' + toArabicIndic(totalPages);
    }
    return 'Page ' + pageNum + ' of ' + totalPages;
  }

  function computeSheetDisplayScale(metrics) {
    var scrollW = dom.previewScroll ? Math.max(240, dom.previewScroll.clientWidth - 28) : 440;
    var baseFit = Math.min(1, scrollW / metrics.pxW);
    return baseFit * state.previewZoom;
  }

  function populateSheetWrapper(wrap, pageIdx, metrics, scale) {
    if (!wrap || wrap.dataset.hydrated === '1') return;
    var pageModel = state.pages[pageIdx];
    if (!pageModel) return;

    while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
    wrap.dataset.hydrated = '1';
    var t = THEMES[state.themeId] || THEMES.classic;

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'pmk-sheet-zoom-btn';
    zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 16));
    var zLbl = tr('pdf_ms_preview_page', 'Zoom preview');
    zoomBtn.setAttribute('aria-label', zLbl);
    zoomBtn.title = zLbl;
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPreviewModal(pageIdx);
    });

    var sheet = document.createElement('div');
    sheet.className = 'pmk-sheet';
    sheet.style.width = metrics.pxW + 'px';
    sheet.style.height = metrics.pxH + 'px';
    sheet.style.padding = metrics.margin + 'px';
    sheet.style.transform = 'scale(' + scale.toFixed(4) + ')';
    applyThemeVars(sheet);

    if (state.headerText.trim()) {
      var hdr = document.createElement('div');
      hdr.className = 'pmk-sheet-header';
      hdr.style.color = t.muted;
      hdr.setAttribute('dir', detectParagraphDir(state.headerText));
      hdr.textContent = state.headerText.trim();
      sheet.appendChild(hdr);
    }

    function toggleMarkdownBreakAtLine(srcLine, breakLineAbove) {
      if (state.isBusy) return;
      var lines = String(state.text || '').replace(/\r\n?/g, '\n').split('\n');
      pushUndo(captureSnapshot(state.text, state.codeLineNumbers));

      if (typeof breakLineAbove === 'number' && breakLineAbove >= 0 && breakLineAbove < lines.length) {
        lines.splice(breakLineAbove, 1);
        if (breakLineAbove < lines.length && !lines[breakLineAbove].trim() && breakLineAbove > 0 && !lines[breakLineAbove - 1].trim()) {
          lines.splice(breakLineAbove, 1);
        }
      } else if (typeof srcLine === 'number' && srcLine >= 0 && srcLine <= lines.length) {
        lines.splice(srcLine, 0, '---page---', '');
      } else {
        return;
      }

      state.text = lines.join('\n');
      if (dom.textarea) dom.textarea.value = state.text;
      updateHistoryButtons();
      schedulePreviewRender(true);
    }

    var body = document.createElement('div');
    body.className = 'pmk-sheet-content';
    for (var b = 0; b < pageModel.blocks.length; b++) {
      var blkData = pageModel.blocks[b];
      var domBlk = buildDomBlock(blkData);
      if (!domBlk) continue;

      var hasBreakAbove = typeof blkData.breakLineAbove === 'number' && blkData.breakLineAbove >= 0;
      var canInsert = typeof blkData.srcLine === 'number' && blkData.srcLine >= 0 && !(pageIdx === 0 && b === 0);
      if (hasBreakAbove || canInsert) {
        var wrapEl = document.createElement('div');
        wrapEl.className = 'pmk-blk-wrap';
        wrapEl.appendChild(domBlk);

        var barEl = document.createElement('div');
        barEl.className = 'pmk-brk-bar';
        var brkBtn = document.createElement('button');
        brkBtn.type = 'button';
        brkBtn.className = 'pmk-brk-btn' + (hasBreakAbove ? ' is-remove' : '');
        brkBtn.textContent = hasBreakAbove
          ? tr('pmk_rem_brk', isAr() ? 'إزالة فاصل الصفحة' : 'Remove Page Break')
          : tr('pmk_ins_brk', isAr() ? 'إدراج فاصل صفحة هنا' : 'Insert Page Break');
        brkBtn.addEventListener('click', (function (sLine, bLine) {
          return function (ev) {
            ev.stopPropagation();
            toggleMarkdownBreakAtLine(sLine, bLine);
          };
        })(blkData.srcLine, blkData.breakLineAbove));
        barEl.appendChild(brkBtn);
        wrapEl.appendChild(barEl);
        body.appendChild(wrapEl);
      } else {
        body.appendChild(domBlk);
      }
    }
    sheet.appendChild(body);

    if (state.pageNums) {
      var ftr = document.createElement('div');
      ftr.className = 'pmk-sheet-footer';
      ftr.style.color = t.muted;
      ftr.textContent = formatFooterNumber(pageModel.pageNum, pageModel.totalPages);
      sheet.appendChild(ftr);
    }

    wrap.appendChild(sheet);
    wrap.appendChild(zoomBtn);
  }

  function clearSheetWrapperToPlaceholder(wrap, pageIdx) {
    if (!wrap || wrap.dataset.hydrated !== '1') return;
    while (wrap.firstChild) wrap.removeChild(wrap.firstChild);
    wrap.dataset.hydrated = '0';
    var ph = document.createElement('div');
    ph.className = 'pmk-sheet-placeholder';
    var pm = state.pages[pageIdx];
    ph.textContent = pm ? formatFooterNumber(pm.pageNum, pm.totalPages) : String(pageIdx + 1);
    wrap.appendChild(ph);
  }

  var activePreviewMetrics = null;
  var activePreviewScale = 1;
  var activePreviewScaledH = 600;

  function hydrateVisibleSheets() {
    if (!dom.previewScroll || !dom.pagesHost || !activePreviewMetrics) return;
    var wraps = dom.pagesHost.children;
    if (!wraps.length) return;

    var scrollTop = dom.previewScroll.scrollTop || 0;
    var viewH = dom.previewScroll.clientHeight || 700;
    var buffer = Math.max(900, viewH * 1.8);
    var stride = Math.max(120, (activePreviewScaledH || 600) + 18);
    var minIdx = Math.max(0, Math.floor((scrollTop - buffer) / stride));
    var maxIdx = Math.min(wraps.length - 1, Math.ceil((scrollTop + viewH + buffer) / stride));

    for (var i = 0; i < wraps.length; i++) {
      var w = wraps[i];
      if (i >= minIdx && i <= maxIdx) {
        populateSheetWrapper(w, i, activePreviewMetrics, activePreviewScale);
      } else if (wraps.length > 30) {
        clearSheetWrapperToPlaceholder(w, i);
      }
    }
  }

  function renderLivePreview() {
    var text = state.text || '';
    var blocks = parseMarkdownBlocks(text);
    var metrics = getPageMetrics();
    state.pages = paginateDocument(blocks, metrics);

    var trimmed = text.trim();
    var words = trimmed ? trimmed.split(/\s+/).length : 0;
    var chars = text.length;
    var pageCount = state.pages.length;

    if (dom.statWords) {
      dom.statWords.textContent = words + ' ' + tr('pmk_words_unit', 'words');
    }
    if (dom.statChars) {
      dom.statChars.textContent = chars + ' ' + tr('pmk_chars_unit', 'characters');
    }
    if (dom.statPages) {
      dom.statPages.textContent = pageCount + ' ' + tr('pmk_pages_unit', pageCount === 1 ? 'PDF page' : 'PDF pages');
    }
    if (dom.previewCount) {
      dom.previewCount.textContent = (Math.min(state.modalPageIdx + 1, pageCount) || 1) + ' / ' + pageCount;
    }

    if (!dom.pagesHost) return;
    while (dom.pagesHost.firstChild) dom.pagesHost.removeChild(dom.pagesHost.firstChild);

    if (!trimmed && state.pages.length === 1 && !state.pages[0].blocks.length) {
      var emptyMsg = document.createElement('p');
      emptyMsg.className = 'pmk-empty-preview';
      emptyMsg.textContent = tr('pmk_empty_preview', 'Start typing notes, Markdown, or paste code on the left to see live paginated PDF sheets here.');
      dom.pagesHost.appendChild(emptyMsg);
      return;
    }

    var scale = computeSheetDisplayScale(metrics);
    var scaledW = Math.round(metrics.pxW * scale);
    var scaledH = Math.round(metrics.pxH * scale);
    activePreviewMetrics = metrics;
    activePreviewScale = scale;
    activePreviewScaledH = scaledH;

    var frag = document.createDocumentFragment();
    var eagerLimit = pageCount <= 24 ? pageCount : 6;

    for (var i = 0; i < pageCount; i++) {
      var wrap = document.createElement('div');
      wrap.className = 'pmk-sheet-wrap';
      wrap.style.width = scaledW + 'px';
      wrap.style.height = scaledH + 'px';
      wrap.dataset.hydrated = '0';

      if (i < eagerLimit) {
        populateSheetWrapper(wrap, i, metrics, scale);
      } else {
        var ph = document.createElement('div');
        ph.className = 'pmk-sheet-placeholder';
        ph.textContent = formatFooterNumber(state.pages[i].pageNum, pageCount);
        wrap.appendChild(ph);
      }
      frag.appendChild(wrap);
    }
    dom.pagesHost.appendChild(frag);
    if (pageCount > eagerLimit) {
      hydrateVisibleSheets();
    }
    if (state.modalOpen) {
      state.modalPageIdx = Math.max(0, Math.min(pageCount - 1, state.modalPageIdx));
      renderModalPage();
    }
  }

  function schedulePreviewRender(immediate) {
    if (renderTimer) {
      window.clearTimeout(renderTimer);
      renderTimer = null;
    }
    if (immediate) {
      renderLivePreview();
    } else {
      var delay = state.text.length > 50000 ? 220 : 80;
      renderTimer = window.setTimeout(renderLivePreview, delay);
    }
  }

  /* ----- High-DPI Single-Page Canvas Renderer (Shared by 94vh Modal + 300 DPI PDF Export) ----- */
  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, rad);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawVisualLinesOnCanvas(ctx, visualLines, xLeft, xRight, startY, linePx, fontObj, fontPx, theme, isBoldBlock, isItalicBlock, baseColor) {
    var curY = startY;
    ctx.textBaseline = 'top';

    for (var i = 0; i < visualLines.length; i++) {
      var vl = visualLines[i];
      var isRtl = vl.dir === 'rtl';
      var segs = vl.segments || [];

      if (vl.isEmpty || (segs.length === 1 && segs[0].kind === 'text' && segs[0].text === '')) {
        curY += linePx;
        continue;
      }

      if (segs.length === 1 && segs[0].kind === 'text') {
        ctx.font = buildFontStr(fontObj, fontPx, isBoldBlock, isItalicBlock, false);
        ctx.fillStyle = baseColor || theme.text;
        ctx.direction = isRtl ? 'rtl' : 'ltr';
        ctx.textAlign = isRtl ? 'right' : 'left';
        ctx.fillText(segs[0].text, isRtl ? xRight : xLeft, curY);
        curY += linePx;
        continue;
      }

      // Draw mixed inline segments cleanly without flipping inline code or losing spacing
      if (isRtl) {
        var cursorR = xRight;
        for (var k = 0; k < segs.length; k++) {
          var sgR = segs[k];
          var isCodeR = sgR.kind === 'code';
          var isBoldR = isBoldBlock || sgR.kind === 'bold' || sgR.kind === 'bolditalic';
          var isItalicR = isItalicBlock || sgR.kind === 'italic' || sgR.kind === 'bolditalic';
          ctx.font = buildFontStr(fontObj, fontPx, isBoldR, isItalicR, isCodeR);
          var wR = ctx.measureText(sgR.text).width;
          if (isCodeR) {
            ctx.fillStyle = theme.inlineCodeBg;
            ctx.fillRect(cursorR - wR - 6, curY, wR + 6, fontPx * 1.24);
            ctx.fillStyle = theme.inlineCodeFg;
            ctx.direction = 'ltr';
            ctx.textAlign = 'right';
            ctx.fillText(sgR.text, cursorR - 3, curY + fontPx * 0.08);
            cursorR -= (wR + 8);
          } else {
            ctx.fillStyle = sgR.kind === 'link' ? theme.accent : (baseColor || theme.text);
            ctx.direction = 'rtl';
            ctx.textAlign = 'right';
            ctx.fillText(sgR.text, cursorR, curY);
            if (sgR.kind === 'strike') {
              ctx.fillRect(cursorR - wR, curY + fontPx * 0.56, wR, Math.max(1, fontPx * 0.08));
            } else if (sgR.kind === 'link') {
              ctx.fillRect(cursorR - wR, curY + fontPx * 1.05, wR, Math.max(1, fontPx * 0.07));
            }
            cursorR -= wR;
          }
        }
      } else {
        var cursorL = xLeft;
        for (var j = 0; j < segs.length; j++) {
          var sgL = segs[j];
          var isCodeL = sgL.kind === 'code';
          var isBoldL = isBoldBlock || sgL.kind === 'bold' || sgL.kind === 'bolditalic';
          var isItalicL = isItalicBlock || sgL.kind === 'italic' || sgL.kind === 'bolditalic';
          ctx.font = buildFontStr(fontObj, fontPx, isBoldL, isItalicL, isCodeL);
          var wL = ctx.measureText(sgL.text).width;
          if (isCodeL) {
            ctx.fillStyle = theme.inlineCodeBg;
            ctx.fillRect(cursorL, curY, wL + 6, fontPx * 1.24);
            ctx.fillStyle = theme.inlineCodeFg;
            ctx.direction = 'ltr';
            ctx.textAlign = 'left';
            ctx.fillText(sgL.text, cursorL + 3, curY + fontPx * 0.08);
            cursorL += (wL + 8);
          } else {
            ctx.fillStyle = sgL.kind === 'link' ? theme.accent : (baseColor || theme.text);
            ctx.direction = 'ltr';
            ctx.textAlign = 'left';
            ctx.fillText(sgL.text, cursorL, curY);
            if (sgL.kind === 'strike') {
              ctx.fillRect(cursorL, curY + fontPx * 0.56, wL, Math.max(1, fontPx * 0.08));
            } else if (sgL.kind === 'link') {
              ctx.fillRect(cursorL, curY + fontPx * 1.05, wL, Math.max(1, fontPx * 0.07));
            }
            cursorL += wL;
          }
        }
      }
      curY += linePx;
    }

    return curY;
  }

  function renderPageToCanvas(pageModel, canvas, scale) {
    var metrics = getPageMetrics();
    var targetW = Math.round(metrics.pxW * scale);
    var targetH = Math.round(metrics.pxH * scale);
    if (targetW > MAX_CANVAS_DIM || targetH > MAX_CANVAS_DIM || targetW * targetH > MAX_CANVAS_PIXELS) {
      var clamp = Math.min(MAX_CANVAS_DIM / targetW, MAX_CANVAS_DIM / targetH, Math.sqrt(MAX_CANVAS_PIXELS / (targetW * targetH)));
      targetW = Math.max(1, Math.floor(targetW * clamp));
      targetH = Math.max(1, Math.floor(targetH * clamp));
    }

    canvas.width = targetW;
    canvas.height = targetH;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var s = targetW / metrics.pxW;
    var t = THEMES[state.themeId] || THEMES.classic;
    var fontObj = getFontObj(state.fontId);
    var basePx = state.fontSize * s;
    var lhRatio = LINE_HEIGHTS[state.spacing] || 1.62;
    var linePx = basePx * lhRatio;
    var m = metrics.margin * s;
    var xLeft = m;
    var xRight = targetW - m;
    var contentW = xRight - xLeft;

    ctx.fillStyle = t.paperBg;
    ctx.fillRect(0, 0, targetW, targetH);

    // 1. Dedicated Header Safe Zone
    var curY = m;
    if (metrics.headerH > 0) {
      var hdrDir = detectParagraphDir(state.headerText);
      var hdrPx = 10.5 * s;
      ctx.font = '600 ' + hdrPx.toFixed(2) + 'px ' + fontObj.css;
      ctx.fillStyle = t.muted;
      ctx.direction = hdrDir;
      ctx.textAlign = hdrDir === 'rtl' ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(state.headerText.trim(), hdrDir === 'rtl' ? xRight : xLeft, curY + 2 * s);
      ctx.strokeStyle = t.border;
      ctx.lineWidth = Math.max(1, s);
      ctx.beginPath();
      ctx.moveTo(xLeft, curY + 24 * s);
      ctx.lineTo(xRight, curY + 24 * s);
      ctx.stroke();
      curY += metrics.headerH * s;
    }

    // 2. Strict Body Safe Region (Clipped so blocks NEVER touch Footer Safe Zone)
    var footerZoneTop = targetH - m - metrics.footerH * s;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, curY, targetW, Math.max(10, footerZoneTop - curY));
    ctx.clip();

    var blocks = pageModel ? pageModel.blocks : [];
    for (var i = 0; i < blocks.length; i++) {
      var blk = blocks[i];

      if (blk.type === 'heading') {
        var hScale = blk.level === 1 ? 1.72 : (blk.level === 2 ? 1.34 : 1.12);
        var hPx = basePx * hScale;
        var hLine = hPx * 1.26;
        if (blk.level > 1) curY += basePx * 0.28;
        curY = drawVisualLinesOnCanvas(
          ctx,
          blk.visualLines,
          xLeft,
          xRight,
          curY,
          hLine,
          fontObj,
          hPx,
          t,
          true,
          false,
          blk.level === 1 ? t.accent : t.text
        );
        if (blk.level === 1) {
          ctx.strokeStyle = t.border;
          ctx.lineWidth = Math.max(1, 1.5 * s);
          ctx.beginPath();
          ctx.moveTo(xLeft, curY + 2 * s);
          ctx.lineTo(xRight, curY + 2 * s);
          ctx.stroke();
          curY += basePx * 0.55;
        } else {
          curY += basePx * 0.35;
        }
      } else if (blk.type === 'paragraph') {
        curY = drawVisualLinesOnCanvas(ctx, blk.visualLines, xLeft, xRight, curY, linePx, fontObj, basePx, t, false, false, t.text);
        if (blk.isLastSlice !== false) curY += basePx * 0.55;
      } else if (blk.type === 'hr') {
        curY += basePx * 0.45;
        ctx.strokeStyle = t.border;
        ctx.lineWidth = Math.max(1, 1.5 * s);
        ctx.beginPath();
        ctx.moveTo(xLeft, curY);
        ctx.lineTo(xRight, curY);
        ctx.stroke();
        curY += basePx * 0.7;
      } else if (blk.type === 'quote') {
        var qPadX = basePx * 0.85;
        var qPadY = basePx * 0.58;
        var qH = blk.visualLines.length * linePx + qPadY * 2;
        ctx.fillStyle = t.quoteBg;
        ctx.strokeStyle = t.border;
        ctx.lineWidth = Math.max(1, s);
        drawRoundedRectPath(ctx, xLeft, curY, contentW, qH, 6 * s);
        ctx.fill();
        ctx.stroke();

        // Crisp accent left/right bar
        var barW = Math.max(3, 4 * s);
        ctx.fillStyle = t.accent;
        if (blk.dir === 'rtl') {
          ctx.fillRect(xRight - barW, curY, barW, qH);
        } else {
          ctx.fillRect(xLeft, curY, barW, qH);
        }

        drawVisualLinesOnCanvas(
          ctx,
          blk.visualLines,
          xLeft + qPadX + (blk.dir === 'ltr' ? barW : 0),
          xRight - qPadX - (blk.dir === 'rtl' ? barW : 0),
          curY + qPadY,
          linePx,
          fontObj,
          basePx,
          t,
          false,
          false,
          t.text
        );
        curY += qH + (blk.isLastSlice !== false ? basePx * 0.6 : 4 * s);
      } else if (blk.type === 'ul' || blk.type === 'ol' || blk.type === 'tasklist') {
        var indent = basePx * 1.45;
        var itemGap = basePx * 0.25;
        var startNum = blk.startIndex || 1;
        for (var idx = 0; idx < blk.items.length; idx++) {
          var item = blk.items[idx];
          var isItemRtl = item.dir === 'rtl';
          if (blk.type === 'tasklist') {
            var boxSz = basePx * 0.96;
            var boxX = isItemRtl ? (xRight - boxSz - 2 * s) : (xLeft + 2 * s);
            var boxY = curY + basePx * 0.25;
            ctx.strokeStyle = t.accent;
            ctx.lineWidth = Math.max(1, 1.5 * s);
            if (item.checked) {
              ctx.fillStyle = t.accent;
              ctx.fillRect(boxX, boxY, boxSz, boxSz);
              ctx.fillStyle = '#ffffff';
              ctx.font = '800 ' + (basePx * 0.76).toFixed(2) + 'px sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('✓', boxX + boxSz / 2, boxY + boxSz / 2 + s * 0.5);
            } else {
              ctx.strokeRect(boxX, boxY, boxSz, boxSz);
            }
          } else {
            var numVal = startNum + idx;
            var marker = blk.type === 'ol' ? ((isItemRtl ? toArabicIndic(numVal) : String(numVal)) + '.') : '•';
            ctx.font = '700 ' + basePx.toFixed(2) + 'px ' + fontObj.css;
            ctx.fillStyle = t.accent;
            ctx.direction = item.dir;
            ctx.textAlign = isItemRtl ? 'right' : 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(marker, isItemRtl ? (xRight - 3 * s) : (xLeft + 3 * s), curY);
          }

          curY = drawVisualLinesOnCanvas(
            ctx,
            item.visualLines,
            isItemRtl ? xLeft : xLeft + indent,
            isItemRtl ? xRight - indent : xRight,
            curY,
            linePx,
            fontObj,
            basePx,
            t,
            false,
            false,
            t.text
          );
          curY += itemGap;
        }
        curY += (blk.isLastSlice !== false ? basePx * 0.45 : 4 * s);
      } else if (blk.type === 'code') {
        var codePx = basePx * 0.84;
        var codeLinePx = codePx * 1.52;
        var codePad = 10 * s;
        var headH = blk.showHead ? (22 * s) : 0;
        var blockH = headH + codePad * 1.8 + blk.lines.length * codeLinePx;
        var hasNums = Boolean(state.codeLineNumbers && blk.gutterW > 0);
        var gutterW = hasNums ? (blk.gutterW * s) : 0;
        var codeStartX = hasNums ? (xLeft + gutterW + 10 * s) : (xLeft + codePad);

        ctx.fillStyle = t.codeBg;
        ctx.strokeStyle = t.codeBorder;
        ctx.lineWidth = Math.max(1, s);
        drawRoundedRectPath(ctx, xLeft, curY, contentW, blockH, 7 * s);
        ctx.fill();
        ctx.stroke();

        if (blk.showHead) {
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(xLeft + s, curY + s, contentW - s * 2, headH - s);
          ctx.font = '700 ' + (basePx * 0.72).toFixed(2) + 'px ' + CODE_FONT_FAMILY;
          ctx.fillStyle = '#94a3b8';
          ctx.direction = 'ltr';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(blk.lang || 'code').toUpperCase(), xLeft + codePad, curY + headH / 2);
        }

        if (hasNums) {
          var sepX = xLeft + gutterW;
          ctx.strokeStyle = t.codeGutterBorder || 'rgba(148, 163, 184, 0.22)';
          ctx.lineWidth = Math.max(1, s);
          ctx.beginPath();
          ctx.moveTo(sepX, curY + (blk.showHead ? headH : s));
          ctx.lineTo(sepX, curY + blockH - s);
          ctx.stroke();
        }

        // Strict LTR isolated monospace rendering preserving every space and newline
        var cy = curY + headH + codePad * 0.85;
        ctx.textBaseline = 'top';
        ctx.direction = 'ltr';
        for (var wr = 0; wr < blk.lines.length; wr++) {
          var rowEntry = blk.lines[wr];
          if (hasNums && rowEntry.lineNum) {
            ctx.font = '500 ' + codePx.toFixed(2) + 'px ' + CODE_FONT_FAMILY;
            ctx.fillStyle = t.codeGutterFg || 'rgba(148, 163, 184, 0.72)';
            ctx.textAlign = 'right';
            ctx.fillText(String(rowEntry.lineNum), xLeft + gutterW - 8 * s, cy);
          }

          var toks = rowEntry.tokens || [];
          var cx = codeStartX;
          ctx.textAlign = 'left';
          for (var tkIdx = 0; tkIdx < toks.length; tkIdx++) {
            var tk = toks[tkIdx];
            ctx.font = (tk.type === 'kw' ? '700 ' : (tk.type === 'cmt' ? 'italic 400 ' : '400 ')) + codePx.toFixed(2) + 'px ' + CODE_FONT_FAMILY;
            if (tk.type === 'kw') ctx.fillStyle = '#7dd3fc';
            else if (tk.type === 'str') ctx.fillStyle = '#86efac';
            else if (tk.type === 'num') ctx.fillStyle = '#fca5a5';
            else if (tk.type === 'cmt') ctx.fillStyle = '#94a3b8';
            else ctx.fillStyle = t.codeFg;
            ctx.fillText(tk.text, cx, cy);
            cx += ctx.measureText(tk.text).width;
          }
          cy += codeLinePx;
        }
        curY += blockH + (blk.isLastSlice !== false ? basePx * 0.65 : 6 * s);
      } else if (blk.type === 'table') {
        var cols = Math.max(1, (blk.headerObj.raw || []).length);
        var colW = contentW / cols;
        var tblPx = basePx * 0.9;
        var cellPadX = 8 * s;
        var cellPadY = 6 * s;
        var tblLinePx = tblPx * 1.4;
        var isTblRtl = blk.dir === 'rtl';
        var rowsToDraw = [blk.headerObj].concat(blk.rowObjs);

        for (var rIdx = 0; rIdx < rowsToDraw.length; rIdx++) {
          var rObj = rowsToDraw[rIdx];
          var isHdr = rIdx === 0;
          var rowH = rObj.h * s;
          var cellFont = (isHdr ? '700 ' : '400 ') + tblPx.toFixed(2) + 'px ' + fontObj.css;

          if (isHdr) {
            ctx.fillStyle = t.thBg;
            ctx.fillRect(xLeft, curY, contentW, rowH);
          }
          ctx.strokeStyle = t.border;
          ctx.lineWidth = Math.max(1, s);
          ctx.strokeRect(xLeft, curY, contentW, rowH);

          for (var c2 = 0; c2 < cols; c2++) {
            var visualCol = isTblRtl ? (cols - 1 - c2) : c2;
            var cellX = xLeft + visualCol * colW;
            if (visualCol > 0) {
              ctx.beginPath();
              ctx.moveTo(cellX, curY);
              ctx.lineTo(cellX, curY + rowH);
              ctx.stroke();
            }
            var cLinesArr = rObj.wrappedCells[c2] || [''];
            ctx.font = cellFont;
            ctx.fillStyle = t.text;
            ctx.direction = isTblRtl ? 'rtl' : 'ltr';
            ctx.textAlign = isTblRtl ? 'right' : 'left';
            ctx.textBaseline = 'top';
            for (var lnI = 0; lnI < cLinesArr.length; lnI++) {
              ctx.fillText(
                cLinesArr[lnI],
                isTblRtl ? (cellX + colW - cellPadX) : (cellX + cellPadX),
                curY + cellPadY + lnI * tblLinePx
              );
            }
          }
          curY += rowH;
        }
        curY += (blk.isLastSlice !== false ? basePx * 0.65 : 6 * s);
      }
    }
    ctx.restore();

    // 3. Dedicated Non-Overlapping Footer Safe Zone (40px height)
    if (metrics.footerH > 0 && pageModel) {
      var lineY = footerZoneTop + 8 * s;
      var textY = footerZoneTop + 17 * s;
      ctx.strokeStyle = t.border;
      ctx.lineWidth = Math.max(0.8, s * 0.85);
      ctx.beginPath();
      ctx.moveTo(xLeft, lineY);
      ctx.lineTo(xRight, lineY);
      ctx.stroke();

      ctx.font = '600 ' + (11 * s).toFixed(2) + 'px ' + fontObj.css;
      ctx.fillStyle = t.muted;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(formatFooterNumber(pageModel.pageNum, pageModel.totalPages), targetW / 2, textY);
    }
  }

  /* ----- Toolbar Formatting Actions ----- */
  function insertAroundSelection(before, after, placeholder) {
    if (!dom.textarea) return;
    pushUndo();
    var ta = dom.textarea;
    var start = ta.selectionStart || 0;
    var end = ta.selectionEnd || 0;
    var val = ta.value;
    var sel = val.slice(start, end) || placeholder;
    var replacement = before + sel + after;
    ta.value = val.slice(0, start) + replacement + val.slice(end);
    state.text = ta.value;
    ta.focus();
    ta.setSelectionRange(start + before.length, start + before.length + sel.length);
    schedulePreviewRender(true);
  }

  function prefixSelectedLines(prefix, fallbackText) {
    if (!dom.textarea) return;
    pushUndo();
    var ta = dom.textarea;
    var start = ta.selectionStart || 0;
    var end = ta.selectionEnd || 0;
    var val = ta.value;
    var lineStart = val.lastIndexOf('\n', start - 1) + 1;
    var lineEnd = val.indexOf('\n', end);
    if (lineEnd === -1) lineEnd = val.length;

    var segment = val.slice(lineStart, lineEnd);
    var result;
    if (!segment.trim()) {
      result = prefix + fallbackText;
    } else {
      var lines = segment.split('\n');
      result = lines.map(function (ln, idx) {
        if (prefix === '1. ') return (idx + 1) + '. ' + ln.replace(/^\d+[.)]\s+/, '');
        return prefix + ln;
      }).join('\n');
    }
    ta.value = val.slice(0, lineStart) + result + val.slice(lineEnd);
    state.text = ta.value;
    ta.focus();
    ta.setSelectionRange(lineStart, lineStart + result.length);
    schedulePreviewRender(true);
  }

  function insertBlockAtCursor(snippet) {
    if (!dom.textarea) return;
    pushUndo();
    var ta = dom.textarea;
    var pos = ta.selectionEnd || ta.value.length;
    var val = ta.value;
    var needsLeadingNl = pos > 0 && val.charAt(pos - 1) !== '\n' ? '\n\n' : (pos > 0 && val.charAt(pos - 2) !== '\n' ? '\n' : '');
    var insertText = needsLeadingNl + snippet + '\n\n';
    ta.value = val.slice(0, pos) + insertText + val.slice(pos);
    state.text = ta.value;
    ta.focus();
    var nextPos = pos + insertText.length;
    ta.setSelectionRange(nextPos, nextPos);
    schedulePreviewRender(true);
  }

  function applyFormatAction(fmt) {
    if (fmt === 'bold') {
      insertAroundSelection('**', '**', isAr() ? 'نص عريض' : 'bold text');
    } else if (fmt === 'italic') {
      insertAroundSelection('*', '*', isAr() ? 'نص مائل' : 'italic text');
    } else if (fmt === 'strike') {
      insertAroundSelection('~~', '~~', isAr() ? 'نص مشطوب' : 'strikethrough');
    } else if (fmt === 'h1') {
      prefixSelectedLines('# ', isAr() ? 'عنوان رئيسي' : 'Main Heading');
    } else if (fmt === 'h2') {
      prefixSelectedLines('## ', isAr() ? 'عنوان فرعي' : 'Section Heading');
    } else if (fmt === 'h3') {
      prefixSelectedLines('### ', isAr() ? 'عنوان صغير' : 'Subsection');
    } else if (fmt === 'ul') {
      prefixSelectedLines('- ', isAr() ? 'عنصر قائمة' : 'List item');
    } else if (fmt === 'ol') {
      prefixSelectedLines('1. ', isAr() ? 'الخطوة الأولى' : 'First item');
    } else if (fmt === 'task') {
      prefixSelectedLines('- [ ] ', isAr() ? 'مهمة جديدة' : 'Task item');
    } else if (fmt === 'quote') {
      prefixSelectedLines('> ', isAr() ? 'اقتباس أو ملاحظة مهمة' : 'Highlighted note or quote');
    } else if (fmt === 'table') {
      insertBlockAtCursor(
        isAr()
          ? '| العمود ١ | العمود ٢ | العمود ٣ |\n| --- | --- | --- |\n| بيان أ | بيان ب | جاهز |\n| بيان ج | بيان د | مكتمل |'
          : '| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n| Value A | Value B | Ready |\n| Value C | Value D | Done |'
      );
    } else if (fmt === 'code') {
      if (dom.textarea && dom.textarea.selectionStart !== dom.textarea.selectionEnd) {
        var selText = dom.textarea.value.slice(dom.textarea.selectionStart, dom.textarea.selectionEnd);
        var fence = selText.indexOf('```') !== -1 ? '````' : '```';
        insertAroundSelection(fence + '\n', '\n' + fence, '');
      } else {
        insertBlockAtCursor('```js\nfunction example() {\n  return "Clean local PDF";\n}\n```');
      }
    } else if (fmt === 'hr') {
      insertBlockAtCursor('---');
    } else if (fmt === 'pagebreak') {
      insertBlockAtCursor('---page---');
    }
  }

  /* ----- Safe Text / Markdown / Code File Import ----- */
  async function handleImportedFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var file = fileList[0];
    if (file.size > MAX_IMPORT_BYTES) {
      showToast(tr('pmk_err_size', 'File size limit (5 MB) exceeded for text/code import.'), 'err');
      if (dom.fileInput) dom.fileInput.value = '';
      return;
    }

    var dotIdx = file.name.lastIndexOf('.');
    var ext = dotIdx !== -1 ? file.name.slice(dotIdx + 1).toLowerCase() : '';
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_IMPORT_EXTS, ext)) {
      showToast(tr('pmk_err_type', 'Unsupported text file. Drop .md, .txt, .css, .js, .ts, .py, .html, .json, .xml, .sql, .sh, .java, .cpp, .c, .csv, or .log files.'), 'err');
      if (dom.fileInput) dom.fileInput.value = '';
      return;
    }

    try {
      var raw = await file.text();
      if (raw.indexOf('\u0000') !== -1) {
        showToast(tr('pmk_err_binary', 'Binary file contents cannot be imported as text.'), 'err');
        return;
      }

      var normalized = raw.replace(/\r\n?/g, '\n');
      var codeLang = ALLOWED_IMPORT_EXTS[ext];
      var loadedText = normalized;
      if (codeLang) {
        // Safely fence source/code/HTML/XML/CSS files with language tag preserving every line & indent
        var fence = '```';
        while (normalized.indexOf(fence) !== -1 && fence.length < 10) {
          fence += '`';
        }
        var cleanTitle = sanitizeFilename(file.name, 'code');
        loadedText = '# ' + cleanTitle + '.' + ext + '\n\n' + fence + codeLang + '\n' + normalized.replace(/\n+$/, '') + '\n' + fence;
      }

      pushUndo();
      state.text = loadedText;
      if (dom.textarea) dom.textarea.value = state.text;
      if (!state.outNameEdited && dom.inpOutName) {
        dom.inpOutName.value = sanitizeFilename(file.name, 'markdown-document');
      }
      schedulePreviewRender(true);
      showToast(tr('pmk_import_ok', 'File loaded cleanly into the editor.'), 'ok');
    } catch (_err) {
      showToast(tr('pmk_err_read', 'Could not read the selected text file.'), 'err');
    } finally {
      if (dom.fileInput) dom.fileInput.value = '';
    }
  }

  /* ----- Unified 94vh Modal Logic ----- */
  function layoutModalStage() {
    if (!state.modalOpen || !dom.modalBody || !dom.modalStage) return;
    var metrics = getPageMetrics();
    var ar = metrics.pxW / metrics.pxH;
    dom.modalStage.style.setProperty('--page-ar', ar.toFixed(4));

    var bodyRect = dom.modalBody.getBoundingClientRect();
    var availW = Math.max(120, bodyRect.width - 24);
    var availH = Math.max(120, bodyRect.height - 24);
    var fitW = Math.min(availW, availH * ar);
    var targetW = state.modalZoomMode === 'fit' ? fitW : Math.round(fitW * state.modalZoomScale);

    dom.modalStage.classList.toggle('is-detail-zoom', state.modalZoomMode !== 'fit');
    dom.modalStage.style.width = Math.max(80, Math.floor(targetW)) + 'px';
    dom.modalStage.style.height = Math.max(80, Math.floor(targetW / ar)) + 'px';
  }

  function updateModalZoomControls() {
    if (dom.btnModalZoomFit) {
      dom.btnModalZoomFit.textContent = state.modalZoomMode === 'fit'
        ? tr('pdf_modal_fit', 'Fit')
        : Math.round(state.modalZoomScale * 100) + '%';
    }
    if (dom.btnModalZoomOut) {
      dom.btnModalZoomOut.disabled = state.modalZoomMode !== 'fit' && state.modalZoomScale <= 0.5;
    }
    if (dom.btnModalZoomIn) {
      dom.btnModalZoomIn.disabled = state.modalZoomMode !== 'fit' && state.modalZoomScale >= 5.0;
    }
  }

  function setModalZoom(mode, scaleVal) {
    state.modalZoomMode = mode;
    if (mode === 'custom' && typeof scaleVal === 'number') {
      state.modalZoomScale = Math.max(0.5, Math.min(5.0, Number(scaleVal.toFixed(2))));
    } else {
      state.modalZoomScale = 1;
    }
    updateModalZoomControls();
    layoutModalStage();
  }

  function openPreviewModal(pageIdx) {
    if (!state.pages.length || !dom.modal || !dom.modalCanvas) return;
    state.modalOpen = true;
    state.modalPageIdx = Math.max(0, Math.min(state.pages.length - 1, pageIdx || 0));
    state.modalZoomMode = 'fit';
    state.modalZoomScale = 1;
    dom.modal.classList.add('is-open');
    renderModalPage();
  }

  function renderModalPage() {
    if (!state.modalOpen || !state.pages.length || !dom.modalCanvas) return;
    var pageModel = state.pages[state.modalPageIdx] || state.pages[0];
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderPageToCanvas(pageModel, dom.modalCanvas, 1.9 * dpr);

    if (dom.modalTitle) {
      dom.modalTitle.textContent = tr('pmk_preview_title', 'Live PDF Preview') + ' (' + pageModel.pageNum + ' / ' + pageModel.totalPages + ')';
    }
    if (dom.modalCounter) {
      dom.modalCounter.textContent = pageModel.pageNum + ' / ' + pageModel.totalPages;
    }
    if (dom.btnModalPrev) dom.btnModalPrev.disabled = state.modalPageIdx <= 0;
    if (dom.btnModalNext) dom.btnModalNext.disabled = state.modalPageIdx >= state.pages.length - 1;

    updateModalZoomControls();
    window.requestAnimationFrame(layoutModalStage);
  }

  function closePreviewModal() {
    state.modalOpen = false;
    if (dom.modal) dom.modal.classList.remove('is-open');
    zeroCanvas(dom.modalCanvas);
  }

  /* ----- Real Selectable & Editable Vector PDF Export via pdf-lib ----- */
  function triggerDownloadBlob(blob, filename) {
    var url = trackObjectUrl(blob);
    var a = document.createElement('a');
    a.setAttribute('href', url);
    a.setAttribute('download', filename);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () {
      releaseObjectUrl(url);
    }, 1500);
  }

  async function handleExportPdf() {
    if (state.isBusy) return;
    if (!state.text.trim()) {
      showToast(tr('pmk_err_empty', 'Write, paste, or import some text before downloading a PDF.'), 'err');
      return;
    }

    state.isBusy = true;
    state.cancelExport = false;
    if (dom.btnDownload) dom.btnDownload.disabled = true;
    if (dom.mobDownload) dom.mobDownload.disabled = true;
    if (dom.topMobDownload) dom.topMobDownload.disabled = true;
    if (dom.progressBox) dom.progressBox.classList.remove('hide');
    if (dom.progressFill) dom.progressFill.style.width = '4%';
    updateHistoryButtons();

    var metrics = getPageMetrics();
    var theme = THEMES[state.themeId] || THEMES.classic;
    var lhRatio = LINE_HEIGHTS[state.spacing] || 1.62;

    try {
      var fObj = getFontObj(state.fontId);
      if (document.fonts && document.fonts.load) {
        try {
          await document.fonts.load('700 24px "' + fObj.family + '"');
        } catch (_fe) {}
      }

      schedulePreviewRender(true);
      var pages = state.pages.length ? state.pages : [{ pageNum: 1, totalPages: 1, blocks: [] }];
      if (dom.progressText) {
        dom.progressText.textContent = tr('pmk_rendering_page', 'Exporting page') + ' 1 / ' + pages.length + '...';
      }

      var result = await exportMarkdownToVectorPdf({
        pages: pages,
        metrics: metrics,
        theme: theme,
        lineHeightRatio: lhRatio,
        defaultRtl: isAr(),
        state: {
          fontSize: state.fontSize,
          dir: state.dir,
          headerText: state.headerText,
          codeLineNumbers: state.codeLineNumbers
        },
        shouldCancel: function () {
          return state.cancelExport;
        },
        onProgress: function (curPage, totalPages) {
          if (dom.progressText) {
            dom.progressText.textContent = tr('pmk_rendering_page', 'Exporting page') + ' ' + curPage + ' / ' + totalPages + '...';
          }
          if (dom.progressFill) {
            dom.progressFill.style.width = Math.max(4, Math.round((curPage / Math.max(1, totalPages)) * 96)) + '%';
          }
        },
        yieldUi: yieldUiThread
      });

      if (!result || result.cancelled || !result.bytes) {
        showToast(tr('pdf_ic_cancelled', 'Cancelled.'), 'err');
        return;
      }

      if (dom.progressFill) dom.progressFill.style.width = '100%';
      var outBlob = new Blob([result.bytes], { type: 'application/pdf' });
      result.bytes = null;
      var outName = sanitizeFilename(dom.inpOutName ? dom.inpOutName.value : 'markdown-document', 'markdown-document') + '.pdf';
      triggerDownloadBlob(outBlob, outName);
      showToast(tr('pmk_export_ok', 'PDF created and downloaded locally.'), 'ok');
    } catch (_err) {
      showToast(tr('pdf_ms_export_err', 'Could not build PDF file.'), 'err');
    } finally {
      state.isBusy = false;
      state.cancelExport = false;
      if (dom.btnDownload) dom.btnDownload.disabled = false;
      if (dom.mobDownload) dom.mobDownload.disabled = false;
      if (dom.topMobDownload) dom.topMobDownload.disabled = false;
      if (dom.progressBox) dom.progressBox.classList.add('hide');
      if (dom.progressFill) dom.progressFill.style.width = '0%';
      updateHistoryButtons();
    }
  }

  /* ----- Control Sync & Mobile View ----- */
  function setDockTab(tabName) {
    state.activeTab = tabName === 'page' ? 'page' : 'style';
    var isStyle = state.activeTab === 'style';
    if (dom.btnTabStyle) {
      dom.btnTabStyle.classList.toggle('is-active', isStyle);
      dom.btnTabStyle.setAttribute('aria-selected', isStyle ? 'true' : 'false');
    }
    if (dom.btnTabPage) {
      dom.btnTabPage.classList.toggle('is-active', !isStyle);
      dom.btnTabPage.setAttribute('aria-selected', !isStyle ? 'true' : 'false');
    }
    if (dom.paneStyle) dom.paneStyle.classList.toggle('hide', !isStyle);
    if (dom.panePage) dom.panePage.classList.toggle('hide', isStyle);
  }

  function setSegmentedActive(container, attrName, value) {
    if (!container) return;
    var btns = container.querySelectorAll('[' + attrName + ']');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-active', btns[i].getAttribute(attrName) === String(value));
    }
  }

  function syncControlsFromState() {
    if (dom.themeGrid) {
      var cards = dom.themeGrid.querySelectorAll('[data-theme-id]');
      for (var i = 0; i < cards.length; i++) {
        cards[i].classList.toggle('is-active', cards[i].dataset.themeId === state.themeId);
      }
    }
    setSegmentedActive(dom.dirSwitch, 'data-dir', state.dir);
    setSegmentedActive(dom.spacingSwitch, 'data-spacing', state.spacing);
    setSegmentedActive(dom.paperSwitch, 'data-paper', state.paper);
    setSegmentedActive(dom.orientSwitch, 'data-orient', state.orient);
    setSegmentedActive(dom.marginSwitch, 'data-margin', state.margin);
    setSegmentedActive(dom.previewZoom, 'data-pzoom', String(state.previewZoom));

    if (dom.selFont) dom.selFont.value = state.fontId;
    if (dom.rngFontSize) dom.rngFontSize.value = String(state.fontSize);
    if (dom.valFontSize) dom.valFontSize.textContent = state.fontSize + 'px';
    if (dom.inpHeader) dom.inpHeader.value = state.headerText;
    if (dom.chkPageNums) dom.chkPageNums.checked = Boolean(state.pageNums);
    if (dom.chkCodeLines) dom.chkCodeLines.checked = Boolean(state.codeLineNumbers);
  }

  function setMobileView(view) {
    state.mobView = view === 'preview' ? 'preview' : 'editor';
    if (dom.shell) dom.shell.classList.toggle('is-mob-preview', state.mobView === 'preview');
    var isPrev = state.mobView === 'preview';
    if (dom.btnMobViewEditor) {
      dom.btnMobViewEditor.classList.toggle('is-active', !isPrev);
      dom.btnMobViewEditor.setAttribute('aria-selected', !isPrev ? 'true' : 'false');
    }
    if (dom.btnMobViewPreview) {
      dom.btnMobViewPreview.classList.toggle('is-active', isPrev);
      dom.btnMobViewPreview.setAttribute('aria-selected', isPrev ? 'true' : 'false');
    }
    if (isPrev) schedulePreviewRender(true);
  }

  /* ----- Event Binding ----- */
  function bindEvents() {
    if (dom.btnImport) dom.btnImport.addEventListener('click', function () {
      if (dom.fileInput) dom.fileInput.click();
    });
    if (dom.mobImport) dom.mobImport.addEventListener('click', function () {
      if (dom.fileInput) dom.fileInput.click();
    });
    if (dom.fileInput) dom.fileInput.addEventListener('change', function () {
      if (dom.fileInput.files && dom.fileInput.files.length) handleImportedFiles(dom.fileInput.files);
    });

    if (dom.btnSample) dom.btnSample.addEventListener('click', function () {
      pushUndo();
      state.text = isAr() ? SAMPLE_AR : SAMPLE_EN;
      if (dom.textarea) dom.textarea.value = state.text;
      schedulePreviewRender(true);
    });

    if (dom.btnUndo) dom.btnUndo.addEventListener('click', performUndo);
    if (dom.mobUndo) dom.mobUndo.addEventListener('click', performUndo);
    if (dom.btnRedo) dom.btnRedo.addEventListener('click', performRedo);
    if (dom.btnClear) dom.btnClear.addEventListener('click', function () {
      if (!state.text) return;
      pushUndo();
      state.text = '';
      if (dom.textarea) dom.textarea.value = '';
      schedulePreviewRender(true);
    });

    if (dom.fmtBar) {
      dom.fmtBar.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pmk-fmt]');
        if (!btn) return;
        applyFormatAction(btn.dataset.pmkFmt);
      });
    }

    if (dom.textarea) {
      var prevSnapshot = '';
      dom.textarea.addEventListener('focus', function () {
        prevSnapshot = dom.textarea.value;
      });
      dom.textarea.addEventListener('input', function () {
        if (Math.abs(dom.textarea.value.length - prevSnapshot.length) > 12 || dom.textarea.value.slice(-1) === '\n') {
          pushUndo(prevSnapshot);
          prevSnapshot = dom.textarea.value;
        }
        state.text = dom.textarea.value;
        schedulePreviewRender(false);
      });
    }

    if (dom.previewScroll) {
      dom.previewScroll.addEventListener('scroll', function () {
        if (scrollHydrateTimer) window.clearTimeout(scrollHydrateTimer);
        scrollHydrateTimer = window.setTimeout(hydrateVisibleSheets, 35);
      }, { passive: true });
    }

    // Drag & Drop text/markdown/code files onto editor
    if (dom.editorDrop) {
      dom.editorDrop.addEventListener('dragover', function (e) {
        e.preventDefault();
        dom.editorDrop.classList.add('is-dragover');
      });
      dom.editorDrop.addEventListener('dragleave', function () {
        dom.editorDrop.classList.remove('is-dragover');
      });
      dom.editorDrop.addEventListener('drop', function (e) {
        e.preventDefault();
        dom.editorDrop.classList.remove('is-dragover');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          handleImportedFiles(e.dataTransfer.files);
        }
      });
    }

    if (dom.btnMobViewEditor) dom.btnMobViewEditor.addEventListener('click', function () { setMobileView('editor'); });
    if (dom.btnMobViewPreview) dom.btnMobViewPreview.addEventListener('click', function () { setMobileView('preview'); });

    // Dock Sheet Mobile Toggle (No dark backdrop)
    if (dom.btnDockToggle) dom.btnDockToggle.addEventListener('click', function () {
      if (!dom.dock) return;
      var open = dom.dock.classList.toggle('is-sheet-open');
      dom.btnDockToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    if (dom.btnSheetClose) dom.btnSheetClose.addEventListener('click', function () {
      if (!dom.dock) return;
      dom.dock.classList.remove('is-sheet-open');
      if (dom.btnDockToggle) dom.btnDockToggle.setAttribute('aria-expanded', 'false');
    });

    if (dom.btnTabStyle) dom.btnTabStyle.addEventListener('click', function () { setDockTab('style'); });
    if (dom.btnTabPage) dom.btnTabPage.addEventListener('click', function () { setDockTab('page'); });

    if (dom.themeGrid) dom.themeGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-theme-id]');
      if (!btn || !THEMES[btn.dataset.themeId]) return;
      state.themeId = btn.dataset.themeId;
      safeStorageSet('imgsfix_pmk_theme', state.themeId);
      syncControlsFromState();
      schedulePreviewRender(true);
    });

    if (dom.dirSwitch) dom.dirSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-dir]');
      if (!btn) return;
      state.dir = btn.dataset.dir;
      syncControlsFromState();
      schedulePreviewRender(true);
    });

    if (dom.selFont) dom.selFont.addEventListener('change', function () {
      state.fontId = dom.selFont.value || 'cairo';
      var f = getFontObj(state.fontId);
      if (document.fonts && document.fonts.load) {
        document.fonts.load('700 24px "' + f.family + '"').then(function () {
          schedulePreviewRender(true);
        }).catch(function () {});
      }
      schedulePreviewRender(true);
    });

    if (dom.rngFontSize) dom.rngFontSize.addEventListener('input', function () {
      state.fontSize = Math.max(12, Math.min(20, parseInt(dom.rngFontSize.value, 10) || 15));
      if (dom.valFontSize) dom.valFontSize.textContent = state.fontSize + 'px';
      schedulePreviewRender(false);
    });

    if (dom.spacingSwitch) dom.spacingSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-spacing]');
      if (!btn) return;
      state.spacing = btn.dataset.spacing;
      syncControlsFromState();
      schedulePreviewRender(true);
    });

    if (dom.paperSwitch) dom.paperSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-paper]');
      if (!btn) return;
      state.paper = btn.dataset.paper;
      syncControlsFromState();
      schedulePreviewRender(true);
    });

    if (dom.orientSwitch) dom.orientSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-orient]');
      if (!btn) return;
      state.orient = btn.dataset.orient;
      syncControlsFromState();
      schedulePreviewRender(true);
    });

    if (dom.marginSwitch) dom.marginSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-margin]');
      if (!btn) return;
      state.margin = btn.dataset.margin;
      syncControlsFromState();
      schedulePreviewRender(true);
    });

    if (dom.inpHeader) dom.inpHeader.addEventListener('input', function () {
      state.headerText = dom.inpHeader.value;
      schedulePreviewRender(false);
    });
    if (dom.btnClearHeader) dom.btnClearHeader.addEventListener('click', function () {
      state.headerText = '';
      if (dom.inpHeader) dom.inpHeader.value = '';
      schedulePreviewRender(true);
    });
    if (dom.chkPageNums) dom.chkPageNums.addEventListener('change', function () {
      state.pageNums = Boolean(dom.chkPageNums.checked);
      schedulePreviewRender(true);
    });
    if (dom.chkCodeLines) dom.chkCodeLines.addEventListener('change', function () {
      var nextVal = Boolean(dom.chkCodeLines.checked);
      if (nextVal === Boolean(state.codeLineNumbers)) return;
      pushUndo(captureSnapshot(state.text, state.codeLineNumbers));
      state.codeLineNumbers = nextVal;
      safeStorageSet('imgsfix_pmk_code_lines', state.codeLineNumbers ? '1' : '0');
      schedulePreviewRender(true);
    });

    if (dom.previewZoom) dom.previewZoom.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pzoom]');
      if (!btn) return;
      state.previewZoom = parseFloat(btn.dataset.pzoom) || 1;
      syncControlsFromState();
      schedulePreviewRender(true);
    });

    if (dom.inpOutName) dom.inpOutName.addEventListener('input', function () {
      state.outNameEdited = true;
    });

    if (dom.btnDownload) dom.btnDownload.addEventListener('click', handleExportPdf);
    if (dom.mobDownload) dom.mobDownload.addEventListener('click', handleExportPdf);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', handleExportPdf);
    if (dom.btnCancel) dom.btnCancel.addEventListener('click', function () {
      state.cancelExport = true;
    });

    // Modal controls
    if (dom.btnOpenModal) dom.btnOpenModal.addEventListener('click', function () { openPreviewModal(0); });
    if (dom.btnModalClose) dom.btnModalClose.addEventListener('click', closePreviewModal);
    if (dom.modal) dom.modal.addEventListener('click', function (e) {
      if (e.target === dom.modal) closePreviewModal();
    });
    if (dom.btnModalPrev) dom.btnModalPrev.addEventListener('click', function () {
      if (state.modalPageIdx > 0) {
        state.modalPageIdx--;
        renderModalPage();
      }
    });
    if (dom.btnModalNext) dom.btnModalNext.addEventListener('click', function () {
      if (state.modalPageIdx < state.pages.length - 1) {
        state.modalPageIdx++;
        renderModalPage();
      }
    });
    if (dom.btnModalZoomOut) dom.btnModalZoomOut.addEventListener('click', function () {
      var next = state.modalZoomMode === 'fit' ? 0.75 : state.modalZoomScale - 0.25;
      setModalZoom('custom', next);
    });
    if (dom.btnModalZoomIn) dom.btnModalZoomIn.addEventListener('click', function () {
      var next = state.modalZoomMode === 'fit' ? 1.25 : state.modalZoomScale + 0.25;
      setModalZoom('custom', next);
    });
    if (dom.btnModalZoomFit) dom.btnModalZoomFit.addEventListener('click', function () {
      setModalZoom('fit');
    });
    if (dom.modalBody) {
      dom.modalBody.addEventListener('wheel', function (e) {
        if (!state.modalOpen || !e.deltaY) return;
        e.preventDefault();
        var prevZoom = state.modalZoomMode === 'fit' ? 1 : state.modalZoomScale;
        var step = e.ctrlKey ? 0.15 : 0.25;
        var nextZoom = Math.max(0.5, Math.min(5.0, Number((prevZoom + (e.deltaY < 0 ? step : -step)).toFixed(2))));
        if (nextZoom === prevZoom && state.modalZoomMode !== 'fit') return;
        var rect = dom.modalBody.getBoundingClientRect();
        var cx = e.clientX - rect.left;
        var cy = e.clientY - rect.top;
        var absX = dom.modalBody.scrollLeft + cx;
        var absY = dom.modalBody.scrollTop + cy;
        setModalZoom('custom', nextZoom);
        var ratio = state.modalZoomScale / prevZoom;
        if (ratio !== 1 && Number.isFinite(ratio)) {
          dom.modalBody.scrollLeft = Math.max(0, Math.round(absX * ratio - cx));
          dom.modalBody.scrollTop = Math.max(0, Math.round(absY * ratio - cy));
        }
      }, { passive: false });
    }

    // Layout-independent keyboard shortcuts using e.code
    document.addEventListener('keydown', function (e) {
      if (state.modalOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          closePreviewModal();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          if (state.modalPageIdx > 0) { state.modalPageIdx--; renderModalPage(); }
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          if (state.modalPageIdx < state.pages.length - 1) { state.modalPageIdx++; renderModalPage(); }
        } else if (e.code === 'Equal' || e.code === 'NumpadAdd') {
          e.preventDefault();
          setModalZoom('custom', (state.modalZoomMode === 'fit' ? 1 : state.modalZoomScale) + 0.25);
        } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          setModalZoom('custom', (state.modalZoomMode === 'fit' ? 1 : state.modalZoomScale) - 0.25);
        } else if (e.code === 'Digit0' || e.code === 'Numpad0') {
          e.preventDefault();
          setModalZoom('fit');
        }
        return;
      }

      var mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.code === 'KeyB' && document.activeElement === dom.textarea) {
        e.preventDefault();
        applyFormatAction('bold');
      } else if (e.code === 'KeyI' && document.activeElement === dom.textarea) {
        e.preventDefault();
        applyFormatAction('italic');
      } else if (e.code === 'KeyZ') {
        if (e.shiftKey) {
          e.preventDefault();
          performRedo();
        } else {
          e.preventDefault();
          performUndo();
        }
      } else if (e.code === 'KeyY') {
        e.preventDefault();
        performRedo();
      } else if (e.code === 'KeyS') {
        e.preventDefault();
        handleExportPdf();
      }
    });

    window.addEventListener('resize', function () {
      schedulePreviewRender(false);
      if (state.modalOpen) layoutModalStage();
    });

    window.addEventListener('beforeunload', function () {
      closePreviewModal();
      zeroCanvas(measureCanvasEl);
      revokeAllObjectUrls();
    });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        schedulePreviewRender(true);
      }).catch(function () {});
    }

    // React dynamically to imgsfix language switcher
    if (window.MutationObserver) {
      var langObs = new MutationObserver(function () {
        populateFontSelect();
        schedulePreviewRender(true);
      });
      langObs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] });
    }
  }

  /* ----- Bootstrap ----- */
  function init() {
    var savedTheme = safeStorageGet('imgsfix_pmk_theme');
    if (savedTheme && THEMES[savedTheme]) state.themeId = savedTheme;
    var savedCodeLines = safeStorageGet('imgsfix_pmk_code_lines');
    if (savedCodeLines === '0') state.codeLineNumbers = false;
    else state.codeLineNumbers = true;

    state.text = isAr() ? SAMPLE_AR : SAMPLE_EN;
    if (dom.textarea) dom.textarea.value = state.text;

    populateFontSelect();
    syncControlsFromState();
    setDockTab('style');
    updateHistoryButtons();
    bindEvents();
    schedulePreviewRender(true);
  }

  init();
}());
