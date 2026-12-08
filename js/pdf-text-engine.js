import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

// Shared Pure-JS Vector PDF Text & Arabic Shaping Engine (100% Client-Side)
// Embeds local Cairo TTF fonts + built-in Standard Courier via custom TTF fontkit adapter
// producing compact, 100% selectable, searchable vector PDFs with Arabic contextual shaping & BiDi.

var PDF_FONT_PATHS = {
  regular: 'assets/fonts/cairo-400.ttf',
  bold: 'assets/fonts/cairo-700.ttf'
};

var cachedFontBuffers = {
  regular: null,
  bold: null
};

/* ----- Arabic Contextual Presentation Form-B Tables ----- */
// Map base Arabic letters -> [isolated, final, initial, medial]
var ARABIC_FORMS = {
  0x0621: [0xFE80, null, null, null],         // Hamza (non-joining)
  0x0622: [0xFE81, 0xFE82, null, null],       // Alef with Madda
  0x0623: [0xFE83, 0xFE84, null, null],       // Alef with Hamza Above
  0x0624: [0xFE85, 0xFE86, null, null],       // Waw with Hamza Above
  0x0625: [0xFE87, 0xFE88, null, null],       // Alef with Hamza Below
  0x0626: [0xFE89, 0xFE8A, 0xFE8B, 0xFE8C],   // Yeh with Hamza Above
  0x0627: [0xFE8D, 0xFE8E, null, null],       // Alef
  0x0628: [0xFE8F, 0xFE90, 0xFE91, 0xFE92],   // Beh
  0x0629: [0xFE93, 0xFE94, null, null],       // Teh Marbuta
  0x062A: [0xFE95, 0xFE96, 0xFE97, 0xFE98],   // Teh
  0x062B: [0xFE99, 0xFE9A, 0xFE9B, 0xFE9C],   // Theh
  0x062C: [0xFE9D, 0xFE9E, 0xFE9F, 0xFEA0],   // Jeem
  0x062D: [0xFEA1, 0xFEA2, 0xFEA3, 0xFEA4],   // Hah
  0x062E: [0xFEA5, 0xFEA6, 0xFEA7, 0xFEA8],   // Khah
  0x062F: [0xFEA9, 0xFEAA, null, null],       // Dal
  0x0630: [0xFEAB, 0xFEAC, null, null],       // Thal
  0x0631: [0xFEAD, 0xFEAE, null, null],       // Reh
  0x0632: [0xFEAF, 0xFEB0, null, null],       // Zain
  0x0633: [0xFEB1, 0xFEB2, 0xFEB3, 0xFEB4],   // Seen
  0x0634: [0xFEB5, 0xFEB6, 0xFEB7, 0xFEB8],   // Sheen
  0x0635: [0xFEB9, 0xFEBA, 0xFEBB, 0xFEBC],   // Sad
  0x0636: [0xFEBD, 0xFEBE, 0xFEBF, 0xFEC0],   // Dad
  0x0637: [0xFEC1, 0xFEC2, 0xFEC3, 0xFEC4],   // Tah
  0x0638: [0xFEC5, 0xFEC6, 0xFEC7, 0xFEC8],   // Zah
  0x0639: [0xFEC9, 0xFECA, 0xFECB, 0xFECC],   // Ain
  0x063A: [0xFECD, 0xFECE, 0xFECF, 0xFED0],   // Ghain
  0x0640: [0x0640, 0x0640, 0x0640, 0x0640],   // Tatweel / Kashida
  0x0641: [0xFED1, 0xFED2, 0xFED3, 0xFED4],   // Feh
  0x0642: [0xFED5, 0xFED6, 0xFED7, 0xFED8],   // Qaf
  0x0643: [0xFED9, 0xFEDA, 0xFEDB, 0xFEDC],   // Kaf
  0x0644: [0xFEDD, 0xFEDE, 0xFEDF, 0xFEE0],   // Lam
  0x0645: [0xFEE1, 0xFEE2, 0xFEE3, 0xFEE4],   // Meem
  0x0646: [0xFEE5, 0xFEE6, 0xFEE7, 0xFEE8],   // Noon
  0x0647: [0xFEE9, 0xFEEA, 0xFEEB, 0xFEEC],   // Heh
  0x0648: [0xFEED, 0xFEEE, null, null],       // Waw
  0x0649: [0xFEEF, 0xFEF0, null, null],       // Alef Maksura
  0x064A: [0xFEF1, 0xFEF2, 0xFEF3, 0xFEF4],   // Yeh
  0x0671: [0xFB50, 0xFB51, null, null]        // Alef Wasla
};

var LAM_ALEF_LIGATURES = {
  0x0622: [0xFEF5, 0xFEF6], // Lam + Alef Madda
  0x0623: [0xFEF7, 0xFEF8], // Lam + Alef Hamza Above
  0x0625: [0xFEF9, 0xFEFA], // Lam + Alef Hamza Below
  0x0627: [0xFEFB, 0xFEFC]  // Lam + Alef
};

// Reverse canonical Unicode mapping so ToUnicode CMap makes copied/searched PDF text clean logical Arabic
var PRES_FORM_TO_CANONICAL = {};
(function initCanonicalMap() {
  var keys = Object.keys(ARABIC_FORMS);
  for (var i = 0; i < keys.length; i++) {
    var baseCp = Number(keys[i]);
    var forms = ARABIC_FORMS[baseCp];
    for (var j = 0; j < forms.length; j++) {
      var formCp = forms[j];
      if (formCp && formCp !== baseCp) {
        PRES_FORM_TO_CANONICAL[formCp] = [baseCp];
      }
    }
  }
  var ligKeys = Object.keys(LAM_ALEF_LIGATURES);
  for (var k = 0; k < ligKeys.length; k++) {
    var alefCp = Number(ligKeys[k]);
    var pair = LAM_ALEF_LIGATURES[alefCp];
    // In visual LTR glyph order of Lam-Alef ligatures, Alef sits on the left and Lam on the right,
    // so RTL visual-to-logical extraction (PDF.js / viewers) reconstructs logical Lam + Alef!
    PRES_FORM_TO_CANONICAL[pair[0]] = [alefCp, 0x0644];
    PRES_FORM_TO_CANONICAL[pair[1]] = [alefCp, 0x0644];
  }
})();

var MIRROR_BRACKETS = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '<': '>',
  '>': '<',
  '\u00AB': '\u00BB', // « <-> »
  '\u00BB': '\u00AB'
};

