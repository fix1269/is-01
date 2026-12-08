import { PDFDocument, degrees } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_PDF_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB browser workspace limit
  var MAX_CANVAS_PIXELS = 64000000;            // 64 MP safety clamp
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 210, md: 280, lg: 380 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_pcr_zoom';
  var PT_PER_INCH = 72;
  var MM_PER_INCH = 25.4;
  var PT_PER_MM = PT_PER_INCH / MM_PER_INCH;
  var PT_PER_CM = PT_PER_INCH / 2.54;

  var PAPER_PRESETS_PT = {
    a4:     { w: 595.28, h: 841.89 },
    letter: { w: 612,    h: 792    },
    a3:     { w: 841.89, h: 1190.55 },
    a5:     { w: 419.53, h: 595.28 },
    legal:  { w: 612,    h: 1008   }
  };

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)' }
  ];

  /* ----- Helpers: i18n, PDF.js Offline Options, Storage, Sanitizers, Cleanup ----- */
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
    var base = String(raw || fallback || 'document-cropped')
      .replace(/\.pdf$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/\.\.+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'document-cropped';
  }

  function formatSizeMb(bytes) {
    if (!bytes) return '0 MB';
    var mb = bytes / (1024 * 1024);
    return (mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)) + ' MB';
  }

  function hasPdfHeader(bytes) {
    if (!bytes || bytes.length < 5) return false;
    var limit = Math.min(bytes.length - 5, 1024);
    for (var i = 0; i <= limit; i++) {
      if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2D) {
        return true;
      }
    }
    return false;
  }

  function isEncryptedPdfError(err) {
    return Boolean(
      err && (
        err.name === 'PasswordException' ||
        err.code === 1 ||
        /password|encrypt|encrypted/i.test(String(err.name || '') + ' ' + String(err.message || ''))
      )
    );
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
      window.setTimeout(resolve, 0);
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

  /* ----- Application State ----- */
  var savedZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  var initialGridZoom = (savedZoom === 'sm' || savedZoom === 'md' || savedZoom === 'lg') ? savedZoom : 'md';

  var state = {
    files: [],
    pages: [],
    activePageIdx: 0,
    view: 'stage',
    activeTab: 'crop',
    stageZoom: 1,
    gridZoom: initialGridZoom,
    cropMode: 'area',
    unit: 'mm',
    paper: 'keep',
    customW: 210,
    customH: 297,
    customUnit: 'mm',
    orient: 'auto',
    fitMode: 'contain',
    selectedOnly: false,
    rangeText: '',
    isBusy: false,
    cancelExport: false,
    modalOpen: false,
    modalPageIdx: 0,
    modalZoomMode: 'fit',
    modalZoomScale: 1,
    undoStack: [],
    redoStack: []
  };

  var nextFileId = 1;
  var nextPageUid = 1;
  var fileMap = new Map();
  var pageCardMap = new Map();
  var thumbObserver = null;
  var renderQueue = [];
  var isQueueDraining = false;
  var activeStageTask = null;
  var modalRenderTask = null;

  /* ----- DOM Cache ----- */
  var dom = {
    fileInput: document.getElementById('pcrFileInput'),
    stageDrop: document.getElementById('pcrStageDrop'),
    dropzone: document.getElementById('pcrDropzone'),
    dropCard: document.getElementById('pcrDropCard'),
    stageScroll: document.getElementById('pcrStageScroll'),
    activePageWrap: document.getElementById('pcrActivePageWrap'),
    activePdfCanvas: document.getElementById('pcrActivePdfCanvas'),
    cropOverlay: document.getElementById('pcrCropOverlay'),
    maskTop: document.getElementById('pcrMaskTop'),
    maskBottom: document.getElementById('pcrMaskBottom'),
    maskLeft: document.getElementById('pcrMaskLeft'),
    maskRight: document.getElementById('pcrMaskRight'),
    cropBox: document.getElementById('pcrCropBox'),
    gridScroll: document.getElementById('pcrGridScroll'),
    pageGrid: document.getElementById('pcrPageGrid'),
    stageSubbar: document.getElementById('pcrStageSubbar'),
    stageNavBox: document.getElementById('pcrStageNavBox'),
    gridZoomBox: document.getElementById('pcrGridZoomBox'),
    dimPill: document.getElementById('pcrDimPill'),
    pageCounter: document.getElementById('pcrPageCounter'),
    zoomReadout: document.getElementById('pcrZoomReadout'),
    cropBadge: document.getElementById('pcrCropBadge'),
    metaStats: document.getElementById('pcrMetaStats'),
    viewSwitch: document.getElementById('pcrViewSwitch'),
    gridZoomSwitch: document.getElementById('pcrGridZoomSwitch'),
    btnAddFiles: document.getElementById('btnPcrAddFiles'),
    btnInlineAdd: document.getElementById('btnPcrInlineAdd'),
    btnMobAdd: document.getElementById('btnPcrMobAdd'),
    btnUndo: document.getElementById('btnPcrUndo'),
    btnInlineUndo: document.getElementById('btnPcrInlineUndo'),
    btnMobDeselect: document.getElementById('btnPcrMobDeselect'),
    btnMobUndo: document.getElementById('btnPcrMobUndo'),
    btnRedo: document.getElementById('btnPcrRedo'),
    btnClearAll: document.getElementById('btnPcrClearAll'),
    btnStagePrev: document.getElementById('btnPcrStagePrev'),
    btnStageNext: document.getElementById('btnPcrStageNext'),
    btnStageZoomOut: document.getElementById('btnPcrStageZoomOut'),
    btnStageZoomIn: document.getElementById('btnPcrStageZoomIn'),
    btnStagePreview: document.getElementById('btnPcrStagePreview'),
    dock: document.getElementById('pcrDock'),
    dockBody: document.getElementById('pcrDockBody'),
    sheetTitle: document.getElementById('pcrSheetTitle'),
    btnSheetClose: document.getElementById('btnPcrSheetClose'),
    tabButtons: document.querySelectorAll('[data-pcr-tab]'),
    panes: document.querySelectorAll('[data-pcr-pane]'),
    cropModeSwitch: document.getElementById('pcrCropModeSwitch'),
    areaPanel: document.getElementById('pcrAreaPanel'),
    marginsPanel: document.getElementById('pcrMarginsPanel'),
    btnAutoCrop: document.getElementById('btnPcrAutoCrop'),
    unitSwitch: document.getElementById('pcrUnitSwitch'),
    unitBadges: document.querySelectorAll('[data-pcr-unit-badge]'),
    inpAreaX: document.getElementById('inpPcrAreaX'),
    inpAreaY: document.getElementById('inpPcrAreaY'),
    inpAreaW: document.getElementById('inpPcrAreaW'),
    inpAreaH: document.getElementById('inpPcrAreaH'),
    inpTop: document.getElementById('inpPcrMarginTop'),
    inpBottom: document.getElementById('inpPcrMarginBottom'),
    inpLeft: document.getElementById('inpPcrMarginLeft'),
    inpRight: document.getElementById('inpPcrMarginRight'),
    btnResetCrop: document.getElementById('btnPcrResetCrop'),
    btnApplyAll: document.getElementById('btnPcrApplyAll'),
    chkSelectedOnly: document.getElementById('chkPcrSelectedOnly'),
    pageScopeBox: document.getElementById('pcrPageScopeBox'),
    selCountBadge: document.getElementById('pcrSelCountBadge'),
    btnSelAll: document.getElementById('btnPcrSelAll'),
    btnSelNone: document.getElementById('btnPcrSelNone'),
    btnSelOdd: document.getElementById('btnPcrSelOdd'),
    btnSelEven: document.getElementById('btnPcrSelEven'),
    inpCustomRange: document.getElementById('inpPcrCustomRange'),
    rangeHint: document.getElementById('pcrRangeHint'),
    paperPresets: document.getElementById('pcrPaperPresets'),
    customSizeBox: document.getElementById('pcrCustomSizeBox'),
    customUnitSwitch: document.getElementById('pcrCustomUnitSwitch'),
    cunitBadges: document.querySelectorAll('[data-pcr-cunit-badge]'),
    inpCustomW: document.getElementById('inpPcrCustomW'),
    inpCustomH: document.getElementById('inpPcrCustomH'),
    orientSwitch: document.getElementById('pcrOrientSwitch'),
    fitSection: document.getElementById('pcrFitSection'),
    fitSwitch: document.getElementById('pcrFitSwitch'),
    targetDimsText: document.getElementById('pcrTargetDimsText'),
    inpOutName: document.getElementById('inpPcrOutName'),
    progressBox: document.getElementById('pcrProgressBox'),
    progressText: document.getElementById('pcrProgressText'),
    progressFill: document.getElementById('pcrProgressFill'),
    btnCancel: document.getElementById('btnPcrCancel'),
    btnExport: document.getElementById('btnPcrExport'),
    btnMobDownload: document.getElementById('btnPcrMobDownload'),
    btnTopMobDownload: document.getElementById('btnPcrTopMobDownload'),
    modal: document.getElementById('pcrPreviewModal'),
    modalTitle: document.getElementById('pcrModalTitle'),
    modalBody: document.getElementById('pcrModalBody'),
    modalStage: document.getElementById('pcrModalStage'),
    modalCanvas: document.getElementById('pcrModalCanvas'),
    modalMaskTop: document.getElementById('pcrModalMaskTop'),
    modalMaskBottom: document.getElementById('pcrModalMaskBottom'),
    modalMaskLeft: document.getElementById('pcrModalMaskLeft'),
    modalMaskRight: document.getElementById('pcrModalMaskRight'),
    modalCropBox: document.getElementById('pcrModalCropBox'),
    modalCounter: document.getElementById('pcrModalCounter'),
    btnModalZoomOut: document.getElementById('btnPcrModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPcrModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPcrModalZoomIn'),
    btnModalClose: document.getElementById('btnPcrModalClose'),
    btnModalPrev: document.getElementById('btnPcrModalPrev'),
    btnModalNext: document.getElementById('btnPcrModalNext')
  };

  /* ----- Geometry & Unit Conversions ----- */
  function ptToUnit(pt, unit) {
    if (unit === 'cm') return pt / PT_PER_CM;
    if (unit === 'in') return pt / PT_PER_INCH;
    if (unit === 'pt') return pt;
    return pt / PT_PER_MM; // mm
  }

  function unitToPt(val, unit) {
    var num = Number(val);
    if (!isFinite(num) || num < 0) return 0;
    if (unit === 'cm') return num * PT_PER_CM;
    if (unit === 'in') return num * PT_PER_INCH;
    if (unit === 'pt') return num;
    return num * PT_PER_MM;
  }

  function formatDimsTriple(wPt, hPt) {
    var wMm = (wPt / PT_PER_MM).toFixed(1);
    var hMm = (hPt / PT_PER_MM).toFixed(1);
    var wCm = (wPt / PT_PER_CM).toFixed(1);
    var hCm = (hPt / PT_PER_CM).toFixed(1);
    var wIn = (wPt / PT_PER_INCH).toFixed(2);
    var hIn = (hPt / PT_PER_INCH).toFixed(2);
    var wP = Math.round(wPt);
    var hP = Math.round(hPt);
    return wMm + ' × ' + hMm + ' mm · ' + wCm + ' × ' + hCm + ' cm (' + wIn + ' × ' + hIn + ' in · ' + wP + ' × ' + hP + ' pt)';
  }

  function getActiveDisplayUnit() {
    if (state.paper === 'custom' && state.customUnit) return state.customUnit;
    if (state.unit && state.unit !== 'pct') return state.unit;
    return 'mm';
  }

  function formatCompactUnit(wPt, hPt, unit) {
    var u = unit || 'mm';
    if (u === 'cm') return (wPt / PT_PER_CM).toFixed(1) + ' × ' + (hPt / PT_PER_CM).toFixed(1) + ' cm';
    if (u === 'in') return (wPt / PT_PER_INCH).toFixed(2) + ' × ' + (hPt / PT_PER_INCH).toFixed(2) + ' in';
    if (u === 'pt') return Math.round(wPt) + ' × ' + Math.round(hPt) + ' pt';
    return (wPt / PT_PER_MM).toFixed(1) + ' × ' + (hPt / PT_PER_MM).toFixed(1) + ' mm';
  }

  function clampCropValues(crop) {
    var minBox = 0.05;
    var left = Math.max(0, Math.min(0.95, Number(crop.left) || 0));
    var right = Math.max(0, Math.min(0.95, Number(crop.right) || 0));
    var top = Math.max(0, Math.min(0.95, Number(crop.top) || 0));
    var bottom = Math.max(0, Math.min(0.95, Number(crop.bottom) || 0));

    if (left + right > 1 - minBox) {
      var ratioX = (1 - minBox) / (left + right);
      left *= ratioX;
      right *= ratioX;
    }
    if (top + bottom > 1 - minBox) {
      var ratioY = (1 - minBox) / (top + bottom);
      top *= ratioY;
      bottom *= ratioY;
    }
    return { top: top, bottom: bottom, left: left, right: right };
  }

  function isCropModified(crop) {
    if (!crop) return false;
    return crop.top > 0.001 || crop.bottom > 0.001 || crop.left > 0.001 || crop.right > 0.001;
  }

  function countCroppedPages() {
    var n = 0;
    for (var i = 0; i < state.pages.length; i++) {
      if (isCropModified(state.pages[i].crop)) n++;
    }
    return n;
  }

  function getTargetDimensionsForPage(pg) {
    var croppedVisW = Math.max(10, (1 - pg.crop.left - pg.crop.right) * pg.visW);
    var croppedVisH = Math.max(10, (1 - pg.crop.top - pg.crop.bottom) * pg.visH);

    if (state.paper === 'keep') {
      var flipOrient = (state.orient === 'portrait' && croppedVisW > croppedVisH) ||
        (state.orient === 'landscape' && croppedVisH > croppedVisW);
      return {
        w: flipOrient ? croppedVisH : croppedVisW,
        h: flipOrient ? croppedVisW : croppedVisH
      };
    }

    var baseW;
    var baseH;
    if (state.paper === 'custom') {
      baseW = Math.max(36, Math.min(14400, unitToPt(state.customW, state.customUnit) || 595.28));
      baseH = Math.max(36, Math.min(14400, unitToPt(state.customH, state.customUnit) || 841.89));
    } else {
      var preset = PAPER_PRESETS_PT[state.paper] || PAPER_PRESETS_PT.a4;
      baseW = preset.w;
      baseH = preset.h;
    }

    var minSide = Math.min(baseW, baseH);
    var maxSide = Math.max(baseW, baseH);

    if (state.orient === 'portrait') {
      return { w: minSide, h: maxSide };
    }
    if (state.orient === 'landscape') {
      return { w: maxSide, h: minSide };
    }
    // Auto: keep original/cropped page orientation
    return croppedVisW > croppedVisH ? { w: maxSide, h: minSide } : { w: minSide, h: maxSide };
  }

  function applyAffine(m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  function computeRotatedPlacement(boxW, boxH, rotCwDeg, targetW, targetH, fitMode) {
    var r = ((rotCwDeg % 360) + 360) % 360;
    var rotVisW = (r === 90 || r === 270) ? boxH : boxW;
    var rotVisH = (r === 90 || r === 270) ? boxW : boxH;

    var scaleX = targetW / rotVisW;
    var scaleY = targetH / rotVisH;
    var scale = fitMode === 'fill' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);

    var drawW = boxW * scale;
    var drawH = boxH * scale;
    var finalVisW = rotVisW * scale;
    var finalVisH = rotVisH * scale;

    var leftX = (targetW - finalVisW) / 2;
    var bottomY = (targetH - finalVisH) / 2;

    var x = leftX;
    var y = bottomY;
    var ccw = 0;
    if (r === 90) {
      x = leftX;
      y = bottomY + drawW;
      ccw = -90;
    } else if (r === 180) {
      x = leftX + drawW;
      y = bottomY + drawH;
      ccw = 180;
    } else if (r === 270) {
      x = leftX + drawH;
      y = bottomY;
      ccw = 90;
    }
    return { x: x, y: y, width: drawW, height: drawH, rotate: ccw };
  }

  /* ----- History (Undo / Redo) ----- */
  function captureSnapshot() {
    var pageCrops = {};
    for (var i = 0; i < state.pages.length; i++) {
      var pg = state.pages[i];
      pageCrops[pg.uid] = {
        top: pg.crop.top,
        bottom: pg.crop.bottom,
        left: pg.crop.left,
        right: pg.crop.right,
        selected: pg.selected
      };
    }
    return {
      pageCrops: pageCrops,
      paper: state.paper,
      customW: state.customW,
      customH: state.customH,
      customUnit: state.customUnit,
      orient: state.orient,
      fitMode: state.fitMode,
      selectedOnly: state.selectedOnly,
      rangeText: state.rangeText
    };
  }

  function restoreSnapshot(snap) {
    if (!snap) return;
    for (var i = 0; i < state.pages.length; i++) {
      var pg = state.pages[i];
      var rec = snap.pageCrops[pg.uid];
      if (rec) {
        pg.crop = clampCropValues(rec);
        pg.selected = Boolean(rec.selected);
      }
    }
    state.paper = snap.paper;
    state.customW = snap.customW;
    state.customH = snap.customH;
    state.customUnit = snap.customUnit;
    state.orient = snap.orient;
    state.fitMode = snap.fitMode;
    state.selectedOnly = Boolean(snap.selectedOnly);
    state.rangeText = snap.rangeText || '';
    syncAllUiAfterChange();
  }

  function pushUndo() {
    state.undoStack.push(captureSnapshot());
    if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
    state.redoStack = [];
    updateHistoryButtons();
  }

  function handleUndo() {
    if (state.isBusy || !state.undoStack.length) return;
    state.redoStack.push(captureSnapshot());
    var prev = state.undoStack.pop();
    restoreSnapshot(prev);
    updateHistoryButtons();
  }

  function handleRedo() {
    if (state.isBusy || !state.redoStack.length) return;
    state.undoStack.push(captureSnapshot());
    var next = state.redoStack.pop();
    restoreSnapshot(next);
    updateHistoryButtons();
  }

  function updateHistoryButtons() {
    var hasPages = state.pages.length > 0;
    var disUndo = state.isBusy || !state.undoStack.length;
    var disRedo = state.isBusy || !state.redoStack.length;
    if (dom.btnUndo) dom.btnUndo.disabled = disUndo;
    if (dom.btnInlineUndo) dom.btnInlineUndo.disabled = disUndo;
    if (dom.btnMobUndo) dom.btnMobUndo.disabled = disUndo;
    if (dom.btnRedo) dom.btnRedo.disabled = disRedo;
    if (dom.btnClearAll) dom.btnClearAll.disabled = state.isBusy || !hasPages;
    if (dom.btnExport) dom.btnExport.disabled = state.isBusy || !hasPages;
    if (dom.btnMobDownload) dom.btnMobDownload.disabled = state.isBusy || !hasPages;
    if (dom.btnTopMobDownload) dom.btnTopMobDownload.disabled = state.isBusy || !hasPages;
    if (dom.btnAutoCrop) dom.btnAutoCrop.disabled = state.isBusy || !hasPages;
    if (dom.btnResetCrop) dom.btnResetCrop.disabled = state.isBusy || !hasPages;
    if (dom.btnApplyAll) dom.btnApplyAll.disabled = state.isBusy || !hasPages;
    if (dom.btnStagePreview) dom.btnStagePreview.disabled = state.isBusy || !hasPages;
  }

  /* ----- Dynamic Counters, Dimension Pill & Dock Sync ----- */
  function updateDynamicCounters() {
    var totalBytes = 0;
    for (var i = 0; i < state.files.length; i++) totalBytes += state.files[i].size;
    var fLen = state.files.length;
    var pLen = state.pages.length;

    if (dom.metaStats) {
      dom.metaStats.textContent =
        fLen + ' ' + tr(fLen === 1 ? 'pdf_ms_file_one' : 'pdf_ms_file_many', fLen === 1 ? 'file' : 'files') +
        ' · ' + pLen + ' ' + tr(pLen === 1 ? 'pdf_ms_page_one' : 'pdf_ms_page_many', pLen === 1 ? 'page' : 'pages') +
        ' · ' + formatSizeMb(totalBytes);
    }

    var croppedCnt = countCroppedPages();
    if (dom.cropBadge) {
      dom.cropBadge.textContent = croppedCnt + ' ' + tr('pcr_cropped_unit', 'cropped');
      dom.cropBadge.classList.toggle('is-empty', croppedCnt === 0);
    }

    if (dom.pageCounter) {
      dom.pageCounter.textContent = pLen ? ((state.activePageIdx + 1) + ' / ' + pLen) : '0 / 0';
    }
    if (dom.btnStagePrev) dom.btnStagePrev.disabled = state.isBusy || state.activePageIdx <= 0;
    if (dom.btnStageNext) dom.btnStageNext.disabled = state.isBusy || state.activePageIdx >= pLen - 1;
    if (dom.zoomReadout) dom.zoomReadout.textContent = Math.round(state.stageZoom * 100) + '%';

    updateDimPill();
    updateTargetSummary();
    updateHistoryButtons();
  }

  function updateDimPill() {
    if (!dom.dimPill) return;
    if (!state.pages.length) {
      dom.dimPill.textContent = '—';
      return;
    }
    var pg = state.pages[state.activePageIdx] || state.pages[0];
    var dispUnit = getActiveDisplayUnit();
    var origStr = formatCompactUnit(pg.visW, pg.visH, dispUnit);
    var outDims = getTargetDimensionsForPage(pg);
    var outStr = formatCompactUnit(outDims.w, outDims.h, dispUnit);

    while (dom.dimPill.firstChild) dom.dimPill.removeChild(dom.dimPill.firstChild);
    dom.dimPill.appendChild(document.createTextNode(origStr + ' → '));
    var strong = document.createElement('strong');
    strong.textContent = outStr;
    dom.dimPill.appendChild(strong);
    dom.dimPill.title = formatDimsTriple(outDims.w, outDims.h);
  }

  function updateTargetSummary() {
    if (!dom.targetDimsText) return;
    if (!state.pages.length) {
      dom.targetDimsText.textContent = '—';
      return;
    }
    var pg = state.pages[state.activePageIdx] || state.pages[0];
    var outDims = getTargetDimensionsForPage(pg);
    dom.targetDimsText.textContent = formatDimsTriple(outDims.w, outDims.h);
  }

  function formatCropUnitValue(frac, totalPt) {
    if (state.unit === 'pct') return (frac * 100).toFixed(1);
    var pt = frac * totalPt;
    var conv = ptToUnit(pt, state.unit);
    if (state.unit === 'in') return conv.toFixed(2);
    if (state.unit === 'pt') return Math.round(conv).toString();
    return conv.toFixed(1);
  }

  function syncMarginInputsFromPage(skipAreaInputs) {
    var pg = state.pages[state.activePageIdx] || null;
    var disabled = !pg || state.isBusy;
    var inputs = [
      dom.inpTop, dom.inpBottom, dom.inpLeft, dom.inpRight,
      dom.inpAreaX, dom.inpAreaY, dom.inpAreaW, dom.inpAreaH
    ];
    for (var i = 0; i < inputs.length; i++) {
      if (inputs[i]) inputs[i].disabled = disabled;
    }

    var badgeTxt = state.unit === 'pct' ? '%' : state.unit;
    for (var b = 0; b < dom.unitBadges.length; b++) {
      dom.unitBadges[b].textContent = badgeTxt;
    }

    if (!pg) {
      if (dom.inpTop) dom.inpTop.value = '0';
      if (dom.inpBottom) dom.inpBottom.value = '0';
      if (dom.inpLeft) dom.inpLeft.value = '0';
      if (dom.inpRight) dom.inpRight.value = '0';
      if (!skipAreaInputs) {
        if (dom.inpAreaX) dom.inpAreaX.value = '0';
        if (dom.inpAreaY) dom.inpAreaY.value = '0';
        if (dom.inpAreaW) dom.inpAreaW.value = '0';
        if (dom.inpAreaH) dom.inpAreaH.value = '0';
      }
      return;
    }

    if (dom.inpTop) dom.inpTop.value = formatCropUnitValue(pg.crop.top, pg.visH);
    if (dom.inpBottom) dom.inpBottom.value = formatCropUnitValue(pg.crop.bottom, pg.visH);
    if (dom.inpLeft) dom.inpLeft.value = formatCropUnitValue(pg.crop.left, pg.visW);
    if (dom.inpRight) dom.inpRight.value = formatCropUnitValue(pg.crop.right, pg.visW);

    if (!skipAreaInputs) {
      var wFrac = Math.max(0.05, 1 - pg.crop.left - pg.crop.right);
      var hFrac = Math.max(0.05, 1 - pg.crop.top - pg.crop.bottom);
      if (dom.inpAreaX) dom.inpAreaX.value = formatCropUnitValue(pg.crop.left, pg.visW);
      if (dom.inpAreaY) dom.inpAreaY.value = formatCropUnitValue(pg.crop.top, pg.visH);
      if (dom.inpAreaW) dom.inpAreaW.value = formatCropUnitValue(wFrac, pg.visW);
      if (dom.inpAreaH) dom.inpAreaH.value = formatCropUnitValue(hFrac, pg.visH);
    }
  }

  function parseUnitFrac(raw, totalPt) {
    var val = Math.max(0, Number(raw) || 0);
    if (state.unit === 'pct') return val / 100;
    var pt = unitToPt(val, state.unit);
    return pt / Math.max(10, totalPt);
  }

  function syncCropControlsFromInputs(pushHist) {
    var pg = state.pages[state.activePageIdx];
    if (!pg) return;
    if (pushHist) pushUndo();

    pg.crop = clampCropValues({
      top: Math.min(0.95, parseUnitFrac(dom.inpTop ? dom.inpTop.value : 0, pg.visH)),
      bottom: Math.min(0.95, parseUnitFrac(dom.inpBottom ? dom.inpBottom.value : 0, pg.visH)),
      left: Math.min(0.95, parseUnitFrac(dom.inpLeft ? dom.inpLeft.value : 0, pg.visW)),
      right: Math.min(0.95, parseUnitFrac(dom.inpRight ? dom.inpRight.value : 0, pg.visW))
    });

    updateCropOverlayDom();
    syncMarginInputsFromPage(false);
    syncPageCardOverlay(pg);
    updateDynamicCounters();
  }

  function syncCropControlsFromAreaInputs(editedField, pushHist) {
    var pg = state.pages[state.activePageIdx];
    if (!pg) return;
    if (pushHist) pushUndo();

    var minBox = 0.05;
    var xFrac = Math.max(0, Math.min(1 - minBox, parseUnitFrac(dom.inpAreaX ? dom.inpAreaX.value : 0, pg.visW)));
    var yFrac = Math.max(0, Math.min(1 - minBox, parseUnitFrac(dom.inpAreaY ? dom.inpAreaY.value : 0, pg.visH)));
    var wFrac = Math.max(minBox, Math.min(1, parseUnitFrac(dom.inpAreaW ? dom.inpAreaW.value : pg.visW, pg.visW)));
    var hFrac = Math.max(minBox, Math.min(1, parseUnitFrac(dom.inpAreaH ? dom.inpAreaH.value : pg.visH, pg.visH)));

    if (xFrac + wFrac > 1) {
      if (editedField === 'x') wFrac = Math.max(minBox, 1 - xFrac);
      else xFrac = Math.max(0, 1 - wFrac);
    }
    if (yFrac + hFrac > 1) {
      if (editedField === 'y') hFrac = Math.max(minBox, 1 - yFrac);
      else yFrac = Math.max(0, 1 - hFrac);
    }

    pg.crop = clampCropValues({
      left: xFrac,
      right: Math.max(0, 1 - xFrac - wFrac),
      top: yFrac,
      bottom: Math.max(0, 1 - yFrac - hFrac)
    });

    updateCropOverlayDom();
    syncMarginInputsFromPage(true);
    syncPageCardOverlay(pg);
    updateDynamicCounters();
  }

  function syncDockControls() {
    if (dom.cropModeSwitch) {
      var mBtns = dom.cropModeSwitch.querySelectorAll('[data-pcr-crop-mode]');
      for (var m = 0; m < mBtns.length; m++) {
        mBtns[m].classList.toggle('is-active', mBtns[m].getAttribute('data-pcr-crop-mode') === state.cropMode);
      }
    }
    if (dom.areaPanel) dom.areaPanel.classList.toggle('hide', state.cropMode !== 'area');
    if (dom.marginsPanel) dom.marginsPanel.classList.toggle('hide', state.cropMode !== 'margins');

    if (dom.unitSwitch) {
      var uBtns = dom.unitSwitch.querySelectorAll('[data-pcr-unit]');
      for (var i = 0; i < uBtns.length; i++) {
        uBtns[i].classList.toggle('is-active', uBtns[i].getAttribute('data-pcr-unit') === state.unit);
      }
    }
    if (dom.paperPresets) {
      var pBtns = dom.paperPresets.querySelectorAll('[data-pcr-paper]');
      for (var j = 0; j < pBtns.length; j++) {
        pBtns[j].classList.toggle('is-active', pBtns[j].getAttribute('data-pcr-paper') === state.paper);
      }
    }
    if (dom.customSizeBox) {
      dom.customSizeBox.classList.toggle('hide', state.paper !== 'custom');
    }
    if (dom.fitSection) {
      dom.fitSection.classList.toggle('hide', state.paper === 'keep');
    }
    if (dom.customUnitSwitch) {
      var cuBtns = dom.customUnitSwitch.querySelectorAll('[data-pcr-cunit]');
      for (var cu = 0; cu < cuBtns.length; cu++) {
        cuBtns[cu].classList.toggle('is-active', cuBtns[cu].getAttribute('data-pcr-cunit') === state.customUnit);
      }
    }
    for (var cb = 0; cb < dom.cunitBadges.length; cb++) {
      dom.cunitBadges[cb].textContent = state.customUnit;
    }
    if (dom.inpCustomW) dom.inpCustomW.value = String(state.customW);
    if (dom.inpCustomH) dom.inpCustomH.value = String(state.customH);
    if (dom.orientSwitch) {
      var oBtns = dom.orientSwitch.querySelectorAll('[data-pcr-orient]');
      for (var o = 0; o < oBtns.length; o++) {
        oBtns[o].classList.toggle('is-active', oBtns[o].getAttribute('data-pcr-orient') === state.orient);
      }
    }
    if (dom.fitSwitch) {
      var fBtns = dom.fitSwitch.querySelectorAll('[data-pcr-fit]');
      for (var f = 0; f < fBtns.length; f++) {
        fBtns[f].classList.toggle('is-active', fBtns[f].getAttribute('data-pcr-fit') === state.fitMode);
      }
    }
    if (dom.chkSelectedOnly) dom.chkSelectedOnly.checked = state.selectedOnly;
    if (dom.pageScopeBox) dom.pageScopeBox.classList.toggle('is-muted', !state.selectedOnly);
    if (dom.inpCustomRange) dom.inpCustomRange.value = state.rangeText;
  }

  function syncAllUiAfterChange() {
    syncDockControls();
    syncMarginInputsFromPage();
    updateCropOverlayDom();
    if (state.modalOpen) updateModalCropOverlayDom();
    for (var i = 0; i < state.pages.length; i++) {
      syncPageCardOverlay(state.pages[i]);
    }
    updateCardScopeClasses();
    updateDynamicCounters();
  }

  /* ----- Interactive Crop Overlay DOM + 8-Handle Pointer Drag ----- */
  function applyCropOverlayGeometry(crop, boxEl, topEl, botEl, leftEl, rightEl) {
    if (!crop || !boxEl) return;
    var t = Math.max(0, Math.min(95, crop.top * 100));
    var b = Math.max(0, Math.min(95, crop.bottom * 100));
    var l = Math.max(0, Math.min(95, crop.left * 100));
    var r = Math.max(0, Math.min(95, crop.right * 100));
    var w = Math.max(5, 100 - l - r);
    var h = Math.max(5, 100 - t - b);

    boxEl.style.left = l.toFixed(3) + '%';
    boxEl.style.top = t.toFixed(3) + '%';
    boxEl.style.width = w.toFixed(3) + '%';
    boxEl.style.height = h.toFixed(3) + '%';

    if (topEl) {
      topEl.style.left = '0';
      topEl.style.right = '0';
      topEl.style.top = '0';
      topEl.style.height = t.toFixed(3) + '%';
    }
    if (botEl) {
      botEl.style.left = '0';
      botEl.style.right = '0';
      botEl.style.bottom = '0';
      botEl.style.height = b.toFixed(3) + '%';
    }
    if (leftEl) {
      leftEl.style.left = '0';
      leftEl.style.top = t.toFixed(3) + '%';
      leftEl.style.height = h.toFixed(3) + '%';
      leftEl.style.width = l.toFixed(3) + '%';
    }
    if (rightEl) {
      rightEl.style.right = '0';
      rightEl.style.top = t.toFixed(3) + '%';
      rightEl.style.height = h.toFixed(3) + '%';
      rightEl.style.width = r.toFixed(3) + '%';
    }
  }

  function updateCropOverlayDom() {
    var pg = state.pages[state.activePageIdx];
    if (!pg || !dom.cropOverlay) return;
    applyCropOverlayGeometry(pg.crop, dom.cropBox, dom.maskTop, dom.maskBottom, dom.maskLeft, dom.maskRight);
  }

  function updateModalCropOverlayDom() {
    var pg = state.pages[state.modalPageIdx];
    if (!pg || !dom.modalCropBox) return;
    applyCropOverlayGeometry(pg.crop, dom.modalCropBox, dom.modalMaskTop, dom.modalMaskBottom, dom.modalMaskLeft, dom.modalMaskRight);
  }

  var dragSession = null;

  function beginCropDrag(e, mode) {
    if (state.isBusy || !state.pages.length) return;
    var pg = state.pages[state.activePageIdx];
    if (!pg || !dom.activePageWrap) return;
    e.preventDefault();
    e.stopPropagation();

    var rect = dom.activePageWrap.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    dragSession = {
      mode: mode, // 'move' or 'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      rect: rect,
      startCrop: {
        top: pg.crop.top,
        bottom: pg.crop.bottom,
        left: pg.crop.left,
        right: pg.crop.right
      },
      beforeSnap: captureSnapshot(),
      moved: false
    };

    if (e.currentTarget && e.currentTarget.classList) {
      e.currentTarget.classList.add('is-active');
    }
    window.addEventListener('pointermove', onCropPointerMove);
    window.addEventListener('pointerup', onCropPointerUp);
    window.addEventListener('pointercancel', onCropPointerUp);
  }

  function onCropPointerMove(e) {
    if (!dragSession || (dragSession.pointerId !== undefined && e.pointerId !== dragSession.pointerId)) return;
    var pg = state.pages[state.activePageIdx];
    if (!pg) return;

    var dx = (e.clientX - dragSession.startX) / dragSession.rect.width;
    var dy = (e.clientY - dragSession.startY) / dragSession.rect.height;
    if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
      dragSession.moved = true;
    }

    var s = dragSession.startCrop;
    var minBox = 0.05;
    var next = { top: s.top, bottom: s.bottom, left: s.left, right: s.right };
    var m = dragSession.mode;

    if (m === 'move') {
      var boxW = 1 - s.left - s.right;
      var boxH = 1 - s.top - s.bottom;
      var newLeft = Math.max(0, Math.min(1 - boxW, s.left + dx));
      var newTop = Math.max(0, Math.min(1 - boxH, s.top + dy));
      next.left = newLeft;
      next.right = Math.max(0, 1 - newLeft - boxW);
      next.top = newTop;
      next.bottom = Math.max(0, 1 - newTop - boxH);
    } else {
      if (m.indexOf('w') !== -1) {
        next.left = Math.max(0, Math.min(1 - s.right - minBox, s.left + dx));
      }
      if (m.indexOf('e') !== -1) {
        next.right = Math.max(0, Math.min(1 - s.left - minBox, s.right - dx));
      }
      if (m.indexOf('n') !== -1) {
        next.top = Math.max(0, Math.min(1 - s.bottom - minBox, s.top + dy));
      }
      if (m.indexOf('s') !== -1) {
        next.bottom = Math.max(0, Math.min(1 - s.top - minBox, s.bottom - dy));
      }
    }

    pg.crop = clampCropValues(next);
    updateCropOverlayDom();
    syncMarginInputsFromPage();
    updateDynamicCounters();
  }

  function onCropPointerUp(e) {
    if (!dragSession || (dragSession.pointerId !== undefined && e.pointerId !== dragSession.pointerId)) return;
    window.removeEventListener('pointermove', onCropPointerMove);
    window.removeEventListener('pointerup', onCropPointerUp);
    window.removeEventListener('pointercancel', onCropPointerUp);

    var handles = document.querySelectorAll('.pcr-handle.is-active');
    for (var i = 0; i < handles.length; i++) handles[i].classList.remove('is-active');

    var pg = state.pages[state.activePageIdx];
    if (dragSession.moved && dragSession.beforeSnap) {
      state.undoStack.push(dragSession.beforeSnap);
      if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
      state.redoStack = [];
    }
    dragSession = null;
    if (pg) syncPageCardOverlay(pg);
    updateDynamicCounters();
  }

  /* ----- Smart 4-Edge Background Sampling & Auto-Crop Margins ----- */
  function analyzeEdgeAutoCropBounds(imgData, w, h) {
    var border = Math.min(2, Math.max(1, Math.floor(Math.min(w, h) / 4)));
    var buckets = Object.create(null);
    var edgeR = [];
    var edgeG = [];
    var edgeB = [];

    for (var y = 0; y < h; y++) {
      var isRowEdge = (y < border || y >= h - border);
      for (var x = 0; x < w; x++) {
        if (!isRowEdge && x >= border && x < w - border) continue;
        var off = (y * w + x) * 4;
        var a = imgData[off + 3];
        var r = a > 16 ? imgData[off] : 255;
        var g = a > 16 ? imgData[off + 1] : 255;
        var b = a > 16 ? imgData[off + 2] : 255;
        edgeR.push(r);
        edgeG.push(g);
        edgeB.push(b);
        var key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        buckets[key] = (buckets[key] || 0) + 1;
      }
    }

    var bestKey = -1;
    var bestCount = -1;
    for (var k in buckets) {
      if (Object.prototype.hasOwnProperty.call(buckets, k) && buckets[k] > bestCount) {
        bestCount = buckets[k];
        bestKey = Number(k);
      }
    }

    var estR = bestKey >= 0 ? (((bestKey >> 8) & 15) * 16 + 8) : 255;
    var estG = bestKey >= 0 ? (((bestKey >> 4) & 15) * 16 + 8) : 255;
    var estB = bestKey >= 0 ? ((bestKey & 15) * 16 + 8) : 255;

    var sumR = 0;
    var sumG = 0;
    var sumB = 0;
    var matchCnt = 0;
    for (var e = 0; e < edgeR.length; e++) {
      var dr = Math.abs(edgeR[e] - estR);
      var dg = Math.abs(edgeG[e] - estG);
      var db = Math.abs(edgeB[e] - estB);
      if (dr + dg + db <= 45) {
        sumR += edgeR[e];
        sumG += edgeG[e];
        sumB += edgeB[e];
        matchCnt++;
      }
    }

    var bgR = matchCnt > 0 ? Math.round(sumR / matchCnt) : estR;
    var bgG = matchCnt > 0 ? Math.round(sumG / matchCnt) : estG;
    var bgB = matchCnt > 0 ? Math.round(sumB / matchCnt) : estB;

    var uniformMatch = 0;
    for (var u = 0; u < edgeR.length; u++) {
      var uMax = Math.max(Math.abs(edgeR[u] - bgR), Math.abs(edgeG[u] - bgG), Math.abs(edgeB[u] - bgB));
      if (uMax <= 26) uniformMatch++;
    }
    var uniformRatio = edgeR.length ? (uniformMatch / edgeR.length) : 1;

    var minX = w;
    var minY = h;
    var maxX = -1;
    var maxY = -1;

    for (var py = 0; py < h; py++) {
      var rowOff = py * w * 4;
      for (var px = 0; px < w; px++) {
        var poff = rowOff + px * 4;
        var pa = imgData[poff + 3];
        if (pa <= 16) continue;
        var cr = Math.abs(imgData[poff] - bgR);
        var cg = Math.abs(imgData[poff + 1] - bgG);
        var cb = Math.abs(imgData[poff + 2] - bgB);
        var diffSum = cr + cg + cb;
        var diffMax = Math.max(cr, cg, cb);
        if (diffSum > 42 || diffMax > 24) {
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
    }

    if (maxX <= minX || maxY <= minY) {
      return { status: 'blank' };
    }

    var rawLeft = minX / w;
    var rawRight = 1 - (maxX + 1) / w;
    var rawTop = minY / h;
    var rawBottom = 1 - (maxY + 1) / h;

    if (uniformRatio < 0.55 || (rawLeft < 0.01 && rawRight < 0.01 && rawTop < 0.01 && rawBottom < 0.01)) {
      return { status: 'fullbleed' };
    }

    var padX = 0.015;
    var padY = 0.015;
    return {
      status: 'ok',
      crop: clampCropValues({
        left: Math.max(0, rawLeft - padX),
        right: Math.max(0, rawRight - padX),
        top: Math.max(0, rawTop - padY),
        bottom: Math.max(0, rawBottom - padY)
      })
    };
  }

  async function handleAutoCropActivePage() {
    if (state.isBusy || !state.pages.length) return;
    var pg = state.pages[state.activePageIdx];
    var fRec = pg ? fileMap.get(pg.fileId) : null;
    if (!pg || !fRec || !fRec.pdfjsDoc) return;

    var tmpCanvas = document.createElement('canvas');
    try {
      var pdfPage = await fRec.pdfjsDoc.getPage(pg.srcPageIndex + 1);
      var detectScale = Math.min(2.0, Math.max(0.8, 900 / Math.max(pg.visW, pg.visH)));
      var vp = pdfPage.getViewport({ scale: detectScale });
      var w = Math.max(4, Math.floor(vp.width));
      var h = Math.max(4, Math.floor(vp.height));
      tmpCanvas.width = w;
      tmpCanvas.height = h;

      tmpCanvas.dir = 'ltr';
      var ctx = tmpCanvas.getContext('2d', { willReadFrequently: true });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;

      var imgData = ctx.getImageData(0, 0, w, h).data;
      var res = analyzeEdgeAutoCropBounds(imgData, w, h);

      if (res.status === 'blank') {
        showToast(tr('pcr_auto_blank', 'Page appears blank — no margins adjusted.'), 'err');
        return;
      }
      if (res.status === 'fullbleed') {
        showToast(tr('pcr_auto_fullbleed', 'No empty margins found (full-bleed artwork). Use Custom Area Crop or skip this cover page.'), 'err');
        return;
      }

      pushUndo();
      pg.crop = res.crop;
      syncAllUiAfterChange();
      showToast(tr('pcr_auto_ok', 'White margins trimmed around page content.'), 'ok');
    } catch (_err) {
      showToast(tr('pdf_ms_err_corrupt', 'Could not analyze page margins.'), 'err');
    } finally {
      zeroCanvas(tmpCanvas);
      tmpCanvas = null;
    }
  }

  /* ----- Stage Rendering & Zoom ----- */
  function computeStageDisplayWidth(pg) {
    var scrollW = dom.stageScroll ? Math.max(260, dom.stageScroll.clientWidth - 48) : 540;
    var scrollH = dom.stageScroll ? Math.max(260, dom.stageScroll.clientHeight - 48) : 640;
    var ar = pg.visW / pg.visH;
    var fitW = Math.min(scrollW, scrollH * ar);
    return Math.max(180, Math.floor(fitW * state.stageZoom));
  }

  async function renderActiveStagePage() {
    var hasPages = state.pages.length > 0;
    if (dom.dropzone) dom.dropzone.classList.toggle('hide', hasPages);
    if (dom.stageSubbar) dom.stageSubbar.classList.toggle('hide', !hasPages);
    if (dom.stageScroll) dom.stageScroll.classList.toggle('hide', !hasPages || state.view !== 'stage');
    if (dom.gridScroll) dom.gridScroll.classList.toggle('hide', !hasPages || state.view !== 'grid');
    if (dom.stageNavBox) dom.stageNavBox.classList.toggle('hide', state.view !== 'stage');
    if (dom.gridZoomBox) dom.gridZoomBox.classList.toggle('hide', state.view !== 'grid');

    if (!hasPages) {
      zeroCanvas(dom.activePdfCanvas);
      updateDynamicCounters();
      return;
    }

    var pg = state.pages[state.activePageIdx] || state.pages[0];
    var fRec = fileMap.get(pg.fileId);
    if (!pg || !fRec || !fRec.pdfjsDoc || !dom.activePdfCanvas || !dom.activePageWrap) return;

    var ar = pg.visW / pg.visH;
    var stageW = computeStageDisplayWidth(pg);
    dom.activePageWrap.style.setProperty('--page-ar', ar.toFixed(4));
    dom.activePageWrap.style.setProperty('--stage-w', stageW + 'px');
    updateCropOverlayDom();
    syncMarginInputsFromPage();
    updateDynamicCounters();

    if (activeStageTask && typeof activeStageTask.cancel === 'function') {
      try { activeStageTask.cancel(); } catch (_e) {}
      activeStageTask = null;
    }

    try {
      var pdfPage = await fRec.pdfjsDoc.getPage(pg.srcPageIndex + 1);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var targetPxW = Math.min(2200, Math.max(480, Math.round(stageW * dpr)));
      var scale = targetPxW / pg.visW;
      var vp = pdfPage.getViewport({ scale: scale });
      var cw = Math.max(2, Math.floor(vp.width));
      var ch = Math.max(2, Math.floor(vp.height));
      if (cw * ch > MAX_CANVAS_PIXELS) {
        var cScale = Math.sqrt(MAX_CANVAS_PIXELS / (cw * ch));
        cw = Math.floor(cw * cScale);
        ch = Math.floor(ch * cScale);
        vp = pdfPage.getViewport({ scale: scale * cScale });
      }
      dom.activePdfCanvas.width = cw;
      dom.activePdfCanvas.height = ch;
      dom.activePdfCanvas.dir = 'ltr';
      var ctx = dom.activePdfCanvas.getContext('2d');
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cw, ch);
      activeStageTask = pdfPage.render({ canvasContext: ctx, viewport: vp });
      await activeStageTask.promise;
      activeStageTask = null;
    } catch (_rErr) {}
  }

  /* ----- Pages Grid & Lazy Thumbnail Queue ----- */
  function syncPageCardOverlay(pg) {
    var rec = pageCardMap.get(pg.uid);
    if (!rec) return;
    var outDims = getTargetDimensionsForPage(pg);
    if (rec.statusEl) {
      rec.statusEl.textContent = formatCompactUnit(outDims.w, outDims.h, getActiveDisplayUnit());
    }
    if (rec.cropRectEl) {
      var c = pg.crop;
      var modified = isCropModified(c);
      rec.cropRectEl.style.display = modified ? 'block' : 'none';
      if (modified) {
        rec.cropRectEl.style.left = (c.left * 100).toFixed(2) + '%';
        rec.cropRectEl.style.top = (c.top * 100).toFixed(2) + '%';
        rec.cropRectEl.style.width = ((1 - c.left - c.right) * 100).toFixed(2) + '%';
        rec.cropRectEl.style.height = ((1 - c.top - c.bottom) * 100).toFixed(2) + '%';
      }
    }
  }

  function updateCardScopeClasses() {
    var selCount = 0;
    for (var i = 0; i < state.pages.length; i++) {
      var pg = state.pages[i];
      if (pg.selected) selCount++;
      var rec = pageCardMap.get(pg.uid);
      if (!rec) continue;
      rec.card.classList.toggle('is-active-page', i === state.activePageIdx);
      rec.card.classList.toggle('is-selected-scope', state.selectedOnly && pg.selected);
      rec.card.classList.toggle('is-excluded-scope', state.selectedOnly && !pg.selected);
      if (rec.check) rec.check.checked = Boolean(pg.selected);
    }

    var total = state.pages.length;
    if (dom.selCountBadge) {
      dom.selCountBadge.textContent = selCount + ' / ' + total + ' ' + tr('pcr_sel_count', 'selected');
    }
    if (dom.btnSelAll) dom.btnSelAll.classList.toggle('is-active', total > 0 && selCount === total);
    if (dom.btnSelNone) dom.btnSelNone.classList.toggle('is-active', total > 0 && selCount === 0);
    if (dom.btnMobDeselect) {
      dom.btnMobDeselect.classList.toggle('hide', total === 0 || selCount === 0);
    }
  }

  function queueThumbRender(pg) {
    var rec = pageCardMap.get(pg.uid);
    if (!rec || rec.rendered || rec.queued) return;
    rec.queued = true;
    renderQueue.push(pg.uid);
    drainRenderQueue();
  }

  async function drainRenderQueue() {
    if (isQueueDraining) return;
    isQueueDraining = true;
    try {
      while (renderQueue.length) {
        var uid = renderQueue.shift();
        var rec = pageCardMap.get(uid);
        if (!rec || rec.rendered) continue;
        rec.queued = false;

        var pg = null;
        for (var i = 0; i < state.pages.length; i++) {
          if (state.pages[i].uid === uid) { pg = state.pages[i]; break; }
        }
        var fRec = pg ? fileMap.get(pg.fileId) : null;
        if (!pg || !fRec || !fRec.pdfjsDoc) continue;

        try {
          var pdfPage = await fRec.pdfjsDoc.getPage(pg.srcPageIndex + 1);
          var targetW = THUMB_TARGET_WIDTHS[state.gridZoom] || 280;
          var scale = targetW / pg.visW;
          var vp = pdfPage.getViewport({ scale: scale });
          var cw = Math.max(2, Math.floor(vp.width));
          var ch = Math.max(2, Math.floor(vp.height));
          rec.canvas.width = cw;
          rec.canvas.height = ch;
          rec.canvas.dir = 'ltr';
          var ctx = rec.canvas.getContext('2d');
          ctx.direction = 'ltr';
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cw, ch);
          rec.renderTask = pdfPage.render({ canvasContext: ctx, viewport: vp });
          await rec.renderTask.promise;
          rec.renderTask = null;
          rec.rendered = true;
          rec.wrap.classList.add('is-rendered');
        } catch (_e) {
          rec.renderTask = null;
        }
      }
    } finally {
      isQueueDraining = false;
    }
  }

  function initThumbObserver() {
    if (thumbObserver) {
      try { thumbObserver.disconnect(); } catch (_e) {}
      thumbObserver = null;
    }
    if (!('IntersectionObserver' in window) || !dom.gridScroll) return;
    thumbObserver = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) {
          var uid = Number(entries[i].target.getAttribute('data-pcr-uid'));
          for (var j = 0; j < state.pages.length; j++) {
            if (state.pages[j].uid === uid) {
              queueThumbRender(state.pages[j]);
              break;
            }
          }
          thumbObserver.unobserve(entries[i].target);
        }
      }
    }, { root: dom.gridScroll, rootMargin: '220px 0px' });
  }

  function hydrateGridFallback() {
    for (var i = 0; i < state.pages.length; i++) {
      var pg = state.pages[i];
      var rec = pageCardMap.get(pg.uid);
      if (rec && !rec.rendered) queueThumbRender(pg);
    }
  }

  function syncGridDom() {
    if (!dom.pageGrid) return;
    pageCardMap.forEach(function (rec) {
      if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
        try { rec.renderTask.cancel(); } catch (_e) {}
      }
      zeroCanvas(rec.canvas);
    });
    pageCardMap.clear();
    renderQueue = [];
    while (dom.pageGrid.firstChild) dom.pageGrid.removeChild(dom.pageGrid.firstChild);
    initThumbObserver();

    var frag = document.createDocumentFragment();
    for (var i = 0; i < state.pages.length; i++) {
      (function (pageIdx) {
        var pg = state.pages[pageIdx];
        var card = document.createElement('div');
        card.className = 'pcr-card';
        card.setAttribute('role', 'listitem');
        card.setAttribute('tabindex', '0');

        var head = document.createElement('div');
        head.className = 'pcr-card-head';

        var leftHead = document.createElement('div');
        leftHead.className = 'pcr-card-head-left';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'pcr-card-check';
        chk.checked = Boolean(pg.selected);
        chk.setAttribute('aria-label', tr('pcr_sel_page', 'Select page') + ' ' + (pageIdx + 1));
        chk.addEventListener('click', function (ev) {
          ev.stopPropagation();
        });
        chk.addEventListener('change', function () {
          pushUndo();
          pg.selected = chk.checked;
          syncCustomRangeFromSelections();
          updateCardScopeClasses();
        });

        var seq = document.createElement('span');
        seq.className = 'pcr-card-seq';
        seq.textContent = '#' + (pageIdx + 1);

        leftHead.appendChild(chk);
        leftHead.appendChild(seq);

        var tag = document.createElement('span');
        tag.className = 'pcr-file-tag';
        tag.style.setProperty('--file-fg', pg.color.fg);
        tag.style.setProperty('--file-bg', pg.color.bg);
        tag.textContent = pg.fileName;
        tag.title = pg.fileName;

        head.appendChild(leftHead);
        head.appendChild(tag);

        var wrap = document.createElement('div');
        wrap.className = 'pcr-thumb-wrap';
        wrap.setAttribute('data-pcr-uid', String(pg.uid));

        var stage = document.createElement('div');
        var ar = pg.visW / pg.visH;
        stage.className = 'pcr-page-stage' + (ar > 1 ? ' is-wide' : '');
        stage.style.setProperty('--page-ar', ar.toFixed(4));

        var canvas = document.createElement('canvas');
        canvas.className = 'pcr-thumb-canvas';

        var cropRect = document.createElement('div');
        cropRect.className = 'pcr-thumb-crop-rect';
        cropRect.style.display = 'none';

        var ph = document.createElement('div');
        ph.className = 'pcr-thumb-placeholder';

        var zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className = 'pcr-zoom-btn';
        zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 15));
        zoomBtn.setAttribute('aria-label', tr('pdf_full_page_preview', 'Full-Page Preview'));
        zoomBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          openPreviewModal(pageIdx);
        });

        stage.appendChild(canvas);
        stage.appendChild(cropRect);
        wrap.appendChild(stage);
        wrap.appendChild(ph);
        wrap.appendChild(zoomBtn);

        var foot = document.createElement('div');
        foot.className = 'pcr-card-foot';

        var statusEl = document.createElement('span');
        statusEl.className = 'pcr-card-status';

        var editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'pcr-card-edit-btn';
        editBtn.textContent = tr('pcr_edit_btn', 'Edit Crop');
        editBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          state.activePageIdx = pageIdx;
          setWorkspaceView('stage');
          renderActiveStagePage();
        });

        foot.appendChild(statusEl);
        foot.appendChild(editBtn);

        card.appendChild(head);
        card.appendChild(wrap);
        card.appendChild(foot);

        card.addEventListener('click', function () {
          state.activePageIdx = pageIdx;
          setWorkspaceView('stage');
          renderActiveStagePage();
        });

        pageCardMap.set(pg.uid, {
          card: card,
          wrap: wrap,
          canvas: canvas,
          cropRectEl: cropRect,
          statusEl: statusEl,
          check: chk,
          rendered: false,
          queued: false,
          renderTask: null
        });

        syncPageCardOverlay(pg);
        if (thumbObserver) thumbObserver.observe(wrap);
        frag.appendChild(card);
      })(i);
    }
    dom.pageGrid.appendChild(frag);
    updateCardScopeClasses();
    if (!thumbObserver) hydrateGridFallback();
  }

  /* ----- Page Scope Selection & Custom Range Helpers ----- */
  function parsePageRange(text, maxPage) {
    var set = new Set();
    var parts = String(text || '').split(/[,،]+/);
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i].trim();
      if (!seg) continue;
      var rangeMatch = seg.match(/^(\d+)\s*[-–]\s*(\d+)$/);
      if (rangeMatch) {
        var a = parseInt(rangeMatch[1], 10);
        var b = parseInt(rangeMatch[2], 10);
        if (a >= 1 && b >= 1) {
          var lo = Math.min(a, b);
          var hi = Math.min(maxPage, Math.max(a, b));
          for (var n = lo; n <= hi; n++) set.add(n);
        }
      } else if (/^\d+$/.test(seg)) {
        var single = parseInt(seg, 10);
        if (single >= 1 && single <= maxPage) set.add(single);
      } else {
        return null;
      }
    }
    return set;
  }

  function formatCompactRanges(nums) {
    if (!nums.length) return '';
    nums.sort(function (a, b) { return a - b; });
    var out = [];
    var s = nums[0];
    var e = nums[0];
    for (var i = 1; i < nums.length; i++) {
      if (nums[i] === e + 1) {
        e = nums[i];
      } else {
        out.push(s === e ? String(s) : (s + '-' + e));
        s = e = nums[i];
      }
    }
    out.push(s === e ? String(s) : (s + '-' + e));
    return out.join(', ');
  }

  function syncCustomRangeFromSelections() {
    var nums = [];
    for (var i = 0; i < state.pages.length; i++) {
      if (state.pages[i].selected) nums.push(i + 1);
    }
    state.rangeText = formatCompactRanges(nums);
    if (dom.inpCustomRange) dom.inpCustomRange.value = state.rangeText;
    if (dom.rangeHint) {
      dom.rangeHint.classList.remove('is-err');
      dom.rangeHint.textContent = tr('pcr_range_hint', 'Select pages using checkboxes in Pages Grid or enter a page range.');
    }
  }

  function applySelectionRule(mode) {
    if (!state.pages.length) return;
    pushUndo();
    for (var i = 0; i < state.pages.length; i++) {
      var pgNum = i + 1;
      if (mode === 'all') state.pages[i].selected = true;
      else if (mode === 'none') state.pages[i].selected = false;
      else if (mode === 'odd') state.pages[i].selected = (pgNum % 2 === 1);
      else if (mode === 'even') state.pages[i].selected = (pgNum % 2 === 0);
    }
    syncCustomRangeFromSelections();
    updateCardScopeClasses();
  }

  /* ----- Workspace Add Files, Validation & Cleanup ----- */
  function isValidPdfCandidate(file) {
    if (!file) return false;
    var nameOk = /\.pdf$/i.test(file.name || '');
    var mimeOk = !file.type || file.type === 'application/pdf' || file.type === 'application/x-pdf';
    return nameOk && mimeOk;
  }

  async function addPdfFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var incoming = Array.prototype.slice.call(fileList);
    var runningTotal = 0;
    for (var f = 0; f < state.files.length; f++) runningTotal += state.files[f].size;

    var addedPagesCount = 0;
    var addedFilesCount = 0;
    var skippedLimit = false;
    state.isBusy = true;
    updateHistoryButtons();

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

        var bytes;
        try {
          bytes = new Uint8Array(await file.arrayBuffer());
        } catch (_readErr) {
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
          if (isEncryptedPdfError(encErr)) {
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
          if (isEncryptedPdfError(parseErr)) {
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
        fileMap.set(fileId, state.files[state.files.length - 1]);

        for (var p = 0; p < numPages; p++) {
          var pgPage = await pdfjsDoc.getPage(p + 1);
          var vp = pgPage.getViewport({ scale: 1 });
          var invTransform = pdfjsLib.Util.inverseTransform(vp.transform);
          state.pages.push({
            uid: nextPageUid++,
            fileId: fileId,
            fileNum: fileId,
            fileName: cleanName,
            color: color,
            srcPageIndex: p,
            visW: vp.width || 595.28,
            visH: vp.height || 841.89,
            rotDeg: ((pgPage.rotate || 0) % 360 + 360) % 360,
            invTransform: invTransform,
            crop: { top: 0, bottom: 0, left: 0, right: 0 },
            selected: true
          });
          addedPagesCount++;
        }

        if (state.files.length === 1 && addedFilesCount === 0 && dom.inpOutName) {
          dom.inpOutName.value = sanitizeFilename(file.name, 'document-cropped') + '-cropped';
        }
        runningTotal += file.size;
        addedFilesCount++;
      }

      if (addedFilesCount > 0) {
        if (state.activePageIdx >= state.pages.length) state.activePageIdx = 0;
        syncCustomRangeFromSelections();
        syncGridDom();
        await renderActiveStagePage();
        showToast(addedPagesCount + ' ' + tr('pdf_ms_pages_added', 'pages loaded locally.'), 'ok');
      }
      if (skippedLimit) {
        showToast(tr('pdf_ms_err_size', 'Cannot add this file because it exceeds the maximum browser workspace limit (100 MB total).'), 'err');
      }
    } finally {
      state.isBusy = false;
      updateHistoryButtons();
      if (dom.fileInput) dom.fileInput.value = '';
    }
  }

  function clearWorkspace() {
    if (state.isBusy || (!state.files.length && !state.pages.length)) return;
    if (window.imgsfix && window.imgsfix.clearWorkspaceNotice) window.imgsfix.clearWorkspaceNotice();
    closePreviewModal();
    renderQueue = [];
    if (activeStageTask && typeof activeStageTask.cancel === 'function') {
      try { activeStageTask.cancel(); } catch (_e) {}
      activeStageTask = null;
    }
    zeroCanvas(dom.activePdfCanvas);
    pageCardMap.forEach(function (rec) {
      if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
        try { rec.renderTask.cancel(); } catch (_e) {}
      }
      zeroCanvas(rec.canvas);
    });
    pageCardMap.clear();
    if (dom.pageGrid) {
      while (dom.pageGrid.firstChild) dom.pageGrid.removeChild(dom.pageGrid.firstChild);
    }

    for (var i = 0; i < state.files.length; i++) {
      var f = state.files[i];
      if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
        try { f.pdfjsDoc.destroy(); } catch (_e) {}
      }
      f.bytes = null;
    }

    state.files = [];
    state.pages = [];
    state.activePageIdx = 0;
    state.undoStack = [];
    state.redoStack = [];
    state.selectedOnly = false;
    state.rangeText = '';
    fileMap.clear();
    revokeAllObjectUrls();
    syncDockControls();
    updateCardScopeClasses();
    renderActiveStagePage();
    showToast(tr('pcr_cleared', 'Workspace cleared.'), 'ok');
  }

  /* ----- Lossless Vector PDF Export via pdf-lib ----- */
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
    if (state.isBusy || !state.pages.length) return;
    if (state.selectedOnly) {
      var anySel = false;
      for (var sIdx = 0; sIdx < state.pages.length; sIdx++) {
        if (state.pages[sIdx].selected) { anySel = true; break; }
      }
      if (!anySel) {
        showToast(tr('pcr_err_no_sel', 'Please select at least one page to crop or resize.'), 'err');
        return;
      }
    }

    state.isBusy = true;
    state.cancelExport = false;
    if (dom.progressBox) dom.progressBox.classList.remove('hide');
    if (dom.progressFill) dom.progressFill.style.width = '4%';
    updateHistoryButtons();

    var loadedDocs = new Map();
    try {
      var outPdf = await PDFDocument.create();
      var total = state.pages.length;

      for (var i = 0; i < total; i++) {
        if (state.cancelExport) {
          showToast(tr('pdf_ic_cancelled', 'Cancelled.'), 'err');
          return;
        }
        if (dom.progressText) {
          dom.progressText.textContent = tr('pcr_export_prog', 'Processing page') + ' ' + (i + 1) + ' / ' + total + '...';
        }
        if (dom.progressFill) {
          dom.progressFill.style.width = Math.max(4, Math.round(((i + 0.5) / total) * 92)) + '%';
        }

        var pg = state.pages[i];
        var srcDoc = loadedDocs.get(pg.fileId);
        if (!srcDoc) {
          var fRec = fileMap.get(pg.fileId);
          srcDoc = await PDFDocument.load(fRec.bytes, { ignoreEncryption: false });
          loadedDocs.set(pg.fileId, srcDoc);
        }

        var isTarget = !state.selectedOnly || pg.selected;
        if (!isTarget) {
          var copiedArr = await outPdf.copyPages(srcDoc, [pg.srcPageIndex]);
          outPdf.addPage(copiedArr[0]);
        } else {
          var c = pg.crop;
          var pt1 = applyAffine(pg.invTransform, c.left * pg.visW, c.top * pg.visH);
          var pt2 = applyAffine(pg.invTransform, (1 - c.right) * pg.visW, (1 - c.bottom) * pg.visH);
          var minX = Math.min(pt1[0], pt2[0]);
          var maxX = Math.max(pt1[0], pt2[0]);
          var minY = Math.min(pt1[1], pt2[1]);
          var maxY = Math.max(pt1[1], pt2[1]);
          var boxW = Math.max(10, maxX - minX);
          var boxH = Math.max(10, maxY - minY);

          if (state.paper === 'keep') {
            var copyKeep = await outPdf.copyPages(srcDoc, [pg.srcPageIndex]);
            var kp = copyKeep[0];
            kp.setCropBox(minX, minY, boxW, boxH);
            kp.setMediaBox(minX, minY, boxW, boxH);
            if (typeof kp.setTrimBox === 'function') kp.setTrimBox(minX, minY, boxW, boxH);
            if (typeof kp.setBleedBox === 'function') kp.setBleedBox(minX, minY, boxW, boxH);
            var croppedVisW = Math.max(10, (1 - c.left - c.right) * pg.visW);
            var croppedVisH = Math.max(10, (1 - c.top - c.bottom) * pg.visH);
            if ((state.orient === 'portrait' && croppedVisW > croppedVisH) ||
                (state.orient === 'landscape' && croppedVisH > croppedVisW)) {
              kp.setRotation(degrees((pg.rotDeg + 90) % 360));
            }
            outPdf.addPage(kp);
          } else {
            var srcPage = srcDoc.getPage(pg.srcPageIndex);
            var targetDims = getTargetDimensionsForPage(pg);
            var emb = await outPdf.embedPage(srcPage, {
              left: minX,
              bottom: minY,
              right: maxX,
              top: maxY
            });
            var pl = computeRotatedPlacement(boxW, boxH, pg.rotDeg, targetDims.w, targetDims.h, state.fitMode);
            var newPage = outPdf.addPage([targetDims.w, targetDims.h]);
            newPage.drawPage(emb, {
              x: pl.x,
              y: pl.y,
              width: pl.width,
              height: pl.height,
              rotate: degrees(pl.rotate)
            });
          }
        }

        if (i % 8 === 0) await yieldUiThread();
      }

      if (state.cancelExport) {
        showToast(tr('pdf_ic_cancelled', 'Cancelled.'), 'err');
        return;
      }

      if (dom.progressFill) dom.progressFill.style.width = '100%';
      var outBytes = await outPdf.save();
      var outBlob = new Blob([outBytes], { type: 'application/pdf' });
      outBytes = null;
      var outName = sanitizeFilename(dom.inpOutName ? dom.inpOutName.value : 'document-cropped', 'document-cropped') + '.pdf';
      triggerDownloadBlob(outBlob, outName);
      showToast(tr('pcr_export_ok', 'Cropped & resized PDF saved locally.'), 'ok');
    } catch (_err) {
      showToast(tr('pdf_ms_export_err', 'Could not build PDF file.'), 'err');
    } finally {
      loadedDocs.clear();
      state.isBusy = false;
      state.cancelExport = false;
      if (dom.progressBox) dom.progressBox.classList.add('hide');
      if (dom.progressFill) dom.progressFill.style.width = '0%';
      updateHistoryButtons();
    }
  }

  /* ----- View / Tab / Modal Controls ----- */
  function setWorkspaceView(viewName) {
    state.view = viewName === 'grid' ? 'grid' : 'stage';
    if (dom.viewSwitch) {
      var btns = dom.viewSwitch.querySelectorAll('[data-pcr-view]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].classList.toggle('is-active', btns[i].getAttribute('data-pcr-view') === state.view);
      }
    }
    if (state.view === 'grid') hydrateGridFallback();
    renderActiveStagePage();
  }

  function setDockTab(tabName) {
    state.activeTab = tabName === 'size' ? 'size' : 'crop';
    for (var i = 0; i < dom.tabButtons.length; i++) {
      var active = dom.tabButtons[i].getAttribute('data-pcr-tab') === state.activeTab;
      dom.tabButtons[i].classList.toggle('is-active', active);
      dom.tabButtons[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
    for (var j = 0; j < dom.panes.length; j++) {
      dom.panes[j].classList.toggle('is-active', dom.panes[j].getAttribute('data-pcr-pane') === state.activeTab);
    }
    if (dom.sheetTitle) {
      dom.sheetTitle.textContent = state.activeTab === 'size'
        ? tr('pcr_tab_size', 'Page Size & Orientation')
        : tr('pcr_tab_crop', 'Crop & Margins');
    }
    if (window.innerWidth <= 1024 && dom.dock) {
      dom.dock.classList.add('is-sheet-open');
    }
  }

  function layoutModalStage() {
    if (!state.modalOpen || !dom.modalBody || !dom.modalStage || !state.pages.length) return;
    var pg = state.pages[state.modalPageIdx] || state.pages[0];
    var ar = pg.visW / pg.visH;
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

  async function renderModalPage() {
    if (!state.modalOpen || !state.pages.length || !dom.modalCanvas) return;
    var pg = state.pages[state.modalPageIdx] || state.pages[0];
    var fRec = fileMap.get(pg.fileId);
    if (!fRec || !fRec.pdfjsDoc) return;

    if (dom.modalTitle) {
      dom.modalTitle.textContent = tr('pdf_full_page_preview', 'Full-Page Preview') + ' — #' + (state.modalPageIdx + 1) + ' / ' + state.pages.length;
    }
    if (dom.modalCounter) {
      dom.modalCounter.textContent = (state.modalPageIdx + 1) + ' / ' + state.pages.length;
    }
    if (dom.btnModalPrev) dom.btnModalPrev.disabled = state.modalPageIdx <= 0;
    if (dom.btnModalNext) dom.btnModalNext.disabled = state.modalPageIdx >= state.pages.length - 1;

    updateModalCropOverlayDom();
    updateModalZoomControls();
    window.requestAnimationFrame(layoutModalStage);

    if (modalRenderTask && typeof modalRenderTask.cancel === 'function') {
      try { modalRenderTask.cancel(); } catch (_e) {}
      modalRenderTask = null;
    }

    try {
      var pdfPage = await fRec.pdfjsDoc.getPage(pg.srcPageIndex + 1);
      var scale = Math.min(3.2, Math.max(1.5, 1600 / Math.max(pg.visW, pg.visH)));
      var vp = pdfPage.getViewport({ scale: scale });
      dom.modalCanvas.width = Math.max(2, Math.floor(vp.width));
      dom.modalCanvas.height = Math.max(2, Math.floor(vp.height));
      dom.modalCanvas.dir = 'ltr';
      var ctx = dom.modalCanvas.getContext('2d');
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dom.modalCanvas.width, dom.modalCanvas.height);
      modalRenderTask = pdfPage.render({ canvasContext: ctx, viewport: vp });
      await modalRenderTask.promise;
      modalRenderTask = null;
    } catch (_e) {}
  }

  function openPreviewModal(pageIdx) {
    if (!state.pages.length || !dom.modal) return;
    state.modalOpen = true;
    state.modalPageIdx = Math.max(0, Math.min(state.pages.length - 1, pageIdx || 0));
    state.modalZoomMode = 'fit';
    state.modalZoomScale = 1;
    dom.modal.classList.add('is-open');
    renderModalPage();
  }

  function closePreviewModal() {
    state.modalOpen = false;
    if (modalRenderTask && typeof modalRenderTask.cancel === 'function') {
      try { modalRenderTask.cancel(); } catch (_e) {}
      modalRenderTask = null;
    }
    if (dom.modal) dom.modal.classList.remove('is-open');
    zeroCanvas(dom.modalCanvas);
  }

  /* ----- Event Binding ----- */
  function bindEvents() {
    function openPicker() {
      if (!state.isBusy && dom.fileInput) dom.fileInput.click();
    }

    if (dom.btnAddFiles) dom.btnAddFiles.addEventListener('click', openPicker);
    if (dom.btnInlineAdd) dom.btnInlineAdd.addEventListener('click', openPicker);
    if (dom.btnMobAdd) dom.btnMobAdd.addEventListener('click', openPicker);
    if (dom.dropCard) {
      dom.dropCard.addEventListener('click', openPicker);
      dom.dropCard.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPicker();
        }
      });
    }
    if (dom.fileInput) {
      dom.fileInput.addEventListener('change', function () {
        if (dom.fileInput.files && dom.fileInput.files.length) addPdfFiles(dom.fileInput.files);
      });
    }

    if (dom.stageDrop) {
      dom.stageDrop.addEventListener('dragover', function (e) {
        e.preventDefault();
        dom.stageDrop.classList.add('is-dragover');
      });
      dom.stageDrop.addEventListener('dragleave', function (e) {
        if (!dom.stageDrop.contains(e.relatedTarget)) {
          dom.stageDrop.classList.remove('is-dragover');
        }
      });
      dom.stageDrop.addEventListener('drop', function (e) {
        e.preventDefault();
        dom.stageDrop.classList.remove('is-dragover');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          addPdfFiles(e.dataTransfer.files);
        }
      });
    }

    if (dom.btnUndo) dom.btnUndo.addEventListener('click', handleUndo);
    if (dom.btnInlineUndo) dom.btnInlineUndo.addEventListener('click', handleUndo);
    if (dom.btnMobDeselect) dom.btnMobDeselect.addEventListener('click', function () { applySelectionRule('none'); });
    if (dom.btnMobUndo) dom.btnMobUndo.addEventListener('click', handleUndo);
    if (dom.btnRedo) dom.btnRedo.addEventListener('click', handleRedo);
    if (dom.btnClearAll) dom.btnClearAll.addEventListener('click', clearWorkspace);

    if (dom.viewSwitch) {
      dom.viewSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pcr-view]');
        if (btn) setWorkspaceView(btn.getAttribute('data-pcr-view'));
      });
    }

    if (dom.gridZoomSwitch) {
      var zBtns = dom.gridZoomSwitch.querySelectorAll('[data-zoom]');
      for (var z = 0; z < zBtns.length; z++) {
        zBtns[z].classList.toggle('is-active', zBtns[z].getAttribute('data-zoom') === state.gridZoom);
      }
      if (dom.pageGrid) {
        dom.pageGrid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
        dom.pageGrid.classList.add('is-zoom-' + state.gridZoom);
      }
      dom.gridZoomSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-zoom]');
        if (!btn || !dom.pageGrid) return;
        state.gridZoom = btn.getAttribute('data-zoom');
        safeStorageSet(ZOOM_STORAGE_KEY, state.gridZoom);
        var all = dom.gridZoomSwitch.querySelectorAll('[data-zoom]');
        for (var k = 0; k < all.length; k++) all[k].classList.toggle('is-active', all[k] === btn);
        dom.pageGrid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
        dom.pageGrid.classList.add('is-zoom-' + state.gridZoom);
      });
    }

    if (dom.btnStagePrev) {
      dom.btnStagePrev.addEventListener('click', function () {
        if (state.activePageIdx > 0) {
          state.activePageIdx--;
          renderActiveStagePage();
          updateCardScopeClasses();
        }
      });
    }
    if (dom.btnStageNext) {
      dom.btnStageNext.addEventListener('click', function () {
        if (state.activePageIdx < state.pages.length - 1) {
          state.activePageIdx++;
          renderActiveStagePage();
          updateCardScopeClasses();
        }
      });
    }
    if (dom.btnStageZoomOut) {
      dom.btnStageZoomOut.addEventListener('click', function () {
        state.stageZoom = Math.max(0.4, Number((state.stageZoom - 0.15).toFixed(2)));
        renderActiveStagePage();
      });
    }
    if (dom.btnStageZoomIn) {
      dom.btnStageZoomIn.addEventListener('click', function () {
        state.stageZoom = Math.min(2.5, Number((state.stageZoom + 0.15).toFixed(2)));
        renderActiveStagePage();
      });
    }
    if (dom.btnStagePreview) {
      dom.btnStagePreview.addEventListener('click', function () {
        openPreviewModal(state.activePageIdx);
      });
    }

    // Crop box move + 8 handles pointer interaction
    if (dom.cropBox) {
      dom.cropBox.addEventListener('pointerdown', function (e) {
        var hEl = e.target.closest('.pcr-handle');
        var mode = hEl ? hEl.getAttribute('data-handle') : 'move';
        beginCropDrag(e, mode);
      });
    }

    // Dock tabs & mobile sheet close
    for (var tb = 0; tb < dom.tabButtons.length; tb++) {
      dom.tabButtons[tb].addEventListener('click', function () {
        setDockTab(this.getAttribute('data-pcr-tab'));
      });
    }
    if (dom.btnSheetClose && dom.dock) {
      dom.btnSheetClose.addEventListener('click', function () {
        dom.dock.classList.remove('is-sheet-open');
      });
    }

    // Tab 1: Crop Mode Switcher, Auto-Crop, Unit Switcher, X/Y/W/H & Numeric Margins, Reset, Apply to All, Scope
    if (dom.cropModeSwitch) {
      dom.cropModeSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pcr-crop-mode]');
        if (!btn) return;
        state.cropMode = btn.getAttribute('data-pcr-crop-mode') === 'margins' ? 'margins' : 'area';
        syncDockControls();
        syncMarginInputsFromPage();
      });
    }
    if (dom.btnAutoCrop) {
      dom.btnAutoCrop.addEventListener('click', handleAutoCropActivePage);
    }
    if (dom.unitSwitch) {
      dom.unitSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pcr-unit]');
        if (!btn) return;
        state.unit = btn.getAttribute('data-pcr-unit');
        syncDockControls();
        syncMarginInputsFromPage();
        updateDimPill();
        for (var p = 0; p < state.pages.length; p++) syncPageCardOverlay(state.pages[p]);
      });
    }
    [
      { el: dom.inpAreaX, field: 'x' },
      { el: dom.inpAreaY, field: 'y' },
      { el: dom.inpAreaW, field: 'w' },
      { el: dom.inpAreaH, field: 'h' }
    ].forEach(function (pair) {
      if (!pair.el) return;
      var beforeSnap = null;
      pair.el.addEventListener('focus', function () {
        beforeSnap = captureSnapshot();
      });
      pair.el.addEventListener('input', function () {
        syncCropControlsFromAreaInputs(pair.field, false);
      });
      pair.el.addEventListener('change', function () {
        if (beforeSnap) {
          state.undoStack.push(beforeSnap);
          if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
          state.redoStack = [];
          beforeSnap = null;
        }
        syncCropControlsFromAreaInputs(pair.field, false);
        syncMarginInputsFromPage(false);
      });
    });
    [dom.inpTop, dom.inpBottom, dom.inpLeft, dom.inpRight].forEach(function (inp) {
      if (!inp) return;
      var beforeSnap = null;
      inp.addEventListener('focus', function () {
        beforeSnap = captureSnapshot();
      });
      inp.addEventListener('input', function () {
        syncCropControlsFromInputs(false);
      });
      inp.addEventListener('change', function () {
        if (beforeSnap) {
          state.undoStack.push(beforeSnap);
          if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
          state.redoStack = [];
          beforeSnap = null;
        }
        syncCropControlsFromInputs(false);
        syncMarginInputsFromPage(false);
      });
    });

    if (dom.btnResetCrop) {
      dom.btnResetCrop.addEventListener('click', function () {
        var pg = state.pages[state.activePageIdx];
        if (!pg || state.isBusy) return;
        pushUndo();
        pg.crop = { top: 0, bottom: 0, left: 0, right: 0 };
        syncAllUiAfterChange();
        showToast(tr('pcr_reset_ok', 'Crop reset for active page.'), 'ok');
      });
    }
    if (dom.btnApplyAll) {
      dom.btnApplyAll.addEventListener('click', function () {
        var active = state.pages[state.activePageIdx];
        if (!active || state.isBusy) return;
        pushUndo();
        for (var i = 0; i < state.pages.length; i++) {
          state.pages[i].crop = {
            top: active.crop.top,
            bottom: active.crop.bottom,
            left: active.crop.left,
            right: active.crop.right
          };
        }
        syncAllUiAfterChange();
        showToast(tr('pcr_apply_all_ok', 'Crop margins applied to all pages.'), 'ok');
      });
    }

    if (dom.chkSelectedOnly) {
      dom.chkSelectedOnly.addEventListener('change', function () {
        pushUndo();
        state.selectedOnly = dom.chkSelectedOnly.checked;
        syncDockControls();
        updateCardScopeClasses();
      });
    }
    if (dom.btnSelAll) dom.btnSelAll.addEventListener('click', function () { applySelectionRule('all'); });
    if (dom.btnSelNone) dom.btnSelNone.addEventListener('click', function () { applySelectionRule('none'); });
    if (dom.btnSelOdd) dom.btnSelOdd.addEventListener('click', function () { applySelectionRule('odd'); });
    if (dom.btnSelEven) dom.btnSelEven.addEventListener('click', function () { applySelectionRule('even'); });
    if (dom.inpCustomRange) {
      dom.inpCustomRange.addEventListener('input', function () {
        state.rangeText = dom.inpCustomRange.value;
        var parsed = parsePageRange(state.rangeText, state.pages.length);
        if (!parsed) {
          if (dom.rangeHint) {
            dom.rangeHint.classList.add('is-err');
            dom.rangeHint.textContent = tr('pwm_range_err', 'Enter valid page numbers or ranges such as 1-3, 5.');
          }
          return;
        }
        if (dom.rangeHint) {
          dom.rangeHint.classList.remove('is-err');
          dom.rangeHint.textContent = tr('pcr_range_hint', 'Select pages using checkboxes in Pages Grid or enter a page range.');
        }
        for (var i = 0; i < state.pages.length; i++) {
          state.pages[i].selected = parsed.has(i + 1);
        }
        updateCardScopeClasses();
      });
    }

    // Tab 2: Paper Size, Custom Size, Orientation, Fit Mode
    if (dom.paperPresets) {
      dom.paperPresets.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pcr-paper]');
        if (!btn) return;
        pushUndo();
        state.paper = btn.getAttribute('data-pcr-paper');
        syncAllUiAfterChange();
      });
    }
    if (dom.customUnitSwitch) {
      dom.customUnitSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pcr-cunit]');
        if (!btn) return;
        var nextUnit = btn.getAttribute('data-pcr-cunit');
        var curWpt = unitToPt(state.customW, state.customUnit) || 595.28;
        var curHpt = unitToPt(state.customH, state.customUnit) || 841.89;
        state.customUnit = nextUnit;
        state.customW = Number(ptToUnit(curWpt, nextUnit).toFixed(nextUnit === 'pt' ? 0 : (nextUnit === 'in' ? 2 : 1)));
        state.customH = Number(ptToUnit(curHpt, nextUnit).toFixed(nextUnit === 'pt' ? 0 : (nextUnit === 'in' ? 2 : 1)));
        syncAllUiAfterChange();
      });
    }
    if (dom.inpCustomW) {
      dom.inpCustomW.addEventListener('input', function () {
        var v = Number(dom.inpCustomW.value);
        if (isFinite(v) && v >= 5) {
          state.customW = v;
          updateDynamicCounters();
          for (var i = 0; i < state.pages.length; i++) syncPageCardOverlay(state.pages[i]);
        }
      });
    }
    if (dom.inpCustomH) {
      dom.inpCustomH.addEventListener('input', function () {
        var v = Number(dom.inpCustomH.value);
        if (isFinite(v) && v >= 5) {
          state.customH = v;
          updateDynamicCounters();
          for (var i = 0; i < state.pages.length; i++) syncPageCardOverlay(state.pages[i]);
        }
      });
    }
    if (dom.orientSwitch) {
      dom.orientSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pcr-orient]');
        if (!btn) return;
        pushUndo();
        state.orient = btn.getAttribute('data-pcr-orient');
        syncAllUiAfterChange();
      });
    }
    if (dom.fitSwitch) {
      dom.fitSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pcr-fit]');
        if (!btn) return;
        pushUndo();
        state.fitMode = btn.getAttribute('data-pcr-fit');
        syncAllUiAfterChange();
      });
    }

    // Export & Cancel
    if (dom.btnExport) dom.btnExport.addEventListener('click', handleExportPdf);
    if (dom.btnMobDownload) dom.btnMobDownload.addEventListener('click', handleExportPdf);
    if (dom.btnTopMobDownload) dom.btnTopMobDownload.addEventListener('click', handleExportPdf);
    if (dom.btnCancel) {
      dom.btnCancel.addEventListener('click', function () {
        state.cancelExport = true;
      });
    }

    // Modal Controls
    if (dom.btnModalClose) dom.btnModalClose.addEventListener('click', closePreviewModal);
    if (dom.modal) {
      dom.modal.addEventListener('click', function (e) {
        if (e.target === dom.modal) closePreviewModal();
      });
    }
    if (dom.btnModalPrev) {
      dom.btnModalPrev.addEventListener('click', function () {
        if (state.modalPageIdx > 0) {
          state.modalPageIdx--;
          renderModalPage();
        }
      });
    }
    if (dom.btnModalNext) {
      dom.btnModalNext.addEventListener('click', function () {
        if (state.modalPageIdx < state.pages.length - 1) {
          state.modalPageIdx++;
          renderModalPage();
        }
      });
    }
    if (dom.btnModalZoomOut) {
      dom.btnModalZoomOut.addEventListener('click', function () {
        state.modalZoomMode = 'custom';
        state.modalZoomScale = Math.max(0.5, Number((state.modalZoomScale - 0.25).toFixed(2)));
        updateModalZoomControls();
        layoutModalStage();
      });
    }
    if (dom.btnModalZoomIn) {
      dom.btnModalZoomIn.addEventListener('click', function () {
        state.modalZoomMode = 'custom';
        state.modalZoomScale = Math.min(5.0, Number((state.modalZoomScale + 0.25).toFixed(2)));
        updateModalZoomControls();
        layoutModalStage();
      });
    }
    if (dom.btnModalZoomFit) {
      dom.btnModalZoomFit.addEventListener('click', function () {
        state.modalZoomMode = 'fit';
        state.modalZoomScale = 1;
        updateModalZoomControls();
        layoutModalStage();
      });
    }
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
        state.modalZoomMode = 'custom';
        state.modalZoomScale = nextZoom;
        updateModalZoomControls();
        layoutModalStage();
        var ratio = nextZoom / prevZoom;
        if (ratio !== 1 && Number.isFinite(ratio)) {
          dom.modalBody.scrollLeft = Math.max(0, Math.round(absX * ratio - cx));
          dom.modalBody.scrollTop = Math.max(0, Math.round(absY * ratio - cy));
        }
      }, { passive: false });
    }

    // Layout-independent keyboard shortcuts (e.code)
    document.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      var isTyping = tag === 'input' || tag === 'textarea' || e.target.isContentEditable;

      if (state.modalOpen && e.code === 'Escape') {
        e.preventDefault();
        closePreviewModal();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        if (state.pages.length) {
          e.preventDefault();
          handleExportPdf();
        }
        return;
      }

      if (isTyping) return;

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (!state.pages.length) return;
      var pg = state.pages[state.activePageIdx];
      if (!pg) return;

      if (e.shiftKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
        e.preventDefault();
        var step = 0.008;
        pushUndo();
        var boxW = 1 - pg.crop.left - pg.crop.right;
        var boxH = 1 - pg.crop.top - pg.crop.bottom;
        var nl = pg.crop.left + (e.code === 'ArrowLeft' ? -step : (e.code === 'ArrowRight' ? step : 0));
        var nt = pg.crop.top + (e.code === 'ArrowUp' ? -step : (e.code === 'ArrowDown' ? step : 0));
        nl = Math.max(0, Math.min(1 - boxW, nl));
        nt = Math.max(0, Math.min(1 - boxH, nt));
        pg.crop = clampCropValues({
          left: nl,
          right: Math.max(0, 1 - nl - boxW),
          top: nt,
          bottom: Math.max(0, 1 - nt - boxH)
        });
        syncAllUiAfterChange();
        return;
      }

      if (e.code === 'ArrowLeft' && !state.modalOpen) {
        if (state.activePageIdx > 0) {
          e.preventDefault();
          state.activePageIdx--;
          renderActiveStagePage();
          updateCardScopeClasses();
        }
      } else if (e.code === 'ArrowRight' && !state.modalOpen) {
        if (state.activePageIdx < state.pages.length - 1) {
          e.preventDefault();
          state.activePageIdx++;
          renderActiveStagePage();
          updateCardScopeClasses();
        }
      }
    });

    window.addEventListener('resize', function () {
      if (state.modalOpen) layoutModalStage();
      else if (state.pages.length && state.view === 'stage') renderActiveStagePage();
    });

    window.addEventListener('beforeunload', function () {
      revokeAllObjectUrls();
      zeroCanvas(dom.activePdfCanvas);
      zeroCanvas(dom.modalCanvas);
    });
  }

  /* ----- Boot ----- */
  function init() {
    syncDockControls();
    syncMarginInputsFromPage();
    updateCardScopeClasses();
    updateDynamicCounters();
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
