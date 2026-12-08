import mammoth from 'mammoth';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType
} from 'docx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import {
  createTtfFontkitAdapter,
  parseTtfFont,
  loadLocalPdfFontBytes,
  preparePdfVisualText
} from './pdf-text-engine.js';

(function () {
  'use strict';

  var MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100 MB workspace cap
  var MAX_CANVAS_DIM = 12000;
  var MAX_CANVAS_PIXELS = 64000000;
  var MAX_IMG_PIXELS = 64000000;
  var MAX_HISTORY = 40;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var TRASH_ICON_PATHS = ['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'];
  var CODE_FONT_FAMILY = 'ui-monospace, "Cascadia Code", Consolas, monospace';

  var FILE_PALETTE = [
    { fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)', dot: '#2563eb' },
    { fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)', dot: '#0d9488' },
    { fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)', dot: '#7c3aed' },
    { fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)', dot: '#d97706' },
    { fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)', dot: '#e11d48' },
    { fg: '#047857', bg: 'rgba(5, 150, 105, 0.13)', dot: '#059669' }
  ];

  var PAPER_SIZES = {
    a4:     { pxW: 794,  pxH: 1123, ptW: 595.28, ptH: 841.89 },
    letter: { pxW: 816,  pxH: 1056, ptW: 612,    ptH: 792 },
    a3:     { pxW: 1123, pxH: 1587, ptW: 841.89, ptH: 1190.55 },
    a5:     { pxW: 559,  pxH: 794,  ptW: 419.53, ptH: 595.28 }
  };

  var MARGINS_PX = {
    narrow: 45,
    medium: 76,
    wide: 106
  };

  /* Clean Default + Unified 24-Font Library (12 Arabic + 12 English) */
  var DEFAULT_FONT = {
    id: 'default',
    group: 'default',
    label: 'Clean Default',
    css: '"Cairo", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    sample: 'Aa / ع'
  };

  var FONT_LIBRARY = [
    { id: 'cairo',      group: 'ar', label: 'Cairo',                css: '"Cairo", system-ui, sans-serif',               sample: 'مثال' },
    { id: 'tajawal',    group: 'ar', label: 'Tajawal',              css: '"Tajawal", "Cairo", sans-serif',               sample: 'مثال' },
    { id: 'changa',     group: 'ar', label: 'Changa',               css: '"Changa", "Cairo", sans-serif',                sample: 'مثال' },
    { id: 'almarai',    group: 'ar', label: 'Almarai',              css: '"Almarai", "Cairo", sans-serif',               sample: 'مثال' },
    { id: 'ibm_ar',     group: 'ar', label: 'IBM Plex Sans Arabic', css: '"IBM Plex Sans Arabic", "Cairo", sans-serif',  sample: 'مثال' },
    { id: 'readex',     group: 'ar', label: 'Readex Pro',           css: '"Readex Pro", "Cairo", sans-serif',            sample: 'مثال' },
    { id: 'amiri',      group: 'ar', label: 'Amiri',                css: '"Amiri", "Cairo", serif',                      sample: 'مثال' },
    { id: 'aref_ruqaa', group: 'ar', label: 'Aref Ruqaa',           css: '"Aref Ruqaa", "Amiri", "Cairo", serif',        sample: 'مثال' },
    { id: 'lalezar',    group: 'ar', label: 'Lalezar',              css: '"Lalezar", "Cairo", sans-serif',               sample: 'مثال' },
    { id: 'reem_kufi',  group: 'ar', label: 'Reem Kufi',            css: '"Reem Kufi", "Cairo", sans-serif',             sample: 'مثال' },
    { id: 'el_messiri', group: 'ar', label: 'El Messiri',           css: '"El Messiri", "Cairo", sans-serif',            sample: 'مثال' },
    { id: 'lemonada',   group: 'ar', label: 'Lemonada',             css: '"Lemonada", "Cairo", sans-serif',              sample: 'مثال' },
    { id: 'impact',     group: 'en', label: 'Impact',               css: 'Impact, "Cairo", sans-serif',                  sample: 'Sample' },
    { id: 'anton',      group: 'en', label: 'Anton',                css: '"Anton", "Cairo", sans-serif',                 sample: 'Sample' },
    { id: 'bebas',      group: 'en', label: 'Bebas Neue',           css: '"Bebas Neue", "Cairo", sans-serif',            sample: 'Sample' },
    { id: 'montserrat', group: 'en', label: 'Montserrat',           css: '"Montserrat", "Cairo", system-ui, sans-serif', sample: 'Sample' },
    { id: 'oswald',     group: 'en', label: 'Oswald',               css: '"Oswald", "Cairo", sans-serif',                sample: 'Sample' },
    { id: 'poppins',    group: 'en', label: 'Poppins',              css: '"Poppins", "Cairo", system-ui, sans-serif',    sample: 'Sample' },
    { id: 'roboto',     group: 'en', label: 'Roboto',               css: '"Roboto", "Cairo", system-ui, sans-serif',     sample: 'Sample' },
    { id: 'luckiest',   group: 'en', label: 'Luckiest Guy',         css: '"Luckiest Guy", "Cairo", sans-serif',          sample: 'Sample' },
    { id: 'bangers',    group: 'en', label: 'Bangers',              css: '"Bangers", "Cairo", sans-serif',               sample: 'Sample' },
    { id: 'playfair',   group: 'en', label: 'Playfair Display',     css: '"Playfair Display", Georgia, "Cairo", serif',  sample: 'Sample' },
    { id: 'pacifico',   group: 'en', label: 'Pacifico',             css: '"Pacifico", Georgia, "Cairo", cursive',        sample: 'Sample' },
    { id: 'marker',     group: 'en', label: 'Permanent Marker',     css: '"Permanent Marker", "Cairo", cursive',         sample: 'Sample' }
  ];

  var PAPER_THEME = {
    paperBg: '#ffffff',
    text: '#0f172a',
    muted: '#475569',
    accent: '#1a5fff',
    border: '#cbd5e1',
    quoteBg: 'rgba(26, 95, 255, 0.06)',
    thBg: 'rgba(26, 95, 255, 0.08)',
    codeBg: '#f1f5f9',
    codeFg: '#0f172a',
    codeBorder: '#cbd5e1',
    inlineCodeBg: 'rgba(15, 23, 42, 0.07)',
    inlineCodeFg: '#0f172a'
  };

  /* ----- Helpers: I18N, Security, Filenames, Cleanup ----- */
  function api() {
    return window.imgsfix || null;
  }

  function isAr() {
    return document.documentElement.lang === 'ar';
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

  function sanitizeFilename(raw, fallback) {
    var base = String(raw || fallback || 'converted-document')
      .replace(/\.(pdf|zip|docx|doc|rtf|txt|html|htm)$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'converted-document';
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function toArabicIndic(n) {
    var map = ['\u0660', '\u0661', '\u0662', '\u0663', '\u0664', '\u0665', '\u0666', '\u0667', '\u0668', '\u0669'];
    return String(n).replace(/\d/g, function (d) {
      return map[Number(d)];
    });
  }

  function zeroCanvas(cv) {
    if (!cv) return;
    try {
      var c = cv.getContext('2d');
      if (c) c.clearRect(0, 0, cv.width, cv.height);
      cv.width = 0;
      cv.height = 0;
    } catch (_e) {}
  }

  function yieldToUi() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  function validateSafeHttpUrl(rawUrl) {
    if (!rawUrl) return null;
    var trimmed = String(rawUrl).trim();
    if (!trimmed || trimmed.length > 2048) return null;
    if (/^(javascript|data|vbscript|file|blob):/i.test(trimmed)) return null;
    try {
      var parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href;
      }
    } catch (_e) {
      return null;
    }
    return null;
  }

  function getExtension(name) {
    var s = String(name || '');
    var dot = s.lastIndexOf('.');
    return dot !== -1 ? s.slice(dot + 1).toLowerCase() : '';
  }

  function hasOle2LegacyDocSignature(uint8) {
    if (!uint8 || uint8.length < 8) return false;
    return (
      uint8[0] === 0xD0 &&
      uint8[1] === 0xCF &&
      uint8[2] === 0x11 &&
      uint8[3] === 0xE0 &&
      uint8[4] === 0xA1 &&
      uint8[5] === 0xB1 &&
      uint8[6] === 0x1A &&
      uint8[7] === 0xE1
    );
  }

  function hasZipSignature(uint8) {
    return Boolean(uint8 && uint8.length >= 4 && uint8[0] === 0x50 && uint8[1] === 0x4B);
  }

  function looksBinaryBuffer(uint8) {
    var len = Math.min(uint8.length, 4096);
    var bad = 0;
    for (var i = 0; i < len; i++) {
      var b = uint8[i];
      if (b === 0) return true;
      if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12) bad++;
    }
    return len > 0 && (bad / len) > 0.15;
  }

  function createSvgIcon(paths, size) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(size || 16));
    svg.setAttribute('height', String(size || 16));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.1');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < paths.length; i++) {
      var p = paths[i];
      var el = document.createElementNS(SVG_NS, p.tag || 'path');
      var keys = Object.keys(p);
      for (var k = 0; k < keys.length; k++) {
        if (keys[k] !== 'tag') el.setAttribute(keys[k], p[keys[k]]);
      }
      svg.appendChild(el);
    }
    return svg;
  }

  var ZOOM_ICON_PATHS = [
    { tag: 'circle', cx: '11', cy: '11', r: '7' },
    { tag: 'path', d: 'm21 21-4.35-4.35' },
    { tag: 'path', d: 'M11 8v6' },
    { tag: 'path', d: 'M8 11h6' }
  ];

  /* ----- Strict SVG XSS Sanitizer + Raster Image Loader ----- */
  function containsDangerousSvgRef(val) {
    var s = String(val || '').trim();
    if (!s) return false;
    if (/javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i.test(s)) return true;
    if (/(https?:)?\/\/[^\s"')]+/i.test(s)) return true;
    if (/url\s*\(\s*['"]?\s*(?:https?:|\/\/|javascript:|data:)/i.test(s)) return true;
    return false;
  }

  function sanitizeSvgElement(rawSvgEl) {
    if (!rawSvgEl) return null;
    var dangerousTags = ['script', 'iframe', 'object', 'embed', 'foreignobject', 'animate', 'set', 'meta', 'link'];
    for (var d = 0; d < dangerousTags.length; d++) {
      var found = rawSvgEl.getElementsByTagName(dangerousTags[d]);
      for (var f = found.length - 1; f >= 0; f--) {
        if (found[f].parentNode) found[f].parentNode.removeChild(found[f]);
      }
    }

    // Strip external rules or payloads inside <style> elements inside SVG
    var styles = rawSvgEl.getElementsByTagName('style');
    for (var sIdx = styles.length - 1; sIdx >= 0; sIdx--) {
      var st = styles[sIdx];
      var cssText = st.textContent || '';
      if (/@import/i.test(cssText) || containsDangerousSvgRef(cssText)) {
        if (st.parentNode) st.parentNode.removeChild(st);
      }
    }

    var all = rawSvgEl.getElementsByTagName('*');
    var nodes = [rawSvgEl];
    for (var i = 0; i < all.length; i++) nodes.push(all[i]);

    for (var n = 0; n < nodes.length; n++) {
      var node = nodes[n];
      if (!node || !node.attributes) continue;
      for (var a = node.attributes.length - 1; a >= 0; a--) {
        var attr = node.attributes[a];
        var attrName = attr.name.toLowerCase();
        var attrVal = attr.value || '';
        if (attrName.indexOf('on') === 0) {
          node.removeAttribute(attr.name);
        } else if (attrName === 'style' && containsDangerousSvgRef(attrVal)) {
          node.removeAttribute(attr.name);
        } else if ((attrName === 'href' || attrName === 'xlink:href' || attrName === 'src') && !/^#[a-z0-9_-]+$/i.test(attrVal.trim())) {
          node.removeAttribute(attr.name);
        } else if (containsDangerousSvgRef(attrVal)) {
          node.removeAttribute(attr.name);
        }
      }
    }

    if (!rawSvgEl.getAttribute('xmlns')) {
      rawSvgEl.setAttribute('xmlns', SVG_NS);
    }
    return rawSvgEl;
  }

  function sanitizeSvgStringToDataUrl(rawSvgMarkup) {
    try {
      var parser = new DOMParser();
      var doc = parser.parseFromString(String(rawSvgMarkup || ''), 'image/svg+xml');
      if (!doc || !doc.documentElement || doc.documentElement.tagName.toLowerCase() !== 'svg') {
        return null;
      }
      if (doc.getElementsByTagName('parsererror').length > 0) return null;
      var clean = sanitizeSvgElement(doc.documentElement);
      if (!clean) return null;
      var xml = new XMLSerializer().serializeToString(clean);
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
    } catch (_e) {
      return null;
    }
  }

  function decodeDataUrlBytes(dataUrl) {
    var m = String(dataUrl || '').match(/^data:([^;,]+)((?:;[^;,]*)*),(.*)$/is);
    if (!m) return null;
    var mime = m[1].toLowerCase();
    var isBase64 = /;base64/i.test(m[2] || '');
    var payload = m[3] || '';
    try {
      if (isBase64) {
        var bin = atob(payload.replace(/\s+/g, ''));
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return { mime: mime, bytes: bytes };
      }
      var text = decodeURIComponent(payload);
      return { mime: mime, bytes: new TextEncoder().encode(text) };
    } catch (_e) {
      return null;
    }
  }

  async function rasterizeImageSource(srcUrl, altText) {
    var safeSrc = null;
    var rawStr = String(srcUrl || '').trim();
    if (!rawStr) return null;

    if (/^data:image\/svg\+xml/i.test(rawStr)) {
      var decoded = decodeDataUrlBytes(rawStr);
      if (!decoded) return null;
      var rawSvgStr = new TextDecoder('utf-8').decode(decoded.bytes);
      safeSrc = sanitizeSvgStringToDataUrl(rawSvgStr);
    } else if (/^data:image\/(png|jpeg|jpg|gif|webp)[;,]/i.test(rawStr)) {
      safeSrc = rawStr;
    } else {
      return null; // Block external URLs or untrusted protocols
    }

    if (!safeSrc) return null;

    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth || 0;
        var h = img.naturalHeight || 0;
        if (w <= 0 || h <= 0 || w > MAX_CANVAS_DIM || h > MAX_CANVAS_DIM || (w * h) > MAX_IMG_PIXELS) {
          resolve(null);
          return;
        }
        // Normalize PNG/JPG/GIF/WebP/SVG into clean raster image + embedded PDF bytes
        var cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        var cx = cv.getContext('2d');
        if (!cx) {
          resolve(null);
          return;
        }
        cx.drawImage(img, 0, 0, w, h);

        var isJpeg = /^data:image\/jpe?g/i.test(safeSrc);
        var mimeOut = isJpeg ? 'image/jpeg' : 'image/png';
        cv.toBlob(async function (blob) {
          zeroCanvas(cv);
          if (!blob) {
            resolve(null);
            return;
          }
          try {
            var ab = await blob.arrayBuffer();
            var bytes = new Uint8Array(ab);
            var bitmapImg = await new Promise(function (res2) {
              var im = new Image();
              var url = URL.createObjectURL(blob);
              im.onload = function () {
                res2({ img: im, objectUrl: url });
              };
              im.onerror = function () {
                URL.revokeObjectURL(url);
                res2(null);
              };
              im.src = url;
            });
            if (!bitmapImg) {
              resolve(null);
              return;
            }
            resolve({
              width: w,
              height: h,
              mime: mimeOut,
              bytes: bytes,
              imgEl: bitmapImg.img,
              objectUrl: bitmapImg.objectUrl,
              alt: String(altText || '').trim()
            });
          } catch (_e2) {
            resolve(null);
          }
        }, mimeOut, isJpeg ? 0.92 : undefined);
      };
      img.onerror = function () {
        resolve(null);
      };
      img.src = safeSrc;
    });
  }

  /* ----- Direction Detection & Inline Formatting Helpers ----- */
  function isArabicCode(code) {
    return (
      (code >= 0x0600 && code <= 0x06FF) ||
      (code >= 0x0750 && code <= 0x077F) ||
      (code >= 0x08A0 && code <= 0x08FF) ||
      (code >= 0xFB50 && code <= 0xFDFF) ||
      (code >= 0xFE70 && code <= 0xFEFF)
    );
  }

  function isRtlCode(code) {
    return isArabicCode(code) || (code >= 0x0590 && code <= 0x05FF);
  }

  function isLtrCode(code) {
    return (
      (code >= 0x41 && code <= 0x5A) ||
      (code >= 0x61 && code <= 0x7A) ||
      (code >= 0xC0 && code <= 0x02AF) ||
      (code >= 0x0370 && code <= 0x052F)
    );
  }

  function detectParagraphDir(text, explicitDir) {
    if (state.dir === 'rtl') return 'rtl';
    if (state.dir === 'ltr') return 'ltr';
    if (explicitDir === 'rtl' || explicitDir === 'ltr') return explicitDir;
    var s = String(text || '');
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      if (isRtlCode(code)) return 'rtl';
      if (isLtrCode(code)) return 'ltr';
    }
    return isAr() ? 'rtl' : 'ltr';
  }

  function getDocDefaultDir(blocks) {
    if (state.dir === 'rtl') return 'rtl';
    if (state.dir === 'ltr') return 'ltr';
    var arCount = 0;
    var enCount = 0;
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var sample = '';
      if (b.lines) sample = b.lines.map(function (ln) { return ln.text || ''; }).join(' ');
      else if (b.items) sample = b.items.map(function (it) { return it.text || ''; }).join(' ');
      else if (b.headers) sample = b.headers.join(' ');
      for (var j = 0; j < sample.length; j++) {
        var c = sample.charCodeAt(j);
        if (isRtlCode(c)) arCount++;
        else if (isLtrCode(c)) enCount++;
      }
    }
    if (arCount === 0 && enCount === 0) return isAr() ? 'rtl' : 'ltr';
    return arCount >= enCount ? 'rtl' : 'ltr';
  }

  function mergeRunList(runs) {
    var out = [];
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i];
      if (!r || !r.text) continue;
      var last = out.length ? out[out.length - 1] : null;
      if (
        last &&
        last.kind === r.kind &&
        last.url === r.url &&
        Boolean(last.underline) === Boolean(r.underline)
      ) {
        last.text += r.text;
      } else {
        out.push({
          kind: r.kind || 'text',
          text: r.text,
          url: r.url || null,
          underline: Boolean(r.underline)
        });
      }
    }
    return out;
  }

  function styleToRunKind(st) {
    if (st && st.code) return 'code';
    if (st && st.linkUrl) return 'link';
    if (st && st.strike) return 'strike';
    if (st && st.bold && st.italic) return 'bolditalic';
    if (st && st.bold) return 'bold';
    if (st && st.italic) return 'italic';
    return 'text';
  }

  function normalizeInlineSpaces(str) {
    return String(str || '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
  }

  /* ----- Safe HTML DOMParser -> Structured Blocks (Safe DOM Only) ----- */
  async function parseSanitizedHtmlToBlocks(htmlString, imageStore) {
    var parser = new DOMParser();
    var doc = parser.parseFromString(String(htmlString || ''), 'text/html');
    var root = doc.body || doc.documentElement;
    if (!root) return [];

    // Strip all dangerous / executable nodes immediately
    var dangerous = ['script', 'iframe', 'object', 'embed', 'style', 'noscript', 'template', 'link', 'meta', 'base', 'form', 'input', 'textarea', 'button', 'select'];
    for (var d = 0; d < dangerous.length; d++) {
      var list = root.getElementsByTagName(dangerous[d]);
      for (var j = list.length - 1; j >= 0; j--) {
        if (list[j].parentNode) list[j].parentNode.removeChild(list[j]);
      }
    }

    // Strip inline event handlers on all nodes
    var allEls = root.getElementsByTagName('*');
    for (var a = 0; a < allEls.length; a++) {
      var attrs = allEls[a].attributes;
      for (var k = attrs.length - 1; k >= 0; k--) {
        if (attrs[k].name.toLowerCase().indexOf('on') === 0) {
          allEls[a].removeAttribute(attrs[k].name);
        }
      }
    }

    var blocks = [];

    function readExplicitDir(el) {
      if (!el || el.nodeType !== 1) return null;
      var dAttr = (el.getAttribute('dir') || '').toLowerCase();
      if (dAttr === 'rtl' || dAttr === 'ltr') return dAttr;
      var st = el.getAttribute('style') || '';
      if (/direction\s*:\s*rtl/i.test(st)) return 'rtl';
      if (/direction\s*:\s*ltr/i.test(st)) return 'ltr';
      return null;
    }

    function readAlign(el) {
      if (!el || el.nodeType !== 1) return null;
      var alAttr = (el.getAttribute('align') || '').toLowerCase();
      if (alAttr === 'center' || alAttr === 'right' || alAttr === 'left') return alAttr;
      var st = el.getAttribute('style') || '';
      var m = st.match(/text-align\s*:\s*(center|right|left)/i);
      return m ? m[1].toLowerCase() : null;
    }

    async function resolveImgNode(imgEl) {
      var rawSrc = imgEl.getAttribute('src') || '';
      if (!rawSrc) return null;
      var imgData = await rasterizeImageSource(rawSrc, imgEl.getAttribute('alt') || '');
      if (imgData) imageStore.push(imgData);
      return imgData;
    }

    async function resolveInlineSvgNode(svgEl) {
      var cloned = svgEl.cloneNode(true);
      var clean = sanitizeSvgElement(cloned);
      if (!clean) return null;
      var xml = new XMLSerializer().serializeToString(clean);
      var dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
      var imgData = await rasterizeImageSource(dataUrl, 'vector graphic');
      if (imgData) imageStore.push(imgData);
      return imgData;
    }

    function collectInlineLinesFromContainer(containerEl, baseStyle) {
      var lineRuns = [[]];
      var st = Object.assign({ bold: false, italic: false, underline: false, strike: false, code: false, linkUrl: null }, baseStyle || {});

      function pushLineBreak() {
        lineRuns.push([]);
      }

      function pushRunText(txt, curSt) {
        if (!txt) return;
        lineRuns[lineRuns.length - 1].push({
          kind: styleToRunKind(curSt),
          text: txt,
          url: curSt.linkUrl || null,
          underline: Boolean(curSt.underline)
        });
      }

      async function walkInline(node, curSt) {
        if (!node) return;
        if (node.nodeType === 3) {
          var txt = normalizeInlineSpaces(node.nodeValue || '');
          if (txt) pushRunText(txt, curSt);
          return;
        }
        if (node.nodeType !== 1) return;
        var tag = node.tagName.toLowerCase();

        if (tag === 'br') {
          pushLineBreak();
          return;
        }

        if (tag === 'img') {
          var pic = await resolveImgNode(node);
          if (pic) {
            if (lineRuns[lineRuns.length - 1].length > 0) pushLineBreak();
            blocks.push({ type: 'image', image: pic, align: readAlign(node) || 'center' });
          }
          return;
        }

        if (tag === 'svg') {
          var svgPic = await resolveInlineSvgNode(node);
          if (svgPic) {
            if (lineRuns[lineRuns.length - 1].length > 0) pushLineBreak();
            blocks.push({ type: 'image', image: svgPic, align: 'center' });
          }
          return;
        }

        var nextSt = Object.assign({}, curSt);
        if (tag === 'strong' || tag === 'b' || tag === 'th') nextSt.bold = true;
        else if (tag === 'em' || tag === 'i') nextSt.italic = true;
        else if (tag === 'u' || tag === 'ins') nextSt.underline = true;
        else if (tag === 's' || tag === 'del' || tag === 'strike') nextSt.strike = true;
        else if (tag === 'code' || tag === 'kbd' || tag === 'samp') nextSt.code = true;
        else if (tag === 'a') {
          var safeHref = validateSafeHttpUrl(node.getAttribute('href'));
          if (safeHref) nextSt.linkUrl = safeHref;
        }

        var inlineStyleAttr = node.getAttribute('style') || '';
        if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(inlineStyleAttr)) nextSt.bold = true;
        if (/font-style\s*:\s*italic/i.test(inlineStyleAttr)) nextSt.italic = true;
        if (/text-decoration[^;]*underline/i.test(inlineStyleAttr)) nextSt.underline = true;
        if (/text-decoration[^;]*line-through/i.test(inlineStyleAttr)) nextSt.strike = true;

        for (var ch = 0; ch < node.childNodes.length; ch++) {
          await walkInline(node.childNodes[ch], nextSt);
        }
      }

      return walkInline(containerEl, st).then(function () {
        var outLines = [];
        for (var i = 0; i < lineRuns.length; i++) {
          var merged = mergeRunList(lineRuns[i]);
          if (merged.length === 1 && merged[0].text.trim() === '' && lineRuns.length > 1 && i === lineRuns.length - 1) {
            continue;
          }
          // Trim outer whitespace per line cleanly
          if (merged.length > 0) {
            merged[0].text = merged[0].text.replace(/^ +/, '');
            merged[merged.length - 1].text = merged[merged.length - 1].text.replace(/ +$/, '');
            merged = mergeRunList(merged);
          }
          var plain = merged.map(function (r) { return r.text; }).join('');
          outLines.push({
            text: plain,
            runs: merged.length ? merged : [{ kind: 'text', text: '' }],
            dir: detectParagraphDir(plain, readExplicitDir(containerEl))
          });
        }
        return outLines.filter(function (ln, idx) {
          return ln.text.trim().length > 0 || (outLines.length > 1 && idx > 0 && idx < outLines.length - 1);
        });
      });
    }

    async function extractListItems(listEl) {
      var items = [];
      var children = listEl.childNodes;
      for (var i = 0; i < children.length; i++) {
        var child = children[i];
        if (child.nodeType !== 1) continue;
        var tag = child.tagName.toLowerCase();
        if (tag === 'li') {
          var subLists = [];
          var directRunsWrap = doc.createElement('div');
          for (var c = 0; c < child.childNodes.length; c++) {
            var n = child.childNodes[c];
            if (n.nodeType === 1 && (n.tagName.toLowerCase() === 'ul' || n.tagName.toLowerCase() === 'ol')) {
              subLists.push(n);
            } else {
              directRunsWrap.appendChild(n.cloneNode(true));
            }
          }
          var lines = await collectInlineLinesFromContainer(directRunsWrap);
          if (lines.length) {
            var joinedText = lines.map(function (l) { return l.text; }).join(' ');
            var combinedRuns = [];
            for (var lnI = 0; lnI < lines.length; lnI++) {
              if (lnI > 0) combinedRuns.push({ kind: 'text', text: ' ' });
              for (var rI = 0; rI < lines[lnI].runs.length; rI++) {
                combinedRuns.push(lines[lnI].runs[rI]);
              }
            }
            items.push({
              text: joinedText,
              runs: mergeRunList(combinedRuns),
              dir: detectParagraphDir(joinedText, readExplicitDir(child) || readExplicitDir(listEl))
            });
          }
          for (var sl = 0; sl < subLists.length; sl++) {
            var subItems = await extractListItems(subLists[sl]);
            for (var si = 0; si < subItems.length; si++) items.push(subItems[si]);
          }
        }
      }
      return items;
    }

    async function walkBlock(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        var txt = normalizeInlineSpaces(node.nodeValue || '').trim();
        if (txt) {
          blocks.push({
            type: 'paragraph',
            lines: [{ text: txt, runs: [{ kind: 'text', text: txt }], dir: detectParagraphDir(txt) }],
            dir: detectParagraphDir(txt)
          });
        }
        return;
      }
      if (node.nodeType !== 1) return;

      var tag = node.tagName.toLowerCase();
      var exDir = readExplicitDir(node);
      var exAlign = readAlign(node);

      if (/page-break|docx-pagebreak/i.test(node.className || '') || /page-break-(before|after)\s*:\s*always|break-(before|after)\s*:\s*page/i.test(node.getAttribute('style') || '')) {
        blocks.push({ type: 'pagebreak' });
      }

      if (tag === 'hr') {
        blocks.push({ type: 'hr' });
        return;
      }

      if (tag === 'img') {
        var pImg = await resolveImgNode(node);
        if (pImg) blocks.push({ type: 'image', image: pImg, align: exAlign || 'center' });
        return;
      }

      if (tag === 'svg') {
        var pSvg = await resolveInlineSvgNode(node);
        if (pSvg) blocks.push({ type: 'image', image: pSvg, align: 'center' });
        return;
      }

      if (/^h[1-6]$/.test(tag)) {
        var lvl = Math.min(3, Number(tag.charAt(1)));
        var hLines = await collectInlineLinesFromContainer(node, { bold: true });
        if (hLines.length) {
          var hSample = hLines.map(function (l) { return l.text; }).join(' ');
          blocks.push({
            type: 'heading',
            level: lvl,
            lines: hLines,
            dir: detectParagraphDir(hSample, exDir),
            align: exAlign
          });
        }
        return;
      }

      if (tag === 'blockquote') {
        var qLines = await collectInlineLinesFromContainer(node);
        if (qLines.length) {
          var qSample = qLines.map(function (l) { return l.text; }).join(' ');
          blocks.push({
            type: 'quote',
            lines: qLines,
            dir: detectParagraphDir(qSample, exDir)
          });
        }
        return;
      }

      if (tag === 'pre') {
        var rawPre = String(node.textContent || '').replace(/\r/g, '').replace(/\t/g, '  ');
        var rawLines = rawPre.split('\n');
        var codeLines = rawLines.map(function (ln, idx) {
          return { text: ln, tokens: [{ type: 'plain', text: ln }], lineNum: idx + 1 };
        });
        if (!codeLines.length) codeLines = [{ text: '', tokens: [], lineNum: 1 }];
        blocks.push({
          type: 'code',
          lang: 'text',
          lines: codeLines,
          lineDigits: Math.max(2, String(codeLines.length).length)
        });
        return;
      }

      if (tag === 'ul' || tag === 'ol') {
        var items = await extractListItems(node);
        if (items.length) {
          blocks.push({ type: tag, items: items });
        }
        return;
      }

      if (tag === 'table') {
        var trs = Array.prototype.slice.call(node.querySelectorAll('tr'));
        if (!trs.length) return;
        var rowsData = [];
        var maxCols = 0;
        for (var r = 0; r < trs.length; r++) {
          var cellNodes = Array.prototype.slice.call(trs[r].children).filter(function (c) {
            var ct = c.tagName ? c.tagName.toLowerCase() : '';
            return ct === 'th' || ct === 'td';
          });
          var rowTexts = [];
          for (var c = 0; c < cellNodes.length; c++) {
            var cText = normalizeInlineSpaces(cellNodes[c].textContent || '').trim();
            rowTexts.push(cText);
          }
          if (rowTexts.length > maxCols) maxCols = rowTexts.length;
          if (rowTexts.length) rowsData.push({ isTh: Boolean(trs[r].querySelector('th')), cells: rowTexts });
        }
        if (!rowsData.length || maxCols === 0) return;
        for (var rr = 0; rr < rowsData.length; rr++) {
          while (rowsData[rr].cells.length < maxCols) rowsData[rr].cells.push('');
        }
        var headers = rowsData[0].cells;
        var bodyRows = rowsData.slice(1).map(function (x) { return x.cells; });
        var sampleTbl = headers.join(' ') + ' ' + (bodyRows[0] ? bodyRows[0].join(' ') : '');
        blocks.push({
          type: 'table',
          headers: headers,
          rows: bodyRows,
          dir: detectParagraphDir(sampleTbl, exDir)
        });
        return;
      }

      if (tag === 'p') {
        var pLines = await collectInlineLinesFromContainer(node);
        if (pLines.length) {
          var pSample = pLines.map(function (l) { return l.text; }).join(' ');
          blocks.push({
            type: 'paragraph',
            lines: pLines,
            dir: detectParagraphDir(pSample, exDir),
            align: exAlign
          });
        }
        return;
      }

      // Container tags (div, section, article, main, body, span, etc.): check if pure inline vs mixed block children
      var hasBlockChild = false;
      for (var ch = 0; ch < node.childNodes.length; ch++) {
        var cNode = node.childNodes[ch];
        if (cNode.nodeType === 1) {
          var cTag = cNode.tagName.toLowerCase();
          if (/^(p|div|section|article|header|footer|aside|main|nav|blockquote|pre|ul|ol|table|h[1-6]|hr)$/.test(cTag)) {
            hasBlockChild = true;
            break;
          }
        }
      }

      if (hasBlockChild) {
        for (var ch2 = 0; ch2 < node.childNodes.length; ch2++) {
          await walkBlock(node.childNodes[ch2]);
        }
      } else {
        var divLines = await collectInlineLinesFromContainer(node);
        if (divLines.length) {
          var dSample = divLines.map(function (l) { return l.text; }).join(' ');
          blocks.push({
            type: 'paragraph',
            lines: divLines,
            dir: detectParagraphDir(dSample, exDir),
            align: exAlign
          });
        }
      }
    }

    for (var i = 0; i < root.childNodes.length; i++) {
      await walkBlock(root.childNodes[i]);
    }
    return blocks;
  }

  /* ----- Pure-JS RTF Parser (.rtf -> Structured Blocks) ----- */
  function decodeWindowsSingleByte(byteVal, codePage) {
    if (byteVal < 0x80) return String.fromCharCode(byteVal);
    try {
      var enc = codePage === 1256 ? 'windows-1256' : 'windows-1252';
      return new TextDecoder(enc).decode(new Uint8Array([byteVal]));
    } catch (_e) {
      return String.fromCharCode(byteVal);
    }
  }

  function parseRtfToBlocks(uint8) {
    var ascii = '';
    for (var i = 0; i < uint8.length; i++) {
      ascii += String.fromCharCode(uint8[i]);
    }
    if (!/^\s*\{\\rtf/i.test(ascii)) {
      return [];
    }

    var ansicpg = 1252;
    var cpgMatch = ascii.slice(0, 512).match(/\\ansicpg(\d+)/i);
    if (cpgMatch) ansicpg = Number(cpgMatch[1]) || 1252;
    var fontCharsets = new Map();
    var hasArabicCharset = /\\fcharset178\b/i.test(ascii.slice(0, 6000));
    if (ansicpg === 1256) hasArabicCharset = true;

    // Pre-scan fonttbl for fcharset178 (Arabic)
    var ftIdx = ascii.indexOf('{\\fonttbl');
    if (ftIdx !== -1) {
      var depthFt = 0;
      var curFontId = null;
      var chunkFt = '';
      for (var fi = ftIdx; fi < Math.min(ascii.length, ftIdx + 12000); fi++) {
        var chF = ascii.charAt(fi);
        if (chF === '{') depthFt++;
        else if (chF === '}') {
          depthFt--;
          if (depthFt <= 0) {
            chunkFt = ascii.slice(ftIdx, fi + 1);
            break;
          }
        }
      }
      var fRe = /\\f(\d+)[^}]*?\\fcharset(\d+)/g;
      var fm;
      while ((fm = fRe.exec(chunkFt)) !== null) {
        fontCharsets.set(Number(fm[1]), Number(fm[2]));
      }
      curFontId = null;
      void curFontId;
    }

    var SKIP_DEST = {
      fonttbl: true, colortbl: true, stylesheet: true, info: true, pict: true,
      object: true, objdata: true, header: true, footer: true, headerl: true,
      headerr: true, headerf: true, footerl: true, footerr: true, footerf: true,
      fldinst: true, listtable: true, listoverridetable: true, revtbl: true,
      rsidtbl: true, generator: true, xmlnstbl: true, themedata: true,
      colorschememapping: true, latentstyles: true, datastore: true, mmathPr: true
    };

    var stack = [{
      uc: 1,
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      fs: 24, // half-points (12pt)
      fontNum: 0,
      dir: null,
      align: null,
      inTable: false,
      skip: false
    }];

    var blocks = [];
    var curRuns = [];
    var tableRows = [];
    var curRowCells = [];

    function top() {
      return stack[stack.length - 1];
    }

    function pushCurText(str) {
      if (!str || top().skip) return;
      var st = top();
      curRuns.push({
        kind: styleToRunKind(st),
        text: str,
        url: null,
        underline: Boolean(st.underline),
        fs: st.fs
      });
    }

    function flushParagraph(forceTableCell) {
      var cleanedRuns = mergeRunList(curRuns);
      var plain = cleanedRuns.map(function (r) { return r.text; }).join('');
      curRuns = [];

      if (forceTableCell) {
        curRowCells.push(plain.trim());
        return;
      }

      if (tableRows.length > 0) {
        var hdr = tableRows[0];
        var maxCols = hdr.length;
        for (var r = 1; r < tableRows.length; r++) {
          if (tableRows[r].length > maxCols) maxCols = tableRows[r].length;
        }
        if (maxCols > 0) {
          for (var r2 = 0; r2 < tableRows.length; r2++) {
            while (tableRows[r2].length < maxCols) tableRows[r2].push('');
          }
          blocks.push({
            type: 'table',
            headers: tableRows[0],
            rows: tableRows.slice(1),
            dir: detectParagraphDir(tableRows[0].join(' '), top().dir)
          });
        }
        tableRows = [];
      }

      if (!plain.trim()) return;

      var st = top();
      var avgFs = 24;
      for (var k = 0; k < cleanedRuns.length; k++) {
        if (cleanedRuns[k].fs) avgFs = Math.max(avgFs, cleanedRuns[k].fs);
      }
      var allBold = cleanedRuns.length > 0 && cleanedRuns.every(function (r) { return r.kind === 'bold' || r.kind === 'bolditalic' || !r.text.trim(); });
      var dirVal = detectParagraphDir(plain, st.dir);

      if (plain.length <= 120 && (avgFs >= 34 || (avgFs >= 28 && allBold))) {
        blocks.push({
          type: 'heading',
          level: avgFs >= 40 ? 1 : 2,
          lines: [{ text: plain.trim(), runs: cleanedRuns.map(function (r) { return { kind: 'bold', text: r.text, underline: r.underline }; }), dir: dirVal }],
          dir: dirVal,
          align: st.align
        });
      } else {
        blocks.push({
          type: 'paragraph',
          lines: [{ text: plain, runs: cleanedRuns, dir: dirVal }],
          dir: dirVal,
          align: st.align
        });
      }
    }

    var n = ascii.length;
    var p = 0;
    while (p < n) {
      var ch = ascii.charAt(p);
      if (ch === '{') {
        stack.push(Object.assign({}, top()));
        p++;
      } else if (ch === '}') {
        if (stack.length > 1) stack.pop();
        p++;
      } else if (ch === '\r' || ch === '\n') {
        p++;
      } else if (ch === '\\') {
        p++;
        if (p >= n) break;
        var esc = ascii.charAt(p);
        if (esc === '\\' || esc === '{' || esc === '}') {
          pushCurText(esc);
          p++;
        } else if (esc === '*') {
          top().skip = true;
          p++;
        } else if (esc === '~') {
          pushCurText('\u00A0');
          p++;
        } else if (esc === '-') {
          p++;
        } else if (esc === '_') {
          pushCurText('-');
          p++;
        } else if (esc === "'") {
          var hex = ascii.slice(p + 1, p + 3);
          if (/^[0-9a-fA-F]{2}$/.test(hex)) {
            var codeByte = parseInt(hex, 16);
            var activeCpg = ansicpg;
            var fCharset = fontCharsets.get(top().fontNum);
            if (fCharset === 178 || hasArabicCharset) activeCpg = 1256;
            pushCurText(decodeWindowsSingleByte(codeByte, activeCpg));
            p += 3;
          } else {
            p++;
          }
        } else if (/[a-zA-Z]/.test(esc)) {
          var wordStart = p;
          while (p < n && /[a-zA-Z]/.test(ascii.charAt(p))) p++;
          var word = ascii.slice(wordStart, p);

          var paramStr = '';
          if (p < n && (ascii.charAt(p) === '-' || /[0-9]/.test(ascii.charAt(p)))) {
            var paramStart = p;
            if (ascii.charAt(p) === '-') p++;
            while (p < n && /[0-9]/.test(ascii.charAt(p))) p++;
            paramStr = ascii.slice(paramStart, p);
          }
          if (p < n && ascii.charAt(p) === ' ') p++;
          var paramNum = paramStr !== '' ? Number(paramStr) : null;

          if (Object.prototype.hasOwnProperty.call(SKIP_DEST, word)) {
            top().skip = true;
            continue;
          }
          if (top().skip) continue;

          if (word === 'uc' && paramNum !== null) top().uc = Math.max(0, paramNum);
          else if (word === 'u' && paramNum !== null) {
            var cp = paramNum < 0 ? paramNum + 65536 : paramNum;
            pushCurText(String.fromCharCode(cp));
            // Skip uc replacement characters
            var toSkip = top().uc;
            while (toSkip > 0 && p < n) {
              if (ascii.charAt(p) === '\\' && ascii.charAt(p + 1) === "'") {
                p += 4;
                toSkip--;
              } else if (ascii.charAt(p) !== '{' && ascii.charAt(p) !== '}' && ascii.charAt(p) !== '\\') {
                p++;
                toSkip--;
              } else {
                break;
              }
            }
          } else if (word === 'par' || word === 'line') {
            if (top().inTable) {
              pushCurText(' ');
            } else {
              flushParagraph(false);
            }
          } else if (word === 'page') {
            flushParagraph(false);
            blocks.push({ type: 'pagebreak' });
          } else if (word === 'tab') {
            pushCurText('  ');
          } else if (word === 'emdash') {
            pushCurText('—');
          } else if (word === 'endash') {
            pushCurText('–');
          } else if (word === 'bullet') {
            pushCurText('• ');
          } else if (word === 'lquote') {
            pushCurText('‘');
          } else if (word === 'rquote') {
            pushCurText('’');
          } else if (word === 'ldblquote') {
            pushCurText('“');
          } else if (word === 'rdblquote') {
            pushCurText('”');
          } else if (word === 'b') {
            top().bold = paramNum !== 0;
          } else if (word === 'i') {
            top().italic = paramNum !== 0;
          } else if (word === 'ul') {
            top().underline = paramNum !== 0;
          } else if (word === 'ulnone') {
            top().underline = false;
          } else if (word === 'strike') {
            top().strike = paramNum !== 0;
          } else if (word === 'fs' && paramNum !== null) {
            top().fs = paramNum;
          } else if (word === 'f' && paramNum !== null) {
            top().fontNum = paramNum;
          } else if (word === 'plain') {
            top().bold = false;
            top().italic = false;
            top().underline = false;
            top().strike = false;
            top().fs = 24;
          } else if (word === 'pard') {
            top().dir = null;
            top().align = null;
            top().inTable = false;
          } else if (word === 'rtlpar' || word === 'rtlch') {
            top().dir = 'rtl';
          } else if (word === 'ltrpar' || word === 'ltrch') {
            top().dir = 'ltr';
          } else if (word === 'qc') {
            top().align = 'center';
          } else if (word === 'qr') {
            top().align = 'right';
          } else if (word === 'ql') {
            top().align = 'left';
          } else if (word === 'intbl') {
            top().inTable = true;
          } else if (word === 'trowd') {
            curRowCells = [];
          } else if (word === 'cell') {
            flushParagraph(true);
          } else if (word === 'row') {
            if (curRuns.length) flushParagraph(true);
            if (curRowCells.length) {
              tableRows.push(curRowCells.slice());
              curRowCells = [];
            }
          }
        } else {
          p++;
        }
      } else {
        pushCurText(ch);
        p++;
      }
    }

    flushParagraph(false);
    return blocks;
  }

  /* ----- Plain Text Parser (.txt -> Structured Blocks) ----- */
  function parsePlainTextToBlocks(rawText) {
    var normalized = String(rawText || '').replace(/\r\n?/g, '\n');
    var lines = normalized.split('\n');
    var blocks = [];
    var buf = [];

    function flushPara() {
      if (!buf.length) return;
      var lineObjs = buf.map(function (ln) {
        return {
          text: ln,
          runs: [{ kind: 'text', text: ln }],
          dir: detectParagraphDir(ln)
        };
      });
      var sample = buf.join(' ');
      blocks.push({
        type: 'paragraph',
        lines: lineObjs,
        dir: detectParagraphDir(sample)
      });
      buf = [];
    }

    var i = 0;
    while (i < lines.length) {
      var line = lines[i].replace(/\t/g, '  ').replace(/\s+$/, '');
      if (!line.trim()) {
        flushPara();
        i++;
        continue;
      }

      if (line.indexOf('\f') !== -1) {
        flushPara();
        blocks.push({ type: 'pagebreak' });
        var cleaned = line.replace(/\f/g, '').trim();
        if (cleaned) buf.push(cleaned);
        i++;
        continue;
      }

      if (/^[-*•]\s+/.test(line.trim())) {
        flushPara();
        var ulItems = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          var txtU = lines[i].trim().replace(/^[-*•]\s+/, '');
          ulItems.push({ text: txtU, runs: [{ kind: 'text', text: txtU }], dir: detectParagraphDir(txtU) });
          i++;
        }
        blocks.push({ type: 'ul', items: ulItems });
        continue;
      }

      if (/^\d+[.)]\s+/.test(line.trim())) {
        flushPara();
        var olItems = [];
        while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
          var txtO = lines[i].trim().replace(/^\d+[.)]\s+/, '');
          olItems.push({ text: txtO, runs: [{ kind: 'text', text: txtO }], dir: detectParagraphDir(txtO) });
          i++;
        }
        blocks.push({ type: 'ol', items: olItems });
        continue;
      }

      buf.push(line);
      i++;
    }
    flushPara();
    return blocks;
  }

  /* ----- Application State & DOM Refs ----- */
  var state = {
    files: [], // { id, name, ext, byteLength, blocks, images, defaultDir, palette }
    pages: [], // flattened preview & export pages across active or all docs
    docPagesMap: new Map(), // fileId -> array of pages
    activeFilterId: 'all',
    paper: 'a4',
    customW: 210,
    customH: 297,
    customUnit: 'mm',
    orient: 'portrait',
    margin: 'medium',
    dir: 'auto',
    fontId: 'default',
    fontSize: 15,
    headerText: '',
    pageNums: true,
    exportMode: 'vector', // 'vector' | 'visual'
    batchMode: 'merge',   // 'merge' | 'zip'
    thumbZoom: 'md',
    viewMode: 'grid', // 'grid' | 'breaks'
    outName: 'converted-document',
    isBusy: false,
    cancelFlag: false,
    modalOpen: false,
    modalPageIdx: 0,
    modalScale: 1,
    history: [],
    historyIdx: -1,
    selectedUids: new Set()
  };

  var fileArchive = new Map(); // fileId -> rec (retained until Clear All for instant Undo of file removal)
  var dom = {};
  var nextFileUid = 1;
  var nextLoadSeq = 1;
  var measureCanvas = null;
  var measureCtx = null;

  function cacheDom() {
    dom.fileInput = document.getElementById('pwtFileInput');
    dom.btnAddFiles = document.getElementById('btnPwtAddFiles');
    dom.btnInlineAdd = document.getElementById('btnPwtInlineAdd');
    dom.btnSampleTop = document.getElementById('btnPwtSampleTop');
    dom.btnSampleDrop = document.getElementById('btnPwtSampleDrop');
    dom.btnUndo = document.getElementById('btnPwtUndo');
    dom.btnRedo = document.getElementById('btnPwtRedo');
    dom.btnRestore = document.getElementById('btnPwtRestore');
    dom.btnMobAdd = document.getElementById('btnPwtMobAdd');
    dom.btnMobUndo = document.getElementById('btnPwtMobUndo');
    dom.btnClearAll = document.getElementById('btnPwtClearAll');

    dom.stageDrop = document.getElementById('pwtStageDrop');
    dom.dropzone = document.getElementById('pwtDropzone');
    dom.dropCard = document.getElementById('pwtDropCard');
    dom.docNotice = document.getElementById('pwtDocNotice');
    dom.docNoticeText = document.getElementById('pwtDocNoticeText');
    dom.btnCloseNotice = document.getElementById('btnPwtCloseNotice');
    dom.docStrip = document.getElementById('pwtDocStrip');
    dom.metaStats = document.getElementById('pwtMetaStats');
    dom.viewSwitch = document.getElementById('pwtViewSwitch');
    dom.zoomSwitch = document.getElementById('pwtZoomSwitch');

    dom.stageProgress = document.getElementById('pwtStageProgress');
    dom.stageProgFile = document.getElementById('pwtStageProgFile');
    dom.stageProgFill = document.getElementById('pwtStageProgFill');
    dom.stageProgSub = document.getElementById('pwtStageProgSub');
    dom.btnStageCancel = document.getElementById('btnPwtStageCancel');

    dom.previewScroll = document.getElementById('pwtPreviewScroll');
    dom.sheetsWrap = document.getElementById('pwtSheetsWrap');
    dom.breakScroll = document.getElementById('pwtBreakScroll');

    dom.dock = document.getElementById('pwtDock');
    dom.btnDockToggle = document.getElementById('btnPwtDockToggle');
    dom.btnSheetClose = document.getElementById('btnPwtSheetClose');
    dom.btnTopMobExport = document.getElementById('btnPwtTopMobExport');

    dom.fileList = document.getElementById('pwtFileList');
    dom.fileCountMeta = document.getElementById('pwtFileCountMeta');
    dom.btnSelAll = document.getElementById('btnPwtSelAll');
    dom.btnSelOdd = document.getElementById('btnPwtSelOdd');
    dom.btnSelEven = document.getElementById('btnPwtSelEven');
    dom.btnDeselAll = document.getElementById('btnPwtDeselAll');
    dom.btnDelSel = document.getElementById('btnPwtDelSel');
    dom.btnDelOdd = document.getElementById('btnPwtDelOdd');
    dom.btnDelEven = document.getElementById('btnPwtDelEven');
    dom.btnReverseOrder = document.getElementById('btnPwtReverseOrder');
    dom.btnRestoreOrder = document.getElementById('btnPwtRestoreOrder');

    dom.paperSwitch = document.getElementById('pwtPaperSizeSwitch');
    dom.customSizeBox = document.getElementById('pwtCustomSizeBox');
    dom.inpCustomW = document.getElementById('inpPwtCustomW');
    dom.inpCustomH = document.getElementById('inpPwtCustomH');
    dom.selCustomUnit = document.getElementById('selPwtCustomUnit');
    dom.orientSwitch = document.getElementById('pwtOrientSwitch');
    dom.marginSwitch = document.getElementById('pwtMarginSwitch');
    dom.dirSwitch = document.getElementById('pwtDirSwitch');

    dom.fontWrap = document.getElementById('pwtFontWrap');
    dom.btnFontTrigger = document.getElementById('btnPwtFontTrigger');
    dom.fontLabel = document.getElementById('pwtFontLabel');
    dom.fontDropdown = document.getElementById('pwtFontDropdown');
    dom.rngFontSize = document.getElementById('rngPwtFontSize');
    dom.fontSizeVal = document.getElementById('pwtFontSizeVal');

    dom.inpHeader = document.getElementById('inpPwtHeader');
    dom.btnClearHeader = document.getElementById('btnPwtClearHeader');
    dom.chkPageNumbers = document.getElementById('chkPwtPageNumbers');

    dom.modeSwitch = document.getElementById('pwtModeSwitch');
    dom.batchModeBox = document.getElementById('pwtBatchModeBox');
    dom.batchSwitch = document.getElementById('pwtBatchSwitch');

    dom.inpOutName = document.getElementById('inpPwtOutName');
    dom.outSuffix = document.getElementById('pwtOutSuffix');
    dom.progressBox = document.getElementById('pwtProgressBox');
    dom.progressText = document.getElementById('pwtProgressText');
    dom.progressFill = document.getElementById('pwtProgressFill');
    dom.btnCancel = document.getElementById('btnPwtCancel');
    dom.btnExport = document.getElementById('btnPwtExport');
    dom.ctaLabel = document.getElementById('pwtCtaLabel');
    dom.btnMobExport = document.getElementById('btnPwtMobExport');

    dom.previewModal = document.getElementById('pwtPreviewModal');
    dom.modalTitle = document.getElementById('pwtModalTitle');
    dom.btnModalZoomOut = document.getElementById('btnPwtModalZoomOut');
    dom.btnModalZoomFit = document.getElementById('btnPwtModalZoomFit');
    dom.btnModalZoomIn = document.getElementById('btnPwtModalZoomIn');
    dom.btnModalClose = document.getElementById('btnPwtModalClose');
    dom.modalBody = document.getElementById('pwtModalBody');
    dom.modalStage = document.getElementById('pwtModalStage');
    dom.modalCanvas = document.getElementById('pwtModalCanvas');
    dom.btnModalPrev = document.getElementById('btnPwtModalPrev');
    dom.modalCounter = document.getElementById('pwtModalCounter');
    dom.btnModalNext = document.getElementById('btnPwtModalNext');
  }

  function getMeasureCtx() {
    if (!measureCanvas) {
      measureCanvas = document.createElement('canvas');
      measureCanvas.width = 4;
      measureCanvas.height = 4;
      measureCtx = measureCanvas.getContext('2d');
    }
    return measureCtx;
  }

  function getFontObj(fontId) {
    if (!fontId || fontId === 'default') return DEFAULT_FONT;
    for (var i = 0; i < FONT_LIBRARY.length; i++) {
      if (FONT_LIBRARY[i].id === fontId) return FONT_LIBRARY[i];
    }
    return DEFAULT_FONT;
  }

  var CUSTOM_UNIT_MM = {
    mm: 1,
    cm: 10,
    in: 25.4
  };

  function clampCustomMm(valMm) {
    var n = Number(valMm);
    if (!Number.isFinite(n)) return 210;
    return Math.max(20, Math.min(2000, n));
  }

  function unitBounds(unit) {
    if (unit === 'cm') return { min: 2, max: 200, step: 0.1, dec: 1 };
    if (unit === 'in') return { min: 0.8, max: 78.7, step: 0.1, dec: 2 };
    return { min: 20, max: 2000, step: 1, dec: 0 };
  }

  function clampUnitValue(val, unit) {
    var b = unitBounds(unit);
    var n = Number(val);
    if (!Number.isFinite(n)) n = unit === 'in' ? 8.27 : (unit === 'cm' ? 21 : 210);
    var clamped = Math.max(b.min, Math.min(b.max, n));
    return b.dec === 0 ? Math.round(clamped) : Number(clamped.toFixed(b.dec));
  }

  function syncCustomSizeInputs() {
    var b = unitBounds(state.customUnit);
    if (dom.customSizeBox) {
      dom.customSizeBox.classList.toggle('hide', state.paper !== 'custom');
    }
    if (dom.inpCustomW) {
      dom.inpCustomW.min = String(b.min);
      dom.inpCustomW.max = String(b.max);
      dom.inpCustomW.step = String(b.step);
      dom.inpCustomW.value = String(state.customW);
    }
    if (dom.inpCustomH) {
      dom.inpCustomH.min = String(b.min);
      dom.inpCustomH.max = String(b.max);
      dom.inpCustomH.step = String(b.step);
      dom.inpCustomH.value = String(state.customH);
    }
    if (dom.selCustomUnit) {
      dom.selCustomUnit.value = state.customUnit;
    }
  }

  function getBasePaperMetrics() {
    if (state.paper === 'custom') {
      var factor = CUSTOM_UNIT_MM[state.customUnit] || 1;
      var mmW = clampCustomMm((Number(state.customW) || 210) * factor);
      var mmH = clampCustomMm((Number(state.customH) || 297) * factor);
      return {
        pxW: Math.max(76, Math.round(mmW * (96 / 25.4))),
        pxH: Math.max(76, Math.round(mmH * (96 / 25.4))),
        ptW: mmW * (72 / 25.4),
        ptH: mmH * (72 / 25.4)
      };
    }
    return PAPER_SIZES[state.paper] || PAPER_SIZES.a4;
  }

  function getPageMetrics() {
    var base = getBasePaperMetrics();
    var isLand = state.orient === 'landscape';
    var pxW = isLand ? base.pxH : base.pxW;
    var pxH = isLand ? base.pxW : base.pxH;
    var ptW = isLand ? base.ptH : base.ptW;
    var ptH = isLand ? base.ptW : base.ptH;
    var rawMargin = MARGINS_PX[state.margin] || MARGINS_PX.medium;
    var headerH = state.headerText.trim() ? 36 : 0;
    var footerH = state.pageNums ? 40 : 0;
    var maxSafeMarginW = Math.max(6, Math.floor((pxW - 48) / 2));
    var maxSafeMarginH = Math.max(6, Math.floor((pxH - headerH - footerH - 48) / 2));
    var margin = Math.min(rawMargin, maxSafeMarginW, maxSafeMarginH);
    var rawContentH = Math.max(48, pxH - margin * 2 - headerH - footerH);
    return {
      pxW: pxW,
      pxH: pxH,
      ptW: ptW,
      ptH: ptH,
      margin: margin,
      headerH: headerH,
      footerH: footerH,
      contentW: Math.max(48, pxW - margin * 2),
      contentH: rawContentH,
      safeContentH: Math.max(48, rawContentH - 8)
    };
  }

  /* ----- Wrapping & Deterministic Pagination Engine ----- */
  function buildFontStr(fontObj, px, isBold, isItalic, isCode) {
    if (isCode) return '500 ' + (px * 0.88).toFixed(2) + 'px ' + CODE_FONT_FAMILY;
    return (isItalic ? 'italic ' : '') + (isBold ? '700 ' : '400 ') + px.toFixed(2) + 'px ' + fontObj.css;
  }

  function wrapPlainPreserveSpaces(ctx, text, maxW, fontStr) {
    var src = String(text !== undefined && text !== null ? text : '');
    if (!src) return [''];
    ctx.font = fontStr;
    if (ctx.measureText(src).width <= maxW) return [src];

    var tokens = src.split(/(\s+)/);
    var out = [];
    var current = '';
    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (!tok) continue;
      var cand = current + tok;
      if (current && ctx.measureText(cand).width > maxW) {
        out.push(current);
        current = /^\s+$/.test(tok) && out.length > 0 ? '' : tok;
        while (current && ctx.measureText(current).width > maxW && current.length > 1) {
          var cut = Math.max(1, Math.floor((maxW / ctx.measureText(current).width) * current.length));
          out.push(current.slice(0, cut));
          current = current.slice(cut);
        }
      } else {
        current = cand;
      }
    }
    if (current || !out.length) out.push(current);
    return out;
  }

  function wrapRunsLine(ctx, runs, dir, maxW, fontObj, basePx, isBoldBlock, isItalicBlock) {
    if (!runs || !runs.length || (runs.length === 1 && runs[0].kind === 'text' && !runs[0].underline && runs[0].text === '')) {
      return [{ dir: dir, isEmpty: true, segments: [{ kind: 'text', text: '', underline: false }] }];
    }

    if (runs.length === 1 && runs[0].kind === 'text' && !runs[0].underline) {
      var fontStr = buildFontStr(fontObj, basePx, isBoldBlock, isItalicBlock, false);
      var wrapped = wrapPlainPreserveSpaces(ctx, runs[0].text, maxW, fontStr);
      return wrapped.map(function (ln) {
        return {
          dir: dir,
          isEmpty: ln === '',
          segments: [{ kind: 'text', text: ln, underline: false }]
        };
      });
    }

    var flatParts = [];
    for (var r = 0; r < runs.length; r++) {
      var run = runs[r];
      var pieces = String(run.text || '').split(/(\s+)/);
      for (var p = 0; p < pieces.length; p++) {
        if (!pieces[p]) continue;
        flatParts.push({
          kind: run.kind,
          url: run.url || null,
          underline: Boolean(run.underline),
          text: pieces[p]
        });
      }
    }

    var visualLines = [];
    var curSegs = [];
    var curW = 0;

    function segFontAndWidth(seg) {
      var isCode = seg.kind === 'code';
      var isB = isBoldBlock || seg.kind === 'bold' || seg.kind === 'bolditalic';
      var isI = isItalicBlock || seg.kind === 'italic' || seg.kind === 'bolditalic';
      ctx.font = buildFontStr(fontObj, basePx, isB, isI, isCode);
      return ctx.measureText(seg.text).width + (isCode ? 8 : 0);
    }

    for (var idx = 0; idx < flatParts.length; idx++) {
      var part = flatParts[idx];
      var pw = segFontAndWidth(part);

      if (curSegs.length && curW + pw > maxW) {
        visualLines.push({ dir: dir, isEmpty: false, segments: curSegs });
        curSegs = [];
        curW = 0;
        if (/^\s+$/.test(part.text)) continue;
      }

      if (!curSegs.length && pw > maxW && part.text.length > 1) {
        var rem = part.text;
        while (rem.length > 1 && segFontAndWidth({ kind: part.kind, text: rem }) > maxW) {
          var fullW = segFontAndWidth({ kind: part.kind, text: rem });
          var take = Math.max(1, Math.floor((maxW / fullW) * rem.length));
          visualLines.push({
            dir: dir,
            isEmpty: false,
            segments: [{ kind: part.kind, url: part.url, underline: part.underline, text: rem.slice(0, take) }]
          });
          rem = rem.slice(take);
        }
        if (rem) {
          var tailSeg = { kind: part.kind, url: part.url, underline: part.underline, text: rem };
          curSegs.push(tailSeg);
          curW = segFontAndWidth(tailSeg);
        }
      } else {
        curSegs.push(part);
        curW += pw;
      }
    }

    if (curSegs.length || !visualLines.length) {
      visualLines.push({
        dir: dir,
        isEmpty: !curSegs.length,
        segments: curSegs.length ? curSegs : [{ kind: 'text', text: '', underline: false }]
      });
    }
    return visualLines;
  }

  function wrapLogicalLines(ctx, lineObjs, maxW, fontObj, basePx, isBoldBlock, isItalicBlock) {
    var visual = [];
    for (var i = 0; i < lineObjs.length; i++) {
      var lo = lineObjs[i];
      var lineDir = detectParagraphDir(lo.text, lo.dir);
      var sub = wrapRunsLine(ctx, lo.runs, lineDir, maxW, fontObj, basePx, isBoldBlock, isItalicBlock);
      for (var s = 0; s < sub.length; s++) visual.push(sub[s]);
    }
    return visual;
  }

  function wrapCodeLines(ctx, codeLines, maxW, codePx) {
    var codeFont = '400 ' + codePx.toFixed(2) + 'px ' + CODE_FONT_FAMILY;
    ctx.font = codeFont;
    var out = [];
    for (var i = 0; i < codeLines.length; i++) {
      var entry = codeLines[i];
      var src = entry.text || '';
      if (!src) {
        out.push({ text: '', tokens: [] });
        continue;
      }
      if (ctx.measureText(src).width <= maxW) {
        out.push({ text: src, tokens: [{ type: 'plain', text: src }] });
        continue;
      }
      var pos = 0;
      while (pos < src.length) {
        var remaining = src.slice(pos);
        if (ctx.measureText(remaining).width <= maxW) {
          out.push({ text: remaining, tokens: [{ type: 'plain', text: remaining }] });
          break;
        }
        var est = Math.max(1, Math.min(remaining.length, Math.floor((maxW / ctx.measureText(remaining).width) * remaining.length)));
        while (est < remaining.length && ctx.measureText(remaining.slice(0, est + 1)).width <= maxW) est++;
        while (est > 1 && ctx.measureText(remaining.slice(0, est)).width > maxW) est--;
        var sub = remaining.slice(0, est);
        out.push({ text: sub, tokens: [{ type: 'plain', text: sub }] });
        pos += est;
      }
    }
    return out;
  }

  function paginateDocumentBlocks(blocks, metrics, docRec) {
    var ctx = getMeasureCtx();
    var fontObj = getFontObj(state.fontId);
    var basePx = state.fontSize;
    var lhRatio = 1.62;
    var linePx = basePx * lhRatio;
    var safeH = metrics.safeContentH;
    var contentW = metrics.contentW;

    var rawPages = [[]];
    var curY = 0;

    function startNewPage() {
      rawPages.push([]);
      curY = 0;
    }

    function pushSlice(slice, h) {
      rawPages[rawPages.length - 1].push(slice);
      curY += h;
    }

    for (var i = 0; i < blocks.length; i++) {
      var blk = blocks[i];

      if (blk.type === 'pagebreak') {
        if (rawPages[rawPages.length - 1].length > 0 || i < blocks.length - 1) startNewPage();
        continue;
      }

      if (blk.manualBreakBefore && rawPages[rawPages.length - 1].length > 0) {
        startNewPage();
      }

      if (blk.type === 'hr') {
        var hrH = basePx * 1.15;
        if (curY > 0 && curY + hrH > safeH) startNewPage();
        pushSlice({ type: 'hr' }, hrH);
        continue;
      }

      if (blk.type === 'image' && blk.image) {
        var im = blk.image;
        var drawW = Math.min(contentW, im.width);
        var drawH = drawW * (im.height / im.width);
        var maxImgPageH = safeH - basePx * 0.8;
        if (drawH > maxImgPageH) {
          var scaleCap = maxImgPageH / drawH;
          drawH *= scaleCap;
          drawW *= scaleCap;
        }
        var gapAfter = basePx * 0.65;
        if (curY > 0 && curY + drawH + gapAfter > safeH) startNewPage();
        pushSlice({
          type: 'image',
          image: im,
          drawW: drawW,
          drawH: drawH,
          align: blk.align || 'center'
        }, drawH + gapAfter);
        continue;
      }

      if (blk.type === 'heading') {
        var hScale = blk.level === 1 ? 1.72 : (blk.level === 2 ? 1.34 : 1.12);
        var hPx = basePx * hScale;
        var hLine = hPx * 1.26;
        var hVisual = wrapLogicalLines(ctx, blk.lines, contentW, fontObj, hPx, true, false);
        var topGap = blk.level > 1 ? basePx * 0.28 : 0;
        var botGap = blk.level === 1 ? basePx * 0.55 : basePx * 0.35;
        var hTotal = topGap + hVisual.length * hLine + botGap;
        if (curY > 0 && curY + hTotal > safeH) startNewPage();
        var hDir = detectParagraphDir(blk.lines.map(function (l) { return l.text; }).join(' '), blk.dir);
        pushSlice({
          type: 'heading',
          level: blk.level,
          dir: hDir,
          align: blk.align || null,
          visualLines: hVisual
        }, hTotal);
        continue;
      }

      if (blk.type === 'paragraph') {
        var pVisual = wrapLogicalLines(ctx, blk.lines, contentW, fontObj, basePx, false, false);
        var pPos = 0;
        var pBottomGap = basePx * 0.55;
        var pDir = detectParagraphDir(blk.lines.map(function (l) { return l.text; }).join(' '), blk.dir);

        while (pPos < pVisual.length) {
          var availP = safeH - curY;
          if (availP < linePx && curY > 0) {
            startNewPage();
            availP = safeH;
          }
          var maxPLines = Math.max(1, Math.floor((availP - pBottomGap) / linePx));
          if (pPos + maxPLines >= pVisual.length) {
            maxPLines = pVisual.length - pPos;
          } else {
            maxPLines = Math.max(1, Math.floor(availP / linePx));
          }
          var pSliceLines = pVisual.slice(pPos, pPos + maxPLines);
          var isPLast = (pPos + maxPLines) >= pVisual.length;
          var pH = pSliceLines.length * linePx + (isPLast ? pBottomGap : 0);

          pushSlice({
            type: 'paragraph',
            dir: pDir,
            align: blk.align || null,
            visualLines: pSliceLines,
            isLastSlice: isPLast
          }, pH);

          pPos += maxPLines;
          if (pPos < pVisual.length) startNewPage();
        }
        continue;
      }

      if (blk.type === 'quote') {
        var qPadX = basePx * 0.85;
        var qPadY = basePx * 0.58;
        var qVisual = wrapLogicalLines(ctx, blk.lines, contentW - qPadX * 2 - 4, fontObj, basePx, false, false);
        var qPos = 0;
        var qBoxOverhead = qPadY * 2;
        var qGapAfter = basePx * 0.6;
        var qDir = detectParagraphDir(blk.lines.map(function (l) { return l.text; }).join(' '), blk.dir);

        while (qPos < qVisual.length) {
          var availQ = safeH - curY;
          if (curY > 0 && availQ < qBoxOverhead + linePx) {
            startNewPage();
            availQ = safeH;
          }
          var usableQ = Math.max(linePx, availQ - qBoxOverhead - qGapAfter);
          var maxQLines = Math.max(1, Math.floor(usableQ / linePx));
          var qSliceLines = qVisual.slice(qPos, qPos + maxQLines);
          var isQLast = (qPos + maxQLines) >= qVisual.length;
          var qH = qSliceLines.length * linePx + qBoxOverhead + (isQLast ? qGapAfter : 4);

          pushSlice({
            type: 'quote',
            dir: qDir,
            visualLines: qSliceLines,
            isLastSlice: isQLast
          }, qH);

          qPos += maxQLines;
          if (qPos < qVisual.length) startNewPage();
        }
        continue;
      }

      if (blk.type === 'code') {
        var codePx = basePx * 0.84;
        var codeLinePx = codePx * 1.52;
        var codePad = 10;
        var wrappedCode = wrapCodeLines(ctx, blk.lines, contentW - 22, codePx);
        var cPos = 0;
        var cGapAfter = basePx * 0.65;

        while (cPos < wrappedCode.length) {
          var boxOverhead = codePad * 1.8;
          var availC = safeH - curY;
          if (curY > 0 && availC < boxOverhead + codeLinePx) {
            startNewPage();
            availC = safeH;
          }
          var usableCodeH = Math.max(codeLinePx, availC - boxOverhead - 4);
          var maxCodeLines = Math.max(1, Math.floor(usableCodeH / codeLinePx));
          var cSlice = wrappedCode.slice(cPos, cPos + maxCodeLines);
          var isLastCode = (cPos + maxCodeLines) >= wrappedCode.length;
          var sliceH = boxOverhead + cSlice.length * codeLinePx + (isLastCode ? cGapAfter : 6);

          pushSlice({
            type: 'code',
            lines: cSlice,
            showHead: false,
            isLastSlice: isLastCode
          }, sliceH);

          cPos += cSlice.length;
          if (cPos < wrappedCode.length) startNewPage();
        }
        continue;
      }

      if (blk.type === 'ul' || blk.type === 'ol') {
        var indent = basePx * 1.45;
        var itemGap = basePx * 0.25;
        var listGapAfter = basePx * 0.45;
        var preppedItems = [];

        for (var li = 0; li < blk.items.length; li++) {
          var itm = blk.items[li];
          var itmDir = detectParagraphDir(itm.text, itm.dir);
          var itmVisual = wrapRunsLine(ctx, itm.runs, itmDir, contentW - indent, fontObj, basePx, false, false);
          preppedItems.push({
            dir: itmDir,
            visualLines: itmVisual,
            h: itmVisual.length * linePx + itemGap
          });
        }

        var lPos = 0;
        while (lPos < preppedItems.length) {
          var availL = safeH - curY;
          if (curY > 0 && availL < preppedItems[lPos].h) {
            startNewPage();
            availL = safeH;
          }
          var chunkItems = [];
          var chunkH = 0;
          var startIdx = lPos + 1;
          while (lPos < preppedItems.length) {
            var nextItm = preppedItems[lPos];
            if (chunkItems.length > 0 && chunkH + nextItm.h > availL) break;
            chunkItems.push(nextItm);
            chunkH += nextItm.h;
            lPos++;
          }
          var isLastList = lPos >= preppedItems.length;
          pushSlice({
            type: blk.type,
            startIndex: startIdx,
            items: chunkItems,
            isLastSlice: isLastList
          }, chunkH + (isLastList ? listGapAfter : 4));

          if (lPos < preppedItems.length) startNewPage();
        }
        continue;
      }

      if (blk.type === 'table') {
        var cols = Math.max(1, blk.headers.length);
        var colW = contentW / cols;
        var tblPx = basePx * 0.9;
        var cellPadX = 8;
        var cellPadY = 6;
        var tblLinePx = tblPx * 1.4;
        var hdrFont = buildFontStr(fontObj, tblPx, true, false, false);
        var bodyFont = buildFontStr(fontObj, tblPx, false, false, false);

        function prepTableRow(rowCells, fontStr) {
          var maxL = 1;
          var cells = [];
          for (var c = 0; c < cols; c++) {
            var wLines = wrapPlainPreserveSpaces(ctx, rowCells[c] || '', Math.max(20, colW - cellPadX * 2), fontStr);
            cells.push(wLines);
            if (wLines.length > maxL) maxL = wLines.length;
          }
          return {
            raw: rowCells,
            wrappedCells: cells,
            h: maxL * tblLinePx + cellPadY * 2
          };
        }

        var hdrRowObj = prepTableRow(blk.headers, hdrFont);
        var bodyRowObjs = blk.rows.map(function (r) { return prepTableRow(r, bodyFont); });
        var rPos = 0;
        var tblGapAfter = basePx * 0.65;
        var tblDir = detectParagraphDir(blk.headers.join(' '), blk.dir);

        if (!bodyRowObjs.length) {
          if (curY > 0 && curY + hdrRowObj.h + tblGapAfter > safeH) startNewPage();
          pushSlice({
            type: 'table',
            dir: tblDir,
            headerObj: hdrRowObj,
            rowObjs: [],
            isLastSlice: true
          }, hdrRowObj.h + tblGapAfter);
          continue;
        }

        while (rPos < bodyRowObjs.length) {
          var availT = safeH - curY;
          if (curY > 0 && availT < hdrRowObj.h + bodyRowObjs[rPos].h) {
            startNewPage();
            availT = safeH;
          }
          var sliceRows = [];
          var sliceTblH = hdrRowObj.h;
          while (rPos < bodyRowObjs.length) {
            var nextRow = bodyRowObjs[rPos];
            if (sliceRows.length > 0 && sliceTblH + nextRow.h > availT) break;
            sliceRows.push(nextRow);
            sliceTblH += nextRow.h;
            rPos++;
          }
          var isLastTbl = rPos >= bodyRowObjs.length;
          pushSlice({
            type: 'table',
            dir: tblDir,
            headerObj: hdrRowObj,
            rowObjs: sliceRows,
            isLastSlice: isLastTbl
          }, sliceTblH + (isLastTbl ? tblGapAfter : 6));

          if (rPos < bodyRowObjs.length) startNewPage();
        }
      }
    }

    var total = rawPages.length || 1;
    var pages = [];
    for (var p = 0; p < total; p++) {
      pages.push({
        fileId: docRec.id,
        fileName: docRec.name,
        palette: docRec.palette,
        defaultRtl: docRec.defaultDir === 'rtl',
        pageNum: p + 1,
        totalPages: total,
        blocks: rawPages[p] || []
      });
    }
    return pages;
  }

  /* ----- Canvas Sheet Renderer (Used for Thumbnail Gallery, 500% Modal & 300 DPI Visual PDF) ----- */
  function formatFooterNumber(pageNum, totalPages, docDefaultRtl) {
    var rtl = state.dir === 'rtl' || (state.dir === 'auto' && docDefaultRtl) || isAr();
    if (rtl) {
      return '\u0635\u0641\u062D\u0629 ' + toArabicIndic(pageNum) + ' \u0645\u0646 ' + toArabicIndic(totalPages);
    }
    return 'Page ' + pageNum + ' of ' + totalPages;
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, rad);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function measureVisualLinePxWidth(ctx, segs, fontObj, fontPx, isBoldBlock, isItalicBlock) {
    var total = 0;
    for (var i = 0; i < segs.length; i++) {
      var sg = segs[i];
      var isCode = sg.kind === 'code';
      var isB = isBoldBlock || sg.kind === 'bold' || sg.kind === 'bolditalic';
      var isI = isItalicBlock || sg.kind === 'italic' || sg.kind === 'bolditalic';
      ctx.font = buildFontStr(fontObj, fontPx, isB, isI, isCode);
      total += ctx.measureText(sg.text).width + (isCode ? 8 : 0);
    }
    return total;
  }

  function drawVisualLinesOnCanvas(ctx, visualLines, xLeft, xRight, startY, linePx, fontObj, fontPx, isBoldBlock, isItalicBlock, baseColor, alignOpt) {
    var curY = startY;
    ctx.textBaseline = 'top';
    var boxW = Math.max(10, xRight - xLeft);

    for (var i = 0; i < visualLines.length; i++) {
      var vl = visualLines[i];
      var isRtl = vl.dir === 'rtl';
      var segs = vl.segments || [];

      if (vl.isEmpty || (segs.length === 1 && segs[0].kind === 'text' && segs[0].text === '')) {
        curY += linePx;
        continue;
      }

      if (segs.length === 1 && segs[0].kind === 'text' && !segs[0].underline) {
        ctx.font = buildFontStr(fontObj, fontPx, isBoldBlock, isItalicBlock, false);
        ctx.fillStyle = baseColor || PAPER_THEME.text;
        ctx.direction = isRtl ? 'rtl' : 'ltr';
        if (alignOpt === 'center') {
          ctx.textAlign = 'center';
          ctx.fillText(segs[0].text, xLeft + boxW / 2, curY);
        } else {
          ctx.textAlign = isRtl ? 'right' : 'left';
          ctx.fillText(segs[0].text, isRtl ? xRight : xLeft, curY);
        }
        curY += linePx;
        continue;
      }

      var lineW = alignOpt === 'center'
        ? measureVisualLinePxWidth(ctx, segs, fontObj, fontPx, isBoldBlock, isItalicBlock)
        : 0;

      if (isRtl) {
        var cursorR = alignOpt === 'center' ? (xLeft + (boxW + lineW) / 2) : xRight;
        for (var k = 0; k < segs.length; k++) {
          var sgR = segs[k];
          var isCodeR = sgR.kind === 'code';
          var isBoldR = isBoldBlock || sgR.kind === 'bold' || sgR.kind === 'bolditalic';
          var isItalicR = isItalicBlock || sgR.kind === 'italic' || sgR.kind === 'bolditalic';
          ctx.font = buildFontStr(fontObj, fontPx, isBoldR, isItalicR, isCodeR);
          var wR = ctx.measureText(sgR.text).width;
          if (isCodeR) {
            ctx.fillStyle = PAPER_THEME.inlineCodeBg;
            ctx.fillRect(cursorR - wR - 6, curY, wR + 6, fontPx * 1.24);
            ctx.fillStyle = PAPER_THEME.inlineCodeFg;
            ctx.direction = 'ltr';
            ctx.textAlign = 'right';
            ctx.fillText(sgR.text, cursorR - 3, curY + fontPx * 0.08);
            cursorR -= (wR + 8);
          } else {
            ctx.fillStyle = sgR.kind === 'link' ? PAPER_THEME.accent : (baseColor || PAPER_THEME.text);
            ctx.direction = 'rtl';
            ctx.textAlign = 'right';
            ctx.fillText(sgR.text, cursorR, curY);
            if (sgR.kind === 'strike') {
              ctx.fillRect(cursorR - wR, curY + fontPx * 0.56, wR, Math.max(1, fontPx * 0.08));
            } else if (sgR.kind === 'link' || sgR.underline) {
              ctx.fillRect(cursorR - wR, curY + fontPx * 1.05, wR, Math.max(1, fontPx * 0.07));
            }
            cursorR -= wR;
          }
        }
      } else {
        var cursorL = alignOpt === 'center' ? (xLeft + (boxW - lineW) / 2) : xLeft;
        for (var j = 0; j < segs.length; j++) {
          var sgL = segs[j];
          var isCodeL = sgL.kind === 'code';
          var isBoldL = isBoldBlock || sgL.kind === 'bold' || sgL.kind === 'bolditalic';
          var isItalicL = isItalicBlock || sgL.kind === 'italic' || sgL.kind === 'bolditalic';
          ctx.font = buildFontStr(fontObj, fontPx, isBoldL, isItalicL, isCodeL);
          var wL = ctx.measureText(sgL.text).width;
          if (isCodeL) {
            ctx.fillStyle = PAPER_THEME.inlineCodeBg;
            ctx.fillRect(cursorL, curY, wL + 6, fontPx * 1.24);
            ctx.fillStyle = PAPER_THEME.inlineCodeFg;
            ctx.direction = 'ltr';
            ctx.textAlign = 'left';
            ctx.fillText(sgL.text, cursorL + 3, curY + fontPx * 0.08);
            cursorL += (wL + 8);
          } else {
            ctx.fillStyle = sgL.kind === 'link' ? PAPER_THEME.accent : (baseColor || PAPER_THEME.text);
            ctx.direction = 'ltr';
            ctx.textAlign = 'left';
            ctx.fillText(sgL.text, cursorL, curY);
            if (sgL.kind === 'strike') {
              ctx.fillRect(cursorL, curY + fontPx * 0.56, wL, Math.max(1, fontPx * 0.08));
            } else if (sgL.kind === 'link' || sgL.underline) {
              ctx.fillRect(cursorL, curY + fontPx * 1.05, wL, Math.max(1, fontPx * 0.07));
            }
            cursorL += wL;
          }
        }
      }
      curY += linePx;
    }
    return curY;
  }

  function renderPageToCanvas(pageModel, canvas, scale, totalDocPagesOverride, pageNumOverride) {
    var metrics = getPageMetrics();
    var targetW = Math.round(metrics.pxW * scale);
    var targetH = Math.round(metrics.pxH * scale);
    if (targetW > MAX_CANVAS_DIM || targetH > MAX_CANVAS_DIM || targetW * targetH > MAX_CANVAS_PIXELS) {
      var clamp = Math.min(MAX_CANVAS_DIM / targetW, MAX_CANVAS_DIM / targetH, Math.sqrt(MAX_CANVAS_PIXELS / (targetW * targetH)));
      targetW = Math.max(1, Math.floor(targetW * clamp));
      targetH = Math.max(1, Math.floor(targetH * clamp));
    }

    canvas.width = targetW;
    canvas.height = targetH;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var s = targetW / metrics.pxW;
    var fontObj = getFontObj(state.fontId);
    var basePx = state.fontSize * s;
    var linePx = basePx * 1.62;
    var m = metrics.margin * s;
    var xLeft = m;
    var xRight = targetW - m;
    var contentW = xRight - xLeft;

    ctx.fillStyle = PAPER_THEME.paperBg;
    ctx.fillRect(0, 0, targetW, targetH);

    // 1. Header Safe Zone
    var curY = m;
    if (metrics.headerH > 0) {
      var hdrText = state.headerText.trim();
      var hdrDir = detectParagraphDir(hdrText, pageModel && pageModel.defaultRtl ? 'rtl' : 'ltr');
      ctx.font = '600 ' + (10.5 * s).toFixed(2) + 'px ' + fontObj.css;
      ctx.fillStyle = PAPER_THEME.muted;
      ctx.direction = hdrDir;
      ctx.textAlign = hdrDir === 'rtl' ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(hdrText, hdrDir === 'rtl' ? xRight : xLeft, curY + 2 * s);
      ctx.strokeStyle = PAPER_THEME.border;
      ctx.lineWidth = Math.max(1, s);
      ctx.beginPath();
      ctx.moveTo(xLeft, curY + 24 * s);
      ctx.lineTo(xRight, curY + 24 * s);
      ctx.stroke();
      curY += metrics.headerH * s;
    }

    // 2. Body Safe Region
    var footerZoneTop = targetH - m - metrics.footerH * s;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, curY, targetW, Math.max(10, footerZoneTop - curY));
    ctx.clip();

    var blocks = pageModel ? pageModel.blocks : [];
    for (var i = 0; i < blocks.length; i++) {
      var blk = blocks[i];

      if (blk.type === 'image' && blk.image && blk.image.imgEl) {
        var dW = blk.drawW * s;
        var dH = blk.drawH * s;
        var imgX = xLeft + (contentW - dW) / 2;
        if (blk.align === 'left') imgX = xLeft;
        else if (blk.align === 'right') imgX = xRight - dW;
        ctx.drawImage(blk.image.imgEl, imgX, curY, dW, dH);
        curY += dH + basePx * 0.65;
      } else if (blk.type === 'heading') {
        var hScale = blk.level === 1 ? 1.72 : (blk.level === 2 ? 1.34 : 1.12);
        var hPx = basePx * hScale;
        var hLine = hPx * 1.26;
        if (blk.level > 1) curY += basePx * 0.28;
        curY = drawVisualLinesOnCanvas(
          ctx,
          blk.visualLines,
          xLeft,
          xRight,
          curY,
          hLine,
          fontObj,
          hPx,
          true,
          false,
          blk.level === 1 ? PAPER_THEME.accent : PAPER_THEME.text,
          blk.align
        );
        if (blk.level === 1) {
          ctx.strokeStyle = PAPER_THEME.border;
          ctx.lineWidth = Math.max(1, 1.5 * s);
          ctx.beginPath();
          ctx.moveTo(xLeft, curY + 2 * s);
          ctx.lineTo(xRight, curY + 2 * s);
          ctx.stroke();
          curY += basePx * 0.55;
        } else {
          curY += basePx * 0.35;
        }
      } else if (blk.type === 'paragraph') {
        curY = drawVisualLinesOnCanvas(ctx, blk.visualLines, xLeft, xRight, curY, linePx, fontObj, basePx, false, false, PAPER_THEME.text, blk.align);
        if (blk.isLastSlice !== false) curY += basePx * 0.55;
      } else if (blk.type === 'hr') {
        curY += basePx * 0.45;
        ctx.strokeStyle = PAPER_THEME.border;
        ctx.lineWidth = Math.max(1, 1.5 * s);
        ctx.beginPath();
        ctx.moveTo(xLeft, curY);
        ctx.lineTo(xRight, curY);
        ctx.stroke();
        curY += basePx * 0.7;
      } else if (blk.type === 'quote') {
        var qPadX = basePx * 0.85;
        var qPadY = basePx * 0.58;
        var qH = blk.visualLines.length * linePx + qPadY * 2;
        ctx.fillStyle = PAPER_THEME.quoteBg;
        ctx.strokeStyle = PAPER_THEME.border;
        ctx.lineWidth = Math.max(1, s);
        drawRoundedRectPath(ctx, xLeft, curY, contentW, qH, 6 * s);
        ctx.fill();
        ctx.stroke();

        var barW = Math.max(3, 4 * s);
        ctx.fillStyle = PAPER_THEME.accent;
        ctx.fillRect(blk.dir === 'rtl' ? (xRight - barW) : xLeft, curY, barW, qH);

        drawVisualLinesOnCanvas(
          ctx,
          blk.visualLines,
          xLeft + qPadX + (blk.dir === 'ltr' ? barW : 0),
          xRight - qPadX - (blk.dir === 'rtl' ? barW : 0),
          curY + qPadY,
          linePx,
          fontObj,
          basePx,
          false,
          false,
          PAPER_THEME.text,
          null
        );
        curY += qH + (blk.isLastSlice !== false ? basePx * 0.6 : 4 * s);
      } else if (blk.type === 'ul' || blk.type === 'ol') {
        var indent = basePx * 1.45;
        var itemGap = basePx * 0.25;
        var startNum = blk.startIndex || 1;
        for (var idx = 0; idx < blk.items.length; idx++) {
          var item = blk.items[idx];
          var isItemRtl = item.dir === 'rtl';
          var numVal = startNum + idx;
          var marker = blk.type === 'ol' ? ((isItemRtl ? toArabicIndic(numVal) : String(numVal)) + '.') : '•';
          ctx.font = '700 ' + basePx.toFixed(2) + 'px ' + fontObj.css;
          ctx.fillStyle = PAPER_THEME.accent;
          ctx.direction = item.dir;
          ctx.textAlign = isItemRtl ? 'right' : 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(marker, isItemRtl ? (xRight - 3 * s) : (xLeft + 3 * s), curY);

          curY = drawVisualLinesOnCanvas(
            ctx,
            item.visualLines,
            isItemRtl ? xLeft : xLeft + indent,
            isItemRtl ? xRight - indent : xRight,
            curY,
            linePx,
            fontObj,
            basePx,
            false,
            false,
            PAPER_THEME.text,
            null
          );
          curY += itemGap;
        }
        curY += (blk.isLastSlice !== false ? basePx * 0.45 : 4 * s);
      } else if (blk.type === 'code') {
        var codePx = basePx * 0.84;
        var codeLinePx = codePx * 1.52;
        var codePad = 10 * s;
        var blockH = codePad * 1.8 + blk.lines.length * codeLinePx;
        ctx.fillStyle = PAPER_THEME.codeBg;
        ctx.strokeStyle = PAPER_THEME.codeBorder;
        ctx.lineWidth = Math.max(1, s);
        drawRoundedRectPath(ctx, xLeft, curY, contentW, blockH, 6 * s);
        ctx.fill();
        ctx.stroke();

        var cy = curY + codePad * 0.85;
        ctx.font = '400 ' + codePx.toFixed(2) + 'px ' + CODE_FONT_FAMILY;
        ctx.fillStyle = PAPER_THEME.codeFg;
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        for (var wr = 0; wr < blk.lines.length; wr++) {
          ctx.fillText(blk.lines[wr].text || '', xLeft + codePad, cy);
          cy += codeLinePx;
        }
        curY += blockH + (blk.isLastSlice !== false ? basePx * 0.65 : 6 * s);
      } else if (blk.type === 'table') {
        var cols = Math.max(1, (blk.headerObj.raw || []).length);
        var colW = contentW / cols;
        var tblPx = basePx * 0.9;
        var cellPadX = 8 * s;
        var cellPadY = 6 * s;
        var tblLinePx = tblPx * 1.4;
        var isTblRtl = blk.dir === 'rtl';
        var rowsToDraw = [blk.headerObj].concat(blk.rowObjs);

        for (var rIdx = 0; rIdx < rowsToDraw.length; rIdx++) {
          var rObj = rowsToDraw[rIdx];
          var isHdr = rIdx === 0;
          var rowH = rObj.h * s;
          var cellFont = (isHdr ? '700 ' : '400 ') + tblPx.toFixed(2) + 'px ' + fontObj.css;

          if (isHdr) {
            ctx.fillStyle = PAPER_THEME.thBg;
            ctx.fillRect(xLeft, curY, contentW, rowH);
          }
          ctx.strokeStyle = PAPER_THEME.border;
          ctx.lineWidth = Math.max(1, s);
          ctx.strokeRect(xLeft, curY, contentW, rowH);

          for (var c2 = 0; c2 < cols; c2++) {
            var visualCol = isTblRtl ? (cols - 1 - c2) : c2;
            var cellX = xLeft + visualCol * colW;
            if (visualCol > 0) {
              ctx.beginPath();
              ctx.moveTo(cellX, curY);
              ctx.lineTo(cellX, curY + rowH);
              ctx.stroke();
            }
            var cLinesArr = rObj.wrappedCells[c2] || [''];
            ctx.font = cellFont;
            ctx.fillStyle = PAPER_THEME.text;
            ctx.direction = isTblRtl ? 'rtl' : 'ltr';
            ctx.textAlign = isTblRtl ? 'right' : 'left';
            ctx.textBaseline = 'top';
            for (var lnI = 0; lnI < cLinesArr.length; lnI++) {
              ctx.fillText(
                cLinesArr[lnI],
                isTblRtl ? (cellX + colW - cellPadX) : (cellX + cellPadX),
                curY + cellPadY + lnI * tblLinePx
              );
            }
          }
          curY += rowH;
        }
        curY += (blk.isLastSlice !== false ? basePx * 0.65 : 6 * s);
      }
    }
    ctx.restore();

    // 3. Footer Safe Zone
    if (metrics.footerH > 0 && pageModel) {
      var lineY = footerZoneTop + 8 * s;
      var textY = footerZoneTop + 17 * s;
      ctx.strokeStyle = PAPER_THEME.border;
      ctx.lineWidth = Math.max(0.8, s * 0.85);
      ctx.beginPath();
      ctx.moveTo(xLeft, lineY);
      ctx.lineTo(xRight, lineY);
      ctx.stroke();

      ctx.font = '600 ' + (11 * s).toFixed(2) + 'px ' + fontObj.css;
      ctx.fillStyle = PAPER_THEME.muted;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(
        formatFooterNumber(pageNumOverride || pageModel.pageNum, totalDocPagesOverride || pageModel.totalPages, pageModel.defaultRtl),
        targetW / 2,
        textY
      );
    }
  }

  /* ----- Selectable Vector PDF Exporter (Reuses pdf-text-engine.js Arabic Shaping + Embedded Images) ----- */
  async function exportPagesToVectorPdf(pages, metrics, opts) {
    var safePages = pages && pages.length ? pages : [{ pageNum: 1, totalPages: 1, defaultRtl: false, blocks: [] }];
    var parsedCache = new Map();
    var outPdf = await PDFDocument.create();
    outPdf.registerFontkit(createTtfFontkitAdapter(parsedCache));

    var loaded = await loadLocalPdfFontBytes();
    var parsedRegular = parseTtfFont(loaded.regular);
    var cairoReg = await outPdf.embedFont(loaded.regular, { subset: false });
    var cairoBold = await outPdf.embedFont(loaded.bold, { subset: false });
    var courierReg = await outPdf.embedFont(StandardFonts.Courier);

    var s = metrics.ptW / metrics.pxW; // 0.75
    var basePx = Number(state.fontSize || 15);
    var linePx = basePx * 1.62;
    var mPx = metrics.margin;
    var xLeftPx = mPx;
    var xRightPx = metrics.pxW - mPx;
    var contentWPx = xRightPx - xLeftPx;
    var ptW = metrics.ptW;
    var ptH = metrics.ptH;

    var textCol = { color: rgb(0.06, 0.09, 0.16), opacity: 1 };
    var mutedCol = { color: rgb(0.28, 0.33, 0.41), opacity: 1 };
    var accentCol = { color: rgb(0.10, 0.37, 1.0), opacity: 1 };
    var borderCol = { color: rgb(0.80, 0.84, 0.88), opacity: 1 };
    var quoteBgCol = { color: rgb(0.10, 0.37, 1.0), opacity: 0.06 };
    var thBgCol = { color: rgb(0.10, 0.37, 1.0), opacity: 0.08 };
    var codeBgCol = { color: rgb(0.95, 0.96, 0.98), opacity: 1 };
    var inlineCodeBgCol = { color: rgb(0.06, 0.09, 0.16), opacity: 0.08 };

    // Cache embedded raster images within this PDF export so duplicates aren't re-embedded
    var embeddedImageCache = new WeakMap();
    async function getEmbeddedPdfImage(imgObj) {
      if (!imgObj || !imgObj.bytes) return null;
      if (embeddedImageCache.has(imgObj)) return embeddedImageCache.get(imgObj);
      try {
        var emb = imgObj.mime === 'image/jpeg'
          ? await outPdf.embedJpg(imgObj.bytes)
          : await outPdf.embedPng(imgObj.bytes);
        embeddedImageCache.set(imgObj, emb);
        return emb;
      } catch (_e) {
        return null;
      }
    }

    function pxToX(px) { return px * s; }
    function pxToY(topPx) { return ptH - topPx * s; }

    function fillRectPx(page, xPx, topYPx, wPx, hPx, colObj) {
      if (wPx <= 0 || hPx <= 0 || colObj.opacity <= 0) return;
      page.drawRectangle({
        x: pxToX(xPx),
        y: ptH - (topYPx + hPx) * s,
        width: wPx * s,
        height: hPx * s,
        color: colObj.color,
        opacity: colObj.opacity,
        borderWidth: 0
      });
    }

    function strokeRectPx(page, xPx, topYPx, wPx, hPx, colObj, lineWPx, fillColObj) {
      var rectOpts = {
        x: pxToX(xPx),
        y: ptH - (topYPx + hPx) * s,
        width: wPx * s,
        height: hPx * s,
        borderColor: colObj.color,
        borderOpacity: colObj.opacity,
        borderWidth: Math.max(0.5, (lineWPx || 1) * s)
      };
      if (fillColObj && fillColObj.opacity > 0) {
        rectOpts.color = fillColObj.color;
        rectOpts.opacity = fillColObj.opacity;
      }
      page.drawRectangle(rectOpts);
    }

    function drawLinePx(page, x1Px, y1Px, x2Px, y2Px, colObj, thickPx) {
      page.drawLine({
        start: { x: pxToX(x1Px), y: pxToY(y1Px) },
        end: { x: pxToX(x2Px), y: pxToY(y2Px) },
        color: colObj.color,
        opacity: colObj.opacity,
        thickness: Math.max(0.5, (thickPx || 1) * s)
      });
    }

    function hasCairoGlyph(cp) {
      return parsedRegular.hasCodePoint(cp);
    }

    function isWinAnsi(str) {
      var st = String(str || '');
      for (var i = 0; i < st.length; i++) {
        var c = st.charCodeAt(i);
        if ((c >= 0x20 && c <= 0x7E) || (c >= 0xA0 && c <= 0xFF && c !== 0xAD)) continue;
        return false;
      }
      return true;
    }

    function widthPtSafe(str, font, sizePt) {
      if (!str) return 0;
      try { return font.widthOfTextAtSize(str, sizePt); } catch (_e) { return str.length * sizePt * 0.55; }
    }

    function drawVectorText(page, rawText, xPx, topYPx, fontPx, dir, align, colObj, isBold, isCode, maxWPx) {
      if (!rawText) return 0;
      var sizePt = fontPx * s;
      var pdfY = pxToY(topYPx + fontPx * 0.86);

      if (isCode && isWinAnsi(rawText)) {
        var safeCode = String(rawText).replace(/\t/g, '  ');
        var wC = widthPtSafe(safeCode, courierReg, sizePt);
        var fitPt = (maxWPx && wC > maxWPx * s) ? Math.max(4, sizePt * ((maxWPx * s) / wC)) : sizePt;
        var finalWC = widthPtSafe(safeCode, courierReg, fitPt);
        var drawXC = align === 'right' ? (pxToX(xPx) - finalWC) : (align === 'center' ? (pxToX(xPx) - finalWC / 2) : pxToX(xPx));
        page.drawText(safeCode, { x: drawXC, y: pdfY, size: fitPt, font: courierReg, color: colObj.color, opacity: colObj.opacity });
        return finalWC / s;
      }

      var useFont = isBold ? cairoBold : cairoReg;
      var textDir = dir || (detectParagraphDir(rawText, 'ltr'));
      var visual = preparePdfVisualText(rawText, textDir, hasCairoGlyph);
      if (!visual) return 0;

      var wPt = widthPtSafe(visual, useFont, sizePt);
      var fitSizePt = (maxWPx && wPt > maxWPx * s) ? Math.max(4, sizePt * ((maxWPx * s) / wPt)) : sizePt;
      var finalW = widthPtSafe(visual, useFont, fitSizePt);
      var xPt = align === 'right' ? (pxToX(xPx) - finalW) : (align === 'center' ? (pxToX(xPx) - finalW / 2) : pxToX(xPx));

      page.drawText(visual, { x: xPt, y: pdfY, size: fitSizePt, font: useFont, color: colObj.color, opacity: colObj.opacity });
      return finalW / s;
    }

    function drawVisualLinesVector(page, visualLines, xLeft, xRight, startY, curLinePx, fontPx, isBoldBlock, baseColObj, alignOpt) {
      var curY = startY;
      var lineMaxW = Math.max(20, xRight - xLeft);

      for (var i = 0; i < visualLines.length; i++) {
        var vl = visualLines[i];
        var isRtl = vl.dir === 'rtl';
        var segs = vl.segments || [];

        if (vl.isEmpty || (segs.length === 1 && segs[0].kind === 'text' && !segs[0].underline && segs[0].text === '')) {
          curY += curLinePx;
          continue;
        }

        if (segs.length === 1 && segs[0].kind === 'text' && !segs[0].underline) {
          var singleAlign = alignOpt === 'center' ? 'center' : (isRtl ? 'right' : 'left');
          var singleAnchor = alignOpt === 'center' ? ((xLeft + xRight) / 2) : (isRtl ? xRight : xLeft);
          drawVectorText(page, segs[0].text, singleAnchor, curY, fontPx, isRtl ? 'rtl' : 'ltr', singleAlign, baseColObj || textCol, isBoldBlock, false, lineMaxW);
          curY += curLinePx;
          continue;
        }

        if (isRtl) {
          var cursorR = xRight;
          for (var k = 0; k < segs.length; k++) {
            var sgR = segs[k];
            var isCodeR = sgR.kind === 'code';
            var isBoldR = isBoldBlock || sgR.kind === 'bold' || sgR.kind === 'bolditalic';
            if (isCodeR) {
              var codeStrR = String(sgR.text || '');
              var codeFontR = isWinAnsi(codeStrR) ? courierReg : cairoReg;
              var codeVisR = isWinAnsi(codeStrR) ? codeStrR : preparePdfVisualText(codeStrR, 'ltr', hasCairoGlyph);
              var wCodeR = widthPtSafe(codeVisR, codeFontR, fontPx * s) / s;
              fillRectPx(page, cursorR - wCodeR - 6, curY + fontPx * 0.02, wCodeR + 6, fontPx * 1.24, inlineCodeBgCol);
              drawVectorText(page, codeStrR, cursorR - 3, curY + fontPx * 0.08, fontPx, 'ltr', 'right', textCol, false, true, lineMaxW);
              cursorR -= (wCodeR + 8);
            } else {
              var segColR = sgR.kind === 'link' ? accentCol : (baseColObj || textCol);
              var segWR = drawVectorText(page, sgR.text, cursorR, curY, fontPx, 'rtl', 'right', segColR, isBoldR, false, lineMaxW);
              if (sgR.kind === 'strike' && segWR > 0) {
                drawLinePx(page, cursorR - segWR, curY + fontPx * 0.56, cursorR, curY + fontPx * 0.56, segColR, Math.max(0.9, fontPx * 0.08));
              } else if ((sgR.kind === 'link' || sgR.underline) && segWR > 0) {
                drawLinePx(page, cursorR - segWR, curY + fontPx * 1.05, cursorR, curY + fontPx * 1.05, segColR, Math.max(0.8, fontPx * 0.07));
              }
              cursorR -= segWR;
            }
          }
        } else {
          var cursorL = xLeft;
          for (var j = 0; j < segs.length; j++) {
            var sgL = segs[j];
            var isCodeL = sgL.kind === 'code';
            var isBoldL = isBoldBlock || sgL.kind === 'bold' || sgL.kind === 'bolditalic';
            if (isCodeL) {
              var codeStrL = String(sgL.text || '');
              var codeFontL = isWinAnsi(codeStrL) ? courierReg : cairoReg;
              var codeVisL = isWinAnsi(codeStrL) ? codeStrL : preparePdfVisualText(codeStrL, 'ltr', hasCairoGlyph);
              var wCodeL = widthPtSafe(codeVisL, codeFontL, fontPx * s) / s;
              fillRectPx(page, cursorL, curY + fontPx * 0.02, wCodeL + 6, fontPx * 1.24, inlineCodeBgCol);
              drawVectorText(page, codeStrL, cursorL + 3, curY + fontPx * 0.08, fontPx, 'ltr', 'left', textCol, false, true, lineMaxW);
              cursorL += (wCodeL + 8);
            } else {
              var segColL = sgL.kind === 'link' ? accentCol : (baseColObj || textCol);
              var segWL = drawVectorText(page, sgL.text, cursorL, curY, fontPx, 'ltr', 'left', segColL, isBoldL, false, lineMaxW);
              if (sgL.kind === 'strike' && segWL > 0) {
                drawLinePx(page, cursorL, curY + fontPx * 0.56, cursorL + segWL, curY + fontPx * 0.56, segColL, Math.max(0.9, fontPx * 0.08));
              } else if ((sgL.kind === 'link' || sgL.underline) && segWL > 0) {
                drawLinePx(page, cursorL, curY + fontPx * 1.05, cursorL + segWL, curY + fontPx * 1.05, segColL, Math.max(0.8, fontPx * 0.07));
              }
              cursorL += segWL;
            }
          }
        }
        curY += curLinePx;
      }
      return curY;
    }

    for (var pIdx = 0; pIdx < safePages.length; pIdx++) {
      if (state.cancelFlag) return { cancelled: true, bytes: null };
      if (opts && opts.onProgress) opts.onProgress(pIdx + 1, safePages.length);

      var pageModel = safePages[pIdx];
      var pdfPage = outPdf.addPage([ptW, ptH]);

      // 1. Header
      var curY = mPx;
      if (metrics.headerH > 0 && state.headerText.trim()) {
        var hdrTrim = state.headerText.trim();
        var hdrDir = detectParagraphDir(hdrTrim, pageModel.defaultRtl ? 'rtl' : 'ltr');
        drawVectorText(pdfPage, hdrTrim, hdrDir === 'rtl' ? xRightPx : xLeftPx, curY + 2, 10.5, hdrDir, hdrDir === 'rtl' ? 'right' : 'left', mutedCol, true, false, contentWPx);
        drawLinePx(pdfPage, xLeftPx, curY + 24, xRightPx, curY + 24, borderCol, 1);
        curY += metrics.headerH;
      }

      // 2. Blocks
      var blocks = pageModel.blocks || [];
      for (var b = 0; b < blocks.length; b++) {
        var blk = blocks[b];
        if (blk.type === 'image' && blk.image) {
          var embImg = await getEmbeddedPdfImage(blk.image);
          if (embImg) {
            var dW = blk.drawW;
            var dH = blk.drawH;
            var imgXPx = xLeftPx + (contentWPx - dW) / 2;
            if (blk.align === 'left') imgXPx = xLeftPx;
            else if (blk.align === 'right') imgXPx = xRightPx - dW;
            pdfPage.drawImage(embImg, {
              x: pxToX(imgXPx),
              y: ptH - (curY + dH) * s,
              width: dW * s,
              height: dH * s
            });
          }
          curY += blk.drawH + basePx * 0.65;
        } else if (blk.type === 'heading') {
          var hScale = blk.level === 1 ? 1.72 : (blk.level === 2 ? 1.34 : 1.12);
          var hPx = basePx * hScale;
          var hLine = hPx * 1.26;
          if (blk.level > 1) curY += basePx * 0.28;
          curY = drawVisualLinesVector(pdfPage, blk.visualLines || [], xLeftPx, xRightPx, curY, hLine, hPx, true, blk.level === 1 ? accentCol : textCol, blk.align);
          if (blk.level === 1) {
            drawLinePx(pdfPage, xLeftPx, curY + 2, xRightPx, curY + 2, borderCol, 1.5);
            curY += basePx * 0.55;
          } else {
            curY += basePx * 0.35;
          }
        } else if (blk.type === 'paragraph') {
          curY = drawVisualLinesVector(pdfPage, blk.visualLines || [], xLeftPx, xRightPx, curY, linePx, basePx, false, textCol, blk.align);
          if (blk.isLastSlice !== false) curY += basePx * 0.55;
        } else if (blk.type === 'hr') {
          curY += basePx * 0.45;
          drawLinePx(pdfPage, xLeftPx, curY, xRightPx, curY, borderCol, 1.5);
          curY += basePx * 0.7;
        } else if (blk.type === 'quote') {
          var qPadX = basePx * 0.85;
          var qPadY = basePx * 0.58;
          var qH = (blk.visualLines ? blk.visualLines.length : 1) * linePx + qPadY * 2;
          strokeRectPx(pdfPage, xLeftPx, curY, contentWPx, qH, borderCol, 1, quoteBgCol);
          var barW = 4;
          fillRectPx(pdfPage, blk.dir === 'rtl' ? (xRightPx - barW) : xLeftPx, curY, barW, qH, accentCol);
          drawVisualLinesVector(
            pdfPage,
            blk.visualLines || [],
            xLeftPx + qPadX + (blk.dir === 'ltr' ? barW : 0),
            xRightPx - qPadX - (blk.dir === 'rtl' ? barW : 0),
            curY + qPadY,
            linePx,
            basePx,
            false,
            textCol,
            null
          );
          curY += qH + (blk.isLastSlice !== false ? basePx * 0.6 : 4);
        } else if (blk.type === 'ul' || blk.type === 'ol') {
          var indent = basePx * 1.45;
          var itemGap = basePx * 0.25;
          var startNum = blk.startIndex || 1;
          var items = blk.items || [];
          for (var idx = 0; idx < items.length; idx++) {
            var item = items[idx];
            var isItemRtl = item.dir === 'rtl';
            var numVal = startNum + idx;
            var marker = blk.type === 'ol' ? ((isItemRtl ? toArabicIndic(numVal) : String(numVal)) + '.') : '\u2022';
            drawVectorText(pdfPage, marker, isItemRtl ? (xRightPx - 3) : (xLeftPx + 3), curY, basePx, item.dir, isItemRtl ? 'right' : 'left', accentCol, true, false, indent);
            curY = drawVisualLinesVector(
              pdfPage,
              item.visualLines || [],
              isItemRtl ? xLeftPx : xLeftPx + indent,
              isItemRtl ? xRightPx - indent : xRightPx,
              curY,
              linePx,
              basePx,
              false,
              textCol,
              null
            );
            curY += itemGap;
          }
          curY += (blk.isLastSlice !== false ? basePx * 0.45 : 4);
        } else if (blk.type === 'code') {
          var codePx = basePx * 0.84;
          var codeLinePx = codePx * 1.52;
          var codePad = 10;
          var cLines = blk.lines || [];
          var blockH = codePad * 1.8 + cLines.length * codeLinePx;
          strokeRectPx(pdfPage, xLeftPx, curY, contentWPx, blockH, borderCol, 1, codeBgCol);
          var cy = curY + codePad * 0.85;
          for (var wr = 0; wr < cLines.length; wr++) {
            drawVectorText(pdfPage, cLines[wr].text || '', xLeftPx + codePad, cy, codePx, 'ltr', 'left', textCol, false, true, contentWPx - codePad * 2);
            cy += codeLinePx;
          }
          curY += blockH + (blk.isLastSlice !== false ? basePx * 0.65 : 6);
        } else if (blk.type === 'table') {
          var cols = Math.max(1, (blk.headerObj && blk.headerObj.raw ? blk.headerObj.raw.length : 1));
          var colW = contentWPx / cols;
          var tblPx = basePx * 0.9;
          var cellPadX = 8;
          var cellPadY = 6;
          var tblLinePx = tblPx * 1.4;
          var isTblRtl = blk.dir === 'rtl';
          var rowsToDraw = [blk.headerObj].concat(blk.rowObjs || []);

          for (var rIdx = 0; rIdx < rowsToDraw.length; rIdx++) {
            var rObj = rowsToDraw[rIdx];
            if (!rObj) continue;
            var isHdr = rIdx === 0;
            var rowH = rObj.h;
            strokeRectPx(pdfPage, xLeftPx, curY, contentWPx, rowH, borderCol, 1, isHdr ? thBgCol : null);
            for (var c2 = 0; c2 < cols; c2++) {
              var visualCol = isTblRtl ? (cols - 1 - c2) : c2;
              var cellX = xLeftPx + visualCol * colW;
              if (visualCol > 0) drawLinePx(pdfPage, cellX, curY, cellX, curY + rowH, borderCol, 1);
              var cLinesArr = (rObj.wrappedCells && rObj.wrappedCells[c2]) || [''];
              var maxCellW = Math.max(14, colW - cellPadX * 2);
              for (var lnI = 0; lnI < cLinesArr.length; lnI++) {
                drawVectorText(
                  pdfPage,
                  cLinesArr[lnI],
                  isTblRtl ? (cellX + colW - cellPadX) : (cellX + cellPadX),
                  curY + cellPadY + lnI * tblLinePx,
                  tblPx,
                  isTblRtl ? 'rtl' : 'ltr',
                  isTblRtl ? 'right' : 'left',
                  textCol,
                  isHdr,
                  false,
                  maxCellW
                );
              }
            }
            curY += rowH;
          }
          curY += (blk.isLastSlice !== false ? basePx * 0.65 : 6);
        }
      }

      // 3. Footer
      if (metrics.footerH > 0) {
        var footerZoneTop = metrics.pxH - mPx - metrics.footerH;
        drawLinePx(pdfPage, xLeftPx, footerZoneTop + 8, xRightPx, footerZoneTop + 8, borderCol, 0.85);
        var pNum = opts && opts.continuousNums ? (pIdx + 1) : pageModel.pageNum;
        var pTot = opts && opts.continuousNums ? safePages.length : pageModel.totalPages;
        var useRtlFtr = state.dir === 'rtl' || (state.dir === 'auto' && pageModel.defaultRtl) || isAr();
        var ftrStr = useRtlFtr
          ? ('\u0635\u0641\u062D\u0629 ' + toArabicIndic(pNum) + ' \u0645\u0646 ' + toArabicIndic(pTot))
          : ('Page ' + pNum + ' of ' + pTot);
        drawVectorText(pdfPage, ftrStr, metrics.pxW / 2, footerZoneTop + 17, 11, useRtlFtr ? 'rtl' : 'ltr', 'center', mutedCol, true, false, contentWPx);
      }

      if (pIdx > 0 && pIdx % 20 === 0) await yieldToUi();
    }

    var outBytes = await outPdf.save();
    return { cancelled: false, bytes: outBytes };
  }

  /* ----- Mode B: High-DPI 300 DPI Visual PDF Exporter ----- */
  async function exportPagesToVisualPdf(pages, metrics, opts) {
    var safePages = pages && pages.length ? pages : [{ pageNum: 1, totalPages: 1, defaultRtl: false, blocks: [] }];
    var outPdf = await PDFDocument.create();
    var dpiScale = 300 / 96; // 3.125
    var offCanvas = document.createElement('canvas');

    try {
      for (var pIdx = 0; pIdx < safePages.length; pIdx++) {
        if (state.cancelFlag) return { cancelled: true, bytes: null };
        if (opts && opts.onProgress) opts.onProgress(pIdx + 1, safePages.length);

        var pm = safePages[pIdx];
        var pNum = opts && opts.continuousNums ? (pIdx + 1) : pm.pageNum;
        var pTot = opts && opts.continuousNums ? safePages.length : pm.totalPages;
        renderPageToCanvas(pm, offCanvas, dpiScale, pTot, pNum);

        var blob = await new Promise(function (resolve) {
          offCanvas.toBlob(resolve, 'image/jpeg', 0.94);
        });
        if (!blob) throw new Error('Canvas encoding failed');
        var jpgBytes = new Uint8Array(await blob.arrayBuffer());
        var embJpg = await outPdf.embedJpg(jpgBytes);
        var page = outPdf.addPage([metrics.ptW, metrics.ptH]);
        page.drawImage(embJpg, { x: 0, y: 0, width: metrics.ptW, height: metrics.ptH });

        if (pIdx > 0 && pIdx % 6 === 0) await yieldToUi();
      }
    } finally {
      zeroCanvas(offCanvas);
    }

    if (state.cancelFlag) return { cancelled: true, bytes: null };
    return { cancelled: false, bytes: await outPdf.save() };
  }

  /* ----- Undo / Redo Snapshot Management & Workspace Refresh ----- */
  function pushHistorySnapshot() {
    var deletedByFile = Object.create(null);
    var pageOrderByFile = Object.create(null);
    var manualBreaksByFile = Object.create(null);
    var fileOrder = [];
    for (var i = 0; i < state.files.length; i++) {
      var r = state.files[i];
      fileOrder.push(r.id);
      if (r.deletedPageNums && r.deletedPageNums.size > 0) {
        deletedByFile[r.id] = Array.from(r.deletedPageNums);
      }
      if (Array.isArray(r.pageOrder) && r.pageOrder.length > 0) {
        pageOrderByFile[r.id] = r.pageOrder.slice();
      }
      if (Array.isArray(r.blocks)) {
        var brkIdxs = [];
        for (var bi = 0; bi < r.blocks.length; bi++) {
          if (r.blocks[bi] && r.blocks[bi].manualBreakBefore) brkIdxs.push(bi);
        }
        if (brkIdxs.length > 0) manualBreaksByFile[r.id] = brkIdxs;
      }
    }
    var snap = {
      fileOrder: fileOrder,
      deletedByFile: deletedByFile,
      pageOrderByFile: pageOrderByFile,
      manualBreaksByFile: manualBreaksByFile,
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
    updateUndoRedoUi();
  }

  function countDeletedPagesTotal() {
    var total = 0;
    for (var i = 0; i < state.files.length; i++) {
      var r = state.files[i];
      if (r.deletedPageNums) total += r.deletedPageNums.size;
    }
    return total;
  }

  function applyHistorySnapshot(snap) {
    if (!snap) return;
    var restoredFiles = [];
    for (var i = 0; i < snap.fileOrder.length; i++) {
      var fid = snap.fileOrder[i];
      var rec = fileArchive.get(fid);
      if (!rec) continue;
      var delArr = snap.deletedByFile[fid] || [];
      rec.deletedPageNums = new Set(delArr);
      var ordArr = snap.pageOrderByFile && snap.pageOrderByFile[fid];
      rec.pageOrder = Array.isArray(ordArr) ? ordArr.slice() : null;
      var brkSet = new Set((snap.manualBreaksByFile && snap.manualBreaksByFile[fid]) || []);
      if (Array.isArray(rec.blocks)) {
        for (var bi = 0; bi < rec.blocks.length; bi++) {
          if (rec.blocks[bi]) rec.blocks[bi].manualBreakBefore = brkSet.has(bi);
        }
      }
      restoredFiles.push(rec);
    }
    state.files = restoredFiles;
    state.selectedUids = new Set(Array.isArray(snap.selectedUids) ? snap.selectedUids : []);
    if (state.activeFilterId !== 'all' && !state.files.some(function (r) { return r.id === state.activeFilterId; })) {
      state.activeFilterId = 'all';
    }
    repaginateAllDocuments();
    renderFileQueue();
    updateUndoRedoUi();
  }

  function undoHistory() {
    if (state.isBusy || state.historyIdx <= 0) return;
    state.historyIdx--;
    applyHistorySnapshot(state.history[state.historyIdx]);
  }

  function redoHistory() {
    if (state.isBusy || state.historyIdx >= state.history.length - 1) return;
    state.historyIdx++;
    applyHistorySnapshot(state.history[state.historyIdx]);
  }

  function restoreAllDeletedPages() {
    if (state.isBusy || countDeletedPagesTotal() === 0) return;
    for (var i = 0; i < state.files.length; i++) {
      state.files[i].deletedPageNums = new Set();
    }
    pushHistorySnapshot();
    repaginateAllDocuments();
    renderFileQueue();
    showToast(tr('pwt_toast_restored', 'Deleted pages restored.'), 'ok');
  }

  function updateBulkActionsUi() {
    var validUids = new Set();
    for (var i = 0; i < state.pages.length; i++) {
      validUids.add(state.pages[i].uid);
    }
    state.selectedUids.forEach(function (uid) {
      if (!validUids.has(uid)) state.selectedUids.delete(uid);
    });

    var hasPages = state.pages.length > 0;
    var selCount = state.selectedUids.size;
    var busy = state.isBusy;

    if (dom.btnSelAll) dom.btnSelAll.disabled = !hasPages || selCount === state.pages.length || busy;
    if (dom.btnSelOdd) dom.btnSelOdd.disabled = !hasPages || busy;
    if (dom.btnSelEven) dom.btnSelEven.disabled = !hasPages || busy;
    if (dom.btnDeselAll) dom.btnDeselAll.disabled = !selCount || busy;
    if (dom.btnDelSel) {
      dom.btnDelSel.disabled = !selCount || busy;
      dom.btnDelSel.textContent = tr('pdf_ms_del_selected', 'Delete Selected (0)').replace(/\(\d+\)|\(\u0660\)/, '(' + selCount + ')');
      if (dom.btnDelSel.textContent.indexOf('(') === -1) dom.btnDelSel.textContent += ' (' + selCount + ')';
    }
    if (dom.btnDelOdd) dom.btnDelOdd.disabled = !hasPages || busy;
    if (dom.btnDelEven) dom.btnDelEven.disabled = state.pages.length < 2 || busy;
    if (dom.btnReverseOrder) dom.btnReverseOrder.disabled = state.pages.length < 2 || busy;
    if (dom.btnRestoreOrder) dom.btnRestoreOrder.disabled = !hasPages || busy;
  }

  function updateUndoRedoUi() {
    var canUndo = !state.isBusy && state.historyIdx > 0;
    var canRedo = !state.isBusy && state.historyIdx < state.history.length - 1;
    var delCount = countDeletedPagesTotal();
    if (dom.btnUndo) dom.btnUndo.disabled = !canUndo;
    if (dom.btnMobUndo) dom.btnMobUndo.disabled = !canUndo;
    if (dom.btnRedo) dom.btnRedo.disabled = !canRedo;
    if (dom.btnRestore) {
      dom.btnRestore.classList.toggle('hide', delCount === 0);
      dom.btnRestore.disabled = state.isBusy;
    }
    updateBulkActionsUi();
  }

  function deleteSinglePage(fileId, pageNum) {
    if (state.isBusy) return;
    var rec = null;
    for (var i = 0; i < state.files.length; i++) {
      if (state.files[i].id === fileId) { rec = state.files[i]; break; }
    }
    if (!rec) return;
    if (!rec.deletedPageNums) rec.deletedPageNums = new Set();
    if (rec.deletedPageNums.has(pageNum)) return;
    rec.deletedPageNums.add(pageNum);
    state.selectedUids.delete(fileId + ':' + pageNum);
    pushHistorySnapshot();
    repaginateAllDocuments();
    renderFileQueue();
  }

  function selectOddOrEvenPages(wantOdd) {
    if (state.isBusy || !state.pages.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < state.pages.length; i++) {
      var pos1 = i + 1;
      if ((pos1 % 2 === 1) === wantOdd) {
        state.selectedUids.add(state.pages[i].uid);
      }
    }
    renderSheetGallery();
    updateBulkActionsUi();
  }

  function selectAllPages() {
    if (state.isBusy || !state.pages.length) return;
    state.selectedUids.clear();
    for (var i = 0; i < state.pages.length; i++) {
      state.selectedUids.add(state.pages[i].uid);
    }
    renderSheetGallery();
    updateBulkActionsUi();
  }

  function deselectAllPages() {
    if (!state.selectedUids.size) return;
    state.selectedUids.clear();
    renderSheetGallery();
    updateBulkActionsUi();
  }

  function deleteSelectedPages() {
    if (state.isBusy || !state.selectedUids.size) return;
    for (var i = 0; i < state.pages.length; i++) {
      var pm = state.pages[i];
      if (!state.selectedUids.has(pm.uid)) continue;
      var rec = fileArchive.get(pm.fileId);
      if (rec) {
        if (!rec.deletedPageNums) rec.deletedPageNums = new Set();
        rec.deletedPageNums.add(pm.sourcePageNum || pm.pageNum);
      }
    }
    state.selectedUids.clear();
    pushHistorySnapshot();
    repaginateAllDocuments();
    renderFileQueue();
  }

  function deleteOddOrEvenPages(wantOdd) {
    if (state.isBusy || !state.pages.length) return;
    var changed = false;
    for (var i = 0; i < state.pages.length; i++) {
      var pos1 = i + 1;
      if ((pos1 % 2 === 1) !== wantOdd) continue;
      var pm = state.pages[i];
      var rec = fileArchive.get(pm.fileId);
      if (rec) {
        if (!rec.deletedPageNums) rec.deletedPageNums = new Set();
        rec.deletedPageNums.add(pm.sourcePageNum || pm.pageNum);
        state.selectedUids.delete(pm.uid);
        changed = true;
      }
    }
    if (!changed) return;
    pushHistorySnapshot();
    repaginateAllDocuments();
    renderFileQueue();
  }

  function reversePagesOrder() {
    if (state.isBusy || state.pages.length < 2) return;
    if (state.activeFilterId === 'all') {
      state.files.reverse();
      for (var i = 0; i < state.files.length; i++) {
        var r = state.files[i];
        if (Array.isArray(r.pageOrder)) r.pageOrder.reverse();
      }
    } else {
      var rec = fileArchive.get(state.activeFilterId);
      if (rec && Array.isArray(rec.pageOrder)) rec.pageOrder.reverse();
    }
    pushHistorySnapshot();
    repaginateAllDocuments();
    renderFileQueue();
  }

  function restoreOriginalPagesOrder() {
    if (state.isBusy || !state.files.length) return;
    if (state.activeFilterId === 'all') {
      state.files.sort(function (a, b) {
        return (a.loadSeq || 0) - (b.loadSeq || 0);
      });
      for (var i = 0; i < state.files.length; i++) {
        state.files[i].pageOrder = null;
      }
    } else {
      var rec = fileArchive.get(state.activeFilterId);
      if (rec) rec.pageOrder = null;
    }
    pushHistorySnapshot();
    repaginateAllDocuments();
    renderFileQueue();
  }

  /* ----- Workspace Refresh, Queue Management & Sheet Gallery ----- */
  function repaginateAllDocuments() {
    var metrics = getPageMetrics();
    state.docPagesMap.clear();
    for (var i = 0; i < state.files.length; i++) {
      var rec = state.files[i];
      var rawDocPages = paginateDocumentBlocks(rec.blocks, metrics, rec);
      rec.allPagesCount = rawDocPages.length;
      if (!rec.deletedPageNums) rec.deletedPageNums = new Set();

      if (!Array.isArray(rec.pageOrder) || rec.pageOrder.length === 0) {
        rec.pageOrder = [];
        for (var initP = 1; initP <= rawDocPages.length; initP++) rec.pageOrder.push(initP);
      } else {
        rec.pageOrder = rec.pageOrder.filter(function (pn) { return pn >= 1 && pn <= rawDocPages.length; });
        for (var addP = 1; addP <= rawDocPages.length; addP++) {
          if (rec.pageOrder.indexOf(addP) === -1) rec.pageOrder.push(addP);
        }
      }

      rec.deletedPageNums.forEach(function (pn) {
        if (pn < 1 || pn > rawDocPages.length) rec.deletedPageNums.delete(pn);
      });
      var kept = [];
      for (var p = 0; p < rec.pageOrder.length; p++) {
        var srcNum = rec.pageOrder[p];
        var rawPg = rawDocPages[srcNum - 1];
        if (rawPg && !rec.deletedPageNums.has(srcNum)) {
          kept.push(rawPg);
        }
      }
      for (var v = 0; v < kept.length; v++) {
        kept[v].sourcePageNum = kept[v].pageNum;
        kept[v].uid = rec.id + ':' + kept[v].sourcePageNum;
        kept[v].pageNum = v + 1;
        kept[v].totalPages = kept.length;
      }
      state.docPagesMap.set(rec.id, kept);
    }
    rebuildVisiblePages();
  }

  function rebuildVisiblePages() {
    var allVisible = [];
    for (var i = 0; i < state.files.length; i++) {
      var rec = state.files[i];
      if (state.activeFilterId !== 'all' && rec.id !== state.activeFilterId) continue;
      var pgs = state.docPagesMap.get(rec.id) || [];
      for (var p = 0; p < pgs.length; p++) allVisible.push(pgs[p]);
    }
    state.pages = allVisible;
    renderDocFilterStrip();
    renderSheetGallery();
    if (state.viewMode === 'breaks') renderBreakEditorView();
    updateWorkspaceControls();

    if (state.modalOpen) {
      if (!state.pages.length) {
        closePreviewModal();
      } else {
        state.modalPageIdx = Math.max(0, Math.min(state.pages.length - 1, state.modalPageIdx));
        renderModalPage();
      }
    }
  }

  function renderFileQueue() {
    if (!dom.fileList) return;
    while (dom.fileList.firstChild) dom.fileList.removeChild(dom.fileList.firstChild);
    if (dom.fileCountMeta) dom.fileCountMeta.textContent = String(state.files.length);

    if (!state.files.length) {
      var empty = document.createElement('p');
      empty.className = 'pwt-file-empty';
      empty.textContent = tr('pwt_no_files', 'No documents loaded yet.');
      dom.fileList.appendChild(empty);
      return;
    }

    for (var i = 0; i < state.files.length; i++) {
      (function (rec, idx) {
        var row = document.createElement('div');
        row.className = 'pwt-file-item';

        var info = document.createElement('div');
        info.className = 'pwt-file-item-info';

        var dot = document.createElement('span');
        dot.className = 'pwt-file-dot';
        dot.style.setProperty('--file-dot', rec.palette.dot);
        info.appendChild(dot);

        var ext = document.createElement('span');
        ext.className = 'pwt-file-ext';
        ext.textContent = '.' + rec.ext.toUpperCase();
        info.appendChild(ext);

        var nm = document.createElement('span');
        nm.className = 'pwt-file-name';
        nm.textContent = rec.name;
        nm.title = rec.name;
        info.appendChild(nm);

        var pgCount = (state.docPagesMap.get(rec.id) || []).length;
        var sub = document.createElement('span');
        sub.className = 'pwt-file-sub';
        sub.textContent = pgCount + 'p';

        var actions = document.createElement('div');
        actions.className = 'pwt-file-actions';

        var mvUp = document.createElement('button');
        mvUp.type = 'button';
        mvUp.className = 'pwt-file-mv';
        mvUp.setAttribute('aria-label', tr('pxa_move_up', 'Move file up'));
        mvUp.title = tr('pxa_move_up', 'Move file up');
        mvUp.textContent = '▲';
        mvUp.disabled = state.isBusy || idx === 0;
        mvUp.addEventListener('click', function () { moveFile(rec.id, -1); });

        var mvDown = document.createElement('button');
        mvDown.type = 'button';
        mvDown.className = 'pwt-file-mv';
        mvDown.setAttribute('aria-label', tr('pxa_move_down', 'Move file down'));
        mvDown.title = tr('pxa_move_down', 'Move file down');
        mvDown.textContent = '▼';
        mvDown.disabled = state.isBusy || idx === state.files.length - 1;
        mvDown.addEventListener('click', function () { moveFile(rec.id, 1); });

        var rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'pwt-file-rm';
        rm.setAttribute('aria-label', tr('pdf_ms_remove_file', 'Remove file'));
        rm.title = tr('pdf_ms_remove_file', 'Remove file');
        rm.textContent = '×';
        rm.disabled = state.isBusy;
        rm.addEventListener('click', function () { removeFile(rec.id); });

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

  function renderDocFilterStrip() {
    if (!dom.docStrip) return;
    while (dom.docStrip.firstChild) dom.docStrip.removeChild(dom.docStrip.firstChild);

    if (state.files.length <= 1) {
      dom.docStrip.classList.add('hide');
      return;
    }
    dom.docStrip.classList.remove('hide');

    var totalPgs = 0;
    for (var i = 0; i < state.files.length; i++) {
      totalPgs += (state.docPagesMap.get(state.files[i].id) || []).length;
    }

    var allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'pwt-doc-pill' + (state.activeFilterId === 'all' ? ' is-active' : '');
    allBtn.textContent = tr('pwt_all_docs_pill', 'All Documents') + ' (' + totalPgs + ')';
    allBtn.addEventListener('click', function () {
      state.activeFilterId = 'all';
      rebuildVisiblePages();
    });
    dom.docStrip.appendChild(allBtn);

    for (var j = 0; j < state.files.length; j++) {
      (function (rec) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pwt-doc-pill' + (state.activeFilterId === rec.id ? ' is-active' : '');
        var cnt = (state.docPagesMap.get(rec.id) || []).length;
        btn.textContent = rec.name + ' (' + cnt + ')';
        btn.addEventListener('click', function () {
          state.activeFilterId = rec.id;
          rebuildVisiblePages();
        });
        dom.docStrip.appendChild(btn);
      })(state.files[j]);
    }
  }

  function renderSheetGallery() {
    if (!dom.sheetsWrap) return;
    var oldCanvases = dom.sheetsWrap.querySelectorAll('canvas');
    for (var k = 0; k < oldCanvases.length; k++) zeroCanvas(oldCanvases[k]);
    while (dom.sheetsWrap.firstChild) dom.sheetsWrap.removeChild(dom.sheetsWrap.firstChild);

    dom.sheetsWrap.classList.remove('is-zoom-sm', 'is-zoom-md', 'is-zoom-lg', 'is-single');
    dom.sheetsWrap.classList.add('is-zoom-' + state.thumbZoom);
    if (state.pages.length === 1) dom.sheetsWrap.classList.add('is-single');

    if (!state.pages.length) return;

    var metrics = getPageMetrics();
    var aspectStr = (metrics.pxW / metrics.pxH).toFixed(4);
    var thumbScale = state.thumbZoom === 'lg' ? 1.15 : (state.thumbZoom === 'sm' ? 0.68 : 0.88);
    var frag = document.createDocumentFragment();

    for (var i = 0; i < state.pages.length; i++) {
      (function (pm, idx) {
        var uid = pm.uid || (pm.fileId + ':' + (pm.sourcePageNum || pm.pageNum));
        var isSel = state.selectedUids.has(uid);
        var card = document.createElement('article');
        card.className = 'pwt-page-card' + (isSel ? ' is-selected' : '');
        card.setAttribute('role', 'listitem');

        var head = document.createElement('div');
        head.className = 'pwt-page-card-head';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'pwt-card-check';
        chk.checked = isSel;
        chk.setAttribute('aria-label', tr('pdf_ms_sel_page', 'Select page') + ' ' + pm.pageNum);
        chk.addEventListener('change', function (e) {
          e.stopPropagation();
          if (chk.checked) state.selectedUids.add(uid);
          else state.selectedUids.delete(uid);
          card.classList.toggle('is-selected', chk.checked);
          updateBulkActionsUi();
        });
        head.appendChild(chk);

        var docTag = document.createElement('span');
        docTag.className = 'pwt-page-doc-tag';
        docTag.style.setProperty('--file-fg', pm.palette.fg);
        docTag.style.setProperty('--file-bg', pm.palette.bg);
        docTag.textContent = pm.fileName;
        docTag.title = pm.fileName;

        var headActs = document.createElement('div');
        headActs.className = 'pwt-page-head-actions';

        var numLbl = document.createElement('span');
        numLbl.className = 'pwt-page-num-lbl';
        numLbl.textContent = pm.pageNum + ' / ' + pm.totalPages;
        headActs.appendChild(numLbl);

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'pwt-card-del';
        delBtn.setAttribute('aria-label', tr('pwt_del_page', 'Delete page'));
        delBtn.title = tr('pwt_del_page', 'Delete page');
        delBtn.disabled = state.isBusy;
        delBtn.appendChild(createSvgIcon(TRASH_ICON_PATHS, 13));
        delBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          deleteSinglePage(pm.fileId, pm.sourcePageNum || pm.pageNum);
        });
        headActs.appendChild(delBtn);

        head.appendChild(docTag);
        head.appendChild(headActs);

        var frame = document.createElement('div');
        frame.className = 'pwt-sheet-frame';
        frame.style.setProperty('--sheet-ar', aspectStr);
        frame.addEventListener('click', function () {
          openPreviewModal(idx);
        });

        var cv = document.createElement('canvas');
        cv.className = 'pwt-sheet-canvas';
        renderPageToCanvas(pm, cv, thumbScale);
        frame.appendChild(cv);

        var zBtn = document.createElement('button');
        zBtn.type = 'button';
        zBtn.className = 'pwt-zoom-btn';
        zBtn.setAttribute('aria-label', tr('pdf_full_page_preview', 'Full-Page Preview'));
        zBtn.title = tr('pdf_full_page_preview', 'Full-Page Preview');
        zBtn.appendChild(createSvgIcon(ZOOM_ICON_PATHS, 15));
        zBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          openPreviewModal(idx);
        });
        frame.appendChild(zBtn);

        card.appendChild(head);
        card.appendChild(frame);
        frag.appendChild(card);
      })(state.pages[i], i);
    }

    dom.sheetsWrap.appendChild(frag);
  }

  function describeDocBlock(blk) {
    var ar = isAr();
    if (!blk) return { kind: 'P', snippet: '', dir: 'auto' };
    if (blk.type === 'heading') {
      var hTxt = (blk.lines || []).map(function (l) { return l.text || ''; }).join(' ').trim();
      return { kind: 'H' + (blk.level || 1), snippet: hTxt.slice(0, 160), dir: blk.dir || 'auto', isH: 'is-h' + Math.min(3, blk.level || 1) };
    }
    if (blk.type === 'paragraph') {
      var pTxt = (blk.lines || []).map(function (l) { return l.text || ''; }).join(' ').trim();
      return { kind: ar ? 'فقرة' : 'Text', snippet: pTxt.slice(0, 180) + (pTxt.length > 180 ? '…' : ''), dir: blk.dir || 'auto' };
    }
    if (blk.type === 'quote') {
      var qTxt = (blk.lines || []).map(function (l) { return l.text || ''; }).join(' ').trim();
      return { kind: ar ? 'اقتباس' : 'Quote', snippet: qTxt.slice(0, 160) + (qTxt.length > 160 ? '…' : ''), dir: blk.dir || 'auto' };
    }
    if (blk.type === 'ul' || blk.type === 'ol') {
      var firstItem = blk.items && blk.items[0] ? (blk.items[0].text || '').trim() : '';
      var countLbl = blk.items ? blk.items.length : 0;
      return {
        kind: blk.type === 'ol' ? (ar ? 'قائمة مرقمة' : 'Numbered') : (ar ? 'قائمة' : 'List'),
        snippet: (firstItem ? firstItem.slice(0, 140) : '') + (countLbl > 1 ? ' (+' + (countLbl - 1) + ')' : ''),
        dir: (blk.items && blk.items[0] && blk.items[0].dir) || 'auto'
      };
    }
    if (blk.type === 'table') {
      var hdrs = (blk.headers || []).filter(Boolean).join(' · ');
      return {
        kind: ar ? 'جدول' : 'Table',
        snippet: (hdrs ? hdrs.slice(0, 120) : (ar ? 'جدول بيانات' : 'Data table')) + ' (' + ((blk.rows && blk.rows.length) || 0) + ' ' + (ar ? 'صفوف' : 'rows') + ')',
        dir: blk.dir || 'auto'
      };
    }
    if (blk.type === 'image') {
      var alt = (blk.image && blk.image.alt) ? blk.image.alt.trim() : '';
      return { kind: ar ? 'صورة' : 'Image', snippet: alt || (ar ? 'صورة مدمجة' : 'Embedded image'), dir: 'auto' };
    }
    if (blk.type === 'code') {
      var cTxt = (blk.lines && blk.lines[0] ? blk.lines[0].text || '' : '').trim();
      return { kind: ar ? 'نص منسق' : 'Block', snippet: cTxt.slice(0, 120) || '...', dir: 'ltr' };
    }
    if (blk.type === 'hr') {
      return { kind: ar ? 'فاصل' : 'Divider', snippet: '──────────', dir: 'auto' };
    }
    return { kind: blk.type, snippet: '', dir: 'auto' };
  }

  function toggleBlockManualBreak(fileId, blockIdx) {
    if (state.isBusy) return;
    var rec = fileArchive.get(fileId);
    if (!rec || !Array.isArray(rec.blocks) || !rec.blocks[blockIdx]) return;
    rec.blocks[blockIdx].manualBreakBefore = !rec.blocks[blockIdx].manualBreakBefore;
    pushHistorySnapshot();
    repaginateAllDocuments();
    renderFileQueue();
  }

  function renderBreakEditorView() {
    if (!dom.breakScroll) return;
    while (dom.breakScroll.firstChild) dom.breakScroll.removeChild(dom.breakScroll.firstChild);
    if (!state.files.length) return;

    var frag = document.createDocumentFragment();
    var breakLabel = tr('ptw_page_break_lbl', 'Page Break');
    var insLabel = tr('pwt_ins_brk', 'Insert Page Break');
    var remLabel = tr('pwt_rem_brk', 'Remove Page Break');
    var hintLabel = tr('pwt_brk_sheet_hint', 'Choose where a new PDF page starts');

    for (var f = 0; f < state.files.length; f++) {
      var rec = state.files[f];
      if (state.activeFilterId !== 'all' && rec.id !== state.activeFilterId) continue;

      var sheet = document.createElement('div');
      sheet.className = 'pwt-break-sheet';
      sheet.setAttribute('dir', rec.defaultDir || 'auto');

      var head = document.createElement('div');
      head.className = 'pwt-break-sheet-head';
      var titleSpan = document.createElement('span');
      var pgCount = (state.docPagesMap.get(rec.id) || []).length;
      var pWord = pgCount === 1 ? tr('pdf_ms_page_one', 'page') : tr('pdf_ms_page_many', 'pages');
      titleSpan.textContent = rec.name + ' · ' + pgCount + ' ' + pWord;
      var hintSpan = document.createElement('span');
      hintSpan.className = 'pwt-break-hint';
      hintSpan.textContent = hintLabel;
      head.appendChild(titleSpan);
      head.appendChild(hintSpan);
      sheet.appendChild(head);

      var seenContentBlocks = 0;
      for (var bi = 0; bi < rec.blocks.length; bi++) {
        (function (fileRec, blockIdx, blk) {
          if (blk.type === 'pagebreak') {
            var nativeBar = document.createElement('div');
            nativeBar.className = 'pwt-brk-bar';
            nativeBar.textContent = breakLabel;
            sheet.appendChild(nativeBar);
            return;
          }

          var isFirstContent = seenContentBlocks === 0;
          seenContentBlocks++;

          var hasBreak = Boolean(blk.manualBreakBefore) && !isFirstContent;
          var row = document.createElement('div');
          row.className = 'pwt-brk-row' + (hasBreak ? ' has-break' : '');

          if (!isFirstContent) {
            if (hasBreak) {
              var bar = document.createElement('div');
              bar.className = 'pwt-brk-bar';
              bar.textContent = breakLabel;
              row.appendChild(bar);
            }
            var tools = document.createElement('div');
            tools.className = 'pwt-brk-tools';
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pwt-brk-btn' + (hasBreak ? ' is-remove' : '');
            btn.textContent = hasBreak ? remLabel : insLabel;
            btn.addEventListener('click', function () {
              toggleBlockManualBreak(fileRec.id, blockIdx);
            });
            tools.appendChild(btn);
            row.appendChild(tools);
          }

          var desc = describeDocBlock(blk);
          var content = document.createElement('div');
          content.className = 'pwt-brk-content';
          content.setAttribute('dir', desc.dir);

          var kindBadge = document.createElement('span');
          kindBadge.className = 'pwt-brk-kind';
          kindBadge.textContent = desc.kind;

          var snippetEl = document.createElement('span');
          snippetEl.className = 'pwt-brk-snippet' + (desc.isH ? ' ' + desc.isH : '');
          snippetEl.textContent = desc.snippet;

          content.appendChild(kindBadge);
          content.appendChild(snippetEl);
          row.appendChild(content);
          sheet.appendChild(row);
        })(rec, bi, rec.blocks[bi]);
      }

      frag.appendChild(sheet);
    }

    dom.breakScroll.appendChild(frag);
  }

  function updateWorkspaceControls() {
    var hasFiles = state.files.length > 0;
    var isMulti = state.files.length > 1;
    var totalAllPages = 0;
    var totalBytes = 0;
    for (var i = 0; i < state.files.length; i++) {
      totalAllPages += (state.docPagesMap.get(state.files[i].id) || []).length;
      totalBytes += state.files[i].byteLength;
    }

    if (dom.dropzone) dom.dropzone.classList.toggle('hide', hasFiles || state.isBusy);
    if (dom.previewScroll) dom.previewScroll.classList.toggle('hide', !hasFiles || state.viewMode !== 'grid');
    if (dom.breakScroll) dom.breakScroll.classList.toggle('hide', !hasFiles || state.viewMode !== 'breaks');
    if (dom.zoomSwitch) dom.zoomSwitch.classList.toggle('hide', state.viewMode !== 'grid');
    if (dom.btnSampleTop) dom.btnSampleTop.classList.toggle('hide', hasFiles);
    if (dom.btnClearAll) dom.btnClearAll.disabled = !hasFiles || state.isBusy;
    if (dom.batchModeBox) dom.batchModeBox.classList.toggle('hide', !isMulti);

    if (dom.metaStats) {
      var fWord = state.files.length === 1 ? tr('pdf_ms_file_one', 'file') : tr('pdf_ms_file_many', 'files');
      var pWord = totalAllPages === 1 ? tr('pdf_ms_page_one', 'page') : tr('pdf_ms_page_many', 'pages');
      dom.metaStats.textContent = state.files.length + ' ' + fWord + ' · ' + totalAllPages + ' ' + pWord + ' · ' + formatBytes(totalBytes);
    }

    var isZip = isMulti && state.batchMode === 'zip';
    if (dom.outSuffix) dom.outSuffix.textContent = isZip ? '.zip' : '.pdf';
    if (dom.ctaLabel) {
      dom.ctaLabel.textContent = isZip
        ? tr('pwt_export_zip_cta', 'Convert & Download ZIP')
        : tr('pwt_export_cta', 'Convert & Download PDF');
    }

    var canExport = hasFiles && totalAllPages > 0 && !state.isBusy;
    if (dom.btnExport) dom.btnExport.disabled = !canExport;
    if (dom.btnMobExport) dom.btnMobExport.disabled = !canExport;
    if (dom.btnTopMobExport) dom.btnTopMobExport.disabled = !canExport;
    updateUndoRedoUi();
  }

  /* ----- Queue Operations (Move / Remove / Clear) ----- */
  function releaseFileResources(rec) {
    if (!rec || !rec.images) return;
    for (var i = 0; i < rec.images.length; i++) {
      if (rec.images[i] && rec.images[i].objectUrl) {
        try { URL.revokeObjectURL(rec.images[i].objectUrl); } catch (_e) {}
      }
    }
    rec.images = [];
  }

  function moveFile(fileId, delta) {
    if (state.isBusy) return;
    var idx = -1;
    for (var i = 0; i < state.files.length; i++) {
      if (state.files[i].id === fileId) { idx = i; break; }
    }
    if (idx === -1) return;
    var target = idx + delta;
    if (target < 0 || target >= state.files.length) return;
    var item = state.files.splice(idx, 1)[0];
    state.files.splice(target, 0, item);
    pushHistorySnapshot();
    renderFileQueue();
    rebuildVisiblePages();
  }

  function removeFile(fileId) {
    if (state.isBusy) return;
    for (var i = state.files.length - 1; i >= 0; i--) {
      if (state.files[i].id === fileId) {
        state.files.splice(i, 1);
      }
    }
    state.docPagesMap.delete(fileId);
    if (state.activeFilterId === fileId) state.activeFilterId = 'all';
    pushHistorySnapshot();
    renderFileQueue();
    rebuildVisiblePages();
  }

  function clearAllWorkspace() {
    if (state.isBusy) return;
    if (state.modalOpen) closePreviewModal();
    fileArchive.forEach(function (rec) {
      releaseFileResources(rec);
    });
    fileArchive.clear();
    state.files = [];
    state.pages = [];
    state.docPagesMap.clear();
    state.activeFilterId = 'all';
    state.history = [];
    state.historyIdx = -1;
    state.selectedUids.clear();
    if (dom.docNotice) dom.docNotice.classList.add('hide');
    if (dom.sheetsWrap) {
      var cvs = dom.sheetsWrap.querySelectorAll('canvas');
      for (var c = 0; c < cvs.length; c++) zeroCanvas(cvs[c]);
      while (dom.sheetsWrap.firstChild) dom.sheetsWrap.removeChild(dom.sheetsWrap.firstChild);
    }
    if (dom.breakScroll) {
      while (dom.breakScroll.firstChild) dom.breakScroll.removeChild(dom.breakScroll.firstChild);
    }
    renderFileQueue();
    renderDocFilterStrip();
    updateWorkspaceControls();
  }

  /* ----- Local Document Ingestion (.docx, .rtf, .html, .txt + friendly legacy .doc guard) ----- */
  function setLoadingUi(isVisible, fileTitle, pct, subLabel) {
    if (dom.stageProgress) dom.stageProgress.classList.toggle('hide', !isVisible);
    if (!isVisible) {
      if (dom.stageProgFill) dom.stageProgFill.style.width = '0%';
      return;
    }
    var safePct = Math.max(0, Math.min(100, Number(pct) || 0)) + '%';
    if (fileTitle && dom.stageProgFile) dom.stageProgFile.textContent = fileTitle;
    if (subLabel && dom.stageProgSub) dom.stageProgSub.textContent = subLabel;
    if (dom.stageProgFill) dom.stageProgFill.style.width = safePct;
  }

  function showLegacyDocNotice(fileName) {
    var msg = tr(
      'pwt_legacy_doc_msg',
      '"{name}" uses the older Word 97–2003 (.doc) binary format. Please open it in Microsoft Word, Google Docs, or LibreOffice and Save As .docx or .rtf to convert it cleanly here.'
    ).replace('{name}', String(fileName || 'document.doc'));
    if (dom.docNoticeText && dom.docNotice) {
      dom.docNoticeText.textContent = msg;
      dom.docNotice.classList.remove('is-err');
      dom.docNotice.classList.remove('hide');
    }
    showToast(msg, 'err');
  }

  function showEncryptedDocNotice(fileName) {
    var base = tr(
      'office_err_encrypted',
      'Cannot open this document because it is password-protected or encrypted. Please remove the password first, then upload it again.'
    );
    var msg = fileName ? (fileName + ' — ' + base) : base;
    if (dom.docNoticeText && dom.docNotice) {
      dom.docNoticeText.textContent = msg;
      dom.docNotice.classList.add('is-err');
      dom.docNotice.classList.remove('hide');
    }
    showToast(msg, 'err');
  }

  async function addDocumentFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var candidates = Array.prototype.slice.call(fileList);

    var currentBytes = 0;
    for (var b = 0; b < state.files.length; b++) currentBytes += state.files[b].byteLength;

    state.isBusy = true;
    state.cancelFlag = false;
    updateWorkspaceControls();

    var loadedAny = false;

    try {
      for (var i = 0; i < candidates.length; i++) {
        if (state.cancelFlag) break;
        var file = candidates[i];
        var ext = getExtension(file.name);

        if (ext === 'doc') {
          showLegacyDocNotice(file.name);
          continue;
        }

        if (ext !== 'docx' && ext !== 'rtf' && ext !== 'txt' && ext !== 'html' && ext !== 'htm') {
          showToast(tr('pwt_err_type', 'Unsupported format. Please select .docx, .rtf, .html, or .txt files.'), 'err');
          continue;
        }

        if (currentBytes + file.size > MAX_TOTAL_BYTES) {
          showToast(tr('pdf_ms_err_size', 'Cannot add this file because it exceeds the maximum browser workspace limit (100 MB total).'), 'err');
          break;
        }

        setLoadingUi(true, file.name, Math.round(((i + 0.25) / candidates.length) * 100), tr('pwt_parsing_doc', 'Converting document locally...'));
        await yieldToUi();

        var buf = await file.arrayBuffer();
        var uint8 = new Uint8Array(buf);

        if (window.imgsfix && window.imgsfix.isEncryptedOfficeBuffer && window.imgsfix.isEncryptedOfficeBuffer(uint8)) {
          showEncryptedDocNotice(file.name);
          continue;
        }

        if (hasOle2LegacyDocSignature(uint8)) {
          showLegacyDocNotice(file.name);
          continue;
        }

        var blocks = [];
        var imageStore = [];

        if (ext === 'docx') {
          if (!hasZipSignature(uint8)) {
            showToast(tr('pwt_err_corrupt_docx', 'Invalid .docx file: ') + file.name, 'err');
            continue;
          }
          var mmRes;
          try {
            mmRes = await mammoth.convertToHtml(
              { arrayBuffer: buf },
              {
                convertImage: mammoth.images.imgElement(function (image) {
                  return image.read('base64').then(function (b64) {
                    var ct = String(image.contentType || 'image/png').toLowerCase();
                    if (!/^image\/(png|jpeg|jpg|gif|webp|svg\+xml)$/i.test(ct)) {
                      return { src: '' };
                    }
                    return { src: 'data:' + ct + ';base64,' + b64 };
                  });
                })
              }
            );
          } catch (mmErr) {
            if (mmErr && /password|encrypt|encrypted/i.test(String(mmErr.message || ''))) {
              showEncryptedDocNotice(file.name);
            } else {
              showToast(tr('pwt_err_corrupt_docx', 'Invalid .docx file: ') + file.name, 'err');
            }
            continue;
          }
          blocks = await parseSanitizedHtmlToBlocks(mmRes.value || '', imageStore);
        } else if (ext === 'rtf') {
          blocks = parseRtfToBlocks(uint8);
        } else if (ext === 'html' || ext === 'htm') {
          if (looksBinaryBuffer(uint8)) {
            showToast(tr('pwt_err_binary', 'Binary content cannot be parsed as HTML text.'), 'err');
            continue;
          }
          var htmlStr = new TextDecoder('utf-8', { fatal: false }).decode(uint8);
          blocks = await parseSanitizedHtmlToBlocks(htmlStr, imageStore);
        } else if (ext === 'txt') {
          if (looksBinaryBuffer(uint8)) {
            showToast(tr('pwt_err_binary', 'Binary content cannot be parsed as plain text.'), 'err');
            continue;
          }
          var txtStr = new TextDecoder('utf-8', { fatal: false }).decode(uint8);
          blocks = parsePlainTextToBlocks(txtStr);
        }

        if (!blocks.length) {
          showToast(tr('pwt_err_empty_doc', 'No readable content found in: ') + file.name, 'err');
          for (var im = 0; im < imageStore.length; im++) {
            if (imageStore[im].objectUrl) URL.revokeObjectURL(imageStore[im].objectUrl);
          }
          continue;
        }

        var rec = {
          id: 'doc_' + (nextFileUid++),
          loadSeq: nextLoadSeq++,
          name: file.name,
          ext: ext,
          byteLength: file.size,
          blocks: blocks,
          images: imageStore,
          deletedPageNums: new Set(),
          pageOrder: null,
          defaultDir: getDocDefaultDir(blocks),
          palette: FILE_PALETTE[(state.files.length) % FILE_PALETTE.length]
        };
        fileArchive.set(rec.id, rec);
        state.files.push(rec);
        currentBytes += file.size;
        loadedAny = true;

        var docPgs = paginateDocumentBlocks(rec.blocks, getPageMetrics(), rec);
        rec.allPagesCount = docPgs.length;
        state.docPagesMap.set(rec.id, docPgs);

        if (state.files.length === 1 && dom.inpOutName && dom.inpOutName.value === 'converted-document') {
          dom.inpOutName.value = sanitizeFilename(file.name, 'converted-document');
          state.outName = dom.inpOutName.value;
        }
      }
      if (loadedAny) {
        pushHistorySnapshot();
        renderFileQueue();
        rebuildVisiblePages();
      }
    } catch (err) {
      showToast((err && err.message) ? err.message : tr('pwt_err_parse', 'Could not process document.'), 'err');
    } finally {
      setLoadingUi(false);
      state.isBusy = false;
      state.cancelFlag = false;
      if (dom.fileInput) dom.fileInput.value = '';
      renderFileQueue();
      updateWorkspaceControls();
    }
  }

  /* ----- In-Memory Sample .DOCX Document Generator ----- */
  async function loadSampleWordFile() {
    if (state.isBusy) return;
    try {
      var ar = isAr();
      var alignDir = ar ? AlignmentType.RIGHT : AlignmentType.LEFT;

      function makePara(text, opts) {
        var o = opts || {};
        return new Paragraph({
          heading: o.heading,
          bidirectional: ar,
          alignment: alignDir,
          bullet: o.bullet ? { level: 0 } : undefined,
          spacing: { before: o.before || 0, after: o.after || 140 },
          children: [
            new TextRun({
              text: text,
              bold: Boolean(o.bold),
              rightToLeft: ar
            })
          ]
        });
      }

      function makeCell(text, isHdr) {
        return new TableCell({
          width: { size: 33, type: WidthType.PERCENTAGE },
          children: [
            new Paragraph({
              bidirectional: ar,
              alignment: alignDir,
              children: [
                new TextRun({
                  text: text,
                  bold: Boolean(isHdr),
                  rightToLeft: ar
                })
              ]
            })
          ]
        });
      }

      var tblRowsData = ar
        ? [
            ['المرحلة', 'الموعد المستهدف', 'الحالة'],
            ['مراجعة المتطلبات', '١٥ يناير', 'مكتمل'],
            ['إطلاق النسخة التجريبية', '٢٨ يناير', 'قيد التنفيذ'],
            ['التسليم النهائي', '١٠ فبراير', 'مجدول']
          ]
        : [
            ['Milestone', 'Target Date', 'Status'],
            ['Requirements Sign-off', 'Jan 15', 'Completed'],
            ['Client Review Draft', 'Jan 28', 'In Progress'],
            ['Final PDF Handover', 'Feb 10', 'Scheduled']
          ];

      var doc = new Document({
        sections: [{
          children: [
            makePara(ar ? 'تقرير متابعة المشروع — ملف تجريبي' : 'Quarterly Project Summary — Sample Document', {
              heading: HeadingLevel.HEADING_1,
              bold: true,
              after: 180
            }),
            makePara(ar
              ? 'هذا المستند التجريبي جاهز لاختبار التحويل إلى PDF مباشرة داخل متصفحك. يمكنك تغيير مقاس الورق أو الهوامش أو الخط، أو حذف أي صفحة غير مطلوبة قبل التنزيل.'
              : 'This ready-to-test Word (.docx) document helps you explore live PDF pagination, paper sizes, margins, font selection, and single-page deletion right inside your browser.'),
            makePara(ar ? 'أبرز المخرجات والخطوات' : 'Key Deliverables & Highlights', {
              heading: HeadingLevel.HEADING_2,
              bold: true,
              before: 180,
              after: 120
            }),
            makePara(ar ? 'تنسيق تلقائي للعناوين والفقرات باللغتين العربية والإنجليزية' : 'Automatic heading hierarchy with crisp bilingual RTL and LTR flow', { bullet: true }),
            makePara(ar ? 'معاينة فورية للصفحات مع إمكانية حذف أي صفحة قبل الحفظ' : 'Instant page-by-page preview with undoable page deletion before export', { bullet: true }),
            makePara(ar ? 'جدول منظم لمواعيد التسليم والحالة الحالية للمشروع' : 'Structured milestone table preserving columns and headers in the output PDF', { bullet: true }),
            makePara(ar ? 'جدول المواعيد والتسليم' : 'Delivery Schedule Overview', {
              heading: HeadingLevel.HEADING_2,
              bold: true,
              before: 200,
              after: 120
            }),
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: tblRowsData.map(function (r, idx) {
                return new TableRow({
                  children: r.map(function (cellTxt) {
                    return makeCell(cellTxt, idx === 0);
                  })
                });
              })
            })
          ]
        }]
      });

      var blob = await Packer.toBlob(doc);
      var fname = ar ? 'ملف-تجريبي-تقرير-المشروع.docx' : 'sample-project-report.docx';
      var sampleFile = new File([blob], fname, {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });
      await addDocumentFiles([sampleFile]);
      updateWorkspaceControls();
      showToast(tr('pwt_toast_sample', 'Sample Word document loaded!'), 'ok');
    } catch (_err) {
      showToast(tr('pwt_err_parse', 'Could not process document.'), 'err');
    }
  }

  /* ----- Export Download Orchestrator (Merge 1 PDF vs ZIP Archive) ----- */
  function triggerBlobDownload(bytes, filename, mimeType) {
    var blob = new Blob([bytes], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
  }

  function setExportProgressUi(active, pct, label) {
    if (dom.progressBox) dom.progressBox.classList.toggle('hide', !active);
    if (!active) {
      if (dom.progressFill) dom.progressFill.style.width = '0%';
      return;
    }
    if (dom.progressFill) dom.progressFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (label && dom.progressText) dom.progressText.textContent = label;
  }

  async function handleExport() {
    if (!state.files.length || state.isBusy) return;
    state.isBusy = true;
    state.cancelFlag = false;
    updateWorkspaceControls();

    var metrics = getPageMetrics();
    var isZip = state.files.length > 1 && state.batchMode === 'zip';
    var rawOutName = dom.inpOutName ? dom.inpOutName.value : state.outName;
    var safeBase = sanitizeFilename(rawOutName, 'converted-document');

    try {
      if (!isZip) {
        // Combine all remaining documents in queue order into 1 PDF
        var combinedPages = [];
        for (var i = 0; i < state.files.length; i++) {
          var pgs = state.docPagesMap.get(state.files[i].id) || [];
          for (var p = 0; p < pgs.length; p++) combinedPages.push(pgs[p]);
        }
        if (!combinedPages.length) {
          showToast(tr('pwt_err_all_deleted', 'All preview pages were deleted. Restore or undo a page before exporting.'), 'err');
          return;
        }

        var progCb = function (cur, tot) {
          var pct = Math.round((cur / Math.max(1, tot)) * 100);
          var lbl = tr('pmk_rendering_page', 'Exporting page') + ' ' + cur + ' / ' + tot;
          setExportProgressUi(true, pct, lbl);
        };

        setExportProgressUi(true, 5, tr('pwt_building_pdf', 'Building PDF...'));
        var res = state.exportMode === 'visual'
          ? await exportPagesToVisualPdf(combinedPages, metrics, { continuousNums: true, onProgress: progCb })
          : await exportPagesToVectorPdf(combinedPages, metrics, { continuousNums: true, onProgress: progCb });

        if (!res.cancelled && res.bytes) {
          triggerBlobDownload(res.bytes, safeBase + '.pdf', 'application/pdf');
          showToast(tr('pmk_export_ok', 'PDF created and downloaded locally.'), 'ok');
        }
      } else {
        // Individual PDFs bundled in ZIP
        var zip = new JSZip();
        var usedNames = new Set();
        var exportedDocs = 0;

        for (var d = 0; d < state.files.length; d++) {
          if (state.cancelFlag) break;
          var docRec = state.files[d];
          var docPages = state.docPagesMap.get(docRec.id) || [];
          if (!docPages.length) continue;
          var docBase = sanitizeFilename(docRec.name, 'document-' + (d + 1));
          var entryName = docBase + '.pdf';
          var suffixNum = 2;
          while (usedNames.has(entryName)) {
            entryName = docBase + '-' + suffixNum + '.pdf';
            suffixNum++;
          }
          usedNames.add(entryName);

          var pctDoc = Math.round(((d + 0.5) / state.files.length) * 90);
          setExportProgressUi(true, pctDoc, docRec.name + ' (' + (d + 1) + '/' + state.files.length + ')');

          var docRes = state.exportMode === 'visual'
            ? await exportPagesToVisualPdf(docPages, metrics, { continuousNums: false })
            : await exportPagesToVectorPdf(docPages, metrics, { continuousNums: false });

          if (docRes.cancelled) break;
          if (docRes.bytes) {
            zip.file(entryName, docRes.bytes);
            exportedDocs++;
          }
        }

        if (!state.cancelFlag) {
          if (exportedDocs === 0) {
            showToast(tr('pwt_err_all_deleted', 'All preview pages were deleted. Restore or undo a page before exporting.'), 'err');
            return;
          }
          setExportProgressUi(true, 96, tr('pxa_zip_building', 'Packing ZIP archive...'));
          var zipBytes = await zip.generateAsync({ type: 'uint8array' });
          triggerBlobDownload(zipBytes, safeBase + '.zip', 'application/zip');
          showToast(tr('pwt_zip_ok', 'PDF ZIP archive downloaded locally!'), 'ok');
        }
      }
    } catch (err) {
      showToast((err && err.message) ? err.message : tr('pdf_ms_export_err', 'Failed to export PDF.'), 'err');
    } finally {
      setExportProgressUi(false, 0, '');
      state.isBusy = false;
      state.cancelFlag = false;
      updateWorkspaceControls();
    }
  }

  /* ----- Full-Screen 500% Magnifying Zoom Modal + Wheel Zoom ----- */
  function openPreviewModal(pageIdx) {
    if (!state.pages.length || !dom.previewModal) return;
    state.modalOpen = true;
    state.modalPageIdx = Math.max(0, Math.min(state.pages.length - 1, pageIdx));
    state.modalScale = 1;
    dom.previewModal.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    renderModalPage();
  }

  function closePreviewModal() {
    if (!dom.previewModal) return;
    state.modalOpen = false;
    dom.previewModal.classList.remove('is-open');
    document.body.style.overflow = '';
    zeroCanvas(dom.modalCanvas);
  }

  function applyModalZoomTransform() {
    if (!dom.modalStage || !dom.modalBody) return;
    var metrics = getPageMetrics();
    var bodyH = Math.max(240, dom.modalBody.clientHeight - 24);
    var bodyW = Math.max(240, dom.modalBody.clientWidth - 24);
    var fitRatio = Math.min(bodyW / metrics.pxW, bodyH / metrics.pxH);
    var baseW = metrics.pxW * fitRatio;
    var baseH = metrics.pxH * fitRatio;

    dom.modalStage.classList.toggle('is-detail-zoom', state.modalScale > 1.02);
    dom.modalStage.style.width = Math.round(baseW * state.modalScale) + 'px';
    dom.modalStage.style.height = Math.round(baseH * state.modalScale) + 'px';
    dom.modalStage.style.setProperty('--page-ar', (metrics.pxW / metrics.pxH).toFixed(4));
  }

  function renderModalPage() {
    if (!state.modalOpen || !dom.modalCanvas || !state.pages.length) return;
    var pm = state.pages[state.modalPageIdx];
    applyModalZoomTransform();
    var renderScale = Math.min(3.5, Math.max(1.5, state.modalScale * 1.4));
    renderPageToCanvas(pm, dom.modalCanvas, renderScale);

    if (dom.modalCounter) {
      dom.modalCounter.textContent = (state.modalPageIdx + 1) + ' / ' + state.pages.length + ' (' + Math.round(state.modalScale * 100) + '%)';
    }
    if (dom.modalTitle) {
      dom.modalTitle.textContent = pm.fileName + ' — ' + pm.pageNum + '/' + pm.totalPages;
    }
    if (dom.btnModalPrev) dom.btnModalPrev.disabled = state.modalPageIdx <= 0;
    if (dom.btnModalNext) dom.btnModalNext.disabled = state.modalPageIdx >= state.pages.length - 1;
  }

  function setModalZoom(nextScale, clientX, clientY) {
    var clamped = Math.max(0.75, Math.min(5.0, nextScale));
    if (Math.abs(clamped - state.modalScale) < 0.01) return;
    var prevScale = state.modalScale;
    state.modalScale = clamped;

    if (dom.modalBody && clientX !== undefined && clientY !== undefined) {
      var rect = dom.modalBody.getBoundingClientRect();
      var relX = (clientX - rect.left) + dom.modalBody.scrollLeft;
      var relY = (clientY - rect.top) + dom.modalBody.scrollTop;
      var ratio = clamped / prevScale;
      applyModalZoomTransform();
      dom.modalBody.scrollLeft = Math.max(0, relX * ratio - (clientX - rect.left));
      dom.modalBody.scrollTop = Math.max(0, relY * ratio - (clientY - rect.top));
    }
    renderModalPage();
  }

  /* ----- Font Picker Population & UI Event Wiring ----- */
  function buildFontDropdown() {
    if (!dom.fontDropdown) return;
    while (dom.fontDropdown.firstChild) dom.fontDropdown.removeChild(dom.fontDropdown.firstChild);

    function addOption(fObj) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pwt-font-opt' + (state.fontId === fObj.id ? ' is-active' : '');
      btn.setAttribute('role', 'option');
      btn.dataset.fontId = fObj.id;

      var lbl = document.createElement('span');
      lbl.style.fontFamily = fObj.css;
      lbl.textContent = fObj.id === 'default' ? tr('pwt_font_default', 'Clean Default Document Font') : fObj.label;

      var samp = document.createElement('span');
      samp.style.fontFamily = fObj.css;
      samp.style.opacity = '0.7';
      samp.textContent = fObj.sample;

      btn.appendChild(lbl);
      btn.appendChild(samp);
      btn.addEventListener('click', function () {
        state.fontId = fObj.id;
        if (dom.fontLabel) {
          dom.fontLabel.textContent = fObj.id === 'default' ? tr('pwt_font_default', 'Clean Default Document Font') : fObj.label;
        }
        dom.fontDropdown.classList.add('hide');
        if (dom.btnFontTrigger) dom.btnFontTrigger.setAttribute('aria-expanded', 'false');
        buildFontDropdown();
        repaginateAllDocuments();
      });
      dom.fontDropdown.appendChild(btn);
    }

    addOption(DEFAULT_FONT);

    var arGrp = document.createElement('div');
    arGrp.className = 'pwt-font-grp-lbl';
    arGrp.textContent = isAr() ? 'خطوط عربية (12)' : 'Arabic Fonts (12)';
    dom.fontDropdown.appendChild(arGrp);
    for (var i = 0; i < FONT_LIBRARY.length; i++) {
      if (FONT_LIBRARY[i].group === 'ar') addOption(FONT_LIBRARY[i]);
    }

    var enGrp = document.createElement('div');
    enGrp.className = 'pwt-font-grp-lbl';
    enGrp.textContent = isAr() ? 'خطوط إنجليزية (12)' : 'English Fonts (12)';
    dom.fontDropdown.appendChild(enGrp);
    for (var j = 0; j < FONT_LIBRARY.length; j++) {
      if (FONT_LIBRARY[j].group === 'en') addOption(FONT_LIBRARY[j]);
    }
  }

  function bindSegmentedGroup(container, attrName, onSelect) {
    if (!container) return;
    container.addEventListener('click', function (e) {
      var btn = e.target.closest('button[' + attrName + ']');
      if (!btn || state.isBusy) return;
      var val = btn.getAttribute(attrName);
      var all = container.querySelectorAll('button[' + attrName + ']');
      for (var i = 0; i < all.length; i++) {
        all[i].classList.toggle('is-active', all[i] === btn);
      }
      onSelect(val);
    });
  }

  function wireEvents() {
    var openPicker = function () {
      if (!state.isBusy && dom.fileInput) dom.fileInput.click();
    };
    if (dom.btnAddFiles) dom.btnAddFiles.addEventListener('click', openPicker);
    if (dom.btnInlineAdd) dom.btnInlineAdd.addEventListener('click', openPicker);
    if (dom.btnMobAdd) dom.btnMobAdd.addEventListener('click', openPicker);
    if (dom.btnSampleDrop) {
      dom.btnSampleDrop.addEventListener('click', function (e) {
        e.stopPropagation();
        loadSampleWordFile();
      });
    }
    if (dom.btnSampleTop) {
      dom.btnSampleTop.addEventListener('click', loadSampleWordFile);
    }
    if (dom.btnUndo) dom.btnUndo.addEventListener('click', undoHistory);
    if (dom.btnMobUndo) dom.btnMobUndo.addEventListener('click', undoHistory);
    if (dom.btnRedo) dom.btnRedo.addEventListener('click', redoHistory);
    if (dom.btnRestore) dom.btnRestore.addEventListener('click', restoreAllDeletedPages);
    if (dom.btnSelAll) dom.btnSelAll.addEventListener('click', selectAllPages);
    if (dom.btnSelOdd) dom.btnSelOdd.addEventListener('click', function () { selectOddOrEvenPages(true); });
    if (dom.btnSelEven) dom.btnSelEven.addEventListener('click', function () { selectOddOrEvenPages(false); });
    if (dom.btnDeselAll) dom.btnDeselAll.addEventListener('click', deselectAllPages);
    if (dom.btnDelSel) dom.btnDelSel.addEventListener('click', deleteSelectedPages);
    if (dom.btnDelOdd) dom.btnDelOdd.addEventListener('click', function () { deleteOddOrEvenPages(true); });
    if (dom.btnDelEven) dom.btnDelEven.addEventListener('click', function () { deleteOddOrEvenPages(false); });
    if (dom.btnReverseOrder) dom.btnReverseOrder.addEventListener('click', reversePagesOrder);
    if (dom.btnRestoreOrder) dom.btnRestoreOrder.addEventListener('click', restoreOriginalPagesOrder);
    if (dom.dropCard) {
      dom.dropCard.addEventListener('click', openPicker);
      dom.dropCard.addEventListener('keydown', function (e) {
        if (e.target !== dom.dropCard) return;
        if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); openPicker(); }
      });
    }
    if (dom.fileInput) {
      dom.fileInput.addEventListener('change', function () {
        if (dom.fileInput.files && dom.fileInput.files.length) addDocumentFiles(dom.fileInput.files);
      });
    }

    if (dom.stageDrop) {
      dom.stageDrop.addEventListener('dragover', function (e) {
        e.preventDefault();
        if (dom.dropCard) dom.dropCard.classList.add('is-drag');
      });
      dom.stageDrop.addEventListener('dragleave', function (e) {
        if (!dom.stageDrop.contains(e.relatedTarget) && dom.dropCard) {
          dom.dropCard.classList.remove('is-drag');
        }
      });
      dom.stageDrop.addEventListener('drop', function (e) {
        e.preventDefault();
        if (dom.dropCard) dom.dropCard.classList.remove('is-drag');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          addDocumentFiles(e.dataTransfer.files);
        }
      });
    }

    if (dom.btnCloseNotice && dom.docNotice) {
      dom.btnCloseNotice.addEventListener('click', function () {
        dom.docNotice.classList.add('hide');
      });
    }

    if (dom.btnClearAll) dom.btnClearAll.addEventListener('click', clearAllWorkspace);
    if (dom.btnCancel) dom.btnCancel.addEventListener('click', function () { state.cancelFlag = true; });
    if (dom.btnStageCancel) dom.btnStageCancel.addEventListener('click', function () { state.cancelFlag = true; });

    bindSegmentedGroup(dom.viewSwitch, 'data-view', function (v) {
      state.viewMode = v === 'breaks' ? 'breaks' : 'grid';
      if (state.viewMode === 'breaks') renderBreakEditorView();
      updateWorkspaceControls();
    });
    bindSegmentedGroup(dom.zoomSwitch, 'data-zoom', function (v) {
      state.thumbZoom = v;
      renderSheetGallery();
    });
    bindSegmentedGroup(dom.paperSwitch, 'data-pwt-size', function (v) {
      state.paper = v;
      syncCustomSizeInputs();
      repaginateAllDocuments();
    });

    var customRepaginateTimer = null;
    function scheduleCustomRepaginate(immediate) {
      if (customRepaginateTimer) clearTimeout(customRepaginateTimer);
      if (immediate) {
        repaginateAllDocuments();
        return;
      }
      customRepaginateTimer = setTimeout(function () {
        customRepaginateTimer = null;
        repaginateAllDocuments();
      }, 180);
    }

    function applyCustomDimensions(commitInputs) {
      if (dom.inpCustomW) {
        var rawW = Number(dom.inpCustomW.value);
        if (Number.isFinite(rawW) && rawW > 0) {
          state.customW = clampUnitValue(rawW, state.customUnit);
          if (commitInputs) dom.inpCustomW.value = String(state.customW);
        } else if (commitInputs) {
          dom.inpCustomW.value = String(state.customW);
        }
      }
      if (dom.inpCustomH) {
        var rawH = Number(dom.inpCustomH.value);
        if (Number.isFinite(rawH) && rawH > 0) {
          state.customH = clampUnitValue(rawH, state.customUnit);
          if (commitInputs) dom.inpCustomH.value = String(state.customH);
        } else if (commitInputs) {
          dom.inpCustomH.value = String(state.customH);
        }
      }
      if (state.paper === 'custom') scheduleCustomRepaginate(Boolean(commitInputs));
    }

    if (dom.inpCustomW) {
      dom.inpCustomW.addEventListener('input', function () { applyCustomDimensions(false); });
      dom.inpCustomW.addEventListener('change', function () { applyCustomDimensions(true); });
    }
    if (dom.inpCustomH) {
      dom.inpCustomH.addEventListener('input', function () { applyCustomDimensions(false); });
      dom.inpCustomH.addEventListener('change', function () { applyCustomDimensions(true); });
    }
    if (dom.selCustomUnit) {
      dom.selCustomUnit.addEventListener('change', function () {
        var prevUnit = state.customUnit;
        var nextUnit = dom.selCustomUnit.value;
        if (!CUSTOM_UNIT_MM[nextUnit]) nextUnit = 'mm';
        if (prevUnit !== nextUnit) {
          var factor = (CUSTOM_UNIT_MM[prevUnit] || 1) / CUSTOM_UNIT_MM[nextUnit];
          state.customUnit = nextUnit;
          state.customW = clampUnitValue(state.customW * factor, nextUnit);
          state.customH = clampUnitValue(state.customH * factor, nextUnit);
          syncCustomSizeInputs();
          if (state.paper === 'custom') repaginateAllDocuments();
        }
      });
    }
    bindSegmentedGroup(dom.orientSwitch, 'data-pwt-orient', function (v) {
      state.orient = v;
      repaginateAllDocuments();
    });
    bindSegmentedGroup(dom.marginSwitch, 'data-pwt-margin', function (v) {
      state.margin = v;
      repaginateAllDocuments();
    });
    bindSegmentedGroup(dom.dirSwitch, 'data-pwt-dir', function (v) {
      state.dir = v;
      repaginateAllDocuments();
    });
    bindSegmentedGroup(dom.modeSwitch, 'data-pwt-mode', function (v) {
      state.exportMode = v;
    });
    bindSegmentedGroup(dom.batchSwitch, 'data-pwt-batch', function (v) {
      state.batchMode = v;
      updateWorkspaceControls();
    });

    if (dom.btnFontTrigger && dom.fontDropdown) {
      dom.btnFontTrigger.addEventListener('click', function (e) {
        e.stopPropagation();
        var open = dom.fontDropdown.classList.toggle('hide') === false;
        dom.btnFontTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      document.addEventListener('click', function (e) {
        if (dom.fontWrap && !dom.fontWrap.contains(e.target)) {
          dom.fontDropdown.classList.add('hide');
          dom.btnFontTrigger.setAttribute('aria-expanded', 'false');
        }
      });
    }

    if (dom.rngFontSize) {
      dom.rngFontSize.addEventListener('input', function () {
        state.fontSize = Math.max(11, Math.min(20, Number(dom.rngFontSize.value) || 15));
        if (dom.fontSizeVal) dom.fontSizeVal.textContent = state.fontSize + ' px';
        repaginateAllDocuments();
      });
    }

    if (dom.inpHeader) {
      dom.inpHeader.addEventListener('input', function () {
        state.headerText = dom.inpHeader.value || '';
        if (dom.btnClearHeader) dom.btnClearHeader.classList.toggle('hide', !state.headerText);
        repaginateAllDocuments();
      });
    }
    if (dom.btnClearHeader && dom.inpHeader) {
      dom.btnClearHeader.addEventListener('click', function () {
        dom.inpHeader.value = '';
        state.headerText = '';
        dom.btnClearHeader.classList.add('hide');
        repaginateAllDocuments();
      });
    }

    if (dom.chkPageNumbers) {
      dom.chkPageNumbers.addEventListener('change', function () {
        state.pageNums = Boolean(dom.chkPageNumbers.checked);
        repaginateAllDocuments();
      });
    }

    if (dom.inpOutName) {
      dom.inpOutName.addEventListener('input', function () {
        state.outName = dom.inpOutName.value;
      });
    }

    if (dom.btnExport) dom.btnExport.addEventListener('click', handleExport);
    if (dom.btnMobExport) dom.btnMobExport.addEventListener('click', handleExport);
    if (dom.btnTopMobExport) dom.btnTopMobExport.addEventListener('click', handleExport);

    // Mobile sheet dock toggle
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

    // Modal Controls & Mouse Wheel Zoom
    if (dom.btnModalClose) dom.btnModalClose.addEventListener('click', closePreviewModal);
    if (dom.previewModal) {
      dom.previewModal.addEventListener('click', function (e) {
        if (e.target === dom.previewModal) closePreviewModal();
      });
    }
    if (dom.btnModalZoomIn) {
      dom.btnModalZoomIn.addEventListener('click', function () { setModalZoom(state.modalScale + 0.35); });
    }
    if (dom.btnModalZoomOut) {
      dom.btnModalZoomOut.addEventListener('click', function () { setModalZoom(state.modalScale - 0.35); });
    }
    if (dom.btnModalZoomFit) {
      dom.btnModalZoomFit.addEventListener('click', function () { setModalZoom(1); });
    }
    if (dom.btnModalPrev) {
      dom.btnModalPrev.addEventListener('click', function () {
        if (state.modalPageIdx > 0) {
          state.modalPageIdx--;
          renderModalPage();
        }
      });
    }
    if (dom.btnModalNext) {
      dom.btnModalNext.addEventListener('click', function () {
        if (state.modalPageIdx < state.pages.length - 1) {
          state.modalPageIdx++;
          renderModalPage();
        }
      });
    }
    if (dom.modalBody) {
      dom.modalBody.addEventListener('wheel', function (e) {
        if (!state.modalOpen) return;
        e.preventDefault();
        var delta = e.deltaY < 0 ? 0.25 : -0.25;
        setModalZoom(state.modalScale + delta, e.clientX, e.clientY);
      }, { passive: false });
    }

    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
      var inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable);

      if (state.modalOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          closePreviewModal();
        } else if (e.code === 'ArrowLeft' && state.modalPageIdx > 0) {
          e.preventDefault();
          state.modalPageIdx--;
          renderModalPage();
        } else if (e.code === 'ArrowRight' && state.modalPageIdx < state.pages.length - 1) {
          e.preventDefault();
          state.modalPageIdx++;
          renderModalPage();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        if (state.files.length > 0 && !state.isBusy) {
          e.preventDefault();
          handleExport();
        }
        return;
      }
      if (inInput) return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !e.shiftKey) {
        e.preventDefault();
        undoHistory();
      } else if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey))) {
        e.preventDefault();
        redoHistory();
      }
    });

    window.addEventListener('beforeunload', function () {
      fileArchive.forEach(function (rec) {
        releaseFileResources(rec);
      });
      zeroCanvas(measureCanvas);
      zeroCanvas(dom.modalCanvas);
    });
  }

  function init() {
    cacheDom();
    syncCustomSizeInputs();
    buildFontDropdown();
    wireEvents();
    document.addEventListener('imgsfix:langchange', function () {
      buildFontDropdown();
      renderFileQueue();
      renderDocFilterStrip();
      if (state.viewMode === 'breaks') renderBreakEditorView();
      updateWorkspaceControls();
    });
    renderFileQueue();
    updateWorkspaceControls();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
