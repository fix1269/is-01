import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

(function () {
  'use strict';

  var MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB workspace limit
  var MAX_CANVAS_DIM = 12000;
  var MAX_CANVAS_PIXELS = 48000000;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_pxa_zoom';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  var SAFE_OPS = pdfjsLib.OPS || {};

  /* ----- Helpers: i18n, PDF.js Local Paths, Security & Cleanup ----- */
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
    var base = String(raw || fallback || 'extracted-assets')
      .replace(/\.(pdf|zip|csv|txt|png|jpg|jpeg)$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'extracted-assets';
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function hasPdfSignature(uint8) {
    if (!uint8 || uint8.length < 5) return false;
    var limit = Math.min(uint8.length - 4, 2048);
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
    download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3'],
    copy: ['M8 8h12v12H8z', 'M4 16V4h12']
  };

  function validateSafeHttpUrl(raw) {
    if (typeof raw !== 'string') return null;
    var trimmed = raw.replace(/[\x00-\x1F\x7F]+/g, '').trim();
    if (!trimmed) return null;
    if (/^(javascript|vbscript|data|file|about|blob):/i.test(trimmed)) {
      return null;
    }
    var candidate = trimmed;
    if (/^www\./i.test(candidate)) {
      candidate = 'https://' + candidate;
    }
    if (!/^https?:\/\//i.test(candidate)) {
      return null;
    }
    try {
      var parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      if (!parsed.hostname || parsed.hostname.indexOf('.') === -1 && parsed.hostname !== 'localhost') {
        return null;
      }
      return {
        href: parsed.href,
        host: parsed.hostname
      };
    } catch (_e) {
      return null;
    }
  }

  function extractCleanEmail(raw) {
    if (typeof raw !== 'string') return null;
    var str = raw.replace(/[\x00-\x1F\x7F]+/g, '').trim();
    if (/^mailto:/i.test(str)) {
      str = str.slice(7).split('?')[0].trim();
    }
    if (/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,24}$/.test(str)) {
      return str;
    }
    return null;
  }

  function trimTrailingUrlPunctuation(raw) {
    var str = String(raw || '').trim();
    while (str.length > 0 && /[.,;:!?'"]$/.test(str)) {
      str = str.slice(0, -1);
    }
    while (str.length > 0 && str.charAt(str.length - 1) === ')') {
      var opens = (str.match(/\(/g) || []).length;
      var closes = (str.match(/\)/g) || []).length;
      if (closes > opens) {
        str = str.slice(0, -1);
      } else {
        break;
      }
    }
    return str;
  }

  function zeroCanvas(canvas) {
    if (!canvas) return;
    try {
      var ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width || 0, canvas.height || 0);
      canvas.width = 0;
      canvas.height = 0;
    } catch (_e) {}
  }

  function yieldFrame() {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, 0);
    });
  }

  function csvCell(val) {
    var s = String(val === undefined || val === null ? '' : val).replace(/\r?\n/g, ' ');
    if (/^[=+\-@\t\r]/.test(s)) {
      s = "'" + s;
    }
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function triggerBlobDownload(blob, filename) {
    var a = api();
    if (a && typeof a.triggerDownload === 'function') {
      a.triggerDownload(blob, filename);
      return;
    }
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(function () {
      try { URL.revokeObjectURL(url); } catch (_e) {}
    }, 3500);
  }

  /* ----- DOM References ----- */
  var dom = {
    fileInput: document.getElementById('pxaFileInput'),
    btnAddFiles: document.getElementById('btnPxaAddFiles'),
    inlineAdd: document.getElementById('btnPxaInlineAdd'),
    btnClearAll: document.getElementById('btnPxaClearAll'),
    metaStats: document.getElementById('pxaMetaStats'),

    modeSwitch: document.getElementById('pxaModeSwitch'),
    btnTabImages: document.getElementById('btnPxaTabImages'),
    btnTabLinks: document.getElementById('btnPxaTabLinks'),
    imgCountBadge: document.getElementById('pxaImgCountBadge'),
    linkCountBadge: document.getElementById('pxaLinkCountBadge'),

    imagesSubbar: document.getElementById('pxaImagesSubbar'),
    btnSelAllImgs: document.getElementById('btnPxaSelAllImgs'),
    btnDeselAllImgs: document.getElementById('btnPxaDeselAllImgs'),
    imgFilterSummary: document.getElementById('pxaImgFilterSummary'),
    zoomSwitch: document.getElementById('pxaZoomSwitch'),

    linksSubbar: document.getElementById('pxaLinksSubbar'),
    inpLinkSearch: document.getElementById('inpPxaLinkSearch'),
    linkFilterSwitch: document.getElementById('pxaLinkFilterSwitch'),
    btnCopyAllLinks: document.getElementById('btnPxaCopyAllLinks'),
    btnExportTxt: document.getElementById('btnPxaExportTxt'),
    btnExportCsv: document.getElementById('btnPxaExportCsv'),

    stageDrop: document.getElementById('pxaStageDrop'),
    stageProgress: document.getElementById('pxaStageProgress'),
    stageProgFile: document.getElementById('pxaStageProgFile'),
    stageProgFill: document.getElementById('pxaStageProgFill'),
    stageProgSub: document.getElementById('pxaStageProgSub'),
    btnStageCancel: document.getElementById('btnPxaStageCancel'),
    dropzone: document.getElementById('pxaDropzone'),
    dropCard: document.getElementById('pxaDropCard'),
    imagesPane: document.getElementById('pxaImagesPane'),
    imagesEmpty: document.getElementById('pxaImagesEmpty'),
    imagesEmptyDesc: document.getElementById('pxaImagesEmptyDesc'),
    imageGrid: document.getElementById('pxaImageGrid'),

    linksPane: document.getElementById('pxaLinksPane'),
    linksEmpty: document.getElementById('pxaLinksEmpty'),
    linksList: document.getElementById('pxaLinksList'),
    statTotal: document.getElementById('pxaStatTotal'),
    statAnnot: document.getElementById('pxaStatAnnot'),
    statText: document.getElementById('pxaStatText'),
    statEmail: document.getElementById('pxaStatEmail'),

    dock: document.getElementById('pxaDock'),
    dockBody: document.getElementById('pxaDockBody'),
    btnDockToggle: document.getElementById('btnPxaDockToggle'),
    btnSheetClose: document.getElementById('btnPxaSheetClose'),
    topMobDownload: document.getElementById('btnPxaTopMobDownload'),

    fileCountMeta: document.getElementById('pxaFileCountMeta'),
    fileList: document.getElementById('pxaFileList'),

    chkSmartFilter: document.getElementById('chkPxaSmartFilter'),
    dimInputsBox: document.getElementById('pxaDimInputsBox'),
    inpMinW: document.getElementById('inpPxaMinW'),
    inpMinH: document.getElementById('inpPxaMinH'),
    minPresets: document.getElementById('pxaMinPresets'),
    chkDedupImgs: document.getElementById('chkPxaDedupImgs'),

    chkInclAnnot: document.getElementById('chkPxaInclAnnot'),
    chkInclTextUrls: document.getElementById('chkPxaInclTextUrls'),
    chkInclEmails: document.getElementById('chkPxaInclEmails'),
    chkDedupLinks: document.getElementById('chkPxaDedupLinks'),

    inpOutName: document.getElementById('inpPxaOutName'),
    outSuffix: document.getElementById('pxaOutSuffix'),
    progressBox: document.getElementById('pxaProgressBox'),
    progressText: document.getElementById('pxaProgressText'),
    progressFill: document.getElementById('pxaProgressFill'),
    btnCancel: document.getElementById('btnPxaCancel'),
    btnDownload: document.getElementById('btnPxaDownload'),
    ctaLabel: document.getElementById('pxaCtaLabel'),

    mobAdd: document.getElementById('btnPxaMobAdd'),
    mobDownload: document.getElementById('btnPxaMobDownload'),

    modal: document.getElementById('pxaPreviewModal'),
    modalTitle: document.getElementById('pxaModalTitle'),
    modalBody: document.getElementById('pxaModalBody'),
    modalStage: document.getElementById('pxaModalStage'),
    modalCanvas: document.getElementById('pxaModalCanvas'),
    modalCounter: document.getElementById('pxaModalCounter'),
    btnModalClose: document.getElementById('btnPxaModalClose'),
    btnModalZoomOut: document.getElementById('btnPxaModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPxaModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPxaModalZoomIn'),
    btnModalPrev: document.getElementById('btnPxaModalPrev'),
    btnModalNext: document.getElementById('btnPxaModalNext'),
    btnModalDownload: document.getElementById('btnPxaModalDownload')
  };

  /* ----- Application State ----- */
  var state = {
    files: [],
    images: [],
    links: [],
    activeView: 'images', // 'images' | 'links'
    thumbZoom: 'md',
    smartFilter: true,
    minWidth: 32,
    minHeight: 32,
    dedupImages: true,
    inclAnnot: true,
    inclTextUrls: true,
    inclEmails: true,
    dedupLinks: true,
    linkTypeFilter: 'all', // 'all' | 'annotation' | 'text-url' | 'email'
    linkSearch: '',
    outNameEdited: false,
    isBusy: false,
    cancelRequested: false,
    modalAssetId: null,
    modalZoomMode: 'fit',
    modalZoom: 1, // 0.75 .. 5.00
    modalAspectRatio: 1
  };

  var fileMap = new Map();
  var nextFileSeq = 1;
  var nextAssetSeq = 1;
  var modalRenderSeq = 0;

  /* ----- Filtering Helpers ----- */
  function getVisibleImages() {
    var out = [];
    var seenHashes = state.dedupImages ? Object.create(null) : null;
    for (var i = 0; i < state.images.length; i++) {
      var img = state.images[i];
      if (state.smartFilter && (img.width < state.minWidth || img.height < state.minHeight)) {
        continue;
      }
      if (seenHashes) {
        if (seenHashes[img.fingerprint]) continue;
        seenHashes[img.fingerprint] = true;
      }
      out.push(img);
    }
    return out;
  }

  function getVisibleLinks() {
    var out = [];
    var seenKeys = state.dedupLinks ? Object.create(null) : null;
    var query = (state.linkSearch || '').trim().toLowerCase();
    for (var i = 0; i < state.links.length; i++) {
      var item = state.links[i];
      if (item.kind === 'annotation' && !state.inclAnnot) continue;
      if (item.kind === 'text-url' && !state.inclTextUrls) continue;
      if (item.kind === 'email' && !state.inclEmails) continue;

      if (seenKeys) {
        var dedupKey = item.kind + '|' + item.normalizedKey;
        if (seenKeys[dedupKey]) continue;
        seenKeys[dedupKey] = true;
      }

      if (state.linkTypeFilter !== 'all' && item.kind !== state.linkTypeFilter) {
        continue;
      }

      if (query) {
        var fRec = fileMap.get(item.fileId);
        var fName = fRec ? fRec.name.toLowerCase() : '';
        var haystack = (item.value + ' ' + (item.domain || '') + ' p.' + item.pageNum + ' ' + item.pageNum + ' ' + fName).toLowerCase();
        if (haystack.indexOf(query) === -1) continue;
      }
      out.push(item);
    }
    return out;
  }

  function getFilteredCountsForSummary() {
    var visible = [];
    var seenKeys = state.dedupLinks ? Object.create(null) : null;
    var total = 0;
    var annot = 0;
    var text = 0;
    var email = 0;
    for (var i = 0; i < state.links.length; i++) {
      var item = state.links[i];
      if (item.kind === 'annotation' && !state.inclAnnot) continue;
      if (item.kind === 'text-url' && !state.inclTextUrls) continue;
      if (item.kind === 'email' && !state.inclEmails) continue;
      if (seenKeys) {
        var k = item.kind + '|' + item.normalizedKey;
        if (seenKeys[k]) continue;
        seenKeys[k] = true;
      }
      visible.push(item);
      total++;
      if (item.kind === 'annotation') annot++;
      else if (item.kind === 'text-url') text++;
      else if (item.kind === 'email') email++;
    }
    return { total: total, annot: annot, text: text, email: email };
  }

  /* ----- Image Extraction Engine (Native Resolution XObjects & Masks) ----- */
  function resolvePdfObject(page, objId) {
    return new Promise(function (resolve) {
      var store = String(objId).indexOf('g_') === 0 ? page.commonObjs : page.objs;
      var done = false;
      var timer = window.setTimeout(function () {
        if (!done) {
          done = true;
          resolve(null);
        }
      }, 4500);

      try {
        if (typeof store.has === 'function' && store.has(objId)) {
          done = true;
          window.clearTimeout(timer);
          resolve(store.get(objId));
          return;
        }
        store.get(objId, function (val) {
          if (!done) {
            done = true;
            window.clearTimeout(timer);
            resolve(val || null);
          }
        }, function () {
          if (!done) {
            done = true;
            window.clearTimeout(timer);
            resolve(null);
          }
        });
      } catch (_e) {
        if (!done) {
          done = true;
          window.clearTimeout(timer);
          resolve(null);
        }
      }
    });
  }

  function decodeImageToCanvasBlob(imgObj, isMask) {
    return new Promise(function (resolve) {
      if (!imgObj || !imgObj.width || !imgObj.height) {
        resolve(null);
        return;
      }
      var w = Math.floor(imgObj.width);
      var h = Math.floor(imgObj.height);
      if (w <= 0 || h <= 0 || w > MAX_CANVAS_DIM || h > MAX_CANVAS_DIM || (w * h) > MAX_CANVAS_PIXELS) {
        resolve(null);
        return;
      }

      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.dir = 'ltr';
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        zeroCanvas(canvas);
        resolve(null);
        return;
      }
      ctx.direction = 'ltr';

      var hasAlpha = false;
      var fmtTag = isMask ? 'MASK' : 'PNG';

      try {
        if (imgObj.bitmap) {
          ctx.drawImage(imgObj.bitmap, 0, 0, w, h);
        } else if (imgObj.data) {
          var src = imgObj.data;
          var kind = imgObj.kind;
          var imgData = ctx.createImageData(w, h);
          var dest = imgData.data;

          if (kind === pdfjsLib.ImageKind.GRAYSCALE_1BPP || isMask) {
            var bitIdx = 0;
            var totalPx = w * h;
            var strideBytes = Math.ceil(w / 8);
            var y, x, byteVal, bitMask, pxVal, outIdx;
            for (y = 0; y < h; y++) {
              var rowByteOffset = y * strideBytes;
              for (x = 0; x < w; x++) {
                byteVal = src[rowByteOffset + (x >> 3)] || 0;
                bitMask = 128 >> (x & 7);
                pxVal = (byteVal & bitMask) ? 255 : 0;
                outIdx = (y * w + x) * 4;
                if (isMask) {
                  dest[outIdx] = 0;
                  dest[outIdx + 1] = 0;
                  dest[outIdx + 2] = 0;
                  dest[outIdx + 3] = pxVal === 0 ? 255 : 0;
                  hasAlpha = true;
                } else {
                  dest[outIdx] = pxVal;
                  dest[outIdx + 1] = pxVal;
                  dest[outIdx + 2] = pxVal;
                  dest[outIdx + 3] = 255;
                }
                bitIdx++;
                if (bitIdx >= totalPx) break;
              }
            }
            ctx.putImageData(imgData, 0, 0);
          } else if (kind === pdfjsLib.ImageKind.RGB_24BPP) {
            var pxCount = w * h;
            for (var p = 0; p < pxCount; p++) {
              var s3 = p * 3;
              var d4 = p * 4;
              dest[d4] = src[s3] || 0;
              dest[d4 + 1] = src[s3 + 1] || 0;
              dest[d4 + 2] = src[s3 + 2] || 0;
              dest[d4 + 3] = 255;
            }
            ctx.putImageData(imgData, 0, 0);
          } else {
            // RGBA_32BPP or typed RGBA buffer
            var copyLen = Math.min(dest.length, src.length);
            for (var c = 0; c < copyLen; c++) {
              dest[c] = src[c];
            }
            ctx.putImageData(imgData, 0, 0);
          }
        } else {
          zeroCanvas(canvas);
          resolve(null);
          return;
        }

        // Sample pixels to build a fast deterministic fingerprint + detect alpha
        var sampleData = ctx.getImageData(0, 0, w, h).data;
        var hash = 2166136261 >>> 0;
        var step = Math.max(4, Math.floor(sampleData.length / 4096) * 4);
        for (var idx = 0; idx < sampleData.length; idx += step) {
          hash ^= sampleData[idx];
          hash = Math.imul(hash, 16777619) >>> 0;
          hash ^= sampleData[idx + 1] || 0;
          hash = Math.imul(hash, 16777619) >>> 0;
          hash ^= sampleData[idx + 2] || 0;
          hash = Math.imul(hash, 16777619) >>> 0;
          var alpha = sampleData[idx + 3];
          hash ^= alpha;
          hash = Math.imul(hash, 16777619) >>> 0;
          if (alpha < 252) hasAlpha = true;
        }
        var fingerprint = w + 'x' + h + ':' + hash.toString(16);

        var mime = (!hasAlpha && !isMask && (w * h) >= 240000) ? 'image/jpeg' : 'image/png';
        var ext = mime === 'image/jpeg' ? 'jpg' : 'png';
        if (!isMask) fmtTag = ext.toUpperCase();

        canvas.toBlob(function (blob) {
          zeroCanvas(canvas);
          if (!blob) {
            resolve(null);
            return;
          }
          resolve({
            blob: blob,
            mime: mime,
            ext: ext,
            fmtTag: fmtTag,
            width: w,
            height: h,
            fingerprint: fingerprint
          });
        }, mime, mime === 'image/jpeg' ? 0.94 : undefined);
      } catch (_err) {
        zeroCanvas(canvas);
        resolve(null);
      }
    });
  }

  async function extractFileAssets(fileRec, onPageProgress) {
    var totalPages = fileRec.pageCount;
    var seenObjIdsOnDoc = Object.create(null);

    for (var p = 1; p <= totalPages; p++) {
      if (state.cancelRequested) return;
      if (onPageProgress) onPageProgress(p, totalPages);

      var page;
      try {
        page = await fileRec.pdfjsDoc.getPage(p);
      } catch (_e) {
        continue;
      }

      // 1. Extract Raster Images from Operator List
      try {
        var opList = await page.getOperatorList();
        var fnArray = opList && opList.fnArray ? opList.fnArray : [];
        var argsArray = opList && opList.argsArray ? opList.argsArray : [];
        var seenPageRef = Object.create(null);

        for (var i = 0; i < fnArray.length; i++) {
          if (state.cancelRequested) break;
          var op = fnArray[i];
          var args = argsArray[i];
          if (!args) continue;

          if (op === SAFE_OPS.paintImageXObject || op === SAFE_OPS.paintImageXObjectRepeat) {
            var objId = args[0];
            if (!objId || seenPageRef[objId]) continue;
            seenPageRef[objId] = true;
            var imgData = await resolvePdfObject(page, objId);
            if (imgData) {
              var decoded = await decodeImageToCanvasBlob(imgData, false);
              if (decoded) {
                var url = URL.createObjectURL(decoded.blob);
                var imgAsset = {
                  id: nextAssetSeq++,
                  fileId: fileRec.id,
                  pageNum: p,
                  width: decoded.width,
                  height: decoded.height,
                  size: decoded.blob.size,
                  mime: decoded.mime,
                  ext: decoded.ext,
                  fmtTag: decoded.fmtTag,
                  fingerprint: decoded.fingerprint,
                  blob: decoded.blob,
                  objectUrl: url,
                  selected: true
                };
                state.images.push(imgAsset);
                fileRec.imageCount++;
                seenObjIdsOnDoc[objId] = true;
              }
            }
          } else if (op === SAFE_OPS.paintInlineImageXObject || op === SAFE_OPS.paintInlineImageXObjectGroup) {
            var inlineData = args[0];
            if (inlineData) {
              var decInline = await decodeImageToCanvasBlob(inlineData, false);
              if (decInline) {
                var inUrl = URL.createObjectURL(decInline.blob);
                state.images.push({
                  id: nextAssetSeq++,
                  fileId: fileRec.id,
                  pageNum: p,
                  width: decInline.width,
                  height: decInline.height,
                  size: decInline.blob.size,
                  mime: decInline.mime,
                  ext: decInline.ext,
                  fmtTag: decInline.fmtTag,
                  fingerprint: decInline.fingerprint,
                  blob: decInline.blob,
                  objectUrl: inUrl,
                  selected: true
                });
                fileRec.imageCount++;
              }
            }
          } else if (op === SAFE_OPS.paintImageMaskXObject || op === SAFE_OPS.paintImageMaskXObjectRepeat) {
            var maskInfo = args[0];
            if (maskInfo) {
              var maskObj = maskInfo.data && typeof maskInfo.data === 'string'
                ? await resolvePdfObject(page, maskInfo.data)
                : maskInfo;
              if (maskObj) {
                var decMask = await decodeImageToCanvasBlob(maskObj, true);
                if (decMask) {
                  var mUrl = URL.createObjectURL(decMask.blob);
                  state.images.push({
                    id: nextAssetSeq++,
                    fileId: fileRec.id,
                    pageNum: p,
                    width: decMask.width,
                    height: decMask.height,
                    size: decMask.blob.size,
                    mime: decMask.mime,
                    ext: decMask.ext,
                    fmtTag: decMask.fmtTag,
                    fingerprint: decMask.fingerprint,
                    blob: decMask.blob,
                    objectUrl: mUrl,
                    selected: true
                  });
                  fileRec.imageCount++;
                }
              }
            }
          } else if (op === SAFE_OPS.paintImageMaskXObjectGroup && Array.isArray(args[0])) {
            for (var g = 0; g < args[0].length; g++) {
              var grpItem = args[0][g];
              if (!grpItem) continue;
              var grpObj = grpItem.data && typeof grpItem.data === 'string'
                ? await resolvePdfObject(page, grpItem.data)
                : grpItem;
              if (grpObj) {
                var decGrp = await decodeImageToCanvasBlob(grpObj, true);
                if (decGrp) {
                  var gUrl = URL.createObjectURL(decGrp.blob);
                  state.images.push({
                    id: nextAssetSeq++,
                    fileId: fileRec.id,
                    pageNum: p,
                    width: decGrp.width,
                    height: decGrp.height,
                    size: decGrp.blob.size,
                    mime: decGrp.mime,
                    ext: decGrp.ext,
                    fmtTag: decGrp.fmtTag,
                    fingerprint: decGrp.fingerprint,
                    blob: decGrp.blob,
                    objectUrl: gUrl,
                    selected: true
                  });
                  fileRec.imageCount++;
                }
              }
            }
          }
        }
      } catch (_opErr) {}

      // 2. Extract Hyperlink Annotations (strictly validated)
      try {
        var annotations = await page.getAnnotations({ intent: 'display' });
        for (var aIdx = 0; aIdx < annotations.length; aIdx++) {
          var annot = annotations[aIdx];
          if (!annot || annot.subtype !== 'Link') continue;
          var rawUri = annot.url || annot.unsafeUrl || '';
          if (!rawUri || typeof rawUri !== 'string') continue;

          var emailMatch = extractCleanEmail(rawUri);
          if (emailMatch) {
            state.links.push({
              id: nextAssetSeq++,
              fileId: fileRec.id,
              pageNum: p,
              kind: 'email',
              value: emailMatch,
              normalizedKey: emailMatch.toLowerCase(),
              safeHref: null,
              domain: emailMatch.split('@')[1] || '',
              isSafeHttp: false,
              isBlocked: false
            });
            fileRec.linkCount++;
            continue;
          }

          var validUrl = validateSafeHttpUrl(rawUri);
          if (validUrl) {
            state.links.push({
              id: nextAssetSeq++,
              fileId: fileRec.id,
              pageNum: p,
              kind: 'annotation',
              value: validUrl.href,
              normalizedKey: validUrl.href.toLowerCase(),
              safeHref: validUrl.href,
              domain: validUrl.host,
              isSafeHttp: true,
              isBlocked: false
            });
            fileRec.linkCount++;
          } else if (/^(javascript|vbscript|data):/i.test(rawUri.trim())) {
            state.links.push({
              id: nextAssetSeq++,
              fileId: fileRec.id,
              pageNum: p,
              kind: 'annotation',
              value: '[Blocked unsafe scheme]',
              normalizedKey: 'blocked-' + nextAssetSeq,
              safeHref: null,
              domain: '',
              isSafeHttp: false,
              isBlocked: true
            });
            fileRec.linkCount++;
          }
        }
      } catch (_annotErr) {}

      // 3. Extract Plain-Text URLs & Email Addresses
      try {
        var textContent = await page.getTextContent();
        var items = textContent && Array.isArray(textContent.items) ? textContent.items : [];
        var lineChunks = [];
        var buf = '';
        for (var t = 0; t < items.length; t++) {
          var it = items[t];
          if (!it || typeof it.str !== 'string') continue;
          buf += it.str;
          if (it.hasEOL) {
            lineChunks.push(buf);
            buf = '';
          } else {
            buf += ' ';
          }
        }
        if (buf) lineChunks.push(buf);
        var fullText = lineChunks.join('\n');

        var urlMatches = fullText.match(/(?:https?:\/\/|www\.)[^\s<>"{}|\\^`[\]]+/gi) || [];
        for (var u = 0; u < urlMatches.length; u++) {
          var cleanedUrlStr = trimTrailingUrlPunctuation(urlMatches[u]);
          var checked = validateSafeHttpUrl(cleanedUrlStr);
          if (checked) {
            state.links.push({
              id: nextAssetSeq++,
              fileId: fileRec.id,
              pageNum: p,
              kind: 'text-url',
              value: checked.href,
              normalizedKey: checked.href.toLowerCase(),
              safeHref: checked.href,
              domain: checked.host,
              isSafeHttp: true,
              isBlocked: false
            });
            fileRec.linkCount++;
          }
        }

        var emailMatches = fullText.match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,24}/g) || [];
        for (var m = 0; m < emailMatches.length; m++) {
          var cleanEm = extractCleanEmail(emailMatches[m]);
          if (cleanEm) {
            state.links.push({
              id: nextAssetSeq++,
              fileId: fileRec.id,
              pageNum: p,
              kind: 'email',
              value: cleanEm,
              normalizedKey: cleanEm.toLowerCase(),
              safeHref: null,
              domain: cleanEm.split('@')[1] || '',
              isSafeHttp: false,
              isBlocked: false
            });
            fileRec.linkCount++;
          }
        }
      } catch (_txtErr) {}

      try { page.cleanup(); } catch (_cErr) {}
      if (p % 2 === 0) await yieldFrame();
    }
  }

  function setActiveView(nextMode) {
    if (nextMode !== 'images' && nextMode !== 'links') return;
    state.activeView = nextMode;
    if (dom.modeSwitch) {
      var btns = dom.modeSwitch.querySelectorAll('[data-pxa-view]');
      for (var i = 0; i < btns.length; i++) {
        var isAct = btns[i].getAttribute('data-pxa-view') === nextMode;
        btns[i].classList.toggle('is-active', isAct);
        btns[i].setAttribute('aria-selected', isAct ? 'true' : 'false');
      }
    }
  }

  function formatScanPageProgress(pgNum, totPg) {
    var tpl = tr('pxa_scan_page_of', 'Page {cur} of {tot}');
    return tpl.replace('{cur}', String(pgNum)).replace('{tot}', String(totPg));
  }

  function setScanProgressUi(isVisible, fileTitle, pct, subLabel) {
    if (dom.stageProgress) dom.stageProgress.classList.toggle('hide', !isVisible);
    if (dom.progressBox) dom.progressBox.classList.toggle('hide', !isVisible);
    if (!isVisible) {
      if (dom.progressFill) dom.progressFill.style.width = '0%';
      if (dom.stageProgFill) dom.stageProgFill.style.width = '0%';
      return;
    }
    var safePct = Math.max(0, Math.min(100, Number(pct) || 0)) + '%';
    if (fileTitle && dom.stageProgFile) dom.stageProgFile.textContent = fileTitle;
    if (subLabel) {
      if (dom.stageProgSub) dom.stageProgSub.textContent = subLabel;
      if (dom.progressText) dom.progressText.textContent = subLabel;
    }
    if (dom.progressFill) dom.progressFill.style.width = safePct;
    if (dom.stageProgFill) dom.stageProgFill.style.width = safePct;
  }

  /* ----- Workspace Rendering (100% Safe DOM Construction) ----- */
  function updateWorkspaceStats() {
    var hasFiles = state.files.length > 0;
    var visImgs = getVisibleImages();
    var linkStats = getFilteredCountsForSummary();

    if (dom.dropzone) dom.dropzone.classList.toggle('hide', hasFiles || state.isBusy);
    if (dom.imagesSubbar) dom.imagesSubbar.classList.toggle('hide', !hasFiles || state.activeView !== 'images');
    if (dom.linksSubbar) dom.linksSubbar.classList.toggle('hide', !hasFiles || state.activeView !== 'links');
    if (dom.imagesPane) dom.imagesPane.classList.toggle('hide', !hasFiles || state.activeView !== 'images');
    if (dom.linksPane) dom.linksPane.classList.toggle('hide', !hasFiles || state.activeView !== 'links');

    if (dom.btnClearAll) dom.btnClearAll.disabled = !hasFiles || state.isBusy;

    var totalBytes = 0;
    for (var i = 0; i < state.files.length; i++) totalBytes += state.files[i].byteLength;

    if (dom.metaStats) {
      dom.metaStats.textContent =
        state.files.length + ' ' + tr('pdf_ms_files_unit', 'files') + ' · ' +
        visImgs.length + ' ' + tr('pxa_imgs_unit', 'images') + ' · ' +
        linkStats.total + ' ' + tr('pxa_links_unit', 'links') + ' · ' +
        formatBytes(totalBytes);
    }

    if (dom.imgCountBadge) dom.imgCountBadge.textContent = String(visImgs.length);
    if (dom.linkCountBadge) dom.linkCountBadge.textContent = String(linkStats.total);

    if (dom.imgFilterSummary) {
      var rawCount = state.images.length;
      if (state.smartFilter) {
        dom.imgFilterSummary.textContent = tr('pxa_showing_lbl', 'Showing') + ' ' + visImgs.length + ' / ' + rawCount + ' (≥ ' + state.minWidth + '×' + state.minHeight + ' px)';
      } else {
        dom.imgFilterSummary.textContent = tr('pxa_showing_lbl', 'Showing') + ' ' + visImgs.length + ' / ' + rawCount;
      }
    }

    if (dom.statTotal) dom.statTotal.textContent = String(linkStats.total);
    if (dom.statAnnot) dom.statAnnot.textContent = String(linkStats.annot);
    if (dom.statText) dom.statText.textContent = String(linkStats.text);
    if (dom.statEmail) dom.statEmail.textContent = String(linkStats.email);

    var selectedImgCount = 0;
    for (var j = 0; j < visImgs.length; j++) {
      if (visImgs[j].selected) selectedImgCount++;
    }

    var canExport = false;
    if (state.activeView === 'images') {
      canExport = !state.isBusy && selectedImgCount > 0;
      if (dom.outSuffix) dom.outSuffix.textContent = '.zip';
      if (dom.ctaLabel) {
        dom.ctaLabel.textContent = selectedImgCount > 0
          ? tr('pxa_export_zip_cta', 'Download Images ZIP') + ' (' + selectedImgCount + ')'
          : tr('pxa_export_zip_cta', 'Download Images ZIP');
      }
    } else {
      var visLinks = getVisibleLinks();
      canExport = !state.isBusy && visLinks.length > 0;
      if (dom.outSuffix) dom.outSuffix.textContent = '.csv';
      if (dom.ctaLabel) {
        dom.ctaLabel.textContent = visLinks.length > 0
          ? tr('pxa_export_csv_cta', 'Export Links CSV') + ' (' + visLinks.length + ')'
          : tr('pxa_export_csv_cta', 'Export Links CSV');
      }
    }

    if (dom.btnDownload) dom.btnDownload.disabled = !canExport;
    if (dom.mobDownload) dom.mobDownload.disabled = !canExport;
    if (dom.topMobDownload) dom.topMobDownload.disabled = !canExport;

    var hasVisLinks = getVisibleLinks().length > 0;
    if (dom.btnCopyAllLinks) dom.btnCopyAllLinks.disabled = !hasVisLinks;
    if (dom.btnExportTxt) dom.btnExportTxt.disabled = !hasVisLinks;
    if (dom.btnExportCsv) dom.btnExportCsv.disabled = !hasVisLinks;
  }

  function renderFileList() {
    if (!dom.fileList) return;
    while (dom.fileList.firstChild) dom.fileList.removeChild(dom.fileList.firstChild);
    if (dom.fileCountMeta) dom.fileCountMeta.textContent = String(state.files.length);

    if (!state.files.length) {
      var empty = document.createElement('p');
      empty.className = 'pxa-file-empty';
      empty.textContent = tr('pdf_ms_no_files', 'No PDF files loaded yet.');
      dom.fileList.appendChild(empty);
      return;
    }

    for (var i = 0; i < state.files.length; i++) {
      (function (rec, idx) {
        var row = document.createElement('div');
        row.className = 'pxa-file-item';

        var info = document.createElement('div');
        info.className = 'pxa-file-item-info';

        var dot = document.createElement('span');
        dot.className = 'pxa-file-dot';
        dot.style.setProperty('--file-dot', rec.palette.dot);
        info.appendChild(dot);

        var nm = document.createElement('span');
        nm.className = 'pxa-file-name';
        nm.textContent = rec.name;
        nm.title = rec.name;
        info.appendChild(nm);

        var sub = document.createElement('span');
        sub.className = 'pxa-file-sub';
        sub.textContent = rec.pageCount + 'p · ' + rec.imageCount + ' img · ' + rec.linkCount + ' lnk';

        var actions = document.createElement('div');
        actions.className = 'pxa-file-actions';

        var mvUp = document.createElement('button');
        mvUp.type = 'button';
        mvUp.className = 'pxa-file-mv';
        mvUp.setAttribute('aria-label', tr('pxa_move_up', 'Move file up'));
        mvUp.title = tr('pxa_move_up', 'Move file up');
        mvUp.textContent = '▲';
        mvUp.disabled = state.isBusy || idx === 0;
        mvUp.addEventListener('click', function () {
          moveFile(rec.id, -1);
        });

        var mvDown = document.createElement('button');
        mvDown.type = 'button';
        mvDown.className = 'pxa-file-mv';
        mvDown.setAttribute('aria-label', tr('pxa_move_down', 'Move file down'));
        mvDown.title = tr('pxa_move_down', 'Move file down');
        mvDown.textContent = '▼';
        mvDown.disabled = state.isBusy || idx === state.files.length - 1;
        mvDown.addEventListener('click', function () {
          moveFile(rec.id, 1);
        });

        var rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'pxa-file-rm';
        rm.setAttribute('aria-label', tr('pdf_ms_remove_file', 'Remove PDF'));
        rm.title = tr('pdf_ms_remove_file', 'Remove PDF');
        rm.textContent = '×';
        rm.disabled = state.isBusy;
        rm.addEventListener('click', function () {
          removeFile(rec.id);
        });

        actions.appendChild(mvUp);
        actions.appendChild(mvDown);
        actions.appendChild(rm);

        row.appendChild(info);
        row.appendChild(sub);
        row.appendChild(actions);
        dom.fileList.appendChild(row);
      })(state.files[i], i);
    }
  }

  function renderImagesGrid() {
    if (!dom.imageGrid) return;
    while (dom.imageGrid.firstChild) dom.imageGrid.removeChild(dom.imageGrid.firstChild);

    var vis = getVisibleImages();
    if (dom.imagesEmpty) {
      dom.imagesEmpty.classList.toggle('hide', !state.files.length || vis.length > 0);
    }

    for (var i = 0; i < vis.length; i++) {
      (function (asset, idx) {
        var fRec = fileMap.get(asset.fileId);
        var card = document.createElement('article');
        card.className = 'pxa-img-card' + (asset.selected ? ' is-selected' : '');
        card.setAttribute('role', 'listitem');

        // Head
        var head = document.createElement('div');
        head.className = 'pxa-card-head';

        var left = document.createElement('div');
        left.className = 'pxa-card-head-left';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'pxa-card-check';
        chk.checked = !!asset.selected;
        chk.setAttribute('aria-label', tr('pxa_sel_img_aria', 'Include image in ZIP'));
        chk.addEventListener('change', function () {
          asset.selected = chk.checked;
          card.classList.toggle('is-selected', asset.selected);
          updateWorkspaceStats();
        });
        left.appendChild(chk);

        var tag = document.createElement('span');
        tag.className = 'pxa-file-tag';
        if (fRec) {
          tag.style.setProperty('--file-fg', fRec.palette.fg);
          tag.style.setProperty('--file-bg', fRec.palette.bg);
        }
        tag.textContent = 'p.' + asset.pageNum + (state.files.length > 1 && fRec ? ' · ' + fRec.name : '');
        left.appendChild(tag);

        var dim = document.createElement('span');
        dim.className = 'pxa-dim-badge';
        dim.textContent = asset.width + '×' + asset.height;

        head.appendChild(left);
        head.appendChild(dim);

        // Preview Stage
        var thumbBox = document.createElement('div');
        thumbBox.className = 'pxa-thumb-box';
        thumbBox.addEventListener('click', function (e) {
          if (e.target.closest('.pxa-zoom-btn')) return;
          openPreviewModal(asset.id);
        });

        var imgEl = document.createElement('img');
        imgEl.className = 'pxa-thumb-img';
        imgEl.src = asset.objectUrl;
        imgEl.alt = 'Extracted image ' + (idx + 1) + ' (' + asset.width + 'x' + asset.height + ')';
        imgEl.loading = 'lazy';
        thumbBox.appendChild(imgEl);

        var fmt = document.createElement('span');
        fmt.className = 'pxa-fmt-badge';
        fmt.textContent = asset.fmtTag;
        thumbBox.appendChild(fmt);

        var zBtn = document.createElement('button');
        zBtn.type = 'button';
        zBtn.className = 'pxa-zoom-btn';
        zBtn.setAttribute('aria-label', tr('pdf_full_page_preview', 'Full-Resolution Preview'));
        zBtn.title = tr('pdf_full_page_preview', 'Full-Resolution Preview');
        zBtn.appendChild(createSvgIcon(ICONS.zoom, 15));
        zBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          openPreviewModal(asset.id);
        });
        thumbBox.appendChild(zBtn);

        // Foot
        var foot = document.createElement('div');
        foot.className = 'pxa-card-foot';

        var meta = document.createElement('span');
        meta.className = 'pxa-card-meta';
        meta.textContent = formatBytes(asset.size);

        var dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'pxa-card-dl-btn';
        dlBtn.textContent = tr('pxa_dl_btn', 'Save');
        dlBtn.addEventListener('click', function () {
          downloadSingleImage(asset, idx + 1);
        });

        foot.appendChild(meta);
        foot.appendChild(dlBtn);

        card.appendChild(head);
        card.appendChild(thumbBox);
        card.appendChild(foot);
        dom.imageGrid.appendChild(card);
      })(vis[i], i);
    }
  }

  function renderLinksList() {
    if (!dom.linksList) return;
    while (dom.linksList.firstChild) dom.linksList.removeChild(dom.linksList.firstChild);

    var vis = getVisibleLinks();
    if (dom.linksEmpty) {
      dom.linksEmpty.classList.toggle('hide', !state.files.length || vis.length > 0);
    }

    for (var i = 0; i < vis.length; i++) {
      (function (item) {
        var fRec = fileMap.get(item.fileId);
        var row = document.createElement('div');
        row.className = 'pxa-link-row';
        row.setAttribute('role', 'listitem');

        var badge = document.createElement('span');
        badge.className = 'pxa-link-kind ' + (
          item.isBlocked ? 'is-blocked'
            : item.kind === 'annotation' ? 'is-annot'
            : item.kind === 'email' ? 'is-email'
            : 'is-text'
        );
        badge.textContent = item.isBlocked
          ? tr('pxa_badge_blocked', 'Blocked')
          : item.kind === 'annotation'
            ? tr('pxa_badge_annot', 'Annotation')
            : item.kind === 'email'
              ? tr('pxa_badge_email', 'Email')
              : tr('pxa_badge_text', 'Text URL');

        var main = document.createElement('div');
        main.className = 'pxa-link-main';

        if (item.isSafeHttp && item.safeHref) {
          var anchor = document.createElement('a');
          anchor.className = 'pxa-link-url';
          anchor.href = item.safeHref;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          anchor.textContent = item.value;
          anchor.title = item.value;
          main.appendChild(anchor);
        } else {
          var plain = document.createElement('span');
          plain.className = 'pxa-link-url';
          plain.textContent = item.value;
          plain.title = item.value;
          main.appendChild(plain);
        }

        var meta = document.createElement('div');
        meta.className = 'pxa-link-meta';
        var pgSpan = document.createElement('span');
        pgSpan.textContent = tr('pxa_page_prefix', 'Page') + ' ' + item.pageNum;
        meta.appendChild(pgSpan);

        if (item.domain) {
          var domSpan = document.createElement('span');
          domSpan.textContent = '· ' + item.domain;
          meta.appendChild(domSpan);
        }
        if (state.files.length > 1 && fRec) {
          var fileSpan = document.createElement('span');
          fileSpan.textContent = '· ' + fRec.name;
          meta.appendChild(fileSpan);
        }
        main.appendChild(meta);

        var actions = document.createElement('div');
        actions.className = 'pxa-link-actions';

        if (!item.isBlocked) {
          var copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'pxa-btn pxa-btn-sm';
          copyBtn.appendChild(createSvgIcon(ICONS.copy, 13));
          var cpTxt = document.createElement('span');
          cpTxt.textContent = tr('pxa_copy_btn', 'Copy');
          copyBtn.appendChild(cpTxt);
          copyBtn.addEventListener('click', function () {
            copyTextToClipboard(item.value);
          });
          actions.appendChild(copyBtn);
        }

        if (item.isSafeHttp && item.safeHref) {
          var openA = document.createElement('a');
          openA.className = 'pxa-btn pxa-btn-sm';
          openA.href = item.safeHref;
          openA.target = '_blank';
          openA.rel = 'noopener noreferrer';
          openA.textContent = tr('pxa_open_btn', 'Open');
          actions.appendChild(openA);
        }

        row.appendChild(badge);
        row.appendChild(main);
        row.appendChild(actions);
        dom.linksList.appendChild(row);
      })(vis[i]);
    }
  }

  function refreshUI() {
    renderFileList();
    renderImagesGrid();
    renderLinksList();
    updateWorkspaceStats();
  }

  /* ----- Export & Clipboard Actions ----- */
  async function copyTextToClipboard(text) {
    if (!text) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        showToast(tr('pxa_copied_ok', 'Copied to clipboard.'), 'ok');
        return;
      }
    } catch (_e) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(tr('pxa_copied_ok', 'Copied to clipboard.'), 'ok');
    } catch (_err) {
      showToast(tr('pxa_copy_err', 'Could not copy to clipboard.'), 'err');
    }
  }

  function downloadSingleImage(asset, seqNum) {
    if (!asset || !asset.blob) return;
    var fRec = fileMap.get(asset.fileId);
    var prefix = sanitizeFilename(fRec ? fRec.name : 'pdf', 'pdf');
    var fname = prefix + '-p' + asset.pageNum + '-img' + String(seqNum || asset.id) + '.' + asset.ext;
    triggerBlobDownload(asset.blob, fname);
    showToast(tr('pxa_img_saved_ok', 'Image saved locally.'), 'ok');
  }

  async function downloadSelectedImagesZip() {
    if (state.isBusy) return;
    var vis = getVisibleImages();
    var chosen = [];
    for (var i = 0; i < vis.length; i++) {
      if (vis[i].selected) chosen.push(vis[i]);
    }
    if (!chosen.length) {
      showToast(tr('pxa_err_no_imgs', 'Select at least one extracted image to export.'), 'err');
      return;
    }

    state.isBusy = true;
    state.cancelRequested = false;
    if (dom.progressBox) dom.progressBox.classList.remove('hide');
    if (dom.progressFill) dom.progressFill.style.width = '5%';
    if (dom.progressText) dom.progressText.textContent = tr('pxa_zip_building', 'Packing ZIP archive...');
    updateWorkspaceStats();

    try {
      var zip = new JSZip();
      for (var k = 0; k < chosen.length; k++) {
        if (state.cancelRequested) {
          showToast(tr('pdf_ic_cancelled', 'Cancelled.'), 'info');
          return;
        }
        var asset = chosen[k];
        var fRec = fileMap.get(asset.fileId);
        var fSlug = sanitizeFilename(fRec ? fRec.name : 'pdf', 'pdf');
        var itemName = fSlug + '-p' + asset.pageNum + '-' + String(k + 1).padStart(3, '0') + '-' + asset.width + 'x' + asset.height + '.' + asset.ext;
        zip.file(itemName, asset.blob);
        var pct = Math.round(((k + 1) / chosen.length) * 60);
        if (dom.progressFill) dom.progressFill.style.width = pct + '%';
        if (k % 8 === 0) await yieldFrame();
      }

      var zipBlob = await zip.generateAsync({ type: 'blob' }, function (meta) {
        if (dom.progressFill) {
          dom.progressFill.style.width = Math.round(60 + (meta.percent || 0) * 0.4) + '%';
        }
      });

      if (state.cancelRequested) return;
      var outBase = sanitizeFilename(dom.inpOutName ? dom.inpOutName.value : '', 'pdf-extracted-images');
      triggerBlobDownload(zipBlob, outBase + '.zip');
      showToast(tr('pxa_zip_ok', 'Images ZIP archive saved locally!'), 'ok');
    } catch (_zipErr) {
      showToast(tr('pxa_zip_err', 'Could not package the images ZIP archive.'), 'err');
    } finally {
      state.isBusy = false;
      state.cancelRequested = false;
      if (dom.progressBox) dom.progressBox.classList.add('hide');
      if (dom.progressFill) dom.progressFill.style.width = '0%';
      updateWorkspaceStats();
    }
  }

  function exportLinksTxt() {
    var vis = getVisibleLinks();
    var lines = [];
    for (var i = 0; i < vis.length; i++) {
      if (!vis[i].isBlocked) lines.push(vis[i].value);
    }
    if (!lines.length) {
      showToast(tr('pxa_err_no_links', 'No exportable links or emails match your filters.'), 'err');
      return;
    }
    var blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
    var outBase = sanitizeFilename(dom.inpOutName ? dom.inpOutName.value : '', 'pdf-extracted-links');
    triggerBlobDownload(blob, outBase + '.txt');
    showToast(tr('pxa_txt_ok', 'Links TXT file saved locally!'), 'ok');
  }

  function exportLinksCsv() {
    var vis = getVisibleLinks();
    var rows = [['Type', 'Value', 'Domain', 'Page', 'Source File'].map(csvCell).join(',')];
    var exportedCount = 0;
    for (var i = 0; i < vis.length; i++) {
      var item = vis[i];
      if (item.isBlocked) continue;
      var fRec = fileMap.get(item.fileId);
      rows.push([
        csvCell(item.kind),
        csvCell(item.value),
        csvCell(item.domain || ''),
        csvCell(item.pageNum),
        csvCell(fRec ? fRec.name : '')
      ].join(','));
      exportedCount++;
    }
    if (!exportedCount) {
      showToast(tr('pxa_err_no_links', 'No exportable links or emails match your filters.'), 'err');
      return;
    }
    var blob = new Blob(['\uFEFF' + rows.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
    var outBase = sanitizeFilename(dom.inpOutName ? dom.inpOutName.value : '', 'pdf-extracted-links');
    triggerBlobDownload(blob, outBase + '.csv');
    showToast(tr('pxa_csv_ok', 'Links CSV spreadsheet saved locally!'), 'ok');
  }

  /* ----- File Handling & Cleanup ----- */
  function revokeFileAssets(fileId) {
    var keptImages = [];
    for (var i = 0; i < state.images.length; i++) {
      var img = state.images[i];
      if (img.fileId === fileId) {
        if (img.objectUrl) {
          try { URL.revokeObjectURL(img.objectUrl); } catch (_e) {}
          img.objectUrl = '';
        }
        img.blob = null;
      } else {
        keptImages.push(img);
      }
    }
    state.images = keptImages;

    var keptLinks = [];
    for (var j = 0; j < state.links.length; j++) {
      if (state.links[j].fileId !== fileId) keptLinks.push(state.links[j]);
    }
    state.links = keptLinks;
  }

  function reorderAssetsByFileOrder() {
    var orderMap = new Map();
    for (var i = 0; i < state.files.length; i++) {
      orderMap.set(state.files[i].id, i);
    }
    state.images.sort(function (a, b) {
      var oa = orderMap.has(a.fileId) ? orderMap.get(a.fileId) : 0;
      var ob = orderMap.has(b.fileId) ? orderMap.get(b.fileId) : 0;
      if (oa !== ob) return oa - ob;
      return a.id - b.id;
    });
    state.links.sort(function (a, b) {
      var oa = orderMap.has(a.fileId) ? orderMap.get(a.fileId) : 0;
      var ob = orderMap.has(b.fileId) ? orderMap.get(b.fileId) : 0;
      if (oa !== ob) return oa - ob;
      return a.id - b.id;
    });
  }

  function moveFile(fileId, delta) {
    if (state.isBusy) return;
    var idx = -1;
    for (var i = 0; i < state.files.length; i++) {
      if (state.files[i].id === fileId) {
        idx = i;
        break;
      }
    }
    var targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= state.files.length) return;
    var tmp = state.files[idx];
    state.files[idx] = state.files[targetIdx];
    state.files[targetIdx] = tmp;
    reorderAssetsByFileOrder();
    refreshUI();
  }

  function removeFile(fileId) {
    if (state.isBusy) return;
    var rec = fileMap.get(fileId);
    if (!rec) return;
    if (state.modalAssetId !== null) closePreviewModal();
    revokeFileAssets(fileId);
    try {
      if (rec.pdfjsDoc && typeof rec.pdfjsDoc.destroy === 'function') rec.pdfjsDoc.destroy();
    } catch (_e) {}
    rec.pdfjsDoc = null;
    fileMap.delete(fileId);
    state.files = state.files.filter(function (f) { return f.id !== fileId; });
    refreshUI();
  }

  function clearWorkspace() {
    if (state.isBusy) state.cancelRequested = true;
    if (window.imgsfix && window.imgsfix.clearWorkspaceNotice) window.imgsfix.clearWorkspaceNotice();
    closePreviewModal();
    for (var i = 0; i < state.images.length; i++) {
      if (state.images[i].objectUrl) {
        try { URL.revokeObjectURL(state.images[i].objectUrl); } catch (_e) {}
      }
      state.images[i].blob = null;
    }
    state.images = [];
    state.links = [];
    for (var j = 0; j < state.files.length; j++) {
      try {
        if (state.files[j].pdfjsDoc && typeof state.files[j].pdfjsDoc.destroy === 'function') {
          state.files[j].pdfjsDoc.destroy();
        }
      } catch (_e) {}
      state.files[j].pdfjsDoc = null;
    }
    state.files = [];
    fileMap.clear();
    state.outNameEdited = false;
    if (dom.inpOutName) dom.inpOutName.value = 'pdf-extracted-assets';
    setActiveView('images');
    refreshUI();
  }

  async function addPdfFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;

    var currentBytes = 0;
    for (var c = 0; c < state.files.length; c++) currentBytes += state.files[c].byteLength;

    var incoming = [];
    for (var i = 0; i < fileList.length; i++) {
      var f = fileList[i];
      if (!f) continue;
      var isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
      if (!isPdf) {
        showToast(tr('pdf_ms_err_type', 'Only PDF files are supported.'), 'err');
        continue;
      }
      if (currentBytes + f.size > MAX_TOTAL_BYTES) {
        showToast(tr('pdf_ms_err_size', 'Total size exceeds 100 MB workspace limit.'), 'err');
        break;
      }
      currentBytes += f.size;
      incoming.push(f);
    }

    if (!incoming.length) return;

    state.isBusy = true;
    state.cancelRequested = false;
    setScanProgressUi(
      true,
      incoming[0].name || tr('pxa_scanning_prog', 'Scanning PDF pages...'),
      4,
      tr('pxa_scanning_prog', 'Scanning PDF pages...')
    );
    updateWorkspaceStats();
    await yieldFrame();

    var visImgsBefore = getVisibleImages().length;
    var visLinksBefore = getVisibleLinks().length;

    try {
      for (var k = 0; k < incoming.length; k++) {
        if (state.cancelRequested) break;
        var file = incoming[k];
        setScanProgressUi(
          true,
          file.name || ('document-' + (k + 1) + '.pdf'),
          Math.max(5, Math.round((k / incoming.length) * 100)),
          tr('pxa_scanning_prog', 'Scanning PDF pages...')
        );
        var ab = await file.arrayBuffer();
        var uint8 = new Uint8Array(ab);
        if (!hasPdfSignature(uint8)) {
          showToast(tr('pdf_ms_err_corrupt', 'Invalid or corrupted PDF header:') + ' ' + file.name, 'err');
          continue;
        }

        var pdfjsDoc = null;
        try {
          var loadingTask = pdfjsLib.getDocument(getPdfJsDocumentOptions(uint8));
          pdfjsDoc = await loadingTask.promise;
        } catch (err) {
          var isEnc = Boolean((window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(err)) || (err && (err.name === 'PasswordException' || err.code === 1 || /password|encrypt|encrypted/i.test(String(err.name || '') + ' ' + String(err.message || '')))));
          if (isEnc) {
            if (window.imgsfix && window.imgsfix.notifyEncryptedPdf) window.imgsfix.notifyEncryptedPdf(file.name, showToast);
            else showToast(tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.'), 'err');
          } else {
            showToast(tr('pdf_ms_err_corrupt', 'Could not open PDF:') + ' ' + file.name, 'err');
          }
          continue;
        }

        var fileId = nextFileSeq++;
        var palette = FILE_PALETTE[(fileId - 1) % FILE_PALETTE.length];
        var rec = {
          id: fileId,
          name: file.name || ('document-' + fileId + '.pdf'),
          byteLength: uint8.byteLength,
          pageCount: pdfjsDoc.numPages || 0,
          imageCount: 0,
          linkCount: 0,
          palette: palette,
          pdfjsDoc: pdfjsDoc
        };

        state.files.push(rec);
        fileMap.set(fileId, rec);

        if (state.files.length === 1 && !state.outNameEdited && dom.inpOutName) {
          dom.inpOutName.value = sanitizeFilename(rec.name, 'pdf-extracted') + '-assets';
        }

        renderFileList();
        updateWorkspaceStats();

        await extractFileAssets(rec, function (pgNum, totPg) {
          var fileFrac = k / incoming.length;
          var pageFrac = totPg > 0 ? (pgNum / totPg) / incoming.length : 0;
          var pct = Math.max(5, Math.min(99, Math.round((fileFrac + pageFrac) * 100)));
          setScanProgressUi(
            true,
            rec.name,
            pct,
            formatScanPageProgress(pgNum, totPg)
          );
        });

        refreshUI();
      }

      var visImgsAfter = getVisibleImages().length;
      var visLinksAfter = getVisibleLinks().length;
      if (visImgsAfter === visImgsBefore && visLinksAfter > visLinksBefore && state.activeView === 'images') {
        setActiveView('links');
      }
      setScanProgressUi(true, null, 100, null);
    } finally {
      state.isBusy = false;
      state.cancelRequested = false;
      setScanProgressUi(false, null, 0, null);
      if (dom.fileInput) dom.fileInput.value = '';
      refreshUI();
    }
  }

  /* ----- Full-Resolution 500% Magnifying Glass Modal ----- */
  function layoutModalStage() {
    if (!dom.modalStage || !dom.modalBody || !dom.modal || !dom.modal.classList.contains('is-open')) return;
    var ar = Math.max(0.15, state.modalAspectRatio || 1);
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

  function getModalListAndIndex() {
    var vis = getVisibleImages();
    var idx = -1;
    for (var i = 0; i < vis.length; i++) {
      if (vis[i].id === state.modalAssetId) {
        idx = i;
        break;
      }
    }
    return { list: vis, idx: idx };
  }

  function renderModalImage() {
    var info = getModalListAndIndex();
    if (info.idx < 0 || !dom.modalCanvas) {
      closePreviewModal();
      return;
    }
    var asset = info.list[info.idx];
    var fRec = fileMap.get(asset.fileId);
    var mySeq = ++modalRenderSeq;

    state.modalAspectRatio = Math.max(0.15, asset.width / Math.max(1, asset.height));
    if (dom.modalStage) dom.modalStage.style.setProperty('--page-ar', state.modalAspectRatio.toFixed(4));
    if (dom.modalTitle) {
      dom.modalTitle.textContent =
        (fRec ? fRec.name + ' · ' : '') +
        tr('pxa_page_prefix', 'Page') + ' ' + asset.pageNum + ' · ' +
        asset.width + '×' + asset.height + ' px · ' + asset.fmtTag;
    }
    if (dom.modalCounter) dom.modalCounter.textContent = (info.idx + 1) + ' / ' + info.list.length;
    if (dom.btnModalPrev) dom.btnModalPrev.disabled = info.idx <= 0;
    if (dom.btnModalNext) dom.btnModalNext.disabled = info.idx >= info.list.length - 1;

    updateModalZoomControls();
    layoutModalStage();

    var loader = new Image();
    loader.onload = function () {
      if (mySeq !== modalRenderSeq || !dom.modal || !dom.modal.classList.contains('is-open')) return;
      var w = Math.min(MAX_CANVAS_DIM, asset.width || loader.naturalWidth || 1);
      var h = Math.min(MAX_CANVAS_DIM, asset.height || loader.naturalHeight || 1);
      dom.modalCanvas.width = w;
      dom.modalCanvas.height = h;
      dom.modalCanvas.dir = 'ltr';
      var ctx = dom.modalCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(loader, 0, 0, w, h);
      }
      layoutModalStage();
    };
    loader.src = asset.objectUrl;
  }

  function openPreviewModal(assetId) {
    state.modalAssetId = assetId;
    state.modalZoomMode = 'fit';
    state.modalZoom = 1;
    if (dom.modal) dom.modal.classList.add('is-open');
    updateModalZoomControls();
    renderModalImage();
  }

  function closePreviewModal() {
    modalRenderSeq++;
    state.modalAssetId = null;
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

  function stepModal(dir) {
    var info = getModalListAndIndex();
    var nextIdx = info.idx + dir;
    if (nextIdx >= 0 && nextIdx < info.list.length) {
      state.modalAssetId = info.list[nextIdx].id;
      renderModalImage();
    }
  }

  /* ----- Event Binding ----- */
  function bindEvents() {
    var savedZoom = safeStorageGet(ZOOM_STORAGE_KEY);
    if (savedZoom === 'sm' || savedZoom === 'md' || savedZoom === 'lg') {
      state.thumbZoom = savedZoom;
      if (dom.imageGrid) dom.imageGrid.className = 'pxa-img-grid is-zoom-' + savedZoom;
      if (dom.zoomSwitch) {
        var zBtns = dom.zoomSwitch.querySelectorAll('[data-zoom]');
        for (var i = 0; i < zBtns.length; i++) {
          zBtns[i].classList.toggle('is-active', zBtns[i].getAttribute('data-zoom') === savedZoom);
        }
      }
    }

    function openPicker() {
      if (!state.isBusy && dom.fileInput) dom.fileInput.click();
    }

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
      dom.fileInput.addEventListener('change', function () {
        addPdfFiles(dom.fileInput.files);
      });
    }
    if (dom.btnClearAll) dom.btnClearAll.addEventListener('click', clearWorkspace);
    if (dom.btnCancel) dom.btnCancel.addEventListener('click', function () { state.cancelRequested = true; });
    if (dom.btnStageCancel) dom.btnStageCancel.addEventListener('click', function () { state.cancelRequested = true; });

    // Drag & Drop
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
        if (e.dataTransfer && e.dataTransfer.files) {
          addPdfFiles(e.dataTransfer.files);
        }
      });
    }

    // Mode Switcher (Images vs Links & Emails)
    if (dom.modeSwitch) {
      dom.modeSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pxa-view]');
        if (!btn) return;
        var nextMode = btn.getAttribute('data-pxa-view');
        if (nextMode !== 'images' && nextMode !== 'links') return;
        setActiveView(nextMode);
        updateWorkspaceStats();
      });
    }

    // Thumbnail Zoom Switch
    if (dom.zoomSwitch) {
      dom.zoomSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-zoom]');
        if (!btn) return;
        var z = btn.getAttribute('data-zoom');
        if (z !== 'sm' && z !== 'md' && z !== 'lg') return;
        state.thumbZoom = z;
        safeStorageSet(ZOOM_STORAGE_KEY, z);
        if (dom.imageGrid) dom.imageGrid.className = 'pxa-img-grid is-zoom-' + z;
        var btns = dom.zoomSwitch.querySelectorAll('[data-zoom]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i].getAttribute('data-zoom') === z);
        }
      });
    }

    // Select All / Deselect All Images
    if (dom.btnSelAllImgs) {
      dom.btnSelAllImgs.addEventListener('click', function () {
        var vis = getVisibleImages();
        for (var i = 0; i < vis.length; i++) vis[i].selected = true;
        refreshUI();
      });
    }
    if (dom.btnDeselAllImgs) {
      dom.btnDeselAllImgs.addEventListener('click', function () {
        var vis = getVisibleImages();
        for (var i = 0; i < vis.length; i++) vis[i].selected = false;
        refreshUI();
      });
    }

    // Smart Filter Controls
    function syncMinPresetHighlight() {
      if (!dom.minPresets) return;
      var btns = dom.minPresets.querySelectorAll('[data-pxa-min]');
      for (var i = 0; i < btns.length; i++) {
        var v = parseInt(btns[i].getAttribute('data-pxa-min'), 10);
        btns[i].classList.toggle('is-active', state.smartFilter && state.minWidth === v && state.minHeight === v);
      }
    }

    if (dom.chkSmartFilter) {
      dom.chkSmartFilter.addEventListener('change', function () {
        state.smartFilter = dom.chkSmartFilter.checked;
        if (dom.inpMinW) dom.inpMinW.disabled = !state.smartFilter;
        if (dom.inpMinH) dom.inpMinH.disabled = !state.smartFilter;
        syncMinPresetHighlight();
        refreshUI();
      });
    }
    function handleMinDimInput() {
      state.minWidth = Math.max(1, Math.min(5000, parseInt(dom.inpMinW ? dom.inpMinW.value : '32', 10) || 1));
      state.minHeight = Math.max(1, Math.min(5000, parseInt(dom.inpMinH ? dom.inpMinH.value : '32', 10) || 1));
      syncMinPresetHighlight();
      refreshUI();
    }
    if (dom.inpMinW) dom.inpMinW.addEventListener('input', handleMinDimInput);
    if (dom.inpMinH) dom.inpMinH.addEventListener('input', handleMinDimInput);

    if (dom.minPresets) {
      dom.minPresets.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pxa-min]');
        if (!btn) return;
        var val = parseInt(btn.getAttribute('data-pxa-min'), 10) || 1;
        if (val <= 1) {
          state.smartFilter = false;
          if (dom.chkSmartFilter) dom.chkSmartFilter.checked = false;
        } else {
          state.smartFilter = true;
          if (dom.chkSmartFilter) dom.chkSmartFilter.checked = true;
          state.minWidth = val;
          state.minHeight = val;
          if (dom.inpMinW) dom.inpMinW.value = String(val);
          if (dom.inpMinH) dom.inpMinH.value = String(val);
        }
        if (dom.inpMinW) dom.inpMinW.disabled = !state.smartFilter;
        if (dom.inpMinH) dom.inpMinH.disabled = !state.smartFilter;
        var btns = dom.minPresets.querySelectorAll('[data-pxa-min]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i] === btn);
        }
        refreshUI();
      });
    }

    if (dom.chkDedupImgs) {
      dom.chkDedupImgs.addEventListener('change', function () {
        state.dedupImages = dom.chkDedupImgs.checked;
        refreshUI();
      });
    }

    // Link Filter Controls
    if (dom.chkInclAnnot) dom.chkInclAnnot.addEventListener('change', function () { state.inclAnnot = dom.chkInclAnnot.checked; refreshUI(); });
    if (dom.chkInclTextUrls) dom.chkInclTextUrls.addEventListener('change', function () { state.inclTextUrls = dom.chkInclTextUrls.checked; refreshUI(); });
    if (dom.chkInclEmails) dom.chkInclEmails.addEventListener('change', function () { state.inclEmails = dom.chkInclEmails.checked; refreshUI(); });
    if (dom.chkDedupLinks) dom.chkDedupLinks.addEventListener('change', function () { state.dedupLinks = dom.chkDedupLinks.checked; refreshUI(); });

    if (dom.inpLinkSearch) {
      dom.inpLinkSearch.addEventListener('input', function () {
        state.linkSearch = dom.inpLinkSearch.value || '';
        renderLinksList();
      });
    }
    if (dom.linkFilterSwitch) {
      dom.linkFilterSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-pxa-ltype]');
        if (!btn) return;
        state.linkTypeFilter = btn.getAttribute('data-pxa-ltype') || 'all';
        var btns = dom.linkFilterSwitch.querySelectorAll('[data-pxa-ltype]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i] === btn);
        }
        renderLinksList();
      });
    }

    // Export Buttons
    if (dom.inpOutName) {
      dom.inpOutName.addEventListener('input', function () { state.outNameEdited = true; });
    }
    function handlePrimaryExport() {
      if (state.activeView === 'images') {
        downloadSelectedImagesZip();
      } else {
        exportLinksCsv();
      }
    }
    if (dom.btnDownload) dom.btnDownload.addEventListener('click', handlePrimaryExport);
    if (dom.mobDownload) dom.mobDownload.addEventListener('click', handlePrimaryExport);
    if (dom.topMobDownload) dom.topMobDownload.addEventListener('click', handlePrimaryExport);

    if (dom.btnCopyAllLinks) {
      dom.btnCopyAllLinks.addEventListener('click', function () {
        var vis = getVisibleLinks();
        var items = [];
        for (var i = 0; i < vis.length; i++) {
          if (!vis[i].isBlocked) items.push(vis[i].value);
        }
        if (!items.length) return;
        copyTextToClipboard(items.join('\n'));
      });
    }
    if (dom.btnExportTxt) dom.btnExportTxt.addEventListener('click', exportLinksTxt);
    if (dom.btnExportCsv) dom.btnExportCsv.addEventListener('click', exportLinksCsv);

    // Mobile Sheet Toggle
    if (dom.btnDockToggle && dom.dock) {
      dom.btnDockToggle.addEventListener('click', function () {
        var open = dom.dock.classList.toggle('is-sheet-open');
        dom.btnDockToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
    if (dom.btnSheetClose && dom.dock) {
      dom.btnSheetClose.addEventListener('click', function () {
        dom.dock.classList.remove('is-sheet-open');
        if (dom.btnDockToggle) dom.btnDockToggle.setAttribute('aria-expanded', 'false');
      });
    }

    // Modal Preview + 500% Zoom + Cursor-Anchored Mouse Wheel Zoom
    if (dom.btnModalClose) dom.btnModalClose.addEventListener('click', closePreviewModal);
    if (dom.modal) {
      dom.modal.addEventListener('click', function (e) {
        if (e.target === dom.modal) closePreviewModal();
      });
    }
    if (dom.btnModalPrev) dom.btnModalPrev.addEventListener('click', function () { stepModal(-1); });
    if (dom.btnModalNext) dom.btnModalNext.addEventListener('click', function () { stepModal(1); });
    if (dom.btnModalDownload) {
      dom.btnModalDownload.addEventListener('click', function () {
        var info = getModalListAndIndex();
        if (info.idx >= 0) downloadSingleImage(info.list[info.idx], info.idx + 1);
      });
    }
    if (dom.btnModalZoomOut) {
      dom.btnModalZoomOut.addEventListener('click', function () {
        if (state.modalAssetId === null) return;
        setModalZoom('custom', Math.max(0.75, state.modalZoom - 0.25));
      });
    }
    if (dom.btnModalZoomFit) {
      dom.btnModalZoomFit.addEventListener('click', function () {
        if (state.modalAssetId === null) return;
        setModalZoom('fit', 1);
      });
    }
    if (dom.btnModalZoomIn) {
      dom.btnModalZoomIn.addEventListener('click', function () {
        if (state.modalAssetId === null) return;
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
      if (dom.modal && dom.modal.classList.contains('is-open')) layoutModalStage();
    });

    // Physical Keyboard Shortcuts via e.code
    document.addEventListener('keydown', function (e) {
      var modalOpen = dom.modal && dom.modal.classList.contains('is-open');
      if (modalOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          closePreviewModal();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          stepModal(-1);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          stepModal(1);
        } else if (e.code === 'Equal' || e.code === 'NumpadAdd') {
          e.preventDefault();
          setModalZoom('custom', Math.min(5.0, (state.modalZoomMode === 'fit' ? 1 : state.modalZoom) + 0.25));
        } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          setModalZoom('custom', Math.max(0.75, (state.modalZoomMode === 'fit' ? 1 : state.modalZoom) - 0.25));
        } else if (e.code === 'Digit0' || e.code === 'Numpad0') {
          e.preventDefault();
          setModalZoom('fit', 1);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        handlePrimaryExport();
      }
    });

    window.addEventListener('imgsfix:langchange', function () {
      refreshUI();
      if (dom.modal && dom.modal.classList.contains('is-open')) updateModalZoomControls();
    });

    window.addEventListener('beforeunload', clearWorkspace);
  }

  bindEvents();
  refreshUI();
})();
