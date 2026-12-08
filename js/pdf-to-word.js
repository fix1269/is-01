import { Document, Packer, Paragraph, TextRun, ImageRun, HeadingLevel, AlignmentType, PageBreak } from 'docx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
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

  var MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB client workspace limit
  var MAX_CANVAS_DIM = 12000;
  var MAX_CANVAS_PIXELS = 48000000;
  var MAX_HISTORY = 40;
  var THUMB_TARGET_WIDTHS = { sm: 170, md: 230, lg: 320 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_ptw_zoom';
  var OCR_REL_URL = 'image-to-text.html';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  /* ----- Shared API, PDF.js Offline Options & Security Helpers ----- */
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
    var base = String(raw || fallback || 'converted-word')
      .replace(/\.(docx|pdf|zip)$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'converted-word';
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
        uint8[i] === 0x25 && // %
        uint8[i + 1] === 0x50 && // P
        uint8[i + 2] === 0x44 && // D
        uint8[i + 3] === 0x46 && // F
        uint8[i + 4] === 0x2D    // -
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

  function zeroCanvas(canvas) {
    if (!canvas) return;
    try {
      var ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.width = 0;
      canvas.height = 0;
    } catch (_e) {}
  }

  function clampCanvasSize(w, h) {
    var cw = Math.max(1, Math.round(w));
    var ch = Math.max(1, Math.round(h));
    if (cw > MAX_CANVAS_DIM || ch > MAX_CANVAS_DIM) {
      var s = Math.min(MAX_CANVAS_DIM / cw, MAX_CANVAS_DIM / ch);
      cw = Math.max(1, Math.floor(cw * s));
      ch = Math.max(1, Math.floor(ch * s));
    }
    if (cw * ch > MAX_CANVAS_PIXELS) {
      var ps = Math.sqrt(MAX_CANVAS_PIXELS / (cw * ch));
      cw = Math.max(1, Math.floor(cw * ps));
      ch = Math.max(1, Math.floor(ch * ps));
    }
    return { width: cw, height: ch };
  }

  /* ----- Arabic & Bilingual PDF Text Extraction Engine ----- */
  var RE_ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
  var RE_LATIN = /[A-Za-z]/;
  var RE_LIST_PREFIX = /^[•▪◦]\s*/;

  function normalizeExtractedString(str) {
    var raw = String(str || '')
      .replace(/[\u2022\u25CF\u25CB\u25AA\u25AB\u25A0\u25C6\uF0B7\uF0A7]/g, '• ');
    try {
      if (typeof raw.normalize === 'function') raw = raw.normalize('NFKC');
    } catch (_e) {}
    return raw
      .replace(/[\u0009\u000A\u000D]/g, ' ')
      .replace(/[\u0000-\u001F\u007F\u00AD\uFFFD\uE000-\uF8FF]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\uFDF2/g, 'الله')
      .replace(/هللا/g, 'الله')
      .replace(/اأ/g, 'الأ')
      .replace(/اإ/g, 'الإ')
      .replace(/اآ/g, 'الآ');
  }

  function countDirChars(str) {
    var ar = 0;
    var en = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      if (RE_ARABIC.test(ch)) ar++;
      else if (RE_LATIN.test(ch)) en++;
    }
    return { ar: ar, en: en };
  }

  function detectTextDirection(str) {
    var counts = countDirChars(str);
    if (counts.ar === 0 && counts.en === 0) return 'ltr';
    return counts.ar >= counts.en ? 'rtl' : 'ltr';
  }

  function resolveEffectiveDir(blockDirHint) {
    if (state.textDirection === 'rtl') return 'rtl';
    if (state.textDirection === 'ltr') return 'ltr';
    return blockDirHint === 'rtl' ? 'rtl' : 'ltr';
  }

  function isLineBold(runs) {
    var totalChars = 0;
    var boldChars = 0;
    for (var i = 0; i < runs.length; i++) {
      var len = runs[i].text.trim().length;
      if (!len) continue;
      totalChars += len;
      if (runs[i].bold) boldChars += len;
    }
    return totalChars > 0 && boldChars >= totalChars * 0.72;
  }

  function joinLineRuns(sortedRuns, dir) {
    if (!sortedRuns.length) return '';
    var ordered = sortedRuns.slice();

    if (dir === 'rtl') {
      // Visual X descending for Arabic words right-to-left, while keeping multi-run pure-LTR chunks left-to-right
      ordered.sort(function (a, b) {
        return b.x - a.x;
      });
      var fixed = [];
      var i = 0;
      while (i < ordered.length) {
        if (!RE_ARABIC.test(ordered[i].text) && RE_LATIN.test(ordered[i].text)) {
          var j = i;
          while (j < ordered.length && !RE_ARABIC.test(ordered[j].text) && (RE_LATIN.test(ordered[j].text) || /^[\d.,:/%\-()\s]+$/.test(ordered[j].text))) {
            j++;
          }
          var sub = ordered.slice(i, j).sort(function (a, b) { return a.x - b.x; });
          for (var k = 0; k < sub.length; k++) fixed.push(sub[k]);
          i = j;
        } else {
          fixed.push(ordered[i]);
          i++;
        }
      }
      ordered = fixed;
    } else {
      ordered.sort(function (a, b) {
        return a.x - b.x;
      });
    }

    var out = '';
    for (var r = 0; r < ordered.length; r++) {
      var chunk = ordered[r].text;
      if (!chunk) continue;
      if (!out) {
        out = chunk;
        continue;
      }
      var prev = ordered[r - 1];
      var gap = dir === 'rtl'
        ? (prev.x - (ordered[r].x + ordered[r].w))
        : (ordered[r].x - (prev.x + prev.w));
      var fontSize = Math.max(8, ordered[r].fontSize || prev.fontSize || 11);
      var needsSpace =
        gap > fontSize * 0.16 &&
        !/\s$/.test(out) &&
        !/^\s/.test(chunk);
      if (needsSpace) out += ' ';
      out += chunk;
    }

    return out.replace(/[ \t]{2,}/g, ' ').trim();
  }

  function computeMedianFontSize(lines) {
    var buckets = Object.create(null);
    var totalWeight = 0;
    for (var i = 0; i < lines.length; i++) {
      var weight = lines[i].text.length;
      if (!weight) continue;
      var sz = Math.round(lines[i].fontSize * 2) / 2;
      buckets[sz] = (buckets[sz] || 0) + weight;
      totalWeight += weight;
    }
    var entries = [];
    for (var key in buckets) {
      entries.push({ size: Number(key), weight: buckets[key] });
    }
    if (!entries.length) return 11;
    entries.sort(function (a, b) { return a.size - b.size; });
    var half = totalWeight / 2;
    var acc = 0;
    for (var j = 0; j < entries.length; j++) {
      acc += entries[j].weight;
      if (acc >= half) return entries[j].size;
    }
    return entries[0].size;
  }

  /* ----- Embedded PDF Image Extraction Engine (Operator List + CTM) ----- */
  var SAFE_OPS = pdfjsLib.OPS || {};

  function resolvePdfObjSafe(page, objId) {
    return new Promise(function (resolve) {
      var store = String(objId).indexOf('g_') === 0 ? page.commonObjs : page.objs;
      var settled = false;
      var timer = window.setTimeout(function () {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 3500);

      try {
        if (typeof store.has === 'function' && store.has(objId)) {
          settled = true;
          window.clearTimeout(timer);
          resolve(store.get(objId));
          return;
        }
        store.get(objId, function (val) {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(val || null);
          }
        }, function () {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(null);
          }
        });
      } catch (_e) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(null);
        }
      }
    });
  }

  function mulPdfMatrix(m1, m2) {
    return [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
    ];
  }

  function decodePdfImageToPngBytes(imgObj) {
    return new Promise(function (resolve) {
      if (!imgObj || !imgObj.width || !imgObj.height) {
        resolve(null);
        return;
      }
      var srcW = Math.floor(imgObj.width);
      var srcH = Math.floor(imgObj.height);
      if (srcW < 24 || srcH < 24 || srcW > MAX_CANVAS_DIM || srcH > MAX_CANVAS_DIM || (srcW * srcH) > MAX_CANVAS_PIXELS) {
        resolve(null);
        return;
      }

      var rawCanvas = document.createElement('canvas');
      rawCanvas.width = srcW;
      rawCanvas.height = srcH;
      var rawCtx = rawCanvas.getContext('2d');
      if (!rawCtx) {
        zeroCanvas(rawCanvas);
        resolve(null);
        return;
      }

      var outCanvas = null;
      try {
        if (imgObj.bitmap) {
          rawCtx.drawImage(imgObj.bitmap, 0, 0, srcW, srcH);
        } else if (imgObj.data) {
          var src = imgObj.data;
          var kind = imgObj.kind;
          var pxCount = srcW * srcH;
          var rgba = rawCtx.createImageData(srcW, srcH);
          var dest = rgba.data;

          if (kind === pdfjsLib.ImageKind.GRAYSCALE_1BPP) {
            var stride = Math.ceil(srcW / 8);
            for (var gy = 0; gy < srcH; gy++) {
              var rowOff = gy * stride;
              for (var gx = 0; gx < srcW; gx++) {
                var bVal = src[rowOff + (gx >> 3)] || 0;
                var px = (bVal & (128 >> (gx & 7))) ? 255 : 0;
                var o4 = (gy * srcW + gx) * 4;
                dest[o4] = px;
                dest[o4 + 1] = px;
                dest[o4 + 2] = px;
                dest[o4 + 3] = 255;
              }
            }
          } else if (kind === pdfjsLib.ImageKind.RGB_24BPP) {
            for (var p = 0; p < pxCount; p++) {
              var s3 = p * 3;
              var d4 = p * 4;
              dest[d4] = src[s3] || 0;
              dest[d4 + 1] = src[s3 + 1] || 0;
              dest[d4 + 2] = src[s3 + 2] || 0;
              dest[d4 + 3] = 255;
            }
          } else {
            var limit = Math.min(dest.length, src.length);
            for (var c = 0; c < limit; c++) dest[c] = src[c];
          }
          rawCtx.putImageData(rgba, 0, 0);
        } else {
          zeroCanvas(rawCanvas);
          resolve(null);
          return;
        }

        // Scale down oversized photos cleanly to max 1100px wide for compact Word export
        var targetW = srcW;
        var targetH = srcH;
        if (targetW > 1100 || targetH > 1100) {
          var scale = Math.min(1100 / targetW, 1100 / targetH);
          targetW = Math.max(1, Math.round(targetW * scale));
          targetH = Math.max(1, Math.round(targetH * scale));
        }

        var encodeCanvas = rawCanvas;
        if (targetW !== srcW || targetH !== srcH) {
          outCanvas = document.createElement('canvas');
          outCanvas.width = targetW;
          outCanvas.height = targetH;
          var outCtx = outCanvas.getContext('2d');
          if (outCtx) {
            outCtx.drawImage(rawCanvas, 0, 0, targetW, targetH);
            encodeCanvas = outCanvas;
          }
        }

        encodeCanvas.toBlob(async function (blob) {
          zeroCanvas(rawCanvas);
          if (outCanvas) zeroCanvas(outCanvas);
          if (!blob) {
            resolve(null);
            return;
          }
          try {
            var arrBuf = await blob.arrayBuffer();
            var bytes = new Uint8Array(arrBuf);
            var url = URL.createObjectURL(blob);
            resolve({
              bytes: bytes,
              objectUrl: url,
              width: targetW,
              height: targetH
            });
          } catch (_e) {
            resolve(null);
          }
        }, 'image/png');
      } catch (_err) {
        zeroCanvas(rawCanvas);
        if (outCanvas) zeroCanvas(outCanvas);
        resolve(null);
      }
    });
  }

  async function extractPageImages(pdfPage, pageHeight, urlRegistry) {
    var images = [];
    try {
      var opList = await pdfPage.getOperatorList();
      var fnArr = opList && opList.fnArray ? opList.fnArray : [];
      var argsArr = opList && opList.argsArray ? opList.argsArray : [];
      var ctm = [1, 0, 0, 1, 0, 0];
      var ctmStack = [];
      var seenPageObjIds = Object.create(null);

      for (var i = 0; i < fnArr.length; i++) {
        var op = fnArr[i];
        var args = argsArr[i];

        if (op === SAFE_OPS.save) {
          ctmStack.push(ctm.slice());
        } else if (op === SAFE_OPS.restore) {
          if (ctmStack.length) ctm = ctmStack.pop();
        } else if (op === SAFE_OPS.transform && Array.isArray(args) && args.length >= 6) {
          ctm = mulPdfMatrix(ctm, args);
        } else if (op === SAFE_OPS.paintImageXObject || op === SAFE_OPS.paintImageXObjectRepeat) {
          var objId = args && args[0];
          if (!objId || seenPageObjIds[objId]) continue;
          seenPageObjIds[objId] = true;
          var drawnW = Math.hypot(ctm[0], ctm[1]);
          var drawnH = Math.hypot(ctm[2], ctm[3]);
          if (drawnW < 18 || drawnH < 18) continue;

          var imgData = await resolvePdfObjSafe(pdfPage, objId);
          var decoded = await decodePdfImageToPngBytes(imgData);
          if (decoded) {
            if (Array.isArray(urlRegistry)) urlRegistry.push(decoded.objectUrl);
            var yTop = Math.min(pageHeight || 842, Math.max(0, ctm[5] + Math.max(0, ctm[3])));
            images.push({
              kind: 'image',
              text: '',
              dir: 'ltr',
              y: yTop,
              bytes: decoded.bytes,
              objectUrl: decoded.objectUrl,
              width: decoded.width,
              height: decoded.height,
              drawPtsW: drawnW,
              drawPtsH: drawnH
            });
          }
        } else if (op === SAFE_OPS.paintInlineImageXObject || op === SAFE_OPS.paintInlineImageXObjectGroup) {
          var inlineObj = args && args[0];
          if (!inlineObj) continue;
          var drawnIW = Math.hypot(ctm[0], ctm[1]);
          var drawnIH = Math.hypot(ctm[2], ctm[3]);
          if (drawnIW < 18 || drawnIH < 18) continue;

          var decInline = await decodePdfImageToPngBytes(inlineObj);
          if (decInline) {
            if (Array.isArray(urlRegistry)) urlRegistry.push(decInline.objectUrl);
            var yInlineTop = Math.min(pageHeight || 842, Math.max(0, ctm[5] + Math.max(0, ctm[3])));
            images.push({
              kind: 'image',
              text: '',
              dir: 'ltr',
              y: yInlineTop,
              bytes: decInline.bytes,
              objectUrl: decInline.objectUrl,
              width: decInline.width,
              height: decInline.height,
              drawPtsW: drawnIW,
              drawPtsH: drawnIH
            });
          }
        }
      }
    } catch (_e) {}
    return images;
  }

  function isStandalonePageNumberText(text, band) {
    var t = String(text || '').trim();
    if (!t || t.length > 40) return false;
    if (/^[-–—\[\(]?\s*(?:Page|Pg\.?|P\.?)\s*\d+(?:\s*(?:of|\/)\s*\d+)?\s*[-–—\]\)]?$/i.test(t)) return true;
    if (/^[-–—\[\(]?\s*(?:صفحة|ص\.?)\s*[٠-٩0-9]+(?:\s*(?:من|\/)\s*[٠-٩0-9]+)?\s*[-–—\]\)]?$/i.test(t)) return true;
    if (/^[-–—\[\(]\s*[٠-٩0-9]{1,4}\s*[-–—\]\)]$/.test(t)) return true;
    if ((band === 'top' || band === 'bottom') && /^[٠-٩0-9]{1,4}(?:\s*\/\s*[٠-٩0-9]{1,4})?$/.test(t)) return true;
    return false;
  }

  function normalizeHeaderFooterKey(text) {
    return normalizeDigits(String(text || ''))
      .replace(/\d+/g, '#')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function markRepeatedHeadersFooters() {
    for (var f = 0; f < state.fileOrder.length; f++) {
      var rec = state.files[state.fileOrder[f]];
      if (!rec || !Array.isArray(rec.allPageDescriptors)) continue;
      var pageList = rec.allPageDescriptors;
      var topCounts = Object.create(null);
      var botCounts = Object.create(null);

      for (var p = 0; p < pageList.length; p++) {
        var pg = pageList[p];
        var seenTop = Object.create(null);
        var seenBot = Object.create(null);
        for (var b = 0; b < pg.blocks.length; b++) {
          var blk = pg.blocks[b];
          if (blk.kind === 'image') continue;
          blk.isHeaderFooter = Boolean(blk.isStandalonePageNum);
          if (!blk.text || blk.text.length > 140) continue;
          if (blk.band === 'top') {
            var tk = normalizeHeaderFooterKey(blk.text);
            if (tk && !seenTop[tk]) {
              seenTop[tk] = true;
              topCounts[tk] = (topCounts[tk] || 0) + 1;
            }
          } else if (blk.band === 'bottom') {
            var bk = normalizeHeaderFooterKey(blk.text);
            if (bk && !seenBot[bk]) {
              seenBot[bk] = true;
              botCounts[bk] = (botCounts[bk] || 0) + 1;
            }
          }
        }
      }

      if (pageList.length >= 2) {
        for (var p2 = 0; p2 < pageList.length; p2++) {
          var pg2 = pageList[p2];
          for (var b2 = 0; b2 < pg2.blocks.length; b2++) {
            var blk2 = pg2.blocks[b2];
            if (blk2.kind === 'image' || !blk2.text || blk2.text.length > 140) continue;
            var key2 = normalizeHeaderFooterKey(blk2.text);
            if (!key2) continue;
            if (blk2.band === 'top' && (topCounts[key2] || 0) >= 2) {
              blk2.isHeaderFooter = true;
            } else if (blk2.band === 'bottom' && (botCounts[key2] || 0) >= 2) {
              blk2.isHeaderFooter = true;
            }
          }
        }
      }
    }
  }

  function buildLinesFromRunSubset(subRuns) {
    if (!subRuns || !subRuns.length) return [];
    var sorted = subRuns.slice().sort(function (a, b) { return b.y - a.y; });
    var lineGroups = [];
    for (var r = 0; r < sorted.length; r++) {
      var run = sorted[r];
      var placed = false;
      for (var g = lineGroups.length - 1; g >= Math.max(0, lineGroups.length - 4); g--) {
        var grp = lineGroups[g];
        var tol = Math.max(3.5, Math.min(grp.fontSize, run.fontSize) * 0.48);
        if (Math.abs(grp.y - run.y) <= tol) {
          grp.runs.push(run);
          grp.fontSize = Math.max(grp.fontSize, run.fontSize);
          placed = true;
          break;
        }
      }
      if (!placed) {
        lineGroups.push({
          y: run.y,
          fontSize: run.fontSize,
          runs: [run]
        });
      }
    }
    lineGroups.sort(function (a, b) { return b.y - a.y; });

    var lines = [];
    for (var l = 0; l < lineGroups.length; l++) {
      var lg = lineGroups[l];
      var rawCombined = '';
      var minX = Infinity;
      var maxX = -Infinity;
      var weightedFont = 0;
      var fontWeightChars = 0;

      for (var x = 0; x < lg.runs.length; x++) {
        rawCombined += lg.runs[x].text;
        minX = Math.min(minX, lg.runs[x].x);
        maxX = Math.max(maxX, lg.runs[x].x + lg.runs[x].w);
        var cLen = lg.runs[x].text.trim().length;
        weightedFont += lg.runs[x].fontSize * Math.max(1, cLen);
        fontWeightChars += Math.max(1, cLen);
      }

      var lineDir = detectTextDirection(rawCombined);
      var joined = joinLineRuns(lg.runs, lineDir);
      if (!joined) continue;

      lines.push({
        text: joined,
        y: lg.y,
        minX: minX,
        maxX: maxX,
        width: Math.max(0, maxX - minX),
        fontSize: fontWeightChars > 0 ? weightedFont / fontWeightChars : lg.fontSize,
        bold: isLineBold(lg.runs),
        dir: lineDir
      });
    }
    return lines;
  }

  function detectTwoColumnRegion(runs, pgW, pgH) {
    if (!runs || runs.length < 8 || pgW < 220) return null;
    var bestSplit = null;
    var bestScore = 0;
    var halfGap = Math.max(10, pgW * 0.018);
    var step = Math.max(6, Math.round(pgW / 56));

    for (var candX = Math.round(pgW * 0.34); candX <= Math.round(pgW * 0.66); candX += step) {
      var bands = Object.create(null);
      for (var i = 0; i < runs.length; i++) {
        var r = runs[i];
        var bKey = Math.round(r.y / 14);
        if (!bands[bKey]) {
          bands[bKey] = { y: r.y, spansSplit: false, leftLen: 0, rightLen: 0 };
        }
        var b = bands[bKey];
        var rx1 = r.x;
        var rx2 = r.x + Math.max(2, r.w);
        if (rx1 < candX - halfGap * 0.45 && rx2 > candX + halfGap * 0.45) {
          b.spansSplit = true;
        } else if (rx2 <= candX - halfGap * 0.35) {
          b.leftLen += r.text.trim().length;
        } else if (rx1 >= candX + halfGap * 0.35) {
          b.rightLen += r.text.trim().length;
        } else {
          b.spansSplit = true;
        }
      }

      var leftOnlyBands = 0;
      var rightOnlyBands = 0;
      var dualCleanBands = 0;
      var leftChars = 0;
      var rightChars = 0;
      var spanBands = 0;
      var colMinY = Infinity;
      var colMaxY = -Infinity;

      for (var k in bands) {
        var info = bands[k];
        if (info.spansSplit) {
          spanBands++;
          continue;
        }
        if (info.leftLen > 0) { leftOnlyBands++; leftChars += info.leftLen; }
        if (info.rightLen > 0) { rightOnlyBands++; rightChars += info.rightLen; }
        if (info.leftLen > 0 && info.rightLen > 0) {
          dualCleanBands++;
          colMinY = Math.min(colMinY, info.y);
          colMaxY = Math.max(colMaxY, info.y);
        }
      }

      var vertSpan = colMaxY > colMinY ? (colMaxY - colMinY) : 0;
      if (
        dualCleanBands >= 3 &&
        leftOnlyBands >= 3 &&
        rightOnlyBands >= 3 &&
        leftChars >= 36 &&
        rightChars >= 36 &&
        vertSpan >= pgH * 0.14
      ) {
        var score = dualCleanBands * 4 + (leftOnlyBands + rightOnlyBands) - spanBands;
        if (score > bestScore) {
          bestScore = score;
          bestSplit = {
            splitX: candX,
            minY: colMinY - 12,
            maxY: colMaxY + 12
          };
        }
      }
    }
    return bestSplit;
  }

  function appendLinesAsFlowBlocks(lines, bodySize, pageWidth, pageHeight, outBlocks, sortWeightBase) {
    if (!lines || !lines.length) return;
    var classified = [];
    var estColW = Math.max(150, (pageWidth || 595) * 0.68);
    for (var c = 0; c < lines.length; c++) {
      var ln = lines[c];
      var prevGap = c > 0 ? Math.max(0, lines[c - 1].y - ln.y) : bodySize * 1.4;
      var kind = 'p';
      var finalText = ln.text;

      if (RE_LIST_PREFIX.test(finalText)) {
        kind = 'list';
        finalText = finalText.replace(RE_LIST_PREFIX, '').trim();
      } else if (ln.fontSize >= bodySize * 1.45 && finalText.length <= 120) {
        kind = 'h1';
      } else if (ln.fontSize >= bodySize * 1.24 && finalText.length <= 140) {
        kind = 'h2';
      } else if ((ln.fontSize >= bodySize * 1.12 || (ln.bold && prevGap > bodySize * 0.55)) && finalText.length <= 100 && !/[.!؟]$/.test(finalText)) {
        kind = 'h3';
      }

      if (!finalText) continue;
      var band = 'body';
      if (ln.y >= pageHeight * 0.88) band = 'top';
      else if (ln.y <= pageHeight * 0.12) band = 'bottom';

      classified.push({
        kind: kind,
        text: finalText,
        dir: ln.dir,
        y: ln.y,
        width: ln.width,
        fontSize: ln.fontSize,
        bold: ln.bold,
        band: band,
        isStandalonePageNum: isStandalonePageNumberText(finalText, band)
      });
    }

    var localBlocks = [];
    for (var b = 0; b < classified.length; b++) {
      var item = classified[b];
      var prevBlock = localBlocks.length ? localBlocks[localBlocks.length - 1] : null;
      if (
        item.kind === 'p' &&
        prevBlock &&
        prevBlock.kind === 'p' &&
        prevBlock.dir === item.dir &&
        prevBlock.band === item.band &&
        !prevBlock.isStandalonePageNum &&
        !item.isStandalonePageNum &&
        (prevBlock._lastY - item.y) <= Math.max(bodySize * 1.75, 22) &&
        !(prevBlock._lastWidth < estColW * 0.58 && /[.!?؟:»"')\]…]$/.test(prevBlock.text))
      ) {
        if (/[A-Za-z]-$/.test(prevBlock.text) && /^[a-z]/.test(item.text)) {
          prevBlock.text = prevBlock.text.slice(0, -1) + item.text;
        } else {
          prevBlock.text += ' ' + item.text;
        }
        prevBlock._lastY = item.y;
        prevBlock._lastWidth = item.width;
      } else {
        localBlocks.push({
          kind: item.kind,
          text: item.text,
          dir: item.dir,
          bold: item.bold,
          band: item.band,
          isStandalonePageNum: item.isStandalonePageNum,
          isHeaderFooter: item.isStandalonePageNum,
          manualBreakBefore: false,
          y: item.y,
          _orderY: sortWeightBase !== undefined ? sortWeightBase : item.y,
          _seq: b,
          _lastY: item.y,
          _lastWidth: item.width
        });
      }
    }

    for (var ob = 0; ob < localBlocks.length; ob++) {
      outBlocks.push(localBlocks[ob]);
    }
  }

  async function extractPageStructure(pdfPage, pageWidth, pageHeight, urlRegistry) {
    var content = await pdfPage.getTextContent({ includeMarkedContent: false });
    var styles = (content && content.styles) ? content.styles : {};
    var items = (content && Array.isArray(content.items)) ? content.items : [];
    var runs = [];

    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || typeof it.str !== 'string') continue;
      var text = normalizeExtractedString(it.str);
      if (!text.trim()) continue;
      var tx = Array.isArray(it.transform) ? it.transform : [11, 0, 0, 11, 0, 0];
      var fontSize = Math.hypot(tx[0] || 0, tx[1] || 0) || Math.abs(it.height) || 11;
      var styleObj = styles[it.fontName] || null;
      var fontFamily = (styleObj && styleObj.fontFamily ? styleObj.fontFamily : '') + ' ' + (it.fontName || '');
      var bold = /bold|black|heavy|semibold|demi|medi/i.test(fontFamily);
      var w = Math.max(0, Number(it.width) || 0);
      runs.push({
        text: text,
        x: Number(tx[4]) || 0,
        y: Number(tx[5]) || 0,
        w: w,
        fontSize: fontSize,
        bold: bold
      });
    }

    var flowBlocks = [];
    var totalAr = 0;
    var totalEn = 0;
    var charCount = 0;

    if (runs.length) {
      var allLinesForStats = buildLinesFromRunSubset(runs);
      for (var sIdx = 0; sIdx < allLinesForStats.length; sIdx++) {
        var cCounts = countDirChars(allLinesForStats[sIdx].text);
        totalAr += cCounts.ar;
        totalEn += cCounts.en;
        charCount += allLinesForStats[sIdx].text.replace(/\s+/g, '').length;
      }

      var bodySize = computeMedianFontSize(allLinesForStats);
      var colSplit = detectTwoColumnRegion(runs, pageWidth || 595, pageHeight || 842);

      if (colSplit) {
        var topRuns = [];
        var leftRuns = [];
        var rightRuns = [];
        var botRuns = [];

        for (var rIdx = 0; rIdx < runs.length; rIdx++) {
          var rObj = runs[rIdx];
          if (rObj.y > colSplit.maxY) {
            topRuns.push(rObj);
          } else if (rObj.y < colSplit.minY) {
            botRuns.push(rObj);
          } else {
            var cx = rObj.x + (rObj.w / 2);
            if (cx < colSplit.splitX) leftRuns.push(rObj);
            else rightRuns.push(rObj);
          }
        }

        var topLines = buildLinesFromRunSubset(topRuns);
        var leftLines = buildLinesFromRunSubset(leftRuns);
        var rightLines = buildLinesFromRunSubset(rightRuns);
        var botLines = buildLinesFromRunSubset(botRuns);

        var regionDir = resolveEffectiveDir(totalAr >= totalEn && totalAr > 0 ? 'rtl' : 'ltr');
        var halfPageW = (pageWidth || 595) * 0.48;

        appendLinesAsFlowBlocks(topLines, bodySize, pageWidth, pageHeight, flowBlocks, undefined);
        if (regionDir === 'rtl') {
          appendLinesAsFlowBlocks(rightLines, bodySize, halfPageW, pageHeight, flowBlocks, colSplit.maxY - 1);
          appendLinesAsFlowBlocks(leftLines, bodySize, halfPageW, pageHeight, flowBlocks, colSplit.maxY - 2);
        } else {
          appendLinesAsFlowBlocks(leftLines, bodySize, halfPageW, pageHeight, flowBlocks, colSplit.maxY - 1);
          appendLinesAsFlowBlocks(rightLines, bodySize, halfPageW, pageHeight, flowBlocks, colSplit.maxY - 2);
        }
        appendLinesAsFlowBlocks(botLines, bodySize, pageWidth, pageHeight, flowBlocks, undefined);
      } else {
        appendLinesAsFlowBlocks(allLinesForStats, bodySize, pageWidth, pageHeight, flowBlocks, undefined);
      }
    }

    // Extract embedded raster images and merge them cleanly in top-to-bottom Y order
    var pageImages = await extractPageImages(pdfPage, pageHeight, urlRegistry);
    for (var im = 0; im < pageImages.length; im++) {
      pageImages[im]._orderY = pageImages[im].y;
      pageImages[im]._seq = 1000 + im;
      pageImages[im].manualBreakBefore = false;
      flowBlocks.push(pageImages[im]);
    }
    flowBlocks.sort(function (a, b) {
      var dy = (b._orderY || 0) - (a._orderY || 0);
      if (Math.abs(dy) > 0.01) return dy;
      return (a._seq || 0) - (b._seq || 0);
    });

    for (var m = 0; m < flowBlocks.length; m++) {
      delete flowBlocks[m]._lastY;
      delete flowBlocks[m]._lastWidth;
      delete flowBlocks[m]._orderY;
      delete flowBlocks[m]._seq;
      delete flowBlocks[m].y;
    }

    return {
      blocks: flowBlocks,
      charCount: charCount,
      imageCount: pageImages.length,
      pageDir: totalAr >= totalEn && totalAr > 0 ? 'rtl' : 'ltr'
    };
  }

  /* ----- Workspace DOM References ----- */
  var els = {
    fileInput: document.getElementById('ptwFileInput'),
    btnAddFiles: document.getElementById('btnPtwAddFiles'),
    btnInlineAdd: document.getElementById('btnPtwInlineAdd'),
    btnSampleTop: document.getElementById('btnPtwSampleTop'),
    btnSampleDrop: document.getElementById('btnPtwSampleDrop'),
    btnUndo: document.getElementById('btnPtwUndo'),
    btnRedo: document.getElementById('btnPtwRedo'),
    btnRestore: document.getElementById('btnPtwRestore'),
    btnClearAll: document.getElementById('btnPtwClearAll'),
    btnSelAll: document.getElementById('btnPtwSelAll'),
    btnSelOdd: document.getElementById('btnPtwSelOdd'),
    btnSelEven: document.getElementById('btnPtwSelEven'),
    btnDeselAll: document.getElementById('btnPtwDeselAll'),
    btnDelSel: document.getElementById('btnPtwDelSel'),
    btnDelOdd: document.getElementById('btnPtwDelOdd'),
    btnDelEven: document.getElementById('btnPtwDelEven'),
    btnReverseOrder: document.getElementById('btnPtwReverseOrder'),
    btnRestoreOrder: document.getElementById('btnPtwRestoreOrder'),
    metaStats: document.getElementById('ptwMetaStats'),
    viewSwitch: document.getElementById('ptwViewSwitch'),
    zoomSwitch: document.getElementById('ptwZoomSwitch'),
    noticeBanner: document.getElementById('ptwNoticeBanner'),
    noticeBody: document.getElementById('ptwNoticeBody'),
    btnCloseNotice: document.getElementById('btnPtwCloseNotice'),
    docStrip: document.getElementById('ptwDocStrip'),
    stageDrop: document.getElementById('ptwStageDrop'),
    stageProgress: document.getElementById('ptwStageProgress'),
    stageProgFile: document.getElementById('ptwStageProgFile'),
    btnStageCancel: document.getElementById('btnPtwStageCancel'),
    stageProgFill: document.getElementById('ptwStageProgFill'),
    stageProgSub: document.getElementById('ptwStageProgSub'),
    dropzone: document.getElementById('ptwDropzone'),
    dropCard: document.getElementById('ptwDropCard'),
    gridScroll: document.getElementById('ptwGridScroll'),
    pageGrid: document.getElementById('ptwPageGrid'),
    wordScroll: document.getElementById('ptwWordScroll'),
    dock: document.getElementById('ptwDock'),
    dockBody: document.getElementById('ptwDockBody'),
    btnDockToggle: document.getElementById('btnPtwDockToggle'),
    btnSheetClose: document.getElementById('btnPtwSheetClose'),
    btnTopMobExport: document.getElementById('btnPtwTopMobExport'),
    fileCountMeta: document.getElementById('ptwFileCountMeta'),
    fileList: document.getElementById('ptwFileList'),
    inpRange: document.getElementById('inpPtwRange'),
    btnClearRange: document.getElementById('btnPtwClearRange'),
    rangeHint: document.getElementById('ptwRangeHint'),
    modeSwitch: document.getElementById('ptwModeSwitch'),
    dirSwitch: document.getElementById('ptwDirSwitch'),
    chkIncludeImages: document.getElementById('chkPtwIncludeImages'),
    chkFilterHeaders: document.getElementById('chkPtwFilterHeaders'),
    batchModeBox: document.getElementById('ptwBatchModeBox'),
    batchSwitch: document.getElementById('ptwBatchSwitch'),
    inpOutName: document.getElementById('inpPtwOutName'),
    outSuffix: document.getElementById('ptwOutSuffix'),
    progressBox: document.getElementById('ptwProgressBox'),
    progressText: document.getElementById('ptwProgressText'),
    btnCancel: document.getElementById('btnPtwCancel'),
    progressFill: document.getElementById('ptwProgressFill'),
    btnExport: document.getElementById('btnPtwExport'),
    ctaLabel: document.getElementById('ptwCtaLabel'),
    btnMobAdd: document.getElementById('btnPtwMobAdd'),
    btnMobUndo: document.getElementById('btnPtwMobUndo'),
    btnMobExport: document.getElementById('btnPtwMobExport'),
    previewModal: document.getElementById('ptwPreviewModal'),
    modalTitle: document.getElementById('ptwModalTitle'),
    btnModalZoomOut: document.getElementById('btnPtwModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnPtwModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnPtwModalZoomIn'),
    btnModalClose: document.getElementById('btnPtwModalClose'),
    modalBody: document.getElementById('ptwModalBody'),
    modalStage: document.getElementById('ptwModalStage'),
    modalCanvas: document.getElementById('ptwModalCanvas'),
    btnModalPrev: document.getElementById('btnPtwModalPrev'),
    btnModalNext: document.getElementById('btnPtwModalNext'),
    modalCounter: document.getElementById('ptwModalCounter')
  };

  /* ----- Workspace State ----- */
  var savedZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  var initialZoom = (savedZoom === 'sm' || savedZoom === 'md' || savedZoom === 'lg') ? savedZoom : 'md';

  var state = {
    files: Object.create(null), // fileId -> { id, name, size, color, pageCount, pdfjsDoc, isScanned, allPageDescriptors, extractedUrls }
    fileOrder: [],
    pages: [], // active visible page descriptors { uid, fileId, pageIndex, width, height, blocks, charCount, pageDir }
    activeFilterFileId: 'all',
    zoomLevel: initialZoom,
    viewMode: 'pages', // 'pages' | 'word'
    conversionMode: 'pages', // 'flow' | 'pages'
    textDirection: 'auto', // 'auto' | 'rtl' | 'ltr'
    includeImages: true,
    filterHeadersFooters: true,
    batchMode: 'merge', // 'merge' | 'zip'
    rangeRaw: '',
    isReading: false,
    loadCancelled: false,
    isExporting: false,
    exportCancelled: false,
    noticeDismissed: false,
    customNotice: null, // { type: 'err'|'warn', message: string }
    history: [],
    historyIdx: -1,
    selectedUids: new Set(),
    nextFileNum: 1,
    nextLoadSeq: 1,
    nextPageNum: 1,
    modalIdx: -1,
    modalZoomFactor: 1.0,
    modalFitDims: { w: 600, h: 800 },
    dragDepth: 0
  };

  var thumbObserver = null;
  var thumbRenderQueue = [];
  var activeThumbJobs = 0;
  var MAX_THUMB_JOBS = 2;

  /* ----- History Snapshots (Undo / Redo / Restore) ----- */
  function clonePagesList(arr) {
    return arr.map(function (p) {
      return {
        uid: p.uid,
        fileId: p.fileId,
        pageIndex: p.pageIndex,
        width: p.width,
        height: p.height,
        noAutoBreakBefore: Boolean(p.noAutoBreakBefore),
        blocks: Array.isArray(p.blocks)
          ? p.blocks.map(function (b) { return Object.assign({}, b); })
          : [],
        charCount: p.charCount,
        pageDir: p.pageDir
      };
    });
  }

  function pushSnapshot() {
    var snap = {
      pages: clonePagesList(state.pages),
      fileOrder: state.fileOrder.slice(),
      selectedUids: Array.from(state.selectedUids)
    };
    if (state.historyIdx < state.history.length - 1) {
      state.history = state.history.slice(0, state.historyIdx + 1);
    }
    state.history.push(snap);
    if (state.history.length > MAX_HISTORY) {
      state.history.shift();
    }
    state.historyIdx = state.history.length - 1;
    updateUndoRedoButtons();
  }

  function applySnapshot(snap) {
    if (!snap) return;
    state.pages = clonePagesList(snap.pages);
    state.fileOrder = snap.fileOrder.slice();
    state.selectedUids = new Set(Array.isArray(snap.selectedUids) ? snap.selectedUids : []);
    if (state.activeFilterFileId !== 'all' && state.fileOrder.indexOf(state.activeFilterFileId) === -1) {
      state.activeFilterFileId = 'all';
    }
    renderAllViews();
  }

  function undo() {
    if (state.historyIdx <= 0 || state.isExporting || state.isReading) return;
    state.historyIdx--;
    applySnapshot(state.history[state.historyIdx]);
    updateUndoRedoButtons();
  }

  function redo() {
    if (state.historyIdx >= state.history.length - 1 || state.isExporting || state.isReading) return;
    state.historyIdx++;
    applySnapshot(state.history[state.historyIdx]);
    updateUndoRedoButtons();
  }

  function countDeletedPages() {
    var activeSet = Object.create(null);
    for (var i = 0; i < state.pages.length; i++) {
      activeSet[state.pages[i].uid] = true;
    }
    var deleted = 0;
    for (var f = 0; f < state.fileOrder.length; f++) {
      var rec = state.files[state.fileOrder[f]];
      if (!rec) continue;
      for (var p = 0; p < rec.allPageDescriptors.length; p++) {
        if (!activeSet[rec.allPageDescriptors[p].uid]) deleted++;
      }
    }
    return deleted;
  }

  function restoreDeletedPages() {
    if (state.isExporting || state.isReading) return;
    var activeByUid = Object.create(null);
    for (var i = 0; i < state.pages.length; i++) {
      activeByUid[state.pages[i].uid] = true;
    }
    var rebuilt = [];
    for (var f = 0; f < state.fileOrder.length; f++) {
      var rec = state.files[state.fileOrder[f]];
      if (!rec) continue;
      for (var p = 0; p < rec.allPageDescriptors.length; p++) {
        rebuilt.push(rec.allPageDescriptors[p]);
      }
    }
    if (rebuilt.length === state.pages.length) return;
    state.pages = clonePagesList(rebuilt);
    pushSnapshot();
    renderAllViews();
    showToast(tr('ptw_toast_restored', 'Deleted pages restored.'), 'success');
  }

  function updateBulkActionsUi() {
    var activeSet = new Set();
    for (var i = 0; i < state.pages.length; i++) activeSet.add(state.pages[i].uid);
    state.selectedUids.forEach(function (uid) {
      if (!activeSet.has(uid)) state.selectedUids.delete(uid);
    });

    var vis = getVisiblePagesForView();
    var hasPages = vis.length > 0;
    var selCount = state.selectedUids.size;
    var busy = state.isReading || state.isExporting;

    if (els.btnSelAll) els.btnSelAll.disabled = !hasPages || selCount === vis.length || busy;
    if (els.btnSelOdd) els.btnSelOdd.disabled = !hasPages || busy;
    if (els.btnSelEven) els.btnSelEven.disabled = !hasPages || busy;
    if (els.btnDeselAll) els.btnDeselAll.disabled = !selCount || busy;
    if (els.btnDelSel) {
      els.btnDelSel.disabled = !selCount || busy;
      els.btnDelSel.textContent = tr('pdf_ms_del_selected', 'Delete Selected (0)').replace(/\(\d+\)|\(\u0660\)/, '(' + selCount + ')');
      if (els.btnDelSel.textContent.indexOf('(') === -1) els.btnDelSel.textContent += ' (' + selCount + ')';
    }
    if (els.btnDelOdd) els.btnDelOdd.disabled = !hasPages || busy;
    if (els.btnDelEven) els.btnDelEven.disabled = vis.length < 2 || busy;
    if (els.btnReverseOrder) els.btnReverseOrder.disabled = vis.length < 2 || busy;
    if (els.btnRestoreOrder) els.btnRestoreOrder.disabled = !state.pages.length || busy;
  }

  function selectOddOrEvenPages(wantOdd) {
    if (state.isExporting || state.isReading) return;
    var vis = getVisiblePagesForView();
    if (!vis.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < vis.length; i++) {
      var pos1 = i + 1;
      if ((pos1 % 2 === 1) === wantOdd) state.selectedUids.add(vis[i].uid);
    }
    if (state.viewMode === 'pages') renderPageGrid();
    updateBulkActionsUi();
  }

  function selectAllPages() {
    if (state.isExporting || state.isReading) return;
    var vis = getVisiblePagesForView();
    if (!vis.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < vis.length; i++) state.selectedUids.add(vis[i].uid);
    if (state.viewMode === 'pages') renderPageGrid();
    updateBulkActionsUi();
  }

  function deselectAllPages() {
    if (!state.selectedUids.size) return;
    state.selectedUids.clear();
    if (state.viewMode === 'pages') renderPageGrid();
    updateBulkActionsUi();
  }

  function deleteSelectedPages() {
    if (state.isExporting || state.isReading || !state.selectedUids.size) return;
    var next = state.pages.filter(function (p) { return !state.selectedUids.has(p.uid); });
    if (next.length === state.pages.length) return;
    state.selectedUids.clear();
    state.pages = next;
    pushSnapshot();
    renderAllViews();
  }

  function deleteOddOrEvenPages(wantOdd) {
    if (state.isExporting || state.isReading) return;
    var vis = getVisiblePagesForView();
    if (!vis.length) return;
    var removeUids = new Set();
    for (var i = 0; i < vis.length; i++) {
      var pos1 = i + 1;
      if ((pos1 % 2 === 1) === wantOdd) {
        removeUids.add(vis[i].uid);
        state.selectedUids.delete(vis[i].uid);
      }
    }
    if (!removeUids.size) return;
    state.pages = state.pages.filter(function (p) { return !removeUids.has(p.uid); });
    pushSnapshot();
    renderAllViews();
  }

  function reversePagesOrder() {
    if (state.isExporting || state.isReading) return;
    var vis = getVisiblePagesForView();
    if (vis.length < 2) return;
    if (state.activeFilterFileId === 'all') {
      state.pages.reverse();
    } else {
      var revSub = vis.slice().reverse();
      var k = 0;
      for (var i = 0; i < state.pages.length; i++) {
        if (state.pages[i].fileId === state.activeFilterFileId) {
          state.pages[i] = revSub[k++];
        }
      }
    }
    pushSnapshot();
    renderAllViews();
  }

  function restoreOriginalPagesOrder() {
    if (state.isExporting || state.isReading || !state.pages.length) return;
    var activeSet = new Set();
    for (var i = 0; i < state.pages.length; i++) activeSet.add(state.pages[i].uid);

    if (state.activeFilterFileId === 'all') {
      state.fileOrder.sort(function (a, b) {
        return ((state.files[a] && state.files[a].loadSeq) || 0) - ((state.files[b] && state.files[b].loadSeq) || 0);
      });
    }
    var rebuilt = [];
    for (var f = 0; f < state.fileOrder.length; f++) {
      var rec = state.files[state.fileOrder[f]];
      if (!rec) continue;
      for (var p = 0; p < rec.allPageDescriptors.length; p++) {
        if (activeSet.has(rec.allPageDescriptors[p].uid)) {
          rebuilt.push(rec.allPageDescriptors[p]);
        }
      }
    }
    state.pages = clonePagesList(rebuilt);
    pushSnapshot();
    renderAllViews();
  }

  function updateUndoRedoButtons() {
    var canUndo = state.historyIdx > 0 && !state.isExporting && !state.isReading;
    var canRedo = state.historyIdx < state.history.length - 1 && !state.isExporting && !state.isReading;
    var deletedCount = countDeletedPages();

    if (els.btnUndo) els.btnUndo.disabled = !canUndo;
    if (els.btnRedo) els.btnRedo.disabled = !canRedo;
    if (els.btnMobUndo) els.btnMobUndo.disabled = !canUndo;
    if (els.btnRestore) {
      els.btnRestore.classList.toggle('hide', deletedCount === 0);
      els.btnRestore.disabled = state.isExporting || state.isReading;
    }
    updateBulkActionsUi();
  }

  /* ----- Page Range Parser & Active Page Filtering ----- */
  function normalizeDigits(str) {
    return String(str || '')
      .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); })
      .replace(/[،؛]/g, ',');
  }

  function parsePageRange(raw, maxPage) {
    var cleaned = normalizeDigits(raw).trim();
    if (!cleaned) {
      return { valid: true, set: null, count: maxPage };
    }
    if (maxPage <= 0) {
      return { valid: true, set: new Set(), count: 0 };
    }
    var parts = cleaned.split(',');
    var set = new Set();
    for (var i = 0; i < parts.length; i++) {
      var token = parts[i].trim();
      if (!token) continue;
      var rangeMatch = token.match(/^(\d+)\s*-\s*(\d+)$/);
      if (rangeMatch) {
        var a = parseInt(rangeMatch[1], 10);
        var b = parseInt(rangeMatch[2], 10);
        if (a < 1 || b < 1) return { valid: false, set: null, count: 0 };
        var lo = Math.max(1, Math.min(a, b));
        var hi = Math.min(maxPage, Math.max(a, b));
        for (var p = lo; p <= hi; p++) set.add(p);
      } else if (/^\d+$/.test(token)) {
        var num = parseInt(token, 10);
        if (num < 1) return { valid: false, set: null, count: 0 };
        if (num <= maxPage) set.add(num);
      } else {
        return { valid: false, set: null, count: 0 };
      }
    }
    if (set.size === 0) {
      return { valid: false, set: null, count: 0 };
    }
    return { valid: true, set: set, count: set.size };
  }

  function getVisiblePagesForView() {
    if (state.activeFilterFileId === 'all') return state.pages;
    return state.pages.filter(function (p) {
      return p.fileId === state.activeFilterFileId;
    });
  }

  function getSelectedPagesForExport() {
    var total = state.pages.length;
    var parsed = parsePageRange(state.rangeRaw, total);
    if (!parsed.valid) return [];
    if (!parsed.set) return state.pages.slice();
    var out = [];
    for (var i = 0; i < state.pages.length; i++) {
      if (parsed.set.has(i + 1)) out.push(state.pages[i]);
    }
    return out;
  }

  function getPageGlobalIndex(uid) {
    for (var i = 0; i < state.pages.length; i++) {
      if (state.pages[i].uid === uid) return i + 1;
    }
    return -1;
  }

  /* ----- Notice Banner (Password PDF or Scanned OCR Tool Link) ----- */
  function renderNoticeBanner() {
    if (!els.noticeBanner || !els.noticeBody) return;
    while (els.noticeBody.firstChild) {
      els.noticeBody.removeChild(els.noticeBody.firstChild);
    }

    if (state.customNotice && state.customNotice.message) {
      els.noticeBanner.classList.remove('hide');
      els.noticeBanner.classList.toggle('is-err', state.customNotice.type === 'err');
      var spanCustom = document.createElement('span');
      spanCustom.textContent = state.customNotice.message;
      els.noticeBody.appendChild(spanCustom);
      return;
    }

    if (state.noticeDismissed) {
      els.noticeBanner.classList.add('hide');
      return;
    }

    var scannedNames = [];
    for (var i = 0; i < state.fileOrder.length; i++) {
      var rec = state.files[state.fileOrder[i]];
      if (rec && rec.isScanned) scannedNames.push(rec.name);
    }

    if (scannedNames.length > 0) {
      els.noticeBanner.classList.remove('hide', 'is-err');
      var msg = document.createElement('span');
      msg.textContent = tr(
        'ptw_scanned_notice',
        'Scanned / image-only pages detected with no selectable text. Try our OCR Text Extractor to read text from scanned page images:'
      );
      var link = document.createElement('a');
      link.className = 'ptw-notice-link';
      link.setAttribute('href', OCR_REL_URL);
      link.textContent = tr('ptw_open_ocr', 'Open OCR Text Extractor →');
      els.noticeBody.appendChild(msg);
      els.noticeBody.appendChild(link);
      return;
    }

    els.noticeBanner.classList.add('hide');
  }

  /* ----- File Loading & PDF Validation ----- */
  function getTotalWorkspaceBytes() {
    var total = 0;
    for (var i = 0; i < state.fileOrder.length; i++) {
      var rec = state.files[state.fileOrder[i]];
      if (rec) total += rec.size;
    }
    return total;
  }

  function showStageLoader(title, sub, pct) {
    if (!els.stageProgress) return;
    els.stageProgress.classList.remove('hide');
    if (els.stageProgFile) els.stageProgFile.textContent = title || '';
    if (els.stageProgSub) els.stageProgSub.textContent = sub || '';
    if (els.stageProgFill) els.stageProgFill.style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
  }

  function hideStageLoader() {
    if (els.stageProgress) els.stageProgress.classList.add('hide');
  }

  async function addFiles(fileList) {
    if (!fileList || !fileList.length || state.isReading || state.isExporting) return;
    var candidates = [];
    var currentBytes = getTotalWorkspaceBytes();

    for (var i = 0; i < fileList.length; i++) {
      var f = fileList[i];
      if (!f) continue;
      var lowerName = (f.name || '').toLowerCase();
      var validExt = lowerName.endsWith('.pdf');
      var validMime = !f.type || f.type === 'application/pdf' || f.type === 'application/x-pdf';
      if (!validExt || !validMime) {
        showToast(tr('ptw_err_not_pdf', 'Only valid .pdf files are supported.'), 'error');
        continue;
      }
      if (f.size <= 0) {
        showToast(tr('ptw_err_empty_pdf', 'The selected PDF file appears to be empty.'), 'error');
        continue;
      }
      if (currentBytes + f.size > MAX_TOTAL_BYTES) {
        showToast(tr('ptw_err_size_limit', 'Workspace file size limit (100 MB) reached.'), 'error');
        break;
      }
      currentBytes += f.size;
      candidates.push(f);
    }

    if (!candidates.length) return;

    state.isReading = true;
    state.loadCancelled = false;
    state.customNotice = null;
    state.noticeDismissed = false;
    updateUndoRedoButtons();
    updateControlsDisabled();

    var addedCount = 0;
    var anyEncrypted = false;

    try {
      for (var idx = 0; idx < candidates.length; idx++) {
        if (state.loadCancelled) break;
        var file = candidates[idx];
        showStageLoader(
          file.name,
          tr('ptw_reading_pdf', 'Reading pages and formatting...'),
          Math.round((idx / candidates.length) * 100)
        );

        var arrayBuf = await file.arrayBuffer();
        var bytes = new Uint8Array(arrayBuf);
        if (!hasPdfMagicHeader(bytes)) {
          showToast(tr('ptw_err_corrupt_pdf', 'Could not read PDF structure: ') + file.name, 'error');
          continue;
        }

        var loadingTask = null;
        var pdfjsDoc = null;
        try {
          loadingTask = pdfjsLib.getDocument(getPdfJsDocumentOptions(bytes.slice()));
          pdfjsDoc = await loadingTask.promise;
        } catch (pdfErr) {
          if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') {
            try { await pdfjsDoc.destroy(); } catch (_e) {}
          }
          var isEnc = Boolean((window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(pdfErr)) || (pdfErr && (pdfErr.name === 'PasswordException' || pdfErr.code === 1 || /password|encrypt|encrypted/i.test(String(pdfErr.name || '') + ' ' + String(pdfErr.message || '')))));
          if (isEnc) {
            anyEncrypted = true;
            var encMsg = (file.name ? file.name + ' — ' : '') + tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.');
            state.customNotice = {
              type: 'err',
              message: encMsg
            };
            showToast(encMsg, 'error');
          } else {
            showToast(tr('ptw_err_corrupt_pdf', 'Could not read PDF structure: ') + file.name, 'error');
          }
          continue;
        }

        var numPages = pdfjsDoc.numPages || 0;
        if (numPages <= 0) {
          try { await pdfjsDoc.destroy(); } catch (_e) {}
          continue;
        }

        var fileId = 'f_' + state.nextFileNum++;
        var palette = FILE_PALETTE[(state.nextFileNum - 2) % FILE_PALETTE.length];
        var descriptors = [];
        var totalFileChars = 0;
        var totalFileImages = 0;
        var urlRegistry = [];

        for (var p = 1; p <= numPages; p++) {
          if (state.loadCancelled) break;
          var pct = Math.round(((idx + (p / numPages)) / candidates.length) * 100);
          showStageLoader(
            file.name,
            tr('ptw_reading_page', 'Reading page') + ' ' + p + ' / ' + numPages,
            pct
          );
          var pdfPage = await pdfjsDoc.getPage(p);
          var vp = pdfPage.getViewport({ scale: 1 });
          var structure = await extractPageStructure(pdfPage, vp.width, vp.height, urlRegistry);
          totalFileChars += structure.charCount;
          totalFileImages += structure.imageCount || 0;
          if (typeof pdfPage.cleanup === 'function') {
            try { pdfPage.cleanup(); } catch (_e) {}
          }

          descriptors.push({
            uid: 'p_' + state.nextPageNum++,
            fileId: fileId,
            pageIndex: p,
            width: vp.width || 595,
            height: vp.height || 842,
            blocks: structure.blocks,
            charCount: structure.charCount,
            pageDir: structure.pageDir
          });
        }

        if (state.loadCancelled) {
          for (var u = 0; u < urlRegistry.length; u++) {
            try { URL.revokeObjectURL(urlRegistry[u]); } catch (_e) {}
          }
          try { await pdfjsDoc.destroy(); } catch (_e) {}
          break;
        }

        state.files[fileId] = {
          id: fileId,
          loadSeq: state.nextLoadSeq++,
          name: file.name,
          size: file.size,
          color: palette,
          pageCount: descriptors.length,
          pdfjsDoc: pdfjsDoc,
          isScanned: totalFileChars < Math.max(8, descriptors.length * 2) && totalFileImages === 0,
          allPageDescriptors: descriptors,
          extractedUrls: urlRegistry
        };
        state.fileOrder.push(fileId);
        for (var d = 0; d < descriptors.length; d++) {
          state.pages.push(descriptors[d]);
        }
        addedCount++;
      }

      if (addedCount > 0) {
        markRepeatedHeadersFooters();
        if (state.fileOrder.length === 1 && els.inpOutName && (!els.inpOutName.value || els.inpOutName.value === 'converted-word')) {
          els.inpOutName.value = sanitizeFilename(state.files[state.fileOrder[0]].name, 'converted-word');
        }
        pushSnapshot();
        renderAllViews();
        showToast(tr('ptw_toast_loaded', 'PDF ready for editing & Word export.'), 'success');
      } else if (anyEncrypted) {
        renderNoticeBanner();
      }
    } finally {
      state.isReading = false;
      state.loadCancelled = false;
      hideStageLoader();
      renderAllViews();
      updateUndoRedoButtons();
      updateControlsDisabled();
    }
  }

  /* ----- Thumbnail Queue & Lazy Observer ----- */
  function setupThumbObserver() {
    if (thumbObserver) {
      thumbObserver.disconnect();
      thumbObserver = null;
    }
    if (!('IntersectionObserver' in window)) return;
    thumbObserver = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (!entries[i].isIntersecting) continue;
        var card = entries[i].target;
        thumbObserver.unobserve(card);
        queueThumbnailRender(card);
      }
    }, { root: els.gridScroll || null, rootMargin: '220px 0px' });
  }

  function queueThumbnailRender(card) {
    if (!card || card.dataset.rendered === '1') return;
    thumbRenderQueue.push(card);
    pumpThumbQueue();
  }

  function pumpThumbQueue() {
    while (activeThumbJobs < MAX_THUMB_JOBS && thumbRenderQueue.length > 0) {
      var card = thumbRenderQueue.shift();
      if (!card || !card.isConnected || card.dataset.rendered === '1') continue;
      renderSingleThumbnail(card);
    }
  }

  function renderSingleThumbnail(card) {
    var uid = card.dataset.uid;
    var pageDesc = null;
    for (var i = 0; i < state.pages.length; i++) {
      if (state.pages[i].uid === uid) {
        pageDesc = state.pages[i];
        break;
      }
    }
    if (!pageDesc) return;
    var fileRec = state.files[pageDesc.fileId];
    if (!fileRec || !fileRec.pdfjsDoc) return;
    var canvas = card.querySelector('.ptw-thumb-canvas');
    if (!canvas) return;

    activeThumbJobs++;
    card.dataset.rendered = '1';

    fileRec.pdfjsDoc.getPage(pageDesc.pageIndex).then(function (pdfPage) {
      var baseVp = pdfPage.getViewport({ scale: 1 });
      var targetW = THUMB_TARGET_WIDTHS[state.zoomLevel] || 230;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var scale = (targetW * dpr) / Math.max(1, baseVp.width);
      var vp = pdfPage.getViewport({ scale: scale });
      var clamped = clampCanvasSize(vp.width, vp.height);
      canvas.width = clamped.width;
      canvas.height = clamped.height;
      var ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return pdfPage.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
        if (typeof pdfPage.cleanup === 'function') {
          try { pdfPage.cleanup(); } catch (_e) {}
        }
      });
    }).catch(function () {
      card.dataset.rendered = '0';
    }).finally(function () {
      activeThumbJobs--;
      pumpThumbQueue();
    });
  }

  /* ----- Workspace Rendering (Queue, Filter Pills, Grid, Word Preview) ----- */
  function renderDocFilterStrip() {
    if (!els.docStrip) return;
    while (els.docStrip.firstChild) els.docStrip.removeChild(els.docStrip.firstChild);

    if (state.fileOrder.length <= 1) {
      els.docStrip.classList.add('hide');
      state.activeFilterFileId = 'all';
      return;
    }

    els.docStrip.classList.remove('hide');
    var allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'ptw-doc-pill' + (state.activeFilterFileId === 'all' ? ' is-active' : '');
    allBtn.setAttribute('role', 'tab');
    allBtn.setAttribute('aria-selected', state.activeFilterFileId === 'all' ? 'true' : 'false');
    allBtn.textContent = tr('ptw_all_files', 'All Files') + ' (' + state.pages.length + ')';
    allBtn.addEventListener('click', function () {
      state.activeFilterFileId = 'all';
      renderDocFilterStrip();
      renderActiveStageView();
    });
    els.docStrip.appendChild(allBtn);

    for (var i = 0; i < state.fileOrder.length; i++) {
      (function (fid) {
        var rec = state.files[fid];
        if (!rec) return;
        var count = 0;
        for (var p = 0; p < state.pages.length; p++) {
          if (state.pages[p].fileId === fid) count++;
        }
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ptw-doc-pill' + (state.activeFilterFileId === fid ? ' is-active' : '');
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', state.activeFilterFileId === fid ? 'true' : 'false');

        var dot = document.createElement('span');
        dot.className = 'ptw-file-dot';
        dot.style.background = rec.color.dot;
        btn.appendChild(dot);

        var nameTxt = document.createElement('span');
        nameTxt.textContent = (rec.name.length > 22 ? rec.name.slice(0, 20) + '…' : rec.name) + ' (' + count + ')';
        btn.appendChild(nameTxt);

        btn.addEventListener('click', function () {
          state.activeFilterFileId = fid;
          renderDocFilterStrip();
          renderActiveStageView();
        });
        els.docStrip.appendChild(btn);
      })(state.fileOrder[i]);
    }
  }

  function renderFileQueue() {
    if (!els.fileList) return;
    while (els.fileList.firstChild) els.fileList.removeChild(els.fileList.firstChild);
    if (els.fileCountMeta) els.fileCountMeta.textContent = String(state.fileOrder.length);

    if (els.batchModeBox) {
      els.batchModeBox.classList.toggle('hide', state.fileOrder.length < 2);
    }
    updateOutputSuffix();

    if (!state.fileOrder.length) {
      var emptyP = document.createElement('p');
      emptyP.className = 'ptw-file-empty';
      emptyP.textContent = tr('ptw_no_files', 'No documents loaded yet.');
      els.fileList.appendChild(emptyP);
      return;
    }

    for (var i = 0; i < state.fileOrder.length; i++) {
      (function (fid, index) {
        var rec = state.files[fid];
        if (!rec) return;
        var activeCount = 0;
        for (var p = 0; p < state.pages.length; p++) {
          if (state.pages[p].fileId === fid) activeCount++;
        }

        var row = document.createElement('div');
        row.className = 'ptw-file-item';

        var info = document.createElement('div');
        info.className = 'ptw-file-item-info';

        var dot = document.createElement('span');
        dot.className = 'ptw-file-dot';
        dot.style.background = rec.color.dot;
        info.appendChild(dot);

        var badge = document.createElement('span');
        badge.className = 'ptw-file-ext';
        badge.textContent = 'PDF';
        info.appendChild(badge);

        var nm = document.createElement('span');
        nm.className = 'ptw-file-name';
        nm.title = rec.name;
        nm.textContent = rec.name;
        info.appendChild(nm);

        var pg = document.createElement('span');
        pg.className = 'ptw-file-sub';
        pg.textContent = activeCount + 'p';
        info.appendChild(pg);

        row.appendChild(info);

        var acts = document.createElement('div');
        acts.className = 'ptw-file-actions';

        var btnUp = document.createElement('button');
        btnUp.type = 'button';
        btnUp.className = 'ptw-file-mv';
        btnUp.textContent = '▲';
        btnUp.disabled = index === 0 || state.isExporting;
        btnUp.setAttribute('aria-label', tr('ptw_move_up', 'Move file up'));
        btnUp.title = tr('ptw_move_up', 'Move file up');
        btnUp.addEventListener('click', function () { moveFile(index, -1); });

        var btnDn = document.createElement('button');
        btnDn.type = 'button';
        btnDn.className = 'ptw-file-mv';
        btnDn.textContent = '▼';
        btnDn.disabled = index === state.fileOrder.length - 1 || state.isExporting;
        btnDn.setAttribute('aria-label', tr('ptw_move_down', 'Move file down'));
        btnDn.title = tr('ptw_move_down', 'Move file down');
        btnDn.addEventListener('click', function () { moveFile(index, 1); });

        var btnRm = document.createElement('button');
        btnRm.type = 'button';
        btnRm.className = 'ptw-file-rm';
        btnRm.textContent = '×';
        btnRm.disabled = state.isExporting;
        btnRm.setAttribute('aria-label', tr('ptw_remove_file', 'Remove PDF'));
        btnRm.title = tr('ptw_remove_file', 'Remove PDF');
        btnRm.addEventListener('click', function () { removeFile(fid); });

        acts.appendChild(btnUp);
        acts.appendChild(btnDn);
        acts.appendChild(btnRm);
        row.appendChild(acts);
        els.fileList.appendChild(row);
      })(state.fileOrder[i], i);
    }
  }

  function moveFile(index, delta) {
    var target = index + delta;
    if (target < 0 || target >= state.fileOrder.length || state.isExporting || state.isReading) return;
    var swapped = state.fileOrder.slice();
    var tmp = swapped[index];
    swapped[index] = swapped[target];
    swapped[target] = tmp;
    state.fileOrder = swapped;

    // Re-order pages according to new file order while preserving internal page order per file
    var newPages = [];
    for (var i = 0; i < state.fileOrder.length; i++) {
      var fid = state.fileOrder[i];
      for (var p = 0; p < state.pages.length; p++) {
        if (state.pages[p].fileId === fid) newPages.push(state.pages[p]);
      }
    }
    state.pages = newPages;
    pushSnapshot();
    renderAllViews();
  }

  function removeFile(fileId) {
    if (state.isExporting || state.isReading) return;
    state.fileOrder = state.fileOrder.filter(function (id) { return id !== fileId; });
    state.pages = state.pages.filter(function (p) { return p.fileId !== fileId; });
    if (state.activeFilterFileId === fileId) state.activeFilterFileId = 'all';
    pushSnapshot();
    renderAllViews();
  }

  function deleteSinglePage(uid) {
    if (state.isExporting || state.isReading) return;
    var next = state.pages.filter(function (p) { return p.uid !== uid; });
    if (next.length === state.pages.length) return;
    state.pages = next;
    pushSnapshot();
    renderAllViews();
  }

  function renderPageGrid() {
    if (!els.pageGrid) return;
    var oldCanvases = els.pageGrid.querySelectorAll('canvas');
    for (var c = 0; c < oldCanvases.length; c++) zeroCanvas(oldCanvases[c]);
    while (els.pageGrid.firstChild) els.pageGrid.removeChild(els.pageGrid.firstChild);
    thumbRenderQueue = [];
    setupThumbObserver();

    els.pageGrid.className = 'ptw-page-grid is-zoom-' + state.zoomLevel;

    var visiblePages = getVisiblePagesForView();
    var parsedRange = parsePageRange(state.rangeRaw, state.pages.length);

    for (var i = 0; i < visiblePages.length; i++) {
      (function (pageDesc) {
        var fileRec = state.files[pageDesc.fileId];
        if (!fileRec) return;
        var globalIdx = getPageGlobalIndex(pageDesc.uid);
        var isFilteredOut = parsedRange.valid && parsedRange.set && !parsedRange.set.has(globalIdx);

        var isSelected = state.selectedUids.has(pageDesc.uid);
        var card = document.createElement('div');
        card.className = 'ptw-page-card' + (isFilteredOut ? ' is-filtered-out' : '') + (isSelected ? ' is-selected' : '');
        card.setAttribute('role', 'listitem');
        card.dataset.uid = pageDesc.uid;
        card.dataset.rendered = '0';

        var head = document.createElement('div');
        head.className = 'ptw-page-card-head';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'ptw-card-check';
        chk.checked = isSelected;
        chk.setAttribute('aria-label', tr('pdf_ms_sel_page', 'Select page') + ' ' + globalIdx);
        chk.addEventListener('change', function (e) {
          e.stopPropagation();
          if (chk.checked) state.selectedUids.add(pageDesc.uid);
          else state.selectedUids.delete(pageDesc.uid);
          card.classList.toggle('is-selected', chk.checked);
          updateBulkActionsUi();
        });
        head.appendChild(chk);

        var tag = document.createElement('span');
        tag.className = 'ptw-page-doc-tag';
        tag.style.setProperty('--file-fg', fileRec.color.fg);
        tag.style.setProperty('--file-bg', fileRec.color.bg);
        tag.title = fileRec.name;
        tag.textContent = fileRec.name;
        head.appendChild(tag);

        var headActs = document.createElement('div');
        headActs.className = 'ptw-page-head-actions';

        var numLbl = document.createElement('span');
        numLbl.className = 'ptw-page-num-lbl';
        numLbl.textContent = '#' + globalIdx;
        headActs.appendChild(numLbl);

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'ptw-card-del';
        delBtn.setAttribute('aria-label', tr('ptw_delete_page', 'Delete page'));
        delBtn.title = tr('ptw_delete_page', 'Delete page');
        delBtn.disabled = state.isExporting;
        delBtn.appendChild(createSvgIcon(['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'], 13));
        delBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          deleteSinglePage(pageDesc.uid);
        });
        headActs.appendChild(delBtn);

        head.appendChild(headActs);
        card.appendChild(head);

        var frame = document.createElement('div');
        frame.className = 'ptw-thumb-frame';
        var ar = (pageDesc.width && pageDesc.height) ? (pageDesc.width / pageDesc.height) : 0.707;
        frame.style.setProperty('--sheet-ar', ar.toFixed(4));

        var canvas = document.createElement('canvas');
        canvas.className = 'ptw-thumb-canvas';
        frame.appendChild(canvas);

        var zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className = 'ptw-zoom-btn';
        zoomBtn.setAttribute('aria-label', tr('pdf_full_page_preview', 'Full Page Preview'));
        zoomBtn.title = tr('pdf_full_page_preview', 'Full Page Preview');
        zoomBtn.appendChild(createSvgIcon(['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.35-4.35', 'M11 8v6', 'M8 11h6'], 15));
        zoomBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          openPreviewModal(pageDesc.uid);
        });
        frame.appendChild(zoomBtn);

        frame.addEventListener('click', function () {
          openPreviewModal(pageDesc.uid);
        });

        card.appendChild(frame);
        els.pageGrid.appendChild(card);

        if (thumbObserver) {
          thumbObserver.observe(card);
        } else {
          queueThumbnailRender(card);
        }
      })(visiblePages[i]);
    }
  }

  function isBlockVisibleInWord(block) {
    if (!block) return false;
    if (block.kind === 'image') return Boolean(state.includeImages && block.objectUrl);
    if (state.filterHeadersFooters && block.isHeaderFooter) return false;
    return true;
  }

  function findPageByUid(uid) {
    for (var i = 0; i < state.pages.length; i++) {
      if (state.pages[i].uid === uid) return state.pages[i];
    }
    return null;
  }

  function toggleBlockManualBreak(pageUid, blockIdx) {
    var pg = findPageByUid(pageUid);
    if (!pg || !pg.blocks || !pg.blocks[blockIdx]) return;
    pg.blocks[blockIdx].manualBreakBefore = !pg.blocks[blockIdx].manualBreakBefore;
    pushSnapshot();
    renderWordPreview();
  }

  function togglePageAutoBreak(pageUid) {
    var pg = findPageByUid(pageUid);
    if (!pg) return;
    pg.noAutoBreakBefore = !pg.noAutoBreakBefore;
    pushSnapshot();
    renderWordPreview();
  }

  function createWordBreakDivider(onRemoveClick) {
    var bar = document.createElement('div');
    bar.className = 'ptw-word-brk-bar';
    var lbl = document.createElement('span');
    lbl.className = 'ptw-word-brk-label';
    lbl.textContent = tr('ptw_page_break_lbl', isAr() ? 'فاصل صفحة يدوي' : 'Page Break');
    bar.appendChild(lbl);
    if (typeof onRemoveClick === 'function') {
      var btnRem = document.createElement('button');
      btnRem.type = 'button';
      btnRem.className = 'ptw-brk-btn is-remove';
      btnRem.textContent = tr('ptw_rem_brk', isAr() ? 'إزالة فاصل الصفحة' : 'Remove Page Break');
      btnRem.addEventListener('click', onRemoveClick);
      bar.appendChild(btnRem);
    }
    return bar;
  }

  function appendBlockToWordSheet(container, block, allowBreakControl) {
    if (!isBlockVisibleInWord(block)) return;

    var hasBreakBefore = Boolean(block.manualBreakBefore);
    if (hasBreakBefore) {
      container.appendChild(createWordBreakDivider(function () {
        toggleBlockManualBreak(block._pageUid, block._blockIdx);
      }));
    }

    if (block.kind === 'image') {
      var imgBlockWrap = document.createElement('div');
      imgBlockWrap.className = 'ptw-word-block-wrap';
      var wrap = document.createElement('div');
      wrap.className = 'ptw-word-img-wrap';
      var imgEl = document.createElement('img');
      imgEl.className = 'ptw-word-img';
      imgEl.src = block.objectUrl;
      imgEl.alt = tr('ptw_extracted_img_alt', 'Embedded document picture');
      wrap.appendChild(imgEl);
      imgBlockWrap.appendChild(wrap);
      if (allowBreakControl && block._pageUid && typeof block._blockIdx === 'number') {
        var imgTools = document.createElement('div');
        imgTools.className = 'ptw-word-blk-tools';
        var imgBrkBtn = document.createElement('button');
        imgBrkBtn.type = 'button';
        imgBrkBtn.className = 'ptw-brk-btn' + (hasBreakBefore ? ' is-remove' : '');
        imgBrkBtn.textContent = hasBreakBefore
          ? tr('ptw_rem_brk', isAr() ? 'إزالة فاصل الصفحة' : 'Remove Page Break')
          : tr('ptw_ins_brk', isAr() ? 'إدراج فاصل صفحة هنا' : 'Insert Page Break');
        imgBrkBtn.addEventListener('click', (function (uid, idx) {
          return function () { toggleBlockManualBreak(uid, idx); };
        })(block._pageUid, block._blockIdx));
        imgTools.appendChild(imgBrkBtn);
        imgBlockWrap.appendChild(imgTools);
      }
      container.appendChild(imgBlockWrap);
      return;
    }

    var effDir = resolveEffectiveDir(block.dir);
    var blkWrap = document.createElement('div');
    blkWrap.className = 'ptw-word-block-wrap';

    var el = null;
    if (block.kind === 'h1') {
      el = document.createElement('h1');
      el.className = 'ptw-word-h1';
    } else if (block.kind === 'h2') {
      el = document.createElement('h2');
      el.className = 'ptw-word-h2';
    } else if (block.kind === 'h3') {
      el = document.createElement('h3');
      el.className = 'ptw-word-h3';
    } else if (block.kind === 'list') {
      el = document.createElement('ul');
      el.className = 'ptw-word-list';
      var li = document.createElement('li');
      li.textContent = block.text;
      el.appendChild(li);
    } else {
      el = document.createElement('p');
      el.className = 'ptw-word-p';
    }
    el.setAttribute('dir', effDir);
    if (block.kind !== 'list') {
      el.textContent = block.text;
    }
    blkWrap.appendChild(el);

    if (allowBreakControl && block._pageUid && typeof block._blockIdx === 'number') {
      var tools = document.createElement('div');
      tools.className = 'ptw-word-blk-tools';
      var brkBtn = document.createElement('button');
      brkBtn.type = 'button';
      brkBtn.className = 'ptw-brk-btn' + (hasBreakBefore ? ' is-remove' : '');
      brkBtn.textContent = hasBreakBefore
        ? tr('ptw_rem_brk', isAr() ? 'إزالة فاصل الصفحة' : 'Remove Page Break')
        : tr('ptw_ins_brk', isAr() ? 'إدراج فاصل صفحة هنا' : 'Insert Page Break');
      brkBtn.addEventListener('click', (function (uid, idx) {
        return function () { toggleBlockManualBreak(uid, idx); };
      })(block._pageUid, block._blockIdx));
      tools.appendChild(brkBtn);
      blkWrap.appendChild(tools);
    }

    container.appendChild(blkWrap);
  }

  function renderWordPreview() {
    if (!els.wordScroll) return;
    while (els.wordScroll.firstChild) els.wordScroll.removeChild(els.wordScroll.firstChild);

    var selected = getSelectedPagesForExport();
    if (state.activeFilterFileId !== 'all') {
      selected = selected.filter(function (p) { return p.fileId === state.activeFilterFileId; });
    }

    if (!selected.length) {
      var emptyBox = document.createElement('div');
      emptyBox.className = 'ptw-word-empty';
      emptyBox.textContent = tr('ptw_word_empty_range', 'No pages match your current filter. Adjust the page range or restore deleted pages.');
      els.wordScroll.appendChild(emptyBox);
      return;
    }

    var totalVisibleBlocks = 0;
    for (var t = 0; t < selected.length; t++) {
      var pageBlocks = selected[t].blocks;
      for (var tb = 0; tb < pageBlocks.length; tb++) {
        if (!isBlockVisibleInWord(pageBlocks[tb])) continue;
        totalVisibleBlocks++;
      }
    }

    if (totalVisibleBlocks === 0) {
      var scannedBox = document.createElement('div');
      scannedBox.className = 'ptw-word-empty';
      var pTxt = document.createElement('p');
      pTxt.textContent = tr('ptw_word_no_text', 'These pages appear to be scanned images with no selectable text inside.');
      scannedBox.appendChild(pTxt);
      var aOcr = document.createElement('a');
      aOcr.className = 'ptw-notice-link';
      aOcr.setAttribute('href', OCR_REL_URL);
      aOcr.textContent = tr('ptw_open_ocr', 'Open OCR Text Extractor →');
      scannedBox.appendChild(aOcr);
      els.wordScroll.appendChild(scannedBox);
      return;
    }

    if (state.conversionMode === 'pages') {
      var isFirstVisibleGlobalBlock = true;
      for (var i = 0; i < selected.length; i++) {
        var pg = selected[i];
        var rec = state.files[pg.fileId];

        if (i > 0) {
          var gapWrap = document.createElement('div');
          gapWrap.className = 'ptw-word-sheet-gap';
          var gapBtn = document.createElement('button');
          gapBtn.type = 'button';
          gapBtn.className = 'ptw-brk-btn' + (!pg.noAutoBreakBefore ? ' is-remove' : '');
          gapBtn.textContent = !pg.noAutoBreakBefore
            ? tr('ptw_rem_brk', isAr() ? 'إزالة فاصل الصفحة' : 'Remove Page Break')
            : tr('ptw_ins_brk', isAr() ? 'إدراج فاصل صفحة' : 'Insert Page Break');
          gapBtn.addEventListener('click', (function (uid) {
            return function () { togglePageAutoBreak(uid); };
          })(pg.uid));
          gapWrap.appendChild(gapBtn);
          els.wordScroll.appendChild(gapWrap);
        }

        var sheet = document.createElement('div');
        sheet.className = 'ptw-word-sheet';

        var meta = document.createElement('div');
        meta.className = 'ptw-word-sheet-meta';
        var leftSpan = document.createElement('span');
        leftSpan.textContent = rec ? rec.name : 'PDF';
        var rightSpan = document.createElement('span');
        rightSpan.textContent = tr('ptw_page_word_lbl', 'Page') + ' ' + getPageGlobalIndex(pg.uid);
        meta.appendChild(leftSpan);
        meta.appendChild(rightSpan);
        sheet.appendChild(meta);

        var renderedPgBlocks = 0;
        for (var b = 0; b < pg.blocks.length; b++) {
          var blk = pg.blocks[b];
          if (!isBlockVisibleInWord(blk)) continue;
          var decorated = Object.assign({}, blk, { _pageUid: pg.uid, _blockIdx: b });
          appendBlockToWordSheet(sheet, decorated, !isFirstVisibleGlobalBlock);
          isFirstVisibleGlobalBlock = false;
          renderedPgBlocks++;
        }
        if (renderedPgBlocks === 0) {
          var blankMsg = document.createElement('p');
          blankMsg.className = 'ptw-word-p';
          blankMsg.style.color = '#64748b';
          blankMsg.textContent = tr('ptw_page_no_text_short', '(No selectable text on this page)');
          sheet.appendChild(blankMsg);
        }
        els.wordScroll.appendChild(sheet);
      }
    } else {
      var flowSheet = document.createElement('div');
      flowSheet.className = 'ptw-word-sheet';

      var flowMeta = document.createElement('div');
      flowMeta.className = 'ptw-word-sheet-meta';
      var fSpanL = document.createElement('span');
      fSpanL.textContent = tr('ptw_word_flow_preview_lbl', 'Smart Editable Word Flow');
      var fSpanR = document.createElement('span');
      fSpanR.textContent = selected.length + ' ' + tr('ptw_pages_unit', 'pages');
      flowMeta.appendChild(fSpanL);
      flowMeta.appendChild(fSpanR);
      flowSheet.appendChild(flowMeta);

      var mergedBlocks = buildMergedFlowBlocks(selected);
      for (var k = 0; k < mergedBlocks.length; k++) {
        appendBlockToWordSheet(flowSheet, mergedBlocks[k], k > 0);
      }
      els.wordScroll.appendChild(flowSheet);
    }
  }

  function buildMergedFlowBlocks(pageList) {
    var out = [];
    for (var i = 0; i < pageList.length; i++) {
      var pg = pageList[i];
      var prevPg = i > 0 ? pageList[i - 1] : null;
      var sameFile = prevPg && prevPg.fileId === pg.fileId;
      for (var b = 0; b < pg.blocks.length; b++) {
        var blk = pg.blocks[b];
        if (!isBlockVisibleInWord(blk)) continue;

        if (blk.kind === 'image') {
          out.push(Object.assign({}, blk, { _pageUid: pg.uid, _blockIdx: b }));
          continue;
        }
        if (
          b === 0 &&
          sameFile &&
          !blk.manualBreakBefore &&
          blk.kind === 'p' &&
          out.length > 0 &&
          out[out.length - 1].kind === 'p' &&
          out[out.length - 1].dir === blk.dir &&
          !/[.!?؟:»"')\]…]$/.test(out[out.length - 1].text)
        ) {
          if (/[A-Za-z]-$/.test(out[out.length - 1].text) && /^[a-z]/.test(blk.text)) {
            out[out.length - 1].text = out[out.length - 1].text.slice(0, -1) + blk.text;
          } else {
            out[out.length - 1].text += ' ' + blk.text;
          }
        } else {
          out.push({
            kind: blk.kind,
            text: blk.text,
            dir: blk.dir,
            bold: blk.bold,
            manualBreakBefore: Boolean(blk.manualBreakBefore),
            _pageUid: pg.uid,
            _blockIdx: b
          });
        }
      }
    }
    return out;
  }

  function renderActiveStageView() {
    var hasPages = state.pages.length > 0;
    if (els.dropzone) els.dropzone.classList.toggle('hide', hasPages);
    if (els.btnSampleTop) els.btnSampleTop.classList.toggle('hide', hasPages);
    if (els.gridScroll) els.gridScroll.classList.toggle('hide', !hasPages || state.viewMode !== 'pages');
    if (els.wordScroll) els.wordScroll.classList.toggle('hide', !hasPages || state.viewMode !== 'word');
    if (els.zoomSwitch) els.zoomSwitch.classList.toggle('hide', state.viewMode !== 'pages');

    if (!hasPages) {
      if (els.pageGrid) {
        var canvases = els.pageGrid.querySelectorAll('canvas');
        for (var i = 0; i < canvases.length; i++) zeroCanvas(canvases[i]);
        while (els.pageGrid.firstChild) els.pageGrid.removeChild(els.pageGrid.firstChild);
      }
      if (els.wordScroll) {
        while (els.wordScroll.firstChild) els.wordScroll.removeChild(els.wordScroll.firstChild);
      }
      return;
    }

    if (state.viewMode === 'word') {
      renderWordPreview();
    } else {
      renderPageGrid();
    }
  }

  function updateStatsAndRangeHint() {
    var fileCount = state.fileOrder.length;
    var pageCount = state.pages.length;
    var totalBytes = getTotalWorkspaceBytes();

    if (els.metaStats) {
      var fLabel = fileCount === 1 ? tr('pdf_ms_file_one', 'file') : tr('pdf_ms_file_many', 'files');
      var pLabel = pageCount === 1 ? tr('pdf_ms_page_one', 'page') : tr('pdf_ms_page_many', 'pages');
      els.metaStats.textContent = fileCount + ' ' + fLabel + ' · ' + pageCount + ' ' + pLabel + ' · ' + formatBytes(totalBytes);
    }

    if (els.btnClearRange) {
      els.btnClearRange.classList.toggle('hide', !state.rangeRaw.trim());
    }

    var parsed = parsePageRange(state.rangeRaw, pageCount);
    if (els.rangeHint) {
      if (state.rangeRaw.trim() && !parsed.valid) {
        els.rangeHint.classList.add('is-err');
        els.rangeHint.textContent = tr('ptw_range_err', 'Enter valid numbers or ranges like 1-5, 8.');
      } else if (state.rangeRaw.trim() && parsed.set) {
        els.rangeHint.classList.remove('is-err');
        els.rangeHint.textContent = tr('ptw_range_matched', 'Selected pages to convert:') + ' ' + parsed.set.size + ' / ' + pageCount;
      } else {
        els.rangeHint.classList.remove('is-err');
        els.rangeHint.textContent = tr('ptw_range_hint', 'Leave empty to convert all active pages.');
      }
    }
  }

  function updateOutputSuffix() {
    if (!els.outSuffix) return;
    var isZip = state.fileOrder.length >= 2 && state.batchMode === 'zip';
    els.outSuffix.textContent = isZip ? '.zip' : '.docx';
  }

  function updateControlsDisabled() {
    var hasExportPages = getSelectedPagesForExport().length > 0;
    var busy = state.isReading || state.isExporting;
    if (els.btnClearAll) els.btnClearAll.disabled = !state.fileOrder.length || busy;
    if (els.btnExport) els.btnExport.disabled = !hasExportPages || busy;
    if (els.btnTopMobExport) els.btnTopMobExport.disabled = !hasExportPages || busy;
    if (els.btnMobExport) els.btnMobExport.disabled = !hasExportPages || busy;
    if (els.btnAddFiles) els.btnAddFiles.disabled = busy;
    if (els.btnInlineAdd) els.btnInlineAdd.disabled = busy;
    if (els.btnMobAdd) els.btnMobAdd.disabled = busy;
    if (els.btnSampleTop) els.btnSampleTop.disabled = busy;
    if (els.btnSampleDrop) els.btnSampleDrop.disabled = busy;
  }

  function renderAllViews() {
    renderNoticeBanner();
    renderDocFilterStrip();
    renderFileQueue();
    updateStatsAndRangeHint();
    renderActiveStageView();
    updateUndoRedoButtons();
    updateControlsDisabled();
  }

  /* ----- DOCX Generation & Download ----- */
  function blockToDocxParagraph(block) {
    if (block.kind === 'image' && block.bytes) {
      var maxW = 500;
      var maxH = 620;
      var naturalW = Math.max(24, block.drawPtsW || block.width || 300);
      var naturalH = Math.max(24, block.drawPtsH || block.height || 180);
      var scale = Math.min(1, maxW / naturalW, maxH / naturalH);
      return new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 140, after: 160 },
        children: [
          new ImageRun({
            type: 'png',
            data: block.bytes,
            transformation: {
              width: Math.max(24, Math.round(naturalW * scale)),
              height: Math.max(24, Math.round(naturalH * scale))
            }
          })
        ]
      });
    }

    var effDir = resolveEffectiveDir(block.dir);
    var isRtl = effDir === 'rtl';
    var alignment = isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT;

    var opts = {
      bidirectional: isRtl,
      alignment: alignment,
      children: [
        new TextRun({
          text: block.text,
          bold: block.kind === 'h1' || block.kind === 'h2' || block.kind === 'h3' || block.bold,
          rightToLeft: isRtl
        })
      ]
    };

    if (block.kind === 'h1') {
      opts.heading = HeadingLevel.HEADING_1;
      opts.spacing = { before: 240, after: 120 };
    } else if (block.kind === 'h2') {
      opts.heading = HeadingLevel.HEADING_2;
      opts.spacing = { before: 200, after: 100 };
    } else if (block.kind === 'h3') {
      opts.heading = HeadingLevel.HEADING_3;
      opts.spacing = { before: 160, after: 80 };
    } else if (block.kind === 'list') {
      opts.bullet = { level: 0 };
      opts.spacing = { after: 80 };
    } else {
      opts.spacing = { after: 140, line: 276 };
    }

    return new Paragraph(opts);
  }

  function buildDocxDocumentFromPages(pageSubset) {
    var paragraphs = [];
    if (state.conversionMode === 'pages') {
      for (var i = 0; i < pageSubset.length; i++) {
        var pg = pageSubset[i];
        if (i > 0 && !pg.noAutoBreakBefore) {
          paragraphs.push(new Paragraph({ children: [new PageBreak()] }));
        }
        var addedAny = 0;
        for (var b = 0; b < pg.blocks.length; b++) {
          var blk = pg.blocks[b];
          if (!isBlockVisibleInWord(blk)) continue;
          if (blk.manualBreakBefore && paragraphs.length > 0) {
            paragraphs.push(new Paragraph({ children: [new PageBreak()] }));
          }
          paragraphs.push(blockToDocxParagraph(blk));
          addedAny++;
        }
        if (addedAny === 0) {
          paragraphs.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
        }
      }
    } else {
      var merged = buildMergedFlowBlocks(pageSubset);
      if (!merged.length) {
        paragraphs.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
      } else {
        for (var m = 0; m < merged.length; m++) {
          if (merged[m].manualBreakBefore && paragraphs.length > 0) {
            paragraphs.push(new Paragraph({ children: [new PageBreak()] }));
          }
          paragraphs.push(blockToDocxParagraph(merged[m]));
        }
      }
    }

    return new Document({
      sections: [{
        properties: {},
        children: paragraphs
      }]
    });
  }

  function triggerBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1200);
  }

  async function handleExport() {
    var selectedPages = getSelectedPagesForExport();
    if (!selectedPages.length || state.isExporting || state.isReading) return;

    state.isExporting = true;
    state.exportCancelled = false;
    updateUndoRedoButtons();
    updateControlsDisabled();

    if (els.progressBox) els.progressBox.classList.remove('hide');
    if (els.progressFill) els.progressFill.style.width = '12%';
    if (els.progressText) els.progressText.textContent = tr('ptw_exporting_msg', 'Building Word file...');

    try {
      var useZip = state.fileOrder.length >= 2 && state.batchMode === 'zip';
      var baseName = sanitizeFilename(els.inpOutName ? els.inpOutName.value : '', 'converted-word');

      if (!useZip) {
        await new Promise(function (r) { setTimeout(r, 20); });
        if (state.exportCancelled) return;
        if (els.progressFill) els.progressFill.style.width = '55%';
        var doc = buildDocxDocumentFromPages(selectedPages);
        var blob = await Packer.toBlob(doc);
        if (state.exportCancelled) return;
        if (els.progressFill) els.progressFill.style.width = '100%';
        triggerBlobDownload(blob, baseName + '.docx');
        showToast(tr('ptw_toast_exported', 'Word (.docx) downloaded cleanly!'), 'success');
      } else {
        var zip = new JSZip();
        var usedNames = Object.create(null);
        var groupedFiles = [];

        for (var f = 0; f < state.fileOrder.length; f++) {
          var fid = state.fileOrder[f];
          var filePages = selectedPages.filter(function (p) { return p.fileId === fid; });
          if (filePages.length) {
            groupedFiles.push({ rec: state.files[fid], pages: filePages });
          }
        }

        for (var g = 0; g < groupedFiles.length; g++) {
          if (state.exportCancelled) return;
          var item = groupedFiles[g];
          var pct = Math.round(((g + 0.5) / groupedFiles.length) * 90);
          if (els.progressFill) els.progressFill.style.width = pct + '%';
          if (els.progressText) {
            els.progressText.textContent = tr('ptw_exporting_msg', 'Building Word file...') + ' (' + (g + 1) + '/' + groupedFiles.length + ')';
          }

          var subDoc = buildDocxDocumentFromPages(item.pages);
          var subBlob = await Packer.toBlob(subDoc);
          var entryBase = sanitizeFilename(item.rec ? item.rec.name : 'document', 'document_' + (g + 1));
          var entryName = entryBase;
          var dupIdx = 2;
          while (usedNames[entryName.toLowerCase()]) {
            entryName = entryBase + '_' + dupIdx++;
          }
          usedNames[entryName.toLowerCase()] = true;
          zip.file(entryName + '.docx', subBlob);
        }

        if (state.exportCancelled) return;
        if (els.progressFill) els.progressFill.style.width = '96%';
        var zipBlob = await zip.generateAsync({ type: 'blob' });
        if (state.exportCancelled) return;
        if (els.progressFill) els.progressFill.style.width = '100%';
        triggerBlobDownload(zipBlob, baseName + '.zip');
        showToast(tr('ptw_toast_zip_exported', 'ZIP of Word (.docx) files downloaded!'), 'success');
      }
    } catch (_err) {
      if (!state.exportCancelled) {
        showToast(tr('ptw_err_export', 'Failed to create Word document. Please try again.'), 'error');
      }
    } finally {
      state.isExporting = false;
      state.exportCancelled = false;
      if (els.progressBox) els.progressBox.classList.add('hide');
      if (els.progressFill) els.progressFill.style.width = '0%';
      updateUndoRedoButtons();
      updateControlsDisabled();
    }
  }

  /* ----- 94vh Magnifying Glass Full Page Preview Modal ----- */
  function openPreviewModal(uid) {
    var visible = getVisiblePagesForView();
    var idx = -1;
    for (var i = 0; i < visible.length; i++) {
      if (visible[i].uid === uid) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return;
    state.modalIdx = idx;
    state.modalZoomFactor = 1.0;
    if (els.previewModal) els.previewModal.classList.add('is-open');
    renderModalPage();
  }

  function closePreviewModal() {
    if (els.previewModal) els.previewModal.classList.remove('is-open');
    state.modalIdx = -1;
    zeroCanvas(els.modalCanvas);
  }

  function applyModalDisplayZoom() {
    if (!els.modalCanvas || !els.modalStage) return;
    var w = Math.max(40, Math.round(state.modalFitDims.w * state.modalZoomFactor));
    var h = Math.max(40, Math.round(state.modalFitDims.h * state.modalZoomFactor));
    els.modalCanvas.style.width = w + 'px';
    els.modalCanvas.style.height = h + 'px';
    if (els.btnModalZoomFit) {
      els.btnModalZoomFit.textContent = state.modalZoomFactor === 1.0
        ? tr('pdf_modal_fit', 'Fit')
        : Math.round(state.modalZoomFactor * 100) + '%';
    }
  }

  function stepModalZoom(delta) {
    if (state.modalIdx < 0) return;
    var next = Math.max(0.75, Math.min(5.0, Math.round((state.modalZoomFactor + delta) * 100) / 100));
    state.modalZoomFactor = next;
    applyModalDisplayZoom();
  }

  function renderModalPage() {
    var visible = getVisiblePagesForView();
    if (state.modalIdx < 0 || state.modalIdx >= visible.length) {
      closePreviewModal();
      return;
    }
    var pageDesc = visible[state.modalIdx];
    var fileRec = state.files[pageDesc.fileId];
    if (!fileRec || !fileRec.pdfjsDoc || !els.modalCanvas || !els.modalBody) return;

    if (els.modalCounter) els.modalCounter.textContent = (state.modalIdx + 1) + ' / ' + visible.length;
    if (els.modalTitle) {
      els.modalTitle.textContent = fileRec.name + ' — #' + getPageGlobalIndex(pageDesc.uid);
    }
    if (els.btnModalPrev) els.btnModalPrev.disabled = state.modalIdx <= 0;
    if (els.btnModalNext) els.btnModalNext.disabled = state.modalIdx >= visible.length - 1;

    var targetIdx = state.modalIdx;
    fileRec.pdfjsDoc.getPage(pageDesc.pageIndex).then(function (pdfPage) {
      if (state.modalIdx !== targetIdx) return;
      var bodyW = Math.max(220, els.modalBody.clientWidth - 28);
      var bodyH = Math.max(220, els.modalBody.clientHeight - 28);
      var vp1 = pdfPage.getViewport({ scale: 1 });
      var fitScale = Math.min(bodyW / Math.max(1, vp1.width), bodyH / Math.max(1, vp1.height));
      state.modalFitDims = {
        w: Math.max(120, Math.round(vp1.width * fitScale)),
        h: Math.max(120, Math.round(vp1.height * fitScale))
      };

      var renderScale = Math.min(4.0, Math.max(1.5, fitScale * (window.devicePixelRatio || 1) * 1.6));
      var vp = pdfPage.getViewport({ scale: renderScale });
      var clamped = clampCanvasSize(vp.width, vp.height);
      els.modalCanvas.width = clamped.width;
      els.modalCanvas.height = clamped.height;

      var ctx = els.modalCanvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, els.modalCanvas.width, els.modalCanvas.height);

      applyModalDisplayZoom();
      return pdfPage.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
        if (typeof pdfPage.cleanup === 'function') {
          try { pdfPage.cleanup(); } catch (_e) {}
        }
      });
    }).catch(function () {});
  }

  /* ----- Workspace Teardown & Hardware/Memory Cleanup ----- */
  function cleanupAllWorkspace() {
    thumbRenderQueue = [];
    if (thumbObserver) {
      thumbObserver.disconnect();
      thumbObserver = null;
    }
    if (els.pageGrid) {
      var canvases = els.pageGrid.querySelectorAll('canvas');
      for (var i = 0; i < canvases.length; i++) zeroCanvas(canvases[i]);
    }
    zeroCanvas(els.modalCanvas);

    for (var fid in state.files) {
      var rec = state.files[fid];
      if (rec && Array.isArray(rec.extractedUrls)) {
        for (var u = 0; u < rec.extractedUrls.length; u++) {
          try { URL.revokeObjectURL(rec.extractedUrls[u]); } catch (_e) {}
        }
        rec.extractedUrls = [];
      }
      if (rec && rec.pdfjsDoc && typeof rec.pdfjsDoc.destroy === 'function') {
        try { rec.pdfjsDoc.destroy(); } catch (_e) {}
      }
    }
    state.files = Object.create(null);
    state.fileOrder = [];
    state.pages = [];
    state.activeFilterFileId = 'all';
    state.rangeRaw = '';
    state.customNotice = null;
    state.noticeDismissed = false;
    state.history = [];
    state.historyIdx = -1;
    state.selectedUids.clear();
    if (els.inpRange) els.inpRange.value = '';
    if (els.inpOutName) els.inpOutName.value = 'converted-word';
  }

  function clearAll() {
    if (state.isExporting || state.isReading) return;
    cleanupAllWorkspace();
    closePreviewModal();
    renderAllViews();
  }

  /* ----- In-Memory 2-Page Sample PDF Generator (Text + Embedded Graphic) ----- */
  async function makeSampleGraphicPngBytes(ar) {
    var cv = document.createElement('canvas');
    cv.width = 720;
    cv.height = 280;
    var ctx = cv.getContext('2d');
    if (!ctx) {
      zeroCanvas(cv);
      return null;
    }
    try {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, 720, 280);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 718, 278);

      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 20px "Cairo", system-ui, sans-serif';
      ctx.textAlign = ar ? 'right' : 'left';
      ctx.direction = ar ? 'rtl' : 'ltr';
      ctx.fillText(ar ? 'مؤشرات الأداء الربع سنوية (ملف تجريبي)' : 'Quarterly Highlights Chart (Sample Graphic)', ar ? 690 : 30, 42);

      var bars = [
        { val: 0.56, lbl: ar ? 'الربع ١' : 'Q1', col: '#93c5fd' },
        { val: 0.72, lbl: ar ? 'الربع ٢' : 'Q2', col: '#60a5fa' },
        { val: 0.85, lbl: ar ? 'الربع ٣' : 'Q3', col: '#3b82f6' },
        { val: 0.96, lbl: ar ? 'الربع ٤' : 'Q4', col: '#1a5fff' }
      ];
      ctx.direction = 'ltr';
      for (var i = 0; i < bars.length; i++) {
        var bx = 78 + i * 155;
        var bw = 88;
        var bh = Math.round(145 * bars[i].val);
        var by = 225 - bh;
        ctx.fillStyle = bars[i].col;
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = '#334155';
        ctx.font = 'bold 14px "Cairo", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(bars[i].lbl, bx + bw / 2, 250);
      }

      var blob = await new Promise(function (resolve) { cv.toBlob(resolve, 'image/png'); });
      zeroCanvas(cv);
      if (!blob) return null;
      return new Uint8Array(await blob.arrayBuffer());
    } catch (_e) {
      zeroCanvas(cv);
      return null;
    }
  }

  function drawLogicalArabicRightToLeft(page, text, xRight, y, size, font, color, hasGlyphFn) {
    var visual = preparePdfVisualText(text, 'rtl', hasGlyphFn);
    if (!visual) return;
    var w = font.widthOfTextAtSize(visual, size);
    page.drawText(visual, { x: Math.max(36, xRight - w), y: y, size: size, font: font, color: color });
  }

  async function loadSamplePdfFile() {
    if (state.isReading || state.isExporting) return;
    try {
      var ar = isAr();
      var pdfDoc = await PDFDocument.create();
      var chartPng = await makeSampleGraphicPngBytes(ar);
      var embImg = chartPng ? await pdfDoc.embedPng(chartPng) : null;
      var p1 = pdfDoc.addPage([595, 842]);
      var p2 = pdfDoc.addPage([595, 842]);
      var inkDark = rgb(0.06, 0.09, 0.16);
      var inkBlue = rgb(0.10, 0.37, 1.0);
      var inkMuted = rgb(0.28, 0.34, 0.42);

      if (ar) {
        var fontBuffers = await loadLocalPdfFontBytes();
        var parsedReg = parseTtfFont(fontBuffers.regular);
        var parsedMap = new Map();
        pdfDoc.registerFontkit(createTtfFontkitAdapter(parsedMap));
        var fontReg = await pdfDoc.embedFont(fontBuffers.regular, { subset: false });
        var fontBold = await pdfDoc.embedFont(fontBuffers.bold, { subset: false });
        var hasGlyph = function (cp) { return parsedReg.hasCodePoint(cp); };

        drawLogicalArabicRightToLeft(p1, 'تقرير المبيعات السنوي — مستند تجريبي', 535, 765, 22, fontBold, inkBlue, hasGlyph);
        drawLogicalArabicRightToLeft(p1, 'يحتوي هذا المستند التجريبي على عناوين وفقرات وصورة مدمجة لاختبار', 535, 724, 12.5, fontReg, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p1, 'استخراج النصوص والصور وتحويلها إلى ملف وورد قابل للتعديل بالكامل.', 535, 703, 12.5, fontReg, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p1, 'ملخص النمو والنتائج', 535, 662, 16, fontBold, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p1, '• ارتفاع المبيعات الفصلية بنسبة 32% مع تحسن جودة التقارير.', 535, 634, 12, fontReg, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p1, '• الحفاظ على اتجاه الفقرات العربية من اليمين إلى اليسار تلقائياً.', 535, 612, 12, fontReg, inkDark, hasGlyph);
        if (embImg) {
          p1.drawImage(embImg, { x: 75, y: 400, width: 445, height: 173 });
        }
        drawLogicalArabicRightToLeft(p1, 'ملاحظة: راجع معاينة الوورد المباشرة للتأكد من ترتيب الصورة والنص.', 535, 366, 11.5, fontReg, inkMuted, hasGlyph);

        drawLogicalArabicRightToLeft(p2, 'الصفحة الثانية — التوصيات والخطوات القادمة', 535, 765, 19, fontBold, inkBlue, hasGlyph);
        drawLogicalArabicRightToLeft(p2, 'يمكنك حذف هذه الصفحة من المعاينة باستخدام زر الحذف أو تفعيل التراجع', 535, 725, 12.5, fontReg, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p2, 'قبل تنزيل المستند النهائي بصيغة DOCX القابلة للتعديل.', 535, 704, 12.5, fontReg, inkDark, hasGlyph);
      } else {
        var hBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        var hReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

        p1.drawText('Annual Performance Report — Sample PDF', { x: 56, y: 765, size: 20, font: hBold, color: inkBlue });
        p1.drawText('This sample PDF includes structured headings, bullet points, paragraphs, and an embedded graphic', { x: 56, y: 726, size: 11.5, font: hReg, color: inkDark });
        p1.drawText('so you can preview editable Word conversion right inside your browser.', { x: 56, y: 709, size: 11.5, font: hReg, color: inkDark });
        p1.drawText('Executive Highlights', { x: 56, y: 668, size: 15, font: hBold, color: inkDark });
        p1.drawText('• Quarterly productivity improved by 32% across key teams.', { x: 56, y: 642, size: 11.5, font: hReg, color: inkDark });
        p1.drawText('• Embedded graphics stay cleanly inside the converted Word document.', { x: 56, y: 622, size: 11.5, font: hReg, color: inkDark });
        if (embImg) {
          p1.drawImage(embImg, { x: 75, y: 410, width: 445, height: 173 });
        }
        p1.drawText('Switch to Word Preview above to inspect both the text flow and embedded chart.', { x: 56, y: 376, size: 11, font: hReg, color: inkMuted });

        p2.drawText('Next Steps & Review Checklist', { x: 56, y: 765, size: 18, font: hBold, color: inkBlue });
        p2.drawText('Try removing this page with the trash button or testing Undo/Redo before saving your editable .docx.', { x: 56, y: 728, size: 11.5, font: hReg, color: inkDark });
      }

      var pdfBytes = await pdfDoc.save();
      var fname = ar ? 'ملف-تجريبي-تقرير-PDF.pdf' : 'sample-report.pdf';
      var sampleFile = new File([pdfBytes], fname, { type: 'application/pdf' });
      await addFiles([sampleFile]);
      renderAllViews();
      updateUndoRedoButtons();
      updateControlsDisabled();
    } catch (_err) {
      showToast(tr('ptw_err_corrupt_pdf', 'Could not read PDF structure.'), 'err');
    }
  }

  /* ----- Event Bindings & Keyboard Shortcuts (e.code) ----- */
  function openFilePicker() {
    if (!els.fileInput || state.isReading || state.isExporting) return;
    els.fileInput.value = '';
    els.fileInput.click();
  }

  function bindEvents() {
    if (els.fileInput) {
      els.fileInput.addEventListener('change', function (e) {
        if (e.target && e.target.files) addFiles(e.target.files);
      });
    }
    if (els.btnAddFiles) els.btnAddFiles.addEventListener('click', openFilePicker);
    if (els.btnInlineAdd) els.btnInlineAdd.addEventListener('click', openFilePicker);
    if (els.btnMobAdd) els.btnMobAdd.addEventListener('click', openFilePicker);
    if (els.btnSampleTop) els.btnSampleTop.addEventListener('click', loadSamplePdfFile);
    if (els.btnSampleDrop) {
      els.btnSampleDrop.addEventListener('click', function (e) {
        e.stopPropagation();
        loadSamplePdfFile();
      });
    }

    if (els.dropCard) {
      els.dropCard.addEventListener('click', openFilePicker);
      els.dropCard.addEventListener('keydown', function (e) {
        if (e.target !== els.dropCard) return;
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          openFilePicker();
        }
      });
    }

    if (els.stageDrop) {
      els.stageDrop.addEventListener('dragenter', function (e) {
        e.preventDefault();
        state.dragDepth++;
        els.stageDrop.classList.add('is-dragover');
      });
      els.stageDrop.addEventListener('dragover', function (e) {
        e.preventDefault();
      });
      els.stageDrop.addEventListener('dragleave', function (e) {
        e.preventDefault();
        state.dragDepth = Math.max(0, state.dragDepth - 1);
        if (state.dragDepth === 0) els.stageDrop.classList.remove('is-dragover');
      });
      els.stageDrop.addEventListener('drop', function (e) {
        e.preventDefault();
        state.dragDepth = 0;
        els.stageDrop.classList.remove('is-dragover');
        if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
      });
    }

    if (els.btnUndo) els.btnUndo.addEventListener('click', undo);
    if (els.btnMobUndo) els.btnMobUndo.addEventListener('click', undo);
    if (els.btnRedo) els.btnRedo.addEventListener('click', redo);
    if (els.btnRestore) els.btnRestore.addEventListener('click', restoreDeletedPages);
    if (els.btnClearAll) els.btnClearAll.addEventListener('click', clearAll);
    if (els.btnSelAll) els.btnSelAll.addEventListener('click', selectAllPages);
    if (els.btnSelOdd) els.btnSelOdd.addEventListener('click', function () { selectOddOrEvenPages(true); });
    if (els.btnSelEven) els.btnSelEven.addEventListener('click', function () { selectOddOrEvenPages(false); });
    if (els.btnDeselAll) els.btnDeselAll.addEventListener('click', deselectAllPages);
    if (els.btnDelSel) els.btnDelSel.addEventListener('click', deleteSelectedPages);
    if (els.btnDelOdd) els.btnDelOdd.addEventListener('click', function () { deleteOddOrEvenPages(true); });
    if (els.btnDelEven) els.btnDelEven.addEventListener('click', function () { deleteOddOrEvenPages(false); });
    if (els.btnReverseOrder) els.btnReverseOrder.addEventListener('click', reversePagesOrder);
    if (els.btnRestoreOrder) els.btnRestoreOrder.addEventListener('click', restoreOriginalPagesOrder);

    if (els.btnStageCancel) {
      els.btnStageCancel.addEventListener('click', function () {
        state.loadCancelled = true;
      });
    }
    if (els.btnCancel) {
      els.btnCancel.addEventListener('click', function () {
        state.exportCancelled = true;
      });
    }
    if (els.btnCloseNotice) {
      els.btnCloseNotice.addEventListener('click', function () {
        state.customNotice = null;
        state.noticeDismissed = true;
        renderNoticeBanner();
      });
    }

    // View Switch (PDF Pages vs Live Word Preview)
    if (els.viewSwitch) {
      els.viewSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ptw-view]');
        if (!btn) return;
        var mode = btn.getAttribute('data-ptw-view');
        if (mode !== 'pages' && mode !== 'word') return;
        state.viewMode = mode;
        var btns = els.viewSwitch.querySelectorAll('[data-ptw-view]');
        for (var i = 0; i < btns.length; i++) {
          var active = btns[i] === btn;
          btns[i].classList.toggle('is-active', active);
          btns[i].setAttribute('aria-selected', active ? 'true' : 'false');
        }
        renderActiveStageView();
      });
    }

    // Thumbnail Zoom Switch
    if (els.zoomSwitch) {
      var initBtns = els.zoomSwitch.querySelectorAll('[data-zoom]');
      for (var z = 0; z < initBtns.length; z++) {
        initBtns[z].classList.toggle('is-active', initBtns[z].getAttribute('data-zoom') === state.zoomLevel);
      }
      els.zoomSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-zoom]');
        if (!btn) return;
        var zm = btn.getAttribute('data-zoom');
        if (zm !== 'sm' && zm !== 'md' && zm !== 'lg') return;
        state.zoomLevel = zm;
        safeStorageSet(ZOOM_STORAGE_KEY, zm);
        var btns = els.zoomSwitch.querySelectorAll('[data-zoom]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i] === btn);
        }
        if (state.viewMode === 'pages' && state.pages.length > 0) {
          renderPageGrid();
        }
      });
    }

    // Page Range Input
    if (els.inpRange) {
      els.inpRange.addEventListener('input', function () {
        state.rangeRaw = els.inpRange.value;
        updateStatsAndRangeHint();
        updateControlsDisabled();
        if (state.pages.length > 0) {
          renderActiveStageView();
        }
      });
    }
    if (els.btnClearRange) {
      els.btnClearRange.addEventListener('click', function () {
        if (els.inpRange) els.inpRange.value = '';
        state.rangeRaw = '';
        updateStatsAndRangeHint();
        updateControlsDisabled();
        if (state.pages.length > 0) renderActiveStageView();
      });
    }

    // Conversion Mode (Flow vs Pages)
    if (els.modeSwitch) {
      els.modeSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ptw-mode]');
        if (!btn) return;
        var m = btn.getAttribute('data-ptw-mode');
        if (m !== 'flow' && m !== 'pages') return;
        state.conversionMode = m;
        var cards = els.modeSwitch.querySelectorAll('[data-ptw-mode]');
        for (var i = 0; i < cards.length; i++) {
          cards[i].classList.toggle('is-active', cards[i] === btn);
        }
        if (state.viewMode === 'word' && state.pages.length > 0) {
          renderWordPreview();
        }
      });
    }

    // Text Direction Switch (Auto RTL/LTR, Arabic RTL, English LTR)
    if (els.dirSwitch) {
      els.dirSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ptw-dir]');
        if (!btn) return;
        var d = btn.getAttribute('data-ptw-dir');
        if (d !== 'auto' && d !== 'rtl' && d !== 'ltr') return;
        state.textDirection = d;
        var btns = els.dirSwitch.querySelectorAll('[data-ptw-dir]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i] === btn);
        }
        if (state.viewMode === 'word' && state.pages.length > 0) {
          renderWordPreview();
        }
      });
    }

    // Include Embedded Images Toggle
    if (els.chkIncludeImages) {
      els.chkIncludeImages.addEventListener('change', function () {
        state.includeImages = Boolean(els.chkIncludeImages.checked);
        if (state.viewMode === 'word' && state.pages.length > 0) {
          renderWordPreview();
        }
      });
    }

    // Remove Repeated Headers & Page Numbers Toggle
    if (els.chkFilterHeaders) {
      els.chkFilterHeaders.addEventListener('change', function () {
        state.filterHeadersFooters = Boolean(els.chkFilterHeaders.checked);
        if (state.viewMode === 'word' && state.pages.length > 0) {
          renderWordPreview();
        }
      });
    }

    // Batch Export Mode (Merge 1 Word vs ZIP Archive)
    if (els.batchSwitch) {
      els.batchSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ptw-batch]');
        if (!btn) return;
        var b = btn.getAttribute('data-ptw-batch');
        if (b !== 'merge' && b !== 'zip') return;
        state.batchMode = b;
        var btns = els.batchSwitch.querySelectorAll('[data-ptw-batch]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i] === btn);
        }
        updateOutputSuffix();
      });
    }

    // Export Buttons
    if (els.btnExport) els.btnExport.addEventListener('click', handleExport);
    if (els.btnTopMobExport) els.btnTopMobExport.addEventListener('click', handleExport);
    if (els.btnMobExport) els.btnMobExport.addEventListener('click', handleExport);

    // Mobile/Tablet Settings Sheet Toggle
    if (els.btnDockToggle && els.dock) {
      els.btnDockToggle.addEventListener('click', function () {
        var open = els.dock.classList.toggle('is-sheet-open');
        els.btnDockToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
    if (els.btnSheetClose && els.dock) {
      els.btnSheetClose.addEventListener('click', function () {
        els.dock.classList.remove('is-sheet-open');
        if (els.btnDockToggle) els.btnDockToggle.setAttribute('aria-expanded', 'false');
      });
    }

    // Modal Controls & Mouse Wheel Zoom
    if (els.btnModalClose) els.btnModalClose.addEventListener('click', closePreviewModal);
    if (els.previewModal) {
      els.previewModal.addEventListener('click', function (e) {
        if (e.target === els.previewModal) closePreviewModal();
      });
    }
    if (els.btnModalZoomIn) els.btnModalZoomIn.addEventListener('click', function () { stepModalZoom(0.25); });
    if (els.btnModalZoomOut) els.btnModalZoomOut.addEventListener('click', function () { stepModalZoom(-0.25); });
    if (els.btnModalZoomFit) {
      els.btnModalZoomFit.addEventListener('click', function () {
        state.modalZoomFactor = 1.0;
        applyModalDisplayZoom();
      });
    }
    if (els.modalBody) {
      els.modalBody.addEventListener('wheel', function (e) {
        if (!els.previewModal || !els.previewModal.classList.contains('is-open')) return;
        if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
          e.preventDefault();
          stepModalZoom(e.deltaY < 0 ? 0.15 : -0.15);
        }
      }, { passive: false });
    }
    if (els.btnModalPrev) {
      els.btnModalPrev.addEventListener('click', function () {
        if (state.modalIdx > 0) {
          state.modalIdx--;
          state.modalZoomFactor = 1.0;
          renderModalPage();
        }
      });
    }
    if (els.btnModalNext) {
      els.btnModalNext.addEventListener('click', function () {
        var visible = getVisiblePagesForView();
        if (state.modalIdx < visible.length - 1) {
          state.modalIdx++;
          state.modalZoomFactor = 1.0;
          renderModalPage();
        }
      });
    }

    // Keyboard Shortcuts via e.code (language-independent EN/AR)
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
      var inTextInput = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable);
      var modalOpen = els.previewModal && els.previewModal.classList.contains('is-open');

      if (modalOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          closePreviewModal();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          var goNext = isAr();
          var visibleL = getVisiblePagesForView();
          if (goNext && state.modalIdx < visibleL.length - 1) { state.modalIdx++; state.modalZoomFactor = 1.0; renderModalPage(); }
          else if (!goNext && state.modalIdx > 0) { state.modalIdx--; state.modalZoomFactor = 1.0; renderModalPage(); }
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          var goPrev = isAr();
          var visibleR = getVisiblePagesForView();
          if (goPrev && state.modalIdx > 0) { state.modalIdx--; state.modalZoomFactor = 1.0; renderModalPage(); }
          else if (!goPrev && state.modalIdx < visibleR.length - 1) { state.modalIdx++; state.modalZoomFactor = 1.0; renderModalPage(); }
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        handleExport();
        return;
      }

      if (inTextInput) return;

      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey))) {
        e.preventDefault();
        redo();
      }
    });

    // Re-render localized strings cleanly on language switch
    document.addEventListener('imgsfix:langchange', function () {
      renderAllViews();
      if (els.previewModal && els.previewModal.classList.contains('is-open')) {
        applyModalDisplayZoom();
      }
    });

    // Clean memory & canvas buffers when unloading tab
    window.addEventListener('beforeunload', cleanupAllWorkspace);
  }

  bindEvents();
  renderAllViews();
})();
