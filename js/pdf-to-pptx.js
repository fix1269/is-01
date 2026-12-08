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
  var MAX_CANVAS_PIXELS = 64000000;
  var MAX_HISTORY = 40;
  var EMU_PER_PT = 12700;
  var THUMB_TARGET_WIDTHS = { sm: 170, md: 230, lg: 320 };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var ZOOM_STORAGE_KEY = 'imgsfix_p2p_zoom';

  var FILE_PALETTE = [
    { fg: '#c2410c', bg: 'rgba(234, 88, 12, 0.13)', dot: '#ea580c' },
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' }
  ];

  var SLIDE_THEMES = {
    clean: {
      id: 'clean',
      bgHex: 'FFFFFF',
      bgCss: '#ffffff',
      titleHex: '0F172A',
      titleCss: '#0f172a',
      bodyHex: '1E293B',
      bodyCss: '#1e293b',
      mutedHex: '64748B',
      mutedCss: '#64748b',
      accentHex: '1A5FFF',
      accentCss: '#1a5fff',
      surfaceHex: 'F8FAFC',
      surfaceCss: '#f8fafc',
      borderCss: '#e2e8f0',
      hasAccentBar: false
    },
    light: {
      id: 'light',
      bgHex: 'F8FAFC',
      bgCss: '#f8fafc',
      titleHex: '0F172A',
      titleCss: '#0f172a',
      bodyHex: '1E293B',
      bodyCss: '#1e293b',
      mutedHex: '475569',
      mutedCss: '#475569',
      accentHex: '2563EB',
      accentCss: '#2563eb',
      surfaceHex: 'EFF6FF',
      surfaceCss: '#eff6ff',
      borderCss: '#cbd5e1',
      hasAccentBar: true
    },
    dark: {
      id: 'dark',
      bgHex: '0F172A',
      bgCss: '#0f172a',
      titleHex: 'F8FAFC',
      titleCss: '#f8fafc',
      bodyHex: 'E2E8F0',
      bodyCss: '#e2e8f0',
      mutedHex: '94A3B8',
      mutedCss: '#94a3b8',
      accentHex: '38BDF8',
      accentCss: '#38bdf8',
      surfaceHex: '1E293B',
      surfaceCss: '#1e293b',
      borderCss: '#334155',
      hasAccentBar: true
    }
  };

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

  function toArabicIndic(n) {
    var map = ['\u0660', '\u0661', '\u0662', '\u0663', '\u0664', '\u0665', '\u0666', '\u0667', '\u0668', '\u0669'];
    return String(n).replace(/\d/g, function (d) {
      return map[Number(d)];
    });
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
    var base = String(raw || fallback || 'converted-slides')
      .replace(/\.(pptx|ppsx|ppt|pdf|zip)$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'converted-slides';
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
      canvas.width = 1;
      canvas.height = 1;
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

  function yieldUi() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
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

  function isLineItalic(runs) {
    var totalChars = 0;
    var italicChars = 0;
    for (var i = 0; i < runs.length; i++) {
      var len = runs[i].text.trim().length;
      if (!len) continue;
      totalChars += len;
      if (runs[i].italic) italicChars += len;
    }
    return totalChars > 0 && italicChars >= totalChars * 0.72;
  }

  function joinLineRuns(sortedRuns, dir) {
    if (!sortedRuns.length) return '';
    var ordered = sortedRuns.slice();

    if (dir === 'rtl') {
      ordered.sort(function (a, b) {
        return b.x - a.x;
      });
      var fixed = [];
      var i = 0;
      while (i < ordered.length) {
        if (!RE_ARABIC.test(ordered[i].text) && RE_LATIN.test(ordered[i].text)) {
          var j = i;
          while (
            j < ordered.length &&
            !RE_ARABIC.test(ordered[j].text) &&
            (RE_LATIN.test(ordered[j].text) || /^[\d.,:/%\-()\s]+$/.test(ordered[j].text))
          ) {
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

        var targetW = srcW;
        var targetH = srcH;
        if (targetW > 1280 || targetH > 1280) {
          var scale = Math.min(1280 / targetW, 1280 / targetH);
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
              height: targetH,
              mime: 'image/png',
              ext: 'png'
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

  async function extractPageImages(pdfPage, pageWidth, pageHeight, urlRegistry) {
    var images = [];
    var pgW = Math.max(1, pageWidth || 595);
    var pgH = Math.max(1, pageHeight || 842);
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
            var yTop = Math.min(pgH, Math.max(0, ctm[5] + Math.max(0, ctm[3])));
            var xLeft = Math.max(0, Math.min(pgW - drawnW * 0.25, ctm[4]));
            images.push({
              id: 'b_' + state.nextBlockId++,
              kind: 'image',
              text: '',
              dir: 'ltr',
              y: yTop,
              colBand: 'full',
              xRatio: Math.max(0.02, Math.min(0.95, xLeft / pgW)),
              yTopRatio: Math.max(0.02, Math.min(0.95, (pgH - yTop) / pgH)),
              wRatio: Math.max(0.1, Math.min(0.94, drawnW / pgW)),
              hRatio: Math.max(0.08, Math.min(0.9, drawnH / pgH)),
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
            var yInlineTop = Math.min(pgH, Math.max(0, ctm[5] + Math.max(0, ctm[3])));
            var xInlineLeft = Math.max(0, Math.min(pgW - drawnIW * 0.25, ctm[4]));
            images.push({
              id: 'b_' + state.nextBlockId++,
              kind: 'image',
              text: '',
              dir: 'ltr',
              y: yInlineTop,
              colBand: 'full',
              xRatio: Math.max(0.02, Math.min(0.95, xInlineLeft / pgW)),
              yTopRatio: Math.max(0.02, Math.min(0.95, (pgH - yInlineTop) / pgH)),
              wRatio: Math.max(0.1, Math.min(0.94, drawnIW / pgW)),
              hRatio: Math.max(0.08, Math.min(0.9, drawnIH / pgH)),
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

  function normalizeDigits(str) {
    return String(str || '')
      .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); })
      .replace(/[،؛]/g, ',');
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
      if (!rec || !Array.isArray(rec.allSlideDescriptors)) continue;
      var pageList = rec.allSlideDescriptors;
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
        italic: isLineItalic(lg.runs),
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

  function appendLinesAsSlideBlocks(lines, bodySize, colW, pageHeight, outBlocks, sortWeightBase, colBand) {
    if (!lines || !lines.length) return;
    var classified = [];
    var estColW = Math.max(150, (colW || 595) * 0.68);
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
      if (ln.y >= pageHeight * 0.89) band = 'top';
      else if (ln.y <= pageHeight * 0.11) band = 'bottom';

      classified.push({
        kind: kind,
        text: finalText,
        dir: ln.dir,
        y: ln.y,
        width: ln.width,
        fontSize: ln.fontSize,
        bold: ln.bold,
        italic: ln.italic,
        band: band,
        colBand: colBand || 'full',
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
        prevBlock.colBand === item.colBand &&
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
          id: 'b_' + state.nextBlockId++,
          kind: item.kind,
          text: item.text,
          dir: item.dir,
          bold: item.bold,
          italic: item.italic,
          fontSize: item.fontSize,
          band: item.band,
          colBand: item.colBand,
          isStandalonePageNum: item.isStandalonePageNum,
          isHeaderFooter: item.isStandalonePageNum,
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
      var italic = /italic|oblique/i.test(fontFamily);
      var w = Math.max(0, Number(it.width) || 0);
      runs.push({
        text: text,
        x: Number(tx[4]) || 0,
        y: Number(tx[5]) || 0,
        w: w,
        fontSize: fontSize,
        bold: bold,
        italic: italic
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

        appendLinesAsSlideBlocks(topLines, bodySize, pageWidth, pageHeight, flowBlocks, undefined, 'full');
        if (regionDir === 'rtl') {
          appendLinesAsSlideBlocks(rightLines, bodySize, halfPageW, pageHeight, flowBlocks, colSplit.maxY - 1, 'right');
          appendLinesAsSlideBlocks(leftLines, bodySize, halfPageW, pageHeight, flowBlocks, colSplit.maxY - 2, 'left');
        } else {
          appendLinesAsSlideBlocks(leftLines, bodySize, halfPageW, pageHeight, flowBlocks, colSplit.maxY - 1, 'left');
          appendLinesAsSlideBlocks(rightLines, bodySize, halfPageW, pageHeight, flowBlocks, colSplit.maxY - 2, 'right');
        }
        appendLinesAsSlideBlocks(botLines, bodySize, pageWidth, pageHeight, flowBlocks, undefined, 'bot');
      } else {
        appendLinesAsSlideBlocks(allLinesForStats, bodySize, pageWidth, pageHeight, flowBlocks, undefined, 'full');
      }
    }

    var pageImages = await extractPageImages(pdfPage, pageWidth, pageHeight, urlRegistry);
    for (var im = 0; im < pageImages.length; im++) {
      pageImages[im]._orderY = pageImages[im].y;
      pageImages[im]._seq = 1000 + im;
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
    fileInput: document.getElementById('p2pFileInput'),
    btnAddFiles: document.getElementById('btnP2pAddFiles'),
    btnInlineAdd: document.getElementById('btnP2pInlineAdd'),
    btnSampleTop: document.getElementById('btnP2pSampleTop'),
    btnSampleDrop: document.getElementById('btnP2pSampleDrop'),
    btnUndo: document.getElementById('btnP2pUndo'),
    btnRedo: document.getElementById('btnP2pRedo'),
    btnRestore: document.getElementById('btnP2pRestore'),
    btnClearAll: document.getElementById('btnP2pClearAll'),
    btnSelAll: document.getElementById('btnP2pSelAll'),
    btnSelOdd: document.getElementById('btnP2pSelOdd'),
    btnSelEven: document.getElementById('btnP2pSelEven'),
    btnDeselAll: document.getElementById('btnP2pDeselAll'),
    btnDelSel: document.getElementById('btnP2pDelSel'),
    btnDelOdd: document.getElementById('btnP2pDelOdd'),
    btnDelEven: document.getElementById('btnP2pDelEven'),
    btnReverseOrder: document.getElementById('btnP2pReverseOrder'),
    btnRestoreOrder: document.getElementById('btnP2pRestoreOrder'),
    metaStats: document.getElementById('p2pMetaStats'),
    viewSwitch: document.getElementById('p2pViewSwitch'),
    zoomSwitch: document.getElementById('p2pZoomSwitch'),
    noticeBanner: document.getElementById('p2pNoticeBanner'),
    noticeBody: document.getElementById('p2pNoticeBody'),
    btnCloseNotice: document.getElementById('btnP2pCloseNotice'),
    docStrip: document.getElementById('p2pDocStrip'),
    stageDrop: document.getElementById('p2pStageDrop'),
    stageProgress: document.getElementById('p2pStageProgress'),
    stageProgFile: document.getElementById('p2pStageProgFile'),
    btnStageCancel: document.getElementById('btnP2pStageCancel'),
    stageProgFill: document.getElementById('p2pStageProgFill'),
    stageProgSub: document.getElementById('p2pStageProgSub'),
    dropzone: document.getElementById('p2pDropzone'),
    dropCard: document.getElementById('p2pDropCard'),
    gridScroll: document.getElementById('p2pGridScroll'),
    pageGrid: document.getElementById('p2pPageGrid'),
    slideScroll: document.getElementById('p2pSlideScroll'),
    dock: document.getElementById('p2pDock'),
    dockBody: document.getElementById('p2pDockBody'),
    btnDockToggle: document.getElementById('btnP2pDockToggle'),
    btnSheetClose: document.getElementById('btnP2pSheetClose'),
    btnTopMobExport: document.getElementById('btnP2pTopMobExport'),
    fileCountMeta: document.getElementById('p2pFileCountMeta'),
    fileList: document.getElementById('p2pFileList'),
    inpRange: document.getElementById('inpP2pRange'),
    btnClearRange: document.getElementById('btnP2pClearRange'),
    rangeHint: document.getElementById('p2pRangeHint'),
    modeSwitch: document.getElementById('p2pModeSwitch'),
    ratioSwitch: document.getElementById('p2pRatioSwitch'),
    themeSwitch: document.getElementById('p2pThemeSwitch'),
    dirSwitch: document.getElementById('p2pDirSwitch'),
    dirSection: document.getElementById('p2pDirSection'),
    editableOptsWrap: document.getElementById('p2pEditableOptsWrap'),
    chkIncludeImages: document.getElementById('chkP2pIncludeImages'),
    chkFilterHeaders: document.getElementById('chkP2pFilterHeaders'),
    chkSlideNumbers: document.getElementById('chkP2pSlideNumbers'),
    batchModeBox: document.getElementById('p2pBatchModeBox'),
    batchSwitch: document.getElementById('p2pBatchSwitch'),
    inpOutName: document.getElementById('inpP2pOutName'),
    outSuffix: document.getElementById('p2pOutSuffix'),
    progressBox: document.getElementById('p2pProgressBox'),
    progressText: document.getElementById('p2pProgressText'),
    btnCancel: document.getElementById('btnP2pCancel'),
    progressFill: document.getElementById('p2pProgressFill'),
    btnExport: document.getElementById('btnP2pExport'),
    ctaLabel: document.getElementById('p2pCtaLabel'),
    btnMobAdd: document.getElementById('btnP2pMobAdd'),
    btnMobUndo: document.getElementById('btnP2pMobUndo'),
    btnMobExport: document.getElementById('btnP2pMobExport'),
    previewModal: document.getElementById('p2pPreviewModal'),
    modalTitle: document.getElementById('p2pModalTitle'),
    btnModalZoomOut: document.getElementById('btnP2pModalZoomOut'),
    btnModalZoomFit: document.getElementById('btnP2pModalZoomFit'),
    btnModalZoomIn: document.getElementById('btnP2pModalZoomIn'),
    btnModalClose: document.getElementById('btnP2pModalClose'),
    modalBody: document.getElementById('p2pModalBody'),
    modalStage: document.getElementById('p2pModalStage'),
    modalCanvas: document.getElementById('p2pModalCanvas'),
    btnModalPrev: document.getElementById('btnP2pModalPrev'),
    btnModalNext: document.getElementById('btnP2pModalNext'),
    modalCounter: document.getElementById('p2pModalCounter')
  };

  /* ----- Workspace State ----- */
  var savedZoom = safeStorageGet(ZOOM_STORAGE_KEY);
  var initialZoom = (savedZoom === 'sm' || savedZoom === 'md' || savedZoom === 'lg') ? savedZoom : 'md';

  var state = {
    files: Object.create(null), // fileId -> { id, loadSeq, name, size, color, pageCount, pdfjsDoc, isScanned, allSlideDescriptors, extractedUrls }
    fileOrder: [],
    slides: [], // active visible slide descriptors { uid, fileId, pageIndex, width, height, isSplitContinuation, blocks, charCount, imageCount, pageDir }
    activeFilterFileId: 'all',
    zoomLevel: initialZoom,
    viewMode: 'slides', // 'pages' | 'slides'
    conversionMode: 'editable', // 'editable' | 'visual'
    aspectRatio: '16:9', // '16:9' | '4:3' | 'match'
    slideTheme: 'clean', // 'clean' | 'light' | 'dark'
    textDirection: 'auto', // 'auto' | 'rtl' | 'ltr'
    includeImages: true,
    filterHeadersFooters: true,
    addSlideNumbers: false,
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
    nextSlideNum: 1,
    nextBlockId: 1,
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
  function cloneSlidesList(arr) {
    return arr.map(function (s) {
      return {
        uid: s.uid,
        fileId: s.fileId,
        pageIndex: s.pageIndex,
        width: s.width,
        height: s.height,
        isSplitContinuation: Boolean(s.isSplitContinuation),
        blocks: Array.isArray(s.blocks)
          ? s.blocks.map(function (b) { return Object.assign({}, b); })
          : [],
        charCount: s.charCount,
        imageCount: s.imageCount,
        pageDir: s.pageDir
      };
    });
  }

  function pushSnapshot() {
    var snap = {
      slides: cloneSlidesList(state.slides),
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
    state.slides = cloneSlidesList(snap.slides);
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
    var activePageKeys = Object.create(null);
    for (var i = 0; i < state.slides.length; i++) {
      activePageKeys[state.slides[i].fileId + ':' + state.slides[i].pageIndex] = true;
    }
    var deleted = 0;
    for (var f = 0; f < state.fileOrder.length; f++) {
      var rec = state.files[state.fileOrder[f]];
      if (!rec) continue;
      for (var p = 0; p < rec.allSlideDescriptors.length; p++) {
        var sd = rec.allSlideDescriptors[p];
        if (!activePageKeys[sd.fileId + ':' + sd.pageIndex]) deleted++;
      }
    }
    return deleted;
  }

  function restoreDeletedPages() {
    if (state.isExporting || state.isReading) return;
    var rebuilt = [];
    for (var f = 0; f < state.fileOrder.length; f++) {
      var rec = state.files[state.fileOrder[f]];
      if (!rec) continue;
      for (var p = 0; p < rec.allSlideDescriptors.length; p++) {
        rebuilt.push(rec.allSlideDescriptors[p]);
      }
    }
    if (!rebuilt.length) return;
    state.slides = cloneSlidesList(rebuilt);
    state.selectedUids.clear();
    pushSnapshot();
    renderAllViews();
    showToast(tr('p2p_toast_restored', 'Original slides and deleted pages restored.'), 'success');
  }

  function updateBulkActionsUi() {
    var activeSet = new Set();
    for (var i = 0; i < state.slides.length; i++) activeSet.add(state.slides[i].uid);
    state.selectedUids.forEach(function (uid) {
      if (!activeSet.has(uid)) state.selectedUids.delete(uid);
    });

    var vis = getVisibleSlidesForView();
    var hasSlides = vis.length > 0;
    var selCount = state.selectedUids.size;
    var busy = state.isReading || state.isExporting;

    if (els.btnSelAll) els.btnSelAll.disabled = !hasSlides || selCount === vis.length || busy;
    if (els.btnSelOdd) els.btnSelOdd.disabled = !hasSlides || busy;
    if (els.btnSelEven) els.btnSelEven.disabled = !hasSlides || busy;
    if (els.btnDeselAll) els.btnDeselAll.disabled = !selCount || busy;
    if (els.btnDelSel) {
      els.btnDelSel.disabled = !selCount || busy;
      els.btnDelSel.textContent = tr('pdf_ms_del_selected', 'Delete Selected (0)').replace(/\(\d+\)|\(\u0660\)/, '(' + selCount + ')');
      if (els.btnDelSel.textContent.indexOf('(') === -1) els.btnDelSel.textContent += ' (' + selCount + ')';
    }
    if (els.btnDelOdd) els.btnDelOdd.disabled = !hasSlides || busy;
    if (els.btnDelEven) els.btnDelEven.disabled = vis.length < 2 || busy;
    if (els.btnReverseOrder) els.btnReverseOrder.disabled = vis.length < 2 || busy;
    if (els.btnRestoreOrder) els.btnRestoreOrder.disabled = !state.slides.length || busy;
  }

  function selectOddOrEvenSlides(wantOdd) {
    if (state.isExporting || state.isReading) return;
    var vis = getVisibleSlidesForView();
    if (!vis.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < vis.length; i++) {
      var pos1 = i + 1;
      if ((pos1 % 2 === 1) === wantOdd) state.selectedUids.add(vis[i].uid);
    }
    renderActiveStageView();
    updateBulkActionsUi();
  }

  function selectAllSlides() {
    if (state.isExporting || state.isReading) return;
    var vis = getVisibleSlidesForView();
    if (!vis.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < vis.length; i++) state.selectedUids.add(vis[i].uid);
    renderActiveStageView();
    updateBulkActionsUi();
  }

  function deselectAllSlides() {
    if (!state.selectedUids.size) return;
    state.selectedUids.clear();
    renderActiveStageView();
    updateBulkActionsUi();
  }

  function deleteSelectedSlides() {
    if (state.isExporting || state.isReading || !state.selectedUids.size) return;
    var next = state.slides.filter(function (s) { return !state.selectedUids.has(s.uid); });
    if (next.length === state.slides.length) return;
    state.selectedUids.clear();
    state.slides = next;
    pushSnapshot();
    renderAllViews();
  }

  function deleteOddOrEvenSlides(wantOdd) {
    if (state.isExporting || state.isReading) return;
    var vis = getVisibleSlidesForView();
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
    state.slides = state.slides.filter(function (s) { return !removeUids.has(s.uid); });
    pushSnapshot();
    renderAllViews();
  }

  function reverseSlidesOrder() {
    if (state.isExporting || state.isReading) return;
    var vis = getVisibleSlidesForView();
    if (vis.length < 2) return;
    if (state.activeFilterFileId === 'all') {
      state.slides.reverse();
    } else {
      var revSub = vis.slice().reverse();
      var k = 0;
      for (var i = 0; i < state.slides.length; i++) {
        if (state.slides[i].fileId === state.activeFilterFileId) {
          state.slides[i] = revSub[k++];
        }
      }
    }
    pushSnapshot();
    renderAllViews();
  }

  function restoreOriginalSlidesOrder() {
    if (state.isExporting || state.isReading || !state.slides.length) return;
    var activePageKeys = Object.create(null);
    for (var i = 0; i < state.slides.length; i++) {
      activePageKeys[state.slides[i].fileId + ':' + state.slides[i].pageIndex] = true;
    }

    if (state.activeFilterFileId === 'all') {
      state.fileOrder.sort(function (a, b) {
        return ((state.files[a] && state.files[a].loadSeq) || 0) - ((state.files[b] && state.files[b].loadSeq) || 0);
      });
    }
    var rebuilt = [];
    for (var f = 0; f < state.fileOrder.length; f++) {
      var rec = state.files[state.fileOrder[f]];
      if (!rec) continue;
      for (var p = 0; p < rec.allSlideDescriptors.length; p++) {
        var sd = rec.allSlideDescriptors[p];
        if (activePageKeys[sd.fileId + ':' + sd.pageIndex]) {
          rebuilt.push(sd);
        }
      }
    }
    state.slides = cloneSlidesList(rebuilt);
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

  /* ----- Page Range Parser & Slide Filtering ----- */
  function parsePageRange(raw, maxSlide) {
    var cleaned = normalizeDigits(raw).trim();
    if (!cleaned) {
      return { valid: true, set: null, count: maxSlide };
    }
    if (maxSlide <= 0) {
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
        var hi = Math.min(maxSlide, Math.max(a, b));
        for (var p = lo; p <= hi; p++) set.add(p);
      } else if (/^\d+$/.test(token)) {
        var num = parseInt(token, 10);
        if (num < 1) return { valid: false, set: null, count: 0 };
        if (num <= maxSlide) set.add(num);
      } else {
        return { valid: false, set: null, count: 0 };
      }
    }
    if (set.size === 0) {
      return { valid: false, set: null, count: 0 };
    }
    return { valid: true, set: set, count: set.size };
  }

  function getVisibleSlidesForView() {
    if (state.activeFilterFileId === 'all') return state.slides;
    return state.slides.filter(function (s) {
      return s.fileId === state.activeFilterFileId;
    });
  }

  function getSelectedSlidesForExport() {
    var total = state.slides.length;
    var parsed = parsePageRange(state.rangeRaw, total);
    if (!parsed.valid) return [];
    if (!parsed.set) return state.slides.slice();
    var out = [];
    for (var i = 0; i < state.slides.length; i++) {
      if (parsed.set.has(i + 1)) out.push(state.slides[i]);
    }
    return out;
  }

  function getSlideGlobalIndex(uid) {
    for (var i = 0; i < state.slides.length; i++) {
      if (state.slides[i].uid === uid) return i + 1;
    }
    return -1;
  }

  function findSlideIndexByUid(uid) {
    for (var i = 0; i < state.slides.length; i++) {
      if (state.slides[i].uid === uid) return i;
    }
    return -1;
  }

  /* ----- Notice Banner (Encrypted PDF or Scanned Guidance) ----- */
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

    if (scannedNames.length > 0 && state.conversionMode === 'editable') {
      els.noticeBanner.classList.remove('hide', 'is-err');
      var msg = document.createElement('span');
      msg.textContent = tr(
        'p2p_scanned_notice',
        'Scanned image-only pages detected with no selectable text. Switch to Exact Visual Slides for crisp full-page slide snapshots:'
      );
      var btnSwitch = document.createElement('button');
      btnSwitch.type = 'button';
      btnSwitch.className = 'p2p-notice-btn';
      btnSwitch.textContent = tr('p2p_switch_visual_btn', 'Switch to Exact Visual Slides');
      btnSwitch.addEventListener('click', function () {
        setConversionMode('visual');
      });
      els.noticeBody.appendChild(msg);
      els.noticeBody.appendChild(btnSwitch);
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
        showToast(tr('pdf_ms_err_type', 'Only valid .pdf files are supported.'), 'error');
        continue;
      }
      if (f.size <= 0) {
        showToast(tr('ptw_err_empty_pdf', 'The selected PDF file appears to be empty.'), 'error');
        continue;
      }
      if (currentBytes + f.size > MAX_TOTAL_BYTES) {
        showToast(tr('pdf_ms_err_size', 'Cannot add this file because it exceeds the maximum browser workspace limit (100 MB total).'), 'error');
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
          tr('p2p_reading_pdf', 'Reading PDF pages & building slides...'),
          Math.round((idx / candidates.length) * 100)
        );

        var arrayBuf = await file.arrayBuffer();
        var bytes = new Uint8Array(arrayBuf);
        if (!hasPdfMagicHeader(bytes)) {
          showToast(tr('pdf_ms_err_header', 'Invalid PDF signature (%PDF- missing).'), 'error');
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
          var isEnc = Boolean(
            (window.imgsfix && window.imgsfix.isEncryptedPdfError && window.imgsfix.isEncryptedPdfError(pdfErr)) ||
            (pdfErr && (pdfErr.name === 'PasswordException' || pdfErr.code === 1 || /password|encrypt|encrypted/i.test(String(pdfErr.name || '') + ' ' + String(pdfErr.message || ''))))
          );
          if (isEnc) {
            anyEncrypted = true;
            var encMsg = (file.name ? file.name + ' — ' : '') + tr('pdf_ms_err_encrypted', 'Cannot open this PDF because it is password-protected or encrypted. Please remove the password first, then upload it again.');
            state.customNotice = {
              type: 'err',
              message: encMsg
            };
            showToast(encMsg, 'error');
          } else {
            showToast(tr('pdf_ms_err_corrupt', 'Could not read or parse PDF file: ') + file.name, 'error');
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
            uid: 's_' + state.nextSlideNum++,
            fileId: fileId,
            pageIndex: p,
            width: vp.width || 595,
            height: vp.height || 842,
            isSplitContinuation: false,
            blocks: structure.blocks,
            charCount: structure.charCount,
            imageCount: structure.imageCount || 0,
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
          allSlideDescriptors: descriptors,
          extractedUrls: urlRegistry
        };
        state.fileOrder.push(fileId);
        for (var d = 0; d < descriptors.length; d++) {
          state.slides.push(descriptors[d]);
        }
        addedCount++;
      }

      if (addedCount > 0) {
        markRepeatedHeadersFooters();
        if (state.fileOrder.length === 1 && els.inpOutName && (!els.inpOutName.value || els.inpOutName.value === 'converted-slides')) {
          els.inpOutName.value = sanitizeFilename(state.files[state.fileOrder[0]].name, 'converted-slides');
        }
        pushSnapshot();
        renderAllViews();
        showToast(tr('p2p_toast_loaded', 'PDF slides ready for editing & PowerPoint export.'), 'success');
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

  /* ----- Thumbnail Queue & Lazy Observer (PDF Pages View) ----- */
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
    var slideDesc = null;
    for (var i = 0; i < state.slides.length; i++) {
      if (state.slides[i].uid === uid) {
        slideDesc = state.slides[i];
        break;
      }
    }
    if (!slideDesc) return;
    var fileRec = state.files[slideDesc.fileId];
    if (!fileRec || !fileRec.pdfjsDoc) return;
    var canvas = card.querySelector('.p2p-thumb-canvas');
    if (!canvas) return;

    activeThumbJobs++;
    card.dataset.rendered = '1';

    fileRec.pdfjsDoc.getPage(slideDesc.pageIndex).then(function (pdfPage) {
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

  /* ----- Workspace Rendering (Queue, Filter Pills, PDF Pages Grid) ----- */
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
    allBtn.className = 'p2p-doc-pill' + (state.activeFilterFileId === 'all' ? ' is-active' : '');
    allBtn.setAttribute('role', 'tab');
    allBtn.setAttribute('aria-selected', state.activeFilterFileId === 'all' ? 'true' : 'false');
    allBtn.textContent = tr('ptw_all_files', 'All Files') + ' (' + state.slides.length + ')';
    allBtn.addEventListener('click', function () {
      state.activeFilterFileId = 'all';
      renderDocFilterStrip();
      renderActiveStageView();
      updateBulkActionsUi();
    });
    els.docStrip.appendChild(allBtn);

    for (var i = 0; i < state.fileOrder.length; i++) {
      (function (fid) {
        var rec = state.files[fid];
        if (!rec) return;
        var count = 0;
        for (var p = 0; p < state.slides.length; p++) {
          if (state.slides[p].fileId === fid) count++;
        }
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'p2p-doc-pill' + (state.activeFilterFileId === fid ? ' is-active' : '');
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', state.activeFilterFileId === fid ? 'true' : 'false');

        var dot = document.createElement('span');
        dot.className = 'p2p-file-dot';
        dot.style.background = rec.color.dot;
        btn.appendChild(dot);

        var nameTxt = document.createElement('span');
        nameTxt.textContent = (rec.name.length > 22 ? rec.name.slice(0, 20) + '…' : rec.name) + ' (' + count + ')';
        btn.appendChild(nameTxt);

        btn.addEventListener('click', function () {
          state.activeFilterFileId = fid;
          renderDocFilterStrip();
          renderActiveStageView();
          updateBulkActionsUi();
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
      emptyP.className = 'p2p-file-empty';
      emptyP.textContent = tr('ptw_no_files', 'No documents loaded yet.');
      els.fileList.appendChild(emptyP);
      return;
    }

    for (var i = 0; i < state.fileOrder.length; i++) {
      (function (fid, index) {
        var rec = state.files[fid];
        if (!rec) return;
        var activeCount = 0;
        for (var p = 0; p < state.slides.length; p++) {
          if (state.slides[p].fileId === fid) activeCount++;
        }

        var row = document.createElement('div');
        row.className = 'p2p-file-item';

        var info = document.createElement('div');
        info.className = 'p2p-file-item-info';

        var dot = document.createElement('span');
        dot.className = 'p2p-file-dot';
        dot.style.background = rec.color.dot;
        info.appendChild(dot);

        var badge = document.createElement('span');
        badge.className = 'p2p-file-ext';
        badge.textContent = 'PDF';
        info.appendChild(badge);

        var nm = document.createElement('span');
        nm.className = 'p2p-file-name';
        nm.title = rec.name;
        nm.textContent = rec.name;
        info.appendChild(nm);

        var pg = document.createElement('span');
        pg.className = 'p2p-file-sub';
        pg.textContent = activeCount + (isAr() ? ' ش' : 's');
        info.appendChild(pg);

        row.appendChild(info);

        var acts = document.createElement('div');
        acts.className = 'p2p-file-actions';

        var btnUp = document.createElement('button');
        btnUp.type = 'button';
        btnUp.className = 'p2p-file-mv';
        btnUp.textContent = '▲';
        btnUp.disabled = index === 0 || state.isExporting;
        btnUp.setAttribute('aria-label', tr('ptw_move_up', 'Move file up'));
        btnUp.title = tr('ptw_move_up', 'Move file up');
        btnUp.addEventListener('click', function () { moveFile(index, -1); });

        var btnDn = document.createElement('button');
        btnDn.type = 'button';
        btnDn.className = 'p2p-file-mv';
        btnDn.textContent = '▼';
        btnDn.disabled = index === state.fileOrder.length - 1 || state.isExporting;
        btnDn.setAttribute('aria-label', tr('ptw_move_down', 'Move file down'));
        btnDn.title = tr('ptw_move_down', 'Move file down');
        btnDn.addEventListener('click', function () { moveFile(index, 1); });

        var btnRm = document.createElement('button');
        btnRm.type = 'button';
        btnRm.className = 'p2p-file-rm';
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

    var newSlides = [];
    for (var i = 0; i < state.fileOrder.length; i++) {
      var fid = state.fileOrder[i];
      for (var p = 0; p < state.slides.length; p++) {
        if (state.slides[p].fileId === fid) newSlides.push(state.slides[p]);
      }
    }
    state.slides = newSlides;
    pushSnapshot();
    renderAllViews();
  }

  function removeFile(fileId) {
    if (state.isExporting || state.isReading) return;
    state.fileOrder = state.fileOrder.filter(function (id) { return id !== fileId; });
    state.slides = state.slides.filter(function (s) { return s.fileId !== fileId; });
    if (state.activeFilterFileId === fileId) state.activeFilterFileId = 'all';
    pushSnapshot();
    renderAllViews();
  }

  function deleteSingleSlide(uid) {
    if (state.isExporting || state.isReading) return;
    var next = state.slides.filter(function (s) { return s.uid !== uid; });
    if (next.length === state.slides.length) return;
    state.selectedUids.delete(uid);
    state.slides = next;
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

    els.pageGrid.className = 'p2p-page-grid is-zoom-' + state.zoomLevel;

    var visibleSlides = getVisibleSlidesForView();
    var parsedRange = parsePageRange(state.rangeRaw, state.slides.length);

    for (var i = 0; i < visibleSlides.length; i++) {
      (function (slideDesc) {
        var fileRec = state.files[slideDesc.fileId];
        if (!fileRec) return;
        var globalIdx = getSlideGlobalIndex(slideDesc.uid);
        var isFilteredOut = parsedRange.valid && parsedRange.set && !parsedRange.set.has(globalIdx);
        var isSelected = state.selectedUids.has(slideDesc.uid);

        var card = document.createElement('div');
        card.className = 'p2p-page-card' + (isFilteredOut ? ' is-filtered-out' : '') + (isSelected ? ' is-selected' : '');
        card.setAttribute('role', 'listitem');
        card.dataset.uid = slideDesc.uid;
        card.dataset.rendered = '0';

        var head = document.createElement('div');
        head.className = 'p2p-page-card-head';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'p2p-card-check';
        chk.checked = isSelected;
        chk.setAttribute('aria-label', tr('pdf_ms_toggle_select', 'Select page') + ' ' + globalIdx);
        chk.addEventListener('change', function (e) {
          e.stopPropagation();
          if (chk.checked) state.selectedUids.add(slideDesc.uid);
          else state.selectedUids.delete(slideDesc.uid);
          card.classList.toggle('is-selected', chk.checked);
          updateBulkActionsUi();
        });
        head.appendChild(chk);

        var tag = document.createElement('span');
        tag.className = 'p2p-page-doc-tag';
        tag.style.setProperty('--file-fg', fileRec.color.fg);
        tag.style.setProperty('--file-bg', fileRec.color.bg);
        tag.title = fileRec.name;
        tag.textContent = fileRec.name;
        head.appendChild(tag);

        var headActs = document.createElement('div');
        headActs.className = 'p2p-page-head-actions';

        var numLbl = document.createElement('span');
        numLbl.className = 'p2p-page-num-lbl';
        numLbl.textContent = '#' + globalIdx;
        headActs.appendChild(numLbl);

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'p2p-card-del';
        delBtn.setAttribute('aria-label', tr('p2p_delete_slide', 'Delete slide'));
        delBtn.title = tr('p2p_delete_slide', 'Delete slide');
        delBtn.disabled = state.isExporting;
        delBtn.appendChild(createSvgIcon(['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'], 13));
        delBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          deleteSingleSlide(slideDesc.uid);
        });
        headActs.appendChild(delBtn);

        head.appendChild(headActs);
        card.appendChild(head);

        var frame = document.createElement('div');
        frame.className = 'p2p-thumb-frame';
        var ar = (slideDesc.width && slideDesc.height) ? (slideDesc.width / slideDesc.height) : 0.707;
        frame.style.setProperty('--sheet-ar', ar.toFixed(4));

        var canvas = document.createElement('canvas');
        canvas.className = 'p2p-thumb-canvas';
        frame.appendChild(canvas);

        var zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className = 'p2p-zoom-btn';
        zoomBtn.setAttribute('aria-label', tr('pdf_full_page_preview', 'Full Page Preview'));
        zoomBtn.title = tr('pdf_full_page_preview', 'Full Page Preview');
        zoomBtn.appendChild(createSvgIcon(['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.35-4.35', 'M11 8v6', 'M8 11h6'], 15));
        zoomBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          openPreviewModal(slideDesc.uid);
        });
        frame.appendChild(zoomBtn);

        frame.addEventListener('click', function () {
          openPreviewModal(slideDesc.uid);
        });

        card.appendChild(frame);
        els.pageGrid.appendChild(card);

        if (thumbObserver) {
          thumbObserver.observe(card);
        } else {
          queueThumbnailRender(card);
        }
      })(visibleSlides[i]);
    }
  }

  /* ----- Interactive Slide Split, Merge & Delete Actions ----- */
  function isBlockVisibleOnSlide(block) {
    if (!block) return false;
    if (block.kind === 'image') return Boolean(state.includeImages && block.objectUrl);
    if (state.filterHeadersFooters && block.isHeaderFooter) return false;
    return true;
  }

  function getVisibleBlocksForSlide(slide) {
    var out = [];
    if (!slide || !Array.isArray(slide.blocks)) return out;
    for (var i = 0; i < slide.blocks.length; i++) {
      if (isBlockVisibleOnSlide(slide.blocks[i])) {
        out.push({ block: slide.blocks[i], rawIndex: i });
      }
    }
    return out;
  }

  function splitSlideBeforeBlock(slideUid, rawBlockIndex) {
    if (state.isExporting || state.isReading) return;
    var sIdx = findSlideIndexByUid(slideUid);
    if (sIdx === -1) return;
    var slide = state.slides[sIdx];
    if (!slide || !Array.isArray(slide.blocks) || rawBlockIndex <= 0 || rawBlockIndex >= slide.blocks.length) return;

    var headBlocks = slide.blocks.slice(0, rawBlockIndex);
    var tailBlocks = slide.blocks.slice(rawBlockIndex);

    slide.blocks = headBlocks;
    var newSlide = {
      uid: 's_' + state.nextSlideNum++,
      fileId: slide.fileId,
      pageIndex: slide.pageIndex,
      width: slide.width,
      height: slide.height,
      isSplitContinuation: true,
      blocks: tailBlocks,
      charCount: tailBlocks.reduce(function (acc, b) { return acc + (b.text ? b.text.length : 0); }, 0),
      imageCount: tailBlocks.filter(function (b) { return b.kind === 'image'; }).length,
      pageDir: slide.pageDir
    };
    state.slides.splice(sIdx + 1, 0, newSlide);
    pushSnapshot();
    renderAllViews();
  }

  function mergeSlideWithPrevious(slideUid) {
    if (state.isExporting || state.isReading) return;
    var sIdx = findSlideIndexByUid(slideUid);
    if (sIdx <= 0) return;
    var prev = state.slides[sIdx - 1];
    var curr = state.slides[sIdx];
    if (!prev || !curr) return;

    prev.blocks = (prev.blocks || []).concat(curr.blocks || []);
    prev.charCount = (prev.charCount || 0) + (curr.charCount || 0);
    prev.imageCount = (prev.imageCount || 0) + (curr.imageCount || 0);
    state.selectedUids.delete(curr.uid);
    state.slides.splice(sIdx, 1);
    pushSnapshot();
    renderAllViews();
  }

  function deleteElementFromSlide(slideUid, rawBlockIndex) {
    if (state.isExporting || state.isReading) return;
    var sIdx = findSlideIndexByUid(slideUid);
    if (sIdx === -1) return;
    var slide = state.slides[sIdx];
    if (!slide || !Array.isArray(slide.blocks) || rawBlockIndex < 0 || rawBlockIndex >= slide.blocks.length) return;
    slide.blocks.splice(rawBlockIndex, 1);
    pushSnapshot();
    renderAllViews();
  }

  /* ----- Slide Geometry & Responsive Frame Calculation ----- */
  function getTargetSlideDimensionsPt(sampleSlide) {
    if (state.aspectRatio === '4:3') {
      return { ptW: 720, ptH: 540, ratio: 4 / 3, szType: 'screen4x3' };
    }
    if (state.aspectRatio === 'match' && sampleSlide && sampleSlide.width && sampleSlide.height) {
      var w = Math.max(100, sampleSlide.width);
      var h = Math.max(100, sampleSlide.height);
      var ar = w / h;
      var ptH = 540;
      var ptW = Math.round(ptH * ar);
      if (ptW < 340) {
        ptW = 340;
        ptH = Math.round(ptW / ar);
      } else if (ptW > 1100) {
        ptW = 1100;
        ptH = Math.round(ptW / ar);
      }
      return { ptW: ptW, ptH: ptH, ratio: ptW / ptH, szType: 'custom' };
    }
    return { ptW: 960, ptH: 540, ratio: 16 / 9, szType: 'screen16x9' };
  }

  function getActiveSlideTheme() {
    return SLIDE_THEMES[state.slideTheme] || SLIDE_THEMES.clean;
  }

  /* ----- View 2: Interactive Live Slide Preview ----- */
  function renderLiveSlidePreview() {
    if (!els.slideScroll) return;
    var oldCanvases = els.slideScroll.querySelectorAll('canvas');
    for (var oc = 0; oc < oldCanvases.length; oc++) zeroCanvas(oldCanvases[oc]);
    while (els.slideScroll.firstChild) els.slideScroll.removeChild(els.slideScroll.firstChild);

    var selected = getSelectedSlidesForExport();
    if (state.activeFilterFileId !== 'all') {
      selected = selected.filter(function (s) { return s.fileId === state.activeFilterFileId; });
    }

    if (!selected.length) {
      var emptyBox = document.createElement('div');
      emptyBox.className = 'p2p-slide-empty';
      emptyBox.textContent = tr('ptw_word_empty_range', 'No pages match your current filter. Adjust the page range or restore deleted pages.');
      els.slideScroll.appendChild(emptyBox);
      return;
    }

    var theme = getActiveSlideTheme();
    var targetDims = getTargetSlideDimensionsPt(selected[0]);

    for (var i = 0; i < selected.length; i++) {
      (function (slide, visIdx) {
        var rec = state.files[slide.fileId];
        var globalIdx = getSlideGlobalIndex(slide.uid);
        var isSelected = state.selectedUids.has(slide.uid);

        // Merge with Previous Slide gap bar (for split secondary slides or any slide > 0)
        if (visIdx > 0 && state.conversionMode === 'editable') {
          var gapWrap = document.createElement('div');
          gapWrap.className = 'p2p-slide-gap-bar';
          if (slide.isSplitContinuation) {
            var badge = document.createElement('span');
            badge.className = 'p2p-split-badge';
            badge.textContent = tr('p2p_split_slide_tag', 'Split Slide');
            gapWrap.appendChild(badge);
          }
          var mergeBtn = document.createElement('button');
          mergeBtn.type = 'button';
          mergeBtn.className = 'p2p-inline-act-btn';
          mergeBtn.textContent = tr('p2p_merge_prev', 'Merge with Previous Slide');
          mergeBtn.addEventListener('click', function () {
            mergeSlideWithPrevious(slide.uid);
          });
          gapWrap.appendChild(mergeBtn);
          els.slideScroll.appendChild(gapWrap);
        }

        var cardWrap = document.createElement('div');
        cardWrap.className = 'p2p-slide-deck-item' + (isSelected ? ' is-selected' : '');

        var metaBar = document.createElement('div');
        metaBar.className = 'p2p-slide-meta-bar';

        var leftMeta = document.createElement('div');
        leftMeta.className = 'p2p-slide-meta-left';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'p2p-card-check';
        chk.checked = isSelected;
        chk.setAttribute('aria-label', tr('pdf_ms_toggle_select', 'Select page') + ' ' + globalIdx);
        chk.addEventListener('change', function () {
          if (chk.checked) state.selectedUids.add(slide.uid);
          else state.selectedUids.delete(slide.uid);
          cardWrap.classList.toggle('is-selected', chk.checked);
          updateBulkActionsUi();
        });
        leftMeta.appendChild(chk);

        var numSpan = document.createElement('span');
        numSpan.className = 'p2p-slide-num-pill';
        numSpan.textContent = tr('p2p_slide_lbl', 'Slide') + ' ' + globalIdx + (slide.isSplitContinuation ? ' · ' + tr('p2p_cont_lbl', 'Part 2') : '');
        leftMeta.appendChild(numSpan);

        var fileSpan = document.createElement('span');
        fileSpan.className = 'p2p-slide-file-lbl';
        fileSpan.textContent = rec ? rec.name : 'PDF';
        leftMeta.appendChild(fileSpan);
        metaBar.appendChild(leftMeta);

        var rightMeta = document.createElement('div');
        rightMeta.className = 'p2p-slide-meta-right';

        var zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className = 'p2p-btn p2p-btn-sm';
        zoomBtn.textContent = tr('p2p_zoom_btn', 'Zoom PDF');
        zoomBtn.addEventListener('click', function () {
          openPreviewModal(slide.uid);
        });
        rightMeta.appendChild(zoomBtn);

        var delSlideBtn = document.createElement('button');
        delSlideBtn.type = 'button';
        delSlideBtn.className = 'p2p-btn p2p-btn-sm p2p-btn-danger';
        delSlideBtn.textContent = tr('p2p_delete_slide', 'Delete Slide');
        delSlideBtn.addEventListener('click', function () {
          deleteSingleSlide(slide.uid);
        });
        rightMeta.appendChild(delSlideBtn);

        metaBar.appendChild(rightMeta);
        cardWrap.appendChild(metaBar);

        // Slide Visual Frame
        var frame = document.createElement('div');
        frame.className = 'p2p-slide-frame is-theme-' + theme.id;
        frame.style.background = theme.bgCss;
        frame.style.color = theme.bodyCss;
        frame.style.aspectRatio = targetDims.ratio.toFixed(4);

        if (theme.hasAccentBar) {
          var topAccent = document.createElement('div');
          topAccent.className = 'p2p-slide-accent-bar';
          topAccent.style.background = theme.accentCss;
          frame.appendChild(topAccent);
        }

        if (state.conversionMode === 'visual') {
          var visWrap = document.createElement('div');
          visWrap.className = 'p2p-slide-visual-snap';
          var snapCv = document.createElement('canvas');
          snapCv.className = 'p2p-slide-snap-canvas';
          visWrap.appendChild(snapCv);
          frame.appendChild(visWrap);
          renderVisualPreviewCanvas(slide, snapCv);
        } else {
          var visBlocks = getVisibleBlocksForSlide(slide);
          var contentWrap = document.createElement('div');
          contentWrap.className = 'p2p-slide-content-flow';

          if (!visBlocks.length) {
            var emptySlideMsg = document.createElement('p');
            emptySlideMsg.className = 'p2p-slide-empty-txt';
            emptySlideMsg.style.color = theme.mutedCss;
            emptySlideMsg.textContent = tr('p2p_slide_no_text', 'No text elements on this slide — switch to Exact Visual Slides to keep full page artwork.');
            contentWrap.appendChild(emptySlideMsg);
          } else {
            for (var b = 0; b < visBlocks.length; b++) {
              (function (entry, visOrder) {
                var blk = entry.block;
                var rawIdx = entry.rawIndex;
                var blkBox = document.createElement('div');
                blkBox.className = 'p2p-slide-el-wrap';

                var toolsRow = document.createElement('div');
                toolsRow.className = 'p2p-slide-el-tools';

                if (visOrder > 0 && rawIdx > 0) {
                  var splitBtn = document.createElement('button');
                  splitBtn.type = 'button';
                  splitBtn.className = 'p2p-inline-act-btn';
                  splitBtn.textContent = tr('p2p_split_here', 'Split into New Slide');
                  splitBtn.addEventListener('click', function () {
                    splitSlideBeforeBlock(slide.uid, rawIdx);
                  });
                  toolsRow.appendChild(splitBtn);
                }

                var rmElBtn = document.createElement('button');
                rmElBtn.type = 'button';
                rmElBtn.className = 'p2p-inline-act-btn is-danger';
                rmElBtn.textContent = tr('p2p_del_el', 'Delete Element');
                rmElBtn.addEventListener('click', function () {
                  deleteElementFromSlide(slide.uid, rawIdx);
                });
                toolsRow.appendChild(rmElBtn);

                blkBox.appendChild(toolsRow);

                if (blk.kind === 'image') {
                  var imgWrap = document.createElement('div');
                  imgWrap.className = 'p2p-slide-img-wrap';
                  var imgEl = document.createElement('img');
                  imgEl.className = 'p2p-slide-img';
                  imgEl.src = blk.objectUrl;
                  imgEl.alt = tr('p2p_extracted_img_alt', 'Slide embedded picture');
                  imgWrap.appendChild(imgEl);
                  blkBox.appendChild(imgWrap);
                } else {
                  var effDir = resolveEffectiveDir(blk.dir);
                  var textNode = null;
                  if (blk.kind === 'h1') {
                    textNode = document.createElement('h2');
                    textNode.className = 'p2p-slide-h1';
                    textNode.style.color = theme.titleCss;
                  } else if (blk.kind === 'h2') {
                    textNode = document.createElement('h3');
                    textNode.className = 'p2p-slide-h2';
                    textNode.style.color = theme.titleCss;
                  } else if (blk.kind === 'h3') {
                    textNode = document.createElement('h4');
                    textNode.className = 'p2p-slide-h3';
                    textNode.style.color = theme.titleCss;
                  } else if (blk.kind === 'list') {
                    textNode = document.createElement('ul');
                    textNode.className = 'p2p-slide-list';
                    textNode.style.color = theme.bodyCss;
                    var li = document.createElement('li');
                    li.textContent = blk.text;
                    textNode.appendChild(li);
                  } else {
                    textNode = document.createElement('p');
                    textNode.className = 'p2p-slide-p';
                    textNode.style.color = theme.bodyCss;
                  }
                  textNode.setAttribute('dir', effDir);
                  if (blk.kind !== 'list') {
                    textNode.textContent = blk.text;
                  }
                  blkBox.appendChild(textNode);
                }

                contentWrap.appendChild(blkBox);
              })(visBlocks[b], b);
            }
          }
          frame.appendChild(contentWrap);
        }

        if (state.addSlideNumbers) {
          var numBadge = document.createElement('div');
          numBadge.className = 'p2p-slide-footer-num';
          numBadge.style.color = theme.mutedCss;
          numBadge.textContent = isAr() ? toArabicIndic(visIdx + 1) : String(visIdx + 1);
          frame.appendChild(numBadge);
        }

        cardWrap.appendChild(frame);
        els.slideScroll.appendChild(cardWrap);
      })(selected[i], i);
    }
  }

  function renderVisualPreviewCanvas(slide, canvas) {
    var rec = state.files[slide.fileId];
    if (!rec || !rec.pdfjsDoc || !canvas) return;
    rec.pdfjsDoc.getPage(slide.pageIndex).then(function (pdfPage) {
      if (!canvas.isConnected) return;
      var vp1 = pdfPage.getViewport({ scale: 1 });
      var scale = Math.min(2.0, 920 / Math.max(1, vp1.width));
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
    }).catch(function () {});
  }

  function renderActiveStageView() {
    var hasSlides = state.slides.length > 0;
    if (els.dropzone) els.dropzone.classList.toggle('hide', hasSlides);
    if (els.btnSampleTop) els.btnSampleTop.classList.toggle('hide', hasSlides);
    if (els.gridScroll) els.gridScroll.classList.toggle('hide', !hasSlides || state.viewMode !== 'pages');
    if (els.slideScroll) els.slideScroll.classList.toggle('hide', !hasSlides || state.viewMode !== 'slides');
    if (els.zoomSwitch) els.zoomSwitch.classList.toggle('hide', state.viewMode !== 'pages');

    if (!hasSlides) {
      if (els.pageGrid) {
        var canvases = els.pageGrid.querySelectorAll('canvas');
        for (var i = 0; i < canvases.length; i++) zeroCanvas(canvases[i]);
        while (els.pageGrid.firstChild) els.pageGrid.removeChild(els.pageGrid.firstChild);
      }
      if (els.slideScroll) {
        var sc = els.slideScroll.querySelectorAll('canvas');
        for (var j = 0; j < sc.length; j++) zeroCanvas(sc[j]);
        while (els.slideScroll.firstChild) els.slideScroll.removeChild(els.slideScroll.firstChild);
      }
      return;
    }

    if (state.viewMode === 'slides') {
      renderLiveSlidePreview();
    } else {
      renderPageGrid();
    }
  }

  function updateStatsAndRangeHint() {
    var fileCount = state.fileOrder.length;
    var slideCount = state.slides.length;
    var totalBytes = getTotalWorkspaceBytes();

    if (els.metaStats) {
      var fLabel = fileCount === 1 ? tr('pdf_ms_file_one', 'file') : tr('pdf_ms_file_many', 'files');
      var sLabel = slideCount === 1 ? tr('p2p_slide_one', 'slide') : tr('p2p_slide_many', 'slides');
      els.metaStats.textContent = fileCount + ' ' + fLabel + ' · ' + slideCount + ' ' + sLabel + ' · ' + formatBytes(totalBytes);
    }

    if (els.btnClearRange) {
      els.btnClearRange.classList.toggle('hide', !state.rangeRaw.trim());
    }

    var parsed = parsePageRange(state.rangeRaw, slideCount);
    if (els.rangeHint) {
      if (state.rangeRaw.trim() && !parsed.valid) {
        els.rangeHint.classList.add('is-err');
        els.rangeHint.textContent = tr('ptw_range_err', 'Enter valid numbers or ranges like 1-5, 8.');
      } else if (state.rangeRaw.trim() && parsed.set) {
        els.rangeHint.classList.remove('is-err');
        els.rangeHint.textContent = tr('p2p_range_matched', 'Selected slides to convert:') + ' ' + parsed.set.size + ' / ' + slideCount;
      } else {
        els.rangeHint.classList.remove('is-err');
        els.rangeHint.textContent = tr('p2p_range_hint', 'Leave empty to convert all active slides.');
      }
    }
  }

  function updateOutputSuffix() {
    if (!els.outSuffix) return;
    var isZip = state.fileOrder.length >= 2 && state.batchMode === 'zip';
    els.outSuffix.textContent = isZip ? '.zip' : '.pptx';
  }

  function updateEditableOptsVisibility() {
    var isEditable = state.conversionMode === 'editable';
    if (els.editableOptsWrap) els.editableOptsWrap.classList.toggle('hide', !isEditable);
    if (els.dirSection) els.dirSection.classList.toggle('hide', !isEditable);
  }

  function updateControlsDisabled() {
    var hasExportSlides = getSelectedSlidesForExport().length > 0;
    var busy = state.isReading || state.isExporting;
    if (els.btnClearAll) els.btnClearAll.disabled = !state.fileOrder.length || busy;
    if (els.btnExport) els.btnExport.disabled = !hasExportSlides || busy;
    if (els.btnTopMobExport) els.btnTopMobExport.disabled = !hasExportSlides || busy;
    if (els.btnMobExport) els.btnMobExport.disabled = !hasExportSlides || busy;
    if (els.btnAddFiles) els.btnAddFiles.disabled = busy;
    if (els.btnInlineAdd) els.btnInlineAdd.disabled = busy;
    if (els.btnMobAdd) els.btnMobAdd.disabled = busy;
    if (els.btnSampleTop) els.btnSampleTop.disabled = busy;
    if (els.btnSampleDrop) els.btnSampleDrop.disabled = busy;
  }

  function renderAllViews() {
    updateEditableOptsVisibility();
    renderNoticeBanner();
    renderDocFilterStrip();
    renderFileQueue();
    updateStatsAndRangeHint();
    renderActiveStageView();
    updateUndoRedoButtons();
    updateControlsDisabled();
  }

  /* ----- OOXML PowerPoint (.pptx) Generation Engine ----- */
  function xmlEscape(str) {
    return String(str || '')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function ptToEmu(pt) {
    return Math.round(pt * EMU_PER_PT);
  }

  function wrapCharsEstimate(text, boxWidthPt, fontPt) {
    var avgCharW = fontPt * 0.52;
    var charsPerLine = Math.max(12, Math.floor((boxWidthPt - 14) / Math.max(4, avgCharW)));
    var lines = Math.max(1, Math.ceil((text ? text.length : 1) / charsPerLine));
    return lines * fontPt * 1.32 + 10;
  }

  function computeEditableBoxesForSlide(slide, slidePtW, slidePtH) {
    var vis = getVisibleBlocksForSlide(slide);
    var items = [];
    if (!vis.length) return items;

    var padX = slidePtW * 0.058;
    var padTop = slidePtH * 0.075;
    var padBot = slidePtH * (state.addSlideNumbers ? 0.09 : 0.06);
    var areaW = Math.max(180, slidePtW - 2 * padX);
    var areaH = Math.max(120, slidePtH - padTop - padBot);

    // Group consecutive list items with same dir & colBand for clean native PowerPoint bullet containers
    var grouped = [];
    for (var i = 0; i < vis.length; i++) {
      var blk = vis[i].block;
      if (
        blk.kind === 'list' &&
        grouped.length > 0 &&
        grouped[grouped.length - 1].kind === 'listGroup' &&
        grouped[grouped.length - 1].colBand === blk.colBand &&
        resolveEffectiveDir(grouped[grouped.length - 1].dir) === resolveEffectiveDir(blk.dir)
      ) {
        grouped[grouped.length - 1].items.push(blk);
      } else if (blk.kind === 'list') {
        grouped.push({
          kind: 'listGroup',
          dir: blk.dir,
          colBand: blk.colBand,
          fontSize: blk.fontSize || 12,
          items: [blk]
        });
      } else {
        grouped.push(blk);
      }
    }

    var textGroups = [];
    var imageBlocks = [];
    var hasLeftCol = false;
    var hasRightCol = false;
    for (var g = 0; g < grouped.length; g++) {
      if (grouped[g].kind === 'image') imageBlocks.push(grouped[g]);
      else {
        textGroups.push(grouped[g]);
        if (grouped[g].colBand === 'left') hasLeftCol = true;
        if (grouped[g].colBand === 'right') hasRightCol = true;
      }
    }

    function baseFontForItem(it) {
      if (it.kind === 'h1') return Math.max(20, Math.min(30, (it.fontSize || 20) * 1.12));
      if (it.kind === 'h2') return Math.max(16, Math.min(24, (it.fontSize || 16) * 1.1));
      if (it.kind === 'h3') return Math.max(14, Math.min(20, (it.fontSize || 14) * 1.08));
      return Math.max(11.5, Math.min(16, (it.fontSize || 12) * 1.06));
    }

    function measureTextGroupH(it, wPt, fontScale) {
      var fs = Math.max(9.5, baseFontForItem(it) * fontScale);
      if (it.kind === 'listGroup') {
        var total = 6;
        for (var li = 0; li < it.items.length; li++) {
          total += wrapCharsEstimate('• ' + it.items[li].text, wPt, fs) * 0.92;
        }
        return total + 4;
      }
      return wrapCharsEstimate(it.text, wPt, fs);
    }

    // Two-Column PDF Layout -> Left/Right PowerPoint columns
    if (hasLeftCol && hasRightCol && !imageBlocks.length) {
      var topBlocks = textGroups.filter(function (x) { return x.colBand === 'full'; });
      var leftBlocks = textGroups.filter(function (x) { return x.colBand === 'left'; });
      var rightBlocks = textGroups.filter(function (x) { return x.colBand === 'right'; });
      var botBlocks = textGroups.filter(function (x) { return x.colBand === 'bot'; });

      var colW = (areaW - slidePtW * 0.036) / 2;
      var colRightX = padX + colW + slidePtW * 0.036;

      var topH = topBlocks.reduce(function (s, x) { return s + measureTextGroupH(x, areaW, 1) + 6; }, 0);
      var lH = leftBlocks.reduce(function (s, x) { return s + measureTextGroupH(x, colW, 1) + 6; }, 0);
      var rH = rightBlocks.reduce(function (s, x) { return s + measureTextGroupH(x, colW, 1) + 6; }, 0);
      var botH = botBlocks.reduce(function (s, x) { return s + measureTextGroupH(x, areaW, 1) + 6; }, 0);
      var totalTwoColH = topH + Math.max(lH, rH) + botH;
      var scale2 = totalTwoColH > areaH ? Math.max(0.72, areaH / totalTwoColH) : 1;

      var curY = padTop;
      for (var tIdx = 0; tIdx < topBlocks.length; tIdx++) {
        var tb = topBlocks[tIdx];
        var th = measureTextGroupH(tb, areaW, scale2);
        items.push({ type: 'text', item: tb, x: padX, y: curY, w: areaW, h: Math.min(th, areaH * 0.4), fontScale: scale2 });
        curY += th + 5;
      }

      var midStartY = curY;
      var curLY = midStartY;
      for (var liIdx = 0; liIdx < leftBlocks.length; liIdx++) {
        var lb = leftBlocks[liIdx];
        var lh = measureTextGroupH(lb, colW, scale2);
        if (curLY + 18 <= padTop + areaH) {
          items.push({ type: 'text', item: lb, x: padX, y: curLY, w: colW, h: Math.min(lh, (padTop + areaH) - curLY), fontScale: scale2 });
        }
        curLY += lh + 5;
      }

      var curRY = midStartY;
      for (var riIdx = 0; riIdx < rightBlocks.length; riIdx++) {
        var rb = rightBlocks[riIdx];
        var rh = measureTextGroupH(rb, colW, scale2);
        if (curRY + 18 <= padTop + areaH) {
          items.push({ type: 'text', item: rb, x: colRightX, y: curRY, w: colW, h: Math.min(rh, (padTop + areaH) - curRY), fontScale: scale2 });
        }
        curRY += rh + 5;
      }

      var curBY = Math.max(curLY, curRY);
      for (var biIdx = 0; biIdx < botBlocks.length; biIdx++) {
        var bb = botBlocks[biIdx];
        var bh = measureTextGroupH(bb, areaW, scale2);
        if (curBY + 18 <= padTop + areaH) {
          items.push({ type: 'text', item: bb, x: padX, y: curBY, w: areaW, h: Math.min(bh, (padTop + areaH) - curBY), fontScale: scale2 });
        }
        curBY += bh + 5;
      }
      return items;
    }

    // Split Widescreen Layout (Text + Prominent Visual Chart/Photo side-by-side when single column overflows)
    if (textGroups.length >= 2 && imageBlocks.length === 1 && (slidePtW / slidePtH) >= 1.25) {
      var totalVertEst = 0;
      for (var tv = 0; tv < textGroups.length; tv++) totalVertEst += measureTextGroupH(textGroups[tv], areaW, 1) + 6;
      var imgEstAspect = (imageBlocks[0].width || 400) / Math.max(1, imageBlocks[0].height || 240);
      var singleImgH = Math.min(areaH * 0.48, areaW / Math.max(0.4, imgEstAspect));
      if (totalVertEst + singleImgH + 16 > areaH) {
        var slideRtl = resolveEffectiveDir(slide.pageDir) === 'rtl';
        var gapSide = slidePtW * 0.032;
        var textColW = areaW * 0.54;
        var mediaColW = areaW - textColW - gapSide;
        var textX = slideRtl ? (padX + mediaColW + gapSide) : padX;
        var mediaX = slideRtl ? padX : (padX + textColW + gapSide);

        var tTop = [];
        var tBody = [];
        if (textGroups[0] && (textGroups[0].kind === 'h1' || textGroups[0].kind === 'h2')) {
          tTop.push(textGroups[0]);
          tBody = textGroups.slice(1);
        } else {
          tBody = textGroups;
        }

        var yCursor = padTop;
        for (var tt = 0; tt < tTop.length; tt++) {
          var tth = measureTextGroupH(tTop[tt], areaW, 1);
          items.push({ type: 'text', item: tTop[tt], x: padX, y: yCursor, w: areaW, h: tth, fontScale: 1 });
          yCursor += tth + 10;
        }

        var remH = Math.max(100, (padTop + areaH) - yCursor);
        var bodyTotalH = tBody.reduce(function (s, x) { return s + measureTextGroupH(x, textColW, 1) + 6; }, 0);
        var sideScale = bodyTotalH > remH ? Math.max(0.75, remH / bodyTotalH) : 1;

        var ty = yCursor;
        for (var tbIdx = 0; tbIdx < tBody.length; tbIdx++) {
          var bhItem = measureTextGroupH(tBody[tbIdx], textColW, sideScale);
          if (ty + 16 <= padTop + areaH) {
            items.push({ type: 'text', item: tBody[tbIdx], x: textX, y: ty, w: textColW, h: Math.min(bhItem, (padTop + areaH) - ty), fontScale: sideScale });
          }
          ty += bhItem + 6;
        }

        var fitImgW = mediaColW;
        var fitImgH = fitImgW / Math.max(0.3, imgEstAspect);
        if (fitImgH > remH) {
          fitImgH = remH;
          fitImgW = fitImgH * imgEstAspect;
        }
        var imOffX = mediaX + Math.max(0, (mediaColW - fitImgW) / 2);
        var imOffY = yCursor + Math.max(0, (remH - fitImgH) / 2);
        items.push({ type: 'image', item: imageBlocks[0], x: imOffX, y: imOffY, w: fitImgW, h: fitImgH });
        return items;
      }
    }

    // Standard Vertical Flow Stack (Top-to-Bottom)
    var blocksWithHeights = [];
    var sumH = 0;
    for (var k = 0; k < grouped.length; k++) {
      var cur = grouped[k];
      if (cur.kind === 'image') {
        var ar = (cur.width || 400) / Math.max(1, cur.height || 240);
        var maxImW = Math.min(areaW * 0.86, cur.drawPtsW ? cur.drawPtsW * 1.15 : areaW * 0.72);
        var maxImH = Math.min(areaH * 0.48, maxImW / Math.max(0.35, ar));
        maxImW = maxImH * ar;
        blocksWithHeights.push({ type: 'image', item: cur, w: maxImW, h: maxImH });
        sumH += maxImH + 8;
      } else {
        var est = measureTextGroupH(cur, areaW, 1);
        blocksWithHeights.push({ type: 'text', item: cur, w: areaW, h: est });
        sumH += est + 6;
      }
    }

    var flowScale = sumH > areaH ? Math.max(0.72, areaH / sumH) : 1;
    var yPos = padTop;
    for (var p = 0; p < blocksWithHeights.length; p++) {
      var entry = blocksWithHeights[p];
      if (yPos + 16 > padTop + areaH) break;
      var remaining = (padTop + areaH) - yPos;
      if (entry.type === 'image') {
        var iAr = entry.w / Math.max(1, entry.h);
        var ih = Math.min(remaining, entry.h * flowScale);
        var iw = ih * iAr;
        if (iw > areaW) {
          iw = areaW;
          ih = iw / Math.max(0.35, iAr);
        }
        items.push({
          type: 'image',
          item: entry.item,
          x: padX + Math.max(0, (areaW - iw) / 2),
          y: yPos,
          w: iw,
          h: ih
        });
        yPos += ih + 8;
      } else {
        var thScaled = Math.min(remaining, measureTextGroupH(entry.item, areaW, flowScale));
        items.push({
          type: 'text',
          item: entry.item,
          x: padX,
          y: yPos,
          w: areaW,
          h: thScaled,
          fontScale: flowScale
        });
        yPos += thScaled + 6;
      }
    }

    return items;
  }

  function buildParagraphXml(text, opts) {
    var hasArabicChars = RE_ARABIC.test(text);
    var dir = opts.dir === 'rtl' ? 'rtl' : 'ltr';
    var algn = opts.algn || (dir === 'rtl' ? 'r' : 'l');
    var szHundredths = Math.max(800, Math.min(5400, Math.round((opts.fontSizePt || 13) * 100)));
    var typeface = hasArabicChars ? 'Cairo' : 'Calibri';
    var buXml = opts.bullet
      ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>'
      : '<a:buNone/>';
    var marXml = opts.bullet ? ' marL="228600" indent="-228600"' : '';
    var langAttr = hasArabicChars ? 'ar-SA' : 'en-US';

    return (
      '<a:p>' +
      '<a:pPr algn="' + algn + '" rtl="' + (dir === 'rtl' ? '1' : '0') + '"' + marXml + '>' +
      buXml +
      '</a:pPr>' +
      '<a:r>' +
      '<a:rPr lang="' + langAttr + '" sz="' + szHundredths + '" b="' + (opts.bold ? '1' : '0') + '" i="' + (opts.italic ? '1' : '0') + '" dirty="0">' +
      '<a:solidFill><a:srgbClr val="' + opts.colorHex + '"/></a:solidFill>' +
      '<a:latin typeface="' + typeface + '"/>' +
      '<a:ea typeface="' + typeface + '"/>' +
      '<a:cs typeface="Cairo"/>' +
      '</a:rPr>' +
      '<a:t>' + xmlEscape(text) + '</a:t>' +
      '</a:r>' +
      '<a:endParaRPr lang="' + langAttr + '" sz="' + szHundredths + '" dirty="0"/>' +
      '</a:p>'
    );
  }

  function buildTextBoxShapeXml(shapeId, name, xPt, yPt, wPt, hPt, paragraphsXml, rtlBox) {
    return (
      '<p:sp>' +
      '<p:nvSpPr>' +
      '<p:cNvPr id="' + shapeId + '" name="' + xmlEscape(name) + '"/>' +
      '<p:cNvSpPr txBox="1"/>' +
      '<p:nvPr/>' +
      '</p:nvSpPr>' +
      '<p:spPr>' +
      '<a:xfrm>' +
      '<a:off x="' + ptToEmu(xPt) + '" y="' + ptToEmu(yPt) + '"/>' +
      '<a:ext cx="' + Math.max(12700, ptToEmu(wPt)) + '" cy="' + Math.max(12700, ptToEmu(hPt)) + '"/>' +
      '</a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
      '<a:noFill/>' +
      '</p:spPr>' +
      '<p:txBody>' +
      '<a:bodyPr wrap="square" lIns="45720" rIns="45720" tIns="22860" bIns="22860" rtlCol="' + (rtlBox ? '1' : '0') + '" anchor="t">' +
      '<a:normAutofit/>' +
      '</a:bodyPr>' +
      '<a:lstStyle/>' +
      paragraphsXml +
      '</p:txBody>' +
      '</p:sp>'
    );
  }

  function buildAccentRectShapeXml(shapeId, xPt, yPt, wPt, hPt, hexColor) {
    return (
      '<p:sp>' +
      '<p:nvSpPr>' +
      '<p:cNvPr id="' + shapeId + '" name="AccentBar ' + shapeId + '"/>' +
      '<p:cNvSpPr/>' +
      '<p:nvPr/>' +
      '</p:nvSpPr>' +
      '<p:spPr>' +
      '<a:xfrm>' +
      '<a:off x="' + ptToEmu(xPt) + '" y="' + ptToEmu(yPt) + '"/>' +
      '<a:ext cx="' + Math.max(12700, ptToEmu(wPt)) + '" cy="' + Math.max(12700, ptToEmu(hPt)) + '"/>' +
      '</a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
      '<a:solidFill><a:srgbClr val="' + hexColor + '"/></a:solidFill>' +
      '<a:ln><a:noFill/></a:ln>' +
      '</p:spPr>' +
      '</p:sp>'
    );
  }

  function buildPicXml(shapeId, name, rId, xPt, yPt, wPt, hPt) {
    return (
      '<p:pic>' +
      '<p:nvPicPr>' +
      '<p:cNvPr id="' + shapeId + '" name="' + xmlEscape(name) + '"/>' +
      '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>' +
      '<p:nvPr/>' +
      '</p:nvPicPr>' +
      '<p:blipFill>' +
      '<a:blip r:embed="' + rId + '"/>' +
      '<a:stretch><a:fillRect/></a:stretch>' +
      '</p:blipFill>' +
      '<p:spPr>' +
      '<a:xfrm>' +
      '<a:off x="' + ptToEmu(xPt) + '" y="' + ptToEmu(yPt) + '"/>' +
      '<a:ext cx="' + Math.max(12700, ptToEmu(wPt)) + '" cy="' + Math.max(12700, ptToEmu(hPt)) + '"/>' +
      '</a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
      '</p:spPr>' +
      '</p:pic>'
    );
  }

  async function renderSlideToVisualJpegBytes(slide) {
    var rec = state.files[slide.fileId];
    if (!rec || !rec.pdfjsDoc) return null;
    var pdfPage = await rec.pdfjsDoc.getPage(slide.pageIndex);
    var vp1 = pdfPage.getViewport({ scale: 1 });
    var targetScale = Math.max(1.8, Math.min(3.0, 1920 / Math.max(1, vp1.width)));
    var vp = pdfPage.getViewport({ scale: targetScale });
    var clamped = clampCanvasSize(vp.width, vp.height);

    var cv = document.createElement('canvas');
    cv.width = clamped.width;
    cv.height = clamped.height;
    var ctx = cv.getContext('2d');
    if (!ctx) {
      zeroCanvas(cv);
      return null;
    }

    try {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      var renderVp = pdfPage.getViewport({ scale: clamped.width / Math.max(1, vp1.width) });
      await pdfPage.render({ canvasContext: ctx, viewport: renderVp }).promise;
      if (typeof pdfPage.cleanup === 'function') {
        try { pdfPage.cleanup(); } catch (_e) {}
      }
      var blob = await new Promise(function (resolve) {
        cv.toBlob(resolve, 'image/jpeg', 0.92);
      });
      zeroCanvas(cv);
      if (!blob) return null;
      return {
        bytes: new Uint8Array(await blob.arrayBuffer()),
        width: clamped.width,
        height: clamped.height,
        ext: 'jpg'
      };
    } catch (_err) {
      zeroCanvas(cv);
      return null;
    }
  }

  function buildOoxmlThemeXml() {
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="imgsfix Clean">' +
      '<a:themeElements>' +
      '<a:clrScheme name="imgsfix">' +
      '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>' +
      '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
      '<a:dk2><a:srgbClr val="0F172A"/></a:dk2>' +
      '<a:lt2><a:srgbClr val="F8FAFC"/></a:lt2>' +
      '<a:accent1><a:srgbClr val="1A5FFF"/></a:accent1>' +
      '<a:accent2><a:srgbClr val="EA580C"/></a:accent2>' +
      '<a:accent3><a:srgbClr val="10B981"/></a:accent3>' +
      '<a:accent4><a:srgbClr val="7C3AED"/></a:accent4>' +
      '<a:accent5><a:srgbClr val="0284C7"/></a:accent5>' +
      '<a:accent6><a:srgbClr val="D97706"/></a:accent6>' +
      '<a:hlink><a:srgbClr val="2563EB"/></a:hlink>' +
      '<a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>' +
      '</a:clrScheme>' +
      '<a:fontScheme name="imgsfix">' +
      '<a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface="Cairo"/></a:majorFont>' +
      '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface="Cairo"/></a:minorFont>' +
      '</a:fontScheme>' +
      '<a:fmtScheme name="Office">' +
      '<a:fillStyleLst>' +
      '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
      '<a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/></a:schemeClr></a:solidFill>' +
      '<a:solidFill><a:schemeClr val="phClr"><a:shade val="85000"/></a:schemeClr></a:solidFill>' +
      '</a:fillStyleLst>' +
      '<a:lnStyleLst>' +
      '<a:ln w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>' +
      '<a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>' +
      '<a:ln w="25400" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>' +
      '</a:lnStyleLst>' +
      '<a:effectStyleLst>' +
      '<a:effectStyle><a:effectLst/></a:effectStyle>' +
      '<a:effectStyle><a:effectLst/></a:effectStyle>' +
      '<a:effectStyle><a:effectLst/></a:effectStyle>' +
      '</a:effectStyleLst>' +
      '<a:bgFillStyleLst>' +
      '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
      '<a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/></a:schemeClr></a:solidFill>' +
      '<a:solidFill><a:schemeClr val="phClr"><a:shade val="85000"/></a:schemeClr></a:solidFill>' +
      '</a:bgFillStyleLst>' +
      '</a:fmtScheme>' +
      '</a:themeElements>' +
      '</a:theme>'
    );
  }

  async function buildPptxBlob(slideSubset, onStepProgress) {
    var zip = new JSZip();
    var targetDims = getTargetSlideDimensionsPt(slideSubset[0]);
    var theme = getActiveSlideTheme();
    var cxEmu = ptToEmu(targetDims.ptW);
    var cyEmu = ptToEmu(targetDims.ptH);

    var mediaCounter = 1;
    var slideOverrides = [];
    var presSlideRels = [];
    var presSlideIds = [];

    for (var sIdx = 0; sIdx < slideSubset.length; sIdx++) {
      if (state.exportCancelled) return null;
      if (typeof onStepProgress === 'function') {
        onStepProgress(sIdx, slideSubset.length);
      }
      await yieldUi();

      var slide = slideSubset[sIdx];
      var slideNo = sIdx + 1;
      var slideRelEntries = [
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
      ];
      var relNextId = 2;
      var shapeNextId = 2;
      var shapesXml = '';

      if (theme.hasAccentBar) {
        shapesXml += buildAccentRectShapeXml(shapeNextId++, 0, 0, targetDims.ptW, 5, theme.accentHex);
      }

      if (state.conversionMode === 'visual') {
        var snap = await renderSlideToVisualJpegBytes(slide);
        if (snap && snap.bytes) {
          var mediaPath = 'media/image' + mediaCounter++ + '.' + snap.ext;
          var rIdSnap = 'rId' + relNextId++;
          zip.file('ppt/' + mediaPath, snap.bytes);
          slideRelEntries.push(
            '<Relationship Id="' + rIdSnap + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../' + mediaPath + '"/>'
          );

          var pad = theme.hasAccentBar ? 8 : 0;
          var maxW = targetDims.ptW - pad * 2;
          var maxH = targetDims.ptH - (theme.hasAccentBar ? 14 : 0) - (state.addSlideNumbers ? 16 : 0);
          var imgAr = snap.width / Math.max(1, snap.height);
          var drawW = maxW;
          var drawH = drawW / Math.max(0.25, imgAr);
          if (drawH > maxH) {
            drawH = maxH;
            drawW = drawH * imgAr;
          }
          var drawX = Math.max(0, (targetDims.ptW - drawW) / 2);
          var drawY = (theme.hasAccentBar ? 8 : 0) + Math.max(0, (maxH - drawH) / 2);
          shapesXml += buildPicXml(shapeNextId++, 'Slide Image ' + slideNo, rIdSnap, drawX, drawY, drawW, drawH);
        }
      } else {
        var layoutItems = computeEditableBoxesForSlide(slide, targetDims.ptW, targetDims.ptH);
        for (var k = 0; k < layoutItems.length; k++) {
          var entry = layoutItems[k];
          if (entry.type === 'image' && entry.item && entry.item.bytes) {
            var imgPath = 'media/image' + mediaCounter++ + '.png';
            var rIdImg = 'rId' + relNextId++;
            zip.file('ppt/' + imgPath, entry.item.bytes);
            slideRelEntries.push(
              '<Relationship Id="' + rIdImg + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../' + imgPath + '"/>'
            );
            shapesXml += buildPicXml(
              shapeNextId++,
              'Picture ' + slideNo + '_' + k,
              rIdImg,
              entry.x,
              entry.y,
              entry.w,
              entry.h
            );
          } else if (entry.type === 'text' && entry.item) {
            var it = entry.item;
            var fScale = entry.fontScale || 1;
            if (it.kind === 'listGroup') {
              var paras = '';
              var effListDir = resolveEffectiveDir(it.dir);
              var listFont = Math.max(10, Math.min(16, (it.fontSize || 12) * 1.06 * fScale));
              for (var li = 0; li < it.items.length; li++) {
                var liItem = it.items[li];
                paras += buildParagraphXml(liItem.text, {
                  dir: resolveEffectiveDir(liItem.dir),
                  fontSizePt: listFont,
                  colorHex: theme.bodyHex,
                  bold: Boolean(liItem.bold),
                  italic: Boolean(liItem.italic),
                  bullet: true
                });
              }
              shapesXml += buildTextBoxShapeXml(
                shapeNextId++,
                'List ' + slideNo + '_' + k,
                entry.x,
                entry.y,
                entry.w,
                entry.h,
                paras,
                effListDir === 'rtl'
              );
            } else {
              var effDir = resolveEffectiveDir(it.dir);
              var isHead = it.kind === 'h1' || it.kind === 'h2' || it.kind === 'h3';
              var baseSize = it.kind === 'h1'
                ? Math.max(20, Math.min(30, (it.fontSize || 20) * 1.12))
                : it.kind === 'h2'
                  ? Math.max(16, Math.min(24, (it.fontSize || 16) * 1.1))
                  : it.kind === 'h3'
                    ? Math.max(14, Math.min(20, (it.fontSize || 14) * 1.08))
                    : Math.max(11.5, Math.min(16, (it.fontSize || 12) * 1.06));
              var finalFont = Math.max(9.5, baseSize * fScale);
              var colorHex = isHead ? theme.titleHex : theme.bodyHex;
              var pXml = buildParagraphXml(it.text, {
                dir: effDir,
                fontSizePt: finalFont,
                colorHex: colorHex,
                bold: isHead || Boolean(it.bold),
                italic: Boolean(it.italic),
                bullet: false
              });
              shapesXml += buildTextBoxShapeXml(
                shapeNextId++,
                'Text ' + slideNo + '_' + k,
                entry.x,
                entry.y,
                entry.w,
                entry.h,
                pXml,
                effDir === 'rtl'
              );
            }
          }
        }
      }

      if (state.addSlideNumbers) {
        var numStr = isAr() ? toArabicIndic(slideNo) : String(slideNo);
        var numDir = isAr() ? 'rtl' : 'ltr';
        var numX = isAr() ? targetDims.ptW * 0.05 : targetDims.ptW * 0.87;
        var numY = targetDims.ptH * 0.92;
        var numP = buildParagraphXml(numStr, {
          dir: numDir,
          algn: isAr() ? 'l' : 'r',
          fontSizePt: 11,
          colorHex: theme.mutedHex,
          bold: true,
          italic: false,
          bullet: false
        });
        shapesXml += buildTextBoxShapeXml(
          shapeNextId++,
          'SlideNumber ' + slideNo,
          numX,
          numY,
          targetDims.ptW * 0.08,
          24,
          numP,
          false
        );
      }

      var slideXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
        '<p:cSld>' +
        '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + theme.bgHex + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' +
        '<p:spTree>' +
        '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
        '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
        shapesXml +
        '</p:spTree>' +
        '</p:cSld>' +
        '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
        '</p:sld>';

      var slideRelsXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        slideRelEntries.join('') +
        '</Relationships>';

      zip.file('ppt/slides/slide' + slideNo + '.xml', slideXml);
      zip.file('ppt/slides/_rels/slide' + slideNo + '.xml.rels', slideRelsXml);

      slideOverrides.push(
        '<Override PartName="/ppt/slides/slide' + slideNo + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
      );
      var presRelId = 'rId' + (slideNo + 5);
      presSlideRels.push(
        '<Relationship Id="' + presRelId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + slideNo + '.xml"/>'
      );
      presSlideIds.push('<p:sldId id="' + (255 + slideNo) + '" r:id="' + presRelId + '"/>');
    }

    if (state.exportCancelled) return null;

    var contentTypesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Default Extension="jpg" ContentType="image/jpeg"/>' +
      '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
      '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
      '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
      '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>' +
      '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>' +
      '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      slideOverrides.join('') +
      '</Types>';

    var rootRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>';

    var coreXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>Presentation</dc:title>' +
      '<dc:creator>imgsfix</dc:creator>' +
      '</cp:coreProperties>';

    var appXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
      '<Application>imgsfix Client Converter</Application>' +
      '<Slides>' + slideSubset.length + '</Slides>' +
      '<AppVersion>16.0000</AppVersion>' +
      '</Properties>';

    var presXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
      '<p:sldIdLst>' + presSlideIds.join('') + '</p:sldIdLst>' +
      '<p:sldSz cx="' + cxEmu + '" cy="' + cyEmu + '" type="' + targetDims.szType + '"/>' +
      '<p:notesSz cx="6858000" cy="9144000"/>' +
      '</p:presentation>';

    var presRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>' +
      '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>' +
      '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>' +
      presSlideRels.join('') +
      '</Relationships>';

    var slideMasterXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld>' +
      '<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>' +
      '<p:spTree>' +
      '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      '</p:spTree>' +
      '</p:cSld>' +
      '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
      '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>' +
      '</p:sldMaster>';

    var slideMasterRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>' +
      '</Relationships>';

    var slideLayoutXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">' +
      '<p:cSld name="Blank">' +
      '<p:spTree>' +
      '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      '</p:spTree>' +
      '</p:cSld>' +
      '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>' +
      '</p:sldLayout>';

    var slideLayoutRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>' +
      '</Relationships>';

    var presPropsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:presProps xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>';

    var viewPropsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:viewProps xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr>' +
      '</p:viewProps>';

    var tableStylesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>';

    zip.file('[Content_Types].xml', contentTypesXml);
    zip.file('_rels/.rels', rootRelsXml);
    zip.file('docProps/core.xml', coreXml);
    zip.file('docProps/app.xml', appXml);
    zip.file('ppt/presentation.xml', presXml);
    zip.file('ppt/_rels/presentation.xml.rels', presRelsXml);
    zip.file('ppt/presProps.xml', presPropsXml);
    zip.file('ppt/viewProps.xml', viewPropsXml);
    zip.file('ppt/tableStyles.xml', tableStylesXml);
    zip.file('ppt/theme/theme1.xml', buildOoxmlThemeXml());
    zip.file('ppt/slideMasters/slideMaster1.xml', slideMasterXml);
    zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', slideMasterRelsXml);
    zip.file('ppt/slideLayouts/slideLayout1.xml', slideLayoutXml);
    zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', slideLayoutRelsXml);

    return zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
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
    var selectedSlides = getSelectedSlidesForExport();
    if (!selectedSlides.length || state.isExporting || state.isReading) return;

    state.isExporting = true;
    state.exportCancelled = false;
    updateUndoRedoButtons();
    updateControlsDisabled();

    if (els.progressBox) els.progressBox.classList.remove('hide');
    if (els.progressFill) els.progressFill.style.width = '8%';
    if (els.progressText) els.progressText.textContent = tr('p2p_exporting_msg', 'Building PowerPoint (.pptx)...');

    try {
      var useZip = state.fileOrder.length >= 2 && state.batchMode === 'zip';
      var baseName = sanitizeFilename(els.inpOutName ? els.inpOutName.value : '', 'converted-slides');

      if (!useZip) {
        var blob = await buildPptxBlob(selectedSlides, function (sIdx, total) {
          var pct = Math.round(((sIdx + 0.5) / Math.max(1, total)) * 90);
          if (els.progressFill) els.progressFill.style.width = Math.max(10, pct) + '%';
          if (els.progressText) {
            els.progressText.textContent = tr('p2p_building_slide', 'Building slide') + ' ' + (sIdx + 1) + ' / ' + total;
          }
        });
        if (state.exportCancelled || !blob) return;
        if (els.progressFill) els.progressFill.style.width = '100%';
        triggerBlobDownload(blob, baseName + '.pptx');
        showToast(tr('p2p_toast_exported', 'PowerPoint (.pptx) downloaded cleanly!'), 'success');
      } else {
        var zip = new JSZip();
        var usedNames = Object.create(null);
        var groupedFiles = [];

        for (var f = 0; f < state.fileOrder.length; f++) {
          var fid = state.fileOrder[f];
          var fileSlides = selectedSlides.filter(function (s) { return s.fileId === fid; });
          if (fileSlides.length) {
            groupedFiles.push({ rec: state.files[fid], slides: fileSlides });
          }
        }

        for (var g = 0; g < groupedFiles.length; g++) {
          if (state.exportCancelled) return;
          var item = groupedFiles[g];
          var pct = Math.round(((g + 0.4) / groupedFiles.length) * 90);
          if (els.progressFill) els.progressFill.style.width = pct + '%';
          if (els.progressText) {
            els.progressText.textContent = tr('p2p_exporting_msg', 'Building PowerPoint (.pptx)...') + ' (' + (g + 1) + '/' + groupedFiles.length + ')';
          }

          var subBlob = await buildPptxBlob(item.slides);
          if (state.exportCancelled || !subBlob) return;
          var entryBase = sanitizeFilename(item.rec ? item.rec.name : 'slides', 'slides_' + (g + 1));
          var entryName = entryBase;
          var dupIdx = 2;
          while (usedNames[entryName.toLowerCase()]) {
            entryName = entryBase + '_' + dupIdx++;
          }
          usedNames[entryName.toLowerCase()] = true;
          zip.file(entryName + '.pptx', subBlob);
        }

        if (state.exportCancelled) return;
        if (els.progressFill) els.progressFill.style.width = '96%';
        var zipBlob = await zip.generateAsync({ type: 'blob' });
        if (state.exportCancelled) return;
        if (els.progressFill) els.progressFill.style.width = '100%';
        triggerBlobDownload(zipBlob, baseName + '.zip');
        showToast(tr('p2p_toast_zip_exported', 'ZIP archive of PowerPoint (.pptx) decks downloaded!'), 'success');
      }
    } catch (_err) {
      if (!state.exportCancelled) {
        showToast(tr('p2p_err_export', 'Failed to create PowerPoint file. Please try again.'), 'error');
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
    var visible = getVisibleSlidesForView();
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
    var visible = getVisibleSlidesForView();
    if (state.modalIdx < 0 || state.modalIdx >= visible.length) {
      closePreviewModal();
      return;
    }
    var slideDesc = visible[state.modalIdx];
    var fileRec = state.files[slideDesc.fileId];
    if (!fileRec || !fileRec.pdfjsDoc || !els.modalCanvas || !els.modalBody) return;

    if (els.modalCounter) els.modalCounter.textContent = (state.modalIdx + 1) + ' / ' + visible.length;
    if (els.modalTitle) {
      els.modalTitle.textContent = fileRec.name + ' — #' + getSlideGlobalIndex(slideDesc.uid);
    }
    if (els.btnModalPrev) els.btnModalPrev.disabled = state.modalIdx <= 0;
    if (els.btnModalNext) els.btnModalNext.disabled = state.modalIdx >= visible.length - 1;

    var targetIdx = state.modalIdx;
    fileRec.pdfjsDoc.getPage(slideDesc.pageIndex).then(function (pdfPage) {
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

  /* ----- Workspace Teardown & Memory Cleanup ----- */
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
    if (els.slideScroll) {
      var sCanvases = els.slideScroll.querySelectorAll('canvas');
      for (var j = 0; j < sCanvases.length; j++) zeroCanvas(sCanvases[j]);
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
    state.slides = [];
    state.activeFilterFileId = 'all';
    state.rangeRaw = '';
    state.customNotice = null;
    state.noticeDismissed = false;
    state.history = [];
    state.historyIdx = -1;
    state.selectedUids.clear();
    if (els.inpRange) els.inpRange.value = '';
    if (els.inpOutName) els.inpOutName.value = 'converted-slides';
  }

  function clearAll() {
    if (state.isExporting || state.isReading) return;
    cleanupAllWorkspace();
    closePreviewModal();
    renderAllViews();
  }

  /* ----- In-Memory 3-Page Bilingual Sample Presentation PDF Generator ----- */
  async function makeSampleChartPngBytes(ar) {
    var cv = document.createElement('canvas');
    cv.width = 760;
    cv.height = 300;
    var ctx = cv.getContext('2d');
    if (!ctx) {
      zeroCanvas(cv);
      return null;
    }
    try {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, 760, 300);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 758, 298);

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 21px "Cairo", system-ui, sans-serif';
      ctx.textAlign = ar ? 'right' : 'left';
      ctx.direction = ar ? 'rtl' : 'ltr';
      ctx.fillText(ar ? 'تطور المبيعات والنمو الربع سنوي' : 'Quarterly Growth & Revenue Chart', ar ? 726 : 32, 44);

      var bars = [
        { val: 0.54, lbl: ar ? 'الربع ١' : 'Q1', col: '#93c5fd', pct: '54%' },
        { val: 0.68, lbl: ar ? 'الربع ٢' : 'Q2', col: '#60a5fa', pct: '68%' },
        { val: 0.84, lbl: ar ? 'الربع ٣' : 'Q3', col: '#3b82f6', pct: '84%' },
        { val: 0.96, lbl: ar ? 'الربع ٤' : 'Q4', col: '#ea580c', pct: '96%' }
      ];
      ctx.direction = 'ltr';
      for (var i = 0; i < bars.length; i++) {
        var bx = 86 + i * 162;
        var bw = 92;
        var bh = Math.round(145 * bars[i].val);
        var by = 236 - bh;
        ctx.fillStyle = bars[i].col;
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = '#1e293b';
        ctx.font = 'bold 14px "Cairo", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(bars[i].pct, bx + bw / 2, by - 8);
        ctx.fillStyle = '#475569';
        ctx.fillText(bars[i].lbl, bx + bw / 2, 264);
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
      var chartPng = await makeSampleChartPngBytes(ar);
      var embImg = chartPng ? await pdfDoc.embedPng(chartPng) : null;
      var p1 = pdfDoc.addPage([842, 595]);
      var p2 = pdfDoc.addPage([842, 595]);
      var p3 = pdfDoc.addPage([842, 595]);
      var inkDark = rgb(0.06, 0.09, 0.16);
      var inkOrange = rgb(0.85, 0.34, 0.06);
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

        // Slide 1
        drawLogicalArabicRightToLeft(p1, 'تقرير الأداء الاستراتيجي — عرض تجريبي', 780, 515, 24, fontBold, inkBlue, hasGlyph);
        drawLogicalArabicRightToLeft(p1, 'ملخص تنفيذي لأهداف العام ونتائج الفرق الرئيسية', 780, 470, 15, fontReg, inkMuted, hasGlyph);
        drawLogicalArabicRightToLeft(p1, 'أبرز محاور العرض', 780, 418, 17, fontBold, inkOrange, hasGlyph);
        drawLogicalArabicRightToLeft(p1, '• توسّع قاعدة العملاء بنسبة 38% مع استقرار تكلفة التشغيل.', 780, 382, 13.5, fontReg, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p1, '• تسريع تسليم المشاريع وتحديث البنية الرقمية بالكامل.', 780, 352, 13.5, fontReg, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p1, '• دعم كامل للغة العربية من اليمين إلى اليسار داخل شرائح العرض.', 780, 322, 13.5, fontReg, inkDark, hasGlyph);

        // Slide 2
        drawLogicalArabicRightToLeft(p2, 'مؤشرات النمو والنتائج الربعية', 780, 520, 22, fontBold, inkBlue, hasGlyph);
        drawLogicalArabicRightToLeft(p2, 'يوضح الرسم البياني المرفق تصاعد الأداء خلال الأرباع الأربعة الماضية.', 780, 482, 13, fontReg, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p2, '• حقق الربع الرابع أعلى معدل نمو سنوي بنسبة 96%.', 780, 452, 13, fontReg, inkDark, hasGlyph);
        if (embImg) {
          p2.drawImage(embImg, { x: 165, y: 120, width: 510, height: 202 });
        }

        // Slide 3
        drawLogicalArabicRightToLeft(p3, 'خطة العمل والخطوات القادمة', 780, 515, 22, fontBold, inkBlue, hasGlyph);
        drawLogicalArabicRightToLeft(p3, '• توحيد قوالب العرض وتجربة السمات الفاتحة والداكنة بضغطة واحدة.', 780, 462, 13.5, fontReg, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p3, '• تقسيم هذه الشريحة أو دمجها من المعاينة المباشرة قبل التصدير.', 780, 432, 13.5, fontReg, inkDark, hasGlyph);
        drawLogicalArabicRightToLeft(p3, '• حفظ عرض PowerPoint (.pptx) جاهز للتعديل مباشرة من المتصفح.', 780, 402, 13.5, fontReg, inkDark, hasGlyph);
      } else {
        var hBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        var hReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

        // Slide 1
        p1.drawText('Strategic Performance Deck — Sample PDF', { x: 56, y: 515, size: 24, font: hBold, color: inkBlue });
        p1.drawText('Executive summary of annual milestones and key team deliverables.', { x: 56, y: 472, size: 14, font: hReg, color: inkMuted });
        p1.drawText('Key Presentation Highlights', { x: 56, y: 416, size: 17, font: hBold, color: inkOrange });
        p1.drawText('• Expanded customer adoption by 38% while reducing operational friction.', { x: 56, y: 382, size: 13.5, font: hReg, color: inkDark });
        p1.drawText('• Delivered core platform upgrades ahead of quarterly schedule.', { x: 56, y: 352, size: 13.5, font: hReg, color: inkDark });
        p1.drawText('• Try splitting a slide into two or applying Executive Dark theme before download.', { x: 56, y: 322, size: 13.5, font: hReg, color: inkDark });

        // Slide 2
        p2.drawText('Quarterly Growth & Revenue Breakdown', { x: 56, y: 520, size: 22, font: hBold, color: inkBlue });
        p2.drawText('This slide pairs key headline bullets with an embedded high-resolution chart.', { x: 56, y: 484, size: 13, font: hReg, color: inkDark });
        p2.drawText('• Q4 reached peak momentum at 96% target achievement across core regions.', { x: 56, y: 454, size: 13, font: hReg, color: inkDark });
        if (embImg) {
          p2.drawImage(embImg, { x: 165, y: 120, width: 510, height: 202 });
        }

        // Slide 3
        p3.drawText('Action Plan & Next Steps', { x: 56, y: 515, size: 22, font: hBold, color: inkBlue });
        p3.drawText('• Switch between Editable Text & Images and Exact Visual Slides at any time.', { x: 56, y: 462, size: 13.5, font: hReg, color: inkDark });
        p3.drawText('• Click Split into New Slide on any paragraph above to balance dense pages.', { x: 56, y: 432, size: 13.5, font: hReg, color: inkDark });
        p3.drawText('• Download an editable PowerPoint (.pptx) ready for Microsoft PowerPoint and Google Slides.', { x: 56, y: 402, size: 13.5, font: hReg, color: inkDark });
      }

      var pdfBytes = await pdfDoc.save();
      var fname = ar ? 'ملف-تجريبي-عرض-PDF.pdf' : 'sample-presentation.pdf';
      var sampleFile = new File([pdfBytes], fname, { type: 'application/pdf' });
      await addFiles([sampleFile]);
      renderAllViews();
      updateUndoRedoButtons();
      updateControlsDisabled();
    } catch (_err) {
      showToast(tr('pdf_ms_err_corrupt', 'Could not read or parse PDF file.'), 'error');
    }
  }

  /* ----- Event Bindings & Keyboard Shortcuts (e.code) ----- */
  function setConversionMode(mode) {
    if (mode !== 'editable' && mode !== 'visual') return;
    state.conversionMode = mode;
    if (els.modeSwitch) {
      var cards = els.modeSwitch.querySelectorAll('[data-p2p-mode]');
      for (var i = 0; i < cards.length; i++) {
        cards[i].classList.toggle('is-active', cards[i].getAttribute('data-p2p-mode') === mode);
      }
    }
    updateEditableOptsVisibility();
    renderNoticeBanner();
    if (state.viewMode === 'slides' && state.slides.length > 0) {
      renderLiveSlidePreview();
    }
  }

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
    if (els.btnSelAll) els.btnSelAll.addEventListener('click', selectAllSlides);
    if (els.btnSelOdd) els.btnSelOdd.addEventListener('click', function () { selectOddOrEvenSlides(true); });
    if (els.btnSelEven) els.btnSelEven.addEventListener('click', function () { selectOddOrEvenSlides(false); });
    if (els.btnDeselAll) els.btnDeselAll.addEventListener('click', deselectAllSlides);
    if (els.btnDelSel) els.btnDelSel.addEventListener('click', deleteSelectedSlides);
    if (els.btnDelOdd) els.btnDelOdd.addEventListener('click', function () { deleteOddOrEvenSlides(true); });
    if (els.btnDelEven) els.btnDelEven.addEventListener('click', function () { deleteOddOrEvenSlides(false); });
    if (els.btnReverseOrder) els.btnReverseOrder.addEventListener('click', reverseSlidesOrder);
    if (els.btnRestoreOrder) els.btnRestoreOrder.addEventListener('click', restoreOriginalSlidesOrder);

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

    // View Switch (PDF Pages vs Live Slide Preview)
    if (els.viewSwitch) {
      els.viewSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-p2p-view]');
        if (!btn) return;
        var mode = btn.getAttribute('data-p2p-view');
        if (mode !== 'pages' && mode !== 'slides') return;
        state.viewMode = mode;
        var btns = els.viewSwitch.querySelectorAll('[data-p2p-view]');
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
        if (state.viewMode === 'pages' && state.slides.length > 0) {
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
        if (state.slides.length > 0) renderActiveStageView();
      });
    }
    if (els.btnClearRange) {
      els.btnClearRange.addEventListener('click', function () {
        if (els.inpRange) els.inpRange.value = '';
        state.rangeRaw = '';
        updateStatsAndRangeHint();
        updateControlsDisabled();
        if (state.slides.length > 0) renderActiveStageView();
      });
    }

    // Conversion Mode (Editable Text & Images vs Exact Visual Slides)
    if (els.modeSwitch) {
      els.modeSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-p2p-mode]');
        if (!btn) return;
        setConversionMode(btn.getAttribute('data-p2p-mode'));
      });
    }

    // Aspect Ratio Switch
    if (els.ratioSwitch) {
      els.ratioSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-p2p-ratio]');
        if (!btn) return;
        var r = btn.getAttribute('data-p2p-ratio');
        if (r !== '16:9' && r !== '4:3' && r !== 'match') return;
        state.aspectRatio = r;
        var btns = els.ratioSwitch.querySelectorAll('[data-p2p-ratio]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i] === btn);
        }
        if (state.viewMode === 'slides' && state.slides.length > 0) renderLiveSlidePreview();
      });
    }

    // Slide Theme Switch
    if (els.themeSwitch) {
      els.themeSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-p2p-theme]');
        if (!btn) return;
        var th = btn.getAttribute('data-p2p-theme');
        if (th !== 'clean' && th !== 'light' && th !== 'dark') return;
        state.slideTheme = th;
        var btns = els.themeSwitch.querySelectorAll('[data-p2p-theme]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i] === btn);
        }
        if (state.viewMode === 'slides' && state.slides.length > 0) renderLiveSlidePreview();
      });
    }

    // Text Direction Switch
    if (els.dirSwitch) {
      els.dirSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-p2p-dir]');
        if (!btn) return;
        var d = btn.getAttribute('data-p2p-dir');
        if (d !== 'auto' && d !== 'rtl' && d !== 'ltr') return;
        state.textDirection = d;
        var btns = els.dirSwitch.querySelectorAll('[data-p2p-dir]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i] === btn);
        }
        if (state.viewMode === 'slides' && state.slides.length > 0) renderLiveSlidePreview();
      });
    }

    if (els.chkIncludeImages) {
      els.chkIncludeImages.addEventListener('change', function () {
        state.includeImages = Boolean(els.chkIncludeImages.checked);
        if (state.viewMode === 'slides' && state.slides.length > 0) renderLiveSlidePreview();
      });
    }

    if (els.chkFilterHeaders) {
      els.chkFilterHeaders.addEventListener('change', function () {
        state.filterHeadersFooters = Boolean(els.chkFilterHeaders.checked);
        if (state.viewMode === 'slides' && state.slides.length > 0) renderLiveSlidePreview();
      });
    }

    if (els.chkSlideNumbers) {
      els.chkSlideNumbers.addEventListener('change', function () {
        state.addSlideNumbers = Boolean(els.chkSlideNumbers.checked);
        if (state.viewMode === 'slides' && state.slides.length > 0) renderLiveSlidePreview();
      });
    }

    // Batch Export Mode
    if (els.batchSwitch) {
      els.batchSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-p2p-batch]');
        if (!btn) return;
        var b = btn.getAttribute('data-p2p-batch');
        if (b !== 'merge' && b !== 'zip') return;
        state.batchMode = b;
        var btns = els.batchSwitch.querySelectorAll('[data-p2p-batch]');
        for (var i = 0; i < btns.length; i++) {
          btns[i].classList.toggle('is-active', btns[i] === btn);
        }
        updateOutputSuffix();
      });
    }

    // Export Triggers
    if (els.btnExport) els.btnExport.addEventListener('click', handleExport);
    if (els.btnTopMobExport) els.btnTopMobExport.addEventListener('click', handleExport);
    if (els.btnMobExport) els.btnMobExport.addEventListener('click', handleExport);

    // Mobile Settings Sheet Toggle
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
        var visible = getVisibleSlidesForView();
        if (state.modalIdx < visible.length - 1) {
          state.modalIdx++;
          state.modalZoomFactor = 1.0;
          renderModalPage();
        }
      });
    }

    // Language-independent Keyboard Shortcuts (e.code)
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
          var visibleL = getVisibleSlidesForView();
          if (goNext && state.modalIdx < visibleL.length - 1) { state.modalIdx++; state.modalZoomFactor = 1.0; renderModalPage(); }
          else if (!goNext && state.modalIdx > 0) { state.modalIdx--; state.modalZoomFactor = 1.0; renderModalPage(); }
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          var goPrev = isAr();
          var visibleR = getVisibleSlidesForView();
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

    document.addEventListener('imgsfix:langchange', function () {
      renderAllViews();
      if (els.previewModal && els.previewModal.classList.contains('is-open')) {
        applyModalDisplayZoom();
      }
    });

    window.addEventListener('beforeunload', cleanupAllWorkspace);
  }

  bindEvents();
  renderAllViews();
})();
