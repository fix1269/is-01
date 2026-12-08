import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

// Compare Word (.docx) Documents — 100% Client-Side Multi-Level OOXML Diff Studio
// Strict XSS-safe DOM creation, zero external network/CDNs, binary OLE2/encryption detection.

var MAX_COMBINED_BYTES = 100 * 1024 * 1024; // 100 MB combined limit
var W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/* ----- Utilities & Shared Bridge ----- */
function t(key, fallback) {
  if (window.imgsfix && typeof window.imgsfix.t === 'function') {
    var val = window.imgsfix.t(key);
    if (val && val !== key) return val;
  }
  return fallback !== undefined ? fallback : key;
}

function getLang() {
  return (window.imgsfix && window.imgsfix.lang) ||
    document.documentElement.lang || 'en';
}

function toast(msg, kind) {
  if (window.imgsfix && typeof window.imgsfix.toast === 'function') {
    window.imgsfix.toast(msg, kind || 'info');
  }
}

function sanitizeFilename(name, fallback) {
  var base = String(name || '').replace(/[\u0000-\u001F\u007F/\\:*?"<>|]/g, '_').trim();
  if (!base) base = fallback || 'comparison-report';
  if (base.length > 88) base = base.slice(0, 88);
  return base.replace(/\.+$/, '') || (fallback || 'comparison-report');
}

function formatBytes(bytes) {
  var b = Number(bytes) || 0;
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  return (b / (1024 * 1024)).toFixed(2) + ' MB';
}

function isArabicText(str) {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(String(str || ''));
}

function hasStrongLtr(str) {
  return /[A-Za-z\u00C0-\u024F]/.test(String(str || ''));
}

function resolveBlockDir(text, forcedDir) {
  if (forcedDir === 'rtl' || forcedDir === 'ltr') return forcedDir;
  var s = String(text || '');
  var arCount = 0;
  var enCount = 0;
  for (var i = 0; i < s.length; i++) {
    var cp = s.charCodeAt(i);
    if ((cp >= 0x0600 && cp <= 0x06FF) || (cp >= 0xFE70 && cp <= 0xFEFF)) arCount++;
    else if ((cp >= 0x41 && cp <= 0x5A) || (cp >= 0x61 && cp <= 0x7A)) enCount++;
  }
  if (arCount === 0 && enCount === 0) return getLang() === 'ar' ? 'rtl' : 'ltr';
  if (arCount > 0 && arCount >= enCount * 0.4) return 'rtl';
  return 'ltr';
}

function safeTriggerDownload(blob, filename) {
  if (window.imgsfix && typeof window.imgsfix.triggerDownload === 'function') {
    window.imgsfix.triggerDownload(blob, filename);
    return;
  }
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
}

function readStorage(key, fallback) {
  try {
    var v = localStorage.getItem(key);
    return v !== null ? v : fallback;
  } catch (_e) {
    return fallback;
  }
}

function writeStorage(key, val) {
  try {
    localStorage.setItem(key, String(val));
  } catch (_e) {
    /* ignore storage quota or private mode errors */
  }
}

function clearEl(el) {
  while (el && el.firstChild) el.removeChild(el.firstChild);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ----- Binary File Guards (.docx ZIP vs Legacy .doc vs Encrypted) ----- */
function hasZipPkHeader(uint8) {
  if (!uint8 || uint8.length < 4) return false;
  return uint8[0] === 0x50 && uint8[1] === 0x4B &&
    ((uint8[2] === 0x03 && uint8[3] === 0x04) ||
     (uint8[2] === 0x05 && uint8[3] === 0x06) ||
     (uint8[2] === 0x07 && uint8[3] === 0x08));
}

function isOle2CompoundBuffer(uint8) {
  return Boolean(uint8 && uint8.length >= 8 &&
    uint8[0] === 0xD0 && uint8[1] === 0xCF && uint8[2] === 0x11 && uint8[3] === 0xE0);
}

function checkEncryptedOffice(uint8) {
  if (window.imgsfix && typeof window.imgsfix.isEncryptedOfficeBuffer === 'function') {
    if (window.imgsfix.isEncryptedOfficeBuffer(uint8)) return true;
  }
  if (!isOle2CompoundBuffer(uint8)) return false;
  // Local fallback scan for UTF-16LE EncryptionInfo / EncryptedPackage markers
  var limit = Math.min(uint8.length, 262144);
  var dec = '';
  for (var i = 0; i < limit; i++) {
    var c = uint8[i];
    if (c >= 32 && c <= 126) dec += String.fromCharCode(c);
  }
  return dec.indexOf('EncryptionInfo') !== -1 || dec.indexOf('EncryptedPackage') !== -1;
}

/* ----- Deep OOXML .docx Parser ----- */
function xmlLocalName(node) {
  if (!node) return '';
  return node.localName || (node.nodeName ? node.nodeName.replace(/^.*:/, '') : '');
}

function getElementsByLocal(parent, local) {
  if (!parent) return [];
  if (typeof parent.getElementsByTagNameNS === 'function') {
    var nsList = parent.getElementsByTagNameNS(W_NS, local);
    if (nsList && nsList.length) return Array.prototype.slice.call(nsList);
  }
  var all = parent.getElementsByTagName('*');
  var out = [];
  for (var i = 0; i < all.length; i++) {
    if (xmlLocalName(all[i]) === local) out.push(all[i]);
  }
  return out;
}

function getFirstDirectChild(parent, local) {
  if (!parent || !parent.childNodes) return null;
  for (var i = 0; i < parent.childNodes.length; i++) {
    var ch = parent.childNodes[i];
    if (ch.nodeType === 1 && xmlLocalName(ch) === local) return ch;
  }
  return null;
}

function getAttrW(el, attrLocal) {
  if (!el) return '';
  return el.getAttribute('w:' + attrLocal) ||
    el.getAttributeNS(W_NS, attrLocal) ||
    el.getAttribute(attrLocal) || '';
}

function parseStylesXml(xmlText) {
  var map = {};
  if (!xmlText) return map;
  var doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (!doc || doc.getElementsByTagName('parsererror').length) return map;
  var styles = getElementsByLocal(doc, 'style');
  for (var i = 0; i < styles.length; i++) {
    var st = styles[i];
    var id = getAttrW(st, 'styleId');
    if (!id) continue;
    var nameEl = getFirstDirectChild(st, 'name');
    var nameVal = nameEl ? getAttrW(nameEl, 'val') : '';
    var pPr = getFirstDirectChild(st, 'pPr');
    var outlineEl = pPr ? getFirstDirectChild(pPr, 'outlineLvl') : null;
    var outlineLvl = outlineEl ? parseInt(getAttrW(outlineEl, 'val'), 10) : NaN;
    map[id] = { name: nameVal || id, outlineLvl: isNaN(outlineLvl) ? null : outlineLvl };
  }
  return map;
}

function parseNumberingXml(xmlText) {
  var numToAbstract = {};
  var abstractDefs = {};
  if (!xmlText) return { numToAbstract: numToAbstract, abstractDefs: abstractDefs };
  var doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (!doc || doc.getElementsByTagName('parsererror').length) {
    return { numToAbstract: numToAbstract, abstractDefs: abstractDefs };
  }
  var abstracts = getElementsByLocal(doc, 'abstractNum');
  for (var i = 0; i < abstracts.length; i++) {
    var abs = abstracts[i];
    var absId = getAttrW(abs, 'abstractNumId');
    if (!absId) continue;
    var levels = {};
    var lvls = getElementsByLocal(abs, 'lvl');
    for (var j = 0; j < lvls.length; j++) {
      var lv = lvls[j];
      var ilvl = getAttrW(lv, 'ilvl') || '0';
      var fmtEl = getFirstDirectChild(lv, 'numFmt');
      var txtEl = getFirstDirectChild(lv, 'lvlText');
      levels[ilvl] = {
        numFmt: fmtEl ? getAttrW(fmtEl, 'val') : 'bullet',
        lvlText: txtEl ? getAttrW(txtEl, 'val') : ''
      };
    }
    abstractDefs[absId] = levels;
  }
  var nums = getElementsByLocal(doc, 'num');
  for (var k = 0; k < nums.length; k++) {
    var nm = nums[k];
    var numId = getAttrW(nm, 'numId');
    var refEl = getFirstDirectChild(nm, 'abstractNumId');
    var refId = refEl ? getAttrW(refEl, 'val') : '';
    if (numId && refId) numToAbstract[numId] = refId;
  }
  return { numToAbstract: numToAbstract, abstractDefs: abstractDefs };
}

function extractParagraphText(pNode) {
  var buf = [];
  function walk(node) {
    if (!node || node.nodeType !== 1) return;
    var ln = xmlLocalName(node);
    // Skip deleted track-changes & field instructions so accepted document view is clean
    if (ln === 'del' || ln === 'delText' || ln === 'instrText' || ln === 'pPr' || ln === 'rPr' || ln === 'moveFrom') return;
    if (ln === 't') {
      buf.push(node.textContent || '');
      return;
    }
    if (ln === 'tab') {
      buf.push(' ');
      return;
    }
    if (ln === 'br' || ln === 'cr') {
      var brType = getAttrW(node, 'type');
      if (brType !== 'page') buf.push('\n');
      return;
    }
    if (ln === 'noBreakHyphen') {
      buf.push('-');
      return;
    }
    if (ln === 'softHyphen') return;
    for (var i = 0; i < node.childNodes.length; i++) {
      walk(node.childNodes[i]);
    }
  }
  walk(pNode);
  return buf.join('').replace(/[ \u00A0]+/g, function (m) {
    return m.indexOf('\n') !== -1 ? m : ' ';
  }).replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').trim();
}

function detectHeadingLevel(pNode, stylesMap) {
  var pPr = getFirstDirectChild(pNode, 'pPr');
  if (!pPr) return 0;
  var pStyleEl = getFirstDirectChild(pPr, 'pStyle');
  var styleId = pStyleEl ? getAttrW(pStyleEl, 'val') : '';
  var st = styleId ? stylesMap[styleId] : null;
  var check = ((st && st.name) ? st.name : styleId).toLowerCase();

  if (check === 'title') return 1;
  if (check === 'subtitle') return 2;
  var hm = check.match(/^heading\s*([1-6])$/) || check.match(/^h([1-6])$/) || check.match(/heading([1-6])/);
  if (hm) return Math.min(4, Math.max(1, parseInt(hm[1], 10)));

  var outEl = getFirstDirectChild(pPr, 'outlineLvl');
  if (outEl) {
    var lv = parseInt(getAttrW(outEl, 'val'), 10);
    if (!isNaN(lv) && lv >= 0 && lv <= 3) return lv + 1;
  }
  if (st && st.outlineLvl !== null && st.outlineLvl >= 0 && st.outlineLvl <= 3) {
    return st.outlineLvl + 1;
  }
  return 0;
}

function formatListNumber(n, numFmt) {
  if (numFmt === 'lowerLetter') {
    return String.fromCharCode(96 + ((n - 1) % 26) + 1) + '. ';
  }
  if (numFmt === 'upperLetter') {
    return String.fromCharCode(64 + ((n - 1) % 26) + 1) + '. ';
  }
  if (numFmt === 'lowerRoman' || numFmt === 'upperRoman') {
    var vals = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
    var syms = ['m', 'cm', 'd', 'cd', 'c', 'xc', 'l', 'xl', 'x', 'ix', 'v', 'iv', 'i'];
    var num = n;
    var res = '';
    for (var i = 0; i < vals.length; i++) {
      while (num >= vals[i]) {
        res += syms[i];
        num -= vals[i];
      }
    }
    return (numFmt === 'upperRoman' ? res.toUpperCase() : res) + '. ';
  }
  return n + '. ';
}

function extractBlocksFromXml(xmlText, section, stylesMap, numberingInfo) {
  var blocks = [];
  if (!xmlText) return blocks;
  var doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (!doc || doc.getElementsByTagName('parsererror').length) return blocks;

  var root = null;
  if (section === 'body') {
    var bodies = getElementsByLocal(doc, 'body');
    root = bodies[0] || doc.documentElement;
  } else {
    root = doc.documentElement;
  }
  if (!root) return blocks;

  var listCounters = {};

  function pushElementsFromContainer(container) {
    if (!container || !container.childNodes) return;
    for (var i = 0; i < container.childNodes.length; i++) {
      var child = container.childNodes[i];
      if (child.nodeType !== 1) continue;
      var ln = xmlLocalName(child);
      if (ln === 'sdt') {
        var sdtContent = getFirstDirectChild(child, 'sdtContent');
        if (sdtContent) pushElementsFromContainer(sdtContent);
        continue;
      }
      if (ln === 'p') {
        var text = extractParagraphText(child);
        if (!text) continue;
        var pPr = getFirstDirectChild(child, 'pPr');
        var numPr = pPr ? getFirstDirectChild(pPr, 'numPr') : null;
        var bidiEl = pPr ? getFirstDirectChild(pPr, 'bidi') : null;
        var explicitDir = null;
        if (bidiEl) {
          var bVal = getAttrW(bidiEl, 'val');
          explicitDir = (bVal === '0' || bVal === 'false') ? 'ltr' : 'rtl';
        }
        var headingLvl = detectHeadingLevel(child, stylesMap);
        if (headingLvl > 0) {
          blocks.push({
            section: section,
            kind: 'heading',
            level: headingLvl,
            listPrefix: '',
            text: text,
            rows: null,
            explicitDir: explicitDir
          });
          continue;
        }
        if (numPr) {
          var numIdEl = getFirstDirectChild(numPr, 'numId');
          var ilvlEl = getFirstDirectChild(numPr, 'ilvl');
          var numId = numIdEl ? getAttrW(numIdEl, 'val') : '';
          var ilvl = ilvlEl ? (getAttrW(ilvlEl, 'val') || '0') : '0';
          var prefix = '• ';
          if (numId && numId !== '0') {
            var absId = numberingInfo.numToAbstract[numId];
            var absLvls = absId ? numberingInfo.abstractDefs[absId] : null;
            var lvlSpec = absLvls ? absLvls[ilvl] : null;
            var fmt = lvlSpec ? lvlSpec.numFmt : 'bullet';
            if (fmt && fmt !== 'bullet' && fmt !== 'none') {
              var cKey = numId + ':' + ilvl;
              listCounters[cKey] = (listCounters[cKey] || 0) + 1;
              prefix = formatListNumber(listCounters[cKey], fmt);
            }
          }
          blocks.push({
            section: section,
            kind: 'list',
            level: Math.min(3, parseInt(ilvl, 10) || 0),
            listPrefix: prefix,
            text: text,
            rows: null,
            explicitDir: explicitDir
          });
          continue;
        }
        blocks.push({
          section: section,
          kind: 'paragraph',
          level: 0,
          listPrefix: '',
          text: text,
          rows: null,
          explicitDir: explicitDir
        });
      } else if (ln === 'tbl') {
        var rows = [];
        var trNodes = [];
        for (var r = 0; r < child.childNodes.length; r++) {
          var chTr = child.childNodes[r];
          if (chTr.nodeType === 1 && xmlLocalName(chTr) === 'tr') trNodes.push(chTr);
        }
        for (var ri = 0; ri < trNodes.length; ri++) {
          var tr = trNodes[ri];
          var rowCells = [];
          for (var c = 0; c < tr.childNodes.length; c++) {
            var tc = tr.childNodes[c];
            if (tc.nodeType !== 1 || xmlLocalName(tc) !== 'tc') continue;
            var cellParas = [];
            for (var cp = 0; cp < tc.childNodes.length; cp++) {
              var pChild = tc.childNodes[cp];
              if (pChild.nodeType === 1 && xmlLocalName(pChild) === 'p') {
                var pTxt = extractParagraphText(pChild);
                if (pTxt) cellParas.push(pTxt);
              }
            }
            rowCells.push(cellParas.join('\n').trim());
          }
          if (rowCells.length) rows.push(rowCells);
        }
        var hasContent = rows.some(function (row) {
          return row.some(function (cell) { return Boolean(cell); });
        });
        if (hasContent && rows.length) {
          var flatText = rows.map(function (row) {
            return row.join(' | ');
          }).join('\n');
          blocks.push({
            section: section,
            kind: 'table',
            level: 0,
            listPrefix: '',
            text: flatText,
            rows: rows,
            explicitDir: null
          });
        }
      }
    }
  }

  pushElementsFromContainer(root);
  return blocks;
}

function naturalPartSort(a, b) {
  var na = parseInt((a.match(/(\d+)/) || [0, 0])[1], 10);
  var nb = parseInt((b.match(/(\d+)/) || [0, 0])[1], 10);
  if (na !== nb) return na - nb;
  return a.localeCompare(b);
}

async function parseDocxFile(file) {
  var ab = await file.arrayBuffer();
  var uint8 = new Uint8Array(ab);

  if (checkEncryptedOffice(uint8)) {
    var encErr = new Error('ENCRYPTED_DOCX');
    encErr.code = 'ENCRYPTED_DOCX';
    throw encErr;
  }
  if (isOle2CompoundBuffer(uint8)) {
    var legErr = new Error('LEGACY_DOC');
    legErr.code = 'LEGACY_DOC';
    throw legErr;
  }
  if (!hasZipPkHeader(uint8)) {
    var lower = String(file.name || '').toLowerCase();
    if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
      var extDocErr = new Error('LEGACY_DOC');
      extDocErr.code = 'LEGACY_DOC';
      throw extDocErr;
    }
    var notZipErr = new Error('NOT_DOCX');
    notZipErr.code = 'NOT_DOCX';
    throw notZipErr;
  }

  var zip;
  try {
    zip = await JSZip.loadAsync(ab);
  } catch (_zipErr) {
    var badErr = new Error('CORRUPT_DOCX');
    badErr.code = 'CORRUPT_DOCX';
    throw badErr;
  }

  var docEntry = zip.file('word/document.xml');
  if (!docEntry) {
    var missingDocErr = new Error('CORRUPT_DOCX');
    missingDocErr.code = 'CORRUPT_DOCX';
    throw missingDocErr;
  }

  var docXml = await docEntry.async('string');
  var stylesEntry = zip.file('word/styles.xml');
  var numEntry = zip.file('word/numbering.xml');
  var stylesMap = parseStylesXml(stylesEntry ? await stylesEntry.async('string') : '');
  var numberingInfo = parseNumberingXml(numEntry ? await numEntry.async('string') : '');

  var bodyBlocks = extractBlocksFromXml(docXml, 'body', stylesMap, numberingInfo);

  var headerFiles = [];
  var footerFiles = [];
  zip.forEach(function (relPath) {
    if (/^word\/header\d*\.xml$/i.test(relPath)) headerFiles.push(relPath);
    else if (/^word\/footer\d*\.xml$/i.test(relPath)) footerFiles.push(relPath);
  });
  headerFiles.sort(naturalPartSort);
  footerFiles.sort(naturalPartSort);

  var headerBlocks = [];
  for (var hi = 0; hi < headerFiles.length; hi++) {
    var hXml = await zip.file(headerFiles[hi]).async('string');
    var hList = extractBlocksFromXml(hXml, 'header', stylesMap, numberingInfo);
    for (var hx = 0; hx < hList.length; hx++) headerBlocks.push(hList[hx]);
  }
  var footerBlocks = [];
  for (var fi = 0; fi < footerFiles.length; fi++) {
    var fXml = await zip.file(footerFiles[fi]).async('string');
    var fList = extractBlocksFromXml(fXml, 'footer', stylesMap, numberingInfo);
    for (var fx = 0; fx < fList.length; fx++) footerBlocks.push(fList[fx]);
  }

  var wordCount = 0;
  for (var bi = 0; bi < bodyBlocks.length; bi++) {
    var words = bodyBlocks[bi].text.trim().split(/\s+/).filter(Boolean);
    wordCount += words.length;
  }

  return {
    name: file.name || 'document.docx',
    size: file.size || uint8.length,
    bodyBlocks: bodyBlocks,
    headerBlocks: headerBlocks,
    footerBlocks: footerBlocks,
    wordCount: wordCount
  };
}

/* ----- Multi-Level LCS Diff Engine ----- */
var MAX_DP_CELLS = 1600000;
var WORD_TOK_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*|\n|[ \t\u00A0]+|\S/gu;

function lcsDiffSlices(a, b, keyFn) {
  var lenA = a.length;
  var lenB = b.length;
  var prefix = 0;
  while (prefix < lenA && prefix < lenB && keyFn(a[prefix]) === keyFn(b[prefix])) {
    prefix++;
  }
  var suffix = 0;
  while (
    suffix < lenA - prefix &&
    suffix < lenB - prefix &&
    keyFn(a[lenA - 1 - suffix]) === keyFn(b[lenB - 1 - suffix])
  ) {
    suffix++;
  }

  var ops = [];
  for (var p = 0; p < prefix; p++) {
    ops.push({ type: 'eq', oldVal: a[p], newVal: b[p] });
  }

  var midA = a.slice(prefix, lenA - suffix);
  var midB = b.slice(prefix, lenB - suffix);
  var m = midA.length;
  var n = midB.length;

  if (m === 0 && n > 0) {
    for (var j0 = 0; j0 < n; j0++) ops.push({ type: 'add', newVal: midB[j0] });
  } else if (n === 0 && m > 0) {
    for (var i0 = 0; i0 < m; i0++) ops.push({ type: 'del', oldVal: midA[i0] });
  } else if (m > 0 && n > 0) {
    if (m * n <= MAX_DP_CELLS) {
      var cols = n + 1;
      var dp = new Int32Array((m + 1) * cols);
      var keysA = midA.map(keyFn);
      var keysB = midB.map(keyFn);
      for (var i = 1; i <= m; i++) {
        var ki = keysA[i - 1];
        var rOff = i * cols;
        var pOff = (i - 1) * cols;
        for (var j = 1; j <= n; j++) {
          if (ki === keysB[j - 1]) {
            dp[rOff + j] = dp[pOff + (j - 1)] + 1;
          } else {
            var up = dp[pOff + j];
            var left = dp[rOff + (j - 1)];
            dp[rOff + j] = up >= left ? up : left;
          }
        }
      }
      var rev = [];
      var ci = m;
      var cj = n;
      while (ci > 0 || cj > 0) {
        if (ci > 0 && cj > 0 && keysA[ci - 1] === keysB[cj - 1]) {
          rev.push({ type: 'eq', oldVal: midA[ci - 1], newVal: midB[cj - 1] });
          ci--;
          cj--;
        } else if (cj > 0 && (ci === 0 || dp[ci * cols + (cj - 1)] >= dp[(ci - 1) * cols + cj])) {
          rev.push({ type: 'add', newVal: midB[cj - 1] });
          cj--;
        } else {
          rev.push({ type: 'del', oldVal: midA[ci - 1] });
          ci--;
        }
      }
      for (var r = rev.length - 1; r >= 0; r--) ops.push(rev[r]);
    } else {
      // Anchor fallback for exceptionally large files
      var bIndex = new Map();
      for (var bi = 0; bi < n; bi++) {
        var kb = keyFn(midB[bi]);
        if (!bIndex.has(kb)) bIndex.set(kb, []);
        bIndex.get(kb).push(bi);
      }
      var ai = 0;
      var bj = 0;
      while (ai < m && bj < n) {
        var ka = keyFn(midA[ai]);
        if (ka === keyFn(midB[bj])) {
          ops.push({ type: 'eq', oldVal: midA[ai], newVal: midB[bj] });
          ai++;
          bj++;
          continue;
        }
        var candidates = bIndex.get(ka);
        var foundJ = -1;
        if (candidates) {
          for (var c = 0; c < candidates.length; c++) {
            if (candidates[c] >= bj && candidates[c] - bj <= 80) {
              foundJ = candidates[c];
              break;
            }
          }
        }
        if (foundJ !== -1) {
          while (bj < foundJ) {
            ops.push({ type: 'add', newVal: midB[bj] });
            bj++;
          }
          ops.push({ type: 'eq', oldVal: midA[ai], newVal: midB[bj] });
          ai++;
          bj++;
        } else {
          ops.push({ type: 'del', oldVal: midA[ai] });
          ai++;
        }
      }
      while (ai < m) { ops.push({ type: 'del', oldVal: midA[ai++] }); }
      while (bj < n) { ops.push({ type: 'add', newVal: midB[bj++] }); }
    }
  }

  for (var s = suffix; s > 0; s--) {
    ops.push({ type: 'eq', oldVal: a[lenA - s], newVal: b[lenB - s] });
  }
  return ops;
}

function normalizeStr(str, cfg) {
  var s = String(str || '').replace(/\r\n?/g, '\n');
  if (cfg.ignoreWhitespace) {
    s = s.replace(/[ \t\u00A0]+/g, ' ').replace(/ *\n */g, '\n').trim();
  }
  if (cfg.ignoreCase) {
    s = s.toLowerCase();
  }
  return s;
}

function tokenizeWords(text, ignoreWhitespace) {
  var clean = String(text || '').replace(/\r\n?/g, '\n');
  var raw = clean.match(WORD_TOK_RE) || [];
  if (!ignoreWhitespace) return raw;
  var compact = [];
  for (var i = 0; i < raw.length; i++) {
    var tok = raw[i];
    if (/^[ \t\u00A0]+$/.test(tok)) {
      var prev = compact[compact.length - 1];
      if (!prev || prev === '\n' || prev === ' ') continue;
      compact.push(' ');
    } else if (tok === '\n') {
      if (compact[compact.length - 1] === ' ') compact.pop();
      compact.push('\n');
    } else {
      compact.push(tok);
    }
  }
  if (compact[0] === ' ') compact.shift();
  if (compact[compact.length - 1] === ' ') compact.pop();
  return compact;
}

function computeInlineWordDiff(textA, textB, cfg) {
  var tokA = tokenizeWords(textA, cfg.ignoreWhitespace);
  var tokB = tokenizeWords(textB, cfg.ignoreWhitespace);
  var ops = lcsDiffSlices(tokA, tokB, function (tok) {
    if (cfg.ignoreWhitespace && /^[ \t\u00A0]+$/.test(tok)) return ' ';
    return cfg.ignoreCase ? tok.toLowerCase() : tok;
  });

  // Merge consecutive operations of the same type for crisp display
  var segs = [];
  for (var i = 0; i < ops.length; i++) {
    var op = ops[i];
    var val = op.type === 'del' ? op.oldVal : op.newVal;
    if (!val) continue;
    if (segs.length && segs[segs.length - 1].type === op.type) {
      segs[segs.length - 1].text += val;
    } else {
      segs.push({ type: op.type, text: val });
    }
  }
  return segs;
}

function wordBagSimilarity(textA, textB, cfg) {
  var wa = normalizeStr(textA, cfg).split(/\s+/).filter(Boolean);
  var wb = normalizeStr(textB, cfg).split(/\s+/).filter(Boolean);
  if (!wa.length && !wb.length) return 1;
  if (!wa.length || !wb.length) return 0;
  var countsA = new Map();
  for (var i = 0; i < wa.length; i++) {
    countsA.set(wa[i], (countsA.get(wa[i]) || 0) + 1);
  }
  var inter = 0;
  for (var j = 0; j < wb.length; j++) {
    var c = countsA.get(wb[j]) || 0;
    if (c > 0) {
      inter++;
      countsA.set(wb[j], c - 1);
    }
  }
  return (2 * inter) / (wa.length + wb.length);
}

function rowSimilarity(rowA, rowB, cfg) {
  return wordBagSimilarity(rowA.join(' '), rowB.join(' '), cfg);
}

function blockSimilarity(blkA, blkB, cfg) {
  if (blkA.section !== blkB.section) return 0;
  if (blkA.kind === 'table' && blkB.kind === 'table') {
    var txtSim = wordBagSimilarity(blkA.text, blkB.text, cfg);
    return Math.max(0.32, txtSim); // Tables in the same unmatched chunk pair naturally
  }
  if (blkA.kind === 'table' || blkB.kind === 'table') return 0;
  return wordBagSimilarity(blkA.text, blkB.text, cfg);
}

function diffTableCells(blockA, blockB, cfg) {
  var rowsA = blockA.rows || [];
  var rowsB = blockB.rows || [];
  var rowOps = lcsDiffSlices(rowsA, rowsB, function (row) {
    return row.map(function (c) { return normalizeStr(c, cfg); }).join('\u0001');
  });

  var finalRows = [];
  var idx = 0;
  while (idx < rowOps.length) {
    var op = rowOps[idx];
    if (op.type === 'eq') {
      var eqCells = [];
      var maxC = Math.max(op.oldVal.length, op.newVal.length);
      for (var c0 = 0; c0 < maxC; c0++) {
        eqCells.push({
          status: 'equal',
          oldText: op.oldVal[c0] || '',
          newText: op.newVal[c0] || '',
          tokens: null
        });
      }
      finalRows.push({ status: 'equal', oldRow: op.oldVal, newRow: op.newVal, cells: eqCells });
      idx++;
      continue;
    }

    // Group adjacent removed + added rows so edited rows pair neatly cell-by-cell
    var delRows = [];
    var addRows = [];
    while (idx < rowOps.length && rowOps[idx].type !== 'eq') {
      if (rowOps[idx].type === 'del') delRows.push(rowOps[idx].oldVal);
      else addRows.push(rowOps[idx].newVal);
      idx++;
    }

    var usedAdd = new Set();
    for (var di = 0; di < delRows.length; di++) {
      var bestAj = -1;
      var bestSim = 0.19;
      for (var aj = 0; aj < addRows.length; aj++) {
        if (usedAdd.has(aj)) continue;
        var sim = rowSimilarity(delRows[di], addRows[aj], cfg);
        // Also allow positional match when both have single unmatched row of same column count
        if (delRows.length === 1 && addRows.length === 1 && delRows[0].length === addRows[0].length) {
          sim = Math.max(sim, 0.35);
        }
        if (sim > bestSim) {
          bestSim = sim;
          bestAj = aj;
        }
      }
      if (bestAj !== -1) {
        usedAdd.add(bestAj);
        var rA = delRows[di];
        var rB = addRows[bestAj];
        var cols = Math.max(rA.length, rB.length);
        var cells = [];
        for (var c1 = 0; c1 < cols; c1++) {
          var vA = c1 < rA.length ? rA[c1] : '';
          var vB = c1 < rB.length ? rB[c1] : '';
          var nA = normalizeStr(vA, cfg);
          var nB = normalizeStr(vB, cfg);
          if (nA === nB) {
            cells.push({ status: 'equal', oldText: vA, newText: vB, tokens: null });
          } else if (!vA && vB) {
            cells.push({ status: 'added', oldText: '', newText: vB, tokens: [{ type: 'add', text: vB }] });
          } else if (vA && !vB) {
            cells.push({ status: 'removed', oldText: vA, newText: '', tokens: [{ type: 'del', text: vA }] });
          } else {
            cells.push({
              status: 'modified',
              oldText: vA,
              newText: vB,
              tokens: computeInlineWordDiff(vA, vB, cfg)
            });
          }
        }
        finalRows.push({ status: 'modified', oldRow: rA, newRow: rB, cells: cells });
      } else {
        finalRows.push({
          status: 'removed',
          oldRow: delRows[di],
          newRow: null,
          cells: delRows[di].map(function (val) {
            return { status: 'removed', oldText: val, newText: '', tokens: null };
          })
        });
      }
    }
    for (var aj2 = 0; aj2 < addRows.length; aj2++) {
      if (usedAdd.has(aj2)) continue;
      finalRows.push({
        status: 'added',
        oldRow: null,
        newRow: addRows[aj2],
        cells: addRows[aj2].map(function (val) {
          return { status: 'added', oldText: '', newText: val, tokens: null };
        })
      });
    }
  }

  return finalRows;
}

function buildComparisonResult(docA, docB, cfg) {
  var listA = [];
  var listB = [];

  if (cfg.compareHeadersFooters) {
    listA = listA.concat(docA.headerBlocks || []);
    listB = listB.concat(docB.headerBlocks || []);
  }
  listA = listA.concat(docA.bodyBlocks || []);
  listB = listB.concat(docB.bodyBlocks || []);
  if (cfg.compareHeadersFooters) {
    listA = listA.concat(docA.footerBlocks || []);
    listB = listB.concat(docB.footerBlocks || []);
  }

  function blockKey(blk) {
    if (blk.kind === 'table') {
      return blk.section + ':tbl:' + blk.rows.map(function (r) {
        return r.map(function (c) { return normalizeStr(c, cfg); }).join('\u0001');
      }).join('\u0002');
    }
    return blk.section + ':' + blk.kind + ':' + normalizeStr(blk.text, cfg);
  }

  var ops = lcsDiffSlices(listA, listB, blockKey);
  var items = [];
  var idx = 0;
  var addedCount = 0;
  var removedCount = 0;
  var modifiedCount = 0;
  var matchedWords = 0;
  var totalWordsA = 0;
  var totalWordsB = 0;

  function countWords(txt) {
    return normalizeStr(txt, cfg).split(/\s+/).filter(Boolean).length;
  }
  for (var wa = 0; wa < listA.length; wa++) totalWordsA += countWords(listA[wa].text);
  for (var wb = 0; wb < listB.length; wb++) totalWordsB += countWords(listB[wb].text);

  while (idx < ops.length) {
    var op = ops[idx];
    if (op.type === 'eq') {
      matchedWords += countWords(op.oldVal.text);
      items.push({
        status: 'equal',
        kind: op.oldVal.kind,
        section: op.oldVal.section,
        oldBlock: op.oldVal,
        newBlock: op.newVal,
        inlineTokens: null,
        tableRows: null,
        changeIndices: []
      });
      idx++;
      continue;
    }

    var delRun = [];
    var addRun = [];
    while (idx < ops.length && ops[idx].type !== 'eq') {
      if (ops[idx].type === 'del') delRun.push(ops[idx].oldVal);
      else addRun.push(ops[idx].newVal);
      idx++;
    }

    var matchedAdd = new Set();
    var pairedList = [];
    for (var d = 0; d < delRun.length; d++) {
      var bestA = -1;
      var bestScore = 0.27;
      for (var a = 0; a < addRun.length; a++) {
        if (matchedAdd.has(a)) continue;
        var sc = blockSimilarity(delRun[d], addRun[a], cfg);
        if (sc > bestScore) {
          bestScore = sc;
          bestA = a;
        }
      }
      if (bestA !== -1) {
        matchedAdd.add(bestA);
        pairedList.push({ delIdx: d, addIdx: bestA });
      }
    }

    // Emit paired & unpaired items in stable reading order
    var pairByDel = new Map();
    for (var pi = 0; pi < pairedList.length; pi++) {
      pairByDel.set(pairedList[pi].delIdx, pairedList[pi].addIdx);
    }

    var nextAddPtr = 0;
    for (var d2 = 0; d2 < delRun.length; d2++) {
      if (pairByDel.has(d2)) {
        var targetA = pairByDel.get(d2);
        while (nextAddPtr < targetA) {
          if (!matchedAdd.has(nextAddPtr)) {
            var addBlk = addRun[nextAddPtr];
            addedCount++;
            items.push({
              status: 'added',
              kind: addBlk.kind,
              section: addBlk.section,
              oldBlock: null,
              newBlock: addBlk,
              inlineTokens: null,
              tableRows: null,
              changeIndices: []
            });
          }
          nextAddPtr++;
        }
        nextAddPtr = Math.max(nextAddPtr, targetA + 1);

        var oldBlk = delRun[d2];
        var newBlk = addRun[targetA];
        if (oldBlk.kind === 'table' && newBlk.kind === 'table') {
          if (cfg.compareTablesCellByCell) {
            var tRows = diffTableCells(oldBlk, newBlk, cfg);
            var anyTableChange = false;
            for (var tr = 0; tr < tRows.length; tr++) {
              if (tRows[tr].status === 'equal') {
                matchedWords += countWords(tRows[tr].oldRow.join(' '));
              } else {
                anyTableChange = true;
                if (tRows[tr].status === 'added') addedCount++;
                else if (tRows[tr].status === 'removed') removedCount++;
                else {
                  modifiedCount++;
                  for (var tc = 0; tc < tRows[tr].cells.length; tc++) {
                    if (tRows[tr].cells[tc].status === 'equal') {
                      matchedWords += countWords(tRows[tr].cells[tc].oldText);
                    }
                  }
                }
              }
            }
            items.push({
              status: anyTableChange ? 'modified' : 'equal',
              kind: 'table',
              section: oldBlk.section,
              oldBlock: oldBlk,
              newBlock: newBlk,
              inlineTokens: null,
              tableRows: tRows,
              changeIndices: []
            });
          } else {
            removedCount++;
            addedCount++;
            items.push({
              status: 'removed',
              kind: 'table',
              section: oldBlk.section,
              oldBlock: oldBlk,
              newBlock: null,
              inlineTokens: null,
              tableRows: null,
              changeIndices: []
            });
            items.push({
              status: 'added',
              kind: 'table',
              section: newBlk.section,
              oldBlock: null,
              newBlock: newBlk,
              inlineTokens: null,
              tableRows: null,
              changeIndices: []
            });
          }
        } else {
          var tokens = computeInlineWordDiff(oldBlk.text, newBlk.text, cfg);
          for (var tk = 0; tk < tokens.length; tk++) {
            if (tokens[tk].type === 'eq') matchedWords += countWords(tokens[tk].text);
          }
          modifiedCount++;
          items.push({
            status: 'modified',
            kind: newBlk.kind || oldBlk.kind,
            section: newBlk.section || oldBlk.section,
            oldBlock: oldBlk,
            newBlock: newBlk,
            inlineTokens: tokens,
            tableRows: null,
            changeIndices: []
          });
        }
      } else {
        var delBlk = delRun[d2];
        removedCount++;
        items.push({
          status: 'removed',
          kind: delBlk.kind,
          section: delBlk.section,
          oldBlock: delBlk,
          newBlock: null,
          inlineTokens: null,
          tableRows: null,
          changeIndices: []
        });
      }
    }

    while (nextAddPtr < addRun.length) {
      if (!matchedAdd.has(nextAddPtr)) {
        var remAdd = addRun[nextAddPtr];
        addedCount++;
        items.push({
          status: 'added',
          kind: remAdd.kind,
          section: remAdd.section,
          oldBlock: null,
          newBlock: remAdd,
          inlineTokens: null,
          tableRows: null,
          changeIndices: []
        });
      }
      nextAddPtr++;
    }
  }

  // Assign sequential change anchors across changed paragraphs & changed table rows
  var changes = [];
  for (var ii = 0; ii < items.length; ii++) {
    var it = items[ii];
    if (it.status === 'equal') continue;
    if (it.kind === 'table' && it.tableRows) {
      for (var rIdx = 0; rIdx < it.tableRows.length; rIdx++) {
        if (it.tableRows[rIdx].status !== 'equal') {
          var cIdx = changes.length;
          it.tableRows[rIdx].changeIdx = cIdx;
          it.changeIndices.push(cIdx);
          changes.push({ itemIndex: ii, rowIndex: rIdx, status: it.tableRows[rIdx].status });
        }
      }
    } else {
      var cIdx2 = changes.length;
      it.changeIdx = cIdx2;
      it.changeIndices.push(cIdx2);
      changes.push({ itemIndex: ii, rowIndex: -1, status: it.status });
    }
  }

  var totalBoth = totalWordsA + totalWordsB;
  var similarityPct = totalBoth === 0 ? 100 : Math.min(100, Math.max(0, Math.round((matchedWords * 200) / totalBoth)));
  if (changes.length === 0) similarityPct = 100;

  return {
    items: items,
    changes: changes,
    stats: {
      added: addedCount,
      removed: removedCount,
      modified: modifiedCount,
      totalChanges: changes.length,
      similarityPct: similarityPct,
      blocksA: listA.length,
      blocksB: listB.length
    }
  };
}

/* ----- Sample Bilingual .docx Generator (In-Memory via JSZip) ----- */
function buildSampleDocxXml(lang, isModified) {
  var isAr = lang === 'ar';
  var docPr = isAr ? '<w:bidi/>' : '';
  var rtlRun = isAr ? '<w:rPr><w:rtl/></w:rPr>' : '';

  function pXml(text, opts) {
    var o = opts || {};
    var pPr = [];
    if (o.style) pPr.push('<w:pStyle w:val="' + o.style + '"/>');
    if (o.list) pPr.push('<w:numPr><w:ilvl w:val="0"/><w:numId w:val="' + o.list + '"/></w:numPr>');
    if (isAr) pPr.push('<w:bidi/>');
    var pPrStr = pPr.length ? '<w:pPr>' + pPr.join('') + '</w:pPr>' : '';
    return '<w:p>' + pPrStr + '<w:r>' + rtlRun + '<w:t xml:space="preserve">' + escapeHtml(text) + '</w:t></w:r></w:p>';
  }

  function tblXml(rows) {
    var out = '<w:tbl><w:tblPr>' + docPr + '</w:tblPr>';
    for (var r = 0; r < rows.length; r++) {
      out += '<w:tr>';
      for (var c = 0; c < rows[r].length; c++) {
        out += '<w:tc><w:p>' + (isAr ? '<w:pPr><w:bidi/></w:pPr>' : '') +
          '<w:r>' + rtlRun + '<w:t xml:space="preserve">' + escapeHtml(rows[r][c]) + '</w:t></w:r></w:p></w:tc>';
      }
      out += '</w:tr>';
    }
    out += '</w:tbl>';
    return out;
  }

  var bodyParts = [];
  if (isAr) {
    if (!isModified) {
      bodyParts.push(pXml('اتفاقية تقديم الخدمات الاستشارية والتطوير الرقمي', { style: 'Heading1' }));
      bodyParts.push(pXml('تُبرم هذه الاتفاقية بتاريخ 10 مارس 2026 بين شركة الأفق للحلول الرقمية ومؤسسة النخبة للأعمال لتنفيذ البوابة الإلكترونية خلال مدة 12 أسبوعاً.'));
      bodyParts.push(pXml('نطاق الأعمال والمخرجات الرئيسية', { style: 'Heading2' }));
      bodyParts.push(pXml('تصميم واجهة المستخدم وتجربة التصفح بالعربية والإنجليزية.', { list: '1' }));
      bodyParts.push(pXml('تسليم النظام التجريبي مع دليل استخدام مختصر للفريق.', { list: '1' }));
      bodyParts.push(pXml('فترة دعم فني مجاني لمدة 30 يوماً بعد الإطلاق الرسمي.', { list: '1' }));
      bodyParts.push(pXml('الالتزام بمعايير الخصوصية وحماية البيانات الداخلية للمشروع.'));
      bodyParts.push(pXml('جدول الدفعات ومواعيد التسليم', { style: 'Heading2' }));
      bodyParts.push(tblXml([
        ['المرحلة', 'الوصف', 'التسليم', 'القيمة'],
        ['المرحلة الأولى', 'التحليل واعتماد التصاميم الأولية', 'الأسبوع 3', '4,500 دولار'],
        ['المرحلة الثانية', 'البرمجة والربط وتجارب الأداء', 'الأسبوع 8', '7,000 دولار'],
        ['المرحلة الثالثة', 'الإطلاق النهائي وتدريب الفريق', 'الأسبوع 12', '3,500 دولار']
      ]));
      bodyParts.push(pXml('ملاحظة: تخضع جميع الجداول الزمنية لمراجعة أسبوعية عبر البريد المعتمد.'));
    } else {
      bodyParts.push(pXml('اتفاقية تقديم الخدمات الاستشارية والتطوير الرقمي (النسخة المعتمدة)', { style: 'Heading1' }));
      bodyParts.push(pXml('تُبرم هذه الاتفاقية بتاريخ 18 مارس 2026 بين شركة الأفق للحلول الرقمية ومؤسسة النخبة للأعمال لتنفيذ البوابة الإلكترونية خلال مدة 10 أسابيع.'));
      bodyParts.push(pXml('نطاق الأعمال والمخرجات الرئيسية', { style: 'Heading2' }));
      bodyParts.push(pXml('تصميم واجهة المستخدم وتجربة التصفح بالعربية والإنجليزية مع الوضع الليلي.', { list: '1' }));
      bodyParts.push(pXml('تسليم النظام التجريبي مع دليل استخدام متكامل وجلسات تدريب مسجلة.', { list: '1' }));
      bodyParts.push(pXml('فترة دعم فني مجاني لمدة 60 يوماً بعد الإطلاق الرسمي.', { list: '1' }));
      bodyParts.push(pXml('إضافة وحدة تقارير شهرية قابلة للتصدير بصيغة PDF.', { list: '1' }));
      bodyParts.push(pXml('جدول الدفعات ومواعيد التسليم', { style: 'Heading2' }));
      bodyParts.push(tblXml([
        ['المرحلة', 'الوصف', 'التسليم', 'القيمة'],
        ['المرحلة الأولى', 'التحليل واعتماد التصاميم الأولية', 'الأسبوع 2', '4,500 دولار'],
        ['المرحلة الثانية', 'البرمجة والربط وتجارب الأداء والأمان', 'الأسبوع 7', '7,800 دولار'],
        ['المرحلة الثالثة', 'الإطلاق النهائي وتدريب الفريق', 'الأسبوع 10', '3,500 دولار'],
        ['الصيانة السنوية', 'تحديثات شهرية ومراقبة الاستقرار', 'ربع سنوي', '1,800 دولار']
      ]));
      bodyParts.push(pXml('ملاحظة: تخضع جميع الجداول الزمنية لمراجعة أسبوعية عبر البريد المعتمد واجتماعات المتابعة.'));
    }
  } else {
    if (!isModified) {
      bodyParts.push(pXml('Master Consulting & Digital Delivery Agreement', { style: 'Heading1' }));
      bodyParts.push(pXml('This Agreement is entered on March 10, 2026 between Horizon Digital Studio and Summit Partners LLC to deliver the client portal within 12 weeks.'));
      bodyParts.push(pXml('Project Scope & Key Deliverables', { style: 'Heading2' }));
      bodyParts.push(pXml('Responsive web interface in English and Arabic with accessible contrast.', { list: '1' }));
      bodyParts.push(pXml('Staging review environment plus a concise handover guide for staff.', { list: '1' }));
      bodyParts.push(pXml('Complimentary 30-day technical warranty following launch sign-off.', { list: '1' }));
      bodyParts.push(pXml('All internal project records remain confidential between both parties.'));
      bodyParts.push(pXml('Payment & Milestone Schedule', { style: 'Heading2' }));
      bodyParts.push(tblXml([
        ['Milestone', 'Deliverable Scope', 'Target Week', 'Fee'],
        ['Phase 1', 'Discovery & visual prototypes', 'Week 3', '$4,500'],
        ['Phase 2', 'Core build & integration testing', 'Week 8', '$7,000'],
        ['Phase 3', 'Production launch & team training', 'Week 12', '$3,500']
      ]));
      bodyParts.push(pXml('All timeline updates will be reviewed weekly via email.'));
    } else {
      bodyParts.push(pXml('Master Consulting & Digital Delivery Agreement (Final Draft)', { style: 'Heading1' }));
      bodyParts.push(pXml('This Agreement is entered on March 18, 2026 between Horizon Digital Studio and Summit Partners LLC to deliver the client portal within 10 weeks.'));
      bodyParts.push(pXml('Project Scope & Key Deliverables', { style: 'Heading2' }));
      bodyParts.push(pXml('Responsive web interface in English and Arabic with full dark mode support.', { list: '1' }));
      bodyParts.push(pXml('Staging review environment plus recorded training sessions and handover guide.', { list: '1' }));
      bodyParts.push(pXml('Complimentary 60-day technical warranty following launch sign-off.', { list: '1' }));
      bodyParts.push(pXml('Automated monthly executive summary PDF reports.', { list: '1' }));
      bodyParts.push(pXml('Payment & Milestone Schedule', { style: 'Heading2' }));
      bodyParts.push(tblXml([
        ['Milestone', 'Deliverable Scope', 'Target Week', 'Fee'],
        ['Phase 1', 'Discovery & visual prototypes', 'Week 2', '$4,500'],
        ['Phase 2', 'Core build, security audit & testing', 'Week 7', '$7,800'],
        ['Phase 3', 'Production launch & team training', 'Week 10', '$3,500'],
        ['Annual Care', 'Monthly updates & uptime monitoring', 'Quarterly', '$1,800']
      ]));
      bodyParts.push(pXml('All timeline updates will be reviewed weekly via email and scheduled check-ins.'));
    }
  }

  var headerText = isAr
    ? (isModified ? 'اتفاقية الخدمات الاستشارية · المراجعة ٢' : 'اتفاقية الخدمات الاستشارية · المسودة ١')
    : (isModified ? 'Master Services Agreement · Revision 2' : 'Master Services Agreement · Draft 1');
  var footerText = isAr
    ? (isModified ? 'سري — معتمد للمراجعة القانونية النهائية' : 'سري — مسودة داخلية')
    : (isModified ? 'Confidential — Approved for Final Legal Review' : 'Confidential — Internal Working Draft');

  var docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="' + W_NS + '"><w:body>' + bodyParts.join('') + '</w:body></w:document>';
  var stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="' + W_NS + '">' +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="Heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="Heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>' +
    '</w:styles>';
  var numberingXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:numbering xmlns:w="' + W_NS + '">' +
    '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum>' +
    '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' +
    '</w:numbering>';
  var headerXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:hdr xmlns:w="' + W_NS + '">' + pXml(headerText, {}) + '</w:hdr>';
  var footerXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:ftr xmlns:w="' + W_NS + '">' + pXml(footerText, {}) + '</w:ftr>';

  return { docXml: docXml, stylesXml: stylesXml, numberingXml: numberingXml, headerXml: headerXml, footerXml: footerXml };
}

async function createSampleDocxFile(filename, lang, isModified) {
  var parts = buildSampleDocxXml(lang, isModified);
  var zip = new JSZip();
  zip.file('[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
    '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' +
    '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
    '</Types>');
  zip.file('_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>');
  zip.file('word/_rels/document.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
    '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
    '</Relationships>');
  zip.file('word/document.xml', parts.docXml);
  zip.file('word/styles.xml', parts.stylesXml);
  zip.file('word/numbering.xml', parts.numberingXml);
  zip.file('word/header1.xml', parts.headerXml);
  zip.file('word/footer1.xml', parts.footerXml);

  var blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  return new File([blob], filename, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/* ----- High-DPI A4 Canvas-to-PDF Report Builder (RTL/LTR Native Typography) ----- */
var PDF_FONT_FAMILY = 'Cairo, "Segoe UI", Tahoma, Arial, sans-serif';

function roundedRectPath(ctx, x, y, w, h, r) {
  var rad = Math.min(r || 0, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function canvasToPngBytes(canvas) {
  return new Promise(function (resolve, reject) {
    canvas.toBlob(function (blob) {
      if (!blob) {
        reject(new Error('CANVAS_PNG_FAILED'));
        return;
      }
      blob.arrayBuffer().then(function (ab) {
        resolve(new Uint8Array(ab));
      }).catch(reject);
    }, 'image/png');
  });
}

function wrapPlainCanvasLines(ctx, text, maxW) {
  var raw = String(text || '').replace(/\r/g, '');
  var paras = raw.split('\n');
  var lines = [];
  for (var p = 0; p < paras.length; p++) {
    var para = paras[p];
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    var parts = para.split(/(\s+)/);
    var cur = '';
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      var cand = cur + part;
      if (cur && ctx.measureText(cand.trimEnd()).width > maxW) {
        lines.push(cur.trim());
        cur = part.trimStart();
        // Split extra-long single token if wider than box
        while (cur && ctx.measureText(cur).width > maxW && cur.length > 1) {
          var splitIdx = cur.length - 1;
          while (splitIdx > 1 && ctx.measureText(cur.slice(0, splitIdx)).width > maxW) splitIdx--;
          lines.push(cur.slice(0, splitIdx));
          cur = cur.slice(splitIdx);
        }
      } else {
        cur = cand;
      }
    }
    if (cur.trim()) lines.push(cur.trim());
  }
  return lines.length ? lines : [''];
}

function wrapTokenCanvasLines(ctx, tokens, fontPx, maxW) {
  var atoms = [];
  for (var tIdx = 0; tIdx < tokens.length; tIdx++) {
    var tk = tokens[tIdx];
    var parts = String(tk.text || '').replace(/\r/g, '').match(/\n|[ \t\u00A0]+|\S+/g) || [];
    for (var p = 0; p < parts.length; p++) {
      atoms.push({ type: tk.type, text: parts[p] });
    }
  }

  function fontForType(tp) {
    return (tp === 'add' ? '700 ' : '500 ') + fontPx + 'px ' + PDF_FONT_FAMILY;
  }

  var lines = [];
  var curLine = [];
  var curW = 0;

  function flushLine() {
    while (curLine.length && /^[ \t\u00A0]+$/.test(curLine[0].text)) curLine.shift();
    while (curLine.length && /^[ \t\u00A0]+$/.test(curLine[curLine.length - 1].text)) curLine.pop();
    var merged = [];
    for (var m = 0; m < curLine.length; m++) {
      var item = curLine[m];
      if (merged.length && merged[merged.length - 1].type === item.type) {
        merged[merged.length - 1].text += item.text;
      } else {
        merged.push({ type: item.type, text: item.text, w: 0 });
      }
    }
    for (var k = 0; k < merged.length; k++) {
      ctx.font = fontForType(merged[k].type);
      merged[k].w = ctx.measureText(merged[k].text).width;
    }
    lines.push(merged);
    curLine = [];
    curW = 0;
  }

  for (var a = 0; a < atoms.length; a++) {
    var atom = atoms[a];
    if (atom.text === '\n') {
      flushLine();
      continue;
    }
    var isWs = /^[ \t\u00A0]+$/.test(atom.text);
    if (isWs && !curLine.length) continue;
    ctx.font = fontForType(atom.type);
    var aw = ctx.measureText(atom.text).width;
    if (curLine.length && curW + aw > maxW) {
      flushLine();
      if (isWs) continue;
    }
    curLine.push(atom);
    curW += aw;
  }
  if (curLine.length || !lines.length) flushLine();
  return lines;
}

async function generatePdfDiffReport(docA, docB, diffResult, cfg) {
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  } catch (_eFont) {
    /* ignore font readiness fallback */
  }

  // 2x A4 high-DPI Canvas (595.28 x 841.89 pt at 2x = 1190 x 1684 px)
  var CW = 1190;
  var CH = 1684;
  var MX = 64;
  var TOP_Y = 64;
  var BOT_Y = 76;
  var MAX_W = CW - MX * 2;
  var MAX_BODY_H = CH - TOP_Y - BOT_Y;

  var docDir = cfg.direction === 'rtl' ? 'rtl' :
    (cfg.direction === 'ltr' ? 'ltr' : (getLang() === 'ar' || isArabicText(docA.name + docB.name) ? 'rtl' : 'ltr'));

  var canvas = document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  var ctx = canvas.getContext('2d');
  var pagePngs = [];
  var curY = TOP_Y;

  function resetPageBg() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CW, CH);
    ctx.restore();
    curY = TOP_Y;
  }

  async function flushPage() {
    var png = await canvasToPngBytes(canvas);
    pagePngs.push(png);
    resetPageBg();
  }

  async function ensureY(hNeeded) {
    if (curY + hNeeded > CH - BOT_Y && curY > TOP_Y) {
      await flushPage();
    }
  }

  function drawDirectedString(text, xLeft, xRight, yBaseline, dir, fontStr, colorHex) {
    if (!text) return;
    ctx.save();
    ctx.font = fontStr;
    ctx.fillStyle = colorHex;
    ctx.textBaseline = 'alphabetic';
    ctx.direction = dir;
    ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
    ctx.fillText(text, dir === 'rtl' ? xRight : xLeft, yBaseline);
    ctx.restore();
  }

  try {
    resetPageBg();

    // 1. Title Banner
    var bannerH = 122;
    ctx.save();
    roundedRectPath(ctx, MX, curY, MAX_W, bannerH, 16);
    ctx.fillStyle = '#eff6ff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#bfdbfe';
    ctx.stroke();
    ctx.restore();

    drawDirectedString(
      t('pcw_pdf_report_title', 'Word (.docx) Comparison Report'),
      MX + 26, CW - MX - 26, curY + 48, docDir,
      '800 30px ' + PDF_FONT_FAMILY, '#0f172a'
    );
    var pairStr = t('pcw_orig_lbl', 'Original') + ': ' + docA.name + '   ↔   ' + t('pcw_mod_lbl', 'Modified') + ': ' + docB.name;
    drawDirectedString(
      pairStr,
      MX + 26, CW - MX - 26, curY + 88, docDir,
      '600 18px ' + PDF_FONT_FAMILY, '#475569'
    );
    curY += bannerH + 22;

    // 2. 4 Color-Coded Summary Cards
    var cGap = 16;
    var cW = (MAX_W - cGap * 3) / 4;
    var cH = 92;
    var sumCards = [
      { lbl: t('pcw_stat_added', 'Added'), val: String(diffResult.stats.added), bg: '#ecfdf5', brd: '#6ee7b7', fg: '#047857' },
      { lbl: t('pcw_stat_removed', 'Removed'), val: String(diffResult.stats.removed), bg: '#fef2f2', brd: '#fca5a5', fg: '#b91c1c' },
      { lbl: t('pcw_stat_modified', 'Modified'), val: String(diffResult.stats.modified), bg: '#fffbeb', brd: '#fcd34d', fg: '#b45309' },
      { lbl: t('pcw_stat_similarity', 'Similarity'), val: diffResult.stats.similarityPct + '%', bg: '#eff6ff', brd: '#93c5fd', fg: '#1d4ed8' }
    ];
    for (var sc = 0; sc < sumCards.length; sc++) {
      var sx = MX + sc * (cW + cGap);
      var card = sumCards[sc];
      ctx.save();
      roundedRectPath(ctx, sx, curY, cW, cH, 14);
      ctx.fillStyle = card.bg;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = card.brd;
      ctx.stroke();
      ctx.direction = docDir;
      ctx.textAlign = 'center';
      ctx.fillStyle = card.fg;
      ctx.font = '800 30px ' + PDF_FONT_FAMILY;
      ctx.fillText(card.val, sx + cW / 2, curY + 46);
      ctx.font = '700 16px ' + PDF_FONT_FAMILY;
      ctx.fillText(card.lbl, sx + cW / 2, curY + 74);
      ctx.restore();
    }
    curY += cH + 28;

    var itemsToWrite = diffResult.items;
    if (cfg.filter === 'changes') {
      itemsToWrite = itemsToWrite.filter(function (it) { return it.status !== 'equal'; });
    }

    if (!itemsToWrite.length) {
      await ensureY(84);
      ctx.save();
      roundedRectPath(ctx, MX, curY, MAX_W, 74, 12);
      ctx.fillStyle = '#ecfdf5';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#6ee7b7';
      ctx.stroke();
      ctx.restore();
      drawDirectedString(
        t('pcw_identical_msg', 'Both documents have identical text under the current comparison options.'),
        MX + 22, CW - MX - 22, curY + 45, docDir,
        '700 20px ' + PDF_FONT_FAMILY, '#047857'
      );
      curY += 86;
    } else {
      for (var ii = 0; ii < itemsToWrite.length; ii++) {
        var it = itemsToWrite[ii];

        // Structured Multi-Column Table Rendering
        if (it.kind === 'table' && it.tableRows) {
          var visibleRows = cfg.filter === 'changes'
            ? it.tableRows.filter(function (row) { return row.status !== 'equal'; })
            : it.tableRows;
          if (!visibleRows.length) continue;

          var tblTextSample = it.oldBlock ? (it.oldBlock.text + ' ') : '';
          tblTextSample += it.newBlock ? it.newBlock.text : '';
          var tDir = resolveBlockDir(tblTextSample, cfg.direction);
          var numCols = 1;
          for (var vr0 = 0; vr0 < visibleRows.length; vr0++) {
            if (visibleRows[vr0].cells.length > numCols) numCols = visibleRows[vr0].cells.length;
          }

          var badgeTxt = t('pcw_table_tag', 'TABLE') + ' · ' + t('pcw_status_' + it.status, it.status.toUpperCase());
          await ensureY(90);
          drawDirectedString(badgeTxt, MX, CW - MX, curY + 24, tDir, '800 17px ' + PDF_FONT_FAMILY, '#1d4ed8');
          curY += 36;

          var colW = MAX_W / numCols;
          var cellFontPx = numCols >= 5 ? 16 : 18;
          var cellLineH = cellFontPx + 8;

          for (var rIdx = 0; rIdx < visibleRows.length; rIdx++) {
            var tRow = visibleRows[rIdx];
            var cellLayouts = [];
            var maxCellLines = 1;

            for (var cIdx = 0; cIdx < numCols; cIdx++) {
              var cell = tRow.cells[cIdx];
              var cLines = [];
              if (!cell) {
                cLines.push({ text: '', kind: 'eq' });
              } else if (cell.status === 'modified') {
                ctx.font = '500 ' + cellFontPx + 'px ' + PDF_FONT_FAMILY;
                var oldParts = wrapPlainCanvasLines(ctx, '− ' + (cell.oldText || ''), colW - 22);
                ctx.font = '700 ' + cellFontPx + 'px ' + PDF_FONT_FAMILY;
                var newParts = wrapPlainCanvasLines(ctx, '+ ' + (cell.newText || ''), colW - 22);
                for (var op = 0; op < oldParts.length; op++) cLines.push({ text: oldParts[op], kind: 'del' });
                for (var np = 0; np < newParts.length; np++) cLines.push({ text: newParts[np], kind: 'add' });
              } else {
                var cKind = cell.status === 'added' ? 'add' : (cell.status === 'removed' ? 'del' : 'eq');
                ctx.font = (cKind === 'add' ? '700 ' : '500 ') + cellFontPx + 'px ' + PDF_FONT_FAMILY;
                var plainParts = wrapPlainCanvasLines(ctx, cell.newText || cell.oldText || '', colW - 22);
                for (var pp = 0; pp < plainParts.length; pp++) cLines.push({ text: plainParts[pp], kind: cKind });
              }
              if (cLines.length > maxCellLines) maxCellLines = cLines.length;
              cellLayouts.push({ status: cell ? cell.status : 'equal', lines: cLines });
            }

            var rowH = Math.max(46, maxCellLines * cellLineH + 20);
            if (rowH > MAX_BODY_H) rowH = MAX_BODY_H;
            await ensureY(rowH + 2);

            for (var cDraw = 0; cDraw < numCols; cDraw++) {
              var visualSlot = tDir === 'rtl' ? (numCols - 1 - cDraw) : cDraw;
              var cellX = MX + visualSlot * colW;
              var lay = cellLayouts[cDraw];
              var stCell = lay.status !== 'equal' ? lay.status : tRow.status;

              ctx.save();
              ctx.fillStyle = stCell === 'added' ? '#ecfdf5'
                : stCell === 'removed' ? '#fef2f2'
                : stCell === 'modified' ? '#fffbeb'
                : (rIdx === 0 ? '#f1f5f9' : '#ffffff');
              ctx.fillRect(cellX, curY, colW, rowH);
              ctx.lineWidth = 1.4;
              ctx.strokeStyle = '#cbd5e1';
              ctx.strokeRect(cellX, curY, colW, rowH);

              ctx.beginPath();
              ctx.rect(cellX + 4, curY + 4, colW - 8, rowH - 8);
              ctx.clip();

              for (var cl = 0; cl < lay.lines.length; cl++) {
                var lnObj = lay.lines[cl];
                var ly = curY + 14 + cellFontPx + cl * cellLineH;
                if (ly > curY + rowH - 6) break;
                var lFont = (lnObj.kind === 'add' || (rIdx === 0 && tRow.status === 'equal') ? '700 ' : '500 ') + cellFontPx + 'px ' + PDF_FONT_FAMILY;
                var lColor = lnObj.kind === 'del' ? '#b91c1c'
                  : lnObj.kind === 'add' ? '#047857'
                  : '#0f172a';
                ctx.font = lFont;
                ctx.fillStyle = lColor;
                ctx.direction = tDir;
                ctx.textAlign = tDir === 'rtl' ? 'right' : 'left';
                var anchorX = tDir === 'rtl' ? (cellX + colW - 11) : (cellX + 11);
                ctx.fillText(lnObj.text, anchorX, ly);
                if (lnObj.kind === 'del' && lnObj.text) {
                  var twDel = Math.min(colW - 22, ctx.measureText(lnObj.text).width);
                  var sxLine = tDir === 'rtl' ? (anchorX - twDel) : anchorX;
                  ctx.strokeStyle = '#b91c1c';
                  ctx.lineWidth = 1.6;
                  ctx.beginPath();
                  ctx.moveTo(sxLine, ly - cellFontPx * 0.3);
                  ctx.lineTo(sxLine + twDel, ly - cellFontPx * 0.3);
                  ctx.stroke();
                }
              }
              ctx.restore();
            }
            curY += rowH;
          }
          curY += 18;
          continue;
        }

        // Heading / List / Paragraph Blocks (chunkable across pages if very long)
        var rawBlk = it.newBlock || it.oldBlock;
        var lineDir = resolveBlockDir(rawBlk.text, cfg.direction);
        var isHeading = rawBlk.kind === 'heading';
        var fontPx = isHeading ? 24 : 20;
        var lineH = fontPx + 11;
        var innerPadX = 24;
        var innerPadY = 16;
        var innerW = MAX_W - innerPadX * 2;
        var baseFont = (isHeading ? '800 ' : '500 ') + fontPx + 'px ' + PDF_FONT_FAMILY;

        var wrappedLines = [];
        if (it.status === 'modified' && it.inlineTokens) {
          var modTokens = it.inlineTokens.slice();
          if (rawBlk.listPrefix) modTokens.unshift({ type: 'eq', text: rawBlk.listPrefix });
          wrappedLines = wrapTokenCanvasLines(ctx, modTokens, fontPx, innerW);
        } else {
          ctx.font = baseFont;
          var prefTxt = (it.status === 'added' ? '+ ' : it.status === 'removed' ? '− ' : '') + (rawBlk.listPrefix || '');
          var plainWrapped = wrapPlainCanvasLines(ctx, prefTxt + rawBlk.text, innerW);
          for (var pw = 0; pw < plainWrapped.length; pw++) {
            wrappedLines.push([{ type: it.status === 'removed' ? 'del' : (it.status === 'added' ? 'add' : 'eq'), text: plainWrapped[pw] }]);
          }
        }

        var linePtr = 0;
        while (linePtr < wrappedLines.length) {
          var availH = CH - BOT_Y - curY;
          var minNeeded = lineH + innerPadY * 2;
          if (availH < minNeeded && curY > TOP_Y) {
            await flushPage();
            availH = CH - BOT_Y - curY;
          }
          var maxFitLines = Math.max(1, Math.floor((availH - innerPadY * 2) / lineH));
          var takeLines = wrappedLines.slice(linePtr, linePtr + maxFitLines);
          var boxH = takeLines.length * lineH + innerPadY * 2;

          if (it.status !== 'equal') {
            var bgHex = it.status === 'added' ? '#ecfdf5' : (it.status === 'removed' ? '#fef2f2' : '#fffbeb');
            var brdHex = it.status === 'added' ? '#a7f3d0' : (it.status === 'removed' ? '#fecaca' : '#fde68a');
            var accHex = it.status === 'added' ? '#10b981' : (it.status === 'removed' ? '#ef4444' : '#f59e0b');
            ctx.save();
            roundedRectPath(ctx, MX, curY, MAX_W, boxH, 10);
            ctx.fillStyle = bgHex;
            ctx.fill();
            ctx.lineWidth = 1.4;
            ctx.strokeStyle = brdHex;
            ctx.stroke();
            ctx.fillStyle = accHex;
            var accX = lineDir === 'rtl' ? (CW - MX - 7) : MX;
            ctx.fillRect(accX, curY + 2, 7, boxH - 4);
            ctx.restore();
          } else if (isHeading) {
            ctx.save();
            ctx.strokeStyle = '#e2e8f0';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(MX, curY + boxH - 4);
            ctx.lineTo(CW - MX, curY + boxH - 4);
            ctx.stroke();
            ctx.restore();
          }

          for (var tl = 0; tl < takeLines.length; tl++) {
            var segs = takeLines[tl];
            var baseY = curY + innerPadY + fontPx + tl * lineH;

            if (it.status === 'modified' && it.inlineTokens) {
              ctx.save();
              ctx.direction = lineDir;
              ctx.textAlign = lineDir === 'rtl' ? 'right' : 'left';
              var curX = lineDir === 'rtl' ? (CW - MX - innerPadX) : (MX + innerPadX);

              for (var sIdx = 0; sIdx < segs.length; sIdx++) {
                var seg = segs[sIdx];
                if (!seg.text) continue;
                var segFont = (seg.type === 'add' ? '700 ' : (isHeading ? '800 ' : '500 ')) + fontPx + 'px ' + PDF_FONT_FAMILY;
                ctx.font = segFont;
                var segW = seg.w || ctx.measureText(seg.text).width;
                var segLeftX = lineDir === 'rtl' ? (curX - segW) : curX;

                if (seg.type === 'del' && seg.text.trim()) {
                  ctx.fillStyle = '#fee2e2';
                  ctx.fillRect(segLeftX - 2, baseY - fontPx * 0.85, segW + 4, fontPx * 1.15);
                  ctx.fillStyle = '#b91c1c';
                  ctx.fillText(seg.text, curX, baseY);
                  ctx.strokeStyle = '#b91c1c';
                  ctx.lineWidth = 1.8;
                  ctx.beginPath();
                  ctx.moveTo(segLeftX, baseY - fontPx * 0.28);
                  ctx.lineTo(segLeftX + segW, baseY - fontPx * 0.28);
                  ctx.stroke();
                } else if (seg.type === 'add' && seg.text.trim()) {
                  ctx.fillStyle = '#d1fae5';
                  ctx.fillRect(segLeftX - 2, baseY - fontPx * 0.85, segW + 4, fontPx * 1.15);
                  ctx.fillStyle = '#047857';
                  ctx.fillText(seg.text, curX, baseY);
                } else {
                  ctx.fillStyle = '#1e293b';
                  ctx.fillText(seg.text, curX, baseY);
                }

                curX = lineDir === 'rtl' ? (curX - segW) : (curX + segW);
              }
              ctx.restore();
            } else {
              var fullLineTxt = segs[0] ? segs[0].text : '';
              var txtColor = it.status === 'removed' ? '#b91c1c'
                : it.status === 'added' ? '#047857'
                : (isHeading ? '#0f172a' : '#1e293b');
              var drawFont = (it.status === 'added' ? '700 ' : (isHeading ? '800 ' : '500 ')) + fontPx + 'px ' + PDF_FONT_FAMILY;
              drawDirectedString(fullLineTxt, MX + innerPadX, CW - MX - innerPadX, baseY, lineDir, drawFont, txtColor);

              if (it.status === 'removed' && fullLineTxt) {
                ctx.save();
                ctx.font = drawFont;
                var delW = Math.min(innerW, ctx.measureText(fullLineTxt).width);
                var delLineStart = lineDir === 'rtl' ? (CW - MX - innerPadX - delW) : (MX + innerPadX);
                ctx.strokeStyle = '#b91c1c';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(delLineStart, baseY - fontPx * 0.28);
                ctx.lineTo(delLineStart + delW, baseY - fontPx * 0.28);
                ctx.stroke();
                ctx.restore();
              }
            }
          }

          curY += boxH + 10;
          linePtr += takeLines.length;
        }
      }
    }

    // Flush last canvas page before memory cleanup
    await flushPage();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }

  // Embed rasterized High-DPI A4 pages + crisp page numbers into PDF
  var outPdf = await PDFDocument.create();
  var stdHelv = await outPdf.embedFont(StandardFonts.Helvetica);
  var a4W = 595.28;
  var a4H = 841.89;

  for (var pIdx = 0; pIdx < pagePngs.length; pIdx++) {
    var img = await outPdf.embedPng(pagePngs[pIdx]);
    var pdfPage = outPdf.addPage([a4W, a4H]);
    pdfPage.drawImage(img, { x: 0, y: 0, width: a4W, height: a4H });
    var pgNumStr = (pIdx + 1) + ' / ' + pagePngs.length;
    var pnw = stdHelv.widthOfTextAtSize(pgNumStr, 8.5);
    pdfPage.drawText(pgNumStr, {
      x: (a4W - pnw) / 2,
      y: 16,
      size: 8.5,
      font: stdHelv,
      color: rgb(0.45, 0.5, 0.58)
    });
  }

  return outPdf.save();
}

/* ----- Editable Word (.docx) Redline Report Generator (OOXML via JSZip) ----- */
function cleanXmlText(str) {
  return String(str || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

function xmlSafe(str) {
  return escapeHtml(cleanXmlText(str));
}

async function generateDocxDiffReport(docA, docB, diffResult, cfg) {
  var docDir = cfg.direction === 'rtl' ? 'rtl' :
    (cfg.direction === 'ltr' ? 'ltr' : (getLang() === 'ar' || isArabicText(docA.name + docB.name) ? 'rtl' : 'ltr'));
  var isDocRtl = docDir === 'rtl';

  function buildRunXml(text, opts) {
    var o = opts || {};
    var rPr = [];
    if (o.rtl) rPr.push('<w:rtl/>');
    if (o.bold) rPr.push('<w:b/><w:bCs/>');
    if (o.strike) rPr.push('<w:strike/>');
    if (o.color) rPr.push('<w:color w:val="' + o.color + '"/>');
    if (o.sz) rPr.push('<w:sz w:val="' + o.sz + '"/><w:szCs w:val="' + o.sz + '"/>');
    var rPrXml = rPr.length ? '<w:rPr>' + rPr.join('') + '</w:rPr>' : '';
    var lines = cleanXmlText(text).split('\n');
    var inner = [];
    for (var i = 0; i < lines.length; i++) {
      if (i > 0) inner.push('<w:br/>');
      inner.push('<w:t xml:space="preserve">' + escapeHtml(lines[i]) + '</w:t>');
    }
    return '<w:r>' + rPrXml + inner.join('') + '</w:r>';
  }

  function buildParaXml(runsXml, opts) {
    var o = opts || {};
    var pPr = [];
    if (o.style) pPr.push('<w:pStyle w:val="' + o.style + '"/>');
    if (o.rtl) pPr.push('<w:bidi/>');
    if (o.align) pPr.push('<w:jc w:val="' + o.align + '"/>');
    if (o.accentColor) {
      var sideTag = o.rtl ? 'w:right' : 'w:left';
      pPr.push('<w:pBdr><' + sideTag + ' w:val="single" w:sz="24" w:space="8" w:color="' + o.accentColor + '"/></w:pBdr>');
    }
    if (o.fill) {
      pPr.push('<w:shd w:val="clear" w:color="auto" w:fill="' + o.fill + '"/>');
    }
    pPr.push('<w:spacing w:before="' + (o.before !== undefined ? o.before : 60) + '" w:after="' + (o.after !== undefined ? o.after : 100) + '"/>');
    return '<w:p><w:pPr>' + pPr.join('') + '</w:pPr>' + runsXml + '</w:p>';
  }

  var bodyXml = [];

  // Title & Document Pair Banner
  bodyXml.push(buildParaXml(
    buildRunXml(t('pcw_pdf_report_title', 'Word (.docx) Comparison Report'), { bold: true, color: '0F172A', sz: 32, rtl: isDocRtl }),
    { rtl: isDocRtl, fill: 'EFF6FF', accentColor: '1A5FFF', before: 40, after: 60 }
  ));
  bodyXml.push(buildParaXml(
    buildRunXml(t('pcw_orig_lbl', 'Original') + ': ' + docA.name + '   ↔   ' + t('pcw_mod_lbl', 'Modified') + ': ' + docB.name, { color: '475569', sz: 20, rtl: isDocRtl }),
    { rtl: isDocRtl, before: 0, after: 180 }
  ));

  // 4-Column Bordered Summary Table
  var sumCols = [
    { lbl: t('pcw_stat_added', 'Added'), val: String(diffResult.stats.added), fill: 'ECFDF5', color: '047857' },
    { lbl: t('pcw_stat_removed', 'Removed'), val: String(diffResult.stats.removed), fill: 'FEF2F2', color: 'B91C1C' },
    { lbl: t('pcw_stat_modified', 'Modified'), val: String(diffResult.stats.modified), fill: 'FFFBEB', color: 'B45309' },
    { lbl: t('pcw_stat_similarity', 'Similarity'), val: diffResult.stats.similarityPct + '%', fill: 'EFF6FF', color: '1D4ED8' }
  ];
  var sumTbl = '<w:tbl><w:tblPr>' + (isDocRtl ? '<w:bidiVisual/>' : '') +
    '<w:tblW w:w="5000" w:type="pct"/>' +
    '<w:tblBorders>' +
    '<w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
    '<w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
    '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
    '<w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
    '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
    '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
    '</w:tblBorders>' +
    '<w:tblCellMar><w:top w:w="90" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar>' +
    '</w:tblPr><w:tr>';
  for (var si = 0; si < sumCols.length; si++) {
    var sc = sumCols[si];
    sumTbl += '<w:tc><w:tcPr><w:tcW w:w="1250" w:type="pct"/><w:shd w:val="clear" w:color="auto" w:fill="' + sc.fill + '"/></w:tcPr>' +
      buildParaXml(buildRunXml(sc.val, { bold: true, color: sc.color, sz: 28, rtl: isDocRtl }), { rtl: isDocRtl, align: 'center', before: 20, after: 20 }) +
      buildParaXml(buildRunXml(sc.lbl, { bold: true, color: sc.color, sz: 18, rtl: isDocRtl }), { rtl: isDocRtl, align: 'center', before: 0, after: 20 }) +
      '</w:tc>';
  }
  sumTbl += '</w:tr></w:tbl>';
  bodyXml.push(sumTbl);
  bodyXml.push(buildParaXml(buildRunXml('', { sz: 12 }), { rtl: isDocRtl, before: 40, after: 80 }));

  var items = cfg.filter === 'changes'
    ? diffResult.items.filter(function (it) { return it.status !== 'equal'; })
    : diffResult.items;

  if (!items.length) {
    bodyXml.push(buildParaXml(
      buildRunXml(t('pcw_identical_msg', 'Both documents have identical text under the current comparison options.'), { bold: true, color: '047857', sz: 22, rtl: isDocRtl }),
      { rtl: isDocRtl, fill: 'ECFDF5', accentColor: '10B981' }
    ));
  } else {
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.kind === 'table' && it.tableRows) {
        var visibleRows = cfg.filter === 'changes'
          ? it.tableRows.filter(function (tr) { return tr.status !== 'equal'; })
          : it.tableRows;
        if (!visibleRows.length) continue;

        var tSample = (it.oldBlock ? it.oldBlock.text : '') + ' ' + (it.newBlock ? it.newBlock.text : '');
        var tDir = resolveBlockDir(tSample, cfg.direction);
        var isTRtl = tDir === 'rtl';

        bodyXml.push(buildParaXml(
          buildRunXml(t('pcw_table_tag', 'TABLE') + ' · ' + t('pcw_status_' + it.status, it.status.toUpperCase()), { bold: true, color: '1D4ED8', sz: 20, rtl: isTRtl }),
          { rtl: isTRtl, before: 120, after: 40 }
        ));

        var maxCols = 1;
        for (var mc = 0; mc < visibleRows.length; mc++) {
          if (visibleRows[mc].cells.length > maxCols) maxCols = visibleRows[mc].cells.length;
        }
        var colPct = Math.floor(5000 / maxCols);

        var tblOut = '<w:tbl><w:tblPr>' + (isTRtl ? '<w:bidiVisual/>' : '') +
          '<w:tblW w:w="5000" w:type="pct"/>' +
          '<w:tblBorders>' +
          '<w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
          '<w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
          '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
          '<w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
          '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
          '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' +
          '</w:tblBorders>' +
          '<w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar>' +
          '</w:tblPr>';

        for (var r = 0; r < visibleRows.length; r++) {
          var tr = visibleRows[r];
          tblOut += '<w:tr>';
          for (var c = 0; c < maxCols; c++) {
            var cell = tr.cells[c];
            var effSt = (cell && cell.status !== 'equal') ? cell.status : tr.status;
            var cFill = effSt === 'added' ? 'ECFDF5'
              : effSt === 'removed' ? 'FEF2F2'
              : effSt === 'modified' ? 'FFFBEB'
              : (r === 0 ? 'F1F5F9' : 'FFFFFF');
            var cRuns = '';
            if (!cell) {
              cRuns = buildRunXml('', { sz: 20, rtl: isTRtl });
            } else if (cell.status === 'modified') {
              cRuns = buildRunXml(cell.oldText, { strike: true, color: 'B91C1C', sz: 20, rtl: isTRtl }) +
                buildRunXml(' → ', { bold: true, color: 'B45309', sz: 20, rtl: isTRtl }) +
                buildRunXml(cell.newText, { bold: true, color: '047857', sz: 20, rtl: isTRtl });
            } else if (cell.status === 'removed' || tr.status === 'removed') {
              cRuns = buildRunXml(cell.oldText || cell.newText, { strike: true, color: 'B91C1C', sz: 20, rtl: isTRtl });
            } else if (cell.status === 'added' || tr.status === 'added') {
              cRuns = buildRunXml(cell.newText || cell.oldText, { bold: true, color: '047857', sz: 20, rtl: isTRtl });
            } else {
              cRuns = buildRunXml(cell.newText || cell.oldText, { bold: r === 0, color: '0F172A', sz: 20, rtl: isTRtl });
            }
            tblOut += '<w:tc><w:tcPr><w:tcW w:w="' + colPct + '" w:type="pct"/><w:shd w:val="clear" w:color="auto" w:fill="' + cFill + '"/></w:tcPr>' +
              buildParaXml(cRuns, { rtl: isTRtl, before: 20, after: 20 }) +
              '</w:tc>';
          }
          tblOut += '</w:tr>';
        }
        tblOut += '</w:tbl>';
        bodyXml.push(tblOut);
        bodyXml.push(buildParaXml(buildRunXml('', { sz: 10 }), { rtl: isDocRtl, before: 20, after: 60 }));
        continue;
      }

      var b = it.newBlock || it.oldBlock;
      var bDir = resolveBlockDir(b.text, cfg.direction);
      var isBRtl = bDir === 'rtl';
      var isHead = b.kind === 'heading';
      var fontSz = isHead ? 26 : 22;
      var styleAttr = isHead ? ('Heading' + Math.min(3, Math.max(1, b.level || 2))) : null;

      var runsOut = '';
      if (it.status === 'modified' && it.inlineTokens) {
        if (b.listPrefix) runsOut += buildRunXml(b.listPrefix, { bold: true, color: '1A5FFF', sz: fontSz, rtl: isBRtl });
        for (var tk = 0; tk < it.inlineTokens.length; tk++) {
          var tok = it.inlineTokens[tk];
          if (tok.type === 'del') {
            runsOut += buildRunXml(tok.text, { strike: true, color: 'B91C1C', sz: fontSz, rtl: isBRtl });
          } else if (tok.type === 'add') {
            runsOut += buildRunXml(tok.text, { bold: true, color: '047857', sz: fontSz, rtl: isBRtl });
          } else {
            runsOut += buildRunXml(tok.text, { bold: isHead, color: '1E293B', sz: fontSz, rtl: isBRtl });
          }
        }
        bodyXml.push(buildParaXml(runsOut, { style: styleAttr, rtl: isBRtl, fill: 'FFFBEB', accentColor: 'F59E0B' }));
      } else if (it.status === 'added') {
        if (b.listPrefix) runsOut += buildRunXml(b.listPrefix, { bold: true, color: '047857', sz: fontSz, rtl: isBRtl });
        runsOut += buildRunXml(b.text, { bold: true, color: '047857', sz: fontSz, rtl: isBRtl });
        bodyXml.push(buildParaXml(runsOut, { style: styleAttr, rtl: isBRtl, fill: 'ECFDF5', accentColor: '10B981' }));
      } else if (it.status === 'removed') {
        if (b.listPrefix) runsOut += buildRunXml(b.listPrefix, { strike: true, color: 'B91C1C', sz: fontSz, rtl: isBRtl });
        runsOut += buildRunXml(b.text, { strike: true, color: 'B91C1C', sz: fontSz, rtl: isBRtl });
        bodyXml.push(buildParaXml(runsOut, { style: styleAttr, rtl: isBRtl, fill: 'FEF2F2', accentColor: 'EF4444' }));
      } else {
        if (b.listPrefix) runsOut += buildRunXml(b.listPrefix, { bold: true, color: '1A5FFF', sz: fontSz, rtl: isBRtl });
        runsOut += buildRunXml(b.text, { bold: isHead, color: '1E293B', sz: fontSz, rtl: isBRtl });
        bodyXml.push(buildParaXml(runsOut, { style: styleAttr, rtl: isBRtl }));
      }
    }
  }

  var documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="' + W_NS + '"><w:body>' +
    bodyXml.join('') +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>' +
    '</w:body></w:document>';

  var stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="' + W_NS + '">' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>' +
    '</w:styles>';

  var zip = new JSZip();
  zip.file('[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>');
  zip.file('_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>');
  zip.file('word/_rels/document.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>');
  zip.file('word/document.xml', documentXml);
  zip.file('word/styles.xml', stylesXml);

  // Reference xmlSafe so linter sees all clean helpers bound cleanly
  if (typeof xmlSafe('ok') !== 'string') return new Uint8Array(0);
  return zip.generateAsync({ type: 'uint8array' });
}

/* ----- Printable HTML & Clean Text Exporters ----- */
function generateHtmlDiffReport(docA, docB, diffResult, cfg) {
  var dirAttr = cfg.direction === 'rtl' ? 'rtl' : (cfg.direction === 'ltr' ? 'ltr' : (getLang() === 'ar' ? 'rtl' : 'ltr'));
  var items = cfg.filter === 'changes'
    ? diffResult.items.filter(function (it) { return it.status !== 'equal'; })
    : diffResult.items;

  var bodyChunks = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (it.kind === 'table' && it.tableRows) {
      var rowsHtml = '';
      for (var r = 0; r < it.tableRows.length; r++) {
        var tr = it.tableRows[r];
        if (cfg.filter === 'changes' && tr.status === 'equal') continue;
        rowsHtml += '<tr class="r-' + escapeHtml(tr.status) + '">';
        for (var c = 0; c < tr.cells.length; c++) {
          var cell = tr.cells[c];
          if (cell.status === 'modified') {
            rowsHtml += '<td class="c-mod"><del>' + escapeHtml(cell.oldText) + '</del> &rarr; <ins>' + escapeHtml(cell.newText) + '</ins></td>';
          } else {
            rowsHtml += '<td class="c-' + escapeHtml(cell.status) + '">' + escapeHtml(cell.newText || cell.oldText) + '</td>';
          }
        }
        rowsHtml += '</tr>';
      }
      bodyChunks.push('<div class="blk blk-' + escapeHtml(it.status) + '"><table class="diff-tbl">' + rowsHtml + '</table></div>');
      continue;
    }
    var b = it.newBlock || it.oldBlock;
    var bDir = resolveBlockDir(b.text, cfg.direction);
    var inner = '';
    if (it.status === 'modified' && it.inlineTokens) {
      inner = it.inlineTokens.map(function (tk) {
        if (tk.type === 'del') return '<del>' + escapeHtml(tk.text) + '</del>';
        if (tk.type === 'add') return '<ins>' + escapeHtml(tk.text) + '</ins>';
        return escapeHtml(tk.text);
      }).join('');
    } else {
      inner = escapeHtml((b.listPrefix || '') + b.text);
    }
    var tag = b.kind === 'heading' ? 'h3' : 'p';
    bodyChunks.push('<div class="blk blk-' + escapeHtml(it.status) + '" dir="' + bDir + '"><' + tag + '>' + inner + '</' + tag + '></div>');
  }

  return '<!DOCTYPE html>\n<html lang="' + escapeHtml(getLang()) + '" dir="' + dirAttr + '">\n<head>\n<meta charset="UTF-8">\n<title>' +
    escapeHtml(t('pcw_pdf_report_title', 'Word (.docx) Comparison Report')) + '</title>\n<style>\n' +
    'body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;max-width:920px;margin:28px auto;padding:0 18px;color:#0f172a;background:#f8fafc;line-height:1.6}\n' +
    '.head{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;margin-bottom:16px}\n' +
    'h1{margin:0 0 6px;font-size:20px}\n.meta{color:#475569;font-size:13px}\n' +
    '.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0 18px}\n' +
    '.stat{padding:10px 12px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;text-align:center}\n' +
    '.stat strong{display:block;font-size:20px}\n.stat.add{background:#ecfdf5;border-color:#6ee7b7;color:#065f46}\n' +
    '.stat.rem{background:#fef2f2;border-color:#fca5a5;color:#991b1b}\n.stat.mod{background:#fffbeb;border-color:#fcd34d;color:#92400e}\n' +
    '.stat.sim{background:#eff6ff;border-color:#93c5fd;color:#1e40af}\n' +
    '.blk{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:10px 14px;margin-bottom:8px}\n' +
    '.blk p,.blk h3{margin:0}\n.blk-added{background:#ecfdf5;border-inline-start:4px solid #10b981}\n' +
    '.blk-removed{background:#fef2f2;border-inline-start:4px solid #ef4444;text-decoration:line-through;color:#991b1b}\n' +
    '.blk-modified{background:#fffbeb;border-inline-start:4px solid #d97706}\n' +
    'del{background:#fee2e2;color:#991b1b;text-decoration:line-through;padding:0 3px;border-radius:3px}\n' +
    'ins{background:#d1fae5;color:#065f46;text-decoration:none;font-weight:700;padding:0 3px;border-radius:3px}\n' +
    '.diff-tbl{width:100%;border-collapse:collapse;font-size:13px}\n.diff-tbl td{border:1px solid #cbd5e1;padding:6px 8px;vertical-align:top}\n' +
    '.r-added td{background:#ecfdf5}\n.r-removed td{background:#fef2f2;text-decoration:line-through}\n.c-mod{background:#fffbeb}\n' +
    '@media print{body{background:#fff;margin:0;max-width:100%}}\n</style>\n</head>\n<body>\n' +
    '<div class="head"><h1>' + escapeHtml(t('pcw_pdf_report_title', 'Word (.docx) Comparison Report')) + '</h1>' +
    '<div class="meta">' + escapeHtml(docA.name + '  →  ' + docB.name) + '</div></div>\n' +
    '<div class="stats">' +
    '<div class="stat add"><strong>' + diffResult.stats.added + '</strong>' + escapeHtml(t('pcw_stat_added', 'Added')) + '</div>' +
    '<div class="stat rem"><strong>' + diffResult.stats.removed + '</strong>' + escapeHtml(t('pcw_stat_removed', 'Removed')) + '</div>' +
    '<div class="stat mod"><strong>' + diffResult.stats.modified + '</strong>' + escapeHtml(t('pcw_stat_modified', 'Modified')) + '</div>' +
    '<div class="stat sim"><strong>' + diffResult.stats.similarityPct + '%</strong>' + escapeHtml(t('pcw_stat_similarity', 'Similarity')) + '</div>' +
    '</div>\n' +
    (bodyChunks.length ? bodyChunks.join('\n') : '<div class="blk">' + escapeHtml(t('pcw_identical_msg', 'Both documents have identical text under the current comparison options.')) + '</div>') +
    '\n</body>\n</html>';
}

function generateTextDiffSummary(docA, docB, diffResult, cfg) {
  var lines = [];
  var sepMajor = '============================================================';
  var sepMinor = '------------------------------------------------------------';

  lines.push(sepMajor);
  lines.push(t('pcw_pdf_report_title', 'Word (.docx) Comparison Report'));
  lines.push(sepMajor);
  lines.push(t('pcw_orig_lbl', 'Original') + ' : ' + docA.name);
  lines.push(t('pcw_mod_lbl', 'Modified') + ' : ' + docB.name);
  lines.push('');
  lines.push(t('pcw_txt_summary_hdr', 'Summary'));
  lines.push('-------');
  lines.push('  • ' + t('pcw_stat_added', 'Added') + ': ' + diffResult.stats.added);
  lines.push('  • ' + t('pcw_stat_removed', 'Removed') + ': ' + diffResult.stats.removed);
  lines.push('  • ' + t('pcw_stat_modified', 'Modified') + ': ' + diffResult.stats.modified);
  lines.push('  • ' + t('pcw_stat_similarity', 'Similarity') + ': ' + diffResult.stats.similarityPct + '%');
  lines.push('');

  var items = cfg.filter === 'changes'
    ? diffResult.items.filter(function (it) { return it.status !== 'equal'; })
    : diffResult.items;

  if (!items.length) {
    lines.push(t('pcw_identical_msg', 'Both documents have identical text under the current comparison options.'));
    return lines.join('\r\n');
  }

  var addedTag = '[' + t('pcw_status_added', 'ADDED') + ']';
  var removedTag = '[' + t('pcw_status_removed', 'REMOVED') + ']';
  var modifiedTag = '[' + t('pcw_status_modified', 'MODIFIED') + ']';
  var equalTag = '[' + t('pcw_status_equal', 'UNCHANGED') + ']';

  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (it.kind === 'table' && it.tableRows) {
      var visibleRows = cfg.filter === 'changes'
        ? it.tableRows.filter(function (tr) { return tr.status !== 'equal'; })
        : it.tableRows;
      if (!visibleRows.length) continue;

      lines.push(sepMinor);
      lines.push(t('pcw_txt_table_sec', 'Table Comparison') + ' (' + t('pcw_status_' + it.status, it.status.toUpperCase()) + ')');
      lines.push(sepMinor);
      for (var r = 0; r < visibleRows.length; r++) {
        var tr = visibleRows[r];
        var stLbl = tr.status === 'added' ? addedTag
          : tr.status === 'removed' ? removedTag
          : tr.status === 'modified' ? modifiedTag
          : equalTag;
        var rowCells = tr.cells.map(function (c) {
          if (c.status === 'modified') return c.oldText + ' -> ' + c.newText;
          return c.newText || c.oldText;
        }).filter(Boolean).join('  ·  ');
        lines.push('  ' + t('pcw_txt_row', 'Row') + ' ' + (r + 1) + ' ' + stLbl + ': ' + rowCells);
      }
      lines.push(sepMinor);
      lines.push('');
      continue;
    }

    var b = it.newBlock || it.oldBlock;
    var prefixStr = b.listPrefix ? (b.listPrefix + ' ') : '';
    if (it.status === 'modified' && it.inlineTokens) {
      var oldLine = it.inlineTokens.filter(function (tk) { return tk.type !== 'add'; }).map(function (tk) { return tk.text; }).join('').trim();
      var newLine = it.inlineTokens.filter(function (tk) { return tk.type !== 'del'; }).map(function (tk) { return tk.text; }).join('').trim();
      lines.push(modifiedTag);
      lines.push('  ' + t('pcw_txt_before', 'Before') + ': ' + prefixStr + (oldLine || b.text));
      lines.push('  ' + t('pcw_txt_after', 'After') + ' : ' + prefixStr + (newLine || b.text));
      lines.push('');
    } else if (it.status === 'added') {
      lines.push(addedTag + ' ' + prefixStr + b.text);
      lines.push('');
    } else if (it.status === 'removed') {
      lines.push(removedTag + ' ' + prefixStr + b.text);
      lines.push('');
    } else {
      lines.push(prefixStr + b.text);
      lines.push('');
    }
  }
  return lines.join('\r\n');
}

