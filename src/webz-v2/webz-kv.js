'use strict';

/**
 * WEB-Z KV (Cloudflare Workers KV `BOOK_DATA`, anahtar `page:<sc>`) SALT OKUMA erişimi.
 * (2026-09-27, koordinatör — Adım 1 açık kalan madde: set tanımının TEK kaynağı artık burası,
 * `books.*.assetId` — arşiv (`kaynak-arsivi.js`) yalnız A2/eşlik kıyası için kalıyor, alt kitap
 * LİSTESİ artık arşiv menüsünden ÇÖZÜLMÜYOR.)
 *
 * NASIL: gerçek ağ book-update projesindeki YEREL wrangler binary'si (`node_modules/.bin/wrangler`)
 * alt süreç olarak çağrılarak `kv key get`/`kv key list`/`kv bulk get --remote` ile okunur — iki
 * Cloudflare hesabı (ydsdigital, ndr.ist) AYNA (27.09 ölçüldü: 50/50 anahtar birebir aynı),
 * hangisi kullanılırsa kullanılsın sonuç aynı; varsayılan ydsdigital. YAZMA YOK — `--remote` ile
 * yalnız GET/LIST, `wrangler kv key put`/`bulk put` HİÇ ÇAĞRILMAZ.
 *
 * TEST EDİLEBİLİRLİK: gerçek ağa giden tek fonksiyonlar `varsayilanTekGetir`/`varsayilanListele`/
 * `varsayilanTopluGetir` — üstündeki her fonksiyon bunları enjekte edilebilir parametre olarak
 * alır (testler sahte okuyucu verir, ağa/CLI'ye HİÇ gidilmez).
 */

const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');

const VARSAYILAN_WRANGLER_DIZIN = process.env.WEBZ_KV_WRANGLER_DIZIN
  || path.join(os.homedir(), '01dev/book-update/services/cloudflare-worker');
const VARSAYILAN_WRANGLER_CONFIG = process.env.WEBZ_KV_WRANGLER_CONFIG || 'wrangler.ydsdigital.toml';
const KV_BINDING = 'BOOK_DATA';

/** `wrangler <args>` çalıştırır (yerel proje binary'si, cwd = wrangler config'in bulunduğu dizin). */
function calistir(args, { dizin }) {
  return new Promise((resolve, reject) => {
    const bin = path.join(dizin, 'node_modules/.bin/wrangler');
    execFile(bin, args, {
      cwd: dizin, maxBuffer: 64 * 1024 * 1024, timeout: 30000,
    }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`wrangler ${args.join(' ')} başarısız: ${(stderr || err.message || '').trim()}`));
        return;
      }
      resolve(stdout);
    });
  });
}

/**
 * Gerçek ağ: tek anahtarı `wrangler kv key get --remote` ile okur. Anahtar yoksa `null` döner.
 * @param {string} anahtar örn. `page:5cnam`
 * @returns {Promise<string|null>} ham (JSON metni) değer, yoksa null
 */
async function varsayilanTekGetir(anahtar, {
  dizin = VARSAYILAN_WRANGLER_DIZIN, config = VARSAYILAN_WRANGLER_CONFIG,
} = {}) {
  try {
    const out = await calistir(['kv', 'key', 'get', anahtar, '--binding', KV_BINDING, '--config', config, '--remote'], { dizin });
    return out;
  } catch (e) {
    if (/not found|does not exist|key not found/i.test(e.message)) return null;
    throw e;
  }
}

/**
 * Gerçek ağ: `page:` önekli TÜM anahtar adlarını döner (`wrangler kv key list --remote`).
 * @returns {Promise<string[]>}
 */
async function varsayilanListele({
  dizin = VARSAYILAN_WRANGLER_DIZIN, config = VARSAYILAN_WRANGLER_CONFIG,
} = {}) {
  const out = await calistir(['kv', 'key', 'list', '--binding', KV_BINDING, '--config', config, '--remote', '--prefix', 'page:'], { dizin });
  return JSON.parse(out).map((k) => k.name);
}

