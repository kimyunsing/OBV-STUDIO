/**
 * OBVIO 운영 앱용 API — 앱(아이폰 홈 화면 웹앱)이 이 스크립트에 POST로 요청합니다.
 *  body: { action: 'app', op: '...', k: '<앱 비밀번호>', ... }
 * 데이터: 기본 캘린더(사이트 예약) + 예약 기록 시트 + 'OBVIO 외부예약' 캘린더(스클·아워) + 시트의 지출/직접 매출/문자 기록 탭
 */
var APP_TABS = {
  expense: { name: '지출', headers: ['ID', '날짜', '분류', '금액', '메모', '입력 시각'] },
  revenue: { name: '직접 매출', headers: ['ID', '날짜', '섹터', '금액', '내용', '연결 예약', '입력 시각'] },
  sms: { name: '문자 기록', headers: ['예약 키', '문자', '보낸 시각'] },
  push: { name: '알림 기기', headers: ['endpoint', 'subscription', '등록 시각'] },
  ads: { name: '광고 현황', headers: ['날짜', '상태', '지출(USD)', '프로필 방문', '도달', '노출', '잔액(USD)', '갱신 시각'] },
  notes: { name: '고객 메모', headers: ['키', '메모', '갱신 시각'] },
  platform: { name: '플랫폼 매출', headers: ['키', '채널', '예약번호', '날짜', '시간', '결제 금액', '수수료', '상태', '갱신 시각', '이름', '연락처'] }
};
var APP_DEFAULT_GOAL = 8000000;
var APP_DEFAULT_FX = 1360;              // 광고비(달러)를 원화 지출로 바꿀 때 쓰는 환율 — 앱 설정에서 바꿀 수 있음
var APP_AD_EXPENSE_FROM = '2026-12-01'; // 이 날짜부터 광고비를 지출에 자동으로 넣음 (그 전은 직접 입력분 사용)
var APP_SHOOT_PARTNER = 0.6;            // 프로필·룩북 촬영 매출 중 사진작가 몫 (매출 기준 60%)
var STUDIO_ADDRESS = '서울 송파구 올림픽로10길 50, 2층';

function appPost_(b) {
  var props = PropertiesService.getScriptProperties();
  if (b.op === 'status') return { ok: true, hasKey: !!props.getProperty('APP_KEY_HASH') };
  if (b.op === 'init') {
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      if (props.getProperty('APP_KEY_HASH')) return { ok: false, error: 'exists' };
      if (!b.newKey || String(b.newKey).length < 4) return { ok: false, error: 'short' };
      props.setProperty('APP_KEY_HASH', appHash_(b.newKey));
      return { ok: true };
    } finally { lock.releaseLock(); }
  }
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('app_fail') || 0);
  if (fails >= 12) return { ok: false, error: 'locked', message: '비밀번호를 여러 번 틀려 잠시 잠겼습니다. 10분 뒤 다시 시도해 주세요.' };
  if (!appKeyOk_(b.k)) { cache.put('app_fail', String(fails + 1), 600); return { ok: false, error: 'auth' }; }
  switch (b.op) {
    case 'data': return appData_(b.from, b.to);
    case 'confirm': return appSetStatus_(b.eventId, '[확정]');
    case 'pending': return appSetStatus_(b.eventId, '[신청]');
    case 'cancel': return appSetStatus_(b.eventId, '[취소]');
    case 'smsSent': appAppend_('sms', [String(b.key), String(b.kind), new Date()]); return { ok: true };
    case 'expenseAdd': return appAddRow_('expense', [b.date, b.category, Number(b.amount) || 0, b.memo || '']);
    case 'expenseDel': return appDelRow_('expense', b.id);
    case 'revenueAdd': return appAddRow_('revenue', [b.date, b.sector, Number(b.amount) || 0, b.memo || '', b.link || '']);
    case 'revenueDel': return appDelRow_('revenue', b.id);
    case 'settings':
      if (b.goal != null) props.setProperty('APP_GOAL', String(Math.max(0, Number(b.goal) || 0)));
      if (b.fx != null && Number(b.fx) >= 500 && Number(b.fx) <= 5000) props.setProperty('APP_FX', String(Math.round(Number(b.fx))));
      return { ok: true, settings: appSettings_() };
    case 'changeKey':
      if (!b.newKey || String(b.newKey).length < 4) return { ok: false, error: 'short' };
      props.setProperty('APP_KEY_HASH', appHash_(b.newKey));
      return { ok: true };
    case 'pushSub': return appPushSub_(b.sub);
    case 'pushUnsub': return appPushUnsub_(b.endpoint);
    case 'pushTest': return appPushTest_();
    case 'noteSet': return appNoteSet_(b.key, b.text);
    case 'adsSync': return appAdsSync_(b.row);
    case 'platformSync': return appPlatformSync_(b.rows, b.replaceHpMonths);
  }
  return { ok: false, error: 'op' };
}

function appHash_(k) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'obvio-app:' + k, Utilities.Charset.UTF_8));
}
function appKeyOk_(k) {
  var h = PropertiesService.getScriptProperties().getProperty('APP_KEY_HASH');
  return !!(h && k && appHash_(k) === h);
}
function appSettings_() {
  var g = PropertiesService.getScriptProperties().getProperty('APP_GOAL');
  var fx = Number(PropertiesService.getScriptProperties().getProperty('APP_FX')) || APP_DEFAULT_FX;
  return { goal: g == null ? APP_DEFAULT_GOAL : Number(g), shootPartner: APP_SHOOT_PARTNER, fx: fx, adExpenseFrom: APP_AD_EXPENSE_FROM, vapidPublic: PropertiesService.getScriptProperties().getProperty('APP_VAPID_PUBLIC') || '' };
}

