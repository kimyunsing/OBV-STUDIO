/* OBVIO 운영 앱 — 매출·지출·예약·고객 문자 (데이터: 구글 Apps Script 예약 서버) */
(function () {
  'use strict';

  var API = 'https://script.google.com/macros/s/AKfycbzqJDRaHi1NXC0SPKMV_y4L9RRlbXhR0IvRTz4PvipmwchNlrKTizrLGTgJHB7zymSv/exec';
  var KEY_STORE = 'obvio.app.key';
  var DATA_STORE = 'obvio.app.data';
  var PERIOD_STORE = 'obvio.app.period';
  var DAY = 86400000;
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var CH = {
    site: { name: '사이트', short: '사이트', color: 'var(--blue)' },
    SC: { name: '스페이스클라우드', short: '스클', color: 'var(--indigo)' },
    HP: { name: '아워플레이스', short: '아워', color: 'var(--teal)' },
    cal: { name: '캘린더', short: '캘린더', color: 'var(--gray)' },
    manual: { name: '직접 입력', short: '직접', color: 'var(--gray)' }
  };
  var SECTORS = {
    rental: { name: '대관', color: 'var(--blue)', icon: '<path d="M3 21V8l9-5 9 5v13"/><path d="M9 21v-7h6v7"/>' },
    shoot: { name: '촬영 · 프로필/룩북', short: '촬영', color: 'var(--orange)', icon: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>' },
    furniture: { name: '가구 판매', short: '가구', color: 'var(--gray)', icon: '<path d="M5 11V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4"/><path d="M3 11h18v5H3zM6 16v3M18 16v3"/>' },
    other: { name: '기타', color: 'var(--gray)', icon: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12h7"/>' }
  };
  var EXPENSE_CATS = ['광고', '관리비·공과금', '소모품', '장비·인테리어', '수수료', '인건비', '기타'];
  var MSG = {
    guide: '예약 안내',
    confirm: '입금·결제 확인',
    dayBefore: '이용 전날 안내'
  };

  var BOOT_AT = Date.now();
  var PUSHED = { booking: 1, insights: 1, tax: 1 }; // 탭바 없이 옆에서 밀려 들어오는 화면
  /** 한 번 더 눌러야 실행되는 버튼 (브라우저 확인 창 대신) */
  function armed(btn, label) {
    if (btn.getAttribute('data-armed')) return true;
    btn.setAttribute('data-armed', '1');
    btn.textContent = label;
    btn.classList.add('armed');
    setTimeout(function () { btn.removeAttribute('data-armed'); btn.classList.remove('armed'); btn.textContent = btn.getAttribute('data-label') || btn.textContent; }, 3500);
    return false;
  }
  var S = {
    key: lsGet(KEY_STORE),
    data: null,
    loading: false,
    period: lsGet(PERIOD_STORE) || 'month',
    bookingsView: 'upcoming',
    openMsg: {},
    scroll: {},
    error: ''
  };
  try { S.data = JSON.parse(lsGet(DATA_STORE) || 'null'); } catch (e) { S.data = null; }

  var root = document.getElementById('root');
  var tabbar = document.getElementById('tabbar');
  var sheetRoot = document.getElementById('sheet-root');

  /* ---------- 유틸 ---------- */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function won(n) { return Math.round(Number(n) || 0).toLocaleString('ko-KR'); }
  function kstDate(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 10); }
  function today() { return kstDate(Date.now()); }
  function addDays(d, n) { var p = d.split('-'); return new Date(Date.UTC(+p[0], p[1] - 1, +p[2]) + n * DAY).toISOString().slice(0, 10); }
  function dowOf(d) { var p = d.split('-'); return new Date(Date.UTC(+p[0], p[1] - 1, +p[2])).getUTCDay(); }
  function md(d) { var p = d.split('-'); return Number(p[1]) + '월 ' + Number(p[2]) + '일 ' + DOW[dowOf(d)] + '요일'; }
  function mdShort(d) { var p = d.split('-'); return Number(p[1]) + '/' + Number(p[2]) + '(' + DOW[dowOf(d)] + ')'; }
  function hm(ms) { var d = new Date(ms + 9 * 3600000); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function timeRange(b) {
    var s = hm(b.start), e = hm(b.end);
    var endDate = kstDate(b.end - 1);
    if (e === '00:00') e = '24:00';
    if (endDate !== b.date) return s + ' – ' + mdShort(endDate) + ' ' + e;
    return s + ' – ' + e;
  }
  function relDay(d) {
    var t = today();
    if (d === t) return '오늘';
    if (d === addDays(t, 1)) return '내일';
    if (d === addDays(t, -1)) return '어제';
    return '';
  }
  function svgIcon(path, cls) { return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>'; }
  var CHEV = '<svg class="chev" viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5l5 5-5 5"/></svg>';
  var CHECK = '<svg class="check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.hidden = false;
    void t.offsetWidth;
    t.classList.add('show');
    clearTimeout(toast._t); clearTimeout(toast._h);
    toast._t = setTimeout(function () {
      t.classList.remove('show');
      toast._h = setTimeout(function () { t.hidden = true; }, 260);
    }, 2200);
  }

  /* ---------- 서버 ---------- */
  function call(op, payload) {
    var body = Object.assign({ action: 'app', op: op, k: S.key }, payload || {});
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && res.error === 'auth') { logout(true); throw new Error('auth'); }
        return res;
      });
  }

  function range() {
    var t = today();
    var yearStart = t.slice(0, 4) + '-01-01';
    var lastMonthStart = monthStart(addDays(monthStart(t), -1));
    return { from: lastMonthStart < yearStart ? lastMonthStart : yearStart, to: addDays(t, 150) };
  }
  function monthStart(d) { return d.slice(0, 8) + '01'; }
  function monthEnd(d) { var p = d.split('-'); return new Date(Date.UTC(+p[0], +p[1], 0)).toISOString().slice(0, 10); }

  function load(silent) {
    if (S.loading) return Promise.resolve();
    S.loading = true;
    if (!silent) render();
    setRefreshSpin(true);
    var r = range();
    return call('data', r).then(function (res) {
      if (res && res.ok) {
        S.data = res;
        S.error = '';
        lsSet(DATA_STORE, JSON.stringify(res));
      } else {
        S.error = '불러오지 못했습니다.' + (res && res.message ? ' (' + res.message + ')' : '');
      }
    }).catch(function (err) {
      if (String(err && err.message) !== 'auth') S.error = '연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.';
    }).then(function () {
      S.loading = false;
      setRefreshSpin(false);
      render();
    });
  }
  function setRefreshSpin(on) {
    var b = document.querySelector('[data-act="refresh"]');
    if (b) b.classList.toggle('spin', !!on);
  }

  /* ---------- 계산 ---------- */
  function periodRange(p) {
    var t = today();
    if (p === 'last') { var ls = monthStart(addDays(monthStart(t), -1)); return { from: ls, to: monthEnd(ls), label: Number(ls.slice(5, 7)) + '월', months: 1 }; }
    if (p === 'next') { var ns = addDays(monthEnd(t), 1); return { from: ns, to: monthEnd(ns), label: Number(ns.slice(5, 7)) + '월', months: 1 }; }
    if (p === 'year') return { from: t.slice(0, 4) + '-01-01', to: t.slice(0, 4) + '-12-31', label: t.slice(0, 4) + '년', months: Number(t.slice(5, 7)) };
    return { from: monthStart(t), to: monthEnd(t), label: Number(t.slice(5, 7)) + '월', months: 1 };
  }

  function amountOf(b) {
    if (b.manualAmount != null) return b.manualAmount;
    if (b.channel === 'site') return b.price || 0;
    return null;
  }

  /** 기간 안의 매출 항목 */
  function revenueItems(pr) {
    var items = [], needAmount = [], unpaid = [];
    if (!S.data) return { items: items, needAmount: needAmount, unpaid: unpaid };
    S.data.bookings.forEach(function (b) {
      if (b.date < pr.from || b.date > pr.to) return;
      if (b.status === 'cancelled') return;
      if (b.channel === 'site') {
        if (b.status !== 'confirmed') { if (b.date <= today()) unpaid.push(b); return; }
        items.push({ amount: amountOf(b), sector: b.sector, channel: 'site', b: b });
      } else if (b.channel === 'cal' && b.manualAmount != null) {
        items.push({ amount: b.manualAmount, sector: b.sector || 'rental', channel: 'cal', b: b });
      }
    });
    (S.data.revenues || []).forEach(function (r) {
      if (r.date < pr.from || r.date > pr.to) return;
      items.push({ amount: r.amount, sector: r.sector || 'other', channel: r.link === 'ch:site' ? 'site' : 'manual', r: r });
    });
    // 스페이스클라우드·아워플레이스: 호스트센터에서 읽어 온 결제 금액 (취소 건 제외)
    var fees = 0;
    (S.data.platform || []).forEach(function (p) {
      if (p.date < pr.from || p.date > pr.to || /취소/.test(p.status) || !p.gross) return;
      items.push({ amount: p.gross, sector: 'rental', channel: p.channel, p: p });
      fees += p.fee || 0;
    });
    return { items: items, needAmount: needAmount, unpaid: unpaid, fees: fees };
  }

  function summarize(pr) {
    var rv = revenueItems(pr);
    var total = 0, bySector = {}, byChannel = {}, counts = {};
    rv.items.forEach(function (it) {
      total += it.amount;
      bySector[it.sector] = (bySector[it.sector] || 0) + it.amount;
      counts[it.sector] = (counts[it.sector] || 0) + 1;
      if (it.sector === 'rental') byChannel[it.channel] = (byChannel[it.channel] || 0) + it.amount;
    });
    var exp = (S.data ? S.data.expenses : []).filter(function (x) { return x.date >= pr.from && x.date <= pr.to; });
    // 인스타그램 광고비: 설정된 날짜(12월)부터 자동으로 지출에 포함 (달러 × 환율)
    var st = (S.data && S.data.settings) || {}, fx = st.fx || 1360, adFrom = st.adExpenseFrom || '2026-12-01', adUsd = 0;
    ((S.data && S.data.ads) || []).forEach(function (a) { if (a.date >= adFrom && a.date >= pr.from && a.date <= pr.to) adUsd += a.spend || 0; });
    var adTotal = Math.round(adUsd * fx);
    var shootShare = Math.round((bySector.shoot || 0) * (st.shootPartner == null ? 0.6 : st.shootPartner));
    var expTotal = exp.reduce(function (a, x) { return a + x.amount; }, 0) + (rv.fees || 0) + adTotal + shootShare;
    return { shootShare: shootShare, adTotal: adTotal, adUsd: adUsd, fx: fx, feeTotal: rv.fees || 0, total: total, bySector: bySector, byChannel: byChannel, counts: counts, expTotal: expTotal, net: total - expTotal, rv: rv, exp: exp };
  }

  /* ---------- 화면 ---------- */
  function route() {
    var h = location.hash.replace(/^#/, '') || '/';
    var parts = h.split('/').filter(Boolean);
    return { name: parts[0] || 'home', arg: parts.slice(1).map(decodeURIComponent).join('/') };
  }

  /** kind: 화면 전환 모션 (launch·push·pop·tab·fade). 생략하면 화면이 바뀔 때만 자동으로 정합니다. */
  function render(kind) {
    if (!S.key) { tabbar.hidden = true; S.lastRoute = null; renderLogin(); hideSplash(); return; }
    var r = route();
    var rid = r.name + '/' + r.arg;
    var anim = kind || '';
    if (S.data) {
      if (!anim && S.lastRoute !== rid) anim = S.lastRoute == null ? 'launch' : PUSHED[r.name] ? 'push' : PUSHED[S.lastName] ? 'pop' : 'tab';
      S.lastRoute = rid; S.lastName = r.name;
    }
    var tab = { home: 'home', bookings: 'bookings', booking: 'bookings', revenue: 'revenue', expenses: 'expenses' }[r.name] || 'home';
    tabbar.hidden = !!PUSHED[r.name];
    Array.prototype.forEach.call(tabbar.querySelectorAll('a'), function (a) {
      var on = a.getAttribute('data-tab') === tab;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (!S.data) { root.innerHTML = loadingScreen(); hideSplash(); return; }
    if (r.name === 'booking') root.innerHTML = bookingScreen(r.arg);
    else if (r.name === 'insights') root.innerHTML = insightsScreen();
    else if (r.name === 'tax') root.innerHTML = taxScreen();
    else if (r.name === 'bookings') root.innerHTML = bookingsScreen();
    else if (r.name === 'revenue') root.innerHTML = revenueScreen();
    else if (r.name === 'expenses') root.innerHTML = expensesScreen();
    else if (r.name === 'sync') root.innerHTML = syncScreen();
    else root.innerHTML = homeScreen();
    if (anim && root.firstElementChild) root.firstElementChild.classList.add('enter-' + anim);
    S.lastAnim = anim;
    S.justOpened = null;
    setRefreshSpin(S.loading);
    hideSplash();
  }

  function hideSplash() {
    var sp = document.getElementById('splash');
    if (!sp || sp.classList.contains('out')) return;
    var wait = Math.max(0, 420 - (Date.now() - BOOT_AT));
    setTimeout(function () {
      sp.classList.add('out');
      setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 420);
    }, wait);
  }

  function header(eyebrow, title, extra) {
    return '<header class="lt"><div class="lt-text"><span class="eyebrow">' + esc(eyebrow) + '</span><h1>' + esc(title) + '</h1></div>' +
      '<div class="lt-actions">' + (extra || '') +
      '<button class="circle-btn" data-act="refresh" aria-label="새로고침">' + svgIcon('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>') + '</button></div></header>';
  }
  function errorLine() { return S.error ? '<div class="section-f" style="color:var(--red-text)">' + esc(S.error) + '</div>' : ''; }

  function periodSeg() {
    var opts = [['last', '지난 달'], ['month', '이번 달'], ['next', '다음 달'], ['year', '올해']];
    return '<div class="seg" role="group" aria-label="기간">' + opts.map(function (o) {
      return '<button data-act="period" data-v="' + o[0] + '" aria-pressed="' + (S.period === o[0]) + '">' + o[1] + '</button>';
    }).join('') + '</div>';
  }

  function loadingScreen() {
    return '<main class="screen">' + header(md(today()), '요약') +
      '<div class="card"><div class="skeleton" style="width:40%"></div><div class="skeleton" style="width:70%;height:34px"></div><div class="skeleton"></div></div>' +
      '<div class="card"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>' + errorLine() + '</main>';
  }

  function ringSvg(pct) {
    var r = 37, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
    return '<svg viewBox="0 0 88 88" role="img" aria-label="순이익 목표 ' + Math.round(pct * 100) + '% 달성">' +
      '<circle cx="44" cy="44" r="' + r + '" fill="none" stroke="var(--ring-track)" stroke-width="10"/>' +
      (p > 0 ? '<circle cx="44" cy="44" r="' + r + '" class="ring-val" style="--c:' + c.toFixed(1) + '" fill="none" stroke="var(--green)" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + (c * p).toFixed(1) + ' ' + c.toFixed(1) + '"/>' : '') +
      '</svg>';
  }

  function stackBar(sm) {
    var parts = [
      ['site', '사이트', 'var(--blue)', sm.byChannel.site || 0],
      ['SC', '스페이스클라우드', 'var(--indigo)', sm.byChannel.SC || 0],
      ['HP', '아워플레이스', 'var(--teal)', sm.byChannel.HP || 0],
      ['rest', '대관 기타', 'var(--chev)', (sm.bySector.rental || 0) - (sm.byChannel.site || 0) - (sm.byChannel.SC || 0) - (sm.byChannel.HP || 0)],
      ['shoot', '촬영', 'var(--orange)', sm.bySector.shoot || 0],
      ['furniture', '가구', 'var(--green)', sm.bySector.furniture || 0],
      ['other', '기타', 'var(--faint)', sm.bySector.other || 0]
    ].filter(function (p) { return p[3] > 0; });
    if (!sm.total) return '';
    return '<div class="stack" aria-hidden="true">' + parts.map(function (p) { return '<span style="width:' + (p[3] / sm.total * 100).toFixed(2) + '%;background:' + p[2] + '"></span>'; }).join('') + '</div>' +
      '<div class="legend">' + parts.map(function (p) { return '<span><i style="background:' + p[2] + '"></i>' + p[1] + ' ' + Math.round(p[3] / sm.total * 100) + '%</span>'; }).join('') + '</div>';
  }

  /* ---------- 목표 페이스 ---------- */
  function itemDate(it) { return (it.b || it.r || it.p || {}).date || ''; }
  function paceCard(sm, goal) {
    var t = today(), days = Number(monthEnd(t).slice(8)), dnum = Number(t.slice(8)), left = days - dnum + 1;
    var remain = goal - sm.net;
    var earned = sm.rv.items.reduce(function (m, it) { return m + (itemDate(it) <= t ? it.amount : 0); }, 0);
    var projRev = Math.max(sm.total, earned / dnum * days);
    var projNet = Math.round(projRev - sm.expTotal - (projRev - sm.total) * (sm.total ? (sm.feeTotal + sm.shootShare) / sm.total : 0));
    var gp = Math.max(0, Math.min(100, sm.net / goal * 100)), mp = dnum / days * 100;
    var bar = function (label, pct, color) {
      return '<div style="display:flex;align-items:center;gap:10px"><span class="k" style="width:76px;font-size:12px;color:var(--sub)">' + label + '</span>' +
        '<div class="stack" style="flex:1"><span style="width:' + pct.toFixed(1) + '%;background:' + color + '"></span></div>' +
        '<span style="width:38px;text-align:right;font-size:12px;color:var(--sub)">' + Math.round(pct) + '%</span></div>';
    };
    return '<section class="card" aria-label="목표 페이스"><div class="lt-text"><span class="total-label">' + (remain > 0 ? '목표까지' : '목표 달성') + '</span>' +
      '<span class="total-num" style="font-size:28px;line-height:34px">' + (remain > 0 ? won(remain) + '<small>원 남음</small>' : '+' + won(-remain) + '<small>원 초과</small>') + '</span>' +
      (remain > 0 ? '<span class="section-f" style="padding:0">남은 ' + left + '일 · 하루 ' + won(remain / left) + '원씩 필요</span>' : '') + '</div>' +
      bar('목표 달성', gp, 'var(--green)') + bar('한 달 경과', mp, 'var(--chev)') +
      '<div class="hr"></div><div class="pair"><div><span class="k">지금 속도면 월말 순이익</span><span class="n ' + (projNet >= goal ? 'pos' : '') + '">약 ' + won(Math.round(projNet / 10000) * 10000) + '원</span></div>' +
      '<div><span class="k">목표 대비</span><span class="n ' + (projNet >= goal ? 'pos' : 'neg') + '">' + (projNet >= goal ? '+' : '−') + won(Math.round(Math.abs(projNet - goal) / 10000) * 10000) + '원</span></div></div></section>';
  }

  /* ---------- 분석 ---------- */
  function heatData() {
    var now = Date.now(), fromMs = now - 90 * DAY, grid = [], r, c;
    for (r = 0; r < 7; r++) { grid.push([]); for (c = 0; c < 9; c++) grid[r].push(0); }
    var seen = {}; // 같은 시간을 두 채널에서 세지 않도록 날짜·시각별로 한 번만
    var add = function (s, e) {
      if (s < fromMs || s > now) return;
      for (var t = s; t < e && t < s + 3 * DAY; t += 3600000) {
        var d = new Date(t + 9 * 3600000), hr = d.getUTCHours();
        if (hr < 6 || seen[t]) continue;
        seen[t] = 1;
        grid[(d.getUTCDay() + 6) % 7][Math.floor((hr - 6) / 2)]++;
      }
    };
    var n = 0;
    (S.data.bookings || []).forEach(function (b) { if (b.channel === 'site' && b.status === 'confirmed') { add(b.start, b.end); n++; } });
    (S.data.platform || []).forEach(function (p) {
      if (/취소/.test(p.status) || !p.time) return;
      var any = false;
      String(p.time).split(',').forEach(function (seg) {
        var m = seg.match(/^\s*(\d{1,2})\s*~\s*(\d{1,2})/); if (!m) return;
        var s = Date.parse(p.date + 'T00:00:00+09:00') + Number(m[1]) * 3600000, hrs = Number(m[2]) - Number(m[1]); if (hrs <= 0) hrs += 24;
        add(s, s + hrs * 3600000); any = true;
      });
      if (any) n++;
    });
    return { grid: grid, n: n };
  }
  function heatSection() {
    var hd = heatData(), g = hd.grid, max = 0, best = null, r, c;
    for (r = 0; r < 7; r++) for (c = 0; c < 9; c++) if (g[r][c] > max) { max = g[r][c]; best = [r, c]; }
    var names = ['월', '화', '수', '목', '금', '토', '일'];
    var h = '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">예약 히트맵 · 최근 90일</h2><div class="card" style="gap:6px">';
    if (!max) return h + '<span class="section-f" style="padding:0">아직 표시할 예약이 없습니다.</span></div></section>';
    h += '<div class="heat"><span></span>' + [6, 8, 10, 12, 14, 16, 18, 20, 22].map(function (x) { return '<span class="hh">' + x + '</span>'; }).join('');
    for (r = 0; r < 7; r++) {
      h += '<span class="hd">' + names[r] + '</span>';
      for (c = 0; c < 9; c++) h += '<i title="' + names[r] + ' ' + (6 + c * 2) + '시 · ' + g[r][c] + '시간" style="opacity:' + (g[r][c] ? (0.18 + 0.82 * g[r][c] / max).toFixed(2) : 0.07) + ';background:' + (g[r][c] ? 'var(--blue)' : 'var(--faint)') + '"></i>';
    }
    h += '</div>';
    var dayTot = g.map(function (row) { return row.reduce(function (a, x) { return a + x; }, 0); });
    var quiet = dayTot.indexOf(Math.min.apply(null, dayTot)), busy = dayTot.indexOf(Math.max.apply(null, dayTot));
    h += '<div class="hr" style="margin-top:6px"></div><div class="pair"><div><span class="k">가장 붐비는 시간</span><span class="n">' + names[best[0]] + ' ' + (6 + best[1] * 2) + '~' + (8 + best[1] * 2) + '시</span></div>' +
      '<div><span class="k">붐비는 요일 · 한가한 요일</span><span class="n">' + names[busy] + ' · ' + names[quiet] + '</span></div></div></div>' +
      '<p class="section-f">진할수록 예약이 많이 찬 시간입니다. 사이트·스페이스클라우드·아워플레이스 예약 ' + hd.n + '건(아워플레이스는 날짜 단위) 기준입니다.</p></section>';
    return h;
  }
  function channelSection(sm, pr) {
    var rows = { site: { n: 0, g: 0, f: 0 }, SC: { n: 0, g: 0, f: 0 }, HP: { n: 0, g: 0, f: 0 } };
    sm.rv.items.forEach(function (it) {
      var x = rows[it.channel]; if (!x || it.sector !== 'rental') return;
      x.n++; x.g += it.amount; x.f += (it.p && it.p.fee) || 0;
    });
    var h = '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">채널별 실수령 · ' + esc(pr.label) + '</h2><div class="list">';
    ['site', 'SC', 'HP'].forEach(function (k) {
      var x = rows[k];
      h += '<div class="row" style="--inset:32px"><span class="bar-mark" style="background:' + CH[k].color + '"></span><span class="grow"><span class="t">' + CH[k].name + '</span>' +
        '<span class="s">' + x.n + (k === 'HP' ? '일' : '건') + ' · 결제 ' + won(x.g) + ' · 수수료 ' + won(x.f) + (x.n ? ' · ' + (k === 'HP' ? '하루' : '건당') + ' ' + won((x.g - x.f) / x.n) : '') + '</span></span>' +
        '<span class="v strong">' + won(x.g - x.f) + '</span></div>';
    });
    return h + '</div><p class="section-f">오른쪽 금액이 수수료를 뺀 실수령입니다. 아워플레이스는 날짜별 합계로 받아서 건수 대신 날짜 수로 셉니다. 사이트 카드 결제 수수료는 포함하지 않았습니다.</p></section>';
  }
  function adEffSection() {
    var ads = S.data.ads || [];
    var h = '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">광고 효율</h2>';
    if (!ads.length) return h + '<div class="list"><div class="row"><span class="grow"><span class="s">광고 기록이 쌓이면 표시됩니다.</span></span></div></div></section>';
    var fx = (S.data.settings && S.data.settings.fx) || 1360, first = ads[0].date;
    var usdSum = ads.reduce(function (m, a) { return m + a.spend; }, 0), visits = ads.reduce(function (m, a) { return m + a.visits; }, 0);
    var fromMs = Date.parse(first + 'T00:00:00+09:00');
    var booked = (S.data.bookings || []).filter(function (b) { return b.channel === 'site' && b.status !== 'cancelled' && b.created && b.created >= fromMs; });
    var bookedSum = booked.reduce(function (m, b) { return m + (b.price || 0); }, 0);
    h += '<div class="list">' + kvRow('광고비 (' + mdShort(first) + '부터)', usd(usdSum) + ' · 약 ' + won(usdSum * fx) + '원') +
      kvRow('프로필 방문', won(visits) + '회' + (visits ? ' · 방문당 ' + won(usdSum * fx / visits) + '원' : '')) +
      kvRow('같은 기간 사이트 신규 예약', booked.length + '건 · ' + won(bookedSum) + '원') +
      kvRow('예약 1건당 광고비', booked.length ? won(usdSum * fx / booked.length) + '원' : '-') + '</div>' +
      '<p class="section-f">광고를 기록하기 시작한 날 이후에 접수된 사이트 예약을 센 것입니다. 광고를 보고 온 예약인지까지는 구분하지 못하니 흐름만 참고해 주세요.</p></section>';
    return h;
  }
  function regularsSection() {
    var by = {};
    (S.data.bookings || []).forEach(function (b) {
      if (b.channel !== 'site' || b.status === 'cancelled') return;
      var ph = String(b.phone || '').replace(/\D/g, ''); if (ph.length < 9) return;
      var x = by[ph] = by[ph] || { name: b.name, n: 0, sum: 0, last: '', key: '' };
      x.n++; if (b.status === 'confirmed') x.sum += b.price || 0;
      if (b.date > x.last) { x.last = b.date; x.key = b.key; x.name = b.name; }
    });
    var list = Object.keys(by).map(function (k) { return by[k]; }).filter(function (x) { return x.n >= 2; }).sort(function (a, b) { return b.n - a.n || b.sum - a.sum; });
    var h = '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">단골 고객 · 올해 사이트 예약 2회 이상</h2><div class="list">';
    if (!list.length) h += '<div class="row"><span class="grow"><span class="s">아직 두 번 이상 예약한 고객이 없습니다.</span></span></div>';
    list.slice(0, 20).forEach(function (x) {
      h += '<a class="row" href="#/booking/' + encodeURIComponent(x.key) + '"><span class="grow"><span class="t">' + esc(x.name) + '</span><span class="s">' + x.n + '회 · 최근 ' + esc(mdShort(x.last)) + '</span></span>' +
        '<span class="v strong">' + won(x.sum) + '</span>' + CHEV + '</a>';
    });
    return h + '</div><p class="section-f">같은 전화번호로 예약한 횟수와 확정된 금액 합계입니다. 누르면 가장 최근 예약이 열립니다.</p></section>';
  }
  function shootSection(sm, pr) {
    var rate = (S.data.settings && S.data.settings.shootPartner) || 0.6, tot = sm.bySector.shoot || 0;
    return '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">촬영 정산 · ' + esc(pr.label) + '</h2><div class="list">' +
      kvRow('촬영 매출 (' + (sm.counts.shoot || 0) + '건)', won(tot) + '원') + kvRow('작가 몫 ' + Math.round(rate * 100) + '%', won(tot * rate) + '원') + kvRow('내 몫 ' + Math.round((1 - rate) * 100) + '%', won(tot - Math.round(tot * rate)) + '원') +
      '</div><p class="section-f">프로필·룩북 촬영 매출을 매출 기준으로 나눕니다. 작가 몫은 지출의 "자동 계산"에도 들어가 순이익에서 빠집니다.</p></section>';
  }
  function insightsScreen() {
    var pr = periodRange(S.period), sm = summarize(pr);
    var back = '<nav class="navbar"><button class="back" data-act="back-home">' + svgIcon('<path d="M10 2L2 10l8 8"/>').replace('viewBox="0 0 24 24"', 'viewBox="0 0 12 20"') + '요약</button><span class="title">분석</span><span></span></nav>';
    return '<main class="screen no-tab">' + back + heatSection() + periodSeg() + channelSection(sm, pr) + shootSection(sm, pr) + adEffSection() + regularsSection() + errorLine() + '</main>';
  }

  /* ---------- 광고 ---------- */
  function usd(n) { return '$' + (Number(n) || 0).toFixed(2); }
  function adBadge(st) {
    var cls = /거부|오류|중단|꺼짐|일시/.test(st) ? 'orange' : /게재|활성|진행/.test(st) ? 'green' : 'gray';
    return '<span class="badge ' + cls + '">' + esc(st || '상태 없음') + '</span>';
  }
  function adCard() {
    var ads = (S.data && S.data.ads) || [];
    var h = '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">광고 · 인스타그램</h2>';
    if (!ads.length) return h + '<div class="list"><div class="row"><span class="grow"><span class="s">광고 리포트가 돌면 여기에 오늘 현황이 표시됩니다.</span></span></div></div></section>';
    var a = ads[ads.length - 1];
    var rel = relDay(a.date);
    h += '<button class="card ad-card" data-act="ads" style="border:0;text-align:left;width:100%">' +
      '<div class="total-row"><div class="lt-text"><span class="total-label">' + (rel || mdShort(a.date)) + ' 지출</span>' +
      '<span class="total-num" style="font-size:28px;line-height:34px">' + usd(a.spend) + '</span></div>' + adBadge(a.status) + '</div>' +
      '<div class="pair" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div><span class="k">프로필 방문</span><span class="n">' + won(a.visits) + '</span></div>' +
      '<div><span class="k">방문당</span><span class="n">' + (a.visits ? usd(a.spend / a.visits) : '-') + '</span></div>' +
      '<div><span class="k">도달</span><span class="n">' + won(a.reach) + '</span></div></div></button>';
    h += '<p class="section-f">' + (a.balance != null ? '충전 잔액 ' + usd(a.balance) + ' · ' : '') + (a.at ? mdShort(kstDate(a.at)) + ' ' + hm(a.at) + ' 기준' : '') + ' · 2시간마다 갱신</p></section>';
    return h;
  }
  function adsSheet() {
    var ads = ((S.data && S.data.ads) || []).slice().reverse();
    var tot = ads.reduce(function (m, a) { m.spend += a.spend; m.visits += a.visits; return m; }, { spend: 0, visits: 0 });
    openSheet('<div class="sheet-head"><span></span><span class="title">광고 현황</span><button class="r" data-act="sheet-close">완료</button></div>' +
      '<div class="list">' + kvRow('기록된 기간 지출', usd(tot.spend)) + kvRow('프로필 방문', won(tot.visits) + '회') + kvRow('방문당 비용', tot.visits ? usd(tot.spend / tot.visits) : '-') + '</div>' +
      '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">날짜별</h2><div class="list">' +
      ads.map(function (a) {
        return '<div class="row"><span class="grow"><span class="t" style="font-size:15px">' + esc(md(a.date)) + '</span>' +
          '<span class="s">방문 ' + won(a.visits) + ' · 방문당 ' + (a.visits ? usd(a.spend / a.visits) : '-') + ' · 도달 ' + won(a.reach) + '</span></span>' +
          '<span class="v strong">' + usd(a.spend) + '</span></div>';
      }).join('') + '</div></section>');
  }

  function homeScreen() {
    var pr = periodRange(S.period);
    var sm = summarize(pr);
    var goal = (S.data.settings && S.data.settings.goal) || 0;
    var goalTotal = goal * pr.months;
    var pct = goalTotal ? sm.net / goalTotal : 0;
    var h = '<main class="screen">' + header(md(today()), '요약', '<button class="circle-btn" data-act="settings" aria-label="설정">' + svgIcon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>') + '</button>' +
      '<button class="circle-btn" data-act="add-expense" aria-label="지출 추가">' + svgIcon('<path d="M12 5v14M5 12h14"/>') + '</button>');
    h += todoSection();
    h += periodSeg();
    h += '<section class="card" aria-label="매출 요약"><div class="total-row"><div class="lt-text"><span class="total-label">' + esc(pr.label) + ' 총 매출</span>' +
      '<span class="total-num">' + won(sm.total) + '<small>원</small></span>' +
      '<span class="section-f" style="padding:0">' + (goal ? '순이익 목표 ' + won(goalTotal) + '원' : '목표는 설정에서 정할 수 있습니다') + '</span></div>' +
      (goal ? '<div class="ring">' + ringSvg(pct) + '<div class="c"><b>' + Math.round(pct * 100) + '%</b><span>목표</span></div></div>' : '') + '</div>' +
      stackBar(sm) + '<div class="hr"></div><div class="pair"><div><span class="k">지출</span><span class="n">' + won(sm.expTotal) + '원</span></div>' +
      '<div><span class="k">순이익</span><span class="n ' + (sm.net >= 0 ? 'pos' : 'neg') + '">' + won(sm.net) + '원</span></div></div></section>';

    // 섹터
    var ch = sm.byChannel;
    var rentalSub = ['site', 'SC', 'HP'].map(function (k) { return CH[k].short + ' ' + won(ch[k] || 0); }).join(' · ');
    h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">섹터</h2><div class="list">' +
      sectorRow('rental', SECTORS.rental.name, rentalSub, sm.bySector.rental || 0) +
      sectorRow('shoot', SECTORS.shoot.name, (sm.counts.shoot || 0) + '건', sm.bySector.shoot || 0) +
      sectorRow('furniture', SECTORS.furniture.name, '', sm.bySector.furniture || 0, !(sm.bySector.furniture) ? '준비 중' : null) +
      (sm.bySector.other ? sectorRow('other', '기타', (sm.counts.other || 0) + '건', sm.bySector.other) : '') +
      '</div>';
    var warn = [];
    if (sm.rv.unpaid.length) warn.push('입금 확인 안 된 사이트 예약 ' + sm.rv.unpaid.length + '건');
    if (warn.length) h += '<a class="section-f" href="#/revenue" style="color:var(--orange-text)">' + esc(warn.join(' · ')) + ' ›</a>';
    h += '</section>';
    h += '<div class="list"><a class="row" href="#/insights" style="--inset:58px"><span class="icon-sq" style="background:var(--indigo)">' + svgIcon('<path d="M4 19V5M4 19h16M8 15l3-4 3 2 4-6"/>') + '</span>' +
      '<span class="grow"><span class="t">분석</span><span class="s">예약 히트맵 · 채널 비교 · 광고 효율 · 단골 · 촬영 정산</span></span>' + CHEV + '</a>' +
      '<a class="row" href="#/tax" style="--inset:58px"><span class="icon-sq" style="background:var(--teal)">' + svgIcon('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>') + '</span>' +
      '<span class="grow"><span class="t">세금 정리</span><span class="s">분기별 부가세 · 증빙 발행 · 수수료</span></span>' + CHEV + '</a></div>';
    h += adCard();

    // 오늘 · 내일
    var t = today();
    [[t, '오늘'], [addDays(t, 1), '내일']].forEach(function (pair) {
      var list = S.data.bookings.filter(function (b) { return b.date === pair[0] && b.status !== 'cancelled' && b.status !== 'other'; });
      if (!list.length) return;
      h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">' + pair[1] + ' · ' + esc(md(pair[0])) + '</h2><div class="list">' +
        list.map(function (b) { return bookingRow(b, true); }).join('') + '</div></section>';
    });
    h += errorLine() + '</main>';
    return h;
  }

  function sectorRow(key, name, sub, amount, valueText) {
    var s = SECTORS[key];
    return '<a class="row" href="#/revenue" style="--inset:58px"><span class="icon-sq" style="background:' + s.color + '">' + svgIcon(s.icon) + '</span>' +
      '<span class="grow"><span class="t">' + esc(name) + '</span>' + (sub ? '<span class="s">' + esc(sub) + '</span>' : '') + '</span>' +
      '<span class="v ' + (valueText ? '' : 'strong') + '">' + (valueText ? esc(valueText) : won(amount)) + '</span>' + CHEV + '</a>';
  }

  function statusBadge(b) {
    if (b.status === 'cancelled') return '<span class="badge gray">취소</span>';
    if (b.channel === 'SC' || b.channel === 'HP') {
      if (b.sms && b.date === addDays(today(), 1) && !b.smsSent.dayBefore) return '<span class="badge orange">전날 문자</span>';
      return '<span class="badge blue">' + CH[b.channel].short + '</span>';
    }
    if (b.channel === 'site') {
      if (b.status === 'pending') return '<span class="badge orange">' + (b.pay === '카드' ? '결제 대기' : '입금 대기') + '</span>';
      var t = today();
      if (b.date === addDays(t, 1) && !b.smsSent.dayBefore) return '<span class="badge orange">전날 문자</span>';
      return '<span class="badge green">확정</span>';
    }
    return '<span class="badge gray">일정</span>';
  }

  function bookingTitle(b) {
    if (b.channel === 'site') return b.name + ' · ' + b.typeLabel + (b.guests ? ' ' + b.guests : '');
    if (b.name) return b.name + ' · ' + (b.title || '예약');
    return b.title || '예약';
  }

  function bookingRow(b, compact) {
    return '<a class="row" href="#/booking/' + encodeURIComponent(b.key) + '" style="--inset:32px">' +
      '<span class="bar-mark" style="background:' + (CH[b.channel] || CH.cal).color + '"></span>' +
      '<span class="grow"><span class="t b" style="font-size:15px">' + esc(timeRange(b)) + '</span>' +
      '<span class="s">' + esc(bookingTitle(b)) + ' · ' + esc((CH[b.channel] || CH.cal).short) + '</span></span>' +
      statusBadge(b) + (compact ? '' : CHEV) + '</a>';
  }

  function bookingsScreen() {
    var t = today();
    var view = S.bookingsView;
    var segH = '<div class="seg" role="group" aria-label="보기">' + [['upcoming', '예정'], ['free', '빈 시간'], ['cal', '달력'], ['past', '지난 예약']].map(function (o) {
      return '<button data-act="bview" data-v="' + o[0] + '" aria-pressed="' + (view === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>';
    if (view === 'free' || view === 'cal') {
      return '<main class="screen">' + header('사이트 · 스페이스클라우드 · 아워플레이스', '예약') + segH + (view === 'free' ? freeView() : calView()) + errorLine() + '</main>';
    }
    var up = S.bookingsView === 'upcoming';
    var list = S.data.bookings.filter(function (b) {
      if (b.status === 'other' && b.channel === 'cal') return false;
      return up ? b.date >= t : (b.date < t && b.date >= monthStart(addDays(monthStart(t), -1)));
    });
    if (!up) list = list.slice().reverse();
    var h = '<main class="screen">' + header('사이트 · 스페이스클라우드 · 아워플레이스', '예약');
    h += segH;
    if (!list.length) h += '<div class="empty">' + (up ? '예정된 예약이 없습니다.' : '지난 예약이 없습니다.') + '</div>';
    var groups = {};
    list.forEach(function (b) { (groups[b.date] = groups[b.date] || []).push(b); });
    Object.keys(groups).sort(function (a, b) { return up ? (a < b ? -1 : 1) : (a < b ? 1 : -1); }).forEach(function (d) {
      var rel = relDay(d);
      h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">' + (rel ? rel + ' · ' : '') + esc(md(d)) + '</h2><div class="list">' +
        groups[d].map(function (b) { return bookingRow(b); }).join('') + '</div></section>';
    });
    h += errorLine() + '</main>';
    return h;
  }

  /* ---------- 빈 시간 (앞으로 2주) · 달력 ---------- */
  function dayBookings(d) {
    var a = Date.parse(d + 'T00:00:00+09:00'), z = a + DAY;
    return S.data.bookings.filter(function (b) { return b.status !== 'cancelled' && b.status !== 'other' && b.start < z && b.end > a; });
  }
  /** 지난 스클·아워 예약은 일정이 남아 있지 않아, 읽어 온 결제 기록으로 달력에 표시 */
  function dayPlatform(d, bs) {
    return (S.data.platform || []).filter(function (p) {
      return p.date === d && !/취소/.test(p.status) && !bs.some(function (b) { return b.channel === p.channel; });
    });
  }
  function freeView() {
    var t = today(), h = '<p class="section-f">06시부터 24시까지입니다. 색이 칠해진 곳이 예약된 시간이고, 주황색은 아직 입금 전이라 사이트에서 막히지 않은 시간입니다.</p>';
    var last = monthEnd(addDays(monthEnd(t), 1)), curM = '';
    for (var i = 0; addDays(t, i) <= last; i++) {
      var d = addDays(t, i), a = Date.parse(d + 'T06:00:00+09:00'), z = a + 18 * 3600000, bs = dayBookings(d), busy = [];
      var segs = bs.map(function (b) {
        var s = Math.max(b.start, a), e = Math.min(b.end, z); if (e <= s) return '';
        if (b.status !== 'pending') busy.push([s, e]);
        return '<i style="left:' + ((s - a) / (z - a) * 100).toFixed(2) + '%;width:' + ((e - s) / (z - a) * 100).toFixed(2) + '%;background:' + (b.status === 'pending' ? 'var(--orange)' : (CH[b.channel] || CH.cal).color) + '"></i>';
      }).join('');
      busy.sort(function (x, y) { return x[0] - y[0]; });
      var free = [], cur = a;
      busy.forEach(function (x) { if (x[0] > cur) free.push([cur, x[0]]); cur = Math.max(cur, x[1]); });
      if (cur < z) free.push([cur, z]);
      var hh = function (ms) { var v = hm(ms).slice(0, 2); return ms === z ? '24' : v; };
      var txt = !busy.length ? '종일 비어 있음' : !free.length ? '빈 시간 없음' : '빈 시간 ' + free.map(function (f) { return hh(f[0]) + '–' + hh(f[1]) + '시'; }).join(', ');
      var dw = dowOf(d);
      if (d.slice(0, 7) !== curM) {
        h += (curM ? '</div>' : '') + '<h2 class="section-h" style="margin:0;font-weight:400">' + Number(d.slice(5, 7)) + '월</h2><div class="list">';
        curM = d.slice(0, 7);
      }
      h += '<div class="row free-row"><span class="fd' + (dw === 0 ? ' sun' : dw === 6 ? ' sat' : '') + '"><b>' + Number(d.slice(8)) + '</b>' + DOW[dw] + '</span>' +
        '<span class="grow"><span class="freebar">' + segs + '</span><span class="s">' + (i === 0 ? '오늘 · ' : i === 1 ? '내일 · ' : '') + txt + '</span></span></div>';
    }
    h += '</div><div class="legend" style="padding:0 16px"><span><i style="background:var(--blue)"></i>사이트</span><span><i style="background:var(--indigo)"></i>스클</span><span><i style="background:var(--teal)"></i>아워</span><span><i style="background:var(--orange)"></i>입금 전</span></div>';
    return h;
  }
  function calView() {
    var t = today(), ms = S.calMonth || monthStart(t), me = monthEnd(ms), first = dowOf(ms), days = Number(me.slice(8));
    var h = '<div class="cal-head"><button class="circle-btn" data-act="cal-nav" data-v="-1" aria-label="이전 달">' + svgIcon('<path d="M15 5l-7 7 7 7"/>') + '</button>' +
      '<b>' + ms.slice(0, 4) + '년 ' + Number(ms.slice(5, 7)) + '월</b>' +
      '<button class="circle-btn" data-act="cal-nav" data-v="1" aria-label="다음 달">' + svgIcon('<path d="M9 5l7 7-7 7"/>') + '</button></div>';
    h += '<div class="card" style="padding:10px 8px"><div class="calgrid">' + DOW.map(function (x, i) { return '<span class="cw' + (i === 0 ? ' sun' : i === 6 ? ' sat' : '') + '">' + x + '</span>'; }).join('');
    for (var i = 0; i < first; i++) h += '<span></span>';
    for (var n = 1; n <= days; n++) {
      var d = ms.slice(0, 8) + pad(n), bs = dayBookings(d);
      var dots = bs.map(function (b) { return b.status === 'pending' ? 'var(--orange)' : (CH[b.channel] || CH.cal).color; }).concat(dayPlatform(d, bs).map(function (p) { return CH[p.channel].color; }));
      h += '<button class="cd' + (d === t ? ' today' : '') + (d === S.calDay ? ' sel' : '') + '" data-act="cal-day" data-v="' + d + '"><b>' + n + '</b><span class="cdots">' +
        dots.slice(0, 4).map(function (c) { return '<i style="background:' + c + '"></i>'; }).join('') + '</span></button>';
    }
    h += '</div></div>';
    var sel = S.calDay && S.calDay.slice(0, 7) === ms.slice(0, 7) ? S.calDay : (t.slice(0, 7) === ms.slice(0, 7) ? t : null);
    if (sel) {
      var list = dayBookings(sel), plist = dayPlatform(sel, list);
      h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">' + esc(md(sel)) + '</h2><div class="list">' +
        list.map(function (b) { return bookingRow(b); }).join('') +
        plist.map(function (p) {
          return '<div class="row" style="--inset:32px"><span class="bar-mark" style="background:' + CH[p.channel].color + '"></span><span class="grow"><span class="t b" style="font-size:15px">' +
            esc(p.time ? String(p.time).split(',').map(function (x) { return x.replace('~', '–') + '시'; }).join(', ') : CH[p.channel].name) + '</span><span class="s">' + CH[p.channel].name + ' · 결제 ' + won(p.gross) + '원</span></span>' +
            '<span class="badge blue">' + CH[p.channel].short + '</span></div>';
        }).join('') +
        (list.length || plist.length ? '' : '<div class="row"><span class="grow"><span class="s">예약이 없습니다.</span></span></div>') + '</div></section>';
    }
    return h;
  }

  /* ---------- 고객 메모 ---------- */
  function noteKey(b) {
    var ph = String(b.phone || '').replace(/\D/g, '');
    return ph.length >= 9 && ph.length <= 12 ? 'p:' + ph : 'b:' + b.key;
  }
  function noteSection(b) {
    var k = noteKey(b), txt = (S.data.notes || {})[k] || '';
    return '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">메모 · 나만 보는 메모</h2><div class="list"><div class="field" style="align-items:flex-start">' +
      '<textarea id="note-in" rows="3" aria-label="메모" placeholder="예: 배경지 추가 요청, 다음 예약 때 할인 약속">' + esc(txt) + '</textarea></div></div>' +
      '<button class="btn tinted" data-act="note-save" data-key="' + esc(b.key) + '">메모 저장</button>' +
      (k.charAt(0) === 'p' ? '<p class="section-f">전화번호 기준으로 저장돼서, 같은 고객이 다시 예약하면 이 메모가 그대로 보입니다.</p>' : '') + '</section>';
  }

  /* ---------- 세금 정리 (분기) ---------- */
  function taxScreen() {
    var t = today(), y = Number(t.slice(0, 4)), q = Math.floor((Number(t.slice(5, 7)) - 1) / 3) + (S.taxQ || 0);
    while (q < 0) { q += 4; y--; }
    var from = y + '-' + pad(q * 3 + 1) + '-01', to = monthEnd(y + '-' + pad(q * 3 + 3) + '-01');
    var pr = { from: from, to: to, label: y + '년 ' + (q + 1) + '분기', months: 3 }, sm = summarize(pr);
    var site = { n: 0, sum: 0, supply: 0, vat: 0, card: 0, cardN: 0, tax: 0, taxN: 0, cash: 0, cashN: 0, none: 0, noneN: 0 };
    sm.rv.items.forEach(function (it) {
      var b = it.b; if (it.channel !== 'site' || !b) return;
      site.n++; site.sum += b.price || 0; site.supply += b.vat ? (b.supply || 0) : 0; site.vat += b.vat || 0;
      if (b.pay === '카드') { site.card += b.price; site.cardN++; }
      else if (/세금계산서 발행/.test(b.receipt || '')) { site.tax += b.price; site.taxN++; }
      else if (/^현금영수증 \d/.test(b.receipt || '')) { site.cash += b.price; site.cashN++; }
      else { site.none += b.price; site.noneN++; }
    });
    var byCat = {};
    sm.exp.forEach(function (x) { byCat[x.category] = (byCat[x.category] || 0) + x.amount; });
    var back = '<nav class="navbar"><button class="back" data-act="back-home">' + svgIcon('<path d="M10 2L2 10l8 8"/>').replace('viewBox="0 0 24 24"', 'viewBox="0 0 12 20"') + '요약</button><span class="title">세금 정리</span><span></span></nav>';
    var h = '<main class="screen no-tab">' + back +
      '<div class="cal-head"><button class="circle-btn" data-act="tax-nav" data-v="-1" aria-label="이전 분기">' + svgIcon('<path d="M15 5l-7 7 7 7"/>') + '</button><b>' + pr.label + '</b>' +
      '<button class="circle-btn" data-act="tax-nav" data-v="1" aria-label="다음 분기"' + ((S.taxQ || 0) >= 0 ? ' disabled style="opacity:.3"' : '') + '>' + svgIcon('<path d="M9 5l7 7-7 7"/>') + '</button></div>';
    h += '<section class="card"><span class="total-label">' + mdShort(from) + ' ~ ' + mdShort(to) + ' 매출</span><span class="total-num">' + won(sm.total) + '<small>원</small></span>' +
      '<div class="pair"><div><span class="k">부가세 포함으로 볼 때 세액 (1/11)</span><span class="n">약 ' + won(sm.total / 11) + '원</span></div><div><span class="k">공급가액 (10/11)</span><span class="n">약 ' + won(sm.total * 10 / 11) + '원</span></div></div></section>';
    h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">사이트 예약 · ' + site.n + '건 ' + won(site.sum) + '원</h2><div class="list">' +
      kvRow('카드 결제 (' + site.cardN + '건)', won(site.card) + '원') + kvRow('세금계산서 발행 (' + site.taxN + '건)', won(site.tax) + '원') +
      kvRow('현금영수증 발행 (' + site.cashN + '건)', won(site.cash) + '원') + kvRow('증빙 없음 (' + site.noneN + '건)', won(site.none) + '원') +
      kvRow('부가세를 따로 받은 예약', '공급 ' + won(site.supply) + ' · 세액 ' + won(site.vat)) + '</div></section>';
    h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">플랫폼 · 기타</h2><div class="list">' +
      kvRow('스페이스클라우드 결제', won(sm.byChannel.SC || 0) + '원') + kvRow('아워플레이스 결제', won(sm.byChannel.HP || 0) + '원') +
      kvRow('플랫폼 수수료', won(sm.feeTotal) + '원') + kvRow('직접 입력 매출', won(sm.rv.items.reduce(function (m, it) { return m + (it.channel === 'manual' ? it.amount : 0); }, 0)) + '원') + '</div></section>';
    h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">지출 · ' + won(sm.expTotal) + '원</h2><div class="list">' +
      (Object.keys(byCat).length || sm.feeTotal || sm.adTotal || sm.shootShare ? '' : '<div class="row"><span class="grow"><span class="s">이 분기에 입력한 지출이 없습니다.</span></span></div>') +
      Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; }).map(function (c) { return kvRow(c, won(byCat[c]) + '원'); }).join('') +
      (sm.feeTotal ? kvRow('플랫폼 수수료 (자동)', won(sm.feeTotal) + '원') : '') + (sm.adTotal ? kvRow('인스타그램 광고비 (자동)', won(sm.adTotal) + '원') : '') + (sm.shootShare ? kvRow('촬영 작가 정산 (자동)', won(sm.shootShare) + '원') : '') +
      '</div></section>';
    h += '<p class="section-f">신고 준비용으로 앱에 기록된 숫자를 모은 것입니다. 플랫폼 매출은 결제 금액 기준이고, 실제 신고 금액과 매입세액 공제는 홈택스 자료와 세무사 확인이 필요합니다.</p>' + errorLine() + '</main>';
    return h;
  }

  function findBooking(key) {
    return S.data && S.data.bookings.filter(function (b) { return b.key === key; })[0];
  }

  function smsHref(phone, text) {
    var n = String(phone || '').replace(/[^\d+]/g, '');
    var ios = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
    return 'sms:' + n + (ios ? '&' : '?') + 'body=' + encodeURIComponent(text);
  }

  /** 이 예약에서 지금 보낼 차례인 문자 (없으면 null) */
  function nextMsg(b) {
    if (!b.sms || b.status === 'cancelled') return null;
    var t0 = today();
    var un = function (k) { return b.sms[k] && !(b.smsSent || {})[k]; };
    if (b.date < t0 || b.end <= Date.now()) return null; // 이미 끝난 예약은 보낼 것이 없음
    if (b.status === 'pending') return un('guide') ? 'guide' : null;
    if (b.date <= addDays(t0, 1) && un('dayBefore')) return 'dayBefore';
    if (un('confirm') && (b.channel !== 'site' || b.smsSent.guide)) return 'confirm';
    return null;
  }
  /** 오늘 처리할 일 */
  function todoSection() {
    var t0 = today(), items = [];
    S.data.bookings.forEach(function (b) {
      if (b.status === 'cancelled' || b.status === 'other' || b.date < t0) return;
      var who = (b.name || b.title || '예약') + ' · ' + mdShort(b.date) + ' ' + timeRange(b);
      if (b.channel === 'site' && b.status === 'pending') {
        items.push({ t: (b.pay === '카드' ? '결제' : '입금') + ' 확인', s: who, b: b, c: 'var(--orange)' });
        if (nextMsg(b) === 'guide') items.push({ t: '예약 안내 문자 보내기', s: who, b: b, c: 'var(--blue)' });
        return;
      }
      var n = nextMsg(b);
      if (n === 'dayBefore') items.push({ t: '이용 전날 안내 ' + (b.phone ? '문자' : '메시지') + ' 보내기', s: who, b: b, c: 'var(--blue)' });
      else if (n === 'confirm' && b.channel === 'site') items.push({ t: '확정 문자 보내기', s: who, b: b, c: 'var(--blue)' });
    });
    var todo = (S.data.scTodo || []).length;
    if (!items.length && !todo) return '';
    var h = '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">할 일 · ' + (items.length + (todo ? 1 : 0)) + '건</h2><div class="list">';
    items.forEach(function (it) {
      h += '<a class="row" href="#/booking/' + encodeURIComponent(it.b.key) + '" style="--inset:46px"><span class="dot"><i style="background:' + it.c + '"></i></span>' +
        '<span class="grow"><span class="t">' + esc(it.t) + '</span><span class="s">' + esc(it.s) + '</span></span>' + CHEV + '</a>';
    });
    if (todo) h += '<a class="row" href="#/sync" style="--inset:46px"><span class="dot"><i class="gray"></i></span><span class="grow"><span class="t">스페이스클라우드에 막을 시간 ' + todo + '건</span><span class="s">매시 12분에 자동으로 처리됩니다</span></span>' + CHEV + '</a>';
    return h + '</div></section>';
  }

function smsSection(b) {
  var h = '';
  var order = ['guide', 'confirm', 'dayBefore'].filter(function (k) { return b.sms[k]; });
      // 보낼 차례: 입금 대기 → 예약 안내, 확정 → (앱에서 안내를 보낸 예약이면) 확정 문자, 이용 전날·당일 → 전날 안내.
      // 앱을 쓰기 전에 이미 처리한 예약에 "보낼 차례"가 잘못 뜨지 않도록, 지난 예약과 기록 없는 확정 건은 표시하지 않습니다.
      var next = nextMsg(b);
      h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">고객 문자</h2><div class="list">';
      order.forEach(function (k) {
    var sent = b.smsSent[k];
    var open = S.openMsg[b.key + k] != null ? S.openMsg[b.key + k] : k === next;
    var label = k === 'confirm' ? (b.channel !== 'site' ? '예약 확정 인사' : b.pay === '카드' ? '결제 확인' : '입금 확인') : MSG[k];
    h += '<button class="row" data-act="toggle-msg" data-k="' + esc(b.key + k) + '" aria-expanded="' + open + '" style="--inset:46px">' +
      (sent ? CHECK : '<span class="dot"><i class="' + (k === next ? '' : 'gray') + '"></i></span>') +
      '<span class="grow"><span class="t' + (k === next ? ' b' : '') + '">' + label + '</span></span>' +
      '<span class="v" style="font-size:15px;' + (!sent && k === next ? 'color:var(--orange-text)' : '') + '">' + (sent ? mdShort(kstDate(sent)) + ' 보냄' : k === next ? '보낼 차례' : '') + '</span></button>';
    if (open) {
      var text = b.sms[k];
      h += '<div class="msg-body' + (S.justOpened === b.key + k ? ' open-anim' : '') + '" style="padding:4px 16px 16px;display:flex;flex-direction:column;gap:12px">' +
        '<div class="bubble">' + esc(text) + '</div>' +
        (k === 'confirm' && b.sms.note ? '<div class="msg-note">' + esc(b.sms.note) + '</div>' : '') +
        (k === 'guide' && b.sms.note ? '<div class="msg-note">' + esc(b.sms.note) + '</div>' : '') +
        (k === 'dayBefore' ? '<div class="section-f" style="padding:0">이용 안내 이미지는 ' + (b.phone ? '문자 앱에서' : (CH[b.channel] || CH.cal).name + ' 메시지에서') + ' 함께 첨부해 주세요.</div>' : '') +
        (b.phone
          ? '<div class="btn-row"><button class="btn secondary" data-act="copy" data-key="' + esc(b.key) + '" data-kind="' + k + '">복사</button>' +
            '<a class="btn" data-act="sms" data-key="' + esc(b.key) + '" data-kind="' + k + '" href="' + esc(smsHref(b.phone, text)) + '">' +
            svgIcon('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/>') + '문자 앱으로 보내기</a></div>'
          : '<button class="btn" data-act="copy" data-key="' + esc(b.key) + '" data-kind="' + k + '">' +
            svgIcon('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.500 4h-7A2.5 2.5 0 0 0 4 6.500v7A2.5 2.5 0 0 0 6.500 16H8"/>') + '멘트 복사</button>') +
        '</div>';
    }
      });
      h += '</div></section>';
    return h;
  }

  function bookingScreen(key) {
    var b = findBooking(key);
    var back = '<nav class="navbar"><button class="back" data-act="back">' + svgIcon('<path d="M10 2L2 10l8 8"/>').replace('viewBox="0 0 24 24"', 'viewBox="0 0 12 20"') + '예약</button><span class="title">예약 상세</span><span></span></nav>';
    if (!b) return '<main class="screen no-tab">' + back + '<div class="empty">예약을 찾을 수 없습니다.</div></main>';
    var rel = relDay(b.date);
    var h = '<main class="screen no-tab">' + back;
    h += '<section style="display:flex;flex-direction:column;gap:4px;padding:0 4px"><span class="eyebrow">' + (rel ? rel + ' · ' : '') + esc(md(b.date)) + '</span>' +
      '<span style="font-size:30px;line-height:36px;font-weight:700;letter-spacing:-0.4px">' + esc(timeRange(b)) + '</span>' +
      '<div style="display:flex;gap:6px;margin-top:4px;flex-wrap:wrap"><span class="badge blue">' + esc((CH[b.channel] || CH.cal).name) + '</span>' + statusBadge(b) + '</div></section>';

    if (b.channel === 'site') {
      h += '<div class="list">';
      h += '<div class="row"><span class="grow"><span class="t">' + esc(b.name) + '</span><span class="s">' + esc(b.phone) + (b.cust === '사업자' ? ' · 사업자' : '') + '</span></span>' +
        '<a class="circle-btn" href="tel:' + esc(String(b.phone).replace(/[^\d+]/g, '')) + '" aria-label="전화" style="background:var(--blue-soft)">' + svgIcon('<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>') + '</a></div>';
      h += kvRow('종류', b.typeLabel + (b.guests ? ' · ' + b.guests : ''));
      h += kvRow('금액', won(b.price) + '원' + (b.vat ? ' (공급 ' + won(b.supply) + ' + 부가세 ' + won(b.vat) + ')' : '') + ' · ' + b.pay);
      if (b.receipt) h += kvRow('증빙', b.receipt);
      if (b.purpose) h += kvRow('내용', b.purpose);
      if (b.car) h += kvRow('차량', b.car);
      if (b.memo) h += kvRow('요청사항', b.memo);
      h += kvRow('예약번호', b.id);
      h += '</div>';

      if (b.status === 'pending') {
        h += '<button class="btn green" data-act="confirm" data-key="' + esc(b.key) + '">' + svgIcon('<path d="M5 12.5l4.5 4.5L19 7.5"/>') + (b.pay === '카드' ? '결제 확인 · 예약 확정' : '입금 확인 · 예약 확정') + '</button>';
      }

      if (b.sms) {
        h += smsSection(b);
      } else if (b.smsError) {
        h += '<div class="section-f">문자 양식을 만들지 못했습니다: ' + esc(b.smsError) + '</div>';
      }

      if (b.status === 'confirmed') h += '<button class="btn danger" data-act="unconfirm" data-key="' + esc(b.key) + '">확정 취소 (입금 대기로 되돌리기)</button>';
      if (b.status !== 'cancelled') h += '<button class="btn danger" data-act="cancel" data-key="' + esc(b.key) + '">예약 취소</button>';
    } else {
      if (b.channel === 'SC' || b.channel === 'HP') {
        var pm = (S.data.platform || []).filter(function (p) { return p.channel === b.channel && p.date === b.date && !/취소/.test(p.status); });
        h += '<div class="list">' + kvRow('내용', b.title || '-') +
          kvRow('결제 금액', b.price ? won(b.price) + '원' : pm.length === 1 ? won(pm[0].gross) + '원 (수수료 ' + won(pm[0].fee) + '원)' : pm.length ? '매출 탭에서 확인' : '아직 수집 전이거나 직접 막아둔 시간') + '</div>';
        if (b.phone) {
          h += '<div class="list"><div class="row"><span class="grow"><span class="t">' + esc(b.name || '예약자') + '</span><span class="s">' + esc(b.phone) + '</span></span>' +
            '<a class="circle-btn" href="tel:' + esc(String(b.phone).replace(/[^\d+]/g, '')) + '" aria-label="전화" style="background:var(--blue-soft)">' + svgIcon('<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>') + '</a></div></div>';
          if (b.sms) h += smsSection(b);
          h += '<div class="section-f">결제는 ' + CH[b.channel].name + '에서 끝난 예약입니다.</div>';
        } else {
          if (b.sms) h += smsSection(b);
          h += '<div class="section-f">' + CH[b.channel].name + ' 일정입니다.' + (b.channel === 'HP' ? ' 아워플레이스는 게스트 전화번호를 주지 않아서, 멘트를 복사해 아워플레이스 메시지로 직접 보내시면 됩니다.' : ' 연락처는 다음 동기화 때 가져옵니다. 직접 막아둔 시간이면 연락처가 없습니다.') + '</div>';
        }
      } else {
        h += '<div class="list">' + kvRow('내용', b.title || '-') +
          kvRow('금액', b.manualAmount != null ? won(b.manualAmount) + '원' : '입력 필요') + '</div>';
        h += '<button class="btn tinted" data-act="set-amount" data-key="' + esc(b.key) + '">' + (b.manualAmount != null ? '금액 수정' : '금액 입력') + '</button>';
      }
    }
    if (b.status !== 'other') h += noteSection(b);
    h += errorLine() + '</main>';
    return h;
  }

  function kvRow(k, v) {
    return '<div class="row kv"><span class="k">' + esc(k) + '</span><span class="val">' + esc(v) + '</span></div>';
  }

  function revenueScreen() {
    var pr = periodRange(S.period);
    var sm = summarize(pr);
    var h = '<main class="screen">' + header(pr.label, '매출', '<button class="circle-btn" data-act="add-revenue" aria-label="매출 직접 입력">' + svgIcon('<path d="M12 5v14M5 12h14"/>') + '</button>');
    h += periodSeg();
    h += '<section class="card"><span class="total-label">' + esc(pr.label) + ' 총 매출</span><span class="total-num">' + won(sm.total) + '<small>원</small></span>' + stackBar(sm) + '</section>';

    if (S.data.platformAt) h += '<p class="section-f">스페이스클라우드·아워플레이스 금액은 호스트센터에서 읽어 옵니다. 마지막 수집 ' + esc(mdShort(kstDate(S.data.platformAt)) + ' ' + hm(S.data.platformAt)) + '</p>';
    if (sm.rv.unpaid.length) {
      h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">입금 확인 안 된 지난 사이트 예약</h2><div class="list">' +
        sm.rv.unpaid.map(function (b) { return bookingRow(b); }).join('') + '</div><p class="section-f">확정된 예약만 매출에 들어갑니다. 받은 예약이면 열어서 확정해 주세요.</p></section>';
    }

    ['rental', 'shoot', 'furniture', 'other'].forEach(function (sec) {
      var items = sm.rv.items.filter(function (it) { return it.sector === sec; });
      if (!items.length && sec !== 'rental' && sec !== 'shoot' && sec !== 'furniture') return;
      var name = SECTORS[sec].name;
      h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400"><span>' + esc(name) + '</span><span>' + won(sm.bySector[sec] || 0) + '원</span></h2><div class="list">';
      if (!items.length) h += '<div class="row"><span class="grow"><span class="s">' + (sec === 'furniture' ? '판매가 시작되면 + 버튼으로 기록합니다.' : '이 기간 매출이 없습니다.') + '</span></span></div>';
      var dateOf = function (it) { return it.b ? it.b.date : it.r ? it.r.date : it.p.date; };
      items.sort(function (a, b) { return dateOf(a) < dateOf(b) ? -1 : dateOf(a) > dateOf(b) ? 1 : 0; });
      items.forEach(function (it) {
        if (it.p) {
          h += '<div class="row"><span class="grow"><span class="t" style="font-size:15px">' + esc(CH[it.channel].name) + '</span><span class="s">' + esc(mdShort(it.p.date)) + (it.p.time ? ' · ' + esc(it.p.time) + '시' : '') + ' · 수수료 ' + won(it.p.fee) + '</span></span><span class="v strong">' + won(it.amount) + '</span></div>';
        } else if (it.r) {
          h += '<button class="row" data-act="revenue-detail" data-id="' + esc(it.r.id) + '"><span class="grow"><span class="t" style="font-size:15px">' + esc(it.r.memo || name) + '</span><span class="s">' + esc(mdShort(it.r.date)) + (it.channel === 'site' ? ' · 사이트 (직접 입력)' : ' · 직접 입력') + '</span></span><span class="v strong">' + won(it.amount) + '</span></button>';
        } else {
          h += '<a class="row" href="#/booking/' + encodeURIComponent(it.b.key) + '"><span class="grow"><span class="t" style="font-size:15px">' + esc(bookingTitle(it.b)) + '</span><span class="s">' + esc(mdShort(it.b.date) + ' · ' + (CH[it.channel] || CH.cal).name) + '</span></span><span class="v strong">' + won(it.amount) + '</span></a>';
        }
      });
      h += '</div></section>';
    });
    h += errorLine() + '</main>';
    return h;
  }

  function expensesScreen() {
    var pr = periodRange(S.period);
    var sm = summarize(pr);
    var h = '<main class="screen">' + header(pr.label, '지출', '<button class="circle-btn" data-act="add-expense" aria-label="지출 추가">' + svgIcon('<path d="M12 5v14M5 12h14"/>') + '</button>');
    h += periodSeg();
    var byCat = {};
    sm.exp.forEach(function (x) { byCat[x.category] = (byCat[x.category] || 0) + x.amount; });
    h += '<section class="card"><span class="total-label">' + esc(pr.label) + ' 지출</span><span class="total-num">' + won(sm.expTotal) + '<small>원</small></span>' +
      (Object.keys(byCat).length ? '<div class="legend">' + Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; }).map(function (c) { return '<span>' + esc(c) + ' ' + won(byCat[c]) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="hr"></div><div class="pair"><div><span class="k">매출</span><span class="n">' + won(sm.total) + '원</span></div><div><span class="k">순이익</span><span class="n ' + (sm.net >= 0 ? 'pos' : 'neg') + '">' + won(sm.net) + '원</span></div></div></section>';
    if (sm.feeTotal || sm.adTotal || sm.shootShare) h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">자동 계산</h2><div class="list">' +
      (sm.feeTotal ? '<div class="row"><span class="grow"><span class="t">플랫폼 수수료</span><span class="s">스페이스클라우드·아워플레이스 · 결제 금액에서 빠지는 금액</span></span><span class="v strong">' + won(sm.feeTotal) + '</span></div>' : '') +
      (sm.shootShare ? '<div class="row"><span class="grow"><span class="t">촬영 작가 정산</span><span class="s">촬영 매출 ' + won(sm.bySector.shoot || 0) + '원의 60%</span></span><span class="v strong">' + won(sm.shootShare) + '</span></div>' : '') +
      (sm.adTotal ? '<div class="row"><span class="grow"><span class="t">인스타그램 광고비</span><span class="s">' + usd(sm.adUsd) + ' × 환율 ' + won(sm.fx) + '원</span></span><span class="v strong">' + won(sm.adTotal) + '</span></div>' : '') +
      '</div></section>';
    if (!sm.exp.length && !sm.adTotal && !sm.feeTotal && !sm.shootShare) {
      h += '<div class="empty">아직 입력한 지출이 없습니다.<br><button class="link-btn" data-act="add-expense">지출 추가하기</button></div>';
    } else {
      var groups = {};
      sm.exp.forEach(function (x) { (groups[x.date] = groups[x.date] || []).push(x); });
      Object.keys(groups).sort().reverse().forEach(function (d) {
        h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">' + esc(md(d)) + '</h2><div class="list">' +
          groups[d].map(function (x) {
            return '<button class="row" data-act="expense-detail" data-id="' + esc(x.id) + '"><span class="grow"><span class="t">' + esc(x.category) + '</span>' + (x.memo ? '<span class="s">' + esc(x.memo) + '</span>' : '') + '</span><span class="v strong">' + won(x.amount) + '</span></button>';
          }).join('') + '</div></section>';
      });
    }
    h += errorLine() + '</main>';
    return h;
  }

  /* ---------- 플랫폼 동기화 (호스트센터에서 읽은 값을 붙여 넣는 화면) ---------- */
  function parseSync(text) {
    var rows = [], months = [], bad = 0, ad = null;
    String(text || '').split(/\n/).forEach(function (line) {
      var p = line.trim().split('|').map(function (x) { return x.trim(); });
      if (!p[0]) return;
      var d, g;
      if (p[0] === 'SC' && p.length >= 5) {
        d = p[2].replace(/\./g, '-'); g = Number(p[4].replace(/\D/g, ''));
        var cancelled = /취소/.test(p[5] || '');
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && /^\d+$/.test(p[1]) && g) rows.push({ channel: 'SC', no: p[1], date: d, time: p[3], gross: g, fee: cancelled ? 0 : Math.round(g / 11), status: p[5] || '', name: p[6] || '', phone: p[7] || '' });
        else bad++;
      } else if (p[0] === 'HP' && p.length >= 3) {
        d = p[1].replace(/\./g, '-'); var net = Number(p[2].replace(/\D/g, ''));
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && net) { g = Math.round(net / 0.9); rows.push({ channel: 'HP', no: 'D' + d, date: d, time: /^[\d~,\s]+$/.test(p[3] || '') ? p[3].replace(/\s/g, '') : '', gross: g, fee: g - net, status: '정산 기준' }); }
        else bad++;
      } else if (p[0] === 'AD' && p.length >= 5) {
        // AD|날짜|상태|지출($)|프로필 방문|도달|노출|잔액($)
        var nf = function (x) { return x == null || x === '' ? '' : Number(String(x).replace(/[^0-9.]/g, '')) || 0; };
        d = p[1].replace(/\./g, '-');
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) ad = { date: d, status: p[2] || '', spend: nf(p[3]) || 0, visits: nf(p[4]) || 0, reach: nf(p[5]) || 0, impressions: nf(p[6]) || 0, balance: nf(p[7]) };
        else bad++;
      } else if (p[0] === 'HPMONTH' && /^\d{4}-\d{2}$/.test(p[1] || '')) months.push(p[1]);
      else bad++;
    });
    return { rows: rows, months: months, bad: bad, ad: ad };
  }

  function syncScreen() {
    var todo = S.data.scTodo || [];
    var h = '<main class="screen">' + header('스페이스클라우드 · 아워플레이스', '동기화');
    h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">스페이스클라우드에 막아야 할 시간 · <span id="sctodo-count">' + todo.length + '</span>건</h2><div class="list" id="sctodo">' +
      (todo.length ? todo.map(function (t) { return '<div class="row"><span class="grow"><span class="t" style="font-size:15px">' + esc(t.start + ' ~ ' + t.end) + '</span><span class="s">' + esc(t.from) + ' 예약</span></span></div>'; }).join('') :
        '<div class="row"><span class="grow"><span class="s">막아야 할 시간이 없습니다.</span></span></div>') + '</div>' +
      '<p class="section-f">확정된 사이트 예약과 아워플레이스 예약 중, 스페이스클라우드 캘린더에 아직 안 막힌 시간입니다.</p></section>';
    var rem = S.data.scRemove || [];
    h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">스페이스클라우드에서 지워야 할 자동 차단 · <span id="scremove-count">' + rem.length + '</span>건</h2><div class="list" id="scremove">' +
      (rem.length ? rem.map(function (t) { return '<div class="row"><span class="grow"><span class="t" style="font-size:15px">' + esc(t.start + ' ~ ' + t.end) + '</span><span class="s">예약자명 ' + esc(t.name) + '</span></span></div>'; }).join('') :
        '<div class="row"><span class="grow"><span class="s">지워야 할 차단이 없습니다.</span></span></div>') + '</div>' +
      '<p class="section-f">원래 예약이 취소되거나 시간이 바뀌어서 더는 필요 없는 자동 차단입니다. 직접 넣으신 일정은 여기에 나오지 않습니다.</p></section>';
    h += '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">금액 가져오기</h2>' +
      '<div class="list"><div class="field" style="align-items:flex-start"><textarea id="sync-in" rows="8" aria-label="가져올 내용" placeholder="SC|예약번호|2026.11.28|18~21|138,000|이용완료|이름|연락처&#10;HPMONTH|2026-11&#10;HP|2026-11-27|324,000" style="min-height:170px;font-size:14px;font-family:ui-monospace,Menlo,monospace"></textarea></div></div>' +
      '<button class="btn" data-act="sync-go" id="sync-go">가져오기</button><div class="section-f" id="sync-out">' +
      (S.data.platformAt ? '마지막 수집 ' + esc(mdShort(kstDate(S.data.platformAt)) + ' ' + hm(S.data.platformAt)) + ' · 저장된 건 ' + (S.data.platform || []).length + '건' : '아직 수집한 적이 없습니다.') + '</div>' +
      '<p class="section-f">SC 줄은 결제 금액(수수료 1/11 자동 계산), HP 줄은 아워플레이스 캘린더의 날짜별 정산 금액(수수료 10% 역산)입니다.</p></section>';
    h += errorLine() + '</main>';
    return h;
  }

  /* ---------- 로그인 ---------- */
  function renderLogin() {
    root.innerHTML = '<main class="login enter-launch"><img class="login-logo" src="/logo.png" alt="obvio" width="121" height="39"><h1>운영 앱</h1><p id="login-desc">확인 중…</p>' +
      '<form id="login-form" hidden><div class="list"><input id="pw1" type="password" autocomplete="current-password" placeholder="앱 비밀번호" aria-label="앱 비밀번호"></div>' +
      '<div class="list" id="pw2wrap" hidden style="margin-top:10px"><input id="pw2" type="password" autocomplete="new-password" placeholder="비밀번호 확인" aria-label="비밀번호 확인"></div>' +
      '<div class="err" id="login-err"></div><button class="btn" type="submit" id="login-btn">들어가기</button></form></main>';
    call('status').then(function (res) {
      var create = !res.hasKey;
      document.getElementById('login-desc').textContent = create ? '처음 사용하시는 거라 앱 비밀번호를 만듭니다. 4자 이상으로 정해 주세요.' : '앱 비밀번호를 입력해 주세요.';
      document.getElementById('pw2wrap').hidden = !create;
      document.getElementById('login-btn').textContent = create ? '비밀번호 만들기' : '들어가기';
      var f = document.getElementById('login-form');
      f.hidden = false;
      document.getElementById('pw1').focus();
      f.onsubmit = function (e) {
        e.preventDefault();
        var p1 = document.getElementById('pw1').value, err = document.getElementById('login-err');
        if (create) {
          if (p1.length < 4) { err.textContent = '4자 이상으로 정해 주세요.'; return; }
          if (p1 !== document.getElementById('pw2').value) { err.textContent = '두 비밀번호가 다릅니다.'; return; }
          var cb = document.getElementById('login-btn');
          cb.disabled = true; cb.classList.add('busy');
          call('init', { newKey: p1 }).then(function (r) {
            cb.disabled = false; cb.classList.remove('busy');
            if (r.ok) { S.key = p1; lsSet(KEY_STORE, p1); location.hash = '#/'; load(); }
            else err.textContent = '만들지 못했습니다. 다시 시도해 주세요.';
          });
        } else {
          var lb = document.getElementById('login-btn');
          if (lb.disabled) return;
          err.textContent = '';
          lb.disabled = true; lb.classList.add('busy'); lb.textContent = '확인 중…';
          // 비밀번호만 먼저 가볍게 확인하고 바로 들어간 뒤, 예약·매출은 화면을 띄운 채로 불러옵니다.
          fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'app', op: 'settings', k: p1 }) })
            .then(function (r) { return r.json(); })
            .then(function (r) {
              if (!r.ok) {
                lb.disabled = false; lb.classList.remove('busy'); lb.textContent = '들어가기';
                err.textContent = r.error === 'locked' ? '여러 번 틀려서 잠시 잠겼습니다. 10분 뒤에 다시 시도해 주세요.' : '비밀번호가 맞지 않습니다.';
                return;
              }
              S.key = p1; lsSet(KEY_STORE, p1);
              load();
            })
            .catch(function () {
              lb.disabled = false; lb.classList.remove('busy'); lb.textContent = '들어가기';
              err.textContent = '연결이 원활하지 않습니다. 다시 눌러 주세요.';
            });
        }
      };
    }).catch(function () {
      document.getElementById('login-desc').textContent = '서버에 연결하지 못했습니다. 잠시 후 다시 열어 주세요.';
    });
  }

  function logout(expired) {
    S.key = null; S.data = null;
    lsSet(KEY_STORE, null); lsSet(DATA_STORE, null);
    closeSheet();
    render();
    if (expired) setTimeout(function () { var e = document.getElementById('login-err'); if (e) e.textContent = '비밀번호가 바뀌었거나 맞지 않습니다.'; }, 400);
  }

  /* ---------- 시트 (입력 화면) ---------- */
  function openSheet(html, onMount) {
    sheetRoot.innerHTML = '<div class="sheet-dim" data-act="sheet-dim"><div class="sheet" role="dialog" aria-modal="true">' + '<div class="sheet-grab"></div>' + html + '</div></div>';
    if (onMount) onMount(sheetRoot.querySelector('.sheet'));
  }
  function closeSheet() {
    var d = sheetRoot.firstElementChild;
    if (!d || d.classList.contains('closing')) return;
    d.classList.add('closing');
    setTimeout(function () { if (sheetRoot.firstElementChild === d) sheetRoot.innerHTML = ''; }, 240);
  }
  /** 되돌리기 어려운 동작 전에 한 번 묻는 시트 */
  function askSheet(title, desc, okLabel, onOk) {
    openSheet('<div class="sheet-head"><span></span><span class="title">' + esc(title) + '</span><span></span></div>' +
      '<p class="section-f" style="margin:0;text-align:center">' + esc(desc) + '</p>' +
      '<div style="display:flex;flex-direction:column;gap:8px"><button class="btn destructive" id="ask-ok">' + esc(okLabel) + '</button>' +
      '<button class="btn secondary" data-act="sheet-close">닫기</button></div>', function (sh) {
      sh.querySelector('#ask-ok').onclick = function () { closeSheet(); onOk(); };
    });
  }

  function amountField(id, value) {
    return '<div class="list"><input id="' + id + '" class="amount-input" inputmode="numeric" placeholder="0원" aria-label="금액" value="' + (value ? won(value) : '') + '" style="width:100%;border:0;background:transparent;outline:none"></div>';
  }
  function bindAmount(el) {
    el.addEventListener('input', function () {
      var d = el.value.replace(/\D/g, '');
      el.value = d ? Number(d).toLocaleString('ko-KR') : '';
    });
  }
  function readAmount(el) { return Number(String(el.value).replace(/\D/g, '')) || 0; }

  function expenseSheet() {
    var cat = EXPENSE_CATS[0];
    openSheet('<div class="sheet-head"><button class="l" data-act="sheet-close">취소</button><span class="title">지출 추가</span><button class="r" id="sv">추가</button></div>' +
      amountField('amt') +
      '<div class="chips" role="group" aria-label="분류">' + EXPENSE_CATS.map(function (c, i) { return '<button type="button" data-cat="' + esc(c) + '" aria-pressed="' + (i === 0) + '">' + esc(c) + '</button>'; }).join('') + '</div>' +
      '<div class="list"><div class="field"><label for="dt">날짜</label><input id="dt" type="date" value="' + today() + '"></div>' +
      '<div class="field"><label for="mm">메모</label><input id="mm" placeholder="예: Meta 광고 충전" autocomplete="off"></div></div>',
      function (sh) {
        var amt = sh.querySelector('#amt');
        bindAmount(amt);
        setTimeout(function () { amt.focus(); }, 250);
        sh.querySelector('.chips').addEventListener('click', function (e) {
          var b = e.target.closest('button[data-cat]');
          if (!b) return;
          cat = b.getAttribute('data-cat');
          Array.prototype.forEach.call(sh.querySelectorAll('.chips button'), function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        });
        sh.querySelector('#sv').onclick = function () {
          var a = readAmount(amt);
          if (!a) { toast('금액을 입력해 주세요.'); return; }
          var item = { date: sh.querySelector('#dt').value || today(), category: cat, amount: a, memo: sh.querySelector('#mm').value.trim() };
          this.disabled = true;
          call('expenseAdd', item).then(function (r) {
            if (!r.ok) throw new Error();
            item.id = r.id;
            S.data.expenses.push(item);
            lsSet(DATA_STORE, JSON.stringify(S.data));
            closeSheet(); render(); toast('지출을 추가했습니다.');
          }).catch(function () { toast('저장하지 못했습니다.'); });
        };
      });
  }

  function revenueSheet() {
    var sector = 'shoot';
    var opts = [['shoot', '촬영 (프로필·룩북)'], ['furniture', '가구'], ['rental', '대관'], ['other', '기타']];
    openSheet('<div class="sheet-head"><button class="l" data-act="sheet-close">취소</button><span class="title">매출 직접 입력</span><button class="r" id="sv">추가</button></div>' +
      amountField('amt') +
      '<div class="chips" role="group" aria-label="섹터">' + opts.map(function (o, i) { return '<button type="button" data-sec="' + o[0] + '" aria-pressed="' + (i === 0) + '">' + o[1] + '</button>'; }).join('') + '</div>' +
      '<div class="list"><div class="field"><label for="dt">날짜</label><input id="dt" type="date" value="' + today() + '"></div>' +
      '<div class="field"><label for="mm">내용</label><input id="mm" placeholder="예: 룩북 촬영 · 브랜드명" autocomplete="off"></div></div>' +
      '<label class="field" id="siteWrap" style="display:none;align-items:center;justify-content:flex-start;gap:10px;padding:0 16px"><input id="asSite" type="checkbox"> 사이트 매출로 집계</label>' +
      '<p class="section-f">사이트 예약은 확정하면 자동으로 들어갑니다. 사이트를 거치지 않은 매출만 여기서 입력해 주세요. 사이트로 문의받아 따로 정산한 대관은 "사이트 매출로 집계"를 켜 주세요.</p>',
      function (sh) {
        var amt = sh.querySelector('#amt');
        bindAmount(amt);
        setTimeout(function () { amt.focus(); }, 250);
        sh.querySelector('.chips').addEventListener('click', function (e) {
          var b = e.target.closest('button[data-sec]');
          if (!b) return;
          sector = b.getAttribute('data-sec');
          Array.prototype.forEach.call(sh.querySelectorAll('.chips button'), function (x) { x.setAttribute('aria-pressed', String(x === b)); });
          sh.querySelector('#siteWrap').style.display = sector === 'rental' ? 'flex' : 'none';
        });
        sh.querySelector('#sv').onclick = function () {
          var a = readAmount(amt);
          if (!a) { toast('금액을 입력해 주세요.'); return; }
          var item = { date: sh.querySelector('#dt').value || today(), sector: sector, amount: a, memo: sh.querySelector('#mm').value.trim() };
          if (sector === 'rental' && sh.querySelector('#asSite').checked) item.link = 'ch:site';
          this.disabled = true;
          call('revenueAdd', item).then(function (r) {
            if (!r.ok) throw new Error();
            item.id = r.id;
            S.data.revenues.push(item);
            lsSet(DATA_STORE, JSON.stringify(S.data));
            closeSheet(); render(); toast('매출을 추가했습니다.');
          }).catch(function () { toast('저장하지 못했습니다.'); });
        };
      });
  }

  function amountSheet(key) {
    var b = findBooking(key);
    if (!b) return;
    openSheet('<div class="sheet-head"><button class="l" data-act="sheet-close">취소</button><span class="title">금액 입력</span><button class="r" id="sv">저장</button></div>' +
      '<p class="section-f" style="text-align:center">' + esc(mdShort(b.date) + ' ' + timeRange(b) + ' · ' + (CH[b.channel] || CH.cal).name) + '</p>' +
      amountField('amt', b.manualAmount) + '<p class="section-f">플랫폼 수수료를 빼기 전 결제 금액을 입력해 주세요. 수수료는 지출의 "수수료"로 따로 넣으면 순이익이 정확해집니다.</p>',
      function (sh) {
        var amt = sh.querySelector('#amt');
        bindAmount(amt);
        setTimeout(function () { amt.focus(); }, 250);
        sh.querySelector('#sv').onclick = function () {
          var a = readAmount(amt);
          if (!a) { toast('금액을 입력해 주세요.'); return; }
          this.disabled = true;
          var prev = b.manualId ? call('revenueDel', { id: b.manualId }) : Promise.resolve();
          prev.then(function () {
            return call('revenueAdd', { date: b.date, sector: 'rental', amount: a, memo: (CH[b.channel] || CH.cal).name + ' 예약', link: b.key });
          }).then(function (r) {
            if (!r.ok) throw new Error();
            b.manualAmount = a; b.manualId = r.id;
            lsSet(DATA_STORE, JSON.stringify(S.data));
            closeSheet(); render(); toast('저장했습니다.');
          }).catch(function () { toast('저장하지 못했습니다.'); });
        };
      });
  }

  function itemSheet(kind, id) {
    var list = kind === 'expense' ? S.data.expenses : S.data.revenues;
    var x = list.filter(function (i) { return i.id === id; })[0];
    if (!x) return;
    openSheet('<div class="sheet-head"><span></span><span class="title">' + (kind === 'expense' ? '지출' : '직접 입력 매출') + '</span><button class="r" data-act="sheet-close">완료</button></div>' +
      '<div class="list">' + kvRow('금액', won(x.amount) + '원') + kvRow(kind === 'expense' ? '분류' : '섹터', kind === 'expense' ? x.category : (SECTORS[x.sector] || SECTORS.other).name) +
      kvRow('날짜', md(x.date)) + (x.memo ? kvRow('메모', x.memo) : '') + '</div>' +
      '<button class="btn danger" id="del" data-label="삭제">삭제</button>',
      function (sh) {
        sh.querySelector('#del').onclick = function () {
          var db = this;
          if (!armed(db, '한 번 더 누르면 삭제됩니다')) return;
          db.disabled = true; db.classList.add('busy');
          call(kind === 'expense' ? 'expenseDel' : 'revenueDel', { id: id }).then(function (r) {
            if (!r.ok) throw new Error();
            var i = list.indexOf(x); if (i >= 0) list.splice(i, 1);
            lsSet(DATA_STORE, JSON.stringify(S.data));
            closeSheet(); render(); toast('삭제했습니다.');
          }).catch(function () { db.disabled = false; db.classList.remove('busy'); toast('삭제하지 못했습니다.'); });
        };
      });
  }

  function settingsSheet() {
    var goal = (S.data && S.data.settings && S.data.settings.goal) || 0;
    var standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
    var pushOk = 'serviceWorker' in navigator && 'PushManager' in window;
    var perm = window.Notification ? Notification.permission : 'unsupported';
    openSheet('<div class="sheet-head"><span></span><span class="title">설정</span><button class="r" data-act="sheet-close">완료</button></div>' +
      '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">월 순이익 목표</h2>' + amountField('goal', goal) + '<button class="btn tinted" id="goal-sv">목표 저장</button></section>' +
      '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">광고비 환율 (1달러)</h2><div class="list"><div class="field"><label for="fx">원</label><input id="fx" inputmode="numeric" value="' + ((S.data && S.data.settings && S.data.settings.fx) || 1360) + '"><button class="link-btn" id="fx-sv">저장</button></div></div>' +
      '<p class="section-f">12월부터 인스타그램 광고비(달러)를 이 환율로 바꿔 지출에 자동으로 넣습니다.</p></section>' +
      '<section class="section"><h2 class="section-h" style="margin:0;font-weight:400">알림 · 전날 오전 11시 내일 예약</h2><div class="list">' +
      '<div class="row"><span class="grow"><span class="t">이 기기 알림</span><span class="s" id="push-state">' +
      (!standalone ? '홈 화면에 추가한 앱에서 켤 수 있습니다' : !pushOk ? '이 기기는 웹 알림을 지원하지 않습니다' : perm === 'granted' ? '켜짐' : perm === 'denied' ? '아이폰 설정에서 알림이 꺼져 있습니다' : '꺼짐') +
      '</span></span>' + (standalone && pushOk && perm !== 'denied' ? '<button class="link-btn" id="push-on">' + (perm === 'granted' ? '다시 연결' : '켜기') + '</button>' : '') + '</div>' +
      (perm === 'granted' ? '<button class="row" id="push-test"><span class="grow"><span class="t" style="color:var(--blue)">테스트 알림 보내기</span></span></button>' : '') +
      '</div>' + (!standalone ? '<p class="section-f">사파리 공유 버튼 → "홈 화면에 추가"로 앱을 설치한 뒤 거기서 알림을 켜 주세요.</p>' : '') + '</section>' +
      '<div class="list"><a class="row" href="#/sync" data-act="sheet-close"><span class="grow"><span class="t">플랫폼 동기화</span><span class="s">스클·아워 금액, 스클에 막아야 할 시간</span></span>' + CHEV + '</a></div>' +
      '<div class="list"><button class="row" id="refresh-all"><span class="grow"><span class="t" style="color:var(--blue)">새로고침</span></span></button>' +
      '<button class="row" id="logout"><span class="grow"><span class="t" style="color:var(--red-text)">로그아웃</span></span></button></div>',
      function (sh) {
        var g = sh.querySelector('#goal');
        bindAmount(g);
        sh.querySelector('#fx-sv').onclick = function () {
          var v = Number(String(sh.querySelector('#fx').value).replace(/\D/g, ''));
          if (v < 500 || v > 5000) { toast('환율을 다시 확인해 주세요.'); return; }
          call('settings', { fx: v }).then(function (r) {
            if (r.ok) { S.data.settings = r.settings; lsSet(DATA_STORE, JSON.stringify(S.data)); render(); toast('환율을 저장했습니다.'); }
          });
        };
        sh.querySelector('#goal-sv').onclick = function () {
          call('settings', { goal: readAmount(g) }).then(function (r) {
            if (r.ok) { S.data.settings = r.settings; lsSet(DATA_STORE, JSON.stringify(S.data)); render(); toast('목표를 저장했습니다.'); }
          });
        };
        // 알림 키가 화면 데이터에 없으면 설정을 여는 순간 미리 받아 둡니다 (버튼을 누를 때는 바로 허용 창이 떠야 해서)
        if (!(S.data.settings && S.data.settings.vapidPublic)) {
          call('settings', {}).then(function (r) { if (r && r.ok && r.settings) { S.data.settings = r.settings; lsSet(DATA_STORE, JSON.stringify(S.data)); } }).catch(function () {});
        }
        var on = sh.querySelector('#push-on');
        if (on) on.onclick = function () { enablePush().then(function (ok) { if (ok) { closeSheet(); toast('알림을 켰습니다.'); } }); };
        var test = sh.querySelector('#push-test');
        if (test) test.onclick = function () {
          call('pushTest').then(function (r) { toast(r.ok ? '테스트 알림을 보냈습니다.' : '보내지 못했습니다. 알림을 다시 연결해 주세요.'); });
        };
        sh.querySelector('#refresh-all').onclick = function () { closeSheet(); load(); };
        sh.querySelector('#logout').onclick = function () { if (armed(this, '한 번 더 누르면 로그아웃됩니다')) logout(); };
      });
  }

  function urlB64ToUint8Array(s) {
    var p = '='.repeat((4 - s.length % 4) % 4);
    var raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function enablePush() {
    var vapid = S.data && S.data.settings && S.data.settings.vapidPublic;
    if (!vapid) {
      // 화면에 남아 있던 예전 데이터에 알림 키가 없을 수 있어, 서버에서 한 번 더 받아 옵니다.
      return call('settings', {}).then(function (r) {
        if (r && r.ok && r.settings && r.settings.vapidPublic) {
          if (S.data) { S.data.settings = r.settings; lsSet(DATA_STORE, JSON.stringify(S.data)); }
          return enablePushWith(r.settings.vapidPublic);
        }
        toast('알림 서버가 아직 준비되지 않았습니다.'); return false;
      }).catch(function () { toast('연결이 원활하지 않습니다. 다시 눌러 주세요.'); return false; });
    }
    return enablePushWith(vapid);
  }
  function enablePushWith(vapid) {
    return Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') { toast('알림이 허용되지 않았습니다.'); return false; }
      return navigator.serviceWorker.ready.then(function (reg) {
        return reg.pushManager.getSubscription().then(function (old) {
          return old || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(vapid) });
        });
      }).then(function (sub) {
        return call('pushSub', { sub: sub.toJSON() });
      }).then(function (r) { return !!(r && r.ok); });
    }).catch(function () { toast('알림을 켜지 못했습니다.'); return false; });
  }

  /* ---------- 이벤트 ---------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'sheet-dim') { if (e.target === el) closeSheet(); return; }
    if (act === 'sheet-close') { closeSheet(); return; }
    if (act === 'refresh') { load(true); return; }
    if (act === 'period') { S.period = el.getAttribute('data-v'); lsSet(PERIOD_STORE, S.period); render('fade'); return; }
    if (act === 'bview') { S.bookingsView = el.getAttribute('data-v'); render('fade'); return; }
    if (act === 'settings') { settingsSheet(); return; }
    if (act === 'ads') { adsSheet(); return; }
    if (act === 'add-expense') { expenseSheet(); return; }
    if (act === 'sync-go') {
      var ps = parseSync(document.getElementById('sync-in').value), so = document.getElementById('sync-out');
      if (ps.ad && !ps.rows.length && !ps.months.length) {
        el.disabled = true; so.textContent = '저장 중…';
        call('adsSync', { row: ps.ad }).then(function (r) {
          if (!r.ok) throw new Error();
          return load(true).then(function () { var o = document.getElementById('sync-out'); if (o) o.textContent = '완료: 광고 ' + ps.ad.date + ' 저장'; });
        }).catch(function () { el.disabled = false; so.textContent = '저장하지 못했습니다.'; });
        return;
      }
      if (!ps.rows.length && !ps.months.length) { so.textContent = '가져올 줄이 없습니다.' + (ps.bad ? ' (형식이 맞지 않는 줄 ' + ps.bad + '개)' : ''); return; }
      el.disabled = true; so.textContent = '저장 중…';
      (ps.ad ? call('adsSync', { row: ps.ad }) : Promise.resolve()).then(function () {
        return call('platformSync', { rows: ps.rows, replaceHpMonths: ps.months });
      }).then(function (r) {
        if (!r.ok) throw new Error();
        var msg = '완료: 새로 ' + r.added + '건 · 갱신 ' + r.updated + '건 · 삭제 ' + r.removed + '건' + (ps.bad ? ' · 형식 오류 ' + ps.bad + '줄' : '');
        return load(true).then(function () { var o = document.getElementById('sync-out'); if (o) o.textContent = msg; });
      }).catch(function () { el.disabled = false; so.textContent = '저장하지 못했습니다.'; });
      return;
    }
    if (act === 'add-revenue') { revenueSheet(); return; }
    if (act === 'expense-detail') { itemSheet('expense', el.getAttribute('data-id')); return; }
    if (act === 'revenue-detail') { itemSheet('revenue', el.getAttribute('data-id')); return; }
    if (act === 'set-amount') { amountSheet(el.getAttribute('data-key')); return; }
    if (act === 'cal-nav') { var cm = S.calMonth || monthStart(today()); S.calMonth = Number(el.getAttribute('data-v')) < 0 ? monthStart(addDays(cm, -1)) : addDays(monthEnd(cm), 1); S.calDay = null; render('fade'); return; }
    if (act === 'cal-day') { S.calDay = el.getAttribute('data-v'); var sy = window.scrollY; render(); window.scrollTo(0, sy); return; }
    if (act === 'tax-nav') { S.taxQ = Math.min(0, (S.taxQ || 0) + Number(el.getAttribute('data-v'))); render('fade'); return; }
    if (act === 'note-save') {
      var nb = findBooking(el.getAttribute('data-key')), ni = document.getElementById('note-in');
      if (!nb || !ni) return;
      var nk = noteKey(nb), nv = ni.value.trim();
      el.disabled = true; el.classList.add('busy');
      call('noteSet', { key: nk, text: nv }).then(function (r) {
        if (!r.ok) throw new Error();
        S.data.notes = S.data.notes || {}; if (nv) S.data.notes[nk] = nv; else delete S.data.notes[nk];
        lsSet(DATA_STORE, JSON.stringify(S.data));
        el.disabled = false; el.classList.remove('busy'); toast(nv ? '메모를 저장했습니다.' : '메모를 지웠습니다.');
      }).catch(function () { el.disabled = false; el.classList.remove('busy'); toast('저장하지 못했습니다.'); });
      return;
    }
    if (act === 'back-home') { if (history.length > 1) history.back(); else location.hash = '#/'; return; }
    if (act === 'back') { if (history.length > 1) history.back(); else location.hash = '#/bookings'; return; }
    if (act === 'toggle-msg') {
      var k = el.getAttribute('data-k');
      S.openMsg[k] = el.getAttribute('aria-expanded') !== 'true';
      var jo = S.openMsg[k] ? k : null;
      render(); 
      if (jo) { var pn = root.querySelector('[data-k="' + jo.replace(/"/g, '') + '"]'); pn = pn && pn.nextElementSibling; if (pn && pn.classList.contains('msg-body')) pn.classList.add('open-anim'); }
      return;
    }
    var key = el.getAttribute('data-key');
    var b = key && findBooking(key);
    if (!b) return;
    if (act === 'sms' || act === 'copy') {
      var kind = el.getAttribute('data-kind');
      if (act === 'copy') {
        e.preventDefault();
        (navigator.clipboard ? navigator.clipboard.writeText(b.sms[kind]) : Promise.reject()).then(function () { toast('복사했습니다.'); }, function () { toast('복사하지 못했습니다.'); });
      }
      if (!b.smsSent[kind]) {
        b.smsSent[kind] = Date.now();
        lsSet(DATA_STORE, JSON.stringify(S.data));
        call('smsSent', { key: b.key, kind: kind }).catch(function () {});
        setTimeout(render, 600);
      }
      return;
    }
    if (act === 'confirm' || act === 'unconfirm' || act === 'cancel') {
      var op = act === 'confirm' ? 'confirm' : act === 'unconfirm' ? 'pending' : 'cancel';
      var run = function () {
        el.disabled = true; el.classList.add('busy');
        call(op, { eventId: b.eventId }).then(function (r) {
          if (!r.ok) throw new Error();
          b.status = op === 'confirm' ? 'confirmed' : op === 'pending' ? 'pending' : 'cancelled';
          if (op === 'confirm') S.openMsg[b.key + 'confirm'] = true;
          lsSet(DATA_STORE, JSON.stringify(S.data));
          render('fade');
          toast(op === 'confirm' ? '확정했습니다. 사이트에서 이 시간이 막혔습니다.' : op === 'cancel' ? '취소했습니다.' : '입금 대기로 되돌렸습니다.');
        }).catch(function () { el.disabled = false; el.classList.remove('busy'); toast('처리하지 못했습니다.'); });
      };
      if (act === 'cancel') { askSheet('예약을 취소할까요?', '캘린더 일정이 [취소]로 바뀌고 사이트에서 그 시간이 다시 열립니다.', '예약 취소', run); return; }
      if (act === 'unconfirm') { askSheet('입금 대기로 되돌릴까요?', '사이트에서 그 시간이 다시 열립니다.', '입금 대기로 되돌리기', run); return; }
      run();
    }
  });

  window.addEventListener('hashchange', function () {
    if (S.lastRoute) S.scroll[S.lastRoute] = window.scrollY || 0;
    render();
    // 상세에서 돌아오면 보던 위치로, 그 외에는 맨 위로
    window.scrollTo(0, S.lastAnim === 'pop' ? (S.scroll[S.lastRoute] || 0) : 0);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.key && S.data && Date.now() - (S.data.now || 0) > 60000) load(true);
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(function () {});
  }

  // 저장해 둔 데이터로 첫 화면을 못 그리면(예전 형식 등) 로고 화면에서 멈추지 않도록 지우고 다시 받습니다
  setTimeout(hideSplash, 6000);
  try { render(); } catch (e) {
    try { console.error(e); } catch (e1) {}
    S.data = null; lsSet(DATA_STORE, null);
    try { render(); } catch (e2) { hideSplash(); }
  }
  if (S.key) load(!!S.data);
})();
