/* A4 300dpi, two identical calendars for cutting and distribution. */
(function (root) {
  'use strict';
  var W = 595.28, H = 841.89, M = 28, CW = W - M * 2;
  var colors = [['#eaf4ed', '#2e7046'], ['#f1ebfa', '#7542a5'], ['#e9f1fb', '#30649b'], ['#fdf0e3', '#a35a17']];
  var ink = '#20344d', muted = '#708095', line = '#d6dfe8';
  function slotName(s) { return String(s.label || s.key.toUpperCase()).replace(/\s*\(.*\)/, ''); }
  function office(center) { return /센터$/.test(center) ? center : center + '사무소'; }
  function model(input) {
    var days = new Date(input.year, input.month, 0).getDate();
    var first = new Date(input.year, input.month - 1, 1).getDay();
    var people = Array.from(new Set(input.people || [])), totals = {}, cells = [], notes = [];
    for (var d = 1; d <= days; d++) {
      var row = input.data[d] || {}, work = [];
      input.slots.forEach(function (slot, i) {
        var value = row[slot.key] || {};
        if (!value.worker || (slot.leave && (value.leave || value.trip || value.gong))) return;
        if (!people.includes(value.worker)) people.push(value.worker);
        if (!totals[value.worker]) totals[value.worker] = input.slots.map(function () { return 0; });
        totals[value.worker][i]++;
        work.push({ index: i, worker: value.worker });
      });
      cells.push({ day: d, work: work });
      var note = String(row.note || '').trim();
      if (note) {
        var prev = notes[notes.length - 1];
        if (prev && prev.end === d - 1 && prev.text === note) prev.end = d;
        else notes.push({ start: d, end: d, text: note });
      }
    }
    return Object.assign({}, input, { days: days, first: first, weeks: Math.ceil((first + days) / 7),
      people: people, totals: totals, cells: cells, notes: notes });
  }
  function font(ctx, size, bold) { ctx.font = (bold ? '600 ' : '400 ') + size + 'px "Noto Sans KR", "Malgun Gothic", sans-serif'; }
  function text(ctx, value, x, y, size, color, bold, align, maxWidth) {
    font(ctx, size, bold); ctx.fillStyle = color || ink; ctx.textAlign = align || 'left';
    ctx.fillText(String(value), x, y, maxWidth || CW); ctx.textAlign = 'left';
  }
  function rule(ctx, y) { ctx.strokeStyle = line; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke(); }
  function wrap(ctx, value, width) {
    var result = [];
    String(value).split(/\r?\n/).forEach(function (paragraph) {
      var current = '';
      Array.from(paragraph).forEach(function (ch) {
        if (current && ctx.measureText(current + ch).width > width) { result.push(current); current = ''; }
        current += ch;
      });
      result.push(current);
    });
    return result;
  }
  function noteLines(ctx, m) {
    font(ctx, 9, false);
    if (!m.notes.length) return ['등록된 비고가 없습니다.'];
    var lines = [];
    m.notes.forEach(function (n) {
      var date = m.month + '/' + n.start + (n.end === n.start ? '' : '–' + n.end);
      wrap(ctx, date + '  ' + n.text, CW - 36).forEach(function (s) { lines.push(s); });
    });
    return lines;
  }
  function heading(ctx, m, continued) {
    text(ctx, office(m.center) + ' 근무표', M, 40, 19, ink, true);
    text(ctx, m.year + '년 ' + m.month + '월' + (continued ? ' · 비고 계속' : ''), W - M, 39, 13, ink, true, 'right');
  }
  function calendar(ctx, m) {
    heading(ctx, m, false);
    var gap = 8, legendW = (CW - gap * (m.slots.length - 1)) / m.slots.length;
    m.slots.forEach(function (s, i) {
      var c = colors[i % colors.length], x = M + i * (legendW + gap);
      ctx.fillStyle = c[0]; ctx.fillRect(x, 54, legendW, 23);
      text(ctx, slotName(s) + (s.time ? '  ' + s.time : ''), x + legendW / 2, 70, 10, c[1], true, 'center', legendW - 12);
    });
    var top = 87, dayH = 20, rowH = Math.min(49, 235 / m.weeks), colW = CW / 7;
    ['일', '월', '화', '수', '목', '금', '토'].forEach(function (s, i) {
      text(ctx, s, M + (i + .5) * colW, top + 13, 9, i === 0 ? '#ba4141' : i === 6 ? '#376bab' : muted, true, 'center');
    });
    for (var r = 0; r < m.weeks; r++) {
      for (var c = 0; c < 7; c++) {
        var x = M + c * colW, y = top + dayH + r * rowH;
        var day = r * 7 + c - m.first + 1;
        ctx.fillStyle = day < 1 || day > m.days ? '#f8fafc' : '#ffffff';
        ctx.fillRect(x, y, colW, rowH);
        ctx.strokeStyle = line; ctx.lineWidth = .6; ctx.strokeRect(x, y, colW, rowH);
        if (day < 1 || day > m.days) continue;
        text(ctx, day, x + 6, y + 12, 9, c === 0 ? '#ba4141' : c === 6 ? '#376bab' : ink, true);
        // 근무자가 3명 이상이면 날짜 옆 공간까지 써서 글씨 크기를 확보한다.
        var dense = m.cells[day - 1].work.length > 2;
        var badgeTop = dense ? 3 : 15, badgeX = dense ? 19 : 5, badgeW = colW - badgeX - (dense ? 3 : 5);
        var badgeH = Math.min(14, (rowH - badgeTop - 2) / Math.max(2, m.cells[day - 1].work.length));
        m.cells[day - 1].work.forEach(function (work, j) {
          var color = colors[work.index % colors.length], by = y + badgeTop + j * badgeH;
          ctx.fillStyle = color[0]; ctx.fillRect(x + badgeX, by, badgeW, badgeH - 1);
          text(ctx, slotName(m.slots[work.index]) + '  ' + work.worker,
            x + badgeX + badgeW / 2, by + (badgeH - 1) / 2 + (dense ? 2.4 : 2.8), Math.min(9, badgeH - (dense ? 1.5 : 2)), color[1], true, 'center', badgeW - (dense ? 4 : 5));
        });
      }
    }
    var bottom = top + dayH + m.weeks * rowH;
    rule(ctx, bottom + 9);
    return bottom + 26;
  }
  function render(input, createCanvas) {
    var m = model(input), measure = createCanvas(1, 1).getContext('2d');
    var notes = noteLines(measure, m), pages = [], offset = 0;
    do {
      var canvas = createCanvas(2480, 3508), ctx = canvas.getContext('2d');
      ctx.scale(2480 / W, 3508 / H); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      var page = pages.length, start = page ? 72 : calendarStart();
      function calendarStart() {
        // Measure the footer position without mutating the page canvas.
        var scratch = createCanvas(1, 1).getContext('2d'); return calendar(scratch, m);
      }
      var capacity = Math.max(1, Math.floor((H / 2 - 24 - start) / 13));
      var take = Math.min(notes.length - offset, capacity);
      var more = offset + take < notes.length;
      if (more && take > 1) take--; // Reserve a line for the continuation notice.
      for (var copy = 0; copy < 2; copy++) {
        ctx.save(); ctx.translate(0, copy * H / 2);
        if (page) heading(ctx, m, true); else calendar(ctx, m);
        text(ctx, '비고', M + 5, start, 9, ink, true);
        notes.slice(offset, offset + take).forEach(function (s, i) { text(ctx, s, M + 36, start + i * 13, 9, muted); });
        if (more) text(ctx, '※ 비고는 다음 장에 이어집니다.', M + 36, start + take * 13, 8, muted);
        if (page) text(ctx, '비고 별지 ' + page, W - M, H / 2 - 19, 8, muted, false, 'right');
        ctx.restore();
      }
      ctx.save(); ctx.strokeStyle = '#aab5c0'; ctx.lineWidth = .65; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(15, H / 2); ctx.lineTo(W - 15, H / 2); ctx.stroke(); ctx.restore();
      ctx.fillStyle = '#fff'; ctx.fillRect(W / 2 - 24, H / 2 - 6, 48, 12);
      text(ctx, '자르는 선', W / 2, H / 2 + 3, 7, muted, false, 'center');
      pages.push(canvas); offset += take;
    } while (offset < notes.length);
    return pages;
  }
  // Canvas PNGs default to 96dpi. Replace their pHYs chunk with 300dpi for A4 printing.
  async function png300(canvas) {
    var blob = await new Promise(function (resolve, reject) { canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('PNG 생성 실패')); }, 'image/png'); });
    var bytes = new Uint8Array(await blob.arrayBuffer()), chunk = new Uint8Array(21), dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9); chunk.set([112, 72, 89, 115], 4); dv.setUint32(8, 11811); dv.setUint32(12, 11811); chunk[16] = 1;
    var crc = 0xffffffff;
    for (var i = 4; i < 17; i++) { crc ^= chunk[i]; for (var b = 0; b < 8; b++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
    dv.setUint32(17, (crc ^ 0xffffffff) >>> 0);
    var parts = [bytes.slice(0, 33), chunk], pos = 33, view = new DataView(bytes.buffer);
    while (pos < bytes.length) {
      var length = view.getUint32(pos) + 12;
      if (String.fromCharCode.apply(null, bytes.slice(pos + 4, pos + 8)) !== 'pHYs') parts.push(bytes.slice(pos, pos + length));
      pos += length;
    }
    return new Blob(parts, { type: 'image/png' });
  }
  // <a download> with a blob URL is ignored by most mobile and in-app browsers.
  async function saveOnMobile(event, link) {
    if (!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return;
    event.preventDefault();
    try {
      var blob = await (await fetch(link.href)).blob();
      var file = new File([blob], link.download, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: link.download });
        return;
      }
    } catch (error) {
      if (error && error.name === 'AbortError') return;
    }
    window.open(link.href, '_blank');
    showToast('새 창의 그림을 길게 눌러 저장해 주세요.');
  }
  // Prints the generated images straight from the dialog, without saving a file first.
  function printImages(urls) {
    var frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(frame);
    var doc = frame.contentDocument;
    doc.open();
    doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>근무표</title><style>' +
      '@page{size:A4 portrait;margin:0}html,body{margin:0;padding:0;background:#fff}' +
      'img{display:block;width:210mm;height:297mm;page-break-after:always;break-after:page}' +
      'img:last-child{page-break-after:auto;break-after:auto}</style></head><body></body></html>');
    doc.close();
    var pending = urls.length;
    function done() { if (--pending > 0) return; frame.contentWindow.focus(); frame.contentWindow.print(); setTimeout(function () { frame.remove(); }, 60000); }
    urls.forEach(function (url) { var img = doc.createElement('img'); img.onload = done; img.onerror = done; img.src = url; doc.body.appendChild(img); });
  }
  async function downloadScheduleImage() {
    var button = document.getElementById('schImageButton');
    if (button.disabled) return;
    var label = button.textContent;
    var input = { year: schYear, month: schMonth, center: centerLabel(), people: SCH_INSPECTORS.slice(),
      slots: getSlots().map(function (s) { return Object.assign({}, s); }), data: collectSchData(schMonth) };
    button.disabled = true; button.textContent = '그림 생성 중…';
    try {
      if (document.fonts) await document.fonts.ready;
      var canvases = render(input, function (w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
      var urls = await Promise.all(canvases.map(async function (c) { return URL.createObjectURL(await png300(c)); }));
      var dialog = document.createElement('dialog');
      dialog.style.cssText = 'margin:auto;width:780px;max-width:96vw;max-height:94vh;border:1px solid #d6dfe8;border-radius:12px;padding:20px;background:#f4f6f8;color:#20344d;';
      var title = document.createElement('h2'); title.textContent = input.month + '월 근무표 그림'; title.style.cssText = 'font-size:18px;margin-bottom:6px'; dialog.appendChild(title);
      var hint = document.createElement('p'); hint.textContent = 'A4 세로 · 300dpi · 한 장에 2부 · 가운데 절취선' + (urls.length > 1 ? ' / 비고 별지를 함께 저장해 주세요.' : ''); hint.style.cssText = 'font-size:12px;margin-bottom:14px'; dialog.appendChild(hint);
      var close = document.createElement('button'); close.className = 'btn btn-surface'; close.textContent = '닫기'; close.style.cssText = 'position:absolute;right:20px;top:16px'; close.onclick = function () { dialog.close(); }; dialog.appendChild(close);
      var print = document.createElement('button'); print.className = 'btn btn-dl'; print.textContent = '바로 인쇄'; print.style.cssText = 'margin:0 8px 12px 0'; print.onclick = function () { printImages(urls); }; dialog.appendChild(print);
      urls.forEach(function (url, i) {
        var link = document.createElement('a'); link.className = 'btn btn-dl'; link.href = url;
        link.download = input.year + '년_' + input.month + '월_' + office(input.center) + '_근무표_A4_2부' + (i ? '_비고' + i : '') + '.png';
        link.textContent = i ? '비고 별지 ' + i + ' 저장' : '그림 저장 (PNG)'; link.style.cssText = 'margin-bottom:12px;text-decoration:none'; dialog.appendChild(link);
        link.addEventListener('click', function (event) { saveOnMobile(event, link); });
        var img = document.createElement('img'); img.src = url; img.alt = input.month + '월 근무표 A4 두 부' + (i ? ' 비고 별지' : ''); img.style.cssText = 'display:block;width:100%;height:auto;margin-bottom:18px;box-shadow:0 1px 8px #20344d18'; dialog.appendChild(img);
      });
      dialog.addEventListener('close', function () { urls.forEach(function (url) { URL.revokeObjectURL(url); }); dialog.remove(); button.focus(); }, { once: true });
      document.body.appendChild(dialog); dialog.showModal();
    } catch (error) { console.error(error); showToast('그림을 생성하지 못했습니다. 다시 시도해 주세요.'); }
    finally { button.disabled = false; button.textContent = label; }
  }
  /* ───────── 선박별 그림: A4 절반(가로) · 위는 근무 달력, 아래는 그 배의 시간표 ─────────
     시간표는 현장업무 지정표에서 읽는다. 같은 시간도 그날 근무 형태(2인·3인 우수영B·3인 쉬미B)에 따라
     점검하는 근무가 달라서 형태별로 칸을 나눈다. */
  var SH = 420.945;                       /* A4 높이의 절반 */
  function shipBase(n) { return String(n || '').replace(/\s/g, '').replace(/호$/, ''); }
  function seasonList(plan, md) {
    return plan.filter(function (t) { return t.from <= t.to ? (md >= t.from && md <= t.to) : (md >= t.from || md <= t.to); });
  }
  /* 그날 근무표 → 지정표(근무 형태). 근무한 사람 수로 2인/3인을 고르고, 쉬미 칸이면 쉬미B, 우수영 칸이면 우수영B */
  function dayTemplate(plan, month, d, row, slots) {
    var list = seasonList(plan, month * 100 + d);
    if (!list.length) return null;
    var workers = {}, used = {};
    slots.forEach(function (s) {
      var v = row[s.key] || {};
      if (v.worker && !(v.leave || v.trip || v.gong)) { workers[v.worker] = 1; used[s.key] = 1; }
    });
    var n = Object.keys(workers).length, ns = list.map(function (t) { return t.n; });
    var want = Math.min(Math.max(n, Math.min.apply(null, ns)), Math.max.apply(null, ns));
    var cand = list.filter(function (t) { return t.n === want; });
    if (!cand.length) cand = list;
    function pick(re) { return cand.filter(function (t) { return re.test(t.name); })[0]; }
    function plain() { return cand.filter(function (t) { return !/쉬미/.test(t.name); })[0] || cand[0]; }
    if (used.e) return pick(/쉬미/) || cand[0];
    if (used.b) return pick(/우수영/) || pick(/쉬미/) || cand[0];
    return plain();
  }
  function tplTag(t) { return t ? (t.name.replace(/^\d+\s*인\s*\(?/, '').replace(/\)\s*$/, '') || t.name) : ''; }
  function dutyLabel(t, g) {
    var l = String(g.label || '').replace(/\s/g, '');
    if (l === '조출B') return /쉬미/.test(t.name) ? '쉬미B' : '우수영B';
    return /^정상/.test(l) ? '정상A' : l;
  }
  function shipSheets(input, plan) {
    var m = model(input), dayTpl = [], used = [];
    for (var d = 1; d <= m.days; d++) {
      var t = dayTemplate(plan, m.month, d, input.data[d] || {}, input.slots);
      dayTpl.push(t);
      if (t && used.indexOf(t) < 0) used.push(t);
    }
    used.sort(function (a, b) { return plan.indexOf(a) - plan.indexOf(b); });
    var ships = {}, order = [];
    used.forEach(function (t, ti) {
      t.groups.forEach(function (g) {
        g.rows.forEach(function (r) {
          var key = shipBase(r.ship);
          if (!ships[key]) { ships[key] = { name: String(r.ship).trim(), rows: {} }; order.push(key); }
          var rk = r.time + '|' + r.place;
          var e = ships[key].rows[rk] || (ships[key].rows[rk] = { time: r.time, place: r.place, duty: {} });
          e.duty[ti] = dutyLabel(t, g);
        });
      });
    });
    order.sort(function (a, b) { return ships[a].name < ships[b].name ? -1 : 1; });
    return { m: m, dayTpl: dayTpl, used: used, ships: order.map(function (k) {
      var s = ships[k];
      return { name: s.name, rows: Object.keys(s.rows).map(function (x) { return s.rows[x]; }).sort(function (a, b) { return a.time < b.time ? -1 : a.time > b.time ? 1 : 0; }) };
    }) };
  }
  /* 선박별 그림에 넣을 배 (현장에서 헷갈리는 두 척) */
  var SHIP_SHEET_SHIPS = ['가사페리', '해진고속카페리'];
  var DUTY_SHOW = { '조출A': '조출A\n(진도)', '우수영B': '조출B1\n(우수영)', '쉬미B': '조출B2\n(쉬미)', '정상A': '정상A', '정상B': '정상B' };
  var DUTY_FILL = { '조출A': '#e4f2e8', '우수영B': '#ece4f7', '쉬미B': '#e1ecf9', '정상A': '#fdebd8', '정상B': '#fdebd8' };
  var DUTY_INK = { '조출A': '#2e7046', '우수영B': '#6b3d9a', '쉬미B': '#2c5f96', '정상A': '#9a5413', '정상B': '#9a5413' };
  /* 근무 편성표(공문) 모양 그대로, 오른쪽에 그 배의 시간표. A4 세로 */
  function renderShip(sheet, ship, createCanvas) {
    var PW = 595.28, PH = 841.89, X0 = 18, m = sheet.m, input = sheet.input;
    var canvas = createCanvas(2480, 3508), ctx = canvas.getContext('2d');
    ctx.scale(2480 / PW, 3508 / PH); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH);
    function T(v, x, y, size, color, bold, align, maxW) { font(ctx, size, bold); ctx.fillStyle = color || '#000'; ctx.textAlign = align || 'left'; ctx.fillText(String(v), x, y, maxW || PW); ctx.textAlign = 'left'; }
    function TC(v, cx, cy, size, color, bold, maxW) {            /* 칸 가운데에 (줄바꿈 가능) */
      var ls = String(v).split('\n'), lh = size * 1.18, y0 = cy - (ls.length - 1) * lh / 2 + size * 0.34;
      ls.forEach(function (ln, i) { T(ln, cx, y0 + i * lh, size, color, bold, 'center', maxW); });
    }
    function box(x, y, w, h, fill, lw) { if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); } ctx.strokeStyle = '#000'; ctx.lineWidth = lw || .6; ctx.strokeRect(x, y, w, h); }
    var cw = [26, 24, 52, 52, 52, 52, 52, 43, 43], tw = cw.reduce(function (a, b) { return a + b; }, 0);
    if (!ship) { var wide = (PW - 2 * X0) / tw; cw = cw.map(function (w) { return w * wide; }); tw = PW - 2 * X0; }   /* 시간표가 없으면 표를 용지 폭에 맞춘다 */
    var cx = [X0]; cw.forEach(function (w, i) { cx.push(cx[i] + w); });
    var titleH = 34, h1 = 16, h2 = 28, yT = 18, yH = yT + titleH, yR = yH + h1 + h2;
    var hn = input.huumu || 2, rowH = Math.min(22, (PH - 18 - 52 - yR) / m.days);
    /* 제목 */
    box(X0, yT, tw, titleH, '#fff', 1.6);
    TC(m.year + '년 ' + m.month + '월 운항관리센터 근무 편성표(' + String(m.center).replace(/센터$/, '') + ')', X0 + tw / 2, yT + titleH / 2, 14.5, '#000', true, tw - 10);
    /* 머리글 */
    var tpl0 = sheet.used[0], tm = {};
    if (tpl0) tpl0.groups.forEach(function (g) { var l = String(g.label).replace(/\s/g, ''); if (!tm[l]) tm[l] = String(g.time || '').replace(/\s/g, ''); });
    var tmA = tm['조출A'] || tm['조출B'] || '', tmN = tm['정상'] || '';
    [['날\n짜', 0, 1], ['요일', 1, 1]].forEach(function (h) { box(cx[h[1]], yH, cw[h[1]], h1 + h2, '#fff'); TC(h[0], cx[h[1]] + cw[h[1]] / 2, yH + (h1 + h2) / 2, 8.5, '#000', true); });
    box(cx[2], yH, cw[2] + cw[3] + cw[4], h1, '#fff'); TC('조 기 출 근' + (tmA ? '  ' + tmA : ''), cx[2] + (cw[2] + cw[3] + cw[4]) / 2, yH + h1 / 2, 8.2, '#000', true);
    box(cx[5], yH, cw[5] + cw[6], h1, '#fff'); TC('정 상' + (tmN ? '  ' + tmN : ''), cx[5] + (cw[5] + cw[6]) / 2, yH + h1 / 2, 8.2, '#000', true);
    box(cx[7], yH, cw[7] + cw[8], h1 + h2, '#fff2cc'); TC('휴  무', cx[7] + (cw[7] + cw[8]) / 2, yH + (h1 + h2) / 2, 11, '#000', true);
    [['조출A\n(진도)', 2], ['조출B1\n(우수영)', 3], ['조출B2\n(쉬미)', 4], ['정상A', 5], ['정상B', 6]].forEach(function (h) {
      box(cx[h[1]], yH + h1, cw[h[1]], h2, '#fff'); TC(h[0], cx[h[1]] + cw[h[1]] / 2, yH + h1 + h2 / 2, 8.2, '#000', true, cw[h[1]] - 3);
    });
    /* 본문 */
    var keys = ['a', 'b', 'e', 'c', 'd'], DOW = ['일', '월', '화', '수', '목', '금', '토'];
    for (var d = 1; d <= m.days; d++) {
      var y = yR + (d - 1) * rowH, dow = new Date(m.year, m.month - 1, d).getDay(), row = input.data[d] || {};
      var off = dow === 0 || dow === 6 || (input.holidays || []).indexOf(d) >= 0, bg = off ? '#ffff00' : '#fff';
      for (var i = 0; i < 9; i++) box(cx[i], y, cw[i], rowH, bg);
      TC(d, cx[0] + cw[0] / 2, y + rowH / 2, 9, '#000', true);
      TC(DOW[dow], cx[1] + cw[1] / 2, y + rowH / 2, 9, '#000', true);
      keys.forEach(function (k, j) {
        var v = row[k] || {}, col = 2 + j;
        if (!v.worker) return;
        var plainCol = k === 'd';   /* 정상B 칸은 색·기울임 없이 이름만 */
        var fill = plainCol ? '' : v.leave ? '#ffc000' : v.gong ? '#92d050' : v.trip ? '#bdd7ee' : '';
        if (fill) { ctx.fillStyle = fill; ctx.fillRect(cx[col] + .3, y + .3, cw[col] - .6, rowH - .6); }
        if (v.leave && !plainCol) { font(ctx, 10, true); ctx.font = 'italic ' + ctx.font; ctx.fillStyle = '#000'; ctx.textAlign = 'center'; ctx.fillText(v.worker, cx[col] + cw[col] / 2, y + rowH / 2 + 3.5, cw[col] - 4); ctx.textAlign = 'left'; }
        else TC(v.worker, cx[col] + cw[col] / 2, y + rowH / 2, 10, '#000', true, cw[col] - 4);
      });
      for (var h = 1; h <= hn && h <= 2; h++) { var hv = row['h' + h] || {}; if (hv.worker) TC(hv.worker, cx[6 + h] + cw[6 + h] / 2, y + rowH / 2, 10, '#000', true, cw[6 + h] - 4); }
    }
    var yEnd = yR + m.days * rowH;
    /* 굵은 구분선 */
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
    [2, 5, 7].forEach(function (i) { ctx.beginPath(); ctx.moveTo(cx[i], yH); ctx.lineTo(cx[i], yEnd); ctx.stroke(); });
    ctx.lineWidth = 1.8; ctx.strokeRect(X0, yT, tw, yEnd - yT);
    ctx.beginPath(); ctx.moveTo(X0, yR); ctx.lineTo(X0 + tw, yR); ctx.lineWidth = 1.2; ctx.stroke();
    /* 오른쪽: 이 배의 시간표 (시간표가 없는 '나머지'는 근무 편성표만) */
    if (!ship) return canvas;
    var px = X0 + tw + 10, pw = PW - 18 - px, forms = sheet.used, fw = (pw - 36) / Math.max(1, forms.length);
    box(px, yT, pw, titleH, '#fff', 1.6);
    TC(ship.name + '\n출항 전 점검 시간표', px + pw / 2, yT + titleH / 2, 11, '#000', true, pw - 6);
    box(px, yH, 36, h1 + h2, '#e8eef5'); TC('시간', px + 18, yH + (h1 + h2) / 2, 9, '#000', true);
    forms.forEach(function (t, i) { box(px + 36 + i * fw, yH, fw, h1 + h2, '#e8eef5'); TC(tplTag(t), px + 36 + (i + .5) * fw, yH + (h1 + h2) / 2, 9.5, '#000', true, fw - 4); });
    var sr = Math.min(40, (PH - 18 - yR - 150) / Math.max(1, ship.rows.length));
    ship.rows.forEach(function (e, ri) {
      var y = yR + ri * sr;
      box(px, y, 36, sr, '#fff'); TC(e.time + '\n' + e.place, px + 18, y + sr / 2, 9.5, '#000', true, 34);
      forms.forEach(function (t, i) {
        var dd = e.duty[i], x = px + 36 + i * fw;
        box(x, y, fw, sr, dd ? DUTY_FILL[dd] || '#f1f4f7' : '#fff');
        if (!dd) TC('—', x + fw / 2, y + sr / 2, 10, '#9aa7b6', false);
        else TC(DUTY_SHOW[dd] || dd, x + fw / 2, y + sr / 2, 8.8, DUTY_INK[dd] || '#000', true, fw - 3);
      });
    });
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1.8; ctx.strokeRect(px, yH, pw, h1 + h2 + ship.rows.length * sr - 0);
    ctx.lineWidth = 1.8; ctx.strokeRect(px, yH, pw, h1 + h2);
    ctx.beginPath(); ctx.moveTo(px, yR); ctx.lineTo(px + pw, yR); ctx.stroke();
    return canvas;
  }
  async function downloadShipImages() {
    var button = document.getElementById('schShipImageButton');
    if (!button || button.disabled) return;
    var label = button.textContent;
    button.disabled = true; button.textContent = '그림 생성 중…';
    try {
      var plan = (root.JINDO_DUTY && root.JINDO_DUTY._plan) ? await root.JINDO_DUTY._plan() : [];
      if (!plan || !plan.length) { showToast('현장업무 지정표를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.'); return; }
      var hol = (typeof HOLIDAYS_BY_YEAR !== 'undefined' && HOLIDAYS_BY_YEAR[schYear]) || {}, holidays = [];
      for (var hd = 1; hd <= 31; hd++) if (hol[schMonth + '-' + hd]) holidays.push(hd);
      var input = { year: schYear, month: schMonth, center: centerLabel(), people: SCH_INSPECTORS.slice(), holidays: holidays, huumu: getHuumuCount(),
        slots: getSlots().map(function (s) { return Object.assign({}, s); }), data: collectSchData(schMonth) };
      if (document.fonts) await document.fonts.ready;
      var sheet = shipSheets(input, plan);
      sheet.input = input;
      sheet.ships = sheet.ships.filter(function (sh) { return SHIP_SHEET_SHIPS.indexOf(shipBase(sh.name)) >= 0; });
      var mk = function (w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
      var items = [];
      for (var i = 0; i < sheet.ships.length; i++) {
        items.push({ name: sheet.ships[i].name, file: '근무편성표_시간표', url: URL.createObjectURL(await png300(renderShip(sheet, sheet.ships[i], mk))) });
      }
      items.push({ name: '나머지', file: '근무편성표', url: URL.createObjectURL(await png300(renderShip(sheet, null, mk))) });   /* 나머지 선박: 시간표 없이 근무 편성표만 */
      var dialog = document.createElement('dialog');
      dialog.style.cssText = 'margin:auto;width:820px;max-width:96vw;max-height:94vh;border:1px solid #d6dfe8;border-radius:12px;padding:20px;background:#f4f6f8;color:#20344d;';
      var title = document.createElement('h2'); title.textContent = input.month + '월 선박별 근무표'; title.style.cssText = 'font-size:18px;margin-bottom:6px'; dialog.appendChild(title);
      var hint = document.createElement('p'); hint.textContent = 'A4 세로 한 장 · 300dpi · 가사페리와 해진고속카페리는 근무 편성표 + 그 배의 시간표, 나머지는 근무 편성표만'; hint.style.cssText = 'font-size:12px;margin-bottom:14px'; dialog.appendChild(hint);
      var close = document.createElement('button'); close.className = 'btn btn-surface'; close.textContent = '닫기'; close.style.cssText = 'position:absolute;right:20px;top:16px'; close.onclick = function () { dialog.close(); }; dialog.appendChild(close);
      var print = document.createElement('button'); print.className = 'btn btn-dl'; print.textContent = '전체 바로 인쇄 (' + items.length + '장)'; print.style.cssText = 'margin:0 8px 12px 0'; print.onclick = function () { printImages(items.map(function (it) { return it.url; })); }; dialog.appendChild(print);
      var links = [];
      items.forEach(function (it) {
        var link = document.createElement('a'); link.className = 'btn btn-dl'; link.href = it.url;
        link.download = input.year + '년_' + input.month + '월_' + it.name + '_' + it.file + '_A4.png';
        link.textContent = it.name + ' 저장 (PNG)'; link.style.cssText = 'margin-bottom:10px;text-decoration:none'; dialog.appendChild(link); links.push(link);
        link.addEventListener('click', function (event) { saveOnMobile(event, link); });
        var img = document.createElement('img'); img.src = it.url; img.alt = it.name + ' 근무표';
        img.style.cssText = 'display:block;width:100%;height:auto;margin-bottom:18px;box-shadow:0 1px 8px #20344d18;background:#fff'; dialog.appendChild(img);
      });
      if (items.length > 1) {
        var all = document.createElement('button'); all.className = 'btn btn-dl'; all.textContent = '전체 저장 (' + items.length + '장)';
        all.style.cssText = 'margin:0 8px 12px 0';
        all.onclick = function () { links.forEach(function (l, i) { setTimeout(function () { l.click(); }, i * 400); }); };
        dialog.insertBefore(all, dialog.children[4]);
      }
      dialog.addEventListener('close', function () { items.forEach(function (it) { URL.revokeObjectURL(it.url); }); dialog.remove(); button.focus(); }, { once: true });
      document.body.appendChild(dialog); dialog.showModal();
    } catch (error) { console.error(error); showToast('그림을 생성하지 못했습니다. 다시 시도해 주세요.'); }
    finally { button.disabled = false; button.textContent = label; }
  }
  root.ScheduleImage = { model: model, render: render, png300: png300, shipSheets: shipSheets, renderShip: renderShip };
  root.downloadScheduleImage = downloadScheduleImage;
  root.downloadShipImages = downloadShipImages;
})(typeof window !== 'undefined' ? window : globalThis);
