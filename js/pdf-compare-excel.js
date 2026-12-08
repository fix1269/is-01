import * as XLSX from 'xlsx';
import { PDFDocument } from 'pdf-lib';

// Compare Excel & CSV Sheets — 100% Client-Side Spreadsheet Diff Studio
// Strict XSS-safe DOM creation, zero external network/CDNs, Arabic Windows-1256 CSV auto-decoding,
// OLE2/XLSX password encryption detection, Key Column & Row-by-Row matching, numeric delta engine.

var MAX_COMBINED_BYTES = 100 * 1024 * 1024; // 100 MB combined workspace limit
var MAX_ROWS_PER_SHEET = 12000;
var MAX_COLS_PER_SHEET = 120;
var STORAGE_FMT_KEY = 'imgsfix_pce_fmt';

/* ----- Utilities & Shared Site Bridge ----- */
function api() {
  return window.imgsfix || null;
}

function getLang() {
  var a = api();
  return (a && a.lang) || document.documentElement.lang || 'en';
}

function isAr() {
  return getLang() === 'ar';
}

function t(key, fallback) {
  var a = api();
  if (a && typeof a.t === 'function') {
    var val = a.t(key);
    if (val && val !== key) return val;
  }
  return fallback !== undefined ? fallback : key;
}

function toast(msg, kind) {
  var a = api();
  if (a && typeof a.toast === 'function') {
    a.toast(msg, kind || 'info');
  }
}

function sanitizeFilename(name, fallback) {
  var base = String(name || '')
    .replace(/\.(xlsx|xls|ods|csv|tsv|pdf|html)$/i, '')
    .replace(/[\u0000-\u001F\u007F/\\:*?"<>|]/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .trim();
  if (!base) base = fallback || 'spreadsheet-diff-report';
  if (base.length > 80) base = base.slice(0, 80).trim();
  return base || fallback || 'spreadsheet-diff-report';
}

function formatBytes(bytes) {
  var b = Number(bytes) || 0;
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
  return (b / (1024 * 1024)).toFixed(2) + ' MB';
}

function clearEl(el) {
  while (el && el.firstChild) el.removeChild(el.firstChild);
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
    /* ignore storage restrictions */
  }
}

function safeTriggerDownload(blob, filename) {
  var a = api();
  if (a && typeof a.triggerDownload === 'function') {
    a.triggerDownload(blob, filename);
    return;
  }
  var url = URL.createObjectURL(blob);
  var link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function zeroCanvas(cv) {
  if (!cv) return;
  try {
    var ctx = cv.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, cv.width, cv.height);
    cv.width = 0;
    cv.height = 0;
  } catch (_e) {}
}

function yieldToUi() {
  return new Promise(function (resolve) {
    setTimeout(resolve, 0);
  });
}

function excelColLetter(idx) {
  var s = '';
  var n = idx;
  while (n >= 0) {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

function getExtension(name) {
  var s = String(name || '');
  var dot = s.lastIndexOf('.');
  return dot !== -1 ? s.slice(dot + 1).toLowerCase() : '';
}

function countArabicChars(str) {
  var m = String(str || '').match(/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/g);
  return m ? m.length : 0;
}

function detectTableDir(text, forcedDir) {
  if (forcedDir === 'rtl' || forcedDir === 'ltr') return forcedDir;
  var s = String(text || '');
  var arCount = countArabicChars(s);
  var enMatches = s.match(/[A-Za-z\u00C0-\u024F]/g);
  var enCount = enMatches ? enMatches.length : 0;
  if (arCount === 0 && enCount === 0) return isAr() ? 'rtl' : 'ltr';
  if (arCount > 0 && arCount >= enCount * 0.35) return 'rtl';
  return 'ltr';
}

/* ----- Binary Signature, CSV Smart Encoding & Encryption Guards ----- */
function hasZipSignature(uint8) {
  return Boolean(uint8 && uint8.length >= 4 && uint8[0] === 0x50 && uint8[1] === 0x4B);
}

function hasOle2Signature(uint8) {
  return Boolean(
    uint8 &&
    uint8.length >= 8 &&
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

function looksLikeXmlStart(uint8) {
  if (!uint8 || !uint8.length) return false;
  var limit = Math.min(uint8.length, 64);
  for (var i = 0; i < limit; i++) {
    var b = uint8[i];
    if (b === 0xEF || b === 0xBB || b === 0xBF || b === 32 || b === 9 || b === 10 || b === 13) continue;
    return b === 60;
  }
  return false;
}

function looksBinaryBuffer(uint8) {
  var len = Math.min(uint8.length, 4096);
  var bad = 0;
  for (var i = 0; i < len; i++) {
    var b = uint8[i];
    if (b === 0) return true;
    if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12) bad++;
  }
  return bad > Math.max(4, len * 0.08);
}

function checkEncryptedOffice(uint8) {
  var a = api();
  if (a && typeof a.isEncryptedOfficeBuffer === 'function' && a.isEncryptedOfficeBuffer(uint8)) {
    return true;
  }
  if (!hasOle2Signature(uint8)) return false;
  var limit = Math.min(uint8.length, 262144);
  var ascii = '';
  for (var i = 0; i < limit; i++) {
    var ch = uint8[i];
    if (ch >= 32 && ch <= 126) ascii += String.fromCharCode(ch);
  }
  return ascii.indexOf('EncryptionInfo') !== -1 || ascii.indexOf('EncryptedPackage') !== -1;
}

function decodeDelimitedSmart(uint8) {
  if (!uint8 || !uint8.length) return '';
  var hasUtf8Bom = uint8.length >= 3 && uint8[0] === 0xEF && uint8[1] === 0xBB && uint8[2] === 0xBF;
  if (hasUtf8Bom) {
    return new TextDecoder('utf-8').decode(uint8.subarray(3));
  }
  var utf8Text = null;
  try {
    utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(uint8);
  } catch (_e) {
    utf8Text = null;
  }
  if (utf8Text !== null) return utf8Text;

  try {
    var w1256 = new TextDecoder('windows-1256').decode(uint8);
    if (countArabicChars(w1256) > 0) return w1256;
  } catch (_e2) {}

  return new TextDecoder('utf-8', { fatal: false }).decode(uint8);
}

function cleanSheetMatrix(rawRows) {
  var rows = [];
  var maxCols = 0;
  var rowLimit = Math.min(rawRows.length, MAX_ROWS_PER_SHEET);
  var truncated = rawRows.length > MAX_ROWS_PER_SHEET;

  for (var r = 0; r < rowLimit; r++) {
    var rawRow = rawRows[r];
    if (!Array.isArray(rawRow)) {
      rows.push(['']);
      continue;
    }
    var colLimit = Math.min(rawRow.length, MAX_COLS_PER_SHEET);
    if (rawRow.length > MAX_COLS_PER_SHEET) truncated = true;

    var lastNonEmpty = -1;
    var cleanedRow = [];
    for (var c = 0; c < colLimit; c++) {
      var val = rawRow[c];
      var str = val === null || val === undefined
        ? ''
        : String(val).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim();
      cleanedRow.push(str);
      if (str !== '') lastNonEmpty = c;
    }
    if (lastNonEmpty >= 0) {
      maxCols = Math.max(maxCols, lastNonEmpty + 1);
    }
    rows.push(cleanedRow);
  }

  while (rows.length > 1) {
    var lastR = rows[rows.length - 1];
    var hasVal = lastR.some(function (cell) { return cell !== ''; });
    if (hasVal) break;
    rows.pop();
  }

  maxCols = Math.max(1, maxCols);
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].length > maxCols) {
      rows[i].length = maxCols;
    } else {
      while (rows[i].length < maxCols) rows[i].push('');
    }
  }

  return {
    rows: rows,
    colCount: maxCols,
    truncated: truncated
  };
}

async function parseSpreadsheetWorkbook(file) {
  var name = file.name || 'spreadsheet.xlsx';
  var ext = getExtension(name);
  var supported = { xlsx: 1, xls: 1, ods: 1, csv: 1, tsv: 1 };
  if (!supported[ext]) {
    var uErr = new Error('UNSUPPORTED');
    uErr.code = 'UNSUPPORTED';
    throw uErr;
  }

  var buf = await file.arrayBuffer();
  var uint8 = new Uint8Array(buf);
  if (!uint8.length) {
    var eErr = new Error('EMPTY');
    eErr.code = 'EMPTY';
    throw eErr;
  }

  if (checkEncryptedOffice(uint8)) {
    var encErr = new Error('ENCRYPTED');
    encErr.code = 'ENCRYPTED';
    throw encErr;
  }

  if ((ext === 'xlsx' || ext === 'ods') && !hasZipSignature(uint8)) {
    var cErr1 = new Error('CORRUPT');
    cErr1.code = 'CORRUPT';
    throw cErr1;
  }
  if (ext === 'xls' && !hasOle2Signature(uint8) && !hasZipSignature(uint8) && !looksLikeXmlStart(uint8)) {
    var cErr2 = new Error('CORRUPT');
    cErr2.code = 'CORRUPT';
    throw cErr2;
  }
  if ((ext === 'csv' || ext === 'tsv') && looksBinaryBuffer(uint8)) {
    var cErr3 = new Error('CORRUPT');
    cErr3.code = 'CORRUPT';
    throw cErr3;
  }

  var workbook;
  try {
    if (ext === 'csv' || ext === 'tsv') {
      var decoded = decodeDelimitedSmart(uint8);
      workbook = XLSX.read(decoded, {
        type: 'string',
        FS: ext === 'tsv' ? '\t' : undefined,
        cellDates: true,
        cellNF: true
      });
    } else {
      workbook = XLSX.read(uint8, {
        type: 'array',
        cellDates: true,
        cellNF: true
      });
    }
  } catch (readErr) {
    var msgTxt = String((readErr && readErr.message) || '');
    if (/password|encrypt|protected/i.test(msgTxt)) {
      var pErr = new Error('ENCRYPTED');
      pErr.code = 'ENCRYPTED';
      throw pErr;
    }
    var rErr = new Error('CORRUPT');
    rErr.code = 'CORRUPT';
    throw rErr;
  }

  if (!workbook || !Array.isArray(workbook.SheetNames) || !workbook.SheetNames.length) {
    var nErr = new Error('EMPTY');
    nErr.code = 'EMPTY';
    throw nErr;
  }

  var sheets = [];
  var anyTruncated = false;

  for (var i = 0; i < workbook.SheetNames.length; i++) {
    var shName = String(workbook.SheetNames[i] || ('Sheet ' + (i + 1)));
    var ws = workbook.Sheets[shName];
    if (!ws || ws['!type'] === 'chart') continue;

    var aoa = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      raw: false,
      defval: ''
    });

    var hasAnyData = false;
    for (var r = 0; r < aoa.length && !hasAnyData; r++) {
      if (Array.isArray(aoa[r])) {
        for (var c = 0; c < aoa[r].length; c++) {
          if (String(aoa[r][c] || '').trim() !== '') {
            hasAnyData = true;
            break;
          }
        }
      }
    }
    if (!hasAnyData && workbook.SheetNames.length > 1) continue;

    var cleaned = cleanSheetMatrix(aoa);
    if (cleaned.truncated) anyTruncated = true;

    sheets.push({
      name: (ext === 'csv' || ext === 'tsv') ? sanitizeFilename(name, shName) : shName,
      rows: cleaned.rows,
      colCount: cleaned.colCount
    });

    if (i % 3 === 2) await yieldToUi();
  }

  if (!sheets.length) {
    var emptyErr = new Error('EMPTY');
    emptyErr.code = 'EMPTY';
    throw emptyErr;
  }

  return {
    name: name,
    ext: ext,
    size: file.size || uint8.length,
    sheets: sheets,
    truncated: anyTruncated
  };
}