function isArabicMark(cp) {
  return (cp >= 0x064B && cp <= 0x065F) || cp === 0x0670 || (cp >= 0x06D6 && cp <= 0x06ED);
}

function isArabicLetterOrMark(cp) {
  return Boolean(ARABIC_FORMS[cp]) || isArabicMark(cp) || (cp >= 0xFE70 && cp <= 0xFEFF);
}

function isArabicStrongChar(cp) {
  return (cp >= 0x0600 && cp <= 0x06FF) ||
    (cp >= 0x0750 && cp <= 0x077F) ||
    (cp >= 0x08A0 && cp <= 0x08FF) ||
    (cp >= 0xFB50 && cp <= 0xFDFF) ||
    (cp >= 0xFE70 && cp <= 0xFEFF);
}

function isLtrStrongChar(cp) {
  return (cp >= 0x41 && cp <= 0x5A) ||
    (cp >= 0x61 && cp <= 0x7A) ||
    (cp >= 0xC0 && cp <= 0x02AF) ||
    (cp >= 0x0370 && cp <= 0x052F);
}

function isDigitChar(cp) {
  return (cp >= 0x30 && cp <= 0x39) ||
    (cp >= 0x0660 && cp <= 0x0669) ||
    (cp >= 0x06F0 && cp <= 0x06F9);
}

function isArabicNeutralMarkOrPunct(cp) {
  // Arabic comma, semicolon, question mark stay right-to-left contextually
  return cp === 0x060C || cp === 0x061B || cp === 0x061F;
}

/* ----- Pure-JS TrueType (TTF) Parser & pdf-lib Fontkit Adapter ----- */
function readUint16(bytes, off) {
  return ((bytes[off] << 8) | bytes[off + 1]) >>> 0;
}

function readInt16(bytes, off) {
  var v = (bytes[off] << 8) | bytes[off + 1];
  return v >= 0x8000 ? v - 0x10000 : v;
}

