import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';

(function () {
  'use strict';

  var MAX_TOTAL_BYTES = 100 * 1024 * 1024;
  var MAX_CANVAS_DIM = 12000;
  var MAX_CANVAS_PIXELS = 64000000;
  var MAX_IMG_PIXELS = 64000000;
  var MAX_HISTORY = 40;
  var EMU_PER_PT = 12700;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var SLIDE_FONT_FAMILY = '"Cairo", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  var TRASH_ICON_PATHS = [
    'M3 6h18',
    'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
    'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'
  ];

  var FILE_PALETTE = [
    { dot: '#ea580c', fg: '#c2410c', bg: 'rgba(234, 88, 12, 0.13)' },
    { dot: '#2563eb', fg: '#1d4ed8', bg: 'rgba(37, 99, 235, 0.13)' },
    { dot: '#0d9488', fg: '#0f766e', bg: 'rgba(13, 148, 136, 0.13)' },
    { dot: '#7c3aed', fg: '#6d28d9', bg: 'rgba(124, 58, 237, 0.13)' },
    { dot: '#d97706', fg: '#b45309', bg: 'rgba(217, 119, 6, 0.14)' },
    { dot: '#e11d48', fg: '#be123c', bg: 'rgba(225, 29, 72, 0.13)' }
  ];

  /* Base dimensions in points (Landscape values; portrait swaps W/H) */
  var PAPER_SIZES = {
    '16x9': { ptW: 960, ptH: 540 },
    a4: { ptW: 841.89, ptH: 595.28 },
    letter: { ptW: 792, ptH: 612 },
    a3: { ptW: 1190.55, ptH: 841.89 },
    a5: { ptW: 595.28, ptH: 419.53 }
  };

  var DEFAULT_THEME = {
    dk1: '#0f172a',
    lt1: '#ffffff',
    dk2: '#1e293b',
    lt2: '#f1f5f9',
    tx1: '#0f172a',
    bg1: '#ffffff',
    tx2: '#334155',
    bg2: '#e2e8f0',
    accent1: '#1a5fff',
    accent2: '#ea580c',
    accent3: '#059669',
    accent4: '#7c3aed',
    accent5: '#0284c7',
    accent6: '#d97706',
    hlink: '#2563eb',
    folHlink: '#7c3aed'
  };

  /* ----- Helpers & Security Utilities ----- */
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

  function sanitizeFilename(raw, fallback) {
    var base = String(raw || fallback || 'presentation-slides')
      .replace(/\.(pdf|zip|pptx|ppsx|ppt)$/i, '')
      .replace(/[/\\:*?"<>|\x00-\x1F]+/g, '_')
      .replace(/^\.+|\.+$/g, '')
      .trim();
    if (base.length > 80) base = base.slice(0, 80).trim();
    return base || fallback || 'presentation-slides';
  }

  function clampCanvasSize(w, h) {
    var sw = Math.max(1, Math.round(w));
    var sh = Math.max(1, Math.round(h));
    if (sw > MAX_CANVAS_DIM || sh > MAX_CANVAS_DIM || sw * sh > MAX_CANVAS_PIXELS) {
      var r = Math.min(
        MAX_CANVAS_DIM / sw,
        MAX_CANVAS_DIM / sh,
        Math.sqrt(MAX_CANVAS_PIXELS / (sw * sh))
      );
      sw = Math.max(1, Math.floor(sw * r));
      sh = Math.max(1, Math.floor(sh * r));
    }
    return { w: sw, h: sh };
  }

  function zeroCanvas(cv) {
    if (!cv) return;
    try {
      var ctx = cv.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, cv.width, cv.height);
      cv.width = 1;
      cv.height = 1;
      cv.width = 0;
      cv.height = 0;
    } catch (_) {}
  }

  function yieldUi() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  function hasArabic(str) {
    return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(String(str || ''));
  }

  function sanitizeSvgMarkup(rawSvg) {
    try {
      var parser = new DOMParser();
      var doc = parser.parseFromString(String(rawSvg || ''), 'image/svg+xml');
      if (!doc || !doc.documentElement || doc.documentElement.tagName.toLowerCase() === 'parsererror') {
        return null;
      }
      var dangerousTags = ['script', 'iframe', 'object', 'embed', 'foreignobject'];
      for (var t = 0; t < dangerousTags.length; t++) {
        var nodes = doc.getElementsByTagName(dangerousTags[t]);
        while (nodes.length > 0) {
          if (nodes[0].parentNode) nodes[0].parentNode.removeChild(nodes[0]);
          else break;
        }
      }
      var all = doc.getElementsByTagName('*');
      for (var i = all.length - 1; i >= 0; i--) {
        var el = all[i];
        if (el.tagName && el.tagName.toLowerCase() === 'style') {
          var cssTxt = el.textContent || '';
          cssTxt = cssTxt
            .replace(/url\s*\([^)]*\)/gi, 'none')
            .replace(/@import[^;]*;?/gi, '')
            .replace(/javascript\s*:/gi, '');
          el.textContent = cssTxt;
        }
        var attrs = Array.prototype.slice.call(el.attributes || []);
        for (var a = 0; a < attrs.length; a++) {
          var name = attrs[a].name.toLowerCase();
          var val = String(attrs[a].value || '');
          if (name.indexOf('on') === 0) {
            el.removeAttribute(attrs[a].name);
          } else if (name === 'href' || name === 'xlink:href' || name === 'src') {
            if (/^\s*(javascript:|vbscript:|data:text\/html|https?:|\/\/)/i.test(val) || /https?:/i.test(val)) {
              el.removeAttribute(attrs[a].name);
            }
          } else if (/url\s*\(|javascript\s*:|https?:\/\//i.test(val)) {
            el.removeAttribute(attrs[a].name);
          }
        }
      }
      var ser = new XMLSerializer();
      return ser.serializeToString(doc.documentElement);
    } catch (_) {
      return null;
    }
  }

  function decodeBlobImage(blob) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth || img.width || 0;
        var h = img.naturalHeight || img.height || 0;
        if (!w || !h || w > MAX_CANVAS_DIM || h > MAX_CANVAS_DIM || w * h > MAX_IMG_PIXELS) {
          resolve(null);
          return;
        }
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  }

  function createIconSvg(paths, size) {
    var s = document.createElementNS(SVG_NS, 'svg');
    s.setAttribute('width', String(size || 14));
    s.setAttribute('height', String(size || 14));
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2.1');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < paths.length; i++) {
      var p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', paths[i]);
      s.appendChild(p);
    }
    return s;
  }

  /* ----- Color Math & OOXML Helpers ----- */
  function parseHexColor(hex) {
    var clean = String(hex || '').replace('#', '').trim();
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }

  function rgbToHex(r, g, b) {
    function c(v) {
      var n = Math.max(0, Math.min(255, Math.round(v)));
      var h = n.toString(16);
      return h.length < 2 ? '0' + h : h;
    }
    return '#' + c(r) + c(g) + c(b);
  }

  function colorLuminance(hex) {
    var c = parseHexColor(hex);
    if (!c) return 1;
    return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
  }

  function applyColorTransforms(hex, node) {
    var rgb = parseHexColor(hex);
    if (!rgb || !node) return { color: hex, alpha: 1 };
    var alpha = 1;
    var kids = node.children || [];
    for (var i = 0; i < kids.length; i++) {
      var ln = kids[i].localName;
      var valAttr = kids[i].getAttribute('val');
      if (!valAttr) continue;
      var v = parseInt(valAttr, 10) / 100000;
      if (ln === 'alpha') {
        alpha = Math.max(0, Math.min(1, v));
      } else if (ln === 'tint') {
        rgb.r = rgb.r + (255 - rgb.r) * v;
        rgb.g = rgb.g + (255 - rgb.g) * v;
        rgb.b = rgb.b + (255 - rgb.b) * v;
      } else if (ln === 'shade') {
        rgb.r = rgb.r * v;
        rgb.g = rgb.g * v;
        rgb.b = rgb.b * v;
      } else if (ln === 'lumMod') {
        rgb.r = rgb.r * v;
        rgb.g = rgb.g * v;
        rgb.b = rgb.b * v;
      } else if (ln === 'lumOff') {
        rgb.r = Math.min(255, rgb.r + 255 * v);
        rgb.g = Math.min(255, rgb.g + 255 * v);
        rgb.b = Math.min(255, rgb.b + 255 * v);
      }
    }
    return { color: rgbToHex(rgb.r, rgb.g, rgb.b), alpha: alpha };
  }

  function rgbaStr(hex, alpha) {
    var c = parseHexColor(hex);
    if (!c) return hex;
    if (alpha >= 0.999) return hex;
    return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + alpha.toFixed(3) + ')';
  }

  function directChildren(el, localName) {
    var out = [];
    if (!el || !el.children) return out;
    for (var i = 0; i < el.children.length; i++) {
      if (!localName || el.children[i].localName === localName) {
        out.push(el.children[i]);
      }
    }
    return out;
  }

  function firstDirectChild(el, localName) {
    if (!el || !el.children) return null;
    for (var i = 0; i < el.children.length; i++) {
      if (el.children[i].localName === localName) return el.children[i];
    }
    return null;
  }

  function resolveColorFromFill(fillNode, themeColors) {
    if (!fillNode) return null;
    var srgb = firstDirectChild(fillNode, 'srgbClr');
    if (srgb) {
      var rawHex = '#' + (srgb.getAttribute('val') || '000000');
      return applyColorTransforms(rawHex, srgb);
    }
    var scheme = firstDirectChild(fillNode, 'schemeClr');
    if (scheme) {
      var key = scheme.getAttribute('val') || 'tx1';
      var baseHex = themeColors[key] || DEFAULT_THEME[key] || '#0f172a';
      return applyColorTransforms(baseHex, scheme);
    }
    var sys = firstDirectChild(fillNode, 'sysClr');
    if (sys) {
      var lastClr = sys.getAttribute('lastClr') || '000000';
      return applyColorTransforms('#' + lastClr, sys);
    }
    var prst = firstDirectChild(fillNode, 'prstClr');
    if (prst) {
      var pval = (prst.getAttribute('val') || '').toLowerCase();
      var named = pval === 'white' ? '#ffffff' : pval === 'black' ? '#000000' : pval === 'red' ? '#dc2626' : pval === 'blue' ? '#2563eb' : '#334155';
      return applyColorTransforms(named, prst);
    }
    return null;
  }

  function parseXfrm(xfrmNode) {
    if (!xfrmNode) return null;
    var off = firstDirectChild(xfrmNode, 'off');
    var ext = firstDirectChild(xfrmNode, 'ext');
    var chOff = firstDirectChild(xfrmNode, 'chOff');
    var chExt = firstDirectChild(xfrmNode, 'chExt');
    if (!off || !ext) return null;
    var rotRaw = parseInt(xfrmNode.getAttribute('rot') || '0', 10) || 0;
    return {
      x: parseFloat(off.getAttribute('x') || '0'),
      y: parseFloat(off.getAttribute('y') || '0'),
      w: parseFloat(ext.getAttribute('cx') || '0'),
      h: parseFloat(ext.getAttribute('cy') || '0'),
      chX: chOff ? parseFloat(chOff.getAttribute('x') || '0') : null,
      chY: chOff ? parseFloat(chOff.getAttribute('y') || '0') : null,
      chW: chExt ? parseFloat(chExt.getAttribute('cx') || '0') : null,
      chH: chExt ? parseFloat(chExt.getAttribute('cy') || '0') : null,
      rotDeg: rotRaw / 60000
    };
  }

  function resolveZipPath(baseDir, target) {
    if (!target) return '';
    if (target.charAt(0) === '/') return target.slice(1);
    var parts = baseDir ? baseDir.split('/').filter(Boolean) : [];
    var segs = target.split('/');
    for (var i = 0; i < segs.length; i++) {
      if (!segs[i] || segs[i] === '.') continue;
      if (segs[i] === '..') {
        if (parts.length > 0) parts.pop();
      } else {
        parts.push(segs[i]);
      }
    }
    return parts.join('/');
  }

  function dirOfPath(path) {
    var idx = String(path || '').lastIndexOf('/');
    return idx >= 0 ? path.slice(0, idx) : '';
  }

  function parseXmlStr(xmlStr) {
    if (!xmlStr) return null;
    var clean = String(xmlStr).replace(/^\uFEFF/, '');
    var doc = new DOMParser().parseFromString(clean, 'application/xml');
    if (!doc || !doc.documentElement || doc.getElementsByTagName('parsererror').length > 0) {
      return null;
    }
    return doc;
  }

  async function readZipXml(zip, path) {
    var entry = zip.file(path);
    if (!entry) return null;
    var text = await entry.async('string');
    return parseXmlStr(text);
  }

  async function readRelsMap(zip, partPath) {
    var dir = dirOfPath(partPath);
    var base = partPath.slice(dir ? dir.length + 1 : 0);
    var relPath = (dir ? dir + '/' : '') + '_rels/' + base + '.rels';
    var doc = await readZipXml(zip, relPath);
    var map = { byId: {}, byType: {} };
    if (!doc) return map;
    var rels = doc.getElementsByTagName('Relationship');
    for (var i = 0; i < rels.length; i++) {
      var id = rels[i].getAttribute('Id') || '';
      var type = rels[i].getAttribute('Type') || '';
      var target = rels[i].getAttribute('Target') || '';
      var mode = rels[i].getAttribute('TargetMode') || '';
      if (mode.toLowerCase() === 'external' || /^https?:/i.test(target)) continue;
      var resolved = resolveZipPath(dir, target);
      if (id) map.byId[id] = resolved;
      var shortType = type.split('/').pop();
      if (shortType && !map.byType[shortType]) map.byType[shortType] = resolved;
    }
    return map;
  }

  function parseThemeColors(themeDoc) {
    var colors = Object.assign({}, DEFAULT_THEME);
    if (!themeDoc) return colors;
    var clrSchemes = themeDoc.getElementsByTagNameNS('*', 'clrScheme');
    if (!clrSchemes.length) return colors;
    var scheme = clrSchemes[0];
    var kids = scheme.children || [];
    for (var i = 0; i < kids.length; i++) {
      var name = kids[i].localName;
      var srgb = firstDirectChild(kids[i], 'srgbClr');
      var sys = firstDirectChild(kids[i], 'sysClr');
      if (srgb && srgb.getAttribute('val')) {
        colors[name] = '#' + srgb.getAttribute('val');
      } else if (sys && sys.getAttribute('lastClr')) {
        colors[name] = '#' + sys.getAttribute('lastClr');
      }
    }
    colors.tx1 = colors.dk1;
    colors.bg1 = colors.lt1;
    colors.tx2 = colors.dk2;
    colors.bg2 = colors.lt2;
    return colors;
  }

  function parseBackgroundNode(cSld, themeColors, relsMap) {
    if (!cSld) return null;
    var bgNode = firstDirectChild(cSld, 'bg');
    if (!bgNode) return null;
    var bgPr = firstDirectChild(bgNode, 'bgPr');
    var bgRef = firstDirectChild(bgNode, 'bgRef');
    if (bgRef) {
      var refClr = resolveColorFromFill(bgRef, themeColors);
      if (refClr) return { type: 'solid', color: refClr.color, alpha: refClr.alpha };
    }
    if (!bgPr) return null;
    var solid = firstDirectChild(bgPr, 'solidFill');
    if (solid) {
      var c = resolveColorFromFill(solid, themeColors);
      if (c) return { type: 'solid', color: c.color, alpha: c.alpha };
    }
    var grad = firstDirectChild(bgPr, 'gradFill');
    if (grad) {
      var gsLst = firstDirectChild(grad, 'gsLst');
      var stops = [];
      if (gsLst) {
        var gs = directChildren(gsLst, 'gs');
        for (var i = 0; i < gs.length; i++) {
          var sc = resolveColorFromFill(gs[i], themeColors);
          if (sc) {
            stops.push({
              pos: (parseInt(gs[i].getAttribute('pos') || '0', 10) || 0) / 100000,
              color: sc.color,
              alpha: sc.alpha
            });
          }
        }
      }
      var lin = firstDirectChild(grad, 'lin');
      var ang = lin ? (parseInt(lin.getAttribute('ang') || '0', 10) || 0) / 60000 : 90;
      if (stops.length > 0) return { type: 'gradient', stops: stops, angle: ang };
    }
    var blipFill = firstDirectChild(bgPr, 'blipFill');
    if (blipFill && relsMap) {
      var blip = firstDirectChild(blipFill, 'blip');
      if (blip) {
        var rId = blip.getAttribute('r:embed') || blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
        if (rId && relsMap.byId[rId]) {
          return { type: 'image', mediaPath: relsMap.byId[rId] };
        }
      }
    }
    return null;
  }

  function parsePlaceholders(doc) {
    var byIdx = {};
    var byType = {};
    if (!doc) return { byIdx: byIdx, byType: byType };
    var spTree = doc.getElementsByTagNameNS('*', 'spTree')[0];
    if (!spTree) return { byIdx: byIdx, byType: byType };
    var sps = directChildren(spTree, 'sp');
    for (var i = 0; i < sps.length; i++) {
      var sp = sps[i];
      var nvSpPr = firstDirectChild(sp, 'nvSpPr');
      var nvPr = nvSpPr ? firstDirectChild(nvSpPr, 'nvPr') : null;
      var ph = nvPr ? firstDirectChild(nvPr, 'ph') : null;
      if (!ph) continue;
      var spPr = firstDirectChild(sp, 'spPr');
      var xfrm = spPr ? parseXfrm(firstDirectChild(spPr, 'xfrm')) : null;
      if (!xfrm) continue;
      var info = { xfrm: xfrm };
      var idx = ph.getAttribute('idx');
      var type = ph.getAttribute('type') || 'body';
      if (idx !== null && idx !== '') byIdx[idx] = info;
      if (!byType[type]) byType[type] = info;
    }
    return { byIdx: byIdx, byType: byType };
  }

  function parseTxBody(txBody, phType, themeColors, slideNum) {
    if (!txBody) return null;
    var bodyPr = firstDirectChild(txBody, 'bodyPr');
    var anchor = bodyPr ? (bodyPr.getAttribute('anchor') || 't') : 't';
    var lIns = bodyPr && bodyPr.hasAttribute('lIns') ? parseFloat(bodyPr.getAttribute('lIns')) : 91440;
    var rIns = bodyPr && bodyPr.hasAttribute('rIns') ? parseFloat(bodyPr.getAttribute('rIns')) : 91440;
    var tIns = bodyPr && bodyPr.hasAttribute('tIns') ? parseFloat(bodyPr.getAttribute('tIns')) : 45720;
    var bIns = bodyPr && bodyPr.hasAttribute('bIns') ? parseFloat(bodyPr.getAttribute('bIns')) : 45720;

    var defaultFontPt = phType === 'title' || phType === 'ctrTitle'
      ? 36
      : phType === 'subTitle'
      ? 20
      : phType === 'sldNum' || phType === 'ftr' || phType === 'dt'
      ? 11
      : 17;
    var defaultBold = phType === 'title' || phType === 'ctrTitle';
    var defaultAlign = phType === 'ctrTitle' || phType === 'subTitle' ? 'ctr' : 'l';

    var paras = directChildren(txBody, 'p');
    var outParas = [];
    for (var i = 0; i < paras.length; i++) {
      var p = paras[i];
      var pPr = firstDirectChild(p, 'pPr');
      var algn = pPr && pPr.getAttribute('algn') ? pPr.getAttribute('algn') : defaultAlign;
      var rtlAttr = pPr ? pPr.getAttribute('rtl') : null;
      var lvl = pPr && pPr.hasAttribute('lvl') ? (parseInt(pPr.getAttribute('lvl'), 10) || 0) : 0;
      var bullet = '';
      if (pPr) {
        if (firstDirectChild(pPr, 'buNone')) {
          bullet = '';
        } else {
          var buChar = firstDirectChild(pPr, 'buChar');
          var buAuto = firstDirectChild(pPr, 'buAutoNum');
          if (buChar && buChar.getAttribute('char')) {
            bullet = buChar.getAttribute('char');
          } else if (buAuto) {
            bullet = (i + 1) + '.';
          }
        }
      }
      var runs = [];
      var pKids = p.children || [];
      for (var k = 0; k < pKids.length; k++) {
        var child = pKids[k];
        var ln = child.localName;
        if (ln === 'r' || ln === 'fld') {
          var rPr = firstDirectChild(child, 'rPr');
          var tNode = firstDirectChild(child, 't');
          var txt = tNode ? (tNode.textContent || '') : '';
          if (ln === 'fld' && child.getAttribute('type') === 'slidenum') {
            txt = String(slideNum || '');
          }
          if (!txt) continue;
          var szRaw = rPr && rPr.getAttribute('sz') ? parseInt(rPr.getAttribute('sz'), 10) : 0;
          var fontPt = szRaw > 0 ? szRaw / 100 : Math.max(12, defaultFontPt - lvl * 2);
          var bold = rPr && rPr.hasAttribute('b') ? rPr.getAttribute('b') === '1' : defaultBold;
          var italic = rPr && rPr.hasAttribute('i') ? rPr.getAttribute('i') === '1' : false;
          var underline = rPr && rPr.getAttribute('u') ? rPr.getAttribute('u') !== 'none' : false;
          var runFill = rPr ? firstDirectChild(rPr, 'solidFill') : null;
          var clr = runFill ? resolveColorFromFill(runFill, themeColors) : null;
          runs.push({
            text: txt,
            fontPt: fontPt,
            bold: bold,
            italic: italic,
            underline: underline,
            color: clr ? clr.color : null,
            alpha: clr ? clr.alpha : 1
          });
        } else if (ln === 'br') {
          runs.push({ text: '\n', fontPt: defaultFontPt, bold: defaultBold, italic: false, underline: false, color: null, alpha: 1 });
        }
      }
      outParas.push({
        align: algn,
        rtl: rtlAttr === '1' ? true : rtlAttr === '0' ? false : null,
        lvl: lvl,
        bullet: bullet,
        runs: runs
      });
    }
    return {
      anchor: anchor,
      lIns: lIns,
      rIns: rIns,
      tIns: tIns,
      bIns: bIns,
      paragraphs: outParas
    };
  }

  function parseSpFillAndStroke(spPr, spStyle, themeColors) {
    var fill = null;
    if (spPr) {
      if (firstDirectChild(spPr, 'noFill')) {
        fill = null;
      } else {
        var solid = firstDirectChild(spPr, 'solidFill');
        if (solid) {
          var sc = resolveColorFromFill(solid, themeColors);
          if (sc) fill = { type: 'solid', color: sc.color, alpha: sc.alpha };
        } else {
          var grad = firstDirectChild(spPr, 'gradFill');
          if (grad) {
            var gsLst = firstDirectChild(grad, 'gsLst');
            var stops = [];
            if (gsLst) {
              var gs = directChildren(gsLst, 'gs');
              for (var i = 0; i < gs.length; i++) {
                var c = resolveColorFromFill(gs[i], themeColors);
                if (c) {
                  stops.push({
                    pos: (parseInt(gs[i].getAttribute('pos') || '0', 10) || 0) / 100000,
                    color: c.color,
                    alpha: c.alpha
                  });
                }
              }
            }
            if (stops.length > 0) fill = { type: 'gradient', stops: stops };
          }
        }
      }
    }
    if (!fill && spStyle) {
      var fillRef = firstDirectChild(spStyle, 'fillRef');
      if (fillRef && fillRef.getAttribute('idx') !== '0') {
        var fc = resolveColorFromFill(fillRef, themeColors);
        if (fc) fill = { type: 'solid', color: fc.color, alpha: fc.alpha };
      }
    }

    var stroke = null;
    var ln = spPr ? firstDirectChild(spPr, 'ln') : null;
    if (ln && !firstDirectChild(ln, 'noFill')) {
      var lSolid = firstDirectChild(ln, 'solidFill');
      var lc = lSolid ? resolveColorFromFill(lSolid, themeColors) : null;
      if (lc) {
        var lw = parseFloat(ln.getAttribute('w') || '12700');
        stroke = { color: lc.color, alpha: lc.alpha, widthEmu: lw };
      }
    } else if (!ln && spStyle) {
      var lnRef = firstDirectChild(spStyle, 'lnRef');
      if (lnRef && lnRef.getAttribute('idx') !== '0') {
        var lrc = resolveColorFromFill(lnRef, themeColors);
        if (lrc) stroke = { color: lrc.color, alpha: lrc.alpha, widthEmu: 12700 };
      }
    }

    var geom = 'rect';
    var prstGeom = spPr ? firstDirectChild(spPr, 'prstGeom') : null;
    if (prstGeom && prstGeom.getAttribute('prst')) {
      geom = prstGeom.getAttribute('prst');
    }
    return { fill: fill, stroke: stroke, geom: geom };
  }

  function parseTableFrame(graphicFrame, xfrm, themeColors, slideNum) {
    var graphic = firstDirectChild(graphicFrame, 'graphic');
    var graphicData = graphic ? firstDirectChild(graphic, 'graphicData') : null;
    var tbl = graphicData ? firstDirectChild(graphicData, 'tbl') : null;
    if (!tbl) return null;

    var tblGrid = firstDirectChild(tbl, 'tblGrid');
    var colNodes = tblGrid ? directChildren(tblGrid, 'gridCol') : [];
    var colWidths = [];
    for (var c = 0; c < colNodes.length; c++) {
      colWidths.push(parseFloat(colNodes[c].getAttribute('w') || '0') || 1000000);
    }
    var trs = directChildren(tbl, 'tr');
    var rows = [];
    for (var r = 0; r < trs.length; r++) {
      var trNode = trs[r];
      var rowH = parseFloat(trNode.getAttribute('h') || '0') || 370840;
      var tcs = directChildren(trNode, 'tc');
      var cells = [];
      for (var j = 0; j < tcs.length; j++) {
        var tc = tcs[j];
        var tcPr = firstDirectChild(tc, 'tcPr');
        var cellFill = null;
        if (tcPr) {
          var sf = firstDirectChild(tcPr, 'solidFill');
          if (sf) {
            var cc = resolveColorFromFill(sf, themeColors);
            if (cc) cellFill = { color: cc.color, alpha: cc.alpha };
          }
        }
        var txBody = firstDirectChild(tc, 'txBody');
        var parsedTx = txBody ? parseTxBody(txBody, 'tbl', themeColors, slideNum) : null;
        var gridSpan = parseInt(tc.getAttribute('gridSpan') || '1', 10) || 1;
        var hMerge = tc.getAttribute('hMerge') === '1';
        var vMerge = tc.getAttribute('vMerge') === '1';
        cells.push({
          fill: cellFill,
          textBody: parsedTx,
          gridSpan: gridSpan,
          skip: hMerge || vMerge
        });
      }
      rows.push({ height: rowH, cells: cells });
    }
    return {
      kind: 'table',
      xfrm: xfrm,
      colWidths: colWidths,
      rows: rows
    };
  }

  function parseSpTreeElements(spTree, placeholders, themeColors, relsMap, slideNum, transformCtx) {
    var elements = [];
    if (!spTree || !spTree.children) return elements;
    var kids = spTree.children;

    function mapXfrm(xf) {
      if (!xf) return null;
      if (!transformCtx) return xf;
      var scaleX = transformCtx.chW > 0 ? transformCtx.w / transformCtx.chW : 1;
      var scaleY = transformCtx.chH > 0 ? transformCtx.h / transformCtx.chH : 1;
      return {
        x: transformCtx.x + (xf.x - transformCtx.chX) * scaleX,
        y: transformCtx.y + (xf.y - transformCtx.chY) * scaleY,
        w: xf.w * scaleX,
        h: xf.h * scaleY,
        rotDeg: (xf.rotDeg || 0) + (transformCtx.rotDeg || 0)
      };
    }

    for (var i = 0; i < kids.length; i++) {
      var node = kids[i];
      var ln = node.localName;

      if (ln === 'grpSp') {
        var grpSpPr = firstDirectChild(node, 'grpSpPr');
        var gxf = grpSpPr ? parseXfrm(firstDirectChild(grpSpPr, 'xfrm')) : null;
        var nextCtx = null;
        if (gxf && gxf.chW && gxf.chH) {
          var mappedG = mapXfrm(gxf);
          nextCtx = {
            x: mappedG.x,
            y: mappedG.y,
            w: mappedG.w,
            h: mappedG.h,
            chX: gxf.chX || 0,
            chY: gxf.chY || 0,
            chW: gxf.chW,
            chH: gxf.chH,
            rotDeg: mappedG.rotDeg || 0
          };
        } else {
          nextCtx = transformCtx;
        }
        var sub = parseSpTreeElements(node, placeholders, themeColors, relsMap, slideNum, nextCtx);
        for (var s = 0; s < sub.length; s++) elements.push(sub[s]);
      } else if (ln === 'sp') {
        var nvSpPr = firstDirectChild(node, 'nvSpPr');
        var nvPr = nvSpPr ? firstDirectChild(nvSpPr, 'nvPr') : null;
        var ph = nvPr ? firstDirectChild(nvPr, 'ph') : null;
        var phIdx = ph ? ph.getAttribute('idx') : null;
        var phType = ph ? (ph.getAttribute('type') || 'body') : '';
        var spPr = firstDirectChild(node, 'spPr');
        var spStyle = firstDirectChild(node, 'style');
        var xfrm = spPr ? parseXfrm(firstDirectChild(spPr, 'xfrm')) : null;
        if (!xfrm && ph && placeholders) {
          if (phIdx !== null && placeholders.byIdx[phIdx]) {
            xfrm = placeholders.byIdx[phIdx].xfrm;
          } else if (phType && placeholders.byType[phType]) {
            xfrm = placeholders.byType[phType].xfrm;
          }
        }
        xfrm = mapXfrm(xfrm);
        if (!xfrm || (xfrm.w <= 0 && xfrm.h <= 0)) continue;
        var fs = parseSpFillAndStroke(spPr, spStyle, themeColors);
        var txBody = firstDirectChild(node, 'txBody');
        var parsedTx = txBody ? parseTxBody(txBody, phType, themeColors, slideNum) : null;
        elements.push({
          kind: 'shape',
          xfrm: xfrm,
          geom: fs.geom,
          fill: fs.fill,
          stroke: fs.stroke,
          textBody: parsedTx
        });
      } else if (ln === 'cxnSp') {
        var cspPr = firstDirectChild(node, 'spPr');
        var cStyle = firstDirectChild(node, 'style');
        var cxfrm = cspPr ? mapXfrm(parseXfrm(firstDirectChild(cspPr, 'xfrm'))) : null;
        if (!cxfrm) continue;
        var cfs = parseSpFillAndStroke(cspPr, cStyle, themeColors);
        elements.push({
          kind: 'line',
          xfrm: cxfrm,
          geom: cfs.geom,
          stroke: cfs.stroke
        });
      } else if (ln === 'pic') {
        var pSpPr = firstDirectChild(node, 'spPr');
        var pXfrm = pSpPr ? mapXfrm(parseXfrm(firstDirectChild(pSpPr, 'xfrm'))) : null;
        if (!pXfrm || pXfrm.w <= 0 || pXfrm.h <= 0) continue;
        var blipFill = firstDirectChild(node, 'blipFill');
        var blip = blipFill ? firstDirectChild(blipFill, 'blip') : null;
        var rId = blip
          ? (blip.getAttribute('r:embed') || blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed'))
          : null;
        var mediaPath = rId && relsMap ? relsMap.byId[rId] : null;
        if (!mediaPath) continue;
        var pfs = parseSpFillAndStroke(pSpPr, null, themeColors);
        elements.push({
          kind: 'pic',
          xfrm: pXfrm,
          mediaPath: mediaPath,
          stroke: pfs.stroke
        });
      } else if (ln === 'graphicFrame') {
        var gXfrm = mapXfrm(parseXfrm(firstDirectChild(node, 'xfrm')));
        if (!gXfrm || gXfrm.w <= 0 || gXfrm.h <= 0) continue;
        var tblObj = parseTableFrame(node, gXfrm, themeColors, slideNum);
        if (tblObj) elements.push(tblObj);
      }
    }
    return elements;
  }

  /* ----- Workspace State ----- */
  var state = {
    files: [],
    slides: [],
    deletedSlides: [],
    history: [],
    redo: [],
    activeFileFilter: 'all',
    zoomSize: 'md',
    layoutMode: 'single',
    perPage: 2,
    inkSaver: false,
    showSlideNums: true,
    textDir: 'auto',
    paperSize: '16x9',
    orient: 'landscape',
    customW: 297,
    customH: 210,
    customUnit: 'mm',
    batchMode: 'merge',
    outputName: 'presentation-slides',
    outputNameDirty: false,
    isBusy: false,
    cancelFlag: false,
    modalIdx: -1,
    modalZoom: 1,
    nextId: 1,
    fileColorIdx: 0
  };

  /* ----- DOM References ----- */
  var dom = {};

  function bindDom() {
    var ids = [
      'pptFileInput', 'btnPptAddFiles', 'btnPptInlineAdd', 'btnPptSampleTop', 'btnPptSampleDrop',
      'btnPptUndo', 'btnPptRedo', 'btnPptRestore', 'btnPptClearAll', 'pptMetaStats', 'pptZoomSwitch',
      'pptDocNotice', 'pptDocNoticeText', 'btnPptCloseNotice', 'pptDocStrip',
      'pptStageDrop', 'pptStageProgress', 'pptStageProgFile', 'btnPptStageCancel', 'pptStageProgFill', 'pptStageProgSub',
      'pptDropzone', 'pptDropCard', 'pptPreviewScroll', 'pptSheetsWrap',
      'pptDock', 'pptDockBody', 'btnPptDockToggle', 'btnPptSheetClose', 'btnPptTopMobExport',
      'pptFileCountMeta', 'pptFileList',
      'btnPptSelAll', 'btnPptSelOdd', 'btnPptSelEven', 'btnPptDeselAll', 'btnPptDelSel', 'btnPptDelOdd', 'btnPptDelEven',
      'btnPptReverseOrder', 'btnPptRestoreOrder',
      'pptLayoutModeSwitch', 'pptHandoutBox', 'pptHandoutCountSwitch',
      'chkPptInkSaver', 'chkPptSlideNums', 'pptDirSwitch',
      'pptPaperSizeSwitch', 'pptCustomSizeBox', 'inpPptCustomW', 'inpPptCustomH', 'selPptCustomUnit', 'pptOrientSwitch',
      'pptBatchModeBox', 'pptBatchSwitch', 'inpPptOutName', 'pptOutSuffix',
      'pptProgressBox', 'pptProgressText', 'btnPptCancel', 'pptProgressFill', 'btnPptExport', 'pptCtaLabel',
      'btnPptMobAdd', 'btnPptMobUndo', 'btnPptMobExport',
      'pptPreviewModal', 'pptModalTitle', 'btnPptModalZoomOut', 'btnPptModalZoomFit', 'btnPptModalZoomIn',
      'btnPptModalClose', 'pptModalBody', 'pptModalStage', 'pptModalCanvas', 'pptModalCounter',
      'btnPptModalPrev', 'btnPptModalNext'
    ];
    for (var i = 0; i < ids.length; i++) {
      dom[ids[i]] = document.getElementById(ids[i]);
    }
  }

  /* ----- Page Geometry & Sheet Builder ----- */
  function getTargetPagePoints() {
    var ptW = 960;
    var ptH = 540;
    if (state.paperSize === 'custom') {
      var w = Math.max(20, Math.min(2000, Number(state.customW) || 297));
      var h = Math.max(20, Math.min(2000, Number(state.customH) || 210));
      var factor = state.customUnit === 'in' ? 72 : state.customUnit === 'cm' ? 28.3465 : 2.83465;
      var rawW = w * factor;
      var rawH = h * factor;
      var minS = Math.min(rawW, rawH);
      var maxS = Math.max(rawW, rawH);
      if (state.orient === 'portrait') {
        ptW = minS;
        ptH = maxS;
      } else {
        ptW = maxS;
        ptH = minS;
      }
      return { ptW: ptW, ptH: ptH };
    }
    var spec = PAPER_SIZES[state.paperSize] || PAPER_SIZES['16x9'];
    if (state.orient === 'portrait') {
      return { ptW: Math.min(spec.ptW, spec.ptH), ptH: Math.max(spec.ptW, spec.ptH) };
    }
    return { ptW: Math.max(spec.ptW, spec.ptH), ptH: Math.min(spec.ptW, spec.ptH) };
  }

  function getVisibleSlides() {
    if (state.activeFileFilter === 'all') return state.slides.slice();
    return state.slides.filter(function (s) {
      return s.fileId === state.activeFileFilter;
    });
  }

  function buildSheets(slideList) {
    var src = slideList || getVisibleSlides();
    if (!src.length) return [];
    if (state.layoutMode === 'single') {
      return src.map(function (s, idx) {
        return {
          index: idx + 1,
          slides: [s],
          selected: !!s.selected,
          fileId: s.fileId,
          fileColor: s.fileColor,
          fileName: s.fileName,
          slideUids: [s.uid]
        };
      });
    }
    var n = state.perPage === 4 ? 4 : state.perPage === 6 ? 6 : 2;
    var sheets = [];
    for (var i = 0; i < src.length; i += n) {
      var chunk = src.slice(i, i + n);
      var allSel = chunk.every(function (s) { return !!s.selected; });
      sheets.push({
        index: sheets.length + 1,
        slides: chunk,
        selected: allSel,
        fileId: chunk[0].fileId,
        fileColor: chunk[0].fileColor,
        fileName: chunk[0].fileName,
        slideUids: chunk.map(function (s) { return s.uid; })
      });
    }
    return sheets;
  }

  /* ----- Canvas Slide & Sheet Renderer ----- */
  function adjustForInkSaver(hex, isText) {
    if (!state.inkSaver || !hex) return hex;
    var lum = colorLuminance(hex);
    if (isText) {
      return lum > 0.62 ? '#141e38' : hex;
    }
    return lum < 0.35 ? '#f8fafc' : hex;
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function paintFillAndStroke(ctx, elem, x, y, w, h, scale) {
    var geom = elem.geom || 'rect';
    var hasFill = !!elem.fill;
    var hasStroke = !!elem.stroke;

    if (geom === 'line' || geom === 'straightConnector1') {
      if (!hasStroke) return;
      ctx.save();
      ctx.strokeStyle = rgbaStr(adjustForInkSaver(elem.stroke.color, true), elem.stroke.alpha);
      ctx.lineWidth = Math.max(1, (elem.stroke.widthEmu / EMU_PER_PT) * scale);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y + h);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (!hasFill && !hasStroke) return;
    ctx.save();
    if (geom === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
    } else if (geom === 'roundRect') {
      drawRoundedRectPath(ctx, x, y, w, h, Math.min(w, h) * 0.12);
    } else {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
    }

    if (hasFill) {
      if (elem.fill.type === 'gradient' && elem.fill.stops.length > 0) {
        if (state.inkSaver && colorLuminance(elem.fill.stops[0].color) < 0.35) {
          ctx.fillStyle = '#f8fafc';
        } else {
          var grad = ctx.createLinearGradient(x, y, x + w, y + h);
          for (var i = 0; i < elem.fill.stops.length; i++) {
            var st = elem.fill.stops[i];
            grad.addColorStop(Math.max(0, Math.min(1, st.pos)), rgbaStr(st.color, st.alpha));
          }
          ctx.fillStyle = grad;
        }
      } else {
        ctx.fillStyle = rgbaStr(adjustForInkSaver(elem.fill.color, false), elem.fill.alpha);
      }
      ctx.fill();
    }
    if (hasStroke) {
      ctx.strokeStyle = rgbaStr(adjustForInkSaver(elem.stroke.color, true), elem.stroke.alpha);
      ctx.lineWidth = Math.max(1, (elem.stroke.widthEmu / EMU_PER_PT) * scale);
      ctx.stroke();
    } else if (state.inkSaver && hasFill && colorLuminance(elem.fill.color || '#ffffff') < 0.35) {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1, scale);
      ctx.stroke();
    }
    ctx.restore();
  }

  function layoutParagraphLines(ctx, para, maxW, scale, fallbackDarkText) {
    var tokens = [];
    for (var r = 0; r < para.runs.length; r++) {
      var run = para.runs[r];
      var parts = run.text.split(/(\n|\s+)/);
      for (var p = 0; p < parts.length; p++) {
        if (!parts[p]) continue;
        var fontPx = Math.max(6, run.fontPt * scale);
        var fontStr = (run.italic ? 'italic ' : '') + (run.bold ? '700 ' : '400 ') + fontPx.toFixed(1) + 'px ' + SLIDE_FONT_FAMILY;
        var clr = run.color ? adjustForInkSaver(run.color, true) : (fallbackDarkText ? '#141e38' : '#0f172a');
        tokens.push({
          text: parts[p],
          isSpace: /^\s+$/.test(parts[p]) && parts[p] !== '\n',
          isNewline: parts[p] === '\n',
          font: fontStr,
          fontPx: fontPx,
          color: rgbaStr(clr, run.alpha || 1),
          underline: run.underline
        });
      }
    }

    var lines = [];
    var cur = [];
    var curW = 0;
    var maxLineFont = 12 * scale;

    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (tok.isNewline) {
        lines.push({ tokens: cur, width: curW, maxFontPx: maxLineFont });
        cur = [];
        curW = 0;
        maxLineFont = tok.fontPx;
        continue;
      }
      ctx.font = tok.font;
      var tw = ctx.measureText(tok.text).width;
      if (cur.length > 0 && curW + tw > maxW && !tok.isSpace) {
        while (cur.length > 0 && cur[cur.length - 1].isSpace) {
          var popped = cur.pop();
          curW -= popped.width;
        }
        lines.push({ tokens: cur, width: curW, maxFontPx: maxLineFont });
        cur = [];
        curW = 0;
        maxLineFont = tok.fontPx;
      }
      if (cur.length === 0 && tok.isSpace) continue;
      tok.width = tw;
      cur.push(tok);
      curW += tw;
      if (tok.fontPx > maxLineFont) maxLineFont = tok.fontPx;
    }
    if (cur.length > 0 || lines.length === 0) {
      lines.push({ tokens: cur, width: curW, maxFontPx: maxLineFont });
    }
    return lines;
  }

  function renderTextBody(ctx, txBody, boxX, boxY, boxW, boxH, scale, scalePt, fallbackDarkText) {
    if (!txBody || !txBody.paragraphs || !txBody.paragraphs.length) return;
    var padL = (txBody.lIns / EMU_PER_PT) * scalePt;
    var padR = (txBody.rIns / EMU_PER_PT) * scalePt;
    var padT = (txBody.tIns / EMU_PER_PT) * scalePt;
    var padB = (txBody.bIns / EMU_PER_PT) * scalePt;
    var innerW = Math.max(10, boxW - padL - padR);
    var innerH = Math.max(10, boxH - padT - padB);

    var built = [];
    var totalH = 0;
    for (var i = 0; i < txBody.paragraphs.length; i++) {
      var para = txBody.paragraphs[i];
      var plain = para.runs.map(function (r) { return r.text; }).join('');
      var isParaRtl = state.textDir === 'rtl'
        ? true
        : state.textDir === 'ltr'
        ? false
        : (para.rtl !== null ? para.rtl : hasArabic(plain));

      var indent = para.lvl * 14 * scalePt;
      var bulletGap = para.bullet ? 14 * scalePt : 0;
      var availW = Math.max(10, innerW - indent - bulletGap);
      var lines = layoutParagraphLines(ctx, para, availW, scalePt, fallbackDarkText);
      var paraGap = Math.max(3, 5 * scalePt);
      for (var l = 0; l < lines.length; l++) {
        totalH += lines[l].maxFontPx * 1.28;
      }
      totalH += paraGap;
      built.push({
        para: para,
        isRtl: isParaRtl,
        indent: indent,
        bulletGap: bulletGap,
        availW: availW,
        lines: lines,
        paraGap: paraGap
      });
    }

    var startY = boxY + padT;
    if (txBody.anchor === 'ctr') {
      startY = boxY + padT + Math.max(0, (innerH - totalH) / 2);
    } else if (txBody.anchor === 'b') {
      startY = boxY + padT + Math.max(0, innerH - totalH);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(boxX, boxY, boxW, boxH);
    ctx.clip();

    var y = startY;
    for (var b = 0; b < built.length; b++) {
      var item = built[b];
      var align = item.para.align;
      if (state.textDir === 'rtl' && align === 'l') align = 'r';
      else if (state.textDir === 'ltr' && align === 'r') align = 'l';
      else if (state.textDir === 'auto' && item.isRtl && align === 'l' && item.para.rtl !== false) align = 'r';

      var startX = item.isRtl ? boxX + boxW - padR - item.indent : boxX + padL + item.indent;

      for (var ln = 0; ln < item.lines.length; ln++) {
        var line = item.lines[ln];
        var lineH = line.maxFontPx * 1.28;
        if (y > boxY + boxH + lineH) break;

        if (ln === 0 && item.para.bullet && line.tokens.length > 0) {
          var bFontPx = line.maxFontPx;
          ctx.font = '700 ' + bFontPx.toFixed(1) + 'px ' + SLIDE_FONT_FAMILY;
          ctx.fillStyle = line.tokens[0].color || (fallbackDarkText ? '#141e38' : '#0f172a');
          ctx.textBaseline = 'alphabetic';
          ctx.direction = item.isRtl ? 'rtl' : 'ltr';
          ctx.textAlign = item.isRtl ? 'right' : 'left';
          ctx.fillText(item.para.bullet, startX, y + line.maxFontPx);
        }

        var drawX;
        if (align === 'ctr') {
          drawX = item.isRtl
            ? boxX + padL + (innerW + line.width) / 2
            : boxX + padL + (innerW - line.width) / 2;
        } else if (align === 'r') {
          drawX = item.isRtl
            ? boxX + boxW - padR - item.indent - item.bulletGap
            : boxX + boxW - padR - line.width;
        } else {
          drawX = item.isRtl
            ? boxX + padL + item.bulletGap + line.width
            : boxX + padL + item.indent + item.bulletGap;
        }

        var cursorX = drawX;
        var baseY = y + line.maxFontPx;
        for (var tk = 0; tk < line.tokens.length; tk++) {
          var token = line.tokens[tk];
          ctx.font = token.font;
          ctx.fillStyle = token.color;
          ctx.textBaseline = 'alphabetic';
          ctx.direction = item.isRtl ? 'rtl' : 'ltr';
          ctx.textAlign = item.isRtl ? 'right' : 'left';
          ctx.fillText(token.text, cursorX, baseY);
          if (token.underline && !token.isSpace) {
            ctx.fillRect(
              item.isRtl ? cursorX - token.width : cursorX,
              baseY + Math.max(1, token.fontPx * 0.1),
              token.width,
              Math.max(1, token.fontPx * 0.06)
            );
          }
          cursorX += item.isRtl ? -token.width : token.width;
        }
        y += lineH;
      }
      y += item.paraGap;
    }
    ctx.restore();
  }

  function renderSlideIntoRect(ctx, slide, rectX, rectY, rectW, rectH, slideNumInDeck) {
    var scaleX = rectW / slide.slideW_emu;
    var scaleY = rectH / slide.slideH_emu;
    var scalePt = (rectW / (slide.slideW_emu / EMU_PER_PT));
    var isDarkSlideBg = false;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rectX, rectY, rectW, rectH);
    ctx.clip();

    /* Background */
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(rectX, rectY, rectW, rectH);

    if (!state.inkSaver && slide.background) {
      var bg = slide.background;
      if (bg.type === 'solid') {
        ctx.fillStyle = rgbaStr(bg.color, bg.alpha);
        ctx.fillRect(rectX, rectY, rectW, rectH);
        isDarkSlideBg = colorLuminance(bg.color) < 0.42;
      } else if (bg.type === 'gradient' && bg.stops.length > 0) {
        var gr = ctx.createLinearGradient(rectX, rectY, rectX + rectW, rectY + rectH);
        for (var gs = 0; gs < bg.stops.length; gs++) {
          gr.addColorStop(Math.max(0, Math.min(1, bg.stops[gs].pos)), rgbaStr(bg.stops[gs].color, bg.stops[gs].alpha));
        }
        ctx.fillStyle = gr;
        ctx.fillRect(rectX, rectY, rectW, rectH);
        isDarkSlideBg = colorLuminance(bg.stops[0].color) < 0.42;
      } else if (bg.type === 'image' && bg.mediaPath && slide.mediaImages[bg.mediaPath]) {
        ctx.drawImage(slide.mediaImages[bg.mediaPath], rectX, rectY, rectW, rectH);
      }
    }

    var fallbackDarkText = state.inkSaver ? true : !isDarkSlideBg;

    /* Draw Elements */
    for (var i = 0; i < slide.elements.length; i++) {
      var el = slide.elements[i];
      var ex = rectX + el.xfrm.x * scaleX;
      var ey = rectY + el.xfrm.y * scaleY;
      var ew = el.xfrm.w * scaleX;
      var eh = el.xfrm.h * scaleY;

      if (el.kind === 'pic') {
        var imgObj = slide.mediaImages[el.mediaPath];
        if (imgObj) {
          ctx.drawImage(imgObj, ex, ey, ew, eh);
        } else {
          ctx.fillStyle = 'rgba(148,163,184,0.18)';
          ctx.fillRect(ex, ey, ew, eh);
        }
        if (el.stroke) {
          ctx.strokeStyle = rgbaStr(adjustForInkSaver(el.stroke.color, true), el.stroke.alpha);
          ctx.lineWidth = Math.max(1, (el.stroke.widthEmu / EMU_PER_PT) * scalePt);
          ctx.strokeRect(ex, ey, ew, eh);
        }
      } else if (el.kind === 'table') {
        var totalColW = el.colWidths.reduce(function (acc, v) { return acc + v; }, 0) || el.xfrm.w;
        var totalRowH = el.rows.reduce(function (acc, r) { return acc + r.height; }, 0) || el.xfrm.h;
        var cy = ey;
        for (var r = 0; r < el.rows.length; r++) {
          var row = el.rows[r];
          var rh = (row.height / totalRowH) * eh;
          var cx = ex;
          for (var c = 0; c < row.cells.length; c++) {
            var cell = row.cells[c];
            var cw = 0;
            for (var sp = 0; sp < cell.gridSpan; sp++) {
              cw += ((el.colWidths[c + sp] || (totalColW / Math.max(1, row.cells.length))) / totalColW) * ew;
            }
            if (!cell.skip) {
              if (cell.fill) {
                ctx.fillStyle = rgbaStr(adjustForInkSaver(cell.fill.color, false), cell.fill.alpha);
                ctx.fillRect(cx, cy, cw, rh);
              } else {
                ctx.fillStyle = r === 0 ? 'rgba(26, 95, 255, 0.08)' : (r % 2 === 1 ? '#ffffff' : '#f8fafc');
                ctx.fillRect(cx, cy, cw, rh);
              }
              ctx.strokeStyle = '#cbd5e1';
              ctx.lineWidth = Math.max(1, 0.8 * scalePt);
              ctx.strokeRect(cx, cy, cw, rh);
              if (cell.textBody) {
                var cellDark = cell.fill && !state.inkSaver ? colorLuminance(cell.fill.color) >= 0.45 : true;
                renderTextBody(ctx, cell.textBody, cx, cy, cw, rh, scalePt, scalePt, cellDark);
              }
            }
            cx += cw;
          }
          cy += rh;
        }
      } else if (el.kind === 'line') {
        paintFillAndStroke(ctx, el, ex, ey, ew, eh, scalePt);
      } else if (el.kind === 'shape') {
        paintFillAndStroke(ctx, el, ex, ey, ew, eh, scalePt);
        if (el.textBody) {
          var darkTxt = fallbackDarkText;
          if (!state.inkSaver && el.fill && el.fill.type === 'solid') {
            darkTxt = colorLuminance(el.fill.color) >= 0.45;
          }
          renderTextBody(ctx, el.textBody, ex, ey, ew, eh, scalePt, scalePt, darkTxt);
        }
      }
    }

    if (state.showSlideNums && state.layoutMode === 'single') {
      var lbl = isAr() || state.textDir === 'rtl' ? toArabicIndic(slideNumInDeck) : String(slideNumInDeck);
      var fz = Math.max(10, Math.round(11 * scalePt));
      ctx.font = '700 ' + fz + 'px ' + SLIDE_FONT_FAMILY;
      ctx.fillStyle = !state.inkSaver && isDarkSlideBg ? 'rgba(255,255,255,0.72)' : 'rgba(51,65,85,0.75)';
      ctx.textBaseline = 'bottom';
      ctx.textAlign = isAr() || state.textDir === 'rtl' ? 'left' : 'right';
      ctx.fillText(lbl, isAr() || state.textDir === 'rtl' ? rectX + 16 * scalePt : rectX + rectW - 16 * scalePt, rectY + rectH - 10 * scalePt);
    }

    ctx.restore();
  }

  function renderSheetToCanvas(sheet, targetCanvas, targetW, targetH) {
    var safe = clampCanvasSize(targetW, targetH);
    targetCanvas.width = safe.w;
    targetCanvas.height = safe.h;
    var ctx = targetCanvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, safe.w, safe.h);

    if (state.layoutMode === 'single') {
      var s = sheet.slides[0];
      if (!s) return;
      var slideRatio = s.slideW_emu / s.slideH_emu;
      var sheetRatio = safe.w / safe.h;
      var pad = Math.min(safe.w, safe.h) * (state.paperSize === '16x9' && state.orient === 'landscape' ? 0 : 0.03);
      var availW = safe.w - pad * 2;
      var availH = safe.h - pad * 2;
      var drawW = availW;
      var drawH = drawW / slideRatio;
      if (drawH > availH) {
        drawH = availH;
        drawW = drawH * slideRatio;
      }
      var dx = (safe.w - drawW) / 2;
      var dy = (safe.h - drawH) / 2;
      renderSlideIntoRect(ctx, s, dx, dy, drawW, drawH, s.slideNum);
      if (Math.abs(slideRatio - sheetRatio) > 0.04 || state.paperSize !== '16x9') {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = Math.max(1, safe.w * 0.0014);
        ctx.strokeRect(dx, dy, drawW, drawH);
      }
      return;
    }

    /* Handout Grid (2, 4, or 6 slides per sheet) */
    var count = state.perPage === 4 ? 4 : state.perPage === 6 ? 6 : 2;
    var isPort = safe.h > safe.w;
    var cols = count === 2 ? (isPort ? 1 : 2) : count === 4 ? 2 : (isPort ? 2 : 3);
    var rows = Math.ceil(count / cols);

    var outerPadX = safe.w * 0.05;
    var outerPadY = safe.h * 0.055;
    var gapX = safe.w * 0.032;
    var gapY = safe.h * 0.038;
    var cellW = (safe.w - outerPadX * 2 - gapX * (cols - 1)) / cols;
    var cellH = (safe.h - outerPadY * 2 - gapY * (rows - 1)) / rows;
    var captionReserve = state.showSlideNums ? Math.max(16, safe.h * 0.032) : 0;

    for (var i = 0; i < sheet.slides.length; i++) {
      var slide = sheet.slides[i];
      var colIdx = isAr() || state.textDir === 'rtl' ? (cols - 1 - (i % cols)) : (i % cols);
      var rowIdx = Math.floor(i / cols);
      var cx = outerPadX + colIdx * (cellW + gapX);
      var cy = outerPadY + rowIdx * (cellH + gapY);

      var sRatio = slide.slideW_emu / slide.slideH_emu;
      var boxW = cellW;
      var boxH = Math.max(20, cellH - captionReserve);
      var dw = boxW;
      var dh = dw / sRatio;
      if (dh > boxH) {
        dh = boxH;
        dw = dh * sRatio;
      }
      var sx = cx + (boxW - dw) / 2;
      var sy = cy + (boxH - dh) / 2;

      renderSlideIntoRect(ctx, slide, sx, sy, dw, dh, slide.slideNum);

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1, safe.w * 0.0014);
      ctx.strokeRect(sx, sy, dw, dh);

      if (state.showSlideNums) {
        var numTxt = isAr()
          ? (tr('ppt_slide_word', 'الشريحة') + ' ' + toArabicIndic(slide.slideNum))
          : (tr('ppt_slide_word', 'Slide') + ' ' + slide.slideNum);
        var fSize = Math.max(10, Math.round(safe.h * 0.017));
        ctx.font = '700 ' + fSize + 'px ' + SLIDE_FONT_FAMILY;
        ctx.fillStyle = '#475569';
        ctx.textBaseline = 'top';
        ctx.textAlign = 'center';
        ctx.fillText(numTxt, sx + dw / 2, sy + dh + Math.max(4, safe.h * 0.006));
      }
    }
  }

  /* ----- OOXML File Parsing Pipeline ----- */
  async function parsePptxFile(file, fileId, palette, onProgress) {
    var ab = await file.arrayBuffer();
    var bytes = new Uint8Array(ab);
    if (window.imgsfix && window.imgsfix.isEncryptedOfficeBuffer && window.imgsfix.isEncryptedOfficeBuffer(bytes)) {
      throw new Error('ENCRYPTED_PPT');
    }
    if (bytes.length >= 4 && bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0) {
      throw new Error('LEGACY_PPT');
    }
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4B) {
      throw new Error('INVALID_PPTX');
    }

    var zip;
    try {
      zip = await JSZip.loadAsync(ab);
    } catch (zipErr) {
      if (zipErr && /encrypt|password/i.test(String(zipErr.message || ''))) {
        throw new Error('ENCRYPTED_PPT');
      }
      throw zipErr;
    }
    var presDoc = await readZipXml(zip, 'ppt/presentation.xml');
    if (!presDoc) throw new Error('INVALID_PPTX');

    var presRels = await readRelsMap(zip, 'ppt/presentation.xml');
    var themePath = presRels.byType.theme || 'ppt/theme/theme1.xml';
    var themeDoc = await readZipXml(zip, themePath);
    var themeColors = parseThemeColors(themeDoc);

    var sldSzNode = presDoc.getElementsByTagNameNS('*', 'sldSz')[0];
    var slideW_emu = sldSzNode && sldSzNode.getAttribute('cx') ? parseFloat(sldSzNode.getAttribute('cx')) : 12192000;
    var slideH_emu = sldSzNode && sldSzNode.getAttribute('cy') ? parseFloat(sldSzNode.getAttribute('cy')) : 6858000;

    var sldIdNodes = presDoc.getElementsByTagNameNS('*', 'sldId');
    var slidePaths = [];
    for (var i = 0; i < sldIdNodes.length; i++) {
      var rId = sldIdNodes[i].getAttribute('r:id') || sldIdNodes[i].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      if (rId && presRels.byId[rId]) slidePaths.push(presRels.byId[rId]);
    }
    if (!slidePaths.length) {
      var keys = Object.keys(zip.files).filter(function (k) {
        return /^ppt\/slides\/slide\d+\.xml$/i.test(k);
      }).sort(function (a, b) {
        return parseInt(a.replace(/\D+/g, ''), 10) - parseInt(b.replace(/\D+/g, ''), 10);
      });
      slidePaths = keys;
    }
    if (!slidePaths.length) throw new Error('EMPTY_PPTX');

    /* Decode all ppt/media/* assets once per file */
    var mediaImages = {};
    var mediaKeys = Object.keys(zip.files).filter(function (k) {
      return /^ppt\/media\//i.test(k) && !zip.files[k].dir;
    });
    for (var m = 0; m < mediaKeys.length; m++) {
      var mp = mediaKeys[m];
      var ext = mp.split('.').pop().toLowerCase();
      if (ext === 'svg') {
        var rawSvg = await zip.file(mp).async('string');
        var safeSvg = sanitizeSvgMarkup(rawSvg);
        if (safeSvg) {
          var svgBlob = new Blob([safeSvg], { type: 'image/svg+xml' });
          var svgImg = await decodeBlobImage(svgBlob);
          if (svgImg) mediaImages[mp] = svgImg;
        }
      } else if (/^(png|jpe?g|gif|webp|bmp)$/.test(ext)) {
        var imgBuf = await zip.file(mp).async('uint8array');
        var mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
        var imgBlob = new Blob([imgBuf], { type: mime });
        var imgEl = await decodeBlobImage(imgBlob);
        if (imgEl) mediaImages[mp] = imgEl;
      }
    }

    var layoutCache = {};
    var masterCache = {};
    var slides = [];

    for (var sIdx = 0; sIdx < slidePaths.length; sIdx++) {
      if (state.cancelFlag) break;
      if (onProgress) onProgress(sIdx + 1, slidePaths.length);

      var sPath = slidePaths[sIdx];
      var sDoc = await readZipXml(zip, sPath);
      if (!sDoc) continue;
      var sRels = await readRelsMap(zip, sPath);

      var layoutPath = sRels.byType.slideLayout || null;
      var layoutInfo = null;
      if (layoutPath) {
        if (!layoutCache[layoutPath]) {
          var lDoc = await readZipXml(zip, layoutPath);
          var lRels = await readRelsMap(zip, layoutPath);
          var lCSld = lDoc ? firstDirectChild(lDoc.documentElement, 'cSld') : null;
          layoutCache[layoutPath] = {
            doc: lDoc,
            rels: lRels,
            placeholders: parsePlaceholders(lDoc),
            background: parseBackgroundNode(lCSld, themeColors, lRels),
            masterPath: lRels.byType.slideMaster || null
          };
        }
        layoutInfo = layoutCache[layoutPath];
      }

      var masterInfo = null;
      var mPath = layoutInfo ? layoutInfo.masterPath : null;
      if (mPath) {
        if (!masterCache[mPath]) {
          var mDoc = await readZipXml(zip, mPath);
          var mRels = await readRelsMap(zip, mPath);
          var mCSld = mDoc ? firstDirectChild(mDoc.documentElement, 'cSld') : null;
          masterCache[mPath] = {
            doc: mDoc,
            rels: mRels,
            placeholders: parsePlaceholders(mDoc),
            background: parseBackgroundNode(mCSld, themeColors, mRels)
          };
        }
        masterInfo = masterCache[mPath];
      }

      var mergedPh = {
        byIdx: Object.assign({}, masterInfo ? masterInfo.placeholders.byIdx : {}, layoutInfo ? layoutInfo.placeholders.byIdx : {}),
        byType: Object.assign({}, masterInfo ? masterInfo.placeholders.byType : {}, layoutInfo ? layoutInfo.placeholders.byType : {})
      };

      var sCSld = firstDirectChild(sDoc.documentElement, 'cSld');
      var bg = parseBackgroundNode(sCSld, themeColors, sRels)
        || (layoutInfo ? layoutInfo.background : null)
        || (masterInfo ? masterInfo.background : null);

      var spTree = sCSld ? firstDirectChild(sCSld, 'spTree') : null;
      var elements = parseSpTreeElements(spTree, mergedPh, themeColors, sRels, sIdx + 1, null);

      slides.push({
        uid: 's_' + (state.nextId++),
        fileId: fileId,
        fileName: file.name,
        fileColor: palette.dot,
        fileOrder: 0,
        slideNum: sIdx + 1,
        slideW_emu: slideW_emu,
        slideH_emu: slideH_emu,
        background: bg,
        elements: elements,
        mediaImages: mediaImages,
        selected: false
      });

      if (sIdx % 6 === 5) await yieldUi();
    }

    return slides;
  }

  /* ----- Undo / Redo Snapshot Helpers ----- */
  function captureOrderSnapshot() {
    return {
      files: state.files.map(function (f) { return Object.assign({}, f); }),
      slides: state.slides.slice(),
      deletedSlides: state.deletedSlides.slice()
    };
  }

  function pushHistory() {
    state.history.push(captureOrderSnapshot());
    if (state.history.length > MAX_HISTORY) state.history.shift();
    state.redo = [];
  }

  function applySnapshot(snap) {
    if (!snap) return;
    state.files = snap.files.map(function (f) { return Object.assign({}, f); });
    state.slides = snap.slides.slice();
    state.deletedSlides = snap.deletedSlides.slice();
    if (state.activeFileFilter !== 'all' && !state.files.some(function (f) { return f.id === state.activeFileFilter; })) {
      state.activeFileFilter = 'all';
    }
    syncAllUI();
  }

  function doUndo() {
    if (!state.history.length || state.isBusy) return;
    state.redo.push(captureOrderSnapshot());
    applySnapshot(state.history.pop());
  }

  function doRedo() {
    if (!state.redo.length || state.isBusy) return;
    state.history.push(captureOrderSnapshot());
    applySnapshot(state.redo.pop());
  }

  /* ----- Workspace Control Updates & Rendering ----- */
  function showNotice(msg, isErr) {
    if (!dom.pptDocNotice || !dom.pptDocNoticeText) return;
    dom.pptDocNoticeText.textContent = msg;
    dom.pptDocNotice.classList.toggle('is-err', !!isErr);
    dom.pptDocNotice.classList.remove('hide');
  }

  function hideNotice() {
    if (dom.pptDocNotice) dom.pptDocNotice.classList.add('hide');
  }

  function updateWorkspaceControls() {
    var hasFiles = state.files.length > 0;
    var visibleSlides = getVisibleSlides();
    var sheets = buildSheets(visibleSlides);
    var hasSlides = state.slides.length > 0;
    var hasVisibleSheets = sheets.length > 0;
    var selectedSheetCount = sheets.filter(function (s) { return s.selected; }).length;
    var totalBytes = state.files.reduce(function (a, f) { return a + f.size; }, 0);

    if (dom.pptMetaStats) {
      var fCount = state.files.length;
      var sCount = visibleSlides.length;
      dom.pptMetaStats.textContent = isAr()
        ? (toArabicIndic(fCount) + ' ' + tr('ppt_stat_files', 'ملفات') + ' · ' + toArabicIndic(sCount) + ' ' + tr('ppt_stat_slides', 'شرائح') + ' · ' + formatBytes(totalBytes))
        : (fCount + ' ' + (fCount === 1 ? 'file' : 'files') + ' · ' + sCount + ' ' + (sCount === 1 ? 'slide' : 'slides') + ' · ' + formatBytes(totalBytes));
    }

    if (dom.pptFileCountMeta) {
      dom.pptFileCountMeta.textContent = isAr() ? toArabicIndic(state.files.length) : String(state.files.length);
    }

    if (dom.btnPptClearAll) dom.btnPptClearAll.disabled = state.isBusy || (!hasFiles && !hasSlides);
    if (dom.btnPptUndo) dom.btnPptUndo.disabled = state.isBusy || state.history.length === 0;
    if (dom.btnPptMobUndo) dom.btnPptMobUndo.disabled = state.isBusy || state.history.length === 0;
    if (dom.btnPptRedo) dom.btnPptRedo.disabled = state.isBusy || state.redo.length === 0;
    if (dom.btnPptRestore) {
      dom.btnPptRestore.classList.toggle('hide', state.deletedSlides.length === 0);
      dom.btnPptRestore.disabled = state.isBusy || state.deletedSlides.length === 0;
    }

    var canExport = !state.isBusy && hasSlides;
    if (dom.btnPptExport) dom.btnPptExport.disabled = !canExport;
    if (dom.btnPptTopMobExport) dom.btnPptTopMobExport.disabled = !canExport;
    if (dom.btnPptMobExport) dom.btnPptMobExport.disabled = !canExport;

    if (dom.btnPptSelAll) dom.btnPptSelAll.disabled = state.isBusy || !hasVisibleSheets || selectedSheetCount === sheets.length;
    if (dom.btnPptSelOdd) dom.btnPptSelOdd.disabled = state.isBusy || !hasVisibleSheets;
    if (dom.btnPptSelEven) dom.btnPptSelEven.disabled = state.isBusy || !hasVisibleSheets;
    if (dom.btnPptDeselAll) dom.btnPptDeselAll.disabled = state.isBusy || selectedSheetCount === 0;
    if (dom.btnPptDelSel) {
      dom.btnPptDelSel.disabled = state.isBusy || selectedSheetCount === 0;
      var delLbl = tr('pdf_ms_del_selected', 'Delete Selected (0)').replace(/\(\s*[0-9\u0660-\u0669]+\s*\)/, '(' + (isAr() ? toArabicIndic(selectedSheetCount) : selectedSheetCount) + ')');
      dom.btnPptDelSel.textContent = delLbl;
    }
    if (dom.btnPptDelOdd) dom.btnPptDelOdd.disabled = state.isBusy || sheets.length < 1;
    if (dom.btnPptDelEven) dom.btnPptDelEven.disabled = state.isBusy || sheets.length < 2;
    if (dom.btnPptReverseOrder) dom.btnPptReverseOrder.disabled = state.isBusy || state.slides.length < 2;
    if (dom.btnPptRestoreOrder) dom.btnPptRestoreOrder.disabled = state.isBusy || state.slides.length < 2;

    if (dom.pptBatchModeBox) {
      dom.pptBatchModeBox.classList.toggle('hide', state.files.length < 2);
    }
    if (dom.pptOutSuffix) {
      dom.pptOutSuffix.textContent = (state.files.length > 1 && state.batchMode === 'zip') ? '.zip' : '.pdf';
    }
    if (dom.pptCtaLabel) {
      var ctaKey = (state.files.length > 1 && state.batchMode === 'zip') ? 'pwt_zip_cta' : 'pwt_export_cta';
      dom.pptCtaLabel.textContent = tr(ctaKey, ctaKey === 'pwt_zip_cta' ? 'Convert & Download ZIP' : 'Convert & Download PDF');
    }
    if (dom.btnPptTopMobExport) {
      var mobSpan = dom.btnPptTopMobExport.querySelector('span');
      if (mobSpan) {
        var mKey = (state.files.length > 1 && state.batchMode === 'zip') ? 'pwt_zip_cta' : 'pwt_export_cta';
        mobSpan.textContent = tr(mKey, mKey === 'pwt_zip_cta' ? 'Convert & Download ZIP' : 'Convert & Download PDF');
      }
    }
    if (dom.btnPptMobExport) {
      var bKey = (state.files.length > 1 && state.batchMode === 'zip') ? 'pwt_zip_cta' : 'pwt_export_cta';
      dom.btnPptMobExport.textContent = tr(bKey, bKey === 'pwt_zip_cta' ? 'Convert & Download ZIP' : 'Convert & Download PDF');
    }

    if (dom.pptDropzone && dom.pptPreviewScroll) {
      dom.pptDropzone.classList.toggle('hide', hasSlides);
      dom.pptPreviewScroll.classList.toggle('hide', !hasSlides);
    }
  }

  function renderFileQueue() {
    if (!dom.pptFileList) return;
    dom.pptFileList.replaceChildren();
    if (!state.files.length) {
      var emp = document.createElement('p');
      emp.className = 'ppt-file-empty';
      emp.setAttribute('data-i18n', 'ppt_no_files');
      emp.textContent = tr('ppt_no_files', 'No presentations loaded yet.');
      dom.pptFileList.appendChild(emp);
      return;
    }

    for (var i = 0; i < state.files.length; i++) {
      (function (fileObj, idx) {
        var slideCount = state.slides.filter(function (s) { return s.fileId === fileObj.id; }).length;
        var item = document.createElement('div');
        item.className = 'ppt-file-item';
        item.style.setProperty('--file-dot', fileObj.palette.dot);

        var info = document.createElement('div');
        info.className = 'ppt-file-item-info';

        var dot = document.createElement('span');
        dot.className = 'ppt-file-dot';
        dot.style.background = fileObj.palette.dot;

        var ext = document.createElement('span');
        ext.className = 'ppt-file-ext';
        ext.textContent = '.' + fileObj.ext.toUpperCase();

        var nm = document.createElement('span');
        nm.className = 'ppt-file-name';
        nm.textContent = fileObj.name;
        nm.title = fileObj.name;

        var pgs = document.createElement('span');
        pgs.className = 'ppt-file-pgs';
        pgs.textContent = isAr() ? toArabicIndic(slideCount) + ' ش' : slideCount + 's';

        info.appendChild(dot);
        info.appendChild(ext);
        info.appendChild(nm);
        info.appendChild(pgs);

        var acts = document.createElement('div');
        acts.className = 'ppt-file-actions';

        var upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'ppt-file-act';
        upBtn.textContent = '\u25B2';
        upBtn.disabled = idx === 0 || state.isBusy;
        upBtn.setAttribute('aria-label', 'Move presentation up');
        upBtn.addEventListener('click', function () { moveFile(idx, -1); });

        var dnBtn = document.createElement('button');
        dnBtn.type = 'button';
        dnBtn.className = 'ppt-file-act';
        dnBtn.textContent = '\u25BC';
        dnBtn.disabled = idx === state.files.length - 1 || state.isBusy;
        dnBtn.setAttribute('aria-label', 'Move presentation down');
        dnBtn.addEventListener('click', function () { moveFile(idx, 1); });

        var rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'ppt-file-act is-del';
        rmBtn.textContent = '\u00D7';
        rmBtn.disabled = state.isBusy;
        rmBtn.setAttribute('aria-label', 'Remove presentation');
        rmBtn.addEventListener('click', function () { removeFile(fileObj.id); });

        acts.appendChild(upBtn);
        acts.appendChild(dnBtn);
        acts.appendChild(rmBtn);

        item.appendChild(info);
        item.appendChild(acts);
        dom.pptFileList.appendChild(item);
      })(state.files[i], i);
    }
  }

  function renderFilterStrip() {
    if (!dom.pptDocStrip) return;
    dom.pptDocStrip.replaceChildren();
    if (state.files.length < 2) {
      dom.pptDocStrip.classList.add('hide');
      return;
    }
    dom.pptDocStrip.classList.remove('hide');

    var allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'ppt-doc-pill' + (state.activeFileFilter === 'all' ? ' is-active' : '');
    allBtn.textContent = tr('ppt_all_decks', 'All Decks') + ' (' + (isAr() ? toArabicIndic(state.slides.length) : state.slides.length) + ')';
    allBtn.addEventListener('click', function () {
      state.activeFileFilter = 'all';
      renderFilterStrip();
      renderPreviewGallery();
      updateWorkspaceControls();
    });
    dom.pptDocStrip.appendChild(allBtn);

    for (var i = 0; i < state.files.length; i++) {
      (function (f) {
        var cnt = state.slides.filter(function (s) { return s.fileId === f.id; }).length;
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'ppt-doc-pill' + (state.activeFileFilter === f.id ? ' is-active' : '');
        var d = document.createElement('span');
        d.className = 'ppt-doc-dot';
        d.style.background = f.palette.dot;
        var t = document.createElement('span');
        t.textContent = f.name + ' (' + (isAr() ? toArabicIndic(cnt) : cnt) + ')';
        b.appendChild(d);
        b.appendChild(t);
        b.addEventListener('click', function () {
          state.activeFileFilter = f.id;
          renderFilterStrip();
          renderPreviewGallery();
          updateWorkspaceControls();
        });
        dom.pptDocStrip.appendChild(b);
      })(state.files[i]);
    }
  }

  function renderPreviewGallery() {
    if (!dom.pptSheetsWrap) return;
    var oldCanvases = dom.pptSheetsWrap.querySelectorAll('canvas');
    for (var oc = 0; oc < oldCanvases.length; oc++) zeroCanvas(oldCanvases[oc]);
    dom.pptSheetsWrap.replaceChildren();

    var visibleSlides = getVisibleSlides();
    var sheets = buildSheets(visibleSlides);
    if (!sheets.length) return;

    dom.pptSheetsWrap.className = 'ppt-sheets-wrap is-zoom-' + state.zoomSize + (sheets.length === 1 ? ' is-single' : '');
    var pt = getTargetPagePoints();
    var ar = pt.ptW / pt.ptH;
    var thumbW = state.zoomSize === 'lg' ? 840 : state.zoomSize === 'sm' ? 460 : 620;
    var thumbH = Math.max(180, Math.round(thumbW / ar));

    for (var i = 0; i < sheets.length; i++) {
      (function (sheet, sheetIdx) {
        var card = document.createElement('article');
        card.className = 'ppt-page-card' + (sheet.selected ? ' is-selected' : '');
        card.setAttribute('role', 'listitem');

        var head = document.createElement('div');
        head.className = 'ppt-page-card-head';

        var tag = document.createElement('label');
        tag.className = 'ppt-page-tag';

        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'ppt-page-check';
        chk.checked = sheet.selected;
        chk.setAttribute('aria-label', (isAr() ? 'تحديد الصفحة ' : 'Select page ') + sheet.index);
        chk.addEventListener('change', function () {
          var val = chk.checked;
          for (var u = 0; u < sheet.slideUids.length; u++) {
            var sl = state.slides.find(function (x) { return x.uid === sheet.slideUids[u]; });
            if (sl) sl.selected = val;
          }
          card.classList.toggle('is-selected', val);
          updateWorkspaceControls();
        });

        var dot = document.createElement('span');
        dot.className = 'ppt-doc-dot';
        dot.style.background = sheet.fileColor || '#ea580c';

        var titleSpan = document.createElement('span');
        if (state.layoutMode === 'single' && sheet.slides[0]) {
          titleSpan.textContent = isAr()
            ? (tr('ppt_slide_word', 'شريحة') + ' ' + toArabicIndic(sheet.slides[0].slideNum))
            : (tr('ppt_slide_word', 'Slide') + ' ' + sheet.slides[0].slideNum);
        } else {
          var firstN = sheet.slides[0].slideNum;
          var lastN = sheet.slides[sheet.slides.length - 1].slideNum;
          titleSpan.textContent = isAr()
            ? ('شرائح ' + toArabicIndic(firstN) + '–' + toArabicIndic(lastN))
            : ('Slides ' + firstN + '–' + lastN);
        }

        tag.appendChild(chk);
        tag.appendChild(dot);
        tag.appendChild(titleSpan);

        var actions = document.createElement('div');
        actions.className = 'ppt-page-actions';

        var pageNum = document.createElement('span');
        pageNum.className = 'ppt-page-num-lbl';
        pageNum.textContent = '#' + (isAr() ? toArabicIndic(sheet.index) : sheet.index);

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'ppt-card-del';
        delBtn.setAttribute('aria-label', tr('pdf_ms_del_page', 'Delete page'));
        delBtn.title = tr('pdf_ms_del_page', 'Delete page');
        delBtn.appendChild(createIconSvg(TRASH_ICON_PATHS, 14));
        delBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          deleteSlideUids(sheet.slideUids);
        });

        actions.appendChild(pageNum);
        actions.appendChild(delBtn);

        head.appendChild(tag);
        head.appendChild(actions);

        var frame = document.createElement('div');
        frame.className = 'ppt-sheet-frame';
        frame.style.setProperty('--sheet-ar', ar.toFixed(4));
        frame.addEventListener('click', function () { openPreviewModal(sheetIdx); });

        var cv = document.createElement('canvas');
        cv.className = 'ppt-sheet-canvas';
        renderSheetToCanvas(sheet, cv, thumbW, thumbH);

        var zoomBtn = document.createElement('button');
        zoomBtn.type = 'button';
        zoomBtn.className = 'ppt-zoom-btn';
        zoomBtn.setAttribute('aria-label', tr('pdf_full_page_preview', 'Full Page Preview'));
        zoomBtn.appendChild(createIconSvg(['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.3-4.3', 'M11 8v6', 'M8 11h6'], 15));
        zoomBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          openPreviewModal(sheetIdx);
        });

        frame.appendChild(cv);
        frame.appendChild(zoomBtn);

        card.appendChild(head);
        card.appendChild(frame);
        dom.pptSheetsWrap.appendChild(card);
      })(sheets[i], i);
    }
  }

  function syncAllUI() {
    renderFileQueue();
    renderFilterStrip();
    renderPreviewGallery();
    updateWorkspaceControls();
  }

  /* ----- Queue & Slide Mutations (with Undo/Redo) ----- */
  function moveFile(idx, delta) {
    var target = idx + delta;
    if (target < 0 || target >= state.files.length) return;
    pushHistory();
    var tmp = state.files[idx];
    state.files[idx] = state.files[target];
    state.files[target] = tmp;

    var orderMap = {};
    for (var i = 0; i < state.files.length; i++) {
      orderMap[state.files[i].id] = i;
    }
    state.slides.sort(function (a, b) {
      var oa = orderMap[a.fileId] !== undefined ? orderMap[a.fileId] : 999;
      var ob = orderMap[b.fileId] !== undefined ? orderMap[b.fileId] : 999;
      if (oa !== ob) return oa - ob;
      return a.slideNum - b.slideNum;
    });
    syncAllUI();
  }

  function removeFile(fileId) {
    pushHistory();
    state.files = state.files.filter(function (f) { return f.id !== fileId; });
    state.slides = state.slides.filter(function (s) { return s.fileId !== fileId; });
    state.deletedSlides = state.deletedSlides.filter(function (s) { return s.fileId !== fileId; });
    if (state.activeFileFilter === fileId) state.activeFileFilter = 'all';
    if (!state.files.length && !state.outputNameDirty) {
      state.outputName = 'presentation-slides';
      if (dom.inpPptOutName) dom.inpPptOutName.value = state.outputName;
    }
    syncAllUI();
  }

  function deleteSlideUids(uids) {
    if (!uids || !uids.length) return;
    pushHistory();
    var set = {};
    for (var i = 0; i < uids.length; i++) set[uids[i]] = true;
    var kept = [];
    for (var j = 0; j < state.slides.length; j++) {
      var sl = state.slides[j];
      if (set[sl.uid]) {
        sl.selected = false;
        state.deletedSlides.push(sl);
      } else {
        kept.push(sl);
      }
    }
    state.slides = kept;
    syncAllUI();
  }

  function restoreDeletedSlides() {
    if (!state.deletedSlides.length || state.isBusy) return;
    pushHistory();
    state.slides = state.slides.concat(state.deletedSlides);
    state.deletedSlides = [];
    restoreOriginalSlideOrder(true);
    syncAllUI();
  }

  function restoreOriginalSlideOrder(skipHistory) {
    if (!skipHistory) pushHistory();
    var fileRank = {};
    for (var i = 0; i < state.files.length; i++) fileRank[state.files[i].id] = i;
    state.slides.sort(function (a, b) {
      var fa = fileRank[a.fileId] !== undefined ? fileRank[a.fileId] : 999;
      var fb = fileRank[b.fileId] !== undefined ? fileRank[b.fileId] : 999;
      if (fa !== fb) return fa - fb;
      return a.slideNum - b.slideNum;
    });
    if (!skipHistory) syncAllUI();
  }

  function clearAllWorkspace() {
    if (state.isBusy) return;
    state.files = [];
    state.slides = [];
    state.deletedSlides = [];
    state.history = [];
    state.redo = [];
    state.activeFileFilter = 'all';
    state.outputName = 'presentation-slides';
    state.outputNameDirty = false;
    if (dom.inpPptOutName) dom.inpPptOutName.value = state.outputName;
    hideNotice();
    var oldCanvases = dom.pptSheetsWrap ? dom.pptSheetsWrap.querySelectorAll('canvas') : [];
    for (var i = 0; i < oldCanvases.length; i++) zeroCanvas(oldCanvases[i]);
    syncAllUI();
  }

  /* ----- Full-Screen 94vh Modal Preview + 500% Zoom ----- */
  function openPreviewModal(sheetIdx) {
    var sheets = buildSheets(getVisibleSlides());
    if (!sheets.length) return;
    state.modalIdx = Math.max(0, Math.min(sheets.length - 1, sheetIdx));
    state.modalZoom = 1;
    renderModalPage();
    if (dom.pptPreviewModal) dom.pptPreviewModal.classList.add('is-open');
  }

  function closePreviewModal() {
    if (dom.pptPreviewModal) dom.pptPreviewModal.classList.remove('is-open');
    zeroCanvas(dom.pptModalCanvas);
    state.modalIdx = -1;
  }

  function renderModalPage() {
    var sheets = buildSheets(getVisibleSlides());
    if (!sheets.length || state.modalIdx < 0) return;
    if (state.modalIdx >= sheets.length) state.modalIdx = sheets.length - 1;
    var sheet = sheets[state.modalIdx];

    var pt = getTargetPagePoints();
    var ar = pt.ptW / pt.ptH;
    var baseW = Math.round(pt.ptW * 1.85);
    var baseH = Math.round(pt.ptH * 1.85);
    renderSheetToCanvas(sheet, dom.pptModalCanvas, baseW, baseH);

    if (dom.pptModalStage) {
      dom.pptModalStage.style.setProperty('--page-ar', ar.toFixed(4));
      if (state.modalZoom > 1.01) {
        dom.pptModalStage.classList.add('is-detail-zoom');
        dom.pptModalStage.style.height = Math.round(state.modalZoom * 100) + '%';
      } else {
        dom.pptModalStage.classList.remove('is-detail-zoom');
        dom.pptModalStage.style.height = '100%';
      }
    }
    if (dom.pptModalTitle) {
      dom.pptModalTitle.textContent = sheet.fileName + ' — ' + tr('pdf_full_page_preview', 'Full Page Preview') + ' (' + Math.round(state.modalZoom * 100) + '%)';
    }
    if (dom.pptModalCounter) {
      var curStr = isAr() ? toArabicIndic(state.modalIdx + 1) : String(state.modalIdx + 1);
      var totStr = isAr() ? toArabicIndic(sheets.length) : String(sheets.length);
      dom.pptModalCounter.textContent = curStr + ' / ' + totStr;
    }
    if (dom.btnPptModalPrev) dom.btnPptModalPrev.disabled = state.modalIdx <= 0;
    if (dom.btnPptModalNext) dom.btnPptModalNext.disabled = state.modalIdx >= sheets.length - 1;
  }

  function adjustModalZoom(deltaOrFit) {
    if (deltaOrFit === 'fit') {
      state.modalZoom = 1;
    } else {
      state.modalZoom = Math.max(0.5, Math.min(5, Math.round((state.modalZoom + deltaOrFit) * 100) / 100));
    }
    renderModalPage();
  }

  /* ----- Incoming File Loading & Built-In Sample .PPTX Generator ----- */
  async function addPresentationFiles(fileList) {
    if (!fileList || !fileList.length || state.isBusy) return;
    var candidates = Array.prototype.slice.call(fileList);
    var curTotal = state.files.reduce(function (a, f) { return a + f.size; }, 0);

    state.isBusy = true;
    state.cancelFlag = false;
    updateWorkspaceControls();

    if (dom.pptStageProgress) dom.pptStageProgress.classList.remove('hide');
    if (dom.pptStageProgFill) dom.pptStageProgFill.style.width = '5%';

    var loadedAny = false;
    try {
      for (var i = 0; i < candidates.length; i++) {
        if (state.cancelFlag) break;
        var file = candidates[i];
        var extMatch = (file.name || '').match(/\.([^.]+)$/);
        var ext = extMatch ? extMatch[1].toLowerCase() : '';

        if (ext === 'ppt') {
          showNotice(tr('ppt_legacy_notice', 'Legacy PowerPoint 97-2003 (.ppt) files use an older binary format. Please open the deck in PowerPoint or Google Slides and Save As .pptx first.'), false);
          continue;
        }
        if (ext !== 'pptx' && ext !== 'ppsx') {
          showToast(tr('ppt_err_unsupported', 'Unsupported file type. Please choose .pptx or .ppsx presentations.'), 'error');
          continue;
        }
        if (curTotal + file.size > MAX_TOTAL_BYTES) {
          showToast(tr('ppt_err_size_cap', 'Combined presentation size exceeds the 100 MB offline limit.'), 'error');
          break;
        }

        if (dom.pptStageProgFile) dom.pptStageProgFile.textContent = file.name;
        if (dom.pptStageProgSub) dom.pptStageProgSub.textContent = tr('ppt_reading_slides', 'Reading presentation slides...');

        var palette = FILE_PALETTE[state.fileColorIdx % FILE_PALETTE.length];
        state.fileColorIdx++;
        var fileId = 'deck_' + (state.nextId++);

        try {
          var parsedSlides = await parsePptxFile(file, fileId, palette, function (cur, tot) {
            var pct = Math.max(8, Math.min(98, Math.round((cur / tot) * 100)));
            if (dom.pptStageProgFill) dom.pptStageProgFill.style.width = pct + '%';
            if (dom.pptStageProgSub) {
              dom.pptStageProgSub.textContent = (isAr()
                ? ('قراءة الشريحة ' + toArabicIndic(cur) + ' من ' + toArabicIndic(tot))
                : ('Reading slide ' + cur + ' of ' + tot));
            }
          });

          if (parsedSlides.length > 0 && !state.cancelFlag) {
            if (state.files.length > 0) pushHistory();
            curTotal += file.size;
            state.files.push({
              id: fileId,
              name: file.name,
              size: file.size,
              ext: ext,
              palette: palette
            });
            for (var ps = 0; ps < parsedSlides.length; ps++) {
              state.slides.push(parsedSlides[ps]);
            }
            if (!state.outputNameDirty && state.files.length === 1) {
              state.outputName = sanitizeFilename(file.name, 'presentation-slides');
              if (dom.inpPptOutName) dom.inpPptOutName.value = state.outputName;
            }
            loadedAny = true;
          }
        } catch (err) {
          if (err && err.message === 'ENCRYPTED_PPT') {
            var encMsg = (file.name ? file.name + ' — ' : '') + tr('office_err_encrypted', 'Cannot open this document because it is password-protected or encrypted. Please remove the password first, then upload it again.');
            showNotice(encMsg, true);
            showToast(encMsg, 'error');
          } else if (err && err.message === 'LEGACY_PPT') {
            showNotice(tr('ppt_legacy_notice', 'Legacy PowerPoint 97-2003 (.ppt) files use an older binary format. Please open the deck in PowerPoint or Google Slides and Save As .pptx first.'), false);
          } else {
            showToast(tr('ppt_err_parse', 'Could not read presentation slides. Please ensure it is a valid .pptx or .ppsx file.'), 'error');
          }
        }
      }
      if (loadedAny) hideNotice();
    } finally {
      state.isBusy = false;
      state.cancelFlag = false;
      if (dom.pptStageProgress) dom.pptStageProgress.classList.add('hide');
      syncAllUI();
    }
  }

  function escapeXml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function makeSampleChartPngBytes(ar) {
    return new Promise(function (resolve) {
      var cv = document.createElement('canvas');
      cv.width = 760;
      cv.height = 420;
      var ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 760, 420);

      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1.5;
      for (var g = 0; g < 4; g++) {
        var gy = 70 + g * 75;
        ctx.beginPath();
        ctx.moveTo(60, gy);
        ctx.lineTo(710, gy);
        ctx.stroke();
      }

      var labels = ar ? ['الربع الأول', 'الربع الثاني', 'الربع الثالث', 'الربع الرابع'] : ['Q1', 'Q2', 'Q3', 'Q4'];
      var vals = [0.46, 0.64, 0.78, 0.94];
      var colors = ['#60a5fa', '#3b82f6', '#1a5fff', '#059669'];
      for (var i = 0; i < 4; i++) {
        var bx = 95 + i * 155;
        var bh = vals[i] * 235;
        var by = 320 - bh;
        ctx.fillStyle = colors[i];
        drawRoundedRectPath(ctx, bx, by, 86, bh, 8);
        ctx.fill();

        ctx.fillStyle = '#0f172a';
        ctx.font = '700 20px ' + SLIDE_FONT_FAMILY;
        ctx.textAlign = 'center';
        ctx.fillText(Math.round(vals[i] * 100) + '%', bx + 43, by - 12);

        ctx.fillStyle = '#475569';
        ctx.font = '700 18px ' + SLIDE_FONT_FAMILY;
        ctx.fillText(labels[i], bx + 43, 355);
      }

      ctx.fillStyle = '#0f172a';
      ctx.font = '800 22px ' + SLIDE_FONT_FAMILY;
      ctx.textAlign = ar ? 'right' : 'left';
      ctx.fillText(
        ar ? 'معدل إنجاز الأهداف الفصلية (%)' : 'Quarterly Target Completion (%)',
        ar ? 705 : 60,
        42
      );

      cv.toBlob(function (blob) {
        zeroCanvas(cv);
        if (!blob) {
          resolve(new Uint8Array(0));
          return;
        }
        blob.arrayBuffer().then(function (b) { resolve(new Uint8Array(b)); });
      }, 'image/png');
    });
  }

  async function loadSamplePptxFile() {
    if (state.isBusy) return;
    var ar = isAr();
    var chartPng = await makeSampleChartPngBytes(ar);
    var zip = new JSZip();

    zip.file('[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
      '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
      '<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
      '<Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
      '<Override PartName="/ppt/slides/slide3.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
      '<Override PartName="/ppt/slides/slide4.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>' +
      '</Types>'
    );

    zip.file('_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
      '</Relationships>'
    );

    zip.file('ppt/presentation.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:sldIdLst>' +
      '<p:sldId id="256" r:id="rId1"/>' +
      '<p:sldId id="257" r:id="rId2"/>' +
      '<p:sldId id="258" r:id="rId3"/>' +
      '<p:sldId id="259" r:id="rId4"/>' +
      '</p:sldIdLst>' +
      '<p:sldSz cx="12192000" cy="6858000"/>' +
      '</p:presentation>'
    );

    zip.file('ppt/_rels/presentation.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide3.xml"/>' +
      '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide4.xml"/>' +
      '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>' +
      '</Relationships>'
    );

    zip.file('ppt/theme/theme1.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Clean">' +
      '<a:themeElements><a:clrScheme name="Clean">' +
      '<a:dk1><a:srgbClr val="0F172A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
      '<a:dk2><a:srgbClr val="1E293B"/></a:dk2><a:lt2><a:srgbClr val="F1F5F9"/></a:lt2>' +
      '<a:accent1><a:srgbClr val="1A5FFF"/></a:accent1><a:accent2><a:srgbClr val="EA580C"/></a:accent2>' +
      '<a:accent3><a:srgbClr val="059669"/></a:accent3><a:accent4><a:srgbClr val="7C3AED"/></a:accent4>' +
      '<a:accent5><a:srgbClr val="0284C7"/></a:accent5><a:accent6><a:srgbClr val="D97706"/></a:accent6>' +
      '<a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>' +
      '</a:clrScheme></a:themeElements></a:theme>'
    );

    var rtlFlag = ar ? ' rtl="1" algn="r"' : ' rtl="0" algn="l"';
    var ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

    /* Slide 1: Dark Theme Cover (ideal for testing Ink-Saver toggle) */
    var s1Title = ar ? 'التقرير الاستراتيجي والأداء الفصلي' : 'Quarterly Executive Strategy Review';
    var s1Sub = ar ? 'ملخص الإنجازات، مؤشرات النمو، وخطة الربع القادم' : 'Key milestones, growth analytics, and upcoming priorities';
    var s1Badge = ar ? 'عرض تقديمي تجريبي · محفوظ محلياً ١٠٠٪' : 'SAMPLE DECK · 100% PRIVATE CONVERSION';
    zip.file('ppt/slides/slide1.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sld ' + ns + '><p:cSld>' +
      '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></p:bgPr></p:bg>' +
      '<p:spTree>' +
      '<p:sp><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="240000"/></a:xfrm><a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="1A5FFF"/></a:solidFill></p:spPr></p:sp>' +
      '<p:sp><p:spPr><a:xfrm><a:off x="' + (ar ? '7300000' : '900000') + '" y="1400000"/><a:ext cx="4000000" cy="520000"/></a:xfrm><a:prstGeom prst="roundRect"/><a:solidFill><a:srgbClr val="EA580C"/></a:solidFill></p:spPr>' +
      '<p:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"' + (ar ? ' rtl="1"' : '') + '/><a:r><a:rPr sz="1400" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>' + escapeXml(s1Badge) + '</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:sp><p:spPr><a:xfrm><a:off x="900000" y="2350000"/><a:ext cx="10400000" cy="1700000"/></a:xfrm><a:prstGeom prst="rect"/><a:noFill/></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:p><a:pPr' + rtlFlag + '/><a:r><a:rPr sz="4200" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>' + escapeXml(s1Title) + '</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:sp><p:spPr><a:xfrm><a:off x="900000" y="4250000"/><a:ext cx="10400000" cy="1000000"/></a:xfrm><a:prstGeom prst="rect"/><a:noFill/></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:p><a:pPr' + rtlFlag + '/><a:r><a:rPr sz="2200"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:rPr><a:t>' + escapeXml(s1Sub) + '</a:t></a:r></a:p></p:txBody></p:sp>' +
      '</p:spTree></p:cSld></p:sld>'
    );

    /* Slide 2: Agenda & Highlights */
    var s2Title = ar ? 'أبرز محاور الأداء والتطوير' : 'Strategic Highlights & Agenda';
    var s2Pts = ar
      ? ['نمو قاعدة العملاء بنسبة ٣٤٪ مقارنة بالربع الماضي', 'تطوير البنية السحابية وخفض زمن الاستجابة إلى النصف', 'إطلاق تجربة المذاكرة والطباعة الذكية للطلاب', 'توسيع الشراكات الإقليمية في أسواق الشرق الأوسط وأوروبا']
      : ['Expanded active customer retention by 34% quarter-over-quarter', 'Cut document rendering latency in half across desktop and mobile', 'Launched Ink-Saver study handouts (2, 4 & 6 slides per sheet)', 'Onboarded enterprise teams across EMEA and North America'];
    var s2Paras = s2Pts.map(function (ptTxt) {
      return '<a:p><a:pPr' + rtlFlag + '><a:buChar char="•"/></a:pPr><a:r><a:rPr sz="2000"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:rPr><a:t>' + escapeXml(ptTxt) + '</a:t></a:r></a:p>';
    }).join('');
    zip.file('ppt/slides/slide2.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sld ' + ns + '><p:cSld>' +
      '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></p:bgPr></p:bg>' +
      '<p:spTree>' +
      '<p:sp><p:spPr><a:xfrm><a:off x="900000" y="650000"/><a:ext cx="10400000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"/><a:noFill/></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:p><a:pPr' + rtlFlag + '/><a:r><a:rPr sz="3200" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>' + escapeXml(s2Title) + '</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:sp><p:spPr><a:xfrm><a:off x="900000" y="1850000"/><a:ext cx="10400000" cy="4000000"/></a:xfrm><a:prstGeom prst="roundRect"/><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></p:spPr>' +
      '<p:txBody><a:bodyPr lIns="320000" rIns="320000" tIns="260000" bIns="260000"/>' + s2Paras + '</p:txBody></p:sp>' +
      '</p:spTree></p:cSld></p:sld>'
    );

    /* Slide 3: Embedded Chart Media */
    zip.file('ppt/media/chart1.png', chartPng);
    zip.file('ppt/slides/_rels/slide3.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/chart1.png"/>' +
      '</Relationships>'
    );
    var s3Title = ar ? 'مؤشر التقدم السنوي للمشاريع' : 'Annual Delivery Performance';
    var s3Note = ar ? 'تحسن مستمر في الأداء الفصلي مع الوصول إلى ٩٤٪ في الربع الرابع.' : 'Steady upward velocity reaching 94% completion in Q4 across all milestones.';
    zip.file('ppt/slides/slide3.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sld ' + ns + '><p:cSld>' +
      '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill></p:bgPr></p:bg>' +
      '<p:spTree>' +
      '<p:sp><p:spPr><a:xfrm><a:off x="900000" y="550000"/><a:ext cx="10400000" cy="800000"/></a:xfrm><a:prstGeom prst="rect"/><a:noFill/></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:p><a:pPr' + rtlFlag + '/><a:r><a:rPr sz="3000" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>' + escapeXml(s3Title) + '</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:pic><p:blipFill><a:blip r:embed="rId1"/></p:blipFill><p:spPr><a:xfrm><a:off x="900000" y="1550000"/><a:ext cx="6800000" cy="3900000"/></a:xfrm><a:ln w="19050"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></p:spPr></p:pic>' +
      '<p:sp><p:spPr><a:xfrm><a:off x="8050000" y="1550000"/><a:ext cx="3250000" cy="3900000"/></a:xfrm><a:prstGeom prst="roundRect"/><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="1A5FFF"/></a:solidFill></a:ln></p:spPr>' +
      '<p:txBody><a:bodyPr anchor="ctr" lIns="220000" rIns="220000"/><a:p><a:pPr' + rtlFlag + '/><a:r><a:rPr sz="2800" b="1"><a:solidFill><a:srgbClr val="1A5FFF"/></a:solidFill></a:rPr><a:t>+48%</a:t></a:r></a:p><a:p><a:pPr' + rtlFlag + '/><a:r><a:rPr sz="1800"><a:solidFill><a:srgbClr val="334155"/></a:solidFill></a:rPr><a:t>' + escapeXml(s3Note) + '</a:t></a:r></a:p></p:txBody></p:sp>' +
      '</p:spTree></p:cSld></p:sld>'
    );

    /* Slide 4: Structured OOXML Table */
    var s4Title = ar ? 'ملخص الميزانية والأقسام' : 'Department Performance & Budget Summary';
    var tblRows = ar
      ? [
          ['القسم', 'الميزانية', 'الإنجاز', 'الحالة'],
          ['تطوير المنتجات', '$120,000', '96%', 'مكتمل'],
          ['التسويق والنمو', '$64,500', '92%', 'متقدم'],
          ['الدعم التشغيلي', '$41,000', '98%', 'ممتاز']
        ]
      : [
          ['Department', 'Budget', 'Completion', 'Status'],
          ['Product Engineering', '$120,000', '96%', 'On Track'],
          ['Growth & Marketing', '$64,500', '92%', 'Ahead'],
          ['Customer Operations', '$41,000', '98%', 'Exceeding']
        ];
    var trXml = tblRows.map(function (row, rIdx) {
      var fillHex = rIdx === 0 ? '1A5FFF' : (rIdx % 2 === 1 ? 'FFFFFF' : 'F1F5F9');
      var txtHex = rIdx === 0 ? 'FFFFFF' : '0F172A';
      var tcs = row.map(function (cellTxt) {
        return '<a:tc><a:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"' + (ar ? ' rtl="1"' : '') + '/><a:r><a:rPr sz="1600" b="' + (rIdx === 0 ? '1' : '0') + '"><a:solidFill><a:srgbClr val="' + txtHex + '"/></a:solidFill></a:rPr><a:t>' + escapeXml(cellTxt) + '</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="' + fillHex + '"/></a:solidFill></a:tcPr></a:tc>';
      }).join('');
      return '<a:tr h="860000">' + tcs + '</a:tr>';
    }).join('');

    zip.file('ppt/slides/slide4.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sld ' + ns + '><p:cSld>' +
      '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></p:bgPr></p:bg>' +
      '<p:spTree>' +
      '<p:sp><p:spPr><a:xfrm><a:off x="900000" y="600000"/><a:ext cx="10400000" cy="800000"/></a:xfrm><a:prstGeom prst="rect"/><a:noFill/></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:p><a:pPr' + rtlFlag + '/><a:r><a:rPr sz="3000" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>' + escapeXml(s4Title) + '</a:t></a:r></a:p></p:txBody></p:sp>' +
      '<p:graphicFrame><p:xfrm><a:off x="900000" y="1750000"/><a:ext cx="10400000" cy="3600000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblGrid>' +
      '<a:gridCol w="3200000"/><a:gridCol w="2400000"/><a:gridCol w="2400000"/><a:gridCol w="2400000"/>' +
      '</a:tblGrid>' + trXml + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>' +
      '</p:spTree></p:cSld></p:sld>'
    );

    var pptxBlob = await zip.generateAsync({ type: 'blob' });
    var sampleName = ar ? 'عرض-تقديمي-تجريبي.pptx' : 'Q4-Quarterly-Overview-Sample.pptx';
    var sampleFile = new File([pptxBlob], sampleName, {
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    });
    await addPresentationFiles([sampleFile]);
    updateWorkspaceControls();
  }

  /* ----- PDF & ZIP Export Pipeline ----- */
  async function buildPdfForSheets(sheets, onProgress) {
    var doc = await PDFDocument.create();
    var pt = getTargetPagePoints();
    var scale = pt.ptW >= 900 ? 2.1 : 2.35;
    var targetW = Math.round(pt.ptW * scale);
    var targetH = Math.round(pt.ptH * scale);
    var workCanvas = document.createElement('canvas');

    try {
      for (var i = 0; i < sheets.length; i++) {
        if (state.cancelFlag) throw new Error('CANCELLED');
        if (onProgress) onProgress(i + 1, sheets.length);

        renderSheetToCanvas(sheets[i], workCanvas, targetW, targetH);
        var blob = await new Promise(function (resolve) {
          workCanvas.toBlob(resolve, 'image/png');
        });
        if (!blob) throw new Error('PNG_ENCODE_FAIL');
        var pngBytes = new Uint8Array(await blob.arrayBuffer());
        var embedded = await doc.embedPng(pngBytes);
        var page = doc.addPage([pt.ptW, pt.ptH]);
        page.drawImage(embedded, { x: 0, y: 0, width: pt.ptW, height: pt.ptH });
        if (i % 3 === 2) await yieldUi();
      }
      return await doc.save();
    } finally {
      zeroCanvas(workCanvas);
    }
  }

  function triggerBlobDownload(bytes, mime, filename) {
    var blob = new Blob([bytes], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 100);
  }

  async function runExport() {
    if (state.isBusy || !state.slides.length) return;
    state.isBusy = true;
    state.cancelFlag = false;
    updateWorkspaceControls();
    if (dom.pptProgressBox) dom.pptProgressBox.classList.remove('hide');
    if (dom.pptProgressFill) dom.pptProgressFill.style.width = '4%';

    try {
      var outBase = sanitizeFilename(dom.inpPptOutName ? dom.inpPptOutName.value : state.outputName, 'presentation-slides');

      if (state.files.length > 1 && state.batchMode === 'zip') {
        var zip = new JSZip();
        var doneSlides = 0;
        var totalSlides = state.slides.length;
        for (var fIdx = 0; fIdx < state.files.length; fIdx++) {
          var fObj = state.files[fIdx];
          var deckSlides = state.slides.filter(function (s) { return s.fileId === fObj.id; });
          if (!deckSlides.length) continue;
          var deckSheets = buildSheets(deckSlides);
          var pdfBytes = await buildPdfForSheets(deckSheets, function (cur, tot) {
            var pct = Math.round(((doneSlides + (cur / tot) * deckSlides.length) / Math.max(1, totalSlides)) * 95);
            if (dom.pptProgressFill) dom.pptProgressFill.style.width = pct + '%';
            if (dom.pptProgressText) {
              dom.pptProgressText.textContent = (isAr() ? 'تصدير ' : 'Exporting ') + fObj.name + ' (' + cur + '/' + tot + ')';
            }
          });
          doneSlides += deckSlides.length;
          var numPrefix = String(fIdx + 1).padStart(2, '0');
          zip.file(numPrefix + '-' + sanitizeFilename(fObj.name, 'deck') + '.pdf', pdfBytes);
        }
        var zipBytes = await zip.generateAsync({ type: 'uint8array' });
        if (dom.pptProgressFill) dom.pptProgressFill.style.width = '100%';
        triggerBlobDownload(zipBytes, 'application/zip', outBase + '.zip');
        showToast(tr('ppt_export_done_zip', 'ZIP archive of presentation PDFs downloaded.'), 'success');
      } else {
        var allSheets = buildSheets(state.slides);
        var singleBytes = await buildPdfForSheets(allSheets, function (cur, tot) {
          var pct = Math.round((cur / Math.max(1, tot)) * 96);
          if (dom.pptProgressFill) dom.pptProgressFill.style.width = pct + '%';
          if (dom.pptProgressText) {
            dom.pptProgressText.textContent = isAr()
              ? ('تجهيز الصفحة ' + toArabicIndic(cur) + ' من ' + toArabicIndic(tot))
              : ('Rendering page ' + cur + ' of ' + tot);
          }
        });
        if (dom.pptProgressFill) dom.pptProgressFill.style.width = '100%';
        triggerBlobDownload(singleBytes, 'application/pdf', outBase + '.pdf');
        showToast(tr('ppt_export_done_pdf', 'Your PDF presentation is ready and downloaded.'), 'success');
      }
    } catch (err) {
      if (!err || err.message !== 'CANCELLED') {
        showToast(tr('ppt_err_export', 'Could not create the PDF. Please try again.'), 'error');
      }
    } finally {
      state.isBusy = false;
      state.cancelFlag = false;
      if (dom.pptProgressBox) dom.pptProgressBox.classList.add('hide');
      if (dom.pptProgressFill) dom.pptProgressFill.style.width = '0%';
      updateWorkspaceControls();
    }
  }

  /* ----- Event Binding ----- */
  function bindEvents() {
    function openPicker() {
      if (dom.pptFileInput && !state.isBusy) dom.pptFileInput.click();
    }

    if (dom.btnPptAddFiles) dom.btnPptAddFiles.addEventListener('click', openPicker);
    if (dom.btnPptInlineAdd) dom.btnPptInlineAdd.addEventListener('click', openPicker);
    if (dom.btnPptMobAdd) dom.btnPptMobAdd.addEventListener('click', openPicker);
    if (dom.pptDropCard) {
      dom.pptDropCard.addEventListener('click', function (e) {
        if (e.target && e.target.closest('#btnPptSampleDrop')) return;
        openPicker();
      });
      dom.pptDropCard.addEventListener('keydown', function (e) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          openPicker();
        }
      });
    }
    if (dom.pptFileInput) {
      dom.pptFileInput.addEventListener('change', function () {
        if (dom.pptFileInput.files && dom.pptFileInput.files.length) {
          addPresentationFiles(dom.pptFileInput.files);
          dom.pptFileInput.value = '';
        }
      });
    }

    if (dom.pptStageDrop) {
      dom.pptStageDrop.addEventListener('dragover', function (e) {
        e.preventDefault();
        dom.pptStageDrop.classList.add('is-dragover');
      });
      dom.pptStageDrop.addEventListener('dragleave', function (e) {
        if (!dom.pptStageDrop.contains(e.relatedTarget)) {
          dom.pptStageDrop.classList.remove('is-dragover');
        }
      });
      dom.pptStageDrop.addEventListener('drop', function (e) {
        e.preventDefault();
        dom.pptStageDrop.classList.remove('is-dragover');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          addPresentationFiles(e.dataTransfer.files);
        }
      });
    }

    if (dom.btnPptSampleTop) dom.btnPptSampleTop.addEventListener('click', loadSamplePptxFile);
    if (dom.btnPptSampleDrop) dom.btnPptSampleDrop.addEventListener('click', function (e) {
      e.stopPropagation();
      loadSamplePptxFile();
    });

    if (dom.btnPptUndo) dom.btnPptUndo.addEventListener('click', doUndo);
    if (dom.btnPptMobUndo) dom.btnPptMobUndo.addEventListener('click', doUndo);
    if (dom.btnPptRedo) dom.btnPptRedo.addEventListener('click', doRedo);
    if (dom.btnPptRestore) dom.btnPptRestore.addEventListener('click', restoreDeletedSlides);
    if (dom.btnPptClearAll) dom.btnPptClearAll.addEventListener('click', clearAllWorkspace);
    if (dom.btnPptCloseNotice) dom.btnPptCloseNotice.addEventListener('click', hideNotice);

    if (dom.btnPptStageCancel) dom.btnPptStageCancel.addEventListener('click', function () { state.cancelFlag = true; });
    if (dom.btnPptCancel) dom.btnPptCancel.addEventListener('click', function () { state.cancelFlag = true; });

    if (dom.pptZoomSwitch) {
      dom.pptZoomSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-zoom]');
        if (!btn) return;
        state.zoomSize = btn.getAttribute('data-zoom') || 'md';
        var btns = dom.pptZoomSwitch.querySelectorAll('[data-zoom]');
        for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('is-active', btns[i] === btn);
        renderPreviewGallery();
      });
    }

    if (dom.btnPptSelOdd) dom.btnPptSelOdd.addEventListener('click', function () {
      var sheets = buildSheets(getVisibleSlides());
      for (var i = 0; i < sheets.length; i++) {
        var sel = i % 2 === 0;
        for (var u = 0; u < sheets[i].slideUids.length; u++) {
          var sl = state.slides.find(function (x) { return x.uid === sheets[i].slideUids[u]; });
          if (sl) sl.selected = sel;
        }
      }
      renderPreviewGallery();
      updateWorkspaceControls();
    });

    if (dom.btnPptSelEven) dom.btnPptSelEven.addEventListener('click', function () {
      var sheets = buildSheets(getVisibleSlides());
      for (var i = 0; i < sheets.length; i++) {
        var sel = i % 2 === 1;
        for (var u = 0; u < sheets[i].slideUids.length; u++) {
          var sl = state.slides.find(function (x) { return x.uid === sheets[i].slideUids[u]; });
          if (sl) sl.selected = sel;
        }
      }
      renderPreviewGallery();
      updateWorkspaceControls();
    });

    if (dom.btnPptSelAll) dom.btnPptSelAll.addEventListener('click', function () {
      var sheets = buildSheets(getVisibleSlides());
      for (var i = 0; i < sheets.length; i++) {
        for (var u = 0; u < sheets[i].slideUids.length; u++) {
          var sl = state.slides.find(function (x) { return x.uid === sheets[i].slideUids[u]; });
          if (sl) sl.selected = true;
        }
      }
      renderPreviewGallery();
      updateWorkspaceControls();
    });

    if (dom.btnPptDeselAll) dom.btnPptDeselAll.addEventListener('click', function () {
      for (var i = 0; i < state.slides.length; i++) state.slides[i].selected = false;
      renderPreviewGallery();
      updateWorkspaceControls();
    });

    if (dom.btnPptDelSel) dom.btnPptDelSel.addEventListener('click', function () {
      var sheets = buildSheets(getVisibleSlides());
      var uids = [];
      for (var i = 0; i < sheets.length; i++) {
        if (sheets[i].selected) uids = uids.concat(sheets[i].slideUids);
      }
      deleteSlideUids(uids);
    });

    if (dom.btnPptDelOdd) dom.btnPptDelOdd.addEventListener('click', function () {
      var sheets = buildSheets(getVisibleSlides());
      var uids = [];
      for (var i = 0; i < sheets.length; i++) {
        if (i % 2 === 0) uids = uids.concat(sheets[i].slideUids);
      }
      deleteSlideUids(uids);
    });

    if (dom.btnPptDelEven) dom.btnPptDelEven.addEventListener('click', function () {
      var sheets = buildSheets(getVisibleSlides());
      var uids = [];
      for (var i = 0; i < sheets.length; i++) {
        if (i % 2 === 1) uids = uids.concat(sheets[i].slideUids);
      }
      deleteSlideUids(uids);
    });

    if (dom.btnPptReverseOrder) dom.btnPptReverseOrder.addEventListener('click', function () {
      if (state.slides.length < 2) return;
      pushHistory();
      state.slides.reverse();
      syncAllUI();
    });

    if (dom.btnPptRestoreOrder) dom.btnPptRestoreOrder.addEventListener('click', function () {
      restoreOriginalSlideOrder(false);
    });

    if (dom.pptLayoutModeSwitch) {
      dom.pptLayoutModeSwitch.addEventListener('click', function (e) {
        var card = e.target.closest('[data-ppt-mode]');
        if (!card) return;
        state.layoutMode = card.getAttribute('data-ppt-mode') || 'single';
        var cards = dom.pptLayoutModeSwitch.querySelectorAll('[data-ppt-mode]');
        for (var i = 0; i < cards.length; i++) cards[i].classList.toggle('is-active', cards[i] === card);
        if (dom.pptHandoutBox) dom.pptHandoutBox.classList.toggle('hide', state.layoutMode !== 'handout');
        renderPreviewGallery();
        updateWorkspaceControls();
      });
    }

    if (dom.pptHandoutCountSwitch) {
      dom.pptHandoutCountSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ppt-perpage]');
        if (!btn) return;
        state.perPage = parseInt(btn.getAttribute('data-ppt-perpage') || '2', 10) || 2;
        var btns = dom.pptHandoutCountSwitch.querySelectorAll('[data-ppt-perpage]');
        for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('is-active', btns[i] === btn);
        renderPreviewGallery();
        updateWorkspaceControls();
      });
    }

    if (dom.chkPptInkSaver) dom.chkPptInkSaver.addEventListener('change', function () {
      state.inkSaver = !!dom.chkPptInkSaver.checked;
      renderPreviewGallery();
    });

    if (dom.chkPptSlideNums) dom.chkPptSlideNums.addEventListener('change', function () {
      state.showSlideNums = !!dom.chkPptSlideNums.checked;
      renderPreviewGallery();
    });

    if (dom.pptDirSwitch) {
      dom.pptDirSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ppt-dir]');
        if (!btn) return;
        state.textDir = btn.getAttribute('data-ppt-dir') || 'auto';
        var btns = dom.pptDirSwitch.querySelectorAll('[data-ppt-dir]');
        for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('is-active', btns[i] === btn);
        renderPreviewGallery();
      });
    }

    if (dom.pptPaperSizeSwitch) {
      dom.pptPaperSizeSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ppt-size]');
        if (!btn) return;
        state.paperSize = btn.getAttribute('data-ppt-size') || '16x9';
        var btns = dom.pptPaperSizeSwitch.querySelectorAll('[data-ppt-size]');
        for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('is-active', btns[i] === btn);
        if (dom.pptCustomSizeBox) dom.pptCustomSizeBox.classList.toggle('hide', state.paperSize !== 'custom');
        renderPreviewGallery();
      });
    }

    function updateCustomSize() {
      if (dom.inpPptCustomW) state.customW = Number(dom.inpPptCustomW.value) || 297;
      if (dom.inpPptCustomH) state.customH = Number(dom.inpPptCustomH.value) || 210;
      if (dom.selPptCustomUnit) state.customUnit = dom.selPptCustomUnit.value || 'mm';
      if (state.paperSize === 'custom') renderPreviewGallery();
    }
    if (dom.inpPptCustomW) dom.inpPptCustomW.addEventListener('input', updateCustomSize);
    if (dom.inpPptCustomH) dom.inpPptCustomH.addEventListener('input', updateCustomSize);
    if (dom.selPptCustomUnit) dom.selPptCustomUnit.addEventListener('change', updateCustomSize);

    if (dom.pptOrientSwitch) {
      dom.pptOrientSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ppt-orient]');
        if (!btn) return;
        state.orient = btn.getAttribute('data-ppt-orient') || 'landscape';
        var btns = dom.pptOrientSwitch.querySelectorAll('[data-ppt-orient]');
        for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('is-active', btns[i] === btn);
        renderPreviewGallery();
      });
    }

    if (dom.pptBatchSwitch) {
      dom.pptBatchSwitch.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ppt-batch]');
        if (!btn) return;
        state.batchMode = btn.getAttribute('data-ppt-batch') || 'merge';
        var btns = dom.pptBatchSwitch.querySelectorAll('[data-ppt-batch]');
        for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('is-active', btns[i] === btn);
        updateWorkspaceControls();
      });
    }

    if (dom.inpPptOutName) {
      dom.inpPptOutName.addEventListener('input', function () {
        state.outputNameDirty = true;
        state.outputName = dom.inpPptOutName.value;
      });
    }

    if (dom.btnPptExport) dom.btnPptExport.addEventListener('click', runExport);
    if (dom.btnPptTopMobExport) dom.btnPptTopMobExport.addEventListener('click', runExport);
    if (dom.btnPptMobExport) dom.btnPptMobExport.addEventListener('click', runExport);

    /* Mobile Dock Accordion Toggle */
    if (dom.btnPptDockToggle && dom.pptDock) {
      dom.btnPptDockToggle.addEventListener('click', function () {
        var open = dom.pptDock.classList.toggle('is-sheet-open');
        dom.btnPptDockToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
    if (dom.btnPptSheetClose && dom.pptDock) {
      dom.btnPptSheetClose.addEventListener('click', function () {
        dom.pptDock.classList.remove('is-sheet-open');
        if (dom.btnPptDockToggle) dom.btnPptDockToggle.setAttribute('aria-expanded', 'false');
      });
    }

    /* Full-Screen Modal Controls & Wheel Zoom */
    if (dom.btnPptModalClose) dom.btnPptModalClose.addEventListener('click', closePreviewModal);
    if (dom.pptPreviewModal) {
      dom.pptPreviewModal.addEventListener('click', function (e) {
        if (e.target === dom.pptPreviewModal) closePreviewModal();
      });
    }
    if (dom.btnPptModalZoomIn) dom.btnPptModalZoomIn.addEventListener('click', function () { adjustModalZoom(0.35); });
    if (dom.btnPptModalZoomOut) dom.btnPptModalZoomOut.addEventListener('click', function () { adjustModalZoom(-0.35); });
    if (dom.btnPptModalZoomFit) dom.btnPptModalZoomFit.addEventListener('click', function () { adjustModalZoom('fit'); });
    if (dom.btnPptModalPrev) dom.btnPptModalPrev.addEventListener('click', function () {
      if (state.modalIdx > 0) {
        state.modalIdx--;
        renderModalPage();
      }
    });
    if (dom.btnPptModalNext) dom.btnPptModalNext.addEventListener('click', function () {
      var sheets = buildSheets(getVisibleSlides());
      if (state.modalIdx < sheets.length - 1) {
        state.modalIdx++;
        renderModalPage();
      }
    });
    if (dom.pptModalBody) {
      dom.pptModalBody.addEventListener('wheel', function (e) {
        if (!dom.pptPreviewModal || !dom.pptPreviewModal.classList.contains('is-open')) return;
        e.preventDefault();
        adjustModalZoom(e.deltaY < 0 ? 0.25 : -0.25);
      }, { passive: false });
    }

    /* Keyboard Shortcuts (e.code for cross-layout reliability) */
    document.addEventListener('keydown', function (e) {
      var modalOpen = dom.pptPreviewModal && dom.pptPreviewModal.classList.contains('is-open');
      if (e.code === 'Escape') {
        if (modalOpen) {
          closePreviewModal();
        } else if (dom.pptDock && dom.pptDock.classList.contains('is-sheet-open')) {
          dom.pptDock.classList.remove('is-sheet-open');
        }
        return;
      }
      if (modalOpen) {
        if (e.code === 'ArrowLeft') {
          e.preventDefault();
          var goNext = isAr();
          var sheets = buildSheets(getVisibleSlides());
          if (goNext && state.modalIdx < sheets.length - 1) { state.modalIdx++; renderModalPage(); }
          else if (!goNext && state.modalIdx > 0) { state.modalIdx--; renderModalPage(); }
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          var goPrev = isAr();
          var sList = buildSheets(getVisibleSlides());
          if (goPrev && state.modalIdx > 0) { state.modalIdx--; renderModalPage(); }
          else if (!goPrev && state.modalIdx < sList.length - 1) { state.modalIdx++; renderModalPage(); }
        }
        return;
      }
      var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        doRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        runExport();
      }
    });

    /* Sync language switches dispatched by main.js on document */
    document.addEventListener('imgsfix:langchange', function () {
      syncAllUI();
      if (dom.pptPreviewModal && dom.pptPreviewModal.classList.contains('is-open')) {
        renderModalPage();
      }
    });

    window.addEventListener('beforeunload', function () {
      clearAllWorkspace();
    });
  }

  function init() {
    bindDom();
    bindEvents();
    syncAllUI();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
