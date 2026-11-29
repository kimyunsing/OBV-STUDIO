// 예약 서버(Apps Script)의 통합 캘린더(iCal)를 깔끔한 주소로 다시 내보냅니다.
// 아워플레이스 "캘린더 가져오기"가 구글 스크립트 주소(다른 주소로 넘어가는 방식)를 받지 않아서 필요합니다.
// 주소: /cal/<피드 키>.ics  — 키가 맞지 않으면 예약 서버가 캘린더를 주지 않습니다.
const GAS = 'https://script.google.com/macros/s/AKfycbzqJDRaHi1NXC0SPKMV_y4L9RRlbXhR0IvRTz4PvipmwchNlrKTizrLGTgJHB7zymSv/exec';

module.exports = async (req, res) => {
  const k = String((req.query && req.query.k) || '').replace(/\.ics$/, '');
  if (!/^[a-f0-9]{16,64}$/.test(k)) return res.status(404).send('Not found');
  try {
    const r = await fetch(`${GAS}?action=ics&k=${k}`, { redirect: 'follow' });
    const text = await r.text();
    if (!r.ok || text.indexOf('BEGIN:VCALENDAR') !== 0) return res.status(404).send('Not found');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=120');
    return res.status(200).send(text);
  } catch (e) {
    return res.status(502).send('Temporarily unavailable');
  }
};
