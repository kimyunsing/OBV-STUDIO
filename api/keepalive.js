// Supabase 무료 플랜은 7일 동안 요청이 없으면 프로젝트를 일시중지합니다.
// Vercel이 매일 한 번 이 주소를 불러 두 프로젝트(사이트 로그인용, 갤러리용)에 가벼운 조회를 보내 깨워 둡니다.
// 데이터는 읽기만 하고 아무것도 돌려주지 않습니다.
const lib = require('./_gallery-lib.js');

// 사이트(index.html)에 이미 공개돼 있는 주소와 공개 키입니다.
const SITE_URL = 'https://eymmmceqcrmsuzjgmzhl.supabase.co';
const SITE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV5bW1tY2VxY3Jtc3V6amdtemhsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMwNDQ0ODMsImV4cCI6MjA4ODYyMDQ4M30.9UJUGakqFQVU-yIXWo96qTWWl8DD-N5L3duBjmkyL1M';

module.exports = async (req, res) => {
  const out = {};
  try {
    const r = await fetch(SITE_URL + '/rest/v1/users?select=id&limit=1', { headers: { apikey: SITE_KEY, Authorization: 'Bearer ' + SITE_KEY } });
    out.site = r.status;
  } catch (e) { out.site = 'error'; }
  try {
    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) { await lib.db('galleries?select=id&limit=1'); out.gallery = 200; }
    else out.gallery = 'skip';
  } catch (e) { out.gallery = 'error'; }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: true, ...out });
};