/* ----- Numeric & Cell Comparison Helpers ----- */
function normalizeArabicDigits(str) {
  var out = '';
  for (var i = 0; i < str.length; i++) {
    var code = str.charCodeAt(i);
    if (code >= 0x0660 && code <= 0x0669) {
      out += String(code - 0x0660);
    } else if (code >= 0x06F0 && code <= 0x06F9) {
      out += String(code - 0x06F0);
    } else if (str[i] === '\u066B') {
      out += '.';
    } else if (str[i] === '\u066C') {
      out += ',';
    } else if (str[i] === '\u2212') {
      out += '-';
    } else {
      out += str[i];
    }
  }
  return out;
}

function parseNumericValue(raw) {
  var s = normalizeArabicDigits(String(raw || '').trim());
  if (!s) return null;

  var isParenNeg = false;
  if (s.charAt(0) === '(' && s.charAt(s.length - 1) === ')') {
    isParenNeg = true;
    s = s.slice(1, -1).trim();
  }

  var hasPercent = s.indexOf('%') !== -1;
  // Strip currency signs & whitespace around numbers safely
  s = s.replace(/[$€£¥₹%]/g, '')
    .replace(/\b(USD|EUR|GBP|SAR|AED|EGP|KWD|QAR|BHD|OMR|JOD|MAD)\b/gi, '')
    .replace(/(\u0631\.\u0633|\u062C\.\u0645|\u062F\.\u0625|\u0631\.\u0642|\u062F\.\u0643)/g, '')
    .replace(/[\s\u00A0]/g, '');

  // Reject dates or alphanumeric codes like 2026-04-01 or 12-34-56 or SKU123
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s)) {
    return null;
  }

  var clean = s.replace(/,/g, '');
  var num = Number(clean);
  if (!isFinite(num)) return null;
  if (isParenNeg) num = -Math.abs(num);
  return { value: num, isPercent: hasPercent };
}

function formatNumericDelta(delta, isPercent) {
  var rounded = Number(delta.toFixed(6));
  if (rounded === 0 || Object.is(rounded, -0)) return '';
  var sign = rounded > 0 ? '+' : '-';
  var absVal = Math.abs(rounded);
  var txt = absVal.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return sign + txt + (isPercent ? '%' : '');
}

function normalizeCellString(raw, cfg) {
  var s = String(raw === null || raw === undefined ? '' : raw);
  if (cfg.ignoreWhitespace) {
    s = s.trim().replace(/\s+/g, ' ');
  } else {
    s = s.trim();
  }
  if (cfg.ignoreCase) {
    s = s.toLowerCase();
  }
  return s;
}

function compareCellPair(rawA, rawB, cfg) {
  var aStr = String(rawA === null || rawA === undefined ? '' : rawA).trim();
  var bStr = String(rawB === null || rawB === undefined ? '' : rawB).trim();

  var numA = parseNumericValue(aStr);
  var numB = parseNumericValue(bStr);

  if (numA !== null && numB !== null && numA.isPercent === numB.isPercent) {
    var rawDiff = numB.value - numA.value;
    var tol = cfg.ignoreDecimalTol ? 0.001 : 0;
    if (Math.abs(rawDiff) <= tol || (rawDiff === 0)) {
      return { status: 'equal', oldText: aStr, newText: bStr, deltaNum: 0, deltaText: '', isNum: true };
    }
    return {
      status: 'modified',
      oldText: aStr,
      newText: bStr,
      deltaNum: rawDiff,
      deltaText: formatNumericDelta(rawDiff, numA.isPercent),
      isNum: true
    };
  }

  var normA = normalizeCellString(aStr, cfg);
  var normB = normalizeCellString(bStr, cfg);

  if (normA === normB) {
    return { status: 'equal', oldText: aStr, newText: bStr, deltaNum: 0, deltaText: '', isNum: numA !== null || numB !== null };
  }

  return {
    status: 'modified',
    oldText: aStr,
    newText: bStr,
    deltaNum: 0,
    deltaText: '',
    isNum: false
  };
}

function buildCombinedHeaders(origSheet, modSheet, useFirstRowHeader) {
  var colCount = Math.max(origSheet ? origSheet.colCount : 0, modSheet ? modSheet.colCount : 0, 1);
  var origRow0 = (useFirstRowHeader && origSheet && origSheet.rows.length) ? origSheet.rows[0] : [];
  var modRow0 = (useFirstRowHeader && modSheet && modSheet.rows.length) ? modSheet.rows[0] : [];
  var colWord = t('pce_col_word', isAr() ? 'عمود ' : 'Col ');
  var headers = [];
  for (var c = 0; c < colCount; c++) {
    var letter = excelColLetter(c);
    var hA = String(origRow0[c] || '').trim();
    var hB = String(modRow0[c] || '').trim();
    var label = hA || hB;
    if (hA && hB && hA !== hB) {
      label = hA + ' / ' + hB;
    }
    headers.push({
      index: c,
      letter: letter,
      title: label || (colWord + letter),
      optionLabel: label ? (letter + ' · ' + label.slice(0, 32)) : (colWord + letter)
    });
  }
  return headers;
}

function detectDefaultKeyCol(headers) {
  if (!headers || !headers.length) return 0;
  var rx = /\b(id|sku|code|key|ref|invoice|order|no|email|serial|item)\b|(\u0631\u0642\u0645|\u0643\u0648\u062F|\u0645\u0639\u0631\u0641|\u0627\u0644\u0635\u0646\u0641|\u0627\u0644\u0645\u0646\u062A\u062C|\u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629|\u0627\u0644\u0628\u0631\u064A\u062F)/i;
  for (var i = 0; i < headers.length; i++) {
    if (rx.test(headers[i].title)) return i;
  }
  return 0;
}

function makeUniqueRowKey(rawCell, occMap, cfg) {
  var base = String(rawCell === null || rawCell === undefined ? '' : rawCell).trim();
  if (cfg.ignoreWhitespace) base = base.replace(/\s+/g, ' ');
  if (cfg.ignoreCase) base = base.toLowerCase();
  var keyBase = base === '' ? '__EMPTY_ROW_KEY__' : base;
  var occ = (occMap[keyBase] || 0) + 1;
  occMap[keyBase] = occ;
  return keyBase + '\u0000' + occ;
}

function buildSpreadsheetDiff(origSheet, modSheet, cfg) {
  var startIdx = cfg.firstRowHeader ? 1 : 0;
  var origData = origSheet.rows.slice(startIdx);
  var modData = modSheet.rows.slice(startIdx);

  var headers = buildCombinedHeaders(origSheet, modSheet, cfg.firstRowHeader);
  var colCount = headers.length;
  var keyIdx = Math.max(0, Math.min(cfg.keyColIdx || 0, colCount - 1));

  var paired = []; // { origRowIdx1, modRowIdx1, origCells, modCells }

  if (cfg.matchMode === 'key') {
    var origOcc = Object.create(null);
    var modOcc = Object.create(null);
    var origEntries = [];
    var modEntries = [];
    var origByKey = new Map();
    var modByKey = new Map();

    for (var i = 0; i < origData.length; i++) {
      var oKey = makeUniqueRowKey(origData[i][keyIdx], origOcc, cfg);
      var oEntry = { idx: i, rowNum1: i + startIdx + 1, cells: origData[i], key: oKey, matched: false };
      origEntries.push(oEntry);
      origByKey.set(oKey, oEntry);
    }

    for (var j = 0; j < modData.length; j++) {
      var mKey = makeUniqueRowKey(modData[j][keyIdx], modOcc, cfg);
      var mEntry = { idx: j, rowNum1: j + startIdx + 1, cells: modData[j], key: mKey, matched: false };
      modEntries.push(mEntry);
      modByKey.set(mKey, mEntry);
    }

    // Interleave unmatched removed rows near their neighbors while preserving Modified order
    var origCursor = 0;
    for (var m = 0; m < modEntries.length; m++) {
      var modE = modEntries[m];
      var matchOrig = origByKey.get(modE.key);
      if (matchOrig) {
        while (origCursor < matchOrig.idx) {
          var pendingOrig = origEntries[origCursor];
          if (!pendingOrig.matched && !modByKey.has(pendingOrig.key)) {
            pendingOrig.matched = true;
            paired.push({ origRowNum: pendingOrig.rowNum1, modRowNum: null, origCells: pendingOrig.cells, modCells: null });
          }
          origCursor++;
        }
        if (origCursor === matchOrig.idx) origCursor++;
        matchOrig.matched = true;
        modE.matched = true;
        paired.push({ origRowNum: matchOrig.rowNum1, modRowNum: modE.rowNum1, origCells: matchOrig.cells, modCells: modE.cells });
      } else {
        modE.matched = true;
        paired.push({ origRowNum: null, modRowNum: modE.rowNum1, origCells: null, modCells: modE.cells });
      }
    }

    for (var r = 0; r < origEntries.length; r++) {
      if (!origEntries[r].matched) {
        paired.push({ origRowNum: origEntries[r].rowNum1, modRowNum: null, origCells: origEntries[r].cells, modCells: null });
      }
    }
  } else {
    var maxLen = Math.max(origData.length, modData.length);
    for (var idx = 0; idx < maxLen; idx++) {
      var oRow = idx < origData.length ? origData[idx] : null;
      var mRow = idx < modData.length ? modData[idx] : null;
      paired.push({
        origRowNum: oRow ? (idx + startIdx + 1) : null,
        modRowNum: mRow ? (idx + startIdx + 1) : null,
        origCells: oRow,
        modCells: mRow
      });
    }
  }

  var rows = [];
  var changes = [];
  var addedRows = 0;
  var removedRows = 0;
  var modifiedCells = 0;
  var equalCells = 0;
  var totalCells = 0;
  var changeSeq = 0;
  var allTextChunks = [];

  for (var h = 0; h < headers.length; h++) {
    allTextChunks.push(headers[h].title);
  }

  for (var p = 0; p < paired.length; p++) {
    var pair = paired[p];
    var cells = [];
    var rowStatus = 'equal';
    var hasCellChange = false;

    if (!pair.origCells && pair.modCells) {
      rowStatus = 'added';
      addedRows++;
    } else if (pair.origCells && !pair.modCells) {
      rowStatus = 'removed';
      removedRows++;
    }

    for (var c = 0; c < colCount; c++) {
      var rawA = pair.origCells ? (pair.origCells[c] || '') : '';
      var rawB = pair.modCells ? (pair.modCells[c] || '') : '';
      if (allTextChunks.length < 180) {
        if (rawA) allTextChunks.push(rawA);
        if (rawB) allTextChunks.push(rawB);
      }
      totalCells++;

      if (rowStatus === 'added') {
        cells.push({
          status: 'added',
          oldText: '',
          newText: String(rawB).trim(),
          deltaNum: 0,
          deltaText: '',
          isNum: parseNumericValue(rawB) !== null
        });
      } else if (rowStatus === 'removed') {
        cells.push({
          status: 'removed',
          oldText: String(rawA).trim(),
          newText: '',
          deltaNum: 0,
          deltaText: '',
          isNum: parseNumericValue(rawA) !== null
        });
      } else {
        var cmp = compareCellPair(rawA, rawB, cfg);
        cells.push(cmp);
        if (cmp.status === 'modified') {
          hasCellChange = true;
          modifiedCells++;
        } else {
          equalCells++;
        }
      }
    }

    if (rowStatus === 'equal' && hasCellChange) {
      rowStatus = 'modified';
    }

    var rowObj = {
      status: rowStatus,
      origRowNum: pair.origRowNum,
      modRowNum: pair.modRowNum,
      cells: cells,
      changeIdx: null
    };

    if (rowStatus !== 'equal') {
      rowObj.changeIdx = changeSeq++;
      changes.push(rowObj);
    }

    rows.push(rowObj);
  }

  var similarityPct = totalCells > 0 ? Math.round((equalCells / totalCells) * 100) : 100;
  if (changes.length > 0 && similarityPct === 100) similarityPct = 99;

  return {
    headers: headers,
    colCount: colCount,
    keyIdx: keyIdx,
    rows: rows,
    changes: changes,
    sampleText: allTextChunks.join(' '),
    stats: {
      addedRows: addedRows,
      removedRows: removedRows,
      modifiedCells: modifiedCells,
      similarityPct: similarityPct,
      origDataRows: origData.length,
      modDataRows: modData.length
    }
  };
}