/* ---------- 시트 탭 ---------- */
function appTab_(key) {
  var t = APP_TABS[key];
  var ss = getSheet_().getParent();
  var sh = ss.getSheetByName(t.name);
  if (!sh) {
    sh = ss.insertSheet(t.name);
    sh.appendRow(t.headers);
    sh.setFrozenRows(1);
  }
  return sh;
}
function appAppend_(key, row) { appTab_(key).appendRow(row); }
function appAddRow_(key, cells) {
  var id = Utilities.getUuid().slice(0, 8);
  appTab_(key).appendRow([id].concat(cells).concat([new Date()]));
  return { ok: true, id: id };
}
function appDelRow_(key, id) {
  var sh = appTab_(key);
  var vals = sh.getDataRange().getValues();
  for (var i = vals.length - 1; i >= 1; i--) {
    if (String(vals[i][0]) === String(id)) { sh.deleteRow(i + 1); return { ok: true }; }
  }
  return { ok: false, error: 'notfound' };
}
function appRows_(key) {
  var sh = appTab_(key);
  var vals = sh.getDataRange().getValues();
  return vals.slice(1);
}
function appDateStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd');
  return String(v || '').slice(0, 10);
}

/* ---------- 예약 상태 변경 (캘린더 제목 앞 [신청]/[확정]/[취소]) ---------- */
function appSetStatus_(eventId, prefix) {
  var ev = getStudioCalendar_().getEventById(eventId);
  if (!ev) return { ok: false, error: 'notfound' };
  var t = String(ev.getTitle() || '').replace(/^\[(신청|확정|취소)\]\s*/, '');
  ev.setTitle(prefix + ' ' + t);
  try {
    ev.setColor(prefix === '[확정]' ? CalendarApp.EventColor.GREEN : prefix === '[취소]' ? CalendarApp.EventColor.GRAY : CalendarApp.EventColor.YELLOW);
  } catch (ignore) {}
  return { ok: true, title: ev.getTitle() };
}

