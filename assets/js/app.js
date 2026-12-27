/* ============================================================
   Hawwel (حوّل) — interface
   ============================================================ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var S = {
    mode: null,
    tool: null,        /* 'file' | 'images' */
    items: [],         /* {id, file, det, status, error, thumb} */
    target: null,
    quality: 0.9,
    scale: 2,
    busy: false,
    urls: []
  };
  var seq = 0;

  var ACCEPT = {
    file: '.pdf,.docx,.pptx,.xlsx,.xls,.csv,.txt,.md,.markdown,.html,.htm,.jpg,.jpeg,.png,.webp',
    images: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'
  };

  var el = {};
  ['screen-home', 'screen-work', 'work-title', 'work-sub', 'dropzone', 'dz-title', 'dz-hint',
    'dz-types', 'file-input', 'file-list', 'target-panel', 'target-heading', 'target-list',
    'options', 'notice', 'notice-text', 'convert-btn', 'progress', 'bar-fill', 'progress-text',
    'result', 'error', 'error-text'].forEach(function (id) {
    el[id] = $(id);
  });

  /* ---------------- helpers ---------------- */
  function fmtSize(n) {
    if (n < 1024) return n + ' بايت';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' كيلو';
    return (n / 1024 / 1024).toFixed(1) + ' ميجا';
  }

  function errText(e) {
    var m = (e && e.message) || '';
    if (m.indexOf('lib:') === 0) return 'مش قادرين نحمّل أداة التحويل. اتأكد إن الصفحة اتحملت كاملة وجرّب تاني.';
    if (/password/i.test(m)) return 'الملف محمي بكلمة سر. شيل الحماية الأول وجرّب تاني.';
    if (/Invalid PDF|bad XRef|corrupt|InvalidPDF/i.test(m)) return 'الملف شكله تالف أو مش PDF سليم.';
    if (m === 'bad-pptx') return 'ملف البوربوينت مش مقروء — ممكن يكون تالف أو محمي.';
    if (m === 'empty-document') return 'الملف فاضي، مفيش حاجة نتحوّلها.';
    if (m.indexOf('encode-') === 0) return 'المتصفح مش قادر ينتج الصيغة دي. جرّب Chrome أو Safari جديد.';
    if (m === 'unsupported') return 'التحويل ده مش متاح للنوع ده.';
    if (m === 'canvas-empty') return 'حصلت مشكلة في قراءة الملف. جرّب ملف تاني.';
    if (m === 'image-decode') return 'الصورة مش مقروءة. جرّب صورة تانية.';
    if (m === 'pdf-password') return 'الملف محمي بكلمة سر. شيل الحماية الأول وجرّب تاني.';
    if (m === 'no-images') return 'مفيش صور مدمجة في الملف ده — لو الصفحات ممسوحة ضوئيًا جرّب أداة تحويل الصورة لنص.';
    if (m === 'bad-range') return 'أرقام الصفحات مش مفهومة. اكتبها زي: 1-3 أو 2,4,6.';
    if (m === 'empty-signature') return 'اكتب نص التوقيع الأول.';
    if (m === 'lib:tesseract') return 'محرك التعرف مش قادر يحمّل. اتأكد إن النت شغال وجرّب تاني.';
    return 'حصلت مشكلة أثناء التحويل. جرّب ملف تاني، ولو المشكلة فضلت جرّب متصفح تاني.';
  }

  function clearUrls() {
    S.urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} });
    S.urls = [];
  }

  function targetDef() {
    var list = el['target-list'].querySelectorAll('.target');
    for (var i = 0; i < list.length; i++) {
      if (list[i].getAttribute('data-target') === S.target) return JSON.parse(list[i].getAttribute('data-def'));
    }
    return null;
  }

  /* ---------------- navigation ---------------- */
  function goHome() {
    if (S.busy) return;
    S.tool = null;
    reset();
    el['screen-home'].hidden = false;
    el['screen-work'].hidden = true;
    document.title = 'حوّل — تحويل الملفات والصور على جهازك';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setMode(mode) {
    S.mode = mode;
    S.tool = null;
    reset();
    el['screen-home'].hidden = true;
    el['screen-work'].hidden = false;
    if (mode === 'images') {
      el['work-title'].textContent = 'حوّل صور';
      el['work-sub'].textContent = 'حوّل بين JPG وPNG وWebP، أو اجمع صور في ملف PDF واحد.';
      el['dz-title'].textContent = 'اسحب الصور هنا';
      el['dz-hint'].textContent = 'أو اضغط لاختيار صورة أو أكتر من جهازك';
      el['dz-types'].textContent = 'JPG · PNG · WebP — تقدر تختار أكتر من صورة';
      el['file-input'].setAttribute('accept', ACCEPT.images);
      el['file-input'].multiple = true;
    } else {
      el['work-title'].textContent = 'حوّل ملف';
      el['work-sub'].textContent = 'اختار ملف، وهنكتشف نوعه ونعرض التحويلات المتاحة.';
      el['dz-title'].textContent = 'اسحب الملف هنا';
      el['dz-hint'].textContent = 'أو اضغط لاختيار ملف من جهازك';
      el['dz-types'].textContent = 'PDF · DOCX · PPTX · XLSX · CSV · TXT · MD · HTML · JPG · PNG · WebP';
      el['file-input'].setAttribute('accept', ACCEPT.file);
      el['file-input'].multiple = false;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function reset() {
    clearUrls();
    S.items = [];
    S.target = null;
    S.busy = false;
    el['file-list'].innerHTML = '';
    el['target-panel'].hidden = true;
    el['target-list'].innerHTML = '';
    el['options'].hidden = true;
    el['options'].innerHTML = '';
    el['notice'].hidden = true;
    el['progress'].hidden = true;
    el['bar-fill'].style.width = '0%';
    el['result'].hidden = true;
    el['result'].innerHTML = '';
    el['error'].hidden = true;
    el['file-input'].value = '';
  }

  /* ---------------- files ---------------- */
  function addFiles(list) {
    var files = Array.prototype.slice.call(list || []);
    if (!files.length) return;
    el['error'].hidden = true;
    el['result'].hidden = true;
    var rejected = [];

    files.forEach(function (f) {
      var det = window.Hawwel.detect(f);
      if (det.kind === 'unknown') { rejected.push(f.name); return; }
      if (S.mode === 'images' && det.kind !== 'image') { rejected.push(f.name); return; }
      var multiMode = S.mode === 'images' || (S.tool && TOOLS[S.tool] && TOOLS[S.tool].multiple);
      if (!multiMode) {
        S.items = [];
        clearUrls();
      }
      S.items.push({
        id: ++seq, file: f, det: det, status: 'queued', error: null,
        thumb: det.kind === 'image' ? URL.createObjectURL(f) : null
      });
    });

    if (S.tool === 'sign') S.sign = null;
    if (rejected.length) {
      el['error-text'].textContent = rejected.length === 1
        ? 'الملف «' + rejected[0] + '» نوعه مش مدعوم.'
        : rejected.length + ' ملفات نوعهم مش مدعوم ومش هيتحولوا.';
      el['error'].hidden = false;
    }
    renderFiles();
    renderTargets();
  }

  function stateLabel(st) {
    return st === 'working' ? 'بيتحول…' : st === 'done' ? 'تم' : st === 'failed' ? 'فشل' : 'في الانتظار';
  }

  function renderFiles() {
    var box = el['file-list'];
    box.innerHTML = '';
    S.items.forEach(function (item, i) {
      var row = document.createElement('div');
      row.className = 'file-item';
      row.setAttribute('data-id', item.id);

      if (item.thumb) {
        var img = document.createElement('img');
        img.className = 'file-thumb';
        img.src = item.thumb;
        img.alt = '';
        row.appendChild(img);
      } else {
        var badge = document.createElement('span');
        badge.className = 'file-badge';
        badge.textContent = (item.det.ext || '').toUpperCase().slice(0, 4);
        row.appendChild(badge);
      }

      var meta = document.createElement('div');
      meta.className = 'file-meta';
      var name = document.createElement('div');
      name.className = 'file-name';
      name.textContent = item.file.name;
      name.title = item.file.name;
      var sub = document.createElement('div');
      sub.className = 'file-sub';
      sub.innerHTML = '<span class="chip">' + item.det.label + '</span>' +
        '<span>' + fmtSize(item.file.size) + '</span>' +
        '<span class="state state-' + item.status + '">' + stateLabel(item.status) + '</span>';
      meta.appendChild(name);
      meta.appendChild(sub);
      row.appendChild(meta);

      if (S.mode === 'images' && S.items.length > 1) {
        var up = document.createElement('button');
        up.type = 'button'; up.className = 'icon-btn'; up.textContent = '↑';
        up.title = 'قدّم'; up.disabled = i === 0;
        up.addEventListener('click', function () { move(i, -1); });
        var down = document.createElement('button');
        down.type = 'button'; down.className = 'icon-btn'; down.textContent = '↓';
        down.title = 'أخّر'; down.disabled = i === S.items.length - 1;
        down.addEventListener('click', function () { move(i, 1); });
        row.appendChild(up); row.appendChild(down);
      }

      var rm = document.createElement('button');
      rm.type = 'button'; rm.className = 'icon-btn'; rm.textContent = '✕';
      rm.title = 'شيل';
      rm.addEventListener('click', function () { removeItem(i); });
      row.appendChild(rm);

      box.appendChild(row);
    });
  }

  function move(i, dir) {
    if (S.busy) return;
    var j = i + dir;
    if (j < 0 || j >= S.items.length) return;
    var tmp = S.items[i]; S.items[i] = S.items[j]; S.items[j] = tmp;
    renderFiles();
  }

  function removeItem(i) {
    if (S.busy) return;
    var it = S.items[i];
    if (it && it.thumb) URL.revokeObjectURL(it.thumb);
    S.items.splice(i, 1);
    if (!S.items.length) { reset(); return; }
    renderFiles();
    renderTargets();
  }

  /* ---------------- targets & options ---------------- */
  function renderTargets() {
    if (S.tool) return renderToolPanel();
    var box = el['target-list'];
    box.innerHTML = '';
    if (!S.items.length) { el['target-panel'].hidden = true; return; }
    var kind = S.mode === 'images' ? 'image' : S.items[0].det.kind;
    var list = window.Hawwel.targetsFor(kind);
    if (!list.length) {
      el['target-panel'].hidden = true;
      el['error-text'].textContent = 'مفيش تحويلات متاحة للنوع ده.';
      el['error'].hidden = false;
      return;
    }
    el['target-panel'].hidden = false;
    el['target-heading'].textContent = S.items.length > 1 ? 'تحوّل الصور دي لإيه؟' : 'تحوّله لإيه؟';

    list.forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'target';
      b.setAttribute('role', 'radio');
      b.setAttribute('data-target', t.id);
      b.setAttribute('data-def', JSON.stringify({ id: t.id, label: t.label, ext: t.ext, note: t.note, warn: !!t.warn }));
      var mark = document.createElement('span');
      mark.className = 'target-mark';
      mark.setAttribute('aria-hidden', 'true');
      var body = document.createElement('span');
      body.className = 'target-body';
      var bTag = document.createElement('b');
      bTag.textContent = t.label;
      var small = document.createElement('small');
      small.textContent = t.note;
      body.appendChild(bTag);
      body.appendChild(small);
      b.appendChild(mark);
      b.appendChild(body);
      b.addEventListener('click', function () { selectTarget(t.id); });
      box.appendChild(b);
    });

    var keep = list.some(function (t) { return t.id === S.target; }) ? S.target : list[0].id;
    selectTarget(keep);
  }

  function selectTarget(id) {
    S.target = id;
    Array.prototype.forEach.call(el['target-list'].children, function (b) {
      b.setAttribute('aria-checked', b.getAttribute('data-target') === id ? 'true' : 'false');
    });
    var def = targetDef();
    renderOptions(def);
    if (def && def.warn) {
      el['notice-text'].textContent = def.note;
      el['notice'].hidden = false;
    } else {
      el['notice'].hidden = true;
    }
    el['convert-btn'].textContent = def ? 'حوّل لـ ' + def.label : 'حوّل';
  }

  function renderOptions(def) {
    var box = el['options'];
    box.innerHTML = '';
    if (!def || !S.items.length) { box.hidden = true; return; }
    var kind = S.mode === 'images' ? 'image' : S.items[0].det.kind;

    if (kind === 'image' && (def.id === 'jpg' || def.id === 'webp')) {
      box.hidden = false;
      var row = document.createElement('div');
      row.className = 'opt-row';
      var lab = document.createElement('span');
      lab.className = 'opt-label';
      lab.textContent = 'جودة الصورة';
      var val = document.createElement('span');
      val.className = 'opt-value';
      val.textContent = Math.round(S.quality * 100) + '%';
      row.appendChild(lab);
      row.appendChild(val);
      var range = document.createElement('input');
      range.type = 'range';
      range.min = '50';
      range.max = '100';
      range.step = '5';
      range.value = String(Math.round(S.quality * 100));
      range.setAttribute('aria-label', 'جودة الصورة');
      range.addEventListener('input', function () {
        S.quality = +range.value / 100;
        val.textContent = range.value + '%';
      });
      box.appendChild(row);
      box.appendChild(range);
      return;
    }

    if (kind === 'pdf' && (def.id === 'jpg' || def.id === 'png')) {
      box.hidden = false;
      var r2 = document.createElement('div');
      r2.className = 'opt-row';
      var l2 = document.createElement('span');
      l2.className = 'opt-label';
      l2.textContent = 'دقة الصور';
      r2.appendChild(l2);
      box.appendChild(r2);
      var seg = document.createElement('div');
      seg.className = 'seg';
      [{ v: 1.5, t: 'عادية' }, { v: 2, t: 'عالية' }, { v: 3, t: 'عالية جدًا' }].forEach(function (o) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = o.t;
        b.setAttribute('aria-pressed', S.scale === o.v ? 'true' : 'false');
        b.addEventListener('click', function () {
          S.scale = o.v;
          Array.prototype.forEach.call(seg.children, function (c) { c.setAttribute('aria-pressed', 'false'); });
          b.setAttribute('aria-pressed', 'true');
        });
        seg.appendChild(b);
      });
      box.appendChild(seg);
      return;
    }
    box.hidden = true;
  }

  /* ---------------- run ---------------- */
  function setProgress(frac, label) {
    var pct = Math.max(3, Math.min(100, Math.round(frac * 100)));
    el['bar-fill'].style.width = pct + '%';
    if (label) el['progress-text'].textContent = label;
  }

  function reportFn(base, span) {
    return function (done, total, label) {
      var inner = total ? done / total : 0;
      setProgress(base + inner * span, label);
    };
  }

  async function runConvert() {
    if (S.busy || !S.items.length) return;
    if (S.tool) return runTool();
    var def = targetDef();
    if (!def) return;
    S.busy = true;
    el['convert-btn'].disabled = true;
    el['result'].hidden = true;
    el['error'].hidden = true;
    el['progress'].hidden = false;
    setProgress(0, 'بنبدأ التحويل…');
    var opts = { quality: S.quality, scale: S.scale };
    var out = [];

    try {
      if (S.items.length > 1 && S.target === 'pdf' && S.items[0].det.kind === 'image') {
        S.items.forEach(function (it) { it.status = 'working'; });
        renderFiles();
        out = await window.Hawwel.convertMany(
          S.items.map(function (it) { return it.file; }), 'pdf', opts, reportFn(0, 1));
        S.items.forEach(function (it) { it.status = 'done'; });
        renderFiles();
      } else {
        var n = S.items.length;
        for (var i = 0; i < n; i++) {
          var it = S.items[i];
          it.status = 'working';
          it.error = null;
          renderFiles();
          try {
            var res = await window.Hawwel.convert(it.file, S.target, opts, reportFn(i / n, 1 / n));
            it.status = 'done';
            out = out.concat(res);
          } catch (e) {
            it.status = 'failed';
            it.error = errText(e);
          }
          renderFiles();
        }
      }
      if (!out.length) throw new Error('none');
      showResult(out);
    } catch (e) {
      el['progress'].hidden = true;
      el['error-text'].textContent = errText(e);
      el['error'].hidden = false;
    } finally {
      S.busy = false;
      el['convert-btn'].disabled = false;
    }
  }

  function showResult(files) {
    el['progress'].hidden = true;
    var box = el['result'];
    box.innerHTML = '';
    var card = document.createElement('div');
    card.className = 'result-card';
    var head = document.createElement('div');
    head.className = 'result-head';
    head.innerHTML = '<span class="tick" aria-hidden="true">✓</span><b>' +
      (files.text ? 'النص جاهز' : 'خلص التحويل') + '</b>';
    card.appendChild(head);

    if (files.text) {
      var wrap = document.createElement('div');
      wrap.className = 'ocr-out';
      var headRow = document.createElement('div');
      headRow.className = 'ocr-head';
      var ttl = document.createElement('b');
      ttl.textContent = 'النص المستخرج';
      var langMap = { 'ara+eng': 'عربي + إنجليزي', 'ara': 'عربي', 'eng': 'إنجليزي' };
      var langChip = document.createElement('span');
      langChip.className = 'chip';
      langChip.textContent = 'اللغة: ' + (langMap[files.lang] || files.lang || '—');
      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'secondary';
      copyBtn.textContent = 'انسخ النص';
      copyBtn.addEventListener('click', function () {
        var done = function (ok) {
          copyBtn.textContent = ok ? 'اتنسخ ✓' : 'مقدرناش ننسخ';
          setTimeout(function () { copyBtn.textContent = 'انسخ النص'; }, 2200);
        };
        function fallback() {
          var ta = wrap.querySelector('textarea');
          ta.focus();
          ta.select();
          var ok = false;
          try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
          done(ok);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(files.text).then(function () { done(true); })
            .catch(function () { fallback(); });
        } else fallback();
      });
      headRow.appendChild(ttl);
      headRow.appendChild(langChip);
      headRow.appendChild(copyBtn);
      var ta = document.createElement('textarea');
      ta.className = 'ocr-text';
      ta.readOnly = true;
      ta.value = files.text || '(مفيش نص اتقرا من الملف)';
      ta.rows = Math.min(16, Math.max(6, Math.ceil((files.text || '').length / 55)));
      wrap.appendChild(headRow);
      wrap.appendChild(ta);
      card.appendChild(wrap);
    }

    var listEl = document.createElement('div');
    listEl.className = 'dl-list';
    files.forEach(function (f) {
      var url = URL.createObjectURL(f.blob);
      S.urls.push(url);
      var row = document.createElement('div');
      row.className = 'dl';
      var nm = document.createElement('span');
      nm.className = 'dl-name';
      nm.textContent = f.name;
      nm.title = f.name;
      var sz = document.createElement('span');
      sz.className = 'dl-size';
      sz.textContent = fmtSize(f.blob.size);
      var a = document.createElement('a');
      a.className = 'dl-btn';
      a.href = url;
      a.download = f.name;
      a.textContent = 'تنزيل';
      row.appendChild(nm);
      row.appendChild(sz);
      row.appendChild(a);
      listEl.appendChild(row);
    });
    card.appendChild(listEl);

    if (files[0] && files[0].meta && files[0].meta.before) {
      var mt = files[0].meta;
      var line = document.createElement('p');
      line.className = 'fineprint';
      var saved = Math.round((1 - mt.after / mt.before) * 100);
      line.textContent = saved > 0
        ? 'قبل: ' + fmtSize(mt.before) + ' — بعد: ' + fmtSize(mt.after) + ' (أصغر بـ ' + saved + '%)'
        : 'قبل: ' + fmtSize(mt.before) + ' — بعد: ' + fmtSize(mt.after) + '. الملف الأصلي كان أصغر، فالأحسن تفضل على نسختك.';
      card.appendChild(line);
    }

    var actions = document.createElement('div');
    actions.className = 'result-actions';

    if (files.length > 1) {
      var zipBtn = document.createElement('button');
      zipBtn.type = 'button';
      zipBtn.className = 'secondary';
      zipBtn.textContent = 'تحميل الكل في ZIP';
      zipBtn.addEventListener('click', async function () {
        zipBtn.disabled = true;
        zipBtn.textContent = 'بنضغط…';
        try {
          var blob = await window.Hawwel.zipFiles(files, 'hawwel.zip');
          var url = URL.createObjectURL(blob);
          S.urls.push(url);
          var a = document.createElement('a');
          a.href = url;
          a.download = 'hawwel-' + files.length + '-files.zip';
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch (e) {
          zipBtn.textContent = 'الضغط مشتغلش';
        }
        zipBtn.disabled = false;
        setTimeout(function () { zipBtn.textContent = 'تحميل الكل في ZIP'; }, 2500);
      });
      actions.appendChild(zipBtn);
    }

    var again = document.createElement('button');
    again.type = 'button';
    again.className = 'secondary';
    again.textContent = 'حوّل ملف تاني';
    again.addEventListener('click', function () {
      reset();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    actions.appendChild(again);

    var back = document.createElement('button');
    back.type = 'button';
    back.className = 'secondary';
    back.textContent = 'غيّر الصيغة';
    back.addEventListener('click', function () {
      box.hidden = true;
      el['target-panel'].scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    actions.appendChild(back);

    card.appendChild(actions);
    box.appendChild(card);
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ---------------- wiring ---------------- */
  function init() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-mode]'), function (b) {
      b.addEventListener('click', function () { setMode(b.getAttribute('data-mode')); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-go="home"]'), function (b) {
      b.addEventListener('click', goHome);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tool]'), function (b) {
      b.addEventListener('click', function () { setTool(b.getAttribute('data-tool')); });
    });

    var dz = el['dropzone'];
    dz.addEventListener('click', function () { if (!S.busy) el['file-input'].click(); });
    dz.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el['file-input'].click(); }
    });
    el['file-input'].addEventListener('change', function (e) {
      addFiles(e.target.files);
      el['file-input'].value = '';
    });

    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('drag'); });
    });
    ['dragleave', 'dragend', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('drag'); });
    });
    dz.addEventListener('drop', function (e) {
      if (S.busy) return;
      var dt = e.dataTransfer;
      if (dt && dt.files && dt.files.length) addFiles(dt.files);
    });
    window.addEventListener('dragover', function (e) { e.preventDefault(); });
    window.addEventListener('drop', function (e) { e.preventDefault(); });

    el['convert-btn'].addEventListener('click', runConvert);
    var resetBtn = $('error-reset');
    if (resetBtn) resetBtn.addEventListener('click', function () {
      el['error'].hidden = true;
      reset();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }


  /* ============================================================
     PDF tools (merge / compress / split / extract / sign / OCR)
     ============================================================ */
  var TOOLS = {
    merge: {
      title: 'ضم ملفات PDF',
      sub: 'اختار ملفين PDF أو أكتر، رتّبهم بالأسهم، وطلّع ملف واحد.',
      accept: '.pdf', multiple: true, cta: 'اضم الملفات',
      note: 'الملفات بتتضم بترتيبها في القائمة فوق.'
    },
    compress: {
      title: 'تصغير حجم PDF',
      sub: 'بنعيد بناء كل صفحة بجودة أقل، وبنوريك الحجم قبل وبعد.',
      accept: '.pdf', multiple: false, cta: 'صغّر الملف',
      warn: true,
      note: 'الطريقة: كل صفحة بتتحول صورة JPEG بجودة أقل، فالنص جوه الملف مش هيبقى قابل للتحديد أو البحث. ولو الملف أصلاً مضغوط كويس، الحجم ممكن يزيد بدل ما يقل — الحجمين هيظهروا لك قبل التنزيل.'
    },
    split: {
      title: 'تقسيم PDF',
      sub: 'طلع نطاق صفحات في ملف، أو كل صفحة لوحدها.',
      accept: '.pdf', multiple: false, cta: 'قسّم الملف'
    },
    extract: {
      title: 'استخراج صور من PDF',
      sub: 'هنجيب الصور المدمجة جوه الملف بحجمها الأصلي.',
      accept: '.pdf', multiple: false, cta: 'استخرج الصور'
    },
    sign: {
      title: 'توقيع أو ختم PDF',
      sub: 'اسحب التوقيع لمكانه، وكبّره من الزاوية.',
      accept: '.pdf', multiple: false, cta: 'حط التوقيع وحمّل',
      warn: true,
      note: 'التوقيع بيتحط كصورة أو نص فوق الصفحة، ومش توقيع رقمي موثّق بشهادة. لو محتاج توقيع معتمد قانونيًا، ده مش هو.'
    },
    ocr: {
      title: 'صورة أو PDF إلى نص',
      sub: 'من صورة، أو PDF، أو الصور اللي جوه وورد وبوربوينت — والنص يطلع قابل للتحديد والنسخ.',
      accept: '.pdf,.jpg,.jpeg,.png,.webp,.docx,.pptx', multiple: false, cta: 'استخرج النص',
      warn: true,
      note: 'أول استخدام بيحمّل محرك التعرف (حوالي 7 ميجا) على جهازك مرة واحدة ويفضل محفوظ بعد كده. الصور الواضحة والمستندات المسطحة أدق بكتير من الخط اليدوي والصور المايلة، والأرقام والرموز ممكن تتقرا غلط.'
    }
  };

  function setTool(id) {
    var t = TOOLS[id];
    if (!t) return;
    S.mode = 'file';
    S.tool = id;
    S.sign = null;
    reset();
    el['screen-home'].hidden = true;
    el['screen-work'].hidden = false;
    el['work-title'].textContent = t.title;
    el['work-sub'].textContent = t.sub;
    el['dz-title'].textContent = t.multiple ? 'اسحب الملفات هنا' : 'اسحب الملف هنا';
    el['dz-hint'].textContent = 'أو اضغط لاختيار من جهازك';
    el['dz-types'].textContent = t.accept.replace(/\./g, '').toUpperCase().replace(/,/g, ' · ');
    el['file-input'].setAttribute('accept', t.accept);
    el['file-input'].multiple = !!t.multiple;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderToolPanel() {
    var t = TOOLS[S.tool];
    if (!t) return;
    el['target-panel'].hidden = false;
    el['target-heading'].textContent = 'إعدادات الأداة';
    el['target-list'].innerHTML = '';
    el['convert-btn'].textContent = t.cta;
    if (t.warn) {
      el['notice-text'].textContent = t.note;
      el['notice'].hidden = false;
    } else {
      el['notice'].hidden = true;
    }
    renderToolControls(t);
  }

  function seg(box, label, options, current, onChange, after) {
    var row = document.createElement('div');
    row.className = 'opt-row';
    var lab = document.createElement('span');
    lab.className = 'opt-label';
    lab.textContent = label;
    row.appendChild(lab);
    box.appendChild(row);
    var wrap = document.createElement('div');
    wrap.className = 'seg';
    options.forEach(function (o) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = o[1];
      b.setAttribute('aria-pressed', current === o[0] ? 'true' : 'false');
      b.addEventListener('click', function () {
        onChange(o[0]);
        Array.prototype.forEach.call(wrap.children, function (c) { c.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', 'true');
        if (after) after(o[0]);
      });
      wrap.appendChild(b);
    });
    box.appendChild(wrap);
    if (after) after(current, true);
    return wrap;
  }

  function renderToolControls(t) {
    var box = el['options'];
    box.innerHTML = '';
    box.hidden = false;

    if (S.tool === 'merge') {
      var p = document.createElement('p');
      p.className = 'fineprint';
      p.textContent = S.items.length < 2
        ? 'محتاج ملفين على الأقل. اختار ملفات تانية من فوق، ورتّبهم بالأسهم.'
        : 'ترتيب الملفات فوق هو ترتيب الصفحات في الملف الناتج.';
      box.appendChild(p);
      return;
    }

    if (S.tool === 'compress') {
      seg(box, 'الجودة', [['high', 'عالية'], ['balanced', 'متوسطة'], ['small', 'أصغر حجم']],
        S.compressLevel || 'balanced', function (v) { S.compressLevel = v; });
      return;
    }

    if (S.tool === 'split') {
      seg(box, 'الطريقة', [['range', 'نطاق صفحات'], ['each', 'كل صفحة لوحدها']],
        S.splitMode || 'range', function (v) { S.splitMode = v; renderToolControls(t); });
      if ((S.splitMode || 'range') === 'range') {
        var row = document.createElement('div');
        row.className = 'opt-row';
        row.style.marginTop = '10px';
        var lab = document.createElement('span');
        lab.className = 'opt-label';
        lab.textContent = 'الصفحات';
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.value = S.splitRange || '1-3';
        inp.placeholder = '1-3,5,8-10';
        inp.style.cssText = 'flex:1;min-width:140px;font-family:inherit;font-size:14px;padding:8px 10px;border:1px solid var(--line-strong);border-radius:9px;text-align:center;direction:ltr';
        inp.addEventListener('input', function () { S.splitRange = inp.value; });
        row.appendChild(lab);
        row.appendChild(inp);
        box.appendChild(row);
        var hint = document.createElement('p');
        hint.className = 'fineprint';
        hint.textContent = 'اكتب أرقام الصفحات: 3، أو 1-5، أو 1-3,7,9-12. كل جزء بين فاصلة بيتحول ملف لوحده.';
        box.appendChild(hint);
      }
      return;
    }

    if (S.tool === 'extract') {
      seg(box, 'صيغة الصور', [['jpg', 'JPG'], ['png', 'PNG']],
        S.extractFormat || 'jpg', function (v) { S.extractFormat = v; });
      return;
    }

    if (S.tool === 'ocr') {
      seg(box, 'اللغة', [['ara+eng', 'عربي + إنجليزي'], ['ara', 'عربي'], ['eng', 'إنجليزي']],
        S.ocrLang || 'ara+eng', function (v) { S.ocrLang = v; });
      return;
    }

    if (S.tool === 'sign') {
      signControls(box);
      return;
    }
  }


  function signControls(box) {
    var file = S.items[0].file;
    if (!S.sign) {
      S.sign = { page: 1, pages: 1, kind: 'text', text: '', img: null, imgUrl: null,
        rect: { x: 0.58, y: 0.78, w: 0.34, h: 0.1 } };
    }
    var st = S.sign;

    var stage = document.createElement('div');
    stage.className = 'sign-stage';
    var pageImg = document.createElement('img');
    pageImg.alt = 'معاينة الصفحة';
    var boxEl = document.createElement('div');
    boxEl.className = 'sign-box';
    var content = document.createElement('div');
    content.style.cssText = 'width:100%;height:100%;display:flex;align-items:center;justify-content:center;overflow:hidden';
    var handle = document.createElement('span');
    handle.className = 'sign-handle';
    boxEl.appendChild(content);
    boxEl.appendChild(handle);
    stage.appendChild(pageImg);
    stage.appendChild(boxEl);
    box.appendChild(stage);

    var nav = document.createElement('div');
    nav.className = 'page-nav';
    nav.style.marginBottom = '10px';
    var prev = document.createElement('button');
    prev.type = 'button'; prev.className = 'icon-btn'; prev.textContent = '‹'; prev.title = 'الصفحة السابقة';
    var pageLbl = document.createElement('span');
    pageLbl.textContent = 'صفحة 1';
    var next = document.createElement('button');
    next.type = 'button'; next.className = 'icon-btn'; next.textContent = '›'; next.title = 'الصفحة التالية';
    nav.appendChild(prev); nav.appendChild(pageLbl); nav.appendChild(next);
    box.appendChild(nav);

    var kindRow = document.createElement('div');
    kindRow.className = 'seg';
    [['text', 'نص'], ['image', 'صورة توقيع']].forEach(function (o) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = o[1];
      b.setAttribute('aria-pressed', st.kind === o[0] ? 'true' : 'false');
      b.addEventListener('click', function () {
        st.kind = o[0];
        Array.prototype.forEach.call(kindRow.children, function (c) { c.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', 'true');
        paint();
      });
      kindRow.appendChild(b);
    });
    box.appendChild(kindRow);

    var textInp = document.createElement('input');
    textInp.type = 'text';
    textInp.placeholder = 'اكتب اسمك أو نص الختم';
    textInp.value = st.text || '';
    textInp.style.cssText = 'width:100%;margin-top:10px;font-family:inherit;font-size:14px;padding:10px 12px;border:1px solid var(--line-strong);border-radius:10px';
    textInp.addEventListener('input', function () { st.text = textInp.value; paint(); });
    box.appendChild(textInp);

    var fileInp = document.createElement('input');
    fileInp.type = 'file';
    fileInp.accept = 'image/png,image/jpeg';
    fileInp.style.cssText = 'margin-top:10px;font-family:inherit;font-size:12.5px;display:none';
    fileInp.addEventListener('change', function () {
      var f = fileInp.files && fileInp.files[0];
      if (!f) return;
      f.arrayBuffer().then(function (buf) {
        st.img = new Uint8Array(buf);
        st.imgUrl = URL.createObjectURL(f);
        paint();
      });
    });
    box.appendChild(fileInp);

    function paint() {
      textInp.style.display = st.kind === 'text' ? 'block' : 'none';
      fileInp.style.display = st.kind === 'image' ? 'block' : 'none';
      content.innerHTML = '';
      if (st.kind === 'image') {
        if (st.imgUrl) {
          var im = document.createElement('img');
          im.src = st.imgUrl;
          content.appendChild(im);
        } else {
          var ph = document.createElement('span');
          ph.className = 'sig-text';
          ph.style.color = '#8fa3a0';
          ph.textContent = 'اختار صورة';
          content.appendChild(ph);
        }
      } else {
        var sp = document.createElement('span');
        sp.className = 'sig-text';
        sp.textContent = st.text || 'توقيعك';
        if (!st.text) sp.style.color = '#8fa3a0';
        content.appendChild(sp);
      }
    }
    paint();

    function applyRect() {
      var W = stage.clientWidth, H = stage.clientHeight;
      if (!W || !H) return;
      boxEl.style.left = Math.round(st.rect.x * W) + 'px';
      boxEl.style.top = Math.round(st.rect.y * H) + 'px';
      boxEl.style.width = Math.round(st.rect.w * W) + 'px';
      boxEl.style.height = Math.round(st.rect.h * H) + 'px';
    }

    var drag = null;
    boxEl.addEventListener('pointerdown', function (e) {
      if (e.target === handle) return;
      drag = { mode: 'move', sx: e.clientX, sy: e.clientY, r: { x: st.rect.x, y: st.rect.y, w: st.rect.w, h: st.rect.h } };
      try { boxEl.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    handle.addEventListener('pointerdown', function (e) {
      drag = { mode: 'resize', sx: e.clientX, sy: e.clientY, r: { x: st.rect.x, y: st.rect.y, w: st.rect.w, h: st.rect.h } };
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
      e.stopPropagation();
      e.preventDefault();
    });
    boxEl.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var W = stage.clientWidth, H = stage.clientHeight;
      var dx = (e.clientX - drag.sx) / W, dy = (e.clientY - drag.sy) / H;
      if (drag.mode === 'move') {
        st.rect.x = Math.max(0, Math.min(1 - drag.r.w, drag.r.x + dx));
        st.rect.y = Math.max(0, Math.min(1 - drag.r.h, drag.r.y + dy));
      } else {
        st.rect.w = Math.max(0.06, Math.min(1 - st.rect.x, drag.r.w + dx));
        st.rect.h = Math.max(0.04, Math.min(1 - st.rect.y, drag.r.h + dy));
      }
      applyRect();
    });
    ['pointerup', 'pointercancel'].forEach(function (ev) {
      boxEl.addEventListener(ev, function () { drag = null; });
      handle.addEventListener(ev, function () { drag = null; });
    });

    function loadPage() {
      pageLbl.textContent = 'صفحة ' + st.page + ' من ' + (st.pages || '…');
      window.Hawwel.pdfPagePreview(file, st.page, 700).then(function (p) {
        pageImg.src = p.dataUrl;
      }).catch(function () {});
    }
    pageImg.onload = applyRect;
    prev.addEventListener('click', function () { if (st.page > 1) { st.page--; loadPage(); } });
    next.addEventListener('click', function () { if (st.page < (st.pages || 1)) { st.page++; loadPage(); } });

    window.Hawwel.pdfPageCount(file).then(function (n) {
      st.pages = n;
      loadPage();
    }).catch(function () { loadPage(); });
  }

  async function runTool() {
    var t = TOOLS[S.tool];
    if (!t) return;
    var files = S.items.map(function (i) { return i.file; });
    if (S.tool === 'merge' && files.length < 2) {
      el['error-text'].textContent = 'محتاج ملفين PDF على الأقل عشان تضمهم.';
      el['error'].hidden = false;
      return;
    }
    var opts = {};
    if (S.tool === 'compress') opts.level = S.compressLevel || 'balanced';
    if (S.tool === 'split') { opts.mode = S.splitMode || 'range'; opts.range = S.splitRange || '1-3'; }
    if (S.tool === 'extract') opts.format = S.extractFormat || 'jpg';
    if (S.tool === 'ocr') opts.lang = S.ocrLang || 'ara+eng';
    if (S.tool === 'sign') {
      var st = S.sign || {};
      var r = st.rect || { x: 0.58, y: 0.78, w: 0.34, h: 0.1 };
      opts.page = st.page || 1;
      opts.kind = st.kind || 'text';
      opts.text = st.text || '';
      opts.font = 'helvetica';
      opts.imageBytes = st.img || null;
      opts.x = r.x; opts.y = r.y; opts.w = r.w; opts.h = r.h;
      if (opts.kind === 'image' && !opts.imageBytes) {
        el['error-text'].textContent = 'اختار صورة التوقيع الأول، أو بدّل لنوع «نص».';
        el['error'].hidden = false;
        return;
      }
      if (opts.kind === 'text' && !opts.text.trim()) {
        el['error-text'].textContent = 'اكتب نص التوقيع الأول.';
        el['error'].hidden = false;
        return;
      }
    }

    S.busy = true;
    el['convert-btn'].disabled = true;
    el['result'].hidden = true;
    el['error'].hidden = true;
    el['progress'].hidden = false;
    setProgress(0, 'بنبدأ…');
    try {
      var out;
      var rep = reportFn(0, 1);
      if (S.tool === 'merge') out = await window.Hawwel.mergePdfs(files, opts, rep);
      else if (S.tool === 'compress') out = await window.Hawwel.compressPdf(files[0], opts, rep);
      else if (S.tool === 'split') out = await window.Hawwel.splitPdf(files[0], opts, rep);
      else if (S.tool === 'extract') out = await window.Hawwel.extractPdfImages(files[0], opts, rep);
      else if (S.tool === 'sign') out = await window.Hawwel.signPdf(files[0], opts, rep);
      else if (S.tool === 'ocr') out = await window.Hawwel.ocrFile(files[0], opts, rep);
      if (!out || !out.length) throw new Error('none');
      showResult(out);
    } catch (e) {
      el['progress'].hidden = true;
      el['error-text'].textContent = errText(e);
      el['error'].hidden = false;
    } finally {
      S.busy = false;
      el['convert-btn'].disabled = false;
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