/* ----- Sample Spreadsheet Generator (.xlsx via SheetJS) ----- */
function createSampleWorkbookFile(filename, lang, isModified) {
  var wb = XLSX.utils.book_new();
  var sheet1Data;
  var sheet2Data;
  var sh1Name;
  var sh2Name;

  if (lang === 'ar') {
    sh1Name = 'الأسعار والمخزون';
    sh2Name = 'ملخص المستودع';
    sheet1Data = isModified
      ? [
          ['رمز الصنف', 'اسم المنتج', 'الفئة', 'الكمية', 'سعر الوحدة (ر.س)', 'الحالة'],
          ['SKU-101', 'شاشة مكتبية 27 بوصة 4K', 'شاشات', 42, 1385, 'متوفر'],
          ['SKU-103', 'ماوس لاسلكي مريح', 'ملحقات', 85, 115, 'متوفر'],
          ['SKU-102', 'لوحة مفاتيح ميكانيكية لاسلكية', 'ملحقات', 24, 340, 'مخزون منخفض'],
          ['SKU-105', 'محور USB-C بـ 8 منافذ', 'توصيلات', 58, 195, 'متوفر'],
          ['SKU-106', 'قاعدة حاسب محمول ألمنيوم', 'ملحقات', 30, 145, 'جديد']
        ]
      : [
          ['رمز الصنف', 'اسم المنتج', 'الفئة', 'الكمية', 'سعر الوحدة (ر.س)', 'الحالة'],
          ['SKU-101', 'شاشة مكتبية 27 بوصة', 'شاشات', 42, 1350, 'متوفر'],
          ['SKU-102', 'لوحة مفاتيح ميكانيكية', 'ملحقات', 39, 320, 'متوفر'],
          ['SKU-103', 'ماوس لاسلكي مريح', 'ملحقات', 85, 115, 'متوفر'],
          ['SKU-104', 'سماعة رأس عازلة للضوضاء', 'صوتيات', 14, 490, 'قريب النفاد'],
          ['SKU-105', 'محور USB-C بـ 8 منافذ', 'توصيلات', 50, 195, 'متوفر']
        ];
    sheet2Data = isModified
      ? [
          ['المستودع', 'عدد الأصناف', 'القيمة الإجمالية'],
          ['الرياض الرئيسي', 239, 148900],
          ['جدة الغربي', 118, 76400]
        ]
      : [
          ['المستودع', 'عدد الأصناف', 'القيمة الإجمالية'],
          ['الرياض الرئيسي', 230, 142500],
          ['جدة الغربي', 118, 76400]
        ];
  } else {
    sh1Name = 'Price & Stock';
    sh2Name = 'Warehouse Summary';
    sheet1Data = isModified
      ? [
          ['Product SKU', 'Item Name', 'Category', 'Qty', 'Unit Price ($)', 'Status'],
          ['SKU-101', '27-inch 4K Office Monitor', 'Displays', 42, 385, 'In Stock'],
          ['SKU-103', 'Ergonomic Wireless Mouse', 'Accessories', 85, 34.50, 'In Stock'],
          ['SKU-102', 'Mechanical Wireless Keyboard', 'Accessories', 24, 98, 'Low Stock'],
          ['SKU-105', 'USB-C 8-in-1 Hub', 'Adapters', 58, 52, 'In Stock'],
          ['SKU-106', 'Aluminum Laptop Stand', 'Accessories', 30, 44, 'New Arrival']
        ]
      : [
          ['Product SKU', 'Item Name', 'Category', 'Qty', 'Unit Price ($)', 'Status'],
          ['SKU-101', '27-inch Office Monitor', 'Displays', 42, 350, 'In Stock'],
          ['SKU-102', 'Mechanical Keyboard', 'Accessories', 39, 89, 'In Stock'],
          ['SKU-103', 'Ergonomic Wireless Mouse', 'Accessories', 85, 34.50, 'In Stock'],
          ['SKU-104', 'Noise-Canceling Headset', 'Audio', 14, 149, 'Clearance'],
          ['SKU-105', 'USB-C 8-in-1 Hub', 'Adapters', 50, 52, 'In Stock']
        ];
    sheet2Data = isModified
      ? [
          ['Warehouse', 'Total Units', 'Inventory Value ($)'],
          ['Austin Hub', 239, 44890],
          ['Newark Depot', 118, 22400]
        ]
      : [
          ['Warehouse', 'Total Units', 'Inventory Value ($)'],
          ['Austin Hub', 230, 41250],
          ['Newark Depot', 118, 22400]
        ];
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet1Data), sh1Name);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet2Data), sh2Name);

  var bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new File([bytes], filename, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

/* ----- Report Exporters (.xlsx, .pdf Canvas-to-PDF, .csv, .html, Summary Text) ----- */
function getStatusLabel(status) {
  if (status === 'added') return t('pce_status_added', isAr() ? 'مضاف' : 'Added');
  if (status === 'removed') return t('pce_status_removed', isAr() ? 'محذوف' : 'Removed');
  if (status === 'modified') return t('pce_status_modified', isAr() ? 'معدّل' : 'Modified');
  return t('pce_status_equal', isAr() ? 'متطابق' : 'Match');
}

function formatCellDiffPlain(cell) {
  if (cell.status === 'modified') {
    var base = (cell.oldText || '—') + ' -> ' + (cell.newText || '—');
    return cell.deltaText ? (base + ' (' + cell.deltaText + ')') : base;
  }
  if (cell.status === 'added') return cell.newText;
  if (cell.status === 'removed') return cell.oldText;
  return cell.newText || cell.oldText;
}

function generateXlsxDiffReport(origMeta, modMeta, diff, cfg) {
  var wb = XLSX.utils.book_new();
  var summarySheet = [
    [t('pce_report_title', isAr() ? 'تقرير مقارنة جداول Excel و CSV' : 'Excel & CSV Comparison Diff Report')],
    [t('pcw_orig_lbl', isAr() ? 'الأصلي' : 'Original'), origMeta.name + ' (' + cfg.origSheetName + ')'],
    [t('pcw_mod_lbl', isAr() ? 'المعدّل' : 'Modified'), modMeta.name + ' (' + cfg.modSheetName + ')'],
    ['', ''],
    [t('pce_stat_added', isAr() ? 'الصفوف المضافة' : 'Added Rows'), diff.stats.addedRows],
    [t('pce_stat_removed', isAr() ? 'الصفوف المحذوفة' : 'Removed Rows'), diff.stats.removedRows],
    [t('pce_stat_modified', isAr() ? 'الخلايا المعدّلة' : 'Modified Cells'), diff.stats.modifiedCells],
    [t('pcw_stat_similarity', isAr() ? 'نسبة التطابق' : 'Similarity'), diff.stats.similarityPct + '%']
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summarySheet), 'Summary');

  var hdrRow = [
    t('pce_col_status', isAr() ? 'الحالة' : 'Status'),
    t('pce_col_orig_row', isAr() ? 'صف الأصلي' : 'Orig Row'),
    t('pce_col_mod_row', isAr() ? 'صف المعدّل' : 'Mod Row')
  ];
  for (var h = 0; h < diff.headers.length; h++) {
    hdrRow.push(diff.headers[h].title);
  }

  var diffAoa = [hdrRow];
  var rows = cfg.filter === 'changes'
    ? diff.rows.filter(function (r) { return r.status !== 'equal'; })
    : diff.rows;

  for (var r = 0; r < rows.length; r++) {
    var row = rows[r];
    var out = [
      getStatusLabel(row.status),
      row.origRowNum !== null ? row.origRowNum : '',
      row.modRowNum !== null ? row.modRowNum : ''
    ];
    for (var c = 0; c < row.cells.length; c++) {
      out.push(formatCellDiffPlain(row.cells[c]));
    }
    diffAoa.push(out);
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(diffAoa), 'Comparison Diff');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}

