import { PDFDocument, degrees, BlendMode } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_PDF_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB workspace cap
  var MAX_STAMP_BYTES = 25 * 1024 * 1024;      // 25 MB stamp/signature image cap
  var MAX_IMAGE_DIM = 12000;                   // 12000 x 12000 px max dimension guard
  var MAX_CANVAS_PIXELS = 64000000;            // 64 MP export safety cap
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 210, md: 280, lg: 380 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var GRID_ZOOM_KEY = 'imgsfix_psg_grid_zoom';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  var SIGNER_COLORS = ['#0f4ae6', '#059669', '#7c3aed', '#d97706', '#e11d48', '#0284c7'];

  /* Unified 24-Font Library (12 Arabic + 12 English) */
  var FONT_LIBRARY = [
    { id: 'aref_ruqaa', group: 'ar', label: 'Aref Ruqaa',           family: 'Aref Ruqaa',           weight: '700', css: '"Aref Ruqaa", "Amiri", serif',                 sample: 'توقيع' },
    { id: 'amiri',      group: 'ar', label: 'Amiri',                family: 'Amiri',                weight: '700', css: '"Amiri", Georgia, serif',                      sample: 'توقيع' },
    { id: 'cairo',      group: 'ar', label: 'Cairo',                family: 'Cairo',                weight: '800', css: '"Cairo", system-ui, sans-serif',               sample: 'توقيع' },
    { id: 'tajawal',    group: 'ar', label: 'Tajawal',              family: 'Tajawal',              weight: '800', css: '"Tajawal", "Cairo", sans-serif',               sample: 'توقيع' },
    { id: 'changa',     group: 'ar', label: 'Changa',               family: 'Changa',               weight: '800', css: '"Changa", "Cairo", sans-serif',                sample: 'توقيع' },
    { id: 'almarai',    group: 'ar', label: 'Almarai',              family: 'Almarai',              weight: '800', css: '"Almarai", "Cairo", sans-serif',               sample: 'توقيع' },
    { id: 'ibm_ar',     group: 'ar', label: 'IBM Plex Sans Arabic', family: 'IBM Plex Sans Arabic', weight: '700', css: '"IBM Plex Sans Arabic", "Cairo", sans-serif',  sample: 'توقيع' },
    { id: 'readex',     group: 'ar', label: 'Readex Pro',           family: 'Readex Pro',           weight: '700', css: '"Readex Pro", "Cairo", sans-serif',            sample: 'توقيع' },
    { id: 'lalezar',    group: 'ar', label: 'Lalezar',              family: 'Lalezar',              weight: '400', css: '"Lalezar", "Cairo", sans-serif',               sample: 'توقيع' },
    { id: 'reem_kufi',  group: 'ar', label: 'Reem Kufi',            family: 'Reem Kufi',            weight: '700', css: '"Reem Kufi", "Cairo", sans-serif',             sample: 'توقيع' },
    { id: 'el_messiri', group: 'ar', label: 'El Messiri',           family: 'El Messiri',           weight: '700', css: '"El Messiri", "Cairo", sans-serif',            sample: 'توقيع' },
    { id: 'lemonada',   group: 'ar', label: 'Lemonada',             family: 'Lemonada',             weight: '700', css: '"Lemonada", "Cairo", sans-serif',              sample: 'توقيع' },
    { id: 'pacifico',   group: 'en', label: 'Pacifico',             family: 'Pacifico',             weight: '400', css: '"Pacifico", Georgia, cursive',                 sample: 'Signature' },
    { id: 'marker',     group: 'en', label: 'Permanent Marker',     family: 'Permanent Marker',     weight: '400', css: '"Permanent Marker", Impact, cursive',          sample: 'Signature' },
    { id: 'playfair',   group: 'en', label: 'Playfair Display',     family: 'Playfair Display',     weight: '800', css: '"Playfair Display", Georgia, serif',           sample: 'Signature' },
    { id: 'montserrat', group: 'en', label: 'Montserrat',           family: 'Montserrat',           weight: '800', css: '"Montserrat", system-ui, sans-serif',          sample: 'Signature' },
    { id: 'poppins',    group: 'en', label: 'Poppins',              family: 'Poppins',              weight: '800', css: '"Poppins", system-ui, sans-serif',             sample: 'Signature' },
    { id: 'roboto',     group: 'en', label: 'Roboto',               family: 'Roboto',               weight: '800', css: '"Roboto", system-ui, sans-serif',              sample: 'Signature' },
    { id: 'oswald',     group: 'en', label: 'Oswald',               family: 'Oswald',               weight: '700', css: '"Oswald", Impact, sans-serif',                 sample: 'Signature' },
    { id: 'anton',      group: 'en', label: 'Anton',                family: 'Anton',                weight: '400', css: '"Anton", Impact, sans-serif',                  sample: 'Signature' },
    { id: 'bebas',      group: 'en', label: 'Bebas Neue',           family: 'Bebas Neue',           weight: '400', css: '"Bebas Neue", Impact, sans-serif',             sample: 'Signature' },
    { id: 'impact',     group: 'en', label: 'Impact',               family: 'Impact',               weight: '900', css: 'Impact, "Arial Black", sans-serif',            sample: 'Signature' },
    { id: 'luckiest',   group: 'en', label: 'Luckiest Guy',         family: 'Luckiest Guy',         weight: '400', css: '"Luckiest Guy", Impact, sans-serif',           sample: 'Signature' },
    { id: 'bangers',    group: 'en', label: 'Bangers',              family: 'Bangers',              weight: '400', css: '"Bangers", Impact, sans-serif',                sample: 'Signature' }
  ];
  var loadedFonts = new Set();

  var DANGEROUS_SVG_TAGS = {
    script: true,
    iframe: true,
    object: true,
    embed: true,
    foreignobject: true,
    applet: true,
    base: true,
    link: true,
    meta: true,
    audio: true,
    video: true,
    canvas: true,
    frame: true,
    frameset: true
  };

  var ALLOWED_IMAGE_MIMES = {
    'image/png': true,
    'image/jpeg': true,
    'image/webp': true,
    'image/bmp': true,
    'image/x-ms-bmp': true,
    'image/gif': true,
    'image/svg+xml': true
  };

  /* ----- Helpers ----- */
  function api() {
    return window.imgsfix || null;
  }

  function getPdfJsDocumentOptions(pdfBytes) {
    var a = api();
    var base = (a && a.BASE ? a.BASE : '../../');
    if (base.charAt(base.length - 1) !== '/') base += '/';
    var cMapUrl = new URL(base + 'assets/pdfjs/cmaps/', window.location.href).href;
    var standardFontDataUrl = new URL(base + 'assets/pdfjs/standard_fonts/', window.location.href).href;
    return {
      data: pdfBytes,
      cMapUrl: cMapUrl,
      cMapPacked: true,
      standardFontDataUrl: standardFontDataUrl,
      disableFontFace: true,
      useSystemFonts: false
    };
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
    var base = String(raw || fallback || 'signed-document')
      .replace(/\.pdf$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/\.\.+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'signed-document';
  }

  function validateHexColor(raw, fallback) {
    var val = String(raw || '').trim();
    return /^#[0-9a-f]{6}$/i.test(val) ? val.toLowerCase() : (fallback || '#0f4ae6');
  }

  function hexToRgba(hex, alpha01) {
    var clean = validateHexColor(hex, '#0f172a').slice(1);
    var r = parseInt(clean.slice(0, 2), 16) || 0;
    var g = parseInt(clean.slice(2, 4), 16) || 0;
    var b = parseInt(clean.slice(4, 6), 16) || 0;
    var a = Math.max(0, Math.min(1, Number(alpha01)));
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + a.toFixed(3) + ')';
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 MB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function yieldUiThread() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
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

  function createSvgIcon(paths, size) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    var px = String(size || 15);
    svg.setAttribute('width', px);
    svg.setAttribute('height', px);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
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

  function containsArabicChars(text) {
    return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(String(text || ''));
  }

  function getFontObj(id) {
    for (var i = 0; i < FONT_LIBRARY.length; i++) {
      if (FONT_LIBRARY[i].id === id) return FONT_LIBRARY[i];
    }
    return FONT_LIBRARY[0];
  }

  function ensureFontLoaded(fontObj) {
    if (!fontObj || loadedFonts.has(fontObj.id) || !document.fonts || !document.fonts.load) return;
    loadedFonts.add(fontObj.id);
    try {
      document.fonts.load(fontObj.weight + ' 28px "' + fontObj.family + '"').then(function () {
        renderTypePreviewCanvas();
        scheduleStageItemsRedraw();
        scheduleGridOverlayRedraw();
      }).catch(function () {});
    } catch (_e) {}
  }

  /* ----- Strict SVG Sanitizer (DOMParser) ----- */
  function hasUnsafeCssPayload(cssText) {
    if (!cssText) return false;
    var low = String(cssText).toLowerCase();
    if (/(@import|expression\(|javascript:|vbscript:|data:text|-moz-binding|behavior:|https?:|\/\/)/i.test(low)) {
      return true;
    }
    var urlMatches = low.match(/url\(\s*['"]?([^)'"\s]+)/g);
    if (urlMatches) {
      for (var i = 0; i < urlMatches.length; i++) {
        var inner = urlMatches[i].replace(/^url\(\s*['"]?/, '').trim();
        if (inner.charAt(0) !== '#') return true;
      }
    }
    return false;
  }

  function isUnsafeSvgAttrUrl(val) {
    var trimmed = String(val || '').trim();
    if (!trimmed) return false;
    var low = trimmed.toLowerCase();
    if (/^(?:javascript:|vbscript:|data:text|https?:|\/\/)/i.test(low)) return true;
    if (trimmed.charAt(0) === '#') return false;
    if (/^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i.test(low)) return false;
    return true;
  }

  function sanitizeSvgElementTree(el) {
    if (!el || !el.tagName) return;
    var tag = el.tagName.toLowerCase();
    if (DANGEROUS_SVG_TAGS[tag]) {
      if (el.parentNode) el.parentNode.removeChild(el);
      return;
    }
    if (tag === 'style' && hasUnsafeCssPayload(el.textContent || '')) {
      if (el.parentNode) el.parentNode.removeChild(el);
      return;
    }

    var attrs = Array.prototype.slice.call(el.attributes || []);
    for (var i = 0; i < attrs.length; i++) {
      var attr = attrs[i];
      var attrName = String(attr.name || '').toLowerCase();
      var attrVal = String(attr.value || '');
      if (attrName.indexOf('on') === 0) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (attrName === 'xmlns' || attrName.indexOf('xmlns:') === 0) {
        continue;
      }
      if (attrName === 'style' && hasUnsafeCssPayload(attrVal)) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (attrName === 'href' || attrName === 'xlink:href' || attrName === 'src' || attrName === 'action' || attrName === 'formaction') {
        if (isUnsafeSvgAttrUrl(attrVal)) {
          el.removeAttribute(attr.name);
        }
        continue;
      }
      if (/(?:javascript:|vbscript:|data:text)/i.test(attrVal)) {
        el.removeAttribute(attr.name);
      }
    }

    var children = Array.prototype.slice.call(el.children || []);
    for (var c = 0; c < children.length; c++) {
      sanitizeSvgElementTree(children[c]);
    }
  }

  async function sanitizeSvgFileToBlob(file) {
    var rawText = await file.text();
    var parser = new DOMParser();
    var doc = parser.parseFromString(rawText, 'image/svg+xml');
    if (!doc || !doc.documentElement || doc.querySelector('parsererror') || doc.documentElement.tagName.toLowerCase() !== 'svg') {
      throw new Error('INVALID_SVG');
    }
    sanitizeSvgElementTree(doc.documentElement);
    var serialized = new XMLSerializer().serializeToString(doc.documentElement);
    return new Blob([serialized], { type: 'image/svg+xml' });
  }

  /* ----- DOM References ----- */
  var dom = {
    fileInput: document.getElementById('psgFileInput'),
    stampInput: document.getElementById('psgStampInput'),
    inpOutName: document.getElementById('inpPsgOutName'),

    btnAddFiles: document.getElementById('btnPsgAddFiles'),
    btnUndo: document.getElementById('btnPsgUndo'),
    btnRedo: document.getElementById('btnPsgRedo'),
    inlineAdd: document.getElementById('btnPsgInlineAdd'),
    inlineUndo: document.getElementById('btnPsgInlineUndo'),
    btnDeselectAll: document.getElementById('btnPsgDeselectAll'),
    btnClearAll: document.getElementById('btnPsgClearAll'),
    metaStats: document.getElementById('psgMetaStats'),

    viewSwitch: document.getElementById('psgViewSwitch'),
    viewBtns: Array.prototype.slice.call(document.querySelectorAll('[data-psg-view]')),
    stageNavBox: document.getElementById('psgStageNavBox'),
    btnPrevPage: document.getElementById('btnPsgPrevPage'),
    pageCounter: document.getElementById('psgPageCounter'),
    btnNextPage: document.getElementById('btnPsgNextPage'),
    btnZoomOut: document.getElementById('btnPsgZoomOut'),
    zoomReadout: document.getElementById('psgZoomReadout'),
    btnZoomIn: document.getElementById('btnPsgZoomIn'),
    btnStagePreview: document.getElementById('btnPsgStagePreview'),
    gridZoomSwitch: document.getElementById('psgGridZoomSwitch'),

    stageDrop: document.getElementById('psgStageDrop'),
    dropzone: document.getElementById('psgDropzone'),
    dropCard: document.getElementById('psgDropCard'),
    stageScroll: document.getElementById('psgStageScroll'),
    signSlotBanner: document.getElementById('psgSignSlotBanner'),
    signSlotText: document.getElementById('psgSignSlotText'),
    btnCancelSlot: document.getElementById('btnPsgCancelSlot'),
    activePageStage: document.getElementById('psgActivePageStage'),
    activePdfCanvas: document.getElementById('psgActivePdfCanvas'),
    itemsLayer: document.getElementById('psgItemsLayer'),
    gridScroll: document.getElementById('psgGridScroll'),
    pageGrid: document.getElementById('psgPageGrid'),

    dock: document.getElementById('psgDock'),
    dockBody: document.getElementById('psgDockBody'),
    sheetTitle: document.getElementById('psgSheetTitle'),
    btnSheetClose: document.getElementById('btnPsgSheetClose'),
    tabBtns: Array.prototype.slice.call(document.querySelectorAll('[data-psg-tab]')),
    tabPanes: Array.prototype.slice.call(document.querySelectorAll('[data-psg-pane]')),

    topMobDownload: document.getElementById('btnPsgTopMobDownload'),
    mobAdd: document.getElementById('btnPsgMobAdd'),
    mobUndo: document.getElementById('btnPsgMobUndo'),
    mobDownload: document.getElementById('btnPsgMobDownload'),

    // Draw Tab
    btnClearPad: document.getElementById('btnPsgClearPad'),
    drawWrap: document.getElementById('psgDrawWrap'),
    drawPad: document.getElementById('psgDrawPad'),
    inpInkColor: document.getElementById('inpPsgInkColor'),
    inkSwatches: Array.prototype.slice.call(document.querySelectorAll('[data-psg-ink]')),
    inkHex: document.getElementById('psgInkHex'),
    rngPenWidth: document.getElementById('rngPsgPenWidth'),
    valPenWidth: document.getElementById('valPsgPenWidth'),
    btnInsertDraw: document.getElementById('btnPsgInsertDraw'),

    // Type Tab
    inpTypeName: document.getElementById('inpPsgTypeName'),
    selTypeFont: document.getElementById('selPsgTypeFont'),
    btnTypeBold: document.getElementById('btnPsgTypeBold'),
    btnTypeItalic: document.getElementById('btnPsgTypeItalic'),
    inpTypeColor: document.getElementById('inpPsgTypeColor'),
    typeSwatches: Array.prototype.slice.call(document.querySelectorAll('[data-psg-tcol]')),
    typePreviewCanvas: document.getElementById('psgTypePreviewCanvas'),
    btnInsertType: document.getElementById('btnPsgInsertType'),

    // Stamp Upload Tab
    stampDrop: document.getElementById('psgStampDrop'),
    stampCard: document.getElementById('psgStampCard'),
    stampPreviewCanvas: document.getElementById('psgStampPreviewCanvas'),
    stampName: document.getElementById('psgStampName'),
    stampMeta: document.getElementById('psgStampMeta'),
    btnStampReplace: document.getElementById('btnPsgStampReplace'),
    btnStampClear: document.getElementById('btnPsgStampClear'),
    chkRemoveWhiteBg: document.getElementById('chkPsgRemoveWhiteBg'),
    btnInsertStamp: document.getElementById('btnPsgInsertStamp'),

    // Selected Item Inspector
    selCard: document.getElementById('psgSelCard'),
    selTitle: document.getElementById('psgSelTitle'),
    btnSelDup: document.getElementById('btnPsgSelDup'),
    btnSelDel: document.getElementById('btnPsgSelDel'),
    selTextWrap: document.getElementById('psgSelTextWrap'),
    inpSelText: document.getElementById('inpPsgSelText'),
    rngSelOpacity: document.getElementById('rngPsgSelOpacity'),
    valSelOpacity: document.getElementById('valPsgSelOpacity'),
    btnApplySelToScope: document.getElementById('btnPsgApplySelToScope'),

    // Quick Additions
    inpQuickText: document.getElementById('inpPsgQuickText'),
    btnAddText: document.getElementById('btnPsgAddText'),
    btnAddDate: document.getElementById('btnPsgAddDate'),
    btnAddCheck: document.getElementById('btnPsgAddCheck'),

    // Multi-Signers
    signerList: document.getElementById('psgSignerList'),
    inpNewSigner: document.getElementById('inpPsgNewSigner'),
    btnAddSigner: document.getElementById('btnPsgAddSigner'),
    btnInsertPlaceholder: document.getElementById('btnPsgInsertPlaceholder'),

    // Scope & Selection
    targetCount: document.getElementById('psgTargetCount'),
    btnSelAll: document.getElementById('btnPsgSelAll'),
    btnSelNone: document.getElementById('btnPsgSelNone'),
    btnSelOdd: document.getElementById('btnPsgSelOdd'),
    btnSelEven: document.getElementById('btnPsgSelEven'),
    inpRange: document.getElementById('inpPsgRange'),
    rangeHint: document.getElementById('psgRangeHint'),
    scopeBtns: Array.prototype.slice.call(document.querySelectorAll('[data-psg-scope]')),

    // Export
    progressBox: document.getElementById('psgProgressBox'),
    progressText: document.getElementById('psgProgressText'),
    btnCancel: document.getElementById('btnPsgCancel'),
    progressFill: document.getElementById('psgProgressFill'),
    btnExport: document.getElementById('btnPsgExport'),
    ctaLabel: document.getElementById('psgCtaLabel'),

    // Preview Modal
    modal: document.getElementById('psgPreviewModal'),
    modalTitle: document.getElementById('psgModalTitle'),
    modalBody: document.getElementById('psgModalBody'),
    modalStage: document.getElementById('psgModalStage'),
    modalCanvas: document.getElementById('psgModalCanvas'),
    modalItemsLayer: document.getElementById('psgModalItemsLayer'),
    modalCounter: document.getElementById('psgModalCounter'),
    btnModalZoomOut: document.getElementById('btnPsgModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPsgModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPsgModalZoomIn'),
    btnModalClose: document.getElementById('btnPsgModalClose'),
    btnModalPrev: document.getElementById('btnPsgModalPrev'),
    btnModalNext: document.getElementById('btnPsgModalNext')
  };

  /* ----- Workspace State ----- */
  var savedGridZoom = safeStorageGet(GRID_ZOOM_KEY);
  if (savedGridZoom !== 'sm' && savedGridZoom !== 'md' && savedGridZoom !== 'lg') {
    savedGridZoom = 'md';
  }

  var state = {
    files: [], // { id, fileNum, name, size, pageCount, pdfjsDoc, bytes, color }
    pages: [], // { uid, fileId, fileNum, fileName, color, srcPageIndex, visW, visH }
    items: [], // { uid, pageUid, type, xPct, yPct, wPct, hPct, opacity, ... }
    selectedUids: new Set(),
    activePageIdx: 0,
    selectedItemId: null,
    signingPlaceholderId: null,
    viewMode: 'stage', // 'stage' | 'grid'
    stageZoom: 1.0,
    gridZoom: savedGridZoom,
    modalUid: null,
    modalZoomMode: 'fit',
    modalZoom: 1,
    modalAspectRatio: 0.707,
    activeTab: 'draw',
    mobileSheetOpen: false,
    applyScope: 'current', // 'current' | 'selected' | 'all'
    isBusy: false,
    isExporting: false,
    cancelExportRequested: false,

    draw: {
      color: '#0f4ae6',
      penWidth: 3,
      strokes: [] // array of stroke point arrays [{x, y}] normalized 0..1 inside draw pad
    },
    typed: {
      text: '',
      fontId: 'pacifico',
      bold: true,
      italic: false,
      color: '#0f4ae6'
    },
    stamp: {
      activeAssetId: null,
      removeWhiteBg: false
    },
    signers: [
      { id: 'party1', labelKey: 'psg_role_p1', fallback: 'First Party', color: '#0f4ae6' },
      { id: 'party2', labelKey: 'psg_role_p2', fallback: 'Second Party', color: '#059669' },
      { id: 'witness', labelKey: 'psg_role_witness', fallback: 'Witness', color: '#7c3aed' }
    ],
    activeSignerId: 'party1',

    undoStack: [],
    redoStack: []
  };

  var stampAssets = new Map(); // assetId -> { id, name, width, height, rawImg, cleanImg, rawUrl, cleanUrl, cleanPromise }
  var cardMap = new Map();     // pageUid -> { el, wrap, stage, canvas, overlay, zoomBtn, seqEl, fileTag, statusEl, countEl, hasBaseRender, renderedKey, renderTask, visW, visH }
  var placedDomMap = new Map(); // itemUid -> { el, canvas, delBtn, phBtn }
  var modalPlacedDomMap = new Map(); // itemUid -> { el, canvas, delBtn, phBtn }
  var renderQueue = [];
  var activeRenders = 0;
  var MAX_CONCURRENT_RENDERS = 3;
  var thumbObserver = null;
  var bgFallbackTimer = null;
  var activeStageTask = null;
  var modalRenderTask = null;
  var activeStageRenderPageUid = null;
  var activeStageVisW = 595;
  var activeStageVisH = 842;

  var nextFileId = 1;
  var nextPageUid = 1;
  var nextItemUid = 1;
  var nextStampId = 1;
  var nextSignerIdx = 1;
  var isRangeEditing = false;

  /* ----- History Snapshots ----- */
  function cloneItem(it) {
    var copy = {
      uid: it.uid,
      pageUid: it.pageUid,
      type: it.type,
      xPct: it.xPct,
      yPct: it.yPct,
      wPct: it.wPct,
      hPct: it.hPct,
      opacity: it.opacity
    };
    if (it.color) copy.color = it.color;
    if (it.text !== undefined) copy.text = it.text;
    if (it.fontId) copy.fontId = it.fontId;
    if (it.bold !== undefined) copy.bold = Boolean(it.bold);
    if (it.italic !== undefined) copy.italic = Boolean(it.italic);
    if (it.strokes) {
      copy.strokes = it.strokes.map(function (st) {
        return st.map(function (pt) { return { x: pt.x, y: pt.y }; });
      });
    }
    if (it.strokeRatio !== undefined) copy.strokeRatio = it.strokeRatio;
    if (it.stampAssetId !== undefined) copy.stampAssetId = it.stampAssetId;
    if (it.removeWhiteBg !== undefined) copy.removeWhiteBg = Boolean(it.removeWhiteBg);
    if (it.signerId) copy.signerId = it.signerId;
    if (it.signerLabel) copy.signerLabel = it.signerLabel;
    return copy;
  }

  function takeSnapshot() {
    return {
      items: state.items.map(cloneItem),
      selectedUids: Array.from(state.selectedUids),
      activePageIdx: state.activePageIdx,
      selectedItemId: state.selectedItemId
    };
  }

  function applySnapshot(snap) {
    if (!snap) return;
    state.items = snap.items.map(cloneItem);
    state.selectedUids = new Set(snap.selectedUids || []);
    if (typeof snap.activePageIdx === 'number' && state.pages.length) {
      state.activePageIdx = Math.max(0, Math.min(state.pages.length - 1, snap.activePageIdx));
    }
    state.selectedItemId = snap.selectedItemId || null;
    if (state.signingPlaceholderId && !getItemByUid(state.signingPlaceholderId)) {
      state.signingPlaceholderId = null;
    }
    if (state.selectedItemId && !getItemByUid(state.selectedItemId)) {
      state.selectedItemId = null;
    }
    syncRangeFromSelection();
    renderActiveStagePage(false);
    renderStageItems();
    renderModalItems();
    syncSelectedInspector();
    updateCardStates();
    scheduleGridOverlayRedraw();
    updateDynamicCounters();
    updateHistoryButtons();
  }

  function pushUndo() {
    state.undoStack.push(takeSnapshot());
    if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
    state.redoStack = [];
    updateHistoryButtons();
  }

  function undo() {
    if (!state.undoStack.length || state.isBusy) return;
    state.redoStack.push(takeSnapshot());
    var prev = state.undoStack.pop();
    applySnapshot(prev);
  }

  function redo() {
    if (!state.redoStack.length || state.isBusy) return;
    state.undoStack.push(takeSnapshot());
    var next = state.redoStack.pop();
    applySnapshot(next);
  }

  function updateHistoryButtons() {
    var canUndo = state.undoStack.length > 0 && !state.isBusy;
    var canRedo = state.redoStack.length > 0 && !state.isBusy;
    if (dom.btnUndo) dom.btnUndo.disabled = !canUndo;
    if (dom.btnRedo) dom.btnRedo.disabled = !canRedo;
    if (dom.mobUndo) dom.mobUndo.disabled = !canUndo;
    if (dom.inlineUndo) dom.inlineUndo.disabled = !canUndo;
  }

  /* ----- Helpers & Lookup ----- */
  function getFileById(fileId) {
    for (var i = 0; i < state.files.length; i++) {
      if (state.files[i].id === fileId) return state.files[i];
    }
    return null;
  }

  function getPageIndexByUid(uid) {
    for (var i = 0; i < state.pages.length; i++) {
      if (state.pages[i].uid === uid) return i;
    }
    return -1;
  }

  function getActivePage() {
    if (!state.pages.length) return null;
    var idx = Math.max(0, Math.min(state.pages.length - 1, state.activePageIdx));
    return state.pages[idx] || null;
  }

  function getItemByUid(uid) {
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].uid === uid) return state.items[i];
    }
    return null;
  }

  function getItemsForPage(pageUid) {
    var list = [];
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].pageUid === pageUid) list.push(state.items[i]);
    }
    return list;
  }

  function getTotalWorkspaceBytes() {
    var sum = 0;
    for (var i = 0; i < state.files.length; i++) sum += state.files[i].size;
    return sum;
  }

  function isMobileViewport() {
    return window.matchMedia && window.matchMedia('(max-width: 1024px)').matches;
  }

  function setBusy(busy) {
    state.isBusy = Boolean(busy);
    updateDynamicCounters();
    updateHistoryButtons();
  }

  /* ----- Populate 24 Fonts ----- */
  function populateFontSelect() {
    if (!dom.selTypeFont) return;
    while (dom.selTypeFont.firstChild) dom.selTypeFont.removeChild(dom.selTypeFont.firstChild);

    var arGroup = document.createElement('optgroup');
    arGroup.label = tr('pwm_fonts_ar', 'Arabic Fonts (12)');
    var enGroup = document.createElement('optgroup');
    enGroup.label = tr('pwm_fonts_en', 'English Fonts (12)');

    for (var i = 0; i < FONT_LIBRARY.length; i++) {
      var f = FONT_LIBRARY[i];
      var opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = f.label + ' — ' + f.sample;
      if (f.group === 'ar') arGroup.appendChild(opt);
      else enGroup.appendChild(opt);
    }
    dom.selTypeFont.appendChild(enGroup);
    dom.selTypeFont.appendChild(arGroup);
    dom.selTypeFont.value = state.typed.fontId;
  }

  /* ----- Draw Pad Engine (Smooth Quadratic Midpoints) ----- */
  function resizeDrawPadCanvas() {
    if (!dom.drawPad || !dom.drawWrap) return;
    var rect = dom.drawWrap.getBoundingClientRect();
    var w = Math.max(240, Math.round(rect.width || 320));
    var h = Math.max(110, Math.round(rect.height || 128));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var targetW = Math.round(w * dpr);
    var targetH = Math.round(h * dpr);
    if (dom.drawPad.width !== targetW || dom.drawPad.height !== targetH) {
      dom.drawPad.width = targetW;
      dom.drawPad.height = targetH;
      renderDrawPadStrokes();
    }
  }

  function renderSmoothStrokesToContext(ctx, strokes, boxX, boxY, boxW, boxH, color, lineWidthPx) {
    if (!strokes || !strokes.length) return;
    ctx.save();
    ctx.strokeStyle = validateHexColor(color, '#0f4ae6');
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = Math.max(1, lineWidthPx);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (var i = 0; i < strokes.length; i++) {
      var pts = strokes[i];
      if (!pts || !pts.length) continue;
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(boxX + pts[0].x * boxW, boxY + pts[0].y * boxH, Math.max(1, ctx.lineWidth * 0.55), 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      var x0 = boxX + pts[0].x * boxW;
      var y0 = boxY + pts[0].y * boxH;
      ctx.moveTo(x0, y0);
      for (var k = 1; k < pts.length - 1; k++) {
        var cx = boxX + pts[k].x * boxW;
        var cy = boxY + pts[k].y * boxH;
        var nx = boxX + pts[k + 1].x * boxW;
        var ny = boxY + pts[k + 1].y * boxH;
        ctx.quadraticCurveTo(cx, cy, (cx + nx) * 0.5, (cy + ny) * 0.5);
      }
      var last = pts[pts.length - 1];
      ctx.lineTo(boxX + last.x * boxW, boxY + last.y * boxH);
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderDrawPadStrokes() {
    if (!dom.drawPad) return;
    var cw = dom.drawPad.width;
    var ch = dom.drawPad.height;
    if (!cw || !ch) return;
    var ctx = dom.drawPad.getContext('2d');
    ctx.clearRect(0, 0, cw, ch);
    var dpr = cw / Math.max(240, dom.drawWrap.clientWidth || 320);
    renderSmoothStrokesToContext(ctx, state.draw.strokes, 0, 0, cw, ch, state.draw.color, state.draw.penWidth * dpr);
    if (dom.drawWrap) {
      dom.drawWrap.classList.toggle('has-ink', state.draw.strokes.length > 0);
    }
  }

  function clearDrawPad() {
    state.draw.strokes = [];
    renderDrawPadStrokes();
  }

  function extractTrimmedSignatureData() {
    if (!state.draw.strokes.length) return null;
    var minX = 1, minY = 1, maxX = 0, maxY = 0;
    var count = 0;
    for (var s = 0; s < state.draw.strokes.length; s++) {
      var pts = state.draw.strokes[s];
      for (var p = 0; p < pts.length; p++) {
        minX = Math.min(minX, pts[p].x);
        minY = Math.min(minY, pts[p].y);
        maxX = Math.max(maxX, pts[p].x);
        maxY = Math.max(maxY, pts[p].y);
        count++;
      }
    }
    if (!count) return null;

    var padW = Math.max(240, dom.drawWrap ? dom.drawWrap.clientWidth : 320);
    var padH = Math.max(110, dom.drawWrap ? dom.drawWrap.clientHeight : 128);
    var pxMargin = (state.draw.penWidth + 6);
    var mx = pxMargin / padW;
    var my = pxMargin / padH;

    minX = Math.max(0, minX - mx);
    minY = Math.max(0, minY - my);
    maxX = Math.min(1, maxX + mx);
    maxY = Math.min(1, maxY + my);

    var spanX = Math.max(0.06, maxX - minX);
    var spanY = Math.max(0.06, maxY - minY);
    var trimmed = state.draw.strokes.map(function (st) {
      return st.map(function (pt) {
        return {
          x: Math.max(0, Math.min(1, (pt.x - minX) / spanX)),
          y: Math.max(0, Math.min(1, (pt.y - minY) / spanY))
        };
      });
    });

    var realW = spanX * padW;
    var realH = spanY * padH;
    var aspect = Math.max(0.65, Math.min(5.2, realW / Math.max(16, realH)));
    var strokeRatio = Math.max(0.014, Math.min(0.09, state.draw.penWidth / Math.max(24, realH)));

    return {
      strokes: trimmed,
      aspect: aspect,
      strokeRatio: strokeRatio,
      color: validateHexColor(state.draw.color, '#0f4ae6')
    };
  }

  /* ----- Type Signature Engine ----- */
  function getTypedSignatureText() {
    var val = String(state.typed.text || '').trim();
    if (val) return val;
    return isAr() ? 'توقيعي' : 'Alex Morgan';
  }

  function buildCanvasFontStr(fontId, sizePx, isBold, isItalic) {
    var fontObj = getFontObj(fontId);
    ensureFontLoaded(fontObj);
    var stylePart = isItalic ? 'italic ' : '';
    var weightPart = isBold ? (Number(fontObj.weight) >= 800 ? fontObj.weight : '700') : '400';
    return stylePart + weightPart + ' ' + Math.round(sizePx) + 'px ' + fontObj.css;
  }

  function computeTextBoxAspect(text, fontId, isBold, isItalic) {
    var c = document.createElement('canvas');
    try {
      var ctx = c.getContext('2d');
      var samplePx = 64;
      ctx.font = buildCanvasFontStr(fontId, samplePx, isBold, isItalic);
      var m = ctx.measureText(text || 'Sign');
      var tw = Math.max(32, m.width + 26);
      var th = samplePx * 1.42;
      return Math.max(1.2, Math.min(7.5, tw / th));
    } finally {
      zeroCanvas(c);
    }
  }

  function renderTypePreviewCanvas() {
    if (!dom.typePreviewCanvas) return;
    var c = dom.typePreviewCanvas;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = 310;
    var h = 62;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);

    var txt = getTypedSignatureText();
    var hasAr = containsArabicChars(txt);
    var fontSize = 36;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.font = buildCanvasFontStr(state.typed.fontId, fontSize, state.typed.bold, state.typed.italic);
    var measured = ctx.measureText(txt).width;
    if (measured > w - 24) {
      fontSize = Math.max(15, fontSize * ((w - 24) / Math.max(1, measured)));
      ctx.font = buildCanvasFontStr(state.typed.fontId, fontSize, state.typed.bold, state.typed.italic);
    }
    ctx.fillStyle = validateHexColor(state.typed.color, '#0f4ae6');
    ctx.direction = hasAr ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, w / 2, h / 2 + 1);
    ctx.restore();
  }

  /* ----- Uploaded Stamp + Remove White Background Engine ----- */
  function isAllowedStampFile(file) {
    if (!file) return false;
    if (ALLOWED_IMAGE_MIMES[file.type]) return true;
    var lower = String(file.name || '').toLowerCase();
    return /\.(png|jpe?g|webp|bmp|gif|svg)$/i.test(lower);
  }

  function loadImageFromBlobUrl(url) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('IMAGE_DECODE_FAIL')); };
      img.src = url;
    });
  }

  function generateCleanWhiteBgCanvas(rawImg) {
    var srcW = rawImg.naturalWidth || rawImg.width || 1;
    var srcH = rawImg.naturalHeight || rawImg.height || 1;
    var scale = 1;
    if (srcW * srcH > 4000000) {
      scale = Math.sqrt(4000000 / (srcW * srcH));
    }
    var w = Math.max(1, Math.round(srcW * scale));
    var h = Math.max(1, Math.round(srcH * scale));

    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(rawImg, 0, 0, w, h);

    var imgData = ctx.getImageData(0, 0, w, h);
    var data = imgData.data;
    for (var i = 0; i < data.length; i += 4) {
      var a = data[i + 3];
      if (a === 0) continue;
      var r = data[i];
      var g = data[i + 1];
      var b = data[i + 2];
      var minC = Math.min(r, g, b);
      var maxC = Math.max(r, g, b);
      var luma = 0.299 * r + 0.587 * g + 0.114 * b;
      var chroma = maxC - minC;

      // Remove bright neutral paper background cleanly while preserving dark/colored stamp ink
      if (luma >= 232 && chroma < 38) {
        data[i + 3] = 0;
      } else if (luma >= 198 && chroma < 45) {
        var fade = Math.max(0, Math.min(1, (232 - luma) / 34));
        data[i + 3] = Math.round(a * fade);
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  function getActiveStampAsset() {
    return state.stamp.activeAssetId ? stampAssets.get(state.stamp.activeAssetId) || null : null;
  }

  function ensureAssetCleanCanvas(asset) {
    if (!asset || !asset.rawImg) return null;
    if (!asset.cleanCanvas) {
      asset.cleanCanvas = generateCleanWhiteBgCanvas(asset.rawImg);
    }
    return asset.cleanCanvas;
  }

  function updateStampUi() {
    var asset = getActiveStampAsset();
    var hasAsset = Boolean(asset);
    if (dom.stampDrop) dom.stampDrop.classList.toggle('hide', hasAsset);
    if (dom.stampCard) dom.stampCard.classList.toggle('hide', !hasAsset);
    if (dom.btnInsertStamp) dom.btnInsertStamp.disabled = !hasAsset || !state.pages.length || state.isBusy;

    if (hasAsset && dom.stampPreviewCanvas) {
      if (dom.stampName) dom.stampName.textContent = asset.name;
      if (dom.stampMeta) dom.stampMeta.textContent = asset.width + ' × ' + asset.height + ' px';

      var src = state.stamp.removeWhiteBg ? ensureAssetCleanCanvas(asset) : asset.rawImg;
      var c = dom.stampPreviewCanvas;
      var cw = 104;
      var ch = 88;
      c.width = cw;
      c.height = ch;
      var ctx = c.getContext('2d');
      ctx.clearRect(0, 0, cw, ch);
      if (src) {
        var fit = Math.min(cw / Math.max(1, asset.width), ch / Math.max(1, asset.height));
        var dw = asset.width * fit;
        var dh = asset.height * fit;
        ctx.drawImage(src, (cw - dw) * 0.5, (ch - dh) * 0.5, dw, dh);
      }
    } else if (dom.stampPreviewCanvas) {
      zeroCanvas(dom.stampPreviewCanvas);
    }
  }

  async function handleStampFile(file) {
    if (!file) return;
    if (!isAllowedStampFile(file)) {
      showToast(tr('pwm_err_logo_type', 'Unsupported image format. Choose PNG, JPG, WebP, BMP, GIF, or SVG.'), 'err');
      return;
    }
    if (file.size > MAX_STAMP_BYTES) {
      showToast(tr('pwm_err_logo_size', 'Image file must be under 25 MB.'), 'err');
      return;
    }

    var url = null;
    try {
      var isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name || '');
      var safeBlob = isSvg ? await sanitizeSvgFileToBlob(file) : file;
      url = trackObjectUrl(safeBlob);
      var img = await loadImageFromBlobUrl(url);
      var natW = img.naturalWidth || img.width || 0;
      var natH = img.naturalHeight || img.height || 0;
      if (!natW || !natH || natW > MAX_IMAGE_DIM || natH > MAX_IMAGE_DIM) {
        releaseObjectUrl(url);
        showToast(tr('psg_err_stamp_dim', 'Image dimensions exceed 12,000 × 12,000 px limit.'), 'err');
        return;
      }

      var assetId = 'st_' + (nextStampId++);
      stampAssets.set(assetId, {
        id: assetId,
        name: sanitizeFilename(file.name, 'stamp'),
        width: natW,
        height: natH,
        rawUrl: url,
        rawImg: img,
        cleanCanvas: null
      });
      state.stamp.activeAssetId = assetId;
      updateStampUi();
      showToast(tr('psg_stamp_loaded', 'Signature stamp loaded locally.'), 'ok');
    } catch (_err) {
      if (url) releaseObjectUrl(url);
      showToast(tr('psg_err_stamp_load', 'Could not decode this signature or stamp image.'), 'err');
    } finally {
      if (dom.stampInput) dom.stampInput.value = '';
    }
  }

  function clearActiveStamp() {
    state.stamp.activeAssetId = null;
    updateStampUi();
  }

  /* ----- Item Rendering (Shared between Stage Items, Grid Miniatures, and High-DPI PDF Export) ----- */
  function renderItemToContext(ctx, item, boxW, boxH, forExport) {
    ctx.save();
    ctx.clearRect(0, 0, boxW, boxH);
    ctx.globalAlpha = Math.max(0.15, Math.min(1, (Number(item.opacity) || 100) / 100));

    if (item.type === 'draw') {
      var lw = Math.max(1.2, boxH * (Number(item.strokeRatio) || 0.032));
      renderSmoothStrokesToContext(ctx, item.strokes || [], 0, 0, boxW, boxH, item.color || '#0f4ae6', lw);
    } else if (item.type === 'type') {
      var txt = String(item.text || '');
      var hasAr = containsArabicChars(txt);
      var fSize = Math.max(10, boxH * 0.68);
      ctx.font = buildCanvasFontStr(item.fontId || 'pacifico', fSize, item.bold !== false, Boolean(item.italic));
      var measured = ctx.measureText(txt).width;
      if (measured > boxW * 0.94) {
        fSize = Math.max(8, fSize * ((boxW * 0.94) / Math.max(1, measured)));
        ctx.font = buildCanvasFontStr(item.fontId || 'pacifico', fSize, item.bold !== false, Boolean(item.italic));
      }
      ctx.fillStyle = validateHexColor(item.color, '#0f4ae6');
      ctx.direction = hasAr ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, boxW * 0.5, boxH * 0.52);
    } else if (item.type === 'stamp') {
      var asset = item.stampAssetId ? stampAssets.get(item.stampAssetId) : null;
      if (asset) {
        var imgSrc = item.removeWhiteBg ? ensureAssetCleanCanvas(asset) : asset.rawImg;
        if (imgSrc) {
          ctx.drawImage(imgSrc, 0, 0, boxW, boxH);
        }
      }
    } else if (item.type === 'text') {
      var noteTxt = String(item.text || '');
      var noteAr = containsArabicChars(noteTxt);
      var nSize = Math.max(9, boxH * 0.58);
      ctx.font = buildCanvasFontStr(item.fontId || (noteAr ? 'cairo' : 'roboto'), nSize, Boolean(item.bold), Boolean(item.italic));
      var mText = ctx.measureText(noteTxt).width;
      if (mText > boxW * 0.94) {
        nSize = Math.max(7, nSize * ((boxW * 0.94) / Math.max(1, mText)));
        ctx.font = buildCanvasFontStr(item.fontId || (noteAr ? 'cairo' : 'roboto'), nSize, Boolean(item.bold), Boolean(item.italic));
      }
      ctx.fillStyle = validateHexColor(item.color, '#0f172a');
      ctx.direction = noteAr ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(noteTxt, boxW * 0.5, boxH * 0.52);
    } else if (item.type === 'check') {
      var pad = Math.min(boxW, boxH) * 0.18;
      ctx.strokeStyle = validateHexColor(item.color, '#059669');
      ctx.lineWidth = Math.max(2, Math.min(boxW, boxH) * 0.14);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pad, boxH * 0.54);
      ctx.lineTo(boxW * 0.43, boxH - pad);
      ctx.lineTo(boxW - pad, pad);
      ctx.stroke();
    } else if (item.type === 'placeholder') {
      var col = validateHexColor(item.color, '#0f4ae6');
      ctx.fillStyle = hexToRgba(col, 0.10);
      ctx.fillRect(0, 0, boxW, boxH);
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, Math.min(boxW, boxH) * 0.045);
      ctx.setLineDash([Math.max(4, boxH * 0.14), Math.max(3, boxH * 0.10)]);
      ctx.strokeRect(ctx.lineWidth * 0.5, ctx.lineWidth * 0.5, boxW - ctx.lineWidth, boxH - ctx.lineWidth);
      ctx.setLineDash([]);

      var roleLabel = String(item.signerLabel || tr('psg_role_p1', 'First Party'));
      var phTxt = '[ ' + tr('psg_sign_here_tag', 'Sign Here') + ': ' + roleLabel + ' ]';
      var phAr = containsArabicChars(phTxt);
      var phSize = Math.max(9, boxH * 0.34);
      ctx.font = buildCanvasFontStr(phAr ? 'cairo' : 'montserrat', phSize, true, false);
      var phMeas = ctx.measureText(phTxt).width;
      if (phMeas > boxW * 0.88) {
        phSize = Math.max(7, phSize * ((boxW * 0.88) / Math.max(1, phMeas)));
        ctx.font = buildCanvasFontStr(phAr ? 'cairo' : 'montserrat', phSize, true, false);
      }
      ctx.fillStyle = col;
      ctx.direction = phAr ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(phTxt, boxW * 0.5, boxH * 0.52);
    }

    ctx.restore();
  }

  /* ----- Target Pages & Selection Logic ----- */
  function getTargetPageIndicesForScope() {
    var total = state.pages.length;
    var indices = [];
    if (!total) return indices;

    if (state.applyScope === 'all') {
      for (var i = 0; i < total; i++) indices.push(i);
      return indices;
    }
    if (state.applyScope === 'selected') {
      for (var k = 0; k < total; k++) {
        if (state.selectedUids.has(state.pages[k].uid)) indices.push(k);
      }
      return indices;
    }
    var idx = Math.max(0, Math.min(total - 1, state.activePageIdx));
    indices.push(idx);
    return indices;
  }

  function applyRangeTextToSelection(txt) {
    var total = state.pages.length;
    state.selectedUids.clear();
    if (!total) {
      updateCardStates();
      updateDynamicCounters();
      return;
    }

    var clean = String(txt || '').trim();
    if (!clean) {
      setRangeHint(tr('psg_range_hint', 'Select pages via grid checkboxes or range input.'), false);
      updateCardStates();
      updateDynamicCounters();
      return;
    }

    var hasWarn = false;
    var parts = clean.split(',');
    for (var i = 0; i < parts.length; i++) {
      var token = parts[i].trim();
      if (!token) continue;
      if (/^\d+$/.test(token)) {
        var n = parseInt(token, 10);
        if (n >= 1 && n <= total) state.selectedUids.add(state.pages[n - 1].uid);
        else hasWarn = true;
      } else if (/^\d+\s*-\s*\d+$/.test(token)) {
        var bounds = token.split('-');
        var a = parseInt(bounds[0].trim(), 10);
        var b = parseInt(bounds[1].trim(), 10);
        if (a < 1 || b < 1 || a > total || b > total) hasWarn = true;
        var lo = Math.max(1, Math.min(a, b));
        var hi = Math.min(total, Math.max(a, b));
        for (var p = lo; p <= hi; p++) {
          state.selectedUids.add(state.pages[p - 1].uid);
        }
      } else {
        hasWarn = true;
      }
    }

    if (hasWarn) {
      setRangeHint(tr('pdf_ms_range_warn', 'Valid page numbers are 1 to ') + total + '.', true);
    } else {
      setRangeHint(tr('psg_range_hint', 'Select pages via grid checkboxes or range input.'), false);
    }

    updateCardStates();
    updateDynamicCounters();
  }

  function setRangeHint(msg, isErr) {
    if (!dom.rangeHint) return;
    dom.rangeHint.textContent = msg || tr('psg_range_hint', 'Select pages via grid checkboxes or range input.');
    dom.rangeHint.classList.toggle('is-err', Boolean(isErr));
  }

  function syncRangeFromSelection() {
    if (!dom.inpRange || isRangeEditing) return;
    if (!state.pages.length || !state.selectedUids.size) {
      dom.inpRange.value = '';
      return;
    }
    var nums = [];
    for (var i = 0; i < state.pages.length; i++) {
      if (state.selectedUids.has(state.pages[i].uid)) nums.push(i + 1);
    }
    var ranges = [];
    var start = nums[0];
    var prev = nums[0];
    for (var k = 1; k < nums.length; k++) {
      if (nums[k] === prev + 1) {
        prev = nums[k];
      } else {
        ranges.push(start === prev ? String(start) : start + '-' + prev);
        start = nums[k];
        prev = nums[k];
      }
    }
    ranges.push(start === prev ? String(start) : start + '-' + prev);
    dom.inpRange.value = ranges.join(', ');
  }

  function selectAllPages() {
    if (!state.pages.length || state.isBusy) return;
    pushUndo();
    for (var i = 0; i < state.pages.length; i++) state.selectedUids.add(state.pages[i].uid);
    syncRangeFromSelection();
    updateCardStates();
    updateDynamicCounters();
  }

  function deselectAllPages() {
    if (!state.pages.length || state.isBusy) return;
    pushUndo();
    state.selectedUids.clear();
    syncRangeFromSelection();
    updateCardStates();
    updateDynamicCounters();
  }

  function selectOddPages() {
    if (!state.pages.length || state.isBusy) return;
    pushUndo();
    state.selectedUids.clear();
    for (var i = 0; i < state.pages.length; i++) {
      if ((i + 1) % 2 === 1) state.selectedUids.add(state.pages[i].uid);
    }
    state.applyScope = 'selected';
    syncScopeButtons();
    syncRangeFromSelection();
    updateCardStates();
    updateDynamicCounters();
  }

  function selectEvenPages() {
    if (!state.pages.length || state.isBusy) return;
    pushUndo();
    state.selectedUids.clear();
    for (var i = 0; i < state.pages.length; i++) {
      if ((i + 1) % 2 === 0) state.selectedUids.add(state.pages[i].uid);
    }
    state.applyScope = 'selected';
    syncScopeButtons();
    syncRangeFromSelection();
    updateCardStates();
    updateDynamicCounters();
  }

  function togglePageSelected(uid) {
    if (state.isBusy) return;
    pushUndo();
    if (state.selectedUids.has(uid)) state.selectedUids.delete(uid);
    else state.selectedUids.add(uid);
    syncRangeFromSelection();
    updateCardStates();
    updateDynamicCounters();
  }

  function syncScopeButtons() {
    dom.scopeBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.psgScope === state.applyScope);
    });
  }

  /* ----- Item Insertion & Placeholder Signing ----- */
  function placePayloadAtScope(payload, defaultWidthPct, aspect) {
    if (!state.pages.length || state.isBusy) {
      showToast(tr('psg_err_load_pdf', 'Load a PDF document first.'), 'err');
      return;
    }

    // Check if signing a specific placeholder box!
    if (state.signingPlaceholderId && (payload.type === 'draw' || payload.type === 'type' || payload.type === 'stamp')) {
      var targetSlot = getItemByUid(state.signingPlaceholderId);
      if (targetSlot) {
        pushUndo();
        targetSlot.type = payload.type;
        delete targetSlot.signerId;
        delete targetSlot.signerLabel;
        targetSlot.color = payload.color;
        targetSlot.text = payload.text;
        targetSlot.fontId = payload.fontId;
        targetSlot.bold = payload.bold;
        targetSlot.italic = payload.italic;
        targetSlot.strokes = payload.strokes ? payload.strokes.map(function (s) { return s.slice(); }) : undefined;
        targetSlot.strokeRatio = payload.strokeRatio;
        targetSlot.stampAssetId = payload.stampAssetId;
        targetSlot.removeWhiteBg = payload.removeWhiteBg;

        // Preserve box center while matching natural signature aspect cleanly inside page
        var cx = targetSlot.xPct + targetSlot.wPct * 0.5;
        var cy = targetSlot.yPct + targetSlot.hPct * 0.5;
        var page = state.pages[getPageIndexByUid(targetSlot.pageUid)];
        var pageAr = page ? (page.visW / Math.max(1, page.visH)) : 0.707;
        var newWPct = Math.max(0.14, Math.min(0.45, targetSlot.wPct));
        var newHPct = Math.max(0.035, Math.min(0.32, (newWPct * pageAr) / Math.max(0.4, aspect)));
        targetSlot.wPct = newWPct;
        targetSlot.hPct = newHPct;
        targetSlot.xPct = Math.max(0.02, Math.min(0.98 - newWPct, cx - newWPct * 0.5));
        targetSlot.yPct = Math.max(0.02, Math.min(0.98 - newHPct, cy - newHPct * 0.5));

        state.selectedItemId = targetSlot.uid;
        state.signingPlaceholderId = null;
        updateSignSlotBanner();
        setViewMode('stage');
        renderStageItems();
        syncSelectedInspector();
        updateCardStates();
        scheduleGridOverlayRedraw();
        updateDynamicCounters();
        if (isMobileViewport()) setMobileSheetOpen(false);
        showToast(tr('psg_slot_signed', 'Signature placed in placeholder box!'), 'ok');
        return;
      }
    }

    var targetIndices = getTargetPageIndicesForScope();
    if (!targetIndices.length) {
      showToast(tr('psg_err_no_sel_pages', 'Select at least one page or switch Insert Scope.'), 'err');
      return;
    }

    pushUndo();

    var createdUid = null;
    for (var i = 0; i < targetIndices.length; i++) {
      var page = state.pages[targetIndices[i]];
      var existingCount = getItemsForPage(page.uid).length;
      var pageAr = (page.visW || 595) / Math.max(1, page.visH || 842);
      var wPct = Math.max(0.04, Math.min(0.55, defaultWidthPct));
      var hPct = Math.max(0.028, Math.min(0.42, (wPct * pageAr) / Math.max(0.35, aspect)));

      // Stagger slightly downward/leftward if multiple items stacked on same page
      var stagger = (existingCount % 4) * 0.035;
      var xPct = Math.max(0.04, Math.min(0.95 - wPct, 0.5 - wPct * 0.5 + ((existingCount % 2 === 0 ? 1 : -1) * stagger * 0.6)));
      var yPct = Math.max(0.04, Math.min(0.95 - hPct, 0.72 - stagger));

      var item = {
        uid: nextItemUid++,
        pageUid: page.uid,
        type: payload.type,
        xPct: xPct,
        yPct: yPct,
        wPct: wPct,
        hPct: hPct,
        opacity: 100
      };
      if (payload.color) item.color = payload.color;
      if (payload.text !== undefined) item.text = payload.text;
      if (payload.fontId) item.fontId = payload.fontId;
      if (payload.bold !== undefined) item.bold = Boolean(payload.bold);
      if (payload.italic !== undefined) item.italic = Boolean(payload.italic);
      if (payload.strokes) {
        item.strokes = payload.strokes.map(function (st) {
          return st.map(function (pt) { return { x: pt.x, y: pt.y }; });
        });
      }
      if (payload.strokeRatio !== undefined) item.strokeRatio = payload.strokeRatio;
      if (payload.stampAssetId !== undefined) item.stampAssetId = payload.stampAssetId;
      if (payload.removeWhiteBg !== undefined) item.removeWhiteBg = Boolean(payload.removeWhiteBg);
      if (payload.signerId) item.signerId = payload.signerId;
      if (payload.signerLabel) item.signerLabel = payload.signerLabel;

      state.items.push(item);
      if (targetIndices[i] === state.activePageIdx || createdUid === null) {
        createdUid = item.uid;
      }
    }

    state.selectedItemId = createdUid;
    setViewMode('stage');
    renderStageItems();
    syncSelectedInspector();
    updateCardStates();
    scheduleGridOverlayRedraw();
    updateDynamicCounters();
    if (isMobileViewport()) setMobileSheetOpen(false);
  }

  function handleInsertDraw() {
    var data = extractTrimmedSignatureData();
    if (!data) {
      showToast(tr('psg_err_draw_empty', 'Draw your signature inside the pad first.'), 'err');
      return;
    }
    placePayloadAtScope({
      type: 'draw',
      strokes: data.strokes,
      strokeRatio: data.strokeRatio,
      color: data.color
    }, 0.28, data.aspect);
  }

  function handleInsertType() {
    var txt = getTypedSignatureText();
    var ar = computeTextBoxAspect(txt, state.typed.fontId, state.typed.bold, state.typed.italic);
    placePayloadAtScope({
      type: 'type',
      text: txt,
      fontId: state.typed.fontId,
      bold: state.typed.bold,
      italic: state.typed.italic,
      color: validateHexColor(state.typed.color, '#0f4ae6')
    }, 0.30, ar);
  }

  function handleInsertStamp() {
    var asset = getActiveStampAsset();
    if (!asset) {
      showToast(tr('psg_err_no_stamp', 'Upload a signature or stamp image first.'), 'err');
      return;
    }
    var ar = Math.max(0.35, Math.min(4.5, asset.width / Math.max(1, asset.height)));
    placePayloadAtScope({
      type: 'stamp',
      stampAssetId: asset.id,
      removeWhiteBg: Boolean(state.stamp.removeWhiteBg)
    }, 0.25, ar);
  }

  function handleAddQuickText() {
    var txt = String(dom.inpQuickText ? dom.inpQuickText.value : '').trim();
    if (!txt) {
      txt = isAr() ? 'موافق عليه' : 'Approved';
    }
    var fId = containsArabicChars(txt) ? 'cairo' : 'roboto';
    var ar = computeTextBoxAspect(txt, fId, true, false);
    placePayloadAtScope({
      type: 'text',
      text: txt,
      fontId: fId,
      bold: true,
      italic: false,
      color: '#0f172a'
    }, Math.min(0.42, Math.max(0.16, txt.length * 0.015)), ar);
  }

  function handleAddTodayDate() {
    var now = new Date();
    var yyyy = now.getFullYear();
    var mm = String(now.getMonth() + 1).padStart(2, '0');
    var dd = String(now.getDate()).padStart(2, '0');
    var dateStr = yyyy + '-' + mm + '-' + dd;
    var ar = computeTextBoxAspect(dateStr, 'roboto', true, false);
    placePayloadAtScope({
      type: 'text',
      text: dateStr,
      fontId: 'roboto',
      bold: true,
      italic: false,
      color: '#0f172a'
    }, 0.17, ar);
  }

  function handleAddCheckmark() {
    placePayloadAtScope({
      type: 'check',
      color: '#059669'
    }, 0.055, 1.0);
  }

  function getSignerById(id) {
    for (var i = 0; i < state.signers.length; i++) {
      if (state.signers[i].id === id) return state.signers[i];
    }
    return state.signers[0];
  }

  function getSignerDisplayLabel(s) {
    if (!s) return '';
    return s.labelKey ? tr(s.labelKey, s.fallback) : s.customLabel;
  }

  function renderSignerList() {
    if (!dom.signerList) return;
    while (dom.signerList.firstChild) dom.signerList.removeChild(dom.signerList.firstChild);

    for (var i = 0; i < state.signers.length; i++) {
      (function (signer) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'psg-signer-btn' + (signer.id === state.activeSignerId ? ' is-active' : '');
        var dot = document.createElement('span');
        dot.className = 'psg-signer-dot';
        dot.style.backgroundColor = signer.color;
        var span = document.createElement('span');
        span.textContent = getSignerDisplayLabel(signer);
        btn.appendChild(dot);
        btn.appendChild(span);
        btn.addEventListener('click', function () {
          state.activeSignerId = signer.id;
          renderSignerList();
        });
        dom.signerList.appendChild(btn);
      })(state.signers[i]);
    }
  }

  function handleAddSignerRole() {
    var name = String(dom.inpNewSigner ? dom.inpNewSigner.value : '').trim();
    if (!name) return;
    var col = SIGNER_COLORS[(state.signers.length) % SIGNER_COLORS.length];
    var id = 'role_' + (nextSignerIdx++);
    state.signers.push({ id: id, customLabel: name, color: col });
    state.activeSignerId = id;
    if (dom.inpNewSigner) dom.inpNewSigner.value = '';
    renderSignerList();
  }

  function handleInsertPlaceholder() {
    var signer = getSignerById(state.activeSignerId);
    if (!signer) return;
    placePayloadAtScope({
      type: 'placeholder',
      signerId: signer.id,
      signerLabel: getSignerDisplayLabel(signer),
      color: signer.color
    }, 0.28, 3.6);
  }

  /* ----- Interactive Signing Stage ----- */
  function updateSignSlotBanner() {
    if (!dom.signSlotBanner) return;
    var slot = state.signingPlaceholderId ? getItemByUid(state.signingPlaceholderId) : null;
    if (!slot) {
      state.signingPlaceholderId = null;
      dom.signSlotBanner.classList.add('hide');
      return;
    }
    if (dom.signSlotText) {
      dom.signSlotText.textContent = tr('psg_signing_slot_msg', 'Create a Draw, Type, or Stamp signature to fill: ') + (slot.signerLabel || '');
    }
    dom.signSlotBanner.classList.remove('hide');
  }

  function getComputedStageWidthPx(visW, visH) {
    var scrollEl = dom.stageScroll;
    var availW = scrollEl ? Math.max(260, scrollEl.clientWidth - 40) : 640;
    var baseFit = Math.min(720, availW);
    return Math.round(baseFit * state.stageZoom);
  }

  async function renderActiveStagePage(forcePdfRender) {
    var page = getActivePage();
    var hasPages = state.pages.length > 0;
    if (dom.dropzone) dom.dropzone.classList.toggle('hide', hasPages);
    if (dom.stageScroll) dom.stageScroll.classList.toggle('hide', !hasPages || state.viewMode !== 'stage');
    if (dom.gridScroll) dom.gridScroll.classList.toggle('hide', !hasPages || state.viewMode !== 'grid');

    if (!page || !dom.activePageStage || !dom.activePdfCanvas) return;

    var fileRec = getFileById(page.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    var pageAr = Math.max(0.2, (page.visW || 595) / Math.max(1, page.visH || 842));
    var stageW = getComputedStageWidthPx(page.visW, page.visH);
    dom.activePageStage.style.setProperty('--page-ar', pageAr.toFixed(4));
    dom.activePageStage.style.setProperty('--stage-w', stageW + 'px');

    if (!forcePdfRender && activeStageRenderPageUid === page.uid && dom.activePdfCanvas.width > 0) {
      renderStageItems();
      return;
    }

    if (activeStageTask && typeof activeStageTask.cancel === 'function') {
      try { activeStageTask.cancel(); } catch (_e) {}
      activeStageTask = null;
    }

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(page.srcPageIndex + 1);
      if (!getActivePage() || getActivePage().uid !== page.uid) return;

      var baseVp = pdfPage.getViewport({ scale: 1 });
      activeStageVisW = baseVp.width;
      activeStageVisH = baseVp.height;
      page.visW = baseVp.width;
      page.visH = baseVp.height;

      var realAr = Math.max(0.2, baseVp.width / Math.max(1, baseVp.height));
      var realStageW = getComputedStageWidthPx(baseVp.width, baseVp.height);
      dom.activePageStage.style.setProperty('--page-ar', realAr.toFixed(4));
      dom.activePageStage.style.setProperty('--stage-w', realStageW + 'px');

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var renderScale = Math.min(2.6, Math.max(1.0, (realStageW * dpr) / Math.max(1, baseVp.width)));
      var vp = pdfPage.getViewport({ scale: renderScale });

      dom.activePdfCanvas.width = Math.max(1, Math.floor(vp.width));
      dom.activePdfCanvas.height = Math.max(1, Math.floor(vp.height));
      dom.activePdfCanvas.dir = 'ltr';
      var ctx = dom.activePdfCanvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dom.activePdfCanvas.width, dom.activePdfCanvas.height);

      activeStageTask = pdfPage.render({ canvasContext: ctx, viewport: vp });
      await activeStageTask.promise;
      activeStageTask = null;
      activeStageRenderPageUid = page.uid;
      renderStageItems();
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Active stage render warning:', err);
      }
    }
  }

  function paintPlacedItemCanvas(item, canvas, stageEl) {
    if (!item || !canvas) return;
    var refStage = stageEl || dom.activePageStage;
    var stageW = refStage ? refStage.clientWidth || 640 : 640;
    var stageH = refStage ? refStage.clientHeight || 850 : 850;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var boxW = Math.max(24, Math.round(item.wPct * stageW));
    var boxH = Math.max(16, Math.round(item.hPct * stageH));
    var cw = Math.max(24, Math.round(boxW * dpr));
    var ch = Math.max(16, Math.round(boxH * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    var ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    renderItemToContext(ctx, item, boxW, boxH, false);
    ctx.restore();
  }

  function applyItemBoxStyles(el, item) {
    el.style.left = (item.xPct * 100).toFixed(4) + '%';
    el.style.top = (item.yPct * 100).toFixed(4) + '%';
    el.style.width = (item.wPct * 100).toFixed(4) + '%';
    el.style.height = (item.hPct * 100).toFixed(4) + '%';
  }

  function renderLayerItems(pageUid, layerEl, domMap, stageEl) {
    if (!layerEl) return;
    var pageItems = pageUid !== null && pageUid !== undefined ? getItemsForPage(pageUid) : [];
    var keepIds = new Set();

    for (var i = 0; i < pageItems.length; i++) {
      var item = pageItems[i];
      keepIds.add(item.uid);
      var rec = domMap.get(item.uid);
      if (!rec) {
        rec = createPlacedItemDom(item, stageEl, domMap);
        domMap.set(item.uid, rec);
        layerEl.appendChild(rec.el);
      }
      rec.el.classList.toggle('is-selected', item.uid === state.selectedItemId);
      rec.el.classList.toggle('is-placeholder', item.type === 'placeholder');
      applyItemBoxStyles(rec.el, item);
      paintPlacedItemCanvas(item, rec.canvas, stageEl);
    }

    domMap.forEach(function (rec, uid) {
      if (!keepIds.has(uid)) {
        zeroCanvas(rec.canvas);
        if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
        domMap.delete(uid);
      }
    });
  }

  function renderStageItems() {
    var page = getActivePage();
    renderLayerItems(page ? page.uid : null, dom.itemsLayer, placedDomMap, dom.activePageStage);
  }

  function clearModalItemsLayer() {
    modalPlacedDomMap.forEach(function (rec) {
      zeroCanvas(rec.canvas);
      if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
    });
    modalPlacedDomMap.clear();
  }

  function renderModalItems() {
    if (!dom.modalItemsLayer || !dom.modal || !dom.modal.classList.contains('is-open')) return;
    renderLayerItems(state.modalUid, dom.modalItemsLayer, modalPlacedDomMap, dom.modalStage);
  }

  function createPlacedItemDom(item, stageEl, domMap) {
    var box = document.createElement('div');
    box.className = 'psg-placed-item';
    box.dataset.itemUid = String(item.uid);

    var canvas = document.createElement('canvas');
    canvas.className = 'psg-placed-item-canvas';
    box.appendChild(canvas);

    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'psg-item-del-btn';
    delBtn.setAttribute('aria-label', tr('psg_del_btn', 'Delete'));
    delBtn.textContent = '×';
    delBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    delBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      deleteItemByUid(item.uid);
    });
    box.appendChild(delBtn);

    var corners = ['nw', 'ne', 'sw', 'se'];
    for (var c = 0; c < corners.length; c++) {
      var h = document.createElement('span');
      h.className = 'psg-resize-handle is-' + corners[c];
      h.dataset.corner = corners[c];
      box.appendChild(h);
    }

    var phBtn = document.createElement('button');
    phBtn.type = 'button';
    phBtn.className = 'psg-ph-sign-btn';
    phBtn.textContent = tr('psg_click_to_sign', 'Click to Sign');
    phBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    phBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      activatePlaceholderSigningSlot(item.uid);
    });
    box.appendChild(phBtn);

    box.addEventListener('dblclick', function (e) {
      var liveItem = getItemByUid(item.uid);
      if (liveItem && liveItem.type === 'placeholder') {
        e.stopPropagation();
        activatePlaceholderSigningSlot(item.uid);
      }
    });

    box.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      var handleEl = e.target.closest('.psg-resize-handle');
      var mode = handleEl ? 'resize' : 'drag';
      var corner = handleEl ? handleEl.dataset.corner : '';
      startItemPointerTransform(e, item.uid, mode, corner, stageEl, domMap);
    });

    return { el: box, canvas: canvas, delBtn: delBtn, phBtn: phBtn };
  }

  function activatePlaceholderSigningSlot(itemUid) {
    var slot = getItemByUid(itemUid);
    if (!slot) return;
    if (dom.modal && dom.modal.classList.contains('is-open')) {
      var pIdx = getPageIndexByUid(slot.pageUid);
      if (pIdx !== -1) state.activePageIdx = pIdx;
      closePreviewModal();
      renderActiveStagePage(true);
    }
    state.signingPlaceholderId = slot.uid;
    state.selectedItemId = slot.uid;
    updateSignSlotBanner();
    switchTab('draw');
    if (isMobileViewport()) setMobileSheetOpen(true);
    renderStageItems();
    syncSelectedInspector();
  }

  function startItemPointerTransform(startEvent, itemUid, mode, corner, stageEl, domMap) {
    var liveItem = getItemByUid(itemUid);
    var refStage = stageEl || dom.activePageStage;
    var refMap = domMap || placedDomMap;
    if (!liveItem || !refStage) return;
    startEvent.preventDefault();
    startEvent.stopPropagation();

    state.selectedItemId = itemUid;
    renderStageItems();
    renderModalItems();
    syncSelectedInspector();

    var stageRect = refStage.getBoundingClientRect();
    var stageW = Math.max(100, stageRect.width);
    var stageH = Math.max(100, stageRect.height);

    var startX = startEvent.clientX;
    var startY = startEvent.clientY;
    var initX = liveItem.xPct;
    var initY = liveItem.yPct;
    var initW = liveItem.wPct;
    var initH = liveItem.hPct;
    var beforeSnap = takeSnapshot();
    var changed = false;

    var rec = refMap.get(itemUid);
    var targetEl = rec ? rec.el : null;
    if (targetEl && typeof targetEl.setPointerCapture === 'function') {
      try { targetEl.setPointerCapture(startEvent.pointerId); } catch (_e) {}
    }

    function onMove(ev) {
      var dxPct = (ev.clientX - startX) / stageW;
      var dyPct = (ev.clientY - startY) / stageH;
      if (Math.abs(dxPct) > 0.001 || Math.abs(dyPct) > 0.001) changed = true;

      if (mode === 'drag') {
        liveItem.xPct = Math.max(0.0, Math.min(1 - initW, initX + dxPct));
        liveItem.yPct = Math.max(0.0, Math.min(1 - initH, initY + dyPct));
      } else {
        var minW = 0.035;
        var minH = 0.022;
        var nextX = initX;
        var nextY = initY;
        var nextW = initW;
        var nextH = initH;

        if (corner === 'se') {
          nextW = Math.max(minW, Math.min(1 - initX, initW + dxPct));
          nextH = Math.max(minH, Math.min(1 - initY, initH + dyPct));
        } else if (corner === 'sw') {
          var maxLeft = initX + initW - minW;
          nextX = Math.max(0, Math.min(maxLeft, initX + dxPct));
          nextW = (initX + initW) - nextX;
          nextH = Math.max(minH, Math.min(1 - initY, initH + dyPct));
        } else if (corner === 'ne') {
          var maxTop = initY + initH - minH;
          nextY = Math.max(0, Math.min(maxTop, initY + dyPct));
          nextH = (initY + initH) - nextY;
          nextW = Math.max(minW, Math.min(1 - initX, initW + dxPct));
        } else if (corner === 'nw') {
          var maxL = initX + initW - minW;
          var maxT = initY + initH - minH;
          nextX = Math.max(0, Math.min(maxL, initX + dxPct));
          nextY = Math.max(0, Math.min(maxT, initY + dyPct));
          nextW = (initX + initW) - nextX;
          nextH = (initY + initH) - nextY;
        }
        liveItem.xPct = nextX;
        liveItem.yPct = nextY;
        liveItem.wPct = nextW;
        liveItem.hPct = nextH;
      }

      if (rec) {
        applyItemBoxStyles(rec.el, liveItem);
        paintPlacedItemCanvas(liveItem, rec.canvas, refStage);
      }
      if (refMap !== placedDomMap) {
        renderStageItems();
      } else if (dom.modal && dom.modal.classList.contains('is-open')) {
        renderModalItems();
      }
    }

    function onEnd() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      if (targetEl && typeof targetEl.releasePointerCapture === 'function') {
        try { targetEl.releasePointerCapture(startEvent.pointerId); } catch (_e) {}
      }
      if (changed) {
        state.undoStack.push(beforeSnap);
        if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
        state.redoStack = [];
        updateHistoryButtons();
        scheduleGridOverlayRedraw();
      }
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  }

  function deleteItemByUid(uid) {
    var idx = -1;
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].uid === uid) { idx = i; break; }
    }
    if (idx === -1) return;
    pushUndo();
    state.items.splice(idx, 1);
    if (state.selectedItemId === uid) state.selectedItemId = null;
    if (state.signingPlaceholderId === uid) {
      state.signingPlaceholderId = null;
      updateSignSlotBanner();
    }
    renderStageItems();
    renderModalItems();
    syncSelectedInspector();
    updateCardStates();
    scheduleGridOverlayRedraw();
    updateDynamicCounters();
  }

  function duplicateSelectedItem() {
    var src = state.selectedItemId ? getItemByUid(state.selectedItemId) : null;
    if (!src) return;
    pushUndo();
    var copy = cloneItem(src);
    copy.uid = nextItemUid++;
    copy.xPct = Math.min(0.95 - copy.wPct, copy.xPct + 0.03);
    copy.yPct = Math.min(0.95 - copy.hPct, copy.yPct + 0.03);
    state.items.push(copy);
    state.selectedItemId = copy.uid;
    renderStageItems();
    renderModalItems();
    syncSelectedInspector();
    updateCardStates();
    scheduleGridOverlayRedraw();
    updateDynamicCounters();
  }

  function applySelectedItemToScope() {
    var src = state.selectedItemId ? getItemByUid(state.selectedItemId) : null;
    if (!src || state.pages.length < 2) return;

    var targetIndices = [];
    if (state.applyScope === 'selected' && state.selectedUids.size > 0) {
      for (var i = 0; i < state.pages.length; i++) {
        if (state.selectedUids.has(state.pages[i].uid)) targetIndices.push(i);
      }
    } else if (state.selectedUids.size > 0 && state.applyScope !== 'all') {
      for (var j = 0; j < state.pages.length; j++) {
        if (state.selectedUids.has(state.pages[j].uid)) targetIndices.push(j);
      }
    } else {
      for (var k = 0; k < state.pages.length; k++) targetIndices.push(k);
    }

    if (!targetIndices.length) {
      showToast(tr('psg_err_no_sel_pages', 'Select at least one page or switch Insert Scope.'), 'err');
      return;
    }

    pushUndo();
    var added = 0;
    for (var idx = 0; idx < targetIndices.length; idx++) {
      var targetPage = state.pages[targetIndices[idx]];
      if (targetPage.uid === src.pageUid) continue;
      var clone = cloneItem(src);
      clone.uid = nextItemUid++;
      clone.pageUid = targetPage.uid;
      state.items.push(clone);
      added++;
    }
    updateCardStates();
    scheduleGridOverlayRedraw();
    updateDynamicCounters();
    showToast(tr('psg_applied_to_pages', 'Applied item to ') + added + ' ' + tr('psg_pages_word', 'pages.'), 'ok');
  }

  function syncSelectedInspector() {
    if (!dom.selCard) return;
    var activePage = getActivePage();
    var item = state.selectedItemId ? getItemByUid(state.selectedItemId) : null;
    if (!item || !activePage || item.pageUid !== activePage.uid) {
      dom.selCard.classList.add('hide');
      return;
    }
    dom.selCard.classList.remove('hide');

    var canEditText = item.type === 'text' || item.type === 'placeholder' || item.type === 'type';
    if (dom.selTextWrap) dom.selTextWrap.classList.toggle('hide', !canEditText);
    if (canEditText && dom.inpSelText) {
      var curTxt = item.type === 'placeholder' ? (item.signerLabel || '') : (item.text || '');
      if (dom.inpSelText.value !== curTxt) dom.inpSelText.value = curTxt;
    }

    var op = Math.max(20, Math.min(100, Math.round(Number(item.opacity) || 100)));
    if (dom.rngSelOpacity) dom.rngSelOpacity.value = String(op);
    if (dom.valSelOpacity) dom.valSelOpacity.textContent = op + '%';
    if (dom.btnApplySelToScope) dom.btnApplySelToScope.disabled = state.pages.length < 2;
  }

  function scheduleStageItemsRedraw() {
    renderStageItems();
    renderModalItems();
  }

  /* ----- Pages Grid & IntersectionObserver Thumbnails ----- */
  function drawGridCardOverlay(uid) {
    var rec = cardMap.get(uid);
    if (!rec || !rec.hasBaseRender) return;
    var cw = rec.canvas.width;
    var ch = rec.canvas.height;
    if (!cw || !ch) return;

    if (rec.overlay.width !== cw || rec.overlay.height !== ch) {
      rec.overlay.width = cw;
      rec.overlay.height = ch;
    }
    var ctx = rec.overlay.getContext('2d');
    ctx.clearRect(0, 0, cw, ch);

    var pageItems = getItemsForPage(uid);
    for (var i = 0; i < pageItems.length; i++) {
      var it = pageItems[i];
      var ix = it.xPct * cw;
      var iy = it.yPct * ch;
      var iw = Math.max(4, it.wPct * cw);
      var ih = Math.max(4, it.hPct * ch);
      ctx.save();
      ctx.translate(ix, iy);
      renderItemToContext(ctx, it, iw, ih, false);
      ctx.restore();
    }
  }

  var gridOverlayRaf = 0;
  function scheduleGridOverlayRedraw() {
    if (gridOverlayRaf) return;
    gridOverlayRaf = requestAnimationFrame(function () {
      gridOverlayRaf = 0;
      cardMap.forEach(function (_rec, uid) {
        drawGridCardOverlay(uid);
      });
    });
  }

  function enqueueThumbRender(uid) {
    var rec = cardMap.get(uid);
    if (!rec) return;
    var desiredKey = String(state.gridZoom);
    if (rec.renderedKey === desiredKey || renderQueue.indexOf(uid) !== -1) return;
    renderQueue.push(uid);
    pumpRenderQueue();
  }

  function pumpRenderQueue() {
    while (activeRenders < MAX_CONCURRENT_RENDERS && renderQueue.length > 0) {
      var uid = renderQueue.shift();
      renderCardThumbnail(uid);
    }
    if (activeRenders === 0 && renderQueue.length === 0 && state.pages.length > 0) {
      scheduleBackgroundThumbFallback();
    }
  }

  function scheduleBackgroundThumbFallback() {
    if (bgFallbackTimer) return;
    bgFallbackTimer = setTimeout(function () {
      bgFallbackTimer = null;
      var desiredKey = String(state.gridZoom);
      var added = 0;
      for (var i = 0; i < state.pages.length; i++) {
        var uid = state.pages[i].uid;
        var rec = cardMap.get(uid);
        if (rec && rec.renderedKey !== desiredKey && renderQueue.indexOf(uid) === -1) {
          renderQueue.push(uid);
          added++;
          if (added >= 6) break;
        }
      }
      if (added > 0) pumpRenderQueue();
    }, 180);
  }

  function scanVisibleThumbnails() {
    if (!dom.gridScroll || state.viewMode !== 'grid') return;
    var rootRect = dom.gridScroll.getBoundingClientRect();
    var desiredKey = String(state.gridZoom);
    for (var i = 0; i < state.pages.length; i++) {
      var uid = state.pages[i].uid;
      var rec = cardMap.get(uid);
      if (!rec || rec.renderedKey === desiredKey) continue;
      var r = rec.wrap.getBoundingClientRect();
      if (r.bottom >= rootRect.top - 320 && r.top <= rootRect.bottom + 320) {
        enqueueThumbRender(uid);
      }
    }
  }

  var scrollScanPending = false;
  function requestScrollScan() {
    if (scrollScanPending) return;
    scrollScanPending = true;
    requestAnimationFrame(function () {
      scrollScanPending = false;
      scanVisibleThumbnails();
    });
  }

  function initThumbObserver() {
    if (!('IntersectionObserver' in window)) return;
    thumbObserver = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          var uid = Number(entries[i].target.dataset.uid);
          if (uid) enqueueThumbRender(uid);
        }
      }
    }, {
      root: null,
      rootMargin: '280px 0px',
      threshold: 0.01
    });
  }

  async function renderCardThumbnail(uid) {
    var rec = cardMap.get(uid);
    var idx = getPageIndexByUid(uid);
    if (!rec || idx === -1) return;

    var page = state.pages[idx];
    var desiredKey = String(state.gridZoom);
    if (rec.renderedKey === desiredKey) return;

    if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
      try { rec.renderTask.cancel(); } catch (_e) {}
      rec.renderTask = null;
    }

    activeRenders++;
    try {
      var fileRec = getFileById(page.fileId);
      if (!fileRec || !fileRec.pdfjsDoc) return;

      var pdfPage = await fileRec.pdfjsDoc.getPage(page.srcPageIndex + 1);
      var curRec = cardMap.get(uid);
      if (!curRec) return;

      var baseVp = pdfPage.getViewport({ scale: 1 });
      page.visW = baseVp.width;
      page.visH = baseVp.height;
      var pageAr = Math.max(0.2, baseVp.width / Math.max(1, baseVp.height));
      curRec.stage.style.setProperty('--page-ar', pageAr.toFixed(4));
      curRec.stage.classList.toggle('is-wide', pageAr > 0.75);

      var targetWidth = THUMB_TARGET_WIDTHS[state.gridZoom] || 280;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var scale = (targetWidth * dpr) / Math.max(1, baseVp.width);
      var viewport = pdfPage.getViewport({ scale: scale });

      var canvas = curRec.canvas;
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      canvas.dir = 'ltr';
      var ctx = canvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      var task = pdfPage.render({ canvasContext: ctx, viewport: viewport });
      curRec.renderTask = task;
      await task.promise;
      curRec.renderTask = null;
      curRec.renderedKey = desiredKey;
      curRec.hasBaseRender = true;
      curRec.wrap.classList.add('is-rendered');

      drawGridCardOverlay(uid);
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Grid thumb warning:', err);
      }
    } finally {
      activeRenders--;
      pumpRenderQueue();
    }
  }

  function createGridCardElement(page) {
    var card = document.createElement('div');
    card.className = 'psg-card';
    card.setAttribute('role', 'listitem');
    card.dataset.uid = String(page.uid);

    var head = document.createElement('div');
    head.className = 'psg-card-head';

    var seqEl = document.createElement('span');
    seqEl.className = 'psg-card-seq';
    seqEl.textContent = '#1';

    var fileTag = document.createElement('span');
    fileTag.className = 'psg-file-tag';
    fileTag.style.setProperty('--file-fg', page.color.fg);
    fileTag.style.setProperty('--file-bg', page.color.bg);
    fileTag.title = page.fileName + ' · p.' + (page.srcPageIndex + 1);
    fileTag.textContent = tr('pdf_ms_file_short', 'File') + ' ' + page.fileNum + ' · p.' + (page.srcPageIndex + 1);

    var selBtn = document.createElement('button');
    selBtn.type = 'button';
    selBtn.className = 'psg-sel-btn';
    selBtn.setAttribute('aria-label', tr('psg_sel_page_cb', 'Select page'));
    selBtn.title = tr('psg_sel_page_cb', 'Select page');
    selBtn.appendChild(createSvgIcon(['M20 6 9 17l-5-5'], 14));
    selBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      togglePageSelected(page.uid);
    });

    head.appendChild(seqEl);
    head.appendChild(fileTag);
    head.appendChild(selBtn);
    card.appendChild(head);

    var wrap = document.createElement('div');
    wrap.className = 'psg-thumb-wrap';
    wrap.dataset.uid = String(page.uid);

    var placeholder = document.createElement('div');
    placeholder.className = 'psg-thumb-placeholder';

    var stage = document.createElement('div');
    stage.className = 'psg-grid-stage';

    var canvas = document.createElement('canvas');
    canvas.className = 'psg-thumb-canvas';

    var overlay = document.createElement('canvas');
    overlay.className = 'psg-overlay-items';

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'psg-zoom-btn';
    zoomBtn.setAttribute('aria-label', tr('pdf_full_page_preview', 'Full-Page Preview'));
    zoomBtn.title = tr('pdf_full_page_preview', 'Full-Page Preview');
    zoomBtn.appendChild(createSvgIcon(['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.35-4.35', 'M11 8v6', 'M8 11h6'], 15));
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPreviewModal(page.uid);
    });

    stage.appendChild(canvas);
    stage.appendChild(overlay);
    wrap.appendChild(placeholder);
    wrap.appendChild(stage);
    wrap.appendChild(zoomBtn);
    card.appendChild(wrap);

    var foot = document.createElement('div');
    foot.className = 'psg-card-foot';
    var statusEl = document.createElement('span');
    statusEl.className = 'psg-card-status';
    var countEl = document.createElement('span');
    foot.appendChild(statusEl);
    foot.appendChild(countEl);
    card.appendChild(foot);

    card.addEventListener('click', function () {
      var idx = getPageIndexByUid(page.uid);
      if (idx !== -1) {
        state.activePageIdx = idx;
        state.selectedItemId = null;
        setViewMode('stage');
        renderActiveStagePage(true);
        syncSelectedInspector();
        updateCardStates();
        updateDynamicCounters();
      }
    });

    var rec = {
      el: card,
      wrap: wrap,
      stage: stage,
      canvas: canvas,
      overlay: overlay,
      zoomBtn: zoomBtn,
      seqEl: seqEl,
      fileTag: fileTag,
      statusEl: statusEl,
      countEl: countEl,
      hasBaseRender: false,
      renderedKey: '',
      renderTask: null
    };
    cardMap.set(page.uid, rec);
    if (thumbObserver) thumbObserver.observe(wrap);
    return rec;
  }

  function syncGridDom() {
    if (!dom.pageGrid) return;
    var activeIds = new Set();
    var frag = document.createDocumentFragment();

    for (var i = 0; i < state.pages.length; i++) {
      var page = state.pages[i];
      activeIds.add(page.uid);
      var rec = cardMap.get(page.uid);
      if (!rec) rec = createGridCardElement(page);
      rec.seqEl.textContent = '#' + (i + 1);
      frag.appendChild(rec.el);
      if (rec.renderedKey !== String(state.gridZoom) && state.viewMode === 'grid') {
        enqueueThumbRender(page.uid);
      }
    }

    cardMap.forEach(function (rec, uid) {
      if (!activeIds.has(uid)) {
        if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
          try { rec.renderTask.cancel(); } catch (_e) {}
        }
        if (thumbObserver && rec.wrap) {
          try { thumbObserver.unobserve(rec.wrap); } catch (_e) {}
        }
        zeroCanvas(rec.canvas);
        zeroCanvas(rec.overlay);
        if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
        cardMap.delete(uid);
      }
    });

    dom.pageGrid.appendChild(frag);
    updateCardStates();
  }

  function updateCardStates() {
    var activePage = getActivePage();
    for (var i = 0; i < state.pages.length; i++) {
      var page = state.pages[i];
      var rec = cardMap.get(page.uid);
      if (!rec) continue;

      var selected = state.selectedUids.has(page.uid);
      var isCurr = activePage && activePage.uid === page.uid;
      var cnt = getItemsForPage(page.uid).length;

      rec.el.classList.toggle('is-selected', selected);
      rec.el.classList.toggle('is-active-page', Boolean(isCurr));
      rec.seqEl.textContent = '#' + (i + 1);
      rec.fileTag.textContent = tr('pdf_ms_file_short', 'File') + ' ' + page.fileNum + ' · p.' + (page.srcPageIndex + 1);

      rec.statusEl.classList.toggle('has-items', cnt > 0);
      rec.statusEl.textContent = cnt > 0
        ? (cnt + ' ' + tr('psg_items_placed', 'items'))
        : tr('psg_card_empty', 'Click to sign');
      rec.countEl.textContent = selected ? tr('psg_selected_tag', 'Selected') : '';
    }
  }

  /* ----- Dynamic Counters, Controls Sync, & View Switch ----- */
  function setViewMode(mode) {
    state.viewMode = mode === 'grid' ? 'grid' : 'stage';
    dom.viewBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.psgView === state.viewMode);
    });
    if (dom.stageNavBox) dom.stageNavBox.classList.toggle('hide', state.viewMode !== 'stage');
    if (dom.gridZoomSwitch) dom.gridZoomSwitch.classList.toggle('hide', state.viewMode !== 'grid');

    var hasPages = state.pages.length > 0;
    if (dom.stageScroll) dom.stageScroll.classList.toggle('hide', !hasPages || state.viewMode !== 'stage');
    if (dom.gridScroll) dom.gridScroll.classList.toggle('hide', !hasPages || state.viewMode !== 'grid');

    if (state.viewMode === 'stage' && hasPages) {
      renderActiveStagePage(false);
    } else if (state.viewMode === 'grid' && hasPages) {
      requestScrollScan();
    }
  }

  function updateDynamicCounters() {
    var totalFiles = state.files.length;
    var totalPages = state.pages.length;
    var hasPages = totalPages > 0;

    if (dom.metaStats) {
      var stats = totalFiles + ' ' + tr('pdf_ms_files_word', 'files') +
        ' · ' + totalPages + ' ' + tr('pdf_ms_pages_word', 'pages') +
        ' · ' + formatBytes(getTotalWorkspaceBytes());
      dom.metaStats.textContent = stats;
    }

    if (dom.pageCounter) {
      dom.pageCounter.textContent = hasPages ? ((state.activePageIdx + 1) + ' / ' + totalPages) : '0 / 0';
    }
    if (dom.zoomReadout) {
      dom.zoomReadout.textContent = Math.round(state.stageZoom * 100) + '%';
    }

    if (dom.btnPrevPage) dom.btnPrevPage.disabled = !hasPages || state.activePageIdx <= 0 || state.isBusy;
    if (dom.btnNextPage) dom.btnNextPage.disabled = !hasPages || state.activePageIdx >= totalPages - 1 || state.isBusy;
    if (dom.btnZoomOut) dom.btnZoomOut.disabled = !hasPages || state.stageZoom <= 0.65 || state.isBusy;
    if (dom.btnZoomIn) dom.btnZoomIn.disabled = !hasPages || state.stageZoom >= 1.95 || state.isBusy;
    if (dom.btnStagePreview) dom.btnStagePreview.disabled = !hasPages || state.isBusy;

    if (dom.modal && dom.modal.classList.contains('is-open')) {
      updateModalZoomControls();
      layoutModalStage();
    }

    if (dom.btnClearAll) dom.btnClearAll.disabled = !hasPages || state.isBusy;
    if (dom.btnDeselectAll) dom.btnDeselectAll.disabled = !state.selectedUids.size || state.isBusy;

    if (dom.targetCount) {
      dom.targetCount.textContent = state.selectedUids.size + ' / ' + totalPages;
    }

    if (dom.btnSelAll) dom.btnSelAll.disabled = !hasPages || state.isBusy;
    if (dom.btnSelNone) dom.btnSelNone.disabled = !hasPages || state.isBusy;
    if (dom.btnSelOdd) dom.btnSelOdd.disabled = !hasPages || state.isBusy;
    if (dom.btnSelEven) dom.btnSelEven.disabled = !hasPages || state.isBusy;

    if (dom.btnInsertDraw) dom.btnInsertDraw.disabled = !hasPages || state.isBusy;
    if (dom.btnInsertType) dom.btnInsertType.disabled = !hasPages || state.isBusy;
    if (dom.btnInsertStamp) dom.btnInsertStamp.disabled = !hasPages || !getActiveStampAsset() || state.isBusy;
    if (dom.btnAddText) dom.btnAddText.disabled = !hasPages || state.isBusy;
    if (dom.btnAddDate) dom.btnAddDate.disabled = !hasPages || state.isBusy;
    if (dom.btnAddCheck) dom.btnAddCheck.disabled = !hasPages || state.isBusy;
    if (dom.btnInsertPlaceholder) dom.btnInsertPlaceholder.disabled = !hasPages || state.isBusy;

    var canExport = hasPages && !state.isBusy;
    if (dom.btnExport) dom.btnExport.disabled = !canExport;
    if (dom.topMobDownload) dom.topMobDownload.disabled = !canExport;
    if (dom.mobDownload) dom.mobDownload.disabled = !canExport;
  }

  /* ----- PDF Validation & Loading ----- */
  function isValidPdfCandidate(file) {
    if (!file) return false;
    if (file.type === 'application/pdf' || file.type === 'application/x-pdf') return true;
    return /\.pdf$/i.test(file.name || '');
  }

  function hasPdfHeader(bytes) {
    if (!bytes || bytes.length < 5) return false;
    var limit = Math.min(bytes.length - 4, 1024);
    for (var i = 0; i <= limit; i++) {
      if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2D) {
        return true;
      }
    }
    return false;
  }

  async function addPdfFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var incoming = Array.prototype.slice.call(fileList);
    setBusy(true);

    var runningTotal = getTotalWorkspaceBytes();
    var addedFiles = 0;
    var addedPages = 0;
    var skippedLimit = false;

    try {
      for (var i = 0; i < incoming.length; i++) {
        var file = incoming[i];
        if (!isValidPdfCandidate(file)) {
          showToast(tr('pdf_ms_err_type', 'Only valid .pdf files are supported.'), 'err');
          continue;
        }
        if (file.size <= 0) {
          showToast(tr('pdf_ms_err_corrupt', 'Could not read or parse PDF file: ') + sanitizeFilename(file.name, 'file') + '.pdf', 'err');
          continue;
        }
        if (runningTotal + file.size > MAX_PDF_TOTAL_BYTES) {
          skippedLimit = true;
          continue;
        }

        var buffer;
        var bytes;
        try {
          buffer = await file.arrayBuffer();
          bytes = new Uint8Array(buffer);
        } catch (_err) {
          showToast(tr('pdf_ms_err_corrupt', 'Could not read or parse PDF file: ') + sanitizeFilename(file.name, 'file') + '.pdf', 'err');
          continue;
        }

        if (!hasPdfHeader(bytes)) {
          showToast(tr('pdf_ms_err_header', 'Invalid PDF signature (%PDF- missing).'), 'err');
          bytes = null;
          continue;
        }

        try {
          await PDFDocument.load(bytes, { ignoreEncryption: false });
        } catch (encErr) {
          var isEnc1 = Boolean((window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(encErr)) || (encErr && (encErr.name === 'PasswordException' || encErr.code === 1 || /password|encrypt|encrypted/i.test(String(encErr.name || '') + ' ' + String(encErr.message || '')))));
          if (isEnc1) {
            if (window.imgsfix && window.imgsfix.notifyEncryptedPdf) window.imgsfix.notifyEncryptedPdf(file.name, showToast);
            else showToast(tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.'), 'err');
          } else {
            showToast(tr('pdf_ms_err_corrupt', 'Could not read or parse PDF file: ') + sanitizeFilename(file.name, 'file') + '.pdf', 'err');
          }
          bytes = null;
          continue;
        }

        var pdfjsDoc = null;
        try {
          pdfjsDoc = await pdfjsLib.getDocument(getPdfJsDocumentOptions(bytes.slice())).promise;
        } catch (parseErr) {
          if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
            try { await pdfjsDoc.destroy(); } catch (_dErr) {}
          }
          var isEnc2 = Boolean((window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(parseErr)) || (parseErr && (parseErr.name === 'PasswordException' || parseErr.code === 1 || /password|encrypt|encrypted/i.test(String(parseErr.name || '') + ' ' + String(parseErr.message || '')))));
          if (isEnc2) {
            if (window.imgsfix && window.imgsfix.notifyEncryptedPdf) window.imgsfix.notifyEncryptedPdf(file.name, showToast);
            else showToast(tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.'), 'err');
          } else {
            showToast(tr('pdf_ms_err_corrupt', 'Could not read or parse PDF file: ') + sanitizeFilename(file.name, 'file') + '.pdf', 'err');
          }
          bytes = null;
          continue;
        }

        var numPages = pdfjsDoc.numPages || 0;
        if (numPages <= 0) {
          try { await pdfjsDoc.destroy(); } catch (_dErr2) {}
          bytes = null;
          continue;
        }

        var fileId = nextFileId++;
        var color = FILE_PALETTE[(fileId - 1) % FILE_PALETTE.length];
        var cleanName = sanitizeFilename(file.name, 'document') + '.pdf';

        state.files.push({
          id: fileId,
          fileNum: fileId,
          name: cleanName,
          size: file.size,
          pageCount: numPages,
          pdfjsDoc: pdfjsDoc,
          bytes: bytes,
          color: color
        });

        for (var p = 0; p < numPages; p++) {
          var pgPage = await pdfjsDoc.getPage(p + 1);
          var vp = pgPage.getViewport({ scale: 1 });
          var pageUid = nextPageUid++;
          state.pages.push({
            uid: pageUid,
            fileId: fileId,
            fileNum: fileId,
            fileName: cleanName,
            color: color,
            srcPageIndex: p,
            visW: vp.width || 595,
            visH: vp.height || 842
          });
          addedPages++;
        }

        if (state.files.length === 1 && addedFiles === 0 && dom.inpOutName) {
          dom.inpOutName.value = sanitizeFilename(file.name, 'signed-document') + '-signed';
        }
        runningTotal += file.size;
        addedFiles++;
      }

      if (addedFiles > 0) {
        if (state.activePageIdx >= state.pages.length) state.activePageIdx = 0;
        syncGridDom();
        await renderActiveStagePage(true);
        updateCardStates();
        updateDynamicCounters();
        showToast(addedPages + ' ' + tr('pdf_ms_pages_added', 'pages loaded locally.'), 'ok');
      }
      if (skippedLimit) {
        showToast(tr('pdf_ms_err_size', 'Cannot add this file because it exceeds the maximum browser workspace limit (100 MB total).'), 'err');
      }
    } finally {
      setBusy(false);
      if (dom.fileInput) dom.fileInput.value = '';
    }
  }

  function clearWorkspace() {
    if (state.isBusy || (!state.files.length && !state.pages.length)) return;
    if (window.imgsfix && window.imgsfix.clearWorkspaceNotice) window.imgsfix.clearWorkspaceNotice();
    closePreviewModal();
    renderQueue = [];
    if (bgFallbackTimer) {
      clearTimeout(bgFallbackTimer);
      bgFallbackTimer = null;
    }
    if (activeStageTask && typeof activeStageTask.cancel === 'function') {
      try { activeStageTask.cancel(); } catch (_e) {}
      activeStageTask = null;
    }
    zeroCanvas(dom.activePdfCanvas);
    placedDomMap.forEach(function (rec) {
      zeroCanvas(rec.canvas);
      if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
    });
    placedDomMap.clear();

    cardMap.forEach(function (rec) {
      if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
        try { rec.renderTask.cancel(); } catch (_e) {}
      }
      if (thumbObserver && rec.wrap) {
        try { thumbObserver.unobserve(rec.wrap); } catch (_e) {}
      }
      zeroCanvas(rec.canvas);
      zeroCanvas(rec.overlay);
      if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
    });
    cardMap.clear();

    for (var i = 0; i < state.files.length; i++) {
      var f = state.files[i];
      if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
        try { f.pdfjsDoc.destroy(); } catch (_e) {}
      }
      f.bytes = null;
      f.pdfjsDoc = null;
    }

    state.files = [];
    state.pages = [];
    state.items = [];
    state.selectedUids.clear();
    state.activePageIdx = 0;
    state.selectedItemId = null;
    state.signingPlaceholderId = null;
    state.undoStack = [];
    state.redoStack = [];
    activeStageRenderPageUid = null;
    if (dom.inpOutName) dom.inpOutName.value = 'signed-document';
    if (dom.inpRange) dom.inpRange.value = '';
    updateSignSlotBanner();
    syncSelectedInspector();
    renderActiveStagePage(false);
    updateDynamicCounters();
    updateHistoryButtons();
  }

  /* ----- Export Signed PDF (300-DPI PNG Embed with Rotated Geometry Mapping) ----- */
  function canvasToPngBytes(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(async function (blob) {
        if (!blob) {
          reject(new Error('PNG_ENCODE_FAIL'));
          return;
        }
        try {
          var buf = await blob.arrayBuffer();
          resolve(new Uint8Array(buf));
        } catch (err) {
          reject(err);
        }
      }, 'image/png');
    });
  }

  function mapVisualRectToPdf(box, pageRot, vx, vy, vw, vh) {
    var r = ((pageRot % 360) + 360) % 360;
    if (r === 90) {
      return { x: box.x + box.width - vy, y: box.y + vx, width: vw, height: vh, rotate: degrees(90) };
    }
    if (r === 180) {
      return { x: box.x + box.width - vx, y: box.y + box.height - vy, width: vw, height: vh, rotate: degrees(180) };
    }
    if (r === 270) {
      return { x: box.x + vy, y: box.y + box.height - vx, width: vw, height: vh, rotate: degrees(270) };
    }
    return { x: box.x + vx, y: box.y + vy, width: vw, height: vh, rotate: degrees(0) };
  }

  function downloadBlob(blob, filename) {
    var url = trackObjectUrl(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      releaseObjectUrl(url);
    }, 1500);
  }

  function setExportProgress(visible, done, total, text) {
    if (!dom.progressBox) return;
    dom.progressBox.classList.toggle('hide', !visible);
    if (visible) {
      var pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      if (dom.progressFill) dom.progressFill.style.width = pct + '%';
      if (dom.progressText) dom.progressText.textContent = text || '';
    }
  }

  async function renderItemHighDpiPng(item, targetWpt, targetHpt) {
    var scale = 300 / 72; // 300 DPI print crispness
    var pxW = Math.max(4, Math.round(targetWpt * scale));
    var pxH = Math.max(4, Math.round(targetHpt * scale));
    if (pxW * pxH > MAX_CANVAS_PIXELS) {
      var clamp = Math.sqrt(MAX_CANVAS_PIXELS / (pxW * pxH));
      pxW = Math.max(4, Math.round(pxW * clamp));
      pxH = Math.max(4, Math.round(pxH * clamp));
    }
    var tempCanvas = document.createElement('canvas');
    tempCanvas.width = pxW;
    tempCanvas.height = pxH;
    try {
      var ctx = tempCanvas.getContext('2d');
      renderItemToContext(ctx, item, pxW, pxH, true);
      return await canvasToPngBytes(tempCanvas);
    } finally {
      zeroCanvas(tempCanvas);
    }
  }

  async function handleExportPdf() {
    if (!state.pages.length || state.isBusy) return;
    if (!state.items.length) {
      showToast(tr('psg_err_no_items', 'Place at least one signature, stamp, text, or box first.'), 'err');
      return;
    }

    var outName = sanitizeFilename(dom.inpOutName ? dom.inpOutName.value : 'signed-document', 'signed-document') + '.pdf';
    var total = state.pages.length;

    state.isExporting = true;
    state.cancelExportRequested = false;
    setBusy(true);

    try {
      var outDoc = await PDFDocument.create();
      var srcDocCache = new Map();
      for (var fIdx = 0; fIdx < state.files.length; fIdx++) {
        var fRec = state.files[fIdx];
        if (!fRec.bytes) throw new Error('MISSING_BYTES');
        var loadedSrc = await PDFDocument.load(fRec.bytes, { ignoreEncryption: false });
        srcDocCache.set(fRec.id, loadedSrc);
      }

      for (var i = 0; i < total; i++) {
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }
        setExportProgress(true, i, total, tr('psg_exporting_prefix', 'Signing page ') + (i + 1) + ' / ' + total + '...');
        await yieldUiThread();
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }

        var pageRec = state.pages[i];
        var srcDoc = srcDocCache.get(pageRec.fileId);
        var copiedPages = await outDoc.copyPages(srcDoc, [pageRec.srcPageIndex]);
        var outPage = copiedPages[0];
        outDoc.addPage(outPage);

        var pageItems = getItemsForPage(pageRec.uid);
        if (pageItems.length) {
          var box = outPage.getCropBox() || outPage.getMediaBox();
          var pageRot = ((outPage.getRotation().angle % 360) + 360) % 360;
          var swap = pageRot === 90 || pageRot === 270;
          var visW = swap ? box.height : box.width;
          var visH = swap ? box.width : box.height;

          for (var j = 0; j < pageItems.length; j++) {
            var it = pageItems[j];
            var vw = Math.max(4, it.wPct * visW);
            var vh = Math.max(4, it.hPct * visH);
            var vx = it.xPct * visW;
            var vy = (1 - it.yPct - it.hPct) * visH;
            var pngBytes = await renderItemHighDpiPng(it, vw, vh);
            var embedded = await outDoc.embedPng(pngBytes);
            var opts = mapVisualRectToPdf(box, pageRot, vx, vy, vw, vh);
            opts.blendMode = BlendMode.Normal;
            outPage.drawImage(embedded, opts);
          }
        }
        setExportProgress(true, i + 1, total, tr('psg_exporting_prefix', 'Signing page ') + (i + 1) + ' / ' + total);
      }

      if (state.cancelExportRequested) {
        showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
        return;
      }

      setExportProgress(true, total, total, tr('pdf_ic_saving_pdf', 'Finalizing PDF document...'));
      await yieldUiThread();
      var pdfBytes = await outDoc.save();
      if (state.cancelExportRequested) {
        showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
        return;
      }
      downloadBlob(new Blob([pdfBytes], { type: 'application/pdf' }), outName);
      showToast(tr('pdf_ms_export_ok', 'PDF exported locally!'), 'ok');
    } catch (err) {
      console.error(err);
      showToast(tr('pdf_ms_export_err', 'Failed to export PDF.'), 'err');
    } finally {
      state.isExporting = false;
      state.cancelExportRequested = false;
      setExportProgress(false, 0, 0, '');
      setBusy(false);
    }
  }

  /* ----- Navigation, Tabs, Mobile Drawer & Events ----- */
  function setMobileSheetOpen(open) {
    var shouldOpen = Boolean(open) && isMobileViewport();
    state.mobileSheetOpen = shouldOpen;
    if (dom.dock) dom.dock.classList.toggle('is-sheet-open', shouldOpen);
  }

  function switchTab(tabName) {
    var target = (tabName === 'type' || tabName === 'upload') ? tabName : 'draw';
    if (isMobileViewport() && state.activeTab === target && state.mobileSheetOpen) {
      setMobileSheetOpen(false);
      return;
    }
    state.activeTab = target;
    dom.tabBtns.forEach(function (btn) {
      var active = btn.dataset.psgTab === state.activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    dom.tabPanes.forEach(function (pane) {
      pane.classList.toggle('is-active', pane.dataset.psgPane === state.activeTab);
    });
    if (dom.sheetTitle) {
      var titleKey = target === 'type' ? 'psg_tab_type' : (target === 'upload' ? 'psg_tab_upload' : 'psg_tab_draw');
      dom.sheetTitle.textContent = tr(titleKey, target);
    }
    if (isMobileViewport()) setMobileSheetOpen(true);
    if (target === 'draw') resizeDrawPadCanvas();
    if (target === 'type') renderTypePreviewCanvas();
    if (target === 'upload') updateStampUi();
  }

  function setGridZoom(zoom) {
    if (zoom !== 'sm' && zoom !== 'md' && zoom !== 'lg') zoom = 'md';
    state.gridZoom = zoom;
    safeStorageSet(GRID_ZOOM_KEY, zoom);
    if (dom.pageGrid) {
      dom.pageGrid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
      dom.pageGrid.classList.add('is-zoom-' + zoom);
    }
    if (dom.gridZoomSwitch) {
      var btns = dom.gridZoomSwitch.querySelectorAll('[data-zoom]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].classList.toggle('is-active', btns[i].dataset.zoom === zoom);
      }
    }
    syncGridDom();
    requestScrollScan();
  }

  function stepPage(delta) {
    if (!state.pages.length || state.isBusy) return;
    var next = Math.max(0, Math.min(state.pages.length - 1, state.activePageIdx + delta));
    if (next === state.activePageIdx) return;
    state.activePageIdx = next;
    state.selectedItemId = null;
    renderActiveStagePage(true);
    syncSelectedInspector();
    updateCardStates();
    updateDynamicCounters();
  }

  function stepStageZoom(delta) {
    var next = Math.max(0.6, Math.min(2.0, Math.round((state.stageZoom + delta) * 10) / 10));
    if (next === state.stageZoom) return;
    state.stageZoom = next;
    renderActiveStagePage(true);
    updateDynamicCounters();
  }

  /* ----- Full-Resolution Interactive Page Preview Modal (Unified 94vh) ----- */
  function layoutModalStage() {
    if (!dom.modalStage || !dom.modalBody || !dom.modal || !dom.modal.classList.contains('is-open')) return;
    var ar = Math.max(0.25, state.modalAspectRatio || 0.707);
    var availW = Math.max(160, dom.modalBody.clientWidth - 24);
    var availH = Math.max(160, dom.modalBody.clientHeight - 24);
    var fitW = Math.min(availW, availH * ar);
    var zoomFactor = state.modalZoomMode === 'fit' ? 1 : state.modalZoom;
    var targetW = Math.max(120, Math.round(fitW * zoomFactor));
    var targetH = Math.max(120, Math.round(targetW / ar));
    dom.modalStage.classList.toggle('is-detail-zoom', state.modalZoomMode !== 'fit');
    dom.modalStage.style.width = targetW + 'px';
    dom.modalStage.style.height = targetH + 'px';
    if (state.modalUid !== null) renderModalItems();
  }

  function updateModalZoomControls() {
    var isFit = state.modalZoomMode === 'fit';
    if (dom.btnModalZoomFit) {
      dom.btnModalZoomFit.textContent = isFit
        ? tr('pdf_modal_fit', 'Fit')
        : (Math.round(state.modalZoom * 100) + '%');
      dom.btnModalZoomFit.classList.toggle('is-active', isFit);
    }
    if (dom.btnModalZoomOut) {
      dom.btnModalZoomOut.disabled = state.modalZoom <= 0.75;
    }
    if (dom.btnModalZoomIn) {
      dom.btnModalZoomIn.disabled = state.modalZoom >= 5.0;
    }
  }

  function setModalZoom(mode, nextVal) {
    if (mode === 'fit') {
      state.modalZoomMode = 'fit';
      state.modalZoom = 1;
    } else {
      state.modalZoomMode = 'custom';
      state.modalZoom = Math.max(0.75, Math.min(5.0, Math.round(nextVal * 20) / 20));
    }
    updateModalZoomControls();
    layoutModalStage();
  }

  function openPreviewModal(uid) {
    if (!dom.modal || getPageIndexByUid(uid) === -1) return;
    state.modalUid = uid;
    state.modalZoomMode = 'fit';
    state.modalZoom = 1;
    dom.modal.classList.add('is-open');
    updateModalZoomControls();
    renderModalPage();
  }

  function closePreviewModal() {
    if (modalRenderTask && typeof modalRenderTask.cancel === 'function') {
      try { modalRenderTask.cancel(); } catch (_e) {}
      modalRenderTask = null;
    }
    state.modalUid = null;
    state.modalZoomMode = 'fit';
    state.modalZoom = 1;
    clearModalItemsLayer();
    if (dom.modalStage) {
      dom.modalStage.classList.remove('is-detail-zoom');
      dom.modalStage.style.width = '';
      dom.modalStage.style.height = '';
    }
    if (dom.modal) dom.modal.classList.remove('is-open');
    zeroCanvas(dom.modalCanvas);
  }

  async function renderModalPage() {
    if (state.modalUid === null) return;
    var idx = getPageIndexByUid(state.modalUid);
    if (idx === -1) {
      closePreviewModal();
      return;
    }
    var page = state.pages[idx];
    var fileRec = getFileById(page.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    if (dom.modalTitle) {
      dom.modalTitle.textContent = '#' + (idx + 1) + ' · ' + page.fileName + ' (p.' + (page.srcPageIndex + 1) + ')';
    }
    if (dom.modalCounter) dom.modalCounter.textContent = (idx + 1) + ' / ' + state.pages.length;
    if (dom.btnModalPrev) dom.btnModalPrev.disabled = idx === 0;
    if (dom.btnModalNext) dom.btnModalNext.disabled = idx === state.pages.length - 1;
    updateDynamicCounters();

    if (modalRenderTask && typeof modalRenderTask.cancel === 'function') {
      try { modalRenderTask.cancel(); } catch (_e) {}
      modalRenderTask = null;
    }
    zeroCanvas(dom.modalCanvas);

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(page.srcPageIndex + 1);
      if (state.modalUid !== page.uid) return;

      var baseVp = pdfPage.getViewport({ scale: 1 });
      var modalAr = Math.max(0.2, baseVp.width / Math.max(1, baseVp.height));
      state.modalAspectRatio = modalAr;
      if (dom.modalStage) dom.modalStage.style.setProperty('--page-ar', modalAr.toFixed(4));
      layoutModalStage();
      updateModalZoomControls();

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var renderWidth = Math.max(dom.modalStage ? dom.modalStage.clientWidth : 900, 960);
      var targetScale = Math.max(1.5, ((renderWidth * dpr) / Math.max(1, baseVp.width)));
      var viewport = pdfPage.getViewport({ scale: targetScale });
      if (viewport.width * viewport.height > 16000000) {
        targetScale *= Math.sqrt(16000000 / Math.max(1, viewport.width * viewport.height));
        viewport = pdfPage.getViewport({ scale: targetScale });
      }

      dom.modalCanvas.width = Math.max(1, Math.floor(viewport.width));
      dom.modalCanvas.height = Math.max(1, Math.floor(viewport.height));
      dom.modalCanvas.dir = 'ltr';
      var ctx = dom.modalCanvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dom.modalCanvas.width, dom.modalCanvas.height);

      modalRenderTask = pdfPage.render({ canvasContext: ctx, viewport: viewport });
      await modalRenderTask.promise;
      modalRenderTask = null;
      if (state.modalUid !== page.uid) return;

      renderModalItems();
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Modal preview error:', err);
      }
    }
  }

  function syncInkSwatches(colorHex, inputEl, swatchList, hexTag) {
    var col = validateHexColor(colorHex, '#0f4ae6');
    if (inputEl) inputEl.value = col;
    if (hexTag) hexTag.textContent = col.toUpperCase();
    for (var i = 0; i < swatchList.length; i++) {
      swatchList[i].classList.toggle('is-active', String(swatchList[i].dataset.color).toLowerCase() === col);
    }
  }

  function wireDrawPad() {
    if (!dom.drawPad || !dom.drawWrap) return;
    var activePointerId = null;

    dom.drawPad.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      resizeDrawPadCanvas();
      activePointerId = e.pointerId;
      if (typeof dom.drawPad.setPointerCapture === 'function') {
        try { dom.drawPad.setPointerCapture(e.pointerId); } catch (_e) {}
      }
      var rect = dom.drawPad.getBoundingClientRect();
      var x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      var y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
      state.draw.strokes.push([{ x: x, y: y }]);
      renderDrawPadStrokes();
    });

    dom.drawPad.addEventListener('pointermove', function (e) {
      if (activePointerId !== e.pointerId || !state.draw.strokes.length) return;
      var rect = dom.drawPad.getBoundingClientRect();
      var x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      var y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
      var curStroke = state.draw.strokes[state.draw.strokes.length - 1];
      var last = curStroke[curStroke.length - 1];
      var dist = Math.hypot((x - last.x) * rect.width, (y - last.y) * rect.height);
      if (dist >= 1.8) {
        curStroke.push({ x: x, y: y });
        renderDrawPadStrokes();
      }
    });

    function finishStroke(e) {
      if (activePointerId !== e.pointerId) return;
      activePointerId = null;
      if (typeof dom.drawPad.releasePointerCapture === 'function') {
        try { dom.drawPad.releasePointerCapture(e.pointerId); } catch (_e) {}
      }
    }
    dom.drawPad.addEventListener('pointerup', finishStroke);
    dom.drawPad.addEventListener('pointercancel', finishStroke);
  }

  function wireEvents() {
    // PDF Add / Drop
    if (dom.btnAddFiles) dom.btnAddFiles.addEventListener('click', function () { dom.fileInput.click(); });
    if (dom.mobAdd) dom.mobAdd.addEventListener('click', function () { dom.fileInput.click(); });
    if (dom.inlineAdd) dom.inlineAdd.addEventListener('click', function () { dom.fileInput.click(); });
    if (dom.dropCard) {
      dom.dropCard.addEventListener('click', function () { dom.fileInput.click(); });
      dom.dropCard.addEventListener('keydown', function (e) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          dom.fileInput.click();
        }
      });
    }
    if (dom.fileInput) {
      dom.fileInput.addEventListener('change', function () {
        if (dom.fileInput.files && dom.fileInput.files.length) addPdfFiles(dom.fileInput.files);
      });
    }

    var dragDepth = 0;
    if (dom.stageDrop) {
      dom.stageDrop.addEventListener('dragenter', function (e) {
        if (e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') !== -1) {
          dragDepth++;
          dom.stageDrop.classList.add('is-dragover');
        }
      });
      dom.stageDrop.addEventListener('dragover', function (e) {
        if (e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') !== -1) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      });
      dom.stageDrop.addEventListener('dragleave', function () {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) dom.stageDrop.classList.remove('is-dragover');
      });
      dom.stageDrop.addEventListener('drop', function (e) {
        dragDepth = 0;
        dom.stageDrop.classList.remove('is-dragover');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          e.preventDefault();
          addPdfFiles(e.dataTransfer.files);
        }
      });
    }

    // Topbar Navigation & History
    if (dom.btnUndo) dom.btnUndo.addEventListener('click', undo);
    if (dom.btnRedo) dom.btnRedo.addEventListener('click', redo);
    if (dom.mobUndo) dom.mobUndo.addEventListener('click', undo);
    if (dom.inlineUndo) dom.inlineUndo.addEventListener('click', undo);
    if (dom.btnDeselectAll) dom.btnDeselectAll.addEventListener('click', deselectAllPages);
    if (dom.btnClearAll) dom.btnClearAll.addEventListener('click', clearWorkspace);

    if (dom.viewSwitch) {
      dom.viewSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-psg-view]');
        if (btn) setViewMode(btn.dataset.psgView);
      });
    }
    if (dom.btnPrevPage) dom.btnPrevPage.addEventListener('click', function () { stepPage(-1); });
    if (dom.btnNextPage) dom.btnNextPage.addEventListener('click', function () { stepPage(1); });
    if (dom.btnZoomOut) dom.btnZoomOut.addEventListener('click', function () { stepStageZoom(-0.2); });
    if (dom.btnZoomIn) dom.btnZoomIn.addEventListener('click', function () { stepStageZoom(0.2); });
    if (dom.btnStagePreview) {
      dom.btnStagePreview.addEventListener('click', function () {
        var pg = getActivePage();
        if (pg) openPreviewModal(pg.uid);
      });
    }
    if (dom.gridZoomSwitch) {
      dom.gridZoomSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-zoom]');
        if (btn) setGridZoom(btn.dataset.zoom);
      });
    }
    if (dom.gridScroll) dom.gridScroll.addEventListener('scroll', requestScrollScan, { passive: true });

    // Deselect placed item on background click
    if (dom.stageScroll) {
      dom.stageScroll.addEventListener('pointerdown', function (e) {
        if (!e.target.closest('.psg-placed-item') && state.selectedItemId !== null) {
          state.selectedItemId = null;
          renderStageItems();
          renderModalItems();
          syncSelectedInspector();
        }
      });
    }
    if (dom.modalBody) {
      dom.modalBody.addEventListener('pointerdown', function (e) {
        if (!e.target.closest('.psg-placed-item') && state.selectedItemId !== null) {
          state.selectedItemId = null;
          renderStageItems();
          renderModalItems();
          syncSelectedInspector();
        }
      });
    }
    if (dom.btnCancelSlot) {
      dom.btnCancelSlot.addEventListener('click', function () {
        state.signingPlaceholderId = null;
        updateSignSlotBanner();
      });
    }

    // Preview Modal
    if (dom.btnModalClose) dom.btnModalClose.addEventListener('click', closePreviewModal);
    if (dom.modal) {
      dom.modal.addEventListener('click', function (e) {
        if (e.target === dom.modal) closePreviewModal();
      });
    }
    if (dom.btnModalZoomOut) {
      dom.btnModalZoomOut.addEventListener('click', function () {
        if (state.modalUid === null) return;
        setModalZoom('custom', Math.max(0.75, state.modalZoom - 0.25));
      });
    }
    if (dom.btnModalZoomFit) {
      dom.btnModalZoomFit.addEventListener('click', function () {
        if (state.modalUid === null) return;
        setModalZoom('fit', 1);
      });
    }
    if (dom.btnModalZoomIn) {
      dom.btnModalZoomIn.addEventListener('click', function () {
        if (state.modalUid === null) return;
        setModalZoom('custom', Math.min(5.0, state.modalZoom + 0.25));
      });
    }
    if (dom.modalBody) {
      dom.modalBody.addEventListener('wheel', function (e) {
        if (!dom.modal || !dom.modal.classList.contains('is-open') || !e.deltaY) return;
        e.preventDefault();
        var prevZoom = state.modalZoomMode === 'fit' ? 1 : state.modalZoom;
        var step = e.ctrlKey ? 0.15 : 0.25;
        var nextZoom = Math.max(0.75, Math.min(5.0, Number((prevZoom + (e.deltaY < 0 ? step : -step)).toFixed(2))));
        if (nextZoom === prevZoom && state.modalZoomMode !== 'fit') return;
        var rect = dom.modalBody.getBoundingClientRect();
        var cx = e.clientX - rect.left;
        var cy = e.clientY - rect.top;
        var absX = dom.modalBody.scrollLeft + cx;
        var absY = dom.modalBody.scrollTop + cy;
        setModalZoom('custom', nextZoom);
        var ratio = (state.modalZoomMode === 'fit' ? 1 : state.modalZoom) / prevZoom;
        if (ratio !== 1 && Number.isFinite(ratio)) {
          dom.modalBody.scrollLeft = Math.max(0, Math.round(absX * ratio - cx));
          dom.modalBody.scrollTop = Math.max(0, Math.round(absY * ratio - cy));
        }
      }, { passive: false });
    }
    if (dom.btnModalPrev) {
      dom.btnModalPrev.addEventListener('click', function () {
        var idx = getPageIndexByUid(state.modalUid);
        if (idx > 0) {
          state.modalUid = state.pages[idx - 1].uid;
          state.selectedItemId = null;
          syncSelectedInspector();
          renderModalPage();
        }
      });
    }
    if (dom.btnModalNext) {
      dom.btnModalNext.addEventListener('click', function () {
        var idx = getPageIndexByUid(state.modalUid);
        if (idx !== -1 && idx < state.pages.length - 1) {
          state.modalUid = state.pages[idx + 1].uid;
          state.selectedItemId = null;
          syncSelectedInspector();
          renderModalPage();
        }
      });
    }

    // Tabs & Mobile Sheet
    dom.tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.dataset.psgTab); });
    });
    if (dom.btnSheetClose) {
      dom.btnSheetClose.addEventListener('click', function () { setMobileSheetOpen(false); });
    }

    // Draw Tab Events
    wireDrawPad();
    if (dom.btnClearPad) dom.btnClearPad.addEventListener('click', clearDrawPad);
    if (dom.inpInkColor) {
      dom.inpInkColor.addEventListener('input', function () {
        state.draw.color = validateHexColor(dom.inpInkColor.value, '#0f4ae6');
        syncInkSwatches(state.draw.color, dom.inpInkColor, dom.inkSwatches, dom.inkHex);
        renderDrawPadStrokes();
      });
    }
    dom.inkSwatches.forEach(function (sw) {
      sw.addEventListener('click', function () {
        state.draw.color = validateHexColor(sw.dataset.psgInk, '#0f4ae6');
        syncInkSwatches(state.draw.color, dom.inpInkColor, dom.inkSwatches, dom.inkHex);
        renderDrawPadStrokes();
      });
    });
    if (dom.rngPenWidth) {
      dom.rngPenWidth.addEventListener('input', function () {
        state.draw.penWidth = Math.max(1.5, Math.min(8, parseFloat(dom.rngPenWidth.value) || 3));
        if (dom.valPenWidth) dom.valPenWidth.textContent = state.draw.penWidth + ' px';
        renderDrawPadStrokes();
      });
    }
    if (dom.btnInsertDraw) dom.btnInsertDraw.addEventListener('click', handleInsertDraw);

    // Type Tab Events
    if (dom.inpTypeName) {
      dom.inpTypeName.addEventListener('input', function () {
        state.typed.text = dom.inpTypeName.value;
        renderTypePreviewCanvas();
      });
    }
    if (dom.selTypeFont) {
      dom.selTypeFont.addEventListener('change', function () {
        state.typed.fontId = dom.selTypeFont.value;
        renderTypePreviewCanvas();
      });
    }
    if (dom.btnTypeBold) {
      dom.btnTypeBold.addEventListener('click', function () {
        state.typed.bold = !state.typed.bold;
        dom.btnTypeBold.classList.toggle('is-active', state.typed.bold);
        dom.btnTypeBold.setAttribute('aria-pressed', state.typed.bold ? 'true' : 'false');
        renderTypePreviewCanvas();
      });
    }
    if (dom.btnTypeItalic) {
      dom.btnTypeItalic.addEventListener('click', function () {
        state.typed.italic = !state.typed.italic;
        dom.btnTypeItalic.classList.toggle('is-active', state.typed.italic);
        dom.btnTypeItalic.setAttribute('aria-pressed', state.typed.italic ? 'true' : 'false');
        renderTypePreviewCanvas();
      });
    }
    if (dom.inpTypeColor) {
      dom.inpTypeColor.addEventListener('input', function () {
        state.typed.color = validateHexColor(dom.inpTypeColor.value, '#0f4ae6');
        syncInkSwatches(state.typed.color, dom.inpTypeColor, dom.typeSwatches, null);
        renderTypePreviewCanvas();
      });
    }
    dom.typeSwatches.forEach(function (sw) {
      sw.addEventListener('click', function () {
        state.typed.color = validateHexColor(sw.dataset.psgTcol, '#0f4ae6');
        syncInkSwatches(state.typed.color, dom.inpTypeColor, dom.typeSwatches, null);
        renderTypePreviewCanvas();
      });
    });
    if (dom.btnInsertType) dom.btnInsertType.addEventListener('click', handleInsertType);

    // Upload Stamp Events
    if (dom.stampDrop) {
      dom.stampDrop.addEventListener('click', function () { dom.stampInput.click(); });
      dom.stampDrop.addEventListener('keydown', function (e) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          dom.stampInput.click();
        }
      });
      dom.stampDrop.addEventListener('dragover', function (e) { e.preventDefault(); });
      dom.stampDrop.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          e.preventDefault();
          e.stopPropagation();
          handleStampFile(e.dataTransfer.files[0]);
        }
      });
    }
    if (dom.btnStampReplace) dom.btnStampReplace.addEventListener('click', function () { dom.stampInput.click(); });
    if (dom.btnStampClear) dom.btnStampClear.addEventListener('click', clearActiveStamp);
    if (dom.stampInput) {
      dom.stampInput.addEventListener('change', function () {
        if (dom.stampInput.files && dom.stampInput.files[0]) handleStampFile(dom.stampInput.files[0]);
      });
    }
    if (dom.chkRemoveWhiteBg) {
      dom.chkRemoveWhiteBg.addEventListener('change', function () {
        state.stamp.removeWhiteBg = Boolean(dom.chkRemoveWhiteBg.checked);
        updateStampUi();
      });
    }
    if (dom.btnInsertStamp) dom.btnInsertStamp.addEventListener('click', handleInsertStamp);

    // Selected Item Inspector Events
    if (dom.btnSelDup) dom.btnSelDup.addEventListener('click', duplicateSelectedItem);
    if (dom.btnSelDel) {
      dom.btnSelDel.addEventListener('click', function () {
        if (state.selectedItemId) deleteItemByUid(state.selectedItemId);
      });
    }
    if (dom.inpSelText) {
      var selTxtBefore = '';
      dom.inpSelText.addEventListener('focus', function () {
        var it = state.selectedItemId ? getItemByUid(state.selectedItemId) : null;
        selTxtBefore = it ? (it.type === 'placeholder' ? (it.signerLabel || '') : (it.text || '')) : '';
      });
      dom.inpSelText.addEventListener('input', function () {
        var it = state.selectedItemId ? getItemByUid(state.selectedItemId) : null;
        if (!it) return;
        if (it.type === 'placeholder') it.signerLabel = dom.inpSelText.value;
        else it.text = dom.inpSelText.value;
        renderStageItems();
        renderModalItems();
        scheduleGridOverlayRedraw();
      });
      dom.inpSelText.addEventListener('change', function () {
        var it = state.selectedItemId ? getItemByUid(state.selectedItemId) : null;
        if (!it) return;
        var next = dom.inpSelText.value;
        if (next !== selTxtBefore) {
          if (it.type === 'placeholder') it.signerLabel = selTxtBefore;
          else it.text = selTxtBefore;
          pushUndo();
          if (it.type === 'placeholder') it.signerLabel = next;
          else it.text = next;
          selTxtBefore = next;
          renderStageItems();
          renderModalItems();
          scheduleGridOverlayRedraw();
        }
      });
    }
    if (dom.rngSelOpacity) {
      var opBeforeSnap = null;
      dom.rngSelOpacity.addEventListener('pointerdown', function () { opBeforeSnap = takeSnapshot(); });
      dom.rngSelOpacity.addEventListener('input', function () {
        var it = state.selectedItemId ? getItemByUid(state.selectedItemId) : null;
        if (!it) return;
        it.opacity = Math.max(20, Math.min(100, parseInt(dom.rngSelOpacity.value, 10) || 100));
        if (dom.valSelOpacity) dom.valSelOpacity.textContent = it.opacity + '%';
        renderStageItems();
        renderModalItems();
        scheduleGridOverlayRedraw();
      });
      dom.rngSelOpacity.addEventListener('change', function () {
        if (opBeforeSnap) {
          state.undoStack.push(opBeforeSnap);
          if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
          state.redoStack = [];
          opBeforeSnap = null;
          updateHistoryButtons();
        }
      });
    }
    if (dom.btnApplySelToScope) dom.btnApplySelToScope.addEventListener('click', applySelectedItemToScope);

    // Quick Additions & Multi-Signers
    if (dom.btnAddText) dom.btnAddText.addEventListener('click', handleAddQuickText);
    if (dom.btnAddDate) dom.btnAddDate.addEventListener('click', handleAddTodayDate);
    if (dom.btnAddCheck) dom.btnAddCheck.addEventListener('click', handleAddCheckmark);
    if (dom.btnAddSigner) dom.btnAddSigner.addEventListener('click', handleAddSignerRole);
    if (dom.btnInsertPlaceholder) dom.btnInsertPlaceholder.addEventListener('click', handleInsertPlaceholder);

    // Page Selection & Scope
    if (dom.btnSelAll) dom.btnSelAll.addEventListener('click', selectAllPages);
    if (dom.btnSelNone) dom.btnSelNone.addEventListener('click', deselectAllPages);
    if (dom.btnSelOdd) dom.btnSelOdd.addEventListener('click', selectOddPages);
    if (dom.btnSelEven) dom.btnSelEven.addEventListener('click', selectEvenPages);

    if (dom.inpRange) {
      var rangeSnap = null;
      dom.inpRange.addEventListener('focus', function () {
        isRangeEditing = true;
        rangeSnap = takeSnapshot();
      });
      dom.inpRange.addEventListener('input', function () {
        applyRangeTextToSelection(dom.inpRange.value);
      });
      dom.inpRange.addEventListener('blur', function () {
        isRangeEditing = false;
        if (rangeSnap) {
          state.undoStack.push(rangeSnap);
          if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
          state.redoStack = [];
          rangeSnap = null;
          updateHistoryButtons();
        }
      });
    }

    dom.scopeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.applyScope = btn.dataset.psgScope || 'current';
        syncScopeButtons();
      });
    });

    // Export
    if (dom.btnExport) dom.btnExport.addEventListener('click', handleExportPdf);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', handleExportPdf);
    if (dom.mobDownload) dom.mobDownload.addEventListener('click', handleExportPdf);
    if (dom.btnCancel) {
      dom.btnCancel.addEventListener('click', function () {
        if (state.isExporting) state.cancelExportRequested = true;
      });
    }

    // Keyboard Shortcuts
    document.addEventListener('keydown', function (e) {
      var mod = e.ctrlKey || e.metaKey;
      var tag = document.activeElement ? document.activeElement.tagName : '';
      var isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (mod && !e.shiftKey && e.code === 'KeyZ' && !isInput) {
        e.preventDefault();
        undo();
        return;
      }
      if (mod && (e.code === 'KeyY' || (e.shiftKey && e.code === 'KeyZ')) && !isInput) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.code === 'KeyS') {
        e.preventDefault();
        handleExportPdf();
        return;
      }
      if (e.code === 'Escape') {
        if (dom.modal && dom.modal.classList.contains('is-open')) {
          e.preventDefault();
          closePreviewModal();
          return;
        }
        if (state.signingPlaceholderId) {
          state.signingPlaceholderId = null;
          updateSignSlotBanner();
          return;
        }
        if (state.selectedItemId) {
          state.selectedItemId = null;
          renderStageItems();
          renderModalItems();
          syncSelectedInspector();
          return;
        }
        if (state.mobileSheetOpen) {
          setMobileSheetOpen(false);
        }
        return;
      }
      if (isInput) return;

      if ((e.code === 'Delete' || e.code === 'Backspace') && state.selectedItemId) {
        e.preventDefault();
        deleteItemByUid(state.selectedItemId);
        return;
      }

      if (state.selectedItemId && (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
        var it = getItemByUid(state.selectedItemId);
        if (it) {
          e.preventDefault();
          var step = e.shiftKey ? 0.025 : 0.008;
          pushUndo();
          if (e.code === 'ArrowLeft') it.xPct = Math.max(0, it.xPct - step);
          if (e.code === 'ArrowRight') it.xPct = Math.min(1 - it.wPct, it.xPct + step);
          if (e.code === 'ArrowUp') it.yPct = Math.max(0, it.yPct - step);
          if (e.code === 'ArrowDown') it.yPct = Math.min(1 - it.hPct, it.yPct + step);
          renderStageItems();
          renderModalItems();
          scheduleGridOverlayRedraw();
          return;
        }
      }

      if (e.code === 'BracketLeft' || (e.code === 'ArrowLeft' && !state.selectedItemId)) {
        e.preventDefault();
        if (dom.modal && dom.modal.classList.contains('is-open') && state.modalUid !== null) {
          var mIdxL = getPageIndexByUid(state.modalUid);
          var mDirL = e.code === 'ArrowLeft' && isAr() ? 1 : -1;
          var mTargetL = mIdxL + mDirL;
          if (mTargetL >= 0 && mTargetL < state.pages.length) {
            state.modalUid = state.pages[mTargetL].uid;
            renderModalPage();
          }
          return;
        }
        stepPage(-1);
        return;
      }
      if (e.code === 'BracketRight' || (e.code === 'ArrowRight' && !state.selectedItemId)) {
        e.preventDefault();
        if (dom.modal && dom.modal.classList.contains('is-open') && state.modalUid !== null) {
          var mIdxR = getPageIndexByUid(state.modalUid);
          var mDirR = e.code === 'ArrowRight' && isAr() ? -1 : 1;
          var mTargetR = mIdxR + mDirR;
          if (mTargetR >= 0 && mTargetR < state.pages.length) {
            state.modalUid = state.pages[mTargetR].uid;
            renderModalPage();
          }
          return;
        }
        stepPage(1);
      }
    });

    window.addEventListener('resize', function () {
      resizeDrawPadCanvas();
      if (state.pages.length && state.viewMode === 'stage') {
        renderActiveStagePage(false);
      }
      if (dom.modal && dom.modal.classList.contains('is-open')) {
        layoutModalStage();
      }
      if (!isMobileViewport() && state.mobileSheetOpen) {
        setMobileSheetOpen(false);
      }
    });

    var langObs = new MutationObserver(function () {
      populateFontSelect();
      renderSignerList();
      renderTypePreviewCanvas();
      updateSignSlotBanner();
      updateCardStates();
      updateDynamicCounters();
      scheduleGridOverlayRedraw();
      renderStageItems();
      renderModalItems();
    });
    langObs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] });

    window.addEventListener('beforeunload', function () {
      closePreviewModal();
      revokeAllObjectUrls();
      zeroCanvas(dom.drawPad);
      zeroCanvas(dom.typePreviewCanvas);
      zeroCanvas(dom.stampPreviewCanvas);
      zeroCanvas(dom.activePdfCanvas);
    });
  }

  function init() {
    initThumbObserver();
    populateFontSelect();
    renderSignerList();
    setGridZoom(state.gridZoom);
    setViewMode('stage');
    syncScopeButtons();
    resizeDrawPadCanvas();
    renderTypePreviewCanvas();
    updateStampUi();
    updateDynamicCounters();
    updateHistoryButtons();
    wireEvents();
  }

  init();
})();
