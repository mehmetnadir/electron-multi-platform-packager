'use strict';

/**
 * R2 S3 istemcisi — bağımlılıksız (yalnız node çekirdeği + global fetch), AWS SigV4.
 * (2026-10-21, Web-Z kendi kova planı Faz 1.3/1.4.)
 *
 * Kova: ydsdigital hesabındaki var olan `ydsdigital` kovası (K-B düzeltmesi 21.10). Jeton kovanın
 * tamamına yazabildiği için bu istemci YAZMAYI kodla sınırlar: anahtar `webz/` ile başlamıyorsa
 * PUT ve CopyObject reddedilir (`softwares/` altındaki canlı indirmeler korunur). Silme yöntemi YOK.
 *
 * Kimlik: `~/.config/webz-r2/kimlik.json` (600) {endpoint, bucket, accessKeyId, secretAccessKey}.
 * Değer basılmaz.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const YAZMA_ONEKI = 'webz/';
const BOS_GOVDE_SHA = crypto.createHash('sha256').update('').digest('hex');

const sha256hex = (v) => crypto.createHash('sha256').update(v).digest('hex');
const hmac = (k, v) => crypto.createHmac('sha256', k).update(v).digest();

/** RFC 3986 kodlama (S3 kanonik URI: `/` korunur). SAF. */
function s3Kodla(metin, slashKoru = true) {
  return encodeURIComponent(metin)
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%2F/g, slashKoru ? '/' : '%2F');
}

/** Yazma kapısı: yalnız `webz/` öneki, `..`/boş parça/çift bölü yok. SAF. */
function yazmaAnahtariGecerli(anahtar) {
  const a = String(anahtar || '');
  if (!a.startsWith(YAZMA_ONEKI)) return false;
  return !a.split('/').some((p) => p === '' || p === '.' || p === '..');
}

/**
 * SigV4 imzalı başlıklar. SAF (zaman dışarıdan verilir). `host` döndürülmez (fetch koyar).
 * @returns {Record<string,string>}
 */
function imzala({
  yontem, url, basliklar = {}, govdeSha = 'UNSIGNED-PAYLOAD', kimlik, simdi = new Date(), bolge = 'auto',
}) {
  const u = new URL(url);
  const amzTarih = simdi.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const gun = amzTarih.slice(0, 8);
  const h = {};
  for (const [k, v] of Object.entries(basliklar)) h[k.toLowerCase()] = String(v).trim();
  h.host = u.host;
  h['x-amz-date'] = amzTarih;
  h['x-amz-content-sha256'] = govdeSha;
  const adlar = Object.keys(h).sort();
  const kanonikBaslik = adlar.map((k) => `${k}:${h[k]}\n`).join('');
  const imzaliBasliklar = adlar.join(';');
  const sorgu = [...u.searchParams.entries()]
    .map(([k, v]) => [s3Kodla(k, false), s3Kodla(v, false)])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const kanonik = [yontem, u.pathname, sorgu, kanonikBaslik, imzaliBasliklar, govdeSha].join('\n');
  const kapsam = `${gun}/${bolge}/s3/aws4_request`;
  const imzaMetni = ['AWS4-HMAC-SHA256', amzTarih, kapsam, sha256hex(kanonik)].join('\n');
  const anahtar = hmac(hmac(hmac(hmac(`AWS4${kimlik.secretAccessKey}`, gun), bolge), 's3'), 'aws4_request');
  const imza = crypto.createHmac('sha256', anahtar).update(imzaMetni).digest('hex');
  const sonuc = { ...h };
  delete sonuc.host;
  sonuc.authorization = `AWS4-HMAC-SHA256 Credential=${kimlik.accessKeyId}/${kapsam}, `
    + `SignedHeaders=${imzaliBasliklar}, Signature=${imza}`;
  return sonuc;
}

