import { PDFDocument } from 'pdf-lib';
import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_PDF_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB workspace guard
  var MAX_CANVAS_PIXELS = 64000000;            // 64 MP safety clamp
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 210, md: 280, lg: 380 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_ppr_zoom';

  var CLARITY_PRESETS = {
    standard: { scale: 1.75, maxDim: 2200, quality: 0.88 },
    high:     { scale: 2.55, maxDim: 3200, quality: 0.92 },
    hd:       { scale: 3.6,  maxDim: 4200, quality: 0.95 }
  };

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)' }
  ];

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
    var base = String(raw || fallback || 'protected-document')
      .replace(/\.pdf$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/\.\.+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'protected-document';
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

  function generateStrongOwnerSecret() {
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*_-';
    var out = '';
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      var buf = new Uint8Array(24);
      window.crypto.getRandomValues(buf);
      for (var i = 0; i < buf.length; i++) {
        out += chars.charAt(buf[i] % chars.length);
      }
      return out;
    }
    return 'OwnerLock_' + String(Date.now()) + '_' + String(Math.random()).slice(2);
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
    eyeOpen: ['M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
    eyeClosed: ['M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94', 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19', 'M14.12 14.12a3 3 0 1 1-4.24-4.24', 'M1 1l22 22']
  };

  function setEyeButtonIcon(btn, revealed) {
    if (!btn) return;
    while (btn.firstChild) btn.removeChild(btn.firstChild);
    btn.appendChild(createSvgIcon(revealed ? ICONS.eyeClosed : ICONS.eyeOpen, 16));
    var lbl = revealed ? tr('ppr_hide_pw', 'Hide password') : tr('ppr_show_pw', 'Show password');
    btn.setAttribute('aria-label', lbl);
    btn.title = lbl;
  }

  /* ----- Password Strength Scoring ----- */
  function evaluatePasswordStrength(pwd) {
    var val = String(pwd || '');
    if (!val.length) return 'none';
    var score = 0;
    if (val.length >= 6) score += 1;
    if (val.length >= 10) score += 1;
    if (val.length >= 14) score += 1;
    if (/[a-z]/.test(val) && /[A-Z]/.test(val)) score += 1;
    if (/\d/.test(val)) score += 1;
    if (/[^A-Za-z0-9]/.test(val)) score += 1;

    if (val.length < 6 || score <= 2) return 'weak';
    if (score <= 4) return 'medium';
    return 'strong';
  }

  /* ----- DOM References ----- */
  var dom = {
    fileInput: document.getElementById('pprFileInput'),

    btnAddFiles: document.getElementById('btnPprAddFiles'),
    btnUndo: document.getElementById('btnPprUndo'),
    btnRedo: document.getElementById('btnPprRedo'),
    btnClearAll: document.getElementById('btnPprClearAll'),
    inlineAdd: document.getElementById('btnPprInlineAdd'),
    inlineUndo: document.getElementById('btnPprInlineUndo'),

    modeSummary: document.getElementById('pprModeSummary'),
    metaStats: document.getElementById('pprMetaStats'),
    zoomSwitch: document.getElementById('pprZoomSwitch'),
    stageDrop: document.getElementById('pprStageDrop'),
    dropzone: document.getElementById('pprDropzone'),
    dropCard: document.getElementById('pprDropCard'),
    gridScroll: document.getElementById('pprGridScroll'),
    grid: document.getElementById('pprPageGrid'),

    dock: document.getElementById('pprDock'),
    dockBody: document.getElementById('pprDockBody'),
    sheetTitle: document.getElementById('pprSheetTitle'),
    btnSheetClose: document.getElementById('btnPprSheetClose'),
    tabBtns: Array.prototype.slice.call(document.querySelectorAll('[data-ppr-tab]')),
    tabPanes: Array.prototype.slice.call(document.querySelectorAll('[data-ppr-pane]')),
    pwTabDot: document.getElementById('pprPwTabDot'),
    flTabDot: document.getElementById('pprFlTabDot'),

    topMobDownload: document.getElementById('btnPprTopMobDownload'),
    mobAdd: document.getElementById('btnPprMobAdd'),
    mobUndo: document.getElementById('btnPprMobUndo'),
    mobDownload: document.getElementById('btnPprMobDownload'),

    // Password Controls
    chkPwEnabled: document.getElementById('chkPprPwEnabled'),
    pwControlsWrap: document.getElementById('pprPwControlsWrap'),
    inpPassword: document.getElementById('inpPprPassword'),
    inpConfirm: document.getElementById('inpPprConfirm'),
    btnTogglePw1: document.getElementById('btnPprTogglePw1'),
    btnTogglePw2: document.getElementById('btnPprTogglePw2'),
    strengthWrap: document.getElementById('pprStrengthWrap'),
    strengthText: document.getElementById('pprStrengthText'),
    matchHint: document.getElementById('pprMatchHint'),
    chkPermPrint: document.getElementById('chkPprPermPrint'),
    chkPermCopy: document.getElementById('chkPprPermCopy'),
    chkPermModify: document.getElementById('chkPprPermModify'),

    // Flatten & Lock Controls
    chkFlattenForms: document.getElementById('chkPprFlattenForms'),
    chkAntiCopy: document.getElementById('chkPprAntiCopy'),
    clarityBox: document.getElementById('pprClarityBox'),
    clarityBtns: Array.prototype.slice.call(document.querySelectorAll('[data-ppr-clarity]')),
    clarityHint: document.getElementById('pprClarityHint'),

    // Footer & Progress
    inpOutName: document.getElementById('inpPprOutName'),
    progressBox: document.getElementById('pprProgressBox'),
    progressText: document.getElementById('pprProgressText'),
    btnCancel: document.getElementById('btnPprCancel'),
    progressFill: document.getElementById('pprProgressFill'),
    btnExport: document.getElementById('btnPprExport'),
    ctaLabel: document.getElementById('pprCtaLabel'),

    // Preview Modal
    modal: document.getElementById('pprPreviewModal'),
    modalTitle: document.getElementById('pprModalTitle'),
    modalBody: document.getElementById('pprModalBody'),
    modalStage: document.getElementById('pprModalStage'),
    modalCanvas: document.getElementById('pprModalCanvas'),
    modalCounter: document.getElementById('pprModalCounter'),
    btnModalZoomOut: document.getElementById('btnPprModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPprModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPprModalZoomIn'),
    btnModalClose: document.getElementById('btnPprModalClose'),
    btnModalPrev: document.getElementById('btnPprModalPrev'),
    btnModalNext: document.getElementById('btnPprModalNext')
  };

  /* ----- Workspace State ----- */
  var savedZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  if (savedZoom !== 'sm' && savedZoom !== 'md' && savedZoom !== 'lg') savedZoom = 'md';

  var nextFileId = 1;
  var nextPageUid = 1;
  var temporaryCanvases = new Set();

  var state = {
    activeTab: 'password',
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
    focusedUid: null,

    pw: {
      enabled: true,
      password: '',
      confirm: '',
      allowPrint: true,
      allowCopy: false,
      allowModify: false
    },

    fl: {
      flattenForms: false,
      antiCopyLock: false,
      clarity: 'high' // 'standard' | 'high' | 'hd'
    },

    undoStack: [],
    redoStack: []
  };

  /* ----- Lazy Thumbnail & Modal Render Cache ----- */
  var cardMap = new Map();
  var renderQueue = [];
  var activeRenders = 0;
  var MAX_CONCURRENT_RENDERS = 2;
  var modalRenderTask = null;
  var thumbObserver = null;
  var bgFallbackTimer = null;
  var scrollScanRaf = 0;
  var mobileMq = (typeof window.matchMedia === 'function') ? window.matchMedia('(max-width: 1024px)') : null;

  function isMobileViewport() {
    return mobileMq ? mobileMq.matches : (window.innerWidth <= 1024);
  }

  function clearSensitivePasswords() {
    state.pw.password = '';
    state.pw.confirm = '';
    if (dom.inpPassword) {
      dom.inpPassword.value = '';
      dom.inpPassword.type = 'password';
    }
    if (dom.inpConfirm) {
      dom.inpConfirm.value = '';
      dom.inpConfirm.type = 'password';
    }
    setEyeButtonIcon(dom.btnTogglePw1, false);
    setEyeButtonIcon(dom.btnTogglePw2, false);
    updatePasswordStrengthAndMatch();
  }

  function cleanupTempCanvases() {
    temporaryCanvases.forEach(function (c) {
      zeroCanvas(c);
    });
    temporaryCanvases.clear();
  }

  /* ----- IntersectionObserver & Render Queue ----- */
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

  /* ----- Snapshot / Undo & Redo (Non-secret settings only; never store passwords) ----- */
  function cloneSnapshot() {
    return {
      focusedUid: state.focusedUid,
      pwEnabled: state.pw.enabled,
      allowPrint: state.pw.allowPrint,
      allowCopy: state.pw.allowCopy,
      allowModify: state.pw.allowModify,
      flattenForms: state.fl.flattenForms,
      antiCopyLock: state.fl.antiCopyLock,
      clarity: state.fl.clarity
    };
  }

  function pushUndo() {
    state.undoStack.push(cloneSnapshot());
    if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
    state.redoStack = [];
    updateHistoryButtons();
  }

  function restoreSnapshot(snap) {
    if (!snap) return;
    var validUids = new Set(state.pages.map(function (p) { return p.uid; }));
    state.focusedUid = validUids.has(snap.focusedUid)
      ? snap.focusedUid
      : (state.pages.length ? state.pages[0].uid : null);
    state.pw.enabled = Boolean(snap.pwEnabled);
    state.pw.allowPrint = Boolean(snap.allowPrint);
    state.pw.allowCopy = Boolean(snap.allowCopy);
    state.pw.allowModify = Boolean(snap.allowModify);
    state.fl.flattenForms = Boolean(snap.flattenForms);
    state.fl.antiCopyLock = Boolean(snap.antiCopyLock);
    state.fl.clarity = CLARITY_PRESETS[snap.clarity] ? snap.clarity : 'high';

    syncControlsFromState();
    updateCardStates();
    updateDynamicCounters();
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

  /* ----- Page Lookups ----- */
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

        // Reject already password-protected / encrypted PDFs politely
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
            srcPageIndex: p,
            visW: 0,
            visH: 0
          });
          if (!state.focusedUid) state.focusedUid = pageUid;
          addedPagesCount++;
        }

        if (state.files.length === 1 && addedFilesCount === 0) {
          var baseStem = sanitizeFilename(file.name, 'protected-document');
          dom.inpOutName.value = baseStem + '-protected';
        }

        runningTotal += file.size;
        addedFilesCount++;
      }

      if (addedFilesCount > 0) {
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
    state.focusedUid = null;
    state.undoStack = [];
    state.redoStack = [];
    dom.inpOutName.value = 'protected-document';
    clearSensitivePasswords();
    cleanupTempCanvases();

    syncGridDom();
    updateDynamicCounters();
  }

  /* ----- Thumbnail Render Queue ----- */
  function enqueueThumbRender(uid, highPriority) {
    if (state.isExporting) return;
    var rec = cardMap.get(uid);
    if (!rec) return;
    var neededKey = state.zoom + ':' + String(uid);
    if (rec.renderedKey === neededKey && rec.hasBaseRender) return;
    if (renderQueue.indexOf(uid) !== -1) return;

    if (highPriority) renderQueue.unshift(uid);
    else renderQueue.push(uid);
    pumpRenderQueue();
  }

  function pumpRenderQueue() {
    if (state.isExporting) return;
    while (activeRenders < MAX_CONCURRENT_RENDERS && renderQueue.length > 0) {
      var uid = renderQueue.shift();
      var rec = cardMap.get(uid);
      if (!rec) continue;
      var neededKey = state.zoom + ':' + String(uid);
      if (rec.renderedKey === neededKey && rec.hasBaseRender) continue;

      activeRenders++;
      renderPageThumbnail(uid).finally(function () {
        activeRenders--;
        pumpRenderQueue();
      });
    }
  }

  async function renderPageThumbnail(uid) {
    var rec = cardMap.get(uid);
    var idx = getPageIndexByUid(uid);
    if (!rec || idx === -1) return;
    var item = state.pages[idx];
    var fileRec = getFileById(item.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    var neededKey = state.zoom + ':' + String(uid);
    if (rec.renderedKey === neededKey && rec.hasBaseRender) return;

    if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
      try { rec.renderTask.cancel(); } catch (_e) {}
      rec.renderTask = null;
    }

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(item.srcPageIndex + 1);
      if (!cardMap.has(uid)) return;

      var baseVp = pdfPage.getViewport({ scale: 1 });
      var visW = Math.max(1, baseVp.width);
      var visH = Math.max(1, baseVp.height);
      var ar = visW / visH;

      item.visW = visW;
      item.visH = visH;
      rec.stage.style.setProperty('--page-ar', Math.max(0.25, ar).toFixed(4));
      rec.stage.classList.toggle('is-wide', ar > 0.78);
      rec.dimEl.textContent = Math.round(visW) + ' × ' + Math.round(visH) + ' pt';

      var targetWidth = THUMB_TARGET_WIDTHS[state.zoom] || 280;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var scale = Math.min(2.2, (targetWidth * dpr) / visW);
      var vp = pdfPage.getViewport({ scale: scale });

      rec.canvas.width = Math.max(1, Math.floor(vp.width));
      rec.canvas.height = Math.max(1, Math.floor(vp.height));
      rec.canvas.dir = 'ltr';
      var ctx = rec.canvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, rec.canvas.width, rec.canvas.height);

      rec.renderTask = pdfPage.render({ canvasContext: ctx, viewport: vp });
      await rec.renderTask.promise;
      rec.renderTask = null;

      rec.renderedKey = neededKey;
      rec.hasBaseRender = true;
      rec.wrap.classList.add('is-rendered');
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Thumbnail render skip:', err);
      }
    }
  }

  function scanVisibleCardsForRender() {
    if (state.isExporting) return;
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
    bgFallbackTimer = setTimeout(function () {
      bgFallbackTimer = null;
      if (state.isExporting) return;
      var pending = 0;
      for (var i = 0; i < state.pages.length; i++) {
        var uid = state.pages[i].uid;
        var rec = cardMap.get(uid);
        var neededKey = state.zoom + ':' + String(uid);
        if (rec && (!rec.hasBaseRender || rec.renderedKey !== neededKey)) {
          enqueueThumbRender(uid, false);
          pending++;
          if (pending >= 8) break;
        }
      }
      if (pending > 0) scheduleBackgroundThumbFallback();
    }, 350);
  }

  /* ----- Card Creation & Grid Sync ----- */
  function createPageCardRecord(item) {
    var el = document.createElement('div');
    el.className = 'ppr-card';
    el.setAttribute('role', 'listitem');
    el.dataset.uid = String(item.uid);

    var head = document.createElement('div');
    head.className = 'ppr-card-head';

    var seqEl = document.createElement('span');
    seqEl.className = 'ppr-card-seq';

    var fileTag = document.createElement('span');
    fileTag.className = 'ppr-file-tag';
    fileTag.style.setProperty('--file-fg', item.color.fg);
    fileTag.style.setProperty('--file-bg', item.color.bg);

    head.appendChild(seqEl);
    head.appendChild(fileTag);

    var wrap = document.createElement('div');
    wrap.className = 'ppr-thumb-wrap';
    wrap.dataset.uid = String(item.uid);

    var placeholder = document.createElement('div');
    placeholder.className = 'ppr-thumb-placeholder';

    var stage = document.createElement('div');
    stage.className = 'ppr-page-stage';

    var canvas = document.createElement('canvas');
    canvas.className = 'ppr-thumb-canvas';
    stage.appendChild(canvas);

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'ppr-zoom-btn';
    zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 15));
    zoomBtn.setAttribute('aria-label', tr('pdf_ms_preview_page', 'Preview page'));
    zoomBtn.title = tr('pdf_ms_preview_page', 'Preview page');
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      state.focusedUid = item.uid;
      updateCardStates();
      openPreviewModal(item.uid);
    });

    var lockPill = document.createElement('span');
    lockPill.className = 'ppr-lock-pill';

    wrap.appendChild(placeholder);
    wrap.appendChild(stage);
    wrap.appendChild(zoomBtn);
    wrap.appendChild(lockPill);

    var foot = document.createElement('div');
    foot.className = 'ppr-card-foot';

    var statusEl = document.createElement('span');
    statusEl.className = 'ppr-card-status';

    var dimEl = document.createElement('span');
    dimEl.className = 'ppr-card-dim';

    foot.appendChild(statusEl);
    foot.appendChild(dimEl);

    el.appendChild(head);
    el.appendChild(wrap);
    el.appendChild(foot);

    el.addEventListener('click', function () {
      if (state.isBusy) return;
      state.focusedUid = item.uid;
      updateCardStates();
    });

    if (thumbObserver) thumbObserver.observe(wrap);

    return {
      el: el,
      head: head,
      seqEl: seqEl,
      fileTag: fileTag,
      wrap: wrap,
      stage: stage,
      canvas: canvas,
      zoomBtn: zoomBtn,
      lockPill: lockPill,
      statusEl: statusEl,
      dimEl: dimEl,
      renderedKey: '',
      renderTask: null,
      hasBaseRender: false,
      visible: false
    };
  }

  function syncGridDom() {
    var hasPages = state.pages.length > 0;
    dom.dropzone.classList.toggle('hide', hasPages);
    dom.gridScroll.classList.toggle('hide', !hasPages);
    if (!hasPages) return;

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
    requestScrollScan();
    scheduleBackgroundThumbFallback();
  }

  function getActiveProtectionBadgeText() {
    var parts = [];
    if (state.pw.enabled) parts.push(tr('ppr_badge_pw', 'Password Lock'));
    if (state.fl.flattenForms) parts.push(tr('ppr_badge_flat', 'Flattened Forms'));
    if (state.fl.antiCopyLock) parts.push(tr('ppr_badge_img', 'Anti-Copy Visual'));
    return parts;
  }

  function updateCardStates() {
    var badges = getActiveProtectionBadgeText();
    var pillText = badges.length ? badges[0] : '';
    var statusText = badges.length
      ? badges.join(' · ')
      : tr('ppr_card_none', 'Choose a lock option');

    for (var i = 0; i < state.pages.length; i++) {
      var item = state.pages[i];
      var rec = cardMap.get(item.uid);
      if (!rec) continue;
      rec.el.classList.toggle('is-focused', state.focusedUid === item.uid);
      rec.lockPill.classList.toggle('hide', !pillText);
      rec.lockPill.textContent = pillText;
      rec.statusEl.textContent = statusText;
    }
  }

  /* ----- Controls & Dynamic State Sync ----- */
  function updateHistoryButtons() {
    var canUndo = state.undoStack.length > 0 && !state.isBusy;
    var canRedo = state.redoStack.length > 0 && !state.isBusy;
    dom.btnUndo.disabled = !canUndo;
    dom.btnRedo.disabled = !canRedo;
    dom.mobUndo.disabled = !canUndo;
    if (dom.inlineUndo) dom.inlineUndo.disabled = !canUndo;
  }

  function updatePasswordStrengthAndMatch() {
    var pwd = state.pw.password || '';
    var conf = state.pw.confirm || '';
    var level = evaluatePasswordStrength(pwd);
    if (dom.strengthWrap) dom.strengthWrap.setAttribute('data-level', level);

    if (dom.strengthText) {
      if (level === 'none') {
        dom.strengthText.textContent = tr('ppr_str_empty', 'Enter at least 8 characters for better security');
      } else if (level === 'weak') {
        dom.strengthText.textContent = tr('ppr_str_weak', 'Strength: Weak — add more characters, numbers, or symbols');
      } else if (level === 'medium') {
        dom.strengthText.textContent = tr('ppr_str_med', 'Strength: Medium — mix uppercase, numbers, or symbols');
      } else {
        dom.strengthText.textContent = tr('ppr_str_strong', 'Strength: Strong');
      }
    }

    if (dom.matchHint) {
      dom.matchHint.classList.remove('is-err', 'is-ok');
      if (!state.pw.enabled) {
        dom.matchHint.textContent = tr('ppr_match_idle', 'Passwords stay in memory only and clear automatically after export.');
      } else if (!pwd && !conf) {
        dom.matchHint.textContent = tr('ppr_match_idle', 'Passwords stay in memory only and clear automatically after export.');
      } else if (pwd && !conf) {
        dom.matchHint.textContent = tr('ppr_match_enter_confirm', 'Re-enter your password above to confirm.');
      } else if (pwd !== conf) {
        dom.matchHint.textContent = tr('ppr_match_err', 'Passwords do not match.');
        dom.matchHint.classList.add('is-err');
      } else {
        dom.matchHint.textContent = tr('ppr_match_ok', 'Passwords match.');
        dom.matchHint.classList.add('is-ok');
      }
    }
  }

  function syncControlsFromState() {
    dom.chkPwEnabled.checked = Boolean(state.pw.enabled);
    dom.pwControlsWrap.classList.toggle('is-dimmed', !state.pw.enabled);
    dom.pwTabDot.classList.toggle('is-on', Boolean(state.pw.enabled));

    dom.chkPermPrint.checked = Boolean(state.pw.allowPrint);
    dom.chkPermCopy.checked = Boolean(state.pw.allowCopy);
    dom.chkPermModify.checked = Boolean(state.pw.allowModify);

    dom.chkFlattenForms.checked = Boolean(state.fl.flattenForms);
    dom.chkAntiCopy.checked = Boolean(state.fl.antiCopyLock);
    dom.flTabDot.classList.toggle('is-on', Boolean(state.fl.flattenForms || state.fl.antiCopyLock));
    dom.clarityBox.classList.toggle('hide', !state.fl.antiCopyLock);

    dom.clarityBtns.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.pprClarity === state.fl.clarity);
    });

    if (dom.clarityHint) {
      if (state.fl.clarity === 'standard') {
        dom.clarityHint.textContent = tr('ppr_clarity_hint_std', 'Standard makes smaller files ideal for quick sharing.');
      } else if (state.fl.clarity === 'hd') {
        dom.clarityHint.textContent = tr('ppr_clarity_hint_hd', 'Print HD preserves fine contracts and small print cleanly.');
      } else {
        dom.clarityHint.textContent = tr('ppr_clarity_hint', 'High gives crisp reading quality with balanced file size.');
      }
    }

    updatePasswordStrengthAndMatch();
  }

  function isProtectionConfigurationValid() {
    var hasPw = Boolean(state.pw.enabled);
    var hasFl = Boolean(state.fl.flattenForms || state.fl.antiCopyLock);
    if (!hasPw && !hasFl) return false;
    if (hasPw) {
      if (!state.pw.password || state.pw.password !== state.pw.confirm) return false;
    }
    return true;
  }

  function updateDynamicCounters() {
    var fCount = state.files.length;
    var pCount = state.pages.length;
    var totalBytes = getTotalPdfBytes();

    var filesWord = isAr() ? 'ملفات' : (fCount === 1 ? 'file' : 'files');
    var pagesWord = isAr() ? 'صفحة' : (pCount === 1 ? 'page' : 'pages');
    dom.metaStats.textContent = fCount + ' ' + filesWord + ' · ' + pCount + ' ' + pagesWord + ' · ' + formatBytes(totalBytes);

    var badges = getActiveProtectionBadgeText();
    if (dom.modeSummary) {
      dom.modeSummary.classList.toggle('is-empty', badges.length === 0);
      dom.modeSummary.textContent = badges.length
        ? badges.join(' · ')
        : tr('ppr_badge_none', 'No Lock Selected');
    }

    dom.btnClearAll.disabled = (!fCount && !pCount) || state.isBusy;

    var canExport = pCount > 0 && isProtectionConfigurationValid() && !state.isBusy;
    dom.btnExport.disabled = !canExport;
    dom.mobDownload.disabled = !canExport;
    if (dom.topMobDownload) dom.topMobDownload.disabled = !canExport;

    dom.ctaLabel.textContent = tr('ppr_export_cta', 'Protect & Download PDF') + (pCount ? ' (' + pCount + ')' : '');

    if (dom.sheetTitle) {
      dom.sheetTitle.textContent = state.activeTab === 'flatten'
        ? tr('ppr_tab_flatten', 'Flatten & Lock')
        : tr('ppr_tab_pw', 'Password Protection');
    }
    if (dom.btnSheetClose) {
      var closeLbl = tr('pdf_ms_sheet_close', 'Close panel');
      dom.btnSheetClose.setAttribute('aria-label', closeLbl);
      dom.btnSheetClose.title = closeLbl;
    }

    if (dom.modal && dom.modal.classList.contains('is-open')) {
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

  /* ----- Tabs, Zoom & Mobile Control Sheet ----- */
  function setMobileSheetOpen(open) {
    state.mobileSheetOpen = Boolean(open) && isMobileViewport();
    if (dom.dock) {
      dom.dock.classList.toggle('is-sheet-open', state.mobileSheetOpen);
    }
  }

  function switchTab(tabName) {
    var next = tabName === 'flatten' ? 'flatten' : 'password';
    var sameTab = state.activeTab === next;
    state.activeTab = next;

    dom.tabBtns.forEach(function (btn) {
      var active = btn.dataset.pprTab === state.activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    dom.tabPanes.forEach(function (pane) {
      pane.classList.toggle('is-active', pane.dataset.pprPane === state.activeTab);
    });

    if (isMobileViewport()) {
      setMobileSheetOpen(sameTab ? !state.mobileSheetOpen : true);
    }
    updateDynamicCounters();
  }

  function setThumbnailZoom(level) {
    if (level !== 'sm' && level !== 'md' && level !== 'lg') level = 'md';
    state.zoom = level;
    safeStorageSet(ZOOM_STORAGE_KEY, level);

    dom.grid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
    dom.grid.classList.add('is-zoom-' + level);

    var segs = dom.zoomSwitch.querySelectorAll('[data-zoom]');
    for (var i = 0; i < segs.length; i++) {
      segs[i].classList.toggle('is-active', segs[i].dataset.zoom === level);
    }

    cardMap.forEach(function (rec) {
      rec.renderedKey = '';
    });
    requestScrollScan();
    scheduleBackgroundThumbFallback();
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
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Modal preview error:', err);
      }
    }
  }

  /* ----- Export Engine (Flatten Forms via pdf-lib + Anti-Copy Visual Lock + Encrypted PDF via jsPDF) ----- */
  function canvasToJpegBytes(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(async function (blob) {
        if (!blob) {
          reject(new Error('JPG_ENCODE_FAIL'));
          return;
        }
        try {
          var buf = await blob.arrayBuffer();
          resolve(new Uint8Array(buf));
        } catch (err) {
          reject(err);
        }
      }, 'image/jpeg', quality);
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

  async function renderPdfPageToCanvas(pdfjsDoc, srcPageIndex, preset) {
    var pdfPage = await pdfjsDoc.getPage(srcPageIndex + 1);
    var baseVp = pdfPage.getViewport({ scale: 1 });
    var visW = Math.max(1, baseVp.width);
    var visH = Math.max(1, baseVp.height);

    var scale = preset.scale;
    var maxSide = Math.max(visW, visH);
    if (maxSide * scale > preset.maxDim) {
      scale = preset.maxDim / maxSide;
    }
    var pxW = Math.max(1, Math.round(visW * scale));
    var pxH = Math.max(1, Math.round(visH * scale));
    if (pxW * pxH > MAX_CANVAS_PIXELS) {
      var clamp = Math.sqrt(MAX_CANVAS_PIXELS / (pxW * pxH));
      scale *= clamp;
      pxW = Math.max(1, Math.round(visW * scale));
      pxH = Math.max(1, Math.round(visH * scale));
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
      var jpgBytes = await canvasToJpegBytes(canvas, preset.quality);
      return { jpgBytes: jpgBytes, visW: visW, visH: visH };
    } finally {
      temporaryCanvases.delete(canvas);
      zeroCanvas(canvas);
    }
  }

  async function buildFlattenedPdfJsDocs(fileList) {
    var docsMap = new Map();
    for (var i = 0; i < fileList.length; i++) {
      var fRec = fileList[i];
      if (!fRec.bytes) throw new Error('MISSING_BYTES');
      var srcDoc = await PDFDocument.load(fRec.bytes, { ignoreEncryption: false });
      try {
        var form = srcDoc.getForm();
        var fields = form.getFields();
        if (fields && fields.length > 0) {
          try { form.updateFieldAppearances(); } catch (_uErr) {}
          form.flatten();
        }
      } catch (_fErr) {}
      var flatBytes = await srcDoc.save({ useObjectStreams: true });
      var flatTask = pdfjsLib.getDocument(getPdfJsDocumentOptions(flatBytes));
      var flatPdfjs = await flatTask.promise;
      docsMap.set(fRec.id, flatPdfjs);
    }
    return docsMap;
  }

  async function handleExportPdf() {
    if (!state.pages.length || state.isBusy) return;

    var usePw = Boolean(state.pw.enabled);
    var useFlatten = Boolean(state.fl.flattenForms);
    var useAntiCopy = Boolean(state.fl.antiCopyLock);

    if (!usePw && !useFlatten && !useAntiCopy) {
      showToast(tr('ppr_err_nothing_enabled', 'Enable Password Protection, Form Flattening, or Anti-Copy Lock first.'), 'err');
      return;
    }

    var userPassword = usePw ? String(state.pw.password || '') : '';
    var confirmPassword = usePw ? String(state.pw.confirm || '') : '';

    if (usePw) {
      if (!userPassword) {
        showToast(tr('ppr_err_pw_empty', 'Please enter a Document Open Password.'), 'err');
        if (dom.inpPassword) dom.inpPassword.focus();
        return;
      }
      if (userPassword !== confirmPassword) {
        showToast(tr('ppr_match_err', 'Passwords do not match.'), 'err');
        if (dom.inpConfirm) dom.inpConfirm.focus();
        return;
      }
    }

    var outName = sanitizeFilename(dom.inpOutName.value, 'protected-document') + '.pdf';
    var total = state.pages.length;

    state.isExporting = true;
    state.cancelExportRequested = false;
    setBusy(true);

    var ownerSecret = '';
    var flattenedJsDocs = null;
    var exportSuccess = false;

    try {
      // Path 1: Flatten Interactive Forms ONLY (keep crisp vector text & clickable content, no password, no image lock)
      if (!usePw && useFlatten && !useAntiCopy) {
        var outDoc = await PDFDocument.create();
        var srcCache = new Map();
        for (var fi = 0; fi < state.files.length; fi++) {
          var fRec = state.files[fi];
          var loadedSrc = await PDFDocument.load(fRec.bytes, { ignoreEncryption: false });
          try {
            var fm = loadedSrc.getForm();
            var flds = fm.getFields();
            if (flds && flds.length > 0) {
              try { fm.updateFieldAppearances(); } catch (_uf) {}
              fm.flatten();
            }
          } catch (_ff) {}
          srcCache.set(fRec.id, loadedSrc);
        }

        // Group copy calls per source file while preserving page order
        var copiedPages = new Array(total);
        var indicesByFile = new Map();
        for (var pi = 0; pi < total; pi++) {
          var pItem = state.pages[pi];
          if (!indicesByFile.has(pItem.fileId)) indicesByFile.set(pItem.fileId, []);
          indicesByFile.get(pItem.fileId).push({ orderIdx: pi, srcIdx: pItem.srcPageIndex });
        }

        var mapEntries = Array.from(indicesByFile.entries());
        for (var me = 0; me < mapEntries.length; me++) {
          var fid = mapEntries[me][0];
          var items = mapEntries[me][1];
          var srcDocObj = srcCache.get(fid);
          var rawIndices = items.map(function (it) { return it.srcIdx; });
          var embedded = await outDoc.copyPages(srcDocObj, rawIndices);
          for (var ei = 0; ei < items.length; ei++) {
            copiedPages[items[ei].orderIdx] = embedded[ei];
          }
        }

        for (var addIdx = 0; addIdx < total; addIdx++) {
          if (state.cancelExportRequested) throw new Error('CANCELLED');
          setExportProgress(true, addIdx + 1, total, tr('ppr_exporting_prefix', 'Protecting page ') + (addIdx + 1) + ' / ' + total);
          outDoc.addPage(copiedPages[addIdx]);
          if (addIdx % 6 === 5) await yieldUiThread();
        }

        setExportProgress(true, total, total, tr('pdf_ic_saving_pdf', 'Saving PDF...'));
        await yieldUiThread();
        var vecBytes = await outDoc.save({ useObjectStreams: true });
        downloadBlob(new Blob([vecBytes], { type: 'application/pdf' }), outName);
        exportSuccess = true;
      } else {
        // Path 2: Password Protection (via jsPDF encryption) and/or Anti-Copy Visual Lock
        var clarityKey = useAntiCopy ? state.fl.clarity : 'hd';
        var preset = CLARITY_PRESETS[clarityKey] || CLARITY_PRESETS.high;

        // If Flatten Forms is enabled, pre-flatten form fields before rendering
        var activeDocsMap = null;
        if (useFlatten) {
          setExportProgress(true, 0, total, tr('ppr_flattening_prep', 'Flattening form fields...'));
          await yieldUiThread();
          flattenedJsDocs = await buildFlattenedPdfJsDocs(state.files);
          activeDocsMap = flattenedJsDocs;
        }

        var jsPdfDoc = null;
        var outPdfLibDoc = usePw ? null : await PDFDocument.create();

        var userPerms = [];
        if (usePw) {
          if (state.pw.allowPrint) userPerms.push('print');
          if (state.pw.allowCopy) userPerms.push('copy');
          if (state.pw.allowModify) {
            userPerms.push('modify');
            userPerms.push('annot-forms');
          }
          ownerSecret = generateStrongOwnerSecret();
        }

        for (var idx = 0; idx < total; idx++) {
          if (state.cancelExportRequested) throw new Error('CANCELLED');
          setExportProgress(true, idx + 1, total, tr('ppr_exporting_prefix', 'Protecting page ') + (idx + 1) + ' / ' + total);

          var pageItem = state.pages[idx];
          var fileRecObj = getFileById(pageItem.fileId);
          var srcJsDoc = activeDocsMap ? activeDocsMap.get(pageItem.fileId) : (fileRecObj ? fileRecObj.pdfjsDoc : null);
          if (!srcJsDoc) throw new Error('MISSING_DOC');

          var rendered = await renderPdfPageToCanvas(srcJsDoc, pageItem.srcPageIndex, preset);
          if (state.cancelExportRequested) throw new Error('CANCELLED');

          var orient = rendered.visW > rendered.visH ? 'l' : 'p';
          if (usePw) {
            if (!jsPdfDoc) {
              jsPdfDoc = new jsPDF({
                orientation: orient,
                unit: 'pt',
                format: [rendered.visW, rendered.visH],
                compress: true,
                encryption: {
                  userPassword: userPassword,
                  ownerPassword: ownerSecret,
                  userPermissions: userPerms
                }
              });
            } else {
              jsPdfDoc.addPage([rendered.visW, rendered.visH], orient);
            }
            jsPdfDoc.addImage(rendered.jpgBytes, 'JPEG', 0, 0, rendered.visW, rendered.visH, undefined, 'FAST');
          } else {
            var jpgImg = await outPdfLibDoc.embedJpg(rendered.jpgBytes);
            var imgPage = outPdfLibDoc.addPage([rendered.visW, rendered.visH]);
            imgPage.drawImage(jpgImg, {
              x: 0,
              y: 0,
              width: rendered.visW,
              height: rendered.visH
            });
          }

          rendered.jpgBytes = null;
          await yieldUiThread();
        }

        setExportProgress(true, total, total, tr('pdf_ic_saving_pdf', 'Saving PDF...'));
        await yieldUiThread();

        if (usePw) {
          var encryptedBlob = jsPdfDoc.output('blob');
          downloadBlob(encryptedBlob, outName);
        } else {
          var lockedBytes = await outPdfLibDoc.save({ useObjectStreams: true });
          downloadBlob(new Blob([lockedBytes], { type: 'application/pdf' }), outName);
        }
        exportSuccess = true;
      }

      if (exportSuccess) {
        showToast(tr('ppr_export_ok', 'Protected PDF downloaded! Passwords cleared for your safety.'), 'ok');
      }
    } catch (err) {
      if (err && err.message === 'CANCELLED') {
        showToast(tr('pdf_ic_cancelled', 'Export cancelled.'), 'info');
      } else {
        console.error('Protect PDF export error:', err);
        showToast(tr('pdf_ms_export_err', 'Failed to build PDF file.'), 'err');
      }
    } finally {
      userPassword = '';
      confirmPassword = '';
      ownerSecret = '';
      cleanupTempCanvases();

      if (flattenedJsDocs) {
        flattenedJsDocs.forEach(function (d) {
          if (d && typeof d.destroy === 'function') {
            try { d.destroy(); } catch (_e) {}
          }
        });
        flattenedJsDocs.clear();
      }

      // Clear password fields & in-memory password strings immediately after export completes
      if (exportSuccess) {
        clearSensitivePasswords();
      }

      setExportProgress(false, 0, 0, '');
      state.isExporting = false;
      state.cancelExportRequested = false;
      setBusy(false);
    }
  }

  /* ----- Event Wiring ----- */
  function wireEvents() {
    // Add / Drop PDFs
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
        switchTab(btn.dataset.pprTab);
      });
    });
    if (dom.btnSheetClose) {
      dom.btnSheetClose.addEventListener('click', function () {
        setMobileSheetOpen(false);
      });
    }

    // Password Protection Controls
    dom.chkPwEnabled.addEventListener('change', function () {
      pushUndo();
      state.pw.enabled = Boolean(dom.chkPwEnabled.checked);
      syncControlsFromState();
      updateCardStates();
      updateDynamicCounters();
    });

    dom.inpPassword.addEventListener('input', function () {
      state.pw.password = dom.inpPassword.value;
      updatePasswordStrengthAndMatch();
      updateDynamicCounters();
    });

    dom.inpConfirm.addEventListener('input', function () {
      state.pw.confirm = dom.inpConfirm.value;
      updatePasswordStrengthAndMatch();
      updateDynamicCounters();
    });

    dom.btnTogglePw1.addEventListener('click', function () {
      var show = dom.inpPassword.type === 'password';
      dom.inpPassword.type = show ? 'text' : 'password';
      setEyeButtonIcon(dom.btnTogglePw1, show);
    });

    dom.btnTogglePw2.addEventListener('click', function () {
      var show = dom.inpConfirm.type === 'password';
      dom.inpConfirm.type = show ? 'text' : 'password';
      setEyeButtonIcon(dom.btnTogglePw2, show);
    });

    dom.chkPermPrint.addEventListener('change', function () {
      pushUndo();
      state.pw.allowPrint = Boolean(dom.chkPermPrint.checked);
      updateDynamicCounters();
    });
    dom.chkPermCopy.addEventListener('change', function () {
      pushUndo();
      state.pw.allowCopy = Boolean(dom.chkPermCopy.checked);
      updateDynamicCounters();
    });
    dom.chkPermModify.addEventListener('change', function () {
      pushUndo();
      state.pw.allowModify = Boolean(dom.chkPermModify.checked);
      updateDynamicCounters();
    });

    // Flatten & Lock Controls
    dom.chkFlattenForms.addEventListener('change', function () {
      pushUndo();
      state.fl.flattenForms = Boolean(dom.chkFlattenForms.checked);
      syncControlsFromState();
      updateCardStates();
      updateDynamicCounters();
    });

    dom.chkAntiCopy.addEventListener('change', function () {
      pushUndo();
      state.fl.antiCopyLock = Boolean(dom.chkAntiCopy.checked);
      syncControlsFromState();
      updateCardStates();
      updateDynamicCounters();
    });

    dom.clarityBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var preset = btn.dataset.pprClarity;
        if (!CLARITY_PRESETS[preset] || state.fl.clarity === preset) return;
        pushUndo();
        state.fl.clarity = preset;
        syncControlsFromState();
        updateDynamicCounters();
      });
    });

    // Export & Cancel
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

      if ((e.code === 'Space' || e.code === 'Enter') && state.focusedUid !== null && !dom.modal.classList.contains('is-open')) {
        e.preventDefault();
        openPreviewModal(state.focusedUid);
      }
    });

    // React to live language switch
    var obs = new MutationObserver(function () {
      setEyeButtonIcon(dom.btnTogglePw1, dom.inpPassword && dom.inpPassword.type === 'text');
      setEyeButtonIcon(dom.btnTogglePw2, dom.inpConfirm && dom.inpConfirm.type === 'text');
      syncControlsFromState();
      syncGridDom();
      updateDynamicCounters();
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] });

    // Strict unload memory cleanup & immediate password zeroing
    window.addEventListener('beforeunload', function () {
      clearSensitivePasswords();
      closePreviewModal();
      cleanupTempCanvases();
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
  setEyeButtonIcon(dom.btnTogglePw1, false);
  setEyeButtonIcon(dom.btnTogglePw2, false);
  setThumbnailZoom(state.zoom);
  syncControlsFromState();
  wireEvents();
  syncGridDom();
  updateDynamicCounters();
}());
