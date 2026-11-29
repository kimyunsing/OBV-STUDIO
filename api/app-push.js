// OBVIO 운영 앱 푸시 발송 도우미 — 외부 패키지 없이 Web Push(RFC 8291 aes128gcm + VAPID)를 보냅니다.
// 예약 서버(Apps Script)는 타원곡선 암호 연산을 못 해서, 그 계산만 이 함수가 대신합니다.
// 이 함수는 아무것도 저장하지 않습니다. 비공개 키는 요청마다 예약 서버가 보내며, 기록하지 않습니다.
const crypto = require('crypto');

const ALLOWED_PUSH_HOSTS = [
  /(^|\.)push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
];
const SUBJECT = 'mailto:obviostudio.site@gmail.com';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (s) => Buffer.from(String(s || ''), 'base64url');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

function keyPairFromPrivate(privB64u) {
  const d = fromB64u(privB64u);
  if (d.length !== 32) throw new Error('bad key');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(d);
  const pub = ecdh.getPublicKey(); // 65바이트 (0x04 || X || Y)
  const jwk = { kty: 'EC', crv: 'P-256', d: b64u(d), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) };
  return { publicKey: b64u(pub), privateKey: crypto.createPrivateKey({ key: jwk, format: 'jwk' }) };
}

function vapidHeader(endpoint, kp) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: kp.privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${kp.publicKey}`;
}

function encrypt(sub, payload) {
  const uaPublic = fromB64u(sub.keys.p256dh);
  const authSecret = fromB64u(sub.keys.auth);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new Error('bad subscription');
  const as = crypto.createECDH('prime256v1');
  as.generateKeys();
  const asPublic = as.getPublicKey();
  const shared = as.computeSecret(uaPublic);
  const prkKey = hmac(authSecret, shared);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const salt = crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, ct]);
}

function allowedEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && ALLOWED_PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch (e) {
    return false;
  }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const kp = keyPairFromPrivate(b.priv);
    if (b.op === 'pub') return res.status(200).json({ ok: true, publicKey: kp.publicKey });
    if (b.op !== 'send') return res.status(400).json({ ok: false });

    const subs = (Array.isArray(b.subs) ? b.subs : []).slice(0, 20);
    const payload = JSON.stringify({ title: String(b.title || 'OBVIO').slice(0, 80), body: String(b.body || '').slice(0, 600), url: String(b.url || '/app/').slice(0, 200) });
    let sent = 0;
    const gone = [];
    await Promise.all(subs.map(async (sub) => {
      if (!sub || !sub.endpoint || !sub.keys || !allowedEndpoint(sub.endpoint)) return;
      try {
        const r = await fetch(sub.endpoint, {
          method: 'POST',
          headers: {
            Authorization: vapidHeader(sub.endpoint, kp),
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            TTL: '43200',
            Urgency: 'high',
          },
          body: encrypt(sub, payload),
        });
        if (r.status >= 200 && r.status < 300) sent += 1;
        else if (r.status === 404 || r.status === 410) gone.push(sub.endpoint);
      } catch (e) { /* 한 기기 실패는 나머지에 영향 없음 */ }
    }));
    return res.status(200).json({ ok: true, sent, gone });
  } catch (e) {
    return res.status(400).json({ ok: false });
  }
};
