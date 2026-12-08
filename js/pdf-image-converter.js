import { PDFDocument, rgb } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';
import imageCompression from 'browser-image-compression';
import UPNG from 'upng-js';

var upngApi = (UPNG && typeof UPNG.encode === 'function')
  ? UPNG
  : (UPNG && UPNG.default && typeof UPNG.default.encode === 'function' ? UPNG.default : UPNG);

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_TOTAL_BYTES = 150 * 1024 * 1024; // 150 MB total workspace guard
  var MAX_IMAGES = 100;
  var MAX_IMAGE_DIM = 12000;
  var MAX_CANVAS_PIXELS = 64000000; // 64 MP safety clamp for extreme PDF scale exports
  var SILENT_COMPRESS_MIN_BYTES = Math.round(1.5 * 1024 * 1024); // 1.5 MB threshold
  var SILENT_COMPRESS_MAX_DIM = 3200; // Longest side threshold
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 210, md: 280, lg: 370 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_pic_zoom';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  var DANGEROUS_SVG_TAGS = {
    script: true,
    iframe: true,
    object: true,
    embed: true,
    foreignobject: true,
    applet: true,
    base: true,
    link: true,
    meta: true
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

  var DPI_SCALES = {
    1: 1,              // 72 DPI
    2: 150 / 72,       // 150 DPI
    3: 300 / 72        // 300 DPI
  };

  var PDF_ACCEPT = 'application/pdf,.pdf';
  var IMG_ACCEPT = 'image/png,image/jpeg,image/webp,image/bmp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.bmp,.gif,.svg';

  /* ----- Helpers: i18n, Storage, Sanitizers, Cleanup ----- */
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

  function stripDangerousKeys(obj) {
    if (!obj || typeof obj !== 'object') return {};
    var clean = {};
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      clean[k] = obj[k];
    }
    return clean;
  }

  function sanitizeFilename(raw, fallback) {
    var base = String(raw || fallback || 'document')
      .replace(/\.(pdf|png|jpe?g|webp|zip|svg|bmp|gif)$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'document';
  }

  function validateHexColor(raw, fallback) {
    var val = String(raw || '').trim();
    return /^#[0-9a-f]{6}$/i.test(val) ? val.toLowerCase() : (fallback || '#ffffff');
  }

  function hexToRgbTuple(hex) {
    var safe = validateHexColor(hex, '#ffffff');
    var r = parseInt(safe.slice(1, 3), 16) / 255;
    var g = parseInt(safe.slice(3, 5), 16) / 255;
    var b = parseInt(safe.slice(5, 7), 16) / 255;
    return rgb(r, g, b);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 MB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function padZero(num, total) {
    var digits = Math.max(2, String(total || 99).length);
    var s = String(num);
    while (s.length < digits) s = '0' + s;
    return s;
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
    prev: ['m15 18-6-6 6-6'],
    next: ['m9 18 6-6-6-6'],
    rotL: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
    rotR: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
    dup: ['M8 8h12v12H8z', 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'],
    del: ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
    zoom: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.3-4.3', 'M11 8v6', 'M8 11h6'],
    check: ['M20 6 9 17l-5-5']
  };

  /* ----- Strict SVG Sanitizer (DOMParser) ----- */
  function hasUnsafeCssPayload(cssText) {
    if (!cssText) return false;
    var low = String(cssText).toLowerCase();
    if (/(@import|expression\(|javascript:|vbscript:|data:text|-moz-binding|behavior:|https?:|\/\/)/i.test(low)) {
      return true;
    }
    // Allow url(#localId) only; reject any other url(...)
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
    fileInput: document.getElementById('picFileInput'),
    btnAddFiles: document.getElementById('btnPicAddFiles'),
    addFilesLabel: document.getElementById('picAddFilesLabel'),
    btnUndo: document.getElementById('btnPicUndo'),
    btnRedo: document.getElementById('btnPicRedo'),
    btnClearAll: document.getElementById('btnPicClearAll'),
    metaStats: document.getElementById('picMetaStats'),
    zoomSwitch: document.getElementById('picZoomSwitch'),
    stageDrop: document.getElementById('picStageDrop'),
    dropzone: document.getElementById('picDropzone'),
    dropCard: document.getElementById('picDropCard'),
    dropDesc: document.getElementById('picDropDesc'),
    dropLimits: document.getElementById('picDropLimits'),
    dropBtnLabel: document.getElementById('picDropBtnLabel'),
    gridScroll: document.getElementById('picGridScroll'),
    grid: document.getElementById('picGrid'),

    dock: document.getElementById('picDock'),
    dockBody: document.getElementById('picDockBody'),
    sheetTitle: document.getElementById('picSheetTitle'),
    btnSheetClose: document.getElementById('btnPicSheetClose'),
    tabBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pic-tab]')),
    tabPanes: Array.prototype.slice.call(document.querySelectorAll('[data-pic-pane]')),

    topMobAdd: document.getElementById('btnPicTopMobAdd'),
    topMobAddLabel: document.getElementById('picTopMobAddLabel'),
    topMobUndo: document.getElementById('btnPicTopMobUndo'),
    topMobDownload: document.getElementById('btnPicTopMobDownload'),
    inlineAdd: document.getElementById('btnPicInlineAdd'),
    inlineUndo: document.getElementById('btnPicInlineUndo'),
    inlineDesel: document.getElementById('btnPicInlineDesel'),

    mobAdd: document.getElementById('btnPicMobAdd'),
    mobAddLabel: document.getElementById('picMobAddLabel'),
    mobUndo: document.getElementById('btnPicMobUndo'),
    mobDownload: document.getElementById('btnPicMobDownload'),

    // Mode 1: PDF -> Images
    pdfCountMeta: document.getElementById('picPdfCountMeta'),
    pdfFileList: document.getElementById('picPdfFileList'),
    pdfSelCount: document.getElementById('picPdfSelCount'),
    btnSelAll: document.getElementById('btnPicSelAll'),
    btnDeselAll: document.getElementById('btnPicDeselAll'),
    btnSelOdd: document.getElementById('btnPicSelOdd'),
    btnSelEven: document.getElementById('btnPicSelEven'),
    rangeInput: document.getElementById('picRangeInput'),
    rangeHint: document.getElementById('picRangeHint'),

    formatBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pic-format]')),
    scaleBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pic-scale]')),
    qualityRange: document.getElementById('picQualityRange'),
    qualityVal: document.getElementById('picQualityVal'),
    qualityHint: document.getElementById('picQualityHint'),

    pdfOutName: document.getElementById('picPdfOutName'),
    pdfProgressBox: document.getElementById('picPdfProgressBox'),
    pdfProgressText: document.getElementById('picPdfProgressText'),
    btnPdfCancel: document.getElementById('btnPicPdfCancel'),
    pdfProgressFill: document.getElementById('picPdfProgressFill'),
    btnPdfExport: document.getElementById('btnPicPdfExport'),
    pdfCtaLabel: document.getElementById('picPdfCtaLabel'),

    // Mode 2: Images -> PDF
    imgCountMeta: document.getElementById('picImgCountMeta'),
    btnImgRotAllL: document.getElementById('btnPicImgRotAllL'),
    btnImgRotAllR: document.getElementById('btnPicImgRotAllR'),
    btnImgReverse: document.getElementById('btnPicImgReverse'),
    btnImgSortName: document.getElementById('btnPicImgSortName'),

    pageSizeBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pic-pagesize]')),
    orientBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pic-orient]')),
    orientFitHint: document.getElementById('picOrientFitHint'),
    marginBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pic-margin]')),
    bgColorPicker: document.getElementById('picBgColorPicker'),
    bgColorHex: document.getElementById('picBgColorHex'),
    btnBgWhite: document.getElementById('btnPicBgWhite'),

    imgOutName: document.getElementById('picImgOutName'),
    imgProgressBox: document.getElementById('picImgProgressBox'),
    imgProgressText: document.getElementById('picImgProgressText'),
    btnImgCancel: document.getElementById('btnPicImgCancel'),
    imgProgressFill: document.getElementById('picImgProgressFill'),
    btnImgExport: document.getElementById('btnPicImgExport'),
    imgCtaLabel: document.getElementById('picImgCtaLabel'),

    // Preview Modal
    modal: document.getElementById('picPreviewModal'),
    modalDialog: document.getElementById('picModalDialog'),
    modalTitle: document.getElementById('picModalTitle'),
    modalBody: document.getElementById('picModalBody'),
    modalStage: document.getElementById('picModalStage'),
    modalCanvas: document.getElementById('picModalCanvas'),
    modalCounter: document.getElementById('picModalCounter'),
    btnModalZoomOut: document.getElementById('btnPicModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPicModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPicModalZoomIn'),
    btnModalRotL: document.getElementById('btnPicModalRotL'),
    btnModalRotR: document.getElementById('btnPicModalRotR'),
    btnModalClose: document.getElementById('btnPicModalClose'),
    btnModalPrev: document.getElementById('btnPicModalPrev'),
    btnModalNext: document.getElementById('btnPicModalNext'),
    btnModalDownloadImg: document.getElementById('btnPicModalDownloadImg'),
    btnTopJumpGuide: document.getElementById('btnPicTopJumpGuide'),
    btnJumpGuide: document.getElementById('btnPicJumpGuide'),
    guideSection: document.getElementById('toolGuideSection')
  };

  /* ----- Studio State ----- */
  var savedZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  if (savedZoom !== 'sm' && savedZoom !== 'md' && savedZoom !== 'lg') savedZoom = 'md';

  var nextPdfFileId = 1;
  var nextPdfPageUid = 1;
  var nextImgUid = 1;
  var dragSourceUid = null;
  var isInternalCardDrag = false;
  var rangeInputEditing = false;

  var state = {
    activeMode: 'pdf2img', // 'pdf2img' | 'img2pdf'
    zoom: savedZoom,
    mobileSheetOpen: false,
    isBusy: false,
    isExporting: false,
    cancelExportRequested: false,
    modalUid: null,
    modalZoomMode: 'fit',
    modalZoom: 1,
    modalAspectRatio: 0.707,

    pdf: {
      files: [],       // { id, fileNum, name, size, pageCount, pdfjsDoc, color }
      pages: [],       // { uid, fileId, fileNum, fileName, color, srcPageIndex, rotation }
      selectedUids: new Set(),
      focusedUid: null,
      undoStack: [],
      redoStack: [],
      format: 'png',   // 'png' | 'jpg' | 'webp'
      scale: 2,        // 1 | 2 | 3
      quality: 90      // 10..100
    },

    img: {
      items: [],       // { uid, name, size, mime, width, height, rotation, color, sourceBlob }
      focusedUid: null,
      undoStack: [],
      redoStack: [],
      pageSize: 'a4',      // 'fit' | 'a4' | 'letter'
      orientation: 'auto', // 'auto' | 'portrait' | 'landscape'
      margin: 'sm',        // 'none' | 'sm' | 'std'
      bgColor: '#ffffff'
    }
  };

  /* ----- Thumbnail Queue & Card Cache ----- */
  var cardMap = new Map(); // uid -> { mode, el, wrap, canvas, seqEl, fileTag, rotBadge, checkBtn, movePrevBtn, moveNextBtn, renderedKey, renderTask, visible }
  var renderQueue = [];
  var activeRenders = 0;
  var MAX_CONCURRENT_RENDERS = 2;
  var modalRenderTask = null;
  var thumbObserver = null;
  var bgFallbackTimer = null;
  var bgFallbackKind = '';
  var scrollScanRaf = 0;
  var mobileMq = (typeof window.matchMedia === 'function') ? window.matchMedia('(max-width: 1024px)') : null;

  function isMobileViewport() {
    return mobileMq ? mobileMq.matches : (window.innerWidth <= 1024);
  }

  function setupThumbObserver() {
    if (thumbObserver) {
      try { thumbObserver.disconnect(); } catch (_e) {}
      thumbObserver = null;
    }
    if (typeof IntersectionObserver !== 'function') return;

    var isMobile = isMobileViewport();
    var obsRoot = (!isMobile && dom.gridScroll) ? dom.gridScroll : null;

    thumbObserver = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        var uid = Number(entry.target.dataset.uid);
        var rec = cardMap.get(uid);
        if (!rec) continue;
        rec.visible = entry.isIntersecting;
        if (entry.isIntersecting) {
          enqueueThumbRender(uid, true);
        }
      }
    }, { root: obsRoot, rootMargin: '600px 0px', threshold: 0.01 });

    cardMap.forEach(function (rec) {
      if (rec.wrap) thumbObserver.observe(rec.wrap);
    });
  }

  function handleViewportChange() {
    setupThumbObserver();
    if (!isMobileViewport() && state.mobileSheetOpen) {
      setMobileSheetOpen(false);
    }
  }

  setupThumbObserver();
  if (mobileMq) {
    if (typeof mobileMq.addEventListener === 'function') {
      mobileMq.addEventListener('change', handleViewportChange);
    } else if (typeof mobileMq.addListener === 'function') {
      mobileMq.addListener(handleViewportChange);
    }
  }

  /* ----- Workspace Totals & Lookup Helpers ----- */
  function getPdfTotalBytes() {
    var total = 0;
    for (var i = 0; i < state.pdf.files.length; i++) {
      total += state.pdf.files[i].size;
    }
    return total;
  }

  function getImgTotalBytes() {
    var total = 0;
    for (var i = 0; i < state.img.items.length; i++) {
      total += state.img.items[i].size;
    }
    return total;
  }

  function getTotalWorkspaceBytes() {
    return getPdfTotalBytes() + getImgTotalBytes();
  }

  function getPdfFileById(fileId) {
    for (var i = 0; i < state.pdf.files.length; i++) {
      if (state.pdf.files[i].id === fileId) return state.pdf.files[i];
    }
    return null;
  }

  function getActiveList() {
    return state.activeMode === 'img2pdf' ? state.img.items : state.pdf.pages;
  }

  function getActiveItemIndex(uid) {
    var list = getActiveList();
    for (var i = 0; i < list.length; i++) {
      if (list[i].uid === uid) return i;
    }
    return -1;
  }

  function getPdfPageIndex(uid) {
    for (var i = 0; i < state.pdf.pages.length; i++) {
      if (state.pdf.pages[i].uid === uid) return i;
    }
    return -1;
  }

  function getImgItemIndex(uid) {
    for (var i = 0; i < state.img.items.length; i++) {
      if (state.img.items[i].uid === uid) return i;
    }
    return -1;
  }

  /* ----- Undo / Redo (Per Active Mode, Schema-Guarded) ----- */
  function cloneModeSnapshot(mode) {
    if (mode === 'pdf2img') {
      return {
        pages: state.pdf.pages.map(function (p) {
          return {
            uid: p.uid,
            fileId: p.fileId,
            fileNum: p.fileNum,
            fileName: p.fileName,
            color: p.color,
            srcPageIndex: p.srcPageIndex,
            rotation: p.rotation
          };
        }),
        selectedUids: Array.from(state.pdf.selectedUids),
        focusedUid: state.pdf.focusedUid
      };
    }
    return {
      items: state.img.items.map(function (it) {
        return {
          uid: it.uid,
          name: it.name,
          size: it.size,
          mime: it.mime,
          width: it.width,
          height: it.height,
          rotation: it.rotation,
          color: it.color,
          sourceBlob: it.sourceBlob
        };
      }),
      focusedUid: state.img.focusedUid
    };
  }

  function pushUndo(mode) {
    var m = mode || state.activeMode;
    var bucket = m === 'img2pdf' ? state.img : state.pdf;
    bucket.undoStack.push(cloneModeSnapshot(m));
    if (bucket.undoStack.length > MAX_HISTORY) {
      bucket.undoStack.shift();
    }
    bucket.redoStack = [];
    updateHistoryButtons();
  }

  function restoreModeSnapshot(mode, snap) {
    if (!snap) return;
    if (mode === 'pdf2img') {
      var validFileIds = new Set(state.pdf.files.map(function (f) { return f.id; }));
      state.pdf.pages = (snap.pages || []).filter(function (p) { return validFileIds.has(p.fileId); });
      var validUids = new Set(state.pdf.pages.map(function (p) { return p.uid; }));
      state.pdf.selectedUids = new Set((snap.selectedUids || []).filter(function (id) { return validUids.has(id); }));
      state.pdf.focusedUid = validUids.has(snap.focusedUid)
        ? snap.focusedUid
        : (state.pdf.pages.length ? state.pdf.pages[0].uid : null);
    } else {
      state.img.items = (snap.items || []).slice(0, MAX_IMAGES);
      var validImgUids = new Set(state.img.items.map(function (it) { return it.uid; }));
      state.img.focusedUid = validImgUids.has(snap.focusedUid)
        ? snap.focusedUid
        : (state.img.items.length ? state.img.items[0].uid : null);
    }
    syncAllViews(true);
  }

  function undo() {
    if (state.isBusy) return;
    var m = state.activeMode;
    var bucket = m === 'img2pdf' ? state.img : state.pdf;
    if (!bucket.undoStack.length) return;
    bucket.redoStack.push(cloneModeSnapshot(m));
    restoreModeSnapshot(m, bucket.undoStack.pop());
  }

  function redo() {
    if (state.isBusy) return;
    var m = state.activeMode;
    var bucket = m === 'img2pdf' ? state.img : state.pdf;
    if (!bucket.redoStack.length) return;
    bucket.undoStack.push(cloneModeSnapshot(m));
    restoreModeSnapshot(m, bucket.redoStack.pop());
  }

  /* ----- File Validation & Loaders ----- */
  function hasPdfHeader(bytes) {
    if (!bytes || bytes.length < 5) return false;
    var limit = Math.min(bytes.length, 1024);
    var ascii = '';
    for (var i = 0; i < limit; i++) {
      ascii += String.fromCharCode(bytes[i]);
    }
    return ascii.indexOf('%PDF-') !== -1;
  }

  function isValidPdfCandidate(file) {
    if (!file) return false;
    var hasExt = /\.pdf$/i.test(file.name || '');
    var mime = String(file.type || '').toLowerCase();
    var validMime = mime === '' || mime === 'application/pdf' || mime === 'application/x-pdf';
    return hasExt && validMime;
  }

  function resolveImageMime(file) {
    if (!file) return '';
    var mime = String(file.type || '').toLowerCase();
    if (mime) return mime;
    var name = String(file.name || '').toLowerCase();
    if (/\.png$/.test(name)) return 'image/png';
    if (/\.jpe?g$/.test(name)) return 'image/jpeg';
    if (/\.webp$/.test(name)) return 'image/webp';
    if (/\.bmp$/.test(name)) return 'image/bmp';
    if (/\.gif$/.test(name)) return 'image/gif';
    if (/\.svg$/.test(name)) return 'image/svg+xml';
    return '';
  }

  function isValidImageCandidate(file) {
    if (!file) return false;
    var extOk = /\.(png|jpe?g|webp|bmp|gif|svg)$/i.test(file.name || '');
    var mime = resolveImageMime(file);
    return extOk && Boolean(ALLOWED_IMAGE_MIMES[mime]);
  }

  function decodeBlobDimensions(blob) {
    return new Promise(function (resolve, reject) {
      var url = trackObjectUrl(blob);
      var img = new Image();
      img.onload = function () {
        var nw = img.naturalWidth || img.width || 0;
        var nh = img.naturalHeight || img.height || 0;
        releaseObjectUrl(url);
        if (!nw || !nh || nw > MAX_IMAGE_DIM || nh > MAX_IMAGE_DIM) {
          reject(new Error('DIMS_LIMIT'));
          return;
        }
        resolve({ width: nw, height: nh });
      };
      img.onerror = function () {
        releaseObjectUrl(url);
        reject(new Error('DECODE_ERR'));
      };
      img.src = url;
    });
  }

  function silentOptimizePngBlob(blob, dims) {
    return new Promise(function (resolve) {
      if (!upngApi || typeof upngApi.encode !== 'function') {
        resolve({ blob: blob, size: blob.size, width: dims.width, height: dims.height });
        return;
      }
      var url = trackObjectUrl(blob);
      var img = new Image();
      img.onload = function () {
        releaseObjectUrl(url);
        var srcW = dims.width || img.naturalWidth || 1;
        var srcH = dims.height || img.naturalHeight || 1;
        var maxSide = Math.max(srcW, srcH);
        var scale = maxSide > SILENT_COMPRESS_MAX_DIM ? (SILENT_COMPRESS_MAX_DIM / maxSide) : 1;
        var targetW = Math.max(1, Math.round(srcW * scale));
        var targetH = Math.max(1, Math.round(srcH * scale));
        if (targetW * targetH > MAX_CANVAS_PIXELS) {
          var pxScale = Math.sqrt(MAX_CANVAS_PIXELS / (targetW * targetH));
          targetW = Math.max(1, Math.floor(targetW * pxScale));
          targetH = Math.max(1, Math.floor(targetH * pxScale));
        }

        var tempCanvas = document.createElement('canvas');
        tempCanvas.width = targetW;
        tempCanvas.height = targetH;
        try {
          var ctx = tempCanvas.getContext('2d', { alpha: true });
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          var imgData = ctx.getImageData(0, 0, targetW, targetH);
          var rgbaCopy = new Uint8Array(imgData.data);
          imgData = null;
          var encodedAb = upngApi.encode([rgbaCopy.buffer], targetW, targetH, 256);
          rgbaCopy = null;
          var outBlob = new Blob([encodedAb], { type: 'image/png' });
          encodedAb = null;
          if (outBlob && outBlob.size > 0 && outBlob.size < blob.size) {
            resolve({ blob: outBlob, size: outBlob.size, width: targetW, height: targetH });
          } else {
            resolve({ blob: blob, size: blob.size, width: dims.width, height: dims.height });
          }
        } catch (_pngErr) {
          resolve({ blob: blob, size: blob.size, width: dims.width, height: dims.height });
        } finally {
          zeroCanvas(tempCanvas);
        }
      };
      img.onerror = function () {
        releaseObjectUrl(url);
        resolve({ blob: blob, size: blob.size, width: dims.width, height: dims.height });
      };
      img.src = url;
    });
  }

  async function silentOptimizeImageFile(file, mime, dims) {
    if (!file || !dims) {
      return { blob: file, size: file ? file.size : 0, width: dims ? dims.width : 0, height: dims ? dims.height : 0 };
    }
    var isPng = mime === 'image/png';
    var isJpgOrWebp = mime === 'image/jpeg' || mime === 'image/webp';
    if (!isPng && !isJpgOrWebp) {
      return { blob: file, size: file.size, width: dims.width, height: dims.height };
    }

    var maxDim = Math.max(dims.width || 0, dims.height || 0);
    if (file.size <= SILENT_COMPRESS_MIN_BYTES && maxDim <= SILENT_COMPRESS_MAX_DIM) {
      return { blob: file, size: file.size, width: dims.width, height: dims.height };
    }

    if (isPng) {
      return silentOptimizePngBlob(file, dims);
    }

    try {
      var a = api();
      var workerUrl = (a && a.BASE ? a.BASE : './') + 'assets/browser-image-compression.js';
      var compressed = await imageCompression(file, {
        maxSizeMB: 1.8,
        maxWidthOrHeight: SILENT_COMPRESS_MAX_DIM,
        initialQuality: 0.86,
        useWebWorker: true,
        libURL: workerUrl,
        fileType: mime
      });
      // Zero-bloat guarantee: only swap in compressed file when strictly smaller
      if (compressed && compressed.size > 0 && compressed.size < file.size) {
        var newDims = await decodeBlobDimensions(compressed);
        return {
          blob: compressed,
          size: compressed.size,
          width: newDims.width,
          height: newDims.height
        };
      }
    } catch (_compErr) {}

    return { blob: file, size: file.size, width: dims.width, height: dims.height };
  }

  async function addPdfFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var incoming = Array.prototype.slice.call(fileList);
    var runningTotal = getTotalWorkspaceBytes();
    var addedPagesCount = 0;
    var addedFilesCount = 0;
    var skippedLimit = false;

    setBusy(true);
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
        if (runningTotal + file.size > MAX_TOTAL_BYTES) {
          skippedLimit = true;
          continue;
        }

        var buffer;
        var bytes;
        try {
          buffer = await file.arrayBuffer();
          bytes = new Uint8Array(buffer);
        } catch (_readErr) {
          showToast(tr('pdf_ms_err_corrupt', 'Could not read or parse PDF file: ') + sanitizeFilename(file.name, 'file') + '.pdf', 'err');
          continue;
        }

        if (!hasPdfHeader(bytes)) {
          showToast(tr('pdf_ms_err_header', 'Invalid PDF signature (%PDF- missing).'), 'err');
          bytes = null;
          continue;
        }

        var pdfjsDoc = null;
        try {
          var loadingTask = pdfjsLib.getDocument(getPdfJsDocumentOptions(bytes));
          pdfjsDoc = await loadingTask.promise;
        } catch (parseErr) {
          if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
            try { await pdfjsDoc.destroy(); } catch (_dErr) {}
          }
          var isEnc = Boolean((window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(parseErr)) || (parseErr && (parseErr.name === 'PasswordException' || parseErr.code === 1 || /password|encrypt|encrypted/i.test(String(parseErr.name || '') + ' ' + String(parseErr.message || '')))));
          if (isEnc) {
            if (window.imgsfix && window.imgsfix.notifyEncryptedPdf) window.imgsfix.notifyEncryptedPdf(file.name, showToast);
            else showToast(tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.'), 'err');
          } else {
            showToast(tr('pdf_ms_err_corrupt', 'Could not read or parse PDF file: ') + sanitizeFilename(file.name, 'file') + '.pdf', 'err');
          }
          bytes = null;
          continue;
        }

        // pdfjsDoc owns its internal buffer copy; release local TypedArray reference right away
        bytes = null;

        var numPages = pdfjsDoc.numPages || 0;
        if (numPages <= 0) {
          try { await pdfjsDoc.destroy(); } catch (_dErr2) {}
          continue;
        }

        if (addedFilesCount === 0 && state.pdf.pages.length > 0) {
          pushUndo('pdf2img');
        } else if (addedFilesCount === 0 && state.pdf.pages.length === 0) {
          state.pdf.undoStack = [];
          state.pdf.redoStack = [];
        }

        var fileId = nextPdfFileId++;
        var color = FILE_PALETTE[(fileId - 1) % FILE_PALETTE.length];
        var cleanName = sanitizeFilename(file.name, 'document') + '.pdf';

        state.pdf.files.push({
          id: fileId,
          fileNum: fileId,
          name: cleanName,
          size: file.size,
          pageCount: numPages,
          pdfjsDoc: pdfjsDoc,
          color: color
        });

        for (var p = 0; p < numPages; p++) {
          var pageUid = nextPdfPageUid++;
          state.pdf.pages.push({
            uid: pageUid,
            fileId: fileId,
            fileNum: fileId,
            fileName: cleanName,
            color: color,
            srcPageIndex: p,
            rotation: 0
          });
          if (!state.pdf.focusedUid) state.pdf.focusedUid = pageUid;
          addedPagesCount++;
        }

        runningTotal += file.size;
        addedFilesCount++;
      }

      if (addedFilesCount > 0) {
        syncAllViews(true);
        showToast(addedPagesCount + ' ' + tr('pdf_ms_pages_added', 'pages loaded locally.'), 'ok');
      }
      if (skippedLimit) {
        showToast(tr('pdf_ic_err_size_150', '150 MB total workspace limit reached. Excess files were skipped.'), 'err');
      }
    } finally {
      setBusy(false);
      if (dom.fileInput) dom.fileInput.value = '';
    }
  }

  async function addImageFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var incoming = Array.prototype.slice.call(fileList);
    var runningTotal = getTotalWorkspaceBytes();
    var runningCount = state.img.items.length;
    var addedCount = 0;
    var skippedSizeLimit = false;
    var skippedCountLimit = false;

    setBusy(true);
    try {
      for (var i = 0; i < incoming.length; i++) {
        var file = incoming[i];
        if (!isValidImageCandidate(file)) {
          showToast(tr('pdf_ic_err_img_type', 'Only PNG, JPG, WebP, BMP, GIF, and SVG images are supported.'), 'err');
          continue;
        }
        if (runningCount >= MAX_IMAGES) {
          skippedCountLimit = true;
          continue;
        }
        if (file.size <= 0) {
          showToast(tr('pdf_ic_err_img_corrupt', 'Could not decode image: ') + sanitizeFilename(file.name, 'image'), 'err');
          continue;
        }
        if (runningTotal + file.size > MAX_TOTAL_BYTES) {
          skippedSizeLimit = true;
          continue;
        }

        var mime = resolveImageMime(file);
        var sourceBlob = file;
        if (mime === 'image/svg+xml') {
          try {
            sourceBlob = await sanitizeSvgFileToBlob(file);
          } catch (_svgErr) {
            showToast(tr('pdf_ic_err_svg', 'Rejected invalid or unsafe SVG file: ') + sanitizeFilename(file.name, 'graphic'), 'err');
            continue;
          }
        }

        var dims;
        try {
          dims = await decodeBlobDimensions(sourceBlob);
        } catch (dimErr) {
          if (dimErr && dimErr.message === 'DIMS_LIMIT') {
            showToast(tr('pdf_ic_err_img_dims', 'Image exceeds maximum 12000×12000px limit: ') + sanitizeFilename(file.name, 'image'), 'err');
          } else {
            showToast(tr('pdf_ic_err_img_corrupt', 'Could not decode image: ') + sanitizeFilename(file.name, 'image'), 'err');
          }
          continue;
        }

        var optimized = await silentOptimizeImageFile(sourceBlob, mime, dims);

        if (addedCount === 0 && state.img.items.length > 0) {
          pushUndo('img2pdf');
        } else if (addedCount === 0 && state.img.items.length === 0) {
          state.img.undoStack = [];
          state.img.redoStack = [];
        }

        var uid = nextImgUid++;
        var color = FILE_PALETTE[(uid - 1) % FILE_PALETTE.length];
        var extMatch = String(file.name || '').match(/\.(png|jpe?g|webp|bmp|gif|svg)$/i);
        var ext = extMatch ? ('.' + extMatch[1].toLowerCase()) : '';
        var cleanName = sanitizeFilename(file.name, 'image') + ext;

        state.img.items.push({
          uid: uid,
          name: cleanName,
          size: optimized.size,
          mime: mime,
          width: optimized.width,
          height: optimized.height,
          rotation: 0,
          color: color,
          sourceBlob: optimized.blob
        });
        if (!state.img.focusedUid) state.img.focusedUid = uid;

        runningTotal += optimized.size;
        runningCount++;
        addedCount++;
      }

      if (addedCount > 0) {
        syncAllViews(false);
        showToast(addedCount + ' ' + tr('pdf_ic_imgs_added', 'images loaded locally.'), 'ok');
      }
      if (skippedCountLimit) {
        showToast(tr('pdf_ic_err_max_imgs', 'Maximum 100 images limit reached. Excess files were skipped.'), 'err');
      } else if (skippedSizeLimit) {
        showToast(tr('pdf_ic_err_size_150', '150 MB total workspace limit reached. Excess files were skipped.'), 'err');
      }
    } finally {
      setBusy(false);
      if (dom.fileInput) dom.fileInput.value = '';
    }
  }

  function handleIncomingFiles(fileList) {
    if (!fileList || !fileList.length) return;
    if (state.activeMode === 'img2pdf') {
      addImageFiles(fileList);
    } else {
      addPdfFiles(fileList);
    }
  }

  /* ----- Resource Release & Clear Workspace ----- */
  function releaseCardResources(rec) {
    if (!rec) return;
    if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
      try { rec.renderTask.cancel(); } catch (_e) {}
      rec.renderTask = null;
    }
    if (thumbObserver && rec.wrap) {
      try { thumbObserver.unobserve(rec.wrap); } catch (_e2) {}
    }
    if (rec.canvas) {
      zeroCanvas(rec.canvas);
    }
  }

  function clearRenderedGridCards() {
    cancelBackgroundThumbFallback();
    if (scrollScanRaf) {
      cancelAnimationFrame(scrollScanRaf);
      scrollScanRaf = 0;
    }
    renderQueue = [];
    cardMap.forEach(function (rec) {
      releaseCardResources(rec);
      if (rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
    });
    cardMap.clear();
    while (dom.grid.firstChild) {
      dom.grid.removeChild(dom.grid.firstChild);
    }
  }

  async function destroyPdfFileProxy(fileRec) {
    if (!fileRec) return;
    if (fileRec.pdfjsDoc && typeof fileRec.pdfjsDoc.destroy === 'function') {
      try { await fileRec.pdfjsDoc.destroy(); } catch (_e) {}
      fileRec.pdfjsDoc = null;
    }
  }

  async function removeSinglePdfFile(fileId) {
    if (state.isBusy) return;
    var targetFile = getPdfFileById(fileId);
    if (!targetFile) return;

    pushUndo('pdf2img');
    state.pdf.pages = state.pdf.pages.filter(function (p) { return p.fileId !== fileId; });
    state.pdf.files = state.pdf.files.filter(function (f) { return f.id !== fileId; });

    var validUids = new Set(state.pdf.pages.map(function (p) { return p.uid; }));
    state.pdf.selectedUids.forEach(function (uid) {
      if (!validUids.has(uid)) state.pdf.selectedUids.delete(uid);
    });
    if (!validUids.has(state.pdf.focusedUid)) {
      state.pdf.focusedUid = state.pdf.pages.length ? state.pdf.pages[0].uid : null;
    }

    state.pdf.undoStack = state.pdf.undoStack.filter(function (snap) {
      return snap.pages.every(function (p) { return p.fileId !== fileId; });
    });
    state.pdf.redoStack = [];

    if (state.activeMode === 'pdf2img' && state.modalUid !== null && !validUids.has(state.modalUid)) {
      closePreviewModal();
    }

    await destroyPdfFileProxy(targetFile);
    syncAllViews(true);
  }

  async function clearActiveModeWorkspace() {
    if (state.isBusy) return;
    if (window.imgsfix && window.imgsfix.clearWorkspaceNotice) window.imgsfix.clearWorkspaceNotice();
    closePreviewModal();
    clearRenderedGridCards();

    if (state.activeMode === 'img2pdf') {
      state.img.items = [];
      state.img.focusedUid = null;
      state.img.undoStack = [];
      state.img.redoStack = [];
      nextImgUid = 1;
    } else {
      var oldFiles = state.pdf.files.slice();
      state.pdf.files = [];
      state.pdf.pages = [];
      state.pdf.selectedUids.clear();
      state.pdf.focusedUid = null;
      state.pdf.undoStack = [];
      state.pdf.redoStack = [];
      nextPdfFileId = 1;
      for (var i = 0; i < oldFiles.length; i++) {
        await destroyPdfFileProxy(oldFiles[i]);
      }
    }

    syncAllViews(true);
  }

  /* ----- Thumbnail Rendering Queue (PDF + Image Lazy Renderer) ----- */
  function cancelBackgroundThumbFallback() {
    if (!bgFallbackTimer) return;
    if (bgFallbackKind === 'idle' && typeof window.cancelIdleCallback === 'function') {
      try { window.cancelIdleCallback(bgFallbackTimer); } catch (_e) {}
    } else {
      clearTimeout(bgFallbackTimer);
    }
    bgFallbackTimer = null;
    bgFallbackKind = '';
  }

  function scheduleBackgroundThumbFallback() {
    var activeList = getActiveList();
    if (bgFallbackTimer || !activeList.length || state.isBusy) return;
    var runner = function () {
      bgFallbackTimer = null;
      bgFallbackKind = '';
      var list = getActiveList();
      if (!list.length || activeRenders > 0 || renderQueue.length > 0) return;

      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        var rec = cardMap.get(item.uid);
        if (!rec) continue;
        var desiredKey = state.activeMode + ':' + item.rotation + ':' + state.zoom;
        if (rec.renderedKey !== desiredKey) {
          enqueueThumbRender(item.uid, false);
          break;
        }
      }
    };

    if (typeof window.requestIdleCallback === 'function') {
      bgFallbackKind = 'idle';
      bgFallbackTimer = window.requestIdleCallback(runner, { timeout: 600 });
    } else {
      bgFallbackKind = 'timeout';
      bgFallbackTimer = setTimeout(runner, 60);
    }
  }

  function scanVisibleThumbnails() {
    scrollScanRaf = 0;
    var list = getActiveList();
    if (!list.length) return;
    var isMobile = isMobileViewport();
    var rootRect = (!isMobile && dom.gridScroll)
      ? dom.gridScroll.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight || 800 };
    var minTop = rootRect.top - 600;
    var maxBot = rootRect.bottom + 600;

    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var rec = cardMap.get(item.uid);
      if (!rec || !rec.wrap) continue;
      var rect = rec.wrap.getBoundingClientRect();
      var inView = rect.height > 0 && rect.bottom >= minTop && rect.top <= maxBot;
      rec.visible = inView;
      if (inView) {
        enqueueThumbRender(item.uid, true);
      }
    }
  }

  function requestScrollScan() {
    if (scrollScanRaf) return;
    scrollScanRaf = requestAnimationFrame(scanVisibleThumbnails);
  }

  function enqueueThumbRender(uid, prioritize) {
    var rec = cardMap.get(uid);
    var idx = getActiveItemIndex(uid);
    if (!rec || idx === -1) return;
    var list = getActiveList();
    var item = list[idx];
    var desiredKey = state.activeMode + ':' + item.rotation + ':' + state.zoom;
    if (rec.renderedKey === desiredKey) return;

    var qPos = renderQueue.indexOf(uid);
    if (qPos === -1) {
      if (prioritize) renderQueue.unshift(uid);
      else renderQueue.push(uid);
    } else if (prioritize && qPos > 0) {
      renderQueue.splice(qPos, 1);
      renderQueue.unshift(uid);
    }
    pumpRenderQueue();
  }

  function pumpRenderQueue() {
    while (activeRenders < MAX_CONCURRENT_RENDERS && renderQueue.length > 0) {
      var uid = renderQueue.shift();
      renderCardThumbnail(uid);
    }
    if (activeRenders === 0 && renderQueue.length === 0 && getActiveList().length > 0) {
      scheduleBackgroundThumbFallback();
    }
  }

  function drawRotatedImageToCanvas(canvas, img, rotationDeg, targetMaxDim, bgColor) {
    var rot = ((rotationDeg || 0) % 360 + 360) % 360;
    var nw = img.naturalWidth || img.width || 1;
    var nh = img.naturalHeight || img.height || 1;
    var swap = rot === 90 || rot === 270;
    var outW = swap ? nh : nw;
    var outH = swap ? nw : nh;

    if (targetMaxDim && (outW > targetMaxDim || outH > targetMaxDim)) {
      var scale = Math.min(targetMaxDim / outW, targetMaxDim / outH);
      outW = Math.max(1, Math.round(outW * scale));
      outH = Math.max(1, Math.round(outH * scale));
    }

    canvas.width = outW;
    canvas.height = outH;
    var ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = validateHexColor(bgColor, '#ffffff');
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((rot * Math.PI) / 180);
    var drawW = swap ? outH : outW;
    var drawH = swap ? outW : outH;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  async function renderCardThumbnail(uid) {
    var rec = cardMap.get(uid);
    var idx = getActiveItemIndex(uid);
    if (!rec || idx === -1) return;

    var renderMode = state.activeMode;
    var list = getActiveList();
    var item = list[idx];
    var desiredKey = renderMode + ':' + item.rotation + ':' + state.zoom;
    if (rec.renderedKey === desiredKey) return;

    if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
      try { rec.renderTask.cancel(); } catch (_e) {}
      rec.renderTask = null;
    }

    activeRenders++;
    try {
      var targetWidth = THUMB_TARGET_WIDTHS[state.zoom] || 280;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (renderMode === 'pdf2img') {
        var fileRec = getPdfFileById(item.fileId);
        if (!fileRec || !fileRec.pdfjsDoc) return;

        var pdfPage = await fileRec.pdfjsDoc.getPage(item.srcPageIndex + 1);
        var currentRec = cardMap.get(uid);
        if (!currentRec || state.activeMode !== 'pdf2img') return;

        var totalRotation = ((pdfPage.rotate || 0) + item.rotation) % 360;
        var baseVp = pdfPage.getViewport({ scale: 1, rotation: totalRotation });
        var scale = (targetWidth * dpr) / Math.max(1, baseVp.width);
        var viewport = pdfPage.getViewport({ scale: scale, rotation: totalRotation });

        var canvas = currentRec.canvas;
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        canvas.dir = 'ltr';
        var ctx = canvas.getContext('2d', { alpha: false });
        ctx.direction = 'ltr';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        var task = pdfPage.render({ canvasContext: ctx, viewport: viewport });
        currentRec.renderTask = task;
        await task.promise;
        currentRec.renderTask = null;
        currentRec.renderedKey = desiredKey;
        currentRec.wrap.classList.add('is-rendered');
      } else {
        // Mode 2: Image thumbnail via short-lived ObjectURL
        await new Promise(function (resolve) {
          var url = trackObjectUrl(item.sourceBlob);
          var img = new Image();
          img.onload = function () {
            releaseObjectUrl(url);
            var currentRec = cardMap.get(uid);
            if (currentRec && state.activeMode === 'img2pdf') {
              drawRotatedImageToCanvas(currentRec.canvas, img, item.rotation, Math.round(targetWidth * dpr), state.img.bgColor);
              currentRec.renderedKey = desiredKey;
              currentRec.wrap.classList.add('is-rendered');
            }
            resolve();
          };
          img.onerror = function () {
            releaseObjectUrl(url);
            resolve();
          };
          img.src = url;
        });
      }
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Thumbnail render warning:', err);
      }
    } finally {
      activeRenders--;
      pumpRenderQueue();
    }
  }

  /* ----- Card Creation & DOM Synchronization ----- */
  function createCardElement(item, mode) {
    var card = document.createElement('div');
    card.className = 'pic-card' + (mode === 'img2pdf' ? ' is-draggable' : '');
    card.setAttribute('role', 'listitem');
    if (mode === 'img2pdf') {
      card.setAttribute('draggable', 'true');
    }
    card.dataset.uid = String(item.uid);

    // Header
    var head = document.createElement('div');
    head.className = 'pic-card-head';

    var seqEl = document.createElement('span');
    seqEl.className = 'pic-card-seq';
    seqEl.textContent = '#1';

    var fileTag = document.createElement('span');
    fileTag.className = 'pic-file-tag';
    fileTag.style.setProperty('--file-fg', item.color.fg);
    fileTag.style.setProperty('--file-bg', item.color.bg);

    var checkBtn = null;
    head.appendChild(seqEl);
    head.appendChild(fileTag);

    if (mode === 'pdf2img') {
      fileTag.title = item.fileName + ' · p.' + (item.srcPageIndex + 1);
      fileTag.textContent = tr('pdf_ms_file_short', 'File') + ' ' + item.fileNum + ' · p.' + (item.srcPageIndex + 1);

      checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'pic-check-btn';
      checkBtn.setAttribute('aria-label', tr('pdf_ms_toggle_select', 'Select page'));
      checkBtn.appendChild(createSvgIcon(ICONS.check, 14));
      checkBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        togglePdfSelection(item.uid, e.shiftKey);
      });
      head.appendChild(checkBtn);
    } else {
      fileTag.title = item.name + ' (' + item.width + '×' + item.height + ')';
      fileTag.textContent = item.width + '×' + item.height + ' · ' + item.name;
    }

    card.appendChild(head);

    // Thumbnail stage
    var wrap = document.createElement('div');
    wrap.className = 'pic-thumb-wrap';
    wrap.dataset.uid = String(item.uid);

    var placeholder = document.createElement('div');
    placeholder.className = 'pic-thumb-placeholder';

    var canvas = document.createElement('canvas');
    canvas.className = 'pic-thumb-canvas';

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'pic-zoom-btn';
    zoomBtn.setAttribute('aria-label', tr('pdf_ms_preview_page', 'Zoom preview'));
    zoomBtn.title = tr('pdf_ms_preview_page', 'Zoom preview');
    zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 16));
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPreviewModal(item.uid);
    });

    var rotBadge = document.createElement('span');
    rotBadge.className = 'pic-rot-badge hide';
    rotBadge.dir = 'ltr';

    wrap.appendChild(placeholder);
    wrap.appendChild(canvas);
    wrap.appendChild(zoomBtn);
    wrap.appendChild(rotBadge);
    card.appendChild(wrap);

    // Quick Actions Footer
    var actions = document.createElement('div');
    actions.className = 'pic-card-actions' + (mode === 'pdf2img' ? ' is-pdf-actions' : '');

    function makeActBtn(iconPaths, label, extraClass, handler) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pic-icon-btn' + (extraClass ? ' ' + extraClass : '');
      b.setAttribute('aria-label', label);
      b.title = label;
      b.appendChild(createSvgIcon(iconPaths, 15));
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        handler();
      });
      return b;
    }

    var movePrevBtn = null;
    var moveNextBtn = null;

    if (mode === 'pdf2img') {
      var pRotL = makeActBtn(ICONS.rotL, tr('pdf_ms_rot_l', 'Rotate -90°'), '', function () {
        rotateActiveItemByUid(item.uid, -90);
      });
      var pRotR = makeActBtn(ICONS.rotR, tr('pdf_ms_rot_r', 'Rotate +90°'), '', function () {
        rotateActiveItemByUid(item.uid, 90);
      });
      var pDel = makeActBtn(ICONS.del, tr('pdf_ms_del_page', 'Delete Page'), 'is-del', function () {
        deleteActiveItemByUid(item.uid);
      });
      actions.appendChild(pRotL);
      actions.appendChild(pRotR);
      actions.appendChild(pDel);
    } else {
      movePrevBtn = makeActBtn(ICONS.prev, tr('pdf_ms_move_prev', 'Move Previous'), 'pic-flip-rtl', function () {
        var idx = getImgItemIndex(item.uid);
        if (idx > 0) moveImage(idx, idx - 1);
      });
      var iRotL = makeActBtn(ICONS.rotL, tr('pdf_ms_rot_l', 'Rotate -90°'), '', function () {
        rotateActiveItemByUid(item.uid, -90);
      });
      var iRotR = makeActBtn(ICONS.rotR, tr('pdf_ms_rot_r', 'Rotate +90°'), '', function () {
        rotateActiveItemByUid(item.uid, 90);
      });
      var iDup = makeActBtn(ICONS.dup, tr('pdf_ic_dup_img', 'Duplicate Image'), '', function () {
        duplicateImageByUid(item.uid);
      });
      var iDel = makeActBtn(ICONS.del, tr('pdf_ic_del_img', 'Delete Image'), 'is-del', function () {
        deleteActiveItemByUid(item.uid);
      });
      moveNextBtn = makeActBtn(ICONS.next, tr('pdf_ms_move_next', 'Move Next'), 'pic-flip-rtl', function () {
        var idx = getImgItemIndex(item.uid);
        if (idx !== -1 && idx < state.img.items.length - 1) moveImage(idx, idx + 1);
      });
      actions.appendChild(movePrevBtn);
      actions.appendChild(iRotL);
      actions.appendChild(iRotR);
      actions.appendChild(iDup);
      actions.appendChild(iDel);
      actions.appendChild(moveNextBtn);
    }
    card.appendChild(actions);

    card.addEventListener('click', function (e) {
      if (state.activeMode === 'pdf2img') {
        togglePdfSelection(item.uid, e.shiftKey);
      } else {
        state.img.focusedUid = item.uid;
        updateCardStates();
      }
    });

    if (mode === 'img2pdf') {
      card.addEventListener('dragstart', function (e) {
        dragSourceUid = item.uid;
        isInternalCardDrag = true;
        card.classList.add('is-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(item.uid));
        }
      });

      card.addEventListener('dragend', function () {
        dragSourceUid = null;
        isInternalCardDrag = false;
        card.classList.remove('is-dragging');
        clearDropMarkers();
      });

      card.addEventListener('dragover', function (e) {
        if (!isInternalCardDrag || dragSourceUid === null || dragSourceUid === item.uid) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        clearDropMarkers();
        var rect = card.getBoundingClientRect();
        var before = isAr()
          ? (e.clientX > rect.left + rect.width / 2)
          : (e.clientX < rect.left + rect.width / 2);
        card.classList.add(before ? 'is-drop-before' : 'is-drop-after');
      });

      card.addEventListener('dragleave', function () {
        card.classList.remove('is-drop-before', 'is-drop-after');
      });

      card.addEventListener('drop', function (e) {
        if (!isInternalCardDrag || dragSourceUid === null || dragSourceUid === item.uid) return;
        e.preventDefault();
        e.stopPropagation();
        var fromIdx = getImgItemIndex(dragSourceUid);
        var toIdx = getImgItemIndex(item.uid);
        if (fromIdx === -1 || toIdx === -1) return;

        var rect = card.getBoundingClientRect();
        var before = isAr()
          ? (e.clientX > rect.left + rect.width / 2)
          : (e.clientX < rect.left + rect.width / 2);
        var insertIdx = before ? toIdx : toIdx + 1;
        if (fromIdx < insertIdx) insertIdx--;
        clearDropMarkers();
        if (fromIdx !== insertIdx) {
          moveImage(fromIdx, insertIdx);
        }
      });
    }

    var rec = {
      mode: mode,
      el: card,
      wrap: wrap,
      canvas: canvas,
      seqEl: seqEl,
      fileTag: fileTag,
      rotBadge: rotBadge,
      checkBtn: checkBtn,
      movePrevBtn: movePrevBtn,
      moveNextBtn: moveNextBtn,
      renderedKey: '',
      renderTask: null,
      visible: !thumbObserver
    };
    cardMap.set(item.uid, rec);

    if (thumbObserver) {
      thumbObserver.observe(wrap);
    } else {
      enqueueThumbRender(item.uid, true);
    }

    return rec;
  }

  function clearDropMarkers() {
    cardMap.forEach(function (rec) {
      rec.el.classList.remove('is-drop-before', 'is-drop-after');
    });
  }

  function syncGridDom() {
    var mode = state.activeMode;
    var list = getActiveList();
    var activeUids = new Set(list.map(function (p) { return p.uid; }));

    // Purge any cards belonging to another mode or deleted items
    cardMap.forEach(function (rec, uid) {
      if (rec.mode !== mode || !activeUids.has(uid)) {
        releaseCardResources(rec);
        if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
        cardMap.delete(uid);
      }
    });

    if (list.length === 0) {
      dom.dropzone.classList.remove('hide');
      dom.gridScroll.classList.add('hide');
      return;
    }
    dom.dropzone.classList.add('hide');
    dom.gridScroll.classList.remove('hide');

    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var rec = cardMap.get(item.uid);
      if (!rec) {
        rec = createCardElement(item, mode);
      }
      var desiredChild = dom.grid.children[i];
      if (desiredChild !== rec.el) {
        dom.grid.insertBefore(rec.el, desiredChild || null);
      }
      rec.seqEl.textContent = '#' + (i + 1);

      if (mode === 'pdf2img') {
        rec.fileTag.textContent = tr('pdf_ms_file_short', 'File') + ' ' + item.fileNum + ' · p.' + (item.srcPageIndex + 1);
      } else {
        rec.fileTag.textContent = item.width + '×' + item.height + ' · ' + item.name;
        if (rec.movePrevBtn) rec.movePrevBtn.disabled = i === 0 || state.isBusy;
        if (rec.moveNextBtn) rec.moveNextBtn.disabled = i === list.length - 1 || state.isBusy;
      }

      if (item.rotation !== 0) {
        rec.rotBadge.textContent = item.rotation + '°';
        rec.rotBadge.classList.remove('hide');
      } else {
        rec.rotBadge.classList.add('hide');
      }

      var desiredKey = mode + ':' + item.rotation + ':' + state.zoom;
      if (rec.renderedKey !== desiredKey) {
        rec.wrap.classList.remove('is-rendered');
        if (rec.visible) {
          enqueueThumbRender(item.uid, true);
        }
      }
    }

    scheduleBackgroundThumbFallback();
    updateCardStates();
  }

  function updateCardStates() {
    var focused = state.activeMode === 'img2pdf' ? state.img.focusedUid : state.pdf.focusedUid;
    cardMap.forEach(function (rec, uid) {
      rec.el.classList.toggle('is-focused', uid === focused);
      if (state.activeMode === 'pdf2img') {
        rec.el.classList.toggle('is-selected', state.pdf.selectedUids.has(uid));
      } else {
        rec.el.classList.remove('is-selected');
      }
    });
  }

  /* ----- Item Actions (Backed by Undo Stack) ----- */
  function rotateActiveItemByUid(uid, delta) {
    if (state.isBusy) return;
    if (state.activeMode === 'pdf2img') {
      var pIdx = getPdfPageIndex(uid);
      if (pIdx === -1) return;
      pushUndo('pdf2img');
      var page = state.pdf.pages[pIdx];
      page.rotation = ((page.rotation + delta) % 360 + 360) % 360;
      state.pdf.focusedUid = uid;
      syncAllViews(false);
    } else {
      var iIdx = getImgItemIndex(uid);
      if (iIdx === -1) return;
      pushUndo('img2pdf');
      var img = state.img.items[iIdx];
      img.rotation = ((img.rotation + delta) % 360 + 360) % 360;
      state.img.focusedUid = uid;
      syncAllViews(false);
    }
    if (state.modalUid === uid) renderModalItem();
  }

  function deleteActiveItemByUid(uid) {
    if (state.isBusy) return;
    if (state.activeMode === 'pdf2img') {
      var pIdx = getPdfPageIndex(uid);
      if (pIdx === -1) return;
      pushUndo('pdf2img');
      state.pdf.pages.splice(pIdx, 1);
      state.pdf.selectedUids.delete(uid);
      if (state.pdf.focusedUid === uid) {
        var nextP = Math.min(pIdx, state.pdf.pages.length - 1);
        state.pdf.focusedUid = nextP >= 0 ? state.pdf.pages[nextP].uid : null;
      }
      if (state.modalUid === uid) {
        if (state.pdf.pages.length > 0) {
          state.modalUid = state.pdf.pages[Math.min(pIdx, state.pdf.pages.length - 1)].uid;
          renderModalItem();
        } else {
          closePreviewModal();
        }
      }
      syncAllViews(true);
    } else {
      var iIdx = getImgItemIndex(uid);
      if (iIdx === -1) return;
      pushUndo('img2pdf');
      state.img.items.splice(iIdx, 1);
      if (state.img.focusedUid === uid) {
        var nextI = Math.min(iIdx, state.img.items.length - 1);
        state.img.focusedUid = nextI >= 0 ? state.img.items[nextI].uid : null;
      }
      if (state.modalUid === uid) {
        if (state.img.items.length > 0) {
          state.modalUid = state.img.items[Math.min(iIdx, state.img.items.length - 1)].uid;
          renderModalItem();
        } else {
          closePreviewModal();
        }
      }
      syncAllViews(false);
    }
  }

  function moveImage(fromIdx, toIdx) {
    if (state.isBusy || fromIdx < 0 || toIdx < 0 || fromIdx >= state.img.items.length || toIdx >= state.img.items.length || fromIdx === toIdx) return;
    pushUndo('img2pdf');
    var moved = state.img.items.splice(fromIdx, 1)[0];
    state.img.items.splice(toIdx, 0, moved);
    state.img.focusedUid = moved.uid;
    syncAllViews(false);
  }

  function duplicateImageByUid(uid) {
    if (state.isBusy) return;
    if (state.img.items.length >= MAX_IMAGES) {
      showToast(tr('pdf_ic_err_max_imgs', 'Maximum 100 images limit reached.'), 'err');
      return;
    }
    var idx = getImgItemIndex(uid);
    if (idx === -1) return;
    var src = state.img.items[idx];
    if (getTotalWorkspaceBytes() + src.size > MAX_TOTAL_BYTES) {
      showToast(tr('pdf_ic_err_size_150', '150 MB total workspace limit reached.'), 'err');
      return;
    }
    pushUndo('img2pdf');
    var copy = {
      uid: nextImgUid++,
      name: src.name,
      size: src.size,
      mime: src.mime,
      width: src.width,
      height: src.height,
      rotation: src.rotation,
      color: src.color,
      sourceBlob: src.sourceBlob
    };
    state.img.items.splice(idx + 1, 0, copy);
    state.img.focusedUid = copy.uid;
    syncAllViews(false);
  }

  function rotateAllImages(delta) {
    if (!state.img.items.length || state.isBusy) return;
    pushUndo('img2pdf');
    for (var i = 0; i < state.img.items.length; i++) {
      state.img.items[i].rotation = ((state.img.items[i].rotation + delta) % 360 + 360) % 360;
    }
    syncAllViews(false);
    if (state.activeMode === 'img2pdf' && state.modalUid !== null) renderModalItem();
  }

  function reverseImageOrder() {
    if (state.img.items.length < 2 || state.isBusy) return;
    pushUndo('img2pdf');
    state.img.items.reverse();
    syncAllViews(false);
  }

  function sortImagesByName() {
    if (state.img.items.length < 2 || state.isBusy) return;
    pushUndo('img2pdf');
    state.img.items.sort(function (a, b) {
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    syncAllViews(false);
  }

  /* ----- PDF Page Selection & Bidirectional Range Input ----- */
  function togglePdfSelection(uid, withShift) {
    if (withShift && state.pdf.focusedUid !== null && state.pdf.focusedUid !== uid) {
      var a = getPdfPageIndex(state.pdf.focusedUid);
      var b = getPdfPageIndex(uid);
      if (a !== -1 && b !== -1) {
        var start = Math.min(a, b);
        var end = Math.max(a, b);
        for (var i = start; i <= end; i++) {
          state.pdf.selectedUids.add(state.pdf.pages[i].uid);
        }
        state.pdf.focusedUid = uid;
        syncSelectionToRangeInput();
        updateCardStates();
        updateDynamicCounters();
        return;
      }
    }

    if (state.pdf.selectedUids.has(uid)) {
      state.pdf.selectedUids.delete(uid);
    } else {
      state.pdf.selectedUids.add(uid);
    }
    state.pdf.focusedUid = uid;
    syncSelectionToRangeInput();
    updateCardStates();
    updateDynamicCounters();
  }

  function selectAllPdfPages() {
    state.pdf.selectedUids = new Set(state.pdf.pages.map(function (p) { return p.uid; }));
    syncSelectionToRangeInput();
    updateCardStates();
    updateDynamicCounters();
  }

  function deselectAllPdfPages() {
    state.pdf.selectedUids.clear();
    syncSelectionToRangeInput();
    updateCardStates();
    updateDynamicCounters();
  }

  function selectPdfParity(isOdd) {
    if (!state.pdf.pages.length) return;
    state.pdf.selectedUids.clear();
    for (var i = 0; i < state.pdf.pages.length; i++) {
      if (((i + 1) % 2 === 1) === isOdd) {
        state.pdf.selectedUids.add(state.pdf.pages[i].uid);
      }
    }
    syncSelectionToRangeInput();
    updateCardStates();
    updateDynamicCounters();
  }

  function setRangeHint(msg, isErr) {
    if (!dom.rangeHint) return;
    dom.rangeHint.textContent = msg;
    dom.rangeHint.classList.toggle('is-err', Boolean(isErr));
  }

  function syncSelectionToRangeInput() {
    if (!dom.rangeInput || rangeInputEditing) return;
    if (!state.pdf.pages.length || !state.pdf.selectedUids.size) {
      dom.rangeInput.value = '';
      setRangeHint(tr('pdf_ic_range_hint', 'Two-way synced. Leave empty to export all pages.'), false);
      return;
    }
    var indices = [];
    for (var i = 0; i < state.pdf.pages.length; i++) {
      if (state.pdf.selectedUids.has(state.pdf.pages[i].uid)) {
        indices.push(i + 1);
      }
    }
    var ranges = [];
    var start = indices[0];
    var prev = indices[0];
    for (var k = 1; k < indices.length; k++) {
      if (indices[k] === prev + 1) {
        prev = indices[k];
      } else {
        ranges.push(start === prev ? String(start) : start + '-' + prev);
        start = indices[k];
        prev = indices[k];
      }
    }
    ranges.push(start === prev ? String(start) : start + '-' + prev);
    dom.rangeInput.value = ranges.join(', ');
    setRangeHint(tr('pdf_ic_range_hint', 'Two-way synced. Leave empty to export all pages.'), false);
  }

  function applyRangeInputToSelection(rawValue) {
    var txt = String(rawValue || '').trim();
    if (!txt) {
      state.pdf.selectedUids.clear();
      setRangeHint(tr('pdf_ic_range_hint', 'Two-way synced. Leave empty to export all pages.'), false);
      updateCardStates();
      updateDynamicCounters();
      return;
    }

    var maxPage = state.pdf.pages.length;
    var parts = txt.split(',');
    var chosenNums = new Set();
    var hasWarning = false;

    for (var i = 0; i < parts.length; i++) {
      var token = parts[i].trim();
      if (!token) continue;
      if (/^\d+$/.test(token)) {
        var n = parseInt(token, 10);
        if (n >= 1 && n <= maxPage) chosenNums.add(n);
        else hasWarning = true;
      } else if (/^\d+\s*-\s*\d+$/.test(token)) {
        var bounds = token.split('-');
        var a = parseInt(bounds[0].trim(), 10);
        var b = parseInt(bounds[1].trim(), 10);
        if (a < 1 || b < 1 || a > maxPage || b > maxPage) hasWarning = true;
        var lo = Math.max(1, Math.min(a, b));
        var hi = Math.min(maxPage, Math.max(a, b));
        for (var p = lo; p <= hi; p++) chosenNums.add(p);
      } else {
        hasWarning = true;
      }
    }

    state.pdf.selectedUids.clear();
    chosenNums.forEach(function (oneBased) {
      var pageItem = state.pdf.pages[oneBased - 1];
      if (pageItem) state.pdf.selectedUids.add(pageItem.uid);
    });

    if (hasWarning) {
      setRangeHint(tr('pdf_ms_range_warn', 'Valid page numbers are 1 to ') + maxPage + '.', true);
    } else {
      setRangeHint(tr('pdf_ic_range_hint', 'Two-way synced. Leave empty to export all pages.'), false);
    }

    updateCardStates();
    updateDynamicCounters();
  }

  /* ----- UI Dynamic Text & Controls Sync ----- */
  function renderPdfFileList() {
    while (dom.pdfFileList.firstChild) {
      dom.pdfFileList.removeChild(dom.pdfFileList.firstChild);
    }
    if (!state.pdf.files.length) {
      var emptyP = document.createElement('p');
      emptyP.className = 'pic-file-empty';
      emptyP.textContent = tr('pdf_ms_no_files', 'No PDF files loaded yet.');
      dom.pdfFileList.appendChild(emptyP);
      return;
    }

    state.pdf.files.forEach(function (f) {
      var row = document.createElement('div');
      row.className = 'pic-file-row';

      var swatch = document.createElement('span');
      swatch.className = 'pic-file-swatch';
      swatch.style.background = f.color.dot;

      var nameEl = document.createElement('span');
      nameEl.className = 'pic-file-name';
      nameEl.title = f.name;
      nameEl.textContent = f.fileNum + '. ' + f.name;

      var metaEl = document.createElement('span');
      metaEl.className = 'pic-file-meta';
      metaEl.textContent = f.pageCount + 'p · ' + formatBytes(f.size);

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pic-file-del';
      delBtn.disabled = state.isBusy;
      delBtn.setAttribute('aria-label', tr('pdf_ms_remove_file', 'Remove file'));
      delBtn.title = tr('pdf_ms_remove_file', 'Remove file');
      delBtn.textContent = '×';
      delBtn.addEventListener('click', function () {
        removeSinglePdfFile(f.id);
      });

      row.appendChild(swatch);
      row.appendChild(nameEl);
      row.appendChild(metaEl);
      row.appendChild(delBtn);
      dom.pdfFileList.appendChild(row);
    });
  }

  function updateHistoryButtons() {
    var bucket = state.activeMode === 'img2pdf' ? state.img : state.pdf;
    var canUndo = bucket.undoStack.length > 0 && !state.isBusy;
    var canRedo = bucket.redoStack.length > 0 && !state.isBusy;
    dom.btnUndo.disabled = !canUndo;
    dom.btnRedo.disabled = !canRedo;
    dom.mobUndo.disabled = !canUndo;
    if (dom.topMobUndo) dom.topMobUndo.disabled = !canUndo;
    if (dom.inlineUndo) dom.inlineUndo.disabled = dom.btnUndo.disabled;
  }

  function syncSettingsUi() {
    // Mode 1 output format / scale / quality
    dom.formatBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.picFormat === state.pdf.format);
      btn.disabled = state.isBusy;
    });
    dom.scaleBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', Number(btn.dataset.picScale) === state.pdf.scale);
      btn.disabled = state.isBusy;
    });
    var isLosslessPng = state.pdf.format === 'png';
    dom.qualityRange.value = String(state.pdf.quality);
    dom.qualityRange.disabled = isLosslessPng || state.isBusy;
    dom.qualityVal.textContent = isLosslessPng ? tr('pdf_ic_lossless', 'Lossless') : (state.pdf.quality + '%');
    dom.qualityHint.textContent = isLosslessPng
      ? tr('pdf_ic_quality_png_hint', 'Lossless compression is used automatically for PNG.')
      : tr('pdf_ic_quality_lossy_hint', 'Adjustable compression quality (10%–100%).');

    // Mode 2 page layout settings
    dom.pageSizeBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.picPagesize === state.img.pageSize);
      btn.disabled = state.isBusy;
    });
    var isFitSize = state.img.pageSize === 'fit';
    dom.orientBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.picOrient === state.img.orientation);
      btn.disabled = state.isBusy || (isFitSize && btn.dataset.picOrient !== 'auto');
    });
    if (dom.orientFitHint) {
      dom.orientFitHint.classList.toggle('hide', !isFitSize);
    }
    dom.marginBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.picMargin === state.img.margin);
      btn.disabled = state.isBusy;
    });
    dom.bgColorPicker.value = state.img.bgColor;
    dom.bgColorPicker.disabled = state.isBusy;
    dom.bgColorHex.textContent = state.img.bgColor.toUpperCase();
    dom.btnBgWhite.disabled = state.isBusy;

    // File input accept attribute & mode-specific labels
    var isImgMode = state.activeMode === 'img2pdf';
    dom.fileInput.setAttribute('accept', isImgMode ? IMG_ACCEPT : PDF_ACCEPT);
    dom.addFilesLabel.textContent = isImgMode
      ? tr('pdf_ic_add_images', 'Add Images')
      : tr('pdf_ms_add_files', 'Add PDF Files');
    dom.topMobAddLabel.textContent = isImgMode
      ? tr('pdf_ic_mob_add_img', '+ Images')
      : tr('pdf_ms_mob_add', '+ Add PDF');
    dom.mobAddLabel.textContent = dom.topMobAddLabel.textContent;
    if (dom.inlineAdd) dom.inlineAdd.textContent = dom.topMobAddLabel.textContent;
    if (dom.inlineDesel) dom.inlineDesel.classList.toggle('hide', isImgMode);
    dom.dropDesc.textContent = isImgMode
      ? tr('pdf_ic_drop_img_desc', 'Drag & drop up to 100 images (PNG, JPG, WebP, BMP, GIF, SVG) here, or click to browse. Arrange, rotate, and compile into a print-ready PDF locally.')
      : tr('pdf_ic_drop_pdf_desc', 'Drag & drop one or multiple PDF files here, or click to browse. Convert pages to sharp PNG, JPG, or WebP images locally.');
    dom.dropBtnLabel.textContent = isImgMode
      ? tr('pdf_ic_select_images', 'Select Images')
      : tr('pdf_ms_select_files', 'Select PDF Files');
  }

  function updateDynamicCounters() {
    var fCount = state.pdf.files.length;
    var pCount = state.pdf.pages.length;
    var selCount = state.pdf.selectedUids.size;
    var pdfDisabled = pCount === 0 || state.isBusy;
    var totalWorkspaceBytes = getTotalWorkspaceBytes();

    var iCount = state.img.items.length;
    var imgDisabled = iCount === 0 || state.isBusy;

    // Top bar stats follow active mode
    if (state.activeMode === 'img2pdf') {
      var imgWord = isAr() ? 'صورة' : (iCount === 1 ? 'image' : 'images');
      dom.metaStats.textContent = iCount + ' ' + imgWord + ' · ' + formatBytes(getImgTotalBytes());
      dom.btnClearAll.disabled = iCount === 0 || state.isBusy;
    } else {
      var filesWord = isAr() ? 'ملفات' : (fCount === 1 ? 'file' : 'files');
      var pagesWord = isAr() ? 'صفحة' : (pCount === 1 ? 'page' : 'pages');
      dom.metaStats.textContent = fCount + ' ' + filesWord + ' · ' + pCount + ' ' + pagesWord + ' · ' + formatBytes(getPdfTotalBytes());
      dom.btnClearAll.disabled = (!fCount && !pCount) || state.isBusy;
    }

    // Mode 1 counters
    dom.pdfCountMeta.textContent = formatBytes(totalWorkspaceBytes) + ' / 150 MB';
    dom.pdfSelCount.textContent = selCount + ' / ' + pCount + ' ' + tr('pdf_ms_selected_word', 'selected');
    dom.btnSelAll.disabled = pdfDisabled;
    dom.btnDeselAll.disabled = selCount === 0 || state.isBusy;
    if (dom.inlineDesel) dom.inlineDesel.disabled = dom.btnDeselAll.disabled;
    dom.btnSelOdd.disabled = pdfDisabled;
    dom.btnSelEven.disabled = pdfDisabled;
    dom.rangeInput.disabled = pdfDisabled;

    var exportPageTotal = selCount > 0 ? selCount : pCount;
    dom.btnPdfExport.disabled = pdfDisabled;
    var fmtUpper = state.pdf.format.toUpperCase();
    dom.pdfCtaLabel.textContent = tr('pdf_ic_convert_cta', 'Convert & Download') + ' (' + exportPageTotal + ' · ' + fmtUpper + ')';

    // Mode 2 counters
    dom.imgCountMeta.textContent = iCount + ' / ' + MAX_IMAGES + ' · ' + formatBytes(totalWorkspaceBytes) + ' / 150 MB';
    dom.btnImgRotAllL.disabled = imgDisabled;
    dom.btnImgRotAllR.disabled = imgDisabled;
    dom.btnImgReverse.disabled = iCount < 2 || state.isBusy;
    dom.btnImgSortName.disabled = iCount < 2 || state.isBusy;
    dom.btnImgExport.disabled = imgDisabled;
    dom.imgCtaLabel.textContent = tr('pdf_ic_create_pdf_cta', 'Create & Download PDF') + ' (' + iCount + ')';

    // Mobile quick action download buttons
    var mobDlDisabled = state.activeMode === 'img2pdf' ? imgDisabled : pdfDisabled;
    dom.mobDownload.disabled = mobDlDisabled;
    if (dom.topMobDownload) dom.topMobDownload.disabled = mobDlDisabled;

    // Mode switching disabled while export runs
    dom.tabBtns.forEach(function (btn) {
      btn.disabled = state.isExporting;
    });

    if (dom.sheetTitle) {
      dom.sheetTitle.textContent = state.activeMode === 'img2pdf'
        ? tr('pdf_ic_tab_img2pdf', 'Images → PDF')
        : tr('pdf_ic_tab_pdf2img', 'PDF → Images');
    }
    if (dom.btnSheetClose) {
      var closeLbl = tr('pdf_ms_sheet_close', 'Close controls panel');
      dom.btnSheetClose.setAttribute('aria-label', closeLbl);
      dom.btnSheetClose.title = closeLbl;
    }

    syncSettingsUi();
    updateHistoryButtons();
  }

  function syncAllViews(syncRangeText) {
    syncGridDom();
    renderPdfFileList();
    if (syncRangeText) syncSelectionToRangeInput();
    updateDynamicCounters();
  }

  function setBusy(busy) {
    state.isBusy = Boolean(busy);
    dom.btnAddFiles.disabled = state.isBusy;
    dom.mobAdd.disabled = state.isBusy;
    if (dom.topMobAdd) dom.topMobAdd.disabled = state.isBusy;
    if (dom.inlineAdd) dom.inlineAdd.disabled = state.isBusy;
    renderPdfFileList();
    updateDynamicCounters();
    if (!state.isBusy && getActiveList().length > 0) {
      requestScrollScan();
      scheduleBackgroundThumbFallback();
    }
  }

  function setExportProgress(mode, visible, done, total, labelText) {
    var box = mode === 'img2pdf' ? dom.imgProgressBox : dom.pdfProgressBox;
    var textEl = mode === 'img2pdf' ? dom.imgProgressText : dom.pdfProgressText;
    var fillEl = mode === 'img2pdf' ? dom.imgProgressFill : dom.pdfProgressFill;
    if (!box) return;
    box.classList.toggle('hide', !visible);
    if (visible) {
      textEl.textContent = labelText || '';
      var pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      fillEl.style.width = pct + '%';
    } else {
      fillEl.style.width = '0%';
    }
  }

  /* ----- Full-Resolution Preview Modal (Unified 94vh) ----- */
  function layoutModalStage() {
    if (!dom.modalStage || !dom.modalBody || !dom.modal || !dom.modal.classList.contains('is-open')) return;
    var ar = Math.max(0.2, state.modalAspectRatio || 0.707);
    var availW = Math.max(160, dom.modalBody.clientWidth - 24);
    var availH = Math.max(160, dom.modalBody.clientHeight - 24);
    var fitW = Math.min(availW, availH * ar);
    var zoomFactor = state.modalZoomMode === 'fit' ? 1 : state.modalZoom;
    var targetW = Math.max(120, Math.round(fitW * zoomFactor));
    var targetH = Math.max(120, Math.round(targetW / ar));
    dom.modalStage.classList.toggle('is-detail-zoom', state.modalZoomMode !== 'fit');
    dom.modalStage.style.width = targetW + 'px';
    dom.modalStage.style.height = targetH + 'px';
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
    if (getActiveItemIndex(uid) === -1) return;
    state.modalUid = uid;
    state.modalZoomMode = 'fit';
    state.modalZoom = 1;
    dom.modal.classList.add('is-open');
    updateModalZoomControls();
    renderModalItem();
  }

  function closePreviewModal() {
    if (modalRenderTask && typeof modalRenderTask.cancel === 'function') {
      try { modalRenderTask.cancel(); } catch (_e) {}
      modalRenderTask = null;
    }
    state.modalUid = null;
    state.modalZoomMode = 'fit';
    state.modalZoom = 1;
    if (dom.modalStage) {
      dom.modalStage.classList.remove('is-detail-zoom');
      dom.modalStage.style.width = '';
      dom.modalStage.style.height = '';
    }
    dom.modal.classList.remove('is-open');
    zeroCanvas(dom.modalCanvas);
  }

  async function renderModalItem() {
    if (state.modalUid === null) return;
    var list = getActiveList();
    var idx = getActiveItemIndex(state.modalUid);
    if (idx === -1) {
      closePreviewModal();
      return;
    }

    var mode = state.activeMode;
    var item = list[idx];
    dom.modalCounter.textContent = (idx + 1) + ' / ' + list.length;
    dom.btnModalPrev.disabled = idx === 0;
    dom.btnModalNext.disabled = idx === list.length - 1;
    dom.btnModalDownloadImg.classList.toggle('hide', mode !== 'pdf2img');
    dom.btnModalDownloadImg.disabled = state.isBusy;

    if (modalRenderTask && typeof modalRenderTask.cancel === 'function') {
      try { modalRenderTask.cancel(); } catch (_e) {}
      modalRenderTask = null;
    }

    if (mode === 'pdf2img') {
      var fileRec = getPdfFileById(item.fileId);
      if (!fileRec || !fileRec.pdfjsDoc) return;
      dom.modalTitle.textContent = '#' + (idx + 1) + ' · ' + item.fileName + ' (p.' + (item.srcPageIndex + 1) + ')' + (item.rotation ? ' · ' + item.rotation + '°' : '');

      try {
        var pdfPage = await fileRec.pdfjsDoc.getPage(item.srcPageIndex + 1);
        if (state.modalUid !== item.uid || state.activeMode !== 'pdf2img') return;
        var totalRot = ((pdfPage.rotate || 0) + item.rotation) % 360;
        var baseVp = pdfPage.getViewport({ scale: 1, rotation: totalRot });
        var modalAr = Math.max(0.2, baseVp.width / Math.max(1, baseVp.height));
        state.modalAspectRatio = modalAr;
        if (dom.modalStage) {
          dom.modalStage.style.setProperty('--page-ar', modalAr.toFixed(4));
        }
        layoutModalStage();
        updateModalZoomControls();

        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var scale = 1.9 * dpr;
        var viewport = pdfPage.getViewport({ scale: scale, rotation: totalRot });
        if (viewport.width * viewport.height > 16000000) {
          scale *= Math.sqrt(16000000 / Math.max(1, viewport.width * viewport.height));
          viewport = pdfPage.getViewport({ scale: scale, rotation: totalRot });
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
      } catch (err) {
        if (err && err.name !== 'RenderingCancelledException') {
          console.warn('Preview modal render error:', err);
        }
      }
    } else {
      dom.modalTitle.textContent = '#' + (idx + 1) + ' · ' + item.name + ' (' + item.width + '×' + item.height + ')' + (item.rotation ? ' · ' + item.rotation + '°' : '');
      var url = trackObjectUrl(item.sourceBlob);
      var img = new Image();
      img.onload = function () {
        releaseObjectUrl(url);
        if (state.modalUid === item.uid && state.activeMode === 'img2pdf') {
          drawRotatedImageToCanvas(dom.modalCanvas, img, item.rotation, 1800, state.img.bgColor);
          var imgAr = Math.max(0.2, dom.modalCanvas.width / Math.max(1, dom.modalCanvas.height));
          state.modalAspectRatio = imgAr;
          if (dom.modalStage) {
            dom.modalStage.style.setProperty('--page-ar', imgAr.toFixed(4));
          }
          layoutModalStage();
          updateModalZoomControls();
        }
      };
      img.onerror = function () {
        releaseObjectUrl(url);
      };
      img.src = url;
    }
  }

  /* ----- Client-Side Export Engines (Memory-Safe Sequential Rendering) ----- */
  function downloadBlob(blob, filename) {
    var a = api();
    if (a && typeof a.triggerDownload === 'function') {
      a.triggerDownload(blob, filename);
      return;
    }
    var url = URL.createObjectURL(blob);
    var el = document.createElement('a');
    el.href = url;
    el.download = filename;
    el.rel = 'noopener';
    document.body.appendChild(el);
    el.click();
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function canvasToBlob(canvas, mime, qualityFloat) {
    return new Promise(function (resolve, reject) {
      if (!canvas || typeof canvas.toBlob !== 'function') {
        reject(new Error('CANVAS_BLOB_UNSUPPORTED'));
        return;
      }
      canvas.toBlob(function (blob) {
        if (!blob) {
          reject(new Error('BLOB_NULL'));
          return;
        }
        resolve(blob);
      }, mime, qualityFloat);
    });
  }

  function getExportMimeAndExt(format) {
    if (format === 'jpg') return { mime: 'image/jpeg', ext: 'jpg' };
    if (format === 'webp') return { mime: 'image/webp', ext: 'webp' };
    return { mime: 'image/png', ext: 'png' };
  }

  async function renderPdfPageToImageBlob(pageItem, scaleNum, format, qualityPct) {
    var fileRec = getPdfFileById(pageItem.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) {
      throw new Error('MISSING_PDF_DOC');
    }
    var pdfPage = await fileRec.pdfjsDoc.getPage(pageItem.srcPageIndex + 1);
    var totalRot = ((pdfPage.rotate || 0) + pageItem.rotation) % 360;
    var baseVp = pdfPage.getViewport({ scale: 1, rotation: totalRot });
    var rawScale = DPI_SCALES[scaleNum] || DPI_SCALES[2];

    // Clamp scale safely against browser canvas pixel & dimension ceilings
    var wAtScale = baseVp.width * rawScale;
    var hAtScale = baseVp.height * rawScale;
    if (wAtScale > MAX_IMAGE_DIM || hAtScale > MAX_IMAGE_DIM) {
      rawScale *= Math.min(MAX_IMAGE_DIM / wAtScale, MAX_IMAGE_DIM / hAtScale);
    }
    if ((baseVp.width * rawScale) * (baseVp.height * rawScale) > MAX_CANVAS_PIXELS) {
      rawScale *= Math.sqrt(MAX_CANVAS_PIXELS / ((baseVp.width * rawScale) * (baseVp.height * rawScale)));
    }

    var viewport = pdfPage.getViewport({ scale: Math.max(0.2, rawScale), rotation: totalRot });
    var tempCanvas = document.createElement('canvas');
    tempCanvas.width = Math.max(1, Math.floor(viewport.width));
    tempCanvas.height = Math.max(1, Math.floor(viewport.height));

    try {
      tempCanvas.dir = 'ltr';
      var ctx = tempCanvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);

      var task = pdfPage.render({ canvasContext: ctx, viewport: viewport });
      await task.promise;

      if (format === 'png' && upngApi && typeof upngApi.encode === 'function') {
        var outW = tempCanvas.width;
        var outH = tempCanvas.height;
        var imgData = ctx.getImageData(0, 0, outW, outH);
        var rgbaCopy = new Uint8Array(imgData.data);
        imgData = null;
        var encodedAb = upngApi.encode([rgbaCopy.buffer], outW, outH, 256);
        rgbaCopy = null;
        var pngBlob = new Blob([encodedAb], { type: 'image/png' });
        encodedAb = null;
        return pngBlob;
      }

      var fmt = getExportMimeAndExt(format);
      var q = format === 'png' ? undefined : Math.max(0.1, Math.min(1, qualityPct / 100));
      var blob = await canvasToBlob(tempCanvas, fmt.mime, q);
      return blob;
    } finally {
      zeroCanvas(tempCanvas);
    }
  }

  async function handleModalSinglePageDownload() {
    if (state.activeMode !== 'pdf2img' || state.modalUid === null || state.isBusy) return;
    var idx = getPdfPageIndex(state.modalUid);
    if (idx === -1) return;
    var item = state.pdf.pages[idx];
    setBusy(true);
    try {
      var blob = await renderPdfPageToImageBlob(item, state.pdf.scale, state.pdf.format, state.pdf.quality);
      var fmt = getExportMimeAndExt(state.pdf.format);
      var base = sanitizeFilename(dom.pdfOutName.value, 'pdf-page');
      var outName = base + '_page_' + padZero(idx + 1, state.pdf.pages.length) + '.' + fmt.ext;
      downloadBlob(blob, outName);
      showToast(tr('pdf_ic_img_export_ok', 'Image exported locally!'), 'ok');
    } catch (err) {
      console.error(err);
      showToast(tr('pdf_ic_export_err', 'Conversion failed. Please try a lower DPI scale.'), 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handlePdfToImagesExport() {
    if (!state.pdf.pages.length || state.isBusy) return;
    var targetPages = state.pdf.selectedUids.size > 0
      ? state.pdf.pages.filter(function (p) { return state.pdf.selectedUids.has(p.uid); })
      : state.pdf.pages.slice();
    if (!targetPages.length) return;

    var total = targetPages.length;
    var fmt = getExportMimeAndExt(state.pdf.format);
    var base = sanitizeFilename(dom.pdfOutName.value, 'pdf-images');

    state.isExporting = true;
    state.cancelExportRequested = false;
    setBusy(true);

    try {
      if (total === 1) {
        setExportProgress('pdf2img', true, 0, 1, tr('pdf_ic_converting_prefix', 'Converting page ') + '1 / 1...');
        await yieldUiThread();
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }
        var singleBlob = await renderPdfPageToImageBlob(targetPages[0], state.pdf.scale, state.pdf.format, state.pdf.quality);
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }
        setExportProgress('pdf2img', true, 1, 1, tr('pdf_ic_converting_prefix', 'Converting page ') + '1 / 1');
        downloadBlob(singleBlob, base + '_page_01.' + fmt.ext);
        showToast(tr('pdf_ic_img_export_ok', 'Image exported locally!'), 'ok');
        return;
      }

      var zip = new JSZip();
      for (var i = 0; i < total; i++) {
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }
        setExportProgress(
          'pdf2img',
          true,
          i,
          total,
          tr('pdf_ic_converting_prefix', 'Converting page ') + (i + 1) + ' / ' + total + '...'
        );
        await yieldUiThread();
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }

        var pageBlob = await renderPdfPageToImageBlob(targetPages[i], state.pdf.scale, state.pdf.format, state.pdf.quality);
        var buf = await pageBlob.arrayBuffer();
        zip.file(base + '_page_' + padZero(i + 1, total) + '.' + fmt.ext, buf);
        setExportProgress(
          'pdf2img',
          true,
          i + 1,
          total,
          tr('pdf_ic_converting_prefix', 'Converting page ') + (i + 1) + ' / ' + total
        );
      }

      if (state.cancelExportRequested) {
        showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
        return;
      }
      setExportProgress('pdf2img', true, total, total, tr('pdf_ic_packing_zip', 'Building .ZIP archive...'));
      await yieldUiThread();
      var zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } });
      if (state.cancelExportRequested) {
        showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
        return;
      }
      downloadBlob(zipBlob, base + '_images.zip');
      showToast(tr('pdf_ms_zip_ok', 'ZIP pack exported locally!'), 'ok');
    } catch (err) {
      console.error(err);
      showToast(tr('pdf_ic_export_err', 'Conversion failed. Please try a lower DPI scale.'), 'err');
    } finally {
      state.isExporting = false;
      state.cancelExportRequested = false;
      setExportProgress('pdf2img', false, 0, 0, '');
      setBusy(false);
    }
  }

  async function rasterizeImageForPdf(item, bgColor) {
    return new Promise(function (resolve, reject) {
      var url = trackObjectUrl(item.sourceBlob);
      var img = new Image();
      img.onload = async function () {
        releaseObjectUrl(url);
        var tempCanvas = document.createElement('canvas');
        try {
          drawRotatedImageToCanvas(tempCanvas, img, item.rotation, MAX_IMAGE_DIM, bgColor);
          var outW = tempCanvas.width;
          var outH = tempCanvas.height;
          var useJpg = item.mime === 'image/jpeg' || item.mime === 'image/webp';
          var outMime = useJpg ? 'image/jpeg' : 'image/png';
          var blob = await canvasToBlob(tempCanvas, outMime, useJpg ? 0.92 : undefined);
          var bytes = new Uint8Array(await blob.arrayBuffer());
          resolve({ bytes: bytes, isJpg: useJpg, width: outW, height: outH });
        } catch (err) {
          reject(err);
        } finally {
          zeroCanvas(tempCanvas);
        }
      };
      img.onerror = function () {
        releaseObjectUrl(url);
        reject(new Error('IMG_LOAD_FAILED'));
      };
      img.src = url;
    });
  }

  function computePdfPageGeometry(imgW, imgH, pageSize, orientation, marginMode) {
    var ptPerMm = 72 / 25.4;
    var marginPt = 0;
    if (marginMode === 'sm') marginPt = 10 * ptPerMm;
    else if (marginMode === 'std') marginPt = 20 * ptPerMm;

    var pageW, pageH;
    if (pageSize === 'fit') {
      var baseW = imgW * 0.75; // 96 DPI -> 72 PDF pt
      var baseH = imgH * 0.75;
      pageW = baseW + marginPt * 2;
      pageH = baseH + marginPt * 2;
    } else {
      var stdShort = pageSize === 'letter' ? 612 : 595.28;
      var stdLong = pageSize === 'letter' ? 792 : 841.89;
      var isLandscape = orientation === 'landscape' || (orientation === 'auto' && imgW > imgH);
      pageW = isLandscape ? stdLong : stdShort;
      pageH = isLandscape ? stdShort : stdLong;
    }

    var availW = Math.max(10, pageW - marginPt * 2);
    var availH = Math.max(10, pageH - marginPt * 2);
    var fitScale = Math.min(availW / Math.max(1, imgW), availH / Math.max(1, imgH));
    var drawW = imgW * fitScale;
    var drawH = imgH * fitScale;
    var drawX = (pageW - drawW) / 2;
    var drawY = (pageH - drawH) / 2;

    return { pageW: pageW, pageH: pageH, drawX: drawX, drawY: drawY, drawW: drawW, drawH: drawH };
  }

  async function handleImagesToPdfExport() {
    if (!state.img.items.length || state.isBusy) return;
    var total = state.img.items.length;
    var outName = sanitizeFilename(dom.imgOutName.value, 'images-document') + '.pdf';
    var safeBg = validateHexColor(state.img.bgColor, '#ffffff');
    var bgRgb = hexToRgbTuple(safeBg);

    state.isExporting = true;
    state.cancelExportRequested = false;
    setBusy(true);

    try {
      var pdfDoc = await PDFDocument.create();

      for (var i = 0; i < total; i++) {
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }
        setExportProgress(
          'img2pdf',
          true,
          i,
          total,
          tr('pdf_ic_adding_prefix', 'Adding image ') + (i + 1) + ' / ' + total + '...'
        );
        await yieldUiThread();
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }

        var raster = await rasterizeImageForPdf(state.img.items[i], safeBg);
        var embedded = raster.isJpg
          ? await pdfDoc.embedJpg(raster.bytes)
          : await pdfDoc.embedPng(raster.bytes);
        raster.bytes = null;

        var geom = computePdfPageGeometry(
          raster.width,
          raster.height,
          state.img.pageSize,
          state.img.orientation,
          state.img.margin
        );
        var page = pdfDoc.addPage([geom.pageW, geom.pageH]);
        page.drawRectangle({ x: 0, y: 0, width: geom.pageW, height: geom.pageH, color: bgRgb });
        page.drawImage(embedded, { x: geom.drawX, y: geom.drawY, width: geom.drawW, height: geom.drawH });

        setExportProgress(
          'img2pdf',
          true,
          i + 1,
          total,
          tr('pdf_ic_adding_prefix', 'Adding image ') + (i + 1) + ' / ' + total
        );
      }

      if (state.cancelExportRequested) {
        showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
        return;
      }
      setExportProgress('img2pdf', true, total, total, tr('pdf_ic_saving_pdf', 'Finalizing PDF document...'));
      await yieldUiThread();
      var pdfBytes = await pdfDoc.save();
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
      setExportProgress('img2pdf', false, 0, 0, '');
      setBusy(false);
    }
  }

  function handlePrimaryExport() {
    if (state.activeMode === 'img2pdf') {
      handleImagesToPdfExport();
    } else {
      handlePdfToImagesExport();
    }
  }

  /* ----- Navigation, Mode Switcher, Mobile Sheet & Zoom ----- */
  function setMobileSheetOpen(open) {
    var shouldOpen = Boolean(open) && isMobileViewport();
    state.mobileSheetOpen = shouldOpen;
    if (dom.dock) dom.dock.classList.toggle('is-sheet-open', shouldOpen);
    document.body.classList.toggle('pic-sheet-open', shouldOpen);
  }

  function switchMode(modeName) {
    if (state.isExporting) return;
    var target = modeName === 'img2pdf' ? 'img2pdf' : 'pdf2img';
    if (isMobileViewport()) {
      if (state.activeMode === target && state.mobileSheetOpen) {
        setMobileSheetOpen(false);
        return;
      }
    }

    var modeChanged = state.activeMode !== target;
    state.activeMode = target;
    if (modeChanged && dom.modal.classList.contains('is-open')) {
      closePreviewModal();
    }

    dom.tabBtns.forEach(function (btn) {
      var active = btn.dataset.picTab === state.activeMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    dom.tabPanes.forEach(function (pane) {
      pane.classList.toggle('is-active', pane.dataset.picPane === state.activeMode);
    });

    if (isMobileViewport()) {
      setMobileSheetOpen(true);
    }
    syncAllViews(target === 'pdf2img');
    requestScrollScan();
  }

  function setThumbnailZoom(zoom) {
    if (zoom !== 'sm' && zoom !== 'md' && zoom !== 'lg') zoom = 'md';
    state.zoom = zoom;
    safeStorageSet(ZOOM_STORAGE_KEY, zoom);
    dom.grid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
    dom.grid.classList.add('is-zoom-' + zoom);
    var btns = dom.zoomSwitch.querySelectorAll('[data-zoom]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-active', btns[i].dataset.zoom === zoom);
    }
    syncGridDom();
    requestScrollScan();
  }

  /* ----- Event Wiring ----- */
  function wireEvents() {
    dom.btnAddFiles.addEventListener('click', function () { dom.fileInput.click(); });
    dom.mobAdd.addEventListener('click', function () { dom.fileInput.click(); });
    if (dom.topMobAdd) dom.topMobAdd.addEventListener('click', function () { dom.fileInput.click(); });
    if (dom.inlineAdd) dom.inlineAdd.addEventListener('click', function () { dom.fileInput.click(); });
    dom.dropCard.addEventListener('click', function () { dom.fileInput.click(); });
    dom.dropCard.addEventListener('keydown', function (e) {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        dom.fileInput.click();
      }
    });

    dom.fileInput.addEventListener('change', function () {
      if (dom.fileInput.files && dom.fileInput.files.length) {
        handleIncomingFiles(dom.fileInput.files);
      }
    });

    // External File Drop onto workspace
    var dragDepth = 0;
    dom.stageDrop.addEventListener('dragenter', function (e) {
      if (isInternalCardDrag) return;
      if (e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') !== -1) {
        dragDepth++;
        dom.stageDrop.classList.add('is-dragover');
      }
    });
    dom.stageDrop.addEventListener('dragover', function (e) {
      if (isInternalCardDrag) return;
      if (e.dataTransfer && e.dataTransfer.types && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') !== -1) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });
    dom.stageDrop.addEventListener('dragleave', function () {
      if (isInternalCardDrag) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dom.stageDrop.classList.remove('is-dragover');
    });
    dom.stageDrop.addEventListener('drop', function (e) {
      if (isInternalCardDrag) return;
      dragDepth = 0;
      dom.stageDrop.classList.remove('is-dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        e.preventDefault();
        handleIncomingFiles(e.dataTransfer.files);
      }
    });

    dom.btnUndo.addEventListener('click', undo);
    dom.btnRedo.addEventListener('click', redo);
    dom.mobUndo.addEventListener('click', undo);
    if (dom.topMobUndo) dom.topMobUndo.addEventListener('click', undo);
    if (dom.inlineUndo) dom.inlineUndo.addEventListener('click', undo);
    if (dom.inlineDesel) dom.inlineDesel.addEventListener('click', deselectAllPdfPages);
    dom.btnClearAll.addEventListener('click', clearActiveModeWorkspace);

    if (dom.btnSheetClose) {
      dom.btnSheetClose.addEventListener('click', function () {
        setMobileSheetOpen(false);
      });
    }

    dom.zoomSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-zoom]');
      if (btn) setThumbnailZoom(btn.dataset.zoom);
    });

    dom.tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchMode(btn.dataset.picTab);
      });
    });

    if (dom.gridScroll) {
      dom.gridScroll.addEventListener('scroll', requestScrollScan, { passive: true });
    }
    window.addEventListener('scroll', requestScrollScan, { passive: true });

    // Mode 1: PDF -> Images controls
    dom.btnSelAll.addEventListener('click', selectAllPdfPages);
    dom.btnDeselAll.addEventListener('click', deselectAllPdfPages);
    dom.btnSelOdd.addEventListener('click', function () { selectPdfParity(true); });
    dom.btnSelEven.addEventListener('click', function () { selectPdfParity(false); });

    dom.rangeInput.addEventListener('focus', function () { rangeInputEditing = true; });
    dom.rangeInput.addEventListener('blur', function () {
      rangeInputEditing = false;
      syncSelectionToRangeInput();
    });
    dom.rangeInput.addEventListener('input', function () {
      applyRangeInputToSelection(dom.rangeInput.value);
    });

    dom.formatBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var fmt = btn.dataset.picFormat;
        if (fmt === 'png' || fmt === 'jpg' || fmt === 'webp') {
          state.pdf.format = fmt;
          updateDynamicCounters();
        }
      });
    });
    dom.scaleBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sc = parseInt(btn.dataset.picScale, 10);
        if (sc === 1 || sc === 2 || sc === 3) {
          state.pdf.scale = sc;
          updateDynamicCounters();
        }
      });
    });
    dom.qualityRange.addEventListener('input', function () {
      var q = Math.max(10, Math.min(100, parseInt(dom.qualityRange.value, 10) || 90));
      state.pdf.quality = q;
      dom.qualityVal.textContent = q + '%';
    });

    dom.btnPdfExport.addEventListener('click', handlePdfToImagesExport);
    dom.btnPdfCancel.addEventListener('click', function () {
      state.cancelExportRequested = true;
    });

    // Mode 2: Images -> PDF controls
    dom.btnImgRotAllL.addEventListener('click', function () { rotateAllImages(-90); });
    dom.btnImgRotAllR.addEventListener('click', function () { rotateAllImages(90); });
    dom.btnImgReverse.addEventListener('click', reverseImageOrder);
    dom.btnImgSortName.addEventListener('click', sortImagesByName);

    dom.pageSizeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sz = btn.dataset.picPagesize;
        if (sz === 'fit' || sz === 'a4' || sz === 'letter') {
          state.img.pageSize = sz;
          if (sz === 'fit') state.img.orientation = 'auto';
          updateDynamicCounters();
        }
      });
    });
    dom.orientBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var or = btn.dataset.picOrient;
        if (or === 'auto' || or === 'portrait' || or === 'landscape') {
          state.img.orientation = or;
          updateDynamicCounters();
        }
      });
    });
    dom.marginBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var m = btn.dataset.picMargin;
        if (m === 'none' || m === 'sm' || m === 'std') {
          state.img.margin = m;
          updateDynamicCounters();
        }
      });
    });
    dom.bgColorPicker.addEventListener('input', function () {
      state.img.bgColor = validateHexColor(dom.bgColorPicker.value, '#ffffff');
      dom.bgColorHex.textContent = state.img.bgColor.toUpperCase();
      cardMap.forEach(function (rec) {
        if (rec.mode === 'img2pdf') rec.renderedKey = '';
      });
      syncGridDom();
      requestScrollScan();
    });
    dom.btnBgWhite.addEventListener('click', function () {
      state.img.bgColor = '#ffffff';
      dom.bgColorPicker.value = '#ffffff';
      dom.bgColorHex.textContent = '#FFFFFF';
      cardMap.forEach(function (rec) {
        if (rec.mode === 'img2pdf') rec.renderedKey = '';
      });
      syncGridDom();
      requestScrollScan();
    });

    dom.btnImgExport.addEventListener('click', handleImagesToPdfExport);
    dom.btnImgCancel.addEventListener('click', function () {
      state.cancelExportRequested = true;
    });

    // Quick mobile top & bottom Download CTAs
    dom.mobDownload.addEventListener('click', handlePrimaryExport);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', handlePrimaryExport);

    function scrollToGuideSection() {
      if (!dom.guideSection) return;
      var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      dom.guideSection.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
    if (dom.btnTopJumpGuide) dom.btnTopJumpGuide.addEventListener('click', scrollToGuideSection);
    if (dom.btnJumpGuide) dom.btnJumpGuide.addEventListener('click', scrollToGuideSection);

    // Preview Modal
    dom.btnModalClose.addEventListener('click', closePreviewModal);
    dom.modal.addEventListener('click', function (e) {
      if (e.target === dom.modal) closePreviewModal();
    });
    if (dom.btnModalZoomOut) {
      dom.btnModalZoomOut.addEventListener('click', function () {
        if (state.modalUid === null) return;
        setModalZoom('custom', state.modalZoom - 0.25);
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
        setModalZoom('custom', state.modalZoom + 0.25);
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
    window.addEventListener('resize', function () {
      if (dom.modal && dom.modal.classList.contains('is-open')) layoutModalStage();
    });
    dom.btnModalRotL.addEventListener('click', function () {
      if (state.modalUid !== null) rotateActiveItemByUid(state.modalUid, -90);
    });
    dom.btnModalRotR.addEventListener('click', function () {
      if (state.modalUid !== null) rotateActiveItemByUid(state.modalUid, 90);
    });
    dom.btnModalPrev.addEventListener('click', function () {
      var list = getActiveList();
      var idx = getActiveItemIndex(state.modalUid);
      if (idx > 0) {
        state.modalUid = list[idx - 1].uid;
        if (state.activeMode === 'img2pdf') state.img.focusedUid = state.modalUid;
        else state.pdf.focusedUid = state.modalUid;
        updateCardStates();
        renderModalItem();
      }
    });
    dom.btnModalNext.addEventListener('click', function () {
      var list = getActiveList();
      var idx = getActiveItemIndex(state.modalUid);
      if (idx !== -1 && idx < list.length - 1) {
        state.modalUid = list[idx + 1].uid;
        if (state.activeMode === 'img2pdf') state.img.focusedUid = state.modalUid;
        else state.pdf.focusedUid = state.modalUid;
        updateCardStates();
        renderModalItem();
      }
    });
    dom.btnModalDownloadImg.addEventListener('click', handleModalSinglePageDownload);

    // Layout-Independent Keyboard Shortcuts (e.code)
    document.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
      var isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable);
      var mod = e.ctrlKey || e.metaKey;

      if (e.code === 'Escape') {
        if (dom.modal.classList.contains('is-open')) {
          e.preventDefault();
          closePreviewModal();
        } else if (state.mobileSheetOpen) {
          e.preventDefault();
          setMobileSheetOpen(false);
        }
        return;
      }

      if (mod && e.code === 'KeyZ' && !e.shiftKey) {
        if (!isTyping) {
          e.preventDefault();
          undo();
        }
        return;
      }

      if ((mod && e.code === 'KeyY') || (mod && e.shiftKey && e.code === 'KeyZ')) {
        if (!isTyping) {
          e.preventDefault();
          redo();
        }
        return;
      }

      if (mod && e.code === 'KeyS') {
        e.preventDefault();
        handlePrimaryExport();
        return;
      }

      if (isTyping) return;

      var focusedUid = state.activeMode === 'img2pdf' ? state.img.focusedUid : state.pdf.focusedUid;
      if ((e.code === 'Delete' || e.code === 'Backspace') && focusedUid !== null && !dom.modal.classList.contains('is-open')) {
        e.preventDefault();
        deleteActiveItemByUid(focusedUid);
        return;
      }

      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        var list = getActiveList();
        if (!list.length) return;
        e.preventDefault();
        var rtl = isAr();
        var step = (e.code === 'ArrowRight') ? (rtl ? -1 : 1) : (rtl ? 1 : -1);

        if (dom.modal.classList.contains('is-open')) {
          var mIdx = getActiveItemIndex(state.modalUid);
          var nextMIdx = Math.max(0, Math.min(list.length - 1, mIdx + step));
          if (nextMIdx !== mIdx) {
            state.modalUid = list[nextMIdx].uid;
            if (state.activeMode === 'img2pdf') state.img.focusedUid = state.modalUid;
            else state.pdf.focusedUid = state.modalUid;
            updateCardStates();
            renderModalItem();
          }
          return;
        }

        var fIdx = getActiveItemIndex(focusedUid);
        if (fIdx === -1) {
          if (state.activeMode === 'img2pdf') state.img.focusedUid = list[0].uid;
          else state.pdf.focusedUid = list[0].uid;
          updateCardStates();
          return;
        }
        var targetIdx = Math.max(0, Math.min(list.length - 1, fIdx + step));
        if (targetIdx === fIdx) return;

        if (e.shiftKey && state.activeMode === 'img2pdf') {
          moveImage(fIdx, targetIdx);
        } else {
          var newFocus = list[targetIdx].uid;
          if (state.activeMode === 'img2pdf') state.img.focusedUid = newFocus;
          else state.pdf.focusedUid = newFocus;
          updateCardStates();
          var targetRec = cardMap.get(newFocus);
          if (targetRec && typeof targetRec.el.scrollIntoView === 'function') {
            targetRec.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }
        }
      }
    });

    // React dynamically to header language switch (EN <-> AR)
    if (typeof MutationObserver === 'function') {
      var langObs = new MutationObserver(function () {
        syncAllViews(false);
        if (state.modalUid !== null) {
          updateModalZoomControls();
          renderModalItem();
        }
      });
      langObs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] });
    }

    // Strict Memory & Privacy Cleanup on unload
    window.addEventListener('beforeunload', function () {
      state.cancelExportRequested = true;
      cancelBackgroundThumbFallback();
      if (scrollScanRaf) {
        cancelAnimationFrame(scrollScanRaf);
        scrollScanRaf = 0;
      }
      renderQueue = [];
      closePreviewModal();
      clearRenderedGridCards();
      if (thumbObserver) {
        try { thumbObserver.disconnect(); } catch (_e) {}
      }
      revokeAllObjectUrls();
      state.pdf.files.forEach(function (f) {
        if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
          try { f.pdfjsDoc.destroy(); } catch (_e2) {}
        }
      });
      state.pdf.files = [];
      state.pdf.pages = [];
      state.img.items = [];
    });
  }

  // Apply persisted zoom state safely on boot
  var cleanInit = stripDangerousKeys({ zoom: state.zoom });
  setThumbnailZoom(cleanInit.zoom);
  wireEvents();
  syncAllViews(true);
})();
