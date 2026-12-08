import * as XLSX from 'xlsx';
import { PDFDocument, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import {
  createTtfFontkitAdapter,
  parseTtfFont,
  loadLocalPdfFontBytes,
  preparePdfVisualText
} from './pdf-text-engine.js';

(function () {
  'use strict';

  var MAX_TOTAL_BYTES = 100 * 1024 * 1024;
  var MAX_ROWS_PER_SHEET = 12000;
  var MAX_COLS_PER_SHEET = 120;
  var MAX_CANVAS_DIM = 12000;
  var MAX_CANVAS_PIXELS = 64000000;
  var MAX_HISTORY = 40;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var TRASH_ICON_PATHS = ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'];

  var FILE_PALETTE = [
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' },
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' }
  ];

  var PAPER_SIZES = {
    a4:     { pxW: 794,  pxH: 1123, ptW: 595.28, ptH: 841.89 },
    letter: { pxW: 816,  pxH: 1056, ptW: 612,    ptH: 792 },
    a3:     { pxW: 1123, pxH: 1587, ptW: 841.89, ptH: 1190.55 },
    a5:     { pxW: 559,  pxH: 794,  ptW: 419.53, ptH: 595.28 }
  };

  var MARGINS_PX = {
    narrow: 34,
    medium: 54,
    wide: 78
  };

  var THEMES = {
    classic: {
      paperBg: '#ffffff',
      headerBg: '#f8fafc',
      headerFg: '#0f172a',
      headerBorder: '#94a3b8',
      zebraBg: '#ffffff',
      evenBg: '#ffffff',
      rcHeaderBg: '#f1f5f9',
      rcHeaderFg: '#475569',
      gridColor: '#cbd5e1',
      textColor: '#0f172a',
      mutedColor: '#475569',
      accentColor: '#1a5fff',
      fontPx: 12.5,
      padX: 7,
      padY: 5,
      lineRatio: 1.38
    },
    zebra: {
      paperBg: '#ffffff',
      headerBg: '#dbeafe',
      headerFg: '#1e3a8a',
      headerBorder: '#93c5fd',
      zebraBg: '#f8fafc',
      evenBg: '#ffffff',
      rcHeaderBg: '#eff6ff',
      rcHeaderFg: '#1e40af',
      gridColor: '#cbd5e1',
      textColor: '#0f172a',
      mutedColor: '#475569',
      accentColor: '#2563eb',
      fontPx: 12.5,
      padX: 7,
      padY: 5,
      lineRatio: 1.38
    },
    financial: {
      paperBg: '#ffffff',
      headerBg: '#1e3a8a',
      headerFg: '#ffffff',
      headerBorder: '#1e3a8a',
      zebraBg: '#f1f5f9',
      evenBg: '#ffffff',
      rcHeaderBg: '#e2e8f0',
      rcHeaderFg: '#1e293b',
      gridColor: '#cbd5e1',
      textColor: '#0f172a',
      mutedColor: '#334155',
      accentColor: '#1e3a8a',
      fontPx: 12.5,
      padX: 8,
      padY: 5.5,
      lineRatio: 1.38
    },
    compact: {
      paperBg: '#ffffff',
      headerBg: '#e2e8f0',
      headerFg: '#0f172a',
      headerBorder: '#64748b',
      zebraBg: '#f8fafc',
      evenBg: '#ffffff',
      rcHeaderBg: '#f1f5f9',
      rcHeaderFg: '#475569',
      gridColor: '#cbd5e1',
      textColor: '#0f172a',
      mutedColor: '#475569',
      accentColor: '#1a5fff',
      fontPx: 10.5,
      padX: 4.5,
      padY: 3.5,
      lineRatio: 1.28
    }
  };

  /* ----- General Helpers ----- */
  function api() {
    return window.imgsfix || null;
  }

  function isAr() {
    return document.documentElement.lang === 'ar';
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

  function sanitizeFilename(raw, fallback) {
    var base = String(raw || fallback || 'spreadsheet-report')
      .replace(/\.(pdf|zip|xlsx|xls|ods|csv|tsv)$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'spreadsheet-report';
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function toArabicIndic(n) {
    var map = ['\u0660', '\u0661', '\u0662', '\u0663', '\u0664', '\u0665', '\u0666', '\u0667', '\u0668', '\u0669'];
    return String(n).replace(/\d/g, function (d) {
      return map[Number(d)];
    });
  }

  function excelColLetter(idx) {
    var s = '';
    var n = idx;
    while (n >= 0) {
      s = String.fromCharCode(65 + (n % 26)) + s;
      n = Math.floor(n / 26) - 1;
    }
    return s;
  }

  function zeroCanvas(cv) {
    if (!cv) return;
    try {
      var c = cv.getContext('2d');
      if (c) c.clearRect(0, 0, cv.width, cv.height);
      cv.width = 0;
      cv.height = 0;
    } catch (_e) {}
  }

  function yieldToUi() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  function getExtension(name) {
    var s = String(name || '');
    var dot = s.lastIndexOf('.');
    return dot !== -1 ? s.slice(dot + 1).toLowerCase() : '';
  }

  function hasZipSignature(uint8) {
    return Boolean(uint8 && uint8.length >= 4 && uint8[0] === 0x50 && uint8[1] === 0x4B);
  }

  function hasOle2Signature(uint8) {
    if (!uint8 || uint8.length < 8) return false;
    return (
      uint8[0] === 0xD0 &&
      uint8[1] === 0xCF &&
      uint8[2] === 0x11 &&
      uint8[3] === 0xE0 &&
      uint8[4] === 0xA1 &&
      uint8[5] === 0xB1 &&
      uint8[6] === 0x1A &&
      uint8[7] === 0xE1
    );
  }

  function looksLikeXmlStart(uint8) {
    if (!uint8 || !uint8.length) return false;
    var limit = Math.min(uint8.length, 64);
    for (var i = 0; i < limit; i++) {
      var b = uint8[i];
      if (b === 0xEF || b === 0xBB || b === 0xBF || b === 32 || b === 9 || b === 10 || b === 13) continue;
      return b === 60; // '<'
    }
    return false;
  }

  function looksBinaryBuffer(uint8) {
    var len = Math.min(uint8.length, 4096);
    var bad = 0;
    for (var i = 0; i < len; i++) {
      var b = uint8[i];
      if (b === 0) return true;
      if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12) bad++;
    }
    return bad > Math.max(4, len * 0.08);
  }

  function countArabicChars(str) {
    var m = String(str || '').match(/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/g);
    return m ? m.length : 0;
  }

  function countLatinChars(str) {
    var m = String(str || '').match(/[A-Za-z]/g);
    return m ? m.length : 0;
  }

  function hasArabicChar(str) {
    return /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(str || ''));
  }

  function isPureNumericCell(str) {
    var t = String(str || '').trim();
    if (!t) return false;
    return /^[+\-\u2212]?[$€£¥]?\s*[\d,.\u0660-\u0669]+(?:\s*[%$€£¥SARUSD]+)?$/i.test(t);
  }

  function detectTextDirection(text, forcedDir) {
    if (forcedDir === 'rtl' || forcedDir === 'ltr') return forcedDir;
    var s = String(text || '');
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if ((c >= 0x0600 && c <= 0x06FF) || (c >= 0x0750 && c <= 0x077F) || (c >= 0xFB50 && c <= 0xFEFF) || (c >= 0x0590 && c <= 0x05FF)) {
        return 'rtl';
      }
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 0x00C0 && c <= 0x024F)) {
        return 'ltr';
      }
    }
    return isAr() ? 'rtl' : 'ltr';
  }

  function decodeDelimitedSmart(uint8) {
    if (!uint8 || !uint8.length) return '';
    var hasUtf8Bom = uint8.length >= 3 && uint8[0] === 0xEF && uint8[1] === 0xBB && uint8[2] === 0xBF;
    if (hasUtf8Bom) {
      return new TextDecoder('utf-8').decode(uint8.subarray(3));
    }

    var utf8Text = null;
    try {
      utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(uint8);
    } catch (_e) {
      utf8Text = null;
    }

    if (utf8Text !== null) {
      return utf8Text;
    }

    // Fallback for Windows-1256 (standard Arabic CSV exports from older Excel versions)
    try {
      var w1256 = new TextDecoder('windows-1256').decode(uint8);
      if (countArabicChars(w1256) > 0) return w1256;
    } catch (_e2) {}

    return new TextDecoder('utf-8', { fatal: false }).decode(uint8);
  }

  /* ----- State ----- */
  var state = {
    docs: [], // { id, name, ext, sizeBytes, color, sheets: [...] }
    activeFilterDocId: 'all',
    focusedSheetId: null,
    paperSize: 'a4',
    customWidth: 210,
    customHeight: 297,
    customUnit: 'mm',
    orientation: 'landscape',
    margin: 'medium',
    fitMode: 'fit', // 'fit' | 'split'
    themeId: 'classic',
    dir: 'auto', // 'auto' | 'rtl' | 'ltr'
    repeatHeader: true,
    showGridlines: true,
    showRowColHeaders: false,
    headerText: '',
    pageNumbers: true,
    batchMode: 'merge', // 'merge' | 'zip'
    zoom: 'md',
    outName: 'spreadsheet-report',
    busy: false,
    cancelRequested: false,
    loadingStage: false,
    docNoticeKey: null,
    pages: [],
    selectedUids: new Set(),
    modalIdx: 0,
    modalZoomMode: 'fit',
    modalZoomScale: 1
  };

  var docSeq = 1;
  var loadOrderSeq = 1;
  var sheetSeq = 1;
  var fileArchive = new Map(); // docId -> File / Blob / metadata
  var undoStack = [];
  var redoStack = [];
  var repaginateTimer = null;
  var isApplyingHistory = false;

  var measureCanvas = document.createElement('canvas');
  var measureCtx = measureCanvas.getContext('2d');

  /* ----- DOM Cache ----- */
  var dom = {
    fileInput: document.getElementById('pxpFileInput'),
    stageDrop: document.getElementById('pxpStageDrop'),
    dropzone: document.getElementById('pxpDropzone'),
    dropCard: document.getElementById('pxpDropCard'),
    previewScroll: document.getElementById('pxpPreviewScroll'),
    sheetsWrap: document.getElementById('pxpSheetsWrap'),
    stageProgress: document.getElementById('pxpStageProgress'),
    stageProgFile: document.getElementById('pxpStageProgFile'),
    stageProgFill: document.getElementById('pxpStageProgFill'),
    stageProgSub: document.getElementById('pxpStageProgSub'),
    btnStageCancel: document.getElementById('btnPxpStageCancel'),
    docNotice: document.getElementById('pxpDocNotice'),
    docNoticeText: document.getElementById('pxpDocNoticeText'),
    btnCloseNotice: document.getElementById('btnPxpCloseNotice'),
    docStrip: document.getElementById('pxpDocStrip'),
    btnAddFiles: document.getElementById('btnPxpAddFiles'),
    btnInlineAdd: document.getElementById('btnPxpInlineAdd'),
    btnSampleTop: document.getElementById('btnPxpSampleTop'),
    btnSampleDrop: document.getElementById('btnPxpSampleDrop'),
    btnUndo: document.getElementById('btnPxpUndo'),
    btnRedo: document.getElementById('btnPxpRedo'),
    btnRestore: document.getElementById('btnPxpRestore'),
    btnClearAll: document.getElementById('btnPxpClearAll'),
    metaStats: document.getElementById('pxpMetaStats'),
    zoomSwitch: document.getElementById('pxpZoomSwitch'),
    dock: document.getElementById('pxpDock'),
    btnDockToggle: document.getElementById('btnPxpDockToggle'),
    btnSheetClose: document.getElementById('btnPxpSheetClose'),
    fileList: document.getElementById('pxpFileList'),
    fileCountMeta: document.getElementById('pxpFileCountMeta'),
    btnSelAll: document.getElementById('btnPxpSelAll'),
    btnSelOdd: document.getElementById('btnPxpSelOdd'),
    btnSelEven: document.getElementById('btnPxpSelEven'),
    btnDeselAll: document.getElementById('btnPxpDeselAll'),
    btnDelSel: document.getElementById('btnPxpDelSel'),
    btnDelOdd: document.getElementById('btnPxpDelOdd'),
    btnDelEven: document.getElementById('btnPxpDelEven'),
    btnReverseOrder: document.getElementById('btnPxpReverseOrder'),
    btnRestoreOrder: document.getElementById('btnPxpRestoreOrder'),
    sheetSelectorBox: document.getElementById('pxpSheetSelectorBox'),
    sheetCheckList: document.getElementById('pxpSheetCheckList'),
    btnAllSheets: document.getElementById('btnPxpAllSheets'),
    colVisBox: document.getElementById('pxpColVisBox'),
    colCheckList: document.getElementById('pxpColCheckList'),
    btnAllCols: document.getElementById('btnPxpAllCols'),
    paperSizeSwitch: document.getElementById('pxpPaperSizeSwitch'),
    customSizeBox: document.getElementById('pxpCustomSizeBox'),
    inpCustomW: document.getElementById('inpPxpCustomW'),
    inpCustomH: document.getElementById('inpPxpCustomH'),
    selCustomUnit: document.getElementById('selPxpCustomUnit'),
    orientSwitch: document.getElementById('pxpOrientSwitch'),
    marginSwitch: document.getElementById('pxpMarginSwitch'),
    fitSwitch: document.getElementById('pxpFitSwitch'),
    themeSwitch: document.getElementById('pxpThemeSwitch'),
    dirSwitch: document.getElementById('pxpDirSwitch'),
    chkRepeatHeader: document.getElementById('chkPxpRepeatHeader'),
    chkGridlines: document.getElementById('chkPxpGridlines'),
    chkRowColHeaders: document.getElementById('chkPxpRowColHeaders'),
    inpHeader: document.getElementById('inpPxpHeader'),
    btnClearHeader: document.getElementById('btnPxpClearHeader'),
    chkPageNumbers: document.getElementById('chkPxpPageNumbers'),
    batchModeBox: document.getElementById('pxpBatchModeBox'),
    batchSwitch: document.getElementById('pxpBatchSwitch'),
    inpOutName: document.getElementById('inpPxpOutName'),
    outSuffix: document.getElementById('pxpOutSuffix'),
    progressBox: document.getElementById('pxpProgressBox'),
    progressText: document.getElementById('pxpProgressText'),
    progressFill: document.getElementById('pxpProgressFill'),
    btnCancel: document.getElementById('btnPxpCancel'),
    btnExport: document.getElementById('btnPxpExport'),
    ctaLabel: document.getElementById('pxpCtaLabel'),
    btnMobAdd: document.getElementById('btnPxpMobAdd'),
    btnMobUndo: document.getElementById('btnPxpMobUndo'),
    btnMobExport: document.getElementById('btnPxpMobExport'),
    btnTopMobExport: document.getElementById('btnPxpTopMobExport'),
    previewModal: document.getElementById('pxpPreviewModal'),
    modalTitle: document.getElementById('pxpModalTitle'),
    modalBody: document.getElementById('pxpModalBody'),
    modalStage: document.getElementById('pxpModalStage'),
    modalCanvas: document.getElementById('pxpModalCanvas'),
    modalCounter: document.getElementById('pxpModalCounter'),
    btnModalClose: document.getElementById('btnPxpModalClose'),
    btnModalPrev: document.getElementById('btnPxpModalPrev'),
    btnModalNext: document.getElementById('btnPxpModalNext'),
    btnModalZoomOut: document.getElementById('btnPxpModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPxpModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPxpModalZoomIn')
  };

  /* ----- Paper & Layout Metrics ----- */
  function convertToMm(val, unit) {
    var num = Number(val);
    if (!isFinite(num) || num <= 0) return 210;
    if (unit === 'cm') return num * 10;
    if (unit === 'in') return num * 25.4;
    return num;
  }

  function getPageMetrics() {
    var baseW;
    var baseH;
    if (state.paperSize === 'custom') {
      var wMm = Math.max(40, Math.min(2000, convertToMm(state.customWidth, state.customUnit)));
      var hMm = Math.max(40, Math.min(2000, convertToMm(state.customHeight, state.customUnit)));
      var ptPerMm = 72 / 25.4;
      var pxPerMm = 96 / 25.4;
      baseW = { pt: wMm * ptPerMm, px: Math.round(wMm * pxPerMm) };
      baseH = { pt: hMm * ptPerMm, px: Math.round(hMm * pxPerMm) };
    } else {
      var p = PAPER_SIZES[state.paperSize] || PAPER_SIZES.a4;
      baseW = { pt: p.ptW, px: p.pxW };
      baseH = { pt: p.ptH, px: p.pxH };
    }

    var isLand = state.orientation === 'landscape';
    var pxW = isLand ? baseH.px : baseW.px;
    var pxH = isLand ? baseW.px : baseH.px;
    var ptW = isLand ? baseH.pt : baseW.pt;
    var ptH = isLand ? baseW.pt : baseH.pt;

    var margin = MARGINS_PX[state.margin] || MARGINS_PX.medium;
    margin = Math.min(margin, Math.floor(Math.min(pxW, pxH) * 0.2));

    var headerH = state.headerText.trim() ? 34 : 0;
    var footerH = state.pageNumbers ? 34 : 0;
    var contentW = Math.max(120, pxW - margin * 2);
    var contentH = Math.max(120, pxH - margin * 2 - headerH - footerH);

    return {
      pxW: pxW,
      pxH: pxH,
      ptW: ptW,
      ptH: ptH,
      margin: margin,
      headerH: headerH,
      footerH: footerH,
      contentW: contentW,
      contentH: contentH
    };
  }

  function getTheme() {
    return THEMES[state.themeId] || THEMES.classic;
  }

  /* ----- History (Undo / Redo) ----- */
  function captureSnapshot() {
    var sheetOrderByDoc = {};
    state.docs.forEach(function (d) {
      sheetOrderByDoc[d.id] = d.sheets.map(function (sh) { return sh.id; });
    });
    return {
      docOrder: state.docs.map(function (d) { return d.id; }),
      sheetOrderByDoc: sheetOrderByDoc,
      activeFilterDocId: state.activeFilterDocId,
      focusedSheetId: state.focusedSheetId,
      selectedUids: Array.from(state.selectedUids),
      sheetsState: state.docs.reduce(function (acc, d) {
        d.sheets.forEach(function (sh) {
          acc[sh.id] = {
            isIncluded: Boolean(sh.isIncluded),
            visibleCols: sh.visibleCols.slice(),
            deletedPages: Array.from(sh.deletedPageNums || []),
            reversePages: Boolean(sh.reversePages)
          };
        });
        return acc;
      }, {}),
      paperSize: state.paperSize,
      customWidth: state.customWidth,
      customHeight: state.customHeight,
      customUnit: state.customUnit,
      orientation: state.orientation,
      margin: state.margin,
      fitMode: state.fitMode,
      themeId: state.themeId,
      dir: state.dir,
      repeatHeader: state.repeatHeader,
      showGridlines: state.showGridlines,
      showRowColHeaders: state.showRowColHeaders,
      headerText: state.headerText,
      pageNumbers: state.pageNumbers,
      batchMode: state.batchMode,
      outName: state.outName
    };
  }

  function pushHistorySnapshot() {
    if (isApplyingHistory) return;
    undoStack.push(captureSnapshot());
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
    updateHistoryButtons();
  }

  function applySnapshot(snap) {
    if (!snap) return;
    isApplyingHistory = true;
    try {
      var docMap = new Map();
      state.docs.forEach(function (d) { docMap.set(d.id, d); });
      var restoredDocs = [];
      for (var i = 0; i < snap.docOrder.length; i++) {
        var did = snap.docOrder[i];
        var found = docMap.get(did);
        if (!found && fileArchive.has(did)) {
          found = fileArchive.get(did);
        }
        if (found) {
          var ordIds = snap.sheetOrderByDoc && snap.sheetOrderByDoc[did];
          if (Array.isArray(ordIds) && ordIds.length) {
            var shMap = new Map();
            found.sheets.forEach(function (s) { shMap.set(s.id, s); });
            var reordered = [];
            ordIds.forEach(function (sid) {
              if (shMap.has(sid)) { reordered.push(shMap.get(sid)); shMap.delete(sid); }
            });
            shMap.forEach(function (rem) { reordered.push(rem); });
            found.sheets = reordered;
          }
          found.sheets.forEach(function (sh) {
            var st = snap.sheetsState[sh.id];
            if (st) {
              sh.isIncluded = Boolean(st.isIncluded);
              sh.visibleCols = st.visibleCols ? st.visibleCols.slice() : sh.visibleCols;
              sh.deletedPageNums = new Set(st.deletedPages || []);
              sh.reversePages = Boolean(st.reversePages);
            }
          });
          restoredDocs.push(found);
        }
      }
      state.docs = restoredDocs;
      state.selectedUids = new Set(Array.isArray(snap.selectedUids) ? snap.selectedUids : []);
      state.activeFilterDocId = (snap.activeFilterDocId === 'all' || restoredDocs.some(function (d) { return d.id === snap.activeFilterDocId; }))
        ? snap.activeFilterDocId
        : 'all';
      state.focusedSheetId = snap.focusedSheetId;
      state.paperSize = snap.paperSize || 'a4';
      state.customWidth = snap.customWidth || 210;
      state.customHeight = snap.customHeight || 297;
      state.customUnit = snap.customUnit || 'mm';
      state.orientation = snap.orientation || 'landscape';
      state.margin = snap.margin || 'medium';
      state.fitMode = snap.fitMode || 'fit';
      state.themeId = snap.themeId || 'classic';
      state.dir = snap.dir || 'auto';
      state.repeatHeader = Boolean(snap.repeatHeader);
      state.showGridlines = Boolean(snap.showGridlines);
      state.showRowColHeaders = Boolean(snap.showRowColHeaders);
      state.headerText = snap.headerText || '';
      state.pageNumbers = Boolean(snap.pageNumbers);
      state.batchMode = snap.batchMode || 'merge';
      state.outName = snap.outName || 'spreadsheet-report';

      syncControlsToState();
      renderFileQueue();
      renderDocFilterStrip();
      renderSheetAndColumnControls();
      repaginateAllDocuments();
    } finally {
      isApplyingHistory = false;
      updateHistoryButtons();
    }
  }

  function undoHistory() {
    if (!undoStack.length || state.busy || state.loadingStage) return;
    var prev = undoStack.pop();
    redoStack.push(captureSnapshot());
    applySnapshot(prev);
  }

  function redoHistory() {
    if (!redoStack.length || state.busy || state.loadingStage) return;
    var nxt = redoStack.pop();
    undoStack.push(captureSnapshot());
    applySnapshot(nxt);
  }

  function countTotalDeletedPages() {
    var count = 0;
    state.docs.forEach(function (d) {
      d.sheets.forEach(function (sh) {
        if (sh.deletedPageNums) count += sh.deletedPageNums.size;
      });
    });
    return count;
  }

  function updateBulkActionsUi() {
    var vis = getFilteredPages();
    var validUids = new Set();
    for (var i = 0; i < state.pages.length; i++) validUids.add(state.pages[i].uid);
    state.selectedUids.forEach(function (uid) {
      if (!validUids.has(uid)) state.selectedUids.delete(uid);
    });

    var hasPages = vis.length > 0;
    var selCount = state.selectedUids.size;
    var busy = state.busy || state.loadingStage;

    if (dom.btnSelAll) dom.btnSelAll.disabled = !hasPages || selCount === vis.length || busy;
    if (dom.btnSelOdd) dom.btnSelOdd.disabled = !hasPages || busy;
    if (dom.btnSelEven) dom.btnSelEven.disabled = !hasPages || busy;
    if (dom.btnDeselAll) dom.btnDeselAll.disabled = !selCount || busy;
    if (dom.btnDelSel) {
      dom.btnDelSel.disabled = !selCount || busy;
      dom.btnDelSel.textContent = tr('pdf_ms_del_selected', 'Delete Selected (0)').replace(/\(\d+\)|\(\u0660\)/, '(' + selCount + ')');
      if (dom.btnDelSel.textContent.indexOf('(') === -1) dom.btnDelSel.textContent += ' (' + selCount + ')';
    }
    if (dom.btnDelOdd) dom.btnDelOdd.disabled = !hasPages || busy;
    if (dom.btnDelEven) dom.btnDelEven.disabled = vis.length < 2 || busy;
    if (dom.btnReverseOrder) dom.btnReverseOrder.disabled = vis.length < 2 || busy;
    if (dom.btnRestoreOrder) dom.btnRestoreOrder.disabled = !state.pages.length || busy;
  }

  function updateHistoryButtons() {
    var hasDeleted = countTotalDeletedPages() > 0;
    var disUndo = !undoStack.length || state.busy || state.loadingStage;
    var disRedo = !redoStack.length || state.busy || state.loadingStage;
    if (dom.btnUndo) dom.btnUndo.disabled = disUndo;
    if (dom.btnMobUndo) dom.btnMobUndo.disabled = disUndo;
    if (dom.btnRedo) dom.btnRedo.disabled = disRedo;
    if (dom.btnRestore) {
      dom.btnRestore.classList.toggle('hide', !hasDeleted);
      dom.btnRestore.disabled = !hasDeleted || state.busy || state.loadingStage;
    }
    updateBulkActionsUi();
  }

  function restoreAllDeletedPages() {
    if (!countTotalDeletedPages()) return;
    pushHistorySnapshot();
    state.docs.forEach(function (d) {
      d.sheets.forEach(function (sh) {
        if (sh.deletedPageNums) sh.deletedPageNums.clear();
      });
    });
    repaginateAllDocuments();
    updateHistoryButtons();
    showToast(tr('pwt_toast_restored', isAr() ? 'تمت استعادة الصفحات المحذوفة' : 'Deleted pages restored'), 'success');
  }

  function deleteSinglePage(docId, sheetId, pageNum) {
    var doc = state.docs.find(function (d) { return d.id === docId; });
    if (!doc) return;
    var sh = doc.sheets.find(function (s) { return s.id === sheetId; });
    if (!sh) return;
    pushHistorySnapshot();
    if (!sh.deletedPageNums) sh.deletedPageNums = new Set();
    sh.deletedPageNums.add(pageNum);
    state.selectedUids.delete(docId + ':' + sheetId + ':' + pageNum);
    repaginateAllDocuments();
    updateHistoryButtons();
  }

  function selectOddOrEvenPages(wantOdd) {
    if (state.busy || state.loadingStage) return;
    var vis = getFilteredPages();
    if (!vis.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < vis.length; i++) {
      var pos1 = i + 1;
      if ((pos1 % 2 === 1) === wantOdd) state.selectedUids.add(vis[i].uid);
    }
    renderSheetGallery();
    updateBulkActionsUi();
  }

  function selectAllPages() {
    if (state.busy || state.loadingStage) return;
    var vis = getFilteredPages();
    if (!vis.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < vis.length; i++) state.selectedUids.add(vis[i].uid);
    renderSheetGallery();
    updateBulkActionsUi();
  }

  function deselectAllPages() {
    if (!state.selectedUids.size) return;
    state.selectedUids.clear();
    renderSheetGallery();
    updateBulkActionsUi();
  }

  function deleteSelectedPages() {
    if (state.busy || state.loadingStage || !state.selectedUids.size) return;
    pushHistorySnapshot();
    var vis = getFilteredPages();
    for (var i = 0; i < vis.length; i++) {
      var pg = vis[i];
      if (!state.selectedUids.has(pg.uid)) continue;
      var doc = state.docs.find(function (d) { return d.id === pg.docId; });
      var sh = doc && doc.sheets.find(function (s) { return s.id === pg.sheetId; });
      if (sh) {
        if (!sh.deletedPageNums) sh.deletedPageNums = new Set();
        sh.deletedPageNums.add(pg.sheetPageNum);
      }
    }
    state.selectedUids.clear();
    repaginateAllDocuments();
    updateHistoryButtons();
  }

  function deleteOddOrEvenPages(wantOdd) {
    if (state.busy || state.loadingStage) return;
    var vis = getFilteredPages();
    if (!vis.length) return;
    pushHistorySnapshot();
    for (var i = 0; i < vis.length; i++) {
      var pos1 = i + 1;
      if ((pos1 % 2 === 1) !== wantOdd) continue;
      var pg = vis[i];
      var doc = state.docs.find(function (d) { return d.id === pg.docId; });
      var sh = doc && doc.sheets.find(function (s) { return s.id === pg.sheetId; });
      if (sh) {
        if (!sh.deletedPageNums) sh.deletedPageNums = new Set();
        sh.deletedPageNums.add(pg.sheetPageNum);
        state.selectedUids.delete(pg.uid);
      }
    }
    repaginateAllDocuments();
    updateHistoryButtons();
  }

  function reversePagesOrder() {
    if (state.busy || state.loadingStage || getFilteredPages().length < 2) return;
    pushHistorySnapshot();
    if (state.activeFilterDocId === 'all') {
      state.docs.reverse();
      state.docs.forEach(function (d) {
        d.sheets.reverse();
        d.sheets.forEach(function (sh) { sh.reversePages = !sh.reversePages; });
      });
    } else {
      var doc = state.docs.find(function (d) { return d.id === state.activeFilterDocId; });
      if (doc) {
        doc.sheets.reverse();
        doc.sheets.forEach(function (sh) { sh.reversePages = !sh.reversePages; });
      }
    }
    renderFileQueue();
    renderSheetAndColumnControls();
    repaginateAllDocuments();
    updateHistoryButtons();
  }

  function restoreOriginalPagesOrder() {
    if (state.busy || state.loadingStage || !state.docs.length) return;
    pushHistorySnapshot();
    if (state.activeFilterDocId === 'all') {
      state.docs.sort(function (a, b) { return (a.loadSeq || 0) - (b.loadSeq || 0); });
      state.docs.forEach(function (d) {
        d.sheets.sort(function (a, b) { return (a.loadSeq || 0) - (b.loadSeq || 0); });
        d.sheets.forEach(function (sh) { sh.reversePages = false; });
      });
    } else {
      var doc = state.docs.find(function (d) { return d.id === state.activeFilterDocId; });
      if (doc) {
        doc.sheets.sort(function (a, b) { return (a.loadSeq || 0) - (b.loadSeq || 0); });
        doc.sheets.forEach(function (sh) { sh.reversePages = false; });
      }
    }
    renderFileQueue();
    renderSheetAndColumnControls();
    repaginateAllDocuments();
    updateHistoryButtons();
  }

  /* ----- SheetJS Parsing & Sanitization ----- */
  function detectWorkbookCharts(workbook) {
    try {
      if (workbook && workbook.Workbook && Array.isArray(workbook.Workbook.Sheets)) {
        for (var i = 0; i < workbook.Workbook.Sheets.length; i++) {
          var meta = workbook.Workbook.Sheets[i];
          if (meta && (meta.Type === 1 || meta.type === 'chart')) {
            return true;
          }
        }
      }
      if (workbook && Array.isArray(workbook.SheetNames)) {
        for (var s = 0; s < workbook.SheetNames.length; s++) {
          var nm = workbook.SheetNames[s];
          var ws = workbook.Sheets && workbook.Sheets[nm];
          if (ws && (ws['!type'] === 'chart' || (ws['!charts'] && ws['!charts'].length))) {
            return true;
          }
        }
      }
    } catch (_e) {}
    return false;
  }

  function cleanSheetMatrix(rawRows) {
    var rows = [];
    var maxCols = 0;
    var rowLimit = Math.min(rawRows.length, MAX_ROWS_PER_SHEET);
    var truncated = rawRows.length > MAX_ROWS_PER_SHEET;

    for (var r = 0; r < rowLimit; r++) {
      var rawRow = rawRows[r];
      if (!Array.isArray(rawRow)) {
        rows.push(['']);
        continue;
      }
      var colLimit = Math.min(rawRow.length, MAX_COLS_PER_SHEET);
      if (rawRow.length > MAX_COLS_PER_SHEET) truncated = true;

      var lastNonEmpty = -1;
      var cleanedRow = [];
      for (var c = 0; c < colLimit; c++) {
        var val = rawRow[c];
        var str = val === null || val === undefined ? '' : String(val).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim();
        cleanedRow.push(str);
        if (str !== '') lastNonEmpty = c;
      }

      if (lastNonEmpty >= 0) {
        maxCols = Math.max(maxCols, lastNonEmpty + 1);
      }
      rows.push(cleanedRow);
    }

    // Trim trailing completely blank rows
    while (rows.length > 1) {
      var lastR = rows[rows.length - 1];
      var hasVal = lastR.some(function (cell) { return cell !== ''; });
      if (hasVal) break;
      rows.pop();
    }

    maxCols = Math.max(1, maxCols);
    // Normalize every row length to maxCols
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].length > maxCols) {
        rows[i].length = maxCols;
      } else {
        while (rows[i].length < maxCols) rows[i].push('');
      }
    }

    var headers = [];
    var headerRow = rows[0] || [];
    for (var c2 = 0; c2 < maxCols; c2++) {
      var letter = excelColLetter(c2);
      var hText = headerRow[c2] ? headerRow[c2].slice(0, 28) : '';
      headers.push(hText ? (letter + ' · ' + hText) : (tr('pxp_col_prefix', isAr() ? 'عمود ' : 'Column ') + letter));
    }

    var visibleCols = [];
    for (var v = 0; v < maxCols; v++) visibleCols.push(true);

    return {
      rows: rows,
      colCount: maxCols,
      headers: headers,
      visibleCols: visibleCols,
      truncated: truncated
    };
  }

  async function parseSpreadsheetFile(file) {
    var name = file.name || 'spreadsheet.xlsx';
    var ext = getExtension(name);
    var supported = { xlsx: 1, xls: 1, ods: 1, csv: 1, tsv: 1 };
    if (!supported[ext]) {
      return { error: tr('pxp_err_unsupported', isAr() ? 'صيغة غير مدعومة. استخدم .xlsx أو .xls أو .ods أو .csv أو .tsv.' : 'Unsupported format. Please use .xlsx, .xls, .ods, .csv, or .tsv.') };
    }

    var buf = await file.arrayBuffer();
    var uint8 = new Uint8Array(buf);
    if (!uint8.length) {
      return { error: tr('pxp_err_empty', isAr() ? 'الملف فارغ ولا يحتوي على بيانات.' : 'This file is empty.') };
    }

    if (window.imgsfix && window.imgsfix.isEncryptedOfficeBuffer && window.imgsfix.isEncryptedOfficeBuffer(uint8)) {
      return {
        isEncrypted: true,
        error: (name ? name + ' — ' : '') + tr('office_err_encrypted', isAr()
          ? 'تعذّر فتح هذا المستند لأن الملف محمي بكلمة مرور أو مشفّر. يُرجى إزالة كلمة المرور أولاً ثم إعادة رفعه.'
          : 'Cannot open this document because it is password-protected or encrypted. Please remove the password first, then upload it again.')
      };
    }

    if ((ext === 'xlsx' || ext === 'ods') && !hasZipSignature(uint8)) {
      return { error: tr('pxp_err_corrupt', isAr() ? 'تعذر فتح جدول البيانات — الملف تالف أو صيغته غير صحيحة.' : 'Could not read spreadsheet — file appears corrupted or misnamed.') };
    }
    if (ext === 'xls' && !hasOle2Signature(uint8) && !hasZipSignature(uint8) && !looksLikeXmlStart(uint8)) {
      return { error: tr('pxp_err_corrupt', isAr() ? 'تعذر فتح جدول البيانات — الملف تالف أو صيغته غير صحيحة.' : 'Could not read spreadsheet — file appears corrupted or misnamed.') };
    }
    if ((ext === 'csv' || ext === 'tsv') && looksBinaryBuffer(uint8)) {
      return { error: tr('pxp_err_corrupt', isAr() ? 'يبدو أن ملف CSV يحتوي على بيانات ثنائية غير نصية.' : 'This CSV/TSV file contains non-text binary bytes.') };
    }

    var workbook;
    try {
      if (ext === 'csv' || ext === 'tsv') {
        var text = decodeDelimitedSmart(uint8);
        workbook = XLSX.read(text, {
          type: 'string',
          FS: ext === 'tsv' ? '\t' : undefined,
          cellDates: true,
          cellNF: true
        });
      } else {
        workbook = XLSX.read(uint8, {
          type: 'array',
          cellDates: true,
          cellNF: true
        });
      }
    } catch (_err) {
      var errTxt = String((_err && _err.message) || '');
      if (/password|encrypt|protected/i.test(errTxt)) {
        return {
          isEncrypted: true,
          error: (name ? name + ' — ' : '') + tr('office_err_encrypted', isAr()
            ? 'تعذّر فتح هذا المستند لأن الملف محمي بكلمة مرور أو مشفّر. يُرجى إزالة كلمة المرور أولاً ثم إعادة رفعه.'
            : 'Cannot open this document because it is password-protected or encrypted. Please remove the password first, then upload it again.')
        };
      }
      return { error: tr('pxp_err_corrupt', isAr() ? 'تعذر قراءة ملف الجدول. قد يكون محمياً بكلمة مرور أو تالفاً.' : 'Unable to read this spreadsheet. It may be password-protected or corrupted.') };
    }

    if (!workbook || !Array.isArray(workbook.SheetNames) || !workbook.SheetNames.length) {
      return { error: tr('pxp_err_empty', isAr() ? 'لم يتم العثور على أي أوراق بيانات داخل الملف.' : 'No worksheet tables were found inside this file.') };
    }

    var hasCharts = detectWorkbookCharts(workbook);
    var parsedSheets = [];

    for (var i = 0; i < workbook.SheetNames.length; i++) {
      var shName = String(workbook.SheetNames[i] || ('Sheet ' + (i + 1)));
      var ws = workbook.Sheets[shName];
      if (!ws) continue;
      if (ws['!type'] === 'chart') {
        hasCharts = true;
        continue;
      }

      var aoa = XLSX.utils.sheet_to_json(ws, {
        header: 1,
        raw: false,
        defval: ''
      });

      var hasAnyData = false;
      for (var r = 0; r < aoa.length && !hasAnyData; r++) {
        if (Array.isArray(aoa[r])) {
          for (var c = 0; c < aoa[r].length; c++) {
            if (String(aoa[r][c] || '').trim() !== '') {
              hasAnyData = true;
              break;
            }
          }
        }
      }
      if (!hasAnyData && workbook.SheetNames.length > 1) continue;

      var cleaned = cleanSheetMatrix(aoa);
      parsedSheets.push({
        id: 'sh-' + (sheetSeq++),
        loadSeq: parsedSheets.length + 1,
        sheetName: (ext === 'csv' || ext === 'tsv') ? sanitizeFilename(name, shName) : shName,
        isIncluded: true,
        reversePages: false,
        rows: cleaned.rows,
        colCount: cleaned.colCount,
        headers: cleaned.headers,
        visibleCols: cleaned.visibleCols,
        truncated: cleaned.truncated,
        deletedPageNums: new Set()
      });

      if (i % 3 === 2) await yieldToUi();
    }

    if (!parsedSheets.length) {
      return { error: tr('pxp_err_empty', isAr() ? 'لم يتم العثور على خلايا تحتوي على بيانات داخل الملف.' : 'No table data found inside this file.') };
    }

    return {
      sheets: parsedSheets,
      hasCharts: hasCharts
    };
  }

  /* ----- Table Measurement, Column Chunking & Pagination ----- */
  function measureTextPx(text, fontPx, isBold) {
    if (!text) return 0;
    measureCtx.font = (isBold ? '700 ' : '400 ') + fontPx + 'px "Cairo", system-ui, sans-serif';
    return measureCtx.measureText(String(text)).width;
  }

  function wrapCellLines(text, maxTextW, fontPx, isBold, maxLines) {
    var s = String(text || '').trim();
    if (!s) return [''];

    var rawParas = s.split(/\n/);
    var out = [];
    for (var p = 0; p < rawParas.length; p++) {
      var words = rawParas[p].trim().split(/\s+/);
      var line = '';
      for (var w = 0; w < words.length; w++) {
        var word = words[w];
        var candidate = line ? (line + ' ' + word) : word;
        if (measureTextPx(candidate, fontPx, isBold) <= maxTextW) {
          line = candidate;
        } else {
          if (line) {
            out.push(line);
            line = '';
            if (maxLines && out.length >= maxLines) return out;
          }
          if (measureTextPx(word, fontPx, isBold) <= maxTextW) {
            line = word;
          } else {
            // Break overlong token cleanly
            var part = '';
            for (var chI = 0; chI < word.length; chI++) {
              var ch = word.charAt(chI);
              if (measureTextPx(part + ch, fontPx, isBold) <= maxTextW || !part) {
                part += ch;
              } else {
                out.push(part);
                part = ch;
                if (maxLines && out.length >= maxLines) return out;
              }
            }
            line = part;
          }
        }
      }
      if (line) {
        out.push(line);
        if (maxLines && out.length >= maxLines) return out;
      }
    }
    return out.length ? out : [''];
  }

  function detectSheetDir(rows, visibleColIndices) {
    if (state.dir === 'rtl' || state.dir === 'ltr') return state.dir;
    var arCount = 0;
    var enCount = 0;
    var sampleRows = Math.min(rows.length, 30);
    for (var r = 0; r < sampleRows; r++) {
      for (var cIdx = 0; cIdx < visibleColIndices.length; cIdx++) {
        var cell = rows[r][visibleColIndices[cIdx]] || '';
        arCount += countArabicChars(cell);
        enCount += countLatinChars(cell);
      }
    }
    if (arCount === 0 && enCount === 0) return isAr() ? 'rtl' : 'ltr';
    return arCount >= enCount * 0.45 ? 'rtl' : 'ltr';
  }

  function measureColumnWidths(rows, visibleColIndices, theme) {
    var widths = [];
    var sampleLimit = Math.min(rows.length, 200);
    var minW = state.themeId === 'compact' ? 40 : 50;
    var maxW = 280;

    for (var i = 0; i < visibleColIndices.length; i++) {
      var colIdx = visibleColIndices[i];
      var best = minW;
      for (var r = 0; r < sampleLimit; r++) {
        var val = rows[r][colIdx] || '';
        if (!val) continue;
        var w = measureTextPx(val, theme.fontPx, r === 0) + theme.padX * 2 + 6;
        if (w > best) best = w;
        if (best >= maxW) {
          best = maxW;
          break;
        }
      }
      widths.push(best);
    }
    return widths;
  }

  function paginateSingleSheet(doc, sheet, metrics, theme, startGlobalPage) {
    var visibleColIndices = [];
    for (var c = 0; c < sheet.colCount; c++) {
      if (sheet.visibleCols[c] !== false) visibleColIndices.push(c);
    }
    if (!visibleColIndices.length) return [];

    var dir = detectSheetDir(sheet.rows, visibleColIndices);
    var rowNumColW = state.showRowColHeaders ? 34 : 0;
    var availTableW = Math.max(80, metrics.contentW - rowNumColW);
    var naturalWidths = measureColumnWidths(sheet.rows, visibleColIndices, theme);

    var colChunks = [];
    if (state.fitMode === 'fit') {
      var sumNat = naturalWidths.reduce(function (a, b) { return a + b; }, 0);
      var scale = sumNat > 0 ? (availTableW / sumNat) : 1;
      // Scale proportionally so columns fit 1 page width; keep readable font scaling
      var scaledWidths = naturalWidths.map(function (w) {
        return Math.max(24, w * scale);
      });
      // Rebalance rounding difference onto last column so sum matches exact table width
      var diff = availTableW - scaledWidths.reduce(function (a, b) { return a + b; }, 0);
      if (scaledWidths.length) scaledWidths[scaledWidths.length - 1] += diff;

      var effScale = Math.min(1, Math.max(0.56, scale));
      colChunks.push({
        cols: visibleColIndices,
        widths: scaledWidths,
        fontPx: Math.max(7.2, theme.fontPx * effScale),
        padX: Math.max(2.5, theme.padX * effScale),
        padY: Math.max(2.5, theme.padY * effScale),
        chunkIndex: 0,
        chunkTotal: 1
      });
    } else {
      // Actual Size: split wide tables cleanly into multiple horizontal chunks
      var curCols = [];
      var curWidths = [];
      var curSum = 0;
      for (var k = 0; k < visibleColIndices.length; k++) {
        var cw = Math.min(availTableW, naturalWidths[k]);
        if (curCols.length > 0 && curSum + cw > availTableW) {
          colChunks.push({
            cols: curCols,
            widths: curWidths,
            fontPx: theme.fontPx,
            padX: theme.padX,
            padY: theme.padY,
            chunkIndex: colChunks.length,
            chunkTotal: 0
          });
          curCols = [];
          curWidths = [];
          curSum = 0;
        }
        curCols.push(visibleColIndices[k]);
        curWidths.push(cw);
        curSum += cw;
      }
      if (curCols.length) {
        colChunks.push({
          cols: curCols,
          widths: curWidths,
          fontPx: theme.fontPx,
          padX: theme.padX,
          padY: theme.padY,
          chunkIndex: colChunks.length,
          chunkTotal: 0
        });
      }
      for (var t = 0; t < colChunks.length; t++) {
        colChunks[t].chunkTotal = colChunks.length;
      }
    }

    var builtPages = [];
    var headerRowRaw = sheet.rows[0] || [];
    var dataRows = sheet.rows.length > 1 ? sheet.rows.slice(1) : [];
    var localSheetPage = 1;

    for (var chIdx = 0; chIdx < colChunks.length; chIdx++) {
      var chunk = colChunks[chIdx];
      var fPx = chunk.fontPx;
      var lineH = fPx * theme.lineRatio;
      var rcHdrH = state.showRowColHeaders ? Math.round(fPx + chunk.padY * 1.6) : 0;
      var sheetTitleH = (doc.sheets.filter(function (s) { return s.isIncluded; }).length > 1 || chunk.chunkTotal > 1) ? 22 : 0;

      // Wrap Header Row (row index 0 in spreadsheet)
      var hdrWrapped = [];
      var hdrMaxLines = 1;
      for (var c0 = 0; c0 < chunk.cols.length; c0++) {
        var wAvail = Math.max(10, chunk.widths[c0] - chunk.padX * 2);
        var hLines = wrapCellLines(headerRowRaw[chunk.cols[c0]] || '', wAvail, fPx, true, 4);
        hdrWrapped.push(hLines);
        if (hLines.length > hdrMaxLines) hdrMaxLines = hLines.length;
      }
      var hdrRowH = hdrMaxLines * lineH + chunk.padY * 2;

      var headerObj = {
        rowNum: 1,
        cells: hdrWrapped,
        h: hdrRowH,
        isHeader: true
      };

      var curRows = [];
      var usedH = sheetTitleH + rcHdrH + hdrRowH;
      curRows.push(headerObj);

      for (var r = 0; r < dataRows.length; r++) {
        var rawRow = dataRows[r];
        var wrappedCells = [];
        var maxCellLines = 1;
        for (var ci = 0; ci < chunk.cols.length; ci++) {
          var cellText = rawRow[chunk.cols[ci]] || '';
          var cAvail = Math.max(10, chunk.widths[ci] - chunk.padX * 2);
          var cLines = wrapCellLines(cellText, cAvail, fPx, false, 6);
          wrappedCells.push(cLines);
          if (cLines.length > maxCellLines) maxCellLines = cLines.length;
        }
        var rowH = maxCellLines * lineH + chunk.padY * 2;

        if (curRows.length > 0 && usedH + rowH > metrics.contentH) {
          builtPages.push({
            docId: doc.id,
            docName: doc.name,
            docColor: doc.color,
            sheetId: sheet.id,
            sheetName: sheet.sheetName,
            sheetPageNum: localSheetPage++,
            globalPageNum: startGlobalPage + builtPages.length,
            dir: dir,
            chunk: chunk,
            rowNumColW: rowNumColW,
            rcHdrH: rcHdrH,
            sheetTitleH: sheetTitleH,
            rows: curRows
          });

          curRows = [];
          usedH = sheetTitleH + (state.repeatHeader ? (rcHdrH + hdrRowH) : 0);
          if (state.repeatHeader) {
            curRows.push(headerObj);
          }
        }

        curRows.push({
          rowNum: r + 2,
          cells: wrappedCells,
          h: rowH,
          isHeader: false
        });
        usedH += rowH;
      }

      if (curRows.length > 0) {
        builtPages.push({
          docId: doc.id,
          docName: doc.name,
          docColor: doc.color,
          sheetId: sheet.id,
          sheetName: sheet.sheetName,
          sheetPageNum: localSheetPage++,
          globalPageNum: startGlobalPage + builtPages.length,
          dir: dir,
          chunk: chunk,
          rowNumColW: rowNumColW,
          rcHdrH: rcHdrH,
          sheetTitleH: sheetTitleH,
          rows: curRows
        });
      }
    }

    return builtPages;
  }

  function repaginateAllDocuments() {
    var metrics = getPageMetrics();
    var theme = getTheme();
    var allPages = [];
    var globalCounter = 1;

    for (var d = 0; d < state.docs.length; d++) {
      var doc = state.docs[d];
      for (var s = 0; s < doc.sheets.length; s++) {
        var sh = doc.sheets[s];
        if (!sh.isIncluded) continue;
        var rawPages = paginateSingleSheet(doc, sh, metrics, theme, globalCounter);
        if (sh.reversePages) rawPages.reverse();
        for (var p = 0; p < rawPages.length; p++) {
          var pg = rawPages[p];
          if (sh.deletedPageNums && sh.deletedPageNums.has(pg.sheetPageNum)) continue;
          pg.uid = doc.id + ':' + sh.id + ':' + pg.sheetPageNum;
          pg.globalPageNum = globalCounter++;
          allPages.push(pg);
        }
      }
    }

    var totalVisible = allPages.length;
    allPages.forEach(function (pg) {
      pg.totalVisiblePages = totalVisible;
    });

    state.pages = allPages;
    updateWorkspaceMeta();
    renderSheetGallery();
  }

  function getFilteredPages() {
    if (state.activeFilterDocId === 'all') return state.pages;
    return state.pages.filter(function (pg) {
      return pg.docId === state.activeFilterDocId;
    });
  }

  /* ----- Canvas Renderer (Live Gallery + 500% Modal) ----- */
  function renderSpreadsheetPageToCanvas(pageModel, canvas, scaleFactor, metrics, theme) {
    var s = scaleFactor;
    var w = Math.round(metrics.pxW * s);
    var h = Math.round(metrics.pxH * s);
    if (w > MAX_CANVAS_DIM || h > MAX_CANVAS_DIM || w * h > MAX_CANVAS_PIXELS) {
      var shrink = Math.min(MAX_CANVAS_DIM / w, MAX_CANVAS_DIM / h, Math.sqrt(MAX_CANVAS_PIXELS / (w * h)));
      s *= shrink;
      w = Math.round(metrics.pxW * s);
      h = Math.round(metrics.pxH * s);
    }

    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(s, s);
    ctx.fillStyle = theme.paperBg;
    ctx.fillRect(0, 0, metrics.pxW, metrics.pxH);

    var m = metrics.margin;
    var xLeft = m;
    var xRight = metrics.pxW - m;
    var curY = m;

    // 1. Optional Top Header
    if (metrics.headerH > 0 && state.headerText.trim()) {
      var hTxt = state.headerText.trim();
      var hDir = detectTextDirection(hTxt, state.dir === 'auto' ? null : state.dir);
      ctx.font = '700 10.5px "Cairo", system-ui, sans-serif';
      ctx.fillStyle = theme.mutedColor;
      ctx.textBaseline = 'top';
      ctx.direction = hDir;
      ctx.textAlign = hDir === 'rtl' ? 'right' : 'left';
      ctx.fillText(hTxt, hDir === 'rtl' ? xRight : xLeft, curY + 2, metrics.contentW);
      ctx.strokeStyle = theme.gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xLeft, curY + 21);
      ctx.lineTo(xRight, curY + 21);
      ctx.stroke();
      curY += metrics.headerH;
    }

    // 2. Sheet Tab Title Banner (for multi-sheet or split column chunks)
    if (pageModel.sheetTitleH > 0) {
      var lbl = pageModel.sheetName;
      if (pageModel.chunk.chunkTotal > 1) {
        lbl += ' (' + (pageModel.chunk.chunkIndex + 1) + '/' + pageModel.chunk.chunkTotal + ')';
      }
      var tDir = pageModel.dir;
      ctx.font = '700 11px "Cairo", system-ui, sans-serif';
      ctx.fillStyle = theme.accentColor;
      ctx.textBaseline = 'top';
      ctx.direction = tDir;
      ctx.textAlign = tDir === 'rtl' ? 'right' : 'left';
      ctx.fillText(lbl, tDir === 'rtl' ? xRight : xLeft, curY + 1, metrics.contentW);
      curY += pageModel.sheetTitleH;
    }

    // 3. Draw Table Columns & Rows
    var chunk = pageModel.chunk;
    var isRtl = pageModel.dir === 'rtl';
    var fPx = chunk.fontPx;
    var lineH = fPx * theme.lineRatio;
    var totalTableW = pageModel.rowNumColW + chunk.widths.reduce(function (a, b) { return a + b; }, 0);
    var tableStartX = isRtl ? (xRight - totalTableW) : xLeft;

    // Precompute visual X coordinates of Row-Number Col & Data Cols
    var rowNumX = isRtl ? (tableStartX + totalTableW - pageModel.rowNumColW) : tableStartX;
    var colXPositions = [];
    if (isRtl) {
      var cursorR = tableStartX + totalTableW - pageModel.rowNumColW;
      for (var cR = 0; cR < chunk.widths.length; cR++) {
        cursorR -= chunk.widths[cR];
        colXPositions.push(cursorR);
      }
    } else {
      var cursorL = tableStartX + pageModel.rowNumColW;
      for (var cL = 0; cL < chunk.widths.length; cL++) {
        colXPositions.push(cursorL);
        cursorL += chunk.widths[cL];
      }
    }

    // Optional A, B, C Column Letters Bar
    if (pageModel.rcHdrH > 0 && pageModel.rows.length && (pageModel.sheetPageNum === 1 || state.repeatHeader || pageModel.rows[0].isHeader)) {
      ctx.fillStyle = theme.rcHeaderBg;
      ctx.fillRect(tableStartX, curY, totalTableW, pageModel.rcHdrH);
      if (state.showGridlines) {
        ctx.strokeStyle = theme.gridColor;
        ctx.lineWidth = 0.85;
        ctx.strokeRect(tableStartX, curY, totalTableW, pageModel.rcHdrH);
      }
      ctx.font = '700 ' + Math.max(7.5, fPx * 0.86) + 'px "Cairo", system-ui, sans-serif';
      ctx.fillStyle = theme.rcHeaderFg;
      ctx.textBaseline = 'middle';
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';

      if (pageModel.rowNumColW > 0) {
        ctx.fillText('#', rowNumX + pageModel.rowNumColW / 2, curY + pageModel.rcHdrH / 2);
      }
      for (var lc = 0; lc < chunk.cols.length; lc++) {
        var cx = colXPositions[lc];
        var cw = chunk.widths[lc];
        if (state.showGridlines) {
          ctx.beginPath();
          ctx.moveTo(cx, curY);
          ctx.lineTo(cx, curY + pageModel.rcHdrH);
          ctx.stroke();
        }
        ctx.fillText(excelColLetter(chunk.cols[lc]), cx + cw / 2, curY + pageModel.rcHdrH / 2, cw - 4);
      }
      curY += pageModel.rcHdrH;
    }

    // Data & Header Rows
    for (var rIdx = 0; rIdx < pageModel.rows.length; rIdx++) {
      var rObj = pageModel.rows[rIdx];
      var rowH = rObj.h;
      var bg = rObj.isHeader
        ? theme.headerBg
        : ((rObj.rowNum % 2 === 0) ? theme.evenBg : theme.zebraBg);

      if (bg.toLowerCase() !== '#ffffff') {
        ctx.fillStyle = bg;
        ctx.fillRect(tableStartX, curY, totalTableW, rowH);
      }

      // Row number gutter cell
      if (pageModel.rowNumColW > 0) {
        ctx.fillStyle = theme.rcHeaderBg;
        ctx.fillRect(rowNumX, curY, pageModel.rowNumColW, rowH);
        ctx.font = '700 ' + Math.max(7.5, fPx * 0.86) + 'px "Cairo", system-ui, sans-serif';
        ctx.fillStyle = theme.rcHeaderFg;
        ctx.textBaseline = 'middle';
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillText(String(rObj.rowNum), rowNumX + pageModel.rowNumColW / 2, curY + rowH / 2, pageModel.rowNumColW - 4);
      }

      // Row cells
      ctx.font = (rObj.isHeader ? '700 ' : '400 ') + fPx + 'px "Cairo", system-ui, sans-serif';
      ctx.fillStyle = rObj.isHeader ? theme.headerFg : theme.textColor;
      ctx.textBaseline = 'top';

      for (var ci = 0; ci < chunk.cols.length; ci++) {
        var cellX = colXPositions[ci];
        var cellW = chunk.widths[ci];
        var lines = rObj.cells[ci] || [''];
        var maxTextW = Math.max(8, cellW - chunk.padX * 2);

        for (var l = 0; l < lines.length; l++) {
          var lineStr = lines[l];
          if (!lineStr) continue;
          var isNum = !rObj.isHeader && isPureNumericCell(lineStr);
          var cellDir = detectTextDirection(lineStr, state.dir === 'auto' ? (isRtl ? 'rtl' : null) : state.dir);
          var alignRight = cellDir === 'rtl' || (isNum && !isRtl);
          ctx.direction = cellDir;
          ctx.textAlign = alignRight ? 'right' : 'left';
          var tx = alignRight ? (cellX + cellW - chunk.padX) : (cellX + chunk.padX);
          ctx.fillText(lineStr, tx, curY + chunk.padY + l * lineH, maxTextW);
        }
      }

      // Gridlines & Header Bottom Accent
      if (state.showGridlines) {
        ctx.strokeStyle = rObj.isHeader ? theme.headerBorder : theme.gridColor;
        ctx.lineWidth = rObj.isHeader ? 1.15 : 0.8;
        ctx.strokeRect(tableStartX, curY, totalTableW, rowH);

        ctx.strokeStyle = theme.gridColor;
        ctx.lineWidth = 0.8;
        if (pageModel.rowNumColW > 0) {
          var sepX = isRtl ? rowNumX : (rowNumX + pageModel.rowNumColW);
          ctx.beginPath();
          ctx.moveTo(sepX, curY);
          ctx.lineTo(sepX, curY + rowH);
          ctx.stroke();
        }
        for (var g = 0; g < chunk.widths.length; g++) {
          var gx = colXPositions[g];
          ctx.beginPath();
          ctx.moveTo(gx, curY);
          ctx.lineTo(gx, curY + rowH);
          ctx.stroke();
        }
      } else if (rObj.isHeader) {
        ctx.strokeStyle = theme.headerBorder;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(tableStartX, curY + rowH);
        ctx.lineTo(tableStartX + totalTableW, curY + rowH);
        ctx.stroke();
      }

      curY += rowH;
    }

    // 4. Optional Bottom Page Numbers
    if (metrics.footerH > 0) {
      var ftrTop = metrics.pxH - m - metrics.footerH;
      ctx.strokeStyle = theme.gridColor;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(xLeft, ftrTop + 7);
      ctx.lineTo(xRight, ftrTop + 7);
      ctx.stroke();

      var useRtlFooter = state.dir === 'rtl' || (state.dir === 'auto' && isAr());
      var ftrLabel = useRtlFooter
        ? ('\u0635\u0641\u062D\u0629 ' + toArabicIndic(pageModel.globalPageNum) + ' \u0645\u0646 ' + toArabicIndic(pageModel.totalVisiblePages || 1))
        : ('Page ' + pageModel.globalPageNum + ' of ' + (pageModel.totalVisiblePages || 1));
      ctx.font = '700 10.5px "Cairo", system-ui, sans-serif';
      ctx.fillStyle = theme.mutedColor;
      ctx.textBaseline = 'top';
      ctx.direction = useRtlFooter ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.fillText(ftrLabel, metrics.pxW / 2, ftrTop + 14, metrics.contentW);
    }

    ctx.restore();
  }

  /* ----- Pure-JS Vector PDF Exporter (pdf-lib + pdf-text-engine.js) ----- */
  function parsePdfColor(cssColor) {
    var s = String(cssColor || '#0f172a').trim();
    if (s.charAt(0) === '#') {
      var hex = s.slice(1);
      if (hex.length === 3) {
        hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
      }
      var r = parseInt(hex.slice(0, 2), 16) / 255;
      var g = parseInt(hex.slice(2, 4), 16) / 255;
      var b = parseInt(hex.slice(4, 6), 16) / 255;
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
        return { color: rgb(r, g, b), opacity: 1 };
      }
    }
    return { color: rgb(0.06, 0.09, 0.16), opacity: 1 };
  }

  async function buildVectorPdfBytesForPages(pages, onProgress) {
    var metrics = getPageMetrics();
    var theme = getTheme();
    var parsedCache = new Map();

    var outPdf = await PDFDocument.create();
    outPdf.registerFontkit(createTtfFontkitAdapter(parsedCache));

    var loadedFonts = await loadLocalPdfFontBytes();
    var parsedRegular = parseTtfFont(loadedFonts.regular);
    var cairoReg = await outPdf.embedFont(loadedFonts.regular, { subset: false });
    var cairoBold = await outPdf.embedFont(loadedFonts.bold, { subset: false });

    function hasGlyph(cp) {
      return parsedRegular.hasCodePoint(cp);
    }

    var s = metrics.ptW / metrics.pxW; // 0.75
    var ptW = metrics.ptW;
    var ptH = metrics.ptH;

    var colText = parsePdfColor(theme.textColor);
    var colMuted = parsePdfColor(theme.mutedColor);
    var colAccent = parsePdfColor(theme.accentColor);
    var colGrid = parsePdfColor(theme.gridColor);
    var colHdrBg = parsePdfColor(theme.headerBg);
    var colHdrFg = parsePdfColor(theme.headerFg);
    var colHdrBorder = parsePdfColor(theme.headerBorder);
    var colZebra = parsePdfColor(theme.zebraBg);
    var colEven = parsePdfColor(theme.evenBg);
    var colRcBg = parsePdfColor(theme.rcHeaderBg);
    var colRcFg = parsePdfColor(theme.rcHeaderFg);

    function pxToX(px) { return px * s; }
    function pxToY(topPx) { return ptH - topPx * s; }

    function fillRectPx(page, xPx, topYPx, wPx, hPx, colObj) {
      if (wPx <= 0 || hPx <= 0 || colObj.opacity <= 0) return;
      page.drawRectangle({
        x: pxToX(xPx),
        y: ptH - (topYPx + hPx) * s,
        width: wPx * s,
        height: hPx * s,
        color: colObj.color,
        opacity: colObj.opacity,
        borderWidth: 0
      });
    }

    function strokeRectPx(page, xPx, topYPx, wPx, hPx, colObj, thickPx) {
      page.drawRectangle({
        x: pxToX(xPx),
        y: ptH - (topYPx + hPx) * s,
        width: wPx * s,
        height: hPx * s,
        borderColor: colObj.color,
        borderOpacity: colObj.opacity,
        borderWidth: Math.max(0.45, (thickPx || 0.85) * s)
      });
    }

    function drawLinePx(page, x1Px, y1Px, x2Px, y2Px, colObj, thickPx) {
      page.drawLine({
        start: { x: pxToX(x1Px), y: pxToY(y1Px) },
        end: { x: pxToX(x2Px), y: pxToY(y2Px) },
        color: colObj.color,
        opacity: colObj.opacity,
        thickness: Math.max(0.45, (thickPx || 0.85) * s)
      });
    }

    function drawPdfText(page, rawStr, xPx, baselineTopPx, fontPx, dir, align, colObj, isBold, maxWPx) {
      if (!rawStr) return;
      var font = isBold ? cairoBold : cairoReg;
      var visual = preparePdfVisualText(rawStr, dir, hasGlyph);
      if (!visual) return;

      var sizePt = fontPx * s;
      var textWPt = 0;
      try {
        textWPt = font.widthOfTextAtSize(visual, sizePt);
      } catch (_e) {
        textWPt = visual.length * sizePt * 0.55;
      }

      if (maxWPx && textWPt > maxWPx * s && textWPt > 0) {
        sizePt = Math.max(4, sizePt * ((maxWPx * s) / textWPt));
        try {
          textWPt = font.widthOfTextAtSize(visual, sizePt);
        } catch (_e2) {
          textWPt = maxWPx * s;
        }
      }

      var drawXPt = align === 'right'
        ? (pxToX(xPx) - textWPt)
        : (align === 'center' ? (pxToX(xPx) - textWPt / 2) : pxToX(xPx));

      page.drawText(visual, {
        x: drawXPt,
        y: pxToY(baselineTopPx),
        size: sizePt,
        font: font,
        color: colObj.color,
        opacity: colObj.opacity
      });
    }

    var totalPages = pages.length;
    for (var pIdx = 0; pIdx < totalPages; pIdx++) {
      if (state.cancelRequested) return { cancelled: true, bytes: null };
      if (typeof onProgress === 'function' && (pIdx === 0 || pIdx === totalPages - 1 || pIdx % 8 === 0)) {
        onProgress(pIdx + 1, totalPages);
      }

      var pg = pages[pIdx];
      var pdfPage = outPdf.addPage([ptW, ptH]);
      var m = metrics.margin;
      var xLeft = m;
      var xRight = metrics.pxW - m;
      var curY = m;

      // 1. Optional Top Header
      if (metrics.headerH > 0 && state.headerText.trim()) {
        var hTxt = state.headerText.trim();
        var hDir = detectTextDirection(hTxt, state.dir === 'auto' ? null : state.dir);
        drawPdfText(
          pdfPage,
          hTxt,
          hDir === 'rtl' ? xRight : xLeft,
          curY + 12,
          10.5,
          hDir,
          hDir === 'rtl' ? 'right' : 'left',
          colMuted,
          true,
          metrics.contentW
        );
        drawLinePx(pdfPage, xLeft, curY + 21, xRight, curY + 21, colGrid, 1);
        curY += metrics.headerH;
      }

      // 2. Sheet Tab Title Banner
      if (pg.sheetTitleH > 0) {
        var sLbl = pg.sheetName;
        if (pg.chunk.chunkTotal > 1) {
          sLbl += ' (' + (pg.chunk.chunkIndex + 1) + '/' + pg.chunk.chunkTotal + ')';
        }
        drawPdfText(
          pdfPage,
          sLbl,
          pg.dir === 'rtl' ? xRight : xLeft,
          curY + 11,
          11,
          pg.dir,
          pg.dir === 'rtl' ? 'right' : 'left',
          colAccent,
          true,
          metrics.contentW
        );
        curY += pg.sheetTitleH;
      }

      // 3. Spreadsheet Table
      var chunk = pg.chunk;
      var isRtl = pg.dir === 'rtl';
      var fPx = chunk.fontPx;
      var lineH = fPx * theme.lineRatio;
      var totalTableW = pg.rowNumColW + chunk.widths.reduce(function (a, b) { return a + b; }, 0);
      var tableStartX = isRtl ? (xRight - totalTableW) : xLeft;
      var rowNumX = isRtl ? (tableStartX + totalTableW - pg.rowNumColW) : tableStartX;

      var colXPositions = [];
      if (isRtl) {
        var cursorR = tableStartX + totalTableW - pg.rowNumColW;
        for (var cR = 0; cR < chunk.widths.length; cR++) {
          cursorR -= chunk.widths[cR];
          colXPositions.push(cursorR);
        }
      } else {
        var cursorL = tableStartX + pg.rowNumColW;
        for (var cL = 0; cL < chunk.widths.length; cL++) {
          colXPositions.push(cursorL);
          cursorL += chunk.widths[cL];
        }
      }

      if (pg.rcHdrH > 0 && pg.rows.length && (pg.sheetPageNum === 1 || state.repeatHeader || pg.rows[0].isHeader)) {
        fillRectPx(pdfPage, tableStartX, curY, totalTableW, pg.rcHdrH, colRcBg);
        if (state.showGridlines) {
          strokeRectPx(pdfPage, tableStartX, curY, totalTableW, pg.rcHdrH, colGrid, 0.85);
        }
        var rcFontPx = Math.max(7.5, fPx * 0.86);
        var rcBaselineY = curY + pg.rcHdrH / 2 + rcFontPx * 0.34;
        if (pg.rowNumColW > 0) {
          drawPdfText(pdfPage, '#', rowNumX + pg.rowNumColW / 2, rcBaselineY, rcFontPx, 'ltr', 'center', colRcFg, true, pg.rowNumColW - 4);
        }
        for (var lc = 0; lc < chunk.cols.length; lc++) {
          var lcx = colXPositions[lc];
          var lcw = chunk.widths[lc];
          if (state.showGridlines) {
            drawLinePx(pdfPage, lcx, curY, lcx, curY + pg.rcHdrH, colGrid, 0.8);
          }
          drawPdfText(pdfPage, excelColLetter(chunk.cols[lc]), lcx + lcw / 2, rcBaselineY, rcFontPx, 'ltr', 'center', colRcFg, true, lcw - 4);
        }
        curY += pg.rcHdrH;
      }

      for (var rIdx = 0; rIdx < pg.rows.length; rIdx++) {
        var rObj = pg.rows[rIdx];
        var rowH = rObj.h;
        var fillCol = rObj.isHeader
          ? colHdrBg
          : ((rObj.rowNum % 2 === 0) ? colEven : colZebra);

        if ((rObj.isHeader && theme.headerBg.toLowerCase() !== '#ffffff') ||
            (!rObj.isHeader && ((rObj.rowNum % 2 === 0 ? theme.evenBg : theme.zebraBg).toLowerCase() !== '#ffffff'))) {
          fillRectPx(pdfPage, tableStartX, curY, totalTableW, rowH, fillCol);
        }

        if (pg.rowNumColW > 0) {
          fillRectPx(pdfPage, rowNumX, curY, pg.rowNumColW, rowH, colRcBg);
          var rnFont = Math.max(7.5, fPx * 0.86);
          drawPdfText(pdfPage, String(rObj.rowNum), rowNumX + pg.rowNumColW / 2, curY + rowH / 2 + rnFont * 0.34, rnFont, 'ltr', 'center', colRcFg, true, pg.rowNumColW - 4);
        }

        var cellCol = rObj.isHeader ? colHdrFg : colText;
        for (var ci = 0; ci < chunk.cols.length; ci++) {
          var cellX = colXPositions[ci];
          var cellW = chunk.widths[ci];
          var lines = rObj.cells[ci] || [''];
          var maxTextW = Math.max(8, cellW - chunk.padX * 2);

          for (var l = 0; l < lines.length; l++) {
            var lineStr = lines[l];
            if (!lineStr) continue;
            var isNum = !rObj.isHeader && isPureNumericCell(lineStr);
            var cellDir = detectTextDirection(lineStr, state.dir === 'auto' ? (isRtl ? 'rtl' : null) : state.dir);
            var alignRight = cellDir === 'rtl' || (isNum && !isRtl);
            var tx = alignRight ? (cellX + cellW - chunk.padX) : (cellX + chunk.padX);
            var baseTopY = curY + chunk.padY + l * lineH + fPx * 0.86;
            drawPdfText(pdfPage, lineStr, tx, baseTopY, fPx, cellDir, alignRight ? 'right' : 'left', cellCol, rObj.isHeader, maxTextW);
          }
        }

        if (state.showGridlines) {
          strokeRectPx(pdfPage, tableStartX, curY, totalTableW, rowH, rObj.isHeader ? colHdrBorder : colGrid, rObj.isHeader ? 1.15 : 0.8);
          if (pg.rowNumColW > 0) {
            var sepX = isRtl ? rowNumX : (rowNumX + pg.rowNumColW);
            drawLinePx(pdfPage, sepX, curY, sepX, curY + rowH, colGrid, 0.8);
          }
          for (var g = 0; g < chunk.widths.length; g++) {
            var gx = colXPositions[g];
            drawLinePx(pdfPage, gx, curY, gx, curY + rowH, colGrid, 0.8);
          }
        } else if (rObj.isHeader) {
          drawLinePx(pdfPage, tableStartX, curY + rowH, tableStartX + totalTableW, curY + rowH, colHdrBorder, 1.4);
        }

        curY += rowH;
      }

      // 4. Optional Bottom Page Footer
      if (metrics.footerH > 0) {
        var ftrTop = metrics.pxH - m - metrics.footerH;
        drawLinePx(pdfPage, xLeft, ftrTop + 7, xRight, ftrTop + 7, colGrid, 0.85);
        var useRtlFooter = state.dir === 'rtl' || (state.dir === 'auto' && isAr());
        var ftrLabel = useRtlFooter
          ? ('\u0635\u0641\u062D\u0629 ' + toArabicIndic(pIdx + 1) + ' \u0645\u0646 ' + toArabicIndic(totalPages))
          : ('Page ' + (pIdx + 1) + ' of ' + totalPages);
        drawPdfText(pdfPage, ftrLabel, metrics.pxW / 2, ftrTop + 23, 10.5, useRtlFooter ? 'rtl' : 'ltr', 'center', colMuted, true, metrics.contentW);
      }

      if (pIdx > 0 && pIdx % 18 === 0) {
        await yieldToUi();
      }
    }

    if (state.cancelRequested) return { cancelled: true, bytes: null };
    var bytes = await outPdf.save();
    return { cancelled: false, bytes: bytes };
  }

  /* ----- Safe DOM Rendering (Safe DOM Nodes Only) ----- */
  function createSvgIcon(paths, width, height) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.1');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    paths.forEach(function (d) {
      var p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  function renderFileQueue() {
    while (dom.fileList.firstChild) dom.fileList.removeChild(dom.fileList.firstChild);
    dom.fileCountMeta.textContent = String(state.docs.length);

    if (!state.docs.length) {
      var empty = document.createElement('p');
      empty.className = 'pxp-file-empty';
      empty.textContent = tr('pxp_no_files', isAr() ? 'لم يتم تحميل أي جداول بيانات بعد.' : 'No spreadsheets loaded yet.');
      dom.fileList.appendChild(empty);
      dom.batchModeBox.classList.add('hide');
      dom.outSuffix.textContent = '.pdf';
      updateCtaLabel();
      return;
    }

    state.docs.forEach(function (doc, idx) {
      var item = document.createElement('div');
      item.className = 'pxp-file-item';

      var info = document.createElement('div');
      info.className = 'pxp-file-item-info';

      var dot = document.createElement('span');
      dot.className = 'pxp-file-dot';
      dot.style.setProperty('--file-dot', doc.color.dot);

      var ext = document.createElement('span');
      ext.className = 'pxp-file-ext';
      ext.textContent = '.' + doc.ext.toUpperCase();

      var nm = document.createElement('span');
      nm.className = 'pxp-file-name';
      nm.textContent = doc.name;
      nm.title = doc.name;

      info.appendChild(dot);
      info.appendChild(ext);
      info.appendChild(nm);

      var actions = document.createElement('div');
      actions.className = 'pxp-file-actions';

      var upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'pxp-file-mv';
      upBtn.textContent = '\u2191';
      upBtn.disabled = idx === 0;
      upBtn.setAttribute('aria-label', tr('pdf_ms_move_up', 'Move up'));
      upBtn.addEventListener('click', function () {
        if (idx > 0) {
          pushHistorySnapshot();
          var tmp = state.docs[idx - 1];
          state.docs[idx - 1] = state.docs[idx];
          state.docs[idx] = tmp;
          renderFileQueue();
          renderDocFilterStrip();
          repaginateAllDocuments();
        }
      });

      var dnBtn = document.createElement('button');
      dnBtn.type = 'button';
      dnBtn.className = 'pxp-file-mv';
      dnBtn.textContent = '\u2193';
      dnBtn.disabled = idx === state.docs.length - 1;
      dnBtn.setAttribute('aria-label', tr('pdf_ms_move_down', 'Move down'));
      dnBtn.addEventListener('click', function () {
        if (idx < state.docs.length - 1) {
          pushHistorySnapshot();
          var tmp = state.docs[idx + 1];
          state.docs[idx + 1] = state.docs[idx];
          state.docs[idx] = tmp;
          renderFileQueue();
          renderDocFilterStrip();
          repaginateAllDocuments();
        }
      });

      var rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'pxp-file-rm';
      rmBtn.textContent = '\u00D7';
      rmBtn.setAttribute('aria-label', tr('pdf_ms_remove_file', 'Remove file'));
      rmBtn.addEventListener('click', function () {
        removeSingleDoc(doc.id);
      });

      actions.appendChild(upBtn);
      actions.appendChild(dnBtn);
      actions.appendChild(rmBtn);
      item.appendChild(info);
      item.appendChild(actions);
      dom.fileList.appendChild(item);
    });

    var multi = state.docs.length > 1;
    dom.batchModeBox.classList.toggle('hide', !multi);
    dom.outSuffix.textContent = (multi && state.batchMode === 'zip') ? '.zip' : '.pdf';
    updateCtaLabel();
  }

  function renderDocFilterStrip() {
    while (dom.docStrip.firstChild) dom.docStrip.removeChild(dom.docStrip.firstChild);
    if (state.docs.length <= 1) {
      dom.docStrip.classList.add('hide');
      return;
    }
    dom.docStrip.classList.remove('hide');

    var allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'pxp-doc-pill' + (state.activeFilterDocId === 'all' ? ' is-active' : '');
    allBtn.textContent = tr('pwt_all_files', isAr() ? 'كل الملفات' : 'All Files');
    allBtn.addEventListener('click', function () {
      state.activeFilterDocId = 'all';
      renderDocFilterStrip();
      renderSheetAndColumnControls();
      renderSheetGallery();
    });
    dom.docStrip.appendChild(allBtn);

    state.docs.forEach(function (d) {
      var pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'pxp-doc-pill' + (state.activeFilterDocId === d.id ? ' is-active' : '');

      var dot = document.createElement('span');
      dot.className = 'pxp-file-dot';
      dot.style.setProperty('--file-dot', d.color.dot);

      var txt = document.createElement('span');
      txt.textContent = d.name;

      pill.appendChild(dot);
      pill.appendChild(txt);
      pill.addEventListener('click', function () {
        state.activeFilterDocId = d.id;
        if (d.sheets.length) state.focusedSheetId = d.sheets[0].id;
        renderDocFilterStrip();
        renderSheetAndColumnControls();
        renderSheetGallery();
      });
      dom.docStrip.appendChild(pill);
    });
  }

  function findFocusedSheetContext() {
    var allSheets = [];
    state.docs.forEach(function (d) {
      d.sheets.forEach(function (s) {
        allSheets.push({ doc: d, sheet: s });
      });
    });
    if (!allSheets.length) return null;

    var found = allSheets.find(function (item) {
      return item.sheet.id === state.focusedSheetId;
    });
    if (found) return found;

    var filterDoc = state.activeFilterDocId !== 'all'
      ? state.docs.find(function (d) { return d.id === state.activeFilterDocId; })
      : null;
    if (filterDoc && filterDoc.sheets.length) {
      state.focusedSheetId = filterDoc.sheets[0].id;
      return { doc: filterDoc, sheet: filterDoc.sheets[0] };
    }

    state.focusedSheetId = allSheets[0].sheet.id;
    return allSheets[0];
  }

  function renderSheetAndColumnControls() {
    while (dom.sheetCheckList.firstChild) dom.sheetCheckList.removeChild(dom.sheetCheckList.firstChild);
    while (dom.colCheckList.firstChild) dom.colCheckList.removeChild(dom.colCheckList.firstChild);

    if (!state.docs.length) {
      dom.sheetSelectorBox.classList.add('hide');
      dom.colVisBox.classList.add('hide');
      return;
    }

    var allSheets = [];
    state.docs.forEach(function (d) {
      d.sheets.forEach(function (sh) {
        allSheets.push({ doc: d, sheet: sh });
      });
    });

    // Multi-sheet selector (shown whenever >=2 sheets total across loaded files)
    if (allSheets.length > 1) {
      dom.sheetSelectorBox.classList.remove('hide');
      allSheets.forEach(function (entry) {
        var row = document.createElement('label');
        row.className = 'pxp-check-row';

        var left = document.createElement('span');
        left.className = 'pxp-check-left';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = Boolean(entry.sheet.isIncluded);
        chk.addEventListener('change', function () {
          // Ensure at least 1 sheet stays checked across the document
          var includedCount = allSheets.filter(function (e) { return e.sheet.isIncluded; }).length;
          if (!chk.checked && includedCount <= 1) {
            chk.checked = true;
            showToast(tr('pxp_warn_one_sheet', isAr() ? 'يجب الإبقاء على ورقة واحدة على الأقل محددة.' : 'Keep at least one worksheet selected.'), 'warning');
            return;
          }
          pushHistorySnapshot();
          entry.sheet.isIncluded = chk.checked;
          state.focusedSheetId = entry.sheet.id;
          renderSheetAndColumnControls();
          repaginateAllDocuments();
        });

        var nm = document.createElement('span');
        nm.className = 'pxp-check-name';
        nm.textContent = state.docs.length > 1
          ? (entry.doc.name + ' — ' + entry.sheet.sheetName)
          : entry.sheet.sheetName;
        nm.title = nm.textContent;

        left.appendChild(chk);
        left.appendChild(nm);

        var badge = document.createElement('span');
        badge.className = 'pxp-check-badge';
        badge.textContent = entry.sheet.rows.length + '×' + entry.sheet.colCount;

        row.appendChild(left);
        row.appendChild(badge);
        row.addEventListener('click', function (ev) {
          if (ev.target !== chk && state.focusedSheetId !== entry.sheet.id) {
            state.focusedSheetId = entry.sheet.id;
            renderColumnCheckboxesOnly();
          }
        });
        dom.sheetCheckList.appendChild(row);
      });
    } else {
      dom.sheetSelectorBox.classList.add('hide');
    }

    renderColumnCheckboxesOnly();
  }

  function renderColumnCheckboxesOnly() {
    while (dom.colCheckList.firstChild) dom.colCheckList.removeChild(dom.colCheckList.firstChild);
    var ctx = findFocusedSheetContext();
    if (!ctx || ctx.sheet.colCount < 1) {
      dom.colVisBox.classList.add('hide');
      return;
    }

    dom.colVisBox.classList.remove('hide');
    var sheet = ctx.sheet;

    for (var c = 0; c < sheet.colCount; c++) {
      (function (colIdx) {
        var row = document.createElement('label');
        row.className = 'pxp-check-row';

        var left = document.createElement('span');
        left.className = 'pxp-check-left';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = sheet.visibleCols[colIdx] !== false;
        chk.addEventListener('change', function () {
          var visCount = sheet.visibleCols.filter(function (v) { return v !== false; }).length;
          if (!chk.checked && visCount <= 1) {
            chk.checked = true;
            showToast(tr('pxp_warn_one_col', isAr() ? 'يجب بقاء عمود واحد ظاهر على الأقل.' : 'At least one column must stay visible.'), 'warning');
            return;
          }
          pushHistorySnapshot();
          sheet.visibleCols[colIdx] = chk.checked;
          repaginateAllDocuments();
        });

        var nm = document.createElement('span');
        nm.className = 'pxp-check-name';
        nm.textContent = sheet.headers[colIdx] || excelColLetter(colIdx);
        nm.title = nm.textContent;

        left.appendChild(chk);
        left.appendChild(nm);
        row.appendChild(left);
        dom.colCheckList.appendChild(row);
      })(c);
    }
  }

  function renderSheetGallery() {
    var existing = dom.sheetsWrap.querySelectorAll('canvas');
    for (var i = 0; i < existing.length; i++) zeroCanvas(existing[i]);
    while (dom.sheetsWrap.firstChild) dom.sheetsWrap.removeChild(dom.sheetsWrap.firstChild);

    var pages = getFilteredPages();
    var hasDocs = state.docs.length > 0;
    dom.dropzone.classList.toggle('hide', hasDocs);
    dom.previewScroll.classList.toggle('hide', !hasDocs);

    if (!hasDocs || !pages.length) {
      return;
    }

    dom.sheetsWrap.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg', 'is-single');
    dom.sheetsWrap.classList.add('is-zoom-' + state.zoom);
    if (pages.length === 1) dom.sheetsWrap.classList.add('is-single');

    var metrics = getPageMetrics();
    var theme = getTheme();
    var arVal = (metrics.pxW / metrics.pxH).toFixed(4);
    var scaleByZoom = state.zoom === 'sm' ? 0.52 : (state.zoom === 'lg' ? 0.92 : 0.72);
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var renderScale = Math.min(1.6, scaleByZoom * dpr);

    pages.forEach(function (pg, visibleIdx) {
      var isSel = state.selectedUids.has(pg.uid);
      var card = document.createElement('article');
      card.className = 'pxp-page-card' + (isSel ? ' is-selected' : '');
      card.setAttribute('role', 'listitem');

      var head = document.createElement('div');
      head.className = 'pxp-page-card-head';

      var chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.className = 'pxp-card-check';
      chk.checked = isSel;
      chk.setAttribute('aria-label', tr('pdf_ms_sel_page', 'Select page') + ' ' + pg.globalPageNum);
      chk.addEventListener('change', function (ev) {
        ev.stopPropagation();
        if (chk.checked) state.selectedUids.add(pg.uid);
        else state.selectedUids.delete(pg.uid);
        card.classList.toggle('is-selected', chk.checked);
        updateBulkActionsUi();
      });
      head.appendChild(chk);

      var docTag = document.createElement('span');
      docTag.className = 'pxp-page-doc-tag';
      docTag.style.setProperty('--file-fg', pg.docColor.fg);
      docTag.style.setProperty('--file-bg', pg.docColor.bg);
      docTag.textContent = pg.docName + ' · ' + pg.sheetName;
      docTag.title = pg.docName + ' — ' + pg.sheetName;

      var headActs = document.createElement('div');
      headActs.className = 'pxp-page-head-actions';

      var numLbl = document.createElement('span');
      numLbl.className = 'pxp-page-num-lbl';
      numLbl.textContent = (isAr() ? 'ص ' : 'P. ') + pg.globalPageNum + ' / ' + pages.length;

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pxp-card-del';
      delBtn.setAttribute('title', tr('pwt_del_page', isAr() ? 'حذف هذه الصفحة' : 'Delete page'));
      delBtn.setAttribute('aria-label', tr('pwt_del_page', isAr() ? 'حذف هذه الصفحة' : 'Delete page'));
      delBtn.appendChild(createSvgIcon(TRASH_ICON_PATHS, 13, 13));
      delBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        deleteSinglePage(pg.docId, pg.sheetId, pg.sheetPageNum);
      });

      headActs.appendChild(numLbl);
      headActs.appendChild(delBtn);
      head.appendChild(docTag);
      head.appendChild(headActs);

      var frame = document.createElement('div');
      frame.className = 'pxp-sheet-frame';
      frame.style.setProperty('--sheet-ar', arVal);
      frame.addEventListener('click', function () {
        openPreviewModal(visibleIdx);
      });

      var cv = document.createElement('canvas');
      cv.className = 'pxp-sheet-canvas';
      renderSpreadsheetPageToCanvas(pg, cv, renderScale, metrics, theme);

      var zoomBtn = document.createElement('button');
      zoomBtn.type = 'button';
      zoomBtn.className = 'pxp-zoom-btn';
      zoomBtn.setAttribute('aria-label', tr('pdf_full_page_preview', 'Full Page Preview'));
      zoomBtn.appendChild(createSvgIcon(['M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M21 21l-4.35-4.35', 'M11 8v6', 'M8 11h6'], 15, 15));
      zoomBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        openPreviewModal(visibleIdx);
      });

      frame.appendChild(cv);
      frame.appendChild(zoomBtn);
      card.appendChild(head);
      card.appendChild(frame);
      dom.sheetsWrap.appendChild(card);
    });
  }

  function updateWorkspaceMeta() {
    var totalBytes = state.docs.reduce(function (s, d) { return s + (d.sizeBytes || 0); }, 0);
    var totalPages = state.pages.length;
    var fLbl = isAr() ? 'ملفات' : (state.docs.length === 1 ? 'file' : 'files');
    var pLbl = isAr() ? 'صفحات' : (totalPages === 1 ? 'page' : 'pages');
    dom.metaStats.textContent = state.docs.length + ' ' + fLbl + ' · ' + totalPages + ' ' + pLbl + ' · ' + formatBytes(totalBytes);

    var disExport = state.docs.length === 0 || state.busy || state.loadingStage;
    dom.btnClearAll.disabled = state.docs.length === 0 || state.busy || state.loadingStage;
    dom.btnExport.disabled = disExport;
    dom.btnMobExport.disabled = disExport;
    dom.btnTopMobExport.disabled = disExport;
    updateBulkActionsUi();
    updateHistoryButtons();
  }

  function updateCtaLabel() {
    var isZip = state.docs.length > 1 && state.batchMode === 'zip';
    var lbl = isZip
      ? tr('pwt_export_zip_cta', isAr() ? 'تحويل وتنزيل ملف ZIP' : 'Convert & Download ZIP')
      : tr('pwt_export_cta', isAr() ? 'تحويل وتنزيل PDF' : 'Convert & Download PDF');
    dom.ctaLabel.textContent = lbl;
    dom.btnMobExport.textContent = lbl;
    var topMobSpan = dom.btnTopMobExport.querySelector('span');
    if (topMobSpan) topMobSpan.textContent = lbl;
  }

  function syncControlsToState() {
    dom.paperSizeSwitch.querySelectorAll('[data-pxp-size]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pxp-size') === state.paperSize);
    });
    dom.customSizeBox.classList.toggle('hide', state.paperSize !== 'custom');
    dom.inpCustomW.value = String(state.customWidth);
    dom.inpCustomH.value = String(state.customHeight);
    dom.selCustomUnit.value = state.customUnit;

    dom.orientSwitch.querySelectorAll('[data-pxp-orient]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pxp-orient') === state.orientation);
    });
    dom.marginSwitch.querySelectorAll('[data-pxp-margin]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pxp-margin') === state.margin);
    });
    dom.fitSwitch.querySelectorAll('[data-pxp-fit]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pxp-fit') === state.fitMode);
    });
    dom.themeSwitch.querySelectorAll('[data-pxp-theme]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pxp-theme') === state.themeId);
    });
    dom.dirSwitch.querySelectorAll('[data-pxp-dir]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pxp-dir') === state.dir);
    });
    dom.batchSwitch.querySelectorAll('[data-pxp-batch]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pxp-batch') === state.batchMode);
    });

    dom.chkRepeatHeader.checked = state.repeatHeader;
    dom.chkGridlines.checked = state.showGridlines;
    dom.chkRowColHeaders.checked = state.showRowColHeaders;
    dom.inpHeader.value = state.headerText;
    dom.btnClearHeader.classList.toggle('hide', !state.headerText);
    dom.chkPageNumbers.checked = state.pageNumbers;
    dom.inpOutName.value = state.outName;
    updateWorkspaceMeta();
  }

  /* ----- Full-Screen 94vh Modal + 500% Zoom ----- */
  function updateModalZoomView() {
    var metrics = getPageMetrics();
    var ar = metrics.pxW / metrics.pxH;
    dom.modalStage.style.setProperty('--page-ar', ar.toFixed(4));

    if (state.modalZoomMode === 'fit') {
      dom.modalStage.classList.remove('is-detail-zoom');
      dom.modalStage.style.width = '';
      dom.modalStage.style.height = '';
      dom.btnModalZoomFit.textContent = tr('pdf_modal_fit', isAr() ? 'ملاءمة' : 'Fit');
    } else {
      dom.modalStage.classList.add('is-detail-zoom');
      var bodyH = Math.max(260, dom.modalBody.clientHeight - 24);
      var fitW = bodyH * ar;
      var targetW = Math.round(fitW * state.modalZoomScale);
      var targetH = Math.round(targetW / ar);
      dom.modalStage.style.width = targetW + 'px';
      dom.modalStage.style.height = targetH + 'px';
      dom.btnModalZoomFit.textContent = Math.round(state.modalZoomScale * 100) + '%';
    }
  }

  function renderModalPage() {
    var pages = getFilteredPages();
    if (!pages.length) return closePreviewModal();
    if (state.modalIdx < 0) state.modalIdx = 0;
    if (state.modalIdx >= pages.length) state.modalIdx = pages.length - 1;

    var pg = pages[state.modalIdx];
    var metrics = getPageMetrics();
    var theme = getTheme();
    var zoomMult = state.modalZoomMode === 'fit' ? 1.8 : Math.min(3.5, Math.max(1.8, state.modalZoomScale * 1.4));
    renderSpreadsheetPageToCanvas(pg, dom.modalCanvas, zoomMult, metrics, theme);
    updateModalZoomView();

    dom.modalTitle.textContent = pg.docName + ' — ' + pg.sheetName;
    dom.modalCounter.textContent = (state.modalIdx + 1) + ' / ' + pages.length;
    dom.btnModalPrev.disabled = state.modalIdx <= 0;
    dom.btnModalNext.disabled = state.modalIdx >= pages.length - 1;
  }

  function openPreviewModal(visibleIdx) {
    state.modalIdx = visibleIdx || 0;
    state.modalZoomMode = 'fit';
    state.modalZoomScale = 1;
    dom.previewModal.classList.add('is-open');
    renderModalPage();
  }

  function closePreviewModal() {
    dom.previewModal.classList.remove('is-open');
    zeroCanvas(dom.modalCanvas);
  }

  function adjustModalZoom(delta) {
    if (state.modalZoomMode === 'fit') {
      state.modalZoomMode = 'custom';
      state.modalZoomScale = delta > 0 ? 1.25 : 0.85;
    } else {
      state.modalZoomScale = Math.max(0.5, Math.min(5, state.modalZoomScale + delta));
    }
    renderModalPage();
  }

  /* ----- Workspace Add / Remove / Clear / Sample ----- */
  async function handleIncomingFiles(fileList) {
    if (!fileList || !fileList.length || state.busy || state.loadingStage) return;
    var existingBytes = state.docs.reduce(function (s, d) { return s + (d.sizeBytes || 0); }, 0);
    var files = Array.from(fileList);

    state.loadingStage = true;
    state.cancelRequested = false;
    dom.stageProgress.classList.remove('hide');
    updateWorkspaceMeta();

    var addedCount = 0;
    var sawChartNotice = false;
    var firstDocId = null;

    try {
      for (var i = 0; i < files.length; i++) {
        if (state.cancelRequested) break;
        var f = files[i];
        if (existingBytes + f.size > MAX_TOTAL_BYTES) {
          showToast(tr('pdf_ms_err_size', isAr() ? 'تجاوز الحجم الإجمالي الحد المسموح (100 ميجابايت).' : 'Total file size exceeds 100 MB workspace limit.'), 'error');
          break;
        }

        dom.stageProgFile.textContent = f.name;
        dom.stageProgFill.style.width = Math.round(((i + 0.3) / files.length) * 100) + '%';
        dom.stageProgSub.textContent = (i + 1) + ' / ' + files.length;
        await yieldToUi();

        var res = await parseSpreadsheetFile(f);
        if (state.cancelRequested) break;
        if (res.error) {
          showToast(res.error, 'error');
          if (res.isEncrypted && dom.docNotice && dom.docNoticeText) {
            state.docNoticeKey = 'office_err_encrypted';
            dom.docNoticeText.textContent = res.error;
            dom.docNotice.classList.add('is-err');
            dom.docNotice.classList.remove('hide');
          }
          continue;
        }
        if (res.hasCharts) sawChartNotice = true;

        var docId = 'doc-' + (docSeq++);
        if (!firstDocId) firstDocId = docId;
        var palette = FILE_PALETTE[(state.docs.length) % FILE_PALETTE.length];
        var newDoc = {
          id: docId,
          loadSeq: loadOrderSeq++,
          name: f.name,
          ext: getExtension(f.name),
          sizeBytes: f.size,
          color: palette,
          sheets: res.sheets
        };

        if (addedCount === 0) pushHistorySnapshot();
        state.docs.push(newDoc);
        fileArchive.set(docId, newDoc);
        existingBytes += f.size;
        addedCount++;
      }
    } finally {
      state.loadingStage = false;
      state.cancelRequested = false;
      dom.stageProgress.classList.add('hide');
    }

    if (addedCount > 0) {
      if (state.docs.length === addedCount && state.docs[0].name) {
        state.outName = sanitizeFilename(state.docs[0].name, 'spreadsheet-report');
      }
      if (!state.focusedSheetId && state.docs[0].sheets.length) {
        state.focusedSheetId = state.docs[0].sheets[0].id;
      }
      if (sawChartNotice) {
        state.docNoticeKey = 'pxp_notice_charts';
        dom.docNoticeText.textContent = tr('pxp_notice_charts', isAr()
          ? 'تم تحويل جداول البيانات والقيم المحسوبة بنجاح، بينما تم تخطي أوراق الرسوم البيانية المستقلة.'
          : 'Worksheet data tables and calculated values loaded cleanly; standalone chart tabs or drawings were skipped.');
        dom.docNotice.classList.remove('is-err');
        dom.docNotice.classList.remove('hide');
      }
      syncControlsToState();
      renderFileQueue();
      renderDocFilterStrip();
      renderSheetAndColumnControls();
      repaginateAllDocuments();
    } else {
      updateWorkspaceMeta();
    }
  }

  function removeSingleDoc(docId) {
    var idx = state.docs.findIndex(function (d) { return d.id === docId; });
    if (idx === -1) return;
    pushHistorySnapshot();
    state.docs.splice(idx, 1);
    if (state.activeFilterDocId === docId) state.activeFilterDocId = 'all';
    if (!state.docs.length) {
      clearAllWorkspace(true);
      return;
    }
    var hasFocused = state.docs.some(function (d) {
      return d.sheets.some(function (s) { return s.id === state.focusedSheetId; });
    });
    if (!hasFocused && state.docs[0].sheets.length) {
      state.focusedSheetId = state.docs[0].sheets[0].id;
    }
    renderFileQueue();
    renderDocFilterStrip();
    renderSheetAndColumnControls();
    repaginateAllDocuments();
  }

  function clearAllWorkspace(preserveUndo) {
    if (!preserveUndo && state.docs.length) {
      pushHistorySnapshot();
    }
    state.docs = [];
    state.pages = [];
    state.activeFilterDocId = 'all';
    state.focusedSheetId = null;
    state.docNoticeKey = null;
    dom.docNotice.classList.add('hide');

    if (!preserveUndo) {
      fileArchive.clear();
      undoStack = [];
      redoStack = [];
    }
    state.selectedUids.clear();

    var canvases = dom.sheetsWrap.querySelectorAll('canvas');
    for (var i = 0; i < canvases.length; i++) zeroCanvas(canvases[i]);
    zeroCanvas(dom.modalCanvas);

    renderFileQueue();
    renderDocFilterStrip();
    renderSheetAndColumnControls();
    renderSheetGallery();
    updateWorkspaceMeta();
  }

  async function loadSampleSpreadsheet() {
    if (state.busy || state.loadingStage) return;
    try {
      var ar = isAr();
      var wb = XLSX.utils.book_new();

      var featureRows = ar ? [
        ['الميزة الرئيسية', 'آلية العمل داخل المتصفح', 'الفائدة المباشرة', 'مثال استخدام عملي'],
        ['تحجيم الأعمدة التلقائي', 'تضبط جميع الأعمدة لتناسب عرض الصفحة بالاتجاه الأفقي', 'منع انقسام الأعمدة العريضة على صفحات منفصلة', 'كشوف الرواتب والميزانيات ذات ٨ إلى ١٥ عموداً'],
        ['تصفية الأوراق والأعمدة', 'تحديد التبويبات المطلوبة وإخفاء الأعمدة غير المرغوبة', 'إخفاء البيانات الحساسة دون تعديل الملف الأصلي', 'إرسال تقرير المبيعات مع إخفاء عمود هامش الربح'],
        ['تكرار صف العناوين', 'تثبيت عناوين الأعمدة أعلى كل صفحة تلقائياً', 'قراءة مريحة للجداول الطويلة عند الطباعة', 'قوائم الجرد وسجلات الطلاب الممتدة لعدة صفحات'],
        ['دعم العربية و CSV الذكي', 'ترميز UTF-8 / Windows-1256 مع اتجاه RTL/LTR تلقائي', 'عرض صحيح للأحرف العربية وإمكانية نسخ النص من PDF', 'تصدير بيانات المتجر من Excel أو أنظمة المحاسبة'],
        ['التحرير وإدارة الصفحات', 'حذف الصفحات وإعادة ترتيبها مع التراجع والإعادة الفورية', 'إخراج تقرير PDF منسق وجاهز للمشاركة خلال ثوانٍ', 'استبعاد الصفحات الفارغة قبل إرسال التقرير للعميل']
      ] : [
        ['Core Capability', 'How It Works Locally', 'Direct Benefit', 'Practical Use Case'],
        ['Smart Fit-to-Page Scaling', 'Scales wide tables proportionally in Landscape mode', 'Prevents columns from clipping onto orphan pages', 'Monthly payroll ledgers & 10-column budgets'],
        ['Sheet Tab & Column Filters', 'Pick exact workbook tabs and hide private columns', 'Share clean summaries without editing source files', 'Send invoice sheets while hiding internal cost margins'],
        ['Repeating Table Headers', 'Repeats the top column header row on every page', 'Keeps long multi-page printouts easy to scan', 'Inventory logs, gradebooks & transaction history'],
        ['Arabic RTL & CSV Auto-Fix', 'Smart UTF-8 / Windows-1256 CSV decoding + vector text', 'Zero garbled text; searchable & selectable PDF output', 'Accounting exports & bilingual regional reports'],
        ['Page Organizer & Undo/Redo', 'Select odd/even pages, delete extras, reverse order', 'Clean presentation-ready PDF reports in seconds', 'Remove trailing summary pages before client delivery']
      ];

      var exampleRows = ar ? [
        ['نوع التقرير', 'الإعداد الموصى به', 'الشكل الأنسب', 'النتيجة في PDF'],
        ['كشف الحساب والفواتير', 'ملء عرض الصفحة (أفقي)', 'تقرير مالي (Financial)', 'أرقام محاذاة بوضوح مع عناوين بارزة'],
        ['جرد المستودع الطويل', 'حجم مضغوط + تكرار الرأس', 'صفوف مخططة (Zebra)', 'قراءة سريعة ومريحة لعشرات الصفحات'],
        ['بيانات التصدير اليومية', 'تحديد الأعمدة الظاهرة فقط', 'كلاسيكي أبيض (Classic)', 'مشاركة آمنة ومحلية 100% دون رفع السحابة']
      ] : [
        ['Document Type', 'Recommended Layout', 'Best Table Theme', 'Export Result'],
        ['Financial & Invoice Logs', 'Landscape + Fit 1 Page Width', 'Financial Report', 'Crisp bold headers with clean numeric alignment'],
        ['Long Inventory Lists', 'Compact + Repeat Header Row', 'Zebra Striped', 'Easy row-by-row scanning across 10+ pages'],
        ['Shared CSV Exports', 'Hide Internal Columns First', 'Classic White', '100% private client-ready PDF without cloud upload']
      ];

      var ws1 = XLSX.utils.aoa_to_sheet(featureRows);
      var ws2 = XLSX.utils.aoa_to_sheet(exampleRows);
      XLSX.utils.book_append_sheet(wb, ws1, ar ? 'قدرات الأداة' : 'Tool Capabilities');
      XLSX.utils.book_append_sheet(wb, ws2, ar ? 'أمثلة عملية' : 'Practical Examples');

      var outArray = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      var sampleName = ar ? 'دليل-مميزات-Excel-إلى-PDF.xlsx' : 'excel-to-pdf-showcase.xlsx';
      var sampleFile = new File([outArray], sampleName, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });

      await handleIncomingFiles([sampleFile]);
      syncControlsToState();
      updateWorkspaceMeta();
      showToast(tr('pxp_toast_sample', isAr() ? 'تم تحميل ملف Excel التجريبي' : 'Sample Excel workbook loaded'), 'success');
    } catch (_e) {
      showToast(tr('pxp_err_corrupt', isAr() ? 'تعذر إنشاء الملف التجريبي.' : 'Failed to create sample workbook.'), 'error');
    }
  }

  /* ----- Export Handler (Single Merged PDF / ZIP Archive) ----- */
  function triggerBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  async function handleExport() {
    if (state.busy || state.loadingStage || !state.docs.length) return;
    if (!state.pages.length) {
      showToast(tr('pwt_err_all_deleted', isAr() ? 'كل الصفحات محذوفة. استعد الصفحات أولاً.' : 'All pages are deleted. Restore pages before exporting.'), 'warning');
      return;
    }

    state.busy = true;
    state.cancelRequested = false;
    dom.progressBox.classList.remove('hide');
    dom.progressFill.style.width = '8%';
    dom.progressText.textContent = tr('pwt_building', isAr() ? 'جاري إنشاء ملف PDF...' : 'Building PDF...');
    updateWorkspaceMeta();

    try {
      var multiZip = state.docs.length > 1 && state.batchMode === 'zip';
      var baseOut = sanitizeFilename(dom.inpOutName.value, 'spreadsheet-report');

      if (!multiZip) {
        var resSingle = await buildVectorPdfBytesForPages(state.pages, function (done, total) {
          dom.progressFill.style.width = Math.round((done / Math.max(1, total)) * 96) + '%';
          dom.progressText.textContent = (isAr() ? 'صفحة ' : 'Page ') + done + ' / ' + total;
        });
        if (resSingle.cancelled) return;
        dom.progressFill.style.width = '100%';
        triggerBlobDownload(new Blob([resSingle.bytes], { type: 'application/pdf' }), baseOut + '.pdf');
        showToast(tr('pwt_export_done', isAr() ? 'تم حفظ ملف PDF بنجاح' : 'PDF exported successfully'), 'success');
      } else {
        var zip = new JSZip();
        var usedNames = new Map();
        var totalDocs = state.docs.length;
        for (var i = 0; i < totalDocs; i++) {
          if (state.cancelRequested) return;
          var doc = state.docs[i];
          var docPages = state.pages.filter(function (pg) { return pg.docId === doc.id; });
          if (!docPages.length) continue;

          dom.progressFill.style.width = Math.round(((i + 0.3) / totalDocs) * 90) + '%';
          dom.progressText.textContent = doc.name;

          var resDoc = await buildVectorPdfBytesForPages(docPages);
          if (resDoc.cancelled) return;

          var cleanPdf = sanitizeFilename(doc.name, 'sheet-' + (i + 1));
          var dupN = usedNames.get(cleanPdf) || 0;
          usedNames.set(cleanPdf, dupN + 1);
          var finalPdfName = (dupN > 0 ? (cleanPdf + '-' + (dupN + 1)) : cleanPdf) + '.pdf';
          zip.file(finalPdfName, resDoc.bytes);
        }

        if (state.cancelRequested) return;
        dom.progressText.textContent = isAr() ? 'جاري ضغط ملف ZIP...' : 'Packaging ZIP...';
        var zipBlob = await zip.generateAsync({ type: 'blob' });
        dom.progressFill.style.width = '100%';
        triggerBlobDownload(zipBlob, baseOut + '.zip');
        showToast(tr('pwt_export_zip_done', isAr() ? 'تم حفظ ملف ZIP بنجاح' : 'ZIP archive downloaded'), 'success');
      }
    } catch (_err) {
      showToast(tr('pwt_err_export', isAr() ? 'تعذر إنشاء ملف PDF.' : 'Failed to build PDF output.'), 'error');
    } finally {
      state.busy = false;
      state.cancelRequested = false;
      dom.progressBox.classList.add('hide');
      dom.progressFill.style.width = '0%';
      updateWorkspaceMeta();
    }
  }

  /* ----- Event Listeners ----- */
  function scheduleRepaginate() {
    clearTimeout(repaginateTimer);
    repaginateTimer = setTimeout(function () {
      repaginateAllDocuments();
    }, 60);
  }

  function bindEvents() {
    var openPicker = function () {
      if (!state.busy && !state.loadingStage) dom.fileInput.click();
    };

    dom.btnAddFiles.addEventListener('click', openPicker);
    dom.btnInlineAdd.addEventListener('click', openPicker);
    dom.btnMobAdd.addEventListener('click', openPicker);
    dom.dropCard.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest('#btnPxpSampleDrop')) return;
      openPicker();
    });
    dom.dropCard.addEventListener('keydown', function (ev) {
      if (ev.code === 'Enter' || ev.code === 'Space') {
        ev.preventDefault();
        openPicker();
      }
    });

    dom.btnSampleTop.addEventListener('click', loadSampleSpreadsheet);
    dom.btnSampleDrop.addEventListener('click', function (ev) {
      ev.stopPropagation();
      loadSampleSpreadsheet();
    });

    dom.fileInput.addEventListener('change', function () {
      if (dom.fileInput.files && dom.fileInput.files.length) {
        handleIncomingFiles(dom.fileInput.files);
      }
      dom.fileInput.value = '';
    });

    dom.stageDrop.addEventListener('dragover', function (ev) {
      ev.preventDefault();
      dom.stageDrop.classList.add('is-dragover');
    });
    dom.stageDrop.addEventListener('dragleave', function (ev) {
      if (!dom.stageDrop.contains(ev.relatedTarget)) {
        dom.stageDrop.classList.remove('is-dragover');
      }
    });
    dom.stageDrop.addEventListener('drop', function (ev) {
      ev.preventDefault();
      dom.stageDrop.classList.remove('is-dragover');
      if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) {
        handleIncomingFiles(ev.dataTransfer.files);
      }
    });

    dom.btnUndo.addEventListener('click', undoHistory);
    dom.btnMobUndo.addEventListener('click', undoHistory);
    dom.btnRedo.addEventListener('click', redoHistory);
    dom.btnRestore.addEventListener('click', restoreAllDeletedPages);
    if (dom.btnSelAll) dom.btnSelAll.addEventListener('click', selectAllPages);
    if (dom.btnSelOdd) dom.btnSelOdd.addEventListener('click', function () { selectOddOrEvenPages(true); });
    if (dom.btnSelEven) dom.btnSelEven.addEventListener('click', function () { selectOddOrEvenPages(false); });
    if (dom.btnDeselAll) dom.btnDeselAll.addEventListener('click', deselectAllPages);
    if (dom.btnDelSel) dom.btnDelSel.addEventListener('click', deleteSelectedPages);
    if (dom.btnDelOdd) dom.btnDelOdd.addEventListener('click', function () { deleteOddOrEvenPages(true); });
    if (dom.btnDelEven) dom.btnDelEven.addEventListener('click', function () { deleteOddOrEvenPages(false); });
    if (dom.btnReverseOrder) dom.btnReverseOrder.addEventListener('click', reversePagesOrder);
    if (dom.btnRestoreOrder) dom.btnRestoreOrder.addEventListener('click', restoreOriginalPagesOrder);
    dom.btnClearAll.addEventListener('click', function () { clearAllWorkspace(false); });
    dom.btnCloseNotice.addEventListener('click', function () {
      state.docNoticeKey = null;
      dom.docNotice.classList.add('hide');
    });

    dom.btnStageCancel.addEventListener('click', function () { state.cancelRequested = true; });
    dom.btnCancel.addEventListener('click', function () { state.cancelRequested = true; });

    dom.zoomSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-zoom]');
      if (!btn) return;
      state.zoom = btn.getAttribute('data-zoom');
      dom.zoomSwitch.querySelectorAll('[data-zoom]').forEach(function (b) {
        b.classList.toggle('is-active', b === btn);
      });
      renderSheetGallery();
    });

    dom.btnAllSheets.addEventListener('click', function () {
      if (!state.docs.length) return;
      pushHistorySnapshot();
      state.docs.forEach(function (d) {
        d.sheets.forEach(function (sh) { sh.isIncluded = true; });
      });
      renderSheetAndColumnControls();
      repaginateAllDocuments();
    });

    dom.btnAllCols.addEventListener('click', function () {
      var ctx = findFocusedSheetContext();
      if (!ctx) return;
      pushHistorySnapshot();
      for (var c = 0; c < ctx.sheet.colCount; c++) {
        ctx.sheet.visibleCols[c] = true;
      }
      renderColumnCheckboxesOnly();
      repaginateAllDocuments();
    });

    dom.paperSizeSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxp-size]');
      if (!btn) return;
      var val = btn.getAttribute('data-pxp-size');
      if (val === state.paperSize) return;
      pushHistorySnapshot();
      state.paperSize = val;
      syncControlsToState();
      repaginateAllDocuments();
    });

    [dom.inpCustomW, dom.inpCustomH].forEach(function (inp) {
      inp.addEventListener('input', function () {
        state.customWidth = Number(dom.inpCustomW.value) || 210;
        state.customHeight = Number(dom.inpCustomH.value) || 297;
        scheduleRepaginate();
      });
    });
    dom.selCustomUnit.addEventListener('change', function () {
      pushHistorySnapshot();
      state.customUnit = dom.selCustomUnit.value;
      repaginateAllDocuments();
    });

    dom.orientSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxp-orient]');
      if (!btn) return;
      var val = btn.getAttribute('data-pxp-orient');
      if (val === state.orientation) return;
      pushHistorySnapshot();
      state.orientation = val;
      syncControlsToState();
      repaginateAllDocuments();
    });

    dom.marginSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxp-margin]');
      if (!btn) return;
      var val = btn.getAttribute('data-pxp-margin');
      if (val === state.margin) return;
      pushHistorySnapshot();
      state.margin = val;
      syncControlsToState();
      repaginateAllDocuments();
    });

    dom.fitSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxp-fit]');
      if (!btn) return;
      var val = btn.getAttribute('data-pxp-fit');
      if (val === state.fitMode) return;
      pushHistorySnapshot();
      state.fitMode = val;
      syncControlsToState();
      repaginateAllDocuments();
    });

    dom.themeSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxp-theme]');
      if (!btn) return;
      var val = btn.getAttribute('data-pxp-theme');
      if (val === state.themeId) return;
      pushHistorySnapshot();
      state.themeId = val;
      syncControlsToState();
      repaginateAllDocuments();
    });

    dom.dirSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxp-dir]');
      if (!btn) return;
      var val = btn.getAttribute('data-pxp-dir');
      if (val === state.dir) return;
      pushHistorySnapshot();
      state.dir = val;
      syncControlsToState();
      repaginateAllDocuments();
    });

    dom.chkRepeatHeader.addEventListener('change', function () {
      pushHistorySnapshot();
      state.repeatHeader = dom.chkRepeatHeader.checked;
      repaginateAllDocuments();
    });

    dom.chkGridlines.addEventListener('change', function () {
      pushHistorySnapshot();
      state.showGridlines = dom.chkGridlines.checked;
      renderSheetGallery();
    });

    dom.chkRowColHeaders.addEventListener('change', function () {
      pushHistorySnapshot();
      state.showRowColHeaders = dom.chkRowColHeaders.checked;
      repaginateAllDocuments();
    });

    dom.inpHeader.addEventListener('input', function () {
      state.headerText = dom.inpHeader.value;
      dom.btnClearHeader.classList.toggle('hide', !state.headerText);
      scheduleRepaginate();
    });

    dom.btnClearHeader.addEventListener('click', function () {
      pushHistorySnapshot();
      state.headerText = '';
      dom.inpHeader.value = '';
      dom.btnClearHeader.classList.add('hide');
      repaginateAllDocuments();
    });

    dom.chkPageNumbers.addEventListener('change', function () {
      pushHistorySnapshot();
      state.pageNumbers = dom.chkPageNumbers.checked;
      repaginateAllDocuments();
    });

    dom.batchSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxp-batch]');
      if (!btn) return;
      var val = btn.getAttribute('data-pxp-batch');
      if (val === state.batchMode) return;
      pushHistorySnapshot();
      state.batchMode = val;
      syncControlsToState();
      renderFileQueue();
    });

    dom.inpOutName.addEventListener('input', function () {
      state.outName = dom.inpOutName.value;
    });

    dom.btnExport.addEventListener('click', handleExport);
    dom.btnMobExport.addEventListener('click', handleExport);
    dom.btnTopMobExport.addEventListener('click', handleExport);

    // Mobile drawer toggle
    dom.btnDockToggle.addEventListener('click', function () {
      var open = dom.dock.classList.toggle('is-sheet-open');
      dom.btnDockToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    dom.btnSheetClose.addEventListener('click', function () {
      dom.dock.classList.remove('is-sheet-open');
      dom.btnDockToggle.setAttribute('aria-expanded', 'false');
    });

    // Modal controls & wheel zoom
    dom.btnModalClose.addEventListener('click', closePreviewModal);
    dom.previewModal.addEventListener('click', function (ev) {
      if (ev.target === dom.previewModal) closePreviewModal();
    });
    dom.btnModalPrev.addEventListener('click', function () {
      if (state.modalIdx > 0) {
        state.modalIdx--;
        renderModalPage();
      }
    });
    dom.btnModalNext.addEventListener('click', function () {
      var pages = getFilteredPages();
      if (state.modalIdx < pages.length - 1) {
        state.modalIdx++;
        renderModalPage();
      }
    });
    dom.btnModalZoomIn.addEventListener('click', function () { adjustModalZoom(0.35); });
    dom.btnModalZoomOut.addEventListener('click', function () { adjustModalZoom(-0.35); });
    dom.btnModalZoomFit.addEventListener('click', function () {
      state.modalZoomMode = 'fit';
      state.modalZoomScale = 1;
      renderModalPage();
    });
    dom.modalBody.addEventListener('wheel', function (ev) {
      if (!dom.previewModal.classList.contains('is-open')) return;
      ev.preventDefault();
      adjustModalZoom(ev.deltaY < 0 ? 0.25 : -0.25);
    }, { passive: false });

    // Strict Keyboard Shortcuts using e.code
    document.addEventListener('keydown', function (ev) {
      var isModalOpen = dom.previewModal.classList.contains('is-open');
      if (ev.code === 'Escape' && isModalOpen) {
        closePreviewModal();
        return;
      }

      var activeTag = document.activeElement ? document.activeElement.tagName : '';
      var isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

      if ((ev.ctrlKey || ev.metaKey) && !isTyping) {
        if (ev.code === 'KeyZ' && !ev.shiftKey) {
          ev.preventDefault();
          undoHistory();
          return;
        }
        if (ev.code === 'KeyY' || (ev.code === 'KeyZ' && ev.shiftKey)) {
          ev.preventDefault();
          redoHistory();
          return;
        }
        if (ev.code === 'KeyS') {
          ev.preventDefault();
          handleExport();
          return;
        }
      }

      if (isModalOpen && !isTyping) {
        if (ev.code === 'ArrowLeft') {
          ev.preventDefault();
          if (state.modalIdx > 0) { state.modalIdx--; renderModalPage(); }
        } else if (ev.code === 'ArrowRight') {
          ev.preventDefault();
          var pages = getFilteredPages();
          if (state.modalIdx < pages.length - 1) { state.modalIdx++; renderModalPage(); }
        }
      }
    });

    // React cleanly when global language changes
    document.addEventListener('imgsfix:langchange', function () {
      renderFileQueue();
      renderDocFilterStrip();
      renderSheetAndColumnControls();
      if (state.docNoticeKey) {
        dom.docNoticeText.textContent = tr(state.docNoticeKey, dom.docNoticeText.textContent);
      }
      repaginateAllDocuments();
    });

    window.addEventListener('beforeunload', function () {
      clearAllWorkspace(false);
    });
  }

  /* ----- Boot ----- */
  syncControlsToState();
  bindEvents();
  renderFileQueue();
  updateWorkspaceMeta();
})();
