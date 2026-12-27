// quick-tools note: the Fill & sign code of the legacy PDF Toolkit page (public/pdf/index.html
// before issue #31), kept working until #32 and #33 rewrite it. src/tools/pdf/sign/main.ts
// loads it after setting the globals the legacy page had: pdfjsLib (pdfjs-dist), PDFLib
// (pdf-lib 1.17.1, the version the code was written for) and __pdfWorkerMode. The three
// scripts of the legacy page follow unchanged, except for these changes in the third:
//  - the code that switched between the two tabs is replaced by fillActive(), always true;
//  - the call that opened the tab for pdf/#sign is replaced by updateScrollPadding().
// Not linted, formatted or type-checked, like the pages in public/.

// ---------- core: page ranges, ZIP, building PDFs (no DOM; also loaded by tests) ----------
var PdfCore = (function () {
  'use strict';

  // "1-3, 7, 10-" -> [[0,1,2],[6],[9,...]] (0-based). Also "-4" (from the start) and "5-" (to the end).
  function parseRanges(spec, count) {
    var parts = spec.split(/[,;]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!parts.length) return { error: 'Type the page ranges, like 1-3, 4, 5-.' };
    var groups = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], a, b, m;
      if ((m = /^(\d+)$/.exec(p))) { a = b = +m[1]; }
      else if ((m = /^(\d*)\s*[-–—]\s*(\d*)$/.exec(p)) && (m[1] || m[2])) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : count; }
      else return { error: '“' + p + '” isn’t a page or range. Use forms like 3, 1-4 or 6-.' };
      if (a < 1 || b > count || a > count) return { error: 'There ' + (count === 1 ? 'is only 1 page' : 'are only ' + count + ' pages') + ', so “' + p + '” doesn’t fit.' };
      if (a > b) return { error: '“' + p + '” runs backwards. Write it as ' + b + '-' + a + '.' };
      var g = [];
      for (var k = a; k <= b; k++) g.push(k - 1);
      groups.push(g);
    }
    return { groups: groups };
  }

  function splitEvery(n, count) {
    var groups = [];
    for (var i = 0; i < count; i += n) {
      var g = [];
      for (var k = i; k < Math.min(i + n, count); k++) g.push(k);
      groups.push(g);
    }
    return groups;
  }

  var CRC = null;
  function crc32(bytes) {
    if (!CRC) {
      CRC = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) crc = CRC[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  // A ZIP with stored (uncompressed) entries; PDFs are already compressed inside.
  function zip(files) {
    var enc = new TextEncoder(), chunks = [], central = [], offset = 0;
    var now = new Date();
    var time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = f.bytes, crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);   // UTF-8 names
      h.setUint16(8, 0, true); h.setUint16(10, time, true); h.setUint16(12, date, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      chunks.push(new Uint8Array(h.buffer), name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true); c.setUint16(12, time, true); c.setUint16(14, date, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var cdSize = central.reduce(function (s, a) { return s + a.length; }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
    var all = chunks.concat(central, [new Uint8Array(e.buffer)]);
    var out = new Uint8Array(all.reduce(function (s, a) { return s + a.length; }, 0)), pos = 0;
    all.forEach(function (a) { out.set(a, pos); pos += a.length; });
    return out;
  }

  // JPEG EXIF orientation (1-8), or 1 when there is none.
  function jpegOrientation(bytes) {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
    var i = 2;
    while (i + 4 < bytes.length) {
      if (bytes[i] !== 0xff) return 1;
      while (i + 1 < bytes.length && bytes[i + 1] === 0xff) i++;   // fill bytes before a marker are allowed
      var marker = bytes[i + 1];
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }   // markers without a length
      var len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker === 0xe1 && bytes[i + 4] === 0x45 && bytes[i + 5] === 0x78 && bytes[i + 6] === 0x69 && bytes[i + 7] === 0x66) {
        var t = i + 10, le = bytes[t] === 0x49;
        var u16 = function (o) { return le ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1]; };
        var u32 = function (o) { return le ? (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0 : ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0; };
        var ifd = t + u32(t + 4), n = u16(ifd);
        for (var k = 0; k < n; k++) {
          var ent = ifd + 2 + k * 12;
          if (u16(ent) === 0x0112) { var v = u16(ent + 8); return v >= 1 && v <= 8 ? v : 1; }
        }
        return 1;
      }
      if (marker === 0xda) return 1;   // start of image data: no EXIF before it
      i += 2 + len;
    }
    return 1;
  }

  var SIZES = { a4: [595.28, 841.89], letter: [612, 792] };

  var ANNOT_SUBTYPES = ['Text', 'Link', 'FreeText', 'Line', 'Square', 'Circle', 'Polygon', 'PolyLine', 'Highlight',
    'Underline', 'Squiggly', 'StrikeOut', 'Stamp', 'Caret', 'Ink', 'Popup', 'FileAttachment', 'Sound', 'Movie', 'Widget',
    'Screen', 'PrinterMark', 'TrapNet', 'Watermark', '3D', 'Redact', 'RichMedia', 'Projection'];
  var RESOURCE_KINDS = ['Font', 'XObject', 'ExtGState', 'ColorSpace', 'Pattern', 'Shading', 'Properties'];

  // Every name (without its slash) written in a content stream, or null if it can't be decoded.
  // Over-inclusive on purpose (names inside strings count too): it's only used to decide which
  // resources a stream might use.
  function contentNames(PDFLib, ctx, contents) {
    var parts = [], names = new Set();
    if (contents instanceof PDFLib.PDFArray) { for (var i = 0; i < contents.size(); i++) parts.push(contents.get(i)); }
    else parts.push(contents);
    for (var p = 0; p < parts.length; p++) {
      var s = parts[p] instanceof PDFLib.PDFRef ? ctx.lookup(parts[p]) : parts[p];
      if (!(s instanceof PDFLib.PDFRawStream)) return null;
      var bytes;
      try { bytes = PDFLib.decodePDFRawStream(s).decode(); } catch (e) { return null; }
      var text = '';
      for (var k = 0; k < bytes.length; k += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
      var re = /\/([^\s\/\[\]()<>{}%]*)/g, m;
      while ((m = re.exec(text))) names.add(m[1].replace(/#([0-9a-fA-F]{2})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); }));
    }
    return names;
  }

  // Before copying pages, make sure nothing from pages the user removed can come along hidden.
  // pdf-lib's copyPages copies everything reachable from a page, and many things can lead from
  // one page to another: links, form buttons and page actions, annotations' /P, reply comments
  // (/IRT), popups, form-field trees (/Parent, /Kids), article beads, inherited attributes, and
  // resource dictionaries shared by all pages (which list every page's images and forms). So:
  //  - each page's resources (and each form's) are cut down to the names its content uses,
  //    with those used by forms it draws that have no resources of their own;
  //  - everything a page can reach is walked, and references to any page, page-tree node or the
  //    catalog, and to annotations other than through a page's own /Annots, are cut, as are
  //    /Parent, /IRT and /Fields links between annotations and form fields;
  //  - internal links, which could only lead nowhere after that, are removed (web links stay).
  // Kept pages look the same; form fields lose their field structure (copyPages never carried
  // the form over anyway). Runs once per document; the walk is shared, so it's linear in size.
  function stripPageReferences(PDFLib, doc) {
    if (doc.__quickToolsStripped) return;
    doc.__quickToolsStripped = true;
    var N = PDFLib.PDFName, ctx = doc.context;
    var TYPE = N.of('Type'), PAGE = N.of('Page'), PAGES = N.of('Pages'), CATALOG = N.of('Catalog'), KIDS = N.of('Kids');
    var SUBTYPE = N.of('Subtype'), RESOURCES = N.of('Resources'), CONTENTS = N.of('Contents'), ANNOTS = N.of('Annots');
    var DROP = new Set([N.of('Parent'), N.of('IRT'), N.of('Fields'), N.of('PieceInfo')]);   // PieceInfo: private app data
    var annotNames = new Set(ANNOT_SUBTYPES.map(function (s) { return N.of(s); }));
    var FORM = N.of('Form'), XOBJECT = N.of('XObject');

    function lookup(v) { return v instanceof PDFLib.PDFRef ? ctx.lookup(v) : v; }
    function dictOf(v) { return v instanceof PDFLib.PDFStream ? v.dict : v; }
    function typeOf(d) { return lookup(d.get(TYPE)); }

    // Pages and page-tree nodes, found by walking the tree itself: a page without /Type, which
    // pdf-lib skips, is still a page.
    var pageTags = new Set(), treeTags = new Set();
    if (ctx.trailerInfo.Root) treeTags.add(ctx.trailerInfo.Root.toString());
    (function walkTree(ref, depth) {
      if (!(ref instanceof PDFLib.PDFRef) || depth > 64) return;
      var tag = ref.toString();
      if (pageTags.has(tag) || treeTags.has(tag)) return;
      var d = dictOf(ctx.lookup(ref));
      if (!(d instanceof PDFLib.PDFDict)) return;
      var kids = lookup(d.get(KIDS));
      if (kids instanceof PDFLib.PDFArray) { treeTags.add(tag); for (var i = 0; i < kids.size(); i++) walkTree(kids.get(i), depth + 1); }
      else pageTags.add(tag);
    })(doc.catalog.get(PAGES), 0);
    var pages = doc.getPages();
    pages.forEach(function (p) { pageTags.add(p.ref.toString()); });

    function isTreeNode(v) {
      var d = dictOf(v);
      if (!(d instanceof PDFLib.PDFDict)) return false;
      var t = typeOf(d);
      return t === PAGE || t === PAGES || t === CATALOG;
    }
    function isAnnot(v) {
      var d = dictOf(v);
      if (!(d instanceof PDFLib.PDFDict) || v instanceof PDFLib.PDFStream) return false;
      return typeOf(d) === N.of('Annot') || annotNames.has(lookup(d.get(SUBTYPE)));
    }
    function forbidden(v) {
      if (v instanceof PDFLib.PDFRef) {
        var tag = v.toString();
        if (pageTags.has(tag) || treeTags.has(tag)) return true;
        v = ctx.lookup(v);
      }
      return isTreeNode(v) || isAnnot(v);
    }
    function internalLink(annot) {
      if (lookup(annot.get(SUBTYPE)) !== N.of('Link')) return false;
      if (annot.get(N.of('Dest'))) return true;   // explicit page or named destination in this file
      var act = lookup(annot.get(N.of('A')));
      return act instanceof PDFLib.PDFDict && lookup(act.get(N.of('S'))) === N.of('GoTo');
    }

    // A copy of a resource dictionary keeping only the entries `names` mentions. A form drawn
    // from it that has no resources of its own draws with these too, so the names that form's
    // content uses are kept as well, and so on for the forms it draws. Returns null (keep all)
    // if such a form's content can't be read. Loops over the (few) names the streams use, not
    // over the dictionary, which may list every page's resources.
    function pruned(res, names) {
      var xo = lookup(res.get(XOBJECT)), all = new Set(names), todo = Array.from(names);
      while (todo.length && xo instanceof PDFLib.PDFDict) {
        var s = lookup(xo.get(N.of(todo.pop())));
        if (!(s instanceof PDFLib.PDFStream) || lookup(s.dict.get(SUBTYPE)) !== FORM || s.dict.get(RESOURCES)) continue;
        var more = contentNames(PDFLib, ctx, s);
        if (!more) return null;
        more.forEach(function (nm) { if (!all.has(nm)) { all.add(nm); todo.push(nm); } });
      }
      var keys = [];
      all.forEach(function (nm) { keys.push(N.of(nm)); });
      var out = ctx.obj({});
      res.entries().forEach(function (kv) {
        var sub = lookup(kv[1]);
        if (RESOURCE_KINDS.indexOf(kv[0].decodeText()) === -1 || !(sub instanceof PDFLib.PDFDict)) { out.set(kv[0], kv[1]); return; }
        var keep = ctx.obj({});
        keys.forEach(function (k) { var v = sub.get(k); if (v !== undefined) keep.set(k, v); });
        out.set(kv[0], keep);
      });
      return out;
    }
    // Forms and tiling patterns carry their own content and resources.
    function pruneStream(s) {
      var res = lookup(s.dict.get(RESOURCES));
      if (!(res instanceof PDFLib.PDFDict)) return;
      var names = contentNames(PDFLib, ctx, s);
      var p = names && pruned(res, names);
      if (p) s.dict.set(RESOURCES, p);
    }

    // A form widget is about to lose its /Parent (the field tree leads to other pages' fields).
    // Give it its own field's name, type and value first, so it stays a valid stand-alone field.
    var WIDGET = N.of('Widget'), PARENT = N.of('Parent'), T = N.of('T');
    function adoptField(w) {
      var parts = [], own = lookup(w.get(T)), node = lookup(w.get(PARENT));
      if (own && own.decodeText) parts.push(own.decodeText());
      for (var depth = 0; node instanceof PDFLib.PDFDict && depth < 32; depth++) {
        var t = lookup(node.get(T));
        if (t && t.decodeText) parts.unshift(t.decodeText());
        ['FT', 'Ff', 'V', 'DV', 'DA', 'Q'].forEach(function (k) {
          var key = N.of(k);
          if (!w.has(key) && node.has(key)) w.set(key, node.get(key));
        });
        node = lookup(node.get(PARENT));
      }
      if (parts.length) w.set(T, PDFLib.PDFHexString.fromText(parts.join('.')));
    }

    var seen = new Set(), stack = [];
    function scrub(container) {
      if (container instanceof PDFLib.PDFRawStream) pruneStream(container);
      var d = dictOf(container);
      if (d instanceof PDFLib.PDFDict && d.get(PARENT) && lookup(d.get(SUBTYPE)) === WIDGET) adoptField(d);
      if (d instanceof PDFLib.PDFDict) {
        d.entries().forEach(function (kv) {
          if (DROP.has(kv[0]) || forbidden(kv[1])) d.delete(kv[0]); else stack.push(kv[1]);
        });
      } else if (d instanceof PDFLib.PDFArray) {
        for (var k = 0; k < d.size(); k++) {
          var x = d.get(k);
          if (forbidden(x)) d.set(k, PDFLib.PDFNull); else stack.push(x);
        }
      }
    }
    function drain() {   // iterative, so long chains (beads, /Next actions) can't overflow the stack
      while (stack.length) {
        var v = stack.pop();
        if (v instanceof PDFLib.PDFRef) {
          var tag = v.toString();
          if (seen.has(tag)) continue;
          seen.add(tag);
          v = ctx.lookup(v);
        }
        if (v instanceof PDFLib.PDFDict || v instanceof PDFLib.PDFArray || v instanceof PDFLib.PDFStream) scrub(v);
      }
    }

    var FALLBACK = { MediaBox: function () { return ctx.obj([0, 0, 612, 792]); }, Rotate: function () { return ctx.obj(0); },
                     Resources: function () { return ctx.obj({}); } };
    pages.forEach(function (page) {
      var node = page.node;
      seen.add(page.ref.toString());
      // copyPages also copies inherited attributes; make them the page's own so they're cleaned.
      ['Resources', 'MediaBox', 'CropBox', 'Rotate'].forEach(function (k) {
        var key = N.of(k);
        if (!node.has(key)) { var v = node.getInheritableAttribute(key); if (v !== undefined) node.set(key, v); }
      });
      node.delete(N.of('B'));   // article beads chain through other pages
      node.delete(N.of('PieceInfo'));   // application-private data (Illustrator keeps whole artboards there)

      // Resources: only what this page's content uses (shared dictionaries list every page's).
      var res = lookup(node.get(RESOURCES));
      if (res instanceof PDFLib.PDFDict) {
        var contents = node.get(CONTENTS);
        var names = contents ? contentNames(PDFLib, ctx, contents) : new Set();
        var p = names && pruned(res, names);
        if (p) node.set(RESOURCES, p);
      }

      // The page's own annotations, minus internal links. They're the only way annotations
      // may be reached.
      var annots = lookup(node.get(ANNOTS)), keep = [];
      if (annots instanceof PDFLib.PDFArray) {
        for (var i = 0; i < annots.size(); i++) {
          var a = annots.get(i), ad = lookup(a);
          if (ad instanceof PDFLib.PDFDict && internalLink(ad)) continue;
          if (a instanceof PDFLib.PDFRef && (pageTags.has(a.toString()) || treeTags.has(a.toString()))) continue;
          keep.push(a);
        }
      }
      if (node.get(ANNOTS)) node.set(ANNOTS, ctx.obj(keep));

      node.entries().forEach(function (kv) {
        var k = kv[0].decodeText();
        if (k === 'Parent' || k === 'Annots') return;   // copyPages handles /Parent; annots below
        if (forbidden(kv[1])) {
          if (k === 'CropBox') node.set(kv[0], node.get(N.of('MediaBox')) || FALLBACK.MediaBox());
          else if (FALLBACK[k]) node.set(kv[0], FALLBACK[k]());
          else node.delete(kv[0]);
        } else stack.push(kv[1]);
      });
      keep.forEach(function (a) {
        if (a instanceof PDFLib.PDFRef) { if (seen.has(a.toString())) return; seen.add(a.toString()); }
        var ad = lookup(a);
        if (ad instanceof PDFLib.PDFDict) scrub(ad);
      });
      drain();
    });
  }

  // A page's own /Rotate, inherited if need be. As in pdf.js, anything that isn't a whole
  // multiple of 90 (including a non-number) counts as 0.
  function baseRotation(PDFLib, page) {
    var r;
    try { r = page.node.Rotate(); } catch (e) { r = null; }
    var a = r instanceof PDFLib.PDFNumber ? r.asNumber() : 0;
    if (!Number.isInteger(a) || a % 90) return 0;
    return ((a % 360) + 360) % 360;
  }

  // Build one PDF from items in order. Each item is
  //   { doc: PDFDocument, key, index, rotation }  (a page from a loaded PDF), or
  //   { image: { bytes, type: 'jpg'|'png', width, height }, key, rotation }.
  // Pages from the same document are copied in one call so they share fonts and images.
  async function build(PDFLib, items, opts) {
    opts = opts || {};
    var out = await PDFLib.PDFDocument.create();
    var byDoc = new Map();
    items.forEach(function (it) {
      if (!it.doc) return;
      if (!byDoc.has(it.key)) byDoc.set(it.key, { doc: it.doc, indices: [] });
      byDoc.get(it.key).indices.push(it.index);
    });
    var copied = new Map();
    for (var entry of byDoc) {
      stripPageReferences(PDFLib, entry[1].doc);
      var pages = await out.copyPages(entry[1].doc, entry[1].indices);
      entry[1].indices.forEach(function (idx, k) { copied.set(entry[0] + ':' + idx, pages[k]); });
    }
    var embedded = new Map();
    for (var i = 0; i < items.length; i++) {
      var it = items[i], page;
      if (it.doc) {
        page = out.addPage(copied.get(it.key + ':' + it.index));
        page.setRotation(PDFLib.degrees(((baseRotation(PDFLib, page) + it.rotation) % 360 + 360) % 360));
      } else {
        var img = embedded.get(it.key);
        if (!img) {
          // pdf-lib's JPEG reader ignores byteOffset, so hand it bytes that start at offset 0.
          var data = it.image.bytes.byteOffset ? new Uint8Array(it.image.bytes) : it.image.bytes;
          img = it.image.type === 'png' ? await out.embedPng(data) : await out.embedJpg(data);
          embedded.set(it.key, img);
        }
        var w = it.image.width * 0.75, h = it.image.height * 0.75;   // CSS pixels at 96 dpi -> points
        var margin = opts.imageMargin ? 28.35 : 0, size;
        if (opts.imageSize === 'image') size = [w + 2 * margin, h + 2 * margin];
        else {
          size = (SIZES[opts.imageSize] || SIZES.a4).slice();
          if (w > h) size.reverse();
        }
        page = out.addPage(size);
        var s = Math.min((size[0] - 2 * margin) / w, (size[1] - 2 * margin) / h);
        if (opts.imageSize === 'image') s = 1;
        page.drawImage(img, { x: (size[0] - w * s) / 2, y: (size[1] - h * s) / 2, width: w * s, height: h * s });
        if (it.rotation) page.setRotation(PDFLib.degrees(it.rotation));
      }
    }
    out.setProducer('quick-tools PDF Toolkit (pdf-lib)');
    out.setCreator('quick-tools PDF Toolkit');
    return out.save();
  }

  // Make a ZIP entry name unique: "x.pdf", then "x (2).pdf", "x (3).pdf", ...
  function uniqueName(name, seen) {
    var out = name, k = 2, stem = name.replace(/\.pdf$/i, '');
    while (seen[out]) out = stem + ' (' + (k++) + ').pdf';
    seen[out] = true;
    return out;
  }

  // True when the bytes look like a PDF: "%PDF-" within the first 1024 bytes, as readers allow.
  function looksLikePdf(bytes) {
    var n = Math.min(bytes.length - 5, 1024);
    for (var i = 0; i <= n; i++) {
      if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) return true;
    }
    return false;
  }

  // ----- reordering -----

  // Move the selected positions one place earlier (delta < 0) or later (delta > 0), `steps`
  // times. Each run of selected pages swaps with the unselected page next to it, so runs keep
  // their order; a run already at the edge stays put, and so does a run stuck behind it.
  // Returns the new order as indices into the old one, or null if nothing would move.
  function shiftSelection(n, selectedIdx, delta, steps) {
    var sel = [], order = [], moved = false, i, t;
    for (i = 0; i < n; i++) { sel.push(false); order.push(i); }
    selectedIdx.forEach(function (k) { if (k >= 0 && k < n) sel[k] = true; });
    for (var s = 0; s < (steps || 1); s++) {
      var any = false;
      if (delta < 0) {
        for (i = 1; i < n; i++) {
          if (sel[order[i]] && !sel[order[i - 1]]) { t = order[i]; order[i] = order[i - 1]; order[i - 1] = t; any = true; }
        }
      } else {
        for (i = n - 2; i >= 0; i--) {
          if (sel[order[i]] && !sel[order[i + 1]]) { t = order[i]; order[i] = order[i + 1]; order[i + 1] = t; any = true; }
        }
      }
      if (!any) break;
      moved = true;
    }
    return moved ? order : null;
  }

  // Where pages dropped on `targetId` go: before it, or before the first page after it that
  // isn't being moved. Returns that page's id, or null for "at the end".
  function dropBeforeId(ids, movingIds, targetId, before) {
    if (before) return targetId;
    var moving = new Set(movingIds), at = ids.indexOf(targetId);
    if (at < 0) return null;
    for (var i = at + 1; i < ids.length; i++) if (!moving.has(ids[i])) return ids[i];
    return null;
  }

  // `ids` with `movingIds` (kept in their current order) moved to just before `beforeId`
  // (null = the end). If beforeId is itself being moved, they gather at its place. Returns
  // null when the order wouldn't change.
  function moveIdsBefore(ids, movingIds, beforeId) {
    var moving = new Set(movingIds);
    var list = ids.filter(function (id) { return moving.has(id); });
    var rest = ids.filter(function (id) { return !moving.has(id); });
    var line = beforeId == null ? ids.length : ids.indexOf(beforeId);
    if (line < 0) return null;
    var at = ids.slice(0, line).filter(function (id) { return !moving.has(id); }).length;
    var out = rest.slice(0, at).concat(list, rest.slice(at));
    return out.every(function (id, i) { return id === ids[i]; }) ? null : out;
  }

  return { parseRanges: parseRanges, splitEvery: splitEvery, crc32: crc32, zip: zip, jpegOrientation: jpegOrientation,
           build: build, stripPageReferences: stripPageReferences, uniqueName: uniqueName, looksLikePdf: looksLikePdf,
           shiftSelection: shiftSelection, dropBeforeId: dropBeforeId, moveIdsBefore: moveIdsBefore };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PdfCore;

// ---------- fill & sign core: page geometry, form fields, drawing (no DOM; also loaded by tests) ----------
// Works on the whole document as loaded (no copyPages), so forms, links and every page stay as
// they are; nothing here touches the page-arranging build.
(function (core) {
  'use strict';

  // The visible area of a page as pdf.js shows it: the CropBox clipped to the MediaBox.
  function pageView(page) {
    function norm(b) { return [Math.min(b.x, b.x + b.width), Math.min(b.y, b.y + b.height), Math.max(b.x, b.x + b.width), Math.max(b.y, b.y + b.height)]; }
    var mb, cb;
    try { mb = norm(page.getMediaBox()); } catch (e) { mb = [0, 0, 612, 792]; }   // none: Letter, as pdf.js does
    try { cb = norm(page.getCropBox()); } catch (e) { cb = mb; }
    var v = [Math.max(cb[0], mb[0]), Math.max(cb[1], mb[1]), Math.min(cb[2], mb[2]), Math.min(cb[3], mb[3])];
    return v[2] > v[0] && v[3] > v[1] ? v : mb;
  }

  // /Rotate as pdf.js reads it: inherited, and anything not a whole multiple of 90 counts as 0.
  function pageRotation(PDFLib, page) {
    var r;
    try { r = page.node.Rotate(); } catch (e) { r = null; }
    var a = r instanceof PDFLib.PDFNumber ? r.asNumber() : 0;
    if (!Number.isInteger(a) || a % 90) return 0;
    return ((a % 360) + 360) % 360;
  }

  // The same transform pdf.js's PageViewport uses: PDF user space -> top-left-origin view units
  // (points at scale 1, rotated as displayed). Returns { m: [a b c d e f], width, height }.
  function viewMatrix(view, rotate, scale) {
    scale = scale || 1;
    rotate = ((rotate % 360) + 360) % 360;
    var cx = (view[2] + view[0]) / 2, cy = (view[3] + view[1]) / 2, a, b, c, d;
    if (rotate === 90) { a = 0; b = 1; c = 1; d = 0; }
    else if (rotate === 180) { a = -1; b = 0; c = 0; d = 1; }
    else if (rotate === 270) { a = 0; b = -1; c = -1; d = 0; }
    else { a = 1; b = 0; c = 0; d = -1; }
    var ox, oy, w, h;
    if (a === 0) {
      ox = Math.abs(cy - view[1]) * scale; oy = Math.abs(cx - view[0]) * scale;
      w = Math.abs(view[3] - view[1]) * scale; h = Math.abs(view[2] - view[0]) * scale;
    } else {
      ox = Math.abs(cx - view[0]) * scale; oy = Math.abs(cy - view[1]) * scale;
      w = Math.abs(view[2] - view[0]) * scale; h = Math.abs(view[3] - view[1]) * scale;
    }
    return { m: [a * scale, b * scale, c * scale, d * scale, ox - a * scale * cx - c * scale * cy, oy - b * scale * cx - d * scale * cy], width: w, height: h };
  }
  function apply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  function invert(m) {
    var det = m[0] * m[3] - m[1] * m[2];
    return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
  }

  // A PDF rectangle [x1 y1 x2 y2] -> { x, y, w, h } in view units (top-left origin).
  function pdfRectToView(m, r) {
    var p = apply(m, r[0], r[1]), q = apply(m, r[2], r[3]);
    return { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(q[0] - p[0]), h: Math.abs(q[1] - p[1]) };
  }

  // Where to draw something that looks upright in the view: a view rectangle -> pdf-lib's
  // { x, y, width, height, rotate } (the corner that appears bottom-left, and the angle of the
  // edge that appears to run left to right).
  function viewRectToDrawing(m, r) {
    var inv = invert(m);
    var p0 = apply(inv, r.x, r.y + r.h), p1 = apply(inv, r.x + r.w, r.y + r.h), p2 = apply(inv, r.x, r.y);
    var ang = Math.round(Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180 / Math.PI);
    return { x: p0[0], y: p0[1], width: Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), height: Math.hypot(p2[0] - p0[0], p2[1] - p0[1]), rotate: ((ang % 360) + 360) % 360 };
  }
  // A point that appears at (vx, vy) in the view, and the text angle there.
  function viewPointToPdf(m, vx, vy) { return apply(invert(m), vx, vy); }

  // ---------- text ----------

  // Text pdf-lib's standard fonts can encode (WinAnsi as pdf-lib implements it: 0x20-0x7E,
  // 0xA0-0xFF and these). Line breaks are allowed (multi-line text is drawn line by line);
  // tabs and other control characters aren't.
  var STD_EXTRA = '–—‘’‚“”„†‡•…‰‹›€™';
  function isWinAnsi(text) {
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c === 10) continue;
      if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)) continue;
      if (STD_EXTRA.indexOf(text[i]) !== -1) continue;
      return false;
    }
    return true;
  }
  // What a field can hold: single-line fields get no tabs or line breaks; multi-line ones keep
  // line breaks (as \n) but no tabs.
  function normalizeText(s, multiline) {
    s = String(s == null ? '' : s).replace(/\r\n?/g, '\n');
    return multiline ? s.replace(/\t/g, '    ') : s.replace(/[\t\n]+/g, ' ');
  }

  // 'none', 'hybrid' (XFA plus a normal AcroForm, which can be filled once the XFA is removed)
  // or 'dynamic' (XFA only: the pages are generated by Adobe software and can't be filled here).
  function xfaKind(PDFLib, doc) {
    var N = PDFLib.PDFName, cat = doc.catalog;
    var acro = cat.lookup(N.of('AcroForm'));
    if (!(acro instanceof PDFLib.PDFDict) || !acro.get(N.of('XFA'))) return 'none';
    var fields = acro.lookup(N.of('Fields'));
    var needsRendering = cat.lookup(N.of('NeedsRendering'));
    if ((needsRendering && needsRendering.toString() === 'true') || !(fields instanceof PDFLib.PDFArray) || !fields.size()) return 'dynamic';
    return 'hybrid';
  }

  // How to show an option's value. LaTeX's hyperref writes radio-button states as names holding
  // backslash escapes of UTF-16 text (`\376\377\000S` for "S"), which aren't escapes in a name;
  // decode those for display. The value itself is kept as is, since that's what selects it.
  function optionLabel(v) {
    var s = String(v == null ? '' : v);
    if (!/\\[0-7]{3}/.test(s)) return s;
    var bytes = [], i = 0;
    while (i < s.length) {
      var m = /^\\([0-7]{3})/.exec(s.slice(i));
      if (m) { bytes.push(parseInt(m[1], 8) & 255); i += 4; } else { bytes.push(s.charCodeAt(i) & 255); i++; }
    }
    var out = '';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      for (var k = 2; k + 1 < bytes.length; k += 2) out += String.fromCharCode((bytes[k] << 8) | bytes[k + 1]);
    } else out = String.fromCharCode.apply(null, bytes);
    return out.trim() || s;
  }

  // "address.postCode" -> "Post code" (sentence case; acronyms such as "ZIP" stay as they are)
  function readableName(name) {
    var last = String(name || '').split('.').pop().replace(/\[\d+\]$/, '');
    var words = last.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'Unnamed field';
    return words.map(function (w, i) {
      if (w.length > 1 && w === w.toUpperCase()) return w;
      return i ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }

  // Font size the page and the saved appearance both use when the field says "auto" (0).
  function autoFontSize(h, multiline) {
    return multiline ? Math.max(4, Math.min(10, h * 0.6)) : Math.max(4, Math.min(14, h * 0.62));
  }

  // ---------- reading the form ----------

  var FF = { readOnly: 1, required: 2, multiline: 4096, password: 8192, radio: 32768, push: 65536, combo: 131072,
             edit: 262144, multiSelect: 2097152, comb: 16777216, unison: 33554432 };

  function helpers(PDFLib, doc) {
    var N = PDFLib.PDFName, ctx = doc.context;
    var H = {
      N: N, ctx: ctx,
      L: function (v) { return v instanceof PDFLib.PDFRef ? ctx.lookup(v) : v; },
      str: function (v) {
        v = H.L(v);
        if (v instanceof PDFLib.PDFString || v instanceof PDFLib.PDFHexString || v instanceof PDFLib.PDFName) return v.decodeText();
        return null;
      },
      num: function (v, d) { v = H.L(v); return v instanceof PDFLib.PDFNumber ? v.asNumber() : d; },
      isDict: function (v) { return v instanceof PDFLib.PDFDict; },
      dictOf: function (v) { v = H.L(v); return v instanceof PDFLib.PDFStream ? v.dict : v; },
      inherit: function (d, key) {
        for (var k = 0; d instanceof PDFLib.PDFDict && k < 32; k++) {
          var v = d.get(N.of(key));
          if (v !== undefined) return H.L(v);
          d = H.L(d.get(N.of('Parent')));
        }
        return undefined;
      }
    };
    return H;
  }

  // The normal appearance a widget shows now: the stream itself, or for check boxes and radio
  // buttons the one named by /AS. Returns { stream, ref } or null.
  function currentAppearance(PDFLib, H, w) {
    var ap = H.L(w.get(H.N.of('AP')));
    if (!H.isDict(ap)) return null;
    var nRaw = ap.get(H.N.of('N')), n = H.L(nRaw);
    if (n instanceof PDFLib.PDFStream) return { stream: n, ref: nRaw };
    if (!H.isDict(n)) return null;
    var as = H.L(w.get(H.N.of('AS')));
    if (!(as instanceof PDFLib.PDFName)) return null;
    var sRaw = n.get(as), s = H.L(sRaw);
    return s instanceof PDFLib.PDFStream ? { stream: s, ref: sRaw } : null;
  }

  // A widget of a signature field that holds a signature (/FT /Sig with a /V dictionary). These
  // are never flattened or removed: the signature lives in the field, not in its picture.
  function signedSigWidget(PDFLib, H, w) {
    var term = w.get(H.N.of('T')) ? w : H.L(w.get(H.N.of('Parent')));
    if (!H.isDict(term)) term = w;
    return H.inherit(term, 'FT') === H.N.of('Sig') && H.isDict(H.inherit(term, 'V'));
  }

  function onState(PDFLib, H, w) {
    var ap = H.L(w.get(H.N.of('AP'))), n = H.isDict(ap) ? H.L(ap.get(H.N.of('N'))) : null;
    if (H.isDict(n)) {
      var keys = n.keys().map(function (k) { return k.decodeText(); }).filter(function (k) { return k !== 'Off'; });
      if (keys.length) return keys[0];
    }
    var as = H.str(w.get(H.N.of('AS')));
    return as && as !== 'Off' ? as : 'Yes';
  }

  function parseDA(s) {
    var da = { font: 'Helv', size: 0, color: '0 g' };
    if (!s) return da;
    var m = /\/([^\s\/\[\]()<>]+)\s+([-+.\d]+)\s+Tf/.exec(s);
    if (m) { da.font = m[1]; da.size = Math.max(0, parseFloat(m[2]) || 0); }
    var c = /((?:[-+.\d]+\s+){0,3}[-+.\d]+)\s+(g|rg|k)(?![A-Za-z])/.exec(s.replace(/\/[^\s]+\s+[-+.\d]+\s+Tf/, ''));
    if (c) da.color = c[1] + ' ' + c[2];
    return da;
  }

  // The form as a plain model, found through the widgets on the pages (so widgets missing from
  // /Fields count, and fields with no widget on any page don't). Fields that share a fully
  // qualified name are one field, as the PDF specification says.
  // { fields: [{ name, label, type, value, options: [{ value, label }], readOnly, required,
  //   multiline, password, comb, maxLength, editable, multiSelect, da, align, signed,
  //   widgets: [{ page, rect, hidden, rotate, state, label }], _terms, _widgets }], acro, signed,
  //   signaturesExist (the form's /SigFlags has SignaturesExist and AppendOnly, as signing
  //   tools set them; SignaturesExist alone only means there's a signature field) }
  // Types: text, checkbox, radio, dropdown, listbox, signature, button, unknown.
  function readForm(PDFLib, doc) {
    var H = helpers(PDFLib, doc), N = H.N;
    var acro = H.L(doc.catalog.get(N.of('AcroForm')));
    if (!H.isDict(acro)) acro = null;
    var acroDA = acro ? H.str(acro.get(N.of('DA'))) : null, acroQ = acro ? H.num(acro.get(N.of('Q')), 0) : 0;
    var byName = new Map(), out = [];

    function newField(term, name) {
      var ff = H.num(H.inherit(term, 'Ff'), 0), ft = H.inherit(term, 'FT');
      ft = ft instanceof PDFLib.PDFName ? ft.decodeText() : null;
      var tu = H.str(term.get(N.of('TU')));
      var f = {
        name: name, label: tu && tu.trim() ? tu.trim() : readableName(name), type: 'unknown', value: null, options: null,
        readOnly: !!(ff & FF.readOnly), required: !!(ff & FF.required), multiline: false, password: false, comb: false,
        maxLength: null, editable: false, multiSelect: false, signed: false,
        da: parseDA(H.str(H.inherit(term, 'DA')) || acroDA), align: H.num(H.inherit(term, 'Q'), acroQ),
        widgets: [], _terms: [], _widgets: []
      };
      var v = H.inherit(term, 'V');
      if (ft === 'Tx') {
        f.type = 'text';
        // A password field is always one masked line, even when it's also marked multi-line.
        f.password = !!(ff & FF.password); f.multiline = !!(ff & FF.multiline) && !f.password;
        var ml = H.num(H.inherit(term, 'MaxLen'), null);
        f.maxLength = ml != null && ml >= 0 ? ml : null;
        f.comb = !!(ff & FF.comb) && f.maxLength > 0 && !f.multiline && !f.password;
        f.value = (H.str(v) || '').replace(/\r\n?/g, '\n');   // PDF line breaks are often \r
      } else if (ft === 'Btn') {
        f.type = ff & FF.push ? 'button' : ff & FF.radio ? 'radio' : 'checkbox';
        var s = v instanceof PDFLib.PDFName ? v.decodeText() : null;
        f.value = s && s !== 'Off' ? s : null;
        f.unison = !!(ff & FF.unison);
      } else if (ft === 'Ch') {
        f.type = ff & FF.combo ? 'dropdown' : 'listbox';
        f.editable = f.type === 'dropdown' && !!(ff & FF.edit);
        f.multiSelect = !!(ff & FF.multiSelect);
        var opt = H.inherit(term, 'Opt');
        f.options = [];
        if (opt instanceof PDFLib.PDFArray) {
          for (var i = 0; i < opt.size(); i++) {
            var o = H.L(opt.get(i));
            if (o instanceof PDFLib.PDFArray && o.size() >= 2) f.options.push({ value: H.str(o.get(0)) || '', label: H.str(o.get(1)) || '' });
            else { var t = H.str(o); if (t != null) f.options.push({ value: t, label: t }); }
          }
        }
        if (v instanceof PDFLib.PDFArray) { f.value = []; for (var j = 0; j < v.size(); j++) { var x = H.str(v.get(j)); if (x != null) f.value.push(x); } }
        else { var one = H.str(v); f.value = one != null && one !== '' ? [one] : []; }
      } else if (ft === 'Sig') {
        f.type = 'signature';
        f.signed = H.isDict(v);
      }
      return f;
    }

    doc.getPages().forEach(function (page, pi) {
      var annots;
      try { annots = H.L(page.node.get(N.of('Annots'))); } catch (e) { annots = null; }
      if (!(annots instanceof PDFLib.PDFArray)) return;
      for (var i = 0; i < annots.size(); i++) {
        var w = H.L(annots.get(i));
        if (!H.isDict(w) || H.L(w.get(N.of('Subtype'))) !== N.of('Widget')) continue;
        // The field: the widget itself when it has a name, else the parent it belongs to.
        var term = w, par = H.L(w.get(N.of('Parent')));
        if (!w.get(N.of('T')) && H.isDict(par)) term = par;
        var parts = [], d = term;
        for (var k = 0; H.isDict(d) && k < 32; k++) {
          var t = H.str(d.get(N.of('T')));
          if (t != null) parts.unshift(t);
          d = H.L(d.get(N.of('Parent')));
        }
        var name = parts.join('.');
        var f = byName.get(name);
        if (!f) { f = newField(term, name); byName.set(name, f); out.push(f); }
        if (f._terms.indexOf(term) === -1) {
          f._terms.push(term);
          // Same-named fields: the field counts as signed if any of them holds a signature.
          if (f.type === 'signature' && H.isDict(H.inherit(term, 'V'))) f.signed = true;
        }
        if (f._widgets.indexOf(w) !== -1) continue;
        var flags = H.num(w.get(N.of('F')), 0), rect = H.L(w.get(N.of('Rect'))), r = [0, 0, 0, 0];
        if (rect instanceof PDFLib.PDFArray && rect.size() >= 4) {
          var a = [0, 1, 2, 3].map(function (j) { return H.num(rect.get(j), 0); });
          r = [Math.min(a[0], a[2]), Math.min(a[1], a[3]), Math.max(a[0], a[2]), Math.max(a[1], a[3])];
        }
        var mk = H.L(w.get(N.of('MK'))), rot = H.isDict(mk) ? H.num(mk.get(N.of('R')), 0) : 0;
        rot = ((Math.round(rot / 90) * 90) % 360 + 360) % 360;
        var wi = { page: pi, rect: r, hidden: !!(flags & 2) || !!(flags & 32), rotate: rot, state: null, label: null };
        if (f.type === 'checkbox' || f.type === 'radio') {
          wi.state = onState(PDFLib, H, w);
          // Acrobat names the states of duplicate choices by index into /Opt.
          var opt2 = H.inherit(term, 'Opt'), idx = /^\d+$/.test(wi.state) ? +wi.state : -1;
          wi.label = opt2 instanceof PDFLib.PDFArray && idx >= 0 && idx < opt2.size() ? (H.str(opt2.get(idx)) || wi.state) : optionLabel(wi.state);
        }
        f.widgets.push(wi);
        f._widgets.push(w);
      }
    });
    out.forEach(function (f) {
      if (f.type === 'checkbox' || f.type === 'radio') {
        var seen = new Set();
        f.options = [];
        f.widgets.forEach(function (w) { if (!seen.has(w.state)) { seen.add(w.state); f.options.push({ value: w.state, label: w.label }); } });
        if (f.value != null && !seen.has(f.value)) f.value = null;   // a /V no widget can show
      }
    });
    // Signatures whose widget isn't on any page (invisible ones, or files that left it out of
    // /Annots) are still signatures: found through the field tree, they're kept like the others.
    if (acro) {
      var known = new Set();
      out.forEach(function (f) { f._terms.forEach(function (t) { known.add(t); }); });
      var visited = new Set(), stack = [];
      var top = H.L(acro.get(N.of('Fields')));
      if (top instanceof PDFLib.PDFArray) for (var ti = top.size() - 1; ti >= 0; ti--) stack.push([H.L(top.get(ti)), 0]);
      while (stack.length) {
        var it = stack.pop(), node = it[0];
        if (!H.isDict(node) || visited.has(node) || it[1] > 32) continue;
        visited.add(node);
        if (!known.has(node) && H.inherit(node, 'FT') === N.of('Sig') && H.isDict(H.L(node.get(N.of('V'))))) {
          var nameParts = [];
          for (var dd = node, kk = 0; H.isDict(dd) && kk < 32; kk++) { var tt = H.str(dd.get(N.of('T'))); if (tt != null) nameParts.unshift(tt); dd = H.L(dd.get(N.of('Parent'))); }
          var sname = nameParts.join('.'), sf = byName.get(sname);
          // A different field with the same name (a malformed file) mustn't take the signature in.
          if (!sf || sf.type !== 'signature') { sf = newField(node, sname); if (!byName.has(sname)) byName.set(sname, sf); out.push(sf); }
          sf._terms.push(node);
          if (sf.type === 'signature') sf.signed = true;
        }
        var kids = H.L(node.get(N.of('Kids')));
        if (kids instanceof PDFLib.PDFArray) for (var ki = kids.size() - 1; ki >= 0; ki--) stack.push([H.L(kids.get(ki)), it[1] + 1]);
      }
    }
    var sigFlags = acro ? H.num(acro.get(N.of('SigFlags')), 0) : 0;
    return { fields: out, acro: acro, signed: out.some(function (f) { return f.signed; }), signaturesExist: (sigFlags & 3) === 3 };
  }
  function readFields(PDFLib, doc) { return readForm(PDFLib, doc).fields; }

  // ---------- appearances ----------

  var ROT_MATRIX = { 0: function () { return [1, 0, 0, 1, 0, 0]; }, 90: function (W) { return [0, 1, -1, 0, W, 0]; },
                     180: function (W, H) { return [-1, 0, 0, -1, W, H]; }, 270: function (W, H) { return [0, -1, 1, 0, 0, H]; } };
  var STD_BY_NAME = [[/^(Helvetica|Arial|Helv)(-?Bold)?(-?(Oblique|Italic))?/i, 'Helvetica'], [/^Times|^TiRo/i, 'TimesRoman'], [/^Cour/i, 'Courier']];

  // The font to draw a field's text with: the font its /DA names when /DR has it as a standard
  // font that can encode the text, else Helvetica, added to /DR. Null if the text can't be
  // encoded by any standard font (then the text is drawn as a picture).
  async function fieldFont(PDFLib, doc, H, acro, f, text) {
    if (!isWinAnsi(text)) return null;
    var N = H.N;
    var dr = acro ? H.L(acro.get(N.of('DR'))) : null, fonts = H.isDict(dr) ? H.L(dr.get(N.of('Font'))) : null;
    var raw = H.isDict(fonts) ? fonts.get(N.of(f.da.font)) : undefined, fd = H.L(raw);
    if (H.isDict(fd)) {
      // Only fonts the reader supplies itself: an embedded font (often a subset holding just the
      // characters typed before) may lack the glyphs needed now.
      var rawBase = H.str(fd.get(N.of('BaseFont'))) || '', desc = H.L(fd.get(N.of('FontDescriptor')));
      var embedded = /^[A-Z]{6}\+/.test(rawBase) || (H.isDict(desc) && !!(desc.get(N.of('FontFile')) || desc.get(N.of('FontFile2')) || desc.get(N.of('FontFile3'))));
      var base = embedded ? '' : rawBase, enc = H.L(fd.get(N.of('Encoding')));
      var winAnsi = enc === N.of('WinAnsiEncoding') || (H.isDict(enc) && H.L(enc.get(N.of('BaseEncoding'))) === N.of('WinAnsiEncoding') && !enc.get(N.of('Differences')));
      // Without /Encoding a Type 1 font uses StandardEncoding, which matches ASCII except ' and `.
      var asciiOnly = /^[\x20-\x26\x28-\x5f\x61-\x7e\n]*$/.test(text) && !enc;
      var std = null;
      STD_BY_NAME.forEach(function (p) {
        // Narrow and condensed cuts have different widths: alignment would come out wrong.
        if (!std && p[0].test(base) && !/narrow|condensed|compressed|cond\b/i.test(base.replace(/[,-](Bold|Italic|Oblique|BoldItalic|BoldOblique)$/i, ''))) {
          var bold = /bold/i.test(base), ital = /oblique|italic/i.test(base);
          std = p[1] === 'Helvetica' ? (bold ? (ital ? 'HelveticaBoldOblique' : 'HelveticaBold') : ital ? 'HelveticaOblique' : 'Helvetica')
            : p[1] === 'Courier' ? (bold ? (ital ? 'CourierBoldOblique' : 'CourierBold') : ital ? 'CourierOblique' : 'Courier')
            : (bold ? (ital ? 'TimesRomanBoldItalic' : 'TimesRomanBold') : ital ? 'TimesRomanItalic' : 'TimesRoman');
        }
      });
      if (std && (winAnsi || asciiOnly) && H.L(fd.get(N.of('Subtype'))) === N.of('Type1')) {
        return { name: f.da.font, op: N.of(f.da.font).toString(), ref: raw, emb: PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts[std]) };
      }
    }
    if (!doc.__qtHelv) doc.__qtHelv = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    if (acro) {
      var drd = H.L(acro.get(N.of('DR')));
      if (!H.isDict(drd)) { drd = H.ctx.obj({}); acro.set(N.of('DR'), drd); }
      var fl = H.L(drd.get(N.of('Font')));
      if (!H.isDict(fl)) { fl = H.ctx.obj({}); drd.set(N.of('Font'), fl); }
      fl.set(N.of('QTHelv'), doc.__qtHelv.ref);
    }
    return { name: 'QTHelv', op: '/QTHelv', ref: doc.__qtHelv.ref, emb: PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts.Helvetica), changesDA: true };
  }

  function wrapLines(emb, text, size, width) {
    var out = [];
    text.split('\n').forEach(function (para) {
      var line = '';
      para.split(/( +)/).forEach(function (word) {
        if (!word) return;
        var t = line + word;
        if (line && emb.widthOfTextAtSize(t.replace(/ +$/, ''), size) > width) {
          out.push(line.replace(/ +$/, ''));
          line = word.replace(/^ +/, '');
          while (line && emb.widthOfTextAtSize(line, size) > width && line.length > 1) {   // a word wider than the box
            var k = line.length - 1;
            while (k > 1 && emb.widthOfTextAtSize(line.slice(0, k), size) > width) k--;
            out.push(line.slice(0, k)); line = line.slice(k);
          }
        } else line = t;
      });
      out.push(line.replace(/ +$/, ''));
    });
    return out;
  }
  function n4(x) { return String(Math.round(x * 1000) / 1000); }

  // A form XObject for a widget: box w x h, turned by /MK /R so it lands upright in the rectangle.
  function appearanceStream(H, wi, content, resources) {
    var W = wi.rect[2] - wi.rect[0], Hh = wi.rect[3] - wi.rect[1], turned = wi.rotate % 180 !== 0;
    var bw = turned ? Hh : W, bh = turned ? W : Hh;
    var dict = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, bw, bh], Matrix: ROT_MATRIX[wi.rotate](W, Hh), Resources: resources || {} };
    return H.ctx.register(H.ctx.flateStream(content, dict));
  }
  function boxOf(wi) { var W = wi.rect[2] - wi.rect[0], Hh = wi.rect[3] - wi.rect[1]; return wi.rotate % 180 ? [Hh, W] : [W, Hh]; }

  // The widget's own background and border (/MK /BG, /BC; /BS width and style), drawn in its box.
  // Returns { ops, inset } where inset is how far the text must stay from the edges.
  function colorOp(PDFLib, H, arr, stroke) {
    arr = H.L(arr);
    if (!(arr instanceof PDFLib.PDFArray)) return null;
    var c = [];
    for (var i = 0; i < arr.size(); i++) c.push(n4(H.num(arr.get(i), 0)));
    if (c.length === 1) return c[0] + (stroke ? ' G' : ' g');
    if (c.length === 3) return c.join(' ') + (stroke ? ' RG' : ' rg');
    if (c.length === 4) return c.join(' ') + (stroke ? ' K' : ' k');
    return null;   // [] means transparent
  }
  function widgetFrame(PDFLib, H, w, bw, bh) {
    var N = H.N, mk = H.L(w.get(N.of('MK')));
    if (!H.isDict(mk)) return { ops: '', inset: 1 };
    var bg = colorOp(PDFLib, H, mk.get(N.of('BG')), false), bc = colorOp(PDFLib, H, mk.get(N.of('BC')), true);
    var bs = H.L(w.get(N.of('BS'))), width = 1, style = 'S', dash = '[3] 0 d';
    if (H.isDict(bs)) {
      width = H.num(bs.get(N.of('W')), 1);
      var st = H.L(bs.get(N.of('S')));
      if (st instanceof PDFLib.PDFName) style = st.decodeText();
      var d = H.L(bs.get(N.of('D')));
      if (d instanceof PDFLib.PDFArray && d.size()) { var da = []; for (var i = 0; i < d.size(); i++) da.push(n4(H.num(d.get(i), 3))); dash = '[' + da.join(' ') + '] 0 d'; }
    } else {
      var border = H.L(w.get(N.of('Border')));
      if (border instanceof PDFLib.PDFArray && border.size() >= 3) width = H.num(border.get(2), 1);
    }
    var ops = [];
    if (bg) ops.push(bg, '0 0 ' + n4(bw) + ' ' + n4(bh) + ' re f');
    var lw = bc ? width : 0;
    if (lw > 0) {
      ops.push(bc, n4(lw) + ' w');
      if (style === 'D') ops.push(dash);
      if (style === 'U') ops.push('0 ' + n4(lw / 2) + ' m ' + n4(bw) + ' ' + n4(lw / 2) + ' l S');
      else ops.push(n4(lw / 2) + ' ' + n4(lw / 2) + ' ' + n4(Math.max(0, bw - lw)) + ' ' + n4(Math.max(0, bh - lw)) + ' re S');
    }
    var inset = lw > 0 && style !== 'U' ? Math.max(1, (style === 'B' || style === 'I' ? 2 : 1) * lw) : 1;
    return { ops: ops.length ? 'q\n' + ops.join('\n') + '\nQ\n' : '', inset: inset };
  }

  // Draw text into a widget box. lines: array of strings (one for single-line fields).
  function textOps(font, f, lines, bw, bh, size, mode, selected, inset) {
    inset = inset || 1;
    var emb = font.emb, ops = ['/Tx BMC', 'q', n4(inset) + ' ' + n4(inset) + ' ' + n4(Math.max(0, bw - 2 * inset)) + ' ' + n4(Math.max(0, bh - 2 * inset)) + ' re W n'];
    var pad = inset + 1;
    var lh = size * 1.15;
    if (mode === 'list') {
      lines.forEach(function (t, i) {
        var top = bh - inset - i * lh;
        if (top - lh < -lh) return;
        if (selected && selected[i]) ops.push('0.6 0.75 0.85 rg', n4(inset) + ' ' + n4(top - lh) + ' ' + n4(bw - 2 * inset) + ' ' + n4(lh) + ' re f');
        ops.push('BT', font.op + ' ' + n4(size) + ' Tf', f.da.color, n4(pad) + ' ' + n4(top - size * 0.95) + ' Td', emb.encodeText(t).toString() + ' Tj', 'ET');
      });
    } else if (mode === 'comb') {
      var cell = bw / f.maxLength, chars = Array.from(lines[0] || '');
      ops.push('BT', font.op + ' ' + n4(size) + ' Tf', f.da.color);
      var y = Math.max(2, (bh - size) / 2 + size * 0.22), lastX = 0;
      chars.forEach(function (ch, i) {
        var x = i * cell + (cell - emb.widthOfTextAtSize(ch, size)) / 2;
        ops.push(n4(x - lastX) + ' ' + (i ? '0' : n4(y)) + ' Td', emb.encodeText(ch).toString() + ' Tj');
        lastX = x;
      });
      ops.push('ET');
    } else {
      var multi = mode === 'multi';
      lines.forEach(function (t, i) {
        var tw = emb.widthOfTextAtSize(t, size);
        var x = f.align === 1 ? (bw - tw) / 2 : f.align === 2 ? bw - pad - tw : pad;
        var y = multi ? bh - pad - size * 0.9 - i * lh : Math.max(pad, (bh - size) / 2 + size * 0.22);
        if (multi && y < -size) return;
        ops.push('BT', font.op + ' ' + n4(size) + ' Tf', f.da.color, n4(x) + ' ' + n4(y) + ' Td', emb.encodeText(t).toString() + ' Tj', 'ET');
      });
    }
    ops.push('Q', 'EMC');
    return ops.join('\n');
  }

  async function imageAppearance(PDFLib, doc, H, wi, text, multiline, opts, frame) {
    var b = boxOf(wi);
    var png = await opts.textImage(text, b[0], b[1], multiline);
    var img = await doc.embedPng(png);
    return appearanceStream(H, wi, (frame ? frame.ops : '') + 'q ' + n4(b[0]) + ' 0 0 ' + n4(b[1]) + ' 0 0 cm /Im0 Do Q', { XObject: { Im0: img.ref } });
  }

  // Give each of a field's widgets a fresh normal appearance showing `shown`.
  async function textAppearances(PDFLib, doc, H, acro, f, shown, mode, opts, selected) {
    var notes = [];
    var font = await fieldFont(PDFLib, doc, H, acro, f, shown.join('\n'));
    var size = f.da.size;
    for (var i = 0; i < f._widgets.length; i++) {
      var wi = f.widgets[i], w = f._widgets[i], b = boxOf(wi), ref;
      var sz = size > 0 ? size : autoFontSize(b[1], mode === 'multi' || mode === 'list');
      var frame = widgetFrame(PDFLib, H, w, b[0], b[1]);
      if (font) {
        var lines = mode === 'multi' ? wrapLines(font.emb, shown.join('\n'), sz, b[0] - 2 * (frame.inset + 1)) : shown;
        ref = appearanceStream(H, wi, frame.ops + textOps(font, f, lines, b[0], b[1], sz, mode, selected, frame.inset), { Font: (function () { var o = {}; o[font.name] = font.ref; return o; })() });
      } else if (opts.textImage) {
        ref = await imageAppearance(PDFLib, doc, H, wi, shown.join('\n'), mode === 'multi' || mode === 'list', opts, frame);
      } else continue;
      var ap = H.L(w.get(H.N.of('AP')));
      if (!H.isDict(ap)) { ap = H.ctx.obj({}); w.set(H.N.of('AP'), ap); }
      ap.set(H.N.of('N'), ref);
    }
    if (font && (font.changesDA || (size === 0 && (mode === 'multi' || mode === 'list')))) {
      // Keep /DA in step with what was drawn, so readers that redraw the field match it.
      var sz2 = size > 0 ? size : autoFontSize(boxOf(f.widgets[0])[1], true);
      var da = font.op + ' ' + n4(size > 0 || !(mode === 'multi' || mode === 'list') ? size : sz2) + ' Tf ' + f.da.color;
      f._terms.forEach(function (t) { t.set(H.N.of('DA'), PDFLib.PDFString.of(da)); });
    }
    if (!font) notes.push('“' + f.label + '” uses characters the standard PDF fonts can’t show, so its text is saved as a picture of the text in the field (the value itself is stored as typed).');
    return notes;
  }

  // Password fields show this many asterisks whatever was typed, so not even the length is kept.
  var PW_MASK = '********';

  // How a text or choice field shows its value: [lines, mode, selected].
  function shownValue(f, v) {
    if (f.type === 'text') {
      if (f.password) return [[v ? PW_MASK : ''], 'single'];
      return [[v || ''], f.comb ? 'comb' : f.multiline ? 'multi' : 'single'];
    }
    var arr = Array.isArray(v) ? v : [];
    var labelOf = function (x) { var o = f.options.filter(function (o) { return o.value === x; })[0]; return o ? o.label : x; };
    if (f.type === 'dropdown') return [[arr.map(labelOf).join(', ')], 'single'];
    return [f.options.map(function (o) { return o.label; }), 'list', f.options.map(function (o) { return arr.indexOf(o.value) !== -1; })];
  }

  // A check box or radio button look drawn from the widget's own /MK: its background and border,
  // and when on, its /CA character in ZapfDingbats (a check, or a dot for radio buttons).
  var ZAPF = null;
  function zapfWidth(PDFLib, ch) {
    if (!ZAPF) {
      var e = PDFLib.StandardFontEmbedder.for(PDFLib.StandardFonts.ZapfDingbats), names = {};
      e.encoding.supportedCodePoints.forEach(function (cp) { var g = e.encoding.encodeUnicodeCodePoint(cp); names[g.code] = g.name; });
      ZAPF = { font: e.font, names: names };
    }
    var nm = ZAPF.names[ch.charCodeAt(0)];
    return nm ? ZAPF.font.getWidthOfGlyph(nm) : 800;
  }
  function markAppearance(PDFLib, doc, H, f, wi, w, on) {
    var N = H.N, b = boxOf(wi), radio = f.type === 'radio', ops = [];
    var mk = H.L(w.get(N.of('MK')));
    var bg = H.isDict(mk) ? colorOp(PDFLib, H, mk.get(N.of('BG')), false) : null, bc = H.isDict(mk) ? colorOp(PDFLib, H, mk.get(N.of('BC')), true) : null;
    var bs = H.L(w.get(N.of('BS'))), lw = bc ? (H.isDict(bs) ? H.num(bs.get(N.of('W')), 1) : 1) : 0;
    if (radio) {
      var r = Math.min(b[0], b[1]) / 2, cx = b[0] / 2, cy = b[1] / 2;
      var circle = function (rr) {
        var k = rr * 0.5523;
        return [n4(cx + rr) + ' ' + n4(cy) + ' m', [cx + rr, cy + k, cx + k, cy + rr, cx, cy + rr], [cx - k, cy + rr, cx - rr, cy + k, cx - rr, cy],
          [cx - rr, cy - k, cx - k, cy - rr, cx, cy - rr], [cx + k, cy - rr, cx + rr, cy - k, cx + rr, cy]].map(function (s) { return typeof s === 'string' ? s : s.map(n4).join(' ') + ' c'; }).join('\n');
      };
      if (bg) ops.push(bg, circle(r), 'f');
      if (lw > 0) ops.push(bc, n4(lw) + ' w', circle(Math.max(0, r - lw / 2)), 'S');
    } else {
      if (bg) ops.push(bg, '0 0 ' + n4(b[0]) + ' ' + n4(b[1]) + ' re f');
      if (lw > 0) ops.push(bc, n4(lw) + ' w', n4(lw / 2) + ' ' + n4(lw / 2) + ' ' + n4(Math.max(0, b[0] - lw)) + ' ' + n4(Math.max(0, b[1] - lw)) + ' re S');
    }
    var res = {};
    if (on) {
      var ca = H.isDict(mk) ? H.str(mk.get(N.of('CA'))) : null;
      var ch = ca && ca.length === 1 && ca.charCodeAt(0) > 32 && ca.charCodeAt(0) < 256 ? ca : radio ? 'l' : '4';
      var inner = Math.min(b[0], b[1]) - 2 * Math.max(1, lw);
      var size = f.da.size > 0 ? f.da.size : Math.max(1, inner * (radio ? 0.5 : 0.8));
      var gw = zapfWidth(PDFLib, ch) / 1000 * size;
      if (!doc.__qtZapf) doc.__qtZapf = H.ctx.register(H.ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'ZapfDingbats' }));
      res = { Font: { ZaDb: doc.__qtZapf } };
      ops.push('BT', '/ZaDb ' + n4(size) + ' Tf', f.da.color, n4((b[0] - gw) / 2) + ' ' + n4((b[1] - size * 0.69) / 2) + ' Td', '(' + ch.replace(/[()\\]/g, '\\$&') + ') Tj', 'ET');
    }
    return appearanceStream(H, wi, ops.length ? 'q\n' + ops.join('\n') + '\nQ' : '', res);
  }

  // Before fields are drawn into the page, make sure each shows its value: when the form asks
  // readers to redraw fields (/NeedAppearances), or a field has a value but no look of its own,
  // draw a fresh look; otherwise the value would vanish with the field. `fields` are fields of
  // `form` (a readForm result).
  async function refreshAppearances(PDFLib, doc, H, form, fields, opts) {
    var N = H.N, warnings = [];
    var redraw = !!form.acro && H.L(form.acro.get(N.of('NeedAppearances'))) === PDFLib.PDFBool.True;
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      try {
        if (f.type === 'text' || f.type === 'dropdown' || f.type === 'listbox') {
          var empty = f.value == null || f.value === '' || (Array.isArray(f.value) && !f.value.length);
          var bare = f._widgets.some(function (w) { return !currentAppearance(PDFLib, H, w); });
          // A password field's saved look is its mask; its value is never kept, so a redraw
          // would blank it.
          if (f.password && !bare) continue;
          if (!(redraw || (bare && !empty))) continue;
          var sv = shownValue(f, f.value);
          warnings = warnings.concat(await textAppearances(PDFLib, doc, H, form.acro, f, sv[0], sv[1], opts, sv[2]));
        } else if (f.type === 'checkbox' || f.type === 'radio') {
          f._widgets.forEach(function (w, k) {
            var wi = f.widgets[k], on = f.value != null && wi.state === f.value, state = on ? wi.state : 'Off';
            var ap = H.L(w.get(N.of('AP'))), nd = H.isDict(ap) ? H.L(ap.get(N.of('N'))) : null;
            var has = H.isDict(nd) && !(nd instanceof PDFLib.PDFStream) && H.L(nd.get(N.of(state))) instanceof PDFLib.PDFStream;
            if (nd instanceof PDFLib.PDFStream) return;
            // The look exists but may not be selected (hyperref radios have no /AS): flattening
            // draws the one /AS names.
            if (has) { w.set(N.of('AS'), N.of(state)); return; }
            if (!H.isDict(ap)) { ap = H.ctx.obj({}); w.set(N.of('AP'), ap); }
            if (!H.isDict(nd) || nd instanceof PDFLib.PDFStream) { nd = H.ctx.obj({}); ap.set(N.of('N'), nd); }
            nd.set(N.of(state), markAppearance(PDFLib, doc, H, f, wi, w, on));
            w.set(N.of('AS'), N.of(state));
          });
        }
      } catch (e) {
        warnings.push('“' + f.label + '” couldn’t be drawn (' + (e && e.message || e) + ').');
      }
    }
    return warnings;
  }

  // ---------- filling ----------

  // Set the values that changed (values: Map or plain object of name -> value; text: string,
  // check box / radio: state name or null, drop-down / list box: array of export values), draw
  // their appearances, and optionally flatten. opts.textImage(text, w, h, multiline) -> PNG bytes
  // draws text the standard fonts can't. Returns { warnings }.
  async function fillForm(PDFLib, doc, values, opts) {
    opts = opts || {};
    var H = helpers(PDFLib, doc), N = H.N, form = readForm(PDFLib, doc), warnings = [], fresh = new Set();
    var get = function (k) { return values instanceof Map ? values.get(k) : Object.prototype.hasOwnProperty.call(values, k) ? values[k] : undefined; };
    var has = function (k) { return values instanceof Map ? values.has(k) : Object.prototype.hasOwnProperty.call(values, k); };
    for (var fi = 0; fi < form.fields.length; fi++) {
      var f = form.fields[fi];
      if (!has(f.name) || f.readOnly) continue;
      var v = get(f.name);
      try {
        fresh.add(f);
        if (f.type === 'text') {
          var s = normalizeText(v, f.multiline);
          if (f.maxLength != null && s.length > f.maxLength) s = s.slice(0, f.maxLength);
          if (s === f.value && !f.password) { fresh.delete(f); continue; }
          if (f.password) {
            // Readers must not store passwords: only the masked look is saved, and its length is
            // fixed, so it doesn't tell the password's.
            f._terms.forEach(function (t) { t.delete(N.of('V')); });
            await textAppearances(PDFLib, doc, H, form.acro, f, shownValue(f, s)[0], 'single', opts);
            if (s) warnings.push('“' + f.label + '” is a password field: the PDF shows asterisks and the password itself isn’t saved.');
          } else {
            f._terms.forEach(function (t) { t.set(N.of('V'), PDFLib.PDFHexString.fromText(s)); });
            var sv = shownValue(f, s);
            warnings = warnings.concat(await textAppearances(PDFLib, doc, H, form.acro, f, sv[0], sv[1], opts));
          }
        } else if (f.type === 'checkbox' || f.type === 'radio') {
          var st = v == null || v === false ? null : v === true ? (f.options[0] && f.options[0].value) : String(v);
          if (st === f.value) { fresh.delete(f); continue; }
          f._terms.forEach(function (t) { t.set(N.of('V'), N.of(st || 'Off')); });
          f._widgets.forEach(function (w, i) {
            var on = st && f.widgets[i].state === st;
            // A state without a look of its own (hyperref has no /Off) gets one below.
            w.set(N.of('AS'), N.of(on ? st : 'Off'));
          });
        } else if (f.type === 'dropdown' || f.type === 'listbox') {
          var arr = (Array.isArray(v) ? v : [v]).filter(function (x) { return x != null && x !== ''; }).map(String);
          if (!f.multiSelect) arr = arr.slice(0, 1);
          if (JSON.stringify(arr) === JSON.stringify(f.value)) { fresh.delete(f); continue; }
          f._terms.forEach(function (t) {
            if (!arr.length) t.delete(N.of('V'));
            else t.set(N.of('V'), arr.length === 1 ? PDFLib.PDFHexString.fromText(arr[0]) : H.ctx.obj(arr.map(function (x) { return PDFLib.PDFHexString.fromText(x); })));
            var idx = f.options.map(function (o, i) { return arr.indexOf(o.value) !== -1 ? i : -1; }).filter(function (i) { return i >= 0; });
            if ((f.type === 'listbox' || f.multiSelect) && idx.length) t.set(N.of('I'), H.ctx.obj(idx)); else t.delete(N.of('I'));
          });
          var cv = shownValue(f, arr);
          warnings = warnings.concat(await textAppearances(PDFLib, doc, H, form.acro, f, cv[0], cv[1], opts, cv[2]));
        }
      } catch (e) {
        warnings.push('“' + f.label + '” couldn’t be set (' + (e && e.message || e) + ').');
      }
    }
    // Check boxes and radio buttons keep their own looks; one that has none for its new state
    // (hyperref's check boxes only have an empty /Yes) gets one drawn from its /MK.
    var boxes = form.fields.filter(function (f) { return fresh.has(f) && (f.type === 'checkbox' || f.type === 'radio'); }).map(function (f) { return f.name; });
    if (boxes.length) {
      var now = readForm(PDFLib, doc);
      warnings = warnings.concat(await refreshAppearances(PDFLib, doc, H, now, now.fields.filter(function (f) { return boxes.indexOf(f.name) !== -1; }), opts));
    }
    if (opts.xfa === 'hybrid' && form.acro) {
      form.acro.delete(N.of('XFA'));
      warnings.push('This form also had an XFA (Adobe LiveCycle) version, which was removed so PDF readers show the values filled in here.');
    }
    if (opts.flatten) {
      // Fields left as they were must still show their values once drawn into the page.
      var current = readForm(PDFLib, doc);
      warnings = warnings.concat(await refreshAppearances(PDFLib, doc, H, current, current.fields.filter(function (f) {
        return !form.fields.some(function (g) { return fresh.has(g) && g.name === f.name; });
      }), opts));
      flattenWidgets(PDFLib, doc, null);
      // Flattened fields leave no data behind; signed signature fields (decided per field
      // dictionary, as same-named fields can differ) keep theirs.
      var signedTerms = [], signed = [];
      form.fields.forEach(function (f) {
        f._terms.forEach(function (t) {
          if (H.inherit(t, 'FT') === N.of('Sig') && H.isDict(H.inherit(t, 'V'))) { signedTerms.push(t); if (signed.indexOf(f) === -1) signed.push(f); }
          else { t.delete(N.of('V')); t.delete(N.of('DV')); t.delete(N.of('I')); }
        });
      });
      // The form says it holds signatures (/SigFlags) even if none were found: keep it, emptied.
      if ((!signed.length && !form.signaturesExist) || !form.acro) doc.catalog.delete(N.of('AcroForm'));
      else {
        // Digital signatures stay real signature fields: the form keeps just those.
        keepOnlyFields(PDFLib, H, form.acro, signedTerms);
        ['XFA', 'NeedAppearances', 'CO'].forEach(function (k) { form.acro.delete(N.of(k)); });
      }
      if (signed.length) {
        var many = signed.length > 1;
        warnings.push('The form was flattened, except its digital signature' + (many ? 's' : '') + ' (' + signed.map(function (f) { return '“' + f.name + '”'; }).join(', ') + '), which ' +
          (many ? 'stay signature fields' : 'stays a signature field') + '; saving changes makes ' + (many ? 'them' : 'it') + ' invalid.');
      }
    }
    return { warnings: warnings };
  }

  // Reduce the field tree to the given fields (and the parents leading to them).
  function keepOnlyFields(PDFLib, H, acro, termList) {
    var N = H.N, keep = new Set(), terms = new Set();
    termList.forEach(function (t) {
      terms.add(t);
      for (var d = t, k = 0; H.isDict(d) && k < 32; k++) { keep.add(d); d = H.L(d.get(N.of('Parent'))); }
    });
    var visited = new Set();   // a field tree that loops back on itself is cut where it loops
    function prune(arr, parent) {
      var out = [];
      for (var i = 0; i < arr.size(); i++) {
        var raw = arr.get(i), d = H.L(raw);
        if (visited.has(d)) continue;
        if (H.isDict(d)) visited.add(d);
        // Kids of a kept field that aren't fields themselves are its widgets: keep them.
        if (keep.has(d) || (terms.has(parent) && H.isDict(d) && !d.get(N.of('T')))) {
          out.push(raw);
          var kids = H.isDict(d) ? H.L(d.get(N.of('Kids'))) : null;
          if (kids instanceof PDFLib.PDFArray && !terms.has(d)) d.set(N.of('Kids'), H.ctx.obj(prune(kids, d)));
        }
      }
      return out;
    }
    var top = H.L(acro.get(N.of('Fields')));
    acro.set(N.of('Fields'), H.ctx.obj(top instanceof PDFLib.PDFArray ? prune(top, null) : []));
  }

  // ---------- page content ----------

  // Count q/Q in content, skipping strings, comments, names and inline image data.
  function countQ(s) {
    var i = 0, n = s.length, depth = 0, unmatched = 0, DELIM = ' \t\r\n\f\0()<>[]{}/%';
    while (i < n) {
      var c = s[i];
      if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
      if (c === '(') {
        var lvl = 1; i++;
        while (i < n && lvl > 0) { if (s[i] === '\\') i += 2; else { if (s[i] === '(') lvl++; else if (s[i] === ')') lvl--; i++; } }
        continue;
      }
      if (c === '<') { if (s[i + 1] === '<') { i += 2; continue; } while (i < n && s[i] !== '>') i++; i++; continue; }
      if (c === '/') { i++; while (i < n && DELIM.indexOf(s[i]) === -1) i++; continue; }
      if (DELIM.indexOf(c) !== -1) { i++; continue; }
      var j = i;
      while (j < n && DELIM.indexOf(s[j]) === -1) j++;
      var tok = s.slice(i, j);
      i = j;
      if (tok === 'q') depth++;
      else if (tok === 'Q') { if (depth) depth--; else unmatched++; }
      else if (tok === 'ID') {   // inline image: binary data up to " EI"
        var m = /[\s]EI(?=[\s]|$)/.exec(s.slice(i + 1));
        i = m ? i + 1 + m.index + 3 : n;
      }
    }
    return { open: depth, unmatched: unmatched };
  }

  // Make sure anything drawn after a page's existing content starts from the default graphics
  // state, even when that content leaves q/Q unbalanced (it can pop more than it pushed, or
  // leave a scaled or clipped state behind). Once per page.
  function balanceContent(PDFLib, doc, page) {
    if (!doc.__qtBalanced) doc.__qtBalanced = new Set();
    var key = page.ref.toString();
    if (doc.__qtBalanced.has(key)) return;
    doc.__qtBalanced.add(key);
    var H = helpers(PDFLib, doc), N = H.N, raw = page.node.get(N.of('Contents')), c = H.L(raw);
    var refs = [];
    if (c instanceof PDFLib.PDFArray) for (var i = 0; i < c.size(); i++) refs.push(c.get(i));
    else if (raw) refs.push(raw);
    if (!refs.length) return;
    var text = '', ok = true;
    refs.forEach(function (r) {
      var s = H.L(r);
      try {
        var bytes = s instanceof PDFLib.PDFRawStream ? PDFLib.decodePDFRawStream(s).decode() : s.getContents ? s.getContents() : new Uint8Array(0);
        for (var k = 0; k < bytes.length; k += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
        text += '\n';
      } catch (e) { ok = false; }
    });
    var cnt = ok ? countQ(text) : { open: 4, unmatched: 4 };   // unreadable: guard generously
    var pre = H.ctx.register(H.ctx.flateStream(new Array(cnt.unmatched + 2).join('q\n'), {}));
    var post = H.ctx.register(H.ctx.flateStream(new Array(cnt.open + 2).join('\nQ'), {}));
    page.node.set(N.of('Contents'), H.ctx.obj([pre].concat(refs, [post])));
  }

  // ---------- flattening ----------

  // Turn widgets into page content: each visible widget's current appearance is drawn where it
  // sits (PDF 2.0 12.5.5: its BBox, transformed by its Matrix, mapped onto its Rect), and the
  // widget is removed. Hidden and NoView widgets are removed without being drawn. `which` is a
  // Set of widget dictionaries, or null for all. Fields left with no widgets leave the form.
  function flattenWidgets(PDFLib, doc, which) {
    var H = helpers(PDFLib, doc), N = H.N, gone = [];
    doc.getPages().forEach(function (page, pi) {
      var annots;
      try { annots = H.L(page.node.get(N.of('Annots'))); } catch (e) { annots = null; }
      if (!(annots instanceof PDFLib.PDFArray)) return;
      var keep = [], ops = [], xobjs = {}, k = 0;
      for (var i = 0; i < annots.size(); i++) {
        var raw = annots.get(i), w = H.L(raw);
        if (!H.isDict(w) || H.L(w.get(N.of('Subtype'))) !== N.of('Widget') || (which && !which.has(w)) || signedSigWidget(PDFLib, H, w)) { keep.push(raw); continue; }
        gone.push(w);
        var flags = H.num(w.get(N.of('F')), 0);
        if (flags & (2 | 32)) continue;   // hidden or never shown: not drawn
        var ap = currentAppearance(PDFLib, H, w);
        if (!ap) continue;
        var bb = H.L(ap.stream.dict.get(N.of('BBox'))), mm = H.L(ap.stream.dict.get(N.of('Matrix'))), rr = H.L(w.get(N.of('Rect')));
        if (!(bb instanceof PDFLib.PDFArray) || !(rr instanceof PDFLib.PDFArray)) continue;
        var b = [0, 1, 2, 3].map(function (j) { return H.num(bb.get(j), 0); });
        var r = [0, 1, 2, 3].map(function (j) { return H.num(rr.get(j), 0); });
        r = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
        var m = mm instanceof PDFLib.PDFArray ? [0, 1, 2, 3, 4, 5].map(function (j) { return H.num(mm.get(j), j === 0 || j === 3 ? 1 : 0); }) : [1, 0, 0, 1, 0, 0];
        var pts = [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(function (p) { return apply(m, p[0], p[1]); });
        var tx0 = Math.min.apply(null, pts.map(function (p) { return p[0]; })), tx1 = Math.max.apply(null, pts.map(function (p) { return p[0]; }));
        var ty0 = Math.min.apply(null, pts.map(function (p) { return p[1]; })), ty1 = Math.max.apply(null, pts.map(function (p) { return p[1]; }));
        if (tx1 - tx0 <= 0 || ty1 - ty0 <= 0) continue;
        var sx = (r[2] - r[0]) / (tx1 - tx0), sy = (r[3] - r[1]) / (ty1 - ty0);
        var name = 'QTFlat' + pi + '_' + (k++);
        xobjs[name] = ap.ref instanceof PDFLib.PDFRef ? ap.ref : H.ctx.register(ap.stream);
        ops.push('q ' + [sx, 0, 0, sy, r[0] - tx0 * sx, r[1] - ty0 * sy].map(n4).join(' ') + ' cm /' + name + ' Do Q');
      }
      if (keep.length === annots.size()) return;
      page.node.set(N.of('Annots'), H.ctx.obj(keep));
      if (!ops.length) return;
      var res = page.node.Resources ? page.node.Resources() : H.L(page.node.get(N.of('Resources')));
      if (!H.isDict(res)) { res = H.ctx.obj({}); page.node.set(N.of('Resources'), res); }
      var xo = H.L(res.get(N.of('XObject')));
      if (!H.isDict(xo)) { xo = H.ctx.obj({}); res.set(N.of('XObject'), xo); }
      Object.keys(xobjs).forEach(function (nm) { xo.set(N.of(nm), xobjs[nm]); });
      balanceContent(PDFLib, doc, page);
      page.node.addContentStream(H.ctx.register(H.ctx.flateStream(ops.join('\n'), {})));
    });
    if (which) {
      // Take the flattened widgets out of the field tree; drop fields left without widgets.
      var acro = H.L(doc.catalog.get(N.of('AcroForm')));
      gone.forEach(function (w) {
        var child = w;
        for (var guard = 0; guard < 32; guard++) {
          var parent = H.L(child.get(N.of('Parent')));
          var list = H.isDict(parent) ? H.L(parent.get(N.of('Kids'))) : H.isDict(acro) ? H.L(acro.get(N.of('Fields'))) : null;
          if (list instanceof PDFLib.PDFArray) for (var i = list.size() - 1; i >= 0; i--) if (H.L(list.get(i)) === child) list.remove(i);
          if (!H.isDict(parent)) break;
          var kids = H.L(parent.get(N.of('Kids')));
          if (kids instanceof PDFLib.PDFArray && kids.size() > 0) break;
          child = parent;
        }
      });
    }
    forgetWidgets(PDFLib, doc, H, gone);
    return gone.length;
  }

  // Widgets drawn into the page (or dropped) must not linger: tagged PDFs point at them from the
  // structure tree (/OBJR), which would keep them, their appearances (hidden fields' values
  // included) and their field data in the file. Empty them and drop those pointers.
  function forgetWidgets(PDFLib, doc, H, gone) {
    if (!gone.length) return;
    var N = H.N, set = new Set(gone);
    gone.forEach(function (w) { w.keys().forEach(function (k) { w.delete(k); }); });
    var root = H.L(doc.catalog.get(N.of('StructTreeRoot')));
    if (!H.isDict(root)) return;
    var isGone = function (v) {
      var d = H.L(v);
      return H.isDict(d) && !d.get(N.of('S')) && set.has(H.L(d.get(N.of('Obj'))));
    };
    var seen = new Set(), stack = [root];
    while (stack.length) {   // iterative and loop-safe: structure trees can be deep or broken
      var node = stack.pop();
      if (!H.isDict(node) || seen.has(node)) continue;
      seen.add(node);
      var raw = node.get(N.of('K')), k = H.L(raw);
      if (k instanceof PDFLib.PDFArray) {
        for (var i = k.size() - 1; i >= 0; i--) { if (isGone(k.get(i))) k.remove(i); else stack.push(H.L(k.get(i))); }
      } else if (isGone(raw)) node.delete(N.of('K'));
      else if (H.isDict(k)) stack.push(k);
    }
  }

  // ---------- saving ----------

  // Objects nothing points to any more (a flattened field's old value and appearances, a removed
  // XFA form, leftovers of earlier edits) would still be written to the file. Replace them with
  // null so they don't carry old data along. Returns how many were dropped.
  // Objects pdf-lib couldn't parse are kept as raw bytes (PDFInvalidObject) and written back as
  // they were; references inside them are found by scanning those bytes. A reference to an
  // object that doesn't exist keeps nothing alive.
  function dropUnreachable(PDFLib, doc) {
    var ctx = doc.context, seen = new Set(), stack = [], t = ctx.trailerInfo || {};
    ['Root', 'Info', 'ID', 'Encrypt'].forEach(function (k) { if (t[k]) stack.push(t[k]); });
    while (stack.length) {
      var v = stack.pop();
      if (v instanceof PDFLib.PDFRef) {
        var key = v.toString();
        if (seen.has(key)) continue;
        seen.add(key);
        var o = ctx.lookup(v);
        if (o) stack.push(o);
      } else if (v instanceof PDFLib.PDFDict) v.entries().forEach(function (e) { stack.push(e[1]); });
      else if (v instanceof PDFLib.PDFArray) v.asArray().forEach(function (x) { stack.push(x); });
      else if (v instanceof PDFLib.PDFStream) stack.push(v.dict);
      else if (PDFLib.PDFInvalidObject && v instanceof PDFLib.PDFInvalidObject) {
        var raw = '', data = v.data || new Uint8Array(0);
        for (var k = 0; k < data.length; k += 0x8000) raw += String.fromCharCode.apply(null, data.subarray(k, k + 0x8000));
        var re = /(\d+)\s+(\d+)\s+R(?![A-Za-z])/g, m;
        while ((m = re.exec(raw))) stack.push(PDFLib.PDFRef.of(+m[1], +m[2]));
      }
    }
    // An object number used twice (an update that reused it with a new generation): the copy
    // nothing reaches is removed outright, so the file doesn't list the number twice.
    var reachedNums = new Set();
    seen.forEach(function (k) { reachedNums.add(k.split(' ')[0]); });
    var dropped = 0;
    ctx.enumerateIndirectObjects().forEach(function (e) {
      var key = e[0].toString();
      if (seen.has(key)) return;
      if (reachedNums.has(key.split(' ')[0])) { ctx.delete(e[0]); dropped++; }
      else if (e[1] !== PDFLib.PDFNull) { ctx.assign(e[0], PDFLib.PDFNull); dropped++; }
    });
    return dropped;
  }

  // pdf-lib can lose the document information dictionary (/Info: title, author…) of linearized
  // files with cross-reference streams. Find it again from the file's trailers or, without the
  // original bytes, as the one unreferenced dictionary that looks like it.
  function recoverInfo(PDFLib, doc, bytes) {
    var ctx = doc.context;
    if (!ctx.trailerInfo || ctx.trailerInfo.Info) return false;
    // An information dictionary: text strings under the usual keys, and only strings or names as
    // values (outline items and role maps also have a /Title, but with references or names).
    var isText = function (v) { return v instanceof PDFLib.PDFString || v instanceof PDFLib.PDFHexString; };
    var isInfo = function (o) {
      if (!(o instanceof PDFLib.PDFDict) || o.get(PDFLib.PDFName.of('Type'))) return false;
      var vals = o.entries().map(function (e) { return e[1]; });
      return vals.length > 0 && vals.every(function (v) { return isText(v) || v instanceof PDFLib.PDFName; }) &&
        ['Title', 'Author', 'Producer', 'Creator', 'CreationDate', 'ModDate', 'Subject', 'Keywords'].some(function (k) { return isText(o.get(PDFLib.PDFName.of(k))); });
    };
    var found = null;
    if (bytes) {
      var text = '';
      for (var k = 0; k < bytes.length; k += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
      var re = /\/Info\s+(\d+)\s+(\d+)\s+R/g, m;
      while ((m = re.exec(text))) {
        var r = PDFLib.PDFRef.of(+m[1], +m[2]);
        if (isInfo(ctx.lookup(r))) found = r;   // the last one is the newest
      }
    }
    if (!found) {
      var cands = [];
      ctx.enumerateIndirectObjects().forEach(function (e) { if (isInfo(e[1])) cands.push(e[0]); });
      if (cands.length === 1) found = cands[0];
    }
    if (found) ctx.trailerInfo.Info = found;
    return !!found;
  }

  // Things a full re-save breaks, handled before saving: Adobe Reader extensions (/Perms /UR3,
  // which stop working and make Reader complain once the file changes) are removed, and existing
  // digital signatures are reported, since any change makes them invalid.
  function prepareSave(PDFLib, doc, bytes) {
    var H = helpers(PDFLib, doc), N = H.N, warnings = [];
    recoverInfo(PDFLib, doc, bytes);
    var form = readForm(PDFLib, doc);
    if (form.signed || form.signaturesExist) warnings.push('This PDF has a digital signature. Saving changes here makes that signature invalid (it will show as altered); keep the original if the signature matters.');
    var perms = H.L(doc.catalog.get(N.of('Perms')));
    if (H.isDict(perms) && (perms.get(N.of('UR3')) || perms.get(N.of('UR')))) {
      perms.delete(N.of('UR3')); perms.delete(N.of('UR'));
      if (!perms.keys().length) doc.catalog.delete(N.of('Perms'));
      warnings.push('Adobe Reader extensions were removed: they’re tied to the original file and would stop working after any change.');
    }
    return warnings;
  }

  // ---------- placing signatures and text ----------

  // Draw placements onto the pages. Each is { page, x, y, w, h } in view units plus either
  // { png } (signatures, uploaded images, text in other scripts) or { text, size, color: [r,g,b] }
  // (Helvetica; must be WinAnsi). Positions follow the page as displayed (rotation, CropBox).
  // Form fields under a placement would be drawn on top of it (fields sit above page content),
  // so those are flattened first (opts.textImage as for fillForm). Returns { warnings }.
  async function drawPlacements(PDFLib, doc, placements, opts) {
    var H = helpers(PDFLib, doc), pages = doc.getPages(), images = new Map(), font = null, warnings = [];
    var covered = new Set(), coveredLabels = [], sigLabels = [];
    if (placements.length) {
      var form = readForm(PDFLib, doc);
      var under = function (wi) {
        return !wi.hidden && placements.some(function (p) {
          if (p.page !== wi.page || !pages[p.page]) return false;
          var vm = viewMatrix(pageView(pages[p.page]), pageRotation(PDFLib, pages[p.page]), 1);
          var b = pdfRectToView(vm.m, wi.rect);
          return p.x < b.x + b.w && p.x + p.w > b.x && p.y < b.y + b.h && p.y + p.h > b.y;
        });
      };
      // Fields about to be drawn into the page need a look that shows their value.
      warnings = warnings.concat(await refreshAppearances(PDFLib, doc, H, form, form.fields.filter(function (f) {
        return f.widgets.some(function (wi, i) { return under(wi) && !signedSigWidget(PDFLib, H, f._widgets[i]); });
      }), opts || {}));
      form.fields.forEach(function (f) {
        f.widgets.forEach(function (wi, i) {
          if (!under(wi) || !currentAppearance(PDFLib, H, f._widgets[i])) return;
          if (signedSigWidget(PDFLib, H, f._widgets[i])) { if (sigLabels.indexOf(f.name) === -1) sigLabels.push(f.name); return; }
          covered.add(f._widgets[i]);
          if (coveredLabels.indexOf(f.label) === -1) coveredLabels.push(f.label);
        });
        // A field whose every widget is flattened leaves the form: drop its value too.
        if (f._widgets.length && f._widgets.every(function (w) { return covered.has(w); })) f._clear = true;
      });
      form.fields.forEach(function (f) { if (f._clear) f._terms.forEach(function (t) { ['V', 'DV', 'I'].forEach(function (k) { t.delete(H.N.of(k)); }); }); });
    }
    if (sigLabels.length) warnings.push('Your signature or text overlaps the digital signature ' + sigLabels.map(function (l) { return '“' + l + '”'; }).join(', ') + '. It stays a signature field drawn on top of the page, so it may hide part of what you placed, and saving changes makes that signature invalid.');
    if (covered.size) {
      flattenWidgets(PDFLib, doc, covered);
      warnings.push('Form fields under your signature or text were made part of the page so they don’t cover it: ' + coveredLabels.map(function (l) { return '“' + l + '”'; }).join(', ') + '.');
    }
    for (var i = 0; i < placements.length; i++) {
      var p = placements[i], page = pages[p.page];
      if (!page) continue;
      balanceContent(PDFLib, doc, page);
      var vm = viewMatrix(pageView(page), pageRotation(PDFLib, page), 1);
      if (p.png) {
        var img = images.get(p.png);
        if (!img) { img = await doc.embedPng(p.png); images.set(p.png, img); }
        var d = viewRectToDrawing(vm.m, p);
        page.drawImage(img, { x: d.x, y: d.y, width: d.width, height: d.height, rotate: PDFLib.degrees(d.rotate) });
      } else if (p.text) {
        if (!font) font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        var base = viewPointToPdf(vm.m, p.x, p.y + p.size * TEXT_BASELINE);
        var along = viewRectToDrawing(vm.m, { x: p.x, y: p.y, w: 1, h: 1 }).rotate;
        var c = p.color || [0, 0, 0];
        page.drawText(p.text, { x: base[0], y: base[1], size: p.size, font: font, color: PDFLib.rgb(c[0], c[1], c[2]), rotate: PDFLib.degrees(along) });
      }
    }
    return { warnings: warnings };
  }
  // Text boxes are TEXT_HEIGHT x size tall with the baseline TEXT_BASELINE x size from the top,
  // which fits Helvetica's ascent (0.718) and descent (0.207) with a little room.
  var TEXT_HEIGHT = 1.15, TEXT_BASELINE = 0.9;

  var api = { pageView: pageView, pageRotation: pageRotation, viewMatrix: viewMatrix, pdfRectToView: pdfRectToView,
              viewRectToDrawing: viewRectToDrawing, viewPointToPdf: viewPointToPdf, isWinAnsi: isWinAnsi, normalizeText: normalizeText,
              xfaKind: xfaKind, readableName: readableName, optionLabel: optionLabel, autoFontSize: autoFontSize, parseDA: parseDA,
              readForm: readForm, readFields: readFields, fillForm: fillForm, flattenWidgets: flattenWidgets, countQ: countQ,
              balanceContent: balanceContent, prepareSave: prepareSave, drawPlacements: drawPlacements, dropUnreachable: dropUnreachable, recoverInfo: recoverInfo,
              TEXT_HEIGHT: TEXT_HEIGHT, TEXT_BASELINE: TEXT_BASELINE };
  Object.keys(api).forEach(function (k) { core[k] = api[k]; });
})(typeof PdfCore !== 'undefined' ? PdfCore : module.exports);

// ---------- fill & sign ----------
// One PDF at a time, saved whole with pdf-lib (form, links and every page kept). Separate from the
// page-arranging code above: it shares only the toast element and the pdf.js worker set-up.
(function () {
  'use strict';
  if (typeof document === 'undefined') return;

  var SIGN_KEY = 'quick-tools:pdf:sign';   // typed-signature style and ink only; never names, values or signatures
  function $(id) { return document.getElementById(id); }
  var C = PdfCore;
  var fillRoot = $('fillMode'), arrangeRoot = $('arrangeMode'), viewer = $('fViewer'), pagesBox = $('fPages');
  var coarse = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);

  var doc = null;          // { seq, name, bytes, pdfjs, xfa, fields, values: Map, saved, savedPlacements, lists, shown, pages }
  var placements = [];     // { id, page, x, y, w, h, kind: 'image'|'text', png, url, text, size, color, el }
  var selectedId = null, nextId = 1, busy = false, docSeq = 0;
  var zoom = null;         // null: fit pages to the width; else a fixed scale
  var MIN_FIT = 0.6, MIN_ZOOM = 0.4, MAX_ZOOM = 4, MAX_PIXELS = 12e6, SMALL_TEXT = 6;
  function dpr() { return Math.min(window.devicePixelRatio || 1, 2); }

  // ---------- small helpers ----------

  var toastEl = $('toast');
  toastEl.setAttribute('role', 'status');
  var toastTimer;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
  }
  function setStatus(text) { $('fStatus').textContent = text || ''; }
  function notice(text) {
    var li = document.createElement('li');
    li.textContent = text;
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-label', 'Dismiss'); b.textContent = '×';
    b.onclick = function () { li.remove(); };
    li.appendChild(b);
    var list = $('fNotices');
    // The same message twice says nothing new.
    if (Array.prototype.some.call(list.children, function (x) { return x.firstChild && x.firstChild.nodeValue === text; })) return;
    list.appendChild(li);
  }
  var liveTimer;
  function announce(text) {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(function () { $('fLive').textContent = text; }, 350);
  }
  function download(bytes, name) {
    var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function readBytes(file) { return file.arrayBuffer().then(function (b) { return new Uint8Array(b); }); }
  function canvasPng(c) {
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) { b ? b.arrayBuffer().then(function (a) { resolve(new Uint8Array(a)); }) : reject(new Error('image encoding failed')); }, 'image/png');
    });
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function copy(v) { return v == null ? null : JSON.parse(JSON.stringify(v)); }
  function hexRgb(hex) { var n = parseInt(hex.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  function loadStyle() { try { return JSON.parse(localStorage.getItem(SIGN_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveStyle() { try { localStorage.setItem(SIGN_KEY, JSON.stringify({ font: $('sFont').value, ink: $('sInk').value })); } catch (e) {} }
  function round1(x) { return Math.round(x * 10) / 10; }

  // ---------- always showing ----------

  // quick-tools note: Fill & sign is a page of its own, so it is always showing. This replaces
  // the code that switched between the Arrange pages and Fill & sign tabs.
  function fillActive() { return true; }
  function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') !== -1; }
  window.addEventListener('dragover', function (e) {
    if (!fillActive() || !hasFiles(e)) return;
    e.preventDefault(); e.stopPropagation();
    viewer.classList.add('drag');
  }, true);
  window.addEventListener('dragleave', function (e) { if (fillActive() && !e.relatedTarget) viewer.classList.remove('drag'); }, true);
  window.addEventListener('drop', function (e) {
    if (!fillActive() || !hasFiles(e)) return;
    e.preventDefault(); e.stopPropagation();
    viewer.classList.remove('drag');
    var files = Array.prototype.slice.call(e.dataTransfer.files);
    var pdfs = files.filter(function (f) { return /\.pdf$/i.test(f.name) || f.type === 'application/pdf'; });
    var pick = pdfs[0] || files[0];
    openFile(pick, files.length > 1 ? 'Fill & sign works on one PDF at a time, so only ' + (pick && pick.name) + ' was opened.' : null);
  }, true);
  window.addEventListener('beforeunload', function (e) { if (doc && dirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- opening a PDF ----------

  function placementsKey() {
    return JSON.stringify(placements.map(function (p) { return [p.id, p.page, round1(p.x), round1(p.y), round1(p.w), round1(p.h), p.text || '', p.size || 0, p.color || '']; }));
  }
  // Unsaved: anything changed since the PDF was opened or last downloaded.
  function dirty() {
    if (!doc) return false;
    if (placementsKey() !== doc.savedPlacements) return true;
    return doc.fields.some(function (f) { return !same(doc.values.get(f.name), doc.saved.get(f.name)); });
  }
  function snapshot(values, pkey) {
    doc.saved = new Map();
    (values || doc.values).forEach(function (v, k) { doc.saved.set(k, copy(v)); });
    doc.savedPlacements = pkey != null ? pkey : placementsKey();
  }

  async function openFile(file, note) {
    if (!file || busy) return;
    if (dirty() && !confirm('Open ' + file.name + '? Your changes to ' + doc.name + ' haven’t been saved.')) return;
    busy = true;
    setStatus('Opening ' + file.name + '…');
    var pd = null;
    try {
      var bytes = await readBytes(file);
      if (!C.looksLikePdf(bytes)) { notice(file.name + ': this isn’t a PDF.'); return; }
      var lib;
      try { lib = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false }); }
      catch (e) {
        notice(file.name + ': ' + (/encrypted/i.test(e.message)
          ? 'this PDF is encrypted (with a password or editing restrictions), so it can’t be filled in or signed here.'
          : 'this PDF looks damaged and couldn’t be read (' + e.message + ').'));
        return;
      }
      await window.__pdfWorkerMode;
      try { pd = await pdfjsLib.getDocument({ data: bytes.slice() }).promise; }
      catch (e) { notice(file.name + ': couldn’t be displayed (' + (e && e.message) + ').'); return; }
      if (pd.numPages !== lib.getPageCount()) {
        notice(file.name + ': this PDF’s page structure is damaged, so it can’t be edited safely here.');
        return;
      }
      var xfa = C.xfaKind(PDFLib, lib);
      var fields = xfa === 'dynamic' ? [] : C.readFields(PDFLib, lib);
      var pages = lib.getPages().map(function (pg, i) {
        var view = C.pageView(pg), rot = C.pageRotation(PDFLib, pg);
        return { index: i, view: view, rotate: rot, vm: C.viewMatrix(view, rot, 1), scale: 1, el: null, rendered: 0, live: false };
      });
      var early = xfa === 'dynamic' ? [] : C.prepareSave(PDFLib, lib, bytes);   // what saving will mean (signatures, Reader extensions)
      closeDoc();
      lastPage = 0;
      var values = new Map();
      fields.forEach(function (f) { values.set(f.name, copy(f.value)); });
      doc = { seq: ++docSeq, name: file.name, bytes: bytes, pdfjs: pd, xfa: xfa, fields: fields, values: values, lists: [], shown: new Set(early), pages: pages };
      pd = null;
      snapshot();
      $('fOutName').value = '';
      $('fOutName').placeholder = file.name.replace(/\.pdf$/i, '') + '-filled';
      buildPages();
      showPanels();
      renderFieldList();
      $('fCount').textContent = doc.pages.length + (doc.pages.length === 1 ? ' page' : ' pages');
      updateScrollPadding();
      if (note) notice(note);
      early.forEach(notice);
    } catch (e) {
      notice(file.name + ': couldn’t be opened (' + (e && e.message || e) + ').');
    } finally {
      if (pd && pd.loadingTask) pd.loadingTask.destroy();
      busy = false;
      setStatus('');
    }
  }

  function closeDoc() {
    placements.forEach(function (p) { if (p.url) URL.revokeObjectURL(p.url); });
    placements = [];
    selectedId = null;
    if (doc) {
      if (doc.pdfjs && doc.pdfjs.loadingTask) doc.pdfjs.loadingTask.destroy();
      doc.lists.forEach(function (el) { el.remove(); });
    }
    doc = null;
    widgetEls = new Map();
    pagesBox.textContent = '';
    $('fNotices').textContent = '';
    $('fPagePick').textContent = '';
    if (nearObs) nearObs.disconnect();
    if (farObs) farObs.disconnect();
  }

  function showPanels() {
    var dyn = doc.xfa === 'dynamic';
    $('fEmpty').hidden = true;
    $('fDocBits').hidden = false;
    $('fSkip').hidden = false;
    $('fAddSig').hidden = $('fAddText').hidden = dyn;
    $('fFormPanel').hidden = false;
    $('fSignPanel').hidden = dyn;
    $('fTextPanel').hidden = dyn;
    $('fSavePanel').hidden = dyn;
    $('fFlattenRow').hidden = !doc.fields.some(function (f) { return f.type !== 'button' && !f.signed; });   // signed signatures are never flattened
    $('fFlatten').checked = false;
    var pick = $('fPagePick');
    doc.pages.forEach(function (pg) { var o = document.createElement('option'); o.value = pg.index; o.textContent = (pg.index + 1) + ' of ' + doc.pages.length; pick.appendChild(o); });
    if (stab === 'draw') sizePad();
    updateSignature();
  }

  // ---------- pages ----------

  // Pages near the screen are drawn; pages far away give their pictures back (large PDFs would
  // otherwise hold hundreds of megabytes of canvases) and are drawn again when they come back.
  var FAR = 2400, FAR_MARGIN = FAR + 'px 0px';
  // One batch can hold several entries per page (fast scrolling): only the latest counts.
  var nearObs = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    var last = new Map();
    entries.forEach(function (en) { last.set(en.target, en); });
    last.forEach(function (en) { if (en.isIntersecting) renderPage(+en.target.dataset.page); });
  }, { rootMargin: '600px 0px' }) : null;
  function isNear(pg) {
    var r = pg.el.getBoundingClientRect();
    return r.bottom > -FAR && r.top < window.innerHeight + FAR;
  }
  var farObs = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) { if (!en.isIntersecting) releasePage(+en.target.dataset.page); });
  }, { rootMargin: FAR_MARGIN }) : null;

  function availableWidth() { return Math.max(200, viewer.clientWidth - 30); }

  // Scrolling (to a page, a field or a focused element) stops below the sticky document bar.
  function barBottom() {
    var bar = document.querySelector('#fillMode .fbar');
    if (!bar || !fillActive() || getComputedStyle(bar).position !== 'sticky') return 0;
    var r = bar.getBoundingClientRect();
    return r.top <= 1 ? r.bottom : 0;
  }
  function updateScrollPadding() {
    var bar = document.querySelector('#fillMode .fbar');
    var sticky = fillActive() && bar && getComputedStyle(bar).position === 'sticky';
    document.documentElement.style.scrollPaddingTop = sticky ? (bar.offsetHeight + 8) + 'px' : '';
  }

  function buildPages() {
    pagesBox.textContent = '';
    doc.pages.forEach(function (pg) {
      var el = document.createElement('div');
      el.className = 'fpage';
      el.dataset.page = pg.index;
      el.innerHTML = '<span class="fpnum" aria-hidden="true">Page ' + (pg.index + 1) + '</span><canvas class="fcanvas" aria-hidden="true" width="1" height="1"></canvas><div class="flayer"></div>';
      pg.el = el; pg.canvas = el.querySelector('canvas'); pg.layer = el.querySelector('.flayer');
      pg.layer.addEventListener('pointerdown', function (e) { if (e.target === pg.layer) select(null); });
      pagesBox.appendChild(el);
      buildWidgets(pg);
      if (farObs) farObs.observe(el);
    });
    layout();
  }

  function scaleFor(pg) {
    return zoom != null ? zoom : Math.max(MIN_FIT, Math.min(availableWidth() / pg.vm.width, 1.6));
  }

  // Size every page, move its fields and items to match, and redraw what's visible. Elements are
  // moved, never rebuilt, so focus and the caret stay where they were.
  function layout() {
    if (!doc) return;
    doc.pages.forEach(function (pg) {
      var s = scaleFor(pg);
      var changed = Math.abs(s - pg.scale) > 0.001 || !pg.el.style.width;
      pg.scale = s;
      pg.el.style.width = Math.round(pg.vm.width * s) + 'px';
      pg.el.style.height = Math.round(pg.vm.height * s) + 'px';
      if (changed) {
        pg.rendered = 0;
        pg.widgets.forEach(function (el) { posWidget(el, s); });
        // Observing again makes the observer report visibility afresh, so resized pages redraw.
        if (nearObs) { nearObs.unobserve(pg.el); nearObs.observe(pg.el); } else renderPage(pg.index);
      }
    });
    placements.forEach(drawPlacement);
  }
  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (!fillActive()) return;
      updateScrollPadding();
      if (stab === 'draw') sizePad();
      if (zoom == null) layout();
    }, 150);
  });

  var renderSeq = 0;
  async function renderPage(i) {
    var pg = doc && doc.pages[i];
    if (!pg || pg.rendered === pg.scale) return;
    if (pg.task) { try { pg.task.cancel(); } catch (e) {} pg.task = null; }
    var mine = pg.rendered = pg.scale, gen = pg.gen = (pg.gen || 0) + 1, d = doc;
    try {
      var page = await d.pdfjs.getPage(i + 1);
      var px = pg.scale * dpr(), area = pg.vm.width * pg.vm.height * px * px;
      if (area > MAX_PIXELS) px *= Math.sqrt(MAX_PIXELS / area);   // keep very large zooms affordable
      var vp = page.getViewport({ scale: px });
      var c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      c.className = 'fcanvas';
      c.setAttribute('aria-hidden', 'true');
      // Form widgets are left off the picture: the page shows live inputs in their place.
      if (pg.gen !== gen) return;
      var task = pg.task = page.render({ canvas: c, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS });
      await task.promise;
      if (pg.task === task) pg.task = null;
      // Released or redrawn meanwhile, or scrolled far away: drop it rather than keep it.
      if (d !== doc || pg.gen !== gen || (nearObs && !isNear(pg))) { c.width = c.height = 0; if (pg.gen === gen) pg.rendered = 0; return; }
      if (pg.live) pg.canvas.width = pg.canvas.height = 0;
      pg.el.replaceChild(c, pg.canvas);
      pg.canvas = c;
      pg.live = true;
      renderSeq++;
    } catch (e) { if (pg.gen === gen) { pg.rendered = 0; pg.task = null; } }
  }
  // Gives the page's picture back, and cancels (and discards) a drawing still in progress.
  function releasePage(i) {
    var pg = doc && doc.pages[i];
    if (!pg) return;
    pg.gen = (pg.gen || 0) + 1;
    pg.rendered = 0;
    if (pg.task) { try { pg.task.cancel(); } catch (e) {} pg.task = null; }
    if (!pg.live) return;
    var c = document.createElement('canvas');
    c.width = c.height = 1; c.className = 'fcanvas'; c.setAttribute('aria-hidden', 'true');
    pg.canvas.width = pg.canvas.height = 0;   // frees its memory now, not at garbage collection
    pg.el.replaceChild(c, pg.canvas);
    pg.canvas = c; pg.live = false;
  }

  // ---------- zoom and the page picker ----------

  function keepPlace(fn) {
    var pi = currentPage(), el = doc.pages[pi].el, r = el.getBoundingClientRect();
    var frac = r.height ? Math.max(0, -r.top) / r.height : 0;
    fn();
    var r2 = el.getBoundingClientRect();
    window.scrollTo(window.scrollX, r2.top + window.scrollY + frac * r2.height - (r.top > 0 ? r.top : 0));
  }
  function setZoom(z) {
    if (!doc) return;
    keepPlace(function () { zoom = z == null ? null : Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z)); layout(); });
    var s = Math.round(doc.pages[currentPage()].scale * 100);
    $('fZoomFit').textContent = zoom == null ? 'Fit' : s + '%';
    syncZoomMenu();
    $('fZoomFit').setAttribute('aria-label', 'Zoom ' + s + '%' + (zoom == null ? ', fitted to the width' : '') + '. Fit to width');
    announce('Zoom ' + s + '%');
  }
  $('fZoomIn').onclick = function () { setZoom(doc.pages[currentPage()].scale * 1.25); };
  $('fZoomOut').onclick = function () { setZoom(doc.pages[currentPage()].scale / 1.25); };
  $('fZoomFit').onclick = function () { setZoom(null); };
  $('fZoomSel').addEventListener('change', function () { setZoom(this.value === 'fit' ? null : +this.value); });
  function syncZoomMenu() {
    var sel = $('fZoomSel'), want = zoom == null ? 'fit' : String(Math.round(zoom * 100) / 100);
    var custom = sel.querySelector('option[data-custom]');
    if (!Array.prototype.some.call(sel.options, function (o) { return o.value === want && !o.dataset.custom; })) {
      if (!custom) { custom = document.createElement('option'); custom.dataset.custom = '1'; sel.appendChild(custom); }
      custom.value = want; custom.textContent = Math.round(zoom * 100) + '%';
    } else if (custom) custom.remove();
    sel.value = want;
  }

  // The page most in view; with none in view (say, reading the side panel on a phone), the last
  // one that was.
  var lastPage = 0;
  function currentPage() {
    var best = 0, bestArea = 0, vh = window.innerHeight, top = barBottom();
    doc.pages.forEach(function (pg) {
      var r = pg.el.getBoundingClientRect(), vis = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, top));
      if (vis > bestArea) { bestArea = vis; best = pg.index; }
    });
    if (bestArea > 0) lastPage = best;
    return Math.min(lastPage, doc.pages.length - 1);
  }
  // The picker follows the page in view; choosing a page scrolls to it.
  var pickedAt = 0, scrollQueued = false;
  window.addEventListener('scroll', function () {
    if (scrollQueued || !doc || !fillActive()) return;
    scrollQueued = true;
    requestAnimationFrame(function () {
      scrollQueued = false;
      if (!doc || Date.now() - pickedAt < 800 || document.activeElement === $('fPagePick')) return;
      $('fPagePick').value = String(currentPage());
    });
  }, { passive: true });
  $('fPagePick').addEventListener('change', function () {
    pickedAt = Date.now();
    lastPage = +this.value;
    doc.pages[+this.value].el.scrollIntoView({ block: 'start' });
  });
  function targetPage() {
    var v = +$('fPagePick').value;
    return doc.pages[v] ? v : currentPage();
  }

  // ---------- form fields on the page ----------

  var widgetEls = new Map();   // field name -> [input elements]

  function buildWidgets(pg) {
    pg.widgets = [];
    var items = [];
    doc.fields.forEach(function (f, fi) {
      f.widgets.forEach(function (w, wi) {
        if (w.page === pg.index && !w.hidden) items.push({ f: f, fi: fi, w: w, r: C.pdfRectToView(pg.vm.m, w.rect) });
      });
    });
    // Reading order: top to bottom, then left to right.
    items.sort(function (a, b) { return Math.abs(a.r.y - b.r.y) > 4 ? a.r.y - b.r.y : a.r.x - b.r.x; });
    items.forEach(function (it) {
      var el = makeWidget(it.f, it.fi, it.w, it.r);
      if (!el) return;
      el._pg = pg;
      // Text turned by /MK /R shows turned on screen too (relative to the page's own rotation).
      el._turn = el._kind === 'box' ? 0 : ((it.w.rotate - pg.rotate) % 360 + 360) % 360;
      var box = el._wrap || el;
      pg.layer.appendChild(box);
      if (el._mark) pg.layer.appendChild(el._mark);
      pg.widgets.push(el);
      if (el.classList.contains('fw') || el.className === 'fsig') {
        if (!widgetEls.has(it.f.name)) widgetEls.set(it.f.name, []);
        widgetEls.get(it.f.name).push(el);
      }
    });
    // How far each check box / radio button may grow before reaching another field: the distance
    // from its centre to the nearest other widget (view units). Growth takes half of the gap.
    pg.widgets.forEach(function (el) {
      if (el._kind !== 'box') return;
      var r = el._r, cx = r.x + r.w / 2, cy = r.y + r.h / 2, room = Infinity;
      pg.widgets.forEach(function (o) {
        if (o === el) return;
        var q = o._r, dx = Math.max(0, Math.abs(cx - (q.x + q.w / 2)) - q.w / 2), dy = Math.max(0, Math.abs(cy - (q.y + q.h / 2)) - q.h / 2);
        room = Math.min(room, Math.max(dx, dy));
      });
      el._room = room;
    });
  }

  function place(el, r, s) {
    el.style.left = (r.x * s) + 'px'; el.style.top = (r.y * s) + 'px';
    el.style.width = (r.w * s) + 'px'; el.style.height = (r.h * s) + 'px';
  }

  // The size text is drawn at in the saved PDF (points): the field's own, or the automatic size.
  function fieldPt(f, w, r) {
    var turn = ((w.rotate - doc.pages[w.page].rotate) % 360 + 360) % 360;
    var h = turn % 180 ? r.w : r.h;
    return f.da.size > 0 ? f.da.size : C.autoFontSize(h, f.multiline || f.type === 'listbox');
  }

  // Put a field's element where its widget is, at scale s.
  function posWidget(el, s) {
    var r = el._r;
    if (el._kind === 'box') {
      var side = Math.min(r.w, r.h) * s, half = side / 2, grow = coarse ? Math.max(half, 18) : half;
      if (el._room !== Infinity) grow = Math.min(grow, Math.max(half, (el._room * s + half) / 2));
      var hit = 2 * grow;
      var cx = (r.x + r.w / 2) * s, cy = (r.y + r.h / 2) * s;
      el._wrap.style.left = (cx - hit / 2) + 'px'; el._wrap.style.top = (cy - hit / 2) + 'px';
      el._wrap.style.width = el._wrap.style.height = hit + 'px';
      el.style.width = el.style.height = side + 'px';
    } else {
      if (el._turn) {
        var tw = (el._turn % 180 ? r.h : r.w) * s, th = (el._turn % 180 ? r.w : r.h) * s;
        el.style.left = ((r.x + r.w / 2) * s - tw / 2) + 'px'; el.style.top = ((r.y + r.h / 2) * s - th / 2) + 'px';
        el.style.width = tw + 'px'; el.style.height = th + 'px';
        el.style.transform = 'rotate(' + (-el._turn) + 'deg)';
      } else place(el, r, s);
      el._h = parseFloat(el.style.height);
      if (el._pt) el.style.setProperty('--fs', (el._pt * s) + 'px');
      if (el._comb) {
        var cell = (el._turn % 180 ? r.h : r.w) * s / el._comb, fs = Math.min(el._pt * s, cell * 1.4);
        el.style.setProperty('--fs', fs + 'px');
        el.style.letterSpacing = Math.max(0, cell - 0.6 * fs) + 'px';
        el.style.paddingLeft = Math.max(0, (cell - 0.6 * fs) / 2) + 'px';
      }
    }
    if (el._mark) { el._mark.style.left = ((r.x + r.w) * s) + 'px'; el._mark.style.top = (r.y * s) + 'px'; }
    if (el === document.activeElement) growFocused(el);
  }

  // Phones show focused fields with 16 px text (smaller text makes them zoom the page); a field
  // too short for that grows while it's being edited, so what's typed stays readable.
  function growFocused(el) {
    if (el._kind === 'box' || el.className === 'fsig' || el._turn) return;
    var fs = parseFloat(getComputedStyle(el).fontSize) || 0, need = Math.ceil(fs * 1.35);
    if (need > el._h + 0.5) {
      el.style.height = need + 'px';
      el.style.top = (el._r.y * el._pg.scale - (need - el._h) / 2) + 'px';
      el.classList.add('grown');
    }
  }
  function shrinkBlurred(el) {
    if (!el.classList.contains('grown')) return;
    el.classList.remove('grown');
    posWidget(el, el._pg.scale);
  }

  function optLabel(f, value) {
    for (var i = 0; i < (f.options || []).length; i++) if (f.options[i].value === value) return f.options[i].label || value;
    return value;
  }

  function makeWidget(f, fi, w, r) {
    var v = doc.values.get(f.name), el;
    if (f.type === 'text') {
      el = document.createElement(f.multiline ? 'textarea' : 'input');
      if (!f.multiline) el.type = f.password ? 'password' : 'text';
      el.value = v || '';
      if (f.maxLength != null) el.maxLength = f.maxLength;
      el.autocomplete = 'off';
      el.spellcheck = false;
      el._pt = fieldPt(f, w, r);
      if (f.comb) { el.classList.add('comb'); el._comb = f.maxLength; }
      el.addEventListener('input', function () { setValue(f, el.value, el); });
      if (f.readOnly) el.readOnly = true;
    } else if (f.type === 'checkbox' || f.type === 'radio') {
      el = document.createElement('input');
      el.type = f.type;
      el._state = w.state;
      // Native radio groups allow one checked button; fields whose buttons turn on together
      // (same choice twice) are handled here instead.
      var states = f.widgets.map(function (x) { return x.state; });
      if (f.type === 'radio' && states.length === new Set(states).size) el.name = 'qtf' + doc.seq + '-r' + fi;
      el.checked = v != null && v === w.state;
      el.addEventListener('click', function (e) { if (f.readOnly) e.preventDefault(); });
      el.addEventListener('change', function () {
        if (f.type === 'radio' && !el.checked) return;
        setValue(f, el.checked ? w.state : null, el);
      });
      el._kind = 'box';
      var wrap = document.createElement('label');
      wrap.className = 'fbox';
      wrap.appendChild(el);
      el._wrap = wrap;
      if (f.readOnly) el.setAttribute('aria-readonly', 'true');
    } else if (f.type === 'dropdown' && f.editable && !f.multiSelect) {
      el = document.createElement('input');
      el.type = 'text';
      var dl = document.createElement('datalist');
      dl.id = 'qtf' + doc.seq + '-list' + fi + '-' + f.widgets.indexOf(w);
      f.options.forEach(function (o) { var op = document.createElement('option'); op.value = o.label || o.value; dl.appendChild(op); });
      fillRoot.appendChild(dl);
      doc.lists.push(dl);
      el.setAttribute('list', dl.id);
      el.value = v && v[0] != null ? optLabel(f, v[0]) : '';
      el._pt = fieldPt(f, w, r);
      el.addEventListener('input', function () {
        // A label picked from the list stores its export value.
        var t = el.value, o = f.options.filter(function (x) { return x.label === t; })[0];
        setValue(f, t ? [o ? o.value : t] : [], el);
      });
      if (f.readOnly) el.readOnly = true;
    } else if (f.type === 'dropdown' || f.type === 'listbox') {
      el = document.createElement('select');
      if (f.type === 'listbox' || f.multiSelect) { el.multiple = !!f.multiSelect; el.size = Math.max(2, Math.min(f.options.length, Math.floor(r.h / 11) || 2)); }
      if (f.type === 'dropdown' && !f.multiSelect) {
        var none = document.createElement('option'); none.value = ''; none.textContent = ''; el.appendChild(none);
      }
      f.options.forEach(function (o) {
        var op = document.createElement('option'); op.value = o.value; op.textContent = o.label || C.optionLabel(o.value);
        op.selected = Array.isArray(v) && v.indexOf(o.value) !== -1;
        el.appendChild(op);
      });
      el._pt = f.type === 'listbox' ? Math.min(10, r.h / Math.max(1, el.size) * 0.75) : fieldPt(f, w, r);
      el.addEventListener('change', function () {
        if (f.readOnly) { syncSelect(el, doc.values.get(f.name)); return; }
        setValue(f, Array.prototype.filter.call(el.options, function (o) { return o.selected && o.value !== ''; }).map(function (o) { return o.value; }), el);
      });
      if (f.readOnly) {
        // Selects have no read-only state: keep it focusable and readable, but unchangeable.
        el.setAttribute('aria-readonly', 'true');
        el.addEventListener('mousedown', function (e) { e.preventDefault(); el.focus(); });
        el.addEventListener('keydown', function (e) { if (e.key !== 'Tab' && e.key !== 'Escape') e.preventDefault(); });
      }
    } else if (f.type === 'signature') {
      if (f.signed) return null;   // already signed: its own look stays on the page
      el = document.createElement('div');
      el.className = 'fsig';
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Sign here';
      b.setAttribute('aria-label', 'Place your signature in the signature field “' + f.label + '”');
      b.addEventListener('click', function () { signInto(w.page, r); });
      el.appendChild(b);
      el._r = r;
      return el;
    } else return null;   // push buttons and unknown fields: shown by nothing, kept in the file
    el._r = r;
    el.classList.add('fw');
    if (f.readOnly) el.classList.add('ro');
    el.dataset.field = f.name;
    var choice = (f.type === 'radio' || f.type === 'checkbox' && f.options.length > 1) ? ': ' + (w.label || w.state) : '';
    el.setAttribute('aria-label', f.label + choice + (f.readOnly ? ' (locked)' : ''));
    el.title = f.label + choice;
    if (f.required) {
      el.required = true;   // announced as "required" once, by the input itself
      el.classList.add('req');
      var mark = document.createElement('span');
      mark.className = 'reqmark'; mark.textContent = '*'; mark.setAttribute('aria-hidden', 'true');
      el._mark = mark;
    }
    // Phones zoom into inputs whose text is under 16 px; the field grows its text while editing.
    el.addEventListener('pointerdown', function (e) { if (e.pointerType === 'touch') el.classList.add('touchfocus'); });
    el.addEventListener('focus', function () { growFocused(el); });
    el.addEventListener('blur', function () { el.classList.remove('touchfocus'); shrinkBlurred(el); });
    return el;
  }

  function syncSelect(el, v) {
    Array.prototype.forEach.call(el.options, function (o) { o.selected = Array.isArray(v) && v.indexOf(o.value) !== -1; });
  }
  function setValue(f, v, src) {
    doc.values.set(f.name, v);
    (widgetEls.get(f.name) || []).forEach(function (el) {
      if (el === src) return;
      if (el.tagName === 'SELECT') syncSelect(el, v);
      else if (el._kind === 'box') el.checked = v != null && el._state === v;
      else if (f.type === 'text') el.value = v || '';
      else el.value = Array.isArray(v) && v[0] != null ? optLabel(f, v[0]) : '';
    });
    updateFieldItem(f);
  }

  // ---------- field list ----------

  var TYPE_NAMES = { text: 'text', checkbox: 'checkbox', radio: 'choice', dropdown: 'list', listbox: 'list', signature: 'signature field', button: 'button', unknown: 'field' };
  function typeName(f) { return f.type === 'checkbox' && f.options.length > 1 ? 'choice' : TYPE_NAMES[f.type]; }
  function shownWidgets(f) { return f.widgets.filter(function (w) { return !w.hidden; }); }

  function describe(f) {
    var v = doc.values.get(f.name);
    if (f.type === 'checkbox' && f.options.length <= 1) return v ? 'checked' : 'not checked';
    if (f.type === 'signature') return f.signed ? 'digitally signed' : 'use “Sign here”';
    if (f.type === 'checkbox' || f.type === 'radio') return v != null ? optLabel(f, v) : 'none chosen';
    if (Array.isArray(v)) return v.length ? v.map(function (x) { return optLabel(f, x); }).join(', ') : 'empty';
    return v ? (f.password ? '•••' : String(v)) : 'empty';
  }

  function renderFieldList() {
    var ul = $('fFieldList'), info = $('fFormInfo');
    ul.textContent = '';
    var list = doc.fields.filter(function (f) { return f.type !== 'button' && shownWidgets(f).length; });
    var req = list.filter(function (f) { return f.required; }).length;
    var msgs = [];
    if (doc.xfa === 'dynamic') msgs.push('This is a dynamic XFA form (made with Adobe LiveCycle Designer). Its pages are generated by Adobe software, so it can’t be filled in or signed here; open it in Adobe Acrobat Reader.');
    else if (!list.length) msgs.push('This PDF has no form fields. You can still sign it or add text.');
    else msgs.push(list.length + (list.length === 1 ? ' field' : ' fields') + (req ? ', ' + req + ' required (marked *)' : '') + '. Type straight into the page, or pick a field here to jump to it.');
    if (doc.xfa === 'hybrid') msgs.push('It also has an XFA (Adobe LiveCycle) version, which is removed when you save, so PDF readers show the values filled in here.');
    if (list.some(function (f) { return f.type === 'signature' && !f.signed; })) msgs.push('Signature fields expect a digital signature; “Sign here” places a picture of your signature over them instead.');
    if (list.some(function (f) { return f.password; })) msgs.push('Password fields are saved as asterisks only: the password itself isn’t kept in the PDF.');
    if (doc.fields.some(function (f) { return f.type === 'unknown'; })) msgs.push('Some fields couldn’t be read and are left as they are.');
    info.textContent = msgs.join(' ');
    list.forEach(function (f) {
      var li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = '<span class="fl"></span><span class="fv"></span><span class="ft"></span>';
      b.querySelector('.fl').textContent = f.label + (f.required ? ' *' : '');
      if (f.required) b.querySelector('.fl').classList.add('rq');
      b.querySelector('.ft').textContent = typeName(f) + (f.readOnly ? ', locked' : '') + ' · p. ' + (shownWidgets(f)[0].page + 1);
      b.onclick = function () { focusField(f); };
      li.appendChild(b);
      f.item = b;
      ul.appendChild(li);
      updateFieldItem(f);
    });
  }
  function updateFieldItem(f) {
    if (!f.item) return;
    f.item.querySelector('.fv').textContent = describe(f);
    f.item.setAttribute('aria-label', f.label + (f.required ? ', required' : '') + ', ' + typeName(f) + (f.readOnly ? ', locked' : '') +
      ', page ' + (shownWidgets(f)[0].page + 1) + ', ' + describe(f) + '. Go to field.');
  }
  function focusField(f) {
    var el = (widgetEls.get(f.name) || [])[0];
    if (!el) { var w = shownWidgets(f)[0]; if (w) doc.pages[w.page].el.scrollIntoView({ block: 'center' }); return; }
    (el._wrap || el).scrollIntoView({ block: 'center' });
    (el.className === 'fsig' ? el.querySelector('button') : el).focus({ preventScroll: true });
  }

  // ---------- signature: draw, type or image ----------

  // Strokes are kept in the pad's size when the first stroke was drawn (refW x refH) and drawn
  // scaled to fit, so turning a phone or resizing the window never crops them.
  var sig = { strokes: [], png: null, url: null, w: 0, h: 0, refW: 0, refH: 0 };
  function padFit() {
    var w = pad.clientWidth || 260, h = pad.clientHeight || 130;
    if (!sig.strokes.length || !sig.refW) { sig.refW = w; sig.refH = h; }
    return Math.min(w / sig.refW, h / sig.refH);
  }
  var pad = $('sPad'), padCtx = pad.getContext('2d');
  var stab = 'draw';

  function setSigTab(t, focus) {
    stab = t;
    [['draw', 'sTabDraw', 'sDraw'], ['type', 'sTabType', 'sType'], ['image', 'sTabImage', 'sImage']].forEach(function (x) {
      var on = x[0] === t;
      $(x[1]).setAttribute('aria-selected', String(on));
      $(x[1]).tabIndex = on ? 0 : -1;
      $(x[2]).hidden = !on;
      if (on && focus) $(x[1]).focus();
    });
    if (t === 'draw') sizePad();
    updateSignature();
  }
  $('sTabDraw').onclick = function () { setSigTab('draw'); };
  $('sTabType').onclick = function () { setSigTab('type'); };
  $('sTabImage').onclick = function () { setSigTab('image'); };
  document.querySelector('.stabs').addEventListener('keydown', function (e) {
    var order = ['draw', 'type', 'image'], i = order.indexOf(stab);
    if (e.key === 'ArrowRight') { e.preventDefault(); setSigTab(order[(i + 1) % 3], true); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setSigTab(order[(i + 2) % 3], true); }
  });

  function sizePad() {
    var w = pad.clientWidth || 260, h = pad.clientHeight || 130, k = dpr();
    if (pad.width !== Math.round(w * k) || pad.height !== Math.round(h * k)) { pad.width = Math.round(w * k); pad.height = Math.round(h * k); }
    drawStrokes(padCtx, sig.strokes, padFit() * k, 0, 0, $('sInk').value);
  }

  // Smooth strokes: quadratic curves through the midpoints between samples.
  function drawStrokes(ctx, strokes, scale, ox, oy, ink) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.lineCap = ctx.lineJoin = 'round';
    strokes.forEach(function (st) {
      var pts = st.points;
      if (!pts.length) return;
      if (pts.length === 1) {
        ctx.beginPath(); ctx.arc((pts[0].x - ox) * scale, (pts[0].y - oy) * scale, st.width * scale / 2, 0, Math.PI * 2); ctx.fill();
        return;
      }
      for (var i = 1; i < pts.length; i++) {
        var a = pts[i - 1], b = pts[i], prev = pts[i - 2] || a;
        ctx.beginPath();
        ctx.lineWidth = st.width * (0.55 + 0.9 * ((a.p + b.p) / 2)) * scale;
        ctx.moveTo(((prev.x + a.x) / 2 - ox) * scale, ((prev.y + a.y) / 2 - oy) * scale);
        ctx.quadraticCurveTo((a.x - ox) * scale, (a.y - oy) * scale, ((a.x + b.x) / 2 - ox) * scale, ((a.y + b.y) / 2 - oy) * scale);
        if (i === pts.length - 1) ctx.lineTo((b.x - ox) * scale, (b.y - oy) * scale);
        ctx.stroke();
      }
    });
  }

  var drawing = null;
  pad.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    sizePad();   // the pad may have been laid out while its panel was hidden
    pad.setPointerCapture(e.pointerId);
    var r = pad.getBoundingClientRect(), f = padFit();
    drawing = { width: (e.pointerType === 'pen' ? 2.6 : 2.4) / f, points: [{ x: (e.clientX - r.left) / f, y: (e.clientY - r.top) / f, p: e.pointerType === 'pen' && e.pressure ? e.pressure : 0.5 }] };
    sig.strokes.push(drawing);
    drawStrokes(padCtx, sig.strokes, f * dpr(), 0, 0, $('sInk').value);
  });
  pad.addEventListener('pointermove', function (e) {
    if (!drawing) return;
    var r = pad.getBoundingClientRect(), f = padFit();
    var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (!evs.length) evs = [e];
    evs.forEach(function (ev) {
      var last = drawing.points[drawing.points.length - 1], x = (ev.clientX - r.left) / f, y = (ev.clientY - r.top) / f;
      if (Math.hypot(x - last.x, y - last.y) * f < 1) return;
      drawing.points.push({ x: x, y: y, p: ev.pointerType === 'pen' && ev.pressure ? ev.pressure : 0.5 });
    });
    drawStrokes(padCtx, sig.strokes, f * dpr(), 0, 0, $('sInk').value);
  });
  function endStroke() { if (!drawing) return; drawing = null; updateSignature(); }
  pad.addEventListener('pointerup', endStroke);
  pad.addEventListener('pointercancel', endStroke);
  $('sUndo').onclick = function () { sig.strokes.pop(); sizePad(); updateSignature(); };
  $('sClear').onclick = function () { sig.strokes = []; sizePad(); updateSignature(); };
  $('sInk').onchange = function () { saveStyle(); sizePad(); updateSignature(); };

  // Handwriting-style fonts that ship with common systems; offered when present.
  var SCRIPT_FONTS = [['Snell Roundhand', '"Snell Roundhand"'], ['Apple Chancery', '"Apple Chancery"'], ['Bradley Hand', '"Bradley Hand"'],
    ['Segoe Script', '"Segoe Script"'], ['Lucida Handwriting', '"Lucida Handwriting"'], ['Brush Script', '"Brush Script MT"'],
    ['Ink Free', '"Ink Free"'], ['Noteworthy', '"Noteworthy"'], ['Dancing Script', '"Dancing Script"']];
  (function fillFonts() {
    var c = document.createElement('canvas').getContext('2d'), sel = $('sFont');
    function width(font) { c.font = '40px ' + font; return c.measureText('Handwriting Sample qgy').width; }
    SCRIPT_FONTS.forEach(function (f) {
      if (width(f[1] + ', monospace') === width('monospace') && width(f[1] + ', serif') === width('serif')) return;
      var o = document.createElement('option'); o.value = f[1]; o.textContent = f[0]; sel.appendChild(o);
    });
    var o = document.createElement('option'); o.value = 'cursive'; o.textContent = 'Handwriting (browser default)'; sel.appendChild(o);
    var st = loadStyle();
    if (st.font && Array.prototype.some.call(sel.options, function (x) { return x.value === st.font; })) sel.value = st.font;
    if (st.ink) $('sInk').value = st.ink;
  })();
  $('sName').addEventListener('input', updateSignature);
  $('sFont').addEventListener('change', function () { saveStyle(); updateSignature(); });

  var uploaded = null;   // HTMLImageElement
  $('sPick').onclick = function () { $('sFile').click(); };
  $('sFile').addEventListener('change', function (e) {
    var f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    var url = URL.createObjectURL(f), img = new Image();
    img.onload = function () { uploaded = img; updateSignature(); };
    img.onerror = function () { URL.revokeObjectURL(url); toast('That image couldn’t be read.'); };
    img.src = url;
  });
  $('sKnockout').addEventListener('change', updateSignature);

  // A canvas cropped to the non-transparent pixels, with a little room.
  function cropCanvas(c, padPx) {
    var g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data;
    var x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (var y = 0; y < c.height; y++) for (var x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - padPx); y0 = Math.max(0, y0 - padPx); x1 = Math.min(c.width - 1, x1 + padPx); y1 = Math.min(c.height - 1, y1 + padPx);
    var out = document.createElement('canvas');
    out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
    out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    return out;
  }

  // Build the current signature as a transparent PNG (about 4x its on-screen size). Placing waits
  // for the latest build (sigReady), so a stroke or keystroke just made is always included.
  var sigSeq = 0, sigPromise = Promise.resolve();
  function updateSignature() { sigPromise = buildSignature(); return sigPromise; }
  async function sigReady() { var p; do { p = sigPromise; await p; } while (p !== sigPromise); }
  async function buildSignature() {
    var mine = ++sigSeq, c = null, K = 4, png = null;
    try {
      if (stab === 'draw' && sig.strokes.length) {
        var w = sig.refW || pad.clientWidth || 260, h = sig.refH || pad.clientHeight || 130;
        c = document.createElement('canvas');
        c.width = Math.round(w * K); c.height = Math.round(h * K);
        drawStrokes(c.getContext('2d'), sig.strokes, K, 0, 0, $('sInk').value);
        c = cropCanvas(c, 6 * K);
      } else if (stab === 'type' && $('sName').value.trim()) {
        var text = $('sName').value.trim(), font = (48 * K) + 'px ' + $('sFont').value;
        c = document.createElement('canvas');
        var g = c.getContext('2d');
        g.font = font;
        c.width = Math.ceil(g.measureText(text).width + 60 * K); c.height = Math.ceil(110 * K);
        g = c.getContext('2d'); g.font = font; g.fillStyle = $('sInk').value; g.textBaseline = 'alphabetic';
        g.fillText(text, 30 * K, 72 * K);
        c = cropCanvas(c, 4 * K);
      } else if (stab === 'image' && uploaded) {
        var iw = uploaded.naturalWidth || 300, ih = uploaded.naturalHeight || 150, sc = Math.min(1, 1600 / Math.max(iw, ih));
        c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(iw * sc)); c.height = Math.max(1, Math.round(ih * sc));
        var gi = c.getContext('2d');
        gi.drawImage(uploaded, 0, 0, c.width, c.height);
        if ($('sKnockout').checked) {
          // Paper white becomes transparent, with a soft edge so ink keeps smooth outlines.
          var data = gi.getImageData(0, 0, c.width, c.height), px = data.data;
          for (var i = 0; i < px.length; i += 4) {
            var l = (px[i] + px[i + 1] + px[i + 2]) / 3;
            if (l >= 235) px[i + 3] = 0;
            else if (l > 190) px[i + 3] = Math.round(px[i + 3] * (235 - l) / 45);
          }
          gi.putImageData(data, 0, 0);
          c = cropCanvas(c, 4) || c;
        }
      }
      png = c ? await canvasPng(c) : null;
    } catch (e) {
      // e.g. an SVG that embeds other content: browsers won't let the page read its pixels.
      if (mine === sigSeq && stab === 'image') { uploaded = null; toast('That image can’t be used as a signature here. Try a PNG or JPEG.'); }
      c = null; png = null;
    }
    if (mine !== sigSeq) return;
    if (sig.url) URL.revokeObjectURL(sig.url);
    sig.png = png; sig.url = png ? URL.createObjectURL(new Blob([png], { type: 'image/png' })) : null;
    sig.w = c ? c.width / K : 0; sig.h = c ? c.height / K : 0;
    if (stab === 'image' && c) { sig.w = c.width; sig.h = c.height; }
    var prev = $('sPreview');
    prev.textContent = '';
    prev.classList.toggle('empty-prev', !png);
    if (png) { var im = new Image(); im.src = sig.url; im.alt = ''; prev.appendChild(im); }
    else prev.textContent = stab === 'draw' ? 'Draw above' : stab === 'type' ? 'Type your name above' : 'Choose an image above';
    // Stays usable while a signature is being built: placing waits for it (sigReady).
    $('sPlace').disabled = !doc;
  }

  // ---------- placing signatures and text ----------

  function clampToPage(p) {
    var pg = doc.pages[p.page];
    if (p.w > pg.vm.width) { var k = pg.vm.width / p.w; p.w *= k; p.h *= k; if (p.kind === 'text') p.size *= k; }
    if (p.h > pg.vm.height) { var k2 = pg.vm.height / p.h; p.w *= k2; p.h *= k2; if (p.kind === 'text') p.size *= k2; }
    p.x = Math.max(0, Math.min(pg.vm.width - p.w, p.x));
    p.y = Math.max(0, Math.min(pg.vm.height - p.h, p.y));
  }

  function needSignature() {
    toast('Make your signature in the Signature panel first.');
    $('fSignPanel').scrollIntoView({ block: 'center' });
    $(stab === 'draw' ? 'sTabDraw' : stab === 'type' ? 'sTabType' : 'sTabImage').focus({ preventScroll: true });
  }
  async function newSignaturePlacement(pageIndex, cx, cy, fit) {
    await sigReady();
    if (!sig.png || !doc) { needSignature(); return null; }
    var pg = doc.pages[pageIndex], aspect = sig.w / sig.h;
    var w = Math.min(180, pg.vm.width * 0.4), h = w / aspect;
    if (fit) { w = Math.min(fit.w, fit.h * aspect); h = w / aspect; }
    var png = sig.png;
    var p = { id: nextId++, page: pageIndex, kind: 'image', png: png, url: URL.createObjectURL(new Blob([png], { type: 'image/png' })), w: w, h: h, x: cx - w / 2, y: cy - h / 2 };
    return addPlacement(p);
  }
  function signInto(pageIndex, r) { return newSignaturePlacement(pageIndex, r.x + r.w / 2, r.y + r.h / 2, { w: r.w, h: r.h }); }
  function placeSignature() {
    if (!doc) return;
    var pi = targetPage(), pg = doc.pages[pi];
    return newSignaturePlacement(pi, pg.vm.width / 2, pg.vm.height * 0.75);
  }
  $('sPlace').onclick = placeSignature;
  $('fAddSig').onclick = placeSignature;

  var measureCtx = document.createElement('canvas').getContext('2d');
  function textFont(p, px) { return px + 'px ' + (C.isWinAnsi(p.text) ? 'Helvetica, Arial, sans-serif' : 'sans-serif'); }
  function measureText(p) { measureCtx.font = textFont(p, 100); return measureCtx.measureText(p.text).width / 100 * p.size; }

  // Text in other scripts can't use the PDF's standard fonts, so it's saved as a picture.
  async function textPng(p) {
    var K = 4, c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(p.w * K)); c.height = Math.max(1, Math.ceil(p.h * K));
    var g = c.getContext('2d');
    g.font = textFont(p, p.size * K); g.fillStyle = p.color; g.textBaseline = 'alphabetic';
    g.fillText(p.text, 0, p.size * C.TEXT_BASELINE * K);
    return canvasPng(c);
  }

  $('tToday').onclick = function () { $('tText').value = new Date().toLocaleDateString(); $('tText').focus(); };
  function placeText() {
    if (!doc) return;
    var text = C.normalizeText($('tText').value, false).trim();
    if (!text) { toast('Type the text to place in the Text panel first.'); $('tText').scrollIntoView({ block: 'center' }); $('tText').focus({ preventScroll: true }); return; }
    var size = Math.max(4, Math.min(72, parseFloat($('tSize').value) || 11));
    var pi = targetPage(), pg = doc.pages[pi];
    var p = { id: nextId++, page: pi, kind: 'text', text: text, size: size, color: $('tColor').value };
    p.w = measureText(p); p.h = size * C.TEXT_HEIGHT;
    p.x = pg.vm.width / 2 - p.w / 2; p.y = pg.vm.height * 0.85 - p.h / 2;
    addPlacement(p);
  }
  $('tPlace').onclick = placeText;
  $('fAddText').onclick = placeText;

  function addPlacement(p) {
    clampToPage(p);
    // Don't stack a new item exactly on another one: step it down and to the right.
    for (var tries = 0; tries < 20 && placements.some(function (q) { return q.page === p.page && Math.abs(q.x - p.x) < 4 && Math.abs(q.y - p.y) < 4; }); tries++) {
      p.x += 14; p.y += 14;
      clampToPage(p);
    }
    placements.push(p);
    drawPlacement(p);
    checkSmall(p);
    select(p.id);
    p.el.focus({ preventScroll: true });
    p.el.scrollIntoView({ block: 'nearest' });
    return p;
  }
  function removePlacement(p) {
    var i = placements.indexOf(p), hadFocus = p.el && p.el.contains(document.activeElement);
    placements = placements.filter(function (q) { return q !== p; });
    if (p.el) p.el.remove();
    if (p.url) URL.revokeObjectURL(p.url);
    if (selectedId === p.id) selectedId = null;
    toast(p.kind === 'text' ? 'Text removed' : 'Signature removed');
    if (hadFocus) {
      // Focus the next item (or the one before); with none left, the button that adds another.
      var next = placements[Math.min(i, placements.length - 1)];
      if (next) { next.el.focus({ preventScroll: true }); select(next.id); }
      else (p.kind === 'text' ? $('fAddText') : $('fAddSig')).focus({ preventScroll: true });
    }
  }
  function select(id) {
    selectedId = id;
    placements.forEach(function (p) { if (p.el) p.el.classList.toggle('sel', p.id === id); });
  }
  function labelFor(p) {
    return (p.kind === 'text' ? 'Text “' + p.text + '”' : 'Signature') + ' on page ' + (p.page + 1) +
      '. Arrow keys move it, plus and minus resize it, Page Up and Page Down move it to another page, Delete removes it.';
  }
  function checkSmall(p) {
    if (p.kind !== 'text') return;
    if (p.size < SMALL_TEXT && !p.warnedSmall) { p.warnedSmall = true; toast('This text is now ' + round1(p.size) + ' pt, which may be too small to read.'); }
    else if (p.size >= SMALL_TEXT) p.warnedSmall = false;
  }

  function drawPlacement(p) {
    var pg = doc.pages[p.page], s = pg.scale;
    if (!p.el) {
      var el = document.createElement('div');
      el.className = 'place';
      el.tabIndex = 0;
      el.setAttribute('role', 'img');
      el.dataset.id = p.id;
      var body;
      if (p.kind === 'image') { body = new Image(); body.src = p.url; body.alt = ''; body.draggable = false; }
      else body = document.createElement('canvas');
      el.appendChild(body);
      ['nw', 'ne', 'sw', 'se'].forEach(function (k) { var h = document.createElement('div'); h.className = 'hdl ' + k; h.dataset.corner = k; el.appendChild(h); });
      var del = document.createElement('button');
      del.type = 'button'; del.className = 'del'; del.textContent = '×'; del.tabIndex = -1;
      del.setAttribute('aria-label', 'Remove');
      del.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      del.addEventListener('click', function (e) { e.stopPropagation(); p.el.focus({ preventScroll: true }); removePlacement(p); });
      el.appendChild(del);
      el.addEventListener('pointerdown', function (e) { startPointer(e, p); });
      el.addEventListener('keydown', function (e) { placementKey(e, p); });
      el.addEventListener('focus', function () { select(p.id); });
      p.el = el;
    }
    if (p.el.parentNode !== pg.layer) {
      var had = p.el.contains(document.activeElement);
      pg.layer.appendChild(p.el);
      if (had) p.el.focus({ preventScroll: true });
    }
    p.el.style.left = (p.x * s) + 'px'; p.el.style.top = (p.y * s) + 'px';
    p.el.style.width = (p.w * s) + 'px'; p.el.style.height = (p.h * s) + 'px';
    p.el.setAttribute('aria-label', labelFor(p));
    if (p.kind === 'text') {
      var k = dpr(), c = p.el.querySelector('canvas'), cw = Math.max(1, Math.round(p.w * s * k)), ch = Math.max(1, Math.round(p.h * s * k));
      if (c.width !== cw || c.height !== ch || c.dataset.key !== p.text + p.size + p.color) {
        c.width = cw; c.height = ch; c.dataset.key = p.text + p.size + p.color;
        var g = c.getContext('2d');
        g.font = textFont(p, p.size * s * k); g.fillStyle = p.color; g.textBaseline = 'alphabetic';
        g.fillText(p.text, 0, p.size * C.TEXT_BASELINE * s * k);
      }
    }
  }

  // Move or resize with a pointer (mouse, pen or touch). Resizing keeps the proportions.
  function startPointer(e, p) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    p.el.focus({ preventScroll: true });
    select(p.id);
    var pg = doc.pages[p.page], s = pg.scale, corner = e.target.dataset && e.target.dataset.corner;
    var sx = e.clientX, sy = e.clientY, start = { x: p.x, y: p.y, w: p.w, h: p.h, size: p.size };
    var scroll0 = window.scrollY, last = null, timer = null;
    p.el.setPointerCapture(e.pointerId);
    // Near the bar or the bottom of the window the page scrolls, and the item comes along.
    function edgeScroll() {
      if (!last) return;
      var top = barBottom() + 24, bottom = window.innerHeight - 24, v = 0;
      if (last.clientY < top) v = -Math.min(18, (top - last.clientY) / 2 + 4);
      else if (last.clientY > bottom) v = Math.min(18, (last.clientY - bottom) / 2 + 4);
      if (!v) { timer = null; return; }
      window.scrollBy(0, v);
      move(last);
      timer = requestAnimationFrame(edgeScroll);
    }
    function move(ev) {
      last = { clientX: ev.clientX, clientY: ev.clientY };
      if (!timer && ev.type) timer = requestAnimationFrame(edgeScroll);
      var dx = (ev.clientX - sx) / s, dy = (ev.clientY - sy + window.scrollY - scroll0) / s;
      if (!corner) {
        p.x = Math.max(0, Math.min(pg.vm.width - p.w, start.x + dx));
        p.y = Math.max(0, Math.min(pg.vm.height - p.h, start.y + dy));
      } else {
        var aspect = start.w / start.h;
        var ax = corner.indexOf('w') !== -1 ? start.x + start.w : start.x;   // the fixed (opposite) corner
        var ay = corner.indexOf('n') !== -1 ? start.y + start.h : start.y;
        var px = (corner.indexOf('w') !== -1 ? start.x : start.x + start.w) + dx;
        var py = (corner.indexOf('n') !== -1 ? start.y : start.y + start.h) + dy;
        var w = Math.max(Math.abs(px - ax), Math.abs(py - ay) * aspect, 8);
        var maxW = Math.min(corner.indexOf('w') !== -1 ? ax : pg.vm.width - ax, (corner.indexOf('n') !== -1 ? ay : pg.vm.height - ay) * aspect);
        w = Math.min(w, maxW);
        var h = w / aspect;
        p.w = w; p.h = h;
        p.x = corner.indexOf('w') !== -1 ? ax - w : ax;
        p.y = corner.indexOf('n') !== -1 ? ay - h : ay;
        if (p.kind === 'text') p.size = start.size * w / start.w;
      }
      drawPlacement(p);
    }
    function up() {
      p.el.removeEventListener('pointermove', move);
      p.el.removeEventListener('pointerup', up);
      p.el.removeEventListener('pointercancel', up);
      if (timer) cancelAnimationFrame(timer);
      last = timer = null;
      if (corner) checkSmall(p);
      p.el.scrollIntoView({ block: 'nearest' });   // out from under the bar
    }
    p.el.addEventListener('pointermove', move);
    p.el.addEventListener('pointerup', up);
    p.el.addEventListener('pointercancel', up);
  }

  function describePos(p) {
    var pg = doc.pages[p.page];
    return Math.round(p.x / pg.vm.width * 100) + '% from the left, ' + Math.round(p.y / pg.vm.height * 100) + '% from the top';
  }
  function placementKey(e, p) {
    var step = e.shiftKey ? 10 : 1, k = e.key, what = null;
    if (k === 'ArrowLeft') p.x -= step; else if (k === 'ArrowRight') p.x += step;
    else if (k === 'ArrowUp') p.y -= step; else if (k === 'ArrowDown') p.y += step;
    else if (k === '+' || k === '=' || k === '-' || k === '_') {
      var f = (k === '-' || k === '_') ? 1 / 1.1 : 1.1, cx = p.x + p.w / 2, cy = p.y + p.h / 2, aspect = p.w / p.h;
      var nw = Math.max(8, p.w * f), k2 = nw / p.w;
      p.w = nw; p.h = nw / aspect;
      if (p.kind === 'text') p.size *= k2;
      p.x = cx - p.w / 2; p.y = cy - p.h / 2;
      what = 'size';
    } else if (k === 'PageUp' || k === 'PageDown') {
      var to = p.page + (k === 'PageDown' ? 1 : -1);
      e.preventDefault();
      if (!doc.pages[to]) { announce(to < 0 ? 'Already on the first page' : 'Already on the last page'); return; }
      var a = doc.pages[p.page].vm, b = doc.pages[to].vm;
      p.x = p.x / a.width * b.width; p.y = p.y / a.height * b.height;
      p.page = to;
      clampToPage(p);
      drawPlacement(p);
      p.el.scrollIntoView({ block: 'center' });
      announce('Moved to page ' + (to + 1));
      return;
    } else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); removePlacement(p); return; }
    else if (k === 'Escape') { select(null); p.el.blur(); return; }
    else return;
    e.preventDefault();
    clampToPage(p);
    drawPlacement(p);
    if (what === 'size') {
      checkSmall(p);
      announce(p.kind === 'text' ? 'Text size ' + round1(p.size) + ' points' : 'Width ' + Math.round(p.w) + ' points');
    } else announce(describePos(p));
  }

  // Drag the signature preview onto a page (pointer events, so touch works too); a tap places it
  // on the chosen page.
  $('sPreview').addEventListener('pointerdown', function (e) {
    if (!sig.png || !doc) return;
    e.preventDefault();
    var prev = $('sPreview'), sx = e.clientX, sy = e.clientY, moved = false, ghost = null, target = null;
    prev.setPointerCapture(e.pointerId);
    var pg0 = doc.pages[currentPage()], gw = Math.min(180, pg0.vm.width * 0.4) * pg0.scale, gh = gw * sig.h / sig.w;
    function pageAt(x, y) {
      for (var i = 0; i < doc.pages.length; i++) {
        var r = doc.pages[i].el.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return doc.pages[i];
      }
      return null;
    }
    function move(ev) {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      moved = true;
      if (!ghost) {
        ghost = document.createElement('div'); ghost.className = 'ghost';
        var im = new Image(); im.src = sig.url; ghost.appendChild(im);
        ghost.style.width = gw + 'px'; ghost.style.height = gh + 'px';
        document.body.appendChild(ghost);
      }
      ghost.style.left = (ev.clientX - gw / 2) + 'px'; ghost.style.top = (ev.clientY - gh / 2) + 'px';
      var t = pageAt(ev.clientX, ev.clientY);
      if (t !== target) { if (target) target.el.classList.remove('droptarget'); target = t; if (t) t.el.classList.add('droptarget'); }
    }
    function up(ev) {
      prev.removeEventListener('pointermove', move); prev.removeEventListener('pointerup', up); prev.removeEventListener('pointercancel', up);
      if (ghost) ghost.remove();
      if (target) target.el.classList.remove('droptarget');
      if (!moved) { placeSignature(); return; }
      if (!target || ev.type === 'pointercancel') return;
      var r = target.el.getBoundingClientRect();
      newSignaturePlacement(target.index, (ev.clientX - r.left) / target.scale, (ev.clientY - r.top) / target.scale);
    }
    prev.addEventListener('pointermove', move); prev.addEventListener('pointerup', up); prev.addEventListener('pointercancel', up);
  });

  // ---------- saving ----------

  // A field's text drawn as a picture, for characters the standard fonts can't encode. Sizes match
  // the ones used on screen and for the text appearances.
  async function fieldTextImage(text, w, h, multiline) {
    var K = 4, c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * K)); c.height = Math.max(1, Math.ceil(h * K));
    var g = c.getContext('2d'), pad = 2;
    g.fillStyle = '#000'; g.textBaseline = 'alphabetic';
    if (!multiline) {
      var size = C.autoFontSize(h, false);
      g.font = (size * K) + 'px sans-serif';
      while (size > 4 && g.measureText(text).width > (w - 2 * pad) * K) { size -= 0.5; g.font = (size * K) + 'px sans-serif'; }
      g.fillText(text, pad * K, (h / 2 + size * 0.35) * K);
    } else {
      var fs = C.autoFontSize(h, true), lh = fs * 1.2, y = pad + fs;
      g.font = (fs * K) + 'px sans-serif';
      text.split('\n').forEach(function (para) {
        var line = '';
        para.split(/(\s+)/).forEach(function (word) {
          var t = line + word;
          if (line && g.measureText(t).width > (w - 2 * pad) * K) { g.fillText(line.trim(), pad * K, y * K); y += lh; line = word.trim(); }
          else line = t;
        });
        g.fillText(line.trim(), pad * K, y * K); y += lh;
      });
    }
    return canvasPng(c);
  }

  async function save() {
    if (!doc || busy) return;
    busy = true;
    $('fSave').disabled = true;
    setStatus('Building the PDF…');
    try {
      // Everything is read now: edits made while the file is being built count as unsaved.
      var d = doc, vals = new Map(), pkey = placementsKey();
      d.values.forEach(function (v, k) { vals.set(k, copy(v)); });
      var items = placements.map(function (p) { return { page: p.page, x: p.x, y: p.y, w: p.w, h: p.h, kind: p.kind, png: p.png, text: p.text, size: p.size, color: p.color }; });
      var lib = await PDFLib.PDFDocument.load(d.bytes, { updateMetadata: false });
      var warnings = C.prepareSave(PDFLib, lib, d.bytes);
      var changed = new Map();
      d.fields.forEach(function (f) { if (!f.readOnly && !same(vals.get(f.name), f.value)) changed.set(f.name, vals.get(f.name)); });
      var flatten = $('fFlatten').checked && !$('fFlattenRow').hidden;
      if (d.fields.length && (changed.size || flatten || d.xfa === 'hybrid')) {
        warnings = warnings.concat((await C.fillForm(PDFLib, lib, changed, { flatten: flatten, xfa: d.xfa, textImage: fieldTextImage })).warnings);
      }
      var list = [];
      for (var i = 0; i < items.length; i++) {
        var p = items[i], item = { page: p.page, x: p.x, y: p.y, w: p.w, h: p.h };
        if (p.kind === 'image') item.png = p.png;
        else if (C.isWinAnsi(p.text)) { item.text = p.text; item.size = p.size; item.color = hexRgb(p.color); }
        else item.png = await textPng(p);
        list.push(item);
      }
      warnings = warnings.concat((await C.drawPlacements(PDFLib, lib, list, { textImage: fieldTextImage })).warnings);
      // Nothing is skipped by the clean-up; should it fail, say that old data may remain.
      try { C.dropUnreachable(PDFLib, lib); }
      catch (e) { warnings.push('Leftover data from the original file couldn’t be cleaned out (' + (e && e.message || e) + '), so old field values or removed parts may still be inside the saved PDF.'); }
      var out = await lib.save({ updateFieldAppearances: false });
      var name = ($('fOutName').value.trim() || $('fOutName').placeholder || 'document').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '-') + '.pdf';
      download(out, name);
      if (d === doc) {
        snapshot(vals, pkey);
        warnings.forEach(function (w) { if (!d.shown.has(w)) { d.shown.add(w); notice(w); } });
      }
      toast('Saved ' + name);
    } catch (e) {
      notice('Couldn’t build the PDF: ' + (e && e.message || e));
    } finally {
      busy = false;
      $('fSave').disabled = false;
      setStatus('');
    }
  }
  $('fSave').onclick = save;

  // Skip link: past every field on every page, straight to the tools.
  $('fSkip').addEventListener('click', function (e) {
    e.preventDefault();
    var target = !$('fSignPanel').hidden ? $('fSignPanel') : $('fFormPanel');
    var head = target.querySelector('h2');
    head.tabIndex = -1;
    head.focus();
  });

  // ---------- wiring ----------

  $('fOpen').onclick = $('fOpen2').onclick = function () { $('fFile').click(); };
  $('fFile').addEventListener('change', function (e) { var f = e.target.files[0]; e.target.value = ''; openFile(f); });
  ['fFormPanel', 'fSignPanel', 'fTextPanel', 'fSavePanel'].forEach(function (id) { $(id).hidden = true; });
  setSigTab('draw');
  updateScrollPadding();   // quick-tools note: was setMode(true) for pdf/#sign
  // Tests and the console can check rendering progress.
  window.__fillState = function () {
    return { open: !!doc, placements: placements.length, rendered: renderSeq, dirty: dirty(),
             live: doc ? doc.pages.filter(function (pg) { return pg.live; }).length : 0,
             scale: doc ? doc.pages[0].scale : 0 };
  };
})();