/* ---------- 데이터 묶음 ---------- */
function appData_(from, to) {
  var today = kstToday_();
  if (!isDateStr_(from)) from = today.slice(0, 8) + '01';
  if (!isDateStr_(to)) to = addDays_(today, 90);
  var startMs = kstMidnightMs_(from), endMs = kstMidnightMs_(addDays_(to, 1));

  // 시트 예약 기록: 예약번호 → 행
  var sh = getSheet_();
  var vals = sh.getDataRange().getValues();
  var disp = sh.getDataRange().getDisplayValues();
  var rowById = {}, rowsBySlot = {};
  var hhmm = function (t) { var m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? (m[1].length < 2 ? '0' : '') + m[1] + ':' + m[2] : ''; };
  for (var i = 1; i < vals.length; i++) {
    var id = String(vals[i][1] || '').trim();
    if (!id) continue;
    rowById[id] = { v: vals[i], d: disp[i] };
    var slot = appDateStr_(vals[i][4]) + ' ' + hhmm(disp[i][5]);
    (rowsBySlot[slot] = rowsBySlot[slot] || []).push(rowById[id]);
  }

  // 직접 입력한 금액(연결 예약) / 직접 매출
  var linked = {}, revenues = [];
  appRows_('revenue').forEach(function (r) {
    var item = { id: String(r[0]), date: appDateStr_(r[1]), sector: String(r[2]), amount: Number(r[3]) || 0, memo: String(r[4] || ''), link: String(r[5] || '') };
    if (item.link) linked[item.link] = item; else revenues.push(item);
  });
  var sms = {};
  appRows_('sms').forEach(function (r) {
    var k = String(r[0]) + '|' + String(r[1]);
    sms[k] = r[2] instanceof Date ? r[2].getTime() : Date.now();
  });

  var bookings = [];
  getStudioCalendar_().getEvents(new Date(startMs), new Date(endMs)).forEach(function (ev) {
    var title = String(ev.getTitle() || '');
    var m = title.match(/^\[(신청|확정|취소)\]/);
    if (!m) return; // [신청]/[확정]/[취소]가 없는 개인 일정은 앱으로 보내지 않음
    var status = { '신청': 'pending', '확정': 'confirmed', '취소': 'cancelled' }[m[1]];
    var desc = String(ev.getDescription() || '');
    var rid = (desc.match(/예약번호:\s*(OB[0-9A-Z-]+)/) || [])[1];
    var s = ev.isAllDayEvent() ? kstMidnightMs_(appDateStr_(ev.getAllDayStartDate())) : ev.getStartTime().getTime();
    var e = ev.isAllDayEvent() ? kstMidnightMs_(appDateStr_(ev.getAllDayEndDate())) : ev.getEndTime().getTime();
    var b = { eventId: ev.getId(), status: status, title: title.replace(/^\[(신청|확정|취소)\]\s*/, ''), start: s, end: e, date: kstDateOf_(s) };
    // 일정을 다른 날로 옮겼거나 같은 손님이 다시 신청해서 예약번호가 시트와 안 맞으면, 날짜·시작 시각·이름으로 시트 행을 찾음
    var row = rid && rowById[rid];
    if (!row) {
      row = (rowsBySlot[kstDateOf_(s) + ' ' + Utilities.formatDate(new Date(s), 'Asia/Seoul', 'HH:mm')] || []).filter(function (r) {
        var nm = String(r.d[9] || '').trim();
        return nm && title.indexOf(nm) >= 0;
      })[0];
      if (row) rid = String(row.v[1]).trim();
    }
    if (row) {
      var v = appRowToV_(row, s, e);
      b.key = 'site:' + rid;
      b.channel = 'site';
      b.sector = v.type === 'profile' ? 'shoot' : 'rental';
      b.created = row.v[0] instanceof Date ? row.v[0].getTime() : 0;
      b.id = rid; b.name = v.name; b.phone = v.phone; b.email = v.email;
      b.typeLabel = typeLabel_(v); b.guests = v.type === 'rental' ? guestText_(v) : '';
      b.price = v.price; b.supply = v.supply; b.vat = v.vat;
      b.pay = v.pay === 'card' ? '카드' : '계좌이체'; b.cust = v.cust === 'business' ? '사업자' : '개인';
      b.receipt = v.pay === 'card' ? (v.cust === 'business' ? '매출전표' : '') :
        v.cust === 'business' ? (v.taxInvoice ? '세금계산서 발행' : '세금계산서 미발행') :
        (v.cashReceipt ? '현금영수증 ' + v.receiptNo : '현금영수증 미발행');
      b.purpose = v.purpose; b.car = v.car; b.memo = v.memo; b.when = whenText_(v);
      try {
        var t = smsTemplates_(v);
        b.sms = { guide: t.guide, confirm: t.confirm, dayBefore: appDayBeforeText_(v), note: t.note };
      } catch (err) { b.smsError = String(err); }
    } else {
      b.key = 'cal:' + ev.getId();
      b.channel = 'cal';
      b.sector = 'rental';
      b.when = appWhen_(s, e);
    }
    var ln = linked[b.key];
    if (ln) { b.manualAmount = ln.amount; b.manualId = ln.id; if (ln.sector) b.sector = ln.sector; }
    b.smsSent = {};
    ['guide', 'confirm', 'dayBefore'].forEach(function (k) { if (sms[b.key + '|' + k]) b.smsSent[k] = sms[b.key + '|' + k]; });
    bookings.push(b);
  });

  var platform = appRows_('platform').map(function (r) {
    return { key: String(r[0]), channel: String(r[1]), no: String(r[2]), date: appDateStr_(r[3]), time: String(r[4] || ''), gross: Number(r[5]) || 0, fee: Number(r[6]) || 0, status: String(r[7] || ''), name: String(r[9] || ''), phone: String(r[10] || ''), at: r[8] instanceof Date ? r[8].getTime() : 0 };
  });
  var platformAt = platform.reduce(function (m, x) { return Math.max(m, x.at); }, 0);
  var platformAll = platform;
  platform = platform.filter(function (x) { return x.date >= from && x.date <= to; }).map(function (x) {
    return { key: x.key, channel: x.channel, no: x.no, date: x.date, time: x.time, gross: x.gross, fee: x.fee, status: x.status };
  });

  // 스페이스클라우드 · 아워플레이스 (외부예약 캘린더)
  var xid = PropertiesService.getScriptProperties().getProperty('EXT_CAL_ID');
  var xc = xid ? CalendarApp.getCalendarById(xid) : null;
  if (xc) xc.getEvents(new Date(startMs), new Date(endMs)).forEach(function (ev) {
    var src = ev.getTag('extSrc');
    var k = 'ext:' + (ev.getTag('extKey') || ev.getId());
    var s = ev.getStartTime().getTime(), e = ev.getEndTime().getTime();
    var b = {
      key: k, eventId: ev.getId(), channel: src === 'HP' ? 'HP' : 'SC', sector: 'rental', status: 'confirmed',
      title: String(ev.getTitle() || '').replace(/^\[(스클|아워)\]\s*/, ''), start: s, end: e, date: kstDateOf_(s), when: appWhen_(s, e), smsSent: {}
    };
    var ln = linked[k];
    if (ln) { b.manualAmount = ln.amount; b.manualId = ln.id; }
    if (src !== 'HP') {
      // 실제 스페이스클라우드 예약이면(호스트센터에서 읽어 온 예약과 날짜·시작 시각이 같으면) 예약자 연락처와 문자 양식을 붙임
      var hour = Number(Utilities.formatDate(new Date(s), 'Asia/Seoul', 'H'));
      var pm = platformAll.filter(function (p) {
        return p.channel === 'SC' && p.date === b.date && !/취소/.test(p.status) && Number(String(p.time).split('~')[0]) === hour;
      })[0];
      if (pm) {
        b.id = pm.no; b.price = pm.gross;
        if (pm.phone) {
          b.name = pm.name; b.phone = pm.phone;
          b.sms = { confirm: appPlatformConfirmText_('스페이스클라우드', b.when), dayBefore: appPlatformDayBeforeText_(b.when) };
        }
      }
    }
    else {
      // 아워플레이스는 게스트 전화번호를 주지 않으므로, 아워플레이스 메시지에 붙여 넣을 멘트만 만듭니다.
      b.sms = { confirm: appPlatformConfirmText_('아워플레이스', b.when, true), dayBefore: appPlatformDayBeforeText_(b.when, true) };
    }
    ['confirm', 'dayBefore'].forEach(function (kk) { if (sms[b.key + '|' + kk]) b.smsSent[kk] = sms[b.key + '|' + kk]; });
    bookings.push(b);
  });
  // 스페이스클라우드에 아직 안 막힌 시간: 확정된 사이트 예약·아워플레이스 예약 중, 그 시간을 덮는 스클 일정이 없는 것
  var nowMs = Date.now();
  var scEvents = bookings.filter(function (x) { return x.channel === 'SC'; });
  var fmt = function (ms) { return Utilities.formatDate(new Date(ms), 'Asia/Seoul', 'yyyy-MM-dd HH:mm'); };
  var scTodo = bookings.filter(function (x) {
    if (x.end <= nowMs) return false;
    if (!(x.channel === 'HP' || ((x.channel === 'site' || x.channel === 'cal') && x.status === 'confirmed'))) return false;
    return !scEvents.some(function (sc) { return sc.start <= x.start && sc.end >= x.end; });
  }).map(function (x) { return { start: fmt(x.start), end: fmt(x.end), from: x.channel === 'HP' ? '아워플레이스' : '사이트' }; });

  // 자동으로 넣은 스클 차단(예약자명 'OBVIO 사이트'/'아워플레이스') 중, 원래 예약이 취소·변경되어 더는 필요 없는 것
  var isAuto = function (x) { return x.channel === 'SC' && /^(OBVIO 사이트|아워플레이스)\s*$/.test(x.title); };
  var active = bookings.filter(function (x) { return x.channel === 'HP' || ((x.channel === 'site' || x.channel === 'cal') && x.status === 'confirmed'); });
  var scRemove = bookings.filter(function (x) {
    return isAuto(x) && x.end > nowMs && !active.some(function (o) { return o.start < x.end && o.end > x.start; });
  }).map(function (x) { return { start: fmt(x.start), end: fmt(x.end), name: x.title }; });
  bookings = bookings.filter(function (x) { return !isAuto(x); });

  // 다른 채널 예약을 막으려고 스페이스클라우드·아워플레이스에 직접 넣어둔 일정(같은 시간)은 중복이라 뺌
  bookings = bookings.filter(function (x) {
    if (x.channel !== 'SC' && x.channel !== 'HP') return true;
    return !bookings.some(function (o) {
      if (o === x || o.status === 'cancelled') return false;
      var real = o.channel === 'site' || o.channel === 'cal' || (x.channel === 'SC' && o.channel === 'HP');
      return real && x.start >= o.start && x.end <= o.end;
    });
  });
  bookings.sort(function (a, b) { return a.start - b.start; });


  var expenses = appRows_('expense').map(function (r) {
    return { id: String(r[0]), date: appDateStr_(r[1]), category: String(r[2] || ''), amount: Number(r[3]) || 0, memo: String(r[4] || '') };
  }).filter(function (x) { return x.date >= from && x.date <= to; });
  revenues = revenues.filter(function (x) { return x.date >= from && x.date <= to; });

  return { ok: true, today: today, now: Date.now(), from: from, to: to, bookings: bookings, expenses: expenses, revenues: revenues, platform: platform, platformAt: platformAt, scTodo: scTodo, scRemove: scRemove, ads: appAds_(), notes: appNotes_(), settings: appSettings_() };
}

