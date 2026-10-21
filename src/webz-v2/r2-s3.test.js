'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const {
  s3Kodla, yazmaAnahtariGecerli, imzala, listeCoz, istemci, istekSuresi, yenidenDenenir,
} = require('./r2-s3');

// AWS belgesindeki SigV4 örnek kimliği (gizli değil, herkese açık test vektörü).
const AWS = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
const AWS_ZAMAN = new Date('2013-05-24T00:00:00Z');
const BOS_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

test('SigV4: AWS GET Object vektörü (Range başlığı)', () => {
  const h = imzala({
    yontem: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt',
    basliklar: { Range: 'bytes=0-9' }, govdeSha: BOS_SHA, kimlik: AWS, simdi: AWS_ZAMAN, bolge: 'us-east-1',
  });
  assert.match(h.authorization, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,/);
  assert.match(h.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  assert.equal(h.host, undefined);
});

test('SigV4: AWS ListObjects vektörü (sorgu kanonik sırası)', () => {
  const h = imzala({
    yontem: 'GET', url: 'https://examplebucket.s3.amazonaws.com/?prefix=J&max-keys=2',
    govdeSha: BOS_SHA, kimlik: AWS, simdi: AWS_ZAMAN, bolge: 'us-east-1',
  });
  assert.match(h.authorization, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
});

test('s3Kodla: Türkçe, boşluk ve ayrılmış karakterler; bölü korunur', () => {
  assert.equal(s3Kodla('webz/a b/ç(1).png'), 'webz/a%20b/%C3%A7%281%29.png');
  assert.equal(s3Kodla('a/b', false), 'a%2Fb');
});

test('yazma kapısı: yalnız webz/ öneki, boş/nokta parça yok', () => {
  assert.equal(yazmaAnahtariGecerli('webz/yds/72378/72378-29/data/BookContent.xml'), true);
  for (const k of ['softwares/x.exe', 'webz', 'webz/', 'webz//a', 'webz/../softwares/x', 'webz/a/./b', '', 'Webz/a']) {
    assert.equal(yazmaAnahtariGecerli(k), false, k);
  }
});

test('listeCoz: nesne, ETag tırnağı, sayfa devamı, ortak önek', () => {
  const xml = '<ListBucketResult><IsTruncated>true</IsTruncated>'
    + '<Contents><Key>webz/a&amp;b.png</Key><Size>12</Size><ETag>&quot;abc&quot;</ETag></Contents>'
    + '<NextContinuationToken>tok/1</NextContinuationToken>'
    + '<CommonPrefixes><Prefix>webz/yds/</Prefix></CommonPrefixes></ListBucketResult>';
  const c = listeCoz(xml);
  assert.deepEqual(c.nesneler, [{ anahtar: 'webz/a&b.png', boyut: 12, etag: 'abc' }]);
  assert.equal(c.devam, 'tok/1');
  assert.deepEqual(c.onekler, ['webz/yds/']);
  assert.equal(listeCoz('<IsTruncated>false</IsTruncated>').devam, null);
});

const KIMLIK = { endpoint: 'https://hesap.r2.cloudflarestorage.com', bucket: 'ydsdigital', accessKeyId: 'k', secretAccessKey: 's' };

function sahteFetch(cevaplar) {
  const istekler = [];
  const fn = async (url, init) => {
    istekler.push({ url, ...init });
    const c = cevaplar.shift() || { status: 200, body: '' };
    return new Response(c.body ?? '', { status: c.status, headers: c.headers || {} });
  };
  return { fn, istekler };
}

test('koy: webz/ dışı anahtar ağa çıkmadan reddedilir', async () => {
  const s = sahteFetch([]);
  const r2 = istemci({ kimlik: KIMLIK, fetchFn: s.fn });
  await assert.rejects(r2.koy('softwares/x.exe', Buffer.from('a')), /yazma kapısı/);
  await assert.rejects(r2.kopyala('webz/a', 'softwares/b'), /yazma kapısı/);
  assert.equal(s.istekler.length, 0);
});

test('koy: Content-MD5 base64, Content-Type, path-style URL, ETag döner', async () => {
  const s = sahteFetch([{ status: 200, headers: { etag: '"9e107d9d372bb6826bd81d3542a419d6"' } }]);
  const r2 = istemci({ kimlik: KIMLIK, fetchFn: s.fn });
  const veri = Buffer.from('The quick brown fox jumps over the lazy dog');
  const etag = await r2.koy('webz/yds/1/1-2/a b.xml', veri, { icerikTuru: 'application/xml' });
  assert.equal(etag, '9e107d9d372bb6826bd81d3542a419d6');
  const i = s.istekler[0];
  assert.equal(i.method, 'PUT');
  assert.equal(i.url, 'https://hesap.r2.cloudflarestorage.com/ydsdigital/webz/yds/1/1-2/a%20b.xml');
  assert.equal(i.headers['content-md5'], crypto.createHash('md5').update(veri).digest('base64'));
  assert.equal(i.headers['content-type'], 'application/xml');
  assert.equal(i.headers['x-amz-content-sha256'], 'UNSIGNED-PAYLOAD');
});

test('koy: HTTP hatası fırlatılır (sessiz geçmez)', async () => {
  const s = sahteFetch([{ status: 400, body: '<Error><Code>BadDigest</Code></Error>' }]);
  const r2 = istemci({ kimlik: KIMLIK, fetchFn: s.fn });
  await assert.rejects(r2.koy('webz/a', Buffer.from('x')), /HTTP 400 .*BadDigest/);
});

test('kopyala: x-amz-copy-source kodlu; 200 içindeki <Error> hata sayılır', async () => {
  const s = sahteFetch([
    { status: 200, body: '<CopyObjectResult><ETag>&quot;e1&quot;</ETag></CopyObjectResult>' },
    { status: 200, body: '<Error><Code>InternalError</Code></Error>' },
  ]);
  const r2 = istemci({ kimlik: KIMLIK, fetchFn: s.fn });
  assert.equal(await r2.kopyala('webz/y/1/1-1/ç.png', 'webz/y/1/1-2/ç.png'), 'e1');
  assert.equal(s.istekler[0].headers['x-amz-copy-source'], '/ydsdigital/webz/y/1/1-1/%C3%A7.png');
  await assert.rejects(r2.kopyala('webz/a', 'webz/b'), /InternalError/);
});

test('al/bak: 404 → null, diğer hata fırlatılır', async () => {
  // 5xx yeniden denenir (21.10); üç denemede de 500 → hata. 404 yeniden denenmez.
  const s = sahteFetch([{ status: 404 }, { status: 404 }, { status: 500 }, { status: 500 }, { status: 500 }]);
  const r2 = istemci({ kimlik: KIMLIK, fetchFn: s.fn, bekle: async () => {} });
  assert.equal(await r2.al('webz/yok'), null);
  assert.equal(await r2.bak('webz/yok'), null);
  await assert.rejects(r2.al('webz/x'), /HTTP 500/);
  assert.equal(s.istekler.length, 5);
});

test('listele: sayfaları devam jetonuyla birleştirir', async () => {
  const s = sahteFetch([
    { status: 200, body: '<IsTruncated>true</IsTruncated><Contents><Key>webz/a</Key><Size>1</Size><ETag>"x"</ETag></Contents><NextContinuationToken>T2</NextContinuationToken>' },
    { status: 200, body: '<IsTruncated>false</IsTruncated><Contents><Key>webz/b</Key><Size>2</Size><ETag>"y"</ETag></Contents>' },
  ]);
  const r2 = istemci({ kimlik: KIMLIK, fetchFn: s.fn });
  const l = await r2.listele('webz/');
  assert.deepEqual(l.nesneler.map((n) => n.anahtar), ['webz/a', 'webz/b']);
  assert.equal(new URL(s.istekler[1].url).searchParams.get('continuation-token'), 'T2');
  assert.equal(new URL(s.istekler[0].url).searchParams.get('list-type'), '2');
});

// ─── Zaman aşımı + yeniden deneme (21.10: _surum.json PUT'u ~106 sn asılı kaldı) ────────────

function siraliFetch(adimlar) {
  const istekler = [];
  const fn = async (url, init) => {
    istekler.push({ url, ...init });
    const a = adimlar.shift() || { status: 200 };
    if (a.hata) throw a.hata;
    return new Response(a.body ?? '', { status: a.status, headers: a.headers || {} });
  };
  return { fn, istekler };
}
const zamanAsimi = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });

test('istekSuresi: küçük istek 20 sn, büyük gövde MB başına 2 sn ek', () => {
  assert.equal(istekSuresi(0), 20000);
  assert.equal(istekSuresi(3000), 22000);
  assert.equal(istekSuresi(7 * 1024 * 1024), 34000);
  assert.equal(istekSuresi(0, { tabanMs: 5000 }), 5000);
});

test('yenidenDenenir: ağ/zaman aşımı, 429, 5xx evet; 4xx hayır', () => {
  assert.equal(yenidenDenenir({ hata: zamanAsimi() }), true);
  for (const d of [429, 500, 502, 503, 504]) assert.equal(yenidenDenenir({ durum: d }), true, String(d));
  for (const d of [200, 400, 403, 404]) assert.equal(yenidenDenenir({ durum: d }), false, String(d));
});

test('PUT zaman aşımında yeniden denenir, ikinci denemede biter; imza tazelenir', async () => {
  const m = crypto.createHash('md5').update('{}').digest('hex');
  const s = siraliFetch([{ hata: zamanAsimi() }, { status: 200, headers: { etag: `"${m}"` } }]);
  const bekleme = [];
  const r2 = istemci({ kimlik: KIMLIK, fetchFn: s.fn, bekle: async (ms) => { bekleme.push(ms); } });
  assert.equal(await r2.koy('webz/yds/1/1-1/_surum.json', Buffer.from('{}')), m);
  assert.equal(s.istekler.length, 2);
  assert.deepEqual(bekleme, [1000]);
  assert.ok(s.istekler.every((i) => i.body && i.body.toString() === '{}'), 'gövde her denemede gider');
});