/* ----- UI Controller & State ----- */
document.addEventListener('DOMContentLoaded', function () {
  var state = {
    original: null,
    modified: null,
    diff: null,
    view: 'side',         // 'side' | 'unified'
    filter: 'all',        // 'all' | 'changes'
    direction: 'auto',    // 'auto' | 'rtl' | 'ltr'
    exportFormat: 'pdf',  // 'pdf' | 'docx' | 'html' | 'txt'
    ignoreWhitespace: false,
    ignoreCase: false,
    compareTablesCellByCell: true,
    compareHeadersFooters: false,
    activeChangeIdx: -1,
    modalZoom: 1,
    modalNatW: 960,
    busy: false
  };

  var scrollSyncLock = false;
  var rowHeightObserver = null;

  // DOM References
  var inpOrig = document.getElementById('pcwInputOrig');
  var inpMod = document.getElementById('pcwInputMod');
  var dropStage = document.getElementById('pcwStageDrop');
  var dualDrop = document.getElementById('pcwDualDrop');
  var dropOrigCard = document.getElementById('pcwDropOrigCard');
  var dropModCard = document.getElementById('pcwDropModCard');
  var origDropStatus = document.getElementById('pcwOrigDropStatus');
  var modDropStatus = document.getElementById('pcwModDropStatus');
  var noticeBanner = document.getElementById('pcwNoticeBanner');
  var noticeBody = document.getElementById('pcwNoticeBody');
  var btnCloseNotice = document.getElementById('btnPcwCloseNotice');
  var stageProgress = document.getElementById('pcwStageProgress');
  var stageProgText = document.getElementById('pcwStageProgText');
  var stageProgFill = document.getElementById('pcwStageProgFill');

  var statsBar = document.getElementById('pcwStatsBar');
  var statAdded = document.getElementById('pcwStatAdded');
  var statRemoved = document.getElementById('pcwStatRemoved');
  var statModified = document.getElementById('pcwStatModified');
  var statSim = document.getElementById('pcwStatSim');
  var metaStats = document.getElementById('pcwMetaStats');

  var compareStage = document.getElementById('pcwCompareStage');
  var sideWrap = document.getElementById('pcwSideWrap');
  var headOrigName = document.getElementById('pcwHeadOrigName');
  var headModName = document.getElementById('pcwHeadModName');
  var paneLeft = document.getElementById('pcwPaneLeft');
  var paneRight = document.getElementById('pcwPaneRight');
  var unifiedWrap = document.getElementById('pcwUnifiedWrap');
  var unifiedList = document.getElementById('pcwUnifiedList');
  var minimap = document.getElementById('pcwMinimap');

  var btnSampleTop = document.getElementById('btnPcwSampleTop');
  var btnSampleDrop = document.getElementById('btnPcwSampleDrop');
  var btnSwapTop = document.getElementById('btnPcwSwapTop');
  var btnSwapDock = document.getElementById('btnPcwSwapDock');
  var btnClearAll = document.getElementById('btnPcwClearAll');
  var viewSwitch = document.getElementById('pcwViewSwitch');
  var filterSwitch = document.getElementById('pcwFilterSwitch');
  var dirSwitch = document.getElementById('pcwDirSwitch');
  var formatSwitch = document.getElementById('pcwFormatSwitch');

  var btnPrevChg = document.getElementById('btnPcwPrevChange');
  var btnNextChg = document.getElementById('btnPcwNextChange');
  var changeCounter = document.getElementById('pcwChangeCounter');
  var btnInspect = document.getElementById('btnPcwInspect');

  // Dock & Slot Cards
  var dock = document.getElementById('pcwDock');
  var btnDockToggle = document.getElementById('btnPcwDockToggle');
  var btnSheetClose = document.getElementById('btnPcwSheetClose');
  var slotOrigName = document.getElementById('pcwSlotOrigName');
  var slotOrigMeta = document.getElementById('pcwSlotOrigMeta');
  var btnOrigPick = document.getElementById('btnPcwOrigPick');
  var btnOrigClear = document.getElementById('btnPcwOrigClear');
  var slotModName = document.getElementById('pcwSlotModName');
  var slotModMeta = document.getElementById('pcwSlotModMeta');
  var btnModPick = document.getElementById('btnPcwModPick');
  var btnModClear = document.getElementById('btnPcwModClear');

  var chkIgnoreWs = document.getElementById('chkPcwIgnoreWs');
  var chkIgnoreCase = document.getElementById('chkPcwIgnoreCase');
  var chkTableCells = document.getElementById('chkPcwTableCells');
  var chkHeadersFooters = document.getElementById('chkPcwHeadersFooters');

  var inpOutName = document.getElementById('inpPcwOutName');
  var outSuffix = document.getElementById('pcwOutSuffix');
  var btnExport = document.getElementById('btnPcwExport');
  var btnCopySummary = document.getElementById('btnPcwCopySummary');
  var btnMobTopExport = document.getElementById('btnPcwTopMobExport');
  var btnMobExport = document.getElementById('btnPcwMobExport');
  var btnMobSwap = document.getElementById('btnPcwMobSwap');
  var btnMobSample = document.getElementById('btnPcwMobSample');

  // Inspect Modal
  var modal = document.getElementById('pcwInspectModal');
  var modalTitle = document.getElementById('pcwModalTitle');
  var modalBody = document.getElementById('pcwModalBody');
  var modalStage = document.getElementById('pcwModalStage');
  var modalZoomBox = document.getElementById('pcwModalZoomBox');
  var modalSheet = document.getElementById('pcwModalSheet');
  var modalCounter = document.getElementById('pcwModalCounter');
  var btnModalClose = document.getElementById('btnPcwModalClose');
  var btnModalZoomOut = document.getElementById('btnPcwModalZoomOut');
  var btnModalZoomFit = document.getElementById('btnPcwModalZoomFit');
  var btnModalZoomIn = document.getElementById('btnPcwModalZoomIn');
  var btnModalPrev = document.getElementById('btnPcwModalPrev');
  var btnModalNext = document.getElementById('btnPcwModalNext');

  function showNotice(msg, isErr) {
    if (!noticeBanner || !noticeBody) return;
    clearEl(noticeBody);
    var sp = document.createElement('span');
    sp.textContent = msg;
    noticeBody.appendChild(sp);
    noticeBanner.classList.toggle('is-err', Boolean(isErr));
    noticeBanner.classList.remove('hide');
  }

  function hideNotice() {
    if (noticeBanner) noticeBanner.classList.add('hide');
  }

  function setBusy(flag, text, pct) {
    state.busy = flag;
    if (stageProgress) {
      stageProgress.classList.toggle('hide', !flag);
      if (stageProgText && text) stageProgText.textContent = text;
      if (stageProgFill && typeof pct === 'number') stageProgFill.style.width = Math.max(4, Math.min(100, pct)) + '%';
    }
  }

  function getErrMsg(err, fileName) {
    var code = err && err.code ? err.code : '';
    if (code === 'ENCRYPTED_DOCX') {
      return t('pcw_err_encrypted', 'Cannot open password-protected or encrypted Word file: ') + fileName +
        '. ' + t('pcw_err_encrypted_hint', 'Please remove the password in Microsoft Word first, then upload it again.');
    }
    if (code === 'LEGACY_DOC') {
      return t('pcw_err_legacy_doc', 'Legacy binary .doc file detected: ') + fileName +
        '. ' + t('pcw_err_legacy_doc_hint', 'Please save the file as .docx (Word Document) and try again.');
    }
    if (code === 'NOT_DOCX') {
      return t('pcw_err_not_docx', 'Only valid Word (.docx) documents are supported: ') + fileName;
    }
    return t('pcw_err_corrupt_docx', 'Could not read Word document structure: ') + fileName;
  }

  async function assignDocFile(slot, file) {
    if (!file) return;
    var otherSize = slot === 'orig'
      ? (state.modified ? state.modified.size : 0)
      : (state.original ? state.original.size : 0);
    if ((file.size || 0) + otherSize > MAX_COMBINED_BYTES) {
      var szMsg = t('pcw_err_size_limit', 'Combined file size exceeds the 100 MB workspace limit.');
      showNotice(szMsg, true);
      toast(szMsg, 'err');
      return;
    }

    setBusy(true, t('pcw_reading_doc', 'Reading Word document...'), 45);
    hideNotice();
    try {
      var parsed = await parseDocxFile(file);
      if (slot === 'orig') state.original = parsed;
      else state.modified = parsed;
      setBusy(false);
      recomputeAndRender();
      toast(t('pcw_toast_doc_loaded', 'Word document loaded locally.'), 'ok');
    } catch (err) {
      setBusy(false);
      var msg = getErrMsg(err, file.name || 'document.docx');
      showNotice(msg, true);
      toast(msg, 'err');
    }
  }

  async function handleFilePair(files) {
    if (!files || !files.length) return;
    if (files.length >= 2) {
      var combined = (files[0].size || 0) + (files[1].size || 0);
      if (combined > MAX_COMBINED_BYTES) {
        var msg = t('pcw_err_size_limit', 'Combined file size exceeds the 100 MB workspace limit.');
        showNotice(msg, true);
        toast(msg, 'err');
        return;
      }
      await assignDocFile('orig', files[0]);
      await assignDocFile('mod', files[1]);
      return;
    }
    // Single file dropped onto general stage fills missing slot cleanly
    if (!state.original) await assignDocFile('orig', files[0]);
    else await assignDocFile('mod', files[0]);
  }

  function updateSlotCards() {
    if (state.original) {
      slotOrigName.textContent = state.original.name;
      slotOrigMeta.textContent = formatBytes(state.original.size) + ' · ' +
        state.original.wordCount + ' ' + t('pcw_words_unit', 'words');
      btnOrigClear.disabled = false;
      if (origDropStatus) {
        origDropStatus.textContent = state.original.name + ' (' + formatBytes(state.original.size) + ')';
        origDropStatus.classList.add('is-loaded');
      }
    } else {
      slotOrigName.textContent = t('pcw_slot_empty', 'No file chosen');
      slotOrigMeta.textContent = '—';
      btnOrigClear.disabled = true;
      if (origDropStatus) {
        origDropStatus.textContent = t('pcw_drop_choose', 'Click or drop .docx file');
        origDropStatus.classList.remove('is-loaded');
      }
    }

    if (state.modified) {
      slotModName.textContent = state.modified.name;
      slotModMeta.textContent = formatBytes(state.modified.size) + ' · ' +
        state.modified.wordCount + ' ' + t('pcw_words_unit', 'words');
      btnModClear.disabled = false;
      if (modDropStatus) {
        modDropStatus.textContent = state.modified.name + ' (' + formatBytes(state.modified.size) + ')';
        modDropStatus.classList.add('is-loaded');
      }
    } else {
      slotModName.textContent = t('pcw_slot_empty', 'No file chosen');
      slotModMeta.textContent = '—';
      btnModClear.disabled = true;
      if (modDropStatus) {
        modDropStatus.textContent = t('pcw_drop_choose', 'Click or drop .docx file');
        modDropStatus.classList.remove('is-loaded');
      }
    }

    var hasAny = Boolean(state.original || state.modified);
    var hasBoth = Boolean(state.original && state.modified);
    btnClearAll.disabled = !hasAny;
    btnSwapTop.disabled = !hasAny;
    btnSwapDock.disabled = !hasAny;
    if (btnMobSwap) btnMobSwap.disabled = !hasAny;
    btnExport.disabled = !hasBoth;
    btnCopySummary.disabled = !hasBoth;
    if (btnMobTopExport) btnMobTopExport.disabled = !hasBoth;
    if (btnMobExport) btnMobExport.disabled = !hasBoth;
    btnInspect.disabled = !hasBoth;
  }

  function renderInlineText(container, block, tokens, prefixOverride) {
    var pref = prefixOverride !== undefined ? prefixOverride : (block ? block.listPrefix : '');
    if (pref) {
      var pSpan = document.createElement('span');
      pSpan.className = 'pcw-list-prefix';
      pSpan.textContent = pref;
      container.appendChild(pSpan);
    }
    if (!tokens) {
      container.appendChild(document.createTextNode(block ? block.text : ''));
      return;
    }
    for (var i = 0; i < tokens.length; i++) {
      var tk = tokens[i];
      if (tk.type === 'del') {
        var del = document.createElement('del');
        del.className = 'pcw-del';
        del.textContent = tk.text;
        container.appendChild(del);
      } else if (tk.type === 'add') {
        var ins = document.createElement('ins');
        ins.className = 'pcw-ins';
        ins.textContent = tk.text;
        container.appendChild(ins);
      } else {
        container.appendChild(document.createTextNode(tk.text));
      }
    }
  }

  function makeSideCellBlock(block, status, side, tokens, filterTokensSide) {
    var box = document.createElement('div');
    if (!block) {
      box.className = 'pcw-sbs-block is-spacer';
      var ghost = document.createElement('span');
      ghost.className = 'pcw-spacer-dash';
      ghost.textContent = '—';
      box.appendChild(ghost);
      return box;
    }
    box.className = 'pcw-sbs-block is-' + status + (block.section !== 'body' ? ' is-hf' : '');
    var dir = resolveBlockDir(block.text, state.direction);
    box.setAttribute('dir', dir);

    if (block.section !== 'body') {
      var secTag = document.createElement('span');
      secTag.className = 'pcw-sec-tag';
      secTag.textContent = block.section === 'header' ? t('pcw_tag_header', 'Header') : t('pcw_tag_footer', 'Footer');
      box.appendChild(secTag);
    }

    var elTag = block.kind === 'heading' ? ('h' + Math.min(4, (block.level || 1) + 1)) : 'p';
    var contentEl = document.createElement(elTag);
    contentEl.className = block.kind === 'heading' ? 'pcw-blk-h' : 'pcw-blk-p';

    if (status === 'modified' && tokens) {
      // On Left show eq + del; on Right show eq + add
      var filtered = tokens.filter(function (tk) {
        return side === 'left' ? tk.type !== 'add' : tk.type !== 'del';
      });
      renderInlineText(contentEl, block, filtered);
    } else {
      renderInlineText(contentEl, block, null);
    }
    box.appendChild(contentEl);
    return box;
  }

  function buildTableSideDom(tRows, side, dir) {
    var wrap = document.createElement('div');
    wrap.className = 'pcw-tbl-wrap';
    wrap.setAttribute('dir', dir);
    var tbl = document.createElement('table');
    tbl.className = 'pcw-diff-table';

    for (var r = 0; r < tRows.length; r++) {
      var row = tRows[r];
      if (state.filter === 'changes' && row.status === 'equal') continue;
      var tr = document.createElement('tr');
      tr.className = 'pcw-tr is-' + row.status;
      tr.dataset.rowIdx = String(r);
      if (typeof row.changeIdx === 'number') {
        tr.dataset.changeIdx = String(row.changeIdx);
      }

      if ((side === 'left' && row.status === 'added') || (side === 'right' && row.status === 'removed')) {
        tr.classList.add('is-spacer-row');
        var maxCols = row.cells.length || 1;
        for (var sc = 0; sc < maxCols; sc++) {
          var sTd = document.createElement('td');
          sTd.className = 'pcw-td is-spacer';
          sTd.textContent = ' ';
          tr.appendChild(sTd);
        }
        tbl.appendChild(tr);
        continue;
      }

      for (var c = 0; c < row.cells.length; c++) {
        var cell = row.cells[c];
        var td = document.createElement('td');
        td.className = 'pcw-td is-' + cell.status;
        if (cell.status === 'modified' && cell.tokens) {
          var sub = cell.tokens.filter(function (tk) {
            return side === 'left' ? tk.type !== 'add' : tk.type !== 'del';
          });
          renderInlineText(td, null, sub, '');
        } else {
          td.textContent = side === 'left' ? cell.oldText : cell.newText;
        }
        tr.appendChild(td);
      }
      tbl.appendChild(tr);
    }
    wrap.appendChild(tbl);
    return wrap;
  }

  function buildTableUnifiedDom(tRows, dir) {
    var wrap = document.createElement('div');
    wrap.className = 'pcw-tbl-wrap';
    wrap.setAttribute('dir', dir);
    var tbl = document.createElement('table');
    tbl.className = 'pcw-diff-table';

    for (var r = 0; r < tRows.length; r++) {
      var row = tRows[r];
      if (state.filter === 'changes' && row.status === 'equal') continue;
      var tr = document.createElement('tr');
      tr.className = 'pcw-tr is-' + row.status;
      if (typeof row.changeIdx === 'number') {
        tr.dataset.changeIdx = String(row.changeIdx);
      }
      for (var c = 0; c < row.cells.length; c++) {
        var cell = row.cells[c];
        var td = document.createElement('td');
        td.className = 'pcw-td is-' + cell.status;
        if (cell.status === 'modified') {
          var delS = document.createElement('del');
          delS.className = 'pcw-del';
          delS.textContent = cell.oldText;
          var arr = document.createElement('span');
          arr.className = 'pcw-cell-arrow';
          arr.textContent = ' → ';
          var insS = document.createElement('ins');
          insS.className = 'pcw-ins';
          insS.textContent = cell.newText;
          td.appendChild(delS);
          td.appendChild(arr);
          td.appendChild(insS);
        } else {
          td.textContent = cell.newText || cell.oldText;
        }
        tr.appendChild(td);
      }
      tbl.appendChild(tr);
    }
    wrap.appendChild(tbl);
    return wrap;
  }

  function renderFlatTableBox(block, status, side) {
    var wrap = document.createElement('div');
    if (!block) {
      wrap.className = 'pcw-sbs-block is-spacer';
      wrap.textContent = '—';
      return wrap;
    }
    var dir = resolveBlockDir(block.text, state.direction);
    wrap.className = 'pcw-sbs-block is-' + status;
    wrap.setAttribute('dir', dir);
    var tblWrap = document.createElement('div');
    tblWrap.className = 'pcw-tbl-wrap';
    var tbl = document.createElement('table');
    tbl.className = 'pcw-diff-table';
    for (var r = 0; r < block.rows.length; r++) {
      var tr = document.createElement('tr');
      tr.className = 'pcw-tr is-' + status;
      for (var c = 0; c < block.rows[r].length; c++) {
        var td = document.createElement('td');
        td.className = 'pcw-td is-' + status;
        td.textContent = block.rows[r][c];
        tr.appendChild(td);
      }
      tbl.appendChild(tr);
    }
    tblWrap.appendChild(tbl);
    wrap.appendChild(tblWrap);
    return wrap;
  }

  function syncSideRowHeights() {
    if (state.view !== 'side' || !paneLeft || !paneRight) return;
    var leftRows = paneLeft.children;
    var rightRows = paneRight.children;
    var count = Math.min(leftRows.length, rightRows.length);
    for (var i = 0; i < count; i++) {
      var l = leftRows[i];
      var r = rightRows[i];
      l.style.minHeight = '';
      r.style.minHeight = '';
    }
    for (var j = 0; j < count; j++) {
      var l2 = leftRows[j];
      var r2 = rightRows[j];
      var h = Math.max(l2.offsetHeight, r2.offsetHeight);
      if (h > 0) {
        l2.style.minHeight = h + 'px';
        r2.style.minHeight = h + 'px';
      }
      // Also align internal modified-table rows so row-to-row stays horizontal
      var lTrs = l2.querySelectorAll('tr');
      var rTrs = r2.querySelectorAll('tr');
      if (lTrs.length && lTrs.length === rTrs.length) {
        for (var k = 0; k < lTrs.length; k++) {
          lTrs[k].style.height = '';
          rTrs[k].style.height = '';
        }
        for (var k2 = 0; k2 < lTrs.length; k2++) {
          var rh = Math.max(lTrs[k2].offsetHeight, rTrs[k2].offsetHeight);
          if (rh > 0) {
            lTrs[k2].style.height = rh + 'px';
            rTrs[k2].style.height = rh + 'px';
          }
        }
      }
    }
  }

  function renderMinimap() {
    if (!minimap || !state.diff) return;
    clearEl(minimap);

    var items = state.filter === 'changes'
      ? state.diff.items.filter(function (it) { return it.status !== 'equal'; })
      : state.diff.items;
    if (!items.length) return;

    var segs = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.kind === 'table' && it.tableRows) {
        for (var r = 0; r < it.tableRows.length; r++) {
          var tr = it.tableRows[r];
          if (state.filter === 'changes' && tr.status === 'equal') continue;
          segs.push({ status: tr.status, changeIdx: typeof tr.changeIdx === 'number' ? tr.changeIdx : -1 });
        }
      } else {
        segs.push({ status: it.status, changeIdx: typeof it.changeIdx === 'number' ? it.changeIdx : -1 });
      }
    }
    if (!segs.length) return;

    for (var s = 0; s < segs.length; s++) {
      var seg = segs[s];
      var tick = document.createElement('button');
      tick.type = 'button';
      tick.className = 'pcw-mm-tick is-' + seg.status + (seg.changeIdx === state.activeChangeIdx && seg.changeIdx >= 0 ? ' is-current' : '');
      tick.style.flex = '1 1 0';
      if (seg.changeIdx >= 0) {
        tick.setAttribute('aria-label', t('pcw_jump_change', 'Jump to change') + ' ' + (seg.changeIdx + 1));
        tick.dataset.changeIdx = String(seg.changeIdx);
      } else {
        tick.disabled = true;
        tick.tabIndex = -1;
      }
      minimap.appendChild(tick);
    }
  }

  function renderDiffViews() {
    clearEl(paneLeft);
    clearEl(paneRight);
    clearEl(unifiedList);

    var hasBoth = Boolean(state.original && state.modified && state.diff);
    dualDrop.classList.toggle('hide', hasBoth);
    compareStage.classList.toggle('hide', !hasBoth);
    statsBar.classList.toggle('hide', !hasBoth);

    if (!hasBoth) {
      metaStats.textContent = (state.original || state.modified)
        ? ('1 / 2 ' + t('pcw_docs_ready', 'documents loaded'))
        : t('pcw_meta_empty', 'Select Original & Modified .docx');
      btnPrevChg.disabled = true;
      btnNextChg.disabled = true;
      changeCounter.textContent = '0 / 0';
      return;
    }

    var st = state.diff.stats;
    statAdded.textContent = String(st.added);
    statRemoved.textContent = String(st.removed);
    statModified.textContent = String(st.modified);
    statSim.textContent = st.similarityPct + '%';

    metaStats.textContent = state.original.wordCount + ' vs ' + state.modified.wordCount + ' ' + t('pcw_words_unit', 'words');
    headOrigName.textContent = state.original.name;
    headModName.textContent = state.modified.name;

    var totalChanges = state.diff.changes.length;
    if (totalChanges === 0) {
      state.activeChangeIdx = -1;
    } else if (state.activeChangeIdx < 0 || state.activeChangeIdx >= totalChanges) {
      state.activeChangeIdx = 0;
    }
    btnPrevChg.disabled = totalChanges <= 0;
    btnNextChg.disabled = totalChanges <= 0;
    changeCounter.textContent = totalChanges ? ((state.activeChangeIdx + 1) + ' / ' + totalChanges) : '0 / 0';

    var items = state.filter === 'changes'
      ? state.diff.items.filter(function (it) { return it.status !== 'equal'; })
      : state.diff.items;

    sideWrap.classList.toggle('hide', state.view !== 'side');
    unifiedWrap.classList.toggle('hide', state.view !== 'unified');

    if (!items.length) {
      var banner = document.createElement('div');
      banner.className = 'pcw-identical-card';
      banner.textContent = t('pcw_identical_msg', 'Both documents have identical text under the current comparison options.');
      if (state.view === 'side') {
        paneLeft.appendChild(banner.cloneNode(true));
        paneRight.appendChild(banner);
      } else {
        unifiedList.appendChild(banner);
      }
      renderMinimap();
      return;
    }

    if (state.view === 'side') {
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var rowL = document.createElement('div');
        var rowR = document.createElement('div');
        rowL.className = 'pcw-sbs-row';
        rowR.className = 'pcw-sbs-row';
        if (typeof it.changeIdx === 'number') {
          rowL.dataset.changeIdx = String(it.changeIdx);
          rowR.dataset.changeIdx = String(it.changeIdx);
        }

        if (it.kind === 'table' && it.tableRows) {
          var tDir = resolveBlockDir(it.oldBlock.text + ' ' + it.newBlock.text, state.direction);
          rowL.appendChild(buildTableSideDom(it.tableRows, 'left', tDir));
          rowR.appendChild(buildTableSideDom(it.tableRows, 'right', tDir));
        } else if (it.kind === 'table') {
          rowL.appendChild(renderFlatTableBox(it.oldBlock, it.status, 'left'));
          rowR.appendChild(renderFlatTableBox(it.newBlock, it.status, 'right'));
        } else {
          rowL.appendChild(makeSideCellBlock(it.oldBlock, it.status, 'left', it.inlineTokens));
          rowR.appendChild(makeSideCellBlock(it.newBlock, it.status, 'right', it.inlineTokens));
        }

        paneLeft.appendChild(rowL);
        paneRight.appendChild(rowR);
      }
      requestAnimationFrame(syncSideRowHeights);
    } else {
      for (var j = 0; j < items.length; j++) {
        var uIt = items[j];
        var uCard = document.createElement('div');
        uCard.className = 'pcw-uni-block is-' + uIt.status;
        if (typeof uIt.changeIdx === 'number') {
          uCard.dataset.changeIdx = String(uIt.changeIdx);
        }
        var refBlk = uIt.newBlock || uIt.oldBlock;
        var uDir = resolveBlockDir(refBlk.text, state.direction);
        uCard.setAttribute('dir', uDir);

        if (uIt.section !== 'body') {
          var tag = document.createElement('span');
          tag.className = 'pcw-sec-tag';
          tag.textContent = uIt.section === 'header' ? t('pcw_tag_header', 'Header') : t('pcw_tag_footer', 'Footer');
          uCard.appendChild(tag);
        }

        if (uIt.kind === 'table' && uIt.tableRows) {
          uCard.appendChild(buildTableUnifiedDom(uIt.tableRows, uDir));
        } else if (uIt.kind === 'table') {
          uCard.appendChild(renderFlatTableBox(refBlk, uIt.status, 'unified'));
        } else {
          var elTag = refBlk.kind === 'heading' ? ('h' + Math.min(4, (refBlk.level || 1) + 1)) : 'p';
          var pEl = document.createElement(elTag);
          pEl.className = refBlk.kind === 'heading' ? 'pcw-blk-h' : 'pcw-blk-p';
          if (uIt.status === 'modified' && uIt.inlineTokens) {
            renderInlineText(pEl, refBlk, uIt.inlineTokens);
          } else {
            renderInlineText(pEl, refBlk, null);
          }
          uCard.appendChild(pEl);
        }
        unifiedList.appendChild(uCard);
      }
    }

    renderMinimap();
    highlightActiveChange(false);
  }

  function highlightActiveChange(scrollIntoView) {
    var oldActive = compareStage.querySelectorAll('.is-active-change');
    for (var i = 0; i < oldActive.length; i++) oldActive[i].classList.remove('is-active-change');

    var idx = state.activeChangeIdx;
    var total = state.diff ? state.diff.changes.length : 0;
    changeCounter.textContent = total ? ((idx + 1) + ' / ' + total) : '0 / 0';
    if (modalCounter) modalCounter.textContent = changeCounter.textContent;

    if (idx < 0 || total === 0) return;

    var targets = compareStage.querySelectorAll('[data-change-idx="' + idx + '"]');
    for (var k = 0; k < targets.length; k++) {
      targets[k].classList.add('is-active-change');
    }
    if (scrollIntoView && targets.length) {
      targets[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (minimap) {
      var mmOld = minimap.querySelectorAll('.is-current');
      for (var m = 0; m < mmOld.length; m++) mmOld[m].classList.remove('is-current');
      var mmCur = minimap.querySelector('[data-change-idx="' + idx + '"]');
      if (mmCur) mmCur.classList.add('is-current');
    }

    if (modal && modal.classList.contains('is-open')) {
      var mTargets = modalSheet.querySelectorAll('[data-change-idx="' + idx + '"]');
      var mOld = modalSheet.querySelectorAll('.is-active-change');
      for (var mo = 0; mo < mOld.length; mo++) mOld[mo].classList.remove('is-active-change');
      for (var mt = 0; mt < mTargets.length; mt++) mTargets[mt].classList.add('is-active-change');
      if (scrollIntoView && mTargets.length) {
        mTargets[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }

  function stepChange(delta) {
    if (!state.diff || !state.diff.changes.length) return;
    var len = state.diff.changes.length;
    state.activeChangeIdx = (state.activeChangeIdx + delta + len) % len;
    highlightActiveChange(true);
  }

  function jumpToChange(idx) {
    if (!state.diff || idx < 0 || idx >= state.diff.changes.length) return;
    state.activeChangeIdx = idx;
    highlightActiveChange(true);
  }

  function recomputeAndRender() {
    updateSlotCards();
    if (state.original && state.modified) {
      state.diff = buildComparisonResult(state.original, state.modified, state);
    } else {
      state.diff = null;
      state.activeChangeIdx = -1;
    }
    renderDiffViews();
    if (modal && modal.classList.contains('is-open')) renderModalContent();
  }

  /* ----- Zoomable 94vh Inspect Modal ----- */
  function applyModalZoom() {
    if (!modalZoomBox || !modalSheet) return;
    var natW = state.modalNatW;
    modalSheet.style.width = natW + 'px';
    var natH = modalSheet.scrollHeight || 600;
    var z = state.modalZoom;
    modalZoomBox.style.width = Math.round(natW * z) + 'px';
    modalZoomBox.style.height = Math.round(natH * z) + 'px';
    modalSheet.style.transform = 'scale(' + z + ')';
    modalSheet.style.transformOrigin = 'top left';
    if (btnModalZoomFit) btnModalZoomFit.textContent = Math.round(z * 100) + '%';
  }

  function renderModalContent() {
    if (!modalSheet || !state.diff) return;
    clearEl(modalSheet);

    var header = document.createElement('div');
    header.className = 'pcw-modal-doc-head';
    header.textContent = state.original.name + '  ↔  ' + state.modified.name +
      ' (' + t('pcw_stat_similarity', 'Similarity') + ': ' + state.diff.stats.similarityPct + '%)';
    modalSheet.appendChild(header);

    var items = state.filter === 'changes'
      ? state.diff.items.filter(function (it) { return it.status !== 'equal'; })
      : state.diff.items;

    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var card = document.createElement('div');
      card.className = 'pcw-uni-block is-' + it.status;
      if (typeof it.changeIdx === 'number') card.dataset.changeIdx = String(it.changeIdx);
      var refBlk = it.newBlock || it.oldBlock;
      var dDir = resolveBlockDir(refBlk.text, state.direction);
      card.setAttribute('dir', dDir);

      if (it.kind === 'table' && it.tableRows) {
        card.appendChild(buildTableUnifiedDom(it.tableRows, dDir));
      } else if (it.kind === 'table') {
        card.appendChild(renderFlatTableBox(refBlk, it.status, 'unified'));
      } else {
        var elTag = refBlk.kind === 'heading' ? ('h' + Math.min(4, (refBlk.level || 1) + 1)) : 'p';
        var pEl = document.createElement(elTag);
        pEl.className = refBlk.kind === 'heading' ? 'pcw-blk-h' : 'pcw-blk-p';
        if (it.status === 'modified' && it.inlineTokens) {
          renderInlineText(pEl, refBlk, it.inlineTokens);
        } else {
          renderInlineText(pEl, refBlk, null);
        }
        card.appendChild(pEl);
      }
      modalSheet.appendChild(card);
    }

    if (modalCounter) modalCounter.textContent = changeCounter.textContent;
    requestAnimationFrame(applyModalZoom);
  }

  function openInspectModal() {
    if (!state.diff || !modal) return;
    modalTitle.textContent = t('pcw_inspect_title', 'Inspect Document Differences');
    var availW = Math.max(360, (modalBody ? modalBody.clientWidth : 900) - 48);
    state.modalNatW = 860;
    state.modalZoom = Math.min(1.15, Math.max(0.55, availW / state.modalNatW));
    modal.classList.add('is-open');
    renderModalContent();
    highlightActiveChange(false);
  }

  function closeInspectModal() {
    if (!modal) return;
    modal.classList.remove('is-open');
  }

  function setModalZoom(nextZoom) {
    state.modalZoom = Math.min(3, Math.max(0.5, nextZoom));
    applyModalZoom();
  }

  /* ----- Export & Sample Handlers ----- */
  async function handleExportReport() {
    if (!state.original || !state.modified || !state.diff) return;
    var baseName = sanitizeFilename(inpOutName ? inpOutName.value : '', 'comparison-report');
    setBusy(true, t('pcw_exporting_msg', 'Building diff report...'), 55);
    try {
      if (state.exportFormat === 'pdf') {
        var pdfBytes = await generatePdfDiffReport(state.original, state.modified, state.diff, state);
        safeTriggerDownload(new Blob([pdfBytes], { type: 'application/pdf' }), baseName + '.pdf');
        toast(t('pcw_toast_export_pdf', 'PDF diff report downloaded!'), 'ok');
      } else if (state.exportFormat === 'docx') {
        var docxBytes = await generateDocxDiffReport(state.original, state.modified, state.diff, state);
        safeTriggerDownload(
          new Blob([docxBytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
          baseName + '.docx'
        );
        toast(t('pcw_toast_export_docx', 'Word (.docx) diff report downloaded!'), 'ok');
      } else if (state.exportFormat === 'html') {
        var htmlStr = generateHtmlDiffReport(state.original, state.modified, state.diff, state);
        safeTriggerDownload(new Blob([htmlStr], { type: 'text/html;charset=utf-8' }), baseName + '.html');
        toast(t('pcw_toast_export_html', 'HTML diff report downloaded!'), 'ok');
      } else {
        var txtStr = generateTextDiffSummary(state.original, state.modified, state.diff, state);
        safeTriggerDownload(new Blob(['\uFEFF' + txtStr], { type: 'text/plain;charset=utf-8' }), baseName + '.txt');
        toast(t('pcw_toast_export_txt', 'Text diff summary downloaded!'), 'ok');
      }
    } catch (_err) {
      toast(t('pcw_err_export', 'Could not build comparison report. Please try again.'), 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopySummary() {
    if (!state.original || !state.modified || !state.diff) return;
    var txt = generateTextDiffSummary(state.original, state.modified, state.diff, state);
    try {
      await navigator.clipboard.writeText(txt);
      toast(t('pcw_toast_copied', 'Comparison summary copied to clipboard!'), 'ok');
    } catch (_e) {
      toast(t('pcw_err_copy', 'Could not copy to clipboard in this browser.'), 'err');
    }
  }

  async function handleLoadSample() {
    setBusy(true, t('pcw_loading_sample', 'Creating sample Word documents...'), 40);
    hideNotice();
    try {
      var l = getLang() === 'ar' ? 'ar' : 'en';
      var f1Name = l === 'ar' ? 'الاتفاقية_الأصلية_v1.docx' : 'Agreement_Draft_v1.docx';
      var f2Name = l === 'ar' ? 'الاتفاقية_المعدلة_v2.docx' : 'Agreement_Revised_v2.docx';
      var file1 = await createSampleDocxFile(f1Name, l, false);
      var file2 = await createSampleDocxFile(f2Name, l, true);
      state.original = await parseDocxFile(file1);
      state.modified = await parseDocxFile(file2);
      state.direction = l === 'ar' ? 'rtl' : 'auto';
      updateSegButtons(dirSwitch, 'data-pcw-dir', state.direction);
      recomputeAndRender();
      toast(t('pcw_toast_sample_loaded', 'Sample Word documents ready to compare!'), 'ok');
    } catch (_err) {
      toast(t('pcw_err_corrupt_docx', 'Could not load sample documents.'), 'err');
    } finally {
      setBusy(false);
    }
  }

  function handleSwapDocs() {
    if (!state.original && !state.modified) return;
    var tmp = state.original;
    state.original = state.modified;
    state.modified = tmp;
    recomputeAndRender();
    toast(t('pcw_toast_swapped', 'Original and Modified documents swapped.'), 'ok');
  }

  function handleClearAll() {
    state.original = null;
    state.modified = null;
    state.diff = null;
    state.activeChangeIdx = -1;
    hideNotice();
    if (inpOrig) inpOrig.value = '';
    if (inpMod) inpMod.value = '';
    recomputeAndRender();
  }

  function updateSegButtons(container, attr, val) {
    if (!container) return;
    var btns = container.querySelectorAll('[' + attr + ']');
    for (var i = 0; i < btns.length; i++) {
      var active = btns[i].getAttribute(attr) === val;
      btns[i].classList.toggle('is-active', active);
      btns[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  /* ----- Event Wiring ----- */
  if (inpOrig) {
    inpOrig.addEventListener('change', function () {
      if (inpOrig.files && inpOrig.files[0]) assignDocFile('orig', inpOrig.files[0]);
      inpOrig.value = '';
    });
  }
  if (inpMod) {
    inpMod.addEventListener('change', function () {
      if (inpMod.files && inpMod.files[0]) assignDocFile('mod', inpMod.files[0]);
      inpMod.value = '';
    });
  }

  function bindSlotDrop(el, slot) {
    if (!el) return;
    el.addEventListener('click', function (e) {
      if (e.target.closest('button')) return;
      if (slot === 'orig' && inpOrig) inpOrig.click();
      else if (slot === 'mod' && inpMod) inpMod.click();
    });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (slot === 'orig' && inpOrig) inpOrig.click();
        else if (slot === 'mod' && inpMod) inpMod.click();
      }
    });
    el.addEventListener('dragover', function (e) {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('is-slot-over');
    });
    el.addEventListener('dragleave', function () {
      el.classList.remove('is-slot-over');
    });
    el.addEventListener('drop', function (e) {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('is-slot-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        if (e.dataTransfer.files.length >= 2) handleFilePair(e.dataTransfer.files);
        else assignDocFile(slot, e.dataTransfer.files[0]);
      }
    });
  }

  bindSlotDrop(dropOrigCard, 'orig');
  bindSlotDrop(dropModCard, 'mod');

  if (dropStage) {
    dropStage.addEventListener('dragover', function (e) {
      e.preventDefault();
      dropStage.classList.add('is-dragover');
    });
    dropStage.addEventListener('dragleave', function (e) {
      if (!dropStage.contains(e.relatedTarget)) dropStage.classList.remove('is-dragover');
    });
    dropStage.addEventListener('drop', function (e) {
      e.preventDefault();
      dropStage.classList.remove('is-dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        handleFilePair(e.dataTransfer.files);
      }
    });
  }

  if (btnOrigPick) btnOrigPick.addEventListener('click', function () { if (inpOrig) inpOrig.click(); });
  if (btnModPick) btnModPick.addEventListener('click', function () { if (inpMod) inpMod.click(); });
  if (btnOrigClear) btnOrigClear.addEventListener('click', function () { state.original = null; recomputeAndRender(); });
  if (btnModClear) btnModClear.addEventListener('click', function () { state.modified = null; recomputeAndRender(); });

  if (btnSampleTop) btnSampleTop.addEventListener('click', handleLoadSample);
  if (btnSampleDrop) btnSampleDrop.addEventListener('click', handleLoadSample);
  if (btnMobSample) btnMobSample.addEventListener('click', handleLoadSample);
  if (btnSwapTop) btnSwapTop.addEventListener('click', handleSwapDocs);
  if (btnSwapDock) btnSwapDock.addEventListener('click', handleSwapDocs);
  if (btnMobSwap) btnMobSwap.addEventListener('click', handleSwapDocs);
  if (btnClearAll) btnClearAll.addEventListener('click', handleClearAll);
  if (btnCloseNotice) btnCloseNotice.addEventListener('click', hideNotice);

  if (btnPrevChg) btnPrevChg.addEventListener('click', function () { stepChange(-1); });
  if (btnNextChg) btnNextChg.addEventListener('click', function () { stepChange(1); });
  if (btnModalPrev) btnModalPrev.addEventListener('click', function () { stepChange(-1); });
  if (btnModalNext) btnModalNext.addEventListener('click', function () { stepChange(1); });

  if (viewSwitch) {
    viewSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pcw-view]');
      if (!btn) return;
      state.view = btn.getAttribute('data-pcw-view') || 'side';
      updateSegButtons(viewSwitch, 'data-pcw-view', state.view);
      renderDiffViews();
    });
  }

  if (filterSwitch) {
    filterSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pcw-filter]');
      if (!btn) return;
      state.filter = btn.getAttribute('data-pcw-filter') || 'all';
      updateSegButtons(filterSwitch, 'data-pcw-filter', state.filter);
      renderDiffViews();
    });
  }

  if (dirSwitch) {
    dirSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pcw-dir]');
      if (!btn) return;
      state.direction = btn.getAttribute('data-pcw-dir') || 'auto';
      updateSegButtons(dirSwitch, 'data-pcw-dir', state.direction);
      renderDiffViews();
    });
  }

  if (formatSwitch) {
    formatSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pcw-fmt]');
      if (!btn) return;
      state.exportFormat = btn.getAttribute('data-pcw-fmt') || 'pdf';
      updateSegButtons(formatSwitch, 'data-pcw-fmt', state.exportFormat);
      if (outSuffix) outSuffix.textContent = '.' + state.exportFormat;
    });
  }

  if (chkIgnoreWs) {
    chkIgnoreWs.addEventListener('change', function () {
      state.ignoreWhitespace = chkIgnoreWs.checked;
      recomputeAndRender();
    });
  }
  if (chkIgnoreCase) {
    chkIgnoreCase.addEventListener('change', function () {
      state.ignoreCase = chkIgnoreCase.checked;
      recomputeAndRender();
    });
  }
  if (chkTableCells) {
    chkTableCells.addEventListener('change', function () {
      state.compareTablesCellByCell = chkTableCells.checked;
      recomputeAndRender();
    });
  }
  if (chkHeadersFooters) {
    chkHeadersFooters.addEventListener('change', function () {
      state.compareHeadersFooters = chkHeadersFooters.checked;
      recomputeAndRender();
    });
  }

  // Synchronized scroll across Side-by-Side panes
  function bindPaneScroll(source, target) {
    if (!source || !target) return;
    source.addEventListener('scroll', function () {
      if (scrollSyncLock) return;
      scrollSyncLock = true;
      target.scrollTop = source.scrollTop;
      requestAnimationFrame(function () { scrollSyncLock = false; });
    }, { passive: true });
  }
  bindPaneScroll(paneLeft, paneRight);
  bindPaneScroll(paneRight, paneLeft);

  if (minimap) {
    minimap.addEventListener('click', function (e) {
      var tick = e.target.closest('.pcw-mm-tick');
      if (tick && tick.dataset.changeIdx !== undefined) {
        jumpToChange(parseInt(tick.dataset.changeIdx, 10));
        return;
      }
      // Proportional scroll click fallback
      var rect = minimap.getBoundingClientRect();
      var ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
      var scroller = state.view === 'side' ? paneLeft : unifiedWrap;
      if (scroller) scroller.scrollTop = ratio * Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    });
  }

  if (typeof ResizeObserver === 'function' && sideWrap) {
    rowHeightObserver = new ResizeObserver(function () {
      if (state.view === 'side' && state.diff) requestAnimationFrame(syncSideRowHeights);
    });
    rowHeightObserver.observe(sideWrap);
  }

  if (btnExport) btnExport.addEventListener('click', handleExportReport);
  if (btnCopySummary) btnCopySummary.addEventListener('click', handleCopySummary);
  if (btnMobTopExport) btnMobTopExport.addEventListener('click', handleExportReport);
  if (btnMobExport) btnMobExport.addEventListener('click', handleExportReport);

  if (btnDockToggle && dock) {
    btnDockToggle.addEventListener('click', function () {
      var open = dock.classList.toggle('is-sheet-open');
      btnDockToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
  if (btnSheetClose && dock) {
    btnSheetClose.addEventListener('click', function () {
      dock.classList.remove('is-sheet-open');
      if (btnDockToggle) btnDockToggle.setAttribute('aria-expanded', 'false');
    });
  }

  if (btnInspect) btnInspect.addEventListener('click', openInspectModal);
  if (btnModalClose) btnModalClose.addEventListener('click', closeInspectModal);
  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeInspectModal();
    });
  }
  if (btnModalZoomOut) btnModalZoomOut.addEventListener('click', function () { setModalZoom(state.modalZoom - 0.2); });
  if (btnModalZoomIn) btnModalZoomIn.addEventListener('click', function () { setModalZoom(state.modalZoom + 0.2); });
  if (btnModalZoomFit) {
    btnModalZoomFit.addEventListener('click', function () {
      var availW = Math.max(360, (modalBody ? modalBody.clientWidth : 900) - 48);
      setModalZoom(Math.min(1.2, Math.max(0.5, availW / state.modalNatW)));
    });
  }
  if (modalBody) {
    modalBody.addEventListener('wheel', function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setModalZoom(state.modalZoom + (e.deltaY < 0 ? 0.12 : -0.12));
    }, { passive: false });
  }

  // Keyboard shortcuts (e.code for cross-layout reliability)
  document.addEventListener('keydown', function (e) {
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea') return;
    if (e.key === 'Escape' && modal && modal.classList.contains('is-open')) {
      closeInspectModal();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      if (state.original && state.modified) {
        e.preventDefault();
        handleExportReport();
      }
      return;
    }
    if (e.altKey && e.code === 'ArrowUp') {
      e.preventDefault();
      stepChange(-1);
    } else if (e.altKey && e.code === 'ArrowDown') {
      e.preventDefault();
      stepChange(1);
    }
  });

  // Persist user's export format preference safely
  var savedFmt = readStorage('imgsfix_pcw_fmt', 'pdf');
  if (savedFmt === 'pdf' || savedFmt === 'docx' || savedFmt === 'html' || savedFmt === 'txt') {
    state.exportFormat = savedFmt;
    updateSegButtons(formatSwitch, 'data-pcw-fmt', savedFmt);
    if (outSuffix) outSuffix.textContent = '.' + savedFmt;
  }
  if (formatSwitch) {
    formatSwitch.addEventListener('click', function () {
      writeStorage('imgsfix_pcw_fmt', state.exportFormat);
    });
  }

  // Cleanup on unload
  window.addEventListener('beforeunload', function () {
    if (rowHeightObserver) rowHeightObserver.disconnect();
    state.original = null;
    state.modified = null;
    state.diff = null;
  });

  recomputeAndRender();
});