function appWhen_(s, e) {
  var tz = 'Asia/Seoul';
  var d = new Date(s);
  var md = Utilities.formatDate(d, tz, 'M/d') + '(' + DAY_NAMES[Number(Utilities.formatDate(d, tz, 'u')) % 7] + ')';
  var sameDay = Utilities.formatDate(new Date(e - 1), tz, 'yyyyMMdd') === Utilities.formatDate(d, tz, 'yyyyMMdd');
  var endTxt = Utilities.formatDate(new Date(e), tz, 'HH:mm');
  if (sameDay && endTxt === '00:00') endTxt = '24:00';
  if (!sameDay) endTxt = Utilities.formatDate(new Date(e - 1), tz, 'M/d') + ' ' + (endTxt === '00:00' ? '24:00' : endTxt);
  return md + ' ' + Utilities.formatDate(d, tz, 'HH:mm') + '–' + endTxt;
}

/** 시트 행 + 캘린더 시간 → 예약 객체(v). 시간은 캘린더가 기준 */
function appRowToV_(row, sMs, eMs) {
  var r = row.v, d = row.d;
  var date = kstDateOf_(sMs);
  var v = {
    id: String(r[1]), date: date, dow: dowOf_(date), name: String(d[9] || ''), phone: String(d[10] || '').replace(/^'/, ''), email: String(d[11] || ''),
    purpose: String(d[12] || ''), car: String(d[13] || ''), memo: String(d[14] || ''),
    startMin: Math.round((sMs - kstMidnightMs_(date)) / 60000), endMin: Math.round((eMs - kstMidnightMs_(date)) / 60000)
  };
  var kind = String(d[3] || '');
  var LOOKBOOK = '룩북 촬영';   // 룩북은 프로필 촬영과 같은 방식(상품 = tier)으로 예약됨
  if (kind.indexOf(CONFIG.PROFILE.label) === 0 || kind.indexOf(LOOKBOOK) === 0) {
    var isLook = kind.indexOf(LOOKBOOK) === 0, tname = kind.replace(isLook ? LOOKBOOK : CONFIG.PROFILE.label, '').trim();
    v.type = 'profile';
    v.tier = CONFIG.PROFILE.tiers.filter(function (t) { return (t.group === 'lookbook') === isLook && t.name === tname; })[0] ||
      CONFIG.PROFILE.tiers.filter(function (t) { return (t.group === 'lookbook') === isLook && kind.indexOf(t.name) >= 0; })[0] ||
      (isLook ? { name: tname, group: 'lookbook' } : { name: tname, concepts: 1 });
    v.guests = 1;
  } else if (kind.indexOf(CONFIG.EXHIBIT.label) === 0) {
    v.type = 'exhibit';
    var rest = kind.replace(CONFIG.EXHIBIT.label, '').trim();
    v.plan = CONFIG.EXHIBIT.plans.filter(function (p) { return (p.label || p.days + '일') === rest; })[0] ||
      { days: Math.max(1, Math.round((eMs - sMs) / 86400000)), label: rest };
    v.endDate = addDays_(date, v.plan.days - 1);
    v.guests = 0;
  } else {
    v.type = 'rental';
    v.fullDay = kind.indexOf('종일') >= 0;
    v.guests = v.fullDay ? 0 : (parseInt(d[7], 10) || 0);
    if (!v.fullDay) {
      var hours = Math.round((v.endMin - v.startMin) / 60);
      v.nightHours = nightHours_(CONFIG.RENTAL, v.startMin, hours);
      v.dayHours = hours - v.nightHours;
    }
  }
  v.pay = String(d[15] || '').indexOf('카드') >= 0 ? 'card' : 'transfer';
  v.cust = String(d[18] || '') === '사업자' ? 'business' : 'personal';
  var tax = String(d[16] || '');
  if (tax === '발행') v.taxInvoice = true; else if (tax === '미발행') v.taxInvoice = false;
  var cr = String(d[21] || '');
  if (cr.indexOf('발행') === 0) { v.cashReceipt = true; v.receiptNo = cr.replace(/^발행\s*'?/, '').trim(); }
  else if (cr === '미발행') v.cashReceipt = false;
  v.price = Number(r[8]) || 0;
  v.supply = r[19] === '' || r[19] == null ? v.price : Number(r[19]) || 0;
  v.vat = Number(r[20]) || 0;
  v.priceText = won_(v.price) + (v.vat ? ' (이용료 ' + won_(v.supply) + ' + 부가세 ' + won_(v.vat) + ')' : '');
  return v;
}

/** 플랫폼(스페이스클라우드) 예약자에게 보내는 문자 */
function appPlatformConfirmText_(platformName, when, viaChat) {
  return ['안녕하세요, OBVIO STUDIO입니다 :)', '',
    platformName + '로 예약해 주신 ' + when + ' 예약 확인되어 인사드립니다.',
    'OBVIO STUDIO를 찾아주셔서 진심으로 감사드립니다.', '',
    '이용 수칙과 출입 비밀번호 등 상세 안내는 이용 전날 별도로 전달드릴 예정입니다.', '',
    '촬영 준비하시면서 궁금하신 점은 언제든 ' + (viaChat ? '이 메시지로' : '이 번호로') + ' 편하게 말씀 주시기 바랍니다.', '감사합니다.'].join('\n');
}
function appPlatformDayBeforeText_(when, viaChat) {
  return ['안녕하세요, OBVIO STUDIO입니다 :)', '',
    '내일 ' + when + ' 예약 관련하여 이용 안내드립니다.', '',
    '- 주소: ' + STUDIO_ADDRESS,
    '- 출입 비밀번호와 이용 수칙은 함께 보내드리는 이미지를 확인 부탁드립니다.', '',
    '이용 중 궁금하신 점은 언제든 ' + (viaChat ? '이 메시지로' : '이 번호로') + ' 편하게 연락 주시기 바랍니다.', '감사합니다.'].join('\n');
}

/** 이용 전날 안내 문자 */
function appDayBeforeText_(v) {
  var when = whenText_(v);
  var lines = ['안녕하세요, OBVIO STUDIO입니다 :)', ''];
  if (v.type === 'profile') {
    lines.push('내일 ' + when + ' ' + (v.tier && v.tier.group === 'lookbook' ? '룩북 촬영' : '프로필 촬영') + ' 관련하여 안내드립니다.', '');
    lines.push('- 주소: ' + STUDIO_ADDRESS);
    lines.push('- 촬영 관련 안내는 함께 보내드리는 이미지를 확인 부탁드립니다.');
  } else {
    lines.push('내일 ' + when + ' 예약 관련하여 이용 안내드립니다.', '');
    lines.push('- 주소: ' + STUDIO_ADDRESS);
    lines.push('- 출입 비밀번호와 이용 수칙은 함께 보내드리는 이미지를 확인 부탁드립니다.');
  }
  lines.push('', '이용 중 궁금하신 점은 언제든 이 번호로 편하게 연락 주시기 바랍니다.', '감사합니다.');
  return lines.join('\n');
}

/* ---------- 알림 기기(웹 푸시 구독) ---------- */
function appPushSub_(sub) {
  if (!sub || !sub.endpoint) return { ok: false, error: 'invalid' };
  appPushUnsub_(sub.endpoint);
  appAppend_('push', [sub.endpoint, JSON.stringify(sub), new Date()]);
  return { ok: true };
}
function appPushUnsub_(endpoint) {
  var sh = appTab_('push');
  var vals = sh.getDataRange().getValues();
  for (var i = vals.length - 1; i >= 1; i--) if (String(vals[i][0]) === String(endpoint)) sh.deleteRow(i + 1);
  return { ok: true };
}

/** 내일(한국 시간) 예약 요약 */
function appTomorrow_() {
  var t = addDays_(kstToday_(), 1);
  var d = appData_(t, t);
  return d.bookings.filter(function (b) {
    return b.date === t && b.status !== 'cancelled';
  }).map(function (b) {
    return { when: b.when, name: b.name || b.title, channel: b.channel, status: b.status, needDayBefore: !!b.sms && !b.smsSent.dayBefore };
  });
}

/* ---------- 전날 오전 11시 알림 (앱 푸시, 등록된 기기가 없으면 메일) ---------- */
function appRemindSetup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'appRemind') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('appRemind').timeBased().atHour(11).nearMinute(0).everyDays(1).inTimezone('Asia/Seoul').create();
}
var APP_PUSH_URL = 'https://obviostudio.site/api/app-push';

/**
 * 푸시용 키 만들기 — 한 번만 실행.
 * 비공개 키는 이 스크립트 안에서 무작위로 만들어 스크립트 속성에만 보관하고,
 * 공개 키는 사이트의 /api/app-push 가 계산해 줍니다.
 */
function appVapidSetup() {
  var props = PropertiesService.getScriptProperties();
  var priv = props.getProperty('APP_VAPID_PRIVATE');
  if (!priv) {
    var seed = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid() + Date.now();
    priv = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed)).replace(/=+$/, '');
    props.setProperty('APP_VAPID_PRIVATE', priv);
  }
  var res = UrlFetchApp.fetch(APP_PUSH_URL, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify({ op: 'pub', priv: priv }) });
  var out = JSON.parse(res.getContentText() || '{}');
  if (!out.publicKey) throw new Error('공개 키를 받지 못했습니다: HTTP ' + res.getResponseCode());
  props.setProperty('APP_VAPID_PUBLIC', out.publicKey);
  console.log('푸시 준비 완료 (공개 키 길이 ' + out.publicKey.length + ')');
}

