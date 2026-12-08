import { PDFDocument, PDFName, PDFDict, PDFArray } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB workspace guard
  var MAX_CANVAS_DIM = 12000;
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 210, md: 280, lg: 370 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_pmd_zoom';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  var STANDARD_INFO_KEYS = {
    Title: true,
    Author: true,
    Subject: true,
    Keywords: true,
    Creator: true,
    Producer: true,
    CreationDate: true,
    ModDate: true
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

  function formatPdfDate(dt) {
    if (!(dt instanceof Date) || isNaN(dt.getTime())) return '';
    try {
      return dt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    } catch (_e) {
      return String(dt);
    }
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
    fileInput: document.getElementById('pmdFileInput'),
    btnAddFiles: document.getElementById('btnPmdAddFiles'),
    btnUndo: document.getElementById('btnPmdUndo'),
    btnRedo: document.getElementById('btnPmdRedo'),
    inlineAdd: document.getElementById('btnPmdInlineAdd'),
    inlineUndo: document.getElementById('btnPmdInlineUndo'),
    btnClearAll: document.getElementById('btnPmdClearAll'),
    metaStats: document.getElementById('pmdMetaStats'),
    zoomSwitch: document.getElementById('pmdZoomSwitch'),

    stageDrop: document.getElementById('pmdStageDrop'),
    dropzone: document.getElementById('pmdDropzone'),
    dropCard: document.getElementById('pmdDropCard'),
    gridScroll: document.getElementById('pmdGridScroll'),
    inspectorCard: document.getElementById('pmdInspectorCard'),
    statusPill: document.getElementById('pmdStatusPill'),
    inspFileTabs: document.getElementById('pmdInspFileTabs'),
    inspTableBody: document.getElementById('pmdInspTableBody'),
    pageGrid: document.getElementById('pmdPageGrid'),

    dock: document.getElementById('pmdDock'),
    dockBody: document.getElementById('pmdDockBody'),
    btnDockToggle: document.getElementById('btnPmdDockToggle'),
    btnSheetClose: document.getElementById('btnPmdSheetClose'),
    topMobDownload: document.getElementById('btnPmdTopMobDownload'),

    fileCountMeta: document.getElementById('pmdFileCountMeta'),
    fileList: document.getElementById('pmdFileList'),

    btnModeWipe: document.getElementById('btnPmdModeWipe'),
    btnModeEdit: document.getElementById('btnPmdModeEdit'),
    wipePane: document.getElementById('pmdWipePane'),
    editPane: document.getElementById('pmdEditPane'),

    inpTitle: document.getElementById('inpPmdTitle'),
    inpAuthor: document.getElementById('inpPmdAuthor'),
    inpSubject: document.getElementById('inpPmdSubject'),
    inpKeywords: document.getElementById('inpPmdKeywords'),
    inpCreator: document.getElementById('inpPmdCreator'),
    inpProducer: document.getElementById('inpPmdProducer'),
    fieldClears: document.querySelectorAll('[data-pmd-clear]'),

    chkStripXmp: document.getElementById('chkPmdStripXmp'),
    chkStripDates: document.getElementById('chkPmdStripDates'),
    chkStripAttachments: document.getElementById('chkPmdStripAttachments'),
    chkStripAnnotations: document.getElementById('chkPmdStripAnnotations'),

    inpOutName: document.getElementById('inpPmdOutName'),
    outSuffix: document.getElementById('pmdOutSuffix'),
    progressBox: document.getElementById('pmdProgressBox'),
    progressText: document.getElementById('pmdProgressText'),
    progressFill: document.getElementById('pmdProgressFill'),
    btnCancel: document.getElementById('btnPmdCancel'),
    btnDownload: document.getElementById('btnPmdDownload'),
    ctaLabel: document.getElementById('pmdCtaLabel'),

    mobAdd: document.getElementById('btnPmdMobAdd'),
    mobUndo: document.getElementById('btnPmdMobUndo'),
    mobDownload: document.getElementById('btnPmdMobDownload'),

    modal: document.getElementById('pmdPreviewModal'),
    modalTitle: document.getElementById('pmdModalTitle'),
    modalBody: document.getElementById('pmdModalBody'),
    modalStage: document.getElementById('pmdModalStage'),
    modalCanvas: document.getElementById('pmdModalCanvas'),
    btnModalZoomOut: document.getElementById('btnPmdModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPmdModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPmdModalZoomIn'),
    btnModalClose: document.getElementById('btnPmdModalClose'),
    btnModalPrev: document.getElementById('btnPmdModalPrev'),
    btnModalNext: document.getElementById('btnPmdModalNext'),
    modalCounter: document.getElementById('pmdModalCounter')
  };

  /* ----- Application State ----- */
  var savedGridZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  var initialGridZoom = (savedGridZoom === 'sm' || savedGridZoom === 'md' || savedGridZoom === 'lg') ? savedGridZoom : 'md';

  var state = {
    files: [], // { id, name, size, pageCount, color, bytes, pdfjsDoc, meta }
    pages: [], // { uid, fileId, srcPageIndex, aspectRatio }
    inspectedFileId: null,
    focusedUid: null,
    mode: 'wipe', // 'wipe' | 'edit'
    custom: {
      title: '',
      author: '',
      subject: '',
      keywords: '',
      creator: '',
      producer: ''
    },
    stripXmp: true,
    stripDates: true,
    stripAttachments: false,
    stripAnnotations: false,
    gridZoom: initialGridZoom,
    mobileSheetOpen: false,
    outNameEdited: false,
    undoStack: [],
    redoStack: [],
    isBusy: false,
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
  var activeBlobUrls = new Set();
  var modalRenderTask = null;
  var modalRenderSeq = 0;

  /* ----- Canvas, Memory & Blob Cleanup ----- */
  function zeroCanvas(canvas) {
    if (!canvas) return;
    try {
      canvas.width = 0;
      canvas.height = 0;
    } catch (_e) {}
  }

  function cleanupAllCanvases() {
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

  /* ----- Low-Level PDF Metadata & Attachment Inspector (100% Client-Side) ----- */
  function decodePdfNameKey(keyObj) {
    try {
      if (typeof keyObj.decodeText === 'function') return String(keyObj.decodeText());
      return String(keyObj.toString()).replace(/^\//, '');
    } catch (_e) {
      return '';
    }
  }

  function countEmbeddedTreeNames(pdfDoc, nodeDict, seen) {
    if (!(nodeDict instanceof PDFDict) || seen.has(nodeDict)) return 0;
    seen.add(nodeDict);
    var count = 0;
    var namesArr = pdfDoc.context.lookupMaybe(nodeDict.get(PDFName.of('Names')), PDFArray);
    if (namesArr) {
      count += Math.floor(namesArr.size() / 2);
    }
    var kidsArr = pdfDoc.context.lookupMaybe(nodeDict.get(PDFName.of('Kids')), PDFArray);
    if (kidsArr) {
      for (var i = 0; i < kidsArr.size(); i++) {
        var child = pdfDoc.context.lookupMaybe(kidsArr.get(i), PDFDict);
        if (child) count += countEmbeddedTreeNames(pdfDoc, child, seen);
      }
    }
    return count;
  }

  function inspectPdfMetadata(pdfDoc) {
    var safeGet = function (fn) {
      try {
        var v = fn();
        return v === undefined || v === null ? '' : String(v).trim();
      } catch (_e) {
        return '';
      }
    };

    var title = safeGet(function () { return pdfDoc.getTitle(); });
    var author = safeGet(function () { return pdfDoc.getAuthor(); });
    var subject = safeGet(function () { return pdfDoc.getSubject(); });
    var keywords = safeGet(function () {
      var kw = pdfDoc.getKeywords();
      if (Array.isArray(kw)) return kw.join(', ');
      return kw;
    });
    var creator = safeGet(function () { return pdfDoc.getCreator(); });
    var producer = safeGet(function () { return pdfDoc.getProducer(); });

    var createdStr = '';
    var modifiedStr = '';
    try {
      var cd = pdfDoc.getCreationDate();
      if (cd) createdStr = formatPdfDate(cd);
    } catch (_e1) {}
    try {
      var md = pdfDoc.getModificationDate();
      if (md) modifiedStr = formatPdfDate(md);
    } catch (_e2) {}

    var customKeys = [];
    try {
      var infoRef = pdfDoc.context && pdfDoc.context.trailerInfo ? pdfDoc.context.trailerInfo.Info : null;
      var infoDict = infoRef ? pdfDoc.context.lookupMaybe(infoRef, PDFDict) : null;
      if (infoDict) {
        var entries = infoDict.entries();
        for (var i = 0; i < entries.length; i++) {
          var keyName = decodePdfNameKey(entries[i][0]);
          if (keyName && !STANDARD_INFO_KEYS[keyName]) {
            customKeys.push(keyName);
          }
        }
      }
    } catch (_e3) {}

    var hasXmp = false;
    try {
      hasXmp = Boolean(pdfDoc.catalog && (pdfDoc.catalog.has(PDFName.of('Metadata')) || pdfDoc.catalog.has(PDFName.of('PieceInfo'))));
    } catch (_e4) {}

    var attachmentCount = 0;
    try {
      var namesDict = pdfDoc.catalog ? pdfDoc.context.lookupMaybe(pdfDoc.catalog.get(PDFName.of('Names')), PDFDict) : null;
      if (namesDict) {
        var efDict = pdfDoc.context.lookupMaybe(namesDict.get(PDFName.of('EmbeddedFiles')), PDFDict);
        if (efDict) {
          attachmentCount += countEmbeddedTreeNames(pdfDoc, efDict, new Set());
        }
      }
      var afArr = pdfDoc.catalog ? pdfDoc.context.lookupMaybe(pdfDoc.catalog.get(PDFName.of('AF')), PDFArray) : null;
      if (afArr) {
        attachmentCount = Math.max(attachmentCount, afArr.size());
      }
    } catch (_e5) {}

    var annotationCount = 0;
    var pagePieceInfo = false;
    try {
      var pages = pdfDoc.getPages();
      for (var p = 0; p < pages.length; p++) {
        var pageNode = pages[p].node;
        if (!pagePieceInfo && pageNode.has(PDFName.of('PieceInfo'))) {
          pagePieceInfo = true;
        }
        var annots = pdfDoc.context.lookupMaybe(pageNode.get(PDFName.of('Annots')), PDFArray);
        if (annots) {
          annotationCount += annots.size();
          for (var aIdx = 0; aIdx < annots.size(); aIdx++) {
            var aDict = pdfDoc.context.lookupMaybe(annots.get(aIdx), PDFDict);
            if (aDict) {
              var st = aDict.get(PDFName.of('Subtype'));
              if (st && decodePdfNameKey(st) === 'FileAttachment') {
                attachmentCount++;
              }
            }
          }
        }
      }
    } catch (_e6) {}

    if (pagePieceInfo) hasXmp = true;

    var foundCount = 0;
    if (title) foundCount++;
    if (author) foundCount++;
    if (subject) foundCount++;
    if (keywords) foundCount++;
    if (creator) foundCount++;
    if (producer) foundCount++;
    if (createdStr) foundCount++;
    if (modifiedStr) foundCount++;
    if (hasXmp) foundCount++;
    if (customKeys.length) foundCount += customKeys.length;
    if (attachmentCount) foundCount++;
    if (annotationCount) foundCount++;

    return {
      title: title,
      author: author,
      subject: subject,
      keywords: keywords,
      creator: creator,
      producer: producer,
      createdStr: createdStr,
      modifiedStr: modifiedStr,
      hasXmp: hasXmp,
      customKeys: customKeys,
      attachmentCount: attachmentCount,
      annotationCount: annotationCount,
      foundCount: foundCount
    };
  }

  /* ----- History (Undo / Redo) ----- */
  function captureSnapshot() {
    return {
      fileIds: state.files.map(function (f) { return f.id; }),
      inspectedFileId: state.inspectedFileId,
      mode: state.mode,
      custom: {
        title: state.custom.title,
        author: state.custom.author,
        subject: state.custom.subject,
        keywords: state.custom.keywords,
        creator: state.custom.creator,
        producer: state.custom.producer
      },
      stripXmp: state.stripXmp,
      stripDates: state.stripDates,
      stripAttachments: state.stripAttachments,
      stripAnnotations: state.stripAnnotations
    };
  }

  function pushUndo() {
    state.undoStack.push(captureSnapshot());
    if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
    state.redoStack = [];
    updateHistoryButtons();
  }

  function applySnapshot(snap) {
    if (!snap) return;
    var keepSet = new Set(snap.fileIds || []);
    if (keepSet.size === 0 && state.files.length > 0) {
      clearAllWorkspace(true);
    } else if (state.files.length > keepSet.size) {
      var remaining = [];
      for (var i = 0; i < state.files.length; i++) {
        var f = state.files[i];
        if (keepSet.has(f.id)) {
          remaining.push(f);
        } else {
          if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
            try { f.pdfjsDoc.destroy(); } catch (_e) {}
          }
          f.bytes = null;
          fileMap.delete(f.id);
        }
      }
      state.files = remaining;
      rebuildPagesArray();
    }

    state.inspectedFileId = (snap.inspectedFileId && fileMap.has(snap.inspectedFileId))
      ? snap.inspectedFileId
      : (state.files[0] ? state.files[0].id : null);
    state.mode = snap.mode === 'edit' ? 'edit' : 'wipe';
    state.custom = {
      title: snap.custom ? (snap.custom.title || '') : '',
      author: snap.custom ? (snap.custom.author || '') : '',
      subject: snap.custom ? (snap.custom.subject || '') : '',
      keywords: snap.custom ? (snap.custom.keywords || '') : '',
      creator: snap.custom ? (snap.custom.creator || '') : '',
      producer: snap.custom ? (snap.custom.producer || '') : ''
    };
    state.stripXmp = Boolean(snap.stripXmp);
    state.stripDates = Boolean(snap.stripDates);
    state.stripAttachments = Boolean(snap.stripAttachments);
    state.stripAnnotations = Boolean(snap.stripAnnotations);

    syncControlsFromState();
    syncFileListDom();
    syncGridDom();
    renderInspector();
    updateDynamicCounters();
    updateHistoryButtons();
  }

  function undo() {
    if (state.isBusy || !state.undoStack.length) return;
    state.redoStack.push(captureSnapshot());
    var prev = state.undoStack.pop();
    applySnapshot(prev);
  }

  function redo() {
    if (state.isBusy || !state.redoStack.length) return;
    state.undoStack.push(captureSnapshot());
    var next = state.redoStack.pop();
    applySnapshot(next);
  }

  function updateHistoryButtons() {
    var canUndo = !state.isBusy && state.undoStack.length > 0;
    var canRedo = !state.isBusy && state.redoStack.length > 0;
    if (dom.btnUndo) dom.btnUndo.disabled = !canUndo;
    if (dom.btnRedo) dom.btnRedo.disabled = !canRedo;
    if (dom.inlineUndo) dom.inlineUndo.disabled = !canUndo;
    if (dom.mobUndo) dom.mobUndo.disabled = !canUndo;
  }

  /* ----- Workspace File Loading & Management ----- */
  function getTotalLoadedBytes() {
    var sum = 0;
    for (var i = 0; i < state.files.length; i++) sum += state.files[i].size;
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

  function rebuildPagesArray() {
    var oldByKey = new Map();
    for (var i = 0; i < state.pages.length; i++) {
      var p = state.pages[i];
      oldByKey.set(p.fileId + ':' + p.srcPageIndex, p);
    }

    var nextPages = [];
    for (var f = 0; f < state.files.length; f++) {
      var file = state.files[f];
      for (var pi = 0; pi < file.pageCount; pi++) {
        var existing = oldByKey.get(file.id + ':' + pi);
        nextPages.push(existing || {
          uid: nextPageUid++,
          fileId: file.id,
          srcPageIndex: pi,
          aspectRatio: 0.707
        });
      }
    }
    state.pages = nextPages;

    if (state.pages.length === 0) {
      state.focusedUid = null;
    } else if (getPageIndexByUid(state.focusedUid) < 0) {
      state.focusedUid = state.pages[0].uid;
    }
  }

  async function handleFilesAdded(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var incoming = Array.prototype.slice.call(fileList);

    state.isBusy = true;
    updateHistoryButtons();
    updateDynamicCounters();

    var addedCount = 0;
    var runningBytes = getTotalLoadedBytes();
    var pushedUndoForBatch = false;

    try {
      for (var i = 0; i < incoming.length; i++) {
        var file = incoming[i];
        var looksLikePdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
        if (!looksLikePdf) {
          showToast(tr('pdf_ms_err_type', 'Only valid .pdf files are supported.'), 'err');
          continue;
        }
        if (file.size <= 0) {
          showToast(tr('pdf_ms_err_corrupt', 'Could not read or parse PDF file: ') + sanitizeFilename(file.name, 'file') + '.pdf', 'err');
          continue;
        }
        if (runningBytes + file.size > MAX_TOTAL_BYTES) {
          showToast(tr('pdf_ms_err_size', 'Cannot add this file because it exceeds the maximum browser workspace limit (100 MB total).'), 'err');
          break;
        }

        var buf = await file.arrayBuffer();
        var rawBytes = new Uint8Array(buf);
        if (!hasPdfHeader(rawBytes)) {
          showToast(tr('pdf_ms_err_header', 'Invalid PDF signature (%PDF- missing).'), 'err');
          continue;
        }

        var pdfDoc = null;
        try {
          pdfDoc = await PDFDocument.load(rawBytes, { ignoreEncryption: false, updateMetadata: false });
        } catch (err) {
          var isEnc1 = Boolean((window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(err)) || (err && (err.name === 'PasswordException' || err.code === 1 || /password|encrypt|encrypted/i.test(String(err.name || '') + ' ' + String(err.message || '')))));
          if (isEnc1) {
            if (window.imgsfix && window.imgsfix.notifyEncryptedPdf) window.imgsfix.notifyEncryptedPdf(file.name, showToast);
            else showToast(tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.'), 'err');
          } else {
            showToast(tr('pdf_ms_err_corrupt', 'Could not open PDF document.'), 'err');
          }
          continue;
        }

        var meta = inspectPdfMetadata(pdfDoc);
        var pageCount = pdfDoc.getPageCount();
        pdfDoc = null; // Free full PDFDocument structure; keep raw bytes only

        var pdfjsBytes = new Uint8Array(rawBytes);
        var pdfjsDoc = null;
        try {
          pdfjsDoc = await pdfjsLib.getDocument(getPdfJsDocumentOptions(pdfjsBytes)).promise;
        } catch (err2) {
          var isEnc2 = Boolean((window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(err2)) || (err2 && (err2.name === 'PasswordException' || err2.code === 1 || /password|encrypt|encrypted/i.test(String(err2.name || '') + ' ' + String(err2.message || '')))));
          if (isEnc2) {
            if (window.imgsfix && window.imgsfix.notifyEncryptedPdf) window.imgsfix.notifyEncryptedPdf(file.name, showToast);
            else showToast(tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.'), 'err');
          } else {
            showToast(tr('pdf_ms_err_corrupt', 'Could not render PDF pages.'), 'err');
          }
          continue;
        }

        if (!pushedUndoForBatch) {
          pushUndo();
          pushedUndoForBatch = true;
        }

        var fid = nextFileId++;
        var pal = FILE_PALETTE[(fid - 1) % FILE_PALETTE.length];
        var rec = {
          id: fid,
          name: sanitizeFilename(file.name, 'document') + '.pdf',
          size: file.size,
          pageCount: pageCount,
          color: pal,
          bytes: rawBytes,
          pdfjsDoc: pdfjsDoc,
          meta: meta
        };
        state.files.push(rec);
        fileMap.set(fid, rec);
        runningBytes += file.size;
        addedCount++;

        if (state.inspectedFileId === null) {
          state.inspectedFileId = fid;
          // Pre-populate edit inputs with initial document properties once if fields empty
          if (!state.custom.title && !state.custom.author && !state.custom.subject && !state.custom.keywords && !state.custom.creator && !state.custom.producer) {
            state.custom.title = meta.title || '';
            state.custom.author = meta.author || '';
            state.custom.subject = meta.subject || '';
            state.custom.keywords = meta.keywords || '';
            state.custom.creator = meta.creator || '';
            state.custom.producer = meta.producer || '';
          }
        }
      }

      if (addedCount > 0) {
        rebuildPagesArray();
        if (!state.outNameEdited && dom.inpOutName) {
          if (state.files.length === 1) {
            dom.inpOutName.value = sanitizeFilename(state.files[0].name, 'document') + '-sanitized';
          } else {
            dom.inpOutName.value = 'sanitized-pdfs';
          }
        }
        syncControlsFromState();
        syncFileListDom();
        syncGridDom();
        renderInspector();
        updateDynamicCounters();
        showToast(tr('pmd_added_ok', 'PDF loaded and inspected locally.'), 'ok');
      }
    } finally {
      state.isBusy = false;
      if (dom.fileInput) dom.fileInput.value = '';
      updateHistoryButtons();
      updateDynamicCounters();
    }
  }

  function removeFileById(fileId) {
    if (state.isBusy || !fileMap.has(fileId)) return;
    pushUndo();
    var nextFiles = [];
    for (var i = 0; i < state.files.length; i++) {
      var f = state.files[i];
      if (f.id === fileId) {
        if (f.pdfjsDoc && typeof f.pdfjsDoc.destroy === 'function') {
          try { f.pdfjsDoc.destroy(); } catch (_e) {}
        }
        f.bytes = null;
        fileMap.delete(fileId);
      } else {
        nextFiles.push(f);
      }
    }
    state.files = nextFiles;
    if (state.inspectedFileId === fileId) {
      state.inspectedFileId = state.files[0] ? state.files[0].id : null;
    }
    rebuildPagesArray();
    if (!state.outNameEdited && dom.inpOutName) {
      if (state.files.length === 1) {
        dom.inpOutName.value = sanitizeFilename(state.files[0].name, 'document') + '-sanitized';
      } else if (state.files.length > 1) {
        dom.inpOutName.value = 'sanitized-pdfs';
      } else {
        dom.inpOutName.value = 'document-sanitized';
      }
    }
    syncFileListDom();
    syncGridDom();
    renderInspector();
    updateDynamicCounters();
  }

  function clearAllWorkspace(skipUndo) {
    if (state.isBusy) return;
    if (window.imgsfix && window.imgsfix.clearWorkspaceNotice) window.imgsfix.clearWorkspaceNotice();
    if (!skipUndo && state.files.length) pushUndo();

    closePreviewModal();
    cleanupAllCanvases();
    cardMap.clear();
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
    state.inspectedFileId = null;
    state.focusedUid = null;
    state.outNameEdited = false;
    fileMap.clear();

    if (dom.inpOutName) dom.inpOutName.value = 'document-sanitized';
    syncFileListDom();
    syncGridDom();
    renderInspector();
    updateDynamicCounters();
    updateHistoryButtons();
  }

  /* ----- Live Before / After Metadata Inspector UI ----- */
  function createInspCell(text, clsName) {
    var td = document.createElement('td');
    if (clsName) td.className = clsName;
    td.textContent = text;
    return td;
  }

  function renderInspector() {
    if (!dom.inspTableBody || !dom.inspFileTabs || !dom.statusPill) return;
    while (dom.inspFileTabs.firstChild) dom.inspFileTabs.removeChild(dom.inspFileTabs.firstChild);
    while (dom.inspTableBody.firstChild) dom.inspTableBody.removeChild(dom.inspTableBody.firstChild);

    if (!state.files.length) {
      dom.statusPill.textContent = '—';
      dom.statusPill.classList.remove('has-risk');
      return;
    }

    var activeFile = getFileById(state.inspectedFileId) || state.files[0];
    if (!activeFile) return;
    state.inspectedFileId = activeFile.id;

    // Multi-file inspection switcher chips
    if (state.files.length > 1) {
      for (var i = 0; i < state.files.length; i++) {
        var f = state.files[i];
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'pmd-insp-file-btn' + (f.id === activeFile.id ? ' is-active' : '');
        var dot = document.createElement('span');
        dot.style.cssText = 'width:8px;height:8px;border-radius:3px;flex-shrink:0;background:' + f.color.dot + ';';
        var txt = document.createElement('span');
        txt.textContent = f.name;
        chip.appendChild(dot);
        chip.appendChild(txt);
        (function (targetId) {
          chip.addEventListener('click', function () {
            state.inspectedFileId = targetId;
            syncFileListDom();
            renderInspector();
          });
        }(f.id));
        dom.inspFileTabs.appendChild(chip);
      }
    }

    var m = activeFile.meta;
    if (m.foundCount > 0) {
      dom.statusPill.textContent = m.foundCount + ' ' + tr('pmd_found_items_suffix', 'hidden items found');
      dom.statusPill.classList.add('has-risk');
    } else {
      dom.statusPill.textContent = tr('pmd_already_clean', 'No metadata found');
      dom.statusPill.classList.remove('has-risk');
    }

    var noneLbl = tr('pmd_val_none', 'None');
    var wipedLbl = tr('pmd_val_wiped', 'Cleared cleanly');
    var presentLbl = tr('pmd_val_present', 'Present');
    var keptLbl = tr('pmd_val_kept', 'Kept as-is');

    var isWipe = state.mode === 'wipe';

    var afterText = function (origVal, customVal) {
      if (isWipe) {
        return { text: wipedLbl, cls: 'pmd-insp-after is-clean' };
      }
      var c = String(customVal || '').trim();
      if (c) {
        return { text: c, cls: 'pmd-insp-after is-custom' };
      }
      return { text: wipedLbl, cls: 'pmd-insp-after is-clean' };
    };

    var rows = [
      {
        label: tr('pmd_fld_title', 'Document Title'),
        before: m.title || noneLbl,
        found: Boolean(m.title),
        after: afterText(m.title, state.custom.title)
      },
      {
        label: tr('pmd_fld_author', 'Author / Creator Name'),
        before: m.author || noneLbl,
        found: Boolean(m.author),
        after: afterText(m.author, state.custom.author)
      },
      {
        label: tr('pmd_fld_subject', 'Subject / Description'),
        before: m.subject || noneLbl,
        found: Boolean(m.subject),
        after: afterText(m.subject, state.custom.subject)
      },
      {
        label: tr('pmd_fld_keywords', 'Keywords'),
        before: m.keywords || noneLbl,
        found: Boolean(m.keywords),
        after: afterText(m.keywords, state.custom.keywords)
      },
      {
        label: tr('pmd_fld_creator', 'Creator Software'),
        before: m.creator || noneLbl,
        found: Boolean(m.creator),
        after: afterText(m.creator, state.custom.creator)
      },
      {
        label: tr('pmd_fld_producer', 'PDF Producer'),
        before: m.producer || noneLbl,
        found: Boolean(m.producer),
        after: afterText(m.producer, state.custom.producer)
      },
      {
        label: tr('pmd_row_dates', 'Creation & Edit Dates'),
        before: (m.createdStr || m.modifiedStr)
          ? [m.createdStr, m.modifiedStr].filter(Boolean).join(' · ')
          : noneLbl,
        found: Boolean(m.createdStr || m.modifiedStr),
        after: (isWipe || state.stripDates)
          ? { text: wipedLbl, cls: 'pmd-insp-after is-clean' }
          : { text: keptLbl, cls: 'pmd-insp-after is-kept' }
      },
      {
        label: tr('pmd_row_xmp', 'Hidden XML / XMP & Custom Keys'),
        before: (m.hasXmp || m.customKeys.length)
          ? [
              m.hasXmp ? presentLbl + ' (XMP)' : '',
              m.customKeys.length ? (m.customKeys.length + ' ' + tr('pmd_custom_keys_lbl', 'custom tags')) : ''
            ].filter(Boolean).join(' · ')
          : noneLbl,
        found: Boolean(m.hasXmp || m.customKeys.length),
        after: (isWipe || state.stripXmp || state.stripDates)
          ? { text: wipedLbl, cls: 'pmd-insp-after is-clean' }
          : { text: keptLbl, cls: 'pmd-insp-after is-kept' }
      },
      {
        label: tr('pmd_row_attachments', 'Embedded Attachments'),
        before: m.attachmentCount > 0 ? (m.attachmentCount + ' ' + tr('pmd_files_word', 'files')) : noneLbl,
        found: m.attachmentCount > 0,
        after: state.stripAttachments
          ? { text: wipedLbl, cls: 'pmd-insp-after is-clean' }
          : { text: m.attachmentCount > 0 ? keptLbl : noneLbl, cls: 'pmd-insp-after is-kept' }
      },
      {
        label: tr('pmd_row_annotations', 'Comments & Interactive Forms'),
        before: m.annotationCount > 0 ? (m.annotationCount + ' ' + tr('pmd_items_word', 'items')) : noneLbl,
        found: m.annotationCount > 0,
        after: state.stripAnnotations
          ? { text: tr('pmd_val_flattened', 'Cleaned & Flattened'), cls: 'pmd-insp-after is-clean' }
          : { text: m.annotationCount > 0 ? keptLbl : noneLbl, cls: 'pmd-insp-after is-kept' }
      }
    ];

    for (var r = 0; r < rows.length; r++) {
      var item = rows[r];
      var trEl = document.createElement('tr');
      trEl.appendChild(createInspCell(item.label, 'pmd-insp-key'));
      trEl.appendChild(createInspCell(item.before, 'pmd-insp-before' + (item.found ? ' is-found' : '')));
      trEl.appendChild(createInspCell(item.after.text, item.after.cls));
      dom.inspTableBody.appendChild(trEl);
    }
  }

  /* ----- Lazy Thumbnail Rendering ----- */
  var thumbObserver = null;
  var thumbQueue = [];
  var thumbActive = 0;

  function setupThumbObserver() {
    if (thumbObserver) {
      thumbObserver.disconnect();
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
        if (entry.isIntersecting) enqueueThumbRender(uid);
      }
    }, { root: obsRoot, rootMargin: '600px 0px', threshold: 0.01 });

    cardMap.forEach(function (rec) {
      if (rec.wrap) thumbObserver.observe(rec.wrap);
    });
  }

  function enqueueThumbRender(uid) {
    var rec = cardMap.get(uid);
    if (!rec) return;
    var targetKey = state.gridZoom;
    if (rec.renderedKey === targetKey || rec.renderTask) return;
    if (thumbQueue.indexOf(uid) === -1) {
      thumbQueue.push(uid);
    }
    pumpThumbQueue();
  }

  function pumpThumbQueue() {
    while (thumbActive < 2 && thumbQueue.length > 0) {
      var uid = thumbQueue.shift();
      var rec = cardMap.get(uid);
      if (!rec || rec.renderedKey === state.gridZoom || rec.renderTask) continue;
      thumbActive++;
      renderCardThumb(uid, rec).finally(function () {
        thumbActive--;
        pumpThumbQueue();
      });
    }
  }

  async function renderCardThumb(uid, rec) {
    var idx = getPageIndexByUid(uid);
    if (idx < 0) return;
    var page = state.pages[idx];
    var fileRec = getFileById(page.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    var targetKey = state.gridZoom;
    var targetW = THUMB_TARGET_WIDTHS[targetKey] || 280;

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(page.srcPageIndex + 1);
      if (!cardMap.has(uid)) return;
      var baseVp = pdfPage.getViewport({ scale: 1 });
      page.aspectRatio = Math.max(0.25, baseVp.width / Math.max(1, baseVp.height));

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var scale = (targetW * dpr) / Math.max(1, baseVp.width);
      var vp = pdfPage.getViewport({ scale: scale });

      rec.canvas.width = Math.max(1, Math.min(MAX_CANVAS_DIM, Math.floor(vp.width)));
      rec.canvas.height = Math.max(1, Math.min(MAX_CANVAS_DIM, Math.floor(vp.height)));
      rec.canvas.dir = 'ltr';
      var ctx = rec.canvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, rec.canvas.width, rec.canvas.height);

      rec.renderTask = pdfPage.render({ canvasContext: ctx, viewport: vp });
      await rec.renderTask.promise;
      rec.renderTask = null;
      rec.renderedKey = targetKey;
      rec.wrap.classList.add('is-rendered');
    } catch (_err) {
      rec.renderTask = null;
    }
  }

  function createPageCardRecord(page, idx) {
    var fileRec = getFileById(page.fileId);
    var card = document.createElement('div');
    card.className = 'pmd-card';
    card.setAttribute('role', 'listitem');
    card.dataset.uid = String(page.uid);

    var head = document.createElement('div');
    head.className = 'pmd-card-head';

    var seqEl = document.createElement('span');
    seqEl.className = 'pmd-card-seq';
    seqEl.textContent = '#' + (idx + 1);

    var fileTag = document.createElement('span');
    fileTag.className = 'pmd-file-tag';
    if (fileRec) {
      fileTag.style.setProperty('--file-fg', fileRec.color.fg);
      fileTag.style.setProperty('--file-bg', fileRec.color.bg);
      fileTag.textContent = fileRec.name;
      fileTag.title = fileRec.name;
    }

    head.appendChild(seqEl);
    head.appendChild(fileTag);

    var wrap = document.createElement('div');
    wrap.className = 'pmd-thumb-wrap';
    wrap.dataset.uid = String(page.uid);

    var canvas = document.createElement('canvas');
    canvas.className = 'pmd-thumb-canvas';

    var placeholder = document.createElement('div');
    placeholder.className = 'pmd-thumb-placeholder';

    var zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'pmd-zoom-btn';
    zoomBtn.appendChild(createSvgIcon(ICONS.zoom, 16));
    var zLabel = tr('pdf_ms_preview_page', 'Zoom preview');
    zoomBtn.setAttribute('aria-label', zLabel);
    zoomBtn.title = zLabel;
    zoomBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      openPreviewModal(page.uid);
    });

    wrap.appendChild(canvas);
    wrap.appendChild(placeholder);
    wrap.appendChild(zoomBtn);

    var foot = document.createElement('div');
    foot.className = 'pmd-card-foot';
    var pageInfo = document.createElement('span');
    pageInfo.textContent = tr('pmd_page_word', 'Page') + ' ' + (page.srcPageIndex + 1);
    foot.appendChild(pageInfo);

    card.appendChild(head);
    card.appendChild(wrap);
    card.appendChild(foot);

    card.addEventListener('click', function () {
      state.focusedUid = page.uid;
      if (state.inspectedFileId !== page.fileId) {
        state.inspectedFileId = page.fileId;
        syncFileListDom();
        renderInspector();
      }
      updateCardStates();
    });

    return {
      el: card,
      wrap: wrap,
      canvas: canvas,
      seqEl: seqEl,
      zoomBtn: zoomBtn,
      footPageEl: pageInfo,
      renderedKey: '',
      renderTask: null,
      visible: false
    };
  }

  function syncGridDom() {
    var hasFiles = state.files.length > 0 && state.pages.length > 0;
    if (dom.dropzone) dom.dropzone.classList.toggle('hide', hasFiles);
    if (dom.gridScroll) dom.gridScroll.classList.toggle('hide', !hasFiles);

    if (!hasFiles || !dom.pageGrid) return;

    var activeUids = new Set();
    for (var i = 0; i < state.pages.length; i++) {
      activeUids.add(state.pages[i].uid);
    }

    cardMap.forEach(function (rec, uid) {
      if (!activeUids.has(uid)) {
        zeroCanvas(rec.canvas);
        if (rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
        cardMap.delete(uid);
      }
    });

    var frag = document.createDocumentFragment();
    for (var j = 0; j < state.pages.length; j++) {
      var p = state.pages[j];
      var rec = cardMap.get(p.uid);
      if (!rec) {
        rec = createPageCardRecord(p, j);
        cardMap.set(p.uid, rec);
      } else {
        rec.seqEl.textContent = '#' + (j + 1);
        rec.footPageEl.textContent = tr('pmd_page_word', 'Page') + ' ' + (p.srcPageIndex + 1);
        var zLbl = tr('pdf_ms_preview_page', 'Zoom preview');
        rec.zoomBtn.setAttribute('aria-label', zLbl);
        rec.zoomBtn.title = zLbl;
      }
      frag.appendChild(rec.el);
    }
    dom.pageGrid.appendChild(frag);
    setupThumbObserver();
    updateCardStates();

    for (var k = 0; k < Math.min(8, state.pages.length); k++) {
      enqueueThumbRender(state.pages[k].uid);
    }
  }

  function updateCardStates() {
    cardMap.forEach(function (rec, uid) {
      rec.el.classList.toggle('is-focused', uid === state.focusedUid);
    });
  }

  /* ----- Dock File List & Control Sync ----- */
  function syncFileListDom() {
    if (!dom.fileList) return;
    while (dom.fileList.firstChild) dom.fileList.removeChild(dom.fileList.firstChild);

    if (!state.files.length) {
      var empty = document.createElement('p');
      empty.className = 'pmd-file-empty';
      empty.textContent = tr('pdf_ms_no_files', 'No PDF files loaded yet.');
      dom.fileList.appendChild(empty);
      return;
    }

    for (var i = 0; i < state.files.length; i++) {
      var f = state.files[i];
      var row = document.createElement('div');
      row.className = 'pmd-file-row' + (f.id === state.inspectedFileId ? ' is-active' : '');

      var sw = document.createElement('span');
      sw.className = 'pmd-file-swatch';
      sw.style.background = f.color.dot;

      var nameEl = document.createElement('span');
      nameEl.className = 'pmd-file-name';
      nameEl.textContent = f.name;
      nameEl.title = f.name;

      var metaEl = document.createElement('span');
      metaEl.className = 'pmd-file-meta';
      metaEl.textContent = f.meta.foundCount + ' ' + tr('pmd_tags_short', 'tags') + ' · ' + formatBytes(f.size);

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pmd-file-del';
      delBtn.textContent = '×';
      var remLbl = tr('pdf_ms_remove_file', 'Remove file');
      delBtn.setAttribute('aria-label', remLbl);
      delBtn.title = remLbl;

      (function (fid) {
        row.addEventListener('click', function () {
          state.inspectedFileId = fid;
          syncFileListDom();
          renderInspector();
        });
        delBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          removeFileById(fid);
        });
      }(f.id));

      row.appendChild(sw);
      row.appendChild(nameEl);
      row.appendChild(metaEl);
      row.appendChild(delBtn);
      dom.fileList.appendChild(row);
    }
  }

  function syncControlsFromState() {
    var isWipe = state.mode === 'wipe';
    if (dom.btnModeWipe) {
      dom.btnModeWipe.classList.toggle('is-active', isWipe);
      dom.btnModeWipe.setAttribute('aria-selected', isWipe ? 'true' : 'false');
    }
    if (dom.btnModeEdit) {
      dom.btnModeEdit.classList.toggle('is-active', !isWipe);
      dom.btnModeEdit.setAttribute('aria-selected', !isWipe ? 'true' : 'false');
    }
    if (dom.wipePane) dom.wipePane.classList.toggle('hide', !isWipe);
    if (dom.editPane) dom.editPane.classList.toggle('hide', isWipe);

    if (dom.inpTitle) dom.inpTitle.value = state.custom.title;
    if (dom.inpAuthor) dom.inpAuthor.value = state.custom.author;
    if (dom.inpSubject) dom.inpSubject.value = state.custom.subject;
    if (dom.inpKeywords) dom.inpKeywords.value = state.custom.keywords;
    if (dom.inpCreator) dom.inpCreator.value = state.custom.creator;
    if (dom.inpProducer) dom.inpProducer.value = state.custom.producer;

    if (dom.chkStripXmp) dom.chkStripXmp.checked = Boolean(state.stripXmp);
    if (dom.chkStripDates) dom.chkStripDates.checked = Boolean(state.stripDates);
    if (dom.chkStripAttachments) dom.chkStripAttachments.checked = Boolean(state.stripAttachments);
    if (dom.chkStripAnnotations) dom.chkStripAnnotations.checked = Boolean(state.stripAnnotations);

    if (dom.zoomSwitch) {
      var btns = dom.zoomSwitch.querySelectorAll('[data-zoom]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].classList.toggle('is-active', btns[i].dataset.zoom === state.gridZoom);
      }
    }
    if (dom.pageGrid) {
      dom.pageGrid.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg');
      dom.pageGrid.classList.add('is-zoom-' + state.gridZoom);
    }
  }

  function updateDynamicCounters() {
    var fCount = state.files.length;
    var pCount = state.pages.length;
    var totalHidden = 0;
    for (var i = 0; i < state.files.length; i++) {
      totalHidden += (state.files[i].meta ? state.files[i].meta.foundCount : 0);
    }
    var totalBytes = getTotalLoadedBytes();
    var ready = fCount > 0 && !state.isBusy;

    if (dom.metaStats) {
      dom.metaStats.textContent =
        fCount + ' ' + tr('pdf_ms_files_word', 'files') + ' · ' +
        pCount + ' ' + tr('pdf_ms_pages_word', 'pages') + ' · ' +
        totalHidden + ' ' + tr('pmd_tags_unit', 'hidden items');
    }
    if (dom.fileCountMeta) {
      dom.fileCountMeta.textContent = formatBytes(totalBytes) + ' / 100 MB';
    }
    if (dom.btnClearAll) dom.btnClearAll.disabled = fCount === 0 || state.isBusy;
    if (dom.btnDownload) dom.btnDownload.disabled = !ready;
    if (dom.mobDownload) dom.mobDownload.disabled = !ready;
    if (dom.topMobDownload) dom.topMobDownload.disabled = !ready;

    if (dom.outSuffix) {
      dom.outSuffix.textContent = fCount > 1 ? '.zip' : '.pdf';
    }
    if (dom.ctaLabel) {
      dom.ctaLabel.textContent = fCount > 1
        ? tr('pmd_export_zip_cta', 'Sanitize & Download ZIP')
        : tr('pmd_export_cta', 'Sanitize & Download PDF');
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

  /* ----- Client-Side PDF Sanitization Engine (pdf-lib) ----- */
  function stripPageAndCatalogPieceInfo(pdfDoc) {
    try {
      if (pdfDoc.catalog) {
        pdfDoc.catalog.delete(PDFName.of('PieceInfo'));
      }
      var pages = pdfDoc.getPages();
      for (var i = 0; i < pages.length; i++) {
        pages[i].node.delete(PDFName.of('PieceInfo'));
      }
    } catch (_e) {}
  }

  function stripEmbeddedAttachments(pdfDoc) {
    try {
      if (pdfDoc.catalog) {
        var namesDict = pdfDoc.context.lookupMaybe(pdfDoc.catalog.get(PDFName.of('Names')), PDFDict);
        if (namesDict) {
          namesDict.delete(PDFName.of('EmbeddedFiles'));
          if (namesDict.entries().length === 0) {
            pdfDoc.catalog.delete(PDFName.of('Names'));
          }
        }
        pdfDoc.catalog.delete(PDFName.of('AF'));
        pdfDoc.catalog.delete(PDFName.of('Collection'));
      }
      var pages = pdfDoc.getPages();
      for (var i = 0; i < pages.length; i++) {
        var node = pages[i].node;
        var annots = pdfDoc.context.lookupMaybe(node.get(PDFName.of('Annots')), PDFArray);
        if (!annots) continue;
        var kept = [];
        var removedAny = false;
        for (var j = 0; j < annots.size(); j++) {
          var ref = annots.get(j);
          var dict = pdfDoc.context.lookupMaybe(ref, PDFDict);
          var subtype = dict ? dict.get(PDFName.of('Subtype')) : null;
          if (subtype && decodePdfNameKey(subtype) === 'FileAttachment') {
            removedAny = true;
          } else {
            kept.push(ref);
          }
        }
        if (removedAny) {
          if (kept.length === 0) {
            node.delete(PDFName.of('Annots'));
          } else {
            var newArr = PDFArray.withContext(pdfDoc.context);
            for (var k = 0; k < kept.length; k++) newArr.push(kept[k]);
            node.set(PDFName.of('Annots'), newArr);
          }
        }
      }
    } catch (_e) {}
  }

  function stripCommentsAndFlattenForms(pdfDoc) {
    try {
      var form = pdfDoc.getForm();
      if (form) form.flatten();
    } catch (_e1) {}
    try {
      var pages = pdfDoc.getPages();
      for (var i = 0; i < pages.length; i++) {
        pages[i].node.delete(PDFName.of('Annots'));
      }
    } catch (_e2) {}
  }

  async function sanitizeSingleFile(fileRec) {
    var pdfDoc = await PDFDocument.load(fileRec.bytes, {
      ignoreEncryption: false,
      updateMetadata: false
    });

    if (state.mode === 'wipe') {
      // Wipe all entries inside Info dictionary and detach trailerInfo.Info
      try {
        var infoRef = pdfDoc.context.trailerInfo ? pdfDoc.context.trailerInfo.Info : null;
        var infoDict = infoRef ? pdfDoc.context.lookupMaybe(infoRef, PDFDict) : null;
        if (infoDict) {
          var entries = infoDict.entries().slice();
          for (var i = 0; i < entries.length; i++) {
            infoDict.delete(entries[i][0]);
          }
        }
        if (pdfDoc.context.trailerInfo) {
          delete pdfDoc.context.trailerInfo.Info;
        }
      } catch (_eWipe) {}

      if (pdfDoc.catalog) {
        pdfDoc.catalog.delete(PDFName.of('Metadata'));
      }
      stripPageAndCatalogPieceInfo(pdfDoc);
    } else {
      // Edit Custom mode: remove legacy hidden custom keys & set only non-empty custom values
      var info = pdfDoc.getInfoDict();
      var allEntries = info.entries().slice();
      for (var j = 0; j < allEntries.length; j++) {
        var keyName = decodePdfNameKey(allEntries[j][0]);
        if (state.stripDates || (keyName !== 'CreationDate' && keyName !== 'ModDate')) {
          info.delete(allEntries[j][0]);
        }
      }

      if (state.custom.title.trim()) pdfDoc.setTitle(state.custom.title.trim());
      if (state.custom.author.trim()) pdfDoc.setAuthor(state.custom.author.trim());
      if (state.custom.subject.trim()) pdfDoc.setSubject(state.custom.subject.trim());
      if (state.custom.keywords.trim()) {
        var kwList = state.custom.keywords.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        pdfDoc.setKeywords(kwList);
      }
      if (state.custom.creator.trim()) pdfDoc.setCreator(state.custom.creator.trim());
      if (state.custom.producer.trim()) pdfDoc.setProducer(state.custom.producer.trim());

      if (state.stripDates) {
        info.delete(PDFName.of('CreationDate'));
        info.delete(PDFName.of('ModDate'));
      }
      if (state.stripXmp && pdfDoc.catalog) {
        pdfDoc.catalog.delete(PDFName.of('Metadata'));
        stripPageAndCatalogPieceInfo(pdfDoc);
      }

      // If user left every field empty and stripped dates, detach Info dictionary cleanly too
      if (info.entries().length === 0 && pdfDoc.context.trailerInfo) {
        delete pdfDoc.context.trailerInfo.Info;
      }
    }

    if (state.stripAttachments) {
      stripEmbeddedAttachments(pdfDoc);
    }
    if (state.stripAnnotations) {
      stripCommentsAndFlattenForms(pdfDoc);
    }

    var outBytes = await pdfDoc.save({
      useObjectStreams: true,
      updateFieldAppearances: false
    });
    return outBytes;
  }

  function setProgress(active, done, total, label) {
    if (!dom.progressBox) return;
    dom.progressBox.classList.toggle('hide', !active);
    if (!active) return;
    var pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    if (dom.progressText) dom.progressText.textContent = label || (pct + '%');
    if (dom.progressFill) dom.progressFill.style.width = pct + '%';
  }

  async function handleExport() {
    if (state.isBusy || !state.files.length) return;
    state.isBusy = true;
    state.cancelRequested = false;
    updateHistoryButtons();
    updateDynamicCounters();

    var total = state.files.length;
    var results = [];

    try {
      for (var i = 0; i < total; i++) {
        if (state.cancelRequested) throw new Error('USER_CANCELLED');
        var fileRec = state.files[i];
        setProgress(true, i, total, tr('pmd_cleaning_prefix', 'Cleaning file') + ' ' + (i + 1) + ' / ' + total);
        var cleanBytes = await sanitizeSingleFile(fileRec);
        results.push({ fileRec: fileRec, bytes: cleanBytes });
      }

      var outBase = sanitizeFilename(dom.inpOutName ? dom.inpOutName.value : '', state.files.length > 1 ? 'sanitized-pdfs' : 'document-sanitized');
      if (results.length === 1) {
        var blob = new Blob([results[0].bytes], { type: 'application/pdf' });
        downloadBlob(blob, outBase + '.pdf');
        showToast(tr('pmd_export_ok', 'Clean PDF downloaded!'), 'ok');
      } else {
        setProgress(true, total, total, tr('pmd_packing_zip', 'Preparing clean ZIP archive...'));
        var zip = new JSZip();
        var usedNames = new Set();
        for (var r = 0; r < results.length; r++) {
          var item = results[r];
          var base = sanitizeFilename(item.fileRec.name, 'document') + '-sanitized';
          var candidate = base + '.pdf';
          var n = 2;
          while (usedNames.has(candidate.toLowerCase())) {
            candidate = base + '-' + n + '.pdf';
            n++;
          }
          usedNames.add(candidate.toLowerCase());
          zip.file(candidate, item.bytes);
        }
        var zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
        downloadBlob(zipBlob, outBase + '.zip');
        showToast(tr('pmd_export_zip_ok', 'Sanitized ZIP archive downloaded!'), 'ok');
      }
    } catch (err) {
      if (err && err.message === 'USER_CANCELLED') {
        showToast(tr('pdf_ic_cancelled', 'Cancelled.'), 'info');
      } else {
        console.error('PDF metadata clean error:', err);
        showToast(tr('pdf_ms_export_err', 'Failed to build PDF file.'), 'err');
      }
    } finally {
      setProgress(false, 0, 1, '');
      state.isBusy = false;
      state.cancelRequested = false;
      updateHistoryButtons();
      updateDynamicCounters();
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
    if (getPageIndexByUid(uid) < 0 || !dom.modal) return;
    state.modalUid = uid;
    state.modalZoomMode = 'fit';
    state.modalZoom = 1;
    dom.modal.classList.add('is-open');
    updateModalZoomControls();
    renderModalPage();
  }

  function closePreviewModal() {
    modalRenderSeq++;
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
    if (dom.modal) dom.modal.classList.remove('is-open');
    zeroCanvas(dom.modalCanvas);
  }

  function stepModal(delta) {
    if (state.modalUid === null || !state.pages.length) return;
    var idx = getPageIndexByUid(state.modalUid);
    if (idx < 0) return;
    var nextIdx = Math.max(0, Math.min(state.pages.length - 1, idx + delta));
    if (nextIdx === idx) return;
    state.modalUid = state.pages[nextIdx].uid;
    state.focusedUid = state.modalUid;
    updateCardStates();
    renderModalPage();
  }

  async function renderModalPage() {
    if (state.modalUid === null) return;
    var idx = getPageIndexByUid(state.modalUid);
    if (idx < 0) {
      closePreviewModal();
      return;
    }
    var seq = ++modalRenderSeq;
    var page = state.pages[idx];
    var fileRec = getFileById(page.fileId);
    if (!fileRec || !fileRec.pdfjsDoc) return;

    if (dom.modalTitle) {
      dom.modalTitle.textContent = '#' + (idx + 1) + ' · ' + fileRec.name + ' (p.' + (page.srcPageIndex + 1) + ')';
    }
    if (dom.modalCounter) {
      dom.modalCounter.textContent = (idx + 1) + ' / ' + state.pages.length;
    }
    if (dom.btnModalPrev) dom.btnModalPrev.disabled = idx === 0;
    if (dom.btnModalNext) dom.btnModalNext.disabled = idx === state.pages.length - 1;

    if (modalRenderTask && typeof modalRenderTask.cancel === 'function') {
      try { modalRenderTask.cancel(); } catch (_e) {}
      modalRenderTask = null;
    }

    try {
      var pdfPage = await fileRec.pdfjsDoc.getPage(page.srcPageIndex + 1);
      if (seq !== modalRenderSeq || state.modalUid !== page.uid) return;
      var baseVp = pdfPage.getViewport({ scale: 1 });
      var modalAr = Math.max(0.2, baseVp.width / Math.max(1, baseVp.height));
      state.modalAspectRatio = modalAr;
      if (dom.modalStage) {
        dom.modalStage.style.setProperty('--page-ar', modalAr.toFixed(4));
      }
      layoutModalStage();
      updateModalZoomControls();

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var scale = 1.9 * dpr;
      var vp = pdfPage.getViewport({ scale: scale });
      if (vp.width * vp.height > 16000000) {
        scale *= Math.sqrt(16000000 / Math.max(1, vp.width * vp.height));
        vp = pdfPage.getViewport({ scale: scale });
      }

      dom.modalCanvas.width = Math.max(1, Math.min(MAX_CANVAS_DIM, Math.floor(vp.width)));
      dom.modalCanvas.height = Math.max(1, Math.min(MAX_CANVAS_DIM, Math.floor(vp.height)));
      dom.modalCanvas.dir = 'ltr';
      var ctx = dom.modalCanvas.getContext('2d', { alpha: false });
      ctx.direction = 'ltr';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, dom.modalCanvas.width, dom.modalCanvas.height);

      modalRenderTask = pdfPage.render({ canvasContext: ctx, viewport: vp });
      await modalRenderTask.promise;
      modalRenderTask = null;
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.warn('Preview modal error:', err);
      }
    }
  }

  /* ----- Event Listeners ----- */
  function setMobileSheetOpen(open) {
    state.mobileSheetOpen = Boolean(open) && isMobileViewport();
    if (dom.dock) {
      dom.dock.classList.toggle('is-sheet-open', state.mobileSheetOpen);
    }
    if (dom.btnDockToggle) {
      dom.btnDockToggle.setAttribute('aria-expanded', state.mobileSheetOpen ? 'true' : 'false');
    }
  }

  function wireEvents() {
    var openPicker = function () {
      if (!state.isBusy && dom.fileInput) dom.fileInput.click();
    };
    if (dom.btnAddFiles) dom.btnAddFiles.addEventListener('click', openPicker);
    if (dom.mobAdd) dom.mobAdd.addEventListener('click', openPicker);
    if (dom.inlineAdd) dom.inlineAdd.addEventListener('click', openPicker);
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
      dom.fileInput.addEventListener('change', function () {
        if (dom.fileInput.files && dom.fileInput.files.length) {
          handleFilesAdded(dom.fileInput.files);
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
          handleFilesAdded(e.dataTransfer.files);
        }
      });
    }

    if (dom.btnUndo) dom.btnUndo.addEventListener('click', undo);
    if (dom.inlineUndo) dom.inlineUndo.addEventListener('click', undo);
    if (dom.mobUndo) dom.mobUndo.addEventListener('click', undo);
    if (dom.btnRedo) dom.btnRedo.addEventListener('click', redo);
    if (dom.btnClearAll) dom.btnClearAll.addEventListener('click', function () { clearAllWorkspace(false); });

    if (dom.zoomSwitch) {
      dom.zoomSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-zoom]');
        if (!btn) return;
        var level = btn.dataset.zoom;
        if (level !== 'sm' && level !== 'md' && level !== 'lg') level = 'md';
        state.gridZoom = level;
        safeStorageSet(ZOOM_STORAGE_KEY, level);
        syncControlsFromState();
        cardMap.forEach(function (rec) { rec.renderedKey = ''; });
        syncGridDom();
      });
    }

    if (dom.btnModeWipe) {
      dom.btnModeWipe.addEventListener('click', function () {
        if (state.mode === 'wipe') return;
        pushUndo();
        state.mode = 'wipe';
        syncControlsFromState();
        renderInspector();
      });
    }
    if (dom.btnModeEdit) {
      dom.btnModeEdit.addEventListener('click', function () {
        if (state.mode === 'edit') return;
        pushUndo();
        state.mode = 'edit';
        syncControlsFromState();
        renderInspector();
      });
    }

    var textInputs = [dom.inpTitle, dom.inpAuthor, dom.inpSubject, dom.inpKeywords, dom.inpCreator, dom.inpProducer];
    for (var ti = 0; ti < textInputs.length; ti++) {
      (function (el) {
        if (!el) return;
        var fieldKey = el.dataset.pmdField;
        el.addEventListener('focus', function () {
          el._beforeEditVal = state.custom[fieldKey] || '';
        });
        el.addEventListener('input', function () {
          state.custom[fieldKey] = el.value;
          renderInspector();
        });
        el.addEventListener('change', function () {
          if (el._beforeEditVal !== undefined && el._beforeEditVal !== el.value) {
            var oldCustom = Object.assign({}, state.custom);
            oldCustom[fieldKey] = el._beforeEditVal;
            var snap = captureSnapshot();
            snap.custom = oldCustom;
            state.undoStack.push(snap);
            if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
            state.redoStack = [];
            updateHistoryButtons();
          }
          el._beforeEditVal = el.value;
        });
      }(textInputs[ti]));
    }

    for (var ci = 0; ci < dom.fieldClears.length; ci++) {
      dom.fieldClears[ci].addEventListener('click', function () {
        var key = this.dataset.pmdClear;
        if (!key || !state.custom[key]) return;
        pushUndo();
        state.custom[key] = '';
        syncControlsFromState();
        renderInspector();
      });
    }

    var bindSwitch = function (chk, propName) {
      if (!chk) return;
      chk.addEventListener('change', function () {
        pushUndo();
        state[propName] = Boolean(chk.checked);
        renderInspector();
      });
    };
    bindSwitch(dom.chkStripXmp, 'stripXmp');
    bindSwitch(dom.chkStripDates, 'stripDates');
    bindSwitch(dom.chkStripAttachments, 'stripAttachments');
    bindSwitch(dom.chkStripAnnotations, 'stripAnnotations');

    if (dom.inpOutName) {
      dom.inpOutName.addEventListener('input', function () {
        state.outNameEdited = true;
      });
    }
    if (dom.btnCancel) {
      dom.btnCancel.addEventListener('click', function () {
        state.cancelRequested = true;
      });
    }
    if (dom.btnDownload) dom.btnDownload.addEventListener('click', handleExport);
    if (dom.mobDownload) dom.mobDownload.addEventListener('click', handleExport);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', handleExport);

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

    // Preview Modal Controls
    if (dom.btnModalClose) dom.btnModalClose.addEventListener('click', closePreviewModal);
    if (dom.modal) {
      dom.modal.addEventListener('click', function (e) {
        if (e.target === dom.modal) closePreviewModal();
      });
    }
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
    if (dom.btnModalPrev) dom.btnModalPrev.addEventListener('click', function () { stepModal(-1); });
    if (dom.btnModalNext) dom.btnModalNext.addEventListener('click', function () { stepModal(1); });

    window.addEventListener('resize', function () {
      if (dom.modal && dom.modal.classList.contains('is-open')) layoutModalStage();
      if (!isMobileViewport() && state.mobileSheetOpen) setMobileSheetOpen(false);
    });

    // Layout-independent keyboard shortcuts (e.code)
    document.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
      var isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable);
      var mod = e.ctrlKey || e.metaKey;

      if (e.code === 'Escape') {
        if (dom.modal && dom.modal.classList.contains('is-open')) {
          e.preventDefault();
          closePreviewModal();
        } else if (state.mobileSheetOpen) {
          e.preventDefault();
          setMobileSheetOpen(false);
        }
        return;
      }
      if (mod && e.code === 'KeyZ' && !e.shiftKey && !isTyping) {
        e.preventDefault();
        undo();
        return;
      }
      if (((mod && e.code === 'KeyY') || (mod && e.shiftKey && e.code === 'KeyZ')) && !isTyping) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.code === 'KeyS') {
        e.preventDefault();
        handleExport();
        return;
      }
      if (isTyping || !state.pages.length) return;

      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        var rtl = isAr();
        var dir = e.code === 'ArrowRight' ? (rtl ? -1 : 1) : (rtl ? 1 : -1);
        if (dom.modal && dom.modal.classList.contains('is-open')) {
          stepModal(dir);
        } else {
          var curIdx = getPageIndexByUid(state.focusedUid);
          var nextIdx = curIdx < 0 ? 0 : Math.max(0, Math.min(state.pages.length - 1, curIdx + dir));
          state.focusedUid = state.pages[nextIdx].uid;
          updateCardStates();
        }
        return;
      }
      if ((e.code === 'Space' || e.code === 'Enter') && state.focusedUid !== null && (!dom.modal || !dom.modal.classList.contains('is-open'))) {
        e.preventDefault();
        openPreviewModal(state.focusedUid);
      }
    });

    // React dynamically to header language switch (EN <-> AR)
    if (typeof MutationObserver === 'function') {
      var obs = new MutationObserver(function () {
        syncFileListDom();
        syncGridDom();
        renderInspector();
        updateDynamicCounters();
        if (state.modalUid !== null) renderModalPage();
      });
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['lang', 'dir'] });
    }

    // Strict unload cleanup
    window.addEventListener('beforeunload', function () {
      state.cancelRequested = true;
      closePreviewModal();
      cleanupAllCanvases();
      cleanupAllBlobUrls();
      if (thumbObserver) {
        try { thumbObserver.disconnect(); } catch (_e) {}
      }
      for (var i = 0; i < state.files.length; i++) {
        if (state.files[i].pdfjsDoc && typeof state.files[i].pdfjsDoc.destroy === 'function') {
          try { state.files[i].pdfjsDoc.destroy(); } catch (_e2) {}
        }
        state.files[i].bytes = null;
      }
      state.files = [];
      state.pages = [];
    });
  }

  /* ----- Boot ----- */
  syncControlsFromState();
  wireEvents();
  syncFileListDom();
  syncGridDom();
  updateDynamicCounters();
}());
