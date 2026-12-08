import { PDFDocument, degrees, BlendMode } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_PDF_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB PDF workspace guard
  var MAX_LOGO_BYTES = 25 * 1024 * 1024;       // 25 MB Logo image guard
  var MAX_IMAGE_DIM = 12000;                   // 12000 x 12000 px max guard
  var MAX_CANVAS_PIXELS = 64000000;            // 64 MP safety clamp
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 210, md: 280, lg: 380 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_pwm_zoom';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  /* Unified 24-Font Library (12 Arabic + 12 English) */
  var FONT_LIBRARY = [
    { id: 'cairo',      group: 'ar', label: 'Cairo',                family: 'Cairo',                weight: '800', css: '"Cairo", system-ui, sans-serif',               sample: 'مثال' },
    { id: 'tajawal',    group: 'ar', label: 'Tajawal',              family: 'Tajawal',              weight: '800', css: '"Tajawal", "Cairo", sans-serif',               sample: 'مثال' },
    { id: 'changa',     group: 'ar', label: 'Changa',               family: 'Changa',               weight: '800', css: '"Changa", "Cairo", sans-serif',                sample: 'مثال' },
    { id: 'almarai',    group: 'ar', label: 'Almarai',              family: 'Almarai',              weight: '800', css: '"Almarai", "Cairo", sans-serif',               sample: 'مثال' },
    { id: 'ibm_ar',     group: 'ar', label: 'IBM Plex Sans Arabic', family: 'IBM Plex Sans Arabic', weight: '700', css: '"IBM Plex Sans Arabic", "Cairo", sans-serif',  sample: 'مثال' },
    { id: 'readex',     group: 'ar', label: 'Readex Pro',           family: 'Readex Pro',           weight: '700', css: '"Readex Pro", "Cairo", sans-serif',            sample: 'مثال' },
    { id: 'amiri',      group: 'ar', label: 'Amiri',                family: 'Amiri',                weight: '700', css: '"Amiri", Georgia, serif',                      sample: 'مثال' },
    { id: 'aref_ruqaa', group: 'ar', label: 'Aref Ruqaa',           family: 'Aref Ruqaa',           weight: '700', css: '"Aref Ruqaa", "Amiri", serif',                 sample: 'مثال' },
    { id: 'lalezar',    group: 'ar', label: 'Lalezar',              family: 'Lalezar',              weight: '400', css: '"Lalezar", "Cairo", sans-serif',               sample: 'مثال' },
    { id: 'reem_kufi',  group: 'ar', label: 'Reem Kufi',            family: 'Reem Kufi',            weight: '700', css: '"Reem Kufi", "Cairo", sans-serif',             sample: 'مثال' },
    { id: 'el_messiri', group: 'ar', label: 'El Messiri',           family: 'El Messiri',           weight: '700', css: '"El Messiri", "Cairo", sans-serif',            sample: 'مثال' },
    { id: 'lemonada',   group: 'ar', label: 'Lemonada',             family: 'Lemonada',             weight: '700', css: '"Lemonada", "Cairo", sans-serif',              sample: 'مثال' },
    { id: 'impact',     group: 'en', label: 'Impact',               family: 'Impact',               weight: '900', css: 'Impact, "Arial Black", sans-serif',            sample: 'Sample' },
    { id: 'anton',      group: 'en', label: 'Anton',                family: 'Anton',                weight: '400', css: '"Anton", Impact, sans-serif',                  sample: 'Sample' },
    { id: 'bebas',      group: 'en', label: 'Bebas Neue',           family: 'Bebas Neue',           weight: '400', css: '"Bebas Neue", Impact, sans-serif',             sample: 'Sample' },
    { id: 'montserrat', group: 'en', label: 'Montserrat',           family: 'Montserrat',           weight: '800', css: '"Montserrat", system-ui, sans-serif',          sample: 'Sample' },
    { id: 'oswald',     group: 'en', label: 'Oswald',               family: 'Oswald',               weight: '700', css: '"Oswald", Impact, sans-serif',                 sample: 'Sample' },
    { id: 'poppins',    group: 'en', label: 'Poppins',              family: 'Poppins',              weight: '800', css: '"Poppins", system-ui, sans-serif',             sample: 'Sample' },
    { id: 'roboto',     group: 'en', label: 'Roboto',               family: 'Roboto',               weight: '800', css: '"Roboto", system-ui, sans-serif',              sample: 'Sample' },
    { id: 'luckiest',   group: 'en', label: 'Luckiest Guy',         family: 'Luckiest Guy',         weight: '400', css: '"Luckiest Guy", Impact, sans-serif',           sample: 'Sample' },
    { id: 'bangers',    group: 'en', label: 'Bangers',              family: 'Bangers',              weight: '400', css: '"Bangers", Impact, sans-serif',                sample: 'Sample' },
    { id: 'playfair',   group: 'en', label: 'Playfair Display',     family: 'Playfair Display',     weight: '800', css: '"Playfair Display", Georgia, serif',           sample: 'Sample' },
    { id: 'pacifico',   group: 'en', label: 'Pacifico',             family: 'Pacifico',             weight: '400', css: '"Pacifico", Georgia, cursive',                 sample: 'Sample' },
    { id: 'marker',     group: 'en', label: 'Permanent Marker',     family: 'Permanent Marker',     weight: '400', css: '"Permanent Marker", Impact, cursive',          sample: 'Sample' }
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

  function sanitizeFilename(raw, fallback) {
    var base = String(raw || fallback || 'watermarked-document')
      .replace(/\.pdf$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/\.\.+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'watermarked-document';
  }

  function validateHexColor(raw, fallback) {
    var val = String(raw || '').trim();
    return /^#[0-9a-f]{6}$/i.test(val) ? val.toLowerCase() : (fallback || '#1a5fff');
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

  var ICONS = {
    zoom: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.3-4.3', 'M11 8v6', 'M8 11h6'],
    check: ['M20 6 9 17l-5-5']
  };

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
      document.fonts.load(fontObj.weight + ' 24px "' + fontObj.family + '"').then(function () {
        scheduleOverlayRedraw();
      }).catch(function () {});
    } catch (_e) {}
  }

  function toArabicIndic(n) {
    var map = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    return String(n).replace(/\d/g, function (d) {
      return map[Number(d)];
    });
  }

  function containsArabicChars(text) {
    return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(String(text || ''));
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
    fileInput: document.getElementById('pwmFileInput'),
    logoInput: document.getElementById('pwmLogoInput'),

    btnAddFiles: document.getElementById('btnPwmAddFiles'),
    btnUndo: document.getElementById('btnPwmUndo'),
    btnRedo: document.getElementById('btnPwmRedo'),
    btnClearAll: document.getElementById('btnPwmClearAll'),
    inlineAdd: document.getElementById('btnPwmInlineAdd'),
    inlineUndo: document.getElementById('btnPwmInlineUndo'),
    inlineInclAll: document.getElementById('btnPwmInlineInclAll'),

    metaStats: document.getElementById('pwmMetaStats'),
    zoomSwitch: document.getElementById('pwmZoomSwitch'),
    stageDrop: document.getElementById('pwmStageDrop'),
    dropzone: document.getElementById('pwmDropzone'),
    dropCard: document.getElementById('pwmDropCard'),
    gridScroll: document.getElementById('pwmGridScroll'),
    grid: document.getElementById('pwmPageGrid'),

    dock: document.getElementById('pwmDock'),
    dockBody: document.getElementById('pwmDockBody'),
    sheetTitle: document.getElementById('pwmSheetTitle'),
    btnSheetClose: document.getElementById('btnPwmSheetClose'),
    tabBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-tab]')),
    tabPanes: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-pane]')),
    wmTabDot: document.getElementById('pwmWmTabDot'),
    numTabDot: document.getElementById('pwmNumTabDot'),

    topMobDownload: document.getElementById('btnPwmTopMobDownload'),
    mobAdd: document.getElementById('btnPwmMobAdd'),
    mobUndo: document.getElementById('btnPwmMobUndo'),
    mobDownload: document.getElementById('btnPwmMobDownload'),

    // Watermark Controls
    chkWmEnabled: document.getElementById('chkPwmWmEnabled'),
    wmControlsWrap: document.getElementById('pwmWmControlsWrap'),
    wmModeBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-wmmode]')),
    wmTextBox: document.getElementById('pwmWmTextBox'),
    wmLogoBox: document.getElementById('pwmWmLogoBox'),
    inpWmText: document.getElementById('inpPwmWmText'),
    selWmFont: document.getElementById('selPwmWmFont'),
    btnWmBold: document.getElementById('btnPwmWmBold'),
    btnWmItalic: document.getElementById('btnPwmWmItalic'),
    btnWmUnderline: document.getElementById('btnPwmWmUnderline'),
    btnWmSizeDec: document.getElementById('btnPwmWmSizeDec'),
    btnWmSizeInc: document.getElementById('btnPwmWmSizeInc'),
    rngWmSize: document.getElementById('rngPwmWmSize'),
    valWmSize: document.getElementById('valPwmWmSize'),
    inpWmColor: document.getElementById('inpPwmWmColor'),
    btnWmRainbow: document.getElementById('btnPwmWmRainbow'),
    wmSwatches: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-wswatch]')),
    wmColorHex: document.getElementById('pwmWmColorHex'),
    wmStyleBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-wmstyle]')),
    wmStrokeBox: document.getElementById('pwmWmStrokeBox'),
    wmStrokeChip: document.getElementById('pwmWmStrokeChip'),
    inpWmStrokeColor: document.getElementById('inpPwmWmStrokeColor'),
    btnWmStrokeRainbow: document.getElementById('btnPwmWmStrokeRainbow'),
    wmStrokeHex: document.getElementById('pwmWmStrokeHex'),
    rngWmStrokeW: document.getElementById('rngPwmWmStrokeW'),
    valWmStrokeW: document.getElementById('valPwmWmStrokeW'),
    chkWmShadow: document.getElementById('chkPwmWmShadow'),

    logoDrop: document.getElementById('pwmLogoDrop'),
    logoCard: document.getElementById('pwmLogoCard'),
    logoPreviewCanvas: document.getElementById('pwmLogoPreviewCanvas'),
    logoName: document.getElementById('pwmLogoName'),
    logoMeta: document.getElementById('pwmLogoMeta'),
    btnLogoReplace: document.getElementById('btnPwmLogoReplace'),
    btnLogoClear: document.getElementById('btnPwmLogoClear'),
    rngWmLogoScale: document.getElementById('rngPwmWmLogoScale'),
    valWmLogoScale: document.getElementById('valPwmWmLogoScale'),

    rngWmOpacity: document.getElementById('rngPwmWmOpacity'),
    valWmOpacity: document.getElementById('valPwmWmOpacity'),
    rngWmRot: document.getElementById('rngPwmWmRot'),
    valWmRot: document.getElementById('valPwmWmRot'),
    rotPresetBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-rotpreset]')),
    layerBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-layer]')),
    placeBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-place]')),
    wmSinglePosBox: document.getElementById('pwmWmSinglePosBox'),
    wmPosBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-wmpos]')),
    wmTileGapBox: document.getElementById('pwmWmTileGapBox'),
    rngWmTileGap: document.getElementById('rngPwmWmTileGap'),
    valWmTileGap: document.getElementById('valPwmWmTileGap'),

    // Page Numbers Controls
    chkNumEnabled: document.getElementById('chkPwmNumEnabled'),
    numControlsWrap: document.getElementById('pwmNumControlsWrap'),
    numFmtBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-numfmt]')),
    inpNumPrefix: document.getElementById('inpPwmNumPrefix'),
    inpNumSuffix: document.getElementById('inpPwmNumSuffix'),
    numPosBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-numpos]')),
    rngNumMargin: document.getElementById('rngPwmNumMargin'),
    valNumMargin: document.getElementById('valPwmNumMargin'),
    selNumFont: document.getElementById('selPwmNumFont'),
    btnNumBold: document.getElementById('btnPwmNumBold'),
    btnNumItalic: document.getElementById('btnPwmNumItalic'),
    btnNumUnderline: document.getElementById('btnPwmNumUnderline'),
    btnNumSizeDec: document.getElementById('btnPwmNumSizeDec'),
    btnNumSizeInc: document.getElementById('btnPwmNumSizeInc'),
    rngNumSize: document.getElementById('rngPwmNumSize'),
    valNumSize: document.getElementById('valPwmNumSize'),
    inpNumColor: document.getElementById('inpPwmNumColor'),
    btnNumRainbow: document.getElementById('btnPwmNumRainbow'),
    numSwatches: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-nswatch]')),
    numColorHex: document.getElementById('pwmNumColorHex'),
    numStyleBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-numstyle]')),
    numStrokeBox: document.getElementById('pwmNumStrokeBox'),
    numStrokeChip: document.getElementById('pwmNumStrokeChip'),
    inpNumStrokeColor: document.getElementById('inpPwmNumStrokeColor'),
    btnNumStrokeRainbow: document.getElementById('btnPwmNumStrokeRainbow'),
    numStrokeHex: document.getElementById('pwmNumStrokeHex'),
    rngNumStrokeW: document.getElementById('rngPwmNumStrokeW'),
    valNumStrokeW: document.getElementById('valPwmNumStrokeW'),
    chkNumShadow: document.getElementById('chkPwmNumShadow'),
    chkNumBadge: document.getElementById('chkPwmNumBadge'),
    numBadgeBox: document.getElementById('pwmNumBadgeBox'),
    numBadgeChip: document.getElementById('pwmNumBadgeChip'),
    inpNumBadgeColor: document.getElementById('inpPwmNumBadgeColor'),
    btnNumBadgeRainbow: document.getElementById('btnPwmNumBadgeRainbow'),
    numBadgeHex: document.getElementById('pwmNumBadgeHex'),
    rngNumBadgeOpacity: document.getElementById('rngPwmNumBadgeOpacity'),
    valNumBadgeOpacity: document.getElementById('valPwmNumBadgeOpacity'),
    inpNumStart: document.getElementById('inpPwmNumStart'),
    chkNumSkipCover: document.getElementById('chkPwmNumSkipCover'),
    rainbowBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-rainbow-for]')),

    // Shared Target & Export Controls
    targetCount: document.getElementById('pwmTargetCount'),
    targetBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pwm-target]')),
    customRangeWrap: document.getElementById('pwmCustomRangeWrap'),
    inpCustomRange: document.getElementById('inpPwmCustomRange'),
    rangeHint: document.getElementById('pwmRangeHint'),
    inpOutName: document.getElementById('inpPwmOutName'),
    progressBox: document.getElementById('pwmProgressBox'),
    progressText: document.getElementById('pwmProgressText'),
    btnCancel: document.getElementById('btnPwmCancel'),
    progressFill: document.getElementById('pwmProgressFill'),
    btnExport: document.getElementById('btnPwmExport'),
    ctaLabel: document.getElementById('pwmCtaLabel'),

    // Modal
    modal: document.getElementById('pwmPreviewModal'),
    modalTitle: document.getElementById('pwmModalTitle'),
    modalBody: document.getElementById('pwmModalBody'),
    modalStage: document.getElementById('pwmModalStage'),
    modalCanvas: document.getElementById('pwmModalCanvas'),
    modalOverlayWm: document.getElementById('pwmModalOverlayWm'),
    modalOverlayNum: document.getElementById('pwmModalOverlayNum'),
    modalCounter: document.getElementById('pwmModalCounter'),
    btnModalZoomOut: document.getElementById('btnPwmModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPwmModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPwmModalZoomIn'),
    btnModalToggleInclude: document.getElementById('btnPwmModalToggleInclude'),
    btnModalClose: document.getElementById('btnPwmModalClose'),
    btnModalPrev: document.getElementById('btnPwmModalPrev'),
    btnModalNext: document.getElementById('btnPwmModalNext')
  };

  /* ----- Workspace State ----- */
  var savedZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  if (savedZoom !== 'sm' && savedZoom !== 'md' && savedZoom !== 'lg') savedZoom = 'md';

  var nextFileId = 1;
  var nextPageUid = 1;
  var isRangeEditing = false;
  var activeLogoObj = null; // Decoded HTMLImageElement for instant drawing

  var state = {
    activeTab: 'watermark',
    zoom: savedZoom,
    mobileSheetOpen: false,
    isBusy: false,
    isExporting: false,
    cancelExportRequested: false,
    modalUid: null,
    modalZoomMode: 'fit',
    modalZoom: 1,
    modalAspectRatio: 0.707,

    files: [], // { id, fileNum, name, size, pageCount, pdfjsDoc, bytes, color }
    pages: [], // { uid, fileId, fileNum, fileName, color, srcPageIndex, visW, visH }
    excludedUids: new Set(),
    focusedUid: null,

    target: {
      mode: 'all', // 'all' | 'odd' | 'even' | 'custom'
      rangeText: ''
    },

    wm: {
      enabled: true,
      mode: 'text', // 'text' | 'logo'
      text: 'CONFIDENTIAL',
      fontId: 'cairo',
      bold: true,
      italic: false,
      underline: false,
      fontSize: 44,
      color: '#1a5fff',
      styleMode: 'fill', // 'fill' | 'stroke' | 'fill_stroke'
      strokeColor: '#ffffff',
      strokeWidth: 2,
      shadow: false,
      logoName: '',
      logoW: 0,
      logoH: 0,
      logoBlob: null,
      logoScale: 32,
      opacity: 28,
      rotation: -45,
      layer: 'over', // 'over' | 'behind'
      place: 'single', // 'single' | 'tile'
      pos: 'mc', // tl,tc,tr,ml,mc,mr,bl,bc,br
      tileGap: 90
    },

    num: {
      enabled: false,
      format: 'plain', // plain | slash | pageof | ar_plain | ar_slash | ar_pageof
      prefix: '',
      suffix: '',
      pos: 'bc', // tl,tc,tr,bl,bc,br,mirror_top,mirror_bottom
      margin: 24,
      fontId: 'cairo',
      bold: true,
      italic: false,
      underline: false,
      fontSize: 12,
      color: '#334155',
      styleMode: 'fill', // 'fill' | 'stroke' | 'fill_stroke'
      strokeColor: '#ffffff',
      strokeWidth: 1.5,
      shadow: false,
      badgeEnabled: false,
      badgeColor: '#0f172a',
      badgeOpacity: 85,
      startFrom: 1,
      skipCover: false
    },

    undoStack: [],
    redoStack: []
  };

  /* ----- Lazy Thumbnail & Modal Render Cache ----- */
  var cardMap = new Map(); // uid -> { el, wrap, stage, canvas, overlayWm, overlayNum, seqEl, fileTag, incBtn, exclBadge, statusEl, numPrevEl, renderedKey, renderTask, hasBaseRender, visW, visH, visible }
  var renderQueue = [];
  var activeRenders = 0;
  var MAX_CONCURRENT_RENDERS = 2;
  var modalRenderTask = null;
  var modalVisW = 595.28;
  var modalVisH = 841.89;
  var overlayRafId = 0;
  var thumbObserver = null;
  var bgFallbackTimer = null;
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

    var obsRoot = (!isMobileViewport() && dom.gridScroll) ? dom.gridScroll : null;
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

  /* ----- Populate 24-Font Dropdowns Safely ----- */
  function populateFontSelect(selectEl, selectedId) {
    if (!selectEl) return;
    while (selectEl.firstChild) selectEl.removeChild(selectEl.firstChild);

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
      if (f.id === selectedId) opt.selected = true;
      if (f.group === 'ar') grpAr.appendChild(opt);
      else grpEn.appendChild(opt);
    }

    selectEl.appendChild(grpAr);
    selectEl.appendChild(grpEn);
    selectEl.value = selectedId;
  }

  function refreshFontSelectLabels() {
    populateFontSelect(dom.selWmFont, state.wm.fontId);
    populateFontSelect(dom.selNumFont, state.num.fontId);
  }

  /* ----- Snapshot / Undo & Redo (Up to 40 Steps) ----- */
  function cloneSnapshot() {
    return {
      excludedUids: Array.from(state.excludedUids),
      focusedUid: state.focusedUid,
      target: { mode: state.target.mode, rangeText: state.target.rangeText },
      wm: {
        enabled: state.wm.enabled,
        mode: state.wm.mode,
        text: state.wm.text,
        fontId: state.wm.fontId,
        bold: state.wm.bold,
        italic: state.wm.italic,
        underline: state.wm.underline,
        fontSize: state.wm.fontSize,
        color: state.wm.color,
        styleMode: state.wm.styleMode,
        strokeColor: state.wm.strokeColor,
        strokeWidth: state.wm.strokeWidth,
        shadow: state.wm.shadow,
        logoName: state.wm.logoName,
        logoW: state.wm.logoW,
        logoH: state.wm.logoH,
        logoBlob: state.wm.logoBlob,
        logoScale: state.wm.logoScale,
        opacity: state.wm.opacity,
        rotation: state.wm.rotation,
        layer: state.wm.layer,
        place: state.wm.place,
        pos: state.wm.pos,
        tileGap: state.wm.tileGap
      },
      num: {
        enabled: state.num.enabled,
        format: state.num.format,
        prefix: state.num.prefix,
        suffix: state.num.suffix,
        pos: state.num.pos,
        margin: state.num.margin,
        fontId: state.num.fontId,
        bold: state.num.bold,
        italic: state.num.italic,
        underline: state.num.underline,
        fontSize: state.num.fontSize,
        color: state.num.color,
        styleMode: state.num.styleMode,
        strokeColor: state.num.strokeColor,
        strokeWidth: state.num.strokeWidth,
        shadow: state.num.shadow,
        badgeEnabled: state.num.badgeEnabled,
        badgeColor: state.num.badgeColor,
        badgeOpacity: state.num.badgeOpacity,
        startFrom: state.num.startFrom,
        skipCover: state.num.skipCover
      }
    };
  }

  function pushUndo() {
    state.undoStack.push(cloneSnapshot());
    if (state.undoStack.length > MAX_HISTORY) {
      state.undoStack.shift();
    }
    state.redoStack = [];
    updateHistoryButtons();
  }

  async function restoreSnapshot(snap) {
    if (!snap) return;
    var validUids = new Set(state.pages.map(function (p) { return p.uid; }));
    state.excludedUids = new Set((snap.excludedUids || []).filter(function (id) { return validUids.has(id); }));
    state.focusedUid = validUids.has(snap.focusedUid)
      ? snap.focusedUid
      : (state.pages.length ? state.pages[0].uid : null);

    if (snap.target) {
      state.target.mode = snap.target.mode || 'all';
      state.target.rangeText = snap.target.rangeText || '';
    }
    if (snap.wm) {
      var prevBlob = state.wm.logoBlob;
      Object.assign(state.wm, snap.wm);
      if (state.wm.logoBlob !== prevBlob) {
        await hydrateActiveLogoFromBlob(state.wm.logoBlob);
      }
    }
    if (snap.num) {
      Object.assign(state.num, snap.num);
    }

    syncControlsFromState();
    updateCardStates();
    updateDynamicCounters();
    scheduleOverlayRedraw();
  }

  function undo() {
    if (state.isBusy || !state.undoStack.length) return;
    state.redoStack.push(cloneSnapshot());
    restoreSnapshot(state.undoStack.pop());
  }

  function redo() {
    if (state.isBusy || !state.redoStack.length) return;
    state.undoStack.push(cloneSnapshot());
    restoreSnapshot(state.redoStack.pop());
  }

  /* ----- Page Lookups & Target Range Helpers ----- */
  function getTotalPdfBytes() {
    var total = 0;
    for (var i = 0; i < state.files.length; i++) {
      total += state.files[i].size;
    }
    return total;
  }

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

  function isPageIncluded(uid) {
    return !state.excludedUids.has(uid);
  }

  function getIncludedPagesCount() {
    var cnt = 0;
    for (var i = 0; i < state.pages.length; i++) {
      if (!state.excludedUids.has(state.pages[i].uid)) cnt++;
    }
    return cnt;
  }

  function applyTargetRuleToExclusions(ruleMode, customText) {
    var total = state.pages.length;
    state.excludedUids.clear();
    if (!total) return;

    if (ruleMode === 'none') {
      for (var nIdx = 0; nIdx < total; nIdx++) {
        state.excludedUids.add(state.pages[nIdx].uid);
      }
      setRangeHint('', false);
      return;
    }

    if (ruleMode === 'odd') {
      for (var i = 0; i < total; i++) {
        if ((i + 1) % 2 === 0) state.excludedUids.add(state.pages[i].uid);
      }
      setRangeHint('', false);
      return;
    }

    if (ruleMode === 'even') {
      for (var j = 0; j < total; j++) {
        if ((j + 1) % 2 !== 0) state.excludedUids.add(state.pages[j].uid);
      }
      setRangeHint('', false);
      return;
    }

    if (ruleMode === 'custom') {
      var txt = String(customText || '').trim();
      if (!txt) {
        for (var eIdx = 0; eIdx < total; eIdx++) {
          state.excludedUids.add(state.pages[eIdx].uid);
        }
        setRangeHint(tr('pwm_range_hint', 'Click any page card directly to skip or include it.'), false);
        return;
      }
      var chosen = new Set();
      var hasWarn = false;
      var parts = txt.split(',');
      for (var k = 0; k < parts.length; k++) {
        var token = parts[k].trim();
        if (!token) continue;
        if (/^\d+$/.test(token)) {
          var n = parseInt(token, 10);
          if (n >= 1 && n <= total) chosen.add(n);
          else hasWarn = true;
        } else if (/^\d+\s*-\s*\d+$/.test(token)) {
          var bounds = token.split('-');
          var a = parseInt(bounds[0].trim(), 10);
          var b = parseInt(bounds[1].trim(), 10);
          if (a < 1 || b < 1 || a > total || b > total) hasWarn = true;
          var lo = Math.max(1, Math.min(a, b));
          var hi = Math.min(total, Math.max(a, b));
          for (var p = lo; p <= hi; p++) chosen.add(p);
        } else {
          hasWarn = true;
        }
      }

      for (var idx = 0; idx < total; idx++) {
        if (!chosen.has(idx + 1)) {
          state.excludedUids.add(state.pages[idx].uid);
        }
      }
      if (hasWarn) {
        setRangeHint(tr('pdf_ms_range_warn', 'Valid page numbers are 1 to ') + total + '.', true);
      } else {
        setRangeHint(tr('pwm_range_hint', 'Click any page card directly to skip or include it.'), false);
      }
      return;
    }

    setRangeHint('', false);
  }

  function setRangeHint(msg, isErr) {
    if (!dom.rangeHint) return;
    dom.rangeHint.textContent = msg || tr('pwm_range_hint', 'Click any page card directly to skip or include it.');
    dom.rangeHint.classList.toggle('is-err', Boolean(isErr));
  }

  function syncCustomRangeFromExclusions() {
    if (!dom.inpCustomRange || isRangeEditing) return;
    if (!state.pages.length) {
      dom.inpCustomRange.value = '';
      state.target.rangeText = '';
      return;
    }
    var nums = [];
    for (var i = 0; i < state.pages.length; i++) {
      if (!state.excludedUids.has(state.pages[i].uid)) nums.push(i + 1);
    }
    if (!nums.length) {
      dom.inpCustomRange.value = '';
      state.target.rangeText = '';
      return;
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
    dom.inpCustomRange.value = ranges.join(', ');
    state.target.rangeText = dom.inpCustomRange.value;
  }

  /* ----- Page Number Label Calculator ----- */
  function getPageNumberInfo(pageIndex) {
    var totalPages = state.pages.length;
    if (!state.num.enabled || pageIndex < 0 || pageIndex >= totalPages) {
      return { visible: false, text: '' };
    }
    var item = state.pages[pageIndex];
    if (!isPageIncluded(item.uid)) {
      return { visible: false, text: '' };
    }
    if (state.num.skipCover && pageIndex === 0) {
      return { visible: false, text: '' };
    }

    var startFrom = Math.max(1, parseInt(state.num.startFrom, 10) || 1);
    var offset = state.num.skipCover ? (pageIndex - 1) : pageIndex;
    var displayNum = startFrom + Math.max(0, offset);
    var numberedSpan = state.num.skipCover ? Math.max(1, totalPages - 1) : totalPages;
    var displayTotal = startFrom + numberedSpan - 1;

    var core = '';
    var fmt = state.num.format || 'plain';
    if (fmt === 'plain') {
      core = String(displayNum);
    } else if (fmt === 'slash') {
      core = String(displayNum) + ' / ' + String(displayTotal);
    } else if (fmt === 'pageof') {
      core = 'Page ' + String(displayNum) + ' of ' + String(displayTotal);
    } else if (fmt === 'ar_plain') {
      core = toArabicIndic(displayNum);
    } else if (fmt === 'ar_slash') {
      core = toArabicIndic(displayNum) + ' / ' + toArabicIndic(displayTotal);
    } else if (fmt === 'ar_pageof') {
      core = 'صفحة ' + toArabicIndic(displayNum) + ' من ' + toArabicIndic(displayTotal);
    } else {
      core = String(displayNum);
    }

    var prefix = String(state.num.prefix || '');
    var suffix = String(state.num.suffix || '');
    return {
      visible: true,
      text: prefix + core + suffix
    };
  }

  /* ----- Shared High-Precision Drawing (Preview + Export) ----- */
  function buildCanvasFontString(fontId, sizePx, isBold, isItalic) {
    var f = getFontObj(fontId);
    ensureFontLoaded(f);
    var prefix = isItalic ? 'italic ' : '';
    var w = isBold ? (f.id === 'cairo' ? '700' : (Number(f.weight) >= 700 ? f.weight : '700')) : '400';
    return prefix + w + ' ' + Math.max(4, sizePx) + 'px ' + f.css;
  }

  function drawStyledTextAt(ctx, textVal, cx, cy, metricsW, fontSize, opts) {
    var styleMode = opts.styleMode || 'fill';
    var fillColor = validateHexColor(opts.color, '#1a5fff');
    var strokeColor = validateHexColor(opts.strokeColor, '#ffffff');
    var strokeW = Math.max(0.5, Number(opts.strokeWidth) || 2);
    var hasShadow = Boolean(opts.shadow);
    var hasUnderline = Boolean(opts.underline);

    if (hasShadow) {
      ctx.shadowColor = 'rgba(15, 23, 42, 0.36)';
      ctx.shadowBlur = Math.max(2, fontSize * 0.14);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, fontSize * 0.06);
    }

    if (styleMode === 'stroke' || styleMode === 'fill_stroke') {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = styleMode === 'fill_stroke' ? strokeW * 2 : strokeW;
      ctx.strokeText(textVal, cx, cy);
      if (styleMode === 'fill_stroke') {
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
      }
    }

    if (styleMode === 'fill' || styleMode === 'fill_stroke') {
      ctx.fillStyle = fillColor;
      ctx.fillText(textVal, cx, cy);
    }

    if (hasUnderline) {
      var align = ctx.textAlign || 'center';
      var lineLeft = cx - metricsW / 2;
      if (align === 'left') lineLeft = cx;
      else if (align === 'right') lineLeft = cx - metricsW;
      var lineY = cy + fontSize * 0.44;
      var lineThick = Math.max(1, fontSize * 0.07);
      ctx.beginPath();
      ctx.moveTo(lineLeft, lineY);
      ctx.lineTo(lineLeft + metricsW, lineY);
      ctx.lineCap = 'round';
      if (styleMode === 'fill_stroke') {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lineThick + strokeW * 1.4;
        ctx.stroke();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = fillColor;
        ctx.lineWidth = lineThick;
        ctx.stroke();
      } else {
        ctx.strokeStyle = styleMode === 'stroke' ? strokeColor : fillColor;
        ctx.lineWidth = lineThick;
        ctx.stroke();
      }
    }
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    var rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.arcTo(x + w, y, x + w, y + rad, rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    ctx.lineTo(x + rad, y + h);
    ctx.arcTo(x, y + h, x, y + h - rad, rad);
    ctx.lineTo(x, y + rad);
    ctx.arcTo(x, y, x + rad, y, rad);
    ctx.closePath();
  }

  function drawWatermarkLayerToContext(ctx, visW, visH, scale, wmState, logoImg) {
    ctx.clearRect(0, 0, Math.round(visW * scale), Math.round(visH * scale));
    if (!wmState.enabled) return;

    var isLogo = wmState.mode === 'logo';
    if (isLogo) {
      if (!logoImg || !logoImg.naturalWidth || !logoImg.naturalHeight) return;
    } else {
      if (!String(wmState.text || '').trim()) return;
    }

    var alpha = Math.max(0.05, Math.min(1, (Number(wmState.opacity) || 28) / 100));
    var rotRad = ((Number(wmState.rotation) || 0) * Math.PI) / 180;

    ctx.save();
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    var itemW = 100;
    var itemH = 40;
    var fontSize = Math.max(12, Math.min(140, Number(wmState.fontSize) || 44));
    var textVal = String(wmState.text || '');
    var hasAr = containsArabicChars(textVal);
    var measuredW = 0;

    if (isLogo) {
      var pct = Math.max(10, Math.min(100, Number(wmState.logoScale) || 32)) / 100;
      itemW = Math.max(16, visW * pct);
      var ratio = logoImg.naturalHeight / Math.max(1, logoImg.naturalWidth);
      itemH = Math.max(10, itemW * ratio);
    } else {
      ctx.font = buildCanvasFontString(wmState.fontId, fontSize, wmState.bold !== false, Boolean(wmState.italic));
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.direction = hasAr ? 'rtl' : 'ltr';
      var metrics = ctx.measureText(textVal);
      measuredW = Math.max(fontSize * 0.6, metrics.width);
      itemW = measuredW + (wmState.styleMode && wmState.styleMode !== 'fill' ? (Number(wmState.strokeWidth) || 2) * 2 : 0);
      itemH = fontSize * 1.25;
    }

    function drawStampAt(cx, cy) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotRad);
      if (isLogo) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(logoImg, -itemW / 2, -itemH / 2, itemW, itemH);
      } else {
        drawStyledTextAt(ctx, textVal, 0, 0, measuredW, fontSize, {
          styleMode: wmState.styleMode,
          color: wmState.color,
          strokeColor: wmState.strokeColor,
          strokeWidth: wmState.strokeWidth,
          shadow: wmState.shadow,
          underline: wmState.underline
        });
      }
      ctx.restore();
    }

    if (wmState.place === 'tile') {
      var gap = Math.max(20, Math.min(240, Number(wmState.tileGap) || 90));
      var cosA = Math.abs(Math.cos(rotRad));
      var sinA = Math.abs(Math.sin(rotRad));
      var rotW = itemW * cosA + itemH * sinA;
      var rotH = itemW * sinA + itemH * cosA;
      var stepX = Math.max(36, Math.min(rotW, itemW * 1.15) + gap);
      var stepY = Math.max(36, Math.min(rotH, itemH * 1.35) + gap);
      var startX = -stepX;
      var endX = visW + stepX * 1.5;
      var startY = -stepY;
      var endY = visH + stepY * 1.5;
      var rowIdx = 0;

      for (var y = startY; y <= endY; y += stepY) {
        var stagger = (rowIdx % 2 === 1) ? (stepX * 0.5) : 0;
        for (var x = startX + stagger; x <= endX; x += stepX) {
          drawStampAt(x, y);
        }
        rowIdx++;
      }
    } else {
      var padX = Math.max(18, visW * 0.055);
      var padY = Math.max(18, visH * 0.055);
      var cosS = Math.abs(Math.cos(rotRad));
      var sinS = Math.abs(Math.sin(rotRad));
      var boxW = Math.min(visW * 0.86, itemW * cosS + itemH * sinS);
      var boxH = Math.min(visH * 0.86, itemW * sinS + itemH * cosS);

      var pos = wmState.pos || 'mc';
      var vPart = pos.charAt(0); // t, m, b
      var hPart = pos.charAt(1); // l, c, r

      var cx = visW / 2;
      if (hPart === 'l') cx = padX + boxW / 2;
      else if (hPart === 'r') cx = visW - padX - boxW / 2;

      var cy = visH / 2;
      if (vPart === 't') cy = padY + boxH / 2;
      else if (vPart === 'b') cy = visH - padY - boxH / 2;

      drawStampAt(cx, cy);
    }

    ctx.restore();
  }

  function computeNumberMetricsLayout(ctx, pageIndex, visW, visH, numState) {
    var info = getPageNumberInfo(pageIndex);
    if (!info.visible || !info.text) return null;

    var fontSize = Math.max(8, Math.min(36, Number(numState.fontSize) || 12));
    var margin = Math.max(10, Math.min(72, Number(numState.margin) || 24));
    var hasAr = containsArabicChars(info.text);
    var isBold = numState.bold !== false;
    var isItalic = Boolean(numState.italic);
    var hasBadge = Boolean(numState.badgeEnabled);
    var hasShadow = Boolean(numState.shadow);
    var strokeExtra = (numState.styleMode && numState.styleMode !== 'fill') ? (Number(numState.strokeWidth) || 1.5) : 0;
    var shadowExtra = hasShadow ? Math.ceil(fontSize * 0.25) : 0;

    ctx.font = buildCanvasFontString(numState.fontId, fontSize, isBold, isItalic);
    ctx.direction = hasAr ? 'rtl' : 'ltr';
    var measured = ctx.measureText(info.text);
    var textW = Math.max(fontSize * 0.6, measured.width);
    var textH = fontSize * 1.25;

    var padX = hasBadge ? Math.max(7, fontSize * 0.68) : fontSize * 0.42;
    var padY = hasBadge ? Math.max(3, fontSize * 0.34) : fontSize * 0.28;
    var pillW = textW + padX * 2 + strokeExtra * 2;
    var pillH = textH + padY * 2 + strokeExtra * 2;

    var pos = numState.pos || 'bc';
    var vPart = 'b';
    var hPart = 'c';
    if (pos === 'mirror_top' || pos === 'mirror_bottom') {
      vPart = pos === 'mirror_top' ? 't' : 'b';
      var isOddPage = (pageIndex % 2) === 0;
      var isRtlBook = /^ar_/.test(numState.format || '');
      if (isRtlBook) {
        hPart = isOddPage ? 'l' : 'r';
      } else {
        hPart = isOddPage ? 'r' : 'l';
      }
    } else {
      vPart = pos.charAt(0) === 't' ? 't' : 'b';
      hPart = pos.charAt(1) || 'c';
    }

    var boxW = Math.min(visW, pillW + shadowExtra * 2);
    var boxH = Math.min(visH, pillH + shadowExtra * 2);

    var vx = 0;
    if (hPart === 'l') vx = margin - shadowExtra;
    else if (hPart === 'r') vx = visW - margin - boxW + shadowExtra;
    else vx = (visW - boxW) / 2;

    // vy from PDF bottom (0..visH)
    var vy = 0;
    if (vPart === 't') vy = visH - margin - boxH + shadowExtra;
    else vy = margin - shadowExtra;

    vx = Math.max(0, Math.min(visW - boxW, vx));
    vy = Math.max(0, Math.min(visH - boxH, vy));

    return {
      text: info.text,
      fontId: numState.fontId,
      bold: isBold,
      italic: isItalic,
      underline: Boolean(numState.underline),
      fontSize: fontSize,
      color: validateHexColor(numState.color, '#334155'),
      styleMode: numState.styleMode || 'fill',
      strokeColor: validateHexColor(numState.strokeColor, '#ffffff'),
      strokeWidth: Number(numState.strokeWidth) || 1.5,
      shadow: hasShadow,
      badgeEnabled: hasBadge,
      badgeColor: validateHexColor(numState.badgeColor, '#0f172a'),
      badgeOpacity: Number(numState.badgeOpacity) || 85,
      hasAr: hasAr,
      hPart: hPart,
      vPart: vPart,
      margin: margin,
      textW: textW,
      pillW: pillW,
      pillH: pillH,
      vx: vx,
      vy: vy,
      boxW: boxW,
      boxH: boxH
    };
  }

  function renderStyledPageNumber(ctx, layout, centerX, centerY) {
    ctx.save();
    if (layout.badgeEnabled) {
      if (layout.shadow) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.34)';
        ctx.shadowBlur = Math.max(2, layout.fontSize * 0.22);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.max(1, layout.fontSize * 0.08);
      }
      ctx.fillStyle = hexToRgba(layout.badgeColor, layout.badgeOpacity / 100);
      drawRoundedRectPath(
        ctx,
        centerX - layout.pillW / 2,
        centerY - layout.pillH / 2,
        layout.pillW,
        layout.pillH,
        layout.pillH / 2
      );
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }

    ctx.font = buildCanvasFontString(layout.fontId, layout.fontSize, layout.bold, layout.italic);
    ctx.direction = layout.hasAr ? 'rtl' : 'ltr';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    drawStyledTextAt(ctx, layout.text, centerX, centerY, layout.textW, layout.fontSize, {
      styleMode: layout.styleMode,
      color: layout.color,
      strokeColor: layout.strokeColor,
      strokeWidth: layout.strokeWidth,
      shadow: layout.shadow && !layout.badgeEnabled,
      underline: layout.underline
    });
    ctx.restore();
  }

  function drawPageNumberLayerToContext(ctx, pageIndex, visW, visH, scale, numState) {
    ctx.clearRect(0, 0, Math.round(visW * scale), Math.round(visH * scale));
    if (!numState.enabled) return;

    ctx.save();
    ctx.scale(scale, scale);
    var layout = computeNumberMetricsLayout(ctx, pageIndex, visW, visH, numState);
    if (!layout) {
      ctx.restore();
      return;
    }

    var centerX = layout.vx + layout.boxW / 2;
    var centerY = (visH - layout.vy) - layout.boxH / 2;
    renderStyledPageNumber(ctx, layout, centerX, centerY);
    ctx.restore();
  }

  /* ----- 60fps Overlay Redraw Coalescer ----- */
  function redrawCardOverlay(uid) {
    var rec = cardMap.get(uid);
    var idx = getPageIndexByUid(uid);
    if (!rec || idx === -1 || !rec.hasBaseRender) return;

    var canvasW = rec.canvas.width;
    var canvasH = rec.canvas.height;
    if (!canvasW || !canvasH) return;

    if (rec.overlayWm.width !== canvasW || rec.overlayWm.height !== canvasH) {
      rec.overlayWm.width = canvasW;
      rec.overlayWm.height = canvasH;
    }
    if (rec.overlayNum.width !== canvasW || rec.overlayNum.height !== canvasH) {
      rec.overlayNum.width = canvasW;
      rec.overlayNum.height = canvasH;
    }

    rec.overlayWm.classList.toggle('is-behind', state.wm.layer === 'behind');

    var included = isPageIncluded(uid);
    var wmCtx = rec.overlayWm.getContext('2d');
    var numCtx = rec.overlayNum.getContext('2d');
    if (!included) {
      wmCtx.clearRect(0, 0, canvasW, canvasH);
      numCtx.clearRect(0, 0, canvasW, canvasH);
      return;
    }

    var scale = canvasW / Math.max(1, rec.visW);
    drawWatermarkLayerToContext(wmCtx, rec.visW, rec.visH, scale, state.wm, activeLogoObj);
    drawPageNumberLayerToContext(numCtx, idx, rec.visW, rec.visH, scale, state.num);
  }

  function redrawModalOverlay() {
    if (state.modalUid === null || !dom.modal.classList.contains('is-open')) return;
    var idx = getPageIndexByUid(state.modalUid);
    if (idx === -1) return;

    var cw = dom.modalCanvas.width;
    var ch = dom.modalCanvas.height;
    if (!cw || !ch) return;

    if (dom.modalOverlayWm.width !== cw || dom.modalOverlayWm.height !== ch) {
      dom.modalOverlayWm.width = cw;
      dom.modalOverlayWm.height = ch;
    }
    if (dom.modalOverlayNum.width !== cw || dom.modalOverlayNum.height !== ch) {
      dom.modalOverlayNum.width = cw;
      dom.modalOverlayNum.height = ch;
    }

    dom.modalOverlayWm.classList.toggle('is-behind', state.wm.layer === 'behind');

    var included = isPageIncluded(state.modalUid);
    var wmCtx = dom.modalOverlayWm.getContext('2d');
    var numCtx = dom.modalOverlayNum.getContext('2d');
    if (!included) {
      wmCtx.clearRect(0, 0, cw, ch);
      numCtx.clearRect(0, 0, cw, ch);
      return;
    }

    var scale = cw / Math.max(1, modalVisW);
    drawWatermarkLayerToContext(wmCtx, modalVisW, modalVisH, scale, state.wm, activeLogoObj);
    drawPageNumberLayerToContext(numCtx, idx, modalVisW, modalVisH, scale, state.num);
  }

  function flushOverlayRedraw() {
    overlayRafId = 0;
    cardMap.forEach(function (rec, uid) {
      if (rec.hasBaseRender) {
        redrawCardOverlay(uid);
      }
    });
    redrawModalOverlay();
  }

  function scheduleOverlayRedraw() {
    if (overlayRafId) return;
    overlayRafId = requestAnimationFrame(flushOverlayRedraw);
  }

  /* ----- Logo Image Validation, SVG Sanitization & Hydration ----- */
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

  function isValidLogoCandidate(file) {
    if (!file) return false;
    var extOk = /\.(png|jpe?g|webp|bmp|gif|svg)$/i.test(file.name || '');
    var mime = resolveImageMime(file);
    return extOk && Boolean(ALLOWED_IMAGE_MIMES[mime]);
  }

  function decodeLogoBlob(blob) {
    return new Promise(function (resolve, reject) {
      var url = trackObjectUrl(blob);
      var img = new Image();
      img.onload = function () {
        releaseObjectUrl(url);
        var nw = img.naturalWidth || img.width || 0;
        var nh = img.naturalHeight || img.height || 0;
        if (!nw || !nh || nw > MAX_IMAGE_DIM || nh > MAX_IMAGE_DIM) {
          reject(new Error('DIMS_LIMIT'));
          return;
        }
        resolve(img);
      };
      img.onerror = function () {
        releaseObjectUrl(url);
        reject(new Error('DECODE_ERR'));
      };
      img.src = url;
    });
  }

  async function hydrateActiveLogoFromBlob(blob) {
    activeLogoObj = null;
    zeroCanvas(dom.logoPreviewCanvas);
    if (!blob) {
      updateLogoCardUi();
      return;
    }
    try {
      var img = await decodeLogoBlob(blob);
      activeLogoObj = img;
      drawLogoMiniPreview(img);
    } catch (_e) {
      activeLogoObj = null;
    }
    updateLogoCardUi();
  }

  function drawLogoMiniPreview(img) {
    if (!dom.logoPreviewCanvas || !img) return;
    var maxSide = 88;
    var scale = Math.min(maxSide / Math.max(1, img.naturalWidth), maxSide / Math.max(1, img.naturalHeight));
    var w = Math.max(1, Math.round(img.naturalWidth * scale));
    var h = Math.max(1, Math.round(img.naturalHeight * scale));
    dom.logoPreviewCanvas.width = w;
    dom.logoPreviewCanvas.height = h;
    var ctx = dom.logoPreviewCanvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
  }

  function updateLogoCardUi() {
    var hasLogo = Boolean(activeLogoObj && state.wm.logoBlob);
    dom.logoDrop.classList.toggle('hide', hasLogo);
    dom.logoCard.classList.toggle('hide', !hasLogo);
    if (hasLogo) {
      dom.logoName.textContent = state.wm.logoName || 'logo';
      dom.logoName.title = state.wm.logoName || 'logo';
      dom.logoMeta.textContent = state.wm.logoW + ' × ' + state.wm.logoH + ' px';
    }
  }

  async function handleLogoFile(file) {
    if (!file || state.isBusy) return;
    if (!isValidLogoCandidate(file)) {
      showToast(tr('pdf_ic_err_img_type', 'Only PNG, JPG, WebP, BMP, GIF, and SVG images are supported.'), 'err');
      return;
    }
    if (file.size <= 0 || file.size > MAX_LOGO_BYTES) {
      showToast(tr('pwm_err_logo_size', 'Logo image must be under 25 MB.'), 'err');
      return;
    }

    var mime = resolveImageMime(file);
    var safeBlob = file;
    if (mime === 'image/svg+xml') {
      try {
        safeBlob = await sanitizeSvgFileToBlob(file);
      } catch (_svgErr) {
        showToast(tr('pdf_ic_err_svg', 'Rejected invalid or unsafe SVG file: ') + sanitizeFilename(file.name, 'logo'), 'err');
        return;
      }
    }

    try {
      var img = await decodeLogoBlob(safeBlob);
      pushUndo();
      activeLogoObj = img;
      state.wm.logoBlob = safeBlob;
      state.wm.logoName = sanitizeFilename(file.name, 'logo') + (mime === 'image/svg+xml' ? '.svg' : '');
      state.wm.logoW = img.naturalWidth;
      state.wm.logoH = img.naturalHeight;
      state.wm.mode = 'logo';
      state.wm.enabled = true;
      drawLogoMiniPreview(img);
      syncControlsFromState();
      updateDynamicCounters();
      scheduleOverlayRedraw();
      showToast(tr('pwm_logo_loaded', 'Watermark logo loaded locally.'), 'ok');
    } catch (err) {
      if (err && err.message === 'DIMS_LIMIT') {
        showToast(tr('pdf_ic_err_img_dims', 'Image exceeds maximum 12000×12000px limit: ') + sanitizeFilename(file.name, 'logo'), 'err');
      } else {
        showToast(tr('pdf_ic_err_img_corrupt', 'Could not decode image: ') + sanitizeFilename(file.name, 'logo'), 'err');
      }
    } finally {
      if (dom.logoInput) dom.logoInput.value = '';
    }
  }

  function clearLogoWatermark() {
    if (!state.wm.logoBlob) return;
    pushUndo();
    activeLogoObj = null;
    state.wm.logoBlob = null;
    state.wm.logoName = '';
    state.wm.logoW = 0;
    state.wm.logoH = 0;
    zeroCanvas(dom.logoPreviewCanvas);
    updateLogoCardUi();
    updateDynamicCounters();
    scheduleOverlayRedraw();
  }

  /* ----- PDF Validation & Loading ----- */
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

  async function addPdfFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var incoming = Array.prototype.slice.call(fileList);
    var runningTotal = getTotalPdfBytes();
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
        if (runningTotal + file.size > MAX_PDF_TOTAL_BYTES) {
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

        // Validate unencrypted PDF assembly capability early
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
          var loadingTask = pdfjsLib.getDocument(getPdfJsDocumentOptions(bytes.slice()));
          pdfjsDoc = await loadingTask.promise;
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
          var pageUid = nextPageUid++;
          state.pages.push({
            uid: pageUid,
            fileId: fileId,
            fileNum: fileId,
            fileName: cleanName,
            color: color,
            srcPageIndex: p
          });
          if (!state.focusedUid) state.focusedUid = pageUid;
          addedPagesCount++;
        }

        if (state.files.length === 1 && addedFilesCount === 0) {
          var baseStem = sanitizeFilename(file.name, 'watermarked-document');
          dom.inpOutName.value = baseStem + '-watermarked';
        }

        runningTotal += file.size;
        addedFilesCount++;
      }

      if (addedFilesCount > 0) {
        applyTargetRuleToExclusions(state.target.mode, state.target.rangeText);
        syncCustomRangeFromExclusions();
        syncControlsFromState();
        syncGridDom();
        updateCardStates();
        updateDynamicCounters();
        showToast(addedPagesCount + ' ' + tr('pdf_ms_pages_added', 'pages loaded locally.'), 'ok');
      }
      if (skippedLimit) {
        showToast(tr('pdf_ms_err_size', 'Cannot add this file because it exceeds the maximum browser workspace limit (100 MB total).'), 'err');
      }
    } finally {
      setBusy(false);
      if (dom.fileInput) dom.fileInput.value = '';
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
      try { thumbObserver.unobserve(rec.wrap); } catch (_e) {}
    }
    zeroCanvas(rec.canvas);
    zeroCanvas(rec.overlayWm);
    zeroCanvas(rec.overlayNum);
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

    cardMap.forEach(function (rec) {
      releaseCardResources(rec);
      if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
    });
    cardMap.clear();

    for (var i = 0; i < state.files.length; i++) {
      var f = state.files[i];
      if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
        try { f.pdfjsDoc.destroy(); } catch (_e) {}
      }
      f.pdfjsDoc = null;
      f.bytes = null;
    }

    state.files = [];
    state.pages = [];
    state.excludedUids.clear();
    state.focusedUid = null;
    state.undoStack = [];
    state.redoStack = [];
    dom.inpOutName.value = 'watermarked-document';

    syncGridDom();
    updateCardStates();
    updateDynamicCounters();
  }

  /* ----- Lazy Page Base Rendering + Immediate Overlay ----- */
  function clearBackgroundThumbFallback() {
    if (bgFallbackTimer) {
      clearTimeout(bgFallbackTimer);
      bgFallbackTimer = null;
    }
  }

  function scheduleBackgroundThumbFallback() {
    clearBackgroundThumbFallback();
    if (!state.pages.length) return;
    var hasIdle = typeof window.requestIdleCallback === 'function';
    bgFallbackTimer = setTimeout(function () {
      bgFallbackTimer = null;
      var nextUid = null;
      for (var i = 0; i < state.pages.length; i++) {
        var uid = state.pages[i].uid;
        var rec = cardMap.get(uid);
        if (rec && rec.renderedKey !== String(state.zoom)) {
          nextUid = uid;
          break;
        }
      }
      if (nextUid !== null) enqueueThumbRender(nextUid, false);
    }, hasIdle ? 180 : 90);
  }

  function scanVisibleThumbnails() {
    scrollScanRaf = 0;
    if (!state.pages.length) return;
    var isMobile = isMobileViewport();
    var containerRect = (!isMobile && dom.gridScroll)
      ? dom.gridScroll.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight || 900 };
    var minTop = containerRect.top - 520;
    var maxBot = containerRect.bottom + 520;

    for (var i = 0; i < state.pages.length; i++) {
      var item = state.pages[i];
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
    if (!rec || getPageIndexByUid(uid) === -1) return;
    var desiredKey = String(state.zoom);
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
    if (activeRenders === 0 && renderQueue.length === 0 && state.pages.length > 0) {
      scheduleBackgroundThumbFallback();
    }
  }

  async function renderCardThumbnail(uid) {
    var rec = cardMap.get(uid);
    var idx = getPageIndexByUid(uid);
    if (!rec || idx === -1) return;

    var item = state.pages[idx];
    var desiredKey = String(state.zoom);
    if (rec.renderedKey === desiredKey) return;

    if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
      try { rec.renderTask.cancel(); } catch (_e) {}
      rec.renderTask = null;
    }

    activeRenders++;
    try {
      var fileRec = getFileById(item.fileId);
      if (!fileRec || !fileRec.pdfjsDoc) return;

      var pdfPage = await fileRec.pdfjsDoc.getPage(item.srcPageIndex + 1);
      var currentRec = cardMap.get(uid);
      if (!currentRec) return;

      var baseVp = pdfPage.getViewport({ scale: 1 });
      currentRec.visW = baseVp.width;
      currentRec.visH = baseVp.height;
      var pageAr = Math.max(0.2, baseVp.width / Math.max(1, baseVp.height));
      currentRec.stage.style.setProperty('--page-ar', pageAr.toFixed(4));
      currentRec.stage.classList.toggle('is-wide', pageAr > 0.75);

      var targetWidth = THUMB_TARGET_WIDTHS[state.zoom] || 280;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var scale = (targetWidth * dpr) / Math.max(1, baseVp.width);
      var viewport = pdfPage.getViewport({ scale: scale });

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
      currentRec.hasBaseRender = true;
      currentRec.wrap.classList.add('is-rendered');

      redrawCardOverlay(uid);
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
  function createCardElement(item) {
    var card = document.createElement('div');
    card.className = 'pwm-card';
    card.setAttribute('role', 'listitem');
    card.dataset.uid = String(item.uid);

    // Header
    var head = document.createElement('div');
    head.className = 'pwm-card-head';

    var seqEl = document.createElement('span');
    seqEl.className = 'pwm-card-seq';
    seqEl.textContent = '#1';

    var fileTag = document.createElement('span');
    fileTag.className = 'pwm-file-tag';
    fileTag.style.setProperty('--file-fg', item.color.fg);
    fileTag.style.setProperty('--file-bg', item.color.bg);
    fileTag.title = item.fileName + ' · p.' + (item.srcPageIndex + 1);
    fileTag.textContent = tr('pdf_ms_file_short', 'File') + ' ' + item.fileNum + ' · p.' + (item.srcPageIndex + 1);

    var incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'pwm-inc-btn';
    incBtn.setAttribute('aria-label', tr('pwm_toggle_page_incl', 'Include or skip page'));
    incBtn.title = tr('pwm_toggle_page_incl', 'Include or skip page');
    incBtn.appendChild(createSvgIcon(ICONS.check, 14));
    incBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      togglePageIncluded(item.uid);
    });

    head.appendChild(seqEl);
    head.appendChild(fileTag);
    head.appendChild(incBtn);
    card.appendChild(head);

    // Thumbnail stage with stacked base + watermark + numbering canvases
    var wrap = document.createElement('div');
    wrap.className = 'pwm-thumb-wrap';
    wrap.dataset.uid = String(item.uid);

    var placeholder = document.createElement('div');
    placeholder.className = 'pwm-thumb-placeholder';

    var stage = document.createElement('div');
    stage.className = 'pwm-page-stage';

    var canvas = document.createElement('canvas');
    canvas.className = 'pwm-thumb-canvas';

    var overlayWm = document.createElement('canvas');
    overlayWm.className = 'pwm-overlay-wm';

    var overlayNum = document.createElement('canvas');
    overlayNum.className = 'pwm-overlay-num';

    stage.appendChild(canvas);
    stage.appendChild(overlayWm);
    stage.appendChild(overlayNum);

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'pwm-zoom-btn';
    zoomBtn.setAttribute('aria-label', tr('pdf_ms_preview_page', 'Zoom preview'));
    zoomBtn.title = tr('pdf_ms_preview_page', 'Zoom preview');
    zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 15));
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPreviewModal(item.uid);
    });

    var exclBadge = document.createElement('span');
    exclBadge.className = 'pwm-excl-badge hide';
    exclBadge.textContent = tr('pwm_skipped_badge', 'Skipped');

    wrap.appendChild(placeholder);
    wrap.appendChild(stage);
    wrap.appendChild(zoomBtn);
    wrap.appendChild(exclBadge);
    card.appendChild(wrap);

    // Footer status strip
    var foot = document.createElement('div');
    foot.className = 'pwm-card-foot';

    var statusEl = document.createElement('span');
    statusEl.className = 'pwm-card-status';

    var numPrevEl = document.createElement('span');
    numPrevEl.className = 'pwm-card-num-preview';

    foot.appendChild(statusEl);
    foot.appendChild(numPrevEl);
    card.appendChild(foot);

    card.addEventListener('click', function () {
      togglePageIncluded(item.uid);
    });

    var rec = {
      el: card,
      wrap: wrap,
      stage: stage,
      canvas: canvas,
      overlayWm: overlayWm,
      overlayNum: overlayNum,
      seqEl: seqEl,
      fileTag: fileTag,
      incBtn: incBtn,
      exclBadge: exclBadge,
      statusEl: statusEl,
      numPrevEl: numPrevEl,
      renderedKey: '',
      renderTask: null,
      hasBaseRender: false,
      visW: 595.28,
      visH: 841.89,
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

  function syncGridDom() {
    var activeUids = new Set(state.pages.map(function (p) { return p.uid; }));
    cardMap.forEach(function (rec, uid) {
      if (!activeUids.has(uid)) {
        releaseCardResources(rec);
        if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
        cardMap.delete(uid);
      }
    });

    if (!state.pages.length) {
      dom.dropzone.classList.remove('hide');
      dom.gridScroll.classList.add('hide');
      return;
    }

    dom.dropzone.classList.add('hide');
    dom.gridScroll.classList.remove('hide');

    for (var i = 0; i < state.pages.length; i++) {
      var item = state.pages[i];
      var rec = cardMap.get(item.uid);
      if (!rec) {
        rec = createCardElement(item);
      }
      var desiredChild = dom.grid.children[i];
      if (desiredChild !== rec.el) {
        dom.grid.insertBefore(rec.el, desiredChild || null);
      }
      rec.seqEl.textContent = '#' + (i + 1);
      rec.fileTag.textContent = tr('pdf_ms_file_short', 'File') + ' ' + item.fileNum + ' · p.' + (item.srcPageIndex + 1);

      if (rec.renderedKey !== String(state.zoom)) {
        rec.wrap.classList.remove('is-rendered');
        if (rec.visible) {
          enqueueThumbRender(item.uid, true);
        }
      }
    }

    requestScrollScan();
    scheduleBackgroundThumbFallback();
  }

  function updateCardStates() {
    for (var i = 0; i < state.pages.length; i++) {
      var item = state.pages[i];
      var rec = cardMap.get(item.uid);
      if (!rec) continue;

      var included = isPageIncluded(item.uid);
      rec.el.classList.toggle('is-excluded', !included);
      rec.el.classList.toggle('is-focused', state.focusedUid === item.uid);
      rec.exclBadge.classList.toggle('hide', included);
      rec.exclBadge.textContent = tr('pwm_skipped_badge', 'Skipped');

      if (!included) {
        rec.statusEl.textContent = tr('pwm_card_skipped', 'Original (No stamp)');
        rec.numPrevEl.textContent = '';
      } else if (!state.wm.enabled && !state.num.enabled) {
        rec.statusEl.textContent = tr('pwm_card_no_stamp', 'Included (Enable stamp)');
        rec.numPrevEl.textContent = '';
      } else {
        rec.statusEl.textContent = tr('pwm_card_will_stamp', 'Will stamp');
        var numInfo = getPageNumberInfo(i);
        rec.numPrevEl.textContent = numInfo.visible ? numInfo.text : '';
      }
    }
  }

  function togglePageIncluded(uid) {
    if (state.isBusy || getPageIndexByUid(uid) === -1) return;
    pushUndo();
    if (state.excludedUids.has(uid)) {
      state.excludedUids.delete(uid);
    } else {
      state.excludedUids.add(uid);
    }
    state.focusedUid = uid;
    if (state.target.mode !== 'custom') {
      state.target.mode = 'custom';
    }
    syncCustomRangeFromExclusions();
    syncControlsFromState();
    updateCardStates();
    updateDynamicCounters();
    scheduleOverlayRedraw();
  }

  function includeAllPages() {
    if (state.isBusy || !state.pages.length) return;
    pushUndo();
    state.target.mode = 'all';
    state.target.rangeText = '';
    state.excludedUids.clear();
    syncControlsFromState();
    updateCardStates();
    updateDynamicCounters();
    scheduleOverlayRedraw();
  }

  /* ----- Dynamic Counters, Tabs & Control Synchronization ----- */
  function updateHistoryButtons() {
    var canUndo = state.undoStack.length > 0 && !state.isBusy;
    var canRedo = state.redoStack.length > 0 && !state.isBusy;
    dom.btnUndo.disabled = !canUndo;
    dom.btnRedo.disabled = !canRedo;
    dom.mobUndo.disabled = !canUndo;
    if (dom.inlineUndo) dom.inlineUndo.disabled = !canUndo;
  }

  function syncControlsFromState() {
    // Watermark pane
    dom.chkWmEnabled.checked = state.wm.enabled;
    dom.wmControlsWrap.classList.toggle('is-dimmed', !state.wm.enabled);
    dom.wmTabDot.classList.toggle('is-on', state.wm.enabled);

    dom.wmModeBtns.forEach(function (btn) {
      var active = btn.dataset.pwmWmmode === state.wm.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    dom.wmTextBox.classList.toggle('hide', state.wm.mode !== 'text');
    dom.wmLogoBox.classList.toggle('hide', state.wm.mode !== 'logo');

    if (dom.inpWmText.value !== state.wm.text) dom.inpWmText.value = state.wm.text;
    dom.selWmFont.value = state.wm.fontId;
    if (dom.btnWmBold) {
      dom.btnWmBold.classList.toggle('is-active', state.wm.bold !== false);
      dom.btnWmBold.setAttribute('aria-pressed', state.wm.bold !== false ? 'true' : 'false');
    }
    if (dom.btnWmItalic) {
      dom.btnWmItalic.classList.toggle('is-active', Boolean(state.wm.italic));
      dom.btnWmItalic.setAttribute('aria-pressed', state.wm.italic ? 'true' : 'false');
    }
    if (dom.btnWmUnderline) {
      dom.btnWmUnderline.classList.toggle('is-active', Boolean(state.wm.underline));
      dom.btnWmUnderline.setAttribute('aria-pressed', state.wm.underline ? 'true' : 'false');
    }
    dom.rngWmSize.value = String(state.wm.fontSize);
    dom.valWmSize.textContent = state.wm.fontSize + ' px';

    var safeWmCol = validateHexColor(state.wm.color, '#1a5fff');
    dom.inpWmColor.value = safeWmCol;
    dom.wmColorHex.textContent = safeWmCol.toUpperCase();
    var wmPresetHit = false;
    dom.wmSwatches.forEach(function (sw) {
      var hit = String(sw.dataset.pwmWswatch).toLowerCase() === safeWmCol;
      sw.classList.toggle('is-active', hit);
      if (hit) wmPresetHit = true;
    });
    if (dom.btnWmRainbow) dom.btnWmRainbow.classList.toggle('is-active', !wmPresetHit);

    if (dom.wmStyleBtns) {
      dom.wmStyleBtns.forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.pwmWmstyle === state.wm.styleMode);
      });
    }
    if (dom.wmStrokeBox) {
      dom.wmStrokeBox.classList.toggle('hide', state.wm.styleMode === 'fill');
    }
    var safeWmStrokeCol = validateHexColor(state.wm.strokeColor, '#ffffff');
    if (dom.inpWmStrokeColor) dom.inpWmStrokeColor.value = safeWmStrokeCol;
    if (dom.wmStrokeChip) dom.wmStrokeChip.style.background = safeWmStrokeCol;
    if (dom.wmStrokeHex) dom.wmStrokeHex.textContent = safeWmStrokeCol.toUpperCase();
    if (dom.rngWmStrokeW) dom.rngWmStrokeW.value = String(state.wm.strokeWidth);
    if (dom.valWmStrokeW) dom.valWmStrokeW.textContent = state.wm.strokeWidth + ' px';
    if (dom.chkWmShadow) dom.chkWmShadow.checked = Boolean(state.wm.shadow);

    updateLogoCardUi();
    dom.rngWmLogoScale.value = String(state.wm.logoScale);
    dom.valWmLogoScale.textContent = state.wm.logoScale + '%';

    dom.rngWmOpacity.value = String(state.wm.opacity);
    dom.valWmOpacity.textContent = state.wm.opacity + '%';

    dom.rngWmRot.value = String(state.wm.rotation);
    dom.valWmRot.textContent = state.wm.rotation + '°';
    dom.rotPresetBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', Number(btn.dataset.pwmRotpreset) === Number(state.wm.rotation));
    });

    dom.layerBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.pwmLayer === state.wm.layer);
    });
    dom.placeBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.pwmPlace === state.wm.place);
    });
    dom.wmSinglePosBox.classList.toggle('hide', state.wm.place !== 'single');
    dom.wmTileGapBox.classList.toggle('hide', state.wm.place !== 'tile');
    dom.wmPosBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.pwmWmpos === state.wm.pos);
    });
    dom.rngWmTileGap.value = String(state.wm.tileGap);
    dom.valWmTileGap.textContent = state.wm.tileGap + ' px';

    // Page Numbers pane
    dom.chkNumEnabled.checked = state.num.enabled;
    dom.numControlsWrap.classList.toggle('is-dimmed', !state.num.enabled);
    dom.numTabDot.classList.toggle('is-on', state.num.enabled);

    dom.numFmtBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.pwmNumfmt === state.num.format);
    });
    if (dom.inpNumPrefix.value !== state.num.prefix) dom.inpNumPrefix.value = state.num.prefix;
    if (dom.inpNumSuffix.value !== state.num.suffix) dom.inpNumSuffix.value = state.num.suffix;
    dom.numPosBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.pwmNumpos === state.num.pos);
    });
    dom.rngNumMargin.value = String(state.num.margin);
    dom.valNumMargin.textContent = state.num.margin + ' pt';
    dom.selNumFont.value = state.num.fontId;
    if (dom.btnNumBold) {
      dom.btnNumBold.classList.toggle('is-active', state.num.bold !== false);
      dom.btnNumBold.setAttribute('aria-pressed', state.num.bold !== false ? 'true' : 'false');
    }
    if (dom.btnNumItalic) {
      dom.btnNumItalic.classList.toggle('is-active', Boolean(state.num.italic));
      dom.btnNumItalic.setAttribute('aria-pressed', state.num.italic ? 'true' : 'false');
    }
    if (dom.btnNumUnderline) {
      dom.btnNumUnderline.classList.toggle('is-active', Boolean(state.num.underline));
      dom.btnNumUnderline.setAttribute('aria-pressed', state.num.underline ? 'true' : 'false');
    }
    dom.rngNumSize.value = String(state.num.fontSize);
    dom.valNumSize.textContent = state.num.fontSize + ' pt';

    var safeNumCol = validateHexColor(state.num.color, '#334155');
    dom.inpNumColor.value = safeNumCol;
    dom.numColorHex.textContent = safeNumCol.toUpperCase();
    var numPresetHit = false;
    dom.numSwatches.forEach(function (sw) {
      var hit = String(sw.dataset.pwmNswatch).toLowerCase() === safeNumCol;
      sw.classList.toggle('is-active', hit);
      if (hit) numPresetHit = true;
    });
    if (dom.btnNumRainbow) dom.btnNumRainbow.classList.toggle('is-active', !numPresetHit);

    if (dom.numStyleBtns) {
      dom.numStyleBtns.forEach(function (btn) {
        btn.classList.toggle('is-active', btn.dataset.pwmNumstyle === state.num.styleMode);
      });
    }
    if (dom.numStrokeBox) {
      dom.numStrokeBox.classList.toggle('hide', state.num.styleMode === 'fill');
    }
    var safeNumStrokeCol = validateHexColor(state.num.strokeColor, '#ffffff');
    if (dom.inpNumStrokeColor) dom.inpNumStrokeColor.value = safeNumStrokeCol;
    if (dom.numStrokeChip) dom.numStrokeChip.style.background = safeNumStrokeCol;
    if (dom.numStrokeHex) dom.numStrokeHex.textContent = safeNumStrokeCol.toUpperCase();
    if (dom.rngNumStrokeW) dom.rngNumStrokeW.value = String(state.num.strokeWidth);
    if (dom.valNumStrokeW) dom.valNumStrokeW.textContent = state.num.strokeWidth + ' pt';
    if (dom.chkNumShadow) dom.chkNumShadow.checked = Boolean(state.num.shadow);

    if (dom.chkNumBadge) dom.chkNumBadge.checked = Boolean(state.num.badgeEnabled);
    if (dom.numBadgeBox) dom.numBadgeBox.classList.toggle('hide', !state.num.badgeEnabled);
    var safeBadgeCol = validateHexColor(state.num.badgeColor, '#0f172a');
    if (dom.inpNumBadgeColor) dom.inpNumBadgeColor.value = safeBadgeCol;
    if (dom.numBadgeChip) dom.numBadgeChip.style.background = safeBadgeCol;
    if (dom.numBadgeHex) dom.numBadgeHex.textContent = safeBadgeCol.toUpperCase();
    if (dom.rngNumBadgeOpacity) dom.rngNumBadgeOpacity.value = String(state.num.badgeOpacity);
    if (dom.valNumBadgeOpacity) dom.valNumBadgeOpacity.textContent = state.num.badgeOpacity + '%';

    if (Number(dom.inpNumStart.value) !== Number(state.num.startFrom)) {
      dom.inpNumStart.value = String(state.num.startFrom);
    }
    dom.chkNumSkipCover.checked = Boolean(state.num.skipCover);

    // Target mode
    dom.targetBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.pwmTarget === state.target.mode);
    });
    if (dom.inpCustomRange && !isRangeEditing && dom.inpCustomRange.value !== state.target.rangeText) {
      dom.inpCustomRange.value = state.target.rangeText || '';
    }
  }

  function hasAnyStampReady() {
    var wmReady = state.wm.enabled && (
      (state.wm.mode === 'text' && String(state.wm.text || '').trim().length > 0) ||
      (state.wm.mode === 'logo' && Boolean(activeLogoObj && state.wm.logoBlob))
    );
    var numReady = state.num.enabled;
    return wmReady || numReady;
  }

  function updateDynamicCounters() {
    var fCount = state.files.length;
    var pCount = state.pages.length;
    var incCount = getIncludedPagesCount();
    var totalBytes = getTotalPdfBytes();

    var filesWord = isAr() ? 'ملفات' : (fCount === 1 ? 'file' : 'files');
    var pagesWord = isAr() ? 'صفحة' : (pCount === 1 ? 'page' : 'pages');
    dom.metaStats.textContent = fCount + ' ' + filesWord + ' · ' + pCount + ' ' + pagesWord + ' · ' + formatBytes(totalBytes);

    dom.targetCount.textContent = incCount + ' / ' + pCount;
    dom.btnClearAll.disabled = (!fCount && !pCount) || state.isBusy;
    if (dom.inlineInclAll) {
      dom.inlineInclAll.disabled = !pCount || incCount === pCount || state.isBusy;
    }

    var canExport = pCount > 0 && incCount > 0 && hasAnyStampReady() && !state.isBusy;
    dom.btnExport.disabled = !canExport;
    dom.mobDownload.disabled = !canExport;
    if (dom.topMobDownload) dom.topMobDownload.disabled = !canExport;

    dom.ctaLabel.textContent = tr('pwm_export_cta', 'Apply & Download PDF') + (pCount ? ' (' + incCount + ')' : '');

    if (dom.sheetTitle) {
      dom.sheetTitle.textContent = state.activeTab === 'numbers'
        ? tr('pwm_tab_num', 'Page Numbers')
        : tr('pwm_tab_wm', 'Watermark');
    }
    if (dom.btnSheetClose) {
      var closeLbl = tr('pdf_ms_sheet_close', 'Close panel');
      dom.btnSheetClose.setAttribute('aria-label', closeLbl);
      dom.btnSheetClose.title = closeLbl;
    }

    if (state.modalUid !== null && dom.modal.classList.contains('is-open')) {
      var mInc = isPageIncluded(state.modalUid);
      dom.btnModalToggleInclude.textContent = mInc
        ? tr('pwm_modal_skip_btn', 'Skip This Page')
        : tr('pwm_modal_incl_btn', 'Include Page');
      updateModalZoomControls();
    }

    updateHistoryButtons();
  }

  function setBusy(busy) {
    state.isBusy = Boolean(busy);
    dom.btnAddFiles.disabled = state.isBusy;
    dom.mobAdd.disabled = state.isBusy;
    if (dom.inlineAdd) dom.inlineAdd.disabled = state.isBusy;
    updateDynamicCounters();
    if (!state.isBusy && state.pages.length > 0) {
      requestScrollScan();
      scheduleBackgroundThumbFallback();
    }
  }

  function setExportProgress(show, done, total, label) {
    if (!dom.progressBox) return;
    dom.progressBox.classList.toggle('hide', !show);
    if (!show) {
      dom.progressFill.style.width = '0%';
      return;
    }
    var pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    dom.progressText.textContent = label || '';
    dom.progressFill.style.width = pct + '%';
  }

  /* ----- Full-Resolution Page Preview Modal (Unified 94vh) ----- */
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
    if (getPageIndexByUid(uid) === -1) return;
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
    if (dom.modalStage) {
      dom.modalStage.classList.remove('is-detail-zoom');
      dom.modalStage.style.width = '';
      dom.modalStage.style.height = '';
    }
    dom.modal.classList.remove('is-open');
    zeroCanvas(dom.modalCanvas);
    zeroCanvas(dom.modalOverlayWm);
    zeroCanvas(dom.modalOverlayNum);
  }

  async function renderModalPage() {
    if (state.modalUid === null) return;
    var idx = getPageIndexByUid(state.modalUid);
    if (idx === -1) {
      closePreviewModal();
      return;
    }
    var item = state.pages[idx];
    var fileRec = getFileById(item.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    dom.modalTitle.textContent = '#' + (idx + 1) + ' · ' + item.fileName + ' (p.' + (item.srcPageIndex + 1) + ')';
    dom.modalCounter.textContent = (idx + 1) + ' / ' + state.pages.length;
    dom.btnModalPrev.disabled = idx === 0;
    dom.btnModalNext.disabled = idx === state.pages.length - 1;
    updateDynamicCounters();

    if (modalRenderTask && typeof modalRenderTask.cancel === 'function') {
      try { modalRenderTask.cancel(); } catch (_e) {}
      modalRenderTask = null;
    }

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(item.srcPageIndex + 1);
      if (state.modalUid !== item.uid) return;
      var baseVp = pdfPage.getViewport({ scale: 1 });
      modalVisW = baseVp.width;
      modalVisH = baseVp.height;
      var modalAr = Math.max(0.2, baseVp.width / Math.max(1, baseVp.height));
      state.modalAspectRatio = modalAr;
      if (dom.modalStage) {
        dom.modalStage.style.setProperty('--page-ar', modalAr.toFixed(4));
      }
      layoutModalStage();
      updateModalZoomControls();

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var targetScale = 1.9 * dpr;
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
      redrawModalOverlay();
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Modal preview error:', err);
      }
    }
  }

  /* ----- PDF Export Engine (Watermark Cached Stamp + Compact Number Stamp) ----- */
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

  async function buildCachedWatermarkStamp(outDoc, visW, visH, wmState, logoImg) {
    var longest = Math.max(1, visW, visH);
    var scale = Math.min(3.0, Math.max(1.8, 2200 / longest));
    var pxW = Math.max(1, Math.round(visW * scale));
    var pxH = Math.max(1, Math.round(visH * scale));
    if (pxW * pxH > MAX_CANVAS_PIXELS) {
      var clamp = Math.sqrt(MAX_CANVAS_PIXELS / (pxW * pxH));
      scale *= clamp;
      pxW = Math.max(1, Math.round(visW * scale));
      pxH = Math.max(1, Math.round(visH * scale));
    }

    var tempCanvas = document.createElement('canvas');
    tempCanvas.width = pxW;
    tempCanvas.height = pxH;
    try {
      var ctx = tempCanvas.getContext('2d');
      drawWatermarkLayerToContext(ctx, visW, visH, scale, wmState, logoImg);
      var pngBytes = await canvasToPngBytes(tempCanvas);
      return await outDoc.embedPng(pngBytes);
    } finally {
      zeroCanvas(tempCanvas);
    }
  }

  async function buildCompactNumberStamp(outDoc, pageIndex, visW, visH, numState) {
    var measureCanvas = document.createElement('canvas');
    var layout = null;
    try {
      var mCtx = measureCanvas.getContext('2d');
      layout = computeNumberMetricsLayout(mCtx, pageIndex, visW, visH, numState);
    } finally {
      zeroCanvas(measureCanvas);
    }
    if (!layout) return null;

    var scale = 3.2;
    var pxW = Math.max(2, Math.round(layout.boxW * scale));
    var pxH = Math.max(2, Math.round(layout.boxH * scale));
    var tempCanvas = document.createElement('canvas');
    tempCanvas.width = pxW;
    tempCanvas.height = pxH;
    try {
      var ctx = tempCanvas.getContext('2d');
      ctx.save();
      ctx.scale(scale, scale);
      renderStyledPageNumber(ctx, layout, layout.boxW / 2, layout.boxH / 2);
      ctx.restore();

      var pngBytes = await canvasToPngBytes(tempCanvas);
      var img = await outDoc.embedPng(pngBytes);
      return { img: img, vx: layout.vx, vy: layout.vy, vw: layout.boxW, vh: layout.boxH };
    } finally {
      zeroCanvas(tempCanvas);
    }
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

  async function handleExportPdf() {
    if (!state.pages.length || state.isBusy) return;
    if (!hasAnyStampReady()) {
      showToast(tr('pwm_err_nothing_enabled', 'Enable Watermark or Page Numbers first.'), 'err');
      return;
    }
    if (!getIncludedPagesCount()) {
      showToast(tr('pwm_err_no_pages', 'Include at least one page to apply stamps.'), 'err');
      return;
    }

    var outName = sanitizeFilename(dom.inpOutName.value, 'watermarked-document') + '.pdf';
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

      // Copy all pages grouped/ordered cleanly into outDoc
      var totalCopied = 0;
      var wmCache = new Map();
      var wmCanRun = state.wm.enabled && (
        (state.wm.mode === 'text' && String(state.wm.text || '').trim().length > 0) ||
        (state.wm.mode === 'logo' && Boolean(activeLogoObj && state.wm.logoBlob))
      );
      var wmBlendMode = state.wm.layer === 'behind' ? BlendMode.Multiply : BlendMode.Normal;

      for (var i = 0; i < total; i++) {
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }
        setExportProgress(true, i, total, tr('pwm_exporting_prefix', 'Stamping page ') + (i + 1) + ' / ' + total + '...');
        await yieldUiThread();
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }

        var item = state.pages[i];
        var srcDoc = srcDocCache.get(item.fileId);
        var copiedPages = await outDoc.copyPages(srcDoc, [item.srcPageIndex]);
        var outPage = copiedPages[0];
        outDoc.addPage(outPage);
        totalCopied++;

        if (isPageIncluded(item.uid)) {
          var box = outPage.getCropBox() || outPage.getMediaBox();
          var pageRot = ((outPage.getRotation().angle % 360) + 360) % 360;
          var swap = pageRot === 90 || pageRot === 270;
          var visW = swap ? box.height : box.width;
          var visH = swap ? box.width : box.height;

          if (wmCanRun) {
            var dimKey = Math.round(visW * 10) + 'x' + Math.round(visH * 10);
            var embeddedWm = wmCache.get(dimKey);
            if (!embeddedWm) {
              embeddedWm = await buildCachedWatermarkStamp(outDoc, visW, visH, state.wm, activeLogoObj);
              wmCache.set(dimKey, embeddedWm);
            }
            var wmOpts = mapVisualRectToPdf(box, pageRot, 0, 0, visW, visH);
            wmOpts.blendMode = wmBlendMode;
            outPage.drawImage(embeddedWm, wmOpts);
          }

          if (state.num.enabled) {
            var numStamp = await buildCompactNumberStamp(outDoc, i, visW, visH, state.num);
            if (numStamp) {
              var numOpts = mapVisualRectToPdf(box, pageRot, numStamp.vx, numStamp.vy, numStamp.vw, numStamp.vh);
              numOpts.blendMode = BlendMode.Normal;
              outPage.drawImage(numStamp.img, numOpts);
            }
          }
        }

        setExportProgress(true, i + 1, total, tr('pwm_exporting_prefix', 'Stamping page ') + (i + 1) + ' / ' + total);
      }

      if (state.cancelExportRequested) {
        showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
        return;
      }

      if (totalCopied > 0) {
        setExportProgress(true, total, total, tr('pdf_ic_saving_pdf', 'Finalizing PDF document...'));
        await yieldUiThread();
        var pdfBytes = await outDoc.save();
        if (state.cancelExportRequested) {
          showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'err');
          return;
        }
        downloadBlob(new Blob([pdfBytes], { type: 'application/pdf' }), outName);
        showToast(tr('pdf_ms_export_ok', 'PDF exported locally!'), 'ok');
      }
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

  /* ----- Navigation, Mobile Sheet & Zoom ----- */
  function setMobileSheetOpen(open) {
    var shouldOpen = Boolean(open) && isMobileViewport();
    state.mobileSheetOpen = shouldOpen;
    if (dom.dock) dom.dock.classList.toggle('is-sheet-open', shouldOpen);
    document.body.classList.toggle('pwm-sheet-open', shouldOpen);
  }

  function switchTab(tabName) {
    var target = tabName === 'numbers' ? 'numbers' : 'watermark';
    if (isMobileViewport() && state.activeTab === target && state.mobileSheetOpen) {
      setMobileSheetOpen(false);
      return;
    }

    state.activeTab = target;
    dom.tabBtns.forEach(function (btn) {
      var active = btn.dataset.pwmTab === state.activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    dom.tabPanes.forEach(function (pane) {
      pane.classList.toggle('is-active', pane.dataset.pwmPane === state.activeTab);
    });

    if (isMobileViewport()) {
      setMobileSheetOpen(true);
    }
    updateDynamicCounters();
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
  function wireRangeSlider(rangeEl, onLive, onCommit) {
    var beforeSnap = null;
    rangeEl.addEventListener('pointerdown', function () {
      beforeSnap = cloneSnapshot();
    });
    rangeEl.addEventListener('input', function () {
      onLive(rangeEl.value);
      scheduleOverlayRedraw();
    });
    rangeEl.addEventListener('change', function () {
      if (beforeSnap) {
        state.undoStack.push(beforeSnap);
        if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
        state.redoStack = [];
        beforeSnap = null;
        updateHistoryButtons();
      } else {
        pushUndo();
      }
      if (onCommit) onCommit(rangeEl.value);
      updateDynamicCounters();
      scheduleOverlayRedraw();
    });
  }

  function wireEvents() {
    // PDF file inputs & drag/drop
    dom.btnAddFiles.addEventListener('click', function () { dom.fileInput.click(); });
    dom.mobAdd.addEventListener('click', function () { dom.fileInput.click(); });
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
        addPdfFiles(dom.fileInput.files);
      }
    });

    var dragDepth = 0;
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

    // Topbar actions
    dom.btnUndo.addEventListener('click', undo);
    dom.btnRedo.addEventListener('click', redo);
    dom.mobUndo.addEventListener('click', undo);
    if (dom.inlineUndo) dom.inlineUndo.addEventListener('click', undo);
    if (dom.inlineInclAll) dom.inlineInclAll.addEventListener('click', includeAllPages);
    dom.btnClearAll.addEventListener('click', clearWorkspace);

    dom.zoomSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-zoom]');
      if (btn) setThumbnailZoom(btn.dataset.zoom);
    });

    if (dom.gridScroll) dom.gridScroll.addEventListener('scroll', requestScrollScan, { passive: true });
    window.addEventListener('scroll', requestScrollScan, { passive: true });

    // Tabs & mobile drawer
    dom.tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.pwmTab);
      });
    });
    if (dom.btnSheetClose) {
      dom.btnSheetClose.addEventListener('click', function () {
        setMobileSheetOpen(false);
      });
    }

    // Watermark switch & mode
    dom.chkWmEnabled.addEventListener('change', function () {
      pushUndo();
      state.wm.enabled = Boolean(dom.chkWmEnabled.checked);
      syncControlsFromState();
      updateCardStates();
      updateDynamicCounters();
      scheduleOverlayRedraw();
    });

    dom.wmModeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var m = btn.dataset.pwmWmmode === 'logo' ? 'logo' : 'text';
        if (state.wm.mode === m) return;
        pushUndo();
        state.wm.mode = m;
        syncControlsFromState();
        updateDynamicCounters();
        scheduleOverlayRedraw();
      });
    });

    // Watermark text controls
    var textBefore = state.wm.text;
    dom.inpWmText.addEventListener('focus', function () { textBefore = state.wm.text; });
    dom.inpWmText.addEventListener('input', function () {
      state.wm.text = dom.inpWmText.value;
      updateDynamicCounters();
      scheduleOverlayRedraw();
    });
    dom.inpWmText.addEventListener('change', function () {
      if (dom.inpWmText.value !== textBefore) {
        var prev = textBefore;
        var curr = dom.inpWmText.value;
        state.wm.text = prev;
        pushUndo();
        state.wm.text = curr;
        textBefore = curr;
        updateHistoryButtons();
      }
    });

    dom.selWmFont.addEventListener('change', function () {
      pushUndo();
      state.wm.fontId = dom.selWmFont.value;
      ensureFontLoaded(getFontObj(state.wm.fontId));
      scheduleOverlayRedraw();
    });

    if (dom.btnWmBold) {
      dom.btnWmBold.addEventListener('click', function () {
        pushUndo();
        state.wm.bold = state.wm.bold === false;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }
    if (dom.btnWmItalic) {
      dom.btnWmItalic.addEventListener('click', function () {
        pushUndo();
        state.wm.italic = !state.wm.italic;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }
    if (dom.btnWmUnderline) {
      dom.btnWmUnderline.addEventListener('click', function () {
        pushUndo();
        state.wm.underline = !state.wm.underline;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }
    if (dom.btnWmSizeDec) {
      dom.btnWmSizeDec.addEventListener('click', function () {
        pushUndo();
        state.wm.fontSize = Math.max(12, Math.min(140, (Number(state.wm.fontSize) || 44) - 4));
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }
    if (dom.btnWmSizeInc) {
      dom.btnWmSizeInc.addEventListener('click', function () {
        pushUndo();
        state.wm.fontSize = Math.max(12, Math.min(140, (Number(state.wm.fontSize) || 44) + 4));
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }

    wireRangeSlider(dom.rngWmSize, function (v) {
      state.wm.fontSize = Math.max(12, Math.min(140, parseInt(v, 10) || 44));
      dom.valWmSize.textContent = state.wm.fontSize + ' px';
    });

    dom.rainbowBtns.forEach(function (rBtn) {
      rBtn.addEventListener('click', function () {
        var targetId = rBtn.dataset.pwmRainbowFor;
        var inp = targetId ? document.getElementById(targetId) : null;
        if (inp) inp.click();
      });
    });

    var wmColBefore = state.wm.color;
    dom.inpWmColor.addEventListener('pointerdown', function () { wmColBefore = state.wm.color; });
    dom.inpWmColor.addEventListener('input', function () {
      state.wm.color = validateHexColor(dom.inpWmColor.value, '#1a5fff');
      syncControlsFromState();
      scheduleOverlayRedraw();
    });
    dom.inpWmColor.addEventListener('change', function () {
      var next = validateHexColor(dom.inpWmColor.value, '#1a5fff');
      if (next !== wmColBefore) {
        state.wm.color = wmColBefore;
        pushUndo();
        state.wm.color = next;
        wmColBefore = next;
        syncControlsFromState();
        scheduleOverlayRedraw();
      }
    });
    dom.wmSwatches.forEach(function (sw) {
      sw.addEventListener('click', function () {
        var hex = validateHexColor(sw.dataset.pwmWswatch, '#1a5fff');
        if (state.wm.color === hex) return;
        pushUndo();
        state.wm.color = hex;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    });

    if (dom.wmStyleBtns) {
      dom.wmStyleBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.dataset.pwmWmstyle;
          if (!mode || state.wm.styleMode === mode) return;
          pushUndo();
          state.wm.styleMode = mode;
          syncControlsFromState();
          scheduleOverlayRedraw();
        });
      });
    }

    if (dom.inpWmStrokeColor) {
      var wmStrBefore = state.wm.strokeColor;
      dom.inpWmStrokeColor.addEventListener('pointerdown', function () { wmStrBefore = state.wm.strokeColor; });
      dom.inpWmStrokeColor.addEventListener('input', function () {
        state.wm.strokeColor = validateHexColor(dom.inpWmStrokeColor.value, '#ffffff');
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
      dom.inpWmStrokeColor.addEventListener('change', function () {
        var next = validateHexColor(dom.inpWmStrokeColor.value, '#ffffff');
        if (next !== wmStrBefore) {
          state.wm.strokeColor = wmStrBefore;
          pushUndo();
          state.wm.strokeColor = next;
          wmStrBefore = next;
          syncControlsFromState();
          scheduleOverlayRedraw();
        }
      });
    }
    if (dom.rngWmStrokeW) {
      wireRangeSlider(dom.rngWmStrokeW, function (v) {
        state.wm.strokeWidth = Math.max(1, Math.min(10, parseFloat(v) || 2));
        if (dom.valWmStrokeW) dom.valWmStrokeW.textContent = state.wm.strokeWidth + ' px';
      });
    }
    if (dom.chkWmShadow) {
      dom.chkWmShadow.addEventListener('change', function () {
        pushUndo();
        state.wm.shadow = Boolean(dom.chkWmShadow.checked);
        scheduleOverlayRedraw();
      });
    }

    // Logo upload controls
    dom.logoDrop.addEventListener('click', function () { dom.logoInput.click(); });
    dom.logoDrop.addEventListener('keydown', function (e) {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        dom.logoInput.click();
      }
    });
    dom.logoDrop.addEventListener('dragover', function (e) {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    dom.logoDrop.addEventListener('drop', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        handleLogoFile(e.dataTransfer.files[0]);
      }
    });
    dom.btnLogoReplace.addEventListener('click', function () { dom.logoInput.click(); });
    dom.btnLogoClear.addEventListener('click', clearLogoWatermark);
    dom.logoInput.addEventListener('change', function () {
      if (dom.logoInput.files && dom.logoInput.files.length) {
        handleLogoFile(dom.logoInput.files[0]);
      }
    });

    wireRangeSlider(dom.rngWmLogoScale, function (v) {
      state.wm.logoScale = Math.max(10, Math.min(100, parseInt(v, 10) || 32));
      dom.valWmLogoScale.textContent = state.wm.logoScale + '%';
    });

    // Shared watermark opacity, rotation, layer, placement
    wireRangeSlider(dom.rngWmOpacity, function (v) {
      state.wm.opacity = Math.max(5, Math.min(100, parseInt(v, 10) || 28));
      dom.valWmOpacity.textContent = state.wm.opacity + '%';
    });

    wireRangeSlider(dom.rngWmRot, function (v) {
      state.wm.rotation = Math.max(-180, Math.min(180, parseInt(v, 10) || 0));
      dom.valWmRot.textContent = state.wm.rotation + '°';
      dom.rotPresetBtns.forEach(function (btn) {
        btn.classList.toggle('is-active', Number(btn.dataset.pwmRotpreset) === state.wm.rotation);
      });
    });

    dom.rotPresetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var deg = parseInt(btn.dataset.pwmRotpreset, 10);
        if (isNaN(deg) || state.wm.rotation === deg) return;
        pushUndo();
        state.wm.rotation = deg;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    });

    dom.layerBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var lyr = btn.dataset.pwmLayer === 'behind' ? 'behind' : 'over';
        if (state.wm.layer === lyr) return;
        pushUndo();
        state.wm.layer = lyr;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    });

    dom.placeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pl = btn.dataset.pwmPlace === 'tile' ? 'tile' : 'single';
        if (state.wm.place === pl) return;
        pushUndo();
        state.wm.place = pl;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    });

    dom.wmPosBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pos = btn.dataset.pwmWmpos;
        if (!pos || state.wm.pos === pos) return;
        pushUndo();
        state.wm.pos = pos;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    });

    wireRangeSlider(dom.rngWmTileGap, function (v) {
      state.wm.tileGap = Math.max(20, Math.min(240, parseInt(v, 10) || 90));
      dom.valWmTileGap.textContent = state.wm.tileGap + ' px';
    });

    // Page Numbers controls
    dom.chkNumEnabled.addEventListener('change', function () {
      pushUndo();
      state.num.enabled = Boolean(dom.chkNumEnabled.checked);
      syncControlsFromState();
      updateCardStates();
      updateDynamicCounters();
      scheduleOverlayRedraw();
    });

    dom.numFmtBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var fmt = btn.dataset.pwmNumfmt;
        if (!fmt || state.num.format === fmt) return;
        pushUndo();
        state.num.format = fmt;
        syncControlsFromState();
        updateCardStates();
        scheduleOverlayRedraw();
      });
    });

    function wireAffixInput(inpEl, prop) {
      var prevVal = state.num[prop];
      inpEl.addEventListener('focus', function () { prevVal = state.num[prop]; });
      inpEl.addEventListener('input', function () {
        state.num[prop] = inpEl.value;
        updateCardStates();
        scheduleOverlayRedraw();
      });
      inpEl.addEventListener('change', function () {
        if (inpEl.value !== prevVal) {
          var curr = inpEl.value;
          state.num[prop] = prevVal;
          pushUndo();
          state.num[prop] = curr;
          prevVal = curr;
          updateHistoryButtons();
        }
      });
    }
    wireAffixInput(dom.inpNumPrefix, 'prefix');
    wireAffixInput(dom.inpNumSuffix, 'suffix');

    dom.numPosBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pos = btn.dataset.pwmNumpos;
        if (!pos || state.num.pos === pos) return;
        pushUndo();
        state.num.pos = pos;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    });

    wireRangeSlider(dom.rngNumMargin, function (v) {
      state.num.margin = Math.max(10, Math.min(72, parseInt(v, 10) || 24));
      dom.valNumMargin.textContent = state.num.margin + ' pt';
    });

    dom.selNumFont.addEventListener('change', function () {
      pushUndo();
      state.num.fontId = dom.selNumFont.value;
      ensureFontLoaded(getFontObj(state.num.fontId));
      scheduleOverlayRedraw();
    });

    if (dom.btnNumBold) {
      dom.btnNumBold.addEventListener('click', function () {
        pushUndo();
        state.num.bold = state.num.bold === false;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }
    if (dom.btnNumItalic) {
      dom.btnNumItalic.addEventListener('click', function () {
        pushUndo();
        state.num.italic = !state.num.italic;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }
    if (dom.btnNumUnderline) {
      dom.btnNumUnderline.addEventListener('click', function () {
        pushUndo();
        state.num.underline = !state.num.underline;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }
    if (dom.btnNumSizeDec) {
      dom.btnNumSizeDec.addEventListener('click', function () {
        pushUndo();
        state.num.fontSize = Math.max(8, Math.min(36, (Number(state.num.fontSize) || 12) - 1));
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }
    if (dom.btnNumSizeInc) {
      dom.btnNumSizeInc.addEventListener('click', function () {
        pushUndo();
        state.num.fontSize = Math.max(8, Math.min(36, (Number(state.num.fontSize) || 12) + 1));
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }

    wireRangeSlider(dom.rngNumSize, function (v) {
      state.num.fontSize = Math.max(8, Math.min(36, parseInt(v, 10) || 12));
      dom.valNumSize.textContent = state.num.fontSize + ' pt';
    });

    var numColBefore = state.num.color;
    dom.inpNumColor.addEventListener('pointerdown', function () { numColBefore = state.num.color; });
    dom.inpNumColor.addEventListener('input', function () {
      state.num.color = validateHexColor(dom.inpNumColor.value, '#334155');
      syncControlsFromState();
      scheduleOverlayRedraw();
    });
    dom.inpNumColor.addEventListener('change', function () {
      var next = validateHexColor(dom.inpNumColor.value, '#334155');
      if (next !== numColBefore) {
        state.num.color = numColBefore;
        pushUndo();
        state.num.color = next;
        numColBefore = next;
        syncControlsFromState();
        scheduleOverlayRedraw();
      }
    });
    dom.numSwatches.forEach(function (sw) {
      sw.addEventListener('click', function () {
        var hex = validateHexColor(sw.dataset.pwmNswatch, '#334155');
        if (state.num.color === hex) return;
        pushUndo();
        state.num.color = hex;
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    });

    if (dom.numStyleBtns) {
      dom.numStyleBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var mode = btn.dataset.pwmNumstyle;
          if (!mode || state.num.styleMode === mode) return;
          pushUndo();
          state.num.styleMode = mode;
          syncControlsFromState();
          scheduleOverlayRedraw();
        });
      });
    }

    if (dom.inpNumStrokeColor) {
      var numStrBefore = state.num.strokeColor;
      dom.inpNumStrokeColor.addEventListener('pointerdown', function () { numStrBefore = state.num.strokeColor; });
      dom.inpNumStrokeColor.addEventListener('input', function () {
        state.num.strokeColor = validateHexColor(dom.inpNumStrokeColor.value, '#ffffff');
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
      dom.inpNumStrokeColor.addEventListener('change', function () {
        var next = validateHexColor(dom.inpNumStrokeColor.value, '#ffffff');
        if (next !== numStrBefore) {
          state.num.strokeColor = numStrBefore;
          pushUndo();
          state.num.strokeColor = next;
          numStrBefore = next;
          syncControlsFromState();
          scheduleOverlayRedraw();
        }
      });
    }
    if (dom.rngNumStrokeW) {
      wireRangeSlider(dom.rngNumStrokeW, function (v) {
        state.num.strokeWidth = Math.max(0.5, Math.min(6, parseFloat(v) || 1.5));
        if (dom.valNumStrokeW) dom.valNumStrokeW.textContent = state.num.strokeWidth + ' pt';
      });
    }
    if (dom.chkNumShadow) {
      dom.chkNumShadow.addEventListener('change', function () {
        pushUndo();
        state.num.shadow = Boolean(dom.chkNumShadow.checked);
        scheduleOverlayRedraw();
      });
    }
    if (dom.chkNumBadge) {
      dom.chkNumBadge.addEventListener('change', function () {
        pushUndo();
        state.num.badgeEnabled = Boolean(dom.chkNumBadge.checked);
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
    }
    if (dom.inpNumBadgeColor) {
      var badgeColBefore = state.num.badgeColor;
      dom.inpNumBadgeColor.addEventListener('pointerdown', function () { badgeColBefore = state.num.badgeColor; });
      dom.inpNumBadgeColor.addEventListener('input', function () {
        state.num.badgeColor = validateHexColor(dom.inpNumBadgeColor.value, '#0f172a');
        syncControlsFromState();
        scheduleOverlayRedraw();
      });
      dom.inpNumBadgeColor.addEventListener('change', function () {
        var next = validateHexColor(dom.inpNumBadgeColor.value, '#0f172a');
        if (next !== badgeColBefore) {
          state.num.badgeColor = badgeColBefore;
          pushUndo();
          state.num.badgeColor = next;
          badgeColBefore = next;
          syncControlsFromState();
          scheduleOverlayRedraw();
        }
      });
    }
    if (dom.rngNumBadgeOpacity) {
      wireRangeSlider(dom.rngNumBadgeOpacity, function (v) {
        state.num.badgeOpacity = Math.max(15, Math.min(100, parseInt(v, 10) || 85));
        if (dom.valNumBadgeOpacity) dom.valNumBadgeOpacity.textContent = state.num.badgeOpacity + '%';
      });
    }

    var startBefore = state.num.startFrom;
    dom.inpNumStart.addEventListener('focus', function () { startBefore = state.num.startFrom; });
    dom.inpNumStart.addEventListener('input', function () {
      state.num.startFrom = Math.max(1, Math.min(9999, parseInt(dom.inpNumStart.value, 10) || 1));
      updateCardStates();
      scheduleOverlayRedraw();
    });
    dom.inpNumStart.addEventListener('change', function () {
      var val = Math.max(1, Math.min(9999, parseInt(dom.inpNumStart.value, 10) || 1));
      dom.inpNumStart.value = String(val);
      if (val !== startBefore) {
        state.num.startFrom = startBefore;
        pushUndo();
        state.num.startFrom = val;
        startBefore = val;
        updateHistoryButtons();
      }
      updateCardStates();
      scheduleOverlayRedraw();
    });

    dom.chkNumSkipCover.addEventListener('change', function () {
      pushUndo();
      state.num.skipCover = Boolean(dom.chkNumSkipCover.checked);
      updateCardStates();
      scheduleOverlayRedraw();
    });

    // Shared target controls
    dom.targetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mode = btn.dataset.pwmTarget;
        if (!mode) return;
        pushUndo();
        state.target.mode = mode;
        applyTargetRuleToExclusions(mode, '');
        syncCustomRangeFromExclusions();
        syncControlsFromState();
        updateCardStates();
        updateDynamicCounters();
        scheduleOverlayRedraw();
      });
    });

    var rangeBefore = '';
    dom.inpCustomRange.addEventListener('focus', function () {
      isRangeEditing = true;
      rangeBefore = state.target.rangeText;
    });
    dom.inpCustomRange.addEventListener('input', function () {
      state.target.mode = 'custom';
      state.target.rangeText = dom.inpCustomRange.value;
      applyTargetRuleToExclusions('custom', state.target.rangeText);
      updateCardStates();
      updateDynamicCounters();
      scheduleOverlayRedraw();
    });
    dom.inpCustomRange.addEventListener('blur', function () {
      isRangeEditing = false;
      if (state.target.rangeText !== rangeBefore) {
        var curr = state.target.rangeText;
        state.target.rangeText = rangeBefore;
        pushUndo();
        state.target.rangeText = curr;
        applyTargetRuleToExclusions('custom', curr);
        updateHistoryButtons();
      }
    });

    // Export & cancel
    dom.btnExport.addEventListener('click', handleExportPdf);
    dom.mobDownload.addEventListener('click', handleExportPdf);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', handleExportPdf);
    dom.btnCancel.addEventListener('click', function () {
      state.cancelExportRequested = true;
    });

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
    dom.btnModalToggleInclude.addEventListener('click', function () {
      if (state.modalUid !== null) {
        togglePageIncluded(state.modalUid);
        redrawModalOverlay();
      }
    });
    dom.btnModalPrev.addEventListener('click', function () {
      var idx = getPageIndexByUid(state.modalUid);
      if (idx > 0) {
        state.modalUid = state.pages[idx - 1].uid;
        state.focusedUid = state.modalUid;
        updateCardStates();
        renderModalPage();
      }
    });
    dom.btnModalNext.addEventListener('click', function () {
      var idx = getPageIndexByUid(state.modalUid);
      if (idx !== -1 && idx < state.pages.length - 1) {
        state.modalUid = state.pages[idx + 1].uid;
        state.focusedUid = state.modalUid;
        updateCardStates();
        renderModalPage();
      }
    });

    // Keyboard shortcuts (e.code)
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
        handleExportPdf();
        return;
      }

      if (isTyping) return;

      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        if (!state.pages.length) return;
        e.preventDefault();
        var rtl = isAr();
        var dir = e.code === 'ArrowRight' ? (rtl ? -1 : 1) : (rtl ? 1 : -1);

        if (dom.modal.classList.contains('is-open') && state.modalUid !== null) {
          var mIdx = getPageIndexByUid(state.modalUid);
          var mTarget = mIdx + dir;
          if (mTarget >= 0 && mTarget < state.pages.length) {
            state.modalUid = state.pages[mTarget].uid;
            state.focusedUid = state.modalUid;
            updateCardStates();
            renderModalPage();
          }
          return;
        }

        var curIdx = state.focusedUid !== null ? getPageIndexByUid(state.focusedUid) : 0;
        if (curIdx === -1) curIdx = 0;
        var nextIdx = Math.max(0, Math.min(state.pages.length - 1, curIdx + dir));
        state.focusedUid = state.pages[nextIdx].uid;
        updateCardStates();
        var fRec = cardMap.get(state.focusedUid);
        if (fRec && fRec.el && fRec.el.scrollIntoView) {
          fRec.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        return;
      }

      if (e.code === 'Space' && state.focusedUid !== null && !dom.modal.classList.contains('is-open')) {
        e.preventDefault();
        togglePageIncluded(state.focusedUid);
        return;
      }

      if (e.code === 'Enter' && state.focusedUid !== null && !dom.modal.classList.contains('is-open')) {
        e.preventDefault();
        openPreviewModal(state.focusedUid);
      }
    });

    // React to live site language switch
    var obs = new MutationObserver(function () {
      refreshFontSelectLabels();
      syncGridDom();
      updateCardStates();
      updateDynamicCounters();
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] });

    // Strict unload memory cleanup
    window.addEventListener('beforeunload', function () {
      closePreviewModal();
      cardMap.forEach(releaseCardResources);
      for (var i = 0; i < state.files.length; i++) {
        if (state.files[i].pdfjsDoc && typeof state.files[i].pdfjsDoc.destroy === 'function') {
          try { state.files[i].pdfjsDoc.destroy(); } catch (_e) {}
        }
        state.files[i].bytes = null;
      }
      zeroCanvas(dom.logoPreviewCanvas);
      activeLogoObj = null;
      revokeAllObjectUrls();
    });
  }

  /* ----- Boot ----- */
  refreshFontSelectLabels();
  setThumbnailZoom(state.zoom);
  syncControlsFromState();
  wireEvents();
  syncGridDom();
  updateDynamicCounters();
}());