function appRemind() {
  try { if (Utilities.formatDate(new Date(), 'Asia/Seoul', 'd') === '1') appMonthlyReport(); } catch (err) { Logger.log('월 결산 실패: ' + err); }
  var list = appTomorrow_();
  if (!list.length) return;
  var name = { site: '사이트', SC: '스페이스클라우드', HP: '아워플레이스', cal: '캘린더' };
  var need = list.filter(function (b) { return b.needDayBefore; }).length;
  var title = '내일 예약 ' + list.length + '건';
  var body = list.map(function (b) { return b.when.replace(/^\S+\s/, '') + ' ' + b.name + ' · ' + name[b.channel]; }).join('\n') +
    (need ? '\n전날 안내 문자 ' + need + '건 보낼 차례입니다.' : '');
  var sent = appPushAll_(title, body, '/app/#/bookings');
  if (!sent) {
    var lines = list.map(function (b) {
      return '· ' + b.when + '  ' + b.name + ' (' + name[b.channel] + ')' + (b.status === 'pending' ? ' · 입금 대기' : '') + (b.needDayBefore ? ' · 전날 문자 보낼 차례' : '');
    });
    MailApp.sendEmail(notifyEmail_(), '[OBVIO] ' + title, '내일 예약입니다.\n\n' + lines.join('\n') + '\n\n전날 안내 문자는 앱 > 예약에서 보내실 수 있습니다.');
  }
}