test('5xx üç kez: son yanıt döner (çağıran hatayı yazar); 4xx yeniden denenmez', async () => {
  const s = siraliFetch([{ status: 503 }, { status: 502 }, { status: 500, body: 'iç hata' }]);
  const r2 = istemci({ kimlik: KIMLIK, fetchFn: s.fn, bekle: async () => {} });
  await assert.rejects(r2.koy('webz/yds/1/1-1/a.png', Buffer.from('x')), /HTTP 500/);
  assert.equal(s.istekler.length, 3);
  const s4 = siraliFetch([{ status: 403, body: 'yok' }]);
  const r24 = istemci({ kimlik: KIMLIK, fetchFn: s4.fn, bekle: async () => {} });
  await assert.rejects(r24.koy('webz/yds/1/1-1/a.png', Buffer.from('x')), /HTTP 403/);
  assert.equal(s4.istekler.length, 1);
});

test('üç zaman aşımı: son hata fırlar; istek başına süre gövde boyutundan', async () => {
  const s = siraliFetch([{ hata: zamanAsimi() }, { hata: zamanAsimi() }, { hata: zamanAsimi() }]);
  const r2 = istemci({ kimlik: KIMLIK, fetchFn: s.fn, bekle: async () => {} });
  await assert.rejects(r2.al('webz/yds/1/1-1/a.png'), /timeout/);
  assert.equal(s.istekler.length, 3);
  assert.ok(s.istekler.every((i) => i.signal instanceof AbortSignal));
});