function readUint32(bytes, off) {
  return (((bytes[off] << 24) >>> 0) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
}

function readInt32(bytes, off) {
  return (bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
}

function readTag(bytes, off) {
  return String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
}

function parseCmapTable(bytes, off) {
  var map = new Map();
  var numTables = readUint16(bytes, off + 2);
  var chosen4 = -1;
  var chosen12 = -1;

  for (var i = 0; i < numTables; i++) {
    var recOff = off + 4 + i * 8;
    var platformID = readUint16(bytes, recOff);
    var encodingID = readUint16(bytes, recOff + 2);
    var subOff = off + readUint32(bytes, recOff + 4);
    var format = readUint16(bytes, subOff);

    if (format === 12 && (platformID === 3 || platformID === 0)) {
      chosen12 = subOff;
    } else if (format === 4 && ((platformID === 3 && encodingID === 1) || platformID === 0)) {
      if (chosen4 === -1 || platformID === 3) chosen4 = subOff;
    }
  }

  if (chosen4 !== -1) {
    var segCountX2 = readUint16(bytes, chosen4 + 6);
    var segCount = segCountX2 >>> 1;
    var endCodeOff = chosen4 + 14;
    var startCodeOff = endCodeOff + segCountX2 + 2;
    var idDeltaOff = startCodeOff + segCountX2;
    var idRangeOffsetOff = idDeltaOff + segCountX2;

    for (var s = 0; s < segCount; s++) {
      var endCode = readUint16(bytes, endCodeOff + s * 2);
      var startCode = readUint16(bytes, startCodeOff + s * 2);
      var idDelta = readInt16(bytes, idDeltaOff + s * 2);
      var idRangeOffset = readUint16(bytes, idRangeOffsetOff + s * 2);

      if (startCode === 0xFFFF && endCode === 0xFFFF) continue;
      for (var c = startCode; c <= endCode; c++) {
        var gid = 0;
        if (idRangeOffset === 0) {
          gid = (c + idDelta) & 0xFFFF;
        } else {
          var roPos = idRangeOffsetOff + s * 2;
          var gOff = roPos + idRangeOffset + (c - startCode) * 2;
          if (gOff + 1 < bytes.length) {
            gid = readUint16(bytes, gOff);
            if (gid !== 0) gid = (gid + idDelta) & 0xFFFF;
          }
        }
        if (gid !== 0 && !map.has(c)) {
          map.set(c, gid);
        }
      }
    }
  }

  if (chosen12 !== -1) {
    var numGroups = readUint32(bytes, chosen12 + 12);
    for (var g = 0; g < numGroups; g++) {
      var grpOff = chosen12 + 16 + g * 12;
      var sChar = readUint32(bytes, grpOff);
      var eChar = readUint32(bytes, grpOff + 4);
      var startGid = readUint32(bytes, grpOff + 8);
      for (var cp = sChar; cp <= eChar; cp++) {
        var gid12 = startGid + (cp - sChar);
        if (gid12 !== 0) map.set(cp, gid12);
      }
    }
  }

  return map;
}

function parsePostscriptName(bytes, off) {
  if (!off) return '';
  var count = readUint16(bytes, off + 2);
  var storageOff = off + readUint16(bytes, off + 4);
  var fallback = '';
  for (var i = 0; i < count; i++) {
    var rOff = off + 6 + i * 12;
    var platformID = readUint16(bytes, rOff);
    var nameID = readUint16(bytes, rOff + 6);
    var len = readUint16(bytes, rOff + 8);
    var strOff = storageOff + readUint16(bytes, rOff + 10);
    if (nameID !== 6 || strOff + len > bytes.length) continue;

    var out = '';
    if (platformID === 3 || platformID === 0) {
      for (var j = 0; j + 1 < len; j += 2) {
        var ch = readUint16(bytes, strOff + j);
        if (ch >= 33 && ch <= 126) out += String.fromCharCode(ch);
      }
      if (out) return out;
    } else if (platformID === 1) {
      for (var k = 0; k < len; k++) {
        var b = bytes[strOff + k];
        if (b >= 33 && b <= 126) out += String.fromCharCode(b);
      }
      if (out && !fallback) fallback = out;
    }
  }
  return fallback;
}

export function parseTtfFont(fontBytes) {
  var bytes = fontBytes instanceof Uint8Array ? fontBytes : new Uint8Array(fontBytes);
  var numTables = readUint16(bytes, 4);
  var tables = {};
  for (var i = 0; i < numTables; i++) {
    var off = 12 + i * 16;
    var tag = readTag(bytes, off);
    tables[tag] = {
      offset: readUint32(bytes, off + 8),
      length: readUint32(bytes, off + 12)
    };
  }

  var headOff = tables.head ? tables.head.offset : 0;
  var hheaOff = tables.hhea ? tables.hhea.offset : 0;
  var maxpOff = tables.maxp ? tables.maxp.offset : 0;
  var hmtxOff = tables.hmtx ? tables.hmtx.offset : 0;
  var postOff = tables.post ? tables.post.offset : 0;
  var os2Off = tables['OS/2'] ? tables['OS/2'].offset : 0;
  var nameOff = tables.name ? tables.name.offset : 0;
  var cmapOff = tables.cmap ? tables.cmap.offset : 0;

  var unitsPerEm = headOff ? readUint16(bytes, headOff + 18) : 1000;
  var xMin = headOff ? readInt16(bytes, headOff + 36) : 0;
  var yMin = headOff ? readInt16(bytes, headOff + 38) : -250;
  var xMax = headOff ? readInt16(bytes, headOff + 40) : unitsPerEm;
  var yMax = headOff ? readInt16(bytes, headOff + 42) : unitsPerEm;
  var macStyle = headOff ? readUint16(bytes, headOff + 44) : 0;

  var ascent = hheaOff ? readInt16(bytes, hheaOff + 4) : Math.round(unitsPerEm * 0.85);
  var descent = hheaOff ? readInt16(bytes, hheaOff + 6) : -Math.round(unitsPerEm * 0.25);
  var numOfHMetrics = hheaOff ? readUint16(bytes, hheaOff + 34) : 1;
  var numGlyphs = maxpOff ? readUint16(bytes, maxpOff + 4) : numOfHMetrics;

  var sFamilyClass = os2Off ? readUint16(bytes, os2Off + 30) : 0;
  var os2Version = os2Off ? readUint16(bytes, os2Off) : 0;
  var capHeight = (os2Off && os2Version >= 2 && os2Off + 90 <= bytes.length)
    ? readInt16(bytes, os2Off + 88)
    : Math.round(ascent * 0.72);
  var xHeight = (os2Off && os2Version >= 2 && os2Off + 88 <= bytes.length)
    ? readInt16(bytes, os2Off + 86)
    : Math.round(ascent * 0.52);

  var italicAngle = postOff ? readInt32(bytes, postOff + 4) / 65536 : 0;
  var isFixedPitch = postOff ? readUint32(bytes, postOff + 12) : 0;

  var advanceWidths = new Uint16Array(Math.max(1, numGlyphs));
  if (hmtxOff) {
    var lastAdv = 0;
    for (var g = 0; g < numGlyphs; g++) {
      if (g < numOfHMetrics) {
        lastAdv = readUint16(bytes, hmtxOff + g * 4);
      }
      advanceWidths[g] = lastAdv;
    }
  }

  var cmapMap = cmapOff ? parseCmapTable(bytes, cmapOff) : new Map();
  var characterSet = Array.from(cmapMap.keys()).sort(function (a, b) { return a - b; });
  var postscriptName = parsePostscriptName(bytes, nameOff) || 'CairoEmbedded';

  var glyphCache = new Map();

  function glyphForCodePoint(cp) {
    var cached = glyphCache.get(cp);
    if (cached) return cached;
    var gid = cmapMap.get(cp);
    if (gid === undefined) gid = 0;
    var adv = gid < advanceWidths.length ? advanceWidths[gid] : Math.round(unitsPerEm * 0.5);
    var canonical = PRES_FORM_TO_CANONICAL[cp] || [cp];
    var obj = {
      id: gid,
      advanceWidth: adv,
      codePoints: canonical
    };
    glyphCache.set(cp, obj);
    return obj;
  }

  function hasCodePoint(cp) {
    return cmapMap.has(cp);
  }

  function layout(text) {
    var str = String(text || '');
    var glyphs = [];
    var positions = [];
    for (var idx = 0; idx < str.length; ) {
      var cp = str.codePointAt(idx);
      var gl = glyphForCodePoint(cp);
      glyphs.push(gl);
      positions.push({
        xAdvance: gl.advanceWidth,
        yAdvance: 0,
        xOffset: 0,
        yOffset: 0
      });
      idx += cp > 0xFFFF ? 2 : 1;
    }
    return { glyphs: glyphs, positions: positions };
  }

  return {
    unitsPerEm: unitsPerEm,
    postscriptName: postscriptName,
    ascent: ascent,
    descent: descent,
    capHeight: capHeight || Math.round(ascent * 0.72),
    xHeight: xHeight || Math.round(ascent * 0.52),
    italicAngle: italicAngle,
    bbox: { minX: xMin, minY: yMin, maxX: xMax, maxY: yMax },
    'OS/2': { sFamilyClass: sFamilyClass },
    post: { isFixedPitch: isFixedPitch },
    head: { macStyle: { italic: Boolean(macStyle & 2) } },
    characterSet: characterSet,
    hasCodePoint: hasCodePoint,
    glyphForCodePoint: glyphForCodePoint,
    layout: layout
  };
}

export function createTtfFontkitAdapter(parsedCacheMap) {
  return {
    create: async function (fontData) {
      var bytes = fontData instanceof Uint8Array ? fontData : new Uint8Array(fontData);
      var parsed = parseTtfFont(bytes);
      if (parsedCacheMap) {
        parsedCacheMap.set(bytes, parsed);
      }
      return parsed;
    }
  };
}

/* ----- Arabic Shaping + BiDi Reordering Engine ----- */
export function shapeArabicText(logicalText, hasCodePointFn) {
  var cps = [];
  var str = String(logicalText || '');
  for (var i = 0; i < str.length; ) {
    var cp = str.codePointAt(i);
    cps.push(cp);
    i += cp > 0xFFFF ? 2 : 1;
  }

  var hasGlyph = typeof hasCodePointFn === 'function' ? hasCodePointFn : function () { return true; };

  function joinsNext(cp) {
    var f = ARABIC_FORMS[cp];
    return Boolean(f && f[2] !== null && f[3] !== null);
  }

  function joinsPrev(cp) {
    var f = ARABIC_FORMS[cp];
    return Boolean(f && f[1] !== null);
  }

  function pickForm(baseCp, idx) {
    var forms = ARABIC_FORMS[baseCp];
    if (!forms) return baseCp;
    var candidate = forms[idx];
    if (candidate && hasGlyph(candidate)) return candidate;
    return baseCp;
  }

  // Filter transparent diacritic positions so adjacency looks across marks
  function findPrevNonMark(index) {
    for (var j = index - 1; j >= 0; j--) {
      if (!isArabicMark(cps[j])) return cps[j];
    }
    return 0;
  }

  function findNextNonMarkInfo(index) {
    for (var j = index + 1; j < cps.length; j++) {
      if (!isArabicMark(cps[j])) return { idx: j, cp: cps[j] };
    }
    return null;
  }

  var out = [];
  for (var p = 0; p < cps.length; p++) {
    var cur = cps[p];
    if (isArabicMark(cur)) {
      out.push(cur);
      continue;
    }

    var formEntry = ARABIC_FORMS[cur];
    if (!formEntry) {
      out.push(cur);
      continue;
    }

    var prevCp = findPrevNonMark(p);
    var prevConnects = joinsNext(prevCp);

    // Check Lam + optional marks + Alif ligature
    if (cur === 0x0644) {
      var nxtInfo = findNextNonMarkInfo(p);
      if (nxtInfo && LAM_ALEF_LIGATURES[nxtInfo.cp]) {
        var ligPair = LAM_ALEF_LIGATURES[nxtInfo.cp];
        var ligCp = prevConnects ? ligPair[1] : ligPair[0];
        if (hasGlyph(ligCp)) {
          out.push(ligCp);
          // Preserve any marks that sat between Lam and Alif
          for (var m = p + 1; m < nxtInfo.idx; m++) {
            out.push(cps[m]);
          }
          p = nxtInfo.idx;
          continue;
        }
      }
    }

    var nxt = findNextNonMarkInfo(p);
    var nextConnects = Boolean(nxt && joinsPrev(nxt.cp));
    var canJoinNext = joinsNext(cur) && nextConnects;
    var canJoinPrev = joinsPrev(cur) && prevConnects;

    var formIdx = 0; // isolated
    if (canJoinPrev && canJoinNext) formIdx = 3; // medial
    else if (canJoinPrev) formIdx = 1;           // final
    else if (canJoinNext) formIdx = 2;           // initial

    out.push(pickForm(cur, formIdx));
  }

  return out;
}

function buildRtlClustersAndReverse(shapedCodePoints) {
  // Keep combining marks immediately following their base glyph inside the same cluster
  // so reversing RTL order never separates a diacritic from its letter!
  var clusters = [];
  for (var i = 0; i < shapedCodePoints.length; i++) {
    var cp = shapedCodePoints[i];
    if (isArabicMark(cp) && clusters.length > 0) {
      clusters[clusters.length - 1].push(cp);
    } else {
      clusters.push([cp]);
    }
  }

  var visualCps = [];
  for (var c = clusters.length - 1; c >= 0; c--) {
    var cl = clusters[c];
    for (var k = 0; k < cl.length; k++) {
      var v = cl[k];
      var ch = String.fromCodePoint(v);
      if (MIRROR_BRACKETS[ch]) {
        v = MIRROR_BRACKETS[ch].codePointAt(0);
      }
      visualCps.push(v);
    }
  }
  return visualCps;
}

function classifyCodePoint(cp) {
  if (isArabicStrongChar(cp)) {
    if (isDigitChar(cp)) return 'num';
    if (isArabicNeutralMarkOrPunct(cp)) return 'rtl';
    return 'rtl';
  }
  if (isLtrStrongChar(cp)) return 'ltr';
  if (isDigitChar(cp)) return 'num';
  return 'neutral';
}

export function preparePdfVisualText(logicalText, lineDir, hasCodePointFn) {
  var cleaned = String(logicalText || '')
    .replace(/\r/g, '')
    .replace(/[\u200B\u200E\u200F\uFEFF]/g, '')
    .replace(/\t/g, '  ');
  if (!cleaned) return '';

  var baseDir = lineDir === 'rtl' ? 'rtl' : 'ltr';
  var hasGlyph = typeof hasCodePointFn === 'function' ? hasCodePointFn : function () { return true; };

  // Shape Arabic characters first while everything is in true logical order
  var shaped = shapeArabicText(cleaned, hasGlyph);

  // Filter out unmapped exotic codepoints cleanly so embedded TTF never leaves tofu boxes
  var filtered = [];
  for (var i = 0; i < shaped.length; i++) {
    var cp = shaped[i];
    if (hasGlyph(cp)) {
      filtered.push(cp);
    } else if (cp === 0x2713) {
      filtered.push(0x78); // safe fallback
    } else {
      filtered.push(0x20);
    }
  }
  if (!filtered.length) return '';

  // Segment into BiDi directional runs
  var runs = [];
  for (var j = 0; j < filtered.length; j++) {
    var code = filtered[j];
    var cls = classifyCodePoint(code);
    if (!runs.length || runs[runs.length - 1].cls !== cls) {
      runs.push({ cls: cls, cps: [code] });
    } else {
      runs[runs.length - 1].cps.push(code);
    }
  }

  // Resolve neutrals between matching strong types or base direction
  for (var r = 0; r < runs.length; r++) {
    if (runs[r].cls !== 'neutral') continue;
    var prevCls = r > 0 ? runs[r - 1].cls : baseDir;
    var nextCls = r + 1 < runs.length ? runs[r + 1].cls : baseDir;
    var pDir = prevCls === 'rtl' ? 'rtl' : 'ltr';
    var nDir = nextCls === 'rtl' ? 'rtl' : 'ltr';
    if (pDir === nDir) {
      runs[r].dir = pDir;
    } else if (prevCls === 'num' && nextCls === 'num') {
      // Keep separators like "12.5" or "2026-12-06" LTR between numbers
      runs[r].dir = 'ltr';
    } else {
      runs[r].dir = baseDir;
    }
  }

  for (var r2 = 0; r2 < runs.length; r2++) {
    if (!runs[r2].dir) {
      runs[r2].dir = runs[r2].cls === 'rtl' ? 'rtl' : 'ltr';
    }
  }

  // Merge adjacent runs with the same resolved direction so clusters stay intact
  var merged = [];
  for (var r3 = 0; r3 < runs.length; r3++) {
    var curRun = runs[r3];
    if (merged.length && merged[merged.length - 1].dir === curRun.dir) {
      for (var q = 0; q < curRun.cps.length; q++) {
        merged[merged.length - 1].cps.push(curRun.cps[q]);
      }
    } else {
      merged.push({ dir: curRun.dir, cps: curRun.cps.slice() });
    }
  }

  var visualOrder = baseDir === 'rtl' ? merged.reverse() : merged;
  var outStr = '';
  for (var v = 0; v < visualOrder.length; v++) {
    var run = visualOrder[v];
    var finalCps = run.dir === 'rtl' ? buildRtlClustersAndReverse(run.cps) : run.cps;
    for (var u = 0; u < finalCps.length; u++) {
      outStr += String.fromCodePoint(finalCps[u]);
    }
  }

  return outStr;
}

/* ----- Local Font Loader (100% Same-Origin) ----- */
function resolveAssetUrl(relPath) {
  var base = (typeof window !== 'undefined' && window.imgsfix && window.imgsfix.BASE)
    ? window.imgsfix.BASE
    : '/';
  var cleanBase = String(base).replace(/\/?$/, '/');
  return cleanBase + String(relPath).replace(/^\/+/, '');
}

export async function loadLocalPdfFontBytes() {
  if (!cachedFontBuffers.regular) {
    var resReg = await fetch(resolveAssetUrl(PDF_FONT_PATHS.regular));
    if (!resReg.ok) throw new Error('Failed to load regular PDF font');
    cachedFontBuffers.regular = new Uint8Array(await resReg.arrayBuffer());
  }
  if (!cachedFontBuffers.bold) {
    var resBold = await fetch(resolveAssetUrl(PDF_FONT_PATHS.bold));
    if (!resBold.ok) throw new Error('Failed to load bold PDF font');
    cachedFontBuffers.bold = new Uint8Array(await resBold.arrayBuffer());
  }
  return {
    regular: cachedFontBuffers.regular,
    bold: cachedFontBuffers.bold
  };
}

/* ----- Color & Font Utilities ----- */
function parsePdfColor(cssColor) {
  var s = String(cssColor || '#0f172a').trim();
  if (s.charAt(0) === '#') {
    var hex = s.slice(1);
    if (hex.length === 3) {
      hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
    }
    var r = parseInt(hex.slice(0, 2), 16) / 255;
    var g = parseInt(hex.slice(2, 4), 16) / 255;
    var b = parseInt(hex.slice(4, 6), 16) / 255;
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
      return { color: rgb(r, g, b), opacity: 1 };
    }
  }
  var m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (m) {
    var rr = Math.max(0, Math.min(255, Number(m[1]))) / 255;
    var gg = Math.max(0, Math.min(255, Number(m[2]))) / 255;
    var bb = Math.max(0, Math.min(255, Number(m[3]))) / 255;
    var aa = m[4] !== undefined ? Math.max(0, Math.min(1, Number(m[4]))) : 1;
    return { color: rgb(rr, gg, bb), opacity: aa };
  }
  return { color: rgb(0.06, 0.09, 0.16), opacity: 1 };
}

function isWinAnsiPrintable(str) {
  var s = String(str || '');
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if ((c >= 0x20 && c <= 0x7E) || (c >= 0xA0 && c <= 0xFF && c !== 0xAD)) continue;
    return false;
  }
  return true;
}