/** 등록된 모든 기기에 푸시. 보낸 기기 수를 돌려줌 */
function appPushAll_(title, body, url) {
  var key = PropertiesService.getScriptProperties().getProperty('APP_VAPID_PRIVATE');
  var subs = appRows_('push').map(function (r) { try { return JSON.parse(r[1]); } catch (e) { return null; } }).filter(Boolean);
  if (!key || !subs.length) return 0;
  try {
    var res = UrlFetchApp.fetch(APP_PUSH_URL, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ op: 'send', priv: key, subs: subs, title: title, body: body, url: url || '/app/' })
    });
    var out = JSON.parse(res.getContentText() || '{}');
    (out.gone || []).forEach(function (ep) { appPushUnsub_(ep); });
    return out.sent || 0;
  } catch (err) {
    console.warn('푸시 실패: ' + err);
    return 0;
  }
}

/** 앱 설정 화면의 '테스트 알림' */
function appPushTest_() {
  var n = appPushAll_('OBVIO 알림 테스트', '알림이 잘 도착했습니다.', '/app/');
  return { ok: n > 0, sent: n };
}

/** 진단용: 앱 데이터가 잘 만들어지는지 (개인정보는 로그에 남기지 않음) */
function appDebug() {
  var t = kstToday_();
  var d = appData_(t.slice(0, 8) + '01', addDays_(t, 60));
  var by = {}, smsOk = 0, smsErr = [];
  d.bookings.forEach(function (b) {
    by[b.channel + '/' + b.status] = (by[b.channel + '/' + b.status] || 0) + 1;
    if (b.sms) smsOk++; if (b.smsError) smsErr.push(b.id + ': ' + b.smsError);
  });
  console.log('예약 ' + d.bookings.length + '건 ' + JSON.stringify(by) + ' · 문자 양식 ' + smsOk + '건 · 지출 ' + d.expenses.length + ' · 직접매출 ' + d.revenues.length);
  if (smsErr.length) console.log('문자 오류: ' + smsErr.join(' | '));
  console.log('내일: ' + appTomorrow_().length + '건');
}

/** 진단용: 외부예약 캘린더 일정의 설명(금액 정보가 들어 있는지 확인) */
function appExtDescDebug() {
  var xc = CalendarApp.getCalendarById(PropertiesService.getScriptProperties().getProperty('EXT_CAL_ID'));
  var evs = xc.getEvents(new Date(Date.now() - 40 * 86400000), new Date(Date.now() + 60 * 86400000));
  var seen = { SC: 0, HP: 0 };
  evs.forEach(function (ev) {
    var src = ev.getTag('extSrc');
    if (seen[src] >= 3) return;
    seen[src]++;
    console.log(src + ' | ' + ev.getTitle() + ' | ' + String(ev.getDescription() || '(설명 없음)').slice(0, 600).replace(/\n/g, ' ⏎ '));
  });
  console.log('전체 ' + evs.length + '건');
}