function csvQuote(val) {
  var s = String(val === null || val === undefined ? '' : val);
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function generateCsvDiffReport(diff, cfg) {
  var hdrRow = [
    t('pce_col_status', isAr() ? 'الحالة' : 'Status'),
    t('pce_col_orig_row', isAr() ? 'صف الأصلي' : 'Orig Row'),
    t('pce_col_mod_row', isAr() ? 'صف المعدّل' : 'Mod Row')
  ];
  for (var h = 0; h < diff.headers.length; h++) {
    hdrRow.push(diff.headers[h].title);
  }
  var lines = [hdrRow.map(csvQuote).join(',')];

  var rows = cfg.filter === 'changes'
    ? diff.rows.filter(function (r) { return r.status !== 'equal'; })
    : diff.rows;

  for (var r = 0; r < rows.length; r++) {
    var row = rows[r];
    var cells = [
      getStatusLabel(row.status),
      row.origRowNum !== null ? row.origRowNum : '',
      row.modRowNum !== null ? row.modRowNum : ''
    ];
    for (var c = 0; c < row.cells.length; c++) {
      cells.push(formatCellDiffPlain(row.cells[c]));
    }
    lines.push(cells.map(csvQuote).join(','));
  }

  return '\uFEFF' + lines.join('\r\n');
}

function generateHtmlDiffReport(origMeta, modMeta, diff, cfg) {
  var dirAttr = detectTableDir(diff.sampleText, cfg.direction);
  var rows = cfg.filter === 'changes'
    ? diff.rows.filter(function (r) { return r.status !== 'equal'; })
    : diff.rows;

  var thHtml = '<th>#</th><th>' + escapeHtml(t('pce_col_status', 'Status')) + '</th>';
  for (var h = 0; h < diff.headers.length; h++) {
    thHtml += '<th>' + escapeHtml(diff.headers[h].title) + '</th>';
  }

  var trChunks = [];
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r];
    var rowNumTxt = (row.origRowNum || '—') + ' / ' + (row.modRowNum || '—');
    var tdHtml = '<td class="rnum">' + escapeHtml(rowNumTxt) + '</td>' +
      '<td><span class="pill pill-' + escapeHtml(row.status) + '">' + escapeHtml(getStatusLabel(row.status)) + '</span></td>';

    for (var c = 0; c < row.cells.length; c++) {
      var cell = row.cells[c];
      if (cell.status === 'modified') {
        var deltaHtml = cell.deltaText
          ? ' <span class="delta ' + (cell.deltaNum > 0 ? 'pos' : 'neg') + '">' + escapeHtml(cell.deltaText) + '</span>'
          : '';
        tdHtml += '<td class="c-mod"><del>' + escapeHtml(cell.oldText || '—') + '</del> &rarr; <ins>' + escapeHtml(cell.newText || '—') + '</ins>' + deltaHtml + '</td>';
      } else {
        tdHtml += '<td>' + escapeHtml(cell.newText || cell.oldText) + '</td>';
      }
    }
    trChunks.push('<tr class="r-' + escapeHtml(row.status) + '">' + tdHtml + '</tr>');
  }

  var titleTxt = t('pce_report_title', 'Excel & CSV Comparison Diff Report');
  return '<!DOCTYPE html>\n<html lang="' + escapeHtml(getLang()) + '" dir="' + dirAttr + '">\n<head>\n<meta charset="UTF-8">\n<title>' +
    escapeHtml(titleTxt) + '</title>\n<style>\n' +
    'body{font-family:"Cairo",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;max-width:1180px;margin:24px auto;padding:0 16px;color:#0f172a;background:#f8fafc;line-height:1.5}\n' +
    '.head{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;margin-bottom:14px}\n' +
    'h1{margin:0 0 6px;font-size:20px}\n.meta{color:#475569;font-size:13px}\n' +
    '.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0 16px}\n' +
    '.stat{padding:10px 12px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;text-align:center}\n' +
    '.stat strong{display:block;font-size:20px}\n.stat.add{background:#ecfdf5;border-color:#6ee7b7;color:#065f46}\n' +
    '.stat.rem{background:#fef2f2;border-color:#fca5a5;color:#991b1b}\n.stat.mod{background:#fffbeb;border-color:#fcd34d;color:#92400e}\n' +
    '.stat.sim{background:#eff6ff;border-color:#93c5fd;color:#1e40af}\n' +
    '.tbl-wrap{background:#fff;border:1px solid #cbd5e1;border-radius:10px;overflow:auto}\n' +
    'table{width:100%;border-collapse:collapse;font-size:12.5px}\n' +
    'th,td{border:1px solid #cbd5e1;padding:7px 9px;text-align:start;vertical-align:middle}\n' +
    'th{background:#f1f5f9;font-weight:800}\n.rnum{background:#f8fafc;color:#475569;text-align:center;font-weight:700}\n' +
    '.r-added td{background:#ecfdf5}\n.r-removed td{background:#fef2f2;color:#991b1b;text-decoration:line-through}\n' +
    '.r-modified td.c-mod{background:#fffbeb}\n' +
    '.pill{display:inline-block;padding:2px 7px;border-radius:5px;font-size:11px;font-weight:800}\n' +
    '.pill-added{background:#d1fae5;color:#065f46}\n.pill-removed{background:#fee2e2;color:#991b1b}\n' +
    '.pill-modified{background:#fef3c7;color:#92400e}\n.pill-equal{background:#f1f5f9;color:#475569}\n' +
    'del{background:#fee2e2;color:#991b1b;text-decoration:line-through;padding:0 3px;border-radius:3px}\n' +
    'ins{background:#d1fae5;color:#065f46;text-decoration:none;font-weight:700;padding:0 3px;border-radius:3px}\n' +
    '.delta{display:inline-block;margin-inline-start:4px;padding:1px 5px;border-radius:4px;font-size:11px;font-weight:800;direction:ltr}\n' +
    '.delta.pos{background:#d1fae5;color:#065f46}\n.delta.neg{background:#fee2e2;color:#991b1b}\n' +
    '@media print{body{background:#fff;margin:0;max-width:100%}}\n</style>\n</head>\n<body>\n' +
    '<div class="head"><h1>' + escapeHtml(titleTxt) + '</h1>' +
    '<div class="meta">' + escapeHtml(origMeta.name + ' [' + cfg.origSheetName + ']  ->  ' + modMeta.name + ' [' + cfg.modSheetName + ']') + '</div></div>\n' +
    '<div class="stats">' +
    '<div class="stat add"><strong>' + diff.stats.addedRows + '</strong>' + escapeHtml(t('pce_stat_added', 'Added Rows')) + '</div>' +
    '<div class="stat rem"><strong>' + diff.stats.removedRows + '</strong>' + escapeHtml(t('pce_stat_removed', 'Removed Rows')) + '</div>' +
    '<div class="stat mod"><strong>' + diff.stats.modifiedCells + '</strong>' + escapeHtml(t('pce_stat_modified', 'Modified Cells')) + '</div>' +
    '<div class="stat sim"><strong>' + diff.stats.similarityPct + '%</strong>' + escapeHtml(t('pcw_stat_similarity', 'Similarity')) + '</div>' +
    '</div>\n<div class="tbl-wrap"><table><thead><tr>' + thHtml + '</tr></thead><tbody>' +
    (trChunks.length ? trChunks.join('') : '<tr><td colspan="' + (diff.colCount + 2) + '">' + escapeHtml(t('pce_identical_msg', 'Both spreadsheets match cleanly under the current rules.')) + '</td></tr>') +
    '</tbody></table></div>\n</body>\n</html>';
}

function generateTextDiffSummary(origMeta, modMeta, diff, cfg) {
  var sep = '============================================================';
  var lines = [
    sep,
    t('pce_report_title', 'Excel & CSV Comparison Diff Report'),
    sep,
    t('pcw_orig_lbl', 'Original') + ': ' + origMeta.name + ' (' + cfg.origSheetName + ')',
    t('pcw_mod_lbl', 'Modified') + ': ' + modMeta.name + ' (' + cfg.modSheetName + ')',
    '',
    '  • ' + t('pce_stat_added', 'Added Rows') + ': ' + diff.stats.addedRows,
    '  • ' + t('pce_stat_removed', 'Removed Rows') + ': ' + diff.stats.removedRows,
    '  • ' + t('pce_stat_modified', 'Modified Cells') + ': ' + diff.stats.modifiedCells,
    '  • ' + t('pcw_stat_similarity', 'Similarity') + ': ' + diff.stats.similarityPct + '%',
    ''
  ];

  var rows = cfg.filter === 'changes'
    ? diff.rows.filter(function (r) { return r.status !== 'equal'; })
    : diff.rows;

  var limit = Math.min(rows.length, 400);
  for (var r = 0; r < limit; r++) {
    var row = rows[r];
    var rowTag = '[' + getStatusLabel(row.status).toUpperCase() + ']';
    var rn = (row.origRowNum || '—') + '/' + (row.modRowNum || '—');
    var rowSummary = row.cells.map(function (c, ci) {
      var h = diff.headers[ci] ? diff.headers[ci].title : excelColLetter(ci);
      return h + ': ' + formatCellDiffPlain(c);
    }).join(' | ');
    lines.push(rowTag + ' #' + rn + ' -> ' + rowSummary);
  }
  if (rows.length > limit) {
    lines.push('... (' + (rows.length - limit) + ' more rows)');
  }
  return lines.join('\r\n');
}

function wrapCanvasLines(ctx, text, maxW) {
  var s = String(text || '').trim();
  if (!s) return ['—'];
  var words = s.split(/\s+/);
  var out = [];
  var cur = '';
  for (var i = 0; i < words.length; i++) {
    var cand = cur ? (cur + ' ' + words[i]) : words[i];
    if (ctx.measureText(cand).width <= maxW) {
      cur = cand;
    } else {
      if (cur) out.push(cur);
      cur = words[i];
      if (out.length >= 2) break;
    }
  }
  if (cur && out.length < 3) out.push(cur);
  if (out.length > 2) out.length = 2;
  return out;
}

function canvasRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function generatePdfDiffReport(origMeta, modMeta, diff, cfg) {
  var pdfDoc = await PDFDocument.create();
  // High-DPI A4 Landscape (1587 x 1123 px -> 841.89 x 595.28 pt)
  var W = 1587;
  var H = 1123;
  var PT_W = 841.89;
  var PT_H = 595.28;
  var MARGIN = 54;
  var dir = detectTableDir(diff.sampleText, cfg.direction);
  var isRtl = dir === 'rtl';

  var maxPdfCols = Math.min(diff.headers.length, 9);
  var rows = cfg.filter === 'changes'
    ? diff.rows.filter(function (r) { return r.status !== 'equal'; })
    : diff.rows;
  var maxPdfRows = Math.min(rows.length, 450);

  var cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  var ctx = cv.getContext('2d');

  try {
    var colSpec = [];
    var contentW = W - MARGIN * 2;
    var rnumW = 76;
    var statusW = 112;
    var dataColW = Math.floor((contentW - rnumW - statusW) / Math.max(1, maxPdfCols));
    colSpec.push({ label: '#', width: rnumW, kind: 'rnum' });
    colSpec.push({ label: t('pce_col_status', 'Status'), width: statusW, kind: 'status' });
    for (var hc = 0; hc < maxPdfCols; hc++) {
      colSpec.push({ label: diff.headers[hc].title, width: dataColW, kind: 'data', idx: hc });
    }
    if (isRtl) colSpec.reverse();

    var pageIdx = 0;
    var rowCursor = 0;

    while (pageIdx === 0 || rowCursor < maxPdfRows) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.direction = dir;
      ctx.textBaseline = 'middle';

      var y = MARGIN;
      if (pageIdx === 0) {
        ctx.fillStyle = '#0f172a';
        ctx.font = '800 26px "Cairo", system-ui, sans-serif';
        ctx.textAlign = isRtl ? 'right' : 'left';
        ctx.fillText(t('pce_report_title', 'Excel & CSV Comparison Diff Report'), isRtl ? (W - MARGIN) : MARGIN, y + 18);
        y += 44;

        ctx.fillStyle = '#475569';
        ctx.font = '600 15px "Cairo", system-ui, sans-serif';
        ctx.fillText(
          origMeta.name + ' (' + cfg.origSheetName + ')   ->   ' + modMeta.name + ' (' + cfg.modSheetName + ')',
          isRtl ? (W - MARGIN) : MARGIN,
          y + 10
        );
        y += 34;

        var cards = [
          { lbl: t('pce_stat_added', 'Added Rows'), val: String(diff.stats.addedRows), bg: '#ecfdf5', bd: '#6ee7b7', fg: '#047857' },
          { lbl: t('pce_stat_removed', 'Removed Rows'), val: String(diff.stats.removedRows), bg: '#fef2f2', bd: '#fca5a5', fg: '#b91c1c' },
          { lbl: t('pce_stat_modified', 'Modified Cells'), val: String(diff.stats.modifiedCells), bg: '#fffbeb', bd: '#fcd34d', fg: '#b45309' },
          { lbl: t('pcw_stat_similarity', 'Similarity'), val: diff.stats.similarityPct + '%', bg: '#eff6ff', bd: '#93c5fd', fg: '#1d4ed8' }
        ];
        var cardGap = 14;
        var cardW = (contentW - cardGap * 3) / 4;
        for (var ci = 0; ci < cards.length; ci++) {
          var cx = MARGIN + ci * (cardW + cardGap);
          canvasRoundRect(ctx, cx, y, cardW, 56, 9);
          ctx.fillStyle = cards[ci].bg;
          ctx.fill();
          ctx.strokeStyle = cards[ci].bd;
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = cards[ci].fg;
          ctx.textAlign = 'center';
          ctx.font = '800 20px "Cairo", system-ui, sans-serif';
          ctx.fillText(cards[ci].val, cx + cardW / 2, y + 20);
          ctx.font = '700 12.5px "Cairo", system-ui, sans-serif';
          ctx.fillText(cards[ci].lbl, cx + cardW / 2, y + 41);
        }
        y += 74;
      }

      // Table Header
      var hdrH = 38;
      ctx.fillStyle = '#eff6ff';
      ctx.fillRect(MARGIN, y, contentW, hdrH);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(MARGIN, y, contentW, hdrH);

      var curX = MARGIN;
      ctx.font = '800 13px "Cairo", system-ui, sans-serif';
      for (var c0 = 0; c0 < colSpec.length; c0++) {
        var sp = colSpec[c0];
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = sp.kind === 'rnum' || sp.kind === 'status' ? 'center' : (isRtl ? 'right' : 'left');
        var tx = sp.kind === 'rnum' || sp.kind === 'status'
          ? (curX + sp.width / 2)
          : (isRtl ? (curX + sp.width - 10) : (curX + 10));
        ctx.fillText(sp.label.slice(0, 26), tx, y + hdrH / 2);
        if (c0 > 0) {
          ctx.beginPath();
          ctx.moveTo(curX, y);
          ctx.lineTo(curX, y + hdrH);
          ctx.stroke();
        }
        curX += sp.width;
      }
      y += hdrH;

      var footerLimitY = H - MARGIN - 34;
      if (maxPdfRows === 0 && pageIdx === 0) {
        ctx.fillStyle = '#ecfdf5';
        ctx.fillRect(MARGIN, y, contentW, 60);
        ctx.strokeStyle = '#6ee7b7';
        ctx.strokeRect(MARGIN, y, contentW, 60);
        ctx.fillStyle = '#047857';
        ctx.textAlign = 'center';
        ctx.font = '700 16px "Cairo", system-ui, sans-serif';
        ctx.fillText(t('pce_identical_msg', 'Both spreadsheets match cleanly under the current rules.'), W / 2, y + 30);
      }

      while (rowCursor < maxPdfRows) {
        var row = rows[rowCursor];
        ctx.font = '600 12.5px "Cairo", system-ui, sans-serif';
        var rowLinesByCol = [];
        var maxLines = 1;
        for (var cc = 0; cc < colSpec.length; cc++) {
          var csp = colSpec[cc];
          var txt = '';
          if (csp.kind === 'rnum') txt = (row.origRowNum || '—') + '/' + (row.modRowNum || '—');
          else if (csp.kind === 'status') txt = getStatusLabel(row.status);
          else txt = formatCellDiffPlain(row.cells[csp.idx]);
          var lines = wrapCanvasLines(ctx, txt, csp.width - 16);
          rowLinesByCol.push(lines);
          if (lines.length > maxLines) maxLines = lines.length;
        }
        var rowH = Math.max(32, maxLines * 17 + 14);
        if (y + rowH > footerLimitY) break;

        var rx = MARGIN;
        for (var rc = 0; rc < colSpec.length; rc++) {
          var rsp = colSpec[rc];
          var cellBg = '#ffffff';
          var cellFg = '#0f172a';
          if (row.status === 'added') {
            cellBg = '#ecfdf5';
            cellFg = '#065f46';
          } else if (row.status === 'removed') {
            cellBg = '#fef2f2';
            cellFg = '#991b1b';
          } else if (row.status === 'modified' && rsp.kind === 'data' && row.cells[rsp.idx].status === 'modified') {
            cellBg = '#fffbeb';
            cellFg = '#92400e';
          } else if (rsp.kind === 'rnum') {
            cellBg = '#f8fafc';
            cellFg = '#475569';
          }

          ctx.fillStyle = cellBg;
          ctx.fillRect(rx, y, rsp.width, rowH);
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 1;
          ctx.strokeRect(rx, y, rsp.width, rowH);

          ctx.fillStyle = cellFg;
          ctx.font = rsp.kind === 'status' ? '800 11.5px "Cairo", system-ui, sans-serif' : '600 12px "Cairo", system-ui, sans-serif';
          ctx.textAlign = rsp.kind === 'rnum' || rsp.kind === 'status' ? 'center' : (isRtl ? 'right' : 'left');
          var cxPos = rsp.kind === 'rnum' || rsp.kind === 'status'
            ? (rx + rsp.width / 2)
            : (isRtl ? (rx + rsp.width - 8) : (rx + 8));

          var cLines = rowLinesByCol[rc];
          var startY = y + (rowH - (cLines.length - 1) * 16) / 2;
          for (var li = 0; li < cLines.length; li++) {
            ctx.fillText(cLines[li], cxPos, startY + li * 16);
          }
          rx += rsp.width;
        }
        y += rowH;
        rowCursor++;
      }

      // Page Footer
      ctx.fillStyle = '#64748b';
      ctx.font = '600 12px "Cairo", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((pageIdx + 1) + '', W / 2, H - 24);

      var pngDataUrl = cv.toDataURL('image/png');
      var pngRes = await fetch(pngDataUrl);
      var pngBuf = await pngRes.arrayBuffer();
      var img = await pdfDoc.embedPng(pngBuf);
      var page = pdfDoc.addPage([PT_W, PT_H]);
      page.drawImage(img, { x: 0, y: 0, width: PT_W, height: PT_H });

      pageIdx++;
      if (rowCursor >= maxPdfRows) break;
      await yieldToUi();
    }

    return await pdfDoc.save();
  } finally {
    zeroCanvas(cv);
  }
}

