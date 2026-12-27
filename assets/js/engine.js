/* ============================================================
   Hawwel (حوّل) — conversion engine
   Everything runs in the visitor's browser. Nothing is uploaded.
   ============================================================ */
(function (global) {
  'use strict';

  /* ---------------- vendor loading (same origin, no CDN) ---------------- */
  var VENDOR = {
    pdflib: 'vendor/pdf-lib.min.js',
    pdfjs: 'vendor/pdf.min.js',
    jszip: 'vendor/jszip.min.js',
    pptxgen: 'vendor/pptxgen.bundle.js',
    mammoth: 'vendor/mammoth.browser.min.js',
    html2canvas: 'vendor/html2canvas.min.js',
    marked: 'vendor/marked.min.js',
    xlsx: 'vendor/xlsx.full.min.js',
    tesseract: 'vendor/tesseract.min.js'
  };
  var loading = {};

  function loadOne(key) {
    if (loading[key]) return loading[key];
    loading[key] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = new URL(VENDOR[key], document.baseURI).href;
      s.async = true;
      s.onload = function () {
        if (key === 'pdfjs' && global.pdfjsLib) {
          global.pdfjsLib.GlobalWorkerOptions.workerSrc =
            new URL('vendor/pdf.worker.min.js', document.baseURI).href;
        }
        resolve();
      };
      s.onerror = function () { reject(new Error('lib:' + key)); };
      document.head.appendChild(s);
    });
    return loading[key];
  }

  function need() {
    var keys = Array.prototype.slice.call(arguments);
    return keys.reduce(function (p, k) {
      return p.then(function () { return loadOne(k); });
    }, Promise.resolve());
  }

  /* ---------------- file types ---------------- */
  var EXT_KIND = {
    pdf: 'pdf', docx: 'docx', pptx: 'pptx', xlsx: 'xlsx', xls: 'xlsx', csv: 'csv',
    txt: 'txt', md: 'md', markdown: 'md', html: 'html', htm: 'html',
    jpg: 'image', jpeg: 'image', png: 'image', webp: 'image'
  };
  var EXT_CANON = { jpeg: 'jpg', markdown: 'md', htm: 'html', xls: 'xls' };

  var KIND_LABEL = {
    pdf: 'PDF', docx: 'Word (docx)', pptx: 'PowerPoint (pptx)', xlsx: 'Excel',
    csv: 'CSV', txt: 'نص عادي (txt)', md: 'Markdown (md)', html: 'صفحة HTML', image: 'صورة'
  };

  function extOf(name) {
    var n = String(name || '').toLowerCase();
    var i = n.lastIndexOf('.');
    return i > -1 ? n.slice(i + 1) : '';
  }

  function baseName(name) {
    var n = String(name || 'file');
    var i = n.lastIndexOf('.');
    return i > 0 ? n.slice(0, i) : n;
  }

  function detect(file) {
    var ext = extOf(file && file.name);
    var kind = EXT_KIND[ext];
    if (!kind) {
      var t = (file && file.type) || '';
      if (t === 'application/pdf') { kind = 'pdf'; ext = 'pdf'; }
      else if (t.indexOf('wordprocessingml') > -1) { kind = 'docx'; ext = 'docx'; }
      else if (t.indexOf('presentationml') > -1) { kind = 'pptx'; ext = 'pptx'; }
      else if (t.indexOf('spreadsheetml') > -1) { kind = 'xlsx'; ext = 'xlsx'; }
      else if (t === 'text/csv') { kind = 'csv'; ext = 'csv'; }
      else if (t === 'text/plain') { kind = 'txt'; ext = 'txt'; }
      else if (t === 'text/markdown') { kind = 'md'; ext = 'md'; }
      else if (t === 'text/html') { kind = 'html'; ext = 'html'; }
      else if (/^image\/(jpeg|png|webp)/.test(t)) { kind = 'image'; ext = t.split('/')[1]; }
    }
    if (!kind) return { kind: 'unknown', ext: ext, label: 'نوع مش مدعوم' };
    var canon = EXT_CANON[ext] || ext;
    var label = KIND_LABEL[kind] || kind;
    if (kind === 'image') label = 'صورة ' + canon.toUpperCase();
    if (kind === 'xlsx') label = (canon === 'xls' ? 'Excel 97-2003 (xls)' : 'Excel (xlsx)');
    return { kind: kind, ext: canon, label: label };
  }

  /* ---------------- conversion matrix ---------------- */
  var TARGETS = {
    pdf: [
      { id: 'pptx', label: 'PowerPoint', ext: 'pptx', note: 'سلايد لكل صفحة والصفحة بتتحط زي ما هي. النص جوه السلايد بيبقى صورة، مش قابل للتعديل.' },
      { id: 'docx', label: 'Word', ext: 'docx', warn: true, note: 'بيستخرج النص وعلامات الصفحات بس — الصور والتنسيق مش بيتنقلوا.' },
      { id: 'jpg', label: 'صور JPG', ext: 'jpg', note: 'صورة لكل صفحة، وتنزّلهم كلهم في ملف ZIP.' },
      { id: 'png', label: 'صور PNG', ext: 'png', note: 'صورة لكل صفحة بجودة أعلى وحجم أكبر.' },
      { id: 'txt', label: 'نص عادي', ext: 'txt', note: 'النص اللي في الملف من غير أي تنسيق.' }
    ],
    docx: [
      { id: 'pdf', label: 'PDF', ext: 'pdf', warn: true, note: 'تقريبي: العناوين والقوايم والصور بتتحول، بس التنسيق الدقيق ممكن يختلف، والـ PDF بيطلع صور صفحات مش نص قابل للبحث.' },
      { id: 'txt', label: 'نص عادي', ext: 'txt', note: 'النص بس، من غير أي تنسيق.' }
    ],
    pptx: [
      { id: 'pdf', label: 'PDF', ext: 'pdf', warn: true, note: 'تقريبي: النصوص والصور بتتحط في مكانها، بس التأثيرات والخطوط الخاصة مش مضمونة، والـ PDF بيطلع صور صفحات.' },
      { id: 'txt', label: 'نص عادي', ext: 'txt', note: 'نص كل سلايد في ملف واحد.' }
    ],
    xlsx: [
      { id: 'pdf', label: 'PDF', ext: 'pdf', note: 'كل شيت بيبدأ في صفحة، والجداول بتتحول زي ما هي. الـ PDF بيطلع صور صفحات.' },
      { id: 'csv', label: 'CSV', ext: 'csv', note: 'الشيت النشط بس، بصيغة CSV.' }
    ],
    csv: [
      { id: 'pdf', label: 'PDF', ext: 'pdf', note: 'الجدول زي ما هو في صفحة A4. الـ PDF بيطلع صور صفحات.' },
      { id: 'xlsx', label: 'Excel', ext: 'xlsx', note: 'بيتحول لملف إكسل بجدول منسق.' }
    ],
    txt: [{ id: 'pdf', label: 'PDF', ext: 'pdf', note: 'النص في صفحات A4 بخط واضح. الـ PDF بيطلع صور صفحات.' }],
    md: [{ id: 'pdf', label: 'PDF', ext: 'pdf', note: 'العناوين والقوايم والكود بيتنسقوا قبل التحويل. الـ PDF بيطلع صور صفحات.' }],
    html: [{ id: 'pdf', label: 'PDF', ext: 'pdf', warn: true, note: 'المحتوى والنصوص والصور والجداول بتتحول. بعض التنسيقات الخارجية ممكن تختلف، والـ PDF بيطلع صور صفحات.' }],
    image: [
      { id: 'pdf', label: 'PDF', ext: 'pdf', note: 'صورة لكل صفحة بنفس مقاس الصورة.' },
      { id: 'jpg', label: 'JPG', ext: 'jpg', note: 'مناسب للصور والفوتو.' },
      { id: 'png', label: 'PNG', ext: 'png', note: 'بيدعم الشفافية.' },
      { id: 'webp', label: 'WebP', ext: 'webp', note: 'أصغر حجم، مناسب للموقع.' }
    ]
  };

  function targetsFor(kind) { return (TARGETS[kind] || []).slice(); }

  /* ---------------- small helpers ---------------- */
  var A4W = 595.28, A4H = 841.89;      /* points */
  var A4W_PX = 794, A4H_PX = 1123;     /* css px at 96dpi */

  function dataUrlToBytes(url) {
    var b64 = url.slice(url.indexOf(',') + 1);
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('canvas-empty')); }, mime, quality);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function hasArabic(s) { return /[\u0600-\u06FF]/.test(String(s || '')); }

  function decodeImage(file) {
    if (global.createImageBitmap) {
      return global.createImageBitmap(file, { imageOrientation: 'from-image' })
        .catch(function () { return global.createImageBitmap(file); })
        .catch(function () { return decodeViaImg(file); });
    }
    return decodeViaImg(file);
  }

  function decodeViaImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('image-decode')); };
      img.src = url;
    });
  }

  /* ---------------- pdf.js ---------------- */
  async function openPdf(file) {
    await need('pdfjs');
    var data = new Uint8Array(await file.arrayBuffer());
    var task = global.pdfjsLib.getDocument({ data: data, isEvalSupported: false });
    return await task.promise;
  }

  async function renderPdfPage(pdf, num, scale) {
    var page = await pdf.getPage(num);
    var vp = page.getViewport({ scale: scale });
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(vp.width));
    canvas.height = Math.max(1, Math.ceil(vp.height));
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, background: '#ffffff' }).promise;
    var size = page.getViewport({ scale: 1 });
    page.cleanup();
    return { canvas: canvas, w: size.width, h: size.height };
  }

  /* ---------------- PDF → images ---------------- */
  async function pdfToImages(file, target, opts, report) {
    report = report || function () {};
    var pdf = await openPdf(file);
    var isPng = target === 'png';
    var scale = (opts && opts.scale) || 2;
    var base = baseName(file.name);
    var out = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      report(i - 1, pdf.numPages, 'صفحة ' + i + ' من ' + pdf.numPages);
      var r = await renderPdfPage(pdf, i, scale);
      var blob = await canvasToBlob(r.canvas, isPng ? 'image/png' : 'image/jpeg', isPng ? undefined : 0.92);
      out.push({
        name: base + '-page-' + (i < 10 ? '0' + i : i) + '.' + (isPng ? 'png' : 'jpg'),
        blob: blob
      });
      r.canvas.width = r.canvas.height = 0;
    }
    return out;
  }

  /* ---------------- PDF → PowerPoint ---------------- */
  async function pdfToPptx(file, opts, report) {
    report = report || function () {};
    await need('pdfjs', 'pptxgen');
    var pdf = await openPdf(file);
    var first = await pdf.getPage(1);
    var v1 = first.getViewport({ scale: 1 });
    first.cleanup();
    var aspect = v1.width / v1.height;

    var deck = new global.PptxGenJS();
    var W = 13.333;
    var H = Math.round((W / aspect) * 1000) / 1000;
    deck.defineLayout({ name: 'HAWWEL', width: W, height: H });
    deck.layout = 'HAWWEL';
    deck.author = 'Hawwel';
    deck.title = baseName(file.name);

    for (var i = 1; i <= pdf.numPages; i++) {
      report(i - 1, pdf.numPages, 'سلايد ' + i + ' من ' + pdf.numPages);
      var r = await renderPdfPage(pdf, i, 2);
      var data = r.canvas.toDataURL('image/jpeg', 0.92);
      var a = r.w / r.h;
      var slide = deck.addSlide();
      if (Math.abs(a - aspect) < 0.01) {
        slide.addImage({ data: data, x: 0, y: 0, w: W, h: H });
      } else {
        var k = Math.min(W / r.w, H / r.h);
        var w = r.w * k, h = r.h * k;
        slide.addImage({ data: data, x: (W - w) / 2, y: (H - h) / 2, w: w, h: h });
      }
      r.canvas.width = r.canvas.height = 0;
    }
    var blob = await deck.write({ outputType: 'blob' });
    return [{ name: baseName(file.name) + '.pptx', blob: blob }];
  }

  /* ---------------- PDF → Word (text, page breaks kept) ---------------- */
  function groupLines(items) {
    var rows = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.str || !it.str.length) continue;
      var x = it.transform[4], y = it.transform[5], h = it.height || 10;
      var row = null;
      for (var j = 0; j < rows.length; j++) {
        if (Math.abs(rows[j].y - y) <= Math.max(2.5, h * 0.4)) { row = rows[j]; break; }
      }
      if (!row) { row = { y: y, h: h, items: [] }; rows.push(row); }
      row.items.push({ x: x, w: it.width || 0, str: it.str });
    }
    rows.sort(function (a, b) { return b.y - a.y; });
    return rows.map(function (r) {
      r.items.sort(function (a, b) { return a.x - b.x; });
      var line = '', prev = null;
      for (var k = 0; k < r.items.length; k++) {
        var cur = r.items[k];
        if (prev) {
          var gap = cur.x - (prev.x + prev.w);
          if (gap > Math.max(1.5, r.h * 0.25) && !/\s$/.test(line) && !/^\s/.test(cur.str)) line += ' ';
        }
        line += cur.str;
        prev = cur;
      }
      return line.replace(/[ \t]+/g, ' ').trim();
    }).filter(function (l) { return l.length > 0; });
  }

  async function pdfTextPages(file, report) {
    var pdf = await openPdf(file);
    var pages = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      if (report) report(i - 1, pdf.numPages, 'صفحة ' + i + ' من ' + pdf.numPages);
      var page = await pdf.getPage(i);
      var tc = await page.getTextContent();
      pages.push(groupLines(tc.items));
      page.cleanup();
    }
    return pages;
  }

  async function pdfToDocx(file, opts, report) {
    await need('pdfjs', 'jszip');
    var pages = await pdfTextPages(file, report);
    var paras = [];
    pages.forEach(function (lines, pi) {
      if (pi > 0) paras.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      lines.forEach(function (line) {
        var rtl = hasArabic(line);
        var pPr = '<w:pPr>' + (rtl ? '<w:bidi/>' : '') +
          '<w:spacing w:after="140" w:line="288" w:lineRule="auto"/></w:pPr>';
        var rPr = '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/>' +
          '<w:sz w:val="22"/>' + (rtl ? '<w:rtl/>' : '') + '</w:rPr>';
        paras.push('<w:p>' + pPr + '<w:r>' + rPr +
          '<w:t xml:space="preserve">' + escapeHtml(line) + '</w:t></w:r></w:p>');
      });
    });
    var docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      paras.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>' +
      '</w:body></w:document>';
    var types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>';
    var zip = new global.JSZip();
    zip.file('[Content_Types].xml', types);
    zip.file('_rels/.rels', rels);
    zip.file('word/document.xml', docXml);
    var blob = await zip.generateAsync({
      type: 'blob', compression: 'DEFLATE',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    return [{ name: baseName(file.name) + '.docx', blob: blob }];
  }

  async function pdfToTxt(file, opts, report) {
    var pages = await pdfTextPages(file, report);
    var text = pages.map(function (lines, i) {
      return lines.join('\n');
    }).join('\n\n');
    return [{
      name: baseName(file.name) + '.txt',
      blob: new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' })
    }];
  }

  /* ============================================================
     HTML rendering pipeline (docx / pptx / xlsx / txt / md / html)
     Build an offscreen A4 column, then rasterise it with
     html2canvas and place the slices into a PDF with pdf-lib.
     ============================================================ */
  function waitForImages(root) {
    var imgs = Array.prototype.slice.call(root.querySelectorAll('img'));
    imgs.forEach(function (img) { img.style.maxWidth = '100%'; img.style.height = 'auto'; });
    return Promise.all(imgs.map(function (img) {
      if (img.complete && img.naturalWidth) return Promise.resolve();
      return new Promise(function (res) {
        img.onload = res;
        img.onerror = res;
        setTimeout(res, 4000);
      });
    }));
  }

  function makeHost(html) {
    var host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-30000px;top:0;width:' + A4W_PX +
      'px;z-index:-1;pointer-events:none;opacity:1;';
    var page = document.createElement('div');
    page.className = 'hw-page';
    page.innerHTML = html;
    var text = page.textContent || '';
    var ar = (text.match(/[\u0600-\u06FF]/g) || []).length;
    var la = (text.match(/[A-Za-z]/g) || []).length;
    var rtlPage = ar > la * 0.5;
    page.style.direction = rtlPage ? 'rtl' : 'ltr';
    page.setAttribute('dir', rtlPage ? 'rtl' : 'ltr');
    Array.prototype.forEach.call(
      page.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,blockquote,figcaption'),
      function (b) {
        if (hasArabic(b.textContent || '')) b.setAttribute('dir', 'auto');
      });
    /* list markers are drawn as text so they land on the right side in RTL */
    Array.prototype.forEach.call(page.querySelectorAll('ul,ol'), function (list) {
      var ordered = list.tagName === 'OL';
      list.style.listStyle = 'none';
      list.style.paddingInlineStart = '0.1em';
      var n = 0;
      Array.prototype.forEach.call(list.children, function (li) {
        if (li.tagName !== 'LI') return;
        n++;
        li.insertBefore(document.createTextNode(ordered ? n + '. ' : '\u2022 '), li.firstChild);
        li.style.paddingInlineStart = '0.15em';
      });
    });
    host.appendChild(page);
    document.body.appendChild(host);
    return { host: host, page: page };
  }

  function paginate(page, pageH) {
    var kids = Array.prototype.slice.call(page.children);
    var slices = [], start = 0;
    function cut(to) {
      if (to - start > 4) { slices.push({ start: start, end: to }); start = to; }
    }
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      var top = el.offsetTop, bottom = top + el.offsetHeight;
      if (el.classList.contains('hw-break')) { cut(top); continue; }
      if (bottom - start > pageH && top - start > 8) cut(top);
      var guard = 0;
      while (bottom - start > pageH && guard++ < 200) cut(start + pageH);
    }
    var total = Math.max(page.scrollHeight, start + 1);
    while (start < total - 4 && slices.length < 400) {
      slices.push({ start: start, end: start + pageH });
      start += pageH;
    }
    if (!slices.length) slices.push({ start: 0, end: pageH });
    return slices;
  }

  async function flowToPdf(page, report, label) {
    await need('html2canvas', 'pdflib');
    await waitForImages(page);
    var height = Math.max(A4H_PX, page.scrollHeight);
    var canvas = await global.html2canvas(page, {
      scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false,
      width: A4W_PX, height: height, windowWidth: 1280, scrollX: 0, scrollY: 0
    });
    var s = canvas.width / A4W_PX;
    var bounds = paginate(page, A4H_PX);
    var doc = await global.PDFLib.PDFDocument.create();
    doc.setProducer('Hawwel');
    doc.setCreator('Hawwel');
    for (var i = 0; i < bounds.length; i++) {
      if (report) report(i, bounds.length, (label || 'صفحة') + ' ' + (i + 1) + ' من ' + bounds.length);
      var hCss = Math.min(A4H_PX, bounds[i].end - bounds[i].start);
      var c = document.createElement('canvas');
      c.width = canvas.width;
      c.height = Math.max(1, Math.round(hCss * s));
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(canvas, 0, Math.round(bounds[i].start * s), canvas.width,
        Math.round(hCss * s), 0, 0, canvas.width, Math.round(hCss * s));
      var img = await doc.embedJpg(dataUrlToBytes(c.toDataURL('image/jpeg', 0.92)));
      var imgH = hCss * 0.75;
      var pg = doc.addPage([A4W, A4H]);
      pg.drawImage(img, { x: 0, y: A4H - imgH, width: A4W, height: imgH });
      c.width = c.height = 0;
    }
    canvas.width = canvas.height = 0;
    return await doc.save();
  }

  /* ---------------- Word → PDF ---------------- */
  var PB_MARK = '@@HAWWELL_PAGE_BREAK@@';

  function hasPageBreak(node) {
    if (!node || !node.children) return false;
    for (var i = 0; i < node.children.length; i++) {
      var c = node.children[i];
      if (c && c.type === 'break' && c.breakType === 'page') return true;
      if (hasPageBreak(c)) return true;
    }
    return false;
  }

  function stripBreaks(node) {
    if (!node || !node.children) return node;
    node.children = node.children.filter(function (c) { return !(c && c.type === 'break'); });
    node.children.forEach(stripBreaks);
    return node;
  }

  function hasContent(node) {
    var text = '';
    (function walk(n) {
      if (!n) return;
      if (n.type === 'text') text += n.value || '';
      if (n.type === 'drawing' || n.type === 'image') text += 'img';
      (n.children || []).forEach(walk);
    })(node);
    return text.trim().length > 0;
  }

  function mammothPageBreaks(doc) {
    if (!doc || !doc.children) return doc;
    var out = [];
    doc.children.forEach(function (block) {
      if (block && block.type === 'paragraph' && hasPageBreak(block)) {
        var rest = stripBreaks(block);
        if (hasContent(rest)) out.push(rest);
        out.push({
          type: 'paragraph',
          children: [{ type: 'run', children: [{ type: 'text', value: PB_MARK }] }]
        });
      } else {
        out.push(mammothPageBreaks(block));
      }
    });
    doc.children = out;
    return doc;
  }

  async function docxToPdf(file, opts, report) {
    await need('mammoth', 'html2canvas', 'pdflib');
    report = report || function () {};
    report(0, 1, 'بنقرا ملف الوورد');
    var res = await global.mammoth.convertToHtml(
      { arrayBuffer: await file.arrayBuffer() },
      { transformDocument: mammothPageBreaks }
    );
    var html = (res.value || '').replace(
      new RegExp('<p>[^<]*' + PB_MARK + '[^<]*</p>', 'g'), '<div class="hw-break"></div>');
    if (!html.trim()) throw new Error('empty-document');
    var m = makeHost(html);
    try {
      var bytes = await flowToPdf(m.page, report, 'صفحة');
      return [{ name: baseName(file.name) + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
    } finally {
      m.host.remove();
    }
  }

  async function docxToTxt(file) {
    await need('mammoth');
    var res = await global.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    var text = (res.value || '').replace(/\n{3,}/g, '\n\n').trim();
    return [{
      name: baseName(file.name) + '.txt',
      blob: new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' })
    }];
  }

  /* ---------------- text / markdown / html → PDF ---------------- */
  async function textToPdf(file, report) {
    var raw = await file.text();
    var lines = raw.replace(/\r\n?/g, '\n').split('\n');
    var blocks = [], buf = [];
    for (var i = 0; i < lines.length; i++) {
      buf.push(escapeHtml(lines[i]) || '&nbsp;');
      if (buf.length >= 32) { blocks.push(buf.join('\n')); buf = []; }
    }
    if (buf.length) blocks.push(buf.join('\n'));
    var html = blocks.map(function (b) {
      return '<div style="white-space:pre-wrap;margin:0 0 .8em">' + b + '</div>';
    }).join('');
    var m = makeHost(html || '<p>&nbsp;</p>');
    try {
      var bytes = await flowToPdf(m.page, report, 'صفحة');
      return [{ name: baseName(file.name) + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
    } finally { m.host.remove(); }
  }

  async function mdToPdf(file, report) {
    await need('marked', 'html2canvas', 'pdflib');
    var raw = await file.text();
    var html = global.marked.parse(raw, { mangle: false, headerIds: false });
    var m = makeHost(html);
    try {
      var bytes = await flowToPdf(m.page, report, 'صفحة');
      return [{ name: baseName(file.name) + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
    } finally { m.host.remove(); }
  }

  function sanitize(root) {
    ['script', 'iframe', 'object', 'embed', 'noscript', 'link', 'meta', 'base', 'form'].forEach(function (tag) {
      Array.prototype.slice.call(root.querySelectorAll(tag)).forEach(function (n) { n.remove(); });
    });
    Array.prototype.slice.call(root.querySelectorAll('*')).forEach(function (el) {
      Array.prototype.slice.call(el.attributes).forEach(function (a) {
        var n = a.name.toLowerCase(), v = (a.value || '').replace(/\s/g, '').toLowerCase();
        if (n.indexOf('on') === 0) el.removeAttribute(a.name);
        else if ((n === 'href' || n === 'src') && v.indexOf('javascript:') === 0) el.removeAttribute(a.name);
      });
    });
  }

  function scopeCss(css, scope) {
    css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    var out = '', re = /([^{}]+)\{([^{}]*)\}/g, m;
    while ((m = re.exec(css))) {
      var sel = m[1].trim();
      if (!sel || sel.charAt(0) === '@') continue;
      var scoped = sel.split(',').map(function (s) {
        s = s.trim();
        if (!s) return '';
        if (/^html$/i.test(s) || /^body$/i.test(s)) return scope;
        if (/^(html|body)\b/i.test(s)) return scope + s.replace(/^(html|body)/i, '');
        return scope + ' ' + s;
      }).filter(Boolean).join(',');
      if (scoped) out += scoped + '{' + m[2] + '}';
    }
    return out;
  }

  async function htmlToPdf(file, report) {
    await need('html2canvas', 'pdflib');
    var raw = await file.text();
    var parsed = new DOMParser().parseFromString(raw, 'text/html');
    sanitize(parsed);
    var css = Array.prototype.slice.call(parsed.querySelectorAll('style'))
      .map(function (s) { return s.textContent || ''; }).join('\n');
    var body = parsed.body ? parsed.body.innerHTML : '';
    var html = (css ? '<style>' + scopeCss(css, '.hw-page') + '</style>' : '') + body;
    var m = makeHost(html);
    try {
      var bytes = await flowToPdf(m.page, report, 'صفحة');
      return [{ name: baseName(file.name) + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
    } finally { m.host.remove(); }
  }

  /* ---------------- Excel / CSV ---------------- */
  function trimRows(rows) {
    var width = 0;
    rows.forEach(function (r) {
      for (var i = r.length - 1; i >= 0; i--) {
        if (String(r[i] == null ? '' : r[i]).trim() !== '') { width = Math.max(width, i + 1); break; }
      }
    });
    return rows.map(function (r) {
      var out = [];
      for (var i = 0; i < width; i++) out.push(r[i] == null ? '' : String(r[i]));
      return out;
    });
  }

  function sheetToHtml(name, rows) {
    rows = trimRows(rows || []);
    if (!rows.length) return '<h3 class="xls-title">' + escapeHtml(name) + '</h3><p>(شيت فاضي)</p>';
    var cols = rows[0].length;
    var head = rows[0].every(function (c) { return String(c).trim() !== ''; }) && rows.length > 1;
    var fs = cols > 14 ? 9 : cols > 9 ? 10 : 12;
    var html = '<h3 class="xls-title">' + escapeHtml(name) + '</h3>';
    html += '<table class="xls-table" dir="ltr" style="font-size:' + fs + 'px">';
    rows.forEach(function (r, i) {
      var tag = (head && i === 0) ? 'th' : 'td';
      html += '<tr>' + r.map(function (c) {
        return '<' + tag + ' style="text-align:left">' + escapeHtml(c) + '</' + tag + '>';
      }).join('') + '</tr>';
    });
    html += '</table>';
    return html;
  }

  async function xlsxToPdf(file, opts, report) {
    await need('xlsx', 'html2canvas', 'pdflib');
    report = report || function () {};
    report(0, 1, 'بنقرا الشيت');
    var wb = global.XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array', cellDates: true });
    var html = '';
    wb.SheetNames.forEach(function (name, i) {
      if (i > 0) html += '<div class="hw-break"></div>';
      var rows = global.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false });
      html += sheetToHtml(name, rows);
    });
    var m = makeHost(html);
    try {
      var bytes = await flowToPdf(m.page, report, 'صفحة');
      return [{ name: baseName(file.name) + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
    } finally { m.host.remove(); }
  }

  async function xlsxToCsv(file) {
    await need('xlsx');
    var wb = global.XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
    var name = wb.SheetNames[0];
    var csv = global.XLSX.utils.sheet_to_csv(wb.Sheets[name]);
    return [{
      name: baseName(file.name) + '.csv',
      blob: new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
    }];
  }

  async function csvToXlsx(file) {
    await need('xlsx');
    var wb = global.XLSX.read(await file.text(), { type: 'string' });
    var out = global.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return [{
      name: baseName(file.name) + '.xlsx',
      blob: new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    }];
  }

  async function csvToPdf(file, opts, report) {
    await need('xlsx', 'html2canvas', 'pdflib');
    report = report || function () {};
    report(0, 1, 'بنقرا الجدول');
    var wb = global.XLSX.read(await file.text(), { type: 'string' });
    var rows = global.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '', blankrows: false });
    var m = makeHost(sheetToHtml(baseName(file.name), rows));
    try {
      var bytes = await flowToPdf(m.page, report, 'صفحة');
      return [{ name: baseName(file.name) + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
    } finally { m.host.remove(); }
  }

  /* ---------------- images ---------------- */
  async function imagesToPdf(files, opts, report) {
    await need('pdflib');
    report = report || function () {};
    var doc = await global.PDFLib.PDFDocument.create();
    doc.setProducer('Hawwel');
    doc.setCreator('Hawwel');
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      report(i, files.length, 'صورة ' + (i + 1) + ' من ' + files.length);
      var det = detect(f);
      var img;
      if (det.ext === 'jpg') {
        img = await doc.embedJpg(new Uint8Array(await f.arrayBuffer()));
      } else if (det.ext === 'png') {
        img = await doc.embedPng(new Uint8Array(await f.arrayBuffer()));
      } else {
        var src = await decodeImage(f);
        var c = document.createElement('canvas');
        c.width = src.width; c.height = src.height;
        c.getContext('2d').drawImage(src, 0, 0);
        if (src.close) src.close();
        img = await doc.embedPng(dataUrlToBytes(c.toDataURL('image/png')));
        c.width = c.height = 0;
      }
      var w = img.width * 0.75, h = img.height * 0.75;
      var page = doc.addPage([w, h]);
      page.drawImage(img, { x: 0, y: 0, width: w, height: h });
    }
    var out = await doc.save();
    return [{ name: files.length > 1 ? 'hawwel-images.pdf' : baseName(files[0].name) + '.pdf',
      blob: new Blob([out], { type: 'application/pdf' }) }];
  }

  async function imageToImage(file, target, opts) {
    var q = opts && opts.quality != null ? opts.quality : 0.9;
    var mime = target === 'png' ? 'image/png' : target === 'webp' ? 'image/webp' : 'image/jpeg';
    var src = await decodeImage(file);
    var c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    var ctx = c.getContext('2d');
    if (target !== 'png') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(src, 0, 0);
    if (src.close) src.close();
    var blob = await canvasToBlob(c, mime, target === 'png' ? undefined : q);
    c.width = c.height = 0;
    if (blob.type !== mime) throw new Error('encode-' + target);
    return [{ name: baseName(file.name) + '.' + target, blob: blob }];
  }

  async function zipFiles(files, name) {
    await need('jszip');
    var zip = new global.JSZip();
    files.forEach(function (f) { zip.file(f.name, f.blob); });
    return await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  }

  /* ---------------- dispatcher ---------------- */
  async function convert(file, target, opts, report) {
    var kind = detect(file).kind;
    if (kind === 'pdf') {
      if (target === 'pptx') return pdfToPptx(file, opts, report);
      if (target === 'docx') return pdfToDocx(file, opts, report);
      if (target === 'jpg' || target === 'png') return pdfToImages(file, target, opts, report);
      if (target === 'txt') return pdfToTxt(file, opts, report);
    } else if (kind === 'docx') {
      if (target === 'pdf') return docxToPdf(file, opts, report);
      if (target === 'txt') return docxToTxt(file, opts);
    } else if (kind === 'pptx') {
      if (target === 'pdf') return pptxToPdf(file, opts, report);
      if (target === 'txt') return pptxToTxt(file, opts);
    } else if (kind === 'xlsx') {
      if (target === 'pdf') return xlsxToPdf(file, opts, report);
      if (target === 'csv') return xlsxToCsv(file, opts);
    } else if (kind === 'csv') {
      if (target === 'pdf') return csvToPdf(file, opts, report);
      if (target === 'xlsx') return csvToXlsx(file, opts);
    } else if (kind === 'txt') {
      if (target === 'pdf') return textToPdf(file, report);
    } else if (kind === 'md') {
      if (target === 'pdf') return mdToPdf(file, report);
    } else if (kind === 'html') {
      if (target === 'pdf') return htmlToPdf(file, report);
    } else if (kind === 'image') {
      if (target === 'pdf') return imagesToPdf([file], opts, report);
      return imageToImage(file, target, opts);
    }
    throw new Error('unsupported');
  }

  /* ============================================================
     PowerPoint → PDF (approximate renderer)
     Reads the .pptx zip, rebuilds each slide as absolutely
     positioned HTML (the browser shapes Arabic correctly), then
     rasterises each slide into a full-bleed PDF page.
     ============================================================ */
  var EMU_PX = 9525;
  var NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var SCHEME = {
    tx1: '#000000', tx2: '#44546A', bg1: '#FFFFFF', bg2: '#E7E6E6',
    accent1: '#4472C4', accent2: '#ED7D31', accent3: '#A5A5A5', accent4: '#FFC000',
    accent5: '#5B9BD5', accent6: '#70AD47', dk1: '#000000', lt1: '#FFFFFF'
  };

  function emu(v) { return (parseFloat(v) || 0) / EMU_PX; }

  function xmlFromZip(zip, path) {
    var f = zip.file(path);
    if (!f) return Promise.resolve(null);
    return f.async('string').then(function (txt) {
      var doc = new DOMParser().parseFromString(txt, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) return null;
      return doc;
    });
  }

  function parseRels(doc) {
    var map = {};
    if (!doc) return map;
    var rs = doc.getElementsByTagName('Relationship');
    for (var i = 0; i < rs.length; i++) map[rs[i].getAttribute('Id')] = rs[i].getAttribute('Target');
    return map;
  }

  function relType(doc, suffix) {
    if (!doc) return null;
    var rs = doc.getElementsByTagName('Relationship');
    for (var i = 0; i < rs.length; i++) {
      var t = rs[i].getAttribute('Type') || '';
      if (t.slice(-suffix.length) === suffix) return rs[i].getAttribute('Target');
    }
    return null;
  }

  function dirOf(path) { return path.replace(/[^\/]+$/, '').replace(/\/$/, ''); }

  function normalizePart(base, target) {
    if (!target) return null;
    if (target.charAt(0) === '/') return target.slice(1);
    var parts = (base ? base.split('/') : []).concat(target.split('/'));
    var out = [];
    parts.forEach(function (p) {
      if (p === '' || p === '.') return;
      if (p === '..') out.pop(); else out.push(p);
    });
    return out.join('/');
  }

  function relsPathFor(path) { return path.replace(/([^\/]+)$/, '_rels/$1.rels'); }

  function firstEl(root, tag) {
    if (!root) return null;
    var list = root.getElementsByTagName(tag);
    return list.length ? list[0] : null;
  }

  function kids(el, tag) {
    var out = [];
    if (!el) return out;
    var local = tag.indexOf(':') > -1 ? tag.split(':').pop() : tag;
    for (var i = 0; i < el.children.length; i++) {
      var n = el.children[i];
      if (n.localName === local || n.nodeName === tag) out.push(n);
    }
    return out;
  }

  function getXfrm(container) {
    if (!container) return null;
    var x = firstEl(container, 'a:xfrm');
    if (!x) return null;
    var off = firstEl(x, 'a:off'), ext = firstEl(x, 'a:ext');
    var chOff = firstEl(x, 'a:chOff'), chExt = firstEl(x, 'a:chExt');
    var o = { x: 0, y: 0, cx: 0, cy: 0 };
    if (off) { o.x = +off.getAttribute('x') || 0; o.y = +off.getAttribute('y') || 0; }
    if (ext) { o.cx = +ext.getAttribute('cx') || 0; o.cy = +ext.getAttribute('cy') || 0; }
    if (chOff) { o.chx = +chOff.getAttribute('x') || 0; o.chy = +chOff.getAttribute('y') || 0; }
    if (chExt) { o.chcx = +chExt.getAttribute('cx') || 0; o.chcy = +chExt.getAttribute('cy') || 0; }
    return o;
  }

  function colorFromFill(el) {
    if (!el) return null;
    var srgb = firstEl(el, 'a:srgbClr');
    if (srgb && srgb.getAttribute('val')) return '#' + srgb.getAttribute('val');
    var scheme = firstEl(el, 'a:schemeClr');
    if (scheme) {
      var v = scheme.getAttribute('val');
      var base = SCHEME[v] || null;
      if (base) {
        var tint = firstEl(scheme, 'a:tint'), shade = firstEl(scheme, 'a:shade');
        if (tint && tint.getAttribute('val')) base = mix(base, '#ffffff', (+tint.getAttribute('val')) / 100000);
        if (shade && shade.getAttribute('val')) base = mix(base, '#000000', 1 - (+shade.getAttribute('val')) / 100000);
      }
      return base;
    }
    return null;
  }

  function mix(hex, withHex, t) {
    function p(h, i) { return parseInt(h.substr(i, 2), 16); }
    var a = [p(hex, 1), p(hex, 3), p(hex, 5)], b = [p(withHex, 1), p(withHex, 3), p(withHex, 5)];
    return '#' + a.map(function (v, i) {
      var n = Math.round(v + (b[i] - v) * t);
      return ('0' + Math.min(255, Math.max(0, n)).toString(16)).slice(-2);
    }).join('');
  }

  function phKey(el) {
    var ph = firstEl(el, 'p:ph');
    if (!ph) return null;
    return { idx: ph.getAttribute('idx') || '0', type: ph.getAttribute('type') || 'body' };
  }

  function findPhXfrm(doc, key) {
    if (!doc || !key) return null;
    var shapes = doc.getElementsByTagName('p:sp');
    for (var i = 0; i < shapes.length; i++) {
      var k = phKey(shapes[i]);
      if (!k) continue;
      if (k.idx === key.idx || (key.type !== 'body' && k.type === key.type)) {
        var x = getXfrm(firstEl(shapes[i], 'p:spPr'));
        if (x && x.cx) return x;
      }
    }
    return null;
  }

  function findPhShape(doc, key) {
    if (!doc || !key) return null;
    var shapes = doc.getElementsByTagName('p:sp');
    for (var i = 0; i < shapes.length; i++) {
      var k = phKey(shapes[i]);
      if (!k) continue;
      if (k.idx === key.idx || (key.type !== 'body' && k.type === key.type)) {
        var x = getXfrm(firstEl(shapes[i], 'p:spPr'));
        if (x && x.cx) return { xf: x, el: shapes[i] };
      }
    }
    return null;
  }

  async function inheritedShape(ctx, key) {
    if (!key) return null;
    var lt = relType(ctx.relsDoc, '/slideLayout');
    var layoutPath = lt ? normalizePart(dirOf(ctx.slidePath), lt) : null;
    var layoutDoc = layoutPath ? await xmlFromZip(ctx.zip, layoutPath) : null;
    var hit = findPhShape(layoutDoc, key);
    if (hit) return hit;
    if (layoutPath) {
      var lrelsDoc = await xmlFromZip(ctx.zip, relsPathFor(layoutPath));
      var mt = relType(lrelsDoc, '/slideMaster');
      var masterPath = mt ? normalizePart(dirOf(layoutPath), mt) : null;
      var masterDoc = masterPath ? await xmlFromZip(ctx.zip, masterPath) : null;
      hit = findPhShape(masterDoc, key);
      if (hit) return hit;
    }
    return null;
  }

  function textDefaults(ctx, sp, layoutShape) {
    var ph = firstEl(sp, 'p:ph');
    var type = ph ? (ph.getAttribute('type') || 'body') : 'body';
    var isTitle = type === 'title' || type === 'ctrTitle';
    var master = ctx.master || {};
    var sz = isTitle ? (master.titleSz || 4000) : (master.bodySz || 1800);
    var align = isTitle ? (master.titleAlign || null) : null;
    var anchor = null;
    if (layoutShape) {
      var lst = firstEl(layoutShape, 'a:lstStyle');
      var lvl = lst ? firstEl(lst, 'a:lvl1pPr') : null;
      if (lvl) {
        var d = firstEl(lvl, 'a:defRPr');
        if (d && d.getAttribute('sz')) sz = +d.getAttribute('sz');
        if (lvl.getAttribute('algn')) align = lvl.getAttribute('algn');
      }
      var bp = firstEl(layoutShape, 'a:bodyPr');
      if (bp && bp.getAttribute('anchor')) anchor = bp.getAttribute('anchor');
    }
    var bullet = !isTitle;
    if (layoutShape) {
      var lst0 = firstEl(layoutShape, 'a:lstStyle');
      var lvl0 = lst0 ? firstEl(lst0, 'a:lvl1pPr') : null;
      if (lvl0) {
        if (firstEl(lvl0, 'a:buNone')) bullet = false;
        else if (firstEl(lvl0, 'a:buChar') || firstEl(lvl0, 'a:buAutoNum')) bullet = true;
      }
    }
    return { sz: sz, align: align, anchor: anchor, isBody: !isTitle, bullet: bullet };
  }

  function paragraphEl(p, def) {
    def = def || { sz: 1800, align: null, isBody: true };
    var el = document.createElement('div');
    el.style.margin = '0 0 .35em';
    var pPr = firstEl(p, 'a:pPr');
    var algn = pPr ? pPr.getAttribute('algn') : null;
    if (!algn && def.align) algn = def.align;
    var rtl = !!(pPr && pPr.getAttribute('rtl') === '1');
    el.style.direction = rtl ? 'rtl' : 'ltr';
    el.style.textAlign = algn === 'ctr' ? 'center' : algn === 'r' ? 'right'
      : algn === 'l' ? 'left' : (rtl ? 'right' : 'left');
    var bullet = '';
    if (pPr && firstEl(pPr, 'a:buChar')) bullet = (firstEl(pPr, 'a:buChar').getAttribute('char') || '•') + ' ';
    else if (pPr && firstEl(pPr, 'a:buAutoNum')) bullet = '• ';
    else if (def.bullet !== false && !(pPr && firstEl(pPr, 'a:buNone'))) bullet = '• ';
    var defSz = def.sz || 1800;
    if (pPr) {
      var d = firstEl(pPr, 'a:defRPr');
      if (d && d.getAttribute('sz')) defSz = +d.getAttribute('sz');
    }
    var used = false;
    Array.prototype.slice.call(p.children).forEach(function (k) {
      if (k.localName === 'br') { el.appendChild(document.createElement('br')); return; }
      if (k.localName !== 'r' && k.localName !== 'fld') return;
      var rPr = firstEl(k, 'a:rPr');
      var t = firstEl(k, 'a:t');
      var text = t ? t.textContent : '';
      if (!text) return;
      var span = document.createElement('span');
      var sz = rPr && rPr.getAttribute('sz') ? +rPr.getAttribute('sz') : defSz;
      span.style.fontSize = (sz / 100 * 96 / 72).toFixed(2) + 'px';
      span.style.lineHeight = '1.2';
      if (rPr) {
        if (rPr.getAttribute('b') === '1') span.style.fontWeight = '700';
        if (rPr.getAttribute('i') === '1') span.style.fontStyle = 'italic';
        var u = rPr.getAttribute('u');
        if (u && u !== 'none') span.style.textDecoration = 'underline';
        var c = colorFromFill(firstEl(rPr, 'a:solidFill'));
        if (c) span.style.color = c;
        var latin = firstEl(rPr, 'a:latin');
        var face = latin ? latin.getAttribute('typeface') : '';
        if (face && face.charAt(0) !== '+') {
          span.style.fontFamily = '"' + face + '",Calibri,Carlito,"Segoe UI",Arial,sans-serif';
        }
      }
      span.textContent = (!used && bullet ? bullet : '') + text;
      used = true;
      el.appendChild(span);
    });
    if (!el.childNodes.length) el.innerHTML = '&nbsp;';
    return el;
  }

  function applyText(div, txBody, def) {
    def = def || { sz: 1800, align: null, anchor: null, isBody: true };
    var bodyPr = firstEl(txBody, 'a:bodyPr');
    var ins = { l: 91440, t: 45720, r: 91440, b: 45720 };
    var anchor = null;
    if (bodyPr) {
      ['l', 't', 'r', 'b'].forEach(function (k) {
        var v = bodyPr.getAttribute(k + 'Ins');
        if (v !== null) ins[k] = +v;
      });
      anchor = bodyPr.getAttribute('anchor');
    }
    if (!anchor && def.anchor) anchor = def.anchor;
    div.style.padding = emu(ins.t) + 'px ' + emu(ins.r) + 'px ' + emu(ins.b) + 'px ' + emu(ins.l) + 'px';
    div.style.display = 'flex';
    div.style.flexDirection = 'column';
    div.style.justifyContent = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
    kids(txBody, 'a:p').forEach(function (p) { div.appendChild(paragraphEl(p, def)); });
  }

  async function renderShape(sp, container, tf, ctx) {
    var xf = getXfrm(firstEl(sp, 'p:spPr'));
    var layoutShape = null;
    if (!xf || !xf.cx) {
      var key = phKey(sp);
      if (key) {
        var hit = await inheritedShape(ctx, key);
        if (hit) { xf = hit.xf; layoutShape = hit.el; }
      }
    }
    if (!xf || !xf.cx) return;
    var left = emu(tf.ox + xf.x * tf.sx), top = emu(tf.oy + xf.y * tf.sy);
    var w = emu(xf.cx * tf.sx), h = emu(xf.cy * tf.sy);
    var div = document.createElement('div');
    div.style.cssText = 'position:absolute;left:' + left + 'px;top:' + top + 'px;width:' + w +
      'px;height:' + h + 'px;overflow:hidden;box-sizing:border-box;';
    var spPr = firstEl(sp, 'p:spPr');
    var fill = spPr ? colorFromFill(firstEl(spPr, 'a:solidFill')) : null;
    if (fill) div.style.background = fill;
    var txBody = firstEl(sp, 'p:txBody');
    if (txBody) applyText(div, txBody, textDefaults(ctx, sp, layoutShape));
    container.appendChild(div);
  }

  async function renderPic(pic, container, tf, ctx) {
    var xf = getXfrm(firstEl(pic, 'p:spPr'));
    if (!xf || !xf.cx) return;
    var blip = firstEl(pic, 'a:blip');
    var rid = blip ? (blip.getAttribute('r:embed') || blip.getAttributeNS(NS_R, 'embed')) : null;
    var target = rid ? ctx.rels[rid] : null;
    if (!target) return;
    var mediaPath = normalizePart(dirOf(ctx.slidePath), target);
    var f = ctx.zip.file(mediaPath);
    if (!f) return;
    var b64 = await f.async('base64');
    var ext = mediaPath.split('.').pop().toLowerCase();
    var mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif'
      : ext === 'svg' ? 'image/svg+xml' : ext === 'webp' ? 'image/webp'
      : ext === 'bmp' ? 'image/bmp' : 'image/jpeg';
    var img = document.createElement('img');
    img.src = 'data:' + mime + ';base64,' + b64;
    img.style.cssText = 'position:absolute;left:' + emu(tf.ox + xf.x * tf.sx) + 'px;top:' +
      emu(tf.oy + xf.y * tf.sy) + 'px;width:' + emu(xf.cx * tf.sx) + 'px;height:' +
      emu(xf.cy * tf.sy) + 'px;object-fit:fill;';
    container.appendChild(img);
  }

  function renderTable(gf, container, tf) {
    var xf = getXfrm(gf);
    var tbl = firstEl(gf, 'a:tbl');
    if (!xf || !tbl) return;
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:absolute;left:' + emu(tf.ox + xf.x * tf.sx) + 'px;top:' +
      emu(tf.oy + xf.y * tf.sy) + 'px;width:' + emu(xf.cx * tf.sx) + 'px;height:' +
      emu(xf.cy * tf.sy) + 'px;overflow:hidden;';
    var t = document.createElement('table');
    t.style.cssText = 'border-collapse:collapse;width:100%;font-size:13px;';
    kids(tbl, 'a:tr').forEach(function (tr) {
      var row = document.createElement('tr');
      kids(tr, 'a:tc').forEach(function (tc) {
        var td = document.createElement('td');
        td.style.cssText = 'border:1px solid #bfc8cc;padding:4px 6px;vertical-align:top;';
        var txt = [];
        Array.prototype.slice.call(tc.getElementsByTagName('a:t')).forEach(function (n) { txt.push(n.textContent); });
        td.textContent = txt.join(' ');
        row.appendChild(td);
      });
      t.appendChild(row);
    });
    wrap.appendChild(t);
    container.appendChild(wrap);
  }

  async function walkTree(tree, container, tf, ctx, depth) {
    depth = depth || 0;
    if (depth > 6) return;
    var children = Array.prototype.slice.call(tree.children);
    for (var i = 0; i < children.length; i++) {
      var el = children[i], ln = el.localName;
      if (ln === 'sp') await renderShape(el, container, tf, ctx);
      else if (ln === 'pic') await renderPic(el, container, tf, ctx);
      else if (ln === 'graphicFrame') renderTable(el, container, tf);
      else if (ln === 'grpSp') {
        var gx = getXfrm(firstEl(el, 'p:grpSpPr'));
        var ntf = tf;
        if (gx && gx.chcx && gx.cx) {
          ntf = {
            ox: tf.ox + (gx.x - (gx.chx || 0)) * tf.sx,
            oy: tf.oy + (gx.y - (gx.chy || 0)) * tf.sy,
            sx: tf.sx * (gx.cx / gx.chcx),
            sy: tf.sy * (gx.cy / gx.chcy)
          };
        }
        await walkTree(el, container, ntf, ctx, depth + 1);
      }
    }
  }

  async function buildSlideHtml(ctx, slideDoc, W, H) {
    var host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-30000px;top:0;width:' + W + 'px;height:' + H +
      'px;overflow:hidden;background:#fff;z-index:-1;';
    var slide = document.createElement('div');
    slide.style.cssText = 'position:relative;width:' + W + 'px;height:' + H +
      'px;overflow:hidden;background:#fff;font-family:Calibri,Carlito,"Segoe UI",Tahoma,Arial,sans-serif;color:#000;';
    host.appendChild(slide);
    var bgEl = firstEl(slideDoc, 'p:bg');
    if (bgEl) {
      var bgc = colorFromFill(firstEl(bgEl, 'a:solidFill'));
      if (bgc) slide.style.background = bgc;
    }
    var tree = firstEl(slideDoc, 'p:spTree');
    if (tree) await walkTree(tree, slide, { ox: 0, oy: 0, sx: 1, sy: 1 }, ctx, 0);
    return { host: host, slide: slide };
  }

  async function pptxToPdf(file, opts, report) {
    await need('jszip', 'html2canvas', 'pdflib');
    report = report || function () {};
    var zip = await global.JSZip.loadAsync(await file.arrayBuffer());
    var pres = await xmlFromZip(zip, 'ppt/presentation.xml');
    if (!pres) throw new Error('bad-pptx');
    var prelsDoc = await xmlFromZip(zip, 'ppt/_rels/presentation.xml.rels');
    var prels = parseRels(prelsDoc);
    var sz = firstEl(pres, 'p:sldSz');
    var CX = sz ? (+sz.getAttribute('cx') || 12192000) : 12192000;
    var CY = sz ? (+sz.getAttribute('cy') || 6858000) : 6858000;
    var W = Math.round(CX / EMU_PX), H = Math.round(CY / EMU_PX);
    var ids = Array.prototype.slice.call(pres.getElementsByTagName('p:sldId'));
    var paths = ids.map(function (id) {
      var rid = id.getAttribute('r:id') || id.getAttributeNS(NS_R, 'id');
      var t = prels[rid];
      return t ? normalizePart('ppt', t) : null;
    }).filter(Boolean);
    if (!paths.length) throw new Error('bad-pptx');

    var master = {};
    var masterTarget = relType(prelsDoc, '/slideMaster');
    var masterPath = masterTarget ? normalizePart('ppt', masterTarget) : null;
    var masterDoc = masterPath ? await xmlFromZip(zip, masterPath) : null;
    if (masterDoc) {
      var ts = firstEl(masterDoc, 'p:titleStyle');
      var bs = firstEl(masterDoc, 'p:bodyStyle');
      var t1 = ts ? firstEl(ts, 'a:lvl1pPr') : null;
      var b1 = bs ? firstEl(bs, 'a:lvl1pPr') : null;
      var tSz = t1 ? firstEl(t1, 'a:defRPr') : null;
      var bSz = b1 ? firstEl(b1, 'a:defRPr') : null;
      if (tSz && tSz.getAttribute('sz')) master.titleSz = +tSz.getAttribute('sz');
      if (bSz && bSz.getAttribute('sz')) master.bodySz = +bSz.getAttribute('sz');
      if (t1 && t1.getAttribute('algn')) master.titleAlign = t1.getAttribute('algn');
    }

    var pdf = await global.PDFLib.PDFDocument.create();
    pdf.setProducer('Hawwel');
    pdf.setCreator('Hawwel');
    var PW = 960, PH = Math.round(960 * CY / CX * 100) / 100;
    for (var i = 0; i < paths.length; i++) {
      report(i, paths.length, 'سلايد ' + (i + 1) + ' من ' + paths.length);
      var sdoc = await xmlFromZip(zip, paths[i]);
      if (!sdoc) continue;
      var relsDoc = await xmlFromZip(zip, relsPathFor(paths[i]));
      var ctx = { zip: zip, slidePath: paths[i], relsDoc: relsDoc, rels: parseRels(relsDoc), master: master };
      var built = await buildSlideHtml(ctx, sdoc, W, H);
      document.body.appendChild(built.host);
      try {
        await waitForImages(built.host);
        await new Promise(function (r) { setTimeout(r, 40); });
        var canvas = await global.html2canvas(built.host, {
          scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, width: W, height: H
        });
        var img = await pdf.embedJpg(dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92)));
        var page = pdf.addPage([PW, PH]);
        page.drawImage(img, { x: 0, y: 0, width: PW, height: PH });
        canvas.width = canvas.height = 0;
      } finally {
        built.host.remove();
      }
    }
    var bytes = await pdf.save();
    return [{ name: baseName(file.name) + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
  }

  async function pptxToTxt(file) {
    await need('jszip');
    var zip = await global.JSZip.loadAsync(await file.arrayBuffer());
    var pres = await xmlFromZip(zip, 'ppt/presentation.xml');
    if (!pres) throw new Error('bad-pptx');
    var prels = parseRels(await xmlFromZip(zip, 'ppt/_rels/presentation.xml.rels'));
    var ids = Array.prototype.slice.call(pres.getElementsByTagName('p:sldId'));
    var out = [];
    for (var i = 0; i < ids.length; i++) {
      var rid = ids[i].getAttribute('r:id') || ids[i].getAttributeNS(NS_R, 'id');
      var t = prels[rid];
      if (!t) continue;
      var sdoc = await xmlFromZip(zip, normalizePart('ppt', t));
      if (!sdoc) continue;
      var lines = [];
      Array.prototype.slice.call(sdoc.getElementsByTagName('a:p')).forEach(function (p) {
        var s = [];
        Array.prototype.slice.call(p.getElementsByTagName('a:t')).forEach(function (n) { s.push(n.textContent); });
        var line = s.join('').trim();
        if (line) lines.push(line);
      });
      out.push(lines.join('\n'));
    }
    return [{
      name: baseName(file.name) + '.txt',
      blob: new Blob(['\ufeff' + out.join('\n\n')], { type: 'text/plain;charset=utf-8' })
    }];
  }

  /* ============================================================
     PDF tools: merge, compress, split, extract images, sign, OCR
     ============================================================ */

  function friendlyPdfError(e) {
    var m = (e && e.message) || '';
    if (/encrypt|password/i.test(m)) return new Error('pdf-password');
    return e;
  }

  async function loadPdfDoc(file) {
    await need('pdflib');
    try {
      return await global.PDFLib.PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
    } catch (e) {
      throw friendlyPdfError(e);
    }
  }

  async function mergePdfs(files, opts, report) {
    await need('pdflib');
    report = report || function () {};
    var out = await global.PDFLib.PDFDocument.create();
    out.setProducer('Hawwel');
    out.setCreator('Hawwel');
    for (var i = 0; i < files.length; i++) {
      report(i, files.length, 'ملف ' + (i + 1) + ' من ' + files.length);
      var src = await loadPdfDoc(files[i]);
      var pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach(function (pg) { out.addPage(pg); });
    }
    var bytes = await out.save();
    return [{ name: 'hawwel-merged.pdf', blob: new Blob([bytes], { type: 'application/pdf' }) }];
  }

  var COMPRESS_LEVELS = {
    high: { scale: 2, q: 0.85 },
    balanced: { scale: 1.5, q: 0.62 },
    small: { scale: 1.1, q: 0.42 }
  };

  async function compressPdf(file, opts, report) {
    await need('pdflib', 'pdfjs');
    report = report || function () {};
    var lv = COMPRESS_LEVELS[(opts && opts.level) || 'balanced'] || COMPRESS_LEVELS.balanced;
    var pdf = await openPdf(file);
    var doc = await global.PDFLib.PDFDocument.create();
    doc.setProducer('Hawwel');
    doc.setCreator('Hawwel');
    for (var i = 1; i <= pdf.numPages; i++) {
      report(i - 1, pdf.numPages, 'صفحة ' + i + ' من ' + pdf.numPages);
      var r = await renderPdfPage(pdf, i, lv.scale);
      var img = await doc.embedJpg(dataUrlToBytes(r.canvas.toDataURL('image/jpeg', lv.q)));
      var pg = doc.addPage([r.w, r.h]);
      pg.drawImage(img, { x: 0, y: 0, width: r.w, height: r.h });
      r.canvas.width = r.canvas.height = 0;
    }
    var bytes = await doc.save();
    var blob = new Blob([bytes], { type: 'application/pdf' });
    return [{
      name: baseName(file.name) + '-compressed.pdf',
      blob: blob,
      meta: { before: file.size, after: blob.size }
    }];
  }

  function parseRanges(text, max) {
    var groups = [];
    String(text || '').split(',').forEach(function (part) {
      part = part.trim();
      if (!part) return;
      var m = part.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        var a = Math.max(1, Math.min(max, +m[1]));
        var b = Math.max(1, Math.min(max, +m[2]));
        if (a > b) { var t = a; a = b; b = t; }
        var list = [];
        for (var i = a; i <= b; i++) list.push(i);
        groups.push(list);
        return;
      }
      var n = +part;
      if (n >= 1 && n <= max) groups.push([n]);
    });
    return groups;
  }

  async function splitPdf(file, opts, report) {
    report = report || function () {};
    var src = await loadPdfDoc(file);
    var total = src.getPageCount();
    var groups;
    if ((opts && opts.mode) === 'each') {
      groups = [];
      for (var i = 1; i <= total; i++) groups.push([i]);
    } else {
      groups = parseRanges(opts && opts.range, total);
      if (!groups.length) throw new Error('bad-range');
    }
    var out = [];
    for (var g = 0; g < groups.length; g++) {
      report(g, groups.length, 'جزء ' + (g + 1) + ' من ' + groups.length);
      var doc = await global.PDFLib.PDFDocument.create();
      var copied = await doc.copyPages(src, groups[g].map(function (n) { return n - 1; }));
      copied.forEach(function (pg) { doc.addPage(pg); });
      var bytes = await doc.save();
      var label = groups[g].length === 1
        ? String(groups[g][0])
        : groups[g][0] + '-' + groups[g][groups[g].length - 1];
      out.push({
        name: baseName(file.name) + '-pages-' + label + '.pdf',
        blob: new Blob([bytes], { type: 'application/pdf' })
      });
    }
    return out;
  }

  function imageObjectToCanvas(obj) {
    var w = obj.width || (obj.bitmap && obj.bitmap.width) || 0;
    var h = obj.height || (obj.bitmap && obj.bitmap.height) || 0;
    var canvas = document.createElement('canvas');
    if (obj.bitmap && obj.bitmap.width) {
      canvas.width = obj.bitmap.width;
      canvas.height = obj.bitmap.height;
      canvas.getContext('2d').drawImage(obj.bitmap, 0, 0);
      return canvas;
    }
    if (!w || !h || !obj.data) return null;
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    if (obj.data.length === w * h * 4) {
      ctx.putImageData(new ImageData(new Uint8ClampedArray(obj.data), w, h), 0, 0);
    } else if (obj.data.length === w * h * 3) {
      var id = ctx.createImageData(w, h);
      for (var i = 0, j = 0; i < w * h; i++, j += 3) {
        id.data[i * 4] = obj.data[j];
        id.data[i * 4 + 1] = obj.data[j + 1];
        id.data[i * 4 + 2] = obj.data[j + 2];
        id.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(id, 0, 0);
    } else {
      return null;
    }
    return canvas;
  }

  async function extractPdfImages(file, opts, report) {
    await need('pdfjs');
    report = report || function () {};
    var format = (opts && opts.format) === 'png' ? 'png' : 'jpg';
    var pdf = await openPdf(file);
    var seen = {};
    var out = [];
    var n = 0;
    for (var i = 1; i <= pdf.numPages; i++) {
      report(i - 1, pdf.numPages, 'صفحة ' + i + ' من ' + pdf.numPages);
      var page = await pdf.getPage(i);
      var ops = await page.getOperatorList();
      var OPS = global.pdfjsLib.OPS;
      for (var j = 0; j < ops.fnArray.length; j++) {
        var fn = ops.fnArray[j];
        if (fn !== OPS.paintImageXObject && fn !== OPS.paintJpegXObject) continue;
        var id = ops.argsArray[j][0];
        if (seen[id]) continue;
        seen[id] = 1;
        var obj = null;
        try {
          obj = await new Promise(function (resolve) {
            try { page.objs.get(id, resolve); } catch (e) { resolve(null); }
          });
        } catch (e) { obj = null; }
        if (!obj) continue;
        var canvas = imageObjectToCanvas(obj);
        if (!canvas || canvas.width < 16 || canvas.height < 16) continue;
        n++;
        var blob = await canvasToBlob(canvas, format === 'png' ? 'image/png' : 'image/jpeg',
          format === 'png' ? undefined : 0.92);
        out.push({
          name: baseName(file.name) + '-img-' + (n < 10 ? '0' + n : n) + '.' + format,
          blob: blob
        });
        canvas.width = canvas.height = 0;
      }
      page.cleanup();
    }
    if (!out.length) throw new Error('no-images');
    return out;
  }

  async function signPdf(file, opts, report) {
    await need('pdflib');
    report = report || function () {};
    report(0, 1, 'بنحضّر الصفحة');
    var doc = await loadPdfDoc(file);
    var pages = doc.getPages();
    var idx = Math.max(0, Math.min(pages.length - 1, (opts.page || 1) - 1));
    var page = pages[idx];
    var pw = page.getWidth(), ph = page.getHeight();
    var nx = Math.max(0, Math.min(1, opts.x)), ny = Math.max(0, Math.min(1, opts.y));
    var nw = Math.max(0.02, Math.min(1 - nx, opts.w)), nh = Math.max(0.02, Math.min(1 - ny, opts.h));
    var x = nx * pw, w = nw * pw, h = nh * ph, y = ph - (ny * ph) - h;
    if (opts.kind === 'image' && opts.imageBytes) {
      var png = await doc.embedPng(opts.imageBytes);
      var ratio = png.width / png.height;
      var boxRatio = w / h;
      var dw = w, dh = h, dx = x, dy = y;
      if (ratio > boxRatio) { dh = w / ratio; dy = y + (h - dh) / 2; }
      else { dw = h * ratio; dx = x + (w - dw) / 2; }
      page.drawImage(png, { x: dx, y: dy, width: dw, height: dh });
    } else {
      var text = (opts.text || '').trim();
      if (!text) throw new Error('empty-signature');
      var font = await doc.embedFont(opts.font === 'times' ? global.PDFLib.StandardFonts.TimesRoman
        : global.PDFLib.StandardFonts.HelveticaOblique);
      var size = h * 0.62;
      var tw = font.widthOfTextAtSize(text, size);
      if (tw > w) size = size * (w / tw);
      page.drawText(text, {
        x: x + (w - font.widthOfTextAtSize(text, size)) / 2,
        y: y + (h - size * 0.72) / 2,
        size: size,
        font: font,
        color: global.PDFLib.rgb(0.09, 0.16, 0.19)
      });
    }
    var bytes = await doc.save();
    return [{
      name: baseName(file.name) + '-signed.pdf',
      blob: new Blob([bytes], { type: 'application/pdf' })
    }];
  }


  async function textToDocxBlob(text) {
    await need('jszip');
    var paras = String(text).split(/\r?\n/).map(function (line) {
      var rtl = hasArabic(line);
      var pPr = '<w:pPr>' + (rtl ? '<w:bidi/>' : '') + '</w:pPr>';
      var rPr = '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/><w:sz w:val="24"/>' +
        (rtl ? '<w:rtl/>' : '') + '</w:rPr>';
      return '<w:p>' + pPr + '<w:r>' + rPr + '<w:t xml:space="preserve">' + escapeHtml(line) + '</w:t></w:r></w:p>';
    });
    var docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      paras.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>';
    var types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>';
    var zip = new global.JSZip();
    zip.file('[Content_Types].xml', types);
    zip.file('_rels/.rels', rels);
    zip.file('word/document.xml', docXml);
    return await zip.generateAsync({
      type: 'blob', compression: 'DEFLATE',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
  }

  async function mediaFromOfficeZip(file, kind) {
    await need('jszip');
    var zip = await global.JSZip.loadAsync(await file.arrayBuffer());
    var prefix = kind === 'docx' ? 'word/media/' : 'ppt/media/';
    var names = Object.keys(zip.files).filter(function (n) {
      return n.indexOf(prefix) === 0 && !zip.files[n].dir && /\.(png|jpe?g|gif|bmp|webp)$/i.test(n);
    }).sort();
    var out = [];
    for (var i = 0; i < names.length; i++) {
      var blob = await zip.files[names[i]].async('blob');
      if (blob && blob.size > 2000) out.push(blob);
    }
    return out;
  }

  var ocrWorkerPromise = null;
  var ocrLang = null;

  async function ocrWorker(lang, onProgress) {
    await need('tesseract');
    var base = new URL('vendor/', document.baseURI).href;
    if (ocrWorkerPromise && ocrLang === lang) return ocrWorkerPromise;
    if (ocrWorkerPromise) {
      try { var old = await ocrWorkerPromise; await old.terminate(); } catch (e) {}
    }
    ocrLang = lang;
    ocrWorkerPromise = global.Tesseract.createWorker(lang.split('+'), 1, {
      workerPath: base + 'tesseract.worker.min.js',
      corePath: base,
      langPath: base + 'tessdata',
      gzip: true,
      logger: function (m) {
        if (onProgress && m.status) onProgress(m.status, m.progress || 0);
      }
    });
    return ocrWorkerPromise;
  }

  async function ocrFile(file, opts, report) {
    report = report || function () {};
    var lang = (opts && opts.lang) || 'ara+eng';
    var kind = detect(file).kind;
    report(0, 1, 'بنحمّل محرك التعرف…');
    var worker = await ocrWorker(lang, function (status, progress) {
      if (status === 'loading tesseract core' || status === 'loading language traineddata') {
        report(0, 1, 'بنحمّل محرك التعرف… ' + Math.round(progress * 100) + '%');
      }
    });
    var images = [];
    if (kind === 'pdf') {
      var pdf = await openPdf(file);
      for (var i = 1; i <= pdf.numPages; i++) {
        report(i - 1, pdf.numPages, 'صفحة ' + i + ' من ' + pdf.numPages);
        var r = await renderPdfPage(pdf, i, 2);
        images.push(await canvasToBlob(r.canvas, 'image/png'));
        r.canvas.width = r.canvas.height = 0;
      }
    } else if (kind === 'docx' || kind === 'pptx') {
      report(0, 1, 'بندور على الصور جوه الملف');
      images = await mediaFromOfficeZip(file, kind);
      if (!images.length) throw new Error('no-images');
    } else {
      images.push(file);
    }
    var parts = [];
    for (var k = 0; k < images.length; k++) {
      report(k, images.length, 'بنقرا النص ' + (k + 1) + ' من ' + images.length);
      var res = await worker.recognize(images[k]);
      var txt = (res.data.text || '').replace(/\n{3,}/g, '\n\n').trim();
      if (images.length > 1) parts.push('— صفحة ' + (k + 1) + ' —\n' + txt);
      else parts.push(txt);
    }
    var text = parts.join('\n\n');
    var files = [
      { name: baseName(file.name) + '.txt', blob: new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' }) },
      { name: baseName(file.name) + '.docx', blob: await textToDocxBlob(text) }
    ];
    files.text = text;
    files.lang = lang;
    return files;
  }

  async function pdfPagePreview(file, pageNum, maxWidth) {
    await need('pdfjs');
    var pdf = await openPdf(file);
    var p = await pdf.getPage(pageNum);
    var v1 = p.getViewport({ scale: 1 });
    var scale = Math.min(2, (maxWidth || 700) / v1.width);
    var r = await renderPdfPage(pdf, pageNum, scale);
    var dataUrl = r.canvas.toDataURL('image/jpeg', 0.9);
    r.canvas.width = r.canvas.height = 0;
    return { dataUrl: dataUrl, w: v1.width, h: v1.height };
  }

  async function pdfPageCount(file) {
    await need('pdfjs');
    var pdf = await openPdf(file);
    return pdf.numPages;
  }

  global.Hawwel = {
    detect: detect,
    targetsFor: targetsFor,
    convert: convert,
    convertMany: function (files, target, opts, report) {
      if (files.length && detect(files[0]).kind === 'image' && target === 'pdf') {
        return imagesToPdf(files, opts, report);
      }
      return convert(files[0], target, opts, report);
    },
    zipFiles: zipFiles,
    mergePdfs: mergePdfs,
    compressPdf: compressPdf,
    splitPdf: splitPdf,
    extractPdfImages: extractPdfImages,
    signPdf: signPdf,
    ocrFile: ocrFile,
    parseRanges: parseRanges,
    pdfPagePreview: pdfPagePreview,
    pdfPageCount: pdfPageCount,
    _dbg: { buildSlideHtml: buildSlideHtml, parseRels: parseRels, xmlFromZip: xmlFromZip },
    baseName: baseName
  };
})(window);