/* ---------- 스페이스클라우드·아워플레이스 금액 (호스트센터에서 읽어 온 값) ---------- */
function appPlatformSync_(rows, replaceHpMonths) {
  if (!Array.isArray(rows) || rows.length > 400) return { ok: false, error: 'rows' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = appTab_('platform');
    sh.getRange(1, 1, 1, APP_TABS.platform.headers.length).setValues([APP_TABS.platform.headers]);
    var vals = sh.getDataRange().getValues();
    var idx = {}, old = {}, keep = {}, added = 0, updated = 0, removed = 0, now = new Date();
    for (var i = 1; i < vals.length; i++) { idx[String(vals[i][0])] = i + 1; old[String(vals[i][0])] = vals[i]; }
    rows.forEach(function (r) {
      var ch = r.channel === 'HP' ? 'HP' : r.channel === 'SC' ? 'SC' : null;
      var date = String(r.date || ''), no = String(r.no || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 40);
      if (!ch || !isDateStr_(date) || !no) return;
      var key = ch + ':' + no;
      keep[key] = true;
      var row = [key, ch, "'" + no, "'" + date, "'" + String(r.time || (old[key] && old[key][4]) || '').replace(/^'/, '').slice(0, 40), Math.max(0, Math.round(Number(r.gross) || 0)), Math.max(0, Math.round(Number(r.fee) || 0)), String(r.status || '').slice(0, 20), now,
        String(r.name || (old[key] && old[key][9]) || '').slice(0, 40), "'" + String(r.phone || (old[key] && old[key][10]) || '').replace(/[^0-9+-]/g, '').slice(0, 20)];
      if (idx[key]) { sh.getRange(idx[key], 1, 1, row.length).setValues([row]); updated++; }
      else { sh.appendRow(row); idx[key] = sh.getLastRow(); added++; }
    });
    // 아워플레이스는 날짜별 합계로 받으므로, 다시 읽은 달에서 사라진 날짜(취소)는 지움
    var months = (Array.isArray(replaceHpMonths) ? replaceHpMonths : []).filter(function (m) { return /^\d{4}-\d{2}$/.test(m); });
    if (months.length) {
      vals = sh.getDataRange().getValues();
      for (var j = vals.length - 1; j >= 1; j--) {
        var k = String(vals[j][0]), d = appDateStr_(vals[j][3]);
        if (String(vals[j][1]) === 'HP' && months.indexOf(d.slice(0, 7)) >= 0 && !keep[k]) { sh.deleteRow(j + 1); removed++; }
      }
    }
    return { ok: true, added: added, updated: updated, removed: removed };
  } finally { lock.releaseLock(); }
}

/* ---------- 광고 현황 (Meta 광고 관리자에서 읽어 온 하루치 숫자) ---------- */
function appAds_() {
  var sh = getSheet_().getParent().getSheetByName(APP_TABS.ads.name);
  if (!sh) return [];
  var vals = sh.getDataRange().getValues(), out = [];
  for (var i = 1; i < vals.length; i++) {
    var d = appDateStr_(vals[i][0]);
    if (!isDateStr_(d)) continue;
    out.push({ date: d, status: String(vals[i][1] || ''), spend: Number(vals[i][2]) || 0, visits: Number(vals[i][3]) || 0, reach: Number(vals[i][4]) || 0,
      impressions: Number(vals[i][5]) || 0, balance: vals[i][6] === '' ? null : Number(vals[i][6]), at: vals[i][7] instanceof Date ? vals[i][7].getTime() : 0 });
  }
  out.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  return out.slice(-60);
}
function appAdsSync_(r) {
  if (!r || !isDateStr_(String(r.date || ''))) return { ok: false, error: 'row' };
  var num = function (v) { return Math.max(0, Number(v) || 0); };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = appTab_('ads');
    var vals = sh.getDataRange().getValues();
    var row = ["'" + r.date, String(r.status || '').slice(0, 20), num(r.spend), Math.round(num(r.visits)), Math.round(num(r.reach)), Math.round(num(r.impressions)),
      r.balance == null || r.balance === '' ? '' : num(r.balance), new Date()];
    var res = null;
    for (var i = 1; i < vals.length; i++) {
      if (appDateStr_(vals[i][0]) === r.date) { sh.getRange(i + 1, 1, 1, row.length).setValues([row]); res = { ok: true, updated: 1 }; break; }
    }
    if (!res) { sh.appendRow(row); res = { ok: true, added: 1 }; }
  } finally { lock.releaseLock(); }
  // 오늘 광고 숫자가 갱신되면 앱으로 알림 (지난 날짜를 고칠 때는 보내지 않음)
  try {
    if (r.date === kstToday_()) {
      var sp = num(r.spend), vs = Math.round(num(r.visits));
      appPushAll_('광고 현황 업데이트 · ' + String(r.status || '').slice(0, 10),
        '오늘 지출 $' + sp.toFixed(2) + ' · 프로필 방문 ' + vs + '회' + (vs ? ' · 방문당 $' + (sp / vs).toFixed(2) : '') + ' · 도달 ' + Math.round(num(r.reach)) + '명', '/app/#/');
    }
  } catch (err) { Logger.log('광고 알림 실패: ' + err); }
  return res;
}