/* ----- Main Studio Controller ----- */
document.addEventListener('DOMContentLoaded', function () {
  var savedFmt = readStorage(STORAGE_FMT_KEY, 'xlsx');
  if (!/^(xlsx|pdf|csv|html)$/.test(savedFmt)) savedFmt = 'xlsx';

  var state = {
    original: null,
    modified: null,
    origSheetIdx: 0,
    modSheetIdx: 0,
    matchMode: 'key',       // 'key' | 'row'
    keyColIdx: 0,
    firstRowHeader: true,
    ignoreWhitespace: false,
    ignoreCase: false,
    ignoreDecimalTol: false,
    view: 'side',           // 'side' | 'unified'
    filter: 'all',          // 'all' | 'changes'
    direction: 'auto',      // 'auto' | 'rtl' | 'ltr'
    exportFormat: savedFmt, // 'xlsx' | 'pdf' | 'csv' | 'html'
    diff: null,
    activeChangeIdx: -1,
    modalZoom: 1,
    modalNatW: 980,
    busy: false
  };

  var scrollSyncLock = false;
  var sideRowObserver = null;

  // DOM References matching /pages/tools/pdf-compare-excel.html
  var inpOrig = document.getElementById('pceInputOrig');
  var inpMod = document.getElementById('pceInputMod');
  var dropStage = document.getElementById('pceStageDrop');
  var dualDrop = document.getElementById('pceDualDrop');
  var dropOrigCard = document.getElementById('pceDropOrigCard');
  var dropModCard = document.getElementById('pceDropModCard');
  var origDropStatus = document.getElementById('pceOrigDropStatus');
  var modDropStatus = document.getElementById('pceModDropStatus');

  var noticeBanner = document.getElementById('pceNoticeBanner');
  var noticeBody = document.getElementById('pceNoticeBody');
  var btnCloseNotice = document.getElementById('btnPceCloseNotice');
  var stageProgress = document.getElementById('pceStageProgress');
  var stageProgText = document.getElementById('pceStageProgText');
  var stageProgFill = document.getElementById('pceStageProgFill');

  var statsBar = document.getElementById('pceStatsBar');
  var statAdded = document.getElementById('pceStatAdded');
  var statRemoved = document.getElementById('pceStatRemoved');
  var statModified = document.getElementById('pceStatModified');
  var statSim = document.getElementById('pceStatSim');
  var metaStats = document.getElementById('pceMetaStats');

  var compareStage = document.getElementById('pceCompareStage');
  var sideWrap = document.getElementById('pceSideWrap');
  var headOrigName = document.getElementById('pceHeadOrigName');
  var headModName = document.getElementById('pceHeadModName');
  var paneLeft = document.getElementById('pcePaneLeft');
  var paneRight = document.getElementById('pcePaneRight');
  var unifiedWrap = document.getElementById('pceUnifiedWrap');
  var unifiedCard = document.getElementById('pceUnifiedCard');
  var minimap = document.getElementById('pceMinimap');

  var btnSampleTop = document.getElementById('btnPceSampleTop');
  var btnSampleDrop = document.getElementById('btnPceSampleDrop');
  var btnSwapTop = document.getElementById('btnPceSwapTop');
  var btnSwapDock = document.getElementById('btnPceSwapDock');
  var btnClearAll = document.getElementById('btnPceClearAll');
  var viewSwitch = document.getElementById('pceViewSwitch');
  var filterSwitch = document.getElementById('pceFilterSwitch');
  var btnPrevChg = document.getElementById('btnPcePrevChange');
  var btnNextChg = document.getElementById('btnPceNextChange');
  var changeCounter = document.getElementById('pceChangeCounter');
  var btnInspect = document.getElementById('btnPceInspect');

  var dock = document.getElementById('pceDock');
  var btnDockToggle = document.getElementById('btnPceDockToggle');
  var btnSheetClose = document.getElementById('btnPceSheetClose');
  var slotOrigName = document.getElementById('pceSlotOrigName');
  var slotOrigMeta = document.getElementById('pceSlotOrigMeta');
  var btnOrigPick = document.getElementById('btnPceOrigPick');
  var btnOrigClear = document.getElementById('btnPceOrigClear');
  var selSheetOrig = document.getElementById('pceSheetOrig');

  var slotModName = document.getElementById('pceSlotModName');
  var slotModMeta = document.getElementById('pceSlotModMeta');
  var btnModPick = document.getElementById('btnPceModPick');
  var btnModClear = document.getElementById('btnPceModClear');
  var selSheetMod = document.getElementById('pceSheetMod');

  var matchModeSwitch = document.getElementById('pceMatchModeSwitch');
  var keyColBox = document.getElementById('pceKeyColBox');
  var selKeyCol = document.getElementById('pceKeyColSelect');

  var chkHeaderRow = document.getElementById('chkPceHeaderRow');
  var chkIgnoreWs = document.getElementById('chkPceIgnoreWs');
  var chkIgnoreCase = document.getElementById('chkPceIgnoreCase');
  var chkDecimalTol = document.getElementById('chkPceDecimalTol');

  var dirSwitch = document.getElementById('pceDirSwitch');
  var formatSwitch = document.getElementById('pceFormatSwitch');
  var inpOutName = document.getElementById('inpPceOutName');
  var outSuffix = document.getElementById('pceOutSuffix');
  var btnExport = document.getElementById('btnPceExport');
  var btnCopySummary = document.getElementById('btnPceCopySummary');
  var btnMobTopExport = document.getElementById('btnPceTopMobExport');
  var btnMobSample = document.getElementById('btnPceMobSample');
  var btnMobSwap = document.getElementById('btnPceMobSwap');
  var btnMobExport = document.getElementById('btnPceMobExport');

  var modal = document.getElementById('pceInspectModal');
  var modalTitle = document.getElementById('pceModalTitle');
  var modalBody = document.getElementById('pceModalBody');
  var modalZoomBox = document.getElementById('pceModalZoomBox');
  var modalSheet = document.getElementById('pceModalSheet');
  var modalCounter = document.getElementById('pceModalCounter');
  var btnModalClose = document.getElementById('btnPceModalClose');
  var btnModalZoomOut = document.getElementById('btnPceModalZoomOut');
  var btnModalZoomFit = document.getElementById('btnPceModalZoomFit');
  var btnModalZoomIn = document.getElementById('btnPceModalZoomIn');
  var btnModalPrev = document.getElementById('btnPceModalPrev');
  var btnModalNext = document.getElementById('btnPceModalNext');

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
      if (stageProgFill && typeof pct === 'number') {
        stageProgFill.style.width = Math.max(4, Math.min(100, pct)) + '%';
      }
    }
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

  function getErrMsg(err, fileName) {
    var code = err && err.code ? err.code : '';
    if (code === 'ENCRYPTED') {
      return (fileName ? fileName + ' — ' : '') + t('office_err_encrypted', isAr()
        ? 'تعذّر فتح هذا المستند لأن الملف محمي بكلمة مرور أو مشفّر. يُرجى إزالة كلمة المرور أولاً ثم إعادة رفعه.'
        : 'Cannot open this document because it is password-protected or encrypted. Please remove the password first, then upload it again.');
    }
    if (code === 'UNSUPPORTED') {
      return t('pce_err_unsupported', isAr()
        ? 'صيغة غير مدعومة. استخدم ملفات .xlsx أو .xls أو .ods أو .csv أو .tsv.'
        : 'Unsupported file format. Please select .xlsx, .xls, .ods, .csv, or .tsv files.');
    }
    if (code === 'EMPTY') {
      return t('pce_err_empty', isAr()
        ? 'هذا الملف فارغ أو لا يحتوي على أوراق بيانات.'
        : 'This spreadsheet file is empty or contains no worksheet data.');
    }
    return t('pce_err_corrupt', isAr()
      ? 'تعذّر قراءة ملف الجدول. تأكد من سلامة الملف وأنه غير تالف: '
      : 'Could not read spreadsheet file structure: ') + fileName;
  }

  function populateSheetSelect(selectEl, wb, selectedIdx) {
    if (!selectEl) return 0;
    clearEl(selectEl);
    if (!wb || !wb.sheets.length) {
      selectEl.disabled = true;
      var emptyOpt = document.createElement('option');
      emptyOpt.value = '0';
      emptyOpt.textContent = '—';
      selectEl.appendChild(emptyOpt);
      return 0;
    }
    var safeIdx = Math.max(0, Math.min(selectedIdx, wb.sheets.length - 1));
    for (var i = 0; i < wb.sheets.length; i++) {
      var opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = wb.sheets[i].name + ' (' + wb.sheets[i].rows.length + '×' + wb.sheets[i].colCount + ')';
      selectEl.appendChild(opt);
    }
    selectEl.value = String(safeIdx);
    selectEl.disabled = wb.sheets.length <= 1;
    return safeIdx;
  }

  function populateKeyColSelect(preserveChoice) {
    if (!selKeyCol) return;
    clearEl(selKeyCol);
    var shOrig = state.original && state.original.sheets[state.origSheetIdx] ? state.original.sheets[state.origSheetIdx] : null;
    var shMod = state.modified && state.modified.sheets[state.modSheetIdx] ? state.modified.sheets[state.modSheetIdx] : null;
    if (!shOrig && !shMod) {
      selKeyCol.disabled = true;
      var defOpt = document.createElement('option');
      defOpt.value = '0';
      defOpt.textContent = '—';
      selKeyCol.appendChild(defOpt);
      state.keyColIdx = 0;
      return;
    }

    var headers = buildCombinedHeaders(shOrig, shMod, state.firstRowHeader);
    for (var i = 0; i < headers.length; i++) {
      var opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = headers[i].optionLabel;
      selKeyCol.appendChild(opt);
    }

    if (preserveChoice && state.keyColIdx >= 0 && state.keyColIdx < headers.length) {
      selKeyCol.value = String(state.keyColIdx);
    } else {
      state.keyColIdx = detectDefaultKeyCol(headers);
      selKeyCol.value = String(state.keyColIdx);
    }
    selKeyCol.disabled = state.matchMode !== 'key';
  }

  function updateSlotCards(preserveKeyChoice) {
    if (state.original) {
      slotOrigName.textContent = state.original.name;
      var shO = state.original.sheets[state.origSheetIdx] || state.original.sheets[0];
      slotOrigMeta.textContent = formatBytes(state.original.size) + ' · ' +
        state.original.sheets.length + ' ' + t('pce_tabs_unit', isAr() ? 'أوراق' : 'sheets') +
        (shO ? (' · ' + shO.rows.length + ' ' + t('pce_rows_unit', isAr() ? 'صف' : 'rows')) : '');
      btnOrigClear.disabled = false;
      if (origDropStatus) {
        origDropStatus.textContent = state.original.name + ' (' + formatBytes(state.original.size) + ')';
        origDropStatus.classList.add('is-loaded');
      }
      state.origSheetIdx = populateSheetSelect(selSheetOrig, state.original, state.origSheetIdx);
    } else {
      slotOrigName.textContent = t('pcw_slot_empty', 'No file chosen');
      slotOrigMeta.textContent = '—';
      btnOrigClear.disabled = true;
      if (origDropStatus) {
        origDropStatus.textContent = t('pce_drop_choose', 'Click or drop spreadsheet file');
        origDropStatus.classList.remove('is-loaded');
      }
      populateSheetSelect(selSheetOrig, null, 0);
    }

    if (state.modified) {
      slotModName.textContent = state.modified.name;
      var shM = state.modified.sheets[state.modSheetIdx] || state.modified.sheets[0];
      slotModMeta.textContent = formatBytes(state.modified.size) + ' · ' +
        state.modified.sheets.length + ' ' + t('pce_tabs_unit', isAr() ? 'أوراق' : 'sheets') +
        (shM ? (' · ' + shM.rows.length + ' ' + t('pce_rows_unit', isAr() ? 'صف' : 'rows')) : '');
      btnModClear.disabled = false;
      if (modDropStatus) {
        modDropStatus.textContent = state.modified.name + ' (' + formatBytes(state.modified.size) + ')';
        modDropStatus.classList.add('is-loaded');
      }
      state.modSheetIdx = populateSheetSelect(selSheetMod, state.modified, state.modSheetIdx);
    } else {
      slotModName.textContent = t('pcw_slot_empty', 'No file chosen');
      slotModMeta.textContent = '—';
      btnModClear.disabled = true;
      if (modDropStatus) {
        modDropStatus.textContent = t('pce_drop_choose', 'Click or drop spreadsheet file');
        modDropStatus.classList.remove('is-loaded');
      }
      populateSheetSelect(selSheetMod, null, 0);
    }

    populateKeyColSelect(preserveKeyChoice);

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

  /* ----- Synchronized Vertical + Horizontal Scroll & Row Heights ----- */
  function attachSideScrollSync(src, dst) {
    if (!src || !dst) return;
    src.addEventListener('scroll', function () {
      if (scrollSyncLock) return;
      scrollSyncLock = true;
      dst.scrollTop = src.scrollTop;
      dst.scrollLeft = src.scrollLeft;
      requestAnimationFrame(function () { scrollSyncLock = false; });
    }, { passive: true });
  }
  attachSideScrollSync(paneLeft, paneRight);
  attachSideScrollSync(paneRight, paneLeft);

  function syncSideRowHeights() {
    if (state.view !== 'side' || !paneLeft || !paneRight) return;
    var leftRows = paneLeft.querySelectorAll('tbody tr.pce-tr');
    var rightRows = paneRight.querySelectorAll('tbody tr.pce-tr');
    var count = Math.min(leftRows.length, rightRows.length);
    for (var i = 0; i < count; i++) {
      leftRows[i].style.height = 'auto';
      rightRows[i].style.height = 'auto';
    }
    if (window.innerWidth <= 900) return;
    for (var j = 0; j < count; j++) {
      var h = Math.max(leftRows[j].offsetHeight, rightRows[j].offsetHeight, 34);
      leftRows[j].style.height = h + 'px';
      rightRows[j].style.height = h + 'px';
    }
  }

  if (typeof ResizeObserver === 'function' && compareStage) {
    sideRowObserver = new ResizeObserver(function () {
      if (state.view === 'side' && state.diff) {
        requestAnimationFrame(syncSideRowHeights);
      }
    });
    sideRowObserver.observe(compareStage);
  }

  /* ----- DOM Grid Builders (100% XSS-Safe createElement/textContent) ----- */
  function createDeltaBadge(cell) {
    if (!cell.deltaText) return null;
    var badge = document.createElement('span');
    badge.className = 'pce-delta-badge ' + (cell.deltaNum > 0 ? 'is-pos' : 'is-neg');
    badge.textContent = cell.deltaText;
    return badge;
  }

  function buildSideTable(side, visibleRows, diff, tableDir) {
    var tbl = document.createElement('table');
    tbl.className = 'pce-sheet-tbl';
    tbl.setAttribute('dir', tableDir);

    var thead = document.createElement('thead');
    var hdrTr = document.createElement('tr');
    var thNum = document.createElement('th');
    thNum.className = 'pce-col-rnum';
    thNum.textContent = '#';
    hdrTr.appendChild(thNum);

    for (var c = 0; c < diff.headers.length; c++) {
      var th = document.createElement('th');
      if (state.matchMode === 'key' && c === diff.keyIdx) th.classList.add('is-key-col');
      th.textContent = diff.headers[c].title;
      hdrTr.appendChild(th);
    }
    thead.appendChild(hdrTr);
    tbl.appendChild(thead);

    var tbody = document.createElement('tbody');
    for (var r = 0; r < visibleRows.length; r++) {
      var row = visibleRows[r];
      var tr = document.createElement('tr');
      var isSpacer = (side === 'left' && row.status === 'added') || (side === 'right' && row.status === 'removed');
      tr.className = 'pce-tr ' + (isSpacer ? 'is-spacer' : ('is-' + row.status));
      if (typeof row.changeIdx === 'number') tr.dataset.changeIdx = String(row.changeIdx);

      var tdNum = document.createElement('td');
      tdNum.className = 'pce-td pce-col-rnum';
      var rn = side === 'left' ? row.origRowNum : row.modRowNum;
      tdNum.textContent = rn !== null ? String(rn) : '—';
      tr.appendChild(tdNum);

      for (var col = 0; col < row.cells.length; col++) {
        var cell = row.cells[col];
        var td = document.createElement('td');
        td.className = 'pce-td';
        if (cell.isNum) td.classList.add('is-num');
        if (state.matchMode === 'key' && col === diff.keyIdx) td.classList.add('is-key-col');
        if (!isSpacer && cell.status === 'modified') td.classList.add('is-modified');

        if (isSpacer) {
          td.textContent = '—';
        } else {
          var txt = side === 'left'
            ? (cell.status === 'removed' || cell.status === 'modified' ? cell.oldText : (cell.oldText || cell.newText))
            : (cell.status === 'added' || cell.status === 'modified' ? cell.newText : (cell.newText || cell.oldText));
          td.textContent = txt || '';
          if (side === 'right' && cell.status === 'modified' && cell.deltaText) {
            var badge = createDeltaBadge(cell);
            if (badge) td.appendChild(badge);
          }
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    return tbl;
  }

  function buildUnifiedTable(visibleRows, diff, tableDir) {
    var tbl = document.createElement('table');
    tbl.className = 'pce-sheet-tbl';
    tbl.setAttribute('dir', tableDir);

    var thead = document.createElement('thead');
    var hdrTr = document.createElement('tr');
    var thNum = document.createElement('th');
    thNum.className = 'pce-col-rnum';
    thNum.textContent = '#';
    hdrTr.appendChild(thNum);

    var thStat = document.createElement('th');
    thStat.className = 'pce-col-status';
    thStat.textContent = t('pce_col_status', isAr() ? 'الحالة' : 'Status');
    hdrTr.appendChild(thStat);

    for (var c = 0; c < diff.headers.length; c++) {
      var th = document.createElement('th');
      if (state.matchMode === 'key' && c === diff.keyIdx) th.classList.add('is-key-col');
      th.textContent = diff.headers[c].title;
      hdrTr.appendChild(th);
    }
    thead.appendChild(hdrTr);
    tbl.appendChild(thead);

    var tbody = document.createElement('tbody');
    for (var r = 0; r < visibleRows.length; r++) {
      var row = visibleRows[r];
      var tr = document.createElement('tr');
      tr.className = 'pce-tr is-' + row.status;
      if (typeof row.changeIdx === 'number') tr.dataset.changeIdx = String(row.changeIdx);

      var tdNum = document.createElement('td');
      tdNum.className = 'pce-td pce-col-rnum';
      tdNum.textContent = row.origRowNum && row.modRowNum && row.origRowNum === row.modRowNum
        ? String(row.modRowNum)
        : ((row.origRowNum || '—') + '/' + (row.modRowNum || '—'));
      tr.appendChild(tdNum);

      var tdStat = document.createElement('td');
      tdStat.className = 'pce-td pce-col-status';
      var pill = document.createElement('span');
      pill.className = 'pce-row-pill is-' + row.status;
      pill.textContent = getStatusLabel(row.status);
      tdStat.appendChild(pill);
      tr.appendChild(tdStat);

      for (var col = 0; col < row.cells.length; col++) {
        var cell = row.cells[col];
        var td = document.createElement('td');
        td.className = 'pce-td';
        if (state.matchMode === 'key' && col === diff.keyIdx) td.classList.add('is-key-col');

        if (cell.status === 'modified') {
          td.classList.add('is-modified');
          var del = document.createElement('del');
          del.className = 'pce-del';
          del.textContent = cell.oldText || '—';
          var arrow = document.createElement('span');
          arrow.className = 'pce-cell-arrow';
          arrow.textContent = ' → ';
          var ins = document.createElement('ins');
          ins.className = 'pce-ins';
          ins.textContent = cell.newText || '—';
          td.appendChild(del);
          td.appendChild(arrow);
          td.appendChild(ins);
          var badge = createDeltaBadge(cell);
          if (badge) td.appendChild(badge);
        } else {
          if (cell.isNum) td.classList.add('is-num');
          td.textContent = cell.newText || cell.oldText || '';
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    return tbl;
  }

  function renderMinimap() {
    if (!minimap) return;
    clearEl(minimap);
    if (!state.diff || !state.diff.rows.length) return;

    var allRows = state.diff.rows;
    var bucketSize = Math.max(1, Math.ceil(allRows.length / 180));
    for (var i = 0; i < allRows.length; i += bucketSize) {
      var slice = allRows.slice(i, i + bucketSize);
      var status = 'equal';
      var jumpIdx = null;
      for (var k = 0; k < slice.length; k++) {
        if (slice[k].status !== 'equal') {
          status = slice[k].status;
          jumpIdx = slice[k].changeIdx;
          break;
        }
      }
      var tick = document.createElement('button');
      tick.type = 'button';
      tick.className = 'pce-mm-tick is-' + status;
      tick.style.flex = '1 1 0';
      if (jumpIdx !== null) {
        tick.dataset.changeIdx = String(jumpIdx);
        tick.setAttribute('aria-label', getStatusLabel(status) + ' #' + (jumpIdx + 1));
        (function (targetIdx) {
          tick.addEventListener('click', function () {
            jumpToChange(targetIdx);
          });
        })(jumpIdx);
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
    clearEl(unifiedCard);

    var hasBoth = Boolean(state.original && state.modified && state.diff);
    if (dualDrop) dualDrop.classList.toggle('hide', hasBoth);
    if (compareStage) compareStage.classList.toggle('hide', !hasBoth);
    if (statsBar) statsBar.classList.toggle('hide', !hasBoth);

    if (!hasBoth) {
      metaStats.textContent = t('pce_meta_empty', 'Select Original & Modified sheets');
      changeCounter.textContent = '0 / 0';
      btnPrevChg.disabled = true;
      btnNextChg.disabled = true;
      return;
    }

    var d = state.diff;
    statAdded.textContent = String(d.stats.addedRows);
    statRemoved.textContent = String(d.stats.removedRows);
    statModified.textContent = String(d.stats.modifiedCells);
    statSim.textContent = d.stats.similarityPct + '%';

    metaStats.textContent = d.stats.origDataRows + ' vs ' + d.stats.modDataRows + ' ' +
      t('pce_rows_unit', isAr() ? 'صف' : 'rows');

    var shOrig = state.original.sheets[state.origSheetIdx] || state.original.sheets[0];
    var shMod = state.modified.sheets[state.modSheetIdx] || state.modified.sheets[0];
    headOrigName.textContent = state.original.name + ' · ' + shOrig.name;
    headModName.textContent = state.modified.name + ' · ' + shMod.name;

    var totalChanges = d.changes.length;
    if (totalChanges === 0) {
      state.activeChangeIdx = -1;
    } else if (state.activeChangeIdx < 0 || state.activeChangeIdx >= totalChanges) {
      state.activeChangeIdx = 0;
    }
    btnPrevChg.disabled = totalChanges <= 0;
    btnNextChg.disabled = totalChanges <= 0;
    changeCounter.textContent = totalChanges ? ((state.activeChangeIdx + 1) + ' / ' + totalChanges) : '0 / 0';

    var visibleRows = state.filter === 'changes'
      ? d.rows.filter(function (row) { return row.status !== 'equal'; })
      : d.rows;

    sideWrap.classList.toggle('hide', state.view !== 'side');
    unifiedWrap.classList.toggle('hide', state.view !== 'unified');

    if (!visibleRows.length) {
      var ident = document.createElement('div');
      ident.className = 'pce-identical-card';
      ident.textContent = t('pce_identical_msg', 'Both spreadsheets match cleanly under the current rules.');
      if (state.view === 'side') {
        paneLeft.appendChild(ident.cloneNode(true));
        paneRight.appendChild(ident);
      } else {
        unifiedCard.appendChild(ident);
      }
      renderMinimap();
      return;
    }

    var tDir = detectTableDir(d.sampleText, state.direction);
    if (state.view === 'side') {
      paneLeft.appendChild(buildSideTable('left', visibleRows, d, tDir));
      paneRight.appendChild(buildSideTable('right', visibleRows, d, tDir));
      requestAnimationFrame(syncSideRowHeights);
    } else {
      unifiedCard.appendChild(buildUnifiedTable(visibleRows, d, tDir));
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
      var mOld = modalSheet.querySelectorAll('.is-active-change');
      for (var mo = 0; mo < mOld.length; mo++) mOld[mo].classList.remove('is-active-change');
      var mTargets = modalSheet.querySelectorAll('[data-change-idx="' + idx + '"]');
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

  function recomputeAndRender(preserveKeyChoice) {
    updateSlotCards(preserveKeyChoice);
    if (state.original && state.modified) {
      var shOrig = state.original.sheets[state.origSheetIdx] || state.original.sheets[0];
      var shMod = state.modified.sheets[state.modSheetIdx] || state.modified.sheets[0];
      state.diff = buildSpreadsheetDiff(shOrig, shMod, state);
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
    var natH = modalSheet.scrollHeight || 620;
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

    var shOrig = state.original.sheets[state.origSheetIdx] || state.original.sheets[0];
    var shMod = state.modified.sheets[state.modSheetIdx] || state.modified.sheets[0];
    var head = document.createElement('div');
    head.className = 'pce-modal-doc-head';
    head.textContent = state.original.name + ' [' + shOrig.name + ']  ↔  ' +
      state.modified.name + ' [' + shMod.name + ']  ·  ' +
      t('pcw_stat_similarity', 'Similarity') + ': ' + state.diff.stats.similarityPct + '%';
    modalSheet.appendChild(head);

    var visibleRows = state.filter === 'changes'
      ? state.diff.rows.filter(function (r) { return r.status !== 'equal'; })
      : state.diff.rows;

    if (!visibleRows.length) {
      var ident = document.createElement('div');
      ident.className = 'pce-identical-card';
      ident.textContent = t('pce_identical_msg', 'Both spreadsheets match cleanly under the current rules.');
      modalSheet.appendChild(ident);
    } else {
      var tDir = detectTableDir(state.diff.sampleText, state.direction);
      modalSheet.appendChild(buildUnifiedTable(visibleRows, state.diff, tDir));
    }

    if (modalCounter) modalCounter.textContent = changeCounter.textContent;
    requestAnimationFrame(applyModalZoom);
  }

  function openInspectModal() {
    if (!state.diff || !modal) return;
    modalTitle.textContent = t('pce_inspect_title', 'Inspect Spreadsheet Differences');
    var availW = Math.max(400, (modalBody ? modalBody.clientWidth : 940) - 48);
    state.modalNatW = Math.max(920, Math.min(1380, state.diff.colCount * 145 + 160));
    state.modalZoom = Math.min(1.05, Math.max(0.55, availW / state.modalNatW));
    modal.classList.add('is-open');
    renderModalContent();
    highlightActiveChange(false);
  }

  function closeInspectModal() {
    if (modal) modal.classList.remove('is-open');
  }

  function setModalZoom(nextZoom) {
    state.modalZoom = Math.min(3, Math.max(0.5, nextZoom));
    applyModalZoom();
  }

  /* ----- File Loading, Swap, Sample & Export Actions ----- */
  async function assignSpreadsheetFile(slot, file) {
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

    setBusy(true, t('pce_reading_sheet', isAr() ? 'جاري قراءة جدول البيانات...' : 'Reading spreadsheet...'), 45);
    hideNotice();
    try {
      var parsed = await parseSpreadsheetWorkbook(file);
      if (slot === 'orig') {
        state.original = parsed;
        state.origSheetIdx = 0;
        if (state.modified) {
          var matchIdx = state.modified.sheets.findIndex(function (s) {
            return s.name === parsed.sheets[0].name;
          });
          if (matchIdx >= 0) state.modSheetIdx = matchIdx;
        }
      } else {
        state.modified = parsed;
        state.modSheetIdx = 0;
        if (state.original) {
          var origCur = state.original.sheets[state.origSheetIdx];
          var idx2 = parsed.sheets.findIndex(function (s) {
            return origCur && s.name === origCur.name;
          });
          if (idx2 >= 0) state.modSheetIdx = idx2;
        }
      }
      setBusy(false);
      if (parsed.truncated) {
        showNotice(t('pce_notice_truncated', isAr()
          ? 'تم تقليم الصفوف أو الأعمدة الزائدة تلقائياً حفاظاً على سرعة المتصفح (الحد الأقصى ١٢,٠٠٠ صف × ١٢٠ عموداً).'
          : 'Extra rows or columns above the browser safety limit (12,000 rows x 120 cols) were trimmed for smooth performance.'), false);
      }
      recomputeAndRender(false);
      toast(t('pce_toast_loaded', isAr() ? 'تم تحميل الجدول محلياً.' : 'Spreadsheet loaded locally.'), 'ok');
    } catch (err) {
      setBusy(false);
      var msg = getErrMsg(err, file.name || 'spreadsheet.xlsx');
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
      await assignSpreadsheetFile('orig', files[0]);
      await assignSpreadsheetFile('mod', files[1]);
      return;
    }
    if (!state.original) await assignSpreadsheetFile('orig', files[0]);
    else await assignSpreadsheetFile('mod', files[0]);
  }

  async function handleLoadSample() {
    setBusy(true, t('pce_loading_sample', isAr() ? 'جاري تجهيز جداول المثال...' : 'Creating sample spreadsheets...'), 40);
    hideNotice();
    try {
      var l = getLang() === 'ar' ? 'ar' : 'en';
      var f1Name = l === 'ar' ? 'قائمة_الأسعار_والمخزون_v1.xlsx' : 'Inventory_Price_List_v1.xlsx';
      var f2Name = l === 'ar' ? 'قائمة_الأسعار_والمخزون_v2.xlsx' : 'Inventory_Price_List_v2.xlsx';
      var f1 = createSampleWorkbookFile(f1Name, l, false);
      var f2 = createSampleWorkbookFile(f2Name, l, true);
      state.original = await parseSpreadsheetWorkbook(f1);
      state.modified = await parseSpreadsheetWorkbook(f2);
      state.origSheetIdx = 0;
      state.modSheetIdx = 0;
      state.direction = l === 'ar' ? 'rtl' : 'auto';
      updateSegButtons(dirSwitch, 'data-pce-dir', state.direction);
      setBusy(false);
      recomputeAndRender(false);
      toast(t('pce_toast_sample_loaded', isAr() ? 'جداول المثال جاهزة للمقارنة!' : 'Sample spreadsheets ready to compare!'), 'ok');
    } catch (_err) {
      setBusy(false);
      toast(t('pce_err_corrupt', 'Could not create sample spreadsheets.'), 'err');
    }
  }

  function handleSwapSheets() {
    if (!state.original && !state.modified) return;
    var tmpWb = state.original;
    var tmpIdx = state.origSheetIdx;
    state.original = state.modified;
    state.origSheetIdx = state.modSheetIdx;
    state.modified = tmpWb;
    state.modSheetIdx = tmpIdx;
    recomputeAndRender(true);
    toast(t('pce_toast_swapped', isAr() ? 'تم تبديل الجدول الأصلي والمعدّل.' : 'Original and Modified spreadsheets swapped.'), 'ok');
  }

  function handleClearAll() {
    state.original = null;
    state.modified = null;
    state.origSheetIdx = 0;
    state.modSheetIdx = 0;
    state.diff = null;
    state.activeChangeIdx = -1;
    hideNotice();
    if (inpOrig) inpOrig.value = '';
    if (inpMod) inpMod.value = '';
    recomputeAndRender(false);
  }

  async function handleExportReport() {
    if (!state.original || !state.modified || !state.diff) return;
    var baseName = sanitizeFilename(inpOutName ? inpOutName.value : '', 'spreadsheet-diff-report');
    var shOrig = state.original.sheets[state.origSheetIdx] || state.original.sheets[0];
    var shMod = state.modified.sheets[state.modSheetIdx] || state.modified.sheets[0];
    var exportCfg = {
      filter: state.filter,
      direction: state.direction,
      origSheetName: shOrig.name,
      modSheetName: shMod.name
    };

    setBusy(true, t('pcw_exporting_msg', isAr() ? 'جاري بناء تقرير الفروقات...' : 'Building diff report...'), 55);
    try {
      if (state.exportFormat === 'xlsx') {
        var xlsxBytes = generateXlsxDiffReport(state.original, state.modified, state.diff, exportCfg);
        safeTriggerDownload(
          new Blob([xlsxBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
          baseName + '.xlsx'
        );
        toast(t('pce_toast_export_xlsx', isAr() ? 'تم تنزيل ملف Excel الفروقات!' : 'Excel (.xlsx) diff workbook downloaded!'), 'ok');
      } else if (state.exportFormat === 'pdf') {
        var pdfBytes = await generatePdfDiffReport(state.original, state.modified, state.diff, exportCfg);
        safeTriggerDownload(new Blob([pdfBytes], { type: 'application/pdf' }), baseName + '.pdf');
        toast(t('pcw_toast_export_pdf', isAr() ? 'تم تنزيل تقرير PDF للفروقات!' : 'PDF diff report downloaded!'), 'ok');
      } else if (state.exportFormat === 'csv') {
        var csvStr = generateCsvDiffReport(state.diff, exportCfg);
        safeTriggerDownload(new Blob([csvStr], { type: 'text/csv;charset=utf-8' }), baseName + '.csv');
        toast(t('pce_toast_export_csv', isAr() ? 'تم تنزيل ملف CSV النظيف!' : 'Clean UTF-8 CSV report downloaded!'), 'ok');
      } else {
        var htmlStr = generateHtmlDiffReport(state.original, state.modified, state.diff, exportCfg);
        safeTriggerDownload(new Blob([htmlStr], { type: 'text/html;charset=utf-8' }), baseName + '.html');
        toast(t('pcw_toast_export_html', isAr() ? 'تم تنزيل تقرير HTML!' : 'HTML diff report downloaded!'), 'ok');
      }
    } catch (_err) {
      toast(t('pcw_err_export', isAr() ? 'تعذّر بناء التقرير، يُرجى المحاولة مجدداً.' : 'Could not build comparison report. Please try again.'), 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopySummary() {
    if (!state.original || !state.modified || !state.diff) return;
    var shOrig = state.original.sheets[state.origSheetIdx] || state.original.sheets[0];
    var shMod = state.modified.sheets[state.modSheetIdx] || state.modified.sheets[0];
    var txt = generateTextDiffSummary(state.original, state.modified, state.diff, {
      filter: state.filter,
      origSheetName: shOrig.name,
      modSheetName: shMod.name
    });
    try {
      await navigator.clipboard.writeText(txt);
      toast(t('pcw_toast_copied', isAr() ? 'تم نسخ ملخص المقارنة!' : 'Comparison summary copied to clipboard!'), 'ok');
    } catch (_e) {
      toast(t('pcw_err_copy', isAr() ? 'تعذّر النسخ في هذا المتصفح.' : 'Could not copy to clipboard in this browser.'), 'err');
    }
  }

  /* ----- Event Wiring ----- */
  if (inpOrig) {
    inpOrig.addEventListener('change', function () {
      if (inpOrig.files && inpOrig.files[0]) assignSpreadsheetFile('orig', inpOrig.files[0]);
      inpOrig.value = '';
    });
  }
  if (inpMod) {
    inpMod.addEventListener('change', function () {
      if (inpMod.files && inpMod.files[0]) assignSpreadsheetFile('mod', inpMod.files[0]);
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
        else assignSpreadsheetFile(slot, e.dataTransfer.files[0]);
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
  if (btnOrigClear) btnOrigClear.addEventListener('click', function () { state.original = null; state.origSheetIdx = 0; recomputeAndRender(false); });
  if (btnModClear) btnModClear.addEventListener('click', function () { state.modified = null; state.modSheetIdx = 0; recomputeAndRender(false); });

  if (selSheetOrig) {
    selSheetOrig.addEventListener('change', function () {
      state.origSheetIdx = parseInt(selSheetOrig.value, 10) || 0;
      recomputeAndRender(true);
    });
  }
  if (selSheetMod) {
    selSheetMod.addEventListener('change', function () {
      state.modSheetIdx = parseInt(selSheetMod.value, 10) || 0;
      recomputeAndRender(true);
    });
  }

  if (matchModeSwitch) {
    matchModeSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pce-match]');
      if (!btn) return;
      state.matchMode = btn.getAttribute('data-pce-match') || 'key';
      updateSegButtons(matchModeSwitch, 'data-pce-match', state.matchMode);
      if (keyColBox) keyColBox.classList.toggle('hide', state.matchMode !== 'key');
      if (selKeyCol) selKeyCol.disabled = state.matchMode !== 'key' || (!state.original && !state.modified);
      recomputeAndRender(true);
    });
  }

  if (selKeyCol) {
    selKeyCol.addEventListener('change', function () {
      state.keyColIdx = parseInt(selKeyCol.value, 10) || 0;
      recomputeAndRender(true);
    });
  }

  if (btnSampleTop) btnSampleTop.addEventListener('click', handleLoadSample);
  if (btnSampleDrop) btnSampleDrop.addEventListener('click', handleLoadSample);
  if (btnMobSample) btnMobSample.addEventListener('click', handleLoadSample);
  if (btnSwapTop) btnSwapTop.addEventListener('click', handleSwapSheets);
  if (btnSwapDock) btnSwapDock.addEventListener('click', handleSwapSheets);
  if (btnMobSwap) btnMobSwap.addEventListener('click', handleSwapSheets);
  if (btnClearAll) btnClearAll.addEventListener('click', handleClearAll);
  if (btnCloseNotice) btnCloseNotice.addEventListener('click', hideNotice);

  if (btnPrevChg) btnPrevChg.addEventListener('click', function () { stepChange(-1); });
  if (btnNextChg) btnNextChg.addEventListener('click', function () { stepChange(1); });
  if (btnModalPrev) btnModalPrev.addEventListener('click', function () { stepChange(-1); });
  if (btnModalNext) btnModalNext.addEventListener('click', function () { stepChange(1); });

  if (viewSwitch) {
    viewSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pce-view]');
      if (!btn) return;
      state.view = btn.getAttribute('data-pce-view') || 'side';
      updateSegButtons(viewSwitch, 'data-pce-view', state.view);
      renderDiffViews();
    });
  }

  if (filterSwitch) {
    filterSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pce-filter]');
      if (!btn) return;
      state.filter = btn.getAttribute('data-pce-filter') || 'all';
      updateSegButtons(filterSwitch, 'data-pce-filter', state.filter);
      renderDiffViews();
      if (modal && modal.classList.contains('is-open')) renderModalContent();
    });
  }

  if (dirSwitch) {
    dirSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pce-dir]');
      if (!btn) return;
      state.direction = btn.getAttribute('data-pce-dir') || 'auto';
      updateSegButtons(dirSwitch, 'data-pce-dir', state.direction);
      renderDiffViews();
      if (modal && modal.classList.contains('is-open')) renderModalContent();
    });
  }

  if (formatSwitch) {
    formatSwitch.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pce-fmt]');
      if (!btn) return;
      state.exportFormat = btn.getAttribute('data-pce-fmt') || 'xlsx';
      writeStorage(STORAGE_FMT_KEY, state.exportFormat);
      updateSegButtons(formatSwitch, 'data-pce-fmt', state.exportFormat);
      if (outSuffix) outSuffix.textContent = '.' + state.exportFormat;
    });
    updateSegButtons(formatSwitch, 'data-pce-fmt', state.exportFormat);
    if (outSuffix) outSuffix.textContent = '.' + state.exportFormat;
  }

  if (chkHeaderRow) {
    chkHeaderRow.addEventListener('change', function () {
      state.firstRowHeader = Boolean(chkHeaderRow.checked);
      recomputeAndRender(true);
    });
  }
  if (chkIgnoreWs) {
    chkIgnoreWs.addEventListener('change', function () {
      state.ignoreWhitespace = Boolean(chkIgnoreWs.checked);
      recomputeAndRender(true);
    });
  }
  if (chkIgnoreCase) {
    chkIgnoreCase.addEventListener('change', function () {
      state.ignoreCase = Boolean(chkIgnoreCase.checked);
      recomputeAndRender(true);
    });
  }
  if (chkDecimalTol) {
    chkDecimalTol.addEventListener('change', function () {
      state.ignoreDecimalTol = Boolean(chkDecimalTol.checked);
      recomputeAndRender(true);
    });
  }

  if (btnExport) btnExport.addEventListener('click', handleExportReport);
  if (btnMobTopExport) btnMobTopExport.addEventListener('click', handleExportReport);
  if (btnMobExport) btnMobExport.addEventListener('click', handleExportReport);
  if (btnCopySummary) btnCopySummary.addEventListener('click', handleCopySummary);

  // Inspect Modal Wiring
  if (btnInspect) btnInspect.addEventListener('click', openInspectModal);
  if (btnModalClose) btnModalClose.addEventListener('click', closeInspectModal);
  if (btnModalZoomOut) btnModalZoomOut.addEventListener('click', function () { setModalZoom(state.modalZoom - 0.15); });
  if (btnModalZoomIn) btnModalZoomIn.addEventListener('click', function () { setModalZoom(state.modalZoom + 0.15); });
  if (btnModalZoomFit) {
    btnModalZoomFit.addEventListener('click', function () {
      var availW = Math.max(400, (modalBody ? modalBody.clientWidth : 940) - 48);
      setModalZoom(Math.min(1.05, Math.max(0.55, availW / state.modalNatW)));
    });
  }
  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeInspectModal();
    });
  }

  // Collapsible Settings Sheet Toggle (<= 1024px Tablet & Mobile)
  if (btnDockToggle && dock) {
    btnDockToggle.addEventListener('click', function () {
      var nextOpen = !dock.classList.contains('is-sheet-open');
      dock.classList.toggle('is-sheet-open', nextOpen);
      btnDockToggle.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    });
  }
  if (btnSheetClose && dock) {
    btnSheetClose.addEventListener('click', function () {
      dock.classList.remove('is-sheet-open');
      if (btnDockToggle) btnDockToggle.setAttribute('aria-expanded', 'false');
    });
  }

  // Keyboard Shortcuts
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modal && modal.classList.contains('is-open')) {
      closeInspectModal();
      return;
    }
    if (e.altKey && e.key === 'ArrowDown') {
      if (state.diff && state.diff.changes.length) {
        e.preventDefault();
        stepChange(1);
      }
      return;
    }
    if (e.altKey && e.key === 'ArrowUp') {
      if (state.diff && state.diff.changes.length) {
        e.preventDefault();
        stepChange(-1);
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      if (state.original && state.modified && state.diff) {
        e.preventDefault();
        handleExportReport();
      }
    }
  });

  window.addEventListener('langchange', function () {
    recomputeAndRender(true);
  });

  window.addEventListener('beforeunload', function () {
    if (sideRowObserver) {
      sideRowObserver.disconnect();
      sideRowObserver = null;
    }
    state.original = null;
    state.modified = null;
    state.diff = null;
  });

  recomputeAndRender(false);
});