/**
 * Gerçek ağ: verilen anahtar listesini `wrangler kv bulk get` ile TEK seferde okur (anahtar
 * listesi geçici bir dosyaya yazılır — wrangler'ın kendi girdi biçimi). CLI çıktısına eklediği
 * "Success!" satırı ayrıştırılmadan ÖNCE kırpılır.
 * @param {string[]} anahtarlar
 * @returns {Promise<Object<string,string>>} `{anahtar: ham JSON metni}`
 */
async function varsayilanTopluGetir(anahtarlar, {
  dizin = VARSAYILAN_WRANGLER_DIZIN, config = VARSAYILAN_WRANGLER_CONFIG,
} = {}) {
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'webz-kv-bulk-'));
  const dosya = path.join(gecici, 'anahtarlar.json');
  fs.writeFileSync(dosya, JSON.stringify(anahtarlar));
  const out = await calistir(['kv', 'bulk', 'get', dosya, '--binding', KV_BINDING, '--config', config, '--remote'], { dizin });
  const idx = out.indexOf('\nSuccess!');
  const temiz = idx >= 0 ? out.slice(0, idx) : out;
  return JSON.parse(temiz);
}

/**
 * Bir `sc` için Web-Z set kaydını döner. SAF DEĞİL (ağ), ama `tekGetir` enjekte edilebilir.
 * @param {string} sc
 * @param {{tekGetir?: Function}} [o]
 * @returns {Promise<{sc: string, kayit: object}|null>} kayıt yoksa `null`
 */
async function scIleGetir(sc, { tekGetir = varsayilanTekGetir, ...o } = {}) {
  const ham = await tekGetir(`page:${sc}`, o);
  if (ham == null) return null;
  let kayit;
  try { kayit = JSON.parse(ham); } catch (e) { throw new Error(`webz-kv: page:${sc} JSON değil: ${e.message}`); }
  return { sc, kayit };
}

/**
 * Bir panel/set ID'sinden (KV kaydındaki üst-düzey `bookId` alanı — 27.09 ölçüldü: bizim/
 * keypanel'in kullandığı set numarasıyla BİREBİR aynı, örn. 45540) `sc`'yi bulur. TÜM `page:`
 * kayıtları taranır (yalnız ~50 kayıt, ucuz — tek bulk get). SAF DEĞİL (ağ), `listele`/`topluGetir`
 * enjekte edilebilir.
 * @param {string|number} panelId
 * @param {{listele?: Function, topluGetir?: Function}} [o]
 * @returns {Promise<{sc: string, kayit: object}|null>} bulunamazsa `null`
 */
async function panelIdIleBul(panelId, { listele = varsayilanListele, topluGetir = varsayilanTopluGetir, ...o } = {}) {
  const anahtarlar = await listele(o);
  if (!anahtarlar.length) return null;
  const ham = await topluGetir(anahtarlar, o);
  for (const anahtar of Object.keys(ham)) {
    let kayit;
    try { kayit = JSON.parse(ham[anahtar]); } catch (e) { continue; } // eslint-disable-line no-continue
    if (kayit && String(kayit.bookId) === String(panelId)) {
      return { sc: anahtar.replace(/^page:/, ''), kayit };
    }
  }
  return null;
}

/**
 * Bir Web-Z set kaydından alt kitap listesini (`books.*.assetId`) çıkarır. SAF.
 * @param {object} kayit `scIleGetir`/`panelIdIleBul`'un döndürdüğü `.kayit`
 * @returns {Array<{kitap: string, id: string, baslik: string|null}>} `kitap` = KV'deki anahtar
 *   (`book1`, `book2`, …) — SIRALAMA garantisi YOK, yalnız etiketleme amaçlı.
 */
function kitaplariCoz(kayit) {
  if (!kayit || typeof kayit.books !== 'object' || !kayit.books) return [];
  return Object.keys(kayit.books).map((kitap) => ({
    kitap,
    id: String(kayit.books[kitap].assetId),
    baslik: kayit.books[kitap].title || null,
  }));
}

module.exports = {
  varsayilanTekGetir,
  varsayilanListele,
  varsayilanTopluGetir,
  scIleGetir,
  panelIdIleBul,
  kitaplariCoz,
};