function hasAnyArabicChar(str) {
  var s = String(str || '');
  for (var i = 0; i < s.length; i++) {
    if (isArabicStrongChar(s.charCodeAt(i))) return true;
  }
  return false;
}

function clampTextWidthPt(str, font, sizePt) {
  if (!str) return 0;
  try {
    return font.widthOfTextAtSize(str, sizePt);
  } catch (_e) {
    return str.length * sizePt * 0.55;
  }
}

function measureFittedFontSize(visualStr, font, desiredSizePt, maxWidthPt) {
  if (!visualStr || !maxWidthPt || maxWidthPt <= 0) return desiredSizePt;
  var w = clampTextWidthPt(visualStr, font, desiredSizePt);
  if (w <= maxWidthPt || w <= 0) return desiredSizePt;
  return Math.max(4, desiredSizePt * (maxWidthPt / w));
}

function toArabicIndicDigits(n) {
  var map = ['\u0660', '\u0661', '\u0662', '\u0663', '\u0664', '\u0665', '\u0666', '\u0667', '\u0668', '\u0669'];
  return String(n).replace(/\d/g, function (d) {
    return map[Number(d)];
  });
}

function detectTextDirection(text, forcedDir, defaultRtl) {
  if (forcedDir === 'rtl' || forcedDir === 'ltr') return forcedDir;
  var s = String(text || '');
  for (var i = 0; i < s.length; i++) {
    var code = s.charCodeAt(i);
    if (isArabicStrongChar(code) || (code >= 0x0590 && code <= 0x05FF)) return 'rtl';
    if (isLtrStrongChar(code)) return 'ltr';
  }
  return defaultRtl ? 'rtl' : 'ltr';
}

