/* ==========================================================================
   imgsfix — Extract Tables from PDF to Excel / CSV (#16)
   100% Client-Side Vanilla ES Module · PDF.js + SheetJS + Tesseract OCR + JSZip
   ========================================================================== */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import * as XLSX from 'xlsx';
import { createWorker, OEM } from 'tesseract.js';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  createTtfFontkitAdapter,
  parseTtfFont,
  loadLocalPdfFontBytes,
  preparePdfVisualText
} from './pdf-text-engine.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB workspace limit
  var MAX_CANVAS_DIM = 12000;
  var MAX_CANVAS_PIXELS = 48000000;
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 170, md: 230, lg: 320 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_pxt_zoom';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  var SENS_PROFILES = {
    tight: { rowTolMult: 0.42, inlineGapMult: 0.52, colMargin: 2.5, rowBreakMult: 3.1 },
    standard: { rowTolMult: 0.58, inlineGapMult: 1.05, colMargin: 7.0, rowBreakMult: 3.8 },
    wide: { rowTolMult: 0.78, inlineGapMult: 1.85, colMargin: 15.0, rowBreakMult: 4.8 }
  };

  /* ----- Shared API, PDF.js Offline Config & Security Helpers ----- */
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
    var base = String(raw || fallback || 'extracted-tables')
      .replace(/\.(xlsx|csv|pdf|zip)$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'extracted-tables';
  }

  function sanitizeExcelSheetName(raw, usedSet, fallback) {
    var cleaned = String(raw || fallback || 'Table')
      .replace(/[\\/*?:\[\]\x00-\x1F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) cleaned = fallback || 'Table';
    if (cleaned.length > 31) cleaned = cleaned.slice(0, 31).trim();
    var base = cleaned;
    var n = 2;
    while (usedSet.has(cleaned.toLowerCase())) {
      var suffix = ' (' + n + ')';
      cleaned = base.slice(0, Math.max(1, 31 - suffix.length)) + suffix;
      n++;
    }
    usedSet.add(cleaned.toLowerCase());
    return cleaned;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 MB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function hasPdfMagicHeader(uint8) {
    if (!uint8 || uint8.length < 5) return false;
    var scanLimit = Math.min(uint8.length - 4, 1024);
    for (var i = 0; i <= scanLimit; i++) {
      if (
        uint8[i] === 0x25 &&
        uint8[i + 1] === 0x50 &&
        uint8[i + 2] === 0x44 &&
        uint8[i + 3] === 0x46 &&
        uint8[i + 4] === 0x2D
      ) {
        return true;
      }
    }
    return false;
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

  function zeroCanvas(canvas) {
    if (!canvas) return;
    canvas.width = 0;
    canvas.height = 0;
  }

  function yieldToUi() {
    return new Promise(function (resolve) {
      window.requestAnimationFrame(function () {
        resolve();
      });
    });
  }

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

  function createSvgIcon(paths, width, height) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(width || 16));
    svg.setAttribute('height', String(height || 16));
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

  var TRASH_ICON_PATHS = ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'];
  var ZOOM_ICON_PATHS = ['M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M21 21l-4.35-4.35', 'M11 8v6', 'M8 11h6'];

  function countArabicChars(str) {
    var m = String(str || '').match(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g);
    return m ? m.length : 0;
  }

  function countLatinChars(str) {
    var m = String(str || '').match(/[A-Za-z]/g);
    return m ? m.length : 0;
  }

  function sanitizeTextCell(str) {
    return String(str || '')
      .replace(/[\u0009\u000A\u000D]/g, ' ')
      .replace(/[\u0000-\u001F\u007F\u00AD\uFFFD]/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  function normalizeArabicPresentationForms(str) {
    // Normalize Arabic Presentation Forms-B back to clean logical UTF-8 Arabic when extracted from PDFs
    if (!str) return '';
    return String(str).normalize('NFKC');
  }

  function excelColLetter(zeroIdx) {
    var n = zeroIdx + 1;
    var out = '';
    while (n > 0) {
      var rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  function getSavedZoom() {
    var z = safeStorageGet(ZOOM_STORAGE_KEY);
    return (z === 'sm' || z === 'md' || z === 'lg') ? z : 'md';
  }

  /* ----- Application State & DOM Cache ----- */
  var docSeq = 1;
  var loadOrderSeq = 1;
  var tableSeq = 1;
  var thumbObserver = null;
  var undoStack = [];
  var redoStack = [];
  var isApplyingHistory = false;
  var docArchive = new Map();

  var state = {
    docs: [], // { id, loadSeq, name, sizeBytes, color, pdfDoc, pageCount, pages: [{ pageNum, uid, width, height, deleted, textItems, scanned, ocrDone, ocrItems }] }
    tables: [], // { id, docId, pageUid, pageNum, source: 'digital'|'ocr', dir: 'rtl'|'ltr', headers: [], rows: [[]], visibleCols: [], included: true }
    activeFilterDocId: 'all',
    focusedTableId: null,
    selectedUids: new Set(),
    viewMode: 'tables', // 'tables' | 'pages'
    zoom: getSavedZoom(),
    dir: 'auto', // 'auto' | 'rtl' | 'ltr'
    pkgMode: 'separate', // 'separate' | 'merge'
    outName: 'extracted-tables',
    busy: false,
    loadingStage: false,
    ocrRunning: false,
    cancelRequested: false,
    ocrCancelRequested: false,
    noticeKind: null, // 'encrypted' | 'scanned' | null
    encryptedFileName: '',
    modalIdx: 0,
    modalZoomMode: 'fit',
    modalZoomScale: 1
  };

  var dom = {
    fileInput: document.getElementById('pxtFileInput'),
    stageDrop: document.getElementById('pxtStageDrop'),
    dropzone: document.getElementById('pxtDropzone'),
    dropCard: document.getElementById('pxtDropCard'),
    tablesScroll: document.getElementById('pxtTablesScroll'),
    gridScroll: document.getElementById('pxtGridScroll'),
    pageGrid: document.getElementById('pxtPageGrid'),
    docStrip: document.getElementById('pxtDocStrip'),
    noticeBanner: document.getElementById('pxtNoticeBanner'),
    noticeBody: document.getElementById('pxtNoticeBody'),
    btnCloseNotice: document.getElementById('btnPxtCloseNotice'),
    ocrProgress: document.getElementById('pxtOcrProgress'),
    ocrStatus: document.getElementById('pxtOcrStatus'),
    ocrFill: document.getElementById('pxtOcrFill'),
    btnCancelOcr: document.getElementById('btnPxtCancelOcr'),

    stageProgress: document.getElementById('pxtStageProgress'),
    stageProgFile: document.getElementById('pxtStageProgFile'),
    stageProgFill: document.getElementById('pxtStageProgFill'),
    stageProgSub: document.getElementById('pxtStageProgSub'),
    btnStageCancel: document.getElementById('btnPxtStageCancel'),

    btnAddFiles: document.getElementById('btnPxtAddFiles'),
    btnInlineAdd: document.getElementById('btnPxtInlineAdd'),
    btnSampleTop: document.getElementById('btnPxtSampleTop'),
    btnSampleDrop: document.getElementById('btnPxtSampleDrop'),
    btnUndo: document.getElementById('btnPxtUndo'),
    btnRedo: document.getElementById('btnPxtRedo'),
    btnRestore: document.getElementById('btnPxtRestore'),
    btnClearAll: document.getElementById('btnPxtClearAll'),
    metaStats: document.getElementById('pxtMetaStats'),
    viewSwitch: document.getElementById('pxtViewSwitch'),
    zoomSwitch: document.getElementById('pxtZoomSwitch'),

    dock: document.getElementById('pxtDock'),
    btnDockToggle: document.getElementById('btnPxtDockToggle'),
    btnSheetClose: document.getElementById('btnPxtSheetClose'),
    fileList: document.getElementById('pxtFileList'),
    fileCountMeta: document.getElementById('pxtFileCountMeta'),

    btnSelAll: document.getElementById('btnPxtSelAll'),
    btnSelOdd: document.getElementById('btnPxtSelOdd'),
    btnSelEven: document.getElementById('btnPxtSelEven'),
    btnDeselAll: document.getElementById('btnPxtDeselAll'),
    btnDelSel: document.getElementById('btnPxtDelSel'),
    btnDelOdd: document.getElementById('btnPxtDelOdd'),
    btnDelEven: document.getElementById('btnPxtDelEven'),
    btnReverseOrder: document.getElementById('btnPxtReverseOrder'),
    btnRestoreOrder: document.getElementById('btnPxtRestoreOrder'),

    colVisBox: document.getElementById('pxtColVisBox'),
    focusedTableTag: document.getElementById('pxtFocusedTableTag'),
    tableSelectWrap: document.getElementById('pxtTableSelectWrap'),
    selFocusedTable: document.getElementById('selPxtFocusedTable'),
    colCheckList: document.getElementById('pxtColCheckList'),
    dirSwitch: document.getElementById('pxtDirSwitch'),
    pkgSwitch: document.getElementById('pxtPkgSwitch'),

    inpOutName: document.getElementById('inpPxtOutName'),
    progressBox: document.getElementById('pxtProgressBox'),
    progressText: document.getElementById('pxtProgressText'),
    progressFill: document.getElementById('pxtProgressFill'),
    btnCancel: document.getElementById('btnPxtCancel'),
    btnExportXlsx: document.getElementById('btnPxtExportXlsx'),
    btnExportCsv: document.getElementById('btnPxtExportCsv'),
    btnCopyTable: document.getElementById('btnPxtCopyTable'),

    btnTopMobExport: document.getElementById('btnPxtTopMobExport'),
    btnMobSettings: document.getElementById('btnPxtMobSettings'),
    btnMobUndo: document.getElementById('btnPxtMobUndo'),
    btnMobExport: document.getElementById('btnPxtMobExport'),

    previewModal: document.getElementById('pxtPreviewModal'),
    modalTitle: document.getElementById('pxtModalTitle'),
    modalBody: document.getElementById('pxtModalBody'),
    modalStage: document.getElementById('pxtModalStage'),
    modalCanvas: document.getElementById('pxtModalCanvas'),
    modalCounter: document.getElementById('pxtModalCounter'),
    btnZoomOut: document.getElementById('btnPxtZoomOut'),
    btnZoomFit: document.getElementById('btnPxtZoomFit'),
    btnZoomIn: document.getElementById('btnPxtZoomIn'),
    btnCloseModal: document.getElementById('btnPxtCloseModal'),
    btnModalPrev: document.getElementById('btnPxtModalPrev'),
    btnModalNext: document.getElementById('btnPxtModalNext'),

    animStage: document.getElementById('pxtAnimStage'),
    animProgFill: document.getElementById('pxtAnimProgFill'),
    faqList: document.getElementById('pxtFaqList')
  };

  /* ----- Coordinate-Based Table Detection Engine ----- */
  function extractPageTextCoords(pdfPage) {
    return Promise.all([
      pdfPage.getViewport({ scale: 1 }),
      pdfPage.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false })
    ]).then(function (pair) {
      var vp = pair[0];
      var tc = pair[1];
      var items = [];
      var raw = (tc && Array.isArray(tc.items)) ? tc.items : [];

      for (var i = 0; i < raw.length; i++) {
        var it = raw[i];
        if (!it || typeof it.str !== 'string') continue;
        var cleanStr = sanitizeTextCell(normalizeArabicPresentationForms(it.str));
        if (!cleanStr) continue;

        var trf = it.transform || [1, 0, 0, 1, 0, 0];
        var h = Math.max(6, Math.hypot(trf[2], trf[3]) || Math.abs(it.height) || 10);
        var w = Math.max(2, Math.abs(it.width) || cleanStr.length * h * 0.48);
        var x0 = Number(trf[4]) || 0;
        var baselineY = Number(trf[5]) || 0;
        var topY = vp.height - baselineY;

        items.push({
          str: cleanStr,
          x0: x0,
          x1: x0 + w,
          topY: topY,
          height: h
        });
      }

      return {
        width: vp.width,
        height: vp.height,
        items: items
      };
    });
  }

  function joinSpanStrings(parts, isRtlLine) {
    if (!parts || !parts.length) return '';
    // Sort chunks visually left-to-right; if PDF.js reversed Arabic letters inside separate spans, check order
    var ordered = parts.slice().sort(function (a, b) {
      return isRtlLine ? (b.x0 - a.x0) : (a.x0 - b.x0);
    });
    // Check if an LTR ordering actually forms proper Arabic sentences when parts are separate words
    if (isRtlLine) {
      var joinedRtl = ordered.map(function (p) { return p.str; }).join(' ');
      return sanitizeTextCell(joinedRtl);
    }
    var joinedLtr = ordered.map(function (p) { return p.str; }).join(' ');
    return sanitizeTextCell(joinedLtr);
  }

  function buildHorizontalRows(items, sensKey) {
    if (!items || !items.length) return { rows: [], medianH: 10 };
    var prof = SENS_PROFILES[sensKey] || SENS_PROFILES.standard;

    var heights = items.map(function (it) { return it.height || 10; }).sort(function (a, b) { return a - b; });
    var medianH = heights[Math.floor(heights.length / 2)] || 10;
    medianH = Math.max(7, Math.min(28, medianH));

    var sorted = items.slice().sort(function (a, b) {
      return (a.topY - b.topY) || (a.x0 - b.x0);
    });

    var rowTol = Math.max(3, medianH * prof.rowTolMult);
    var visualRows = [];
    var cur = null;

    for (var i = 0; i < sorted.length; i++) {
      var item = sorted[i];
      if (!cur || Math.abs(item.topY - cur.yCenter) > rowTol) {
        if (cur) visualRows.push(cur);
        cur = {
          yCenter: item.topY,
          ySum: item.topY,
          spans: [item]
        };
      } else {
        cur.spans.push(item);
        cur.ySum += item.topY;
        cur.yCenter = cur.ySum / cur.spans.length;
      }
    }
    if (cur) visualRows.push(cur);

    // Within each visual row, merge spans whose horizontal gap <= inlineGapThreshold into inline cells
    var inlineGapMax = Math.max(4, medianH * prof.inlineGapMult);
    var outRows = [];

    for (var r = 0; r < visualRows.length; r++) {
      var row = visualRows[r];
      var spans = row.spans.slice().sort(function (a, b) { return a.x0 - b.x0; });
      var cells = [];
      var curCell = null;

      for (var s = 0; s < spans.length; s++) {
        var sp = spans[s];
        if (!curCell) {
          curCell = { x0: sp.x0, x1: sp.x1, parts: [sp] };
        } else {
          var gap = sp.x0 - curCell.x1;
          if (gap <= inlineGapMax) {
            curCell.x1 = Math.max(curCell.x1, sp.x1);
            curCell.parts.push(sp);
          } else {
            cells.push(curCell);
            curCell = { x0: sp.x0, x1: sp.x1, parts: [sp] };
          }
        }
      }
      if (curCell) cells.push(curCell);

      var cleanCells = [];
      for (var c = 0; c < cells.length; c++) {
        var cellObj = cells[c];
        var rawJoin = cellObj.parts.map(function (p) { return p.str; }).join(' ');
        var arCount = countArabicChars(rawJoin);
        var enCount = countLatinChars(rawJoin);
        var cellIsRtl = arCount > enCount;
        var text = joinSpanStrings(cellObj.parts, cellIsRtl);
        if (text) {
          cleanCells.push({
            x0: cellObj.x0,
            x1: cellObj.x1,
            text: text
          });
        }
      }

      if (cleanCells.length) {
        outRows.push({
          topY: row.yCenter,
          cells: cleanCells
        });
      }
    }

    return { rows: outRows, medianH: medianH };
  }

  function clusterColumnIntervals(tableRows, colMargin) {
    var intervals = [];
    for (var r = 0; r < tableRows.length; r++) {
      var row = tableRows[r];
      for (var c = 0; c < row.cells.length; c++) {
        intervals.push({
          x0: row.cells[c].x0 - colMargin,
          x1: row.cells[c].x1 + colMargin
        });
      }
    }
    if (!intervals.length) return [];

    intervals.sort(function (a, b) { return a.x0 - b.x0; });
    var merged = [intervals[0]];
    for (var i = 1; i < intervals.length; i++) {
      var prev = merged[merged.length - 1];
      var cur = intervals[i];
      if (cur.x0 <= prev.x1) {
        prev.x1 = Math.max(prev.x1, cur.x1);
      } else {
        merged.push(cur);
      }
    }
    return merged;
  }

  function resolveTableDirection(matrixRows, colCount) {
    if (state.dir === 'rtl' || state.dir === 'ltr') return state.dir;
    var ar = 0;
    var en = 0;
    for (var r = 0; r < matrixRows.length; r++) {
      for (var c = 0; c < colCount; c++) {
        var txt = matrixRows[r][c] || '';
        ar += countArabicChars(txt);
        en += countLatinChars(txt);
      }
    }
    if (ar === 0 && en === 0) return isAr() ? 'rtl' : 'ltr';
    return ar >= en * 0.45 ? 'rtl' : 'ltr';
  }

  function buildTableFromBlock(blockRows, doc, page, source, sensKey) {
    var prof = SENS_PROFILES[sensKey] || SENS_PROFILES.standard;
    var colBands = clusterColumnIntervals(blockRows, prof.colMargin);
    if (colBands.length < 2) return null;

    var colCount = colBands.length;
    var grid = [];

    for (var r = 0; r < blockRows.length; r++) {
      var rowArr = [];
      for (var k = 0; k < colCount; k++) rowArr.push([]);

      var rCells = blockRows[r].cells;
      for (var c = 0; c < rCells.length; c++) {
        var cell = rCells[c];
        var center = (cell.x0 + cell.x1) / 2;
        var bestIdx = 0;
        var bestDist = Infinity;

        for (var b = 0; b < colCount; b++) {
          var band = colBands[b];
          if (center >= band.x0 && center <= band.x1) {
            bestIdx = b;
            bestDist = 0;
            break;
          }
          var bandMid = (band.x0 + band.x1) / 2;
          var d = Math.abs(center - bandMid);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = b;
          }
        }
        rowArr[bestIdx].push(cell.text);
      }

      var flatRow = rowArr.map(function (arr) {
        return sanitizeTextCell(arr.join(' '));
      });
      var nonEmpty = flatRow.filter(function (v) { return v !== ''; }).length;
      if (nonEmpty > 0) grid.push(flatRow);
    }

    if (grid.length < 2) return null;

    // Trim completely empty columns
    var keepColIndices = [];
    for (var cIdx = 0; cIdx < colCount; cIdx++) {
      var colHasText = false;
      for (var rr = 0; rr < grid.length; rr++) {
        if (grid[rr][cIdx]) {
          colHasText = true;
          break;
        }
      }
      if (colHasText) keepColIndices.push(cIdx);
    }
    if (keepColIndices.length < 2) return null;

    var trimmedGrid = grid.map(function (row) {
      return keepColIndices.map(function (ci) { return row[ci]; });
    });

    var effColCount = keepColIndices.length;
    var tblDir = resolveTableDirection(trimmedGrid, effColCount);

    // Order columns: colBands were sorted LTR (x0 ascending). For RTL tables, reverse columns so rightmost PDF column is Column 1.
    var finalGrid = tblDir === 'rtl'
      ? trimmedGrid.map(function (row) { return row.slice().reverse(); })
      : trimmedGrid;

    var headers = finalGrid[0].map(function (h, i) {
      return h || ((isAr() ? 'عمود ' : 'Column ') + excelColLetter(i));
    });
    var bodyRows = finalGrid.slice(1);
    if (!bodyRows.length) return null;

    var visCols = [];
    for (var v = 0; v < effColCount; v++) visCols.push(true);

    return {
      id: 'tbl-' + (tableSeq++),
      docId: doc.id,
      docName: doc.name,
      docColor: doc.color,
      pageUid: page.uid,
      pageNum: page.pageNum,
      source: source,
      dir: tblDir,
      headers: headers,
      rows: bodyRows,
      visibleCols: visCols,
      included: true
    };
  }

  function detectBlocksForProfile(doc, page, items, source, sensKey) {
    var prof = SENS_PROFILES[sensKey] || SENS_PROFILES.standard;
    var built = buildHorizontalRows(items, sensKey);
    var rows = built.rows;
    var medianH = built.medianH;
    if (rows.length < 2) return [];

    // Group sequential rows that belong to tables (>=2 cells, or closely sandwiched rows within rowBreakMax)
    var rowBreakMax = Math.max(24, medianH * prof.rowBreakMult);
    var blocks = [];
    var currentBlock = [];

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var isMultiCol = r.cells.length >= 2;
      if (!currentBlock.length) {
        if (isMultiCol) currentBlock.push(r);
      } else {
        var prev = currentBlock[currentBlock.length - 1];
        var dy = r.topY - prev.topY;
        var nextIsMulti = (i + 1 < rows.length) && rows[i + 1].cells.length >= 2 && (rows[i + 1].topY - r.topY <= rowBreakMax);

        if (dy <= rowBreakMax && (isMultiCol || nextIsMulti)) {
          currentBlock.push(r);
        } else {
          if (currentBlock.length >= 2) blocks.push(currentBlock);
          currentBlock = isMultiCol ? [r] : [];
        }
      }
    }
    if (currentBlock.length >= 2) blocks.push(currentBlock);

    var results = [];
    for (var b = 0; b < blocks.length; b++) {
      var blkRows = blocks[b];
      var tbl = buildTableFromBlock(blkRows, doc, page, source, sensKey);
      if (tbl) {
        var minY = Infinity;
        var maxY = -Infinity;
        for (var y = 0; y < blkRows.length; y++) {
          minY = Math.min(minY, blkRows[y].topY);
          maxY = Math.max(maxY, blkRows[y].topY);
        }
        results.push({ table: tbl, minY: minY, maxY: maxY });
      }
    }
    return results;
  }

  function detectTablesOnPageItems(doc, page, items, source) {
    if (!items || items.length < 2) return [];

    // Automatic multi-pass detection: standard columns first, then wide borderless pass on uncovered bands
    var stdMatches = detectBlocksForProfile(doc, page, items, source, 'standard');
    var remainingItems = items.filter(function (it) {
      for (var s = 0; s < stdMatches.length; s++) {
        if (it.topY >= stdMatches[s].minY - 8 && it.topY <= stdMatches[s].maxY + 8) {
          return false;
        }
      }
      return true;
    });

    var combined = stdMatches.slice();
    if (remainingItems.length >= 2) {
      var wideMatches = detectBlocksForProfile(doc, page, remainingItems, source, 'wide');
      for (var w = 0; w < wideMatches.length; w++) {
        combined.push(wideMatches[w]);
      }
    }

    combined.sort(function (a, b) { return a.minY - b.minY; });
    return combined.map(function (entry) { return entry.table; });
  }

  function rebuildAllTablesFromCoords(preserveUserEdits) {
    var oldBySignature = new Map();
    if (preserveUserEdits) {
      state.tables.forEach(function (t, idx) {
        oldBySignature.set(t.pageUid + '#' + idx, t);
      });
    }

    var newTables = [];
    state.docs.forEach(function (doc) {
      doc.pages.forEach(function (pg) {
        if (pg.deleted) return;
        var items = (pg.ocrDone && pg.ocrItems && pg.ocrItems.length) ? pg.ocrItems : pg.textItems;
        var source = (pg.ocrDone && pg.ocrItems && pg.ocrItems.length) ? 'ocr' : 'digital';
        var pageTables = detectTablesOnPageItems(doc, pg, items || [], source);
        pageTables.forEach(function (tbl) {
          newTables.push(tbl);
        });
      });
    });

    state.tables = newTables;
    if (!state.tables.some(function (t) { return t.id === state.focusedTableId; })) {
      state.focusedTableId = state.tables.length ? state.tables[0].id : null;
    }
  }

  function refreshAllTableDirectionsOnly() {
    if (!state.tables.length) {
      renderWorkspace();
      return;
    }
    // Re-run coordinate extraction with new direction preference while preserving OCR items
    rebuildAllTablesFromCoords(false);
    renderWorkspace();
  }

  /* ----- History (Undo / Redo) ----- */
  function cloneTablesState() {
    return state.tables.map(function (t) {
      return {
        id: t.id,
        docId: t.docId,
        docName: t.docName,
        docColor: t.docColor,
        pageUid: t.pageUid,
        pageNum: t.pageNum,
        source: t.source,
        dir: t.dir,
        headers: t.headers.slice(),
        rows: t.rows.map(function (r) { return r.slice(); }),
        visibleCols: t.visibleCols.slice(),
        included: Boolean(t.included)
      };
    });
  }

  function captureSnapshot() {
    var deletedByDoc = {};
    var pageOrderByDoc = {};
    state.docs.forEach(function (d) {
      pageOrderByDoc[d.id] = d.pages.map(function (p) { return p.uid; });
      deletedByDoc[d.id] = d.pages.filter(function (p) { return p.deleted; }).map(function (p) { return p.uid; });
    });
    return {
      docOrder: state.docs.map(function (d) { return d.id; }),
      pageOrderByDoc: pageOrderByDoc,
      deletedByDoc: deletedByDoc,
      selectedUids: Array.from(state.selectedUids),
      activeFilterDocId: state.activeFilterDocId,
      focusedTableId: state.focusedTableId,
      tables: cloneTablesState(),
      dir: state.dir,
      pkgMode: state.pkgMode,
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
      var currentDocMap = new Map();
      state.docs.forEach(function (d) { currentDocMap.set(d.id, d); });

      var restoredDocs = [];
      for (var i = 0; i < snap.docOrder.length; i++) {
        var did = snap.docOrder[i];
        var dObj = currentDocMap.get(did) || docArchive.get(did);
        if (!dObj) continue;

        var uidOrder = snap.pageOrderByDoc && snap.pageOrderByDoc[did];
        if (Array.isArray(uidOrder) && uidOrder.length) {
          var pMap = new Map();
          dObj.pages.forEach(function (p) { pMap.set(p.uid, p); });
          var orderedPages = [];
          uidOrder.forEach(function (uid) {
            if (pMap.has(uid)) {
              orderedPages.push(pMap.get(uid));
              pMap.delete(uid);
            }
          });
          pMap.forEach(function (rem) { orderedPages.push(rem); });
          dObj.pages = orderedPages;
        }

        var delSet = new Set((snap.deletedByDoc && snap.deletedByDoc[did]) || []);
        dObj.pages.forEach(function (p) {
          p.deleted = delSet.has(p.uid);
        });
        restoredDocs.push(dObj);
      }

      state.docs = restoredDocs;
      state.selectedUids = new Set(Array.isArray(snap.selectedUids) ? snap.selectedUids : []);
      state.activeFilterDocId = (snap.activeFilterDocId === 'all' || restoredDocs.some(function (d) { return d.id === snap.activeFilterDocId; }))
        ? snap.activeFilterDocId
        : 'all';
      state.tables = (snap.tables || []).map(function (t) {
        return {
          id: t.id,
          docId: t.docId,
          docName: t.docName,
          docColor: t.docColor,
          pageUid: t.pageUid,
          pageNum: t.pageNum,
          source: t.source,
          dir: t.dir,
          headers: t.headers.slice(),
          rows: t.rows.map(function (r) { return r.slice(); }),
          visibleCols: t.visibleCols.slice(),
          included: Boolean(t.included)
        };
      });
      state.focusedTableId = snap.focusedTableId;
      if (!state.tables.some(function (t) { return t.id === state.focusedTableId; })) {
        state.focusedTableId = state.tables.length ? state.tables[0].id : null;
      }
      state.dir = snap.dir || 'auto';
      state.pkgMode = snap.pkgMode || 'separate';
      state.outName = snap.outName || 'extracted-tables';

      syncControlsToState();
      renderWorkspace();
    } finally {
      isApplyingHistory = false;
      updateHistoryButtons();
    }
  }

  function undoHistory() {
    if (!undoStack.length || state.busy || state.loadingStage || state.ocrRunning) return;
    var prev = undoStack.pop();
    redoStack.push(captureSnapshot());
    applySnapshot(prev);
  }

  function redoHistory() {
    if (!redoStack.length || state.busy || state.loadingStage || state.ocrRunning) return;
    var nxt = redoStack.pop();
    undoStack.push(captureSnapshot());
    applySnapshot(nxt);
  }

  /* ----- Page Helpers & Bulk Page Actions ----- */
  function getActivePages(filteredOnly) {
    var out = [];
    state.docs.forEach(function (doc) {
      if (filteredOnly && state.activeFilterDocId !== 'all' && doc.id !== state.activeFilterDocId) return;
      doc.pages.forEach(function (pg) {
        if (!pg.deleted) out.push({ doc: doc, page: pg });
      });
    });
    return out;
  }

  function countDeletedPages() {
    var cnt = 0;
    state.docs.forEach(function (d) {
      d.pages.forEach(function (p) { if (p.deleted) cnt++; });
    });
    return cnt;
  }

  function getFilteredTables() {
    if (state.activeFilterDocId === 'all') return state.tables;
    return state.tables.filter(function (t) { return t.docId === state.activeFilterDocId; });
  }

  function updateBulkActionsUi() {
    var active = getActivePages(true);
    var validSet = new Set();
    getActivePages(false).forEach(function (entry) { validSet.add(entry.page.uid); });
    state.selectedUids.forEach(function (uid) {
      if (!validSet.has(uid)) state.selectedUids.delete(uid);
    });

    var hasPages = active.length > 0;
    var selCount = state.selectedUids.size;
    var dis = state.busy || state.loadingStage || state.ocrRunning;

    if (dom.btnSelAll) dom.btnSelAll.disabled = !hasPages || selCount === active.length || dis;
    if (dom.btnSelOdd) dom.btnSelOdd.disabled = !hasPages || dis;
    if (dom.btnSelEven) dom.btnSelEven.disabled = !hasPages || dis;
    if (dom.btnDeselAll) dom.btnDeselAll.disabled = !selCount || dis;
    if (dom.btnDelSel) {
      dom.btnDelSel.disabled = !selCount || dis;
      dom.btnDelSel.textContent = tr('pdf_ms_del_selected', 'Delete Selected (0)').replace(/\(\d+\)|\(\u0660\)/, '(' + selCount + ')');
      if (dom.btnDelSel.textContent.indexOf('(') === -1) dom.btnDelSel.textContent += ' (' + selCount + ')';
    }
    if (dom.btnDelOdd) dom.btnDelOdd.disabled = !hasPages || dis;
    if (dom.btnDelEven) dom.btnDelEven.disabled = active.length < 2 || dis;
    if (dom.btnReverseOrder) dom.btnReverseOrder.disabled = active.length < 2 || dis;
    if (dom.btnRestoreOrder) dom.btnRestoreOrder.disabled = !state.docs.length || dis;
  }

  function updateHistoryButtons() {
    var delCount = countDeletedPages();
    var dis = state.busy || state.loadingStage || state.ocrRunning;
    var disUndo = !undoStack.length || dis;
    var disRedo = !redoStack.length || dis;
    dom.btnUndo.disabled = disUndo;
    dom.btnMobUndo.disabled = disUndo;
    dom.btnRedo.disabled = disRedo;
    dom.btnRestore.classList.toggle('hide', delCount === 0);
    dom.btnRestore.disabled = delCount === 0 || dis;
    updateBulkActionsUi();
  }

  function restoreAllDeletedPages() {
    if (!countDeletedPages() || state.busy || state.loadingStage || state.ocrRunning) return;
    pushHistorySnapshot();
    state.docs.forEach(function (d) {
      d.pages.forEach(function (p) { p.deleted = false; });
    });
    rebuildAllTablesFromCoords(false);
    renderWorkspace();
    showToast(tr('ptw_toast_restored', isAr() ? 'تمت استعادة الصفحات المحذوفة' : 'Deleted pages restored'), 'success');
  }

  function deleteSinglePage(pageUid) {
    if (state.busy || state.loadingStage || state.ocrRunning) return;
    var activeAll = getActivePages(false);
    if (activeAll.length <= 1) {
      showToast(tr('pxt_warn_last_page', isAr() ? 'يجب بقاء صفحة واحدة على الأقل.' : 'At least one page must remain active.'), 'warning');
      return;
    }
    pushHistorySnapshot();
    state.docs.forEach(function (d) {
      d.pages.forEach(function (p) {
        if (p.uid === pageUid) p.deleted = true;
      });
    });
    state.selectedUids.delete(pageUid);
    state.tables = state.tables.filter(function (t) { return t.pageUid !== pageUid; });
    if (!state.tables.some(function (t) { return t.id === state.focusedTableId; })) {
      state.focusedTableId = state.tables.length ? state.tables[0].id : null;
    }
    renderWorkspace();
  }

  function selectOddOrEvenPages(wantOdd) {
    if (state.busy || state.loadingStage || state.ocrRunning) return;
    var vis = getActivePages(true);
    if (!vis.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < vis.length; i++) {
      var pos1 = i + 1;
      if ((pos1 % 2 === 1) === wantOdd) state.selectedUids.add(vis[i].page.uid);
    }
    if (state.viewMode !== 'pages') {
      setViewMode('pages');
    } else {
      renderPageGrid();
    }
    updateBulkActionsUi();
  }

  function selectAllPages() {
    if (state.busy || state.loadingStage || state.ocrRunning) return;
    var vis = getActivePages(true);
    if (!vis.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < vis.length; i++) state.selectedUids.add(vis[i].page.uid);
    if (state.viewMode !== 'pages') {
      setViewMode('pages');
    } else {
      renderPageGrid();
    }
    updateBulkActionsUi();
  }

  function deselectAllPages() {
    if (!state.selectedUids.size) return;
    state.selectedUids.clear();
    if (state.viewMode === 'pages') renderPageGrid();
    updateBulkActionsUi();
  }

  function deleteSelectedPages() {
    if (state.busy || state.loadingStage || state.ocrRunning || !state.selectedUids.size) return;
    var totalActive = getActivePages(false).length;
    var vis = getActivePages(true);
    var toDelete = vis.filter(function (e) { return state.selectedUids.has(e.page.uid); });
    if (!toDelete.length) return;
    if (totalActive - toDelete.length < 1) {
      showToast(tr('pxt_warn_last_page', isAr() ? 'يجب بقاء صفحة واحدة على الأقل.' : 'At least one page must remain active.'), 'warning');
      return;
    }
    pushHistorySnapshot();
    var delUidSet = new Set();
    toDelete.forEach(function (e) {
      e.page.deleted = true;
      delUidSet.add(e.page.uid);
      state.selectedUids.delete(e.page.uid);
    });
    state.tables = state.tables.filter(function (t) { return !delUidSet.has(t.pageUid); });
    if (!state.tables.some(function (t) { return t.id === state.focusedTableId; })) {
      state.focusedTableId = state.tables.length ? state.tables[0].id : null;
    }
    renderWorkspace();
  }

  function deleteOddOrEvenPages(wantOdd) {
    if (state.busy || state.loadingStage || state.ocrRunning) return;
    var vis = getActivePages(true);
    var toDelete = [];
    for (var i = 0; i < vis.length; i++) {
      if (((i + 1) % 2 === 1) === wantOdd) toDelete.push(vis[i]);
    }
    if (!toDelete.length) return;
    if (getActivePages(false).length - toDelete.length < 1) {
      showToast(tr('pxt_warn_last_page', isAr() ? 'يجب بقاء صفحة واحدة على الأقل.' : 'At least one page must remain active.'), 'warning');
      return;
    }
    pushHistorySnapshot();
    var delUidSet = new Set();
    toDelete.forEach(function (e) {
      e.page.deleted = true;
      delUidSet.add(e.page.uid);
      state.selectedUids.delete(e.page.uid);
    });
    state.tables = state.tables.filter(function (t) { return !delUidSet.has(t.pageUid); });
    if (!state.tables.some(function (t) { return t.id === state.focusedTableId; })) {
      state.focusedTableId = state.tables.length ? state.tables[0].id : null;
    }
    renderWorkspace();
  }

  function reversePagesOrder() {
    if (state.busy || state.loadingStage || state.ocrRunning || getActivePages(true).length < 2) return;
    pushHistorySnapshot();
    if (state.activeFilterDocId === 'all') {
      state.docs.reverse();
      state.docs.forEach(function (d) { d.pages.reverse(); });
    } else {
      var doc = state.docs.find(function (d) { return d.id === state.activeFilterDocId; });
      if (doc) doc.pages.reverse();
    }
    // Reorder state.tables to match new page order without wiping user cell edits
    var pageRank = new Map();
    var r = 0;
    state.docs.forEach(function (d) {
      d.pages.forEach(function (p) { pageRank.set(p.uid, r++); });
    });
    state.tables.sort(function (a, b) {
      return (pageRank.get(a.pageUid) || 0) - (pageRank.get(b.pageUid) || 0);
    });
    renderWorkspace();
  }

  function restoreOriginalPagesOrder() {
    if (state.busy || state.loadingStage || state.ocrRunning || !state.docs.length) return;
    pushHistorySnapshot();
    if (state.activeFilterDocId === 'all') {
      state.docs.sort(function (a, b) { return (a.loadSeq || 0) - (b.loadSeq || 0); });
      state.docs.forEach(function (d) {
        d.pages.sort(function (a, b) { return a.pageNum - b.pageNum; });
      });
    } else {
      var doc = state.docs.find(function (d) { return d.id === state.activeFilterDocId; });
      if (doc) doc.pages.sort(function (a, b) { return a.pageNum - b.pageNum; });
    }
    var pageRank = new Map();
    var r = 0;
    state.docs.forEach(function (d) {
      d.pages.forEach(function (p) { pageRank.set(p.uid, r++); });
    });
    state.tables.sort(function (a, b) {
      return (pageRank.get(a.pageUid) || 0) - (pageRank.get(b.pageUid) || 0);
    });
    renderWorkspace();
  }

  /* ----- Scanned PDF Notice & Local Tesseract.js OCR Engine ----- */
  function countScannedActivePages() {
    var list = [];
    state.docs.forEach(function (doc) {
      doc.pages.forEach(function (pg) {
        if (!pg.deleted && pg.scanned && !pg.ocrDone) {
          list.push({ doc: doc, page: pg });
        }
      });
    });
    return list;
  }

  function renderNoticeBanner() {
    while (dom.noticeBody.firstChild) dom.noticeBody.removeChild(dom.noticeBody.firstChild);

    if (state.noticeKind === 'encrypted') {
      dom.noticeBanner.className = 'pxt-notice-banner is-err';
      var errSpan = document.createElement('span');
      var baseErr = tr('pdf_ms_err_encrypted', isAr()
        ? 'تعذّر فتح الملف لأن ملف PDF محمي بكلمة مرور أو مشفّر. يُرجى إزالة كلمة المرور أولاً ثم إعادة رفعه.'
        : 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.');
      errSpan.textContent = state.encryptedFileName ? (state.encryptedFileName + ' — ' + baseErr) : baseErr;
      dom.noticeBody.appendChild(errSpan);
      return;
    }

    var scannedList = countScannedActivePages();
    if (scannedList.length > 0) {
      state.noticeKind = 'scanned';
      dom.noticeBanner.className = 'pxt-notice-banner is-info';
      var msg = document.createElement('span');
      msg.textContent = tr('pxt_scanned_notice', isAr()
        ? ('تم رصد ' + scannedList.length + ' صفحة ممسوحة ضوئياً (صور فقط دون نص قابل للتحديد).')
        : (scannedList.length + ' scanned image-only page(s) detected with no selectable text layer.'));
      dom.noticeBody.appendChild(msg);

      var btnOcr = document.createElement('button');
      btnOcr.type = 'button';
      btnOcr.className = 'pxt-btn pxt-btn-primary pxt-btn-sm';
      btnOcr.id = 'btnPxtRunOcr';
      btnOcr.disabled = state.ocrRunning || state.busy || state.loadingStage;
      btnOcr.textContent = tr('pxt_run_ocr_btn', isAr()
        ? 'تشغيل التعرف الضوئي على النصوص (OCR) لاستخراج الجدول'
        : 'Run OCR to Extract Scanned Table');
      btnOcr.addEventListener('click', function () {
        runLocalOcrOnScannedPages();
      });
      dom.noticeBody.appendChild(btnOcr);
      return;
    }

    dom.noticeBanner.className = 'pxt-notice-banner hide';
    dom.ocrProgress.classList.add('hide');
  }

  async function renderPdfPageToOffscreenCanvas(pdfDoc, pageNum, targetScale) {
    var page = await pdfDoc.getPage(pageNum);
    var baseVp = page.getViewport({ scale: 1 });
    var maxScaleW = MAX_CANVAS_DIM / Math.max(1, baseVp.width);
    var maxScaleH = MAX_CANVAS_DIM / Math.max(1, baseVp.height);
    var maxScalePx = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, baseVp.width * baseVp.height));
    var scale = Math.max(0.25, Math.min(targetScale, maxScaleW, maxScaleH, maxScalePx));

    var vp = page.getViewport({ scale: scale });
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(vp.width));
    cv.height = Math.max(1, Math.round(vp.height));
    var ctx = cv.getContext('2d', { willReadFrequently: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return { canvas: cv, vpWidth: baseVp.width, vpHeight: baseVp.height, scale: scale };
  }

  function convertOcrResultToItems(ocrData, scale, pageWidth) {
    var items = [];
    if (!ocrData) return items;

    var words = Array.isArray(ocrData.words) ? ocrData.words : [];
    if (words.length) {
      for (var i = 0; i < words.length; i++) {
        var w = words[i];
        var txt = sanitizeTextCell(w && w.text);
        if (!txt || !w.bbox) continue;
        var x0 = (Number(w.bbox.x0) || 0) / scale;
        var x1 = (Number(w.bbox.x1) || 0) / scale;
        var y0 = (Number(w.bbox.y0) || 0) / scale;
        var y1 = (Number(w.bbox.y1) || 0) / scale;
        items.push({
          str: txt,
          x0: x0,
          x1: Math.max(x0 + 2, x1),
          topY: (y0 + y1) / 2,
          height: Math.max(7, y1 - y0)
        });
      }
      return items;
    }

    // Line-level fallback if word boxes unavailable
    var lines = Array.isArray(ocrData.lines) ? ocrData.lines : [];
    for (var li = 0; li < lines.length; li++) {
      var ln = lines[li];
      var lTxt = sanitizeTextCell(ln && ln.text);
      if (!lTxt) continue;
      var ly0 = (ln.bbox ? Number(ln.bbox.y0) : li * 16) / scale;
      var ly1 = (ln.bbox ? Number(ln.bbox.y1) : (li * 16 + 12)) / scale;
      var lx0 = (ln.bbox ? Number(ln.bbox.x0) : 20) / scale;
      var lx1 = (ln.bbox ? Number(ln.bbox.x1) : pageWidth - 20) / scale;
      var segs = lTxt.split(/\s{2,}|\t/);
      var segW = Math.max(20, (lx1 - lx0) / Math.max(1, segs.length));
      for (var si = 0; si < segs.length; si++) {
        var sText = sanitizeTextCell(segs[si]);
        if (!sText) continue;
        items.push({
          str: sText,
          x0: lx0 + si * segW,
          x1: lx0 + (si + 0.85) * segW,
          topY: (ly0 + ly1) / 2,
          height: Math.max(8, ly1 - ly0)
        });
      }
    }
    return items;
  }

  async function runLocalOcrOnScannedPages() {
    if (state.ocrRunning || state.busy || state.loadingStage) return;
    var targets = countScannedActivePages();
    if (!targets.length) return;

    state.ocrRunning = true;
    state.ocrCancelRequested = false;
    dom.ocrProgress.classList.remove('hide');
    dom.ocrFill.style.width = '4%';
    dom.ocrStatus.textContent = tr('pxt_ocr_init', isAr() ? 'جاري تشغيل محرك التعرف الضوئي محلياً...' : 'Starting offline OCR engine (ara+eng)...');
    renderNoticeBanner();
    updateWorkspaceMeta();

    var worker = null;
    var completed = 0;

    try {
      worker = await createWorker('ara+eng', OEM.LSTM_ONLY, {
        logger: function (m) {
          if (!state.ocrRunning) return;
          if (m && typeof m.progress === 'number') {
            var basePct = (completed / targets.length) * 100;
            var stepPct = (1 / targets.length) * 100 * m.progress;
            dom.ocrFill.style.width = Math.min(99, Math.round(basePct + stepPct)) + '%';
          }
        },
        errorHandler: function () {}
      });

      for (var i = 0; i < targets.length; i++) {
        if (state.ocrCancelRequested) break;
        var entry = targets[i];
        dom.ocrStatus.textContent = (isAr() ? 'تحليل الصفحة ' : 'Scanning page ') + entry.page.pageNum + ' (' + (i + 1) + '/' + targets.length + ')...';
        await yieldToUi();

        var rendered = await renderPdfPageToOffscreenCanvas(entry.doc.pdfDoc, entry.page.pageNum, 2.2);
        try {
          if (state.ocrCancelRequested) break;
          var res = await worker.recognize(rendered.canvas);
          if (state.ocrCancelRequested) break;
          var ocrItems = convertOcrResultToItems(res && res.data, rendered.scale, rendered.vpWidth);
          entry.page.ocrItems = ocrItems;
          entry.page.ocrDone = true;
        } finally {
          zeroCanvas(rendered.canvas);
        }
        completed++;
        dom.ocrFill.style.width = Math.round((completed / targets.length) * 100) + '%';
      }

      if (!state.ocrCancelRequested) {
        pushHistorySnapshot();
        rebuildAllTablesFromCoords(false);
        showToast(tr('pxt_toast_ocr_done', isAr() ? 'تم استخراج الجداول من الصفحات الممسوحة ضوئياً' : 'Scanned pages OCR completed'), 'success');
      } else {
        showToast(tr('pdf_ms_cancelled', isAr() ? 'تم الإلغاء' : 'Cancelled'), 'warning');
      }
    } catch (_err) {
      showToast(tr('pxt_err_ocr', isAr() ? 'تعذر إكمال التعرف الضوئي لهذه الصفحة.' : 'Could not complete offline OCR on this PDF.'), 'error');
    } finally {
      if (worker) {
        try { await worker.terminate(); } catch (_tErr) {}
      }
      state.ocrRunning = false;
      state.ocrCancelRequested = false;
      dom.ocrProgress.classList.add('hide');
      renderWorkspace();
    }
  }

  /* ----- Rendering: File Queue, Filter Strip, Editable Tables Grid, Page Thumbnails, Column Visibility ----- */
  function renderFileQueue() {
    while (dom.fileList.firstChild) dom.fileList.removeChild(dom.fileList.firstChild);
    dom.fileCountMeta.textContent = String(state.docs.length);

    if (!state.docs.length) {
      var p = document.createElement('p');
      p.className = 'pxt-file-empty';
      p.textContent = tr('ptw_no_files', isAr() ? 'لم يتم تحميل أي ملفات بعد.' : 'No documents loaded yet.');
      dom.fileList.appendChild(p);
      return;
    }

    state.docs.forEach(function (doc, idx) {
      var item = document.createElement('div');
      item.className = 'pxt-file-item';

      var info = document.createElement('div');
      info.className = 'pxt-file-item-info';

      var dot = document.createElement('span');
      dot.className = 'pxt-file-dot';
      dot.style.setProperty('--file-dot', doc.color.dot);

      var badge = document.createElement('span');
      badge.className = 'pxt-file-ext';
      badge.textContent = 'PDF.';

      var nm = document.createElement('span');
      nm.className = 'pxt-file-name';
      nm.textContent = doc.name;
      nm.title = doc.name;

      var activePgCount = doc.pages.filter(function (pg) { return !pg.deleted; }).length;
      var sub = document.createElement('span');
      sub.className = 'pxt-file-sub';
      sub.textContent = activePgCount + (isAr() ? ' ص' : ' p');

      info.appendChild(dot);
      info.appendChild(badge);
      info.appendChild(nm);
      info.appendChild(sub);

      var actions = document.createElement('div');
      actions.className = 'pxt-file-actions';

      var btnUp = document.createElement('button');
      btnUp.type = 'button';
      btnUp.className = 'pxt-file-mv';
      btnUp.textContent = '▲';
      btnUp.disabled = idx === 0 || state.busy || state.loadingStage || state.ocrRunning;
      btnUp.setAttribute('aria-label', tr('pdf_ms_move_up', 'Move file up'));
      btnUp.addEventListener('click', function () { moveDocInQueue(doc.id, -1); });

      var btnDn = document.createElement('button');
      btnDn.type = 'button';
      btnDn.className = 'pxt-file-mv';
      btnDn.textContent = '▼';
      btnDn.disabled = idx === state.docs.length - 1 || state.busy || state.loadingStage || state.ocrRunning;
      btnDn.setAttribute('aria-label', tr('pdf_ms_move_down', 'Move file down'));
      btnDn.addEventListener('click', function () { moveDocInQueue(doc.id, 1); });

      var btnRm = document.createElement('button');
      btnRm.type = 'button';
      btnRm.className = 'pxt-file-rm';
      btnRm.textContent = '×';
      btnRm.disabled = state.busy || state.loadingStage || state.ocrRunning;
      btnRm.setAttribute('aria-label', tr('pdf_ms_remove_file', 'Remove file'));
      btnRm.addEventListener('click', function () { removeSingleDoc(doc.id); });

      actions.appendChild(btnUp);
      actions.appendChild(btnDn);
      actions.appendChild(btnRm);
      item.appendChild(info);
      item.appendChild(actions);
      dom.fileList.appendChild(item);
    });
  }

  function moveDocInQueue(docId, delta) {
    var idx = state.docs.findIndex(function (d) { return d.id === docId; });
    if (idx === -1) return;
    var nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= state.docs.length) return;
    pushHistorySnapshot();
    var swapped = state.docs.splice(idx, 1)[0];
    state.docs.splice(nextIdx, 0, swapped);

    var docRank = new Map();
    state.docs.forEach(function (d, i) { docRank.set(d.id, i); });
    state.tables.sort(function (a, b) {
      var da = docRank.get(a.docId) || 0;
      var db = docRank.get(b.docId) || 0;
      return da !== db ? da - db : (a.pageNum - b.pageNum);
    });
    renderWorkspace();
  }

  function renderDocFilterStrip() {
    while (dom.docStrip.firstChild) dom.docStrip.removeChild(dom.docStrip.firstChild);
    if (state.docs.length <= 1) {
      dom.docStrip.classList.add('hide');
      return;
    }
    dom.docStrip.classList.remove('hide');

    var btnAll = document.createElement('button');
    btnAll.type = 'button';
    btnAll.className = 'pxt-doc-pill' + (state.activeFilterDocId === 'all' ? ' is-active' : '');
    btnAll.textContent = tr('ptw_all_files', isAr() ? 'كل الملفات' : 'All Files');
    btnAll.addEventListener('click', function () {
      state.activeFilterDocId = 'all';
      renderWorkspace();
    });
    dom.docStrip.appendChild(btnAll);

    state.docs.forEach(function (doc) {
      var pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'pxt-doc-pill' + (state.activeFilterDocId === doc.id ? ' is-active' : '');
      var dot = document.createElement('span');
      dot.className = 'pxt-file-dot';
      dot.style.setProperty('--file-dot', doc.color.dot);
      var lbl = document.createElement('span');
      lbl.textContent = doc.name;
      pill.appendChild(dot);
      pill.appendChild(lbl);
      pill.addEventListener('click', function () {
        state.activeFilterDocId = doc.id;
        renderWorkspace();
      });
      dom.docStrip.appendChild(pill);
    });
  }

  function renderColumnVisibilityControls() {
    var visTables = getFilteredTables();
    while (dom.colCheckList.firstChild) dom.colCheckList.removeChild(dom.colCheckList.firstChild);
    while (dom.selFocusedTable.firstChild) dom.selFocusedTable.removeChild(dom.selFocusedTable.firstChild);

    if (!visTables.length) {
      dom.colVisBox.classList.add('hide');
      return;
    }

    var focused = visTables.find(function (t) { return t.id === state.focusedTableId; }) || visTables[0];
    state.focusedTableId = focused.id;

    dom.colVisBox.classList.remove('hide');
    dom.focusedTableTag.textContent = (isAr() ? 'ص ' : 'P.') + focused.pageNum;

    if (visTables.length > 1) {
      dom.tableSelectWrap.classList.remove('hide');
      visTables.forEach(function (t, i) {
        var opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = (isAr() ? 'جدول ' : 'Table ') + (i + 1) + ' — ' + t.docName + ' (' + (isAr() ? 'ص ' : 'P.') + t.pageNum + ')';
        if (t.id === focused.id) opt.selected = true;
        dom.selFocusedTable.appendChild(opt);
      });
    } else {
      dom.tableSelectWrap.classList.add('hide');
    }

    for (var c = 0; c < focused.headers.length; c++) {
      (function (colIdx) {
        var row = document.createElement('label');
        row.className = 'pxt-check-row';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = focused.visibleCols[colIdx] !== false;
        chk.addEventListener('change', function () {
          var countVis = focused.visibleCols.filter(function (v) { return v !== false; }).length;
          if (!chk.checked && countVis <= 1) {
            chk.checked = true;
            showToast(tr('pxp_warn_one_col', isAr() ? 'يجب بقاء عمود واحد ظاهر على الأقل.' : 'At least one column must stay visible.'), 'warning');
            return;
          }
          pushHistorySnapshot();
          focused.visibleCols[colIdx] = chk.checked;
          renderTablesGrid();
        });

        var nm = document.createElement('span');
        nm.className = 'pxt-check-name';
        nm.textContent = excelColLetter(colIdx) + ' · ' + (focused.headers[colIdx] || '');
        nm.title = nm.textContent;

        row.appendChild(chk);
        row.appendChild(nm);
        dom.colCheckList.appendChild(row);
      })(c);
    }
  }

  function formatTsvForTable(table) {
    var colIdxList = [];
    for (var c = 0; c < table.headers.length; c++) {
      if (table.visibleCols[c] !== false) colIdxList.push(c);
    }
    var lines = [];
    lines.push(colIdxList.map(function (ci) { return String(table.headers[ci] || '').replace(/\t|\r?\n/g, ' '); }).join('\t'));
    for (var r = 0; r < table.rows.length; r++) {
      lines.push(colIdxList.map(function (ci) { return String(table.rows[r][ci] || '').replace(/\t|\r?\n/g, ' '); }).join('\t'));
    }
    return lines.join('\n');
  }

  async function copyTableToClipboard(tsvText) {
    if (!tsvText) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(tsvText);
      } else {
        var ta = document.createElement('textarea');
        ta.value = tsvText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(tr('pxt_toast_copied', isAr() ? 'تم نسخ الجدول إلى الحافظة' : 'Table copied to clipboard'), 'success');
    } catch (_e) {
      showToast(tr('pxt_err_copy', isAr() ? 'تعذر نسخ الجدول تلقائياً.' : 'Unable to copy to clipboard.'), 'error');
    }
  }

  function renderTablesGrid() {
    while (dom.tablesScroll.firstChild) dom.tablesScroll.removeChild(dom.tablesScroll.firstChild);

    var hasDocs = state.docs.length > 0;
    dom.dropzone.classList.toggle('hide', hasDocs);
    dom.tablesScroll.classList.toggle('hide', !hasDocs || state.viewMode !== 'tables');
    if (!hasDocs || state.viewMode !== 'tables') return;

    var visTables = getFilteredTables();
    if (!visTables.length) {
      var emptyBox = document.createElement('div');
      emptyBox.className = 'pxt-tables-empty';

      var msg = document.createElement('p');
      msg.style.margin = '0';
      msg.textContent = tr('pxt_no_tables_msg', isAr()
        ? 'لم يتم العثور على جدول واضح في هذه الصفحات. إذا كانت الصفحات ممسوحة ضوئياً كصور، استخدم قراءة النص الذكية لاستخراج الجداول.'
        : 'No structured table was detected on these pages. If the pages are scanned images, run smart text recognition below to extract tables.');
      emptyBox.appendChild(msg);

      if (countScannedActivePages().length > 0) {
        var actRow = document.createElement('div');
        actRow.className = 'pxt-tables-empty-actions';

        var btnOcrEmpty = document.createElement('button');
        btnOcrEmpty.type = 'button';
        btnOcrEmpty.className = 'pxt-btn pxt-btn-primary pxt-btn-sm';
        btnOcrEmpty.textContent = tr('pxt_run_ocr_btn', isAr()
          ? 'قراءة النصوص من الصفحات الممسوحة لاستخراج الجداول'
          : 'Extract Tables from Scanned Pages');
        btnOcrEmpty.addEventListener('click', function () {
          runLocalOcrOnScannedPages();
        });
        actRow.appendChild(btnOcrEmpty);
        emptyBox.appendChild(actRow);
      }

      dom.tablesScroll.appendChild(emptyBox);
      return;
    }

    visTables.forEach(function (tbl, idx) {
      var visCols = [];
      for (var c = 0; c < tbl.headers.length; c++) {
        if (tbl.visibleCols[c] !== false) visCols.push(c);
      }

      var card = document.createElement('article');
      card.className = 'pxt-table-card'
        + (tbl.id === state.focusedTableId ? ' is-focused' : '')
        + (!tbl.included ? ' is-excluded' : '');
      card.addEventListener('click', function () {
        if (state.focusedTableId !== tbl.id) {
          state.focusedTableId = tbl.id;
          renderColumnVisibilityControls();
          var allCards = dom.tablesScroll.querySelectorAll('.pxt-table-card');
          allCards.forEach(function (el) { el.classList.remove('is-focused'); });
          card.classList.add('is-focused');
        }
      });

      var head = document.createElement('div');
      head.className = 'pxt-table-card-head';

      var meta = document.createElement('div');
      meta.className = 'pxt-table-meta';

      var dot = document.createElement('span');
      dot.className = 'pxt-file-dot';
      dot.style.setProperty('--file-dot', tbl.docColor.dot);

      var title = document.createElement('span');
      title.className = 'pxt-table-title';
      title.textContent = (isAr() ? 'جدول ' : 'Table ') + (idx + 1) + ' — ' + tbl.docName;

      var pgBadge = document.createElement('span');
      pgBadge.className = 'pxt-table-badge';
      pgBadge.textContent = (isAr() ? 'ص ' : 'P. ') + tbl.pageNum;

      var dimBadge = document.createElement('span');
      dimBadge.className = 'pxt-table-badge';
      dimBadge.textContent = tbl.rows.length + '×' + visCols.length;

      meta.appendChild(dot);
      meta.appendChild(title);
      meta.appendChild(pgBadge);
      meta.appendChild(dimBadge);

      if (tbl.source === 'ocr') {
        var ocrBadge = document.createElement('span');
        ocrBadge.className = 'pxt-table-badge is-ocr';
        ocrBadge.textContent = 'OCR';
        meta.appendChild(ocrBadge);
      }

      var actions = document.createElement('div');
      actions.className = 'pxt-table-actions';

      var btnCopy = document.createElement('button');
      btnCopy.type = 'button';
      btnCopy.className = 'pxt-btn pxt-btn-sm';
      btnCopy.textContent = tr('pxt_copy_one', isAr() ? 'نسخ' : 'Copy');
      btnCopy.addEventListener('click', function (ev) {
        ev.stopPropagation();
        copyTableToClipboard(formatTsvForTable(tbl));
      });

      var btnToggle = document.createElement('button');
      btnToggle.type = 'button';
      btnToggle.className = 'pxt-btn pxt-btn-sm' + (tbl.included ? '' : ' pxt-btn-secondary');
      btnToggle.textContent = tbl.included
        ? tr('pxt_exclude_tbl', isAr() ? 'استبعاد' : 'Exclude')
        : tr('pxt_include_tbl', isAr() ? 'تضمين' : 'Include');
      btnToggle.addEventListener('click', function (ev) {
        ev.stopPropagation();
        pushHistorySnapshot();
        tbl.included = !tbl.included;
        renderWorkspace();
      });

      actions.appendChild(btnCopy);
      actions.appendChild(btnToggle);
      head.appendChild(meta);
      head.appendChild(actions);

      var wrap = document.createElement('div');
      wrap.className = 'pxt-table-wrap';
      wrap.setAttribute('dir', tbl.dir);

      var tableEl = document.createElement('table');
      tableEl.className = 'pxt-grid-table';

      var thead = document.createElement('thead');
      var hTr = document.createElement('tr');

      var cornerTh = document.createElement('th');
      cornerTh.className = 'pxt-row-ctrl-col';
      cornerTh.textContent = '#';
      hTr.appendChild(cornerTh);

      visCols.forEach(function (colIdx) {
        var th = document.createElement('th');
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'pxt-cell-input is-hdr';
        inp.value = tbl.headers[colIdx] || '';
        inp.setAttribute('dir', 'auto');
        inp.setAttribute('aria-label', (isAr() ? 'عنوان العمود ' : 'Header ') + excelColLetter(colIdx));
        inp.addEventListener('change', function () {
          var nextVal = sanitizeTextCell(inp.value);
          if (nextVal !== tbl.headers[colIdx]) {
            pushHistorySnapshot();
            tbl.headers[colIdx] = nextVal;
            renderColumnVisibilityControls();
          }
        });
        th.appendChild(inp);
        hTr.appendChild(th);
      });
      thead.appendChild(hTr);

      var tbody = document.createElement('tbody');
      tbl.rows.forEach(function (rowArr, rIdx) {
        var trEl = document.createElement('tr');
        var rowCtrl = document.createElement('td');
        rowCtrl.className = 'pxt-row-ctrl-col';

        var delRowBtn = document.createElement('button');
        delRowBtn.type = 'button';
        delRowBtn.className = 'pxt-row-del-btn';
        delRowBtn.textContent = '×';
        delRowBtn.title = tr('pxt_del_row', isAr() ? 'حذف هذا الصف' : 'Remove row');
        delRowBtn.setAttribute('aria-label', tr('pxt_del_row', isAr() ? 'حذف هذا الصف' : 'Remove row'));
        delRowBtn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          if (tbl.rows.length <= 1) {
            showToast(tr('pxt_warn_one_row', isAr() ? 'يجب بقاء صف واحد على الأقل أو يمكنك استبعاد الجدول.' : 'At least one row must remain; use Exclude to skip this table.'), 'warning');
            return;
          }
          pushHistorySnapshot();
          tbl.rows.splice(rIdx, 1);
          renderWorkspace();
        });
        rowCtrl.appendChild(delRowBtn);
        trEl.appendChild(rowCtrl);

        visCols.forEach(function (colIdx) {
          var td = document.createElement('td');
          var inp = document.createElement('input');
          inp.type = 'text';
          inp.className = 'pxt-cell-input';
          inp.value = rowArr[colIdx] || '';
          inp.setAttribute('dir', 'auto');
          inp.addEventListener('change', function () {
            var nextVal = sanitizeTextCell(inp.value);
            if (nextVal !== rowArr[colIdx]) {
              pushHistorySnapshot();
              rowArr[colIdx] = nextVal;
            }
          });
          td.appendChild(inp);
          trEl.appendChild(td);
        });
        tbody.appendChild(trEl);
      });

      tableEl.appendChild(thead);
      tableEl.appendChild(tbody);
      wrap.appendChild(tableEl);
      card.appendChild(head);
      card.appendChild(wrap);
      dom.tablesScroll.appendChild(card);
    });
  }

  /* ----- Lazy Thumbnail Observer & PDF Pages View ----- */
  function setupThumbObserver() {
    if (thumbObserver) {
      thumbObserver.disconnect();
      thumbObserver = null;
    }
    if (!('IntersectionObserver' in window)) return;
    thumbObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var card = entry.target;
        thumbObserver.unobserve(card);
        renderCardThumbnail(card);
      });
    }, { root: dom.gridScroll, rootMargin: '180px 0px' });
  }

  async function renderCardThumbnail(card) {
    var uid = card.getAttribute('data-uid');
    var cv = card.querySelector('canvas');
    if (!uid || !cv || cv.getAttribute('data-rendered') === '1') return;

    var found = null;
    state.docs.some(function (d) {
      var p = d.pages.find(function (pg) { return pg.uid === uid; });
      if (p) { found = { doc: d, page: p }; return true; }
      return false;
    });
    if (!found) return;

    cv.setAttribute('data-rendered', '1');
    try {
      var pdfPage = await found.doc.pdfDoc.getPage(found.page.pageNum);
      var targetW = (THUMB_TARGET_WIDTHS[state.zoom] || 230) * Math.min(2, window.devicePixelRatio || 1);
      var vp1 = pdfPage.getViewport({ scale: 1 });
      var scale = Math.max(0.25, Math.min(2.4, targetW / Math.max(1, vp1.width)));
      var vp = pdfPage.getViewport({ scale: scale });
      cv.width = Math.max(1, Math.round(vp.width));
      cv.height = Math.max(1, Math.round(vp.height));
      var ctx = cv.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;
    } catch (_e) {
      cv.removeAttribute('data-rendered');
    }
  }

  function renderPageGrid() {
    var canvases = dom.pageGrid.querySelectorAll('canvas');
    for (var i = 0; i < canvases.length; i++) zeroCanvas(canvases[i]);
    while (dom.pageGrid.firstChild) dom.pageGrid.removeChild(dom.pageGrid.firstChild);

    var hasDocs = state.docs.length > 0;
    dom.gridScroll.classList.toggle('hide', !hasDocs || state.viewMode !== 'pages');
    if (!hasDocs || state.viewMode !== 'pages') return;

    dom.pageGrid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
    dom.pageGrid.classList.add('is-zoom-' + state.zoom);

    setupThumbObserver();
    var active = getActivePages(true);

    active.forEach(function (entry, visIdx) {
      var doc = entry.doc;
      var pg = entry.page;
      var isSel = state.selectedUids.has(pg.uid);
      var card = document.createElement('article');
      card.className = 'pxt-page-card' + (isSel ? ' is-selected' : '');
      card.setAttribute('data-uid', pg.uid);
      card.setAttribute('role', 'listitem');

      var head = document.createElement('div');
      head.className = 'pxt-page-card-head';

      var chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.className = 'pxt-card-check';
      chk.checked = isSel;
      chk.setAttribute('aria-label', tr('pdf_ms_sel_page', 'Select page') + ' ' + pg.pageNum);
      chk.addEventListener('change', function (ev) {
        ev.stopPropagation();
        if (chk.checked) state.selectedUids.add(pg.uid);
        else state.selectedUids.delete(pg.uid);
        card.classList.toggle('is-selected', chk.checked);
        updateBulkActionsUi();
      });
      head.appendChild(chk);

      var tag = document.createElement('span');
      tag.className = 'pxt-page-doc-tag';
      tag.style.setProperty('--file-fg', doc.color.fg);
      tag.style.setProperty('--file-bg', doc.color.bg);
      tag.textContent = doc.name;
      tag.title = doc.name;

      var acts = document.createElement('div');
      acts.className = 'pxt-page-head-actions';

      var tblCnt = state.tables.filter(function (t) { return t.pageUid === pg.uid; }).length;
      var numLbl = document.createElement('span');
      numLbl.className = 'pxt-page-num-lbl';
      numLbl.textContent = (isAr() ? 'ص ' : 'P. ') + pg.pageNum + (tblCnt ? (' · ' + tblCnt + (isAr() ? ' ج' : ' T')) : '');

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pxt-card-del';
      delBtn.title = tr('pwt_del_page', isAr() ? 'حذف هذه الصفحة' : 'Delete page');
      delBtn.setAttribute('aria-label', tr('pwt_del_page', isAr() ? 'حذف هذه الصفحة' : 'Delete page'));
      delBtn.appendChild(createSvgIcon(TRASH_ICON_PATHS, 13, 13));
      delBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        deleteSinglePage(pg.uid);
      });

      acts.appendChild(numLbl);
      acts.appendChild(delBtn);
      head.appendChild(tag);
      head.appendChild(acts);

      var frame = document.createElement('div');
      frame.className = 'pxt-thumb-frame';
      var arVal = (pg.width / Math.max(1, pg.height)).toFixed(4);
      frame.style.setProperty('--sheet-ar', arVal);
      frame.addEventListener('click', function () { openPreviewModal(visIdx); });

      var cv = document.createElement('canvas');
      cv.className = 'pxt-thumb-canvas';

      var zoomBtn = document.createElement('button');
      zoomBtn.type = 'button';
      zoomBtn.className = 'pxt-zoom-btn';
      zoomBtn.setAttribute('aria-label', tr('pdf_full_page_preview', 'Full Page Preview'));
      zoomBtn.appendChild(createSvgIcon(ZOOM_ICON_PATHS, 15, 15));
      zoomBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        openPreviewModal(visIdx);
      });

      frame.appendChild(cv);
      frame.appendChild(zoomBtn);
      card.appendChild(head);
      card.appendChild(frame);
      dom.pageGrid.appendChild(card);

      if (thumbObserver) thumbObserver.observe(card);
      else renderCardThumbnail(card);
    });
  }

  function updateWorkspaceMeta() {
    var totalBytes = state.docs.reduce(function (s, d) { return s + (d.sizeBytes || 0); }, 0);
    var activePages = getActivePages(false).length;
    var activeTables = state.tables.filter(function (t) { return t.included; }).length;
    var fLbl = isAr() ? 'ملفات' : (state.docs.length === 1 ? 'file' : 'files');
    var tLbl = isAr() ? 'جداول' : (activeTables === 1 ? 'table' : 'tables');
    var pLbl = isAr() ? 'صفحات' : (activePages === 1 ? 'page' : 'pages');
    dom.metaStats.textContent = state.docs.length + ' ' + fLbl + ' · ' + activeTables + ' ' + tLbl + ' · ' + activePages + ' ' + pLbl + ' · ' + formatBytes(totalBytes);

    var dis = state.docs.length === 0 || activeTables === 0 || state.busy || state.loadingStage || state.ocrRunning;
    dom.btnClearAll.disabled = state.docs.length === 0 || state.busy || state.loadingStage || state.ocrRunning;
    dom.btnExportXlsx.disabled = dis;
    dom.btnExportCsv.disabled = dis;
    dom.btnCopyTable.disabled = dis;
    dom.btnMobExport.disabled = dis;
    dom.btnTopMobExport.disabled = dis;
    updateHistoryButtons();
  }

  function renderWorkspace() {
    renderFileQueue();
    renderDocFilterStrip();
    renderNoticeBanner();
    renderColumnVisibilityControls();
    renderTablesGrid();
    renderPageGrid();
    updateWorkspaceMeta();
  }

  function syncControlsToState() {
    dom.viewSwitch.querySelectorAll('[data-pxt-view]').forEach(function (btn) {
      var active = btn.getAttribute('data-pxt-view') === state.viewMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    dom.zoomSwitch.classList.toggle('hide', state.viewMode !== 'pages');
    dom.zoomSwitch.querySelectorAll('[data-zoom]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-zoom') === state.zoom);
    });
    dom.dirSwitch.querySelectorAll('[data-pxt-dir]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pxt-dir') === state.dir);
    });
    dom.pkgSwitch.querySelectorAll('[data-pxt-pkg]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-pxt-pkg') === state.pkgMode);
    });
    dom.inpOutName.value = state.outName;
    updateWorkspaceMeta();
  }

  function setViewMode(mode) {
    state.viewMode = mode === 'pages' ? 'pages' : 'tables';
    syncControlsToState();
    renderTablesGrid();
    renderPageGrid();
  }

  /* ----- Full-Screen 94vh Modal + 500% Zoom ----- */
  function updateModalZoomView(baseWidth, baseHeight) {
    var ar = Math.max(0.2, baseWidth / Math.max(1, baseHeight));
    if (state.modalZoomMode === 'fit') {
      dom.modalStage.style.width = '';
      dom.modalStage.style.height = '';
      dom.modalCanvas.style.maxWidth = '100%';
      dom.modalCanvas.style.maxHeight = 'calc(94vh - 118px)';
      dom.modalCanvas.style.width = 'auto';
      dom.modalCanvas.style.height = 'auto';
      dom.btnModalZoomFit.textContent = tr('pdf_modal_fit', isAr() ? 'ملاءمة' : 'Fit');
    } else {
      var bodyH = Math.max(260, dom.modalBody.clientHeight - 24);
      var fitW = bodyH * ar;
      var targetW = Math.round(fitW * state.modalZoomScale);
      var targetH = Math.round(targetW / ar);
      dom.modalStage.style.width = targetW + 'px';
      dom.modalStage.style.height = targetH + 'px';
      dom.modalCanvas.style.maxWidth = 'none';
      dom.modalCanvas.style.maxHeight = 'none';
      dom.modalCanvas.style.width = targetW + 'px';
      dom.modalCanvas.style.height = targetH + 'px';
      dom.btnModalZoomFit.textContent = Math.round(state.modalZoomScale * 100) + '%';
    }
  }

  async function renderModalPage() {
    var active = getActivePages(true);
    if (!active.length) return closePreviewModal();
    if (state.modalIdx < 0) state.modalIdx = 0;
    if (state.modalIdx >= active.length) state.modalIdx = active.length - 1;

    var entry = active[state.modalIdx];
    try {
      var pdfPage = await entry.doc.pdfDoc.getPage(entry.page.pageNum);
      var baseVp = pdfPage.getViewport({ scale: 1 });
      var zoomMult = state.modalZoomMode === 'fit' ? 1.8 : Math.min(3.5, Math.max(1.5, state.modalZoomScale * 1.4));
      var maxW = MAX_CANVAS_DIM / Math.max(1, baseVp.width);
      var maxH = MAX_CANVAS_DIM / Math.max(1, baseVp.height);
      var scale = Math.min(zoomMult, maxW, maxH);
      var vp = pdfPage.getViewport({ scale: scale });
      dom.modalCanvas.width = Math.max(1, Math.round(vp.width));
      dom.modalCanvas.height = Math.max(1, Math.round(vp.height));
      var ctx = dom.modalCanvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dom.modalCanvas.width, dom.modalCanvas.height);
      await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;
      updateModalZoomView(baseVp.width, baseVp.height);
    } catch (_e) {}

    dom.modalTitle.textContent = entry.doc.name + ' — ' + (isAr() ? 'صفحة ' : 'Page ') + entry.page.pageNum;
    dom.modalCounter.textContent = (state.modalIdx + 1) + ' / ' + active.length;
    dom.btnModalPrev.disabled = state.modalIdx <= 0;
    dom.btnModalNext.disabled = state.modalIdx >= active.length - 1;
  }

  function openPreviewModal(visIdx) {
    state.modalIdx = visIdx || 0;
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

  /* ----- File Ingestion & Localized 2-Page Showcase Sample PDF ----- */
  async function handleIncomingFiles(fileList) {
    if (!fileList || !fileList.length || state.busy || state.loadingStage || state.ocrRunning) return;
    var existingBytes = state.docs.reduce(function (s, d) { return s + (d.sizeBytes || 0); }, 0);
    var files = Array.from(fileList);

    state.loadingStage = true;
    state.cancelRequested = false;
    state.noticeKind = null;
    state.encryptedFileName = '';
    dom.stageProgress.classList.remove('hide');
    updateWorkspaceMeta();

    var addedCount = 0;

    try {
      for (var i = 0; i < files.length; i++) {
        if (state.cancelRequested) break;
        var f = files[i];
        if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') {
          showToast(tr('ptw_err_not_pdf', isAr() ? 'يرجى اختيار ملف PDF صالح.' : 'Please select valid PDF files.'), 'error');
          continue;
        }
        if (existingBytes + f.size > MAX_TOTAL_BYTES) {
          showToast(tr('pdf_ms_err_size', isAr() ? 'تجاوز الحجم الإجمالي الحد المسموح (100 ميجابايت).' : 'Total file size exceeds 100 MB workspace limit.'), 'error');
          break;
        }

        dom.stageProgFile.textContent = f.name;
        dom.stageProgFill.style.width = '8%';
        dom.stageProgSub.textContent = tr('pxt_prog_reading', isAr() ? 'جاري قراءة صفحات PDF...' : 'Reading PDF pages...');
        await yieldToUi();

        var buf = await f.arrayBuffer();
        var uint8 = new Uint8Array(buf);
        if (!hasPdfMagicHeader(uint8)) {
          showToast(tr('ptw_err_not_pdf', isAr() ? 'الملف ليس بصيغة PDF صالحة.' : 'Invalid PDF file header.'), 'error');
          continue;
        }

        var pdfDoc = null;
        try {
          pdfDoc = await pdfjsLib.getDocument(getPdfJsDocumentOptions(uint8)).promise;
        } catch (pdfErr) {
          var isEnc = Boolean((window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(pdfErr)) || (pdfErr && (pdfErr.name === 'PasswordException' || pdfErr.code === 1 || /password|encrypt|encrypted/i.test(String(pdfErr.name || '') + ' ' + String(pdfErr.message || '')))));
          if (isEnc) {
            state.noticeKind = 'encrypted';
            state.encryptedFileName = f.name || '';
            var encMsg = (f.name ? f.name + ' — ' : '') + tr('pdf_ms_err_encrypted', isAr()
              ? 'تعذّر فتح الملف لأن ملف PDF محمي بكلمة مرور أو مشفّر. يُرجى إزالة كلمة المرور أولاً ثم إعادة رفعه.'
              : 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.');
            showToast(encMsg, 'error');
            renderNoticeBanner();
          } else {
            showToast(tr('ptw_err_corrupt_pdf', isAr() ? 'تعذر فتح ملف PDF أو أنه تالف.' : 'Could not open this PDF file.'), 'error');
          }
          continue;
        }

        var docId = 'doc-' + (docSeq++);
        var palette = FILE_PALETTE[state.docs.length % FILE_PALETTE.length];
        var pages = [];

        for (var p = 1; p <= pdfDoc.numPages; p++) {
          if (state.cancelRequested) break;
          dom.stageProgFill.style.width = Math.round((p / pdfDoc.numPages) * 100) + '%';
          dom.stageProgSub.textContent = (isAr() ? 'صفحة ' : 'Page ') + p + ' / ' + pdfDoc.numPages;

          var pdfPage = await pdfDoc.getPage(p);
          var extracted = await extractPageTextCoords(pdfPage);
          var totalChars = extracted.items.reduce(function (acc, it) { return acc + it.str.length; }, 0);
          var isScanned = extracted.items.length < 3 || totalChars < 15;

          pages.push({
            uid: docId + '-p' + p,
            pageNum: p,
            width: extracted.width,
            height: extracted.height,
            deleted: false,
            textItems: extracted.items,
            scanned: isScanned,
            ocrDone: false,
            ocrItems: null
          });

          if (p % 4 === 0) await yieldToUi();
        }

        if (state.cancelRequested) {
          try { await pdfDoc.destroy(); } catch (_dErr) {}
          break;
        }

        var newDoc = {
          id: docId,
          loadSeq: loadOrderSeq++,
          name: f.name,
          sizeBytes: f.size,
          color: palette,
          pdfDoc: pdfDoc,
          pageCount: pdfDoc.numPages,
          pages: pages
        };

        if (addedCount === 0 && state.docs.length > 0) pushHistorySnapshot();
        state.docs.push(newDoc);
        docArchive.set(docId, newDoc);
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
        state.outName = sanitizeFilename(state.docs[0].name, 'extracted-tables') + '-tables';
        dom.inpOutName.value = state.outName;
      }
      rebuildAllTablesFromCoords(false);
      syncControlsToState();
      renderWorkspace();
    } else {
      renderNoticeBanner();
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
    state.tables = state.tables.filter(function (t) { return t.docId !== docId; });
    if (!state.tables.some(function (t) { return t.id === state.focusedTableId; })) {
      state.focusedTableId = state.tables.length ? state.tables[0].id : null;
    }
    renderWorkspace();
  }

  function clearAllWorkspace(preserveUndo) {
    if (!preserveUndo && state.docs.length) {
      pushHistorySnapshot();
    }
    if (!preserveUndo) {
      state.docs.forEach(function (d) {
        try { if (d.pdfDoc) d.pdfDoc.destroy(); } catch (_e) {}
      });
      docArchive.clear();
      undoStack = [];
      redoStack = [];
    }
    state.docs = [];
    state.tables = [];
    state.selectedUids.clear();
    state.activeFilterDocId = 'all';
    state.focusedTableId = null;
    state.noticeKind = null;
    state.encryptedFileName = '';
    closePreviewModal();
    renderWorkspace();
  }

  async function renderSampleTableCanvasPng(ar, title, subtitle, headers, rows) {
    var cv = document.createElement('canvas');
    cv.width = 1684;
    cv.height = 1190;
    var ctx = cv.getContext('2d');
    if (!ctx) {
      zeroCanvas(cv);
      return null;
    }
    try {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 1684, 1190);

      var leftX = 96;
      var tableW = 1492;
      var colW = tableW / headers.length;
      var dir = ar ? 'rtl' : 'ltr';
      ctx.direction = dir;
      ctx.textAlign = ar ? 'right' : 'left';
      ctx.textBaseline = 'middle';

      ctx.fillStyle = '#141e38';
      ctx.font = 'bold 36px "Cairo", "Tahoma", sans-serif';
      ctx.fillText(title, ar ? (leftX + tableW) : leftX, 110);

      ctx.fillStyle = '#596b8a';
      ctx.font = '21px "Cairo", "Tahoma", sans-serif';
      ctx.fillText(subtitle, ar ? (leftX + tableW) : leftX, 154);

      var topY = 214;
      var hdrH = 68;
      var rowH = 76;

      // Header row
      ctx.fillStyle = '#195efe';
      ctx.fillRect(leftX, topY, tableW, hdrH);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 21px "Cairo", "Tahoma", sans-serif';
      for (var c = 0; c < headers.length; c++) {
        var visIdx = ar ? (headers.length - 1 - c) : c;
        var cx = leftX + visIdx * colW;
        var tx = ar ? (cx + colW - 20) : (cx + 20);
        ctx.fillText(headers[c], tx, topY + hdrH / 2, colW - 38);
      }

      // Data rows & gridlines
      for (var r = 0; r < rows.length; r++) {
        var ry = topY + hdrH + r * rowH;
        ctx.fillStyle = (r % 2 === 1) ? '#f5f8ff' : '#ffffff';
        ctx.fillRect(leftX, ry, tableW, rowH);

        ctx.strokeStyle = '#ccd6e8';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(leftX, ry, tableW, rowH);

        ctx.fillStyle = '#141e38';
        ctx.font = '19px "Cairo", "Tahoma", sans-serif';
        for (var c2 = 0; c2 < headers.length; c2++) {
          var visIdx2 = ar ? (headers.length - 1 - c2) : c2;
          var cx2 = leftX + visIdx2 * colW;
          if (visIdx2 > 0) {
            ctx.beginPath();
            ctx.moveTo(cx2, ry);
            ctx.lineTo(cx2, ry + rowH);
            ctx.stroke();
          }
          var tx2 = ar ? (cx2 + colW - 20) : (cx2 + 20);
          ctx.fillText(rows[r][c2], tx2, ry + rowH / 2, colW - 38);
        }
      }

      var blob = await new Promise(function (resolve) { cv.toBlob(resolve, 'image/png'); });
      zeroCanvas(cv);
      if (!blob) return null;
      return new Uint8Array(await blob.arrayBuffer());
    } catch (_cvErr) {
      zeroCanvas(cv);
      return null;
    }
  }

  async function loadSamplePdfFile() {
    if (state.busy || state.loadingStage || state.ocrRunning) return;
    try {
      var ar = isAr();
      var pdfDoc = await PDFDocument.create();

      var fontReg = null;
      var fontBold = null;
      var hasRegGlyph = function () { return true; };
      var hasBoldGlyph = function () { return true; };

      try {
        if (ar) {
          var fontBuffers = await loadLocalPdfFontBytes();
          var parsedReg = parseTtfFont(fontBuffers.regular);
          var parsedBold = parseTtfFont(fontBuffers.bold);
          pdfDoc.registerFontkit(createTtfFontkitAdapter(new Map()));
          fontReg = await pdfDoc.embedFont(fontBuffers.regular, { subset: false });
          fontBold = await pdfDoc.embedFont(fontBuffers.bold, { subset: false });
          hasRegGlyph = function (cp) { return parsedReg.hasCodePoint(cp); };
          hasBoldGlyph = function (cp) { return parsedBold.hasCodePoint(cp); };
        } else {
          fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
          fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        }
      } catch (_fontErr) {
        fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
        fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      }

      function prepText(text, bold) {
        if (!ar) return String(text || '');
        try {
          return preparePdfVisualText(String(text || ''), 'rtl', bold ? hasBoldGlyph : hasRegGlyph);
        } catch (_ptErr) {
          return String(text || '');
        }
      }

      async function drawTablePage(title, subtitle, headers, rows) {
        var page = pdfDoc.addPage([842, 595]);
        var darkInk = rgb(0.08, 0.12, 0.22);
        var leftX = 48;
        var tableW = 746;
        var colW = tableW / headers.length;
        var topY = 488;
        var hdrH = 34;
        var rowH = 38;

        // Draw selectable coordinate text layer first so PDF.js extracts cells cleanly
        try {
          var titleDraw = prepText(title, true);
          var titleW = fontBold.widthOfTextAtSize(titleDraw, 18);
          page.drawText(titleDraw, {
            x: ar ? Math.max(leftX, leftX + tableW - titleW) : leftX,
            y: 540,
            size: 18,
            font: fontBold,
            color: darkInk
          });

          var subDraw = prepText(subtitle, false);
          var subW = fontReg.widthOfTextAtSize(subDraw, 10.5);
          page.drawText(subDraw, {
            x: ar ? Math.max(leftX, leftX + tableW - subW) : leftX,
            y: 518,
            size: 10.5,
            font: fontReg,
            color: darkInk
          });

          for (var c = 0; c < headers.length; c++) {
            var visIdx = ar ? (headers.length - 1 - c) : c;
            var cellX = leftX + visIdx * colW;
            var hDraw = prepText(headers[c], true);
            var hw = fontBold.widthOfTextAtSize(hDraw, 10);
            var textX = ar ? Math.max(cellX + 4, cellX + colW - 10 - hw) : (cellX + 10);
            page.drawText(hDraw, { x: textX, y: topY - 21, size: 10, font: fontBold, color: darkInk });
          }

          for (var r = 0; r < rows.length; r++) {
            var rowY = topY - hdrH - (r + 1) * rowH;
            for (var c2 = 0; c2 < headers.length; c2++) {
              var visIdx2 = ar ? (headers.length - 1 - c2) : c2;
              var cx = leftX + visIdx2 * colW;
              var valDraw = prepText(rows[r][c2], false);
              var vw = fontReg.widthOfTextAtSize(valDraw, 9.2);
              var tx = ar ? Math.max(cx + 4, cx + colW - 10 - vw) : (cx + 10);
              page.drawText(valDraw, { x: tx, y: rowY + 14, size: 9.2, font: fontReg, color: darkInk });
            }
          }
        } catch (_txtErr) {}

        // Overlay crisp high-DPI HTML5 canvas rendering (Cairo/Tahoma + exact gridlines)
        var pngBytes = await renderSampleTableCanvasPng(ar, title, subtitle, headers, rows);
        if (pngBytes) {
          var embPng = await pdfDoc.embedPng(pngBytes);
          page.drawImage(embPng, { x: 0, y: 0, width: 842, height: 595 });
        }
      }

      if (ar) {
        await drawTablePage(
          'أداة استخراج الجداول من PDF إلى Excel / CSV',
          'ملف تجريبي تفاعلي — عدّل الخلايا مباشرة ثم صدّر إلى Excel أو CSV',
          ['الميزة الذكية', 'آلية التحليل', 'الصيغ المدعومة', 'الخصوصية والأمان'],
          [
            ['تجميع الصفوف والأعمدة', 'تحليل إحداثيات X و Y تلقائياً', 'Excel .xlsx و UTF-8 CSV', 'محلي 100% بالمتصفح'],
            ['حساسية الكشف الثلاثية', 'ضيق / قياسي / واسع للجداول', 'فواتير وتقارير مالية', 'دون رفع الملفات'],
            ['تحرير الشبكة الفوري', 'تعديل العناوين والخلايا وحذف الصفوف', 'نسخ سريع للحافظة TSV', 'تراجع وإعادة Ctrl+Z'],
            ['تعرّف ضوئي OCR مدمج', 'تشغيل محرك عربي/إنجليزي للصفحات المصوّرة', 'سجلات ومستندات ممسوحة', 'معالجة على جهازك فقط']
          ]
        );
        await drawTablePage(
          'أمثلة الاستخدام العملي وتنظيم أوراق Excel',
          'الصفحة الثانية — اختر دمج الجداول المتوافقة أو فصلها بأوراق مستقلة',
          ['نوع المستند', 'الكشف التلقائي', 'وضع التصدير', 'النتيجة في Excel'],
          [
            ['كشوف الحساب والفواتير', 'فصل تلقائي دقيق للأعمدة', 'ورقة مستقلة لكل جدول', 'أعمدة منفصلة دون تداخل'],
            ['تقارير المخزون الطويلة', 'دمج الجداول المتوافقة', 'ملف Excel واحد متكامل', 'تجميع تلقائي دون تكرار الرأس'],
            ['ملفات CSV باللغة العربية', 'اتجاه تلقائي RTL/LTR', 'CSV متوافق مع العربية', 'فتح سليم مباشرة في Excel']
          ]
        );
      } else {
        await drawTablePage(
          'Extract Tables from PDF to Excel / CSV',
          'Interactive Sample PDF — Edit cells inline, toggle columns, or export Excel',
          ['Core Capability', 'Smart Detection', 'Export Options', 'Privacy Guarantee'],
          [
            ['Smart Column Alignment', 'Detects tight and wide tables automatically', 'Multi-sheet Excel (.xlsx)', '100% On Your Device'],
            ['Automatic Borderless Pass', 'Captures clean rows without visible gridlines', 'Arabic-Ready CSV & ZIP', 'Zero Server Uploads'],
            ['Interactive Table Editor', 'Edit cells, drop rows, hide columns', 'Direct Clipboard Copy', 'Full Undo / Redo'],
            ['Scanned Page Reading', 'Arabic + English text recognition', 'Scanned receipts & logs', 'Stays Private Locally']
          ]
        );
        await drawTablePage(
          'Real-World Table Workflows & Packaging',
          'Page 2 — Stack matching multi-page tables or export separate worksheets',
          ['Document Type', 'Table Handling', 'Workbook Packaging', 'Spreadsheet Result'],
          [
            ['Invoices & Bank Logs', 'Automatic spacing detection', 'Separate Sheet per Table', 'Clean columns ready for formulas'],
            ['Multi-Page Inventories', 'Clean multi-page stacking', 'Merge Compatible Tables', 'Single unified sheet without duplicate headers'],
            ['Arabic & Bilingual CSV', 'Auto RTL / LTR', 'UTF-8 CSV Export', 'Opens crisply in Excel without garbled text']
          ]
        );
      }

      var pdfBytes = await pdfDoc.save();
      var sampleName = ar ? 'نموذج-استخراج-الجداول.pdf' : 'pdf-table-extractor-sample.pdf';
      var sampleFile = new File([pdfBytes], sampleName, { type: 'application/pdf' });
      await handleIncomingFiles([sampleFile]);
      syncControlsToState();
      updateWorkspaceMeta();
      showToast(tr('pxt_toast_sample', isAr() ? 'تم تحميل ملف PDF التجريبي بنجاح' : 'Sample PDF loaded cleanly'), 'success');
    } catch (_err) {
      showToast(tr('pxt_err_sample', isAr() ? 'تعذر إنشاء ملف PDF التجريبي.' : 'Failed to create sample PDF.'), 'error');
    }
  }

  /* ----- Export Helpers (Excel .xlsx, UTF-8 BOM CSV, Combined Clipboard) ----- */
  function buildOutputSheetsData() {
    var activeTables = getFilteredTables().filter(function (t) { return t.included; });
    if (!activeTables.length) activeTables = state.tables.filter(function (t) { return t.included; });
    if (!activeTables.length) return [];

    var prepared = activeTables.map(function (t) {
      var visCols = [];
      for (var c = 0; c < t.headers.length; c++) {
        if (t.visibleCols[c] !== false) visCols.push(c);
      }
      var hdrRow = visCols.map(function (ci) { return t.headers[ci] || ''; });
      var body = t.rows.map(function (row) {
        return visCols.map(function (ci) { return row[ci] || ''; });
      });
      return {
        table: t,
        dir: t.dir,
        headers: hdrRow,
        rows: body,
        colCount: visCols.length
      };
    });

    if (state.pkgMode === 'separate') {
      return prepared.map(function (item, idx) {
        return {
          title: sanitizeFilename(item.table.docName, 'Table') + '_P' + item.table.pageNum + '_' + (idx + 1),
          dir: item.dir,
          aoa: [item.headers].concat(item.rows)
        };
      });
    }

    // Merge compatible tables (group sequentially or by column count & header signature)
    var groups = [];
    prepared.forEach(function (item) {
      var sig = item.colCount + '|' + item.headers.join('\u0001').toLowerCase();
      var existing = groups.find(function (g) { return g.sig === sig; });
      if (!existing) {
        // Also merge if same column count and compatible structure
        existing = groups.find(function (g) { return g.colCount === item.colCount; });
      }
      if (existing) {
        // Avoid repeating identical header row
        var sameHdr = item.headers.every(function (h, idx) {
          return h.toLowerCase() === (existing.headers[idx] || '').toLowerCase();
        });
        if (!sameHdr) existing.rows.push(item.headers);
        item.rows.forEach(function (r) { existing.rows.push(r); });
      } else {
        groups.push({
          sig: sig,
          colCount: item.colCount,
          dir: item.dir,
          headers: item.headers,
          rows: item.rows.slice(),
          title: (isAr() ? 'جداول مدمجة' : 'Merged Tables') + (groups.length ? ' ' + (groups.length + 1) : '')
        });
      }
    });

    return groups.map(function (g) {
      return {
        title: g.title,
        dir: g.dir,
        aoa: [g.headers].concat(g.rows)
      };
    });
  }

  function escapeCsvCell(val) {
    var s = String(val === null || val === undefined ? '' : val);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function aoaToCsvWithBom(aoa) {
    var lines = aoa.map(function (row) {
      return row.map(escapeCsvCell).join(',');
    });
    return '\uFEFF' + lines.join('\r\n');
  }

  async function exportExcel() {
    if (state.busy || state.loadingStage || state.ocrRunning) return;
    var sheets = buildOutputSheetsData();
    if (!sheets.length) return;

    state.busy = true;
    state.cancelRequested = false;
    dom.progressBox.classList.remove('hide');
    dom.progressText.textContent = tr('pxt_prog_xlsx', isAr() ? 'جاري بناء ملف Excel...' : 'Generating Excel workbook...');
    dom.progressFill.style.width = '30%';
    updateWorkspaceMeta();

    try {
      await yieldToUi();
      var wb = XLSX.utils.book_new();
      var usedNames = new Set();

      for (var i = 0; i < sheets.length; i++) {
        if (state.cancelRequested) break;
        var sh = sheets[i];
        var ws = XLSX.utils.aoa_to_sheet(sh.aoa);
        if (sh.dir === 'rtl') {
          ws['!views'] = [{ RTL: true }];
        }
        var shName = sanitizeExcelSheetName(sh.title, usedNames, 'Table_' + (i + 1));
        XLSX.utils.book_append_sheet(wb, ws, shName);
        dom.progressFill.style.width = Math.round(((i + 1) / sheets.length) * 90) + '%';
      }

      if (state.cancelRequested) {
        showToast(tr('pdf_ms_cancelled', isAr() ? 'تم الإلغاء' : 'Export cancelled'), 'warning');
        return;
      }

      var outArr = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      var blob = new Blob([outArr], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      var filename = sanitizeFilename(dom.inpOutName.value, 'extracted-tables') + '.xlsx';
      dom.progressFill.style.width = '100%';
      triggerBlobDownload(blob, filename);
      showToast(tr('pxt_toast_xlsx_ok', isAr() ? 'تم تنزيل ملف Excel بنجاح' : 'Excel (.xlsx) downloaded successfully'), 'success');
    } catch (_err) {
      showToast(tr('pxt_err_export', isAr() ? 'حدث خطأ أثناء إنشاء الملف.' : 'Failed to build spreadsheet file.'), 'error');
    } finally {
      state.busy = false;
      state.cancelRequested = false;
      dom.progressBox.classList.add('hide');
      updateWorkspaceMeta();
    }
  }

  async function exportCsv() {
    if (state.busy || state.loadingStage || state.ocrRunning) return;
    var sheets = buildOutputSheetsData();
    if (!sheets.length) return;

    state.busy = true;
    state.cancelRequested = false;
    dom.progressBox.classList.remove('hide');
    dom.progressText.textContent = tr('pxt_prog_csv', isAr() ? 'جاري تجهيز ملف CSV...' : 'Preparing UTF-8 CSV...');
    dom.progressFill.style.width = '40%';
    updateWorkspaceMeta();

    try {
      await yieldToUi();
      var baseName = sanitizeFilename(dom.inpOutName.value, 'extracted-tables');
      if (sheets.length === 1) {
        var csvText = aoaToCsvWithBom(sheets[0].aoa);
        var blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
        dom.progressFill.style.width = '100%';
        triggerBlobDownload(blob, baseName + '.csv');
      } else {
        var zip = new JSZip();
        var usedCsvNames = new Set();
        sheets.forEach(function (sh, idx) {
          var nm = sanitizeFilename(sh.title, 'table-' + (idx + 1));
          var uniq = nm;
          var n = 2;
          while (usedCsvNames.has(uniq.toLowerCase())) {
            uniq = nm + '-' + n;
            n++;
          }
          usedCsvNames.add(uniq.toLowerCase());
          zip.file(uniq + '.csv', aoaToCsvWithBom(sh.aoa));
        });
        var zipBlob = await zip.generateAsync({ type: 'blob' });
        dom.progressFill.style.width = '100%';
        triggerBlobDownload(zipBlob, baseName + '-csv.zip');
      }
      showToast(tr('pxt_toast_csv_ok', isAr() ? 'تم تنزيل ملف CSV بنجاح' : 'CSV exported with UTF-8 Arabic/English support'), 'success');
    } catch (_err) {
      showToast(tr('pxt_err_export', isAr() ? 'حدث خطأ أثناء إنشاء الملف.' : 'Failed to export CSV.'), 'error');
    } finally {
      state.busy = false;
      state.cancelRequested = false;
      dom.progressBox.classList.add('hide');
      updateWorkspaceMeta();
    }
  }

  function copyFocusedOrCombinedTable() {
    var sheets = buildOutputSheetsData();
    if (!sheets.length) return;
    var focused = state.tables.find(function (t) { return t.id === state.focusedTableId && t.included; });
    if (focused && state.pkgMode === 'separate') {
      copyTableToClipboard(formatTsvForTable(focused));
      return;
    }
    var combinedTsv = sheets[0].aoa.map(function (row) {
      return row.map(function (cell) { return String(cell || '').replace(/\t|\r?\n/g, ' '); }).join('\t');
    }).join('\n');
    copyTableToClipboard(combinedTsv);
  }

  /* ----- Event Wiring, Dropzone, Keyboard Shortcuts, Guide Animation & FAQs ----- */
  function openFilePicker() {
    if (state.busy || state.loadingStage || state.ocrRunning) return;
    dom.fileInput.value = '';
    dom.fileInput.click();
  }

  function wireEvents() {
    dom.btnAddFiles.addEventListener('click', openFilePicker);
    dom.btnInlineAdd.addEventListener('click', openFilePicker);
    dom.dropCard.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest('button')) return;
      openFilePicker();
    });
    dom.dropCard.addEventListener('keydown', function (ev) {
      if (ev.code === 'Enter' || ev.code === 'Space') {
        ev.preventDefault();
        openFilePicker();
      }
    });
    dom.fileInput.addEventListener('change', function () {
      if (dom.fileInput.files && dom.fileInput.files.length) {
        handleIncomingFiles(dom.fileInput.files);
      }
    });

    // Drag & Drop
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

    dom.btnSampleTop.addEventListener('click', loadSamplePdfFile);
    dom.btnSampleDrop.addEventListener('click', function (ev) {
      ev.stopPropagation();
      loadSamplePdfFile();
    });

    dom.btnUndo.addEventListener('click', undoHistory);
    dom.btnMobUndo.addEventListener('click', undoHistory);
    dom.btnRedo.addEventListener('click', redoHistory);
    dom.btnRestore.addEventListener('click', restoreAllDeletedPages);
    dom.btnClearAll.addEventListener('click', function () { clearAllWorkspace(false); });
    dom.btnStageCancel.addEventListener('click', function () { state.cancelRequested = true; });
    dom.btnCancel.addEventListener('click', function () { state.cancelRequested = true; });
    dom.btnCancelOcr.addEventListener('click', function () { state.ocrCancelRequested = true; });
    dom.btnCloseNotice.addEventListener('click', function () {
      state.noticeKind = null;
      state.encryptedFileName = '';
      dom.noticeBanner.classList.add('hide');
    });

    // View & Zoom Switches
    dom.viewSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxt-view]');
      if (!btn) return;
      setViewMode(btn.getAttribute('data-pxt-view'));
    });
    dom.zoomSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-zoom]');
      if (!btn) return;
      state.zoom = btn.getAttribute('data-zoom');
      safeStorageSet(ZOOM_STORAGE_KEY, state.zoom);
      syncControlsToState();
      renderPageGrid();
    });

    // Direction, Packaging, Focused Table
    dom.dirSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxt-dir]');
      if (!btn) return;
      var nextDir = btn.getAttribute('data-pxt-dir');
      if (state.dir === nextDir) return;
      pushHistorySnapshot();
      state.dir = nextDir;
      syncControlsToState();
      refreshAllTableDirectionsOnly();
    });
    dom.pkgSwitch.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-pxt-pkg]');
      if (!btn) return;
      var nextPkg = btn.getAttribute('data-pxt-pkg');
      if (state.pkgMode === nextPkg) return;
      pushHistorySnapshot();
      state.pkgMode = nextPkg;
      syncControlsToState();
    });
    dom.selFocusedTable.addEventListener('change', function () {
      state.focusedTableId = dom.selFocusedTable.value;
      renderColumnVisibilityControls();
      renderTablesGrid();
    });
    dom.inpOutName.addEventListener('change', function () {
      state.outName = sanitizeFilename(dom.inpOutName.value, 'extracted-tables');
      dom.inpOutName.value = state.outName;
    });

    // Bulk Page Actions
    if (dom.btnSelAll) dom.btnSelAll.addEventListener('click', selectAllPages);
    dom.btnSelOdd.addEventListener('click', function () { selectOddOrEvenPages(true); });
    dom.btnSelEven.addEventListener('click', function () { selectOddOrEvenPages(false); });
    dom.btnDeselAll.addEventListener('click', deselectAllPages);
    dom.btnDelSel.addEventListener('click', deleteSelectedPages);
    dom.btnDelOdd.addEventListener('click', function () { deleteOddOrEvenPages(true); });
    dom.btnDelEven.addEventListener('click', function () { deleteOddOrEvenPages(false); });
    dom.btnReverseOrder.addEventListener('click', reversePagesOrder);
    dom.btnRestoreOrder.addEventListener('click', restoreOriginalPagesOrder);

    // Export Buttons
    dom.btnExportXlsx.addEventListener('click', exportExcel);
    dom.btnMobExport.addEventListener('click', exportExcel);
    dom.btnTopMobExport.addEventListener('click', exportExcel);
    dom.btnExportCsv.addEventListener('click', exportCsv);
    dom.btnCopyTable.addEventListener('click', copyFocusedOrCombinedTable);

    // Mobile Settings Sheet Toggle
    dom.btnDockToggle.addEventListener('click', function () {
      var open = !dom.dock.classList.contains('is-sheet-open');
      dom.dock.classList.toggle('is-sheet-open', open);
      dom.btnDockToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    dom.btnMobSettings.addEventListener('click', function () {
      var open = !dom.dock.classList.contains('is-sheet-open');
      dom.dock.classList.toggle('is-sheet-open', open);
      dom.btnDockToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    dom.btnSheetClose.addEventListener('click', function () {
      dom.dock.classList.remove('is-sheet-open');
      dom.btnDockToggle.setAttribute('aria-expanded', 'false');
    });

    // Modal Controls & Wheel Zoom
    dom.btnCloseModal.addEventListener('click', closePreviewModal);
    dom.previewModal.addEventListener('click', function (ev) {
      if (ev.target === dom.previewModal) closePreviewModal();
    });
    dom.btnZoomOut.addEventListener('click', function () { adjustModalZoom(-0.25); });
    dom.btnZoomIn.addEventListener('click', function () { adjustModalZoom(0.25); });
    dom.btnZoomFit.addEventListener('click', function () {
      state.modalZoomMode = 'fit';
      state.modalZoomScale = 1;
      renderModalPage();
    });
    dom.btnModalPrev.addEventListener('click', function () {
      state.modalIdx--;
      renderModalPage();
    });
    dom.btnModalNext.addEventListener('click', function () {
      state.modalIdx++;
      renderModalPage();
    });
    dom.modalBody.addEventListener('wheel', function (ev) {
      if (!dom.previewModal.classList.contains('is-open')) return;
      if (ev.ctrlKey || ev.metaKey) {
        ev.preventDefault();
        adjustModalZoom(ev.deltaY < 0 ? 0.2 : -0.2);
      }
    }, { passive: false });

    // Keyboard Shortcuts via e.code
    document.addEventListener('keydown', function (ev) {
      var mod = ev.ctrlKey || ev.metaKey;
      var tag = ev.target && ev.target.tagName ? ev.target.tagName.toUpperCase() : '';
      var inTextInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (ev.code === 'Escape' && dom.previewModal.classList.contains('is-open')) {
        ev.preventDefault();
        closePreviewModal();
        return;
      }
      if (dom.previewModal.classList.contains('is-open')) {
        if (ev.code === 'ArrowLeft') { ev.preventDefault(); state.modalIdx--; renderModalPage(); return; }
        if (ev.code === 'ArrowRight') { ev.preventDefault(); state.modalIdx++; renderModalPage(); return; }
      }
      if (mod && ev.code === 'KeyZ' && !inTextInput) {
        ev.preventDefault();
        if (ev.shiftKey) redoHistory();
        else undoHistory();
      } else if (mod && ev.code === 'KeyY' && !inTextInput) {
        ev.preventDefault();
        redoHistory();
      } else if (mod && ev.code === 'KeyS') {
        ev.preventDefault();
        if (!dom.btnExportXlsx.disabled) exportExcel();
      }
    });

    // Workflow Guide Loop
    if (dom.animStage) {
      var cards = dom.animStage.querySelectorAll('.pxt-wf-card');
      var step = 0;
      window.setInterval(function () {
        step = (step + 1) % cards.length;
        cards.forEach(function (c, i) { c.classList.toggle('is-active', i === step); });
        if (dom.animProgFill) dom.animProgFill.style.width = ((step + 1) * 25) + '%';
      }, 2600);
    }

    // FAQ Accordion
    if (dom.faqList) {
      dom.faqList.addEventListener('click', function (ev) {
        var btn = ev.target.closest('.faq-q');
        if (!btn) return;
        var item = btn.closest('.faq-item');
        if (!item) return;
        var isOpen = item.classList.toggle('is-open');
        btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });
    }

    // React cleanly to live language switches
    document.addEventListener('imgsfix:langchange', function () {
      renderWorkspace();
    });
  }

  function init() {
    syncControlsToState();
    renderWorkspace();
    wireEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