/* ---------- 월 결산 (매달 1일 오전 알림) ---------- */
function appMonthSummary_(ym) {
  var from = ym + '-01';
  var p = ym.split('-');
  var to = Utilities.formatDate(new Date(Date.UTC(Number(p[0]), Number(p[1]), 0, 3)), 'Asia/Seoul', 'yyyy-MM-dd');
  var d = appData_(from, to), st = d.settings;
  var by = { '사이트': 0, '스페이스클라우드': 0, '아워플레이스': 0, '기타': 0 }, rev = 0, fee = 0, shoot = 0;
  d.bookings.forEach(function (b) {
    if (b.date < from || b.date > to || b.status !== 'confirmed') return;
    var a = b.manualAmount != null ? b.manualAmount : (b.channel === 'site' ? (b.price || 0) : null);
    if (a == null || (b.channel !== 'site' && b.channel !== 'cal')) return;
    rev += a; by[b.channel === 'site' ? '사이트' : '기타'] += a;
    if (b.sector === 'shoot') shoot += a;
  });
  d.revenues.forEach(function (r) { rev += r.amount; by['기타'] += r.amount; if (r.sector === 'shoot') shoot += r.amount; });
  d.platform.forEach(function (x) {
    if (/취소/.test(x.status) || !x.gross) return;
    rev += x.gross; by[x.channel === 'HP' ? '아워플레이스' : '스페이스클라우드'] += x.gross; fee += x.fee || 0;
  });
  var exp = d.expenses.reduce(function (m, x) { return m + x.amount; }, 0) + fee + Math.round(shoot * st.shootPartner);
  var adUsd = 0;
  d.ads.forEach(function (a) { if (a.date >= st.adExpenseFrom && a.date >= from && a.date <= to) adUsd += a.spend; });
  exp += Math.round(adUsd * st.fx);
  return { ym: ym, rev: rev, exp: exp, net: rev - exp, by: by };
}
function appMonthlyReport() {
  var now = new Date();
  var last = new Date(now.getTime() - 3 * 86400000);            // 1일 기준 3일 전 = 지난달
  var prev = new Date(last.getFullYear(), last.getMonth(), -3); // 그 전달
  var a = appMonthSummary_(Utilities.formatDate(last, 'Asia/Seoul', 'yyyy-MM'));
  var b = appMonthSummary_(Utilities.formatDate(prev, 'Asia/Seoul', 'yyyy-MM'));
  var w = function (n) { return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원'; };
  var diff = b.rev ? Math.round((a.rev - b.rev) / b.rev * 100) : null;
  var top = Object.keys(a.by).sort(function (x, y) { return a.by[y] - a.by[x]; })[0];
  var m = Number(a.ym.slice(5)) + '월';
  var title = m + ' 결산 · 순이익 ' + w(a.net);
  var body = '매출 ' + w(a.rev) + ' · 지출 ' + w(a.exp) +
    (diff == null ? '' : '\n전월 대비 매출 ' + (diff >= 0 ? '+' : '') + diff + '%') +
    (a.by[top] ? '\n가장 큰 채널: ' + top + ' ' + w(a.by[top]) : '');
  var sent = appPushAll_(title, body, '/app/#/');
  if (!sent) MailApp.sendEmail(notifyEmail_(), '[OBVIO] ' + title, body + '\n\n채널별: ' + Object.keys(a.by).map(function (k) { return k + ' ' + w(a.by[k]); }).join(' / ') + '\n\n자세한 내용은 앱 > 요약 > 지난 달에서 보실 수 있습니다.');
  return title + ' | ' + body;
}
/** 편집기에서 실행해 월 결산 계산을 확인 (알림은 보내지 않음) */
function appMonthDebug() {
  var ym = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM');
  Logger.log(JSON.stringify(appMonthSummary_(ym)));
}

/* ---------- 고객 메모 (운영자만 보는 메모, 전화번호 기준) ---------- */
function appNotes_() {
  var sh = getSheet_().getParent().getSheetByName(APP_TABS.notes.name), out = {};
  if (!sh) return out;
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) if (vals[i][0] !== '' && vals[i][1] !== '') out[String(vals[i][0]).replace(/^'/, '')] = String(vals[i][1]);
  return out;
}
function appNoteSet_(key, text) {
  key = String(key || '').slice(0, 120); text = String(text || '').slice(0, 1000).trim();
  if (!/^(p:\d{9,12}|b:.+)$/.test(key)) return { ok: false, error: 'key' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = appTab_('notes'), vals = sh.getDataRange().getValues();
    for (var i = vals.length - 1; i >= 1; i--) {
      if (String(vals[i][0]).replace(/^'/, '') === key) {
        if (text) sh.getRange(i + 1, 1, 1, 3).setValues([[key, text, new Date()]]); else sh.deleteRow(i + 1);
        return { ok: true };
      }
    }
    if (text) sh.appendRow([key, text, new Date()]);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* ---------- 지켜보는 시간 (겹치는 예약이 들어오면 바로 알림) ---------- */
var APP_WATCHES = [
  { id: 'w20261210', date: '2026-12-10', start: '19:00', end: '20:30', what: '심규승 형 지인 증명사진 촬영', todo: '심규승 형님께 말씀드려야 합니다 (종일 대관이 들어오면 양보하기로 미리 양해를 구한 건).' }
];
/** 편집기에서 한 번 실행: 15분마다 appWatchCheck 가 돌도록 설정 */
function appWatchSetup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'appWatchCheck') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('appWatchCheck').timeBased().everyMinutes(15).create();
  console.log('지켜보기 설정 완료: ' + APP_WATCHES.length + '건');
}
function appWatchCheck() {
  var props = PropertiesService.getScriptProperties();
  var xid = props.getProperty('EXT_CAL_ID');
  var cals = [{ c: getStudioCalendar_(), primary: true }];
  if (xid) { var xc = CalendarApp.getCalendarById(xid); if (xc) cals.push({ c: xc, primary: false }); }
  var out = [];
  APP_WATCHES.forEach(function (w) {
    var s = new Date(w.date + 'T' + w.start + ':00+09:00'), e = new Date(w.date + 'T' + w.end + ':00+09:00');
    if (e.getTime() < Date.now()) return;
    var hits = [];
    cals.forEach(function (x) {
      x.c.getEvents(s, e).forEach(function (ev) {
        var title = String(ev.getTitle() || '');
        if (/^\[취소\]/.test(title)) return;
        if (x.primary && !/^\[(신청|확정)\]/.test(title)) return;              // 개인 일정은 제외
        if (!x.primary && typeof extIsAutoBlock_ === 'function' && extIsAutoBlock_(title)) return; // 사이트 예약의 스클 자동 차단은 중복이라 제외
        var when = ev.isAllDayEvent() ? '종일' : Utilities.formatDate(ev.getStartTime(), 'Asia/Seoul', 'M/d HH:mm') + '~' + Utilities.formatDate(ev.getEndTime(), 'Asia/Seoul', 'HH:mm');
        hits.push({ id: ev.getId(), line: when + ' · ' + title.replace(/^\[(신청|확정)\]\s*/, function (m) { return m.indexOf('신청') >= 0 ? '(입금 대기) ' : ''; }) });
      });
    });
    var key = hits.map(function (h) { return h.id; }).sort().join(',');
    var prop = 'APP_WATCH_' + w.id;
    if (key === (props.getProperty(prop) || '')) return;
    props.setProperty(prop, key);
    if (!hits.length) return;
    var md = Number(w.date.slice(5, 7)) + '/' + Number(w.date.slice(8));
    var title = md + ' ' + w.start + '~' + w.end + '에 겹치는 예약이 들어왔습니다';
    var body = w.what + ' 시간과 겹칩니다.\n' + hits.map(function (h) { return '· ' + h.line; }).join('\n') + '\n\n' + w.todo;
    appPushAll_(title, body, '/app/#/bookings');
    MailApp.sendEmail(notifyEmail_(), '[OBVIO] ' + title, body);
    out.push(title);
  });
  return out.join(' | ');
}
