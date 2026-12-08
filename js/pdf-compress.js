import { PDFDocument } from 'pdf-lib';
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
  var ZOOM_STORAGE_KEY = 'imgsfix_pcp_zoom';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  var PRESET_CONFIG = {
    light: { scale: 1.65, quality: 0.78 },
    balanced: { scale: 1.30, quality: 0.58 },
    extreme: { scale: 1.00, quality: 0.38 }
  };

  /* ----- Helpers: i18n, PDF.js Offline Options, Storage, Cleanup ----- */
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
    zoom: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.3-4.3', 'M11 8v6', 'M8 11h6']
  };

  function hasPdfHeader(uint8) {
    if (!uint8 || uint8.length < 5) return false;
    var limit = Math.min(uint8.length - 4, 1024);
    for (var i = 0; i < limit; i++) {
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

  function isMobileViewport() {
    return window.innerWidth <= 1024;
  }

  /* ----- DOM References ----- */
  var dom = {
    fileInput: document.getElementById('pcpFileInput'),
    btnAddFiles: document.getElementById('btnPcpAddFiles'),
    btnUndo: document.getElementById('btnPcpUndo'),
    btnRedo: document.getElementById('btnPcpRedo'),
    inlineAdd: document.getElementById('btnPcpInlineAdd'),
    inlineUndo: document.getElementById('btnPcpInlineUndo'),
    btnClearAll: document.getElementById('btnPcpClearAll'),
    metaStats: document.getElementById('pcpMetaStats'),
    zoomSwitch: document.getElementById('pcpZoomSwitch'),

    stageDrop: document.getElementById('pcpStageDrop'),
    dropzone: document.getElementById('pcpDropzone'),
    dropCard: document.getElementById('pcpDropCard'),
    gridScroll: document.getElementById('pcpGridScroll'),
    pageGrid: document.getElementById('pcpPageGrid'),

    dock: document.getElementById('pcpDock'),
    dockBody: document.getElementById('pcpDockBody'),
    btnDockToggle: document.getElementById('btnPcpDockToggle'),
    btnSheetClose: document.getElementById('btnPcpSheetClose'),
    topMobDownload: document.getElementById('btnPcpTopMobDownload'),

    fileCountMeta: document.getElementById('pcpFileCountMeta'),
    fileList: document.getElementById('pcpFileList'),

    presetBtns: document.querySelectorAll('[data-pcp-preset]'),
    customBox: document.getElementById('pcpCustomBox'),
    inpQuality: document.getElementById('inpPcpQuality'),
    qualityVal: document.getElementById('pcpQualityVal'),
    chkGrayscale: document.getElementById('chkPcpGrayscale'),

    savedBadge: document.getElementById('pcpSavedBadge'),
    origSizeVal: document.getElementById('pcpOrigSizeVal'),
    estLabel: document.getElementById('pcpEstLabel'),
    estSizeVal: document.getElementById('pcpEstSizeVal'),
    savedDetailVal: document.getElementById('pcpSavedDetailVal'),
    btnMeasure: document.getElementById('btnPcpMeasure'),

    inpOutName: document.getElementById('inpPcpOutName'),
    outSuffix: document.getElementById('pcpOutSuffix'),
    progressBox: document.getElementById('pcpProgressBox'),
    progressText: document.getElementById('pcpProgressText'),
    progressFill: document.getElementById('pcpProgressFill'),
    btnCancel: document.getElementById('btnPcpCancel'),
    btnDownload: document.getElementById('btnPcpDownload'),
    ctaLabel: document.getElementById('pcpCtaLabel'),

    mobAdd: document.getElementById('btnPcpMobAdd'),
    mobUndo: document.getElementById('btnPcpMobUndo'),
    mobDownload: document.getElementById('btnPcpMobDownload'),

    modal: document.getElementById('pcpPreviewModal'),
    modalTitle: document.getElementById('pcpModalTitle'),
    modalBody: document.getElementById('pcpModalBody'),
    modalStage: document.getElementById('pcpModalStage'),
    modalCanvas: document.getElementById('pcpModalCanvas'),
    btnModalZoomOut: document.getElementById('btnPcpModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPcpModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPcpModalZoomIn'),
    btnModalClose: document.getElementById('btnPcpModalClose'),
    btnModalPrev: document.getElementById('btnPcpModalPrev'),
    btnModalNext: document.getElementById('btnPcpModalNext'),
    modalCounter: document.getElementById('pcpModalCounter')
  };

  /* ----- Application State ----- */
  var savedGridZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  var initialGridZoom = (savedGridZoom === 'sm' || savedGridZoom === 'md' || savedGridZoom === 'lg') ? savedGridZoom : 'md';

  var state = {
    files: [],          // { id, name, size, pageCount, color, bytes, pdfjsDoc }
    pages: [],          // { uid, fileId, srcPageIndex, aspectRatio }
    focusedUid: null,
    preset: 'balanced', // 'light' | 'balanced' | 'extreme' | 'custom'
    customQuality: 68,  // 10..100
    grayscale: false,
    gridZoom: initialGridZoom,
    mobileSheetOpen: false,
    outNameEdited: false,
    undoStack: [],
    redoStack: [],
    isBusy: false,
    isCompressing: false,
    cancelRequested: false,
    modalUid: null,
    modalZoomMode: 'fit', // 'fit' | 'custom'
    modalZoom: 1,         // 0.75 .. 5.00
    modalAspectRatio: 0.707,
    estimate: {
      signature: '',
      mode: 'none',     // 'none' | 'estimating' | 'estimated' | 'measured'
      bytes: 0,
      keptOriginalCount: 0
    }
  };

  var nextFileId = 1;
  var nextPageUid = 1;

  var fileMap = new Map();
  var cardMap = new Map();
  var compressedCache = new Map(); // signature -> Map<fileId, { bytes: Uint8Array, keptOriginal: boolean }>
  var temporaryCanvases = new Set();
  var activeBlobUrls = new Set();

  var modalRenderSeq = 0;
  var estimateSeq = 0;
  var estimateTimer = null;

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
        else reject(new Error('Failed to encode compressed page'));
      }, mime, quality);
    });
  }

  /* ----- Active Compression Parameters ----- */
  function getEffectiveSettings() {
    if (state.preset === 'custom') {
      var qPct = Math.max(10, Math.min(100, Math.round(Number(state.customQuality) || 68)));
      var q = qPct / 100;
      var scale = Math.round((0.85 + ((qPct - 10) / 90) * 1.00) * 100) / 100;
      return {
        preset: 'custom',
        scale: scale,
        quality: q,
        grayscale: Boolean(state.grayscale)
      };
    }
    var cfg = PRESET_CONFIG[state.preset] || PRESET_CONFIG.balanced;
    return {
      preset: state.preset,
      scale: cfg.scale,
      quality: cfg.quality,
      grayscale: Boolean(state.grayscale)
    };
  }

  function getSettingsSignature(settings) {
    var s = settings || getEffectiveSettings();
    return s.preset + '|sc:' + s.scale.toFixed(2) + '|q:' + Math.round(s.quality * 100) + '|g:' + (s.grayscale ? '1' : '0');
  }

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

  /* ----- Undo / Redo Snapshot Management ----- */
  function captureSnapshot() {
    return {
      fileIds: state.files.map(function (f) { return f.id; }),
      preset: state.preset,
      customQuality: state.customQuality,
      grayscale: state.grayscale,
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

    state.preset = PRESET_CONFIG[snap.preset] || snap.preset === 'custom' ? snap.preset : 'balanced';
    state.customQuality = Math.max(10, Math.min(100, Math.round(Number(snap.customQuality) || 68)));
    state.grayscale = Boolean(snap.grayscale);
    state.focusedUid = snap.focusedUid && getPageIndexByUid(snap.focusedUid) >= 0
      ? snap.focusedUid
      : (state.pages.length ? state.pages[0].uid : null);

    syncControlsFromState();
    syncWorkspaceVisibility();
    syncFileListDom();
    syncGridDom();
    scheduleLiveEstimate(true);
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

  /* ----- PDF Loading & Validation ----- */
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
        var mimeOk = !file.type || file.type === 'application/pdf';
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

        if (addedCount === 0 && state.files.length > 0) {
          pushUndo();
        } else if (addedCount === 0 && state.files.length === 0) {
          state.undoStack = [];
          state.redoStack = [];
        }

        var fileId = nextFileId++;
        var color = FILE_PALETTE[(fileId - 1) % FILE_PALETTE.length];
        var cleanName = sanitizeFilename(file.name, 'document') + '.pdf';

        var rec = {
          id: fileId,
          name: cleanName,
          size: bytes.length,
          pageCount: numPages,
          color: color,
          bytes: bytes,
          pdfjsDoc: pdfjsDoc
        };
        state.files.push(rec);
        fileMap.set(fileId, rec);
        totalCurrent += rec.size;

        for (var p = 0; p < numPages; p++) {
          var pUid = nextPageUid++;
          state.pages.push({
            uid: pUid,
            fileId: fileId,
            srcPageIndex: p,
            aspectRatio: 0.707
          });
          if (state.focusedUid === null) {
            state.focusedUid = pUid;
          }
        }
        addedCount++;
      }

      if (addedCount > 0) {
        updateDefaultOutName();
        syncWorkspaceVisibility();
        syncFileListDom();
        syncGridDom();
        updateDynamicCounters();
        requestScrollScan();
        scheduleBackgroundThumbFallback();
        scheduleLiveEstimate(true);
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
      dom.inpOutName.value = sanitizeFilename(state.files[0].name, 'document') + '-compressed';
    } else if (state.files.length > 1) {
      dom.inpOutName.value = 'compressed-pdfs';
    } else {
      dom.inpOutName.value = 'document-compressed';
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

    compressedCache.forEach(function (sigMap) {
      sigMap.delete(fileId);
    });

    if (state.focusedUid !== null && getPageIndexByUid(state.focusedUid) < 0) {
      state.focusedUid = state.pages.length ? state.pages[0].uid : null;
    }

    if (!state.files.length) {
      state.outNameEdited = false;
      state.estimate = { signature: '', mode: 'none', bytes: 0, keptOriginalCount: 0 };
      if (state.modalUid !== null) closePreviewModal();
    } else if (state.modalUid !== null && getPageIndexByUid(state.modalUid) < 0) {
      closePreviewModal();
    }

    updateDefaultOutName();
    syncWorkspaceVisibility();
    syncFileListDom();
    syncGridDom();
    updateDynamicCounters();
    requestScrollScan();
    scheduleBackgroundThumbFallback();
    if (state.files.length) scheduleLiveEstimate(true);
  }

  function clearWorkspace() {
    if (state.isBusy) return;
    if (window.imgsfix && window.imgsfix.clearWorkspaceNotice) window.imgsfix.clearWorkspaceNotice();
    closePreviewModal();
    estimateSeq++;
    if (estimateTimer) {
      window.clearTimeout(estimateTimer);
      estimateTimer = null;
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
    state.focusedUid = null;
    state.undoStack = [];
    state.redoStack = [];
    state.outNameEdited = false;
    state.estimate = { signature: '', mode: 'none', bytes: 0, keptOriginalCount: 0 };

    fileMap.clear();
    compressedCache.clear();
    cardMap.forEach(function (rec) {
      zeroCanvas(rec.canvas);
    });
    cardMap.clear();
    if (dom.pageGrid) dom.pageGrid.textContent = '';

    updateDefaultOutName();
    syncWorkspaceVisibility();
    syncFileListDom();
    updateDynamicCounters();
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
    if (!fileRec || !fileRec.pdfjsDoc) return;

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
      // Ignore canceled/disposed errors quietly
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
    card.className = 'pcp-card';
    card.setAttribute('role', 'listitem');
    card.tabIndex = 0;
    card.dataset.uid = String(page.uid);

    var head = document.createElement('div');
    head.className = 'pcp-card-head';

    var seqEl = document.createElement('span');
    seqEl.className = 'pcp-card-seq';
    seqEl.textContent = '#' + String(seqIdx + 1);

    var tag = document.createElement('span');
    tag.className = 'pcp-file-tag';
    tag.style.setProperty('--file-fg', fileColor.fg);
    tag.style.setProperty('--file-bg', fileColor.bg);
    tag.textContent = fileLabel;
    tag.title = fileLabel;

    head.appendChild(seqEl);
    head.appendChild(tag);

    var wrap = document.createElement('div');
    wrap.className = 'pcp-thumb-wrap';

    var placeholder = document.createElement('div');
    placeholder.className = 'pcp-thumb-placeholder';

    var canvas = document.createElement('canvas');
    canvas.className = 'pcp-thumb-canvas';

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'pcp-zoom-btn';
    zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 15));
    zoomBtn.setAttribute('aria-label', tr('pdf_ms_preview_page', 'Preview page'));
    zoomBtn.title = tr('pdf_ms_preview_page', 'Preview page');
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPreviewModal(page.uid);
    });

    wrap.appendChild(placeholder);
    wrap.appendChild(canvas);
    wrap.appendChild(zoomBtn);

    var foot = document.createElement('div');
    foot.className = 'pcp-card-foot';

    var pageNumEl = document.createElement('span');
    pageNumEl.textContent = (isAr() ? 'صفحة ' : 'Page ') + String(page.srcPageIndex + 1);

    var zoomHintEl = document.createElement('span');
    zoomHintEl.textContent = tr('pdf_ms_preview_page', 'Preview page');

    foot.appendChild(pageNumEl);
    foot.appendChild(zoomHintEl);

    card.appendChild(head);
    card.appendChild(wrap);
    card.appendChild(foot);

    card.addEventListener('click', function () {
      state.focusedUid = page.uid;
      updateCardStates();
    });
    card.addEventListener('dblclick', function () {
      openPreviewModal(page.uid);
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
      zoomHintEl: zoomHintEl,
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
      rec.zoomHintEl.textContent = previewLbl;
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
      emptyP.className = 'pcp-file-empty';
      emptyP.setAttribute('data-i18n', 'pdf_ms_no_files');
      emptyP.textContent = tr('pdf_ms_no_files', 'No PDF files loaded yet.');
      dom.fileList.appendChild(emptyP);
      return;
    }

    var pageWord = isAr() ? 'صفحة' : 'p';
    var sig = getSettingsSignature(getEffectiveSettings());
    var sigCache = compressedCache.get(sig);

    for (var i = 0; i < state.files.length; i++) {
      (function (fileRec) {
        var row = document.createElement('div');
        row.className = 'pcp-file-row';

        var swatch = document.createElement('span');
        swatch.className = 'pcp-file-swatch';
        swatch.style.background = fileRec.color.dot;

        var nameEl = document.createElement('span');
        nameEl.className = 'pcp-file-name';
        nameEl.textContent = fileRec.name;
        nameEl.title = fileRec.name;

        var metaEl = document.createElement('span');
        metaEl.className = 'pcp-file-meta';
        var cached = sigCache ? sigCache.get(fileRec.id) : null;
        if (cached && cached.bytes) {
          metaEl.textContent = formatBytes(fileRec.size) + ' → ' + formatBytes(cached.bytes.length);
        } else {
          metaEl.textContent = fileRec.pageCount + ' ' + pageWord + ' · ' + formatBytes(fileRec.size);
        }

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'pcp-file-del';
        delBtn.textContent = '×';
        var rmLbl = tr('pdf_ms_remove_file', 'Remove file');
        delBtn.setAttribute('aria-label', rmLbl + ' ' + fileRec.name);
        delBtn.title = rmLbl;
        delBtn.addEventListener('click', function () {
          removeFile(fileRec.id);
        });

        row.appendChild(swatch);
        row.appendChild(nameEl);
        row.appendChild(metaEl);
        row.appendChild(delBtn);
        dom.fileList.appendChild(row);
      })(state.files[i]);
    }
  }

  /* ----- Core Page Compression Renderer (Grayscale + Scan Bounds + Zero-Canvas) ----- */
  async function renderCompressedPageImage(pdfPage, settings) {
    var baseVp = pdfPage.getViewport({ scale: 1 });
    var targetScale = Math.max(0.4, settings.scale || 1.30);

    // Clamp oversized MediaBox scans (e.g. 2480x3508 pt 300-DPI pages) to real target DPI pixel ceiling
    var maxLongestPx = Math.max(850, Math.round(1050 * targetScale));
    var baseLongest = Math.max(1, baseVp.width, baseVp.height);
    if (baseLongest * targetScale > maxLongestPx) {
      targetScale = maxLongestPx / baseLongest;
    }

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
      var ctx = canvas.getContext('2d', {
        alpha: false,
        willReadFrequently: Boolean(settings.grayscale)
      });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;

      if (settings.grayscale) {
        var imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        var px = imgData.data;
        for (var p = 0; p < px.length; p += 4) {
          var lum = (px[p] * 0.299 + px[p + 1] * 0.587 + px[p + 2] * 0.114) | 0;
          px[p] = lum;
          px[p + 1] = lum;
          px[p + 2] = lum;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      var jpegBlob = await canvasToBlob(canvas, 'image/jpeg', settings.quality);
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

  /* ----- Single PDF Compression With Zero-Bloat Guarantee ----- */
  async function compressSingleFile(fileRec, settings, onPageStep, abortCheck) {
    var sig = getSettingsSignature(settings);
    var sigMap = compressedCache.get(sig);
    if (sigMap && sigMap.has(fileRec.id)) {
      var hit = sigMap.get(fileRec.id);
      if (typeof onPageStep === 'function') {
        onPageStep(fileRec.pageCount, fileRec.pageCount);
      }
      return hit;
    }

    var outDoc = await PDFDocument.create();
    var totalPages = fileRec.pageCount || fileRec.pdfjsDoc.numPages || 0;

    for (var p = 1; p <= totalPages; p++) {
      if (abortCheck && abortCheck()) {
        throw new Error('USER_CANCELLED');
      }
      var pdfPage = await fileRec.pdfjsDoc.getPage(p);
      var rendered = await renderCompressedPageImage(pdfPage, settings);
      var embedded = await outDoc.embedJpg(rendered.jpegBytes);
      var newPage = outDoc.addPage([rendered.ptWidth, rendered.ptHeight]);
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: rendered.ptWidth,
        height: rendered.ptHeight
      });
      rendered.jpegBytes = null;

      if (typeof onPageStep === 'function') {
        onPageStep(p, totalPages);
      }
      if (p % 2 === 0) {
        await new Promise(function (r) { window.setTimeout(r, 0); });
      }
    }

    var compressedBytes = await outDoc.save({ useObjectStreams: true });
    var keptOriginal = false;
    var finalBytes = compressedBytes;

    if (fileRec.bytes && compressedBytes.length >= fileRec.bytes.length) {
      finalBytes = fileRec.bytes;
      keptOriginal = true;
    }

    var entry = { bytes: finalBytes, keptOriginal: keptOriginal };
    if (!sigMap) {
      if (compressedCache.size > 6) {
        var firstKey = compressedCache.keys().next().value;
        if (firstKey !== undefined) compressedCache.delete(firstKey);
      }
      sigMap = new Map();
      compressedCache.set(sig, sigMap);
    }
    sigMap.set(fileRec.id, entry);
    return entry;
  }

  /* ----- Live Size Estimation & Exact Preview Comparison ----- */
  function scheduleLiveEstimate(immediate) {
    if (estimateTimer) {
      window.clearTimeout(estimateTimer);
      estimateTimer = null;
    }

    if (!state.files.length) {
      state.estimate = { signature: '', mode: 'none', bytes: 0, keptOriginalCount: 0 };
      updateComparisonCard();
      return;
    }

    var settings = getEffectiveSettings();
    var sig = getSettingsSignature(settings);
    var sigMap = compressedCache.get(sig);

    if (sigMap) {
      var allCached = true;
      var exactSum = 0;
      var keptSum = 0;
      for (var i = 0; i < state.files.length; i++) {
        var c = sigMap.get(state.files[i].id);
        if (!c) {
          allCached = false;
          break;
        }
        exactSum += c.bytes.length;
        if (c.keptOriginal) keptSum++;
      }
      if (allCached) {
        state.estimate = {
          signature: sig,
          mode: 'measured',
          bytes: exactSum,
          keptOriginalCount: keptSum
        };
        updateComparisonCard();
        return;
      }
    }

    state.estimate = {
      signature: sig,
      mode: 'estimating',
      bytes: 0,
      keptOriginalCount: 0
    };
    updateComparisonCard();

    var delay = immediate ? 80 : 220;
    estimateTimer = window.setTimeout(function () {
      runBackgroundSampleEstimate(sig, settings);
    }, delay);
  }

  async function runBackgroundSampleEstimate(sig, settings) {
    var seq = ++estimateSeq;
    if (!state.files.length) return;

    try {
      var totalOrig = getTotalOriginalBytes();
      var totalRawEst = 0;

      for (var f = 0; f < state.files.length; f++) {
        if (seq !== estimateSeq) return;
        var fRec = state.files[f];
        if (!fRec || !fRec.pdfjsDoc) continue;
        var pCount = Math.max(1, fRec.pageCount || fRec.pdfjsDoc.numPages || 1);

        // Pick up to 3 representative page numbers (1-based) per file without duplicates
        var picks = [1];
        if (pCount >= 3) picks.push(Math.max(2, Math.ceil(pCount / 2)));
        if (pCount >= 6) picks.push(pCount);
        var uniquePicks = [];
        for (var k = 0; k < picks.length; k++) {
          if (uniquePicks.indexOf(picks[k]) < 0) uniquePicks.push(picks[k]);
        }

        var fileSampleBytes = 0;
        var sampledCount = 0;
        for (var s = 0; s < uniquePicks.length; s++) {
          if (seq !== estimateSeq) return;
          var pdfPage = await fRec.pdfjsDoc.getPage(uniquePicks[s]);
          var rendered = await renderCompressedPageImage(pdfPage, settings);
          fileSampleBytes += rendered.jpegBytes.length + 680;
          rendered.jpegBytes = null;
          sampledCount++;
        }

        var avgPerFilePage = sampledCount > 0 ? fileSampleBytes / sampledCount : 0;
        totalRawEst += Math.round(avgPerFilePage * pCount + 1600);
      }

      if (seq !== estimateSeq) return;
      if (sig !== getSettingsSignature(getEffectiveSettings())) return;

      var clampedEst = totalRawEst >= totalOrig ? totalOrig : Math.max(1024, totalRawEst);

      state.estimate = {
        signature: sig,
        mode: 'estimated',
        bytes: clampedEst,
        keptOriginalCount: totalRawEst >= totalOrig ? state.files.length : 0
      };
      updateComparisonCard();
    } catch (_err) {
      // Fallback gracefully if page disposal occurred mid-sample
    }
  }

  function updateComparisonCard() {
    var origBytes = getTotalOriginalBytes();
    if (dom.origSizeVal) {
      dom.origSizeVal.textContent = formatBytes(origBytes);
    }

    if (!state.files.length || origBytes <= 0) {
      if (dom.estLabel) dom.estLabel.textContent = tr('pcp_est_size_lbl', 'Estimated Size');
      if (dom.estSizeVal) dom.estSizeVal.textContent = '—';
      if (dom.savedDetailVal) dom.savedDetailVal.textContent = '—';
      if (dom.savedBadge) {
        dom.savedBadge.textContent = '—';
        dom.savedBadge.classList.add('is-neutral');
      }
      return;
    }

    var mode = state.estimate.mode;
    if (mode === 'estimating') {
      if (dom.estLabel) dom.estLabel.textContent = tr('pcp_est_size_lbl', 'Estimated Size');
      if (dom.estSizeVal) dom.estSizeVal.textContent = tr('pcp_preview_updating', 'Estimating...');
      if (dom.savedDetailVal) dom.savedDetailVal.textContent = '…';
      if (dom.savedBadge) {
        dom.savedBadge.textContent = '…';
        dom.savedBadge.classList.add('is-neutral');
      }
      return;
    }

    var targetBytes = state.estimate.bytes > 0 ? state.estimate.bytes : origBytes;
    var isMeasured = mode === 'measured';
    if (dom.estLabel) {
      dom.estLabel.textContent = isMeasured
        ? tr('pcp_meas_size_lbl', 'Compressed Size')
        : tr('pcp_est_size_lbl', 'Estimated Size');
    }

    var savedBytes = Math.max(0, origBytes - targetBytes);
    var savedPct = origBytes > 0 ? Math.max(0, Math.round((savedBytes / origBytes) * 100)) : 0;

    if (dom.estSizeVal) {
      dom.estSizeVal.textContent = (isMeasured ? '' : '~') + formatBytes(targetBytes);
    }
    if (dom.savedDetailVal) {
      dom.savedDetailVal.textContent = savedBytes > 0
        ? ('-' + formatBytes(savedBytes))
        : tr('pcp_saved_already', 'Already at smallest size');
    }
    if (dom.savedBadge) {
      if (savedPct > 0) {
        dom.savedBadge.textContent = tr('pcp_saved_pct_prefix', 'Saved ') + savedPct + '%';
        dom.savedBadge.classList.remove('is-neutral');
      } else {
        dom.savedBadge.textContent = tr('pcp_saved_already', 'Already at smallest size');
        dom.savedBadge.classList.add('is-neutral');
      }
    }
  }

  /* ----- Measure All / Preview Compression & Export Download ----- */
  function setProgress(active, done, total, label) {
    if (!dom.progressBox) return;
    dom.progressBox.classList.toggle('hide', !active);
    if (!active) return;
    var pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    if (dom.progressText) dom.progressText.textContent = label || (pct + '%');
    if (dom.progressFill) dom.progressFill.style.width = pct + '%';
  }

  async function processAllFilesAndOptionDownload(shouldDownload) {
    if (state.isBusy || !state.files.length) return;

    state.isBusy = true;
    state.isCompressing = true;
    state.cancelRequested = false;
    updateHistoryButtons();
    updateDynamicCounters();

    var settings = getEffectiveSettings();
    var totalPagesAll = Math.max(1, state.pages.length);
    var completedBeforeFile = 0;
    var results = [];
    var keptOriginalCount = 0;
    var totalOutBytes = 0;

    try {
      setProgress(true, 0, totalPagesAll, tr('pcp_compressing_prefix', 'Compressing page') + ' 1 / ' + totalPagesAll);

      for (var fIdx = 0; fIdx < state.files.length; fIdx++) {
        if (state.cancelRequested) throw new Error('USER_CANCELLED');
        var fileRec = state.files[fIdx];

        var res = await compressSingleFile(
          fileRec,
          settings,
          function (pDone, pTotal) {
            var cur = completedBeforeFile + pDone;
            setProgress(
              true,
              cur,
              totalPagesAll,
              tr('pcp_compressing_prefix', 'Compressing page') + ' ' + cur + ' / ' + totalPagesAll
            );
          },
          function () { return state.cancelRequested; }
        );

        completedBeforeFile += (fileRec.pageCount || 1);
        totalOutBytes += res.bytes.length;
        if (res.keptOriginal) keptOriginalCount++;
        results.push({ fileRec: fileRec, bytes: res.bytes, keptOriginal: res.keptOriginal });
      }

      var sig = getSettingsSignature(settings);
      state.estimate = {
        signature: sig,
        mode: 'measured',
        bytes: totalOutBytes,
        keptOriginalCount: keptOriginalCount
      };
      syncFileListDom();
      updateComparisonCard();

      if (!shouldDownload) {
        if (keptOriginalCount === results.length) {
          showToast(tr('pcp_kept_smaller', 'Already optimized — kept original smaller file'), 'info');
        } else {
          showToast(tr('pcp_preview_ready', 'Compression preview updated with exact file sizes!'), 'ok');
        }
        return;
      }

      var outBase = sanitizeFilename(dom.inpOutName ? dom.inpOutName.value : '', state.files.length > 1 ? 'compressed-pdfs' : 'document-compressed');

      if (results.length === 1) {
        var single = results[0];
        var blob = new Blob([single.bytes], { type: 'application/pdf' });
        downloadBlob(blob, outBase + '.pdf');
        if (single.keptOriginal) {
          showToast(tr('pcp_kept_smaller', 'Already optimized — kept original smaller file'), 'info');
        } else {
          showToast(tr('pcp_export_ok', 'Compressed PDF downloaded!'), 'ok');
        }
      } else {
        setProgress(true, totalPagesAll, totalPagesAll, tr('pcp_packing_zip', 'Preparing compressed ZIP archive...'));
        var zip = new JSZip();
        var usedNames = new Set();

        for (var r = 0; r < results.length; r++) {
          var item = results[r];
          var base = sanitizeFilename(item.fileRec.name, 'document') + '-compressed';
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

        if (keptOriginalCount > 0) {
          showToast(tr('pcp_kept_smaller', 'Already optimized — kept original smaller file'), 'info');
        } else {
          showToast(tr('pcp_export_zip_ok', 'Compressed ZIP archive downloaded!'), 'ok');
        }
      }
    } catch (err) {
      if (err && err.message === 'USER_CANCELLED') {
        showToast(tr('pdf_ic_cancelled', 'Cancelled.'), 'info');
      } else {
        console.error('PDF compress error:', err);
        showToast(tr('pdf_ms_export_err', 'Failed to build PDF file.'), 'err');
      }
    } finally {
      setProgress(false, 0, 1, '');
      state.isBusy = false;
      state.isCompressing = false;
      state.cancelRequested = false;
      updateHistoryButtons();
      updateDynamicCounters();
    }
  }

  /* ----- Full-Resolution Compressed Preview Modal (Unified 94vh) ----- */
  function layoutModalStage() {
    if (!dom.modalStage || !dom.modalBody || !dom.modal || !dom.modal.classList.contains('is-open')) return;
    var ar = Math.max(0.25, state.modalAspectRatio || 0.707);
    var padX = 24;
    var padY = 24;
    var availW = Math.max(160, dom.modalBody.clientWidth - padX);
    var availH = Math.max(160, dom.modalBody.clientHeight - padY);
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
    var idx = getPageIndexByUid(uid);
    if (idx < 0 || !dom.modal) return;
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

  function stepModal(delta) {
    if (state.modalUid === null || !state.pages.length) return;
    var curIdx = getPageIndexByUid(state.modalUid);
    if (curIdx < 0) return;
    var nextIdx = Math.max(0, Math.min(state.pages.length - 1, curIdx + delta));
    if (nextIdx === curIdx) return;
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
    if (dom.btnModalPrev) dom.btnModalPrev.disabled = idx <= 0;
    if (dom.btnModalNext) dom.btnModalNext.disabled = idx >= state.pages.length - 1;

    var blobUrl = null;
    var img = null;
    try {
      var settings = getEffectiveSettings();
      var pdfPage = await fileRec.pdfjsDoc.getPage(page.srcPageIndex + 1);
      if (seq !== modalRenderSeq) return;

      var rendered = await renderCompressedPageImage(pdfPage, settings);
      if (seq !== modalRenderSeq) return;

      var ar = Math.max(0.25, rendered.ptWidth / Math.max(1, rendered.ptHeight));
      state.modalAspectRatio = ar;
      if (dom.modalStage) {
        dom.modalStage.style.setProperty('--page-ar', ar.toFixed(4));
      }
      layoutModalStage();
      updateModalZoomControls();

      var jpegBlob = new Blob([rendered.jpegBytes], { type: 'image/jpeg' });
      rendered.jpegBytes = null;
      blobUrl = URL.createObjectURL(jpegBlob);
      activeBlobUrls.add(blobUrl);

      img = await new Promise(function (resolve, reject) {
        var imageEl = new Image();
        imageEl.onload = function () { resolve(imageEl); };
        imageEl.onerror = function () { reject(new Error('Preview load error')); };
        imageEl.src = blobUrl;
      });
      if (seq !== modalRenderSeq) return;

      var w = Math.min(MAX_CANVAS_DIM, Math.max(1, img.naturalWidth || 800));
      var h = Math.min(MAX_CANVAS_DIM, Math.max(1, Math.round(w / ar)));
      dom.modalCanvas.width = w;
      dom.modalCanvas.height = h;
      var ctx = dom.modalCanvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
    } catch (_err) {
      // Ignore canceled preview transitions
    } finally {
      if (blobUrl) {
        activeBlobUrls.delete(blobUrl);
        try { URL.revokeObjectURL(blobUrl); } catch (_e) {}
      }
      img = null;
    }
  }

  /* ----- UI Controls & State Sync ----- */
  function setPreset(nextPreset, skipHistory) {
    if (nextPreset !== 'light' && nextPreset !== 'balanced' && nextPreset !== 'extreme' && nextPreset !== 'custom') {
      nextPreset = 'balanced';
    }
    if (state.preset === nextPreset) return;
    if (!skipHistory && state.files.length) pushUndo();
    state.preset = nextPreset;
    syncControlsFromState();
    syncFileListDom();
    scheduleLiveEstimate(true);
    updateDynamicCounters();
    if (state.modalUid !== null && dom.modal && dom.modal.classList.contains('is-open')) {
      renderModalPreview();
    }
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
    for (var i = 0; i < dom.presetBtns.length; i++) {
      var btn = dom.presetBtns[i];
      var active = btn.dataset.pcpPreset === state.preset;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    }

    if (dom.customBox) {
      dom.customBox.classList.toggle('hide', state.preset !== 'custom');
    }
    if (dom.inpQuality && Number(dom.inpQuality.value) !== state.customQuality) {
      dom.inpQuality.value = String(state.customQuality);
    }
    if (dom.qualityVal) {
      dom.qualityVal.textContent = state.customQuality + '%';
    }
    if (dom.chkGrayscale) {
      dom.chkGrayscale.checked = Boolean(state.grayscale);
    }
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
    if (dom.btnMeasure) dom.btnMeasure.disabled = fCount === 0 || state.isBusy;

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
        ? tr('pcp_export_zip_cta', 'Compress & Download ZIP')
        : tr('pcp_export_cta', 'Compress & Download PDF');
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

    updateComparisonCard();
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

    for (var i = 0; i < dom.presetBtns.length; i++) {
      dom.presetBtns[i].addEventListener('click', function () {
        setPreset(this.dataset.pcpPreset, false);
      });
    }

    if (dom.inpQuality) {
      var qualityBeforeSlide = state.customQuality;
      dom.inpQuality.addEventListener('pointerdown', function () {
        qualityBeforeSlide = state.customQuality;
      });
      dom.inpQuality.addEventListener('input', function () {
        var q = Math.max(10, Math.min(100, Math.round(Number(this.value) || 68)));
        state.customQuality = q;
        if (dom.qualityVal) dom.qualityVal.textContent = q + '%';
        syncFileListDom();
        scheduleLiveEstimate(false);
      });
      dom.inpQuality.addEventListener('change', function () {
        var q = Math.max(10, Math.min(100, Math.round(Number(this.value) || 68)));
        if (q !== qualityBeforeSlide && state.files.length) {
          var saved = state.customQuality;
          state.customQuality = qualityBeforeSlide;
          pushUndo();
          state.customQuality = saved;
        }
        scheduleLiveEstimate(true);
        if (state.modalUid !== null && dom.modal && dom.modal.classList.contains('is-open')) {
          renderModalPreview();
        }
      });
    }

    if (dom.chkGrayscale) {
      dom.chkGrayscale.addEventListener('change', function () {
        if (state.files.length) pushUndo();
        state.grayscale = Boolean(this.checked);
        syncFileListDom();
        scheduleLiveEstimate(true);
        if (state.modalUid !== null && dom.modal && dom.modal.classList.contains('is-open')) {
          renderModalPreview();
        }
      });
    }

    if (dom.inpOutName) {
      dom.inpOutName.addEventListener('input', function () {
        state.outNameEdited = true;
      });
    }

    if (dom.btnMeasure) {
      dom.btnMeasure.addEventListener('click', function () {
        processAllFilesAndOptionDownload(false);
      });
    }

    var startDownload = function () {
      processAllFilesAndOptionDownload(true);
    };
    if (dom.btnDownload) dom.btnDownload.addEventListener('click', startDownload);
    if (dom.mobDownload) dom.mobDownload.addEventListener('click', startDownload);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', startDownload);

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

    // Physical Keyboard Shortcuts via e.code (works in EN & AR layouts)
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
          processAllFilesAndOptionDownload(true);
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
      } else if (e.code === 'Space') {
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
      updateDynamicCounters();
    });

    window.addEventListener('beforeunload', function () {
      estimateSeq++;
      modalRenderSeq++;
      cleanupAllCanvases();
      cleanupAllBlobUrls();
      for (var i = 0; i < state.files.length; i++) {
        var f = state.files[i];
        if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
          try { f.pdfjsDoc.destroy(); } catch (_e) {}
        }
        f.bytes = null;
      }
      compressedCache.clear();
    });
  }

  /* ----- Init ----- */
  setGridZoom(state.gridZoom);
  syncControlsFromState();
  syncWorkspaceVisibility();
  updateDynamicCounters();
  bindEvents();
}());
