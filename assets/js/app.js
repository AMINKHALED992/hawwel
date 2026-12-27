/* ============================================================
   Hawwel (حوّل) — interface
   ============================================================ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var S = {
    mode: null,        /* 'file' | 'images' */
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
    reset();
    el['screen-home'].hidden = false;
    el['screen-work'].hidden = true;
    document.title = 'حوّل — تحويل الملفات والصور على جهازك';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setMode(mode) {
    S.mode = mode;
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
      if (S.mode === 'file') {
        S.items = [];
        clearUrls();
      }
      S.items.push({
        id: ++seq, file: f, det: det, status: 'queued', error: null,
        thumb: det.kind === 'image' ? URL.createObjectURL(f) : null
      });
    });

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
    head.innerHTML = '<span class="tick" aria-hidden="true">✓</span><b>خلص التحويل</b>';
    card.appendChild(head);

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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
