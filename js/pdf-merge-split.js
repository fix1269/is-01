import { PDFDocument, degrees } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB total workspace guard
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 210, md: 280, lg: 370 };
  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  var SVG_NS = 'http://www.w3.org/2000/svg';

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

  function sanitizeFilename(raw, fallback) {
    var base = String(raw || fallback || 'document')
      .replace(/\.pdf$/i, '')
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

  function padZero(num, total) {
    var digits = Math.max(2, String(total || 99).length);
    var s = String(num);
    while (s.length < digits) s = '0' + s;
    return s;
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
    arrowUp: ['M12 19V5', 'm5 12 7-7 7 7'],
    arrowDown: ['M12 5v14', 'm19 12-7 7-7-7'],
    rotL: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5'],
    rotR: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
    dup: ['M8 8h12v12H8z', 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'],
    del: ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
    zoom: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.3-4.3', 'M11 8v6', 'M8 11h6'],
    check: ['M20 6 9 17l-5-5']
  };

  /* ----- DOM References ----- */
  var dom = {
    fileInput: document.getElementById('pmsFileInput'),
    btnAddFiles: document.getElementById('btnPmsAddFiles'),
    btnUndo: document.getElementById('btnPmsUndo'),
    btnRedo: document.getElementById('btnPmsRedo'),
    btnClearAll: document.getElementById('btnPmsClearAll'),
    metaStats: document.getElementById('pmsMetaStats'),
    zoomSwitch: document.getElementById('pmsZoomSwitch'),
    stageDrop: document.getElementById('pmsStageDrop'),
    dropzone: document.getElementById('pmsDropzone'),
    dropCard: document.getElementById('pmsDropCard'),
    gridScroll: document.getElementById('pmsGridScroll'),
    pageGrid: document.getElementById('pmsPageGrid'),

    dock: document.getElementById('pmsDock'),
    dockBody: document.getElementById('pmsDockBody'),
    sheetTitle: document.getElementById('pmsSheetTitle'),
    btnSheetClose: document.getElementById('btnPmsSheetClose'),
    tabBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pms-tab]')),
    tabPanes: Array.prototype.slice.call(document.querySelectorAll('[data-pms-pane]')),
    subTabBtns: Array.prototype.slice.call(document.querySelectorAll('[data-pms-subtab]')),
    subPanes: Array.prototype.slice.call(document.querySelectorAll('[data-pms-subpane]')),

    fileCountMeta: document.getElementById('pmsFileCountMeta'),
    fileOrderHint: document.getElementById('pmsFileOrderHint'),
    fileList: document.getElementById('pmsFileList'),

    btnRotAllLeft: document.getElementById('btnPmsRotAllLeft'),
    btnRotAllRight: document.getElementById('btnPmsRotAllRight'),
    btnReverseOrder: document.getElementById('btnPmsReverseOrder'),
    btnSortByFile: document.getElementById('btnPmsSortByFile'),
    btnMergeSelectOdd: document.getElementById('btnPmsMergeSelectOdd'),
    btnMergeSelectEven: document.getElementById('btnPmsMergeSelectEven'),
    btnDelEven: document.getElementById('btnPmsDelEven'),
    btnDelOdd: document.getElementById('btnPmsDelOdd'),
    btnMergeSelAll: document.getElementById('btnPmsMergeSelAll'),
    btnMergeDeselAll: document.getElementById('btnPmsMergeDeselAll'),
    btnDelSelected: document.getElementById('btnPmsDelSelected'),

    mergeFilename: document.getElementById('pmsMergeFilename'),
    btnMergeDownload: document.getElementById('btnPmsMergeDownload'),
    mergeCtaLabel: document.getElementById('pmsMergeCtaLabel'),

    splitSelCount: document.getElementById('pmsSplitSelCount'),
    btnSelAll: document.getElementById('btnPmsSelAll'),
    btnDeselAll: document.getElementById('btnPmsDeselAll'),
    btnSplitSelOdd: document.getElementById('btnPmsSplitSelOdd'),
    btnSplitSelEven: document.getElementById('btnPmsSplitSelEven'),
    rangeInput: document.getElementById('pmsRangeInput'),
    rangeHint: document.getElementById('pmsRangeHint'),
    splitFilename: document.getElementById('pmsSplitFilename'),
    btnExtractCombined: document.getElementById('btnPmsExtractCombined'),
    extractCombinedLabel: document.getElementById('pmsExtractCombinedLabel'),
    btnExtractZip: document.getElementById('btnPmsExtractZip'),
    extractZipLabel: document.getElementById('pmsExtractZipLabel'),

    splitEveryN: document.getElementById('pmsSplitEveryN'),
    splitPresetBtns: Array.prototype.slice.call(document.querySelectorAll('[data-split-preset]')),
    splitEveryHint: document.getElementById('pmsSplitEveryHint'),
    btnSplitEveryZip: document.getElementById('btnPmsSplitEveryZip'),
    splitEveryLabel: document.getElementById('pmsSplitEveryLabel'),

    mobAdd: document.getElementById('btnPmsMobAdd'),
    mobUndo: document.getElementById('btnPmsMobUndo'),
    mobDownload: document.getElementById('btnPmsMobDownload'),
    topMobAdd: document.getElementById('btnPmsTopMobAdd'),
    topMobUndo: document.getElementById('btnPmsTopMobUndo'),
    topMobDownload: document.getElementById('btnPmsTopMobDownload'),
    inlineAdd: document.getElementById('btnPmsInlineAdd'),
    inlineUndo: document.getElementById('btnPmsInlineUndo'),
    inlineDesel: document.getElementById('btnPmsInlineDesel'),

    modal: document.getElementById('pmsPreviewModal'),
    modalDialog: document.getElementById('pmsModalDialog'),
    modalTitle: document.getElementById('pmsModalTitle'),
    modalBody: document.getElementById('pmsModalBody'),
    modalStage: document.getElementById('pmsModalStage'),
    modalCanvas: document.getElementById('pmsModalCanvas'),
    modalCounter: document.getElementById('pmsModalCounter'),
    btnModalZoomOut: document.getElementById('btnPmsModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPmsModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPmsModalZoomIn'),
    btnModalRotL: document.getElementById('btnPmsModalRotL'),
    btnModalRotR: document.getElementById('btnPmsModalRotR'),
    btnModalClose: document.getElementById('btnPmsModalClose'),
    btnModalPrev: document.getElementById('btnPmsModalPrev'),
    btnModalNext: document.getElementById('btnPmsModalNext'),
    btnTopJumpGuide: document.getElementById('btnPmsTopJumpGuide'),
    btnJumpGuide: document.getElementById('btnPmsJumpGuide'),
    guideSection: document.getElementById('toolGuideSection')
  };

  /* ----- Studio State ----- */
  var nextFileId = 1;
  var nextPageUid = 1;
  var dragSourceUid = null;
  var isInternalCardDrag = false;
  var rangeInputEditing = false;

  var state = {
    files: [],
    pages: [],
    activeTab: 'merge',
    splitSubTab: 'extract',
    mobileSheetOpen: false,
    zoom: 'md',
    focusedUid: null,
    selectedUids: new Set(),
    undoStack: [],
    redoStack: [],
    isBusy: false,
    modalUid: null,
    modalZoomMode: 'fit',
    modalZoom: 1,
    modalAspectRatio: 0.707
  };

  /* ----- Render & Card Cache ----- */
  var cardMap = new Map(); // uid -> { el, wrap, canvas, seqEl, rotBadge, checkBtn, movePrevBtn, moveNextBtn, renderedKey, renderTask, visible }
  var renderQueue = [];
  var activeRenders = 0;
  var MAX_CONCURRENT_RENDERS = 2;
  var modalRenderTask = null;
  var thumbObserver = null;
  var bgFallbackTimer = null;
  var bgFallbackKind = '';
  var scrollScanRaf = 0;
  var mobileMq = (typeof window.matchMedia === 'function') ? window.matchMedia('(max-width: 1024px)') : null;

  function setupThumbObserver() {
    if (thumbObserver) {
      try { thumbObserver.disconnect(); } catch (_e) {}
      thumbObserver = null;
    }
    if (typeof IntersectionObserver !== 'function') return;

    var isMobile = mobileMq ? mobileMq.matches : (window.innerWidth <= 1024);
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

  function isMobileViewport() {
    return mobileMq ? mobileMq.matches : (window.innerWidth <= 1024);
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

  function getFileById(fileId) {
    for (var i = 0; i < state.files.length; i++) {
      if (state.files[i].id === fileId) return state.files[i];
    }
    return null;
  }

  function getTotalBytes() {
    var total = 0;
    for (var i = 0; i < state.files.length; i++) {
      total += state.files[i].size;
    }
    return total;
  }

  function getPageIndexByUid(uid) {
    for (var i = 0; i < state.pages.length; i++) {
      if (state.pages[i].uid === uid) return i;
    }
    return -1;
  }

  function cloneSnapshot() {
    return {
      fileOrder: state.files.map(function (f) { return f.id; }),
      pages: state.pages.map(function (p) {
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
      selectedUids: Array.from(state.selectedUids),
      focusedUid: state.focusedUid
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

  function restoreSnapshot(snap) {
    if (!snap) return;
    if (snap.fileOrder && snap.fileOrder.length && state.files.length > 1) {
      var orderPos = new Map();
      snap.fileOrder.forEach(function (fid, idx) { orderPos.set(fid, idx); });
      state.files.sort(function (a, b) {
        var ra = orderPos.has(a.id) ? orderPos.get(a.id) : 999999;
        var rb = orderPos.has(b.id) ? orderPos.get(b.id) : 999999;
        return ra - rb;
      });
    }
    var validFileIds = new Set(state.files.map(function (f) { return f.id; }));
    state.pages = snap.pages.filter(function (p) { return validFileIds.has(p.fileId); });
    var validPageUids = new Set(state.pages.map(function (p) { return p.uid; }));
    state.selectedUids = new Set(snap.selectedUids.filter(function (id) { return validPageUids.has(id); }));
    state.focusedUid = validPageUids.has(snap.focusedUid)
      ? snap.focusedUid
      : (state.pages.length ? state.pages[0].uid : null);
    syncAllViews(true);
  }

  function undo() {
    if (!state.undoStack.length || state.isBusy) return;
    state.redoStack.push(cloneSnapshot());
    var prev = state.undoStack.pop();
    restoreSnapshot(prev);
  }

  function redo() {
    if (!state.redoStack.length || state.isBusy) return;
    state.undoStack.push(cloneSnapshot());
    var next = state.redoStack.pop();
    restoreSnapshot(next);
  }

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
    var runningTotal = getTotalBytes();
    var addedPagesCount = 0;
    var addedFilesCount = 0;

    setBusy(true);
    try {
      for (var i = 0; i < incoming.length; i++) {
        var file = incoming[i];
        if (!isValidPdfCandidate(file)) {
          showToast(tr('pdf_ms_err_type', 'Only valid .pdf files are supported.'), 'err');
          continue;
        }
        if (file.size <= 0) {
          showToast(tr('pdf_ms_err_corrupt', 'Could not read PDF file (empty or corrupted).'), 'err');
          continue;
        }
        if (runningTotal + file.size > MAX_TOTAL_BYTES) {
          showToast(tr('pdf_ms_err_size', 'Cannot add this file because it exceeds the maximum browser workspace limit (100 MB total).'), 'err');
          continue;
        }

        var buffer;
        var bytes;
        try {
          buffer = await file.arrayBuffer();
          bytes = new Uint8Array(buffer);
        } catch (_readErr) {
          showToast(tr('pdf_ms_err_corrupt', 'Could not read PDF file.'), 'err');
          continue;
        }

        if (!hasPdfHeader(bytes)) {
          showToast(tr('pdf_ms_err_header', 'Invalid PDF signature (%PDF- missing).'), 'err');
          bytes = null;
          continue;
        }

        var pdfjsDoc = null;
        try {
          // Pass a sliced copy to pdfjs so worker buffer transfer never detaches our master bytes
          var loadingTask = pdfjsLib.getDocument(getPdfJsDocumentOptions(bytes.slice()));
          pdfjsDoc = await loadingTask.promise;

          // Verify pdf-lib can open without encryption errors so export won't surprise the user
          await PDFDocument.load(bytes, { ignoreEncryption: false });
        } catch (parseErr) {
          if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
            try { await pdfjsDoc.destroy(); } catch (_dErr) {}
          }
          bytes = null;
          var isEnc = Boolean((window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(parseErr)) || (parseErr && (parseErr.name === 'PasswordException' || parseErr.code === 1 || /password|encrypt|encrypted/i.test(String(parseErr.name || '') + ' ' + String(parseErr.message || '')))));
          if (isEnc) {
            if (window.imgsfix && window.imgsfix.notifyEncryptedPdf) window.imgsfix.notifyEncryptedPdf(file.name, showToast);
            else showToast(tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.'), 'err');
          } else {
            showToast(tr('pdf_ms_err_corrupt', 'Could not parse PDF file: ') + sanitizeFilename(file.name, 'file.pdf'), 'err');
          }
          continue;
        }

        var numPages = pdfjsDoc.numPages || 0;
        if (numPages <= 0) {
          try { await pdfjsDoc.destroy(); } catch (_dErr2) {}
          bytes = null;
          continue;
        }

        if (addedFilesCount === 0 && state.pages.length > 0) {
          pushUndo();
        } else if (addedFilesCount === 0 && state.pages.length === 0) {
          state.undoStack = [];
          state.redoStack = [];
        }

        var fileId = nextFileId++;
        var color = FILE_PALETTE[(fileId - 1) % FILE_PALETTE.length];
        var cleanName = sanitizeFilename(file.name, 'document') + '.pdf';

        var fileRec = {
          id: fileId,
          fileNum: fileId,
          name: cleanName,
          bytes: bytes,
          size: file.size,
          pageCount: numPages,
          pdfjsDoc: pdfjsDoc,
          color: color
        };
        state.files.push(fileRec);

        for (var p = 0; p < numPages; p++) {
          var pageUid = nextPageUid++;
          state.pages.push({
            uid: pageUid,
            fileId: fileId,
            fileNum: fileId,
            fileName: cleanName,
            color: color,
            srcPageIndex: p,
            rotation: 0
          });
          if (!state.focusedUid) state.focusedUid = pageUid;
          addedPagesCount++;
        }

        runningTotal += file.size;
        addedFilesCount++;
      }

      if (addedFilesCount > 0) {
        syncAllViews(true);
        showToast(
          addedPagesCount + ' ' + tr('pdf_ms_pages_added', 'pages loaded locally.'),
          'ok'
        );
      }
    } finally {
      setBusy(false);
      if (dom.fileInput) dom.fileInput.value = '';
    }
  }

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
      rec.canvas.width = 0;
      rec.canvas.height = 0;
    }
  }

  async function destroyFileProxy(fileRec) {
    if (!fileRec) return;
    if (fileRec.pdfjsDoc && typeof fileRec.pdfjsDoc.destroy === 'function') {
      try { await fileRec.pdfjsDoc.destroy(); } catch (_e) {}
      fileRec.pdfjsDoc = null;
    }
    fileRec.bytes = null;
  }

  async function removeSingleFile(fileId) {
    if (state.isBusy) return;
    var targetFile = getFileById(fileId);
    if (!targetFile) return;

    pushUndo();
    state.pages = state.pages.filter(function (p) { return p.fileId !== fileId; });
    state.files = state.files.filter(function (f) { return f.id !== fileId; });

    var validUids = new Set(state.pages.map(function (p) { return p.uid; }));
    state.selectedUids.forEach(function (uid) {
      if (!validUids.has(uid)) state.selectedUids.delete(uid);
    });
    if (!validUids.has(state.focusedUid)) {
      state.focusedUid = state.pages.length ? state.pages[0].uid : null;
    }

    // Drop any undo/redo snapshots referencing the deleted file to free references cleanly
    state.undoStack = state.undoStack.filter(function (snap) {
      return snap.pages.every(function (p) { return p.fileId !== fileId; });
    });
    state.redoStack = [];

    if (state.modalUid && !validUids.has(state.modalUid)) {
      closePreviewModal();
    }

    await destroyFileProxy(targetFile);
    syncAllViews(true);
  }

  async function clearAllWorkspace() {
    if (state.isBusy) return;
    if (window.imgsfix && window.imgsfix.clearWorkspaceNotice) window.imgsfix.clearWorkspaceNotice();
    closePreviewModal();
    cancelBackgroundThumbFallback();
    if (scrollScanRaf) {
      cancelAnimationFrame(scrollScanRaf);
      scrollScanRaf = 0;
    }
    renderQueue = [];

    cardMap.forEach(function (rec) {
      releaseCardResources(rec);
    });
    cardMap.clear();
    while (dom.pageGrid.firstChild) {
      dom.pageGrid.removeChild(dom.pageGrid.firstChild);
    }

    var oldFiles = state.files.slice();
    state.files = [];
    state.pages = [];
    state.selectedUids.clear();
    state.focusedUid = null;
    state.undoStack = [];
    state.redoStack = [];
    nextFileId = 1;

    for (var i = 0; i < oldFiles.length; i++) {
      await destroyFileProxy(oldFiles[i]);
    }

    syncAllViews(true);
  }

  /* ----- Thumbnail Rendering Queue (Progressive + Cancellable + Idle Background Fallback) ----- */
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
    if (bgFallbackTimer || !state.pages.length || state.isBusy) return;
    var runner = function () {
      bgFallbackTimer = null;
      bgFallbackKind = '';
      if (!state.pages.length || activeRenders > 0 || renderQueue.length > 0) return;

      for (var i = 0; i < state.pages.length; i++) {
        var item = state.pages[i];
        var rec = cardMap.get(item.uid);
        if (!rec) continue;
        var desiredKey = item.rotation + ':' + state.zoom;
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
    if (!state.pages.length) return;
    var isMobile = mobileMq ? mobileMq.matches : (window.innerWidth <= 1024);
    var rootRect = (!isMobile && dom.gridScroll)
      ? dom.gridScroll.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight || 800 };
    var minTop = rootRect.top - 600;
    var maxBot = rootRect.bottom + 600;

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
    var idx = getPageIndexByUid(uid);
    if (!rec || idx === -1) return;
    var pageItem = state.pages[idx];
    var desiredKey = pageItem.rotation + ':' + state.zoom;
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
    var fileRec = getFileById(item.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    var desiredKey = item.rotation + ':' + state.zoom;
    if (rec.renderedKey === desiredKey) return;

    if (rec.renderTask && typeof rec.renderTask.cancel === 'function') {
      try { rec.renderTask.cancel(); } catch (_e) {}
      rec.renderTask = null;
    }

    activeRenders++;
    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(item.srcPageIndex + 1);
      // Re-check card still exists after await
      var currentRec = cardMap.get(uid);
      if (!currentRec) return;

      var targetWidth = THUMB_TARGET_WIDTHS[state.zoom] || 280;
      var totalRotation = ((pdfPage.rotate || 0) + item.rotation) % 360;
      var baseVp = pdfPage.getViewport({ scale: 1, rotation: totalRotation });
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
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
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('PDF thumb render warning:', err);
      }
    } finally {
      activeRenders--;
      pumpRenderQueue();
    }
  }

  /* ----- Card Creation & DOM Synchronization ----- */
  function createCardElement(item) {
    var card = document.createElement('div');
    card.className = 'pms-card';
    card.setAttribute('role', 'listitem');
    card.setAttribute('draggable', 'true');
    card.dataset.uid = String(item.uid);

    // Header bar
    var head = document.createElement('div');
    head.className = 'pms-card-head';

    var seqEl = document.createElement('span');
    seqEl.className = 'pms-card-seq';
    seqEl.textContent = '#1';

    var fileTag = document.createElement('span');
    fileTag.className = 'pms-file-tag';
    fileTag.style.setProperty('--file-fg', item.color.fg);
    fileTag.style.setProperty('--file-bg', item.color.bg);
    fileTag.title = item.fileName + ' · p.' + (item.srcPageIndex + 1);
    fileTag.textContent = tr('pdf_ms_file_short', 'File') + ' ' + item.fileNum + ' · p.' + (item.srcPageIndex + 1);

    var checkBtn = document.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = 'pms-check-btn';
    checkBtn.setAttribute('aria-label', tr('pdf_ms_toggle_select', 'Select page'));
    checkBtn.appendChild(createSvgIcon(ICONS.check, 14));
    checkBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleCardSelection(item.uid, e.shiftKey);
    });

    head.appendChild(seqEl);
    head.appendChild(fileTag);
    head.appendChild(checkBtn);
    card.appendChild(head);

    // Thumbnail stage
    var wrap = document.createElement('div');
    wrap.className = 'pms-thumb-wrap';
    wrap.dataset.uid = String(item.uid);

    var placeholder = document.createElement('div');
    placeholder.className = 'pms-thumb-placeholder';

    var canvas = document.createElement('canvas');
    canvas.className = 'pms-thumb-canvas';

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'pms-zoom-btn';
    zoomBtn.setAttribute('aria-label', tr('pdf_ms_preview_page', 'Zoom preview'));
    zoomBtn.title = tr('pdf_ms_preview_page', 'Zoom preview');
    zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 16));
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPreviewModal(item.uid);
    });

    var rotBadge = document.createElement('span');
    rotBadge.className = 'pms-rot-badge hide';
    rotBadge.dir = 'ltr';

    wrap.appendChild(placeholder);
    wrap.appendChild(canvas);
    wrap.appendChild(zoomBtn);
    wrap.appendChild(rotBadge);
    card.appendChild(wrap);

    // Quick Actions Footer
    var actions = document.createElement('div');
    actions.className = 'pms-card-actions';

    function makeActBtn(iconPaths, label, extraClass, handler) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pms-icon-btn' + (extraClass ? ' ' + extraClass : '');
      b.setAttribute('aria-label', label);
      b.title = label;
      b.appendChild(createSvgIcon(iconPaths, 15));
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        handler();
      });
      return b;
    }

    var movePrevBtn = makeActBtn(ICONS.prev, tr('pdf_ms_move_prev', 'Move Previous'), 'pms-flip-rtl', function () {
      var idx = getPageIndexByUid(item.uid);
      if (idx > 0) movePage(idx, idx - 1);
    });
    var rotLBtn = makeActBtn(ICONS.rotL, tr('pdf_ms_rot_l', 'Rotate -90°'), '', function () {
      rotatePageByUid(item.uid, -90);
    });
    var rotRBtn = makeActBtn(ICONS.rotR, tr('pdf_ms_rot_r', 'Rotate +90°'), '', function () {
      rotatePageByUid(item.uid, 90);
    });
    var dupBtn = makeActBtn(ICONS.dup, tr('pdf_ms_dup_page', 'Duplicate Page'), '', function () {
      duplicatePageByUid(item.uid);
    });
    var delBtn = makeActBtn(ICONS.del, tr('pdf_ms_del_page', 'Delete Page'), 'is-del', function () {
      deletePageByUid(item.uid);
    });
    var moveNextBtn = makeActBtn(ICONS.next, tr('pdf_ms_move_next', 'Move Next'), 'pms-flip-rtl', function () {
      var idx = getPageIndexByUid(item.uid);
      if (idx !== -1 && idx < state.pages.length - 1) movePage(idx, idx + 1);
    });

    actions.appendChild(movePrevBtn);
    actions.appendChild(rotLBtn);
    actions.appendChild(rotRBtn);
    actions.appendChild(dupBtn);
    actions.appendChild(delBtn);
    actions.appendChild(moveNextBtn);
    card.appendChild(actions);

    // Card click: focus + toggle selection in Split mode
    card.addEventListener('click', function (e) {
      if (state.activeTab === 'split') {
        toggleCardSelection(item.uid, e.shiftKey);
      } else {
        state.focusedUid = item.uid;
        updateCardStates();
      }
    });

    // Desktop Drag & Drop reordering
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
      var fromIdx = getPageIndexByUid(dragSourceUid);
      var toIdx = getPageIndexByUid(item.uid);
      if (fromIdx === -1 || toIdx === -1) return;

      var rect = card.getBoundingClientRect();
      var before = isAr()
        ? (e.clientX > rect.left + rect.width / 2)
        : (e.clientX < rect.left + rect.width / 2);
      var insertIdx = before ? toIdx : toIdx + 1;
      if (fromIdx < insertIdx) insertIdx--;
      clearDropMarkers();
      if (fromIdx !== insertIdx) {
        movePage(fromIdx, insertIdx);
      }
    });

    var rec = {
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
    var activeUids = new Set(state.pages.map(function (p) { return p.uid; }));

    // Cleanup deleted cards
    cardMap.forEach(function (rec, uid) {
      if (!activeUids.has(uid)) {
        releaseCardResources(rec);
        if (rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
        cardMap.delete(uid);
      }
    });

    // Empty vs Populated toggle
    if (state.pages.length === 0) {
      dom.dropzone.classList.remove('hide');
      dom.gridScroll.classList.add('hide');
      return;
    }
    dom.dropzone.classList.add('hide');
    dom.gridScroll.classList.remove('hide');

    // Sync exact order & reuse cached cards
    for (var i = 0; i < state.pages.length; i++) {
      var item = state.pages[i];
      var rec = cardMap.get(item.uid);
      if (!rec) {
        rec = createCardElement(item);
      }
      var desiredChild = dom.pageGrid.children[i];
      if (desiredChild !== rec.el) {
        dom.pageGrid.insertBefore(rec.el, desiredChild || null);
      }
      rec.seqEl.textContent = '#' + (i + 1);
      rec.fileTag.textContent = tr('pdf_ms_file_short', 'File') + ' ' + item.fileNum + ' · p.' + (item.srcPageIndex + 1);
      rec.movePrevBtn.disabled = i === 0;
      rec.moveNextBtn.disabled = i === state.pages.length - 1;

      if (item.rotation !== 0) {
        rec.rotBadge.textContent = item.rotation + '°';
        rec.rotBadge.classList.remove('hide');
      } else {
        rec.rotBadge.classList.add('hide');
      }

      var desiredKey = item.rotation + ':' + state.zoom;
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
    cardMap.forEach(function (rec, uid) {
      rec.el.classList.toggle('is-focused', uid === state.focusedUid);
      rec.el.classList.toggle('is-selected', state.selectedUids.has(uid));
    });
  }

  /* ----- Page Operations (with Undo) ----- */
  function movePage(fromIdx, toIdx) {
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= state.pages.length || toIdx >= state.pages.length || fromIdx === toIdx) return;
    pushUndo();
    var moved = state.pages.splice(fromIdx, 1)[0];
    state.pages.splice(toIdx, 0, moved);
    state.focusedUid = moved.uid;
    syncAllViews(false);
  }

  function rotatePageByUid(uid, delta) {
    var idx = getPageIndexByUid(uid);
    if (idx === -1) return;
    pushUndo();
    var page = state.pages[idx];
    page.rotation = ((page.rotation + delta) % 360 + 360) % 360;
    state.focusedUid = uid;
    syncAllViews(false);
    if (state.modalUid === uid) renderModalPage();
  }

  function duplicatePageByUid(uid) {
    var idx = getPageIndexByUid(uid);
    if (idx === -1) return;
    pushUndo();
    var src = state.pages[idx];
    var copy = {
      uid: nextPageUid++,
      fileId: src.fileId,
      fileNum: src.fileNum,
      fileName: src.fileName,
      color: src.color,
      srcPageIndex: src.srcPageIndex,
      rotation: src.rotation
    };
    state.pages.splice(idx + 1, 0, copy);
    state.focusedUid = copy.uid;
    syncAllViews(true);
  }

  function deletePageByUid(uid) {
    var idx = getPageIndexByUid(uid);
    if (idx === -1) return;
    pushUndo();
    state.pages.splice(idx, 1);
    state.selectedUids.delete(uid);
    if (state.focusedUid === uid) {
      var nextIdx = Math.min(idx, state.pages.length - 1);
      state.focusedUid = nextIdx >= 0 ? state.pages[nextIdx].uid : null;
    }
    if (state.modalUid === uid) {
      if (state.pages.length > 0) {
        var mIdx = Math.min(idx, state.pages.length - 1);
        state.modalUid = state.pages[mIdx].uid;
        renderModalPage();
      } else {
        closePreviewModal();
      }
    }
    syncAllViews(true);
  }

  function rotateAllPages(delta) {
    if (!state.pages.length || state.isBusy) return;
    pushUndo();
    for (var i = 0; i < state.pages.length; i++) {
      state.pages[i].rotation = ((state.pages[i].rotation + delta) % 360 + 360) % 360;
    }
    syncAllViews(false);
    if (state.modalUid) renderModalPage();
  }

  function reversePageOrder() {
    if (state.pages.length < 2 || state.isBusy) return;
    pushUndo();
    state.pages.reverse();
    syncAllViews(true);
  }

  function moveFileOrder(index, delta) {
    var target = index + delta;
    if (index < 0 || index >= state.files.length || target < 0 || target >= state.files.length || state.isBusy) return;
    pushUndo();

    var movedFile = state.files.splice(index, 1)[0];
    state.files.splice(target, 0, movedFile);

    // Group existing pages by fileId in the updated Loaded Files sequence
    var buckets = new Map();
    for (var i = 0; i < state.files.length; i++) {
      buckets.set(state.files[i].id, []);
    }
    for (var p = 0; p < state.pages.length; p++) {
      var page = state.pages[p];
      var arr = buckets.get(page.fileId);
      if (arr) arr.push(page);
    }
    var reorderedPages = [];
    for (var f = 0; f < state.files.length; f++) {
      var fPages = buckets.get(state.files[f].id);
      if (fPages && fPages.length) {
        for (var k = 0; k < fPages.length; k++) reorderedPages.push(fPages[k]);
      }
    }
    state.pages = reorderedPages;
    syncAllViews(true);
  }

  function sortPagesByFile() {
    if (state.pages.length < 2 || state.isBusy) return;
    pushUndo();
    var fileRank = new Map();
    for (var i = 0; i < state.files.length; i++) {
      fileRank.set(state.files[i].id, i);
    }
    state.pages.sort(function (a, b) {
      var ra = fileRank.has(a.fileId) ? fileRank.get(a.fileId) : a.fileNum;
      var rb = fileRank.has(b.fileId) ? fileRank.get(b.fileId) : b.fileNum;
      if (ra !== rb) return ra - rb;
      return a.srcPageIndex - b.srcPageIndex;
    });
    syncAllViews(true);
  }

  function selectParity(isOdd) {
    if (!state.pages.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < state.pages.length; i++) {
      var oneBased = i + 1;
      if ((oneBased % 2 === 1) === isOdd) {
        state.selectedUids.add(state.pages[i].uid);
      }
    }
    syncSelectionToRangeInput();
    updateCardStates();
    updateDynamicCounters();
  }

  function deleteParity(isOdd) {
    if (!state.pages.length || state.isBusy) return;
    var remaining = state.pages.filter(function (_p, idx) {
      var oneBased = idx + 1;
      return (oneBased % 2 === 1) !== isOdd;
    });
    if (remaining.length === state.pages.length) return;
    pushUndo();
    state.pages = remaining;
    var validUids = new Set(state.pages.map(function (p) { return p.uid; }));
    state.selectedUids.forEach(function (uid) {
      if (!validUids.has(uid)) state.selectedUids.delete(uid);
    });
    if (!validUids.has(state.focusedUid)) {
      state.focusedUid = state.pages.length ? state.pages[0].uid : null;
    }
    syncAllViews(true);
  }

  function deleteSelectedPages() {
    if (!state.selectedUids.size || state.isBusy) return;
    pushUndo();
    state.pages = state.pages.filter(function (p) { return !state.selectedUids.has(p.uid); });
    state.selectedUids.clear();
    if (getPageIndexByUid(state.focusedUid) === -1) {
      state.focusedUid = state.pages.length ? state.pages[0].uid : null;
    }
    syncAllViews(true);
  }

  function toggleCardSelection(uid, withShift) {
    if (withShift && state.focusedUid !== null && state.focusedUid !== uid) {
      var a = getPageIndexByUid(state.focusedUid);
      var b = getPageIndexByUid(uid);
      if (a !== -1 && b !== -1) {
        var start = Math.min(a, b);
        var end = Math.max(a, b);
        for (var i = start; i <= end; i++) {
          state.selectedUids.add(state.pages[i].uid);
        }
        state.focusedUid = uid;
        syncSelectionToRangeInput();
        updateCardStates();
        updateDynamicCounters();
        return;
      }
    }

    if (state.selectedUids.has(uid)) {
      state.selectedUids.delete(uid);
    } else {
      state.selectedUids.add(uid);
    }
    state.focusedUid = uid;
    syncSelectionToRangeInput();
    updateCardStates();
    updateDynamicCounters();
  }

  function selectAllPages() {
    state.selectedUids = new Set(state.pages.map(function (p) { return p.uid; }));
    syncSelectionToRangeInput();
    updateCardStates();
    updateDynamicCounters();
  }

  function deselectAllPages() {
    state.selectedUids.clear();
    syncSelectionToRangeInput();
    updateCardStates();
    updateDynamicCounters();
  }

  /* ----- Bidirectional Range Sync ----- */
  function syncSelectionToRangeInput() {
    if (!dom.rangeInput || rangeInputEditing) return;
    if (!state.pages.length || !state.selectedUids.size) {
      dom.rangeInput.value = '';
      setRangeHint(tr('pdf_ms_range_hint', 'Two-way synced with selected page cards.'), false);
      return;
    }
    var indices = [];
    for (var i = 0; i < state.pages.length; i++) {
      if (state.selectedUids.has(state.pages[i].uid)) {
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
    setRangeHint(tr('pdf_ms_range_hint', 'Two-way synced with selected page cards.'), false);
  }

  function applyRangeInputToSelection(rawValue) {
    var txt = String(rawValue || '').trim();
    if (!txt) {
      state.selectedUids.clear();
      setRangeHint(tr('pdf_ms_range_hint', 'Two-way synced with selected page cards.'), false);
      updateCardStates();
      updateDynamicCounters();
      return;
    }

    var maxPage = state.pages.length;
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
        if (a < 1 || b < 1 || a > maxPage || b > maxPage) {
          hasWarning = true;
        }
        var lo = Math.max(1, Math.min(a, b));
        var hi = Math.min(maxPage, Math.max(a, b));
        for (var p = lo; p <= hi; p++) {
          chosenNums.add(p);
        }
      } else {
        hasWarning = true;
      }
    }

    state.selectedUids.clear();
    chosenNums.forEach(function (oneBased) {
      var pageItem = state.pages[oneBased - 1];
      if (pageItem) state.selectedUids.add(pageItem.uid);
    });

    if (hasWarning) {
      setRangeHint(tr('pdf_ms_range_warn', 'Valid page numbers are 1 to ') + maxPage + '.', true);
    } else {
      setRangeHint(tr('pdf_ms_range_hint', 'Two-way synced with selected page cards.'), false);
    }

    updateCardStates();
    updateDynamicCounters();
  }

  function setRangeHint(msg, isErr) {
    if (!dom.rangeHint) return;
    dom.rangeHint.textContent = msg;
    dom.rangeHint.classList.toggle('is-err', Boolean(isErr));
  }

  /* ----- UI State & Dynamic Text Updates ----- */
  function arFileNoun(n) {
    if (n === 1) return 'ملف';
    return (n >= 2 && n <= 10) ? 'ملفات' : 'ملف';
  }

  function arPageNoun(n) {
    if (n === 1) return 'صفحة';
    return (n >= 2 && n <= 10) ? 'صفحات' : 'صفحة';
  }

  function formatSplitMathPreview(totalPages, nVal) {
    if (totalPages <= 0) {
      return tr('pdf_ms_every_hint_empty', 'Load PDF pages to preview split file count.');
    }
    var n = Math.max(1, nVal);
    var fullFiles = Math.floor(totalPages / n);
    var rem = totalPages % n;
    var totalOut = Math.ceil(totalPages / n);

    if (isAr()) {
      if (rem === 0) {
        return 'سيتم إنشاء ' + totalOut + ' ' + arFileNoun(totalOut) + ' PDF ' +
          (totalOut === 1 ? 'متساوٍ' : 'متساوية') + ' (' + n + ' ' + arPageNoun(n) + ' في كل ملف) داخل أرشيف ZIP';
      }
      if (fullFiles === 0) {
        return 'سيتم إنشاء 1 ملف PDF (' + totalPages + ' ' + arPageNoun(totalPages) + ') داخل أرشيف ZIP';
      }
      return 'سيتم إنشاء ' + totalOut + ' ' + arFileNoun(totalOut) + ' PDF (' +
        fullFiles + ' ' + arFileNoun(fullFiles) + ' × ' + n + ' ' + arPageNoun(n) +
        ' + ملف أخير من ' + rem + ' ' + arPageNoun(rem) + ') داخل أرشيف ZIP';
    }

    if (rem === 0) {
      return 'Will create ' + totalOut + ' equal PDF ' + (totalOut === 1 ? 'file' : 'files') +
        ' (' + n + ' ' + (n === 1 ? 'page' : 'pages') + ' each) inside a .ZIP archive';
    }
    if (fullFiles === 0) {
      return 'Will create 1 PDF file (' + totalPages + ' ' + (totalPages === 1 ? 'page' : 'pages') + ') inside a .ZIP archive';
    }
    return 'Will create ' + totalOut + ' PDF files (' +
      fullFiles + ' ' + (fullFiles === 1 ? 'file' : 'files') + ' × ' + n + ' ' + (n === 1 ? 'page' : 'pages') +
      ' + 1 final file of ' + rem + ' ' + (rem === 1 ? 'page' : 'pages') + ') inside a .ZIP archive';
  }

  function renderFilesList() {
    while (dom.fileList.firstChild) {
      dom.fileList.removeChild(dom.fileList.firstChild);
    }
    if (dom.fileOrderHint) {
      dom.fileOrderHint.classList.toggle('hide', state.files.length < 2);
    }
    if (!state.files.length) {
      var emptyP = document.createElement('p');
      emptyP.className = 'pms-file-empty';
      emptyP.textContent = tr('pdf_ms_no_files', 'No PDF files loaded yet.');
      dom.fileList.appendChild(emptyP);
      return;
    }

    var totalFiles = state.files.length;
    state.files.forEach(function (f, idx) {
      var row = document.createElement('div');
      row.className = 'pms-file-row';

      var swatch = document.createElement('span');
      swatch.className = 'pms-file-swatch';
      swatch.style.background = f.color.dot;

      var nameEl = document.createElement('span');
      nameEl.className = 'pms-file-name';
      nameEl.title = f.name;
      nameEl.textContent = f.fileNum + '. ' + f.name;

      var metaEl = document.createElement('span');
      metaEl.className = 'pms-file-meta';
      metaEl.textContent = f.pageCount + 'p · ' + formatBytes(f.size);

      var actionsEl = document.createElement('div');
      actionsEl.className = 'pms-file-actions';

      var upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'pms-file-move-btn';
      upBtn.disabled = idx === 0 || state.isBusy;
      var upLabel = tr('pdf_ms_file_up', 'Move file up in merge order');
      upBtn.setAttribute('aria-label', upLabel);
      upBtn.title = upLabel;
      upBtn.appendChild(createSvgIcon(ICONS.arrowUp, 13));
      upBtn.addEventListener('click', function () {
        moveFileOrder(idx, -1);
      });

      var downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'pms-file-move-btn';
      downBtn.disabled = idx === totalFiles - 1 || state.isBusy;
      var downLabel = tr('pdf_ms_file_down', 'Move file down in merge order');
      downBtn.setAttribute('aria-label', downLabel);
      downBtn.title = downLabel;
      downBtn.appendChild(createSvgIcon(ICONS.arrowDown, 13));
      downBtn.addEventListener('click', function () {
        moveFileOrder(idx, 1);
      });

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pms-file-del';
      delBtn.setAttribute('aria-label', tr('pdf_ms_remove_file', 'Remove file'));
      delBtn.title = tr('pdf_ms_remove_file', 'Remove file');
      delBtn.textContent = '×';
      delBtn.addEventListener('click', function () {
        removeSingleFile(f.id);
      });

      actionsEl.appendChild(upBtn);
      actionsEl.appendChild(downBtn);
      actionsEl.appendChild(delBtn);

      row.appendChild(swatch);
      row.appendChild(nameEl);
      row.appendChild(metaEl);
      row.appendChild(actionsEl);
      dom.fileList.appendChild(row);
    });
  }

  function updateHistoryButtons() {
    var canUndo = state.undoStack.length > 0 && !state.isBusy;
    var canRedo = state.redoStack.length > 0 && !state.isBusy;
    dom.btnUndo.disabled = !canUndo;
    dom.btnRedo.disabled = !canRedo;
    dom.mobUndo.disabled = !canUndo;
    if (dom.topMobUndo) dom.topMobUndo.disabled = !canUndo;
    if (dom.inlineUndo) dom.inlineUndo.disabled = dom.btnUndo.disabled;
  }

  function updateDynamicCounters() {
    var fCount = state.files.length;
    var pCount = state.pages.length;
    var totalBytes = getTotalBytes();
    var selCount = state.selectedUids.size;
    var hasPages = pCount > 0;
    var disabled = !hasPages || state.isBusy;

    var filesWord = isAr() ? 'ملفات' : (fCount === 1 ? 'file' : 'files');
    var pagesWord = isAr() ? 'صفحة' : (pCount === 1 ? 'page' : 'pages');

    dom.metaStats.textContent = fCount + ' ' + filesWord + ' · ' + pCount + ' ' + pagesWord + ' · ' + formatBytes(totalBytes);
    dom.fileCountMeta.textContent = formatBytes(totalBytes) + ' / 100 MB';

    dom.btnClearAll.disabled = (!fCount && !pCount) || state.isBusy;
    dom.btnRotAllLeft.disabled = disabled;
    dom.btnRotAllRight.disabled = disabled;
    dom.btnReverseOrder.disabled = pCount < 2 || state.isBusy;
    dom.btnSortByFile.disabled = pCount < 2 || state.isBusy;
    dom.btnMergeSelectOdd.disabled = disabled;
    dom.btnMergeSelectEven.disabled = disabled;
    dom.btnDelEven.disabled = pCount < 2 || state.isBusy;
    dom.btnDelOdd.disabled = disabled;
    if (dom.btnMergeSelAll) {
      dom.btnMergeSelAll.disabled = disabled || selCount === pCount;
    }
    if (dom.btnMergeDeselAll) {
      dom.btnMergeDeselAll.disabled = selCount === 0 || state.isBusy;
    }
    dom.btnDelSelected.disabled = selCount === 0 || state.isBusy;
    dom.btnDelSelected.textContent = tr('pdf_ms_del_sel_prefix', 'Delete Selected') + ' (' + selCount + ')';

    dom.btnMergeDownload.disabled = disabled;
    dom.mergeCtaLabel.textContent = tr('pdf_ms_merge_cta', 'Merge & Download PDF') + ' (' + pCount + ')';

    dom.btnSelAll.disabled = disabled;
    dom.btnDeselAll.disabled = selCount === 0 || state.isBusy;
    if (dom.inlineDesel) dom.inlineDesel.disabled = dom.btnDeselAll.disabled;
    dom.btnSplitSelOdd.disabled = disabled;
    dom.btnSplitSelEven.disabled = disabled;
    dom.rangeInput.disabled = disabled;

    dom.splitSelCount.textContent = selCount + ' / ' + pCount + ' ' + tr('pdf_ms_selected_word', 'selected');
    dom.btnExtractCombined.disabled = selCount === 0 || state.isBusy;
    dom.extractCombinedLabel.textContent = tr('pdf_ms_extract_combined', 'Download Selected as One PDF') + ' (' + selCount + ')';
    dom.btnExtractZip.disabled = selCount === 0 || state.isBusy;
    dom.extractZipLabel.textContent = tr('pdf_ms_extract_zip', 'Download Each Selected as Separate PDFs in .ZIP') + ' (' + selCount + ')';

    var nVal = Math.max(1, parseInt(dom.splitEveryN.value, 10) || 1);
    dom.btnSplitEveryZip.disabled = disabled;
    dom.splitPresetBtns.forEach(function (btn) {
      var preset = parseInt(btn.dataset.splitPreset, 10);
      btn.classList.toggle('is-active', preset === nVal);
    });
    dom.splitEveryHint.textContent = formatSplitMathPreview(pCount, nVal);

    var mobDownloadDisabled = (state.activeTab === 'split' && state.splitSubTab === 'extract')
      ? (selCount === 0 || state.isBusy)
      : disabled;
    dom.mobDownload.disabled = mobDownloadDisabled;
    if (dom.topMobDownload) dom.topMobDownload.disabled = mobDownloadDisabled;
    if (dom.sheetTitle) {
      dom.sheetTitle.textContent = state.activeTab === 'split'
        ? tr('pdf_ms_tab_split', 'Split & Extract')
        : tr('pdf_ms_tab_merge', 'Merge & Organize');
    }
    if (dom.btnSheetClose) {
      var closeLbl = tr('pdf_ms_sheet_close', 'Close panel');
      dom.btnSheetClose.setAttribute('aria-label', closeLbl);
      dom.btnSheetClose.title = closeLbl;
    }
    updateHistoryButtons();
  }

  function syncAllViews(syncRangeText) {
    syncGridDom();
    renderFilesList();
    if (syncRangeText) syncSelectionToRangeInput();
    updateDynamicCounters();
  }

  function setBusy(busy) {
    state.isBusy = Boolean(busy);
    dom.btnAddFiles.disabled = state.isBusy;
    dom.mobAdd.disabled = state.isBusy;
    if (dom.topMobAdd) dom.topMobAdd.disabled = state.isBusy;
    if (dom.inlineAdd) dom.inlineAdd.disabled = state.isBusy;
    renderFilesList();
    updateDynamicCounters();
    if (!state.isBusy && state.pages.length > 0) {
      requestScrollScan();
      scheduleBackgroundThumbFallback();
    }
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
    if (dom.modalCanvas) {
      dom.modalCanvas.width = 0;
      dom.modalCanvas.height = 0;
    }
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

    dom.modalTitle.textContent = '#' + (idx + 1) + ' · ' + item.fileName + ' (p.' + (item.srcPageIndex + 1) + ')' + (item.rotation ? ' · ' + item.rotation + '°' : '');
    dom.modalCounter.textContent = (idx + 1) + ' / ' + state.pages.length;
    dom.btnModalPrev.disabled = idx === 0;
    dom.btnModalNext.disabled = idx === state.pages.length - 1;

    if (modalRenderTask && typeof modalRenderTask.cancel === 'function') {
      try { modalRenderTask.cancel(); } catch (_e) {}
      modalRenderTask = null;
    }

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(item.srcPageIndex + 1);
      if (state.modalUid !== item.uid) return;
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
  }

  /* ----- Client-Side Export Engines (pdf-lib + JSZip) ----- */
  async function buildPdfBytesFromItems(items) {
    var outPdf = await PDFDocument.create();
    var srcDocCache = new Map();

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var srcDoc = srcDocCache.get(item.fileId);
      if (!srcDoc) {
        var fileRec = getFileById(item.fileId);
        if (!fileRec || !fileRec.bytes) {
          throw new Error('Missing source bytes for file #' + item.fileId);
        }
        srcDoc = await PDFDocument.load(fileRec.bytes, { ignoreEncryption: false });
        srcDocCache.set(item.fileId, srcDoc);
      }

      var copiedArr = await outPdf.copyPages(srcDoc, [item.srcPageIndex]);
      var copiedPage = copiedArr[0];
      if (item.rotation !== 0) {
        var rotObj = copiedPage.getRotation();
        var baseAngle = rotObj && typeof rotObj.angle === 'number' ? rotObj.angle : 0;
        var finalAngle = ((baseAngle + item.rotation) % 360 + 360) % 360;
        copiedPage.setRotation(degrees(finalAngle));
      }
      outPdf.addPage(copiedPage);
    }

    srcDocCache.clear();
    return await outPdf.save();
  }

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

  async function handleMergeDownload() {
    if (!state.pages.length || state.isBusy) return;
    setBusy(true);
    try {
      var bytes = await buildPdfBytesFromItems(state.pages);
      var outName = sanitizeFilename(dom.mergeFilename.value, 'merged-document') + '.pdf';
      var blob = new Blob([bytes], { type: 'application/pdf' });
      downloadBlob(blob, outName);
      showToast(tr('pdf_ms_export_ok', 'PDF exported locally!'), 'ok');
    } catch (err) {
      console.error(err);
      showToast(tr('pdf_ms_export_err', 'Failed to export PDF.'), 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleExtractCombined() {
    if (!state.selectedUids.size || state.isBusy) return;
    var selectedItems = state.pages.filter(function (p) { return state.selectedUids.has(p.uid); });
    if (!selectedItems.length) return;
    setBusy(true);
    try {
      var bytes = await buildPdfBytesFromItems(selectedItems);
      var outName = sanitizeFilename(dom.splitFilename.value, 'extracted-pages') + '.pdf';
      var blob = new Blob([bytes], { type: 'application/pdf' });
      downloadBlob(blob, outName);
      showToast(tr('pdf_ms_export_ok', 'PDF exported locally!'), 'ok');
    } catch (err) {
      console.error(err);
      showToast(tr('pdf_ms_export_err', 'Failed to export PDF.'), 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleExtractZip() {
    if (!state.selectedUids.size || state.isBusy) return;
    var selectedItems = state.pages.filter(function (p) { return state.selectedUids.has(p.uid); });
    if (!selectedItems.length) return;
    setBusy(true);
    try {
      var zip = new JSZip();
      var base = sanitizeFilename(dom.splitFilename.value, 'extracted-pages');
      var total = selectedItems.length;
      for (var i = 0; i < total; i++) {
        var pageBytes = await buildPdfBytesFromItems([selectedItems[i]]);
        zip.file(base + '_page_' + padZero(i + 1, total) + '.pdf', pageBytes);
      }
      var zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } });
      downloadBlob(zipBlob, base + '_pages.zip');
      showToast(tr('pdf_ms_zip_ok', 'ZIP pack exported locally!'), 'ok');
    } catch (err) {
      console.error(err);
      showToast(tr('pdf_ms_export_err', 'Failed to export PDF.'), 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleSplitEveryZip() {
    if (!state.pages.length || state.isBusy) return;
    var n = Math.max(1, Math.min(5000, parseInt(dom.splitEveryN.value, 10) || 1));
    dom.splitEveryN.value = String(n);
    setBusy(true);
    try {
      var zip = new JSZip();
      var base = sanitizeFilename(dom.splitFilename.value || dom.mergeFilename.value, 'split-pdf');
      var chunks = [];
      for (var i = 0; i < state.pages.length; i += n) {
        chunks.push(state.pages.slice(i, i + n));
      }
      var totalChunks = chunks.length;
      for (var c = 0; c < totalChunks; c++) {
        var startNum = c * n + 1;
        var endNum = Math.min(state.pages.length, startNum + n - 1);
        var chunkBytes = await buildPdfBytesFromItems(chunks[c]);
        var rangeTag = startNum === endNum ? 'p' + startNum : 'p' + startNum + '-' + endNum;
        zip.file(base + '_part_' + padZero(c + 1, totalChunks) + '_' + rangeTag + '.pdf', chunkBytes);
      }
      var zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } });
      downloadBlob(zipBlob, base + '_split.zip');
      showToast(tr('pdf_ms_zip_ok', 'ZIP pack exported locally!'), 'ok');
    } catch (err) {
      console.error(err);
      showToast(tr('pdf_ms_export_err', 'Failed to export PDF.'), 'err');
    } finally {
      setBusy(false);
    }
  }

  /* ----- Event Wiring ----- */
  function setMobileSheetOpen(open) {
    var shouldOpen = Boolean(open) && isMobileViewport();
    state.mobileSheetOpen = shouldOpen;
    if (dom.dock) {
      dom.dock.classList.toggle('is-sheet-open', shouldOpen);
    }
    document.body.classList.toggle('pms-sheet-open', shouldOpen);
  }

  function switchTab(tabName) {
    var target = tabName === 'split' ? 'split' : 'merge';
    if (isMobileViewport()) {
      if (state.activeTab === target && state.mobileSheetOpen) {
        setMobileSheetOpen(false);
        return;
      }
      state.activeTab = target;
      dom.tabBtns.forEach(function (btn) {
        var active = btn.dataset.pmsTab === state.activeTab;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      dom.tabPanes.forEach(function (pane) {
        pane.classList.toggle('is-active', pane.dataset.pmsPane === state.activeTab);
      });
      setMobileSheetOpen(true);
      updateDynamicCounters();
      return;
    }

    state.activeTab = target;
    dom.tabBtns.forEach(function (btn) {
      var active = btn.dataset.pmsTab === state.activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    dom.tabPanes.forEach(function (pane) {
      pane.classList.toggle('is-active', pane.dataset.pmsPane === state.activeTab);
    });
    updateDynamicCounters();
  }

  function switchSplitSubTab(subName) {
    state.splitSubTab = subName === 'autosplit' ? 'autosplit' : 'extract';
    dom.subTabBtns.forEach(function (btn) {
      var active = btn.dataset.pmsSubtab === state.splitSubTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    dom.subPanes.forEach(function (pane) {
      pane.classList.toggle('is-active', pane.dataset.pmsSubpane === state.splitSubTab);
    });
    updateDynamicCounters();
  }

  function setThumbnailZoom(zoom) {
    if (zoom !== 'sm' && zoom !== 'md' && zoom !== 'lg') zoom = 'md';
    state.zoom = zoom;
    dom.pageGrid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
    dom.pageGrid.classList.add('is-zoom-' + zoom);
    var btns = dom.zoomSwitch.querySelectorAll('[data-zoom]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-active', btns[i].dataset.zoom === zoom);
    }
    syncGridDom();
    requestScrollScan();
  }

  function handleQuickDownload() {
    if (state.activeTab === 'split') {
      if (state.splitSubTab === 'autosplit') handleSplitEveryZip();
      else handleExtractCombined();
    } else {
      handleMergeDownload();
    }
  }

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
        addPdfFiles(dom.fileInput.files);
      }
    });

    // External File Drop onto workspace (appends when files already exist)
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
        addPdfFiles(e.dataTransfer.files);
      }
    });

    dom.btnUndo.addEventListener('click', undo);
    dom.btnRedo.addEventListener('click', redo);
    dom.mobUndo.addEventListener('click', undo);
    if (dom.topMobUndo) dom.topMobUndo.addEventListener('click', undo);
    if (dom.inlineUndo) dom.inlineUndo.addEventListener('click', undo);
    if (dom.inlineDesel) dom.inlineDesel.addEventListener('click', deselectAllPages);
    dom.btnClearAll.addEventListener('click', clearAllWorkspace);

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
        switchTab(btn.dataset.pmsTab);
      });
    });

    dom.subTabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchSplitSubTab(btn.dataset.pmsSubtab);
      });
    });

    // Belt-and-suspenders scroll scan for desktop & mobile thumbnail rendering
    if (dom.gridScroll) {
      dom.gridScroll.addEventListener('scroll', requestScrollScan, { passive: true });
    }
    window.addEventListener('scroll', requestScrollScan, { passive: true });

    // Tab 1 Batch Actions
    dom.btnRotAllLeft.addEventListener('click', function () { rotateAllPages(-90); });
    dom.btnRotAllRight.addEventListener('click', function () { rotateAllPages(90); });
    dom.btnReverseOrder.addEventListener('click', reversePageOrder);
    dom.btnSortByFile.addEventListener('click', sortPagesByFile);
    dom.btnMergeSelectOdd.addEventListener('click', function () { selectParity(true); });
    dom.btnMergeSelectEven.addEventListener('click', function () { selectParity(false); });
    dom.btnDelEven.addEventListener('click', function () { deleteParity(false); });
    dom.btnDelOdd.addEventListener('click', function () { deleteParity(true); });
    if (dom.btnMergeSelAll) {
      dom.btnMergeSelAll.addEventListener('click', selectAllPages);
    }
    if (dom.btnMergeDeselAll) {
      dom.btnMergeDeselAll.addEventListener('click', deselectAllPages);
    }
    dom.btnDelSelected.addEventListener('click', deleteSelectedPages);

    dom.btnMergeDownload.addEventListener('click', handleMergeDownload);

    // Tab 2 Split & Extract
    dom.btnSelAll.addEventListener('click', selectAllPages);
    dom.btnDeselAll.addEventListener('click', deselectAllPages);
    dom.btnSplitSelOdd.addEventListener('click', function () { selectParity(true); });
    dom.btnSplitSelEven.addEventListener('click', function () { selectParity(false); });

    dom.rangeInput.addEventListener('focus', function () { rangeInputEditing = true; });
    dom.rangeInput.addEventListener('blur', function () {
      rangeInputEditing = false;
      syncSelectionToRangeInput();
    });
    dom.rangeInput.addEventListener('input', function () {
      applyRangeInputToSelection(dom.rangeInput.value);
    });

    dom.btnExtractCombined.addEventListener('click', handleExtractCombined);
    dom.btnExtractZip.addEventListener('click', handleExtractZip);

    dom.splitEveryN.addEventListener('input', updateDynamicCounters);
    dom.splitPresetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var val = Math.max(1, parseInt(btn.dataset.splitPreset, 10) || 1);
        dom.splitEveryN.value = String(val);
        updateDynamicCounters();
      });
    });
    dom.btnSplitEveryZip.addEventListener('click', handleSplitEveryZip);

    dom.mobDownload.addEventListener('click', handleQuickDownload);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', handleQuickDownload);

    function scrollToGuideSection() {
      if (!dom.guideSection) return;
      var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      dom.guideSection.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
    if (dom.btnTopJumpGuide) dom.btnTopJumpGuide.addEventListener('click', scrollToGuideSection);
    if (dom.btnJumpGuide) dom.btnJumpGuide.addEventListener('click', scrollToGuideSection);

    // Preview Modal Controls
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
      if (state.modalUid !== null) rotatePageByUid(state.modalUid, -90);
    });
    dom.btnModalRotR.addEventListener('click', function () {
      if (state.modalUid !== null) rotatePageByUid(state.modalUid, 90);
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
        if (state.activeTab === 'split') {
          if (state.splitSubTab === 'autosplit') handleSplitEveryZip();
          else handleExtractCombined();
        } else {
          handleMergeDownload();
        }
        return;
      }

      if (isTyping) return;

      if ((e.code === 'Delete' || e.code === 'Backspace') && state.focusedUid !== null && !dom.modal.classList.contains('is-open')) {
        e.preventDefault();
        deletePageByUid(state.focusedUid);
        return;
      }

      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        if (!state.pages.length) return;
        e.preventDefault();
        var rtl = isAr();
        var step = (e.code === 'ArrowRight') ? (rtl ? -1 : 1) : (rtl ? 1 : -1);

        if (dom.modal.classList.contains('is-open')) {
          var mIdx = getPageIndexByUid(state.modalUid);
          var nextMIdx = Math.max(0, Math.min(state.pages.length - 1, mIdx + step));
          if (nextMIdx !== mIdx) {
            state.modalUid = state.pages[nextMIdx].uid;
            state.focusedUid = state.modalUid;
            updateCardStates();
            renderModalPage();
          }
          return;
        }

        var fIdx = getPageIndexByUid(state.focusedUid);
        if (fIdx === -1) {
          state.focusedUid = state.pages[0].uid;
          updateCardStates();
          return;
        }
        var targetIdx = Math.max(0, Math.min(state.pages.length - 1, fIdx + step));
        if (targetIdx === fIdx) return;

        if (e.shiftKey) {
          movePage(fIdx, targetIdx);
        } else {
          state.focusedUid = state.pages[targetIdx].uid;
          updateCardStates();
          var targetRec = cardMap.get(state.focusedUid);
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
          renderModalPage();
        }
      });
      langObs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] });
    }

    // Strict cleanup on unload
    window.addEventListener('beforeunload', function () {
      cancelBackgroundThumbFallback();
      if (scrollScanRaf) {
        cancelAnimationFrame(scrollScanRaf);
        scrollScanRaf = 0;
      }
      renderQueue = [];
      closePreviewModal();
      cardMap.forEach(function (rec) {
        releaseCardResources(rec);
      });
      cardMap.clear();
      if (thumbObserver) {
        try { thumbObserver.disconnect(); } catch (_e) {}
      }
      state.files.forEach(function (f) {
        if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
          try { f.pdfjsDoc.destroy(); } catch (_e2) {}
        }
        f.bytes = null;
      });
      state.files = [];
      state.pages = [];
    });
  }

  wireEvents();
  syncAllViews(true);
})();
