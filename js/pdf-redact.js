import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_PDF_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB workspace guard
  var MAX_CANVAS_PIXELS = 64000000;            // 64 MP safety clamp
  var EXPORT_DPI_SCALE = 300 / 72;             // 300 DPI crisp print clarity (~4.1667x PDF points)
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 210, md: 280, lg: 380 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_prd_zoom';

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

  function isAr() {
    var a = api();
    return a ? a.lang === 'ar' : document.documentElement.lang === 'ar';
  }

  function isMobileViewport() {
    return window.innerWidth <= 1024;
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
    var base = String(raw || fallback || 'document-redacted')
      .replace(/\.pdf$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/\.\.+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'document-redacted';
  }

  function validateHexColor(raw, fallback) {
    var val = String(raw || '').trim();
    return /^#[0-9a-f]{6}$/i.test(val) ? val.toLowerCase() : (fallback || '#000000');
  }

  function containsArabicChars(text) {
    return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(String(text || ''));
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

  function hasPdfHeader(uint8) {
    if (!uint8 || uint8.length < 5) return false;
    var limit = Math.min(1024, uint8.length - 5);
    for (var i = 0; i <= limit; i++) {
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

  function createSvgIcon(pathDefs, size) {
    var s = size || 16;
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(s));
    svg.setAttribute('height', String(s));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.1');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < pathDefs.length; i++) {
      var def = pathDefs[i];
      var el = document.createElementNS(SVG_NS, def[0]);
      var attrs = def[1];
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) {
          el.setAttribute(k, attrs[k]);
        }
      }
      svg.appendChild(el);
    }
    return svg;
  }

  var ICONS = {
    zoom: [
      ['circle', { cx: '11', cy: '11', r: '7' }],
      ['path', { d: 'm21 21-4.35-4.35' }],
      ['path', { d: 'M11 8v6' }],
      ['path', { d: 'M8 11h6' }]
    ]
  };

  /* ----- DOM References ----- */
  var dom = {
    fileInput: document.getElementById('prdFileInput'),
    btnAddFiles: document.getElementById('btnPrdAddFiles'),
    btnUndo: document.getElementById('btnPrdUndo'),
    btnRedo: document.getElementById('btnPrdRedo'),
    inlineAdd: document.getElementById('btnPrdInlineAdd'),
    inlineUndo: document.getElementById('btnPrdInlineUndo'),
    btnClearAll: document.getElementById('btnPrdClearAll'),
    redactionsBadge: document.getElementById('prdRedactionsBadge'),
    metaStats: document.getElementById('prdMetaStats'),
    viewSwitch: document.getElementById('prdViewSwitch'),
    stageSubbar: document.getElementById('prdStageSubbar'),
    stageNavBox: document.getElementById('prdStageNavBox'),
    btnStagePrev: document.getElementById('btnPrdStagePrev'),
    pageCounter: document.getElementById('prdPageCounter'),
    btnStageNext: document.getElementById('btnPrdStageNext'),
    btnStageZoomOut: document.getElementById('btnPrdStageZoomOut'),
    zoomReadout: document.getElementById('prdZoomReadout'),
    btnStageZoomIn: document.getElementById('btnPrdStageZoomIn'),
    btnStagePreview: document.getElementById('btnPrdStagePreview'),
    gridZoomBox: document.getElementById('prdGridZoomBox'),
    gridZoomSwitch: document.getElementById('prdGridZoomSwitch'),
    drawHint: document.getElementById('prdDrawHint'),

    stageDrop: document.getElementById('prdStageDrop'),
    dropzone: document.getElementById('prdDropzone'),
    dropCard: document.getElementById('prdDropCard'),
    stageScroll: document.getElementById('prdStageScroll'),
    activePageWrap: document.getElementById('prdActivePageWrap'),
    activePdfCanvas: document.getElementById('prdActivePdfCanvas'),
    boxesLayer: document.getElementById('prdBoxesLayer'),
    drawDraft: document.getElementById('prdDrawDraft'),
    gridScroll: document.getElementById('prdGridScroll'),
    grid: document.getElementById('prdPageGrid'),

    dock: document.getElementById('prdDock'),
    tabBtns: document.querySelectorAll('[data-prd-tab]'),
    tabPanes: document.querySelectorAll('[data-prd-pane]'),
    tabListCount: document.getElementById('prdTabListCount'),
    sheetTitle: document.getElementById('prdSheetTitle'),
    btnSheetClose: document.getElementById('btnPrdSheetClose'),
    topMobDownload: document.getElementById('btnPrdTopMobDownload'),

    fillSwatches: document.querySelectorAll('[data-prd-fswatch]'),
    inpFillColor: document.getElementById('inpPrdFillColor'),
    btnFillRainbow: document.getElementById('btnPrdFillRainbow'),
    fillHex: document.getElementById('prdFillHex'),

    chkLabelEnabled: document.getElementById('chkPrdLabelEnabled'),
    labelBox: document.getElementById('prdLabelBox'),
    inpLabelText: document.getElementById('inpPrdLabelText'),
    labelPresets: document.querySelectorAll('[data-prd-preset]'),
    labelSwatches: document.querySelectorAll('[data-prd-lswatch]'),
    inpLabelColor: document.getElementById('inpPrdLabelColor'),
    btnLabelRainbow: document.getElementById('btnPrdLabelRainbow'),
    labelHex: document.getElementById('prdLabelHex'),

    btnRepeatAll: document.getElementById('btnPrdRepeatAll'),
    chkSelectedOnly: document.getElementById('chkPrdSelectedOnly'),
    pageScopeBox: document.getElementById('prdPageScopeBox'),
    btnSelAll: document.getElementById('btnPrdSelAll'),
    btnSelNone: document.getElementById('btnPrdSelNone'),
    btnSelOdd: document.getElementById('btnPrdSelOdd'),
    btnSelEven: document.getElementById('btnPrdSelEven'),
    inpCustomRange: document.getElementById('inpPrdCustomRange'),
    rangeHint: document.getElementById('prdRangeHint'),

    listTotalTag: document.getElementById('prdListTotalTag'),
    listEmpty: document.getElementById('prdListEmpty'),
    boxList: document.getElementById('prdBoxList'),

    inpOutName: document.getElementById('inpPrdOutName'),
    progressBox: document.getElementById('prdProgressBox'),
    progressText: document.getElementById('prdProgressText'),
    progressFill: document.getElementById('prdProgressFill'),
    btnCancel: document.getElementById('btnPrdCancel'),
    btnExport: document.getElementById('btnPrdExport'),
    ctaLabel: document.getElementById('prdCtaLabel'),

    mobAdd: document.getElementById('btnPrdMobAdd'),
    mobUndo: document.getElementById('btnPrdMobUndo'),
    mobDownload: document.getElementById('btnPrdMobDownload'),

    modal: document.getElementById('prdPreviewModal'),
    modalTitle: document.getElementById('prdModalTitle'),
    modalBody: document.getElementById('prdModalBody'),
    modalStage: document.getElementById('prdModalStage'),
    modalCanvas: document.getElementById('prdModalCanvas'),
    modalBoxesLayer: document.getElementById('prdModalBoxesLayer'),
    modalDrawDraft: document.getElementById('prdModalDrawDraft'),
    btnModalZoomOut: document.getElementById('btnPrdModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPrdModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPrdModalZoomIn'),
    btnModalClose: document.getElementById('btnPrdModalClose'),
    btnModalPrev: document.getElementById('btnPrdModalPrev'),
    btnModalNext: document.getElementById('btnPrdModalNext'),
    modalCounter: document.getElementById('prdModalCounter')
  };

  /* ----- Application State ----- */
  var savedGridZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  var initialGridZoom = (savedGridZoom === 'sm' || savedGridZoom === 'md' || savedGridZoom === 'lg') ? savedGridZoom : 'md';

  var state = {
    files: [],
    pages: [],
    redactions: [], // { uid, pageUid, xPct, yPct, wPct, hPct, fillColor, labelEnabled, labelText, labelColor }
    selectedUids: new Set(), // Manually selected page Uids when applySelectedOnly is enabled
    applySelectedOnly: false,
    activePageIdx: 0,
    selectedBoxId: null,
    view: 'stage',       // 'stage' | 'grid'
    activeTab: 'style',  // 'style' | 'list'
    stageZoom: 1,        // 0.6 to 3.0
    gridZoom: initialGridZoom,
    mobileSheetOpen: false,
    style: {
      fillColor: '#000000',
      labelEnabled: false,
      labelText: '[ REDACTED ]',
      labelColor: '#ffffff'
    },
    undoStack: [],
    redoStack: [],
    isBusy: false,
    isExporting: false,
    cancelExportRequested: false,
    modalUid: null,
    modalZoomMode: 'fit', // 'fit' | 'custom'
    modalZoom: 1,         // 0.75 .. 2.00
    modalAspectRatio: 0.707
  };

  var nextFileId = 1;
  var nextPageUid = 1;
  var nextBoxUid = 1;

  var fileMap = new Map();
  var cardMap = new Map();
  var boxDomMap = new Map();
  var modalBoxDomMap = new Map();
  var temporaryCanvases = new Set();

  var activeStageRenderTask = null;
  var activeStageRenderSeq = 0;
  var modalRenderTask = null;
  var activeThumbRenders = 0;
  var thumbQueue = [];
  var thumbQueuedSet = new Set();
  var bgFallbackTimer = null;
  var scrollScanRaf = 0;
  var gridOverlayRaf = 0;
  var isRangeEditing = false;

  /* ----- Lookups & Helpers ----- */
  function getFileById(fileId) {
    return fileMap.get(fileId) || null;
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

  function getBoxByUid(uid) {
    if (uid === null || uid === undefined) return null;
    for (var i = 0; i < state.redactions.length; i++) {
      if (state.redactions[i].uid === uid) return state.redactions[i];
    }
    return null;
  }

  function getRedactionsForPage(pageUid) {
    var list = [];
    for (var i = 0; i < state.redactions.length; i++) {
      if (state.redactions[i].pageUid === pageUid) list.push(state.redactions[i]);
    }
    return list;
  }

  function getTargetRedactionsCount() {
    if (!state.applySelectedOnly) return state.redactions.length;
    var count = 0;
    for (var i = 0; i < state.redactions.length; i++) {
      if (state.selectedUids.has(state.redactions[i].pageUid)) count++;
    }
    return count;
  }

  function getTotalPdfBytes() {
    var sum = 0;
    for (var i = 0; i < state.files.length; i++) {
      sum += state.files[i].size || 0;
    }
    return sum;
  }

  function updateDefaultOutputFilename() {
    if (!dom.inpOutName) return;
    if (!state.files.length) {
      dom.inpOutName.value = 'document-redacted';
      return;
    }
    var first = state.files[0].name || 'document.pdf';
    var base = sanitizeFilename(first.replace(/\.pdf$/i, '') + '-redacted', 'document-redacted');
    dom.inpOutName.value = base;
  }

  /* ----- Undo / Redo Snapshots ----- */
  function cloneRedaction(b) {
    return {
      uid: b.uid,
      pageUid: b.pageUid,
      xPct: b.xPct,
      yPct: b.yPct,
      wPct: b.wPct,
      hPct: b.hPct,
      fillColor: b.fillColor,
      labelEnabled: Boolean(b.labelEnabled),
      labelText: String(b.labelText || ''),
      labelColor: b.labelColor
    };
  }

  function takeSnapshot() {
    return {
      redactions: state.redactions.map(cloneRedaction),
      selectedUids: Array.from(state.selectedUids),
      applySelectedOnly: Boolean(state.applySelectedOnly),
      activePageIdx: state.activePageIdx,
      selectedBoxId: state.selectedBoxId,
      style: {
        fillColor: state.style.fillColor,
        labelEnabled: state.style.labelEnabled,
        labelText: state.style.labelText,
        labelColor: state.style.labelColor
      }
    };
  }

  function restoreSnapshot(snap) {
    if (!snap) return;
    state.redactions = (snap.redactions || []).map(cloneRedaction);
    state.selectedUids = new Set(snap.selectedUids || []);
    state.applySelectedOnly = Boolean(snap.applySelectedOnly);
    state.activePageIdx = Math.max(0, Math.min(Math.max(0, state.pages.length - 1), Number(snap.activePageIdx) || 0));
    state.selectedBoxId = snap.selectedBoxId !== undefined ? snap.selectedBoxId : null;
    if (snap.style) {
      state.style.fillColor = validateHexColor(snap.style.fillColor, '#000000');
      state.style.labelEnabled = Boolean(snap.style.labelEnabled);
      state.style.labelText = String(snap.style.labelText || '[ REDACTED ]');
      state.style.labelColor = validateHexColor(snap.style.labelColor, '#ffffff');
    }
    syncControlsFromState();
    syncRangeFromSelection();
    renderActiveStage();
    renderModalBoxes();
    renderRedactionsList();
    updateCardStates();
    scheduleGridOverlayRedraw();
    updateDynamicCounters();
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
    restoreSnapshot(prev);
  }

  function redo() {
    if (!state.redoStack.length || state.isBusy) return;
    state.undoStack.push(takeSnapshot());
    var next = state.redoStack.pop();
    restoreSnapshot(next);
  }

  /* ----- Resource Cleanup ----- */
  function releaseCardResources(rec) {
    if (!rec) return;
    if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
      try { rec.renderTask.cancel(); } catch (_e) {}
      rec.renderTask = null;
    }
    if (thumbObserver && rec.wrap) {
      try { thumbObserver.unobserve(rec.wrap); } catch (_e2) {}
    }
    zeroCanvas(rec.canvas);
    zeroCanvas(rec.overlayCanvas);
    if (rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
  }

  function cleanupTempCanvases() {
    temporaryCanvases.forEach(zeroCanvas);
    temporaryCanvases.clear();
  }

  function clearWorkspace() {
    if (state.isBusy) return;
    if (window.imgsfix && window.imgsfix.clearWorkspaceNotice) window.imgsfix.clearWorkspaceNotice();
    closePreviewModal();
    if (activeStageRenderTask && typeof activeStageRenderTask.cancel === 'function') {
      try { activeStageRenderTask.cancel(); } catch (_e) {}
      activeStageRenderTask = null;
    }
    zeroCanvas(dom.activePdfCanvas);
    clearBoxesLayer();

    thumbQueue.length = 0;
    thumbQueuedSet.clear();
    if (bgFallbackTimer) {
      clearTimeout(bgFallbackTimer);
      bgFallbackTimer = null;
    }

    cardMap.forEach(releaseCardResources);
    cardMap.clear();
    dom.grid.textContent = '';

    for (var i = 0; i < state.files.length; i++) {
      var f = state.files[i];
      if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
        try { f.pdfjsDoc.destroy(); } catch (_e2) {}
      }
      f.bytes = null;
    }

    fileMap.clear();
    state.files = [];
    state.pages = [];
    state.redactions = [];
    state.selectedUids.clear();
    state.activePageIdx = 0;
    state.selectedBoxId = null;
    state.undoStack = [];
    state.redoStack = [];
    nextFileId = 1;
    nextPageUid = 1;
    nextBoxUid = 1;

    cleanupTempCanvases();
    revokeAllObjectUrls();
    updateDefaultOutputFilename();
    syncControlsFromState();
    syncWorkspaceVisibility();
    renderRedactionsList();
    updateDynamicCounters();
  }

  /* ----- Add & Validate PDF Files ----- */
  async function addPdfFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    setBusy(true);

    var addedPages = 0;
    var runningBytes = getTotalPdfBytes();

    try {
      for (var i = 0; i < fileList.length; i++) {
        var file = fileList[i];
        var isPdfMime = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
        if (!isPdfMime) {
          showToast(tr('pdf_ms_err_type', 'Unsupported file type. Please choose PDF files only.'), 'err');
          continue;
        }
        if (runningBytes + file.size > MAX_PDF_TOTAL_BYTES) {
          showToast(tr('pdf_ms_err_size', 'Cannot add this file because it exceeds the maximum browser workspace limit (100 MB total).'), 'err');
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

        var fileRec = {
          id: fileId,
          fileNum: fileId,
          name: cleanName,
          size: file.size,
          bytes: bytes,
          pdfjsDoc: pdfjsDoc,
          color: color,
          pageCount: numPages
        };
        state.files.push(fileRec);
        fileMap.set(fileId, fileRec);
        runningBytes += file.size;

        for (var p = 0; p < numPages; p++) {
          var uid = nextPageUid++;
          state.pages.push({
            uid: uid,
            fileId: fileId,
            srcPageIndex: p,
            fileNum: fileId,
            fileName: cleanName,
            color: color,
            aspectRatio: 0.707
          });
          state.selectedUids.add(uid);
          addedPages++;
        }
      }

      if (addedPages > 0) {
        updateDefaultOutputFilename();
        showToast(addedPages + ' ' + tr('pdf_ms_pages_added', 'page(s) loaded safely in your browser.'), 'ok');
      }
    } finally {
      if (dom.fileInput) dom.fileInput.value = '';
      setBusy(false);
      syncWorkspaceVisibility();
      syncGridDom();
      syncRangeFromSelection();
      renderActiveStage();
      renderRedactionsList();
      updateDynamicCounters();
    }
  }

  /* ----- Drawing Overlay Helpers (Live Stage, Card Thumbnails, Modal & Export) ----- */
  function paintRedactionOverlayToCanvas(canvas, pageUid, viewW, viewH) {
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var boxes = getRedactionsForPage(pageUid);
    if (!boxes.length) return;

    var scaleX = canvas.width / Math.max(1, viewW);
    var scaleY = canvas.height / Math.max(1, viewH);

    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      var rx = b.xPct * viewW * scaleX;
      var ry = b.yPct * viewH * scaleY;
      var rw = b.wPct * viewW * scaleX;
      var rh = b.hPct * viewH * scaleY;
      burnSingleRedactionBox(ctx, b, rx, ry, rw, rh);
    }
  }

  function burnSingleRedactionBox(ctx, box, rx, ry, rw, rh) {
    ctx.save();
    ctx.fillStyle = validateHexColor(box.fillColor, '#000000');
    ctx.fillRect(rx, ry, rw, rh);

    if (box.labelEnabled) {
      var txt = String(box.labelText || '').trim();
      if (txt) {
        var fontSize = Math.max(7, Math.min(rh * 0.56, rw * 0.24));
        var isArabicTxt = containsArabicChars(txt);
        var family = isArabicTxt ? '"Cairo", system-ui, sans-serif' : 'system-ui, -apple-system, sans-serif';
        ctx.font = '800 ' + fontSize.toFixed(1) + 'px ' + family;
        var measured = ctx.measureText(txt).width;
        if (measured > rw * 0.88 && measured > 0) {
          fontSize = Math.max(5, fontSize * ((rw * 0.88) / measured));
          ctx.font = '800 ' + fontSize.toFixed(1) + 'px ' + family;
        }
        ctx.fillStyle = validateHexColor(box.labelColor, '#ffffff');
        ctx.direction = isArabicTxt ? 'rtl' : 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, rx + rw * 0.5, ry + rh * 0.52);
      }
    }
    ctx.restore();
  }

  /* ----- View A: Interactive Redaction Stage ----- */
  function clearBoxesLayer() {
    boxDomMap.clear();
    if (dom.boxesLayer) dom.boxesLayer.textContent = '';
  }

  function computeFittedStageWidth(aspectRatio) {
    var scrollEl = dom.stageScroll;
    if (!scrollEl) return 640;
    var ar = Math.max(0.25, aspectRatio);
    var availW = Math.max(260, scrollEl.clientWidth - 44);
    var availH = Math.max(260, scrollEl.clientHeight - 44);
    var fitByH = availH * ar;
    var baseFit = isMobileViewport() ? Math.min(availW, 680) : Math.min(availW, fitByH, 760);
    return Math.max(220, Math.round(baseFit * state.stageZoom));
  }

  async function renderActiveStage() {
    var page = getActivePage();
    if (!page || state.view !== 'stage') {
      if (!page) {
        zeroCanvas(dom.activePdfCanvas);
        clearBoxesLayer();
      }
      return;
    }

    var fileRec = getFileById(page.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    var seq = ++activeStageRenderSeq;
    if (activeStageRenderTask && typeof activeStageRenderTask.cancel === 'function') {
      try { activeStageRenderTask.cancel(); } catch (_e) {}
      activeStageRenderTask = null;
    }

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(page.srcPageIndex + 1);
      if (seq !== activeStageRenderSeq) return;

      var baseVp = pdfPage.getViewport({ scale: 1 });
      var ar = Math.max(0.2, baseVp.width / Math.max(1, baseVp.height));
      page.aspectRatio = ar;

      var cssW = computeFittedStageWidth(ar);
      dom.activePageWrap.style.setProperty('--stage-w', cssW + 'px');
      dom.activePageWrap.style.setProperty('--page-ar', ar.toFixed(4));

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var targetScale = (cssW * dpr) / Math.max(1, baseVp.width);
      var viewport = pdfPage.getViewport({ scale: Math.max(0.4, targetScale) });
      if (viewport.width * viewport.height > 16000000) {
        targetScale *= Math.sqrt(16000000 / Math.max(1, viewport.width * viewport.height));
        viewport = pdfPage.getViewport({ scale: targetScale });
      }

      dom.activePdfCanvas.width = Math.max(1, Math.floor(viewport.width));
      dom.activePdfCanvas.height = Math.max(1, Math.floor(viewport.height));
      dom.activePdfCanvas.dir = 'ltr';
      var ctx = dom.activePdfCanvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dom.activePdfCanvas.width, dom.activePdfCanvas.height);

      activeStageRenderTask = pdfPage.render({ canvasContext: ctx, viewport: viewport });
      await activeStageRenderTask.promise;
      activeStageRenderTask = null;
      if (seq !== activeStageRenderSeq) return;

      renderStageBoxes();
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Stage render error:', err);
      }
    }
  }

  function clearModalBoxesLayer() {
    modalBoxDomMap.clear();
    if (dom.modalBoxesLayer) dom.modalBoxesLayer.textContent = '';
  }

  function applyBoxStyles(el, labelEl, box, surfaceEl) {
    el.style.left = (box.xPct * 100).toFixed(4) + '%';
    el.style.top = (box.yPct * 100).toFixed(4) + '%';
    el.style.width = (box.wPct * 100).toFixed(4) + '%';
    el.style.height = (box.hPct * 100).toFixed(4) + '%';
    el.style.backgroundColor = validateHexColor(box.fillColor, '#000000');
    el.classList.toggle('is-selected', state.selectedBoxId === box.uid);

    if (labelEl) {
      var showLbl = Boolean(box.labelEnabled && String(box.labelText || '').trim());
      labelEl.style.display = showLbl ? 'block' : 'none';
      if (showLbl) {
        var txt = String(box.labelText || '').trim();
        labelEl.textContent = txt;
        labelEl.style.color = validateHexColor(box.labelColor, '#ffffff');
        labelEl.setAttribute('dir', containsArabicChars(txt) ? 'rtl' : 'ltr');
        var host = surfaceEl || dom.activePageWrap;
        var boxPxW = (host ? host.clientWidth : 600) * box.wPct;
        var boxPxH = (host ? host.clientHeight : 800) * box.hPct;
        var fs = Math.max(8, Math.min(boxPxH * 0.56, boxPxW * 0.16, 22));
        labelEl.style.fontSize = fs.toFixed(1) + 'px';
      }
    }
  }

  function createStageBoxDom(box, surfaceEl, targetMap) {
    var el = document.createElement('div');
    el.className = 'prd-redaction-box';
    el.dataset.boxUid = String(box.uid);

    var labelEl = document.createElement('span');
    labelEl.className = 'prd-box-label';
    el.appendChild(labelEl);

    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'prd-box-del-btn';
    delBtn.setAttribute('aria-label', tr('psg_del_btn', 'Delete'));
    delBtn.textContent = '×';
    delBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    delBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      deleteBoxByUid(box.uid);
    });
    el.appendChild(delBtn);

    var corners = ['nw', 'ne', 'sw', 'se'];
    for (var c = 0; c < corners.length; c++) {
      var handle = document.createElement('span');
      handle.className = 'prd-resize-handle is-' + corners[c];
      handle.dataset.corner = corners[c];
      el.appendChild(handle);
    }

    el.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      var handleEl = e.target.closest('.prd-resize-handle');
      var mode = handleEl ? 'resize' : 'drag';
      var corner = handleEl ? handleEl.dataset.corner : '';
      startBoxPointerTransform(e, box.uid, mode, corner, surfaceEl, targetMap);
    });

    return { el: el, labelEl: labelEl };
  }

  function renderBoxesIntoTarget(pageUid, layerEl, targetMap, surfaceEl) {
    if (!pageUid || !layerEl) {
      targetMap.clear();
      if (layerEl) layerEl.textContent = '';
      return;
    }

    var pageBoxes = getRedactionsForPage(pageUid);
    var activeSet = new Set();

    for (var i = 0; i < pageBoxes.length; i++) {
      var box = pageBoxes[i];
      activeSet.add(box.uid);
      var rec = targetMap.get(box.uid);
      if (!rec) {
        rec = createStageBoxDom(box, surfaceEl, targetMap);
        targetMap.set(box.uid, rec);
        layerEl.appendChild(rec.el);
      }
      applyBoxStyles(rec.el, rec.labelEl, box, surfaceEl);
    }

    targetMap.forEach(function (rec, uid) {
      if (!activeSet.has(uid)) {
        if (rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
        targetMap.delete(uid);
      }
    });
  }

  function renderStageBoxes() {
    var page = getActivePage();
    if (!page || !dom.boxesLayer) {
      clearBoxesLayer();
      return;
    }
    renderBoxesIntoTarget(page.uid, dom.boxesLayer, boxDomMap, dom.activePageWrap);
  }

  function renderModalBoxes() {
    if (!dom.modal || !dom.modal.classList.contains('is-open') || state.modalUid === null) {
      clearModalBoxesLayer();
      return;
    }
    renderBoxesIntoTarget(state.modalUid, dom.modalBoxesLayer, modalBoxDomMap, dom.modalStage);
  }

  function startBoxPointerTransform(startEvent, boxUid, mode, corner, surfaceEl, primaryMap) {
    var surface = surfaceEl || dom.activePageWrap;
    var activeMap = primaryMap || boxDomMap;
    var box = getBoxByUid(boxUid);
    if (!box || !surface) return;
    startEvent.preventDefault();
    startEvent.stopPropagation();

    selectRedactionBox(boxUid);

    var stageRect = surface.getBoundingClientRect();
    var stageW = Math.max(80, stageRect.width);
    var stageH = Math.max(80, stageRect.height);

    var startX = startEvent.clientX;
    var startY = startEvent.clientY;
    var initX = box.xPct;
    var initY = box.yPct;
    var initW = box.wPct;
    var initH = box.hPct;
    var beforeSnap = takeSnapshot();
    var changed = false;

    var rec = activeMap.get(boxUid);
    var targetEl = rec ? rec.el : null;
    if (targetEl && typeof targetEl.setPointerCapture === 'function') {
      try { targetEl.setPointerCapture(startEvent.pointerId); } catch (_e) {}
    }

    function onMove(ev) {
      var dxPct = (ev.clientX - startX) / stageW;
      var dyPct = (ev.clientY - startY) / stageH;
      if (Math.abs(dxPct) > 0.001 || Math.abs(dyPct) > 0.001) changed = true;

      if (mode === 'drag') {
        box.xPct = Math.max(0, Math.min(1 - initW, initX + dxPct));
        box.yPct = Math.max(0, Math.min(1 - initH, initY + dyPct));
      } else {
        var minW = 0.015;
        var minH = 0.012;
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
        box.xPct = nextX;
        box.yPct = nextY;
        box.wPct = nextW;
        box.hPct = nextH;
      }

      var stageRec = boxDomMap.get(boxUid);
      if (stageRec) applyBoxStyles(stageRec.el, stageRec.labelEl, box, dom.activePageWrap);
      var modalRec = modalBoxDomMap.get(boxUid);
      if (modalRec) applyBoxStyles(modalRec.el, modalRec.labelEl, box, dom.modalStage);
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
        renderRedactionsList();
        scheduleGridOverlayRedraw();
      }
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  }

  function startDrawNewBox(startEvent, targetPageUid, surfaceEl, draftEl) {
    var pageUid = targetPageUid;
    if (pageUid === undefined || pageUid === null) {
      var actPage = getActivePage();
      pageUid = actPage ? actPage.uid : null;
    }
    var surface = surfaceEl || dom.activePageWrap;
    var draft = draftEl || dom.drawDraft;
    if (!pageUid || !surface || !draft || state.isBusy) return;
    if (startEvent.button !== 0 && startEvent.pointerType === 'mouse') return;

    startEvent.preventDefault();
    var rect = surface.getBoundingClientRect();
    var stageW = Math.max(80, rect.width);
    var stageH = Math.max(80, rect.height);

    var originX = Math.max(0, Math.min(1, (startEvent.clientX - rect.left) / stageW));
    var originY = Math.max(0, Math.min(1, (startEvent.clientY - rect.top) / stageH));

    var curX = originX;
    var curY = originY;
    var movedEnough = false;

    if (typeof surface.setPointerCapture === 'function') {
      try { surface.setPointerCapture(startEvent.pointerId); } catch (_e) {}
    }

    draft.classList.remove('hide');
    draft.style.backgroundColor = validateHexColor(state.style.fillColor, '#000000');
    draft.style.opacity = '0.78';
    draft.style.left = (originX * 100) + '%';
    draft.style.top = (originY * 100) + '%';
    draft.style.width = '0%';
    draft.style.height = '0%';

    function updateDraft(ev) {
      curX = Math.max(0, Math.min(1, (ev.clientX - rect.left) / stageW));
      curY = Math.max(0, Math.min(1, (ev.clientY - rect.top) / stageH));
      var x = Math.min(originX, curX);
      var y = Math.min(originY, curY);
      var w = Math.abs(curX - originX);
      var h = Math.abs(curY - originY);
      if (w * stageW >= 8 && h * stageH >= 8) movedEnough = true;
      draft.style.left = (x * 100).toFixed(4) + '%';
      draft.style.top = (y * 100).toFixed(4) + '%';
      draft.style.width = (w * 100).toFixed(4) + '%';
      draft.style.height = (h * 100).toFixed(4) + '%';
    }

    function finishDraw() {
      window.removeEventListener('pointermove', updateDraft);
      window.removeEventListener('pointerup', finishDraw);
      window.removeEventListener('pointercancel', finishDraw);
      if (typeof surface.releasePointerCapture === 'function') {
        try { surface.releasePointerCapture(startEvent.pointerId); } catch (_e) {}
      }
      draft.classList.add('hide');

      var x = Math.min(originX, curX);
      var y = Math.min(originY, curY);
      var w = Math.abs(curX - originX);
      var h = Math.abs(curY - originY);

      if (!movedEnough || w < 0.012 || h < 0.01) {
        if (state.selectedBoxId !== null) {
          state.selectedBoxId = null;
          renderStageBoxes();
          renderModalBoxes();
          renderRedactionsList();
          updateDynamicCounters();
        }
        return;
      }

      pushUndo();
      var newBox = {
        uid: nextBoxUid++,
        pageUid: pageUid,
        xPct: x,
        yPct: y,
        wPct: w,
        hPct: h,
        fillColor: state.style.fillColor,
        labelEnabled: state.style.labelEnabled,
        labelText: state.style.labelText,
        labelColor: state.style.labelColor
      };
      state.redactions.push(newBox);
      state.selectedBoxId = newBox.uid;
      renderStageBoxes();
      renderModalBoxes();
      renderRedactionsList();
      updateCardStates();
      scheduleGridOverlayRedraw();
      updateDynamicCounters();
    }

    window.addEventListener('pointermove', updateDraft);
    window.addEventListener('pointerup', finishDraw);
    window.addEventListener('pointercancel', finishDraw);
  }

  function selectRedactionBox(uid) {
    state.selectedBoxId = uid;
    var box = getBoxByUid(uid);
    if (box) {
      state.style.fillColor = validateHexColor(box.fillColor, '#000000');
      state.style.labelEnabled = Boolean(box.labelEnabled);
      state.style.labelText = String(box.labelText || '[ REDACTED ]');
      state.style.labelColor = validateHexColor(box.labelColor, '#ffffff');
      syncControlsFromState();
    }
    renderStageBoxes();
    renderModalBoxes();
    renderRedactionsList();
    updateDynamicCounters();
  }

  function deleteBoxByUid(uid) {
    var idx = -1;
    for (var i = 0; i < state.redactions.length; i++) {
      if (state.redactions[i].uid === uid) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return;
    pushUndo();
    state.redactions.splice(idx, 1);
    if (state.selectedBoxId === uid) state.selectedBoxId = null;
    renderStageBoxes();
    renderModalBoxes();
    renderRedactionsList();
    updateCardStates();
    scheduleGridOverlayRedraw();
    updateDynamicCounters();
  }

  function applySelectedBoxToAllPages() {
    var src = getBoxByUid(state.selectedBoxId);
    if (!src || state.pages.length < 2) {
      showToast(tr('prd_err_repeat_need_more', 'Select a blackout box in a multi-page PDF to repeat across all pages.'), 'info');
      return;
    }

    pushUndo();
    var added = 0;
    for (var i = 0; i < state.pages.length; i++) {
      var p = state.pages[i];
      if (p.uid === src.pageUid) continue;
      // Avoid exact duplicate at identical coordinates on that page
      var dup = false;
      for (var k = 0; k < state.redactions.length; k++) {
        var r = state.redactions[k];
        if (
          r.pageUid === p.uid &&
          Math.abs(r.xPct - src.xPct) < 0.004 &&
          Math.abs(r.yPct - src.yPct) < 0.004 &&
          Math.abs(r.wPct - src.wPct) < 0.004 &&
          Math.abs(r.hPct - src.hPct) < 0.004
        ) {
          dup = true;
          break;
        }
      }
      if (!dup) {
        state.redactions.push({
          uid: nextBoxUid++,
          pageUid: p.uid,
          xPct: src.xPct,
          yPct: src.yPct,
          wPct: src.wPct,
          hPct: src.hPct,
          fillColor: src.fillColor,
          labelEnabled: Boolean(src.labelEnabled),
          labelText: String(src.labelText || ''),
          labelColor: src.labelColor
        });
        added++;
      }
    }

    if (added > 0) {
      renderRedactionsList();
      updateCardStates();
      scheduleGridOverlayRedraw();
      updateDynamicCounters();
      showToast(tr('prd_repeat_ok', 'Blackout box copied to all other pages!'), 'ok');
    } else {
      state.undoStack.pop();
      updateHistoryButtons();
      showToast(tr('prd_repeat_already', 'This exact box is already present on all pages.'), 'info');
    }
  }

  /* ----- View B: Pages Grid & Lazy Thumbnails ----- */
  var thumbObserver = (typeof IntersectionObserver !== 'undefined')
    ? new IntersectionObserver(function (entries) {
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
      }, {
        root: null,
        rootMargin: '420px 0px',
        threshold: 0.01
      })
    : null;

  function enqueueThumbRender(uid, prioritize) {
    var rec = cardMap.get(uid);
    if (!rec || thumbQueuedSet.has(uid)) return;
    var neededKey = state.gridZoom + ':' + String(uid);
    if (rec.renderedKey === neededKey && rec.hasBaseRender) return;

    thumbQueuedSet.add(uid);
    if (prioritize) thumbQueue.unshift(uid);
    else thumbQueue.push(uid);
    pumpThumbQueue();
  }

  function pumpThumbQueue() {
    var maxConcurrent = isMobileViewport() ? 1 : 2;
    while (activeThumbRenders < maxConcurrent && thumbQueue.length > 0) {
      var uid = thumbQueue.shift();
      thumbQueuedSet.delete(uid);
      var rec = cardMap.get(uid);
      if (!rec) continue;
      renderSingleThumbnail(uid, rec);
    }
  }

  async function renderSingleThumbnail(uid, rec) {
    var idx = getPageIndexByUid(uid);
    if (idx === -1) return;
    var item = state.pages[idx];
    var fileRec = getFileById(item.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    var keyAtStart = state.gridZoom + ':' + String(uid);
    if (rec.renderedKey === keyAtStart && rec.hasBaseRender) return;

    activeThumbRenders++;
    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(item.srcPageIndex + 1);
      if (getPageIndexByUid(uid) === -1) return;

      var baseVp = pdfPage.getViewport({ scale: 1 });
      var aspectRatio = Math.max(0.2, baseVp.width / Math.max(1, baseVp.height));
      item.aspectRatio = aspectRatio;
      rec.stage.style.setProperty('--page-ar', aspectRatio.toFixed(4));
      rec.stage.classList.toggle('is-wide', aspectRatio > 0.78);

      var targetWidth = THUMB_TARGET_WIDTHS[state.gridZoom] || 280;
      var scale = Math.max(0.2, Math.min(2.4, targetWidth / Math.max(1, baseVp.width)));
      var vp = pdfPage.getViewport({ scale: scale });

      rec.canvas.width = Math.max(1, Math.floor(vp.width));
      rec.canvas.height = Math.max(1, Math.floor(vp.height));
      rec.overlayCanvas.width = rec.canvas.width;
      rec.overlayCanvas.height = rec.canvas.height;

      rec.canvas.dir = 'ltr';
      var ctx = rec.canvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, rec.canvas.width, rec.canvas.height);

      rec.renderTask = pdfPage.render({ canvasContext: ctx, viewport: vp });
      await rec.renderTask.promise;
      rec.renderTask = null;

      paintRedactionOverlayToCanvas(rec.overlayCanvas, item.uid, rec.overlayCanvas.width, rec.overlayCanvas.height);

      rec.hasBaseRender = true;
      rec.renderedKey = keyAtStart;
      rec.wrap.classList.add('is-rendered');
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Thumbnail render skip:', err);
      }
    } finally {
      activeThumbRenders--;
      pumpThumbQueue();
    }
  }

  function scheduleGridOverlayRedraw() {
    if (gridOverlayRaf) return;
    gridOverlayRaf = requestAnimationFrame(function () {
      gridOverlayRaf = 0;
      cardMap.forEach(function (rec, uid) {
        if (rec.hasBaseRender && rec.overlayCanvas && rec.overlayCanvas.width > 0) {
          paintRedactionOverlayToCanvas(rec.overlayCanvas, uid, rec.overlayCanvas.width, rec.overlayCanvas.height);
        }
      });
    });
  }

  function scanVisibleCardsForRender() {
    if (state.isExporting || state.view !== 'grid') return;
    var vh = window.innerHeight || document.documentElement.clientHeight || 800;
    var rootRect = (!isMobileViewport() && dom.gridScroll)
      ? dom.gridScroll.getBoundingClientRect()
      : { top: 0, bottom: vh };

    cardMap.forEach(function (rec, uid) {
      if (!rec.wrap) return;
      var rect = rec.wrap.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      if (rect.bottom >= rootRect.top - 500 && rect.top <= rootRect.bottom + 500) {
        rec.visible = true;
        enqueueThumbRender(uid, true);
      }
    });
  }

  function requestScrollScan() {
    if (scrollScanRaf) return;
    scrollScanRaf = requestAnimationFrame(function () {
      scrollScanRaf = 0;
      scanVisibleCardsForRender();
    });
  }

  function scheduleBackgroundThumbFallback() {
    if (bgFallbackTimer) {
      clearTimeout(bgFallbackTimer);
      bgFallbackTimer = null;
    }
    if (state.view !== 'grid') return;
    bgFallbackTimer = setTimeout(function () {
      bgFallbackTimer = null;
      if (state.isExporting || state.view !== 'grid') return;
      var pending = 0;
      for (var i = 0; i < state.pages.length; i++) {
        var uid = state.pages[i].uid;
        var rec = cardMap.get(uid);
        var neededKey = state.gridZoom + ':' + String(uid);
        if (rec && (!rec.hasBaseRender || rec.renderedKey !== neededKey)) {
          enqueueThumbRender(uid, false);
          pending++;
          if (pending >= 8) break;
        }
      }
      if (pending > 0) scheduleBackgroundThumbFallback();
    }, 350);
  }

  function createPageCardRecord(item) {
    var el = document.createElement('div');
    el.className = 'prd-card';
    el.setAttribute('role', 'listitem');
    el.dataset.uid = String(item.uid);

    var head = document.createElement('div');
    head.className = 'prd-card-head';

    var leftHead = document.createElement('div');
    leftHead.className = 'prd-card-head-left';

    var chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.className = 'prd-card-check';
    chk.checked = state.selectedUids.has(item.uid);
    chk.setAttribute('aria-label', tr('prd_card_select_aria', 'Select page'));
    chk.addEventListener('click', function (e) {
      e.stopPropagation();
      if (chk.checked) state.selectedUids.add(item.uid);
      else state.selectedUids.delete(item.uid);
      syncRangeFromSelection();
      updateCardStates();
      updateDynamicCounters();
    });

    var seqEl = document.createElement('span');
    seqEl.className = 'prd-card-seq';

    leftHead.appendChild(chk);
    leftHead.appendChild(seqEl);

    var fileTag = document.createElement('span');
    fileTag.className = 'prd-file-tag';
    fileTag.style.setProperty('--file-fg', item.color.fg);
    fileTag.style.setProperty('--file-bg', item.color.bg);

    head.appendChild(leftHead);
    head.appendChild(fileTag);

    var wrap = document.createElement('div');
    wrap.className = 'prd-thumb-wrap';
    wrap.dataset.uid = String(item.uid);

    var placeholder = document.createElement('div');
    placeholder.className = 'prd-thumb-placeholder';

    var stage = document.createElement('div');
    stage.className = 'prd-page-stage';

    var canvas = document.createElement('canvas');
    canvas.className = 'prd-thumb-canvas';
    var overlayCanvas = document.createElement('canvas');
    overlayCanvas.className = 'prd-thumb-overlay';
    stage.appendChild(canvas);
    stage.appendChild(overlayCanvas);

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'prd-zoom-btn';
    zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 15));
    zoomBtn.setAttribute('aria-label', tr('pdf_ms_preview_page', 'Preview page'));
    zoomBtn.title = tr('pdf_ms_preview_page', 'Preview page');
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPreviewModal(item.uid);
    });

    wrap.appendChild(placeholder);
    wrap.appendChild(stage);
    wrap.appendChild(zoomBtn);

    var foot = document.createElement('div');
    foot.className = 'prd-card-foot';

    var statusEl = document.createElement('span');
    statusEl.className = 'prd-card-status';

    var editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'prd-card-edit-btn';
    editBtn.textContent = tr('prd_card_edit_btn', 'Redact');
    editBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var idx = getPageIndexByUid(item.uid);
      if (idx !== -1) {
        state.activePageIdx = idx;
        state.selectedBoxId = null;
        setWorkspaceView('stage');
      }
    });

    foot.appendChild(statusEl);
    foot.appendChild(editBtn);

    el.appendChild(head);
    el.appendChild(wrap);
    el.appendChild(foot);

    el.addEventListener('click', function () {
      var idx = getPageIndexByUid(item.uid);
      if (idx !== -1) {
        state.activePageIdx = idx;
        state.selectedBoxId = null;
        setWorkspaceView('stage');
      }
    });

    if (thumbObserver) thumbObserver.observe(wrap);

    return {
      el: el,
      chk: chk,
      seqEl: seqEl,
      fileTag: fileTag,
      wrap: wrap,
      stage: stage,
      canvas: canvas,
      overlayCanvas: overlayCanvas,
      zoomBtn: zoomBtn,
      statusEl: statusEl,
      editBtn: editBtn,
      renderedKey: '',
      renderTask: null,
      hasBaseRender: false,
      visible: false
    };
  }

  function syncGridDom() {
    for (var i = 0; i < state.pages.length; i++) {
      var item = state.pages[i];
      var rec = cardMap.get(item.uid);
      if (!rec) {
        rec = createPageCardRecord(item);
        cardMap.set(item.uid, rec);
      }
      rec.seqEl.textContent = '#' + (i + 1);
      rec.fileTag.textContent = 'F' + item.fileNum + ' · p.' + (item.srcPageIndex + 1);
      rec.fileTag.title = item.fileName + ' (p.' + (item.srcPageIndex + 1) + ')';
      dom.grid.appendChild(rec.el);
    }

    updateCardStates();
    if (state.view === 'grid') {
      requestScrollScan();
      scheduleBackgroundThumbFallback();
    }
  }

  function updateCardStates() {
    var boxWord = tr('prd_boxes_short', 'boxes');
    var singleBoxWord = tr('prd_box_short', 'box');

    for (var i = 0; i < state.pages.length; i++) {
      var item = state.pages[i];
      var rec = cardMap.get(item.uid);
      if (!rec) continue;
      var boxesCount = getRedactionsForPage(item.uid).length;
      var isSelected = state.selectedUids.has(item.uid);

      rec.chk.checked = isSelected;
      rec.chk.style.display = state.applySelectedOnly ? 'block' : 'none';
      rec.el.classList.toggle('is-active-page', i === state.activePageIdx);
      rec.el.classList.toggle('is-selected-scope', state.applySelectedOnly && isSelected);
      rec.el.classList.toggle('is-excluded-scope', state.applySelectedOnly && !isSelected);
      rec.editBtn.textContent = tr('prd_card_edit_btn', 'Redact');

      if (boxesCount > 0) {
        rec.statusEl.textContent = boxesCount + ' ' + (boxesCount === 1 ? singleBoxWord : boxWord);
      } else {
        rec.statusEl.textContent = tr('prd_card_clean', 'No boxes');
      }
    }
  }

  /* ----- Manual Page Selection & Range Sync ----- */
  function setRangeHint(msg, isErr) {
    if (!dom.rangeHint) return;
    dom.rangeHint.textContent = msg || tr('prd_range_hint', 'Select pages using checkboxes in Pages Grid or enter a page range.');
    dom.rangeHint.classList.toggle('is-err', Boolean(isErr));
  }

  function syncRangeFromSelection() {
    if (!dom.inpCustomRange || isRangeEditing) return;
    if (!state.pages.length || !state.selectedUids.size) {
      dom.inpCustomRange.value = '';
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
    dom.inpCustomRange.value = ranges.join(', ');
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
      setRangeHint(tr('prd_range_hint', 'Select pages using checkboxes in Pages Grid or enter a page range.'), false);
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
      setRangeHint(tr('prd_range_hint', 'Select pages using checkboxes in Pages Grid or enter a page range.'), false);
    }

    updateCardStates();
    updateDynamicCounters();
  }

  function selectPagesPreset(mode) {
    state.selectedUids.clear();
    for (var i = 0; i < state.pages.length; i++) {
      var num = i + 1;
      if (mode === 'all') state.selectedUids.add(state.pages[i].uid);
      else if (mode === 'odd' && num % 2 === 1) state.selectedUids.add(state.pages[i].uid);
      else if (mode === 'even' && num % 2 === 0) state.selectedUids.add(state.pages[i].uid);
    }
    syncRangeFromSelection();
    syncControlsFromState();
    updateCardStates();
    updateDynamicCounters();
  }

  /* ----- Active Redactions List ----- */
  function renderRedactionsList() {
    if (!dom.boxList || !dom.listEmpty) return;
    dom.boxList.textContent = '';
    var total = state.redactions.length;
    if (dom.listTotalTag) dom.listTotalTag.textContent = String(total);
    if (dom.tabListCount) dom.tabListCount.textContent = String(total);

    if (!total) {
      dom.listEmpty.classList.remove('hide');
      dom.boxList.classList.add('hide');
      return;
    }

    dom.listEmpty.classList.add('hide');
    dom.boxList.classList.remove('hide');

    var goWord = tr('prd_go_to_page', 'Go to Page');
    var pageWord = tr('prd_page_prefix', 'Page');

    for (var i = 0; i < total; i++) {
      (function (box) {
        var pageIdx = getPageIndexByUid(box.pageUid);
        var pageNum = pageIdx !== -1 ? pageIdx + 1 : '?';

        var row = document.createElement('div');
        row.className = 'prd-redaction-row';
        if (state.selectedBoxId === box.uid) row.classList.add('is-selected');

        var info = document.createElement('div');
        info.className = 'prd-row-info';

        var sw = document.createElement('span');
        sw.className = 'prd-row-swatch';
        sw.style.backgroundColor = validateHexColor(box.fillColor, '#000000');

        var txtWrap = document.createElement('div');
        txtWrap.className = 'prd-row-text';

        var title = document.createElement('span');
        title.className = 'prd-row-title';
        var labelPart = (box.labelEnabled && box.labelText.trim())
          ? box.labelText.trim()
          : tr('prd_blackout_item', 'Blackout Box');
        title.textContent = '#' + pageNum + ' (' + pageWord + ' ' + pageNum + ') · ' + labelPart;

        var sub = document.createElement('span');
        sub.className = 'prd-row-sub';
        var wPctRound = Math.round(box.wPct * 100);
        var hPctRound = Math.round(box.hPct * 100);
        sub.textContent = wPctRound + '% × ' + hPctRound + '%';

        txtWrap.appendChild(title);
        txtWrap.appendChild(sub);
        info.appendChild(sw);
        info.appendChild(txtWrap);

        var actions = document.createElement('div');
        actions.className = 'prd-row-actions';

        var goBtn = document.createElement('button');
        goBtn.type = 'button';
        goBtn.className = 'prd-row-go';
        goBtn.textContent = goWord;
        goBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          jumpToRedactionBox(box.uid);
        });

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'prd-row-del';
        delBtn.setAttribute('aria-label', tr('psg_del_btn', 'Delete'));
        delBtn.textContent = '×';
        delBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          deleteBoxByUid(box.uid);
        });

        actions.appendChild(goBtn);
        actions.appendChild(delBtn);

        row.appendChild(info);
        row.appendChild(actions);
        row.addEventListener('click', function () {
          jumpToRedactionBox(box.uid);
        });

        dom.boxList.appendChild(row);
      }(state.redactions[i]));
    }
  }

  function jumpToRedactionBox(boxUid) {
    var box = getBoxByUid(boxUid);
    if (!box) return;
    var pIdx = getPageIndexByUid(box.pageUid);
    if (pIdx === -1) return;
    state.activePageIdx = pIdx;
    state.selectedBoxId = box.uid;
    state.style.fillColor = validateHexColor(box.fillColor, '#000000');
    state.style.labelEnabled = Boolean(box.labelEnabled);
    state.style.labelText = String(box.labelText || '[ REDACTED ]');
    state.style.labelColor = validateHexColor(box.labelColor, '#ffffff');
    syncControlsFromState();
    setWorkspaceView('stage');
    if (isMobileViewport()) setMobileSheetOpen(false);
  }

  /* ----- UI State & View Sync ----- */
  function syncWorkspaceVisibility() {
    var hasPages = state.pages.length > 0;
    dom.dropzone.classList.toggle('hide', hasPages);
    dom.stageSubbar.classList.toggle('hide', !hasPages);
    dom.stageScroll.classList.toggle('hide', !hasPages || state.view !== 'stage');
    dom.gridScroll.classList.toggle('hide', !hasPages || state.view !== 'grid');
    dom.stageNavBox.classList.toggle('hide', !hasPages || state.view !== 'stage');
    dom.gridZoomBox.classList.toggle('hide', !hasPages || state.view !== 'grid');
    if (dom.drawHint) {
      dom.drawHint.textContent = state.view === 'stage'
        ? tr('prd_stage_hint', 'Drag anywhere on the page to draw a blackout box')
        : tr('prd_grid_hint', 'Click any page to edit or check pages to limit export');
    }
  }

  function setWorkspaceView(viewName) {
    state.view = viewName === 'grid' ? 'grid' : 'stage';
    var btns = dom.viewSwitch.querySelectorAll('[data-prd-view]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-active', btns[i].dataset.prdView === state.view);
    }
    syncWorkspaceVisibility();
    if (state.view === 'stage') {
      renderActiveStage();
    } else {
      syncGridDom();
      requestScrollScan();
      scheduleBackgroundThumbFallback();
    }
    updateDynamicCounters();
  }

  function setGridZoom(level) {
    if (level !== 'sm' && level !== 'md' && level !== 'lg') level = 'md';
    state.gridZoom = level;
    safeStorageSet(ZOOM_STORAGE_KEY, level);

    dom.grid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
    dom.grid.classList.add('is-zoom-' + level);

    var segs = dom.gridZoomSwitch.querySelectorAll('[data-zoom]');
    for (var i = 0; i < segs.length; i++) {
      segs[i].classList.toggle('is-active', segs[i].dataset.zoom === level);
    }

    cardMap.forEach(function (rec) {
      rec.renderedKey = '';
    });
    if (state.view === 'grid') {
      requestScrollScan();
      scheduleBackgroundThumbFallback();
    }
  }

  function setMobileSheetOpen(open) {
    state.mobileSheetOpen = Boolean(open) && isMobileViewport();
    if (dom.dock) {
      dom.dock.classList.toggle('is-sheet-open', state.mobileSheetOpen);
    }
  }

  function switchTab(tabName) {
    var next = tabName === 'list' ? 'list' : 'style';
    var same = state.activeTab === next;
    state.activeTab = next;

    dom.tabBtns.forEach(function (btn) {
      var active = btn.dataset.prdTab === next;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    dom.tabPanes.forEach(function (pane) {
      pane.classList.toggle('is-active', pane.dataset.prdPane === next);
    });

    if (isMobileViewport()) {
      setMobileSheetOpen(same ? !state.mobileSheetOpen : true);
    }
    updateDynamicCounters();
  }

  function syncRainbowButtons() {
    var pairs = [
      { inp: dom.inpFillColor, btn: dom.btnFillRainbow, swatches: dom.fillSwatches, attr: 'prdFswatch', val: state.style.fillColor },
      { inp: dom.inpLabelColor, btn: dom.btnLabelRainbow, swatches: dom.labelSwatches, attr: 'prdLswatch', val: state.style.labelColor }
    ];
    for (var i = 0; i < pairs.length; i++) {
      var p = pairs[i];
      var norm = validateHexColor(p.val, '#000000');
      var matchedPreset = false;
      p.swatches.forEach(function (sw) {
        var hit = String(sw.dataset[p.attr] || '').toLowerCase() === norm;
        sw.classList.toggle('is-active', hit);
        if (hit) matchedPreset = true;
      });
      if (p.inp) p.inp.value = norm;
      if (p.btn) p.btn.classList.toggle('is-active', !matchedPreset);
    }
  }

  function syncControlsFromState() {
    if (dom.fillHex) dom.fillHex.textContent = state.style.fillColor.toUpperCase();
    if (dom.labelHex) dom.labelHex.textContent = state.style.labelColor.toUpperCase();
    syncRainbowButtons();

    if (dom.chkLabelEnabled) dom.chkLabelEnabled.checked = Boolean(state.style.labelEnabled);
    if (dom.labelBox) dom.labelBox.classList.toggle('hide', !state.style.labelEnabled);
    if (dom.inpLabelText && dom.inpLabelText.value !== state.style.labelText) {
      dom.inpLabelText.value = state.style.labelText;
    }

    if (dom.chkSelectedOnly) dom.chkSelectedOnly.checked = Boolean(state.applySelectedOnly);
    if (dom.pageScopeBox) dom.pageScopeBox.classList.toggle('hide', !state.applySelectedOnly);

    if (dom.btnSelAll && dom.btnSelNone && dom.btnSelOdd && dom.btnSelEven) {
      var total = state.pages.length;
      var selCount = state.selectedUids.size;
      var allOdd = total > 0;
      var allEven = total > 1;
      for (var pi = 0; pi < total; pi++) {
        var isSelPage = state.selectedUids.has(state.pages[pi].uid);
        var expectOdd = (pi + 1) % 2 === 1;
        if (isSelPage !== expectOdd) allOdd = false;
        if (isSelPage === expectOdd) allEven = false;
      }
      dom.btnSelAll.classList.toggle('is-active', total > 0 && selCount === total);
      dom.btnSelNone.classList.toggle('is-active', total > 0 && selCount === 0);
      dom.btnSelOdd.classList.toggle('is-active', allOdd);
      dom.btnSelEven.classList.toggle('is-active', allEven);
    }
  }

  function updateHistoryButtons() {
    var canUndo = state.undoStack.length > 0 && !state.isBusy;
    var canRedo = state.redoStack.length > 0 && !state.isBusy;
    dom.btnUndo.disabled = !canUndo;
    dom.btnRedo.disabled = !canRedo;
    dom.mobUndo.disabled = !canUndo;
    if (dom.inlineUndo) dom.inlineUndo.disabled = !canUndo;
  }

  function updateDynamicCounters() {
    var fCount = state.files.length;
    var pCount = state.pages.length;
    var rTotal = state.redactions.length;
    var targetBoxes = getTargetRedactionsCount();
    var totalBytes = getTotalPdfBytes();

    var filesWord = isAr() ? 'ملفات' : (fCount === 1 ? 'file' : 'files');
    var pagesWord = isAr() ? 'صفحة' : (pCount === 1 ? 'page' : 'pages');
    dom.metaStats.textContent = fCount + ' ' + filesWord + ' · ' + pCount + ' ' + pagesWord + ' · ' + formatBytes(totalBytes);

    var redWord = tr(rTotal === 1 ? 'prd_redaction_one' : 'prd_redaction_many', rTotal === 1 ? 'redaction' : 'redactions');
    if (dom.redactionsBadge) {
      dom.redactionsBadge.classList.toggle('is-empty', rTotal === 0);
      dom.redactionsBadge.textContent = rTotal + ' ' + redWord;
    }

    if (dom.pageCounter) {
      dom.pageCounter.textContent = pCount ? ((state.activePageIdx + 1) + ' / ' + pCount) : '0 / 0';
    }
    if (dom.btnStagePrev) dom.btnStagePrev.disabled = pCount === 0 || state.activePageIdx <= 0 || state.isBusy;
    if (dom.btnStageNext) dom.btnStageNext.disabled = pCount === 0 || state.activePageIdx >= pCount - 1 || state.isBusy;
    if (dom.btnStagePreview) dom.btnStagePreview.disabled = pCount === 0 || state.isBusy;
    if (dom.zoomReadout) dom.zoomReadout.textContent = Math.round(state.stageZoom * 100) + '%';

    dom.btnClearAll.disabled = (!fCount && !pCount) || state.isBusy;
    if (dom.btnRepeatAll) {
      dom.btnRepeatAll.disabled = state.selectedBoxId === null || pCount < 2 || state.isBusy;
    }

    var canExport = pCount > 0 && targetBoxes > 0 && !state.isBusy;
    dom.btnExport.disabled = !canExport;
    dom.mobDownload.disabled = !canExport;
    if (dom.topMobDownload) dom.topMobDownload.disabled = !canExport;

    dom.ctaLabel.textContent = tr('prd_export_cta', 'Apply Permanent Redaction & Download PDF') + (targetBoxes ? ' (' + targetBoxes + ')' : '');

    if (dom.sheetTitle) {
      dom.sheetTitle.textContent = state.activeTab === 'list'
        ? tr('prd_tab_list', 'Redactions') + ' (' + rTotal + ')'
        : tr('prd_tab_style', 'Redaction Style');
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

  function setBusy(busy) {
    state.isBusy = Boolean(busy);
    dom.btnAddFiles.disabled = state.isBusy;
    dom.mobAdd.disabled = state.isBusy;
    if (dom.inlineAdd) dom.inlineAdd.disabled = state.isBusy;
    updateDynamicCounters();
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
    if (state.modalUid !== null) renderModalBoxes();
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
    clearModalBoxesLayer();
    if (dom.modalStage) {
      dom.modalStage.classList.remove('is-detail-zoom');
      dom.modalStage.style.width = '';
      dom.modalStage.style.height = '';
    }
    dom.modal.classList.remove('is-open');
    zeroCanvas(dom.modalCanvas);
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
    zeroCanvas(dom.modalCanvas);

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(item.srcPageIndex + 1);
      if (state.modalUid !== item.uid) return;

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
      if (state.modalUid !== item.uid) return;

      renderModalBoxes();
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Modal preview error:', err);
      }
    }
  }

  /* ----- Permanent Irreversible Redaction Export Engine ----- */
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

  async function renderRedactedPagePng(pdfjsDoc, srcPageIndex, boxes) {
    var pdfPage = await pdfjsDoc.getPage(srcPageIndex + 1);
    var baseVp = pdfPage.getViewport({ scale: 1 });
    var visW = Math.max(1, baseVp.width);
    var visH = Math.max(1, baseVp.height);

    var scale = EXPORT_DPI_SCALE;
    var pxW = Math.max(1, Math.round(visW * scale));
    var pxH = Math.max(1, Math.round(visH * scale));
    if (pxW * pxH > MAX_CANVAS_PIXELS) {
      scale *= Math.sqrt(MAX_CANVAS_PIXELS / (pxW * pxH));
    }

    var vp = pdfPage.getViewport({ scale: scale });
    var canvas = document.createElement('canvas');
    temporaryCanvases.add(canvas);
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));

    try {
      canvas.dir = 'ltr';
      var ctx = canvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      var task = pdfPage.render({ canvasContext: ctx, viewport: vp });
      await task.promise;

      for (var i = 0; i < boxes.length; i++) {
        var b = boxes[i];
        burnSingleRedactionBox(
          ctx,
          b,
          b.xPct * canvas.width,
          b.yPct * canvas.height,
          b.wPct * canvas.width,
          b.hPct * canvas.height
        );
      }

      var pngBytes = await canvasToPngBytes(canvas);
      return { pngBytes: pngBytes, visW: visW, visH: visH };
    } finally {
      temporaryCanvases.delete(canvas);
      zeroCanvas(canvas);
    }
  }

  async function handleExportPdf() {
    if (!state.pages.length || state.isBusy) return;

    var targetCount = getTargetRedactionsCount();
    if (!targetCount) {
      showToast(tr('prd_err_no_boxes', 'Draw at least one blackout box on your target pages before downloading.'), 'err');
      return;
    }

    var outName = sanitizeFilename(dom.inpOutName.value, 'document-redacted') + '.pdf';
    var total = state.pages.length;

    state.isExporting = true;
    state.cancelExportRequested = false;
    setBusy(true);

    try {
      var outDoc = await PDFDocument.create();
      var srcPdfCache = new Map();

      // Identify untouched vs redacted pages
      var untouchedIndicesByFile = new Map();
      var pageTargets = [];
      for (var i = 0; i < total; i++) {
        var pItem = state.pages[i];
        var allowed = !state.applySelectedOnly || state.selectedUids.has(pItem.uid);
        var boxes = allowed ? getRedactionsForPage(pItem.uid) : [];
        pageTargets.push(boxes);
        if (!boxes.length) {
          if (!untouchedIndicesByFile.has(pItem.fileId)) untouchedIndicesByFile.set(pItem.fileId, []);
          untouchedIndicesByFile.get(pItem.fileId).push({ orderIdx: i, srcIdx: pItem.srcPageIndex });
        }
      }

      // Copy untouched pages losslessly via copyPages
      var copiedPages = new Array(total);
      var untouchedEntries = Array.from(untouchedIndicesByFile.entries());
      for (var eIdx = 0; eIdx < untouchedEntries.length; eIdx++) {
        if (state.cancelExportRequested) throw new Error('CANCELLED');
        var fid = untouchedEntries[eIdx][0];
        var list = untouchedEntries[eIdx][1];
        var fRec = getFileById(fid);
        if (!fRec || !fRec.bytes) throw new Error('MISSING_BYTES');
        var srcDoc = srcPdfCache.get(fid);
        if (!srcDoc) {
          srcDoc = await PDFDocument.load(fRec.bytes, { ignoreEncryption: false });
          srcPdfCache.set(fid, srcDoc);
        }
        var rawIdxList = list.map(function (it) { return it.srcIdx; });
        var copied = await outDoc.copyPages(srcDoc, rawIdxList);
        for (var ci = 0; ci < list.length; ci++) {
          copiedPages[list[ci].orderIdx] = copied[ci];
        }
      }

      // Process pages in sequence (burning high-DPI permanent redactions onto pages with boxes)
      for (var pIdx = 0; pIdx < total; pIdx++) {
        if (state.cancelExportRequested) throw new Error('CANCELLED');
        var boxesForPage = pageTargets[pIdx];
        setExportProgress(true, pIdx + 1, total, tr('prd_exporting_prefix', 'Redacting page ') + (pIdx + 1) + ' / ' + total);

        if (boxesForPage.length > 0) {
          var pageObj = state.pages[pIdx];
          var fileRecObj = getFileById(pageObj.fileId);
          if (!fileRecObj || !fileRecObj.pdfjsDoc) throw new Error('MISSING_DOC');

          var burned = await renderRedactedPagePng(fileRecObj.pdfjsDoc, pageObj.srcPageIndex, boxesForPage);
          if (state.cancelExportRequested) throw new Error('CANCELLED');

          var pngImg = await outDoc.embedPng(burned.pngBytes);
          var outPage = outDoc.addPage([burned.visW, burned.visH]);
          outPage.drawImage(pngImg, {
            x: 0,
            y: 0,
            width: burned.visW,
            height: burned.visH
          });
          burned.pngBytes = null;
        } else {
          outDoc.addPage(copiedPages[pIdx]);
        }

        await yieldUiThread();
      }

      if (state.cancelExportRequested) throw new Error('CANCELLED');
      setExportProgress(true, total, total, tr('pdf_ic_saving_pdf', 'Saving PDF...'));
      await yieldUiThread();

      var outBytes = await outDoc.save({ useObjectStreams: true });
      downloadBlob(new Blob([outBytes], { type: 'application/pdf' }), outName);
      showToast(tr('prd_export_ok', 'Redacted PDF downloaded! Hidden text was removed permanently.'), 'ok');
    } catch (err) {
      if (err && err.message === 'CANCELLED') {
        showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'info');
      } else {
        console.error('Redact PDF export error:', err);
        showToast(tr('pdf_ms_export_err', 'Failed to build PDF file.'), 'err');
      }
    } finally {
      cleanupTempCanvases();
      setExportProgress(false, 0, 0, '');
      state.isExporting = false;
      state.cancelExportRequested = false;
      setBusy(false);
    }
  }

  /* ----- Live Style Updates ----- */
  function applyStyleChange(mutator, recordUndo) {
    var selected = getBoxByUid(state.selectedBoxId);
    if (recordUndo && selected) pushUndo();

    mutator(state.style);
    if (selected) {
      selected.fillColor = state.style.fillColor;
      selected.labelEnabled = state.style.labelEnabled;
      selected.labelText = state.style.labelText;
      selected.labelColor = state.style.labelColor;
      renderStageBoxes();
      renderModalBoxes();
      renderRedactionsList();
      scheduleGridOverlayRedraw();
    }
    syncControlsFromState();
  }

  /* ----- Event Wiring ----- */
  function wireEvents() {
    // Upload & Drop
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
      if (dom.fileInput.files && dom.fileInput.files.length) addPdfFiles(dom.fileInput.files);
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
    dom.btnClearAll.addEventListener('click', clearWorkspace);

    // View & Zoom Switchers
    dom.viewSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-prd-view]');
      if (btn) setWorkspaceView(btn.dataset.prdView);
    });
    dom.gridZoomSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-zoom]');
      if (btn) setGridZoom(btn.dataset.zoom);
    });

    dom.btnStagePrev.addEventListener('click', function () {
      if (state.activePageIdx > 0) {
        state.activePageIdx--;
        state.selectedBoxId = null;
        renderActiveStage();
        updateCardStates();
        updateDynamicCounters();
      }
    });
    dom.btnStageNext.addEventListener('click', function () {
      if (state.activePageIdx < state.pages.length - 1) {
        state.activePageIdx++;
        state.selectedBoxId = null;
        renderActiveStage();
        updateCardStates();
        updateDynamicCounters();
      }
    });
    dom.btnStageZoomOut.addEventListener('click', function () {
      state.stageZoom = Math.max(0.6, Math.round((state.stageZoom - 0.15) * 100) / 100);
      renderActiveStage();
      updateDynamicCounters();
    });
    dom.btnStageZoomIn.addEventListener('click', function () {
      state.stageZoom = Math.min(3.0, Math.round((state.stageZoom + 0.15) * 100) / 100);
      renderActiveStage();
      updateDynamicCounters();
    });
    if (dom.btnStagePreview) {
      dom.btnStagePreview.addEventListener('click', function () {
        var active = getActivePage();
        if (active) openPreviewModal(active.uid);
      });
    }

    // Interactive Redaction Drawing on Active Page Surface
    dom.activePageWrap.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.prd-redaction-box')) return;
      startDrawNewBox(e);
    });

    if (dom.modalStage) {
      dom.modalStage.addEventListener('pointerdown', function (e) {
        if (e.target.closest('.prd-redaction-box')) return;
        if (state.modalUid === null) return;
        startDrawNewBox(e, state.modalUid, dom.modalStage, dom.modalDrawDraft);
      });
    }

    if (dom.gridScroll) dom.gridScroll.addEventListener('scroll', requestScrollScan, { passive: true });
    window.addEventListener('scroll', requestScrollScan, { passive: true });
    window.addEventListener('resize', function () {
      if (state.view === 'stage' && state.pages.length) renderActiveStage();
      if (dom.modal && dom.modal.classList.contains('is-open')) layoutModalStage();
    });

    // Dock Tabs & Mobile Sheet
    dom.tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.dataset.prdTab);
      });
    });
    if (dom.btnSheetClose) {
      dom.btnSheetClose.addEventListener('click', function () {
        setMobileSheetOpen(false);
      });
    }

    // Color Pickers & Rainbow Pickers
    dom.fillSwatches.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var col = validateHexColor(btn.dataset.prdFswatch, '#000000');
        applyStyleChange(function (s) { s.fillColor = col; }, true);
      });
    });
    dom.inpFillColor.addEventListener('input', function () {
      var col = validateHexColor(dom.inpFillColor.value, '#000000');
      applyStyleChange(function (s) { s.fillColor = col; }, false);
    });
    dom.inpFillColor.addEventListener('change', function () {
      var col = validateHexColor(dom.inpFillColor.value, '#000000');
      applyStyleChange(function (s) { s.fillColor = col; }, true);
    });
    if (dom.btnFillRainbow) {
      dom.btnFillRainbow.addEventListener('click', function () {
        dom.inpFillColor.click();
      });
    }

    // Overlay Label Controls
    dom.chkLabelEnabled.addEventListener('change', function () {
      var checked = Boolean(dom.chkLabelEnabled.checked);
      applyStyleChange(function (s) { s.labelEnabled = checked; }, true);
    });
    dom.inpLabelText.addEventListener('input', function () {
      var txt = dom.inpLabelText.value;
      applyStyleChange(function (s) { s.labelText = txt; }, false);
    });
    dom.labelPresets.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var val = btn.dataset.prdPreset || '[ REDACTED ]';
        dom.inpLabelText.value = val;
        applyStyleChange(function (s) {
          s.labelEnabled = true;
          s.labelText = val;
        }, true);
      });
    });
    dom.labelSwatches.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var col = validateHexColor(btn.dataset.prdLswatch, '#ffffff');
        applyStyleChange(function (s) { s.labelColor = col; }, true);
      });
    });
    dom.inpLabelColor.addEventListener('input', function () {
      var col = validateHexColor(dom.inpLabelColor.value, '#ffffff');
      applyStyleChange(function (s) { s.labelColor = col; }, false);
    });
    dom.inpLabelColor.addEventListener('change', function () {
      var col = validateHexColor(dom.inpLabelColor.value, '#ffffff');
      applyStyleChange(function (s) { s.labelColor = col; }, true);
    });
    if (dom.btnLabelRainbow) {
      dom.btnLabelRainbow.addEventListener('click', function () {
        dom.inpLabelColor.click();
      });
    }

    // Repeat & Page Scope
    dom.btnRepeatAll.addEventListener('click', applySelectedBoxToAllPages);
    dom.chkSelectedOnly.addEventListener('change', function () {
      pushUndo();
      state.applySelectedOnly = Boolean(dom.chkSelectedOnly.checked);
      syncControlsFromState();
      updateCardStates();
      updateDynamicCounters();
    });

    dom.btnSelAll.addEventListener('click', function () { selectPagesPreset('all'); });
    dom.btnSelNone.addEventListener('click', function () { selectPagesPreset('none'); });
    dom.btnSelOdd.addEventListener('click', function () { selectPagesPreset('odd'); });
    dom.btnSelEven.addEventListener('click', function () { selectPagesPreset('even'); });

    dom.inpCustomRange.addEventListener('focus', function () { isRangeEditing = true; });
    dom.inpCustomRange.addEventListener('blur', function () {
      isRangeEditing = false;
      syncRangeFromSelection();
    });
    dom.inpCustomRange.addEventListener('input', function () {
      applyRangeTextToSelection(dom.inpCustomRange.value);
    });

    // Export & Cancel
    dom.btnExport.addEventListener('click', handleExportPdf);
    dom.mobDownload.addEventListener('click', handleExportPdf);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', handleExportPdf);
    dom.btnCancel.addEventListener('click', function () {
      state.cancelExportRequested = true;
    });

    // Modal
    dom.btnModalClose.addEventListener('click', closePreviewModal);
    dom.modal.addEventListener('click', function (e) {
      if (e.target === dom.modal) closePreviewModal();
    });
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
    dom.btnModalPrev.addEventListener('click', function () {
      var idx = getPageIndexByUid(state.modalUid);
      if (idx > 0) {
        state.modalUid = state.pages[idx - 1].uid;
        renderModalPage();
      }
    });
    dom.btnModalNext.addEventListener('click', function () {
      var idx = getPageIndexByUid(state.modalUid);
      if (idx !== -1 && idx < state.pages.length - 1) {
        state.modalUid = state.pages[idx + 1].uid;
        renderModalPage();
      }
    });

    // Keyboard Shortcuts (e.code)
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
        } else if (state.selectedBoxId !== null) {
          e.preventDefault();
          state.selectedBoxId = null;
          renderStageBoxes();
          renderModalBoxes();
          renderRedactionsList();
          updateDynamicCounters();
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

      if ((e.code === 'Delete' || e.code === 'Backspace') && state.selectedBoxId !== null) {
        e.preventDefault();
        deleteBoxByUid(state.selectedBoxId);
        return;
      }

      // Arrows: Nudge selected box OR switch Left/Right Page
      if (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        var selBox = getBoxByUid(state.selectedBoxId);
        if (selBox && state.view === 'stage' && !dom.modal.classList.contains('is-open')) {
          e.preventDefault();
          var step = e.shiftKey ? 0.015 : 0.004;
          pushUndo();
          if (e.code === 'ArrowLeft') selBox.xPct = Math.max(0, selBox.xPct - step);
          else if (e.code === 'ArrowRight') selBox.xPct = Math.min(1 - selBox.wPct, selBox.xPct + step);
          else if (e.code === 'ArrowUp') selBox.yPct = Math.max(0, selBox.yPct - step);
          else if (e.code === 'ArrowDown') selBox.yPct = Math.min(1 - selBox.hPct, selBox.yPct + step);

          var boxRec = boxDomMap.get(selBox.uid);
          if (boxRec) applyBoxStyles(boxRec.el, boxRec.labelEl, selBox);
          scheduleGridOverlayRedraw();
          return;
        }

        if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && state.pages.length) {
          e.preventDefault();
          var rtl = isAr();
          var dir = e.code === 'ArrowRight' ? (rtl ? -1 : 1) : (rtl ? 1 : -1);
          if (dom.modal.classList.contains('is-open') && state.modalUid !== null) {
            var mIdx = getPageIndexByUid(state.modalUid);
            var mNext = mIdx + dir;
            if (mNext >= 0 && mNext < state.pages.length) {
              state.modalUid = state.pages[mNext].uid;
              renderModalPage();
            }
            return;
          }
          var nextIdx = Math.max(0, Math.min(state.pages.length - 1, state.activePageIdx + dir));
          if (nextIdx !== state.activePageIdx) {
            state.activePageIdx = nextIdx;
            state.selectedBoxId = null;
            renderActiveStage();
            updateCardStates();
            updateDynamicCounters();
          }
        }
      }
    });

    // React to live EN / AR switch
    var obs = new MutationObserver(function () {
      syncControlsFromState();
      syncWorkspaceVisibility();
      renderRedactionsList();
      updateCardStates();
      updateDynamicCounters();
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] });

    // Strict unload memory cleanup
    window.addEventListener('beforeunload', function () {
      closePreviewModal();
      cleanupTempCanvases();
      zeroCanvas(dom.activePdfCanvas);
      cardMap.forEach(releaseCardResources);
      for (var i = 0; i < state.files.length; i++) {
        if (state.files[i].pdfjsDoc && typeof state.files[i].pdfjsDoc.destroy === 'function') {
          try { state.files[i].pdfjsDoc.destroy(); } catch (_e) {}
        }
        state.files[i].bytes = null;
      }
      revokeAllObjectUrls();
    });
  }

  /* ----- Boot ----- */
  setGridZoom(state.gridZoom);
  syncControlsFromState();
  wireEvents();
  syncWorkspaceVisibility();
  renderRedactionsList();
  updateDynamicCounters();
}());
