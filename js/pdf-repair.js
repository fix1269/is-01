import { PDFDocument, PDFName } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB workspace guard
  var MAX_CANVAS_DIM = 12000;
  var MAX_CANVAS_PIXELS = 48000000;
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 210, md: 280, lg: 370 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_prp_zoom';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  /* ----- Helpers: i18n, PDF.js Local Paths, Storage, Cleanup ----- */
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
      useSystemFonts: false,
      verbosity: 0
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
    var base = String(raw || fallback || 'document')
      .replace(/\.(pdf|zip)$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'document';
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 MB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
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
    zoom: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.3-4.3', 'M11 8v6', 'M8 11h6'],
    warn: ['M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z', 'M12 9v4', 'M12 17h.01']
  };

  function findPdfHeaderOffset(uint8) {
    if (!uint8 || uint8.length < 5) return -1;
    var limit = Math.min(uint8.length - 4, 2048);
    for (var i = 0; i < limit; i++) {
      if (
        uint8[i] === 0x25 &&
        uint8[i + 1] === 0x50 &&
        uint8[i + 2] === 0x44 &&
        uint8[i + 3] === 0x46 &&
        uint8[i + 4] === 0x2D
      ) {
        return i;
      }
    }
    return -1;
  }

  function decodeLatin1Slice(uint8, start, end) {
    var out = '';
    var s = Math.max(0, start);
    var e = Math.min(uint8.length, end);
    for (var i = s; i < e; i++) {
      out += String.fromCharCode(uint8[i]);
    }
    return out;
  }

  function hasTrailingEof(uint8) {
    if (!uint8 || uint8.length < 5) return false;
    var tail = decodeLatin1Slice(uint8, Math.max(0, uint8.length - 1024), uint8.length);
    return /%%EOF[\s\x00]*$/.test(tail);
  }

  function bytesContainToken(uint8, regex) {
    if (!uint8 || !uint8.length) return false;
    var step = 524288;
    var overlap = 64;
    for (var offset = 0; offset < uint8.length; offset += step) {
      var chunk = decodeLatin1Slice(uint8, Math.max(0, offset - overlap), Math.min(uint8.length, offset + step));
      if (regex.test(chunk)) return true;
    }
    return false;
  }

  function isEncryptedError(err) {
    if (!err) return false;
    if (err.name === 'PasswordException' || err.code === 1) return true;
    var text = String(err.name || '') + ' ' + String(err.message || '');
    return /password|encrypt|encrypted/i.test(text);
  }

  function buildEofPatchedBytes(uint8) {
    var headerOffset = findPdfHeaderOffset(uint8);
    var sliced = headerOffset > 0 ? uint8.slice(headerOffset) : uint8;
    if (hasTrailingEof(sliced)) return sliced;
    var eofBytes = [0x0A, 0x25, 0x25, 0x45, 0x4F, 0x46, 0x0A];
    var patched = new Uint8Array(sliced.length + eofBytes.length);
    patched.set(sliced, 0);
    for (var i = 0; i < eofBytes.length; i++) {
      patched[sliced.length + i] = eofBytes[i];
    }
    return patched;
  }

  function isMobileViewport() {
    return window.innerWidth <= 1024;
  }

  /* ----- DOM References ----- */
  var dom = {
    fileInput: document.getElementById('prpFileInput'),
    btnAddFiles: document.getElementById('btnPrpAddFiles'),
    btnUndo: document.getElementById('btnPrpUndo'),
    btnRedo: document.getElementById('btnPrpRedo'),
    inlineAdd: document.getElementById('btnPrpInlineAdd'),
    inlineUndo: document.getElementById('btnPrpInlineUndo'),
    btnClearAll: document.getElementById('btnPrpClearAll'),
    metaStats: document.getElementById('prpMetaStats'),
    zoomSwitch: document.getElementById('prpZoomSwitch'),

    stageDrop: document.getElementById('prpStageDrop'),
    dropzone: document.getElementById('prpDropzone'),
    dropCard: document.getElementById('prpDropCard'),
    gridScroll: document.getElementById('prpGridScroll'),
    pageGrid: document.getElementById('prpPageGrid'),

    reportCard: document.getElementById('prpReportCard'),
    reportTabs: document.getElementById('prpReportTabs'),
    diagHealthBadge: document.getElementById('prpDiagHealthBadge'),
    diagHealthDetail: document.getElementById('prpDiagHealthDetail'),
    diagPagesVal: document.getElementById('prpDiagPagesVal'),
    diagPagesSub: document.getElementById('prpDiagPagesSub'),
    diagSizeVal: document.getElementById('prpDiagSizeVal'),
    diagSizeSub: document.getElementById('prpDiagSizeSub'),

    dock: document.getElementById('prpDock'),
    dockBody: document.getElementById('prpDockBody'),
    btnDockToggle: document.getElementById('btnPrpDockToggle'),
    btnSheetClose: document.getElementById('btnPrpSheetClose'),
    topMobDownload: document.getElementById('btnPrpTopMobDownload'),

    fileCountMeta: document.getElementById('prpFileCountMeta'),
    fileList: document.getElementById('prpFileList'),

    modeBtns: document.querySelectorAll('[data-prp-mode]'),
    dpiBox: document.getElementById('prpDpiBox'),
    dpiBtns: document.querySelectorAll('[data-prp-dpi]'),
    chkRemoveAnnots: document.getElementById('chkPrpRemoveAnnots'),
    chkCleanMeta: document.getElementById('chkPrpCleanMeta'),

    inpOutName: document.getElementById('inpPrpOutName'),
    outSuffix: document.getElementById('prpOutSuffix'),
    progressBox: document.getElementById('prpProgressBox'),
    progressText: document.getElementById('prpProgressText'),
    progressFill: document.getElementById('prpProgressFill'),
    btnCancel: document.getElementById('btnPrpCancel'),
    btnDownload: document.getElementById('btnPrpDownload'),
    ctaLabel: document.getElementById('prpCtaLabel'),

    mobAdd: document.getElementById('btnPrpMobAdd'),
    mobUndo: document.getElementById('btnPrpMobUndo'),
    mobDownload: document.getElementById('btnPrpMobDownload'),

    modal: document.getElementById('prpPreviewModal'),
    modalTitle: document.getElementById('prpModalTitle'),
    modalBadge: document.getElementById('prpModalBadge'),
    modalBody: document.getElementById('prpModalBody'),
    modalStage: document.getElementById('prpModalStage'),
    modalCanvas: document.getElementById('prpModalCanvas'),
    btnModalZoomOut: document.getElementById('btnPrpModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPrpModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPrpModalZoomIn'),
    btnModalClose: document.getElementById('btnPrpModalClose'),
    btnModalPrev: document.getElementById('btnPrpModalPrev'),
    btnModalNext: document.getElementById('btnPrpModalNext'),
    modalCounter: document.getElementById('prpModalCounter')
  };

  /* ----- Application State ----- */
  var savedGridZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  var initialGridZoom = (savedGridZoom === 'sm' || savedGridZoom === 'md' || savedGridZoom === 'lg') ? savedGridZoom : 'md';

  var state = {
    files: [],            // { id, name, size, color, bytes, repairableBytes, pdfjsDoc, pdfLibOk, strictPdfLibOk, totalPages, recoveredPages, unrecoverablePages, healthStatus, issues, measuredOutBytes }
    pages: [],            // { uid, fileId, srcPageIndex, aspectRatio, recoverable, warnFont }
    selectedFileId: null, // null = All Files summary when multi-file, or specific fileId
    focusedUid: null,
    repairMode: 'structural', // 'structural' | 'visual'
    dpi: 300,                 // 300 | 150
    removeAnnots: true,
    cleanMeta: true,
    gridZoom: initialGridZoom,
    mobileSheetOpen: false,
    outNameEdited: false,
    undoStack: [],
    redoStack: [],
    isBusy: false,
    isRepairing: false,
    cancelRequested: false,
    modalUid: null,
    modalZoomMode: 'fit',
    modalZoom: 1,
    modalAspectRatio: 0.707
  };

  var nextFileId = 1;
  var nextPageUid = 1;

  var fileMap = new Map();
  var cardMap = new Map();
  var temporaryCanvases = new Set();
  var activeBlobUrls = new Set();

  var modalRenderSeq = 0;

  /* ----- Canvas, Memory & Blob Cleanup ----- */
  function zeroCanvas(canvas) {
    if (!canvas) return;
    try {
      canvas.width = 0;
      canvas.height = 0;
    } catch (_e) {}
  }

  function trackTempCanvas(canvas) {
    if (canvas) temporaryCanvases.add(canvas);
  }

  function releaseTempCanvas(canvas) {
    if (!canvas) return;
    temporaryCanvases.delete(canvas);
    zeroCanvas(canvas);
  }

  function cleanupAllCanvases() {
    temporaryCanvases.forEach(function (c) {
      zeroCanvas(c);
    });
    temporaryCanvases.clear();
    zeroCanvas(dom.modalCanvas);
    cardMap.forEach(function (rec) {
      zeroCanvas(rec.canvas);
    });
  }

  function cleanupAllBlobUrls() {
    activeBlobUrls.forEach(function (u) {
      try { URL.revokeObjectURL(u); } catch (_e) {}
    });
    activeBlobUrls.clear();
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    activeBlobUrls.add(url);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () {
      activeBlobUrls.delete(url);
      try { URL.revokeObjectURL(url); } catch (_e) {}
    }, 5000);
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      if (!canvas || typeof canvas.toBlob !== 'function') {
        reject(new Error('Canvas export unavailable'));
        return;
      }
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode repaired page'));
      }, mime, quality);
    });
  }

  /* ----- Helpers ----- */
  function getTotalOriginalBytes() {
    var sum = 0;
    for (var i = 0; i < state.files.length; i++) {
      sum += state.files[i].size || 0;
    }
    return sum;
  }

  function getFileById(fileId) {
    return fileMap.get(fileId) || null;
  }

  function getPageIndexByUid(uid) {
    for (var i = 0; i < state.pages.length; i++) {
      if (state.pages[i].uid === uid) return i;
    }
    return -1;
  }

  function rebuildFileMap() {
    fileMap.clear();
    for (var i = 0; i < state.files.length; i++) {
      fileMap.set(state.files[i].id, state.files[i]);
    }
  }

  function invalidateMeasuredSizes() {
    for (var i = 0; i < state.files.length; i++) {
      state.files[i].measuredOutBytes = null;
    }
  }

  /* ----- Undo / Redo Snapshot Management ----- */
  function captureSnapshot() {
    return {
      fileIds: state.files.map(function (f) { return f.id; }),
      selectedFileId: state.selectedFileId,
      repairMode: state.repairMode,
      dpi: state.dpi,
      removeAnnots: state.removeAnnots,
      cleanMeta: state.cleanMeta,
      focusedUid: state.focusedUid
    };
  }

  function pushUndo() {
    state.undoStack.push(captureSnapshot());
    if (state.undoStack.length > MAX_HISTORY) {
      state.undoStack.shift();
    }
    state.redoStack = [];
    updateHistoryButtons();
  }

  function applySnapshot(snap) {
    if (!snap) return;
    var keepIds = new Set(snap.fileIds || []);
    state.files = state.files.filter(function (f) { return keepIds.has(f.id); });
    rebuildFileMap();
    state.pages = state.pages.filter(function (p) { return keepIds.has(p.fileId); });

    state.selectedFileId = (snap.selectedFileId !== null && keepIds.has(snap.selectedFileId))
      ? snap.selectedFileId
      : (state.files.length === 1 ? state.files[0].id : null);
    state.repairMode = snap.repairMode === 'visual' ? 'visual' : 'structural';
    state.dpi = snap.dpi === 150 ? 150 : 300;
    state.removeAnnots = Boolean(snap.removeAnnots);
    state.cleanMeta = Boolean(snap.cleanMeta);
    state.focusedUid = snap.focusedUid && getPageIndexByUid(snap.focusedUid) >= 0
      ? snap.focusedUid
      : (state.pages.length ? state.pages[0].uid : null);

    invalidateMeasuredSizes();
    syncControlsFromState();
    syncWorkspaceVisibility();
    syncFileListDom();
    syncDiagnosticCard();
    syncGridDom();
    updateDynamicCounters();
    requestScrollScan();
    scheduleBackgroundThumbFallback();
  }

  function performUndo() {
    if (state.isBusy || !state.undoStack.length) return;
    state.redoStack.push(captureSnapshot());
    var prev = state.undoStack.pop();
    applySnapshot(prev);
    updateHistoryButtons();
  }

  function performRedo() {
    if (state.isBusy || !state.redoStack.length) return;
    state.undoStack.push(captureSnapshot());
    var next = state.redoStack.pop();
    applySnapshot(next);
    updateHistoryButtons();
  }

  /* ----- Tolerant PDF Inspection & Health Diagnostic Engine ----- */
  async function loadPdfLibTolerantly(bytes, strictMode) {
    try {
      var doc = await PDFDocument.load(bytes, {
        ignoreEncryption: false,
        throwOnInvalidObject: Boolean(strictMode),
        updateMetadata: false,
        capNumbers: true
      });
      return { ok: true, doc: doc, encrypted: false };
    } catch (err) {
      return {
        ok: false,
        doc: null,
        encrypted: isEncryptedError(err),
        error: err
      };
    }
  }

  async function inspectIncomingPdf(bytes, fileName) {
    var headerOffset = findPdfHeaderOffset(bytes);
    if (headerOffset < 0) {
      return { valid: false, reason: 'header' };
    }

    // Check raw encryption dictionary quickly before parser edge cases
    var missingEof = !hasTrailingEof(bytes);
    var hasXref = bytesContainToken(bytes, /(?:^|[\r\n])\s*xref\b|\/XRef\b/);
    var leadingGarbage = headerOffset > 0;
    var repairableBytes = (missingEof || leadingGarbage) ? buildEofPatchedBytes(bytes) : bytes;

    // 1. Strict pdf-lib test (detects hidden object/xref flaws cleanly)
    var strictRes = await loadPdfLibTolerantly(bytes, true);
    if (strictRes.encrypted) {
      return { valid: false, reason: 'encrypted' };
    }

    // 2. Tolerant pdf-lib load (try raw first, fallback to header-trimmed / EOF-patched buffer)
    var tolerantRes = strictRes.ok
      ? strictRes
      : await loadPdfLibTolerantly(bytes, false);

    if (!tolerantRes.ok && tolerantRes.encrypted) {
      return { valid: false, reason: 'encrypted' };
    }
    if (!tolerantRes.ok && repairableBytes !== bytes) {
      tolerantRes = await loadPdfLibTolerantly(repairableBytes, false);
      if (tolerantRes.encrypted) {
        return { valid: false, reason: 'encrypted' };
      }
    }

    // 3. Tolerant pdfjs-dist document open
    var pdfjsDoc = null;
    try {
      var task = pdfjsLib.getDocument(getPdfJsDocumentOptions(repairableBytes.slice()));
      pdfjsDoc = await task.promise;
    } catch (pdfjsErr) {
      if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
        try { await pdfjsDoc.destroy(); } catch (_dErr) {}
      }
      if (isEncryptedError(pdfjsErr)) {
        return { valid: false, reason: 'encrypted' };
      }
      pdfjsDoc = null;
    }

    // Also probe if raw byte check caught /Encrypt when both parsers failed
    if (!tolerantRes.ok && !pdfjsDoc && bytesContainToken(bytes, /\/Encrypt\b/)) {
      return { valid: false, reason: 'encrypted' };
    }

    if (!tolerantRes.ok && !pdfjsDoc) {
      return { valid: false, reason: 'corrupt' };
    }

    var libPageCount = tolerantRes.ok ? tolerantRes.doc.getPageCount() : 0;
    var jsPageCount = pdfjsDoc ? (pdfjsDoc.numPages || 0) : 0;
    var totalDetected = Math.max(libPageCount, jsPageCount);

    if (totalDetected <= 0) {
      if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
        try { await pdfjsDoc.destroy(); } catch (_dErr2) {}
      }
      return { valid: false, reason: 'corrupt' };
    }

    // Check AcroForm / Annotations / heavy XMP bloat when pdf-lib succeeded
    var hasAnnotsOrForms = false;
    var hasMetadataBloat = false;
    if (tolerantRes.ok && tolerantRes.doc) {
      try {
        if (tolerantRes.doc.catalog.has(PDFName.of('AcroForm'))) {
          hasAnnotsOrForms = true;
        }
        if (
          tolerantRes.doc.catalog.has(PDFName.of('Metadata')) ||
          tolerantRes.doc.catalog.has(PDFName.of('PieceInfo'))
        ) {
          hasMetadataBloat = true;
        }
        var samplePageLimit = Math.min(libPageCount, 20);
        for (var lp = 0; lp < samplePageLimit; lp++) {
          var pNode = tolerantRes.doc.getPage(lp).node;
          if (pNode && pNode.has(PDFName.of('Annots'))) {
            hasAnnotsOrForms = true;
            break;
          }
        }
      } catch (_inspectErr) {}
    }

    // Probe individual pages via pdfjs to verify page-level recoverability & font stream warnings
    var pageInfos = [];
    var recoveredCount = 0;
    var unrecoverableCount = 0;
    var fontStreamWarn = false;

    for (var pIdx = 0; pIdx < totalDetected; pIdx++) {
      var recoverable = false;
      var warnFont = false;
      var ar = 0.707;

      if (pdfjsDoc && pIdx < jsPageCount) {
        try {
          var pdfPage = await pdfjsDoc.getPage(pIdx + 1);
          var vp = pdfPage.getViewport({ scale: 1 });
          ar = Math.max(0.25, vp.width / Math.max(1, vp.height));
          recoverable = true;

          // Inspect operator list on first 40 pages (yield periodically) to catch font/stream problems
          if (pIdx < 40) {
            try {
              var opList = await pdfPage.getOperatorList();
              if (!opList || !opList.fnArray) {
                warnFont = true;
                fontStreamWarn = true;
              }
            } catch (_opErr) {
              warnFont = true;
              fontStreamWarn = true;
            }
          }
        } catch (_pageErr) {
          recoverable = false;
        }
      } else if (tolerantRes.ok && pIdx < libPageCount) {
        try {
          var libPage = tolerantRes.doc.getPage(pIdx);
          var sz = libPage.getSize();
          ar = Math.max(0.25, (sz.width || 595) / Math.max(1, sz.height || 842));
          recoverable = true;
        } catch (_libPageErr) {
          recoverable = false;
        }
      }

      if (recoverable) recoveredCount++;
      else unrecoverableCount++;

      pageInfos.push({
        srcPageIndex: pIdx,
        aspectRatio: ar,
        recoverable: recoverable,
        warnFont: warnFont
      });

      if ((pIdx + 1) % 15 === 0) {
        await new Promise(function (r) { window.setTimeout(r, 0); });
      }
    }

    var issues = [];
    if (missingEof) issues.push('missing_eof');
    if (!hasXref) issues.push('broken_xref');
    if (leadingGarbage) issues.push('leading_garbage');
    if (!tolerantRes.ok) issues.push('broken_structure');
    else if (!strictRes.ok) issues.push('invalid_objects');
    if (unrecoverableCount > 0) issues.push('unrecoverable_pages');
    if (fontStreamWarn) issues.push('font_stream_warn');
    if (hasAnnotsOrForms) issues.push('forms_annots');
    if (hasMetadataBloat) issues.push('metadata_bloat');

    var healthStatus = 'healthy';
    if (
      missingEof ||
      !hasXref ||
      leadingGarbage ||
      !tolerantRes.ok ||
      unrecoverableCount > 0
    ) {
      healthStatus = 'damaged';
    } else if (!strictRes.ok || fontStreamWarn) {
      healthStatus = 'font_warn';
    }

    return {
      valid: true,
      name: sanitizeFilename(fileName, 'document') + '.pdf',
      pdfjsDoc: pdfjsDoc,
      pdfLibOk: tolerantRes.ok,
      strictPdfLibOk: strictRes.ok,
      repairableBytes: repairableBytes,
      totalPages: totalDetected,
      recoveredPages: recoveredCount,
      unrecoverablePages: unrecoverableCount,
      healthStatus: healthStatus,
      issues: issues,
      pageInfos: pageInfos
    };
  }

  async function handleIncomingFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var list = Array.prototype.slice.call(fileList);
    var totalCurrent = getTotalOriginalBytes();
    var addedCount = 0;

    state.isBusy = true;
    updateHistoryButtons();

    try {
      for (var i = 0; i < list.length; i++) {
        var file = list[i];
        var extOk = /\.pdf$/i.test(file.name || '');
        var mimeOk = !file.type || file.type === 'application/pdf' || file.type === 'application/x-pdf';
        if (!extOk || !mimeOk || file.size <= 0) {
          showToast(tr('pdf_ms_err_type', 'Only valid .pdf files are supported.'), 'err');
          continue;
        }
        if (totalCurrent + file.size > MAX_TOTAL_BYTES) {
          showToast(tr('pdf_ms_err_size', 'Cannot add this file because it exceeds the maximum browser workspace limit (100 MB total).'), 'err');
          break;
        }

        var bytes = null;
        try {
          var buf = await file.arrayBuffer();
          bytes = new Uint8Array(buf);
        } catch (_readErr) {
          showToast(tr('prp_err_read', 'Could not read PDF file: ') + sanitizeFilename(file.name, 'file') + '.pdf', 'err');
          continue;
        }

        var info = await inspectIncomingPdf(bytes, file.name);
        if (!info.valid) {
          if (info.reason === 'encrypted') {
            if (window.imgsfix && window.imgsfix.notifyEncryptedPdf) window.imgsfix.notifyEncryptedPdf(file.name, showToast);
            else showToast(tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.'), 'err');
          } else if (info.reason === 'header') {
            showToast(tr('prp_err_header', 'Invalid PDF signature (%PDF- missing).'), 'err');
          } else {
            showToast(tr('prp_err_unreadable', 'This file is too severely damaged to recover any pages.'), 'err');
          }
          bytes = null;
          continue;
        }

        if (addedCount === 0 && state.files.length > 0) {
          pushUndo();
        } else if (addedCount === 0 && state.files.length === 0) {
          state.undoStack = [];
          state.redoStack = [];
        }

        var fileId = nextFileId++;
        var color = FILE_PALETTE[(fileId - 1) % FILE_PALETTE.length];

        var rec = {
          id: fileId,
          name: info.name,
          size: bytes.length,
          color: color,
          bytes: bytes,
          repairableBytes: info.repairableBytes,
          pdfjsDoc: info.pdfjsDoc,
          pdfLibOk: info.pdfLibOk,
          strictPdfLibOk: info.strictPdfLibOk,
          totalPages: info.totalPages,
          recoveredPages: info.recoveredPages,
          unrecoverablePages: info.unrecoverablePages,
          healthStatus: info.healthStatus,
          issues: info.issues,
          measuredOutBytes: null
        };
        state.files.push(rec);
        fileMap.set(fileId, rec);
        totalCurrent += rec.size;

        for (var p = 0; p < info.pageInfos.length; p++) {
          var pi = info.pageInfos[p];
          var pUid = nextPageUid++;
          state.pages.push({
            uid: pUid,
            fileId: fileId,
            srcPageIndex: pi.srcPageIndex,
            aspectRatio: pi.aspectRatio,
            recoverable: pi.recoverable,
            warnFont: pi.warnFont
          });
          if (state.focusedUid === null) {
            state.focusedUid = pUid;
          }
        }

        if (state.files.length === 1) {
          state.selectedFileId = fileId;
        } else {
          state.selectedFileId = null;
        }

        addedCount++;
      }

      if (addedCount > 0) {
        updateDefaultOutName();
        syncWorkspaceVisibility();
        syncFileListDom();
        syncDiagnosticCard();
        syncGridDom();
        updateDynamicCounters();
        requestScrollScan();
        scheduleBackgroundThumbFallback();
      }
    } finally {
      state.isBusy = false;
      updateHistoryButtons();
      updateDynamicCounters();
      if (dom.fileInput) dom.fileInput.value = '';
    }
  }

  function updateDefaultOutName() {
    if (state.outNameEdited || !dom.inpOutName) return;
    if (state.files.length === 1) {
      dom.inpOutName.value = sanitizeFilename(state.files[0].name, 'document') + '-repaired';
    } else if (state.files.length > 1) {
      dom.inpOutName.value = 'repaired-pdfs';
    } else {
      dom.inpOutName.value = 'document-repaired';
    }
  }

  function removeFile(fileId) {
    if (state.isBusy) return;
    var target = getFileById(fileId);
    if (!target) return;

    pushUndo();
    state.files = state.files.filter(function (f) { return f.id !== fileId; });
    rebuildFileMap();
    state.pages = state.pages.filter(function (p) { return p.fileId !== fileId; });

    if (state.files.length === 1) {
      state.selectedFileId = state.files[0].id;
    } else if (state.selectedFileId === fileId) {
      state.selectedFileId = null;
    }

    if (state.focusedUid !== null && getPageIndexByUid(state.focusedUid) < 0) {
      state.focusedUid = state.pages.length ? state.pages[0].uid : null;
    }

    if (!state.files.length) {
      state.outNameEdited = false;
      state.selectedFileId = null;
      if (state.modalUid !== null) closePreviewModal();
    } else if (state.modalUid !== null && getPageIndexByUid(state.modalUid) < 0) {
      closePreviewModal();
    }

    updateDefaultOutName();
    syncWorkspaceVisibility();
    syncFileListDom();
    syncDiagnosticCard();
    syncGridDom();
    updateDynamicCounters();
    requestScrollScan();
    scheduleBackgroundThumbFallback();
  }

  function clearWorkspace() {
    if (state.isBusy) return;
    if (window.imgsfix && window.imgsfix.clearWorkspaceNotice) window.imgsfix.clearWorkspaceNotice();
    closePreviewModal();

    for (var i = 0; i < state.files.length; i++) {
      var f = state.files[i];
      if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
        try { f.pdfjsDoc.destroy(); } catch (_e) {}
      }
      f.bytes = null;
      f.repairableBytes = null;
    }

    state.files = [];
    state.pages = [];
    state.selectedFileId = null;
    state.focusedUid = null;
    state.undoStack = [];
    state.redoStack = [];
    state.outNameEdited = false;

    fileMap.clear();
    cardMap.forEach(function (rec) {
      zeroCanvas(rec.canvas);
    });
    cardMap.clear();
    if (dom.pageGrid) dom.pageGrid.textContent = '';

    updateDefaultOutName();
    syncWorkspaceVisibility();
    syncFileListDom();
    syncDiagnosticCard();
    updateDynamicCounters();
  }

  /* ----- Live Diagnostic & Repair Report Card UI ----- */
  function estimateAfterBytesForFile(fileRec) {
    if (!fileRec) return 0;
    if (typeof fileRec.measuredOutBytes === 'number' && fileRec.measuredOutBytes > 0) {
      return fileRec.measuredOutBytes;
    }
    if (state.repairMode === 'structural') {
      var ratio = 0.96;
      if (state.cleanMeta) ratio -= 0.04;
      if (state.removeAnnots) ratio -= 0.02;
      return Math.max(1024, Math.round(fileRec.size * ratio));
    }
    // Deep Visual Recovery estimate based on DPI & page count
    var perPageKb = state.dpi === 300 ? 440 : 190;
    var est = Math.round((fileRec.recoveredPages || 1) * perPageKb * 1024);
    return Math.max(2048, est);
  }

  function describeIssuesSummary(issues) {
    if (!issues || !issues.length) {
      return tr('prp_diag_clean_note', 'Structure looks sound — ready to clean & optimize.');
    }
    var parts = [];
    if (issues.indexOf('missing_eof') >= 0) parts.push(tr('prp_issue_eof', 'Incomplete file ending'));
    if (issues.indexOf('broken_xref') >= 0 || issues.indexOf('broken_structure') >= 0) parts.push(tr('prp_issue_xref', 'Damaged page map'));
    if (issues.indexOf('invalid_objects') >= 0) parts.push(tr('prp_issue_obj', 'Invalid internal objects'));
    if (issues.indexOf('font_stream_warn') >= 0) parts.push(tr('prp_issue_font', 'Font / stream warning'));
    if (issues.indexOf('unrecoverable_pages') >= 0) parts.push(tr('prp_issue_pages', 'Some pages unreadable'));
    if (issues.indexOf('forms_annots') >= 0 && parts.length < 2) parts.push(tr('prp_issue_forms', 'Forms / annotations present'));
    if (issues.indexOf('metadata_bloat') >= 0 && parts.length < 2) parts.push(tr('prp_issue_meta', 'Extra hidden metadata'));

    if (!parts.length) {
      return tr('prp_diag_clean_note', 'Structure looks sound — ready to clean & optimize.');
    }
    return parts.slice(0, 2).join(' · ');
  }

  function syncDiagnosticCard() {
    if (!dom.reportCard) return;
    if (!state.files.length) return;

    // Render multi-file selector tabs cleanly with safe DOM APIs
    if (dom.reportTabs) {
      dom.reportTabs.textContent = '';
      if (state.files.length > 1) {
        var allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = 'prp-report-tab' + (state.selectedFileId === null ? ' is-active' : '');
        allBtn.setAttribute('role', 'tab');
        allBtn.setAttribute('aria-selected', state.selectedFileId === null ? 'true' : 'false');
        var allSpan = document.createElement('span');
        allSpan.className = 'prp-report-tab-name';
        allSpan.textContent = tr('prp_tab_all_files', 'All Files') + ' (' + state.files.length + ')';
        allBtn.appendChild(allSpan);
        allBtn.addEventListener('click', function () {
          state.selectedFileId = null;
          syncFileListDom();
          syncDiagnosticCard();
        });
        dom.reportTabs.appendChild(allBtn);
      }

      for (var i = 0; i < state.files.length; i++) {
        (function (f) {
          var isSelected = state.selectedFileId === f.id || (state.files.length === 1 && i === 0);
          var tab = document.createElement('button');
          tab.type = 'button';
          tab.className = 'prp-report-tab' + (isSelected ? ' is-active' : '');
          tab.setAttribute('role', 'tab');
          tab.setAttribute('aria-selected', isSelected ? 'true' : 'false');
          tab.title = f.name;

          var dot = document.createElement('span');
          dot.className = 'prp-report-dot';
          dot.style.background = f.color.dot;

          var label = document.createElement('span');
          label.className = 'prp-report-tab-name';
          label.textContent = f.name;

          tab.appendChild(dot);
          tab.appendChild(label);
          tab.addEventListener('click', function () {
            state.selectedFileId = f.id;
            syncFileListDom();
            syncDiagnosticCard();
          });
          dom.reportTabs.appendChild(tab);
        })(state.files[i]);
      }
    }

    var targetFiles = state.selectedFileId !== null
      ? state.files.filter(function (f) { return f.id === state.selectedFileId; })
      : state.files;
    if (!targetFiles.length) targetFiles = state.files;

    // Aggregate health status across targetFiles
    var worstStatus = 'healthy';
    var totalPages = 0;
    var recoveredPages = 0;
    var totalBefore = 0;
    var totalAfter = 0;
    var allMeasured = true;
    var mergedIssues = [];

    for (var j = 0; j < targetFiles.length; j++) {
      var f = targetFiles[j];
      if (f.healthStatus === 'damaged') worstStatus = 'damaged';
      else if (f.healthStatus === 'font_warn' && worstStatus !== 'damaged') worstStatus = 'font_warn';

      totalPages += f.totalPages || 0;
      recoveredPages += f.recoveredPages || 0;
      totalBefore += f.size || 0;
      totalAfter += estimateAfterBytesForFile(f);
      if (typeof f.measuredOutBytes !== 'number' || f.measuredOutBytes <= 0) {
        allMeasured = false;
      }
      if (f.issues) {
        for (var k = 0; k < f.issues.length; k++) {
          if (mergedIssues.indexOf(f.issues[k]) < 0) mergedIssues.push(f.issues[k]);
        }
      }
    }

    if (dom.diagHealthBadge) {
      dom.diagHealthBadge.classList.remove('is-damaged', 'is-warn', 'is-healthy');
      if (worstStatus === 'damaged') {
        dom.diagHealthBadge.classList.add('is-damaged');
        dom.diagHealthBadge.textContent = tr('prp_health_damaged', 'Damaged Structure Detected');
      } else if (worstStatus === 'font_warn') {
        dom.diagHealthBadge.classList.add('is-warn');
        dom.diagHealthBadge.textContent = tr('prp_health_warn', 'Font / Stream Warning');
      } else {
        dom.diagHealthBadge.classList.add('is-healthy');
        dom.diagHealthBadge.textContent = tr('prp_health_healthy', 'Healthy — Ready to Clean');
      }
    }

    if (dom.diagHealthDetail) {
      dom.diagHealthDetail.textContent = describeIssuesSummary(mergedIssues);
    }

    if (dom.diagPagesVal) {
      dom.diagPagesVal.textContent = recoveredPages + ' / ' + totalPages + ' ' + tr('prp_pages_recovered_unit', 'pages recovered cleanly');
    }
    if (dom.diagPagesSub) {
      var missingCount = Math.max(0, totalPages - recoveredPages);
      dom.diagPagesSub.textContent = missingCount > 0
        ? (missingCount + ' ' + tr('prp_pages_skipped_note', 'unreadable page(s) will be skipped safely'))
        : tr('prp_pages_all_ok_note', 'Every page readable and ready for export');
    }

    if (dom.diagSizeVal) {
      dom.diagSizeVal.textContent = formatBytes(totalBefore) + ' → ' + (allMeasured ? '' : '~') + formatBytes(totalAfter);
    }
    if (dom.diagSizeSub) {
      dom.diagSizeSub.textContent = allMeasured
        ? tr('prp_size_measured_note', 'Measured exact rebuilt size')
        : (state.repairMode === 'visual'
            ? (tr('prp_size_est_visual', 'Estimated at') + ' ' + state.dpi + ' DPI')
            : tr('prp_size_est_struct', 'Estimated after cleanup & rebuild'));
    }
  }

  /* ----- Lazy Thumbnail Rendering (IntersectionObserver + Idle Fallback) ----- */
  var thumbQueue = [];
  var thumbRunning = false;
  var thumbScheduled = false;
  var bgThumbTimer = null;

  var thumbObserver = ('IntersectionObserver' in window)
    ? new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          if (entries[i].isIntersecting) {
            var uid = Number(entries[i].target.dataset.uid);
            enqueueThumbRender(uid, true);
          }
        }
      }, { root: dom.gridScroll || null, rootMargin: '240px 0px' })
    : null;

  function enqueueThumbRender(uid, prioritize) {
    var rec = cardMap.get(uid);
    if (!rec) return;
    var neededKey = state.gridZoom + ':' + String(uid);
    if (rec.renderedKey === neededKey) return;
    if (thumbQueue.indexOf(uid) !== -1) return;
    if (prioritize) thumbQueue.unshift(uid);
    else thumbQueue.push(uid);
    kickThumbQueue();
  }

  function kickThumbQueue() {
    if (thumbRunning || thumbScheduled || !thumbQueue.length) return;
    thumbScheduled = true;
    window.requestAnimationFrame(function () {
      thumbScheduled = false;
      processNextThumb();
    });
  }

  async function processNextThumb() {
    if (thumbRunning || !thumbQueue.length) return;
    thumbRunning = true;
    try {
      while (thumbQueue.length) {
        var uid = thumbQueue.shift();
        await renderThumbForUid(uid);
        await new Promise(function (r) { window.setTimeout(r, 8); });
      }
    } finally {
      thumbRunning = false;
    }
  }

  async function renderThumbForUid(uid) {
    var rec = cardMap.get(uid);
    var idx = getPageIndexByUid(uid);
    if (!rec || idx < 0) return;

    var keyAtStart = state.gridZoom + ':' + String(uid);
    if (rec.renderedKey === keyAtStart) return;

    var page = state.pages[idx];
    var fileRec = getFileById(page.fileId);
    if (!fileRec || !fileRec.pdfjsDoc || !page.recoverable) {
      rec.wrap.classList.add('is-failed');
      rec.el.classList.add('is-broken');
      rec.renderedKey = keyAtStart;
      return;
    }

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(page.srcPageIndex + 1);
      var baseVp = pdfPage.getViewport({ scale: 1 });
      var ar = Math.max(0.25, baseVp.width / Math.max(1, baseVp.height));
      page.aspectRatio = ar;

      var targetWidth = THUMB_TARGET_WIDTHS[state.gridZoom] || 280;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var scale = (targetWidth * dpr) / Math.max(1, baseVp.width);
      var viewport = pdfPage.getViewport({ scale: Math.max(0.25, scale) });

      rec.canvas.width = Math.max(1, Math.floor(viewport.width));
      rec.canvas.height = Math.max(1, Math.floor(viewport.height));
      rec.canvas.dir = 'ltr';
      var ctx = rec.canvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, rec.canvas.width, rec.canvas.height);

      await pdfPage.render({ canvasContext: ctx, viewport: viewport }).promise;
      rec.renderedKey = keyAtStart;
      rec.wrap.classList.add('is-rendered');
    } catch (_err) {
      page.recoverable = false;
      zeroCanvas(rec.canvas);
      rec.wrap.classList.add('is-failed');
      rec.el.classList.add('is-broken');
      rec.renderedKey = keyAtStart;
    }
  }

  function requestScrollScan() {
    if (!state.pages.length || !dom.gridScroll) return;
    var scrollRect = dom.gridScroll.getBoundingClientRect();
    cardMap.forEach(function (rec, uid) {
      var neededKey = state.gridZoom + ':' + String(uid);
      if (rec.renderedKey === neededKey) return;
      var r = rec.el.getBoundingClientRect();
      if (r.bottom >= scrollRect.top - 260 && r.top <= scrollRect.bottom + 260) {
        enqueueThumbRender(uid, true);
      }
    });
  }

  function scheduleBackgroundThumbFallback() {
    if (bgThumbTimer) {
      window.clearTimeout(bgThumbTimer);
      bgThumbTimer = null;
    }
    if (!state.pages.length) return;
    bgThumbTimer = window.setTimeout(function () {
      for (var i = 0; i < state.pages.length; i++) {
        var uid = state.pages[i].uid;
        var rec = cardMap.get(uid);
        if (rec && rec.renderedKey !== (state.gridZoom + ':' + String(uid))) {
          enqueueThumbRender(uid, false);
        }
      }
    }, 320);
  }

  /* ----- Card Creation & DOM Sync ----- */
  function createPageCard(page, seqIdx) {
    var fileRec = getFileById(page.fileId);
    var fileColor = fileRec ? fileRec.color : FILE_PALETTE[0];
    var fileLabel = fileRec ? sanitizeFilename(fileRec.name, 'document') + '.pdf' : 'PDF';

    var card = document.createElement('div');
    card.className = 'prp-card' + (page.recoverable ? '' : ' is-broken');
    card.setAttribute('role', 'listitem');
    card.tabIndex = 0;
    card.dataset.uid = String(page.uid);

    var head = document.createElement('div');
    head.className = 'prp-card-head';

    var seqEl = document.createElement('span');
    seqEl.className = 'prp-card-seq';
    seqEl.textContent = '#' + String(seqIdx + 1);

    var tag = document.createElement('span');
    tag.className = 'prp-file-tag';
    tag.style.setProperty('--file-fg', fileColor.fg);
    tag.style.setProperty('--file-bg', fileColor.bg);
    tag.textContent = fileLabel;
    tag.title = fileLabel;

    head.appendChild(seqEl);
    head.appendChild(tag);

    var wrap = document.createElement('div');
    wrap.className = 'prp-thumb-wrap' + (page.recoverable ? '' : ' is-failed');

    var placeholder = document.createElement('div');
    placeholder.className = 'prp-thumb-placeholder';

    var canvas = document.createElement('canvas');
    canvas.className = 'prp-thumb-canvas';

    var brokenBox = document.createElement('div');
    brokenBox.className = 'prp-thumb-broken';
    brokenBox.appendChild(createSvgIcon(ICONS.warn, 24));
    var brokenSpan = document.createElement('span');
    brokenSpan.textContent = tr('prp_page_broken', 'Unrecoverable Page');
    brokenBox.appendChild(brokenSpan);

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'prp-zoom-btn';
    zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 15));
    zoomBtn.setAttribute('aria-label', tr('pdf_ms_preview_page', 'Preview page'));
    zoomBtn.title = tr('pdf_ms_preview_page', 'Preview page');
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPreviewModal(page.uid);
    });

    wrap.appendChild(placeholder);
    wrap.appendChild(canvas);
    wrap.appendChild(brokenBox);
    if (page.recoverable) {
      wrap.appendChild(zoomBtn);
    }

    var foot = document.createElement('div');
    foot.className = 'prp-card-foot';

    var pageNumEl = document.createElement('span');
    pageNumEl.textContent = (isAr() ? 'صفحة ' : 'Page ') + String(page.srcPageIndex + 1);

    var statusEl = document.createElement('span');
    statusEl.className = 'prp-page-status' + (page.recoverable ? (page.warnFont ? ' is-warn' : '') : ' is-broken');
    statusEl.textContent = page.recoverable
      ? (page.warnFont ? tr('prp_page_warn', 'Font Warning') : tr('prp_page_ok', 'Recoverable'))
      : tr('prp_page_broken', 'Unrecoverable');

    foot.appendChild(pageNumEl);
    foot.appendChild(statusEl);

    card.appendChild(head);
    card.appendChild(wrap);
    card.appendChild(foot);

    card.addEventListener('click', function () {
      state.focusedUid = page.uid;
      updateCardStates();
    });
    card.addEventListener('dblclick', function () {
      if (page.recoverable) openPreviewModal(page.uid);
    });

    if (thumbObserver) {
      thumbObserver.observe(card);
    }

    return {
      uid: page.uid,
      el: card,
      wrap: wrap,
      canvas: canvas,
      seqEl: seqEl,
      pageNumEl: pageNumEl,
      zoomBtn: zoomBtn,
      statusEl: statusEl,
      brokenSpan: brokenSpan,
      renderedKey: ''
    };
  }

  function syncGridDom() {
    if (!dom.pageGrid) return;
    var activeUids = new Set(state.pages.map(function (p) { return p.uid; }));

    cardMap.forEach(function (rec, uid) {
      if (!activeUids.has(uid)) {
        if (thumbObserver) thumbObserver.unobserve(rec.el);
        zeroCanvas(rec.canvas);
        if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
        cardMap.delete(uid);
      }
    });

    for (var i = 0; i < state.pages.length; i++) {
      var page = state.pages[i];
      var rec = cardMap.get(page.uid);
      if (!rec) {
        rec = createPageCard(page, i);
        cardMap.set(page.uid, rec);
      }
      dom.pageGrid.appendChild(rec.el);
    }
    updateCardStates();
  }

  function updateCardStates() {
    var previewLbl = tr('pdf_ms_preview_page', 'Preview page');
    var pageWord = isAr() ? 'صفحة ' : 'Page ';
    for (var i = 0; i < state.pages.length; i++) {
      var page = state.pages[i];
      var rec = cardMap.get(page.uid);
      if (!rec) continue;
      rec.seqEl.textContent = '#' + String(i + 1);
      rec.pageNumEl.textContent = pageWord + String(page.srcPageIndex + 1);
      rec.zoomBtn.setAttribute('aria-label', previewLbl);
      rec.zoomBtn.title = previewLbl;
      if (rec.brokenSpan) rec.brokenSpan.textContent = tr('prp_page_broken', 'Unrecoverable');
      if (rec.statusEl) {
        rec.statusEl.className = 'prp-page-status' + (page.recoverable ? (page.warnFont ? ' is-warn' : '') : ' is-broken');
        rec.statusEl.textContent = page.recoverable
          ? (page.warnFont ? tr('prp_page_warn', 'Font Warning') : tr('prp_page_ok', 'Recoverable'))
          : tr('prp_page_broken', 'Unrecoverable');
      }
      rec.el.classList.toggle('is-focused', state.focusedUid === page.uid);
    }
  }

  function syncFileListDom() {
    if (!dom.fileList) return;
    dom.fileList.textContent = '';

    var totalBytes = getTotalOriginalBytes();
    if (dom.fileCountMeta) {
      dom.fileCountMeta.textContent = formatBytes(totalBytes) + ' / 100 MB';
    }

    if (!state.files.length) {
      var emptyP = document.createElement('p');
      emptyP.className = 'prp-file-empty';
      emptyP.setAttribute('data-i18n', 'pdf_ms_no_files');
      emptyP.textContent = tr('pdf_ms_no_files', 'No PDF files loaded yet.');
      dom.fileList.appendChild(emptyP);
      return;
    }

    var pageWord = isAr() ? 'صفحة' : 'p';

    for (var i = 0; i < state.files.length; i++) {
      (function (fileRec) {
        var row = document.createElement('div');
        row.className = 'prp-file-row' + (state.selectedFileId === fileRec.id ? ' is-selected' : '');

        var swatch = document.createElement('span');
        swatch.className = 'prp-file-swatch';
        swatch.style.background = fileRec.color.dot;

        var nameEl = document.createElement('span');
        nameEl.className = 'prp-file-name';
        nameEl.textContent = fileRec.name;
        nameEl.title = fileRec.name;

        var metaEl = document.createElement('span');
        metaEl.className = 'prp-file-meta';
        if (typeof fileRec.measuredOutBytes === 'number' && fileRec.measuredOutBytes > 0) {
          metaEl.textContent = formatBytes(fileRec.size) + ' → ' + formatBytes(fileRec.measuredOutBytes);
        } else {
          metaEl.textContent = fileRec.recoveredPages + '/' + fileRec.totalPages + ' ' + pageWord + ' · ' + formatBytes(fileRec.size);
        }

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'prp-file-del';
        delBtn.textContent = '×';
        var rmLbl = tr('pdf_ms_remove_file', 'Remove file');
        delBtn.setAttribute('aria-label', rmLbl + ' ' + fileRec.name);
        delBtn.title = rmLbl;
        delBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          removeFile(fileRec.id);
        });

        row.addEventListener('click', function () {
          state.selectedFileId = fileRec.id;
          syncFileListDom();
          syncDiagnosticCard();
        });

        row.appendChild(swatch);
        row.appendChild(nameEl);
        row.appendChild(metaEl);
        row.appendChild(delBtn);
        dom.fileList.appendChild(row);
      })(state.files[i]);
    }
  }

  /* ----- Core Repair Engines: Structural Rebuild & Deep Visual Recovery ----- */
  function stripMetadataAndBloat(pdfDoc, removeAnnots, cleanMeta) {
    if (cleanMeta) {
      try {
        pdfDoc.setTitle('');
        pdfDoc.setAuthor('');
        pdfDoc.setSubject('');
        pdfDoc.setKeywords([]);
        pdfDoc.setCreator('');
        pdfDoc.setProducer('');
      } catch (_metaErr) {}
      try {
        pdfDoc.catalog.delete(PDFName.of('Metadata'));
        pdfDoc.catalog.delete(PDFName.of('PieceInfo'));
        pdfDoc.catalog.delete(PDFName.of('StructTreeRoot'));
        pdfDoc.catalog.delete(PDFName.of('MarkInfo'));
      } catch (_catErr) {}
    }

    if (removeAnnots) {
      try {
        pdfDoc.catalog.delete(PDFName.of('AcroForm'));
      } catch (_formErr) {}
      try {
        var count = pdfDoc.getPageCount();
        for (var i = 0; i < count; i++) {
          var page = pdfDoc.getPage(i);
          if (page && page.node) {
            page.node.delete(PDFName.of('Annots'));
            page.node.delete(PDFName.of('Beads'));
          }
        }
      } catch (_annotErr) {}
    }
  }

  async function renderRecoveredPageImage(pdfPage, dpi) {
    var baseVp = pdfPage.getViewport({ scale: 1 });
    var targetScale = Math.max(1, (Number(dpi) || 300) / 72);

    var w = Math.max(1, Math.round(baseVp.width * targetScale));
    var h = Math.max(1, Math.round(baseVp.height * targetScale));

    if (w > MAX_CANVAS_DIM || h > MAX_CANVAS_DIM) {
      var dimFactor = Math.min(MAX_CANVAS_DIM / w, MAX_CANVAS_DIM / h);
      targetScale *= dimFactor;
    }
    var vp = pdfPage.getViewport({ scale: targetScale });
    if (vp.width * vp.height > MAX_CANVAS_PIXELS) {
      var areaFactor = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, vp.width * vp.height));
      targetScale *= areaFactor;
      vp = pdfPage.getViewport({ scale: targetScale });
    }

    var canvas = document.createElement('canvas');
    trackTempCanvas(canvas);
    try {
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));

      canvas.dir = 'ltr';
      var ctx = canvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;

      var jpegBlob = await canvasToBlob(canvas, 'image/jpeg', 0.93);
      var jpegBuf = await jpegBlob.arrayBuffer();
      return {
        jpegBytes: new Uint8Array(jpegBuf),
        ptWidth: baseVp.width,
        ptHeight: baseVp.height
      };
    } finally {
      releaseTempCanvas(canvas);
    }
  }

  async function rebuildSingleFileStructurally(fileRec, onPageStep, abortCheck) {
    var loadRes = await loadPdfLibTolerantly(fileRec.repairableBytes || fileRec.bytes, false);
    if (!loadRes.ok || !loadRes.doc) {
      return null; // Caller will fall back cleanly to Deep Visual Recovery
    }

    var srcDoc = loadRes.doc;
    var outDoc = await PDFDocument.create();
    var total = srcDoc.getPageCount();
    var copiedCount = 0;

    for (var i = 0; i < total; i++) {
      if (abortCheck && abortCheck()) throw new Error('USER_CANCELLED');
      try {
        var copiedPages = await outDoc.copyPages(srcDoc, [i]);
        if (copiedPages && copiedPages[0]) {
          outDoc.addPage(copiedPages[0]);
          copiedCount++;
        }
      } catch (_copyErr) {
        // Skip broken individual page without aborting whole document
      }
      if (typeof onPageStep === 'function') onPageStep(i + 1, Math.max(1, total));
      if ((i + 1) % 6 === 0) {
        await new Promise(function (r) { window.setTimeout(r, 0); });
      }
    }

    if (copiedCount <= 0) {
      return null; // Caller falls back to Deep Visual Recovery
    }

    stripMetadataAndBloat(outDoc, state.removeAnnots, state.cleanMeta);
    var outBytes = await outDoc.save({ useObjectStreams: true, addDefaultPage: false });
    return { bytes: outBytes, usedVisualFallback: false, recoveredCount: copiedCount };
  }

  async function rebuildSingleFileVisually(fileRec, onPageStep, abortCheck) {
    if (!fileRec.pdfjsDoc) {
      throw new Error('NO_PDFJS_DOC');
    }

    var outDoc = await PDFDocument.create();
    var totalPages = fileRec.pdfjsDoc.numPages || fileRec.totalPages || 0;
    var recoveredCount = 0;

    for (var p = 1; p <= totalPages; p++) {
      if (abortCheck && abortCheck()) throw new Error('USER_CANCELLED');
      try {
        var pdfPage = await fileRec.pdfjsDoc.getPage(p);
        var rendered = await renderRecoveredPageImage(pdfPage, state.dpi);
        var embedded = await outDoc.embedJpg(rendered.jpegBytes);
        var newPage = outDoc.addPage([rendered.ptWidth, rendered.ptHeight]);
        newPage.drawImage(embedded, {
          x: 0,
          y: 0,
          width: rendered.ptWidth,
          height: rendered.ptHeight
        });
        rendered.jpegBytes = null;
        recoveredCount++;
      } catch (_renderErr) {
        // Skip severely corrupted page stream gracefully
      }
      if (typeof onPageStep === 'function') onPageStep(p, Math.max(1, totalPages));
      if (p % 2 === 0) {
        await new Promise(function (r) { window.setTimeout(r, 0); });
      }
    }

    if (recoveredCount <= 0) {
      throw new Error('NO_RECOVERED_PAGES');
    }

    stripMetadataAndBloat(outDoc, state.removeAnnots, state.cleanMeta);
    var outBytes = await outDoc.save({ useObjectStreams: true, addDefaultPage: false });
    return { bytes: outBytes, usedVisualFallback: true, recoveredCount: recoveredCount };
  }

  /* ----- Export & Progress Control ----- */
  function setProgress(active, done, total, label) {
    if (!dom.progressBox) return;
    dom.progressBox.classList.toggle('hide', !active);
    if (!active) return;
    var pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    if (dom.progressText) dom.progressText.textContent = label || (pct + '%');
    if (dom.progressFill) dom.progressFill.style.width = pct + '%';
  }

  async function repairAndDownloadAll() {
    if (state.isBusy || !state.files.length) return;

    state.isBusy = true;
    state.isRepairing = true;
    state.cancelRequested = false;
    updateHistoryButtons();
    updateDynamicCounters();

    var totalPagesAll = Math.max(1, state.pages.length);
    var completedBeforeFile = 0;
    var results = [];
    var fallbackCount = 0;

    try {
      setProgress(true, 0, totalPagesAll, tr('prp_repairing_prefix', 'Rebuilding page') + ' 1 / ' + totalPagesAll);

      for (var fIdx = 0; fIdx < state.files.length; fIdx++) {
        if (state.cancelRequested) throw new Error('USER_CANCELLED');
        var fileRec = state.files[fIdx];
        var stepCb = function (pDone) {
          var cur = completedBeforeFile + pDone;
          setProgress(
            true,
            cur,
            totalPagesAll,
            tr('prp_repairing_prefix', 'Rebuilding page') + ' ' + cur + ' / ' + totalPagesAll
          );
        };
        var abortCb = function () { return state.cancelRequested; };

        var res = null;
        if (state.repairMode === 'structural') {
          res = await rebuildSingleFileStructurally(fileRec, stepCb, abortCb);
          if (!res) {
            res = await rebuildSingleFileVisually(fileRec, stepCb, abortCb);
            fallbackCount++;
          }
        } else {
          res = await rebuildSingleFileVisually(fileRec, stepCb, abortCb);
        }

        fileRec.measuredOutBytes = res.bytes.length;
        completedBeforeFile += (fileRec.totalPages || 1);
        results.push({ fileRec: fileRec, bytes: res.bytes });
      }

      syncFileListDom();
      syncDiagnosticCard();

      var outBase = sanitizeFilename(dom.inpOutName ? dom.inpOutName.value : '', state.files.length > 1 ? 'repaired-pdfs' : 'document-repaired');

      if (results.length === 1) {
        var blob = new Blob([results[0].bytes], { type: 'application/pdf' });
        downloadBlob(blob, outBase + '.pdf');
        if (fallbackCount > 0) {
          showToast(tr('prp_export_fallback_ok', 'Severe corruption repaired via Deep Visual Recovery!'), 'ok');
        } else {
          showToast(tr('prp_export_ok', 'Repaired PDF downloaded!'), 'ok');
        }
      } else {
        setProgress(true, totalPagesAll, totalPagesAll, tr('prp_packing_zip', 'Preparing repaired ZIP archive...'));
        var zip = new JSZip();
        var usedNames = new Set();

        for (var r = 0; r < results.length; r++) {
          var item = results[r];
          var base = sanitizeFilename(item.fileRec.name, 'document') + '-repaired';
          var candidate = base + '.pdf';
          var suffixNum = 2;
          while (usedNames.has(candidate.toLowerCase())) {
            candidate = base + '-' + suffixNum + '.pdf';
            suffixNum++;
          }
          usedNames.add(candidate.toLowerCase());
          zip.file(candidate, item.bytes);
        }

        var zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
        downloadBlob(zipBlob, outBase + '.zip');
        showToast(tr('prp_export_zip_ok', 'Repaired PDFs ZIP downloaded!'), 'ok');
      }
    } catch (err) {
      if (err && err.message === 'USER_CANCELLED') {
        showToast(tr('pdf_ic_cancelled', 'Cancelled.'), 'info');
      } else {
        console.error('PDF repair error:', err);
        showToast(tr('pdf_ms_export_err', 'Failed to build PDF file.'), 'err');
      }
    } finally {
      setProgress(false, 0, 1, '');
      state.isBusy = false;
      state.isRepairing = false;
      state.cancelRequested = false;
      updateHistoryButtons();
      updateDynamicCounters();
    }
  }

  /* ----- Full-Height Page Preview Modal (Unified 94vh) ----- */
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
  }

  function updateModalZoomControls() {
    var isFit = state.modalZoomMode === 'fit';
    if (dom.btnModalZoomFit) {
      dom.btnModalZoomFit.textContent = isFit
        ? tr('pdf_modal_fit', 'Fit')
        : (Math.round(state.modalZoom * 100) + '%');
      dom.btnModalZoomFit.classList.toggle('is-active', isFit);
    }
    if (dom.btnModalZoomOut) dom.btnModalZoomOut.disabled = state.modalZoom <= 0.75;
    if (dom.btnModalZoomIn) dom.btnModalZoomIn.disabled = state.modalZoom >= 5.0;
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
    var idx = getPageIndexByUid(uid);
    if (idx < 0 || !state.pages[idx].recoverable || !dom.modal) return;
    state.modalUid = uid;
    state.modalZoomMode = 'fit';
    state.modalZoom = 1;
    dom.modal.classList.add('is-open');
    updateModalZoomControls();
    renderModalPreview();
    updateDynamicCounters();
  }

  function closePreviewModal() {
    modalRenderSeq++;
    state.modalUid = null;
    state.modalZoomMode = 'fit';
    state.modalZoom = 1;
    if (dom.modalStage) {
      dom.modalStage.classList.remove('is-detail-zoom');
      dom.modalStage.style.width = '';
      dom.modalStage.style.height = '';
    }
    if (dom.modal) dom.modal.classList.remove('is-open');
    zeroCanvas(dom.modalCanvas);
  }

  function findNextRecoverableIndex(startIdx, delta) {
    var cur = startIdx + delta;
    while (cur >= 0 && cur < state.pages.length) {
      if (state.pages[cur].recoverable) return cur;
      cur += delta;
    }
    return -1;
  }

  function stepModal(delta) {
    if (state.modalUid === null || !state.pages.length) return;
    var curIdx = getPageIndexByUid(state.modalUid);
    if (curIdx < 0) return;
    var nextIdx = findNextRecoverableIndex(curIdx, delta);
    if (nextIdx < 0) return;
    zeroCanvas(dom.modalCanvas);
    state.modalUid = state.pages[nextIdx].uid;
    renderModalPreview();
    updateDynamicCounters();
  }

  async function renderModalPreview() {
    var uid = state.modalUid;
    var idx = getPageIndexByUid(uid);
    if (idx < 0) return;

    var seq = ++modalRenderSeq;
    var page = state.pages[idx];
    var fileRec = getFileById(page.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    if (dom.modalTitle) {
      dom.modalTitle.textContent = '#' + (idx + 1) + ' — ' + fileRec.name;
    }
    if (dom.modalCounter) {
      dom.modalCounter.textContent = (idx + 1) + ' / ' + state.pages.length;
    }
    if (dom.btnModalPrev) dom.btnModalPrev.disabled = findNextRecoverableIndex(idx, -1) < 0;
    if (dom.btnModalNext) dom.btnModalNext.disabled = findNextRecoverableIndex(idx, 1) < 0;

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(page.srcPageIndex + 1);
      if (seq !== modalRenderSeq) return;

      var baseVp = pdfPage.getViewport({ scale: 1 });
      var ar = Math.max(0.25, baseVp.width / Math.max(1, baseVp.height));
      state.modalAspectRatio = ar;
      if (dom.modalStage) {
        dom.modalStage.style.setProperty('--page-ar', ar.toFixed(4));
      }
      layoutModalStage();
      updateModalZoomControls();

      var targetScale = 2.2;
      var w = Math.round(baseVp.width * targetScale);
      var h = Math.round(baseVp.height * targetScale);
      if (w > 2400 || h > 2400) {
        targetScale *= Math.min(2400 / w, 2400 / h);
      }
      var vp = pdfPage.getViewport({ scale: Math.max(0.5, targetScale) });

      dom.modalCanvas.width = Math.max(1, Math.floor(vp.width));
      dom.modalCanvas.height = Math.max(1, Math.floor(vp.height));
      dom.modalCanvas.dir = 'ltr';
      var ctx = dom.modalCanvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dom.modalCanvas.width, dom.modalCanvas.height);

      await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;
    } catch (_err) {
      // Ignore canceled preview transitions
    }
  }

  /* ----- UI Controls & State Sync ----- */
  function setRepairMode(nextMode, skipHistory) {
    if (nextMode !== 'structural' && nextMode !== 'visual') nextMode = 'structural';
    if (state.repairMode === nextMode) return;
    if (!skipHistory && state.files.length) pushUndo();
    state.repairMode = nextMode;
    invalidateMeasuredSizes();
    syncControlsFromState();
    syncFileListDom();
    syncDiagnosticCard();
    updateDynamicCounters();
  }

  function setDpi(nextDpi, skipHistory) {
    var normalized = Number(nextDpi) === 150 ? 150 : 300;
    if (state.dpi === normalized) return;
    if (!skipHistory && state.files.length) pushUndo();
    state.dpi = normalized;
    invalidateMeasuredSizes();
    syncControlsFromState();
    syncFileListDom();
    syncDiagnosticCard();
  }

  function setGridZoom(level) {
    if (level !== 'sm' && level !== 'md' && level !== 'lg') level = 'md';
    state.gridZoom = level;
    safeStorageSet(ZOOM_STORAGE_KEY, level);

    if (dom.pageGrid) {
      dom.pageGrid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
      dom.pageGrid.classList.add('is-zoom-' + level);
    }

    if (dom.zoomSwitch) {
      var segs = dom.zoomSwitch.querySelectorAll('[data-zoom]');
      for (var i = 0; i < segs.length; i++) {
        segs[i].classList.toggle('is-active', segs[i].dataset.zoom === level);
      }
    }

    cardMap.forEach(function (rec) {
      rec.renderedKey = '';
    });
    if (state.pages.length) {
      requestScrollScan();
      scheduleBackgroundThumbFallback();
    }
  }

  function setMobileSheetOpen(open) {
    state.mobileSheetOpen = Boolean(open) && isMobileViewport();
    if (dom.dock) {
      dom.dock.classList.toggle('is-sheet-open', state.mobileSheetOpen);
    }
    if (dom.btnDockToggle) {
      dom.btnDockToggle.setAttribute('aria-expanded', state.mobileSheetOpen ? 'true' : 'false');
    }
  }

  function syncControlsFromState() {
    for (var i = 0; i < dom.modeBtns.length; i++) {
      var btn = dom.modeBtns[i];
      var active = btn.dataset.prpMode === state.repairMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    }

    if (dom.dpiBox) {
      dom.dpiBox.classList.toggle('hide', state.repairMode !== 'visual');
    }
    for (var j = 0; j < dom.dpiBtns.length; j++) {
      var dBtn = dom.dpiBtns[j];
      dBtn.classList.toggle('is-active', Number(dBtn.dataset.prpDpi) === state.dpi);
    }

    if (dom.chkRemoveAnnots) dom.chkRemoveAnnots.checked = Boolean(state.removeAnnots);
    if (dom.chkCleanMeta) dom.chkCleanMeta.checked = Boolean(state.cleanMeta);
  }

  function syncWorkspaceVisibility() {
    var hasPages = state.pages.length > 0;
    if (dom.dropzone) dom.dropzone.classList.toggle('hide', hasPages);
    if (dom.gridScroll) dom.gridScroll.classList.toggle('hide', !hasPages);
  }

  function updateHistoryButtons() {
    var canUndo = state.undoStack.length > 0 && !state.isBusy;
    var canRedo = state.redoStack.length > 0 && !state.isBusy;
    if (dom.btnUndo) dom.btnUndo.disabled = !canUndo;
    if (dom.btnRedo) dom.btnRedo.disabled = !canRedo;
    if (dom.mobUndo) dom.mobUndo.disabled = !canUndo;
    if (dom.inlineUndo) dom.inlineUndo.disabled = !canUndo;
  }

  function updateDynamicCounters() {
    var fCount = state.files.length;
    var pCount = state.pages.length;
    var totalBytes = getTotalOriginalBytes();

    var filesWord = isAr() ? 'ملفات' : (fCount === 1 ? 'file' : 'files');
    var pagesWord = isAr() ? 'صفحة' : (pCount === 1 ? 'page' : 'pages');
    if (dom.metaStats) {
      dom.metaStats.textContent = fCount + ' ' + filesWord + ' · ' + pCount + ' ' + pagesWord + ' · ' + formatBytes(totalBytes);
    }

    if (dom.btnClearAll) dom.btnClearAll.disabled = fCount === 0 || state.isBusy;

    var canExport = fCount > 0 && pCount > 0 && !state.isBusy;
    if (dom.btnDownload) dom.btnDownload.disabled = !canExport;
    if (dom.mobDownload) dom.mobDownload.disabled = !canExport;
    if (dom.topMobDownload) dom.topMobDownload.disabled = !canExport;

    var isBatch = fCount > 1;
    if (dom.outSuffix) {
      dom.outSuffix.textContent = isBatch ? '.zip' : '.pdf';
    }
    if (dom.ctaLabel) {
      dom.ctaLabel.textContent = isBatch
        ? tr('prp_export_zip_cta', 'Repair & Download ZIP')
        : tr('prp_export_cta', 'Repair & Download PDF');
    }

    if (dom.btnSheetClose) {
      var closeLbl = tr('pdf_ms_sheet_close', 'Close panel');
      dom.btnSheetClose.setAttribute('aria-label', closeLbl);
      dom.btnSheetClose.title = closeLbl;
    }

    if (dom.modal && dom.modal.classList.contains('is-open')) {
      updateModalZoomControls();
      layoutModalStage();
    }

    updateHistoryButtons();
  }

  /* ----- Event Wiring ----- */
  function bindEvents() {
    var openPicker = function () {
      if (!state.isBusy && dom.fileInput) dom.fileInput.click();
    };

    if (dom.btnAddFiles) dom.btnAddFiles.addEventListener('click', openPicker);
    if (dom.inlineAdd) dom.inlineAdd.addEventListener('click', openPicker);
    if (dom.mobAdd) dom.mobAdd.addEventListener('click', openPicker);
    if (dom.dropCard) {
      dom.dropCard.addEventListener('click', openPicker);
      dom.dropCard.addEventListener('keydown', function (e) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          openPicker();
        }
      });
    }

    if (dom.fileInput) {
      dom.fileInput.addEventListener('change', function (e) {
        if (e.target.files && e.target.files.length) {
          handleIncomingFiles(e.target.files);
        }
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
          handleIncomingFiles(e.dataTransfer.files);
        }
      });
    }

    if (dom.btnUndo) dom.btnUndo.addEventListener('click', performUndo);
    if (dom.inlineUndo) dom.inlineUndo.addEventListener('click', performUndo);
    if (dom.mobUndo) dom.mobUndo.addEventListener('click', performUndo);
    if (dom.btnRedo) dom.btnRedo.addEventListener('click', performRedo);
    if (dom.btnClearAll) dom.btnClearAll.addEventListener('click', clearWorkspace);

    if (dom.zoomSwitch) {
      dom.zoomSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-zoom]');
        if (btn) setGridZoom(btn.dataset.zoom);
      });
    }

    if (dom.btnDockToggle) {
      dom.btnDockToggle.addEventListener('click', function () {
        setMobileSheetOpen(!state.mobileSheetOpen);
      });
    }
    if (dom.btnSheetClose) {
      dom.btnSheetClose.addEventListener('click', function () {
        setMobileSheetOpen(false);
      });
    }

    for (var i = 0; i < dom.modeBtns.length; i++) {
      dom.modeBtns[i].addEventListener('click', function () {
        setRepairMode(this.dataset.prpMode, false);
      });
    }

    for (var j = 0; j < dom.dpiBtns.length; j++) {
      dom.dpiBtns[j].addEventListener('click', function () {
        setDpi(this.dataset.prpDpi, false);
      });
    }

    if (dom.chkRemoveAnnots) {
      dom.chkRemoveAnnots.addEventListener('change', function () {
        if (state.files.length) pushUndo();
        state.removeAnnots = Boolean(this.checked);
        invalidateMeasuredSizes();
        syncFileListDom();
        syncDiagnosticCard();
      });
    }

    if (dom.chkCleanMeta) {
      dom.chkCleanMeta.addEventListener('change', function () {
        if (state.files.length) pushUndo();
        state.cleanMeta = Boolean(this.checked);
        invalidateMeasuredSizes();
        syncFileListDom();
        syncDiagnosticCard();
      });
    }

    if (dom.inpOutName) {
      dom.inpOutName.addEventListener('input', function () {
        state.outNameEdited = true;
      });
    }

    if (dom.btnDownload) dom.btnDownload.addEventListener('click', repairAndDownloadAll);
    if (dom.mobDownload) dom.mobDownload.addEventListener('click', repairAndDownloadAll);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', repairAndDownloadAll);

    if (dom.btnCancel) {
      dom.btnCancel.addEventListener('click', function () {
        state.cancelRequested = true;
      });
    }

    // Preview Modal Controls
    if (dom.btnModalClose) dom.btnModalClose.addEventListener('click', closePreviewModal);
    if (dom.modal) {
      dom.modal.addEventListener('click', function (e) {
        if (e.target === dom.modal) closePreviewModal();
      });
    }
    if (dom.btnModalPrev) dom.btnModalPrev.addEventListener('click', function () { stepModal(-1); });
    if (dom.btnModalNext) dom.btnModalNext.addEventListener('click', function () { stepModal(1); });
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
    window.addEventListener('resize', function () {
      if (dom.modal && dom.modal.classList.contains('is-open')) {
        layoutModalStage();
      }
    });

    if (dom.gridScroll) dom.gridScroll.addEventListener('scroll', requestScrollScan, { passive: true });
    window.addEventListener('scroll', requestScrollScan, { passive: true });

    // Physical Keyboard Shortcuts via e.code (layout-independent EN/AR)
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      var isInput = tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable);

      if (e.code === 'Escape') {
        if (dom.modal && dom.modal.classList.contains('is-open')) {
          e.preventDefault();
          closePreviewModal();
          return;
        }
        if (state.mobileSheetOpen) {
          setMobileSheetOpen(false);
          return;
        }
      }

      if (dom.modal && dom.modal.classList.contains('is-open')) {
        if (e.code === 'ArrowLeft') {
          e.preventDefault();
          stepModal(isAr() ? 1 : -1);
          return;
        }
        if (e.code === 'ArrowRight') {
          e.preventDefault();
          stepModal(isAr() ? -1 : 1);
          return;
        }
      }

      var mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === 'KeyS') {
        if (state.files.length && !state.isBusy) {
          e.preventDefault();
          repairAndDownloadAll();
        }
        return;
      }

      if (isInput) return;

      if (mod && e.code === 'KeyZ' && !e.shiftKey) {
        e.preventDefault();
        performUndo();
        return;
      }
      if ((mod && e.code === 'KeyY') || (mod && e.shiftKey && e.code === 'KeyZ')) {
        e.preventDefault();
        performRedo();
        return;
      }

      if (!state.pages.length) return;

      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        var curIdx = state.focusedUid !== null ? getPageIndexByUid(state.focusedUid) : 0;
        if (curIdx < 0) curIdx = 0;
        var dir = e.code === 'ArrowRight' ? (isAr() ? -1 : 1) : (isAr() ? 1 : -1);
        var nextIdx = Math.max(0, Math.min(state.pages.length - 1, curIdx + dir));
        state.focusedUid = state.pages[nextIdx].uid;
        updateCardStates();
        var cardRec = cardMap.get(state.focusedUid);
        if (cardRec && cardRec.el && typeof cardRec.el.scrollIntoView === 'function') {
          cardRec.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      } else if (e.code === 'Space' || e.code === 'Enter') {
        var activeEl = document.activeElement;
        if (activeEl && activeEl.tagName && activeEl.tagName.toLowerCase() === 'button') return;
        e.preventDefault();
        var previewTarget = state.focusedUid !== null ? state.focusedUid : state.pages[0].uid;
        openPreviewModal(previewTarget);
      }
    });

    window.addEventListener('imgsfix:langchange', function () {
      updateCardStates();
      syncFileListDom();
      syncDiagnosticCard();
      updateDynamicCounters();
    });

    window.addEventListener('beforeunload', function () {
      modalRenderSeq++;
      cleanupAllCanvases();
      cleanupAllBlobUrls();
      for (var i = 0; i < state.files.length; i++) {
        var f = state.files[i];
        if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
          try { f.pdfjsDoc.destroy(); } catch (_e) {}
        }
        f.bytes = null;
        f.repairableBytes = null;
      }
    });
  }

  /* ----- Init ----- */
  setGridZoom(state.gridZoom);
  syncControlsFromState();
  syncWorkspaceVisibility();
  updateDynamicCounters();
  bindEvents();
}());