function kimlikOku(yol = path.join(os.homedir(), '.config', 'webz-r2', 'kimlik.json')) {
  const k = JSON.parse(fs.readFileSync(yol, 'utf8'));
  for (const a of ['endpoint', 'bucket', 'accessKeyId', 'secretAccessKey']) {
    if (!k[a]) throw new Error(`R2 kimliği eksik alan: ${a} (${yol})`);
  }
  return k;
}

function xmlCoz(s) {
  return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** ListObjectsV2 XML'inden nesneler. SAF. */
function listeCoz(xml) {
  const metin = String(xml);
  const nesneler = [];
  for (const m of metin.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const al = (ad) => {
      const r = m[1].match(new RegExp(`<${ad}>([\\s\\S]*?)</${ad}>`));
      return r ? r[1] : '';
    };
    nesneler.push({
      anahtar: xmlCoz(al('Key')),
      boyut: Number(al('Size')),
      etag: xmlCoz(al('ETag')).replace(/"/g, ''),
    });
  }
  const kesik = /<IsTruncated>true<\/IsTruncated>/.test(metin);
  const devam = (metin.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/) || [])[1];
  const onekler = [...metin.matchAll(/<CommonPrefixes>\s*<Prefix>([\s\S]*?)<\/Prefix>/g)]
    .map((m) => xmlCoz(m[1]));
  return { nesneler, devam: kesik && devam ? xmlCoz(devam) : null, onekler };
}

/**
 * İstek başına zaman aşımı (ms): taban + gövde boyutu payı (MB başına `mbMs`). SAF.
 * 21.10 72378-30 ölçümü: son `_surum.json` PUT'u (birkaç KB) ~106 sn asılı kaldı; eski tek
 * 120 sn zaman aşımı yeniden denemeye fırsat bırakmıyordu. Küçük istek 20 sn'de kesilir, büyük
 * gövde (sayfa PNG'si, ses) boyutuyla orantılı süre alır.
 */
function istekSuresi(bayt, { tabanMs = 20000, mbMs = 2000 } = {}) {
  return tabanMs + Math.ceil((bayt || 0) / (1024 * 1024)) * mbMs;
}

/** Yeniden denenecek mi? Ağ hatası / zaman aşımı / 429 / 5xx evet; diğer 4xx hayır. SAF. */
function yenidenDenenir({ hata, durum }) {
  if (hata) return true;
  return durum === 429 || (durum >= 500 && durum <= 599);
}

/** İstemci. `fetchFn` testte enjekte edilir. */
function istemci({
  kimlik = kimlikOku(), fetchFn = (u, i) => fetch(u, i), tabanMs = 20000, deneme = 3,
  bekle = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {},
} = {}) {
  const taban = `${kimlik.endpoint.replace(/\/$/, '')}/${kimlik.bucket}`;
  const nesneUrl = (anahtar) => `${taban}/${s3Kodla(anahtar)}`;

  // PUT/COPY/GET/HEAD/LIST aynı anahtara aynı içerikle tekrarlanabilir (eşgüçlü): yeniden deneme
  // güvenli. Gövde Buffer'dır (akış değil), her denemede yeniden gönderilir. İmza her denemede
  // yeniden hesaplanır (x-amz-date taze).
  async function istek(yontem, url, { basliklar = {}, govde } = {}) {
    const govdeSha = govde ? 'UNSIGNED-PAYLOAD' : BOS_GOVDE_SHA;
    const sure = istekSuresi(govde ? govde.length : 0, { tabanMs });
    let son = null;
    for (let i = 1; i <= deneme; i++) {
      const imzali = imzala({ yontem, url, basliklar, govdeSha, kimlik });
      try {
        const r = await fetchFn(url, { method: yontem, headers: imzali, body: govde, signal: AbortSignal.timeout(sure) });
        if (i === deneme || !yenidenDenenir({ durum: r.status })) return r;
        son = `HTTP ${r.status}`;
        try { await r.arrayBuffer(); } catch { /* gövde zaten kapalı */ }
      } catch (e) {
        if (i === deneme) throw e;
        son = e && e.name === 'TimeoutError' ? `zaman aşımı ${sure} ms` : (e && e.message) || String(e);
      }
      log(`R2 ${yontem} yeniden deneme ${i}/${deneme - 1}: ${son}`);
      await bekle(1000 * (2 * i - 1));
    }
    throw new Error(`R2 ${yontem}: ${son}`);
  }

  return {
    /** PUT; R2 Content-MD5'i doğrular (bozuk aktarım 400). Döner: ETag (md5 hex). */
    async koy(anahtar, veri, { icerikTuru = 'application/octet-stream', md5hex } = {}) {
      if (!yazmaAnahtariGecerli(anahtar)) throw new Error(`yazma kapısı: '${anahtar}' webz/ önekinde değil`);
      const m = md5hex || crypto.createHash('md5').update(veri).digest('hex');
      const r = await istek('PUT', nesneUrl(anahtar), {
        govde: veri,
        basliklar: {
          'content-type': icerikTuru,
          'content-md5': Buffer.from(m, 'hex').toString('base64'),
        },
      });
      if (!r.ok) throw new Error(`R2 PUT ${anahtar}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
      return (r.headers.get('etag') || '').replace(/"/g, '');
    },
    /** Sunucu tarafı kopya (aynı kova). Üst veri (Content-Type) kaynaktan kopyalanır. */
    async kopyala(kaynak, hedef) {
      if (!yazmaAnahtariGecerli(hedef)) throw new Error(`yazma kapısı: '${hedef}' webz/ önekinde değil`);
      const basliklar = { 'x-amz-copy-source': `/${kimlik.bucket}/${s3Kodla(kaynak)}` };
      const r = await istek('PUT', nesneUrl(hedef), { basliklar });
      const metin = await r.text();
      if (!r.ok || /<Error>/.test(metin)) {
        throw new Error(`R2 COPY ${kaynak} → ${hedef}: HTTP ${r.status} ${metin.slice(0, 200)}`);
      }
      return ((metin.match(/<ETag>([^<]+)<\/ETag>/) || [])[1] || '').replace(/&quot;|"/g, '');
    },
    /** GET; yoksa null. */
    async al(anahtar) {
      const r = await istek('GET', nesneUrl(anahtar));
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`R2 GET ${anahtar}: HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    },
    /** HEAD; yoksa null. */
    async bak(anahtar) {
      const r = await istek('HEAD', nesneUrl(anahtar));
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`R2 HEAD ${anahtar}: HTTP ${r.status}`);
      return {
        boyut: Number(r.headers.get('content-length')),
        etag: (r.headers.get('etag') || '').replace(/"/g, ''),
        icerikTuru: r.headers.get('content-type') || '',
      };
    },
    /** ListObjectsV2 (sayfalı). `ayrac` verilirse CommonPrefixes de döner. */
    async listele(onek, { ayrac } = {}) {
      const nesneler = [];
      const onekler = [];
      let devam = null;
      for (let i = 0; i < 10000; i++) {
        const u = new URL(taban);
        u.searchParams.set('list-type', '2');
        u.searchParams.set('prefix', onek);
        u.searchParams.set('max-keys', '1000');
        if (ayrac) u.searchParams.set('delimiter', ayrac);
        if (devam) u.searchParams.set('continuation-token', devam);
        const r = await istek('GET', u.toString());
        if (!r.ok) throw new Error(`R2 LIST ${onek}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
        const c = listeCoz(await r.text());
        nesneler.push(...c.nesneler);
        onekler.push(...c.onekler);
        devam = c.devam;
        if (!devam) break;
      }
      return { nesneler, onekler };
    },
  };
}

module.exports = {
  YAZMA_ONEKI, s3Kodla, yazmaAnahtariGecerli, imzala, kimlikOku, listeCoz, istemci, istekSuresi, yenidenDenenir,
};