/* ----- Vector PDF Exporter for Paginated Markdown / Code Documents ----- */
export async function exportMarkdownToVectorPdf(opts) {
  var pages = opts.pages && opts.pages.length ? opts.pages : [{ pageNum: 1, totalPages: 1, blocks: [] }];
  var metrics = opts.metrics;
  var theme = opts.theme;
  var cfg = opts.state || {};
  var parsedCache = new Map();

  var outPdf = await PDFDocument.create();
  outPdf.registerFontkit(createTtfFontkitAdapter(parsedCache));

  var regularBytes = opts.fontBytesRegular;
  var boldBytes = opts.fontBytesBold;
  if (!regularBytes || !boldBytes) {
    var loaded = await loadLocalPdfFontBytes();
    regularBytes = regularBytes || loaded.regular;
    boldBytes = boldBytes || loaded.bold;
  }

  var parsedRegular = parseTtfFont(regularBytes);
  var parsedBold = parseTtfFont(boldBytes);

  var cairoReg = await outPdf.embedFont(regularBytes, { subset: false });
  var cairoBold = await outPdf.embedFont(boldBytes, { subset: false });
  var courierReg = await outPdf.embedFont(StandardFonts.Courier);
  var courierBold = await outPdf.embedFont(StandardFonts.CourierBold);

  var s = metrics.ptW / metrics.pxW; // 0.75 (96 DPI px -> 72 DPI pt)
  var basePx = Number(cfg.fontSize || 15);
  var lhRatio = Number(opts.lineHeightRatio || 1.62);
  var linePx = basePx * lhRatio;
  var mPx = metrics.margin;
  var xLeftPx = mPx;
  var xRightPx = metrics.pxW - mPx;
  var contentWPx = xRightPx - xLeftPx;

  var paperCol = parsePdfColor(theme.paperBg);
  var textCol = parsePdfColor(theme.text);
  var mutedCol = parsePdfColor(theme.muted);
  var accentCol = parsePdfColor(theme.accent);
  var borderCol = parsePdfColor(theme.border);
  var quoteBgCol = parsePdfColor(theme.quoteBg);
  var thBgCol = parsePdfColor(theme.thBg);
  var codeBgCol = parsePdfColor(theme.codeBg);
  var codeFgCol = parsePdfColor(theme.codeFg);
  var codeBorderCol = parsePdfColor(theme.codeBorder);
  var codeGutterFgCol = parsePdfColor(theme.codeGutterFg || 'rgba(148, 163, 184, 0.72)');
  var codeGutterBorderCol = parsePdfColor(theme.codeGutterBorder || 'rgba(148, 163, 184, 0.22)');
  var inlineCodeBgCol = parsePdfColor(theme.inlineCodeBg);
  var inlineCodeFgCol = parsePdfColor(theme.inlineCodeFg);
  var kwCol = parsePdfColor('#7dd3fc');
  var strCol = parsePdfColor('#86efac');
  var numCol = parsePdfColor('#fca5a5');
  var cmtCol = parsePdfColor('#94a3b8');
  var whiteCol = { color: rgb(1, 1, 1), opacity: 1 };

  var ptH = metrics.ptH;
  var ptW = metrics.ptW;

  function pxToX(px) {
    return px * s;
  }

  function pxToY(topPx) {
    return ptH - topPx * s;
  }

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
    var optsRect = {
      x: pxToX(xPx),
      y: ptH - (topYPx + hPx) * s,
      width: wPx * s,
      height: hPx * s,
      borderColor: colObj.color,
      borderOpacity: colObj.opacity,
      borderWidth: Math.max(0.5, (lineWPx || 1) * s)
    };
    if (fillColObj && fillColObj.opacity > 0) {
      optsRect.color = fillColObj.color;
      optsRect.opacity = fillColObj.opacity;
    }
    page.drawRectangle(optsRect);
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

  function getFontSpec(isBold, isCode) {
    if (isCode) {
      return {
        font: isBold ? courierBold : courierReg,
        parsed: isBold ? parsedBold : parsedRegular,
        fallbackFont: isBold ? cairoBold : cairoReg,
        isCourier: true
      };
    }
    return {
      font: isBold ? cairoBold : cairoReg,
      parsed: isBold ? parsedBold : parsedRegular,
      fallbackFont: isBold ? cairoBold : cairoReg,
      isCourier: false
    };
  }

  function hasCairoGlyph(cp) {
    return parsedRegular.hasCodePoint(cp);
  }

  function drawVectorText(page, rawText, xPx, topYPx, fontPx, dir, align, colObj, isBold, isCode, maxWPx) {
    if (!rawText) return 0;
    var spec = getFontSpec(isBold, isCode);
    var sizePt = fontPx * s;
    var baselineTopPx = topYPx + fontPx * 0.86;
    var pdfY = pxToY(baselineTopPx);

    if (spec.isCourier && isWinAnsiPrintable(rawText)) {
      var safeCode = String(rawText).replace(/\t/g, '  ');
      var fittedPt = maxWPx ? measureFittedFontSize(safeCode, spec.font, sizePt, maxWPx * s) : sizePt;
      var wPt = clampTextWidthPt(safeCode, spec.font, fittedPt);
      var drawX = align === 'right'
        ? pxToX(xPx) - wPt
        : (align === 'center' ? pxToX(xPx) - wPt / 2 : pxToX(xPx));
      page.drawText(safeCode, {
        x: drawX,
        y: pdfY,
        size: fittedPt,
        font: spec.font,
        color: colObj.color,
        opacity: colObj.opacity
      });
      return wPt / s;
    }

    var useFont = spec.isCourier ? spec.fallbackFont : spec.font;
    var textDir = dir || (hasAnyArabicChar(rawText) ? 'rtl' : 'ltr');
    var visual = preparePdfVisualText(rawText, textDir, hasCairoGlyph);
    if (!visual) return 0;

    var fittedSizePt = maxWPx ? measureFittedFontSize(visual, useFont, sizePt, maxWPx * s) : sizePt;
    var widthPt = clampTextWidthPt(visual, useFont, fittedSizePt);
    var xPt = align === 'right'
      ? pxToX(xPx) - widthPt
      : (align === 'center' ? pxToX(xPx) - widthPt / 2 : pxToX(xPx));

    page.drawText(visual, {
      x: xPt,
      y: pdfY,
      size: fittedSizePt,
      font: useFont,
      color: colObj.color,
      opacity: colObj.opacity
    });
    return widthPt / s;
  }

  function drawVisualLinesVector(page, visualLines, xLeft, xRight, startY, linePx, fontPx, isBoldBlock, isItalicBlock, baseColObj) {
    var curY = startY;
    var lineMaxW = Math.max(20, xRight - xLeft);

    for (var i = 0; i < visualLines.length; i++) {
      var vl = visualLines[i];
      var isRtl = vl.dir === 'rtl';
      var segs = vl.segments || [];

      if (vl.isEmpty || (segs.length === 1 && segs[0].kind === 'text' && segs[0].text === '')) {
        curY += linePx;
        continue;
      }

      if (segs.length === 1 && segs[0].kind === 'text') {
        drawVectorText(
          page,
          segs[0].text,
          isRtl ? xRight : xLeft,
          curY,
          fontPx,
          isRtl ? 'rtl' : 'ltr',
          isRtl ? 'right' : 'left',
          baseColObj || textCol,
          isBoldBlock,
          false,
          lineMaxW
        );
        curY += linePx;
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
            var codeFontR = isWinAnsiPrintable(codeStrR) ? courierReg : cairoReg;
            var codeVisR = isWinAnsiPrintable(codeStrR) ? codeStrR : preparePdfVisualText(codeStrR, 'ltr', hasCairoGlyph);
            var wCodeR = clampTextWidthPt(codeVisR, codeFontR, fontPx * s) / s;
            fillRectPx(page, cursorR - wCodeR - 6, curY + fontPx * 0.02, wCodeR + 6, fontPx * 1.24, inlineCodeBgCol);
            drawVectorText(page, codeStrR, cursorR - 3, curY + fontPx * 0.08, fontPx, 'ltr', 'right', inlineCodeFgCol, false, true, lineMaxW);
            cursorR -= (wCodeR + 8);
          } else {
            var segColR = sgR.kind === 'link' ? accentCol : (baseColObj || textCol);
            var segWR = drawVectorText(page, sgR.text, cursorR, curY, fontPx, 'rtl', 'right', segColR, isBoldR, false, lineMaxW);
            if (sgR.kind === 'strike' && segWR > 0) {
              drawLinePx(page, cursorR - segWR, curY + fontPx * 0.56, cursorR, curY + fontPx * 0.56, segColR, Math.max(0.9, fontPx * 0.08));
            } else if (sgR.kind === 'link' && segWR > 0) {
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
            var codeFontL = isWinAnsiPrintable(codeStrL) ? courierReg : cairoReg;
            var codeVisL = isWinAnsiPrintable(codeStrL) ? codeStrL : preparePdfVisualText(codeStrL, 'ltr', hasCairoGlyph);
            var wCodeL = clampTextWidthPt(codeVisL, codeFontL, fontPx * s) / s;
            fillRectPx(page, cursorL, curY + fontPx * 0.02, wCodeL + 6, fontPx * 1.24, inlineCodeBgCol);
            drawVectorText(page, codeStrL, cursorL + 3, curY + fontPx * 0.08, fontPx, 'ltr', 'left', inlineCodeFgCol, false, true, lineMaxW);
            cursorL += (wCodeL + 8);
          } else {
            var segColL = sgL.kind === 'link' ? accentCol : (baseColObj || textCol);
            var segWL = drawVectorText(page, sgL.text, cursorL, curY, fontPx, 'ltr', 'left', segColL, isBoldL, false, lineMaxW);
            if (sgL.kind === 'strike' && segWL > 0) {
              drawLinePx(page, cursorL, curY + fontPx * 0.56, cursorL + segWL, curY + fontPx * 0.56, segColL, Math.max(0.9, fontPx * 0.08));
            } else if (sgL.kind === 'link' && segWL > 0) {
              drawLinePx(page, cursorL, curY + fontPx * 1.05, cursorL + segWL, curY + fontPx * 1.05, segColL, Math.max(0.8, fontPx * 0.07));
            }
            cursorL += segWL;
          }
        }
      }
      curY += linePx;
    }

    return curY;
  }

  for (var pIdx = 0; pIdx < pages.length; pIdx++) {
    if (opts.shouldCancel && opts.shouldCancel()) {
      return { cancelled: true, bytes: null };
    }
    if (opts.onProgress && (pIdx === 0 || pIdx === pages.length - 1 || pIdx % 10 === 0)) {
      opts.onProgress(pIdx + 1, pages.length);
    }

    var pageModel = pages[pIdx];
    var pdfPage = outPdf.addPage([ptW, ptH]);

    // Paper background
    if (theme.paperBg.toLowerCase() !== '#ffffff') {
      pdfPage.drawRectangle({
        x: 0,
        y: 0,
        width: ptW,
        height: ptH,
        color: paperCol.color,
        opacity: paperCol.opacity,
        borderWidth: 0
      });
    }

    // 1. Header safe zone
    var curY = mPx;
    if (metrics.headerH > 0 && cfg.headerText && cfg.headerText.trim()) {
      var hdrTrim = cfg.headerText.trim();
      var hdrDir = detectTextDirection(hdrTrim, cfg.dir === 'auto' ? null : cfg.dir, opts.defaultRtl);
      drawVectorText(
        pdfPage,
        hdrTrim,
        hdrDir === 'rtl' ? xRightPx : xLeftPx,
        curY + 2,
        10.5,
        hdrDir,
        hdrDir === 'rtl' ? 'right' : 'left',
        mutedCol,
        true,
        false,
        contentWPx
      );
      drawLinePx(pdfPage, xLeftPx, curY + 24, xRightPx, curY + 24, borderCol, 1);
      curY += metrics.headerH;
    }

    // 2. Document body blocks
    var blocks = pageModel ? pageModel.blocks : [];
    for (var b = 0; b < blocks.length; b++) {
      var blk = blocks[b];

      if (blk.type === 'heading') {
        var hScale = blk.level === 1 ? 1.72 : (blk.level === 2 ? 1.34 : 1.12);
        var hPx = basePx * hScale;
        var hLine = hPx * 1.26;
        if (blk.level > 1) curY += basePx * 0.28;
        curY = drawVisualLinesVector(
          pdfPage,
          blk.visualLines || [],
          xLeftPx,
          xRightPx,
          curY,
          hLine,
          hPx,
          true,
          false,
          blk.level === 1 ? accentCol : textCol
        );
        if (blk.level === 1) {
          drawLinePx(pdfPage, xLeftPx, curY + 2, xRightPx, curY + 2, borderCol, 1.5);
          curY += basePx * 0.55;
        } else {
          curY += basePx * 0.35;
        }
      } else if (blk.type === 'paragraph') {
        curY = drawVisualLinesVector(pdfPage, blk.visualLines || [], xLeftPx, xRightPx, curY, linePx, basePx, false, false, textCol);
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
        if (blk.dir === 'rtl') {
          fillRectPx(pdfPage, xRightPx - barW, curY, barW, qH, accentCol);
        } else {
          fillRectPx(pdfPage, xLeftPx, curY, barW, qH, accentCol);
        }

        drawVisualLinesVector(
          pdfPage,
          blk.visualLines || [],
          xLeftPx + qPadX + (blk.dir === 'ltr' ? barW : 0),
          xRightPx - qPadX - (blk.dir === 'rtl' ? barW : 0),
          curY + qPadY,
          linePx,
          basePx,
          false,
          false,
          textCol
        );
        curY += qH + (blk.isLastSlice !== false ? basePx * 0.6 : 4);
      } else if (blk.type === 'ul' || blk.type === 'ol' || blk.type === 'tasklist') {
        var indent = basePx * 1.45;
        var itemGap = basePx * 0.25;
        var startNum = blk.startIndex || 1;
        var items = blk.items || [];
        for (var idx = 0; idx < items.length; idx++) {
          var item = items[idx];
          var isItemRtl = item.dir === 'rtl';
          if (blk.type === 'tasklist') {
            var boxSz = basePx * 0.96;
            var boxX = isItemRtl ? (xRightPx - boxSz - 2) : (xLeftPx + 2);
            var boxY = curY + basePx * 0.25;
            if (item.checked) {
              fillRectPx(pdfPage, boxX, boxY, boxSz, boxSz, accentCol);
              // Crisp vector checkmark instead of Unicode character missing from TTF
              drawLinePx(pdfPage, boxX + boxSz * 0.22, boxY + boxSz * 0.54, boxX + boxSz * 0.44, boxY + boxSz * 0.76, whiteCol, 1.8);
              drawLinePx(pdfPage, boxX + boxSz * 0.44, boxY + boxSz * 0.76, boxX + boxSz * 0.80, boxY + boxSz * 0.28, whiteCol, 1.8);
            } else {
              strokeRectPx(pdfPage, boxX, boxY, boxSz, boxSz, accentCol, 1.4, null);
            }
          } else {
            var numVal = startNum + idx;
            var marker = blk.type === 'ol' ? ((isItemRtl ? toArabicIndicDigits(numVal) : String(numVal)) + '.') : '\u2022';
            drawVectorText(
              pdfPage,
              marker,
              isItemRtl ? (xRightPx - 3) : (xLeftPx + 3),
              curY,
              basePx,
              item.dir,
              isItemRtl ? 'right' : 'left',
              accentCol,
              true,
              false,
              indent
            );
          }

          curY = drawVisualLinesVector(
            pdfPage,
            item.visualLines || [],
            isItemRtl ? xLeftPx : xLeftPx + indent,
            isItemRtl ? xRightPx - indent : xRightPx,
            curY,
            linePx,
            basePx,
            false,
            false,
            textCol
          );
          curY += itemGap;
        }
        curY += (blk.isLastSlice !== false ? basePx * 0.45 : 4);
      } else if (blk.type === 'code') {
        var codePx = basePx * 0.84;
        var codeLinePx = codePx * 1.52;
        var codePad = 10;
        var headH = blk.showHead ? 22 : 0;
        var cLines = blk.lines || [];
        var blockH = headH + codePad * 1.8 + cLines.length * codeLinePx;
        var hasNums = Boolean(cfg.codeLineNumbers && blk.gutterW > 0);
        var gutterW = hasNums ? blk.gutterW : 0;
        var codeStartX = hasNums ? (xLeftPx + gutterW + 10) : (xLeftPx + codePad);
        var maxCodeTextW = Math.max(40, (xRightPx - codePad) - codeStartX);

        strokeRectPx(pdfPage, xLeftPx, curY, contentWPx, blockH, codeBorderCol, 1, codeBgCol);

        if (blk.showHead) {
          fillRectPx(pdfPage, xLeftPx + 1, curY + 1, contentWPx - 2, headH - 1, { color: rgb(1, 1, 1), opacity: 0.06 });
          drawVectorText(pdfPage, String(blk.lang || 'code').toUpperCase(), xLeftPx + codePad, curY + 5, basePx * 0.72, 'ltr', 'left', cmtCol, true, true, contentWPx - 20);
        }

        if (hasNums) {
          var sepX = xLeftPx + gutterW;
          drawLinePx(pdfPage, sepX, curY + (blk.showHead ? headH : 1), sepX, curY + blockH - 1, codeGutterBorderCol, 1);
        }

        var cy = curY + headH + codePad * 0.85;
        for (var wr = 0; wr < cLines.length; wr++) {
          var rowEntry = cLines[wr];
          if (hasNums && rowEntry.lineNum) {
            drawVectorText(pdfPage, String(rowEntry.lineNum), xLeftPx + gutterW - 8, cy, codePx, 'ltr', 'right', codeGutterFgCol, false, true, gutterW - 10);
          }

          var toks = rowEntry.tokens || [];
          var cx = codeStartX;
          for (var tkIdx = 0; tkIdx < toks.length; tkIdx++) {
            var tk = toks[tkIdx];
            var tkCol = codeFgCol;
            var tkBold = false;
            if (tk.type === 'kw') { tkCol = kwCol; tkBold = true; }
            else if (tk.type === 'str') tkCol = strCol;
            else if (tk.type === 'num') tkCol = numCol;
            else if (tk.type === 'cmt') tkCol = cmtCol;

            var tkAvail = Math.max(12, xRightPx - codePad - cx);
            var tkAdvance = drawVectorText(pdfPage, tk.text, cx, cy, codePx, 'ltr', 'left', tkCol, tkBold, true, tkAvail);
            cx += Math.min(tkAdvance, tkAvail);
          }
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
            if (visualCol > 0) {
              drawLinePx(pdfPage, cellX, curY, cellX, curY + rowH, borderCol, 1);
            }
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

    // 3. Footer safe zone
    if (metrics.footerH > 0 && pageModel) {
      var footerZoneTop = metrics.pxH - mPx - metrics.footerH;
      drawLinePx(pdfPage, xLeftPx, footerZoneTop + 8, xRightPx, footerZoneTop + 8, borderCol, 0.85);
      var useRtlFooter = cfg.dir === 'rtl' || (cfg.dir === 'auto' && opts.defaultRtl);
      var ftrLabel = useRtlFooter
        ? ('\u0635\u0641\u062D\u0629 ' + toArabicIndicDigits(pageModel.pageNum) + ' \u0645\u0646 ' + toArabicIndicDigits(pageModel.totalPages))
        : ('Page ' + pageModel.pageNum + ' of ' + pageModel.totalPages);
      drawVectorText(pdfPage, ftrLabel, metrics.pxW / 2, footerZoneTop + 17, 11, useRtlFooter ? 'rtl' : 'ltr', 'center', mutedCol, true, false, contentWPx);
    }

    // Periodic cooperative yield every 25 pages so large 300+ page exports stay responsive
    if (pIdx > 0 && pIdx % 25 === 0 && typeof opts.yieldUi === 'function') {
      await opts.yieldUi();
    }
  }

  if (opts.shouldCancel && opts.shouldCancel()) {
    return { cancelled: true, bytes: null };
  }

  if (opts.onProgress) {
    opts.onProgress(pages.length, pages.length);
  }

  var outBytes = await outPdf.save();
  return { cancelled: false, bytes: outBytes };
}
