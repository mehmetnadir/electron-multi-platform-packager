'use strict';

/**
 * SET GÜNCELLEYİCİ — kurulu paketin İÇİNDE, Electron ana sürecinde koşar.
 *
 * Sözleşme: `.claude/docs/kitap-guncelleme-sozlesmesi.md` (2026-09-21 düzeltmesi)
 *
 * NE GÜNCELLENİR: setin **kabuğu** (uygulamanın açılması için gereken her şey —
 * tanım TEK kaynakta: `src/packaging/set-kabuk.js`; kök dosyaları + beyaz listedeki
 * kök dizinler, `_` ile başlayan yedek dizinler HARİÇ) ve setin **üyeliği** (kitap eklendi / çıkarıldı). Kitapların İÇERİĞİ bu kanaldan
 * güncellenmez — her kitap kendi ucundan bakımını sürdürür.
 *
 * İKİ KADEME (ağ ekonomisi):
 *   1) `surum.json` (birkaç yüz bayt) — yerel damga ile aynıysa BURADA DURULUR,
 *      manifest hiç indirilmez.
 *   2) `manifest.json` — `kabuk[]` içinden yalnız sha256'sı yerelden farklı
 *      dosyalar, `kitaplar[]` içinden yalnız ekle/çıkar kararları uygulanır.
 *
 * SIRA ZORUNLU (sözleşme §5): **önce kitap verisi, sonra kabuk.** Ters sırada
 * menü henüz yerinde olmayan bir kitabı gösterir. Üyelik adımlarından biri bile
 * başarısızsa kabuğa HİÇ DOKUNULMAZ ve yapılan üyelik hamleleri GERİ ALINIR —
 * böylece ne hayalet menü maddesi ne de yarım inmiş kitap kalır.
 *
 * TASARIM KARARLARI (ihlali arıza sayılır):
 *   • Node stdlib dışında bağımlılık YOK (bu dosya pakete olduğu gibi kopyalanır).
 *   • Ağ ve fs DIŞARIDAN enjekte edilebilir (`getir`, `arsiviIndir`, `fs`) — ama
 *     varsayılanları gerçek `http/https` ve gerçek `fs.promises`'tır. Testlerin bir
 *     kısmı GERÇEK HTTP sunucusu + GERÇEK geçici dizinle koşar; taşıma katmanı
 *     mock'la gizlenmez.
 *   • Hiçbir istisna dışarı sızmaz. 404 / ağ hatası / bozuk JSON / zaman aşımı →
 *     güncelleme atlanır, uygulama normal açılır.
 *   • Atomik yazım: geçici ada indir → boyut + sha256 doğrula → `rename`.
 *     Doğrulama tutmazsa HEDEFE DOKUNULMAZ.
 *   • Varsayılan RET: `yol`/`dizin` `..` içeriyorsa, mutlaksa, kök dışına
 *     çıkıyorsa, sha256/boyut alanı eksik-bozuksa → o öğe atlanır.
 *   • `setKimligi` yoksa kanal HİÇ çalışmaz ve GÜNLÜĞE yazılır. Sessiz atlama yasak.
 *   • Üyelik silmesi `EMPP_GUNCELLEME_SILME` kapısına TABİ DEĞİLDİR (karar
 *     manifestten açıkça gelir). O kapı yalnız kabuk artıkları içindir.
 *
 * İMZA (sözleşme G4, 2026-09-26): `manifest.json` ed25519 ile İMZALI olmalıdır. İmza
 * `manifest.json.sig` ucunda, manifestin HAM baytları üzerinde, base64 metin olarak durur.
 * Açık anahtar pakete gömülüdür (`empp-set.json` → `imza: {alg:'ed25519', acikAnahtar:<SPKI DER
 * base64>}`). Anahtar yoksa/bozuksa kanal HİÇ istek yapmaz; imzasız ya da imzası tutmayan manifest
 * reddedilir. Taban ve üyelik arşivi adresleri yalnız `https:` olabilir (tek istisna: yerel sınama
 * için 127.0.0.1/localhost/::1 üzerinde `http:` — sahada loopback'te sunucu yoktur).
 * `surum.json` imzasızdır: yalnız TETİKTİR, hiçbir dosya ondan yazılmaz.
 *
 * KİMLİK + MONOTON SÜRÜM + YA HEP YA HİÇ (2026-09-26, G yayın ajanının bulduğu üç açık —
 * TÜM kiplerde: Windows yerinde + mac/Pardus örtü):
 *   • İmzası doğru manifest de ancak `kanal == "G"`, `setKimligi == paketin gömülü kimliği`
 *     ve `surum` G3 biçiminde (`2.<panel>.<sayaç>`) + KURULU sürümden KESİN BÜYÜKse uygulanır.
 *     Kurulu sürüm = max(paketin `package.json` sürümü, `empp-set.json` `surum`u (claim), son
 *     uygulanan G sürümü). Aynı anahtarla imzalı ESKİ bir manifestin yeniden oynatılması
 *     (geri alma) ve başka setin manifesti reddedilir.
 *   • Windows'ta da her şey önce `.empp-gecici/` altında hazırlanır (indir + sha256/boyut doğrula
 *     + kitap arşivini aç); TEK bir dosya bile tutmazsa canlı ağaca HİÇ dokunulmaz. Uygulama
 *     kısa bir rename dizisidir (önce kitaplar, sonra kabuk, EN SON `index.html`); günce
 *     (`.empp-gecici/gunce.json`) çöken uygulamayı sonraki açılışta geri sarar. Kesinleşme
 *     noktası damganın atomik yazımıdır.
 *   • Birikimli manifest: aynı sha256 ile kurulmuş `ekle` arşivi yeniden İNDİRİLMEZ (defter:
 *     damganın `kitaplar` alanı; örtüde içerik-adresli nesne).
 *   • `bookN/…` kabuk girdisinin kitabı tabanda yoksa ve aynı manifestte eklenmiyorsa girdi
 *     atlanır — boş kitap dizini oluşmaz.
 *
 * AÇIK MADDE: kitap arşivi diske AKIŞLA iner (`arsiviIndir`), ama arşivi açarken
 * dosya bellekte tutulur (`arsivCoz`). Çok büyük arşivlerde akışlı açma gerekirse
 * `arsivCoz` enjekte edilebilir — çekirdek değişmeden.
 */

const crypto = require('crypto');
const zlib = require('zlib');
const nodePath = require('path');

const ISARET = 'EMPP_SET_GUNCELLEME';
const VARSAYILAN_ZAMAN_ASIMI = 15000;
const VARSAYILAN_SET_ADI = 'empp-set.json';
const DAMGA_ADI = '.empp-set-guncelleme.json';
const GECICI_UZANTI = '.indirme';
const SILINECEK_UZANTI = '.empp-silinecek';
const GECICI_DIZIN = '.empp-gecici';
/** Yerinde uygulamanın güncesi (`.empp-gecici/` içinde) — çöken uygulamayı geri sarmak için. */
const GUNCE_ADI = 'gunce.json';
/** G kanalının adı — manifestte `kanal` alanı (sözleşme G3/G4). */
const KANAL = 'G';
/** G3 sürümü: `2.<panel>.<sayaç>`, sayısal kıyas (tools/g-yayin/g-surum.js ile AYNI desen). */
const G_SURUM_RE = /^2\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
/** `bookN` — kitap dalı adı (kural 8: tabanda olmayan kitaba kabuk dosyası yazılmaz). */
const KITAP_DALI_RE = /^book\d+$/i;
/** Kabuk dosyası üst sınırı — kabuk küçüktür, büyük gövde bozuk uç işaretidir. */
const KABUK_TAVANI = 64 * 1024 * 1024;
const SHA256_RE = /^[0-9a-f]{64}$/i;
/** Manifest imzasının ucu: `<kimlikKoku>/manifest.json` + bu uzantı (sözleşme G4). */
const IMZA_UZANTI = '.sig';
const IMZA_ALG = 'ed25519';
/** `http:`'nin kabul edildiği TEK yer: yerel sınama ucu (sahada loopback'te sunucu yok). */
const YEREL_HOSTLAR = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/* ------------------------------------------------------------------ kapılar */

/** `EMPP_SET_GUNCELLEME` — varsayılan AÇIK, kapatmak için `0`. */
function acikMi(env = process.env) {
  return String(env[ISARET] == null ? '' : env[ISARET]) !== '0';
}

/** `EMPP_GUNCELLEME_SILME` — varsayılan KAPALI. YALNIZ kabuk artıkları için. */
function silmeAcikMi(env = process.env) {
  return String(env.EMPP_GUNCELLEME_SILME == null ? '' : env.EMPP_GUNCELLEME_SILME) === '1';
}

/** `EMPP_GUNCELLEME_ZAMAN_ASIMI` — varsayılan 15000 ms. */
function zamanAsimiCoz(env = process.env) {
  const ham = Number(env.EMPP_GUNCELLEME_ZAMAN_ASIMI);
  return Number.isFinite(ham) && ham > 0 ? Math.floor(ham) : VARSAYILAN_ZAMAN_ASIMI;
}

/** `EMPP_GUNCELLEME_TABANI` env'i pakete gömülü tabanı EZER. */
function tabaniCoz(env = process.env, gomulu = '') {
  const e = env.EMPP_GUNCELLEME_TABANI;
  const secilen = (typeof e === 'string' && e.trim()) ? e.trim() : String(gomulu || '').trim();
  return secilen.replace(/\/+$/, '');
}

/* -------------------------------------------------------------- yol güvenliği */

/**
 * Uzaktan gelen göreli yol güvenli mi? Varsayılan RET.
 * Reddedilenler: boş, `\0`, mutlak (posix `/` veya Windows `C:`), herhangi bir
 * segmenti `..` / `.` / boş olan yollar.
 */
function yolGuvenliMi(yol) {
  if (typeof yol !== 'string') return false;
  const ham = yol.trim();
  if (!ham) return false;
  if (ham.indexOf('\0') !== -1) return false;
  const n = ham.replace(/\\/g, '/');
  if (n.startsWith('/')) return false;
  if (/^[a-zA-Z]:/.test(n)) return false;
  for (const p of n.split('/')) {
    if (p === '' || p === '.' || p === '..') return false;
  }
  return true;
}

/** Kök + göreli yol → mutlak hedef. Kök dışına çıkıyorsa `null` (çift koruma). */
function hedefYoluCoz(kok, yol) {
  if (!yolGuvenliMi(yol)) return null;
  const k = nodePath.resolve(kok);
  const hedef = nodePath.resolve(k, yol.replace(/\\/g, '/'));
  if (hedef === k) return null;
  if (!hedef.startsWith(k + nodePath.sep)) return null;
  return hedef;
}

function sha256(veri) {
  return crypto.createHash('sha256').update(veri).digest('hex');
}

/* ------------------------------------------------------ imza + taşıma (G4) */

/**
 * Uzak adres güvenli mi? `https:` → evet. `http:` yalnız yerel sınama ucunda
 * (127.0.0.1 / localhost / ::1). Diğer her şey (http, ftp, file, bozuk) → HAYIR.
 */
function adresGuvenliMi(adres) {
  try {
    const u = new URL(String(adres));
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:') return YEREL_HOSTLAR.has(u.hostname);
    return false;
  } catch (e) { return false; }
}

/** Gömülü açık anahtarı (SPKI DER, base64) çözer; ed25519 değilse/bozuksa `null`. */
function acikAnahtarCoz(b64) {
  try {
    if (typeof b64 !== 'string' || !b64.trim()) return null;
    const k = crypto.createPublicKey({ key: Buffer.from(b64.trim(), 'base64'), format: 'der', type: 'spki' });
    return k.asymmetricKeyType === IMZA_ALG ? k : null;
  } catch (e) { return null; }
}

/**
 * Manifestin HAM baytları üzerindeki ed25519 imzası tutuyor mu? Saf; istisna fırlatmaz.
 * @param {Buffer|string} govde  manifest.json baytları (JSON'a çevrilmeden ÖNCE)
 * @param {string} imzaMetni     manifest.json.sig içeriği (base64, 64 bayt imza)
 * @param {string} acikAnahtarB64 pakete gömülü SPKI DER base64
 */
function manifestImzasiGecerliMi(govde, imzaMetni, acikAnahtarB64) {
  const k = acikAnahtarCoz(acikAnahtarB64);
  if (!k) return false;
  const temiz = String(imzaMetni == null ? '' : imzaMetni).trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(temiz)) return false;
  const imza = Buffer.from(temiz, 'base64');
  if (imza.length !== 64) return false;
  try { return crypto.verify(null, Buffer.from(govde), k, imza); } catch (e) { return false; }
}

/** Geçici dosya adı üretirken kullanılır — dizin adını zararsız hâle getirir. */
function adiSadelestir(ad) {
  return String(ad).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'ogeler';
}

/**
 * G isteklerinin User-Agent değeri (21.10): Cloudflare'da Windows / Pardus / Mac istemcisi
 * ayrılsın. Biçim `empp-g/<paket sürümü> (<platform>; <arch>; set <setId>)`. Kişisel veri,
 * makine adı, kullanıcı adı YOK; her alan [A-Za-z0-9._+-] dışı karakterden arınır.
 */
function kullaniciAjani({ surum, setKimligi, platform = process.platform,
  arch = process.arch } = {}) {
  const temiz = (v, yedek) => String(v == null ? '' : v)
    .replace(/[^A-Za-z0-9._+-]/g, '').slice(0, 40) || yedek;
  return 'empp-g/' + temiz(surum, 'bilinmiyor') + ' (' + temiz(platform, 'bilinmiyor') + '; '
    + temiz(arch, 'bilinmiyor') + '; set ' + temiz(setKimligi, 'yok') + ')';
}

/** `https.get` seçenekleri: zaman aşımı + (verildiyse) User-Agent başlığı. */
function istekSecenekleri(zamanAsimi, ua) {
  const s = { timeout: zamanAsimi };
  if (typeof ua === 'string' && ua) s.headers = { 'User-Agent': ua };
  return s;
}

/* ------------------------------------------------------- varsayılan bağımlılıklar */

/**
 * Gerçek HTTP/HTTPS getirici (JSON + kabuk dosyaları — küçük gövdeler).
 * Her istek zaman aşımlı; zaman aşımında bağlantı YIKILIR (süresiz askı yasak).
 * @returns {Promise<{durum:number, govde:Buffer}>}
 */
function varsayilanGetir(adres, { zamanAsimi = VARSAYILAN_ZAMAN_ASIMI, ua = '' } = {}) {
  return new Promise((coz, red) => {
    let istemci; let u;
    try {
      u = new URL(String(adres));
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        red(new Error('desteklenmeyen-protokol')); return;
      }
      istemci = u.protocol === 'https:' ? require('https') : require('http');
    } catch (e) { red(new Error('gecersiz-adres')); return; }

    let bitti = false;
    const istek = istemci.get(u.toString(), istekSecenekleri(zamanAsimi, ua), (yanit) => {
      const parcalar = []; let boyut = 0;
      yanit.on('data', (p) => {
        boyut += p.length;
        if (boyut > KABUK_TAVANI) {
          if (!bitti) { bitti = true; try { istek.destroy(new Error('govde-tavani')); } catch (e) {} }
          return;
        }
        parcalar.push(p);
      });
      yanit.on('end', () => {
        if (bitti) return;
        bitti = true;
        coz({ durum: yanit.statusCode, govde: Buffer.concat(parcalar) });
      });
      yanit.on('error', (h) => { if (!bitti) { bitti = true; red(h); } });
    });
    istek.on('timeout', () => { try { istek.destroy(new Error('zaman-asimi')); } catch (e) {} });
    istek.on('error', (h) => { if (!bitti) { bitti = true; red(h); } });
  });
}

/**
 * Kitap arşivini DİSKE AKIŞLA indirir (yüzlerce MB olabilir — bellekte tutulmaz)
 * ve sha256'yı akarken hesaplar.
 * @returns {Promise<{durum:number, boyut:number, ozet:string}>}
 */
function varsayilanArsiviIndir(adres, hedefYolu,
  { zamanAsimi = VARSAYILAN_ZAMAN_ASIMI, ua = '' } = {}) {
  return new Promise((coz, red) => {
    const gercekFs = require('fs');
    let istemci; let u;
    try {
      u = new URL(String(adres));
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        red(new Error('desteklenmeyen-protokol')); return;
      }
      istemci = u.protocol === 'https:' ? require('https') : require('http');
    } catch (e) { red(new Error('gecersiz-adres')); return; }

    let bitti = false;
    const bit = (fn, arg) => { if (!bitti) { bitti = true; fn(arg); } };
    const istek = istemci.get(u.toString(), istekSecenekleri(zamanAsimi, ua), (yanit) => {
      if (yanit.statusCode !== 200) {
        try { yanit.resume(); } catch (e) {}
        bit(coz, { durum: yanit.statusCode, boyut: 0, ozet: '' });
        return;
      }
      const ozetci = crypto.createHash('sha256');
      let boyut = 0;
      const akis = gercekFs.createWriteStream(hedefYolu);
      yanit.on('data', (p) => { boyut += p.length; ozetci.update(p); });
      yanit.on('error', (h) => { try { akis.destroy(); } catch (e) {} bit(red, h); });
      akis.on('error', (h) => bit(red, h));
      akis.on('finish', () => bit(coz, { durum: 200, boyut, ozet: ozetci.digest('hex') }));
      yanit.pipe(akis);
    });
    istek.on('timeout', () => { try { istek.destroy(new Error('zaman-asimi')); } catch (e) {} });
    istek.on('error', (h) => bit(red, h));
  });
}

/** Gerçek dosya sistemi — enjekte edilen `fs` verilmezse bu kullanılır. */
function varsayilanFs() {
  const f = require('fs').promises;
  return {
    readFile: (p) => f.readFile(p),
    writeFile: (p, v) => f.writeFile(p, v),
    rename: (a, b) => f.rename(a, b),
    unlink: (p) => f.unlink(p),
    mkdir: (p, o) => f.mkdir(p, o),
    stat: (p) => f.stat(p),
    readdir: (p) => f.readdir(p),
    rm: (p, o) => f.rm(p, o),
  };
}

/* ------------------------------------------------------------- ZIP çözücü */

/**
 * Asgari ZIP okuyucu — stdlib `zlib` üstünde. Yalnız method 0 (store) ve
 * 8 (deflate). Zip64 desteklenmez; karşılaşılırsa HATA (sessiz yanlış açma yok).
 * @returns {{yol:string, veri:Buffer}[]}
 */
function arsivCozVarsayilan(veri) {
  const cikti = [];
  arsivGez(veri, (g) => { cikti.push(g); });
  return cikti;
}

/**
 * ZIP girdilerini TEK TEK gezer (`fn({yol, veri})`); bellekte aynı anda arşiv + tek girdi durur.
 * Örtüde türetilmiş kitap listesinin doğrulaması büyük kitaplarda bunu kullanır.
 */
function arsivGez(veri, fn) {
  const b = Buffer.isBuffer(veri) ? veri : Buffer.from(veri);
  // Merkezî dizin sonu (EOCD) imzasını sondan tara.
  let eocd = -1;
  const alt = Math.max(0, b.length - 66560);
  for (let i = b.length - 22; i >= alt; i--) {
    if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error('zip-eocd-yok');
  const adet = b.readUInt16LE(eocd + 10);
  const merkez = b.readUInt32LE(eocd + 16);
  if (merkez === 0xffffffff) throw new Error('zip64-desteklenmiyor');

  let p = merkez;
  for (let i = 0; i < adet; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) throw new Error('zip-merkez-bozuk');
    const yontem = b.readUInt16LE(p + 10);
    const sikisik = b.readUInt32LE(p + 20);
    const acik = b.readUInt32LE(p + 24);
    const adUz = b.readUInt16LE(p + 28);
    const ekUz = b.readUInt16LE(p + 30);
    const yorumUz = b.readUInt16LE(p + 32);
    const yerel = b.readUInt32LE(p + 42);
    const ad = b.slice(p + 46, p + 46 + adUz).toString('utf8');
    p += 46 + adUz + ekUz + yorumUz;
    if (sikisik === 0xffffffff || acik === 0xffffffff || yerel === 0xffffffff) {
      throw new Error('zip64-desteklenmiyor');
    }
    if (ad.endsWith('/')) continue; // dizin girdisi
    if (b.readUInt32LE(yerel) !== 0x04034b50) throw new Error('zip-yerel-baslik-bozuk');
    const yAdUz = b.readUInt16LE(yerel + 26);
    const yEkUz = b.readUInt16LE(yerel + 28);
    const bas = yerel + 30 + yAdUz + yEkUz;
    const ham = b.slice(bas, bas + sikisik);
    let govde;
    if (yontem === 0) govde = Buffer.from(ham);
    else if (yontem === 8) govde = zlib.inflateRawSync(ham);
    else throw new Error('zip-yontem-' + yontem);
    fn({ yol: ad, veri: govde });
  }
}

/* --------------------------------------------------------------- yardımcılar */

/**
 * `empp-set.json` içeriğini tek biçime indirger.
 * `setKimligi` yoksa `null` KALIR (sessiz düşürme yasak — sözleşme).
 */
function setiNormalize(veri) {
  const n = (veri && typeof veri === 'object' && !Array.isArray(veri)) ? veri : {};
  const kimlik = (n.setKimligi == null || n.setKimligi === '') ? null : String(n.setKimligi);
  const dizi = (x) => (Array.isArray(x) ? x.filter((y) => typeof y === 'string' && y) : []);
  const imza = (n.imza && typeof n.imza === 'object') ? n.imza : {};
  return {
    setKimligi: kimlik,
    /** Pakete gömülü manifest doğrulama anahtarı (SPKI DER base64); yoksa '' → kanal kapalı. */
    imzaAnahtari: (imza.alg === IMZA_ALG && typeof imza.acikAnahtar === 'string') ? imza.acikAnahtar : '',
    taban: typeof n.taban === 'string' ? n.taban : '',
    damga: typeof n.damga === 'string' ? n.damga : '',
    /** Paketin G sürümü (claim `surum`, G3); monoton tabana girer. Yoksa ''. */
    surum: typeof n.surum === 'string' ? n.surum : '',
    sebep: typeof n.sebep === 'string' ? n.sebep : '',
    kabukDosyalari: dizi(n.kabukDosyalari),
    kitapDizinleri: dizi(n.kitapDizinleri),
  };
}

/** Manifest gövdesini doğrular. Eksik/bozuk alan → `null` (varsayılan RET). */
function manifestiDogrula(nesne) {
  if (!nesne || typeof nesne !== 'object' || Array.isArray(nesne)) return null;
  if (typeof nesne.surum !== 'string' || !nesne.surum.trim()) return null;
  if (!Array.isArray(nesne.kabuk)) return null;
  const kitaplar = Array.isArray(nesne.kitaplar) ? nesne.kitaplar : [];
  return {
    surum: nesne.surum.trim(),
    kabuk: nesne.kabuk,
    kitaplar,
    kanal: typeof nesne.kanal === 'string' ? nesne.kanal : null,
    setKimligi: (nesne.setKimligi == null || nesne.setKimligi === '') ? null : String(nesne.setKimligi),
  };
}

/** `"2.51.4"` → `{panel:51, sayac:4}`; G3 biçimi dışındaysa `null`. */
function gSurumCoz(s) {
  if (typeof s !== 'string') return null;
  const m = G_SURUM_RE.exec(s.trim());
  return m ? { panel: Number(m[1]), sayac: Number(m[2]) } : null;
}

/** a<b → -1, a=b → 0, a>b → 1; biri G3 değilse `null` (kıyaslanamaz). */
function gSurumKiyasla(a, b) {
  const x = gSurumCoz(a);
  const y = gSurumCoz(b);
  if (!x || !y) return null;
  if (x.panel !== y.panel) return x.panel < y.panel ? -1 : 1;
  if (x.sayac !== y.sayac) return x.sayac < y.sayac ? -1 : 1;
  return 0;
}

/** Listedeki en büyük G3 sürümü; hiç yoksa `null`. Biçim dışılar (içerik-hash vb.) yok sayılır. */
function enBuyukGSurum(liste) {
  let en = null;
  for (const s of Array.isArray(liste) ? liste : []) {
    if (!gSurumCoz(s)) continue;
    if (en === null || gSurumKiyasla(s, en) > 0) en = s.trim();
  }
  return en;
}

/** Paketin kendi sürümü (`package.json` → `version`); okunamazsa `null`. */
async function paketSurumuOku(fsm, kok) {
  try {
    const n = JSON.parse(Buffer.from(await fsm.readFile(nodePath.join(kok, 'package.json'))).toString('utf8'));
    return (n && typeof n.version === 'string' && n.version.trim()) ? n.version.trim() : null;
  } catch (e) { return null; }
}

/**
 * İmzası doğrulanmış manifestin KİMLİK denetimi (üç açığın ikisi + biçim). '' → kabul.
 * @param {object} m            `manifestiDogrula` çıktısı
 * @param {string} setKimligi   paketin gömülü kimliği
 * @param {string|null} kurulu  kurulu sürüm (paket ya da son uygulanan G); `null` → ilk G
 */
function manifestKimligiDenetle(m, setKimligi, kurulu) {
  if (!m) return 'manifest-gecersiz';
  if (m.kanal !== KANAL) return 'kanal-g-degil';
  if (m.setKimligi == null || setKimligi == null || m.setKimligi !== String(setKimligi)) return 'baska-set';
  if (!gSurumCoz(m.surum)) return 'surum-bicimi';
  if (kurulu && gSurumCoz(kurulu) && gSurumKiyasla(m.surum, kurulu) <= 0) return 'surum-eski';
  return '';
}

/** `bookN/…` kabuk girdisinin kitap dalı (yoksa `null`). */
function kitapDaliAl(yol, set) {
  const parca = String(yol).split('/');
  if (parca.length < 2) return null;
  const dal = parca[0];
  if (KITAP_DALI_RE.test(dal)) return dal;
  const dizinler = set && Array.isArray(set.kitapDizinleri) ? set.kitapDizinleri : [];
  return dizinler.some((d) => String(d).toLowerCase() === dal.toLowerCase()) ? dal : null;
}

/** Kabuk girdisi: `yol` + `sha256` + `boyut` tam ve biçimsel olarak geçerli mi? */
function kabukGirdisiGecerliMi(g) {
  if (!g || typeof g !== 'object') return false;
  if (typeof g.yol !== 'string' || !g.yol) return false;
  if (typeof g.sha256 !== 'string' || !SHA256_RE.test(g.sha256)) return false;
  if (!Number.isFinite(g.boyut) || g.boyut < 0) return false;
  return true;
}

/** Üyelik girdisi geçerli mi? `ekle` ayrıca `kaynak`+`sha256`+`boyut` ister. */
function uyelikGirdisiGecerliMi(g) {
  if (!g || typeof g !== 'object') return false;
  if (typeof g.dizin !== 'string' || !g.dizin) return false;
  if (g.durum !== 'ekle' && g.durum !== 'cikar') return false;
  if (g.durum === 'cikar') return true;
  if (typeof g.kaynak !== 'string' || !adresGuvenliMi(g.kaynak)) return false;
  if (typeof g.sha256 !== 'string' || !SHA256_RE.test(g.sha256)) return false;
  if (!Number.isFinite(g.boyut) || g.boyut < 0) return false;
  return true;
}

async function jsonGetir(getir, adres, zamanAsimi) {
  const y = await getir(adres, { zamanAsimi });
  if (!y || y.durum !== 200) {
    const e = new Error('durum-' + (y ? y.durum : 'yok'));
    e.durum = y ? y.durum : 0;
    throw e;
  }
  return JSON.parse(Buffer.from(y.govde).toString('utf8'));
}

async function varMi(fsm, yol) {
  try { await fsm.stat(yol); return true; } catch (e) { return false; }
}

/**
 * Damga (yerinde kipin durumu): `{surum, taban, kitaplar:{dizin: arşivSha256}}`.
 * `taban` = paketteki `empp-set.json`'un özeti — yeni paket kurulunca eski damga GEÇERSİZ sayılır.
 * `kitaplar` = G ile kurulmuş `ekle` arşivlerinin defteri (aynı sha256 yeniden indirilmez).
 */
async function damgaDurumuOku(fsm, kok) {
  try {
    const ham = await fsm.readFile(nodePath.join(kok, DAMGA_ADI));
    const n = JSON.parse(Buffer.from(ham).toString('utf8'));
    if (!n || typeof n.surum !== 'string') return null;
    const kitaplar = {};
    if (n.kitaplar && typeof n.kitaplar === 'object' && !Array.isArray(n.kitaplar)) {
      for (const [d, s] of Object.entries(n.kitaplar)) {
        if (typeof s === 'string' && SHA256_RE.test(s)) kitaplar[d] = s.toLowerCase();
      }
    }
    return { surum: n.surum, taban: typeof n.taban === 'string' ? n.taban : '', kitaplar };
  } catch (e) { return null; }
}

async function damgayiOku(fsm, kok) {
  const d = await damgaDurumuOku(fsm, kok);
  return d ? d.surum : null;
}

/** Atomik: geçici ada yaz → `rename`. Yerinde kipin KESİNLEŞME noktasıdır. */
async function damgayiYaz(fsm, kok, surum, ek) {
  const hedef = nodePath.join(kok, DAMGA_ADI);
  const gec = hedef + GECICI_UZANTI;
  const e = ek || {};
  try {
    const govde = { surum, zaman: new Date().toISOString() };
    if (typeof e.taban === 'string' && e.taban) govde.taban = e.taban;
    if (e.kitaplar && typeof e.kitaplar === 'object') govde.kitaplar = e.kitaplar;
    await fsm.writeFile(gec, Buffer.from(JSON.stringify(govde), 'utf8'));
    await fsm.rename(gec, hedef);
    return true;
  } catch (x) {
    try { await fsm.unlink(gec); } catch (x2) {}
    return false;
  }
}

/** Yereldeki dosyanın sha256'sı; okunamıyorsa `null`. */
async function yerelOzet(fsm, hedef) {
  try { return sha256(await fsm.readFile(hedef)); } catch (e) { return null; }
}

/** Ağacı göreli posix yol listesine çevirir. Okunamayan dal sessizce atlanır. */
async function agaciTara(fsm, kok, on = '') {
  let girdiler;
  try { girdiler = await fsm.readdir(on ? nodePath.join(kok, on) : kok); } catch (e) { return []; }
  const cikti = [];
  for (const ad of girdiler) {
    const gor = on ? on + '/' + ad : ad;
    let d;
    try { d = await fsm.stat(nodePath.join(kok, gor)); } catch (e) { continue; }
    if (d && typeof d.isDirectory === 'function' && d.isDirectory()) {
      for (const a of await agaciTara(fsm, kok, gor)) cikti.push(a);
    } else cikti.push(gor);
  }
  return cikti;
}

/**
 * Önceki çöken koşudan kalan `*.empp-silinecek` artıklarını toparlar.
 * Asıl ad boşsa GERİ ALINIR (menü hayalet madde göstermesin), doluysa artık atılır.
 */
async function artiklariTopla(fsm, kok, gunluk) {
  let girdiler;
  try { girdiler = await fsm.readdir(kok); } catch (e) { return 0; }
  let sayi = 0;
  for (const ad of girdiler) {
    if (!ad.endsWith(SILINECEK_UZANTI)) continue;
    const artik = nodePath.join(kok, ad);
    const asil = nodePath.join(kok, ad.slice(0, -SILINECEK_UZANTI.length));
    try {
      if (await varMi(fsm, asil)) {
        await fsm.rm(artik, { recursive: true, force: true });
        gunluk(`[${ISARET}] artık atıldı: ${ad}`);
      } else {
        await fsm.rename(artik, asil);
        gunluk(`[${ISARET}] yarım kalan çıkarma geri alındı: ${ad}`);
      }
      sayi += 1;
    } catch (e) {
      gunluk(`[${ISARET}] artık toparlanamadı: ${ad}`);
    }
  }
  return sayi;
}

/* ------------------------------------ yerinde uygulama (Windows) — ya hep ya hiç */

async function dizinMi(fsm, yol) {
  try {
    const d = await fsm.stat(yol);
    return !!(d && typeof d.isDirectory === 'function' && d.isDirectory());
  } catch (e) { return false; }
}

/**
 * Tek uygulama adımını geri alır: yerine konan yeni içerik hazırlık alanına döner, yedekteki
 * eski içerik yerine konur. Yarım kalmış adımda da güvenlidir (var/yok denetimli).
 */
async function adimGeriAl(fsm, a) {
  try {
    if (a.yeni && !(await varMi(fsm, a.yeni)) && (await varMi(fsm, a.hedef))) {
      await fsm.mkdir(nodePath.dirname(a.yeni), { recursive: true });
      await fsm.rename(a.hedef, a.yeni);
    }
  } catch (e) {}
  try {
    if ((await varMi(fsm, a.yedek)) && !(await varMi(fsm, a.hedef))) await fsm.rename(a.yedek, a.hedef);
  } catch (e) {}
}

async function gunceyiYaz(fsm, geciciKok, gunce) {
  const y = nodePath.join(geciciKok, GUNCE_ADI);
  await fsm.writeFile(y + GECICI_UZANTI, Buffer.from(JSON.stringify(gunce), 'utf8'));
  await fsm.rename(y + GECICI_UZANTI, y);
}

/**
 * Önceki koşu uygulamanın ORTASINDA çöktüyse: damga günceyle aynı sürümdeyse kesinleşmiştir
 * (yalnız artık temizlenir); değilse `ilerleme`ye kadarki adımlar TERS sırada geri alınır.
 * @returns {Promise<number>} toparlanan günce sayısı (0/1)
 */
async function yarimUygulamayiToparla(fsm, kok, gunluk) {
  const geciciKok = nodePath.join(kok, GECICI_DIZIN);
  let gunce;
  try {
    gunce = JSON.parse(Buffer.from(await fsm.readFile(nodePath.join(geciciKok, GUNCE_ADI))).toString('utf8'));
  } catch (e) { return 0; }
  const damga = await damgaDurumuOku(fsm, kok);
  const kesin = !!(damga && gunce && typeof gunce.surum === 'string' && damga.surum === gunce.surum);
  if (!kesin && gunce && Array.isArray(gunce.adimlar)) {
    const son = Number.isInteger(gunce.ilerleme)
      ? Math.min(gunce.ilerleme, gunce.adimlar.length - 1) : gunce.adimlar.length - 1;
    for (let i = son; i >= 0; i--) {
      const a = gunce.adimlar[i] || {};
      const hedef = hedefYoluCoz(kok, a.hedef);
      const yedek = hedefYoluCoz(geciciKok, a.yedek);
      const yeni = a.yeni ? hedefYoluCoz(geciciKok, a.yeni) : null;
      if (!hedef || !yedek || (a.yeni && !yeni)) continue; // kurcalanmış günce: dokunma
      await adimGeriAl(fsm, { hedef, yedek, yeni });
    }
    gunluk(`[${ISARET}] yarım kalan uygulama geri sarıldı (${gunce.surum})`);
  } else {
    gunluk(`[${ISARET}] kesinleşmiş uygulamanın artıkları temizlendi`);
  }
  try { await fsm.rm(geciciKok, { recursive: true, force: true }); } catch (e) {}
  return 1;
}

/**
 * YERİNDE (Windows) uygulama — YA HEP YA HİÇ. İstisna fırlatmaz; sonucu `rapor`a yazar.
 *  A) HAZIRLIK: her girdi doğrulanır; kitap arşivleri ve değişen kabuk dosyaları `.empp-gecici/`
 *     altına iner, sha256 + boyutla doğrulanır. TEK hata → canlı ağaca HİÇ dokunulmadan ret.
 *  B) UYGULAMA: günce yazılır → rename dizisi (kitaplar → kabuk → EN SON `index.html`) →
 *     damga (atomik) = kesinleşme. Bir adım düşerse yapılanlar ters sırada geri alınır.
 */
async function yerindeUygula(c) {
  const {
    manifest, kok, fsm, getir, arsiviIndir, arsivCoz, zamanAsimi, kimlikKoku, gunluk, rapor,
  } = c;
  const set = setiNormalize(c.set);
  const geciciKok = nodePath.join(kok, GECICI_DIZIN);
  const hazirKok = nodePath.join(geciciKok, 'hazir');
  const yedekKok = nodePath.join(geciciKok, 'yedek');
  const temizle = async () => {
    try { await fsm.rm(geciciKok, { recursive: true, force: true }); } catch (e) {}
  };
  const reddet = async (sebep, mesaj) => {
    await temizle();
    rapor.durum = 'kismi';
    rapor.sebep = sebep;
    rapor.eklenen = [];
    rapor.cikarilan = [];
    rapor.kabukIndirilen = 0;
    rapor.sira = [];
    gunluk(`[${ISARET}] ${mesaj} — güncelleme UYGULANMADI, canlı ağaca dokunulmadı`);
    return rapor;
  };

  // A0) Girdi doğrulaması (istek yok). Bozuk tek girdi bütün güncellemeyi reddeder.
  const eklenecek = new Map();
  const cikarilacak = new Map();
  for (const g of manifest.kitaplar) {
    if (!uyelikGirdisiGecerliMi(g) || !ortuDiziniGecerliMi(g.dizin) || !hedefYoluCoz(kok, g.dizin)) {
      rapor.uyelikBasarisiz += 1;
      return reddet('uyelik-girdisi-bozuk', `üyelik girdisi eksik/bozuk/kök dışı (${g && g.dizin})`);
    }
    const dl = g.dizin.toLowerCase();
    if (eklenecek.has(dl) || cikarilacak.has(dl)) {
      rapor.uyelikBasarisiz += 1;
      return reddet('uyelik-tekrar', `üyelik dizini tekrarlanıyor (${g.dizin})`);
    }
    if (g.durum === 'cikar') cikarilacak.set(dl, g.dizin);
    else eklenecek.set(dl, g);
  }
  const kabuklar = [];
  const kabukYollari = new Set();
  for (const g of manifest.kabuk) {
    if (!kabukGirdisiGecerliMi(g)) {
      rapor.kabukAtlanan += 1;
      return reddet('kabuk-girdisi-bozuk', 'kabuk girdisi eksik/bozuk');
    }
    const yol = goreliNormalle(g.yol);
    const hedef = yolGuvenliMi(yol) ? hedefYoluCoz(kok, yol) : null;
    if (!hedef) {
      rapor.kabukAtlanan += 1;
      return reddet('kabuk-yol-kacisi', `kabuk yolu kök dışına çıkıyor (${g.yol})`);
    }
    if (yol.split('/').some((s) => s.toLowerCase().startsWith('.empp'))) {
      rapor.kabukAtlanan += 1;
      return reddet('kabuk-durum-yolu', `kabuk yolu kanalın kendi durumunu hedefliyor (${yol})`);
    }
    if (kabukYollari.has(yol.toLowerCase())) {
      rapor.kabukAtlanan += 1;
      return reddet('kabuk-tekrar', `kabuk yolu tekrarlanıyor (${yol})`);
    }
    kabukYollari.add(yol.toLowerCase());
    // Kural 8: kitabı tabanda olmayan (ve bu manifestte eklenmeyen) `bookN/…` girdisi atlanır.
    const dal0 = kitapDaliAl(yol, set)
      || ((yol.includes('/') && eklenecek.has(yol.split('/')[0].toLowerCase())) ? yol.split('/')[0] : null);
    const dal = dal0 ? dal0.toLowerCase() : null;
    if (dal && cikarilacak.has(dal)) {
      rapor.kabukKitapsiz += 1;
      gunluk(`[${ISARET}] çıkarılan kitabın kabuk dosyası atlandı: ${yol}`);
      continue;
    }
    if (dal && !eklenecek.has(dal) && !(await dizinMi(fsm, nodePath.join(kok, dal0)))) {
      rapor.kabukKitapsiz += 1;
      gunluk(`[${ISARET}] kitabı tabanda yok, eklenmiyor — atlandı (boş dizin açılmaz): ${yol}`);
      continue;
    }
    kabuklar.push({ g, yol, hedef, dal, sha: g.sha256.toLowerCase() });
  }

  // A1) Kitap arşivleri — hazırlık alanına iner, doğrulanır, açılır.
  try {
    await temizle();
    await fsm.mkdir(hazirKok, { recursive: true });
  } catch (e) {
    return reddet('gecici-yazilamadi', 'geçici dizin yazılamadı');
  }
  const onceki = c.damga ? c.damga.kitaplar : {};
  const defter = Object.assign({}, onceki);
  const kitapAdimlari = [];
  let sira = 0;
  for (const g of eklenecek.values()) {
    const hedefDizin = nodePath.join(kok, g.dizin);
    const sha = g.sha256.toLowerCase();
    if (onceki[g.dizin] === sha && (await dizinMi(fsm, hedefDizin))) {
      rapor.kitapZatenKurulu += 1;
      gunluk(`[${ISARET}] kitap zaten kurulu (aynı arşiv) — yeniden indirilmedi: ${g.dizin}`);
      continue;
    }
    sira += 1;
    const arsiv = nodePath.join(geciciKok, 'k' + sira + '.arsiv' + GECICI_UZANTI);
    const acilan = nodePath.join(hazirKok, 'k' + sira);
    try {
      rapor.istek += 1;
      const ind = await arsiviIndir(g.kaynak, arsiv, { zamanAsimi });
      if (!ind || ind.durum !== 200) throw new Error('durum-' + (ind ? ind.durum : 'yok'));
      if (ind.boyut !== g.boyut) throw new Error('boyut-uyusmaz');
      if (String(ind.ozet).toLowerCase() !== sha) throw new Error('sha256-uyusmaz');
      await fsm.mkdir(acilan, { recursive: true });
      for (const ge of arsivCoz(await fsm.readFile(arsiv))) {
        const ic = hedefYoluCoz(acilan, ge && ge.yol);
        if (!ic) throw new Error('arsiv-yol-kacisi:' + (ge && ge.yol));
        await fsm.mkdir(nodePath.dirname(ic), { recursive: true });
        await fsm.writeFile(ic, Buffer.from(ge.veri));
      }
      try { await fsm.unlink(arsiv); rapor.geciciAtilan += 1; } catch (e) {}
    } catch (e) {
      rapor.uyelikBasarisiz += 1;
      return reddet('kitap-hazirlanamadi', `kitap hazırlanamadı (${e && e.message}): ${g.dizin}`);
    }
    kitapAdimlari.push({ tur: 'kitap-ekle', ad: g.dizin, yeni: acilan, hedef: hedefDizin });
    defter[g.dizin] = sha;
  }
  for (const dizin of cikarilacak.values()) {
    delete defter[dizin];
    const hedefDizin = nodePath.join(kok, dizin);
    if (!(await varMi(fsm, hedefDizin))) continue; // birikimli manifest: zaten çıkmış
    kitapAdimlari.push({ tur: 'kitap-cikar', ad: dizin, yeni: null, hedef: hedefDizin });
  }

  // A2) Kabuk — yalnız yereldekinden farklı olanlar iner; eklenen kitabın içindeki girdi
  //     hazırlanan kitap dizinine karşı kıyaslanır ve oraya yazılır.
  const kabukAdimlari = [];
  let n = 0;
  for (const k of kabuklar) {
    const ek = k.dal
      ? kitapAdimlari.find((a) => a.tur === 'kitap-ekle' && a.ad.toLowerCase() === k.dal) : null;
    const yerelYol = ek ? nodePath.join(ek.yeni, k.yol.slice(k.yol.indexOf('/') + 1)) : k.hedef;
    const yerel = await yerelOzet(fsm, yerelYol);
    if (yerel && yerel.toLowerCase() === k.sha) continue;
    let yanit;
    try {
      rapor.istek += 1;
      yanit = await getir(
        kimlikKoku + '/dosya/' + k.yol.split('/').map(encodeURIComponent).join('/'), { zamanAsimi });
    } catch (e) {
      rapor.kabukAtlanan += 1;
      return reddet('kabuk-indirilemedi', `kabuk indirilemedi (${e && e.message}): ${k.yol}`);
    }
    if (!yanit || yanit.durum !== 200) {
      rapor.kabukAtlanan += 1;
      return reddet('kabuk-durum-' + (yanit ? yanit.durum : 'yok'),
        `kabuk durum ${yanit ? yanit.durum : 'yok'}: ${k.yol}`);
    }
    const govde = Buffer.from(yanit.govde || Buffer.alloc(0));
    if (govde.length !== k.g.boyut || sha256(govde) !== k.sha) {
      rapor.kabukAtlanan += 1;
      const ne = govde.length !== k.g.boyut ? 'boyut' : 'sha256';
      return reddet('kabuk-' + ne + '-uyusmaz', `${ne} uyuşmadı: ${k.yol}`);
    }
    n += 1;
    const hazir = ek ? yerelYol : nodePath.join(hazirKok, 'd' + n);
    try {
      await fsm.mkdir(nodePath.dirname(hazir), { recursive: true });
      await fsm.writeFile(hazir, govde);
    } catch (e) {
      return reddet('gecici-yazilamadi', `hazırlık dosyası yazılamadı: ${k.yol}`);
    }
    if (!ek) kabukAdimlari.push({ tur: 'kabuk', ad: k.yol, yeni: hazir, hedef: k.hedef });
    rapor.kabukIndirilen += 1;
  }

  // B) UYGULAMA — önce kitaplar, sonra kabuk, EN SON index.html (sözleşme §5 / kural 7).
  const indexMi = (a) => a.ad.toLowerCase() === 'index.html';
  const adimlar = kitapAdimlari.concat(
    kabukAdimlari.filter((a) => !indexMi(a)), kabukAdimlari.filter(indexMi));
  adimlar.forEach((a, i) => { a.yedek = nodePath.join(yedekKok, 'y' + i); });
  const gRel = (p) => nodePath.relative(geciciKok, p).split(nodePath.sep).join('/');
  const kRel = (p) => nodePath.relative(kok, p).split(nodePath.sep).join('/');
  const gunce = {
    sema: 1,
    surum: manifest.surum,
    ilerleme: -1,
    adimlar: adimlar.map((a) => ({
      tur: a.tur, ad: a.ad, yeni: a.yeni ? gRel(a.yeni) : null, hedef: kRel(a.hedef), yedek: gRel(a.yedek),
    })),
  };
  try {
    await fsm.mkdir(yedekKok, { recursive: true });
    await gunceyiYaz(fsm, geciciKok, gunce);
  } catch (e) {
    return reddet('gunce-yazilamadi', 'uygulama güncesi yazılamadı');
  }
  const yapilan = [];
  let hata = null;
  for (let i = 0; i < adimlar.length; i++) {
    const a = adimlar[i];
    try {
      gunce.ilerleme = i;
      await gunceyiYaz(fsm, geciciKok, gunce);
      yapilan.push(a);
      if (await varMi(fsm, a.hedef)) await fsm.rename(a.hedef, a.yedek);
      if (a.yeni) {
        await fsm.mkdir(nodePath.dirname(a.hedef), { recursive: true });
        await fsm.rename(a.yeni, a.hedef);
      }
    } catch (e) {
      hata = e;
      break;
    }
  }
  if (!hata && !(await damgayiYaz(fsm, kok, manifest.surum, { taban: c.tabanKimligi, kitaplar: defter }))) {
    hata = new Error('damga-yazilamadi');
  }
  if (hata) {
    for (let i = yapilan.length - 1; i >= 0; i--) await adimGeriAl(fsm, yapilan[i]);
    return reddet('uygulama-geri-alindi',
      `uygulama düştü (${hata && hata.message}) — yapılan ${yapilan.length} adım geri alındı`);
  }

  // Kesinleşti: rapor + yedek/günce temizliği.
  for (const a of adimlar) {
    rapor.sira.push({ tur: a.tur, ad: a.ad });
    if (a.tur === 'kitap-ekle') rapor.eklenen.push(a.ad);
    if (a.tur === 'kitap-cikar') rapor.cikarilan.push(a.ad);
  }
  await temizle();
  return null;
}

/* ------------------------------------------------------------- ana akış */

/**
 * Tek bir SET'i günceller. **Hiçbir koşulda istisna fırlatmaz.**
 *
 * @param {object} p
 * @param {string}   p.taban        Uç nokta tabanı (sondaki `/` önemsiz).
 * @param {object}   p.set          `empp-set.json` içeriği (`setKimligi:null` → kanal kapalı).
 * @param {string}   p.kok          Paket kökü.
 * @param {Function} [p.getir]      `(adres,{zamanAsimi,ua}) => {durum, govde}` — varsayılan gerçek
 *                                   http(s); `ua` = `kullaniciAjani` (User-Agent başlığı).
 * @param {Function} [p.arsiviIndir] `(adres, hedef, {zamanAsimi,ua}) => {durum, boyut, ozet}`
 *                                   — akışlı.
 * @param {Function} [p.arsivCoz]   `(Buffer) => [{yol, veri}]` — varsayılan asgari ZIP.
 * @param {object}   [p.fs]         readFile/writeFile/rename/unlink/mkdir/stat/readdir/rm.
 * @param {Function} [p.gunluk]
 * @param {number}   [p.zamanAsimi]
 * @param {boolean}  [p.silmeAcik]  YALNIZ kabuk artıkları için.
 */
async function guncellemeyiCalistir(p) {
  const secenek = p || {};
  const gunluk = typeof secenek.gunluk === 'function' ? secenek.gunluk : () => {};
  const rapor = {
    setKimligi: null,
    taban: '',
    durum: 'atlandi',
    sebep: '',
    istek: 0,
    kabukIndirilen: 0,
    kabukAtlanan: 0,
    kabukSilinen: 0,
    eklenen: [],
    cikarilan: [],
    uyelikBasarisiz: 0,
    geciciAtilan: 0,
    artik: 0,
    /** Kural 8: kitabı tabanda olmayan / çıkarılan `bookN/…` kabuk girdisi (atlandı). */
    kabukKitapsiz: 0,
    /** Birikimli manifest: aynı arşivle zaten kurulu olduğu için indirilmeyen `ekle` sayısı. */
    kitapZatenKurulu: 0,
    /** Monoton kıyasın tabanı: max(paket sürümü, son uygulanan G sürümü). */
    kuruluSurum: null,
    /** Uygulanan hamlelerin SIRASI — `kitap-*` maddeleri `kabuk` maddelerinden ÖNCE gelir. */
    sira: [],
    hata: '',
  };

  try {
    const set = setiNormalize(secenek.set);
    rapor.setKimligi = set.setKimligi;

    if (set.setKimligi == null) {
      rapor.durum = 'kapali';
      rapor.sebep = 'set-kimligi-yok';
      gunluk(`[${ISARET}] set kimliği yok${set.sebep ? ' (' + set.sebep + ')' : ''}`
        + ' — kanal kapalı, hiçbir istek yapılmadı');
      return rapor;
    }

    const taban = String(secenek.taban == null ? '' : secenek.taban).trim().replace(/\/+$/, '');
    rapor.taban = taban;
    if (!taban) {
      rapor.sebep = 'taban-yok';
      gunluk(`[${ISARET}] taban adresi yok — güncelleme atlandı`);
      return rapor;
    }
    if (!adresGuvenliMi(taban)) {
      rapor.durum = 'kapali';
      rapor.sebep = 'taban-https-degil';
      gunluk(`[${ISARET}] taban https değil (${taban}) — kanal kapalı, hiçbir istek yapılmadı`);
      return rapor;
    }
    if (!acikAnahtarCoz(set.imzaAnahtari)) {
      rapor.durum = 'kapali';
      rapor.sebep = 'imza-anahtari-yok';
      gunluk(`[${ISARET}] pakette geçerli manifest imza anahtarı yok — kanal kapalı, `
        + 'hiçbir istek yapılmadı (imzasız manifest kabul edilmez)');
      return rapor;
    }
    const kok = String(secenek.kok == null ? '' : secenek.kok);
    if (!kok) {
      rapor.sebep = 'kok-yok';
      gunluk(`[${ISARET}] paket kökü yok — güncelleme atlandı`);
      return rapor;
    }
    // ÖRTÜ KİPİ (mac + Pardus, 2026-09-26): paket gövdesi salt-okunur (imzalı `.app`,
    // `app.asar`); yazmalar `ortuKoku`na gider, gövdeye HİÇ yazılmaz. Verilmezse eski
    // (Windows) davranış: paket köküne yerinde yazılır — o yol aşağıda DEĞİŞMEDİ.
    const ortuKoku = (typeof secenek.ortuKoku === 'string' && secenek.ortuKoku.trim())
      ? nodePath.resolve(secenek.ortuKoku.trim()) : '';
    if (ortuKoku) rapor.mod = 'ortu';

    const fsm = secenek.fs || varsayilanFs();
    const getirHam = typeof secenek.getir === 'function' ? secenek.getir : varsayilanGetir;
    const arsiviIndirHam = typeof secenek.arsiviIndir === 'function'
      ? secenek.arsiviIndir : varsayilanArsiviIndir;
    // User-Agent (21.10): bütün G istekleri tek noktadan aynı başlığı taşır. Değer, paket
    // sürümü okununca (surum.json isteğinden ÖNCE) kurulur.
    let ua = '';
    const getir = (adres, o) => getirHam(adres, Object.assign({}, o, { ua }));
    const arsiviIndir = (adres, hedef, o) => arsiviIndirHam(adres, hedef,
      Object.assign({}, o, { ua }));
    const arsivCoz = typeof secenek.arsivCoz === 'function' ? secenek.arsivCoz : arsivCozVarsayilan;
    const zamanAsimi = Number.isFinite(secenek.zamanAsimi) && secenek.zamanAsimi > 0
      ? Math.floor(secenek.zamanAsimi) : VARSAYILAN_ZAMAN_ASIMI;
    const silmeAcik = secenek.silmeAcik === true;
    const kimlikKoku = taban + '/set/' + encodeURIComponent(set.setKimligi);

    // 0) Önceki çöken koşunun artıkları: önce yarım kalan uygulamanın güncesi (geri sar ya da
    //    temizle), sonra eski biçim `.empp-silinecek` artıkları. (Örtü kipinde gövde salt-okunur;
    //    örtünün kendi geçici dizini `ortuyaUygula` başında toparlanır.)
    if (!ortuKoku) {
      rapor.artik = (await yarimUygulamayiToparla(fsm, kok, gunluk))
        + (await artiklariTopla(fsm, kok, gunluk));
    }

    // Paketin kendi sürümü: User-Agent'a girer ve aşağıda KURULU sürümün tabanıdır.
    const paketSurumu = await paketSurumuOku(fsm, kok);
    ua = kullaniciAjani({ surum: paketSurumu, setKimligi: set.setKimligi });

    // 1) Kademe — surum.json (imzasız TETİK: yalnız "manifeste bakmaya değer mi" kararı)
    let uzakSurum;
    let uzakSet = null;
    try {
      rapor.istek += 1;
      const s = await jsonGetir(getir, kimlikKoku + '/surum.json', zamanAsimi);
      if (!s || typeof s.surum !== 'string' || !s.surum.trim()) throw new Error('surum-alani-yok');
      uzakSurum = s.surum.trim();
      if (s.setKimligi != null && s.setKimligi !== '') uzakSet = String(s.setKimligi);
    } catch (e) {
      rapor.sebep = 'surum-alinamadi:' + (e && e.message ? e.message : 'bilinmeyen');
      gunluk(`[${ISARET}] sürüm alınamadı — ${rapor.sebep} (uygulama normal devam ediyor)`);
      return rapor;
    }
    if (uzakSet != null && uzakSet !== set.setKimligi) {
      rapor.sebep = 'uzak-baska-set';
      gunluk(`[${ISARET}] surum.json başka sete ait (${uzakSet} ≠ ${set.setKimligi}) — manifest indirilmedi`);
      return rapor;
    }

    // Yerel durum: son uygulanan G sürümü + paketin kendi sürümü → KURULU sürüm (monoton taban).
    const tabanKimligi = typeof secenek.tabanKimligi === 'string' && secenek.tabanKimligi
      ? secenek.tabanKimligi : await tabanKimligiOku(fsm, kok);
    let uygulanan = null;
    let damga = null;
    if (ortuKoku) {
      // Örtüde yerel sürüm DAMGADAN değil, doğrulanabilen etkin durumdan okunur: imzası,
      // taban kimliği ya da nesneleri tutmayan örtü "yok" sayılır (yeniden kurulur).
      const d = ortuDurumuYukle({ kok, ortuKoku, set: secenek.set, tabanKimligi });
      uygulanan = d.gecerli ? d.surum : null;
      if (!d.gecerli && d.sebep !== 'etkin-yok') {
        gunluk(`[${ISARET}] mevcut örtü geçersiz (${d.sebep}) — yeniden kurulacak`);
      }
    } else {
      damga = await damgaDurumuOku(fsm, kok);
      if (damga && damga.taban && damga.taban !== tabanKimligi) {
        gunluk(`[${ISARET}] damga eski pakete ait (taban değişti) — yok sayıldı`);
        damga = null;
      }
      uygulanan = damga ? damga.surum : null;
    }
    // Taban: paketin package.json sürümü, empp-set.json'daki paket G sürümü (claim), son uygulanan.
    const kurulu = enBuyukGSurum([uygulanan, paketSurumu, set.surum || null]);
    rapor.kuruluSurum = kurulu;
    if (uygulanan && uygulanan === uzakSurum) {
      rapor.durum = 'guncel';
      rapor.sebep = 'surum-ayni';
      gunluk(`[${ISARET}] sürüm aynı (${uzakSurum.slice(0, 12)}…) — manifest indirilmedi`);
      return rapor;
    }
    if (kurulu && gSurumCoz(uzakSurum) && gSurumKiyasla(uzakSurum, kurulu) <= 0) {
      rapor.durum = 'guncel';
      rapor.sebep = 'uzak-surum-buyuk-degil';
      gunluk(`[${ISARET}] uzak sürüm (${uzakSurum}) kurulu sürümden (${kurulu}) büyük değil — `
        + 'manifest indirilmedi');
      return rapor;
    }

    // 2) Kademe — manifest.json
    let manifest;
    let manifestHam = null;
    let imzaMetni = '';
    try {
      rapor.istek += 1;
      const my = await getir(kimlikKoku + '/manifest.json', { zamanAsimi });
      if (!my || my.durum !== 200) throw new Error('durum-' + (my ? my.durum : 'yok'));
      const ham = Buffer.from(my.govde || Buffer.alloc(0));
      rapor.istek += 1;
      let iy = null;
      try { iy = await getir(kimlikKoku + '/manifest.json' + IMZA_UZANTI, { zamanAsimi }); } catch (e) { iy = null; }
      if (!iy || iy.durum !== 200) throw new Error('manifest-imzasiz');
      if (!manifestImzasiGecerliMi(ham, Buffer.from(iy.govde || Buffer.alloc(0)).toString('utf8'),
        set.imzaAnahtari)) {
        throw new Error('manifest-imzasi-gecersiz');
      }
      manifest = manifestiDogrula(JSON.parse(ham.toString('utf8')));
      if (!manifest) throw new Error('manifest-gecersiz');
      manifestHam = ham;
      imzaMetni = Buffer.from(iy.govde || Buffer.alloc(0)).toString('utf8').trim();
    } catch (e) {
      rapor.sebep = 'manifest-alinamadi:' + (e && e.message ? e.message : 'bilinmeyen');
      gunluk(`[${ISARET}] manifest alınamadı — ${rapor.sebep} (uygulama normal devam ediyor)`);
      return rapor;
    }

    // 2b) KİMLİK — imza doğru olsa da: kanal G, bu setin kimliği, kurulu sürümden KESİN büyük.
    const kimlikRed = manifestKimligiDenetle(manifest, set.setKimligi, kurulu);
    if (kimlikRed) {
      rapor.sebep = 'manifest-reddedildi:' + kimlikRed;
      gunluk(`[${ISARET}] imzalı manifest reddedildi (${kimlikRed}: kanal=${manifest.kanal}, `
        + `set=${manifest.setKimligi}, sürüm=${manifest.surum}, kurulu=${kurulu || 'yok'}) — `
        + 'hiçbir dosyaya dokunulmadı');
      return rapor;
    }

    // ÖRTÜ KİPİ: imzası doğrulanmış manifest örtüye uygulanır; paket gövdesine dokunulmaz.
    if (ortuKoku) {
      await ortuyaUygula({
        manifest, manifestHam, imzaMetni, set: secenek.set, kok, ortuKoku, tabanKimligi, fsm, getir,
        arsiviIndir, arsivCoz, zamanAsimi, kimlikKoku, gunluk, rapor,
      });
      return rapor;
    }

    // 3) YERİNDE (Windows) — ya hep ya hiç: hazırla + doğrula, sonra tek dizide uygula.
    const kabukKumesi = manifest.kabuk.filter(kabukGirdisiGecerliMi)
      .map((g) => goreliNormalle(g.yol));
    const red = await yerindeUygula({
      manifest, set: secenek.set, kok, fsm, getir, arsiviIndir, arsivCoz, zamanAsimi, kimlikKoku,
      gunluk, rapor, damga, tabanKimligi,
    });
    if (red) return rapor;

    // 4) Kabuk artıkları — YALNIZ `EMPP_GUNCELLEME_SILME=1` ile (kesinleşmeden SONRA).
    if (silmeAcik && kabukKumesi.length) {
      const dallar = new Set(kabukKumesi.map((y) => y.split('/')[0]));
      const kume = new Set(kabukKumesi);
      const korunan = new Set(set.kitapDizinleri);
      for (const gor of await agaciTara(fsm, kok)) {
        if (gor === DAMGA_ADI) continue;
        if (gor.endsWith(GECICI_UZANTI)) continue;
        const dal = gor.split('/')[0];
        if (dal === GECICI_DIZIN) continue;
        if (korunan.has(dal)) continue;        // kitap dizinleri bu kapıya TABİ DEĞİL
        if (!dallar.has(dal)) continue;
        if (kume.has(gor)) continue;
        const hedef = hedefYoluCoz(kok, gor);
        if (!hedef) continue;
        try {
          await fsm.unlink(hedef);
          rapor.kabukSilinen += 1;
          gunluk(`[${ISARET}] kabuk artığı silindi: ${gor}`);
        } catch (e) { gunluk(`[${ISARET}] kabuk artığı silinemedi: ${gor}`); }
      }
    }

    rapor.uygulananSurum = manifest.surum;
    rapor.durum = 'guncellendi';
    rapor.sebep = 'tamam';
    gunluk(`[${ISARET}] güncellendi (${manifest.surum}) — kabuk ${rapor.kabukIndirilen}, `
      + `eklenen ${rapor.eklenen.length}, çıkarılan ${rapor.cikarilan.length}`);
  } catch (e) {
    rapor.hata = 'beklenmeyen:' + (e && e.message ? e.message : 'bilinmeyen');
    rapor.durum = 'atlandi';
    gunluk(`[${ISARET}] beklenmeyen hata — güncelleme atlandı (${rapor.hata})`);
  }
  return rapor;
}

/**
 * Pakete enjekte edilen çağrının girdiği kapı. `empp-set.json` okunur, env
 * kapıları uygulanır, akış çalıştırılır. **İstisna fırlatmaz.**
 */
async function guncellemeyiBaslat(p) {
  const secenek = p || {};
  const env = secenek.env || process.env;
  const gunluk = typeof secenek.gunluk === 'function'
    ? secenek.gunluk
    : (m) => { try { console.log(m); } catch (e) {} };
  const bos = (sebep) => ({
    setKimligi: null, taban: '', durum: 'atlandi', sebep, istek: 0,
    kabukIndirilen: 0, kabukAtlanan: 0, kabukSilinen: 0,
    eklenen: [], cikarilan: [], uyelikBasarisiz: 0, geciciAtilan: 0, artik: 0,
    kabukKitapsiz: 0, kitapZatenKurulu: 0, kuruluSurum: null,
    sira: [], hata: '',
  });
  try {
    if (!acikMi(env)) {
      gunluk(`[${ISARET}] kapalı (${ISARET}=0) — güncelleme çalıştırılmadı`);
      return bos('kapali');
    }
    const kok = String(secenek.kok || __dirname);
    const fsm = secenek.fs || varsayilanFs();
    const setYolu = secenek.setYolu || nodePath.join(kok, VARSAYILAN_SET_ADI);

    let set;
    let setHam;
    try {
      setHam = Buffer.from(await fsm.readFile(setYolu));
      set = JSON.parse(setHam.toString('utf8'));
    } catch (e) {
      gunluk(`[${ISARET}] ${VARSAYILAN_SET_ADI} okunamadı — güncelleme atlandı`);
      return bos('set-dosyasi-yok');
    }

    // Yazma kipi: Windows → yerinde (paket kökü); mac/Pardus → örtü (ortuSunucusunuKur ile AYNI karar).
    const kip = kipCoz({
      kok, env, electron: secenek.electron, platform: secenek.platform, ortuKoku: secenek.ortuKoku,
    });
    if (kip.tur === 'kapali') {
      gunluk(`[${ISARET}] örtü kullanılamıyor (${kip.sebep}) — güncelleme atlandı`);
      return bos('ortu-kapali:' + kip.sebep);
    }
    const ortuKipi = kip.tur === 'ortu';

    const rapor = await guncellemeyiCalistir({
      taban: tabaniCoz(env, set && set.taban),
      set,
      kok,
      getir: secenek.getir,
      arsiviIndir: secenek.arsiviIndir,
      arsivCoz: secenek.arsivCoz,
      fs: fsm,
      gunluk,
      zamanAsimi: zamanAsimiCoz(env),
      silmeAcik: silmeAcikMi(env),
      ortuKoku: ortuKipi ? kip.ortuKoku : '',
      tabanKimligi: ortuKipi ? tabanKimligiHesapla(setHam) : undefined,
    });
    // CANLI YENİLEME (2026-10-21): Electron ana sürecinde, güncelleme uygulandıysa pencere aynı
    // oturumda yenilenir (kurallar `canliYenilemeyiBaslat` üstünde). Akış arka planda koşar.
    if (rapor && rapor.durum === 'guncellendi' && secenek.electron && typeof secenek.electron === 'object') {
      const c = canliYenilemeyiBaslat({
        electron: secenek.electron, kok, rapor, kip, env, set, gunluk: secenek.gunluk,
      });
      rapor.canli = c ? c.durum : 'yok';
    }
    return rapor;
  } catch (e) {
    gunluk(`[${ISARET}] başlatılamadı — uygulama normal devam ediyor`);
    return bos('baslatilamadi');
  }
}

/* ==========================================================================
 * ÖRTÜ — macOS (imzalı `.app`) + Linux/Pardus (`app.asar`)   (2026-09-26)
 *
 * Nadir'in kararı (26.09): G kanalı tüm paketlerde; uzaktan değişenler kök `index.html`
 * (set menüsü), set bileşimi (`bookN/` + menü girdileri) ve her kitabın ANA klasöründeki
 * `bookN/43e23fce2b7009474555a77.js`. "Güncellemeler kurulum klasöründe çalışacak."
 *
 * NEDEN ÖRTÜ: Windows paketi asar'sız, kurulum dizini yazılabilir → güncelleyici paket
 * köküne YERİNDE yazar (o yol yukarıda, DEĞİŞMEDİ). mac `.app` imzalı + noterli: içine
 * yazmak imzayı bozar, Gatekeeper açmayı reddedebilir. Pardus'ta kurulum dizini kullanıcının
 * (`~/DijiTap/<yayıncı>/<uygulama>/`, 26.09 ProBook'ta ölçüldü: etapadmin'e ait, 755) ama
 * uygulama TEK dosya `resources/app.asar` içinde — tek tek dosya yazılamaz. İkisinde de
 * güncel dosyalar gövdenin YANINDAKİ yazılabilir bir örtüye iner:
 *   mac     → `~/Library/Application Support/<uygulama>/empp-guncelleme/` (userData)
 *   Pardus  → `<kurulum>/resources/empp-guncelleme/` (kurulum klasörü; yeni paket kurulunca
 *             AppRun eski kurulumu kenara aldığı için örtü de onunla gider)
 * Ana süreç `file:` isteklerini örtüden, yoksa paketten sunar (protokol kancası, aşağıda).
 *
 * İMZASI GEÇMEYEN ÖRTÜ DOSYASI YÜKLENMEZ:
 *   • Örtüdeki her dosya içerik-adreslidir: `nesne/<sha256><uzantı>` — ad = içeriğin özeti.
 *   • `etkin.json` imzalı manifestin nesne adını + imzasını taşır; açılışta manifest imzası
 *     PAKETE GÖMÜLÜ açık anahtarla (`empp-set.json`) yeniden doğrulanır. Sunulabilecek her
 *     yol → özet eşlemesi YALNIZ bu imzalı manifestten gelir (kabuk + eklenen kitabın
 *     imzalı `dosyalar[]` listesi). Listede olmayan örtü dosyası sunulmaz.
 *   • Kabuk nesneleri açılışta tek tek doğrulanır; biri bozuksa örtünün TAMAMI yüklenmez
 *     (karışık yeni-menü/eski-motor durumu olmasın). Kitap nesneleri ilk istekte doğrulanır.
 *   • Taban kimliği (paketteki `empp-set.json`'un özeti) değişmişse (yeni paket kuruldu)
 *     örtü yüklenmez; güncelleyici yeni tabana göre yeniden kurar.
 * ATOMİK: yeni nesneler önce yazılır, durum TEK `rename` ile (`etkin.json`) değişir. Yarım
 * kalan güncelleme eski örtüyü bozmaz. Yeni durum oturum ortasında KENDİLİĞİNDEN sunulmaz
 * (menü/motor karışmasın); canlı yenileme (aşağıda, 2026-10-21) durumu YALNIZ pencereyi
 * yenilediği anda değiştirir (ortuyuTazele), yenilenmezse sonraki açılışta sunulur. Bu oturumun
 * sunduğu nesneler budanmaz.
 * ========================================================================== */

const ORTU_DIZIN_ADI = 'empp-guncelleme';
const ORTU_ETKIN = 'etkin.json';
const ORTU_NESNE = 'nesne';
const ORTU_GUNLUK = 'empp-guncelleme.log';
const ORTU_GUNLUK_TAVANI = 1024 * 1024;
const ORTU_SEMA = 1;
/** Örtü kökünü açıkça veren ortam değişkeni (sınama + acil durum). */
const ORTU_ENV = 'EMPP_G_ORTU_KOKU';
/**
 * Örtüde ETKİSİZ yollar: Node `require` ile yüklenenler (`file:` protokolünden geçmez) ya da
 * kanalın kendi güven çapası/durumu. Manifestte olsalar da örtüye yazılmaz, sunulmaz.
 */
const ORTU_ETKISIZ_KOK = new Set([VARSAYILAN_SET_ADI, 'package.json', 'main.js', 'electron.js',
  'empp-set-guncelleyici.js', 'empp-icerik-guncelleme.js', 'app-update.yml']);
const ORTU_ETKISIZ_DAL = new Set(['node_modules', 'empp-vendor']);
const NESNE_ADI_RE = /^[0-9a-f]{64}(\.[a-z0-9]{1,12})?$/;
/** Paylaşılan `file:` örtü zinciri (K kanalı da bağlanır — tek protokol kaydı). */
const ZINCIR_ANAHTARI = '__emppDosyaOrtusu';
const ZINCIR_SURUMU = 1;
const G_ONCELIK = 20;
/** Chromium net::ERR_FILE_NOT_FOUND */
const NET_DOSYA_YOK = -6;

/** Bu oturumda sunulan (açılışta yüklenen) durumun nesneleri — budama bunlara dokunmaz. */
const OTURUM = new Map();
/** Kip kararı süreç başına bir kez (sunum ile güncelleme AYNI örtüyü görsün). */
const KIP_ONBELLEK = new Map();

function goreliNormalle(yol) {
  return String(yol == null ? '' : yol).replace(/\\/g, '/').replace(/^\.\//, '');
}

function ortudeEtkisizMi(yol) {
  const p = goreliNormalle(yol).split('/');
  if (p.some((s) => s.toLowerCase().startsWith('.empp'))) return true;
  if (p.length === 1 && ORTU_ETKISIZ_KOK.has(p[0])) return true;
  return ORTU_ETKISIZ_DAL.has(p[0]);
}

/** Üyelik dizini örtüde tek yol parçası olmalı (`book7`); gizli/etkisiz ad olamaz. */
function ortuDiziniGecerliMi(dizin) {
  return typeof dizin === 'string' && yolGuvenliMi(dizin) && !/[\\/]/.test(dizin)
    && !dizin.startsWith('.') && !ortudeEtkisizMi(dizin);
}

/** Nesne adındaki uzantı — Chromium `file:` MIME türünü uzantıdan çıkarır. */
function uzantiAl(yol) {
  const u = nodePath.posix.extname(goreliNormalle(yol)).toLowerCase();
  return /^\.[a-z0-9]{1,12}$/.test(u) ? u : '';
}

function nesneAdi(sha, yol) {
  return String(sha).toLowerCase() + uzantiAl(yol);
}

/** Eklenen kitabın imzalı dosya listesi: her girdi yol+sha256+boyut, yol güvenli, tekrar yok. */
function kitapDosyalariDogrula(liste) {
  if (!Array.isArray(liste) || !liste.length) return null;
  const gorulen = new Set();
  const cikti = [];
  for (const d of liste) {
    if (!kabukGirdisiGecerliMi(d)) return null;
    const y = goreliNormalle(d.yol);
    if (!yolGuvenliMi(y) || gorulen.has(y)) return null;
    gorulen.add(y);
    cikti.push({ yol: y, sha256: d.sha256.toLowerCase(), boyut: d.boyut });
  }
  return cikti;
}

/** Taban kimliği: paketteki `empp-set.json`'un özeti; dosya yoksa `yok`. */
function tabanKimligiHesapla(ham) {
  return ham ? sha256(Buffer.from(ham)) : 'yok';
}

async function tabanKimligiOku(fsm, kok) {
  try { return tabanKimligiHesapla(await fsm.readFile(nodePath.join(kok, VARSAYILAN_SET_ADI))); } catch (e) { return 'yok'; }
}

function tabanKimligiOkuSenkron(fsS, kok) {
  try { return tabanKimligiHesapla(fsS.readFileSync(nodePath.join(kok, VARSAYILAN_SET_ADI))); } catch (e) { return 'yok'; }
}

/* ------------------------------------------------------------- kip kararı */

/** `…/app.asar/…` → `…/app.asar`; asar içinde değilse `null`. */
function asarKoku(kok) {
  const m = /^(.*?\.asar)(?=$|[\\/])/i.exec(String(kok == null ? '' : kok));
  return m ? m[1] : null;
}

function userDataAl(app) {
  try { return app && typeof app.getPath === 'function' ? String(app.getPath('userData') || '') : ''; } catch (e) { return ''; }
}

/**
 * Yazma kipi — SAF. `yerinde` (Windows: paket köküne), `ortu` (mac/Pardus), `kapali`.
 * @param {{kok:string, platform:string|null, env?:object, app?:object, ortuKoku?:string}} o
 */
function kipBelirle(o) {
  const env = (o && o.env) || {};
  const acik = (typeof o.ortuKoku === 'string' && o.ortuKoku.trim())
    || (typeof env[ORTU_ENV] === 'string' && env[ORTU_ENV].trim()) || '';
  if (acik) return { tur: 'ortu', ortuKoku: nodePath.resolve(acik), kaynak: 'acik' };
  if (o.platform === 'win32') return { tur: 'yerinde', sebep: 'windows' };
  const asar = asarKoku(o.kok);
  if (o.platform === 'darwin') {
    // İmzalı `.app`: asar kapalı olsa bile gövdeye YAZILMAZ.
    const ud = userDataAl(o.app);
    if (!ud) return { tur: 'kapali', sebep: 'userData-yok' };
    return { tur: 'ortu', ortuKoku: nodePath.join(ud, ORTU_DIZIN_ADI), kaynak: 'userData' };
  }
  if (asar) {
    const ud = userDataAl(o.app);
    return {
      tur: 'ortu',
      ortuKoku: nodePath.join(nodePath.dirname(asar), ORTU_DIZIN_ADI),
      kaynak: 'kurulum',
      yedek: ud ? nodePath.join(ud, ORTU_DIZIN_ADI) : '',
    };
  }
  return { tur: 'yerinde', sebep: 'asar-yok' };
}

/** Yol (ya da var olan en yakın atası) bu kullanıcıya yazılabilir mi? Dizin OLUŞTURMAZ. */
function yazilabilirMi(yol, fsS = require('fs')) {
  let p = nodePath.resolve(String(yol || ''));
  for (let i = 0; i < 64; i++) {
    try {
      fsS.accessSync(p, fsS.constants.W_OK);
      return true;
    } catch (e) {
      if (!e || e.code !== 'ENOENT') return false;
    }
    const ust = nodePath.dirname(p);
    if (ust === p) return false;
    p = ust;
  }
  return false;
}

function electronAl() {
  try {
    if (!(process.versions && process.versions.electron)) return null;
    if (process.env.ELECTRON_RUN_AS_NODE) return null;
    const e = require('electron');
    return e && typeof e === 'object' ? e : null;
  } catch (e) { return null; }
}

/**
 * Kip + yazılabilirlik (kurulum dizini yazılamıyorsa userData yedeği). Süreç başına önbellekli.
 * Düz Node'da (Electron yok) platform bilinmez → yalnız asar/açık örtü kipe girer; eski
 * (yerinde) testler aynen koşar.
 */
function kipCoz(o) {
  const secenek = o || {};
  const kok = nodePath.resolve(String(secenek.kok || ''));
  const anahtar = kok + '\0' + (secenek.ortuKoku || '') + '\0'
    + ((secenek.env && secenek.env[ORTU_ENV]) || '');
  if (!secenek.yenile && KIP_ONBELLEK.has(anahtar)) return KIP_ONBELLEK.get(anahtar);
  const electron = secenek.electron !== undefined
    ? (secenek.electron && typeof secenek.electron === 'object' ? secenek.electron : null)
    : electronAl();
  const app = electron ? electron.app : null;
  const platform = secenek.platform || (electron ? process.platform : null);
  let k = kipBelirle({ kok, platform, env: secenek.env || process.env, app, ortuKoku: secenek.ortuKoku });
  if (k.tur === 'ortu' && k.kaynak === 'kurulum' && !yazilabilirMi(k.ortuKoku)) {
    k = k.yedek
      ? { tur: 'ortu', ortuKoku: k.yedek, kaynak: 'userData-yedek' }
      : { tur: 'kapali', sebep: 'ortu-yazilamaz' };
  }
  KIP_ONBELLEK.set(anahtar, k);
  return k;
}

/* ------------------------------------------------- örtü: güncelleyici tarafı */

async function nesneleriBuda(fsm, nesneKoku, gereken, korunan, gunluk) {
  let girdiler;
  try { girdiler = await fsm.readdir(nesneKoku); } catch (e) { return 0; }
  let n = 0;
  for (const ad of girdiler) {
    if (!NESNE_ADI_RE.test(ad)) continue; // tanımadığımız dosyaya dokunulmaz
    if (gereken.has(ad) || (korunan && korunan.has(ad))) continue;
    try { await fsm.unlink(nodePath.join(nesneKoku, ad)); n += 1; } catch (e) {}
  }
  if (n) gunluk(`[${ISARET}] örtü budandı: ${n} kullanılmayan nesne`);
  return n;
}

/**
 * İmzası doğrulanmış manifesti örtüye uygular. Paket gövdesine YAZMAZ. İstisna fırlatmaz;
 * sonucu `rapor`a yazar. Sıra sözleşme §5 ile aynı: önce kitap verisi, sonra kabuk; ama
 * kesinleştirme TEK rename olduğundan ara durum hiç sunulmaz.
 */
async function ortuyaUygula(c) {
  const {
    manifest, manifestHam, imzaMetni, kok, ortuKoku, fsm, getir, arsiviIndir, arsivCoz,
    zamanAsimi, kimlikKoku, gunluk, rapor,
  } = c;
  const set = setiNormalize(c.set);
  const nesneKoku = nodePath.join(ortuKoku, ORTU_NESNE);
  const geciciKok = nodePath.join(ortuKoku, GECICI_DIZIN);
  rapor.ortuKoku = ortuKoku;
  rapor.ortuEtkisiz = 0;
  const gereken = new Set();
  let sayac = 0;

  const nesneVar = async (ad, sha, boyut) => {
    if (!onceden.has(ad)) return false;
    const y = nodePath.join(nesneKoku, ad);
    try {
      const st = await fsm.stat(y);
      if (!st || st.size !== boyut) return false;
      return sha256(await fsm.readFile(y)) === String(sha).toLowerCase();
    } catch (e) { return false; }
  };
  const nesneYaz = async (ad, veri) => {
    sayac += 1;
    const gec = nodePath.join(geciciKok, 'n' + sayac + '-' + ad + GECICI_UZANTI);
    await fsm.writeFile(gec, veri);
    await fsm.rename(gec, nodePath.join(nesneKoku, ad));
  };
  const temizle = async () => {
    try { await fsm.rm(geciciKok, { recursive: true, force: true }); } catch (e) {}
  };

  // Bu koşudan ÖNCE var olan nesneler. Yeniden kullanım YALNIZ bunlarla: bu koşuda başka bir
  // yoldan üretilen aynı içerik, o yolun kendi ucunu doğrulamaktan muaf tutmaz (ya hep ya hiç —
  // bozuk uç her kipte aynı sonucu verir; G uçtan uca 'kismi-bozuk').
  let onceden = new Set();
  try {
    await fsm.mkdir(nesneKoku, { recursive: true });
    await temizle();
    await fsm.mkdir(geciciKok, { recursive: true });
    onceden = new Set(await fsm.readdir(nesneKoku));
  } catch (e) {
    rapor.durum = 'atlandi';
    rapor.sebep = 'ortu-yazilamadi';
    gunluk(`[${ISARET}] örtü dizini yazılamadı (${ortuKoku}) — güncelleme atlandı`);
    return;
  }

  // 1) ÜYELİK — ekle: arşiv imzalı sha256 ile doğrulanır. Dosya listesi iki yoldan gelir:
  //    (a) manifestte imzalı `dosyalar[]` varsa o (arşiv yalnız nesne eksikse iner);
  //    (b) yoksa (G yayın aracının bugünkü biçimi) liste ARŞİVDEN türetilir ve arşiv içerik-adresli
  //        nesne olarak SAKLANIR — açılışta liste o arşivden yeniden türetilerek doğrulanır; aynı
  //        sha256'lı arşiv (birikimli manifest) yeniden İNDİRİLMEZ.
  const eklenen = [];
  const cikarilan = [];
  const dallar = new Set();
  const eklenenDal = new Map(); // lower → {dizin, dosyalar Map(yol → {sha256, boyut})}
  const kitapListeleri = {};
  for (const g of manifest.kitaplar) {
    if (!uyelikGirdisiGecerliMi(g) || !ortuDiziniGecerliMi(g.dizin)) {
      rapor.uyelikBasarisiz += 1;
      gunluk(`[${ISARET}] üyelik girdisi eksik/bozuk — reddedildi`);
      continue;
    }
    const dal = g.dizin;
    if (dallar.has(dal.toLowerCase())) {
      rapor.uyelikBasarisiz += 1;
      gunluk(`[${ISARET}] üyelik dizini tekrarlanıyor — reddedildi: ${dal}`);
      continue;
    }
    dallar.add(dal.toLowerCase());
    if (g.durum === 'cikar') {
      cikarilan.push(dal);
      rapor.sira.push({ tur: 'kitap-cikar', ad: dal });
      gunluk(`[${ISARET}] kitap örtüde gizlenecek: ${dal}`);
      continue;
    }
    const turetilecek = g.dosyalar === undefined;
    const imzaliListe = turetilecek ? null : kitapDosyalariDogrula(g.dosyalar);
    if (!turetilecek && !imzaliListe) {
      rapor.uyelikBasarisiz += 1;
      gunluk(`[${ISARET}] kitap eklenemedi: ${dal} — imzalı dosya listesi (dosyalar[]) bozuk; `
        + 'örtüde imzasız dosya sunulmaz');
      continue;
    }
    const arsivSha = g.sha256.toLowerCase();
    const arsivAdi = arsivSha + '.zip';
    try {
      let dosyalar = imzaliListe;
      let indi = false;
      if (turetilecek) {
        // (b) Arşiv nesnesi zaten varsa (aynı sha256) indirme yok.
        if (!(await nesneVar(arsivAdi, arsivSha, g.boyut))) {
          const arsiv = nodePath.join(geciciKok, adiSadelestir(dal) + '.arsiv' + GECICI_UZANTI);
          rapor.istek += 1;
          const ind = await arsiviIndir(g.kaynak, arsiv, { zamanAsimi });
          if (!ind || ind.durum !== 200) throw new Error('durum-' + (ind ? ind.durum : 'yok'));
          if (ind.boyut !== g.boyut) throw new Error('boyut-uyusmaz');
          if (String(ind.ozet).toLowerCase() !== arsivSha) throw new Error('sha256-uyusmaz');
          await fsm.rename(arsiv, nodePath.join(nesneKoku, arsivAdi));
          indi = true;
        } else {
          rapor.kitapZatenKurulu += 1;
        }
        const liste = [];
        const gorulen = new Set();
        const yazilacak = [];
        arsivGez(await fsm.readFile(nodePath.join(nesneKoku, arsivAdi)), (ge) => {
          const y = goreliNormalle(ge && ge.yol);
          if (!yolGuvenliMi(y)) throw new Error('arsiv-yol-kacisi:' + y);
          if (gorulen.has(y.toLowerCase())) throw new Error('arsivde-cift-girdi:' + y);
          gorulen.add(y.toLowerCase());
          const veri = Buffer.from(ge.veri);
          const d = { yol: y, sha256: sha256(veri), boyut: veri.length };
          liste.push(d);
          yazilacak.push({ d, veri });
        });
        for (const { d, veri } of yazilacak) {
          if (!(await nesneVar(nesneAdi(d.sha256, d.yol), d.sha256, d.boyut))) {
            await nesneYaz(nesneAdi(d.sha256, d.yol), veri);
          }
        }
        dosyalar = liste;
        kitapListeleri[dal] = { arsiv: arsivAdi, dosyalar: liste.map((d) => ({ ...d })) };
        gereken.add(arsivAdi);
      } else {
        // (a) İmzalı liste: nesneler eksikse arşiv iner, her dosya listeyle kıyaslanır.
        let eksik = false;
        for (const d of dosyalar) {
          if (!(await nesneVar(nesneAdi(d.sha256, d.yol), d.sha256, d.boyut))) { eksik = true; break; }
        }
        if (eksik) {
          const arsiv = nodePath.join(geciciKok, adiSadelestir(dal) + '.arsiv' + GECICI_UZANTI);
          rapor.istek += 1;
          const ind = await arsiviIndir(g.kaynak, arsiv, { zamanAsimi });
          if (!ind || ind.durum !== 200) throw new Error('durum-' + (ind ? ind.durum : 'yok'));
          if (ind.boyut !== g.boyut) throw new Error('boyut-uyusmaz');
          if (String(ind.ozet).toLowerCase() !== arsivSha) throw new Error('sha256-uyusmaz');
          const bekl = new Map(dosyalar.map((d) => [d.yol, d]));
          const uretilen = new Set();
          for (const ge of arsivCoz(await fsm.readFile(arsiv))) {
            const y = goreliNormalle(ge && ge.yol);
            if (!yolGuvenliMi(y)) throw new Error('arsiv-yol-kacisi:' + y);
            const d = bekl.get(y);
            if (!d) throw new Error('arsivde-listesiz-dosya:' + y);
            const veri = Buffer.from(ge.veri);
            if (veri.length !== d.boyut || sha256(veri) !== d.sha256) throw new Error('dosya-ozeti-uyusmaz:' + y);
            if (!uretilen.has(y)) { await nesneYaz(nesneAdi(d.sha256, y), veri); uretilen.add(y); }
          }
          for (const d of dosyalar) if (!uretilen.has(d.yol)) throw new Error('arsivde-eksik:' + d.yol);
          try { await fsm.unlink(arsiv); rapor.geciciAtilan += 1; } catch (e) {}
          indi = true;
        } else {
          rapor.kitapZatenKurulu += 1;
        }
      }
      for (const d of dosyalar) gereken.add(nesneAdi(d.sha256, d.yol));
      eklenenDal.set(dal.toLowerCase(), { dizin: dal, dosyalar: new Map(dosyalar.map((d) => [d.yol, d])) });
      eklenen.push(dal);
      rapor.sira.push({ tur: 'kitap-ekle', ad: dal });
      gunluk(`[${ISARET}] kitap örtüye eklendi: ${dal} (${dosyalar.length} dosya`
        + `${turetilecek ? ', liste arşivden' : ''}${indi ? '' : ', arşiv/nesneler zaten vardı'})`);
    } catch (e) {
      rapor.uyelikBasarisiz += 1;
      gunluk(`[${ISARET}] kitap eklenemedi (${e && e.message}) — örtü değişmedi: ${dal}`);
    }
  }
  if (rapor.uyelikBasarisiz > 0) {
    await temizle();
    rapor.durum = 'kismi';
    rapor.sebep = 'uyelik-eksik-kabuk-atlandi';
    gunluk(`[${ISARET}] ${rapor.uyelikBasarisiz} üyelik hamlesi başarısız — örtü DEĞİŞMEDİ`);
    return;
  }

  // 2) KABUK — yalnız paketteki (ya da eklenen kitaptaki) kopyası tutmayan dosyalar iner.
  let kabukBasarisiz = 0;
  const ortuYollari = [];
  for (const g of manifest.kabuk) {
    if (!kabukGirdisiGecerliMi(g)) {
      rapor.kabukAtlanan += 1; kabukBasarisiz += 1;
      gunluk(`[${ISARET}] kabuk girdisi eksik/bozuk — atlandı`);
      continue;
    }
    const yol = goreliNormalle(g.yol);
    if (!yolGuvenliMi(yol)) {
      rapor.kabukAtlanan += 1; kabukBasarisiz += 1;
      gunluk(`[${ISARET}] kabuk yolu kök dışına çıkıyor — atlandı: ${yol}`);
      continue;
    }
    const ilk = yol.split('/')[0];
    const ekDal = yol.includes('/') ? eklenenDal.get(ilk.toLowerCase()) : null;
    if (ortudeEtkisizMi(yol) || (yol.includes('/') && cikarilan.some((x) => x.toLowerCase() === ilk.toLowerCase()))) {
      rapor.ortuEtkisiz += 1;
      gunluk(`[${ISARET}] örtüde etkisiz (Node require / kanal durumu / çıkarılan kitap) — atlandı: ${yol}`);
      continue;
    }
    // Kural 8: kitabı tabanda olmayan ve eklenmeyen `bookN/…` girdisi atlanır (boş kitap yok).
    const kd = kitapDaliAl(yol, set);
    if (kd && !ekDal && !(await dizinMi(fsm, nodePath.join(kok, kd)))) {
      rapor.kabukKitapsiz += 1;
      gunluk(`[${ISARET}] kitabı tabanda yok, eklenmiyor — atlandı: ${yol}`);
      continue;
    }
    const sha = g.sha256.toLowerCase();
    const ad = nesneAdi(sha, yol);
    if (ekDal) {
      const ic = ekDal.dosyalar.get(yol.slice(ilk.length + 1));
      if (ic && ic.sha256 === sha && ic.boyut === g.boyut) continue; // arşivdeki güncel
    }
    if (await nesneVar(ad, sha, g.boyut)) { ortuYollari.push(yol); gereken.add(ad); continue; }
    let taban = null;
    if (!ekDal) {
      try { taban = Buffer.from(await fsm.readFile(nodePath.join(kok, yol))); } catch (e) { taban = null; }
    }
    if (taban && taban.length === g.boyut && sha256(taban) === sha) continue; // paketteki güncel
    let yanit;
    try {
      rapor.istek += 1;
      yanit = await getir(kimlikKoku + '/dosya/' + yol.split('/').map(encodeURIComponent).join('/'),
        { zamanAsimi });
    } catch (e) {
      rapor.kabukAtlanan += 1; kabukBasarisiz += 1;
      gunluk(`[${ISARET}] kabuk indirilemedi (${e && e.message}) — atlandı: ${yol}`);
      continue;
    }
    if (!yanit || yanit.durum !== 200) {
      rapor.kabukAtlanan += 1; kabukBasarisiz += 1;
      gunluk(`[${ISARET}] kabuk durum ${yanit ? yanit.durum : 'yok'} — atlandı: ${yol}`);
      continue;
    }
    const govde = Buffer.from(yanit.govde || Buffer.alloc(0));
    if (govde.length !== g.boyut || sha256(govde) !== sha) {
      rapor.kabukAtlanan += 1; kabukBasarisiz += 1;
      gunluk(`[${ISARET}] ${govde.length !== g.boyut ? 'boyut' : 'sha256'} uyuşmadı — atlandı: ${yol}`);
      continue;
    }
    try { await nesneYaz(ad, govde); } catch (e) {
      rapor.kabukAtlanan += 1; kabukBasarisiz += 1;
      gunluk(`[${ISARET}] örtüye yazılamadı — atlandı: ${yol}`);
      continue;
    }
    ortuYollari.push(yol);
    gereken.add(ad);
    rapor.kabukIndirilen += 1;
    rapor.sira.push({ tur: 'kabuk', ad: yol });
  }
  if (kabukBasarisiz > 0) {
    await temizle();
    rapor.durum = 'kismi';
    rapor.sebep = kabukBasarisiz + '-kabuk-dosyasi-atlandi';
    gunluk(`[${ISARET}] kabuk eksik (${kabukBasarisiz}) — örtü DEĞİŞMEDİ`);
    return;
  }

  // 3) KESİNLEŞTİRME — tek atomik rename.
  const manifestAdi = sha256(manifestHam) + '.json';
  try {
    if (!(await nesneVar(manifestAdi, manifestAdi.slice(0, 64), manifestHam.length))) {
      await nesneYaz(manifestAdi, manifestHam);
    }
    gereken.add(manifestAdi);
    const etkin = {
      sema: ORTU_SEMA,
      setKimligi: set.setKimligi,
      surum: manifest.surum,
      tabanKimligi: c.tabanKimligi || 'yok',
      manifest: manifestAdi,
      imza: imzaMetni,
      ortuYollari: ortuYollari.slice().sort(),
      eklenen,
      cikarilan,
      // Arşivden türetilmiş kitap listeleri (imzalı `dosyalar[]` yoksa). YETKİ DEĞİL, İPUCU:
      // açılışta liste imzalı sha256'lı arşiv nesnesinden yeniden türetilip kıyaslanır.
      kitapListeleri,
      zaman: new Date().toISOString(),
    };
    const gec = nodePath.join(geciciKok, ORTU_ETKIN + GECICI_UZANTI);
    await fsm.writeFile(gec, Buffer.from(JSON.stringify(etkin, null, 2) + '\n', 'utf8'));
    await fsm.rename(gec, nodePath.join(ortuKoku, ORTU_ETKIN));
  } catch (e) {
    await temizle();
    rapor.durum = 'kismi';
    rapor.sebep = 'ortu-kesinlestirilemedi';
    gunluk(`[${ISARET}] örtü kesinleştirilemedi (${e && e.message}) — eski örtü geçerli`);
    return;
  }
  await temizle();

  // 4) BUDAMA — yeni durumun ve BU OTURUMDA sunulan durumun nesneleri korunur.
  rapor.ortuBudanan = await nesneleriBuda(fsm, nesneKoku, gereken, OTURUM.get(ortuKoku), gunluk);

  rapor.eklenen = eklenen;
  rapor.cikarilan = cikarilan;
  rapor.uygulananSurum = manifest.surum;
  rapor.durum = 'guncellendi';
  rapor.sebep = 'tamam';
  gunluk(`[${ISARET}] örtü güncellendi (${ortuKoku}) — kabuk ${rapor.kabukIndirilen}, eklenen `
    + `${eklenen.length}, çıkarılan ${cikarilan.length}; canlı yenilemede ya da sonraki açılışta sunulur`);
}

/* ------------------------------------------------------ örtü: sunum tarafı */

/** Nesnenin boyutu + özeti doğru mu? Sonuç stat'a göre önbelleklenir (ikinci istek ucuz). */
function nesneDogrulaSenkron(fsS, d, ad, e) {
  const y = nodePath.join(d.nesneKoku, ad);
  let st;
  try { st = fsS.statSync(y); } catch (x) { return false; }
  if (!st.isFile() || st.size !== e.boyut) return false;
  const imza = st.size + ':' + st.mtimeMs + ':' + st.ino;
  const onceki = d.dogrulanan.get(ad);
  if (onceki && onceki.imza === imza) return onceki.gecerli;
  let gecerli = false;
  try { gecerli = sha256(fsS.readFileSync(y)) === e.sha256; } catch (x) { gecerli = false; }
  d.dogrulanan.set(ad, { imza, gecerli });
  return gecerli;
}

function kumeEsit(dizi, kume) {
  if (!Array.isArray(dizi)) return false;
  const a = new Set(dizi.map((x) => String(x).toLowerCase()));
  if (a.size !== kume.size) return false;
  for (const x of kume) if (!a.has(x)) return false;
  return true;
}

/**
 * Örtünün etkin durumunu yükler ve DOĞRULAR (senkron — ana süreçte pencereden önce).
 * `gecerli:false` ise hiçbir örtü dosyası sunulmaz; `sebep` nedenini söyler.
 * @param {{kok:string, ortuKoku:string, set?:object, tabanKimligi?:string, fsSenkron?:object}} o
 */
function ortuDurumuYukle(o) {
  const fsS = (o && o.fsSenkron) || require('fs');
  const ortuKoku = nodePath.resolve(String((o && o.ortuKoku) || ''));
  const kok = String((o && o.kok) || '');
  const d = {
    gecerli: false,
    sebep: '',
    ortuKoku,
    nesneKoku: nodePath.join(ortuKoku, ORTU_NESNE),
    surum: null,
    harita: new Map(),
    ortuYollari: new Set(),
    eklenen: new Set(),
    cikarilan: new Set(),
    nesneler: new Set(),
    dogrulanan: new Map(),
    /** lower dal → {dizin, dosyalar: Map(yol → {sha256, boyut}), turetilmis, arsivAdi, arsivSha,
     *  arsivBoyut, dogrulandi: null|true|false} — eklenen kitapların dosya haritası. */
    kitaplar: new Map(),
  };
  const red = (s) => { d.sebep = s; d.gecerli = false; return d; };
  try {
    let etkinHam;
    try { etkinHam = fsS.readFileSync(nodePath.join(ortuKoku, ORTU_ETKIN)); } catch (e) { return red('etkin-yok'); }
    let etkin;
    try { etkin = JSON.parse(Buffer.from(etkinHam).toString('utf8')); } catch (e) { return red('etkin-bozuk'); }
    if (!etkin || typeof etkin !== 'object' || etkin.sema !== ORTU_SEMA) return red('etkin-sema');

    let set;
    if (o && o.set && typeof o.set === 'object') set = setiNormalize(o.set);
    else {
      try { set = setiNormalize(JSON.parse(fsS.readFileSync(nodePath.join(kok, VARSAYILAN_SET_ADI), 'utf8'))); } catch (e) { return red('set-dosyasi-yok'); }
    }
    if (!acikAnahtarCoz(set.imzaAnahtari)) return red('imza-anahtari-yok');
    if (set.setKimligi == null || String(etkin.setKimligi) !== set.setKimligi) return red('set-kimligi-farkli');
    const tk = (o && typeof o.tabanKimligi === 'string' && o.tabanKimligi)
      ? o.tabanKimligi : tabanKimligiOkuSenkron(fsS, kok);
    if (etkin.tabanKimligi !== tk) return red('taban-degisti');

    const mAdi = String(etkin.manifest || '');
    if (!/^[0-9a-f]{64}\.json$/.test(mAdi)) return red('manifest-adi-bozuk');
    let mHam;
    try { mHam = fsS.readFileSync(nodePath.join(d.nesneKoku, mAdi)); } catch (e) { return red('manifest-yok'); }
    if (sha256(mHam) !== mAdi.slice(0, 64)) return red('manifest-bozuk');
    if (!manifestImzasiGecerliMi(mHam, etkin.imza, set.imzaAnahtari)) return red('imza-gecersiz');
    let m = null;
    try { m = manifestiDogrula(JSON.parse(Buffer.from(mHam).toString('utf8'))); } catch (e) { m = null; }
    if (!m) return red('manifest-gecersiz');
    if (m.surum !== etkin.surum) return red('surum-uyusmaz');
    // Kimlik: kesinleşmiş durum da yalnız bu setin G kanalına ait olabilir.
    if (m.kanal !== KANAL || m.setKimligi !== set.setKimligi) return red('manifest-kimligi');

    const dallar = new Set();
    const listeler = (etkin.kitapListeleri && typeof etkin.kitapListeleri === 'object')
      ? etkin.kitapListeleri : {};
    for (const g of m.kitaplar) {
      // Kesinleşmiş durumda bozuk girdi olamaz (güncelleyici reddeder) — varsa elle oynanmıştır.
      if (!uyelikGirdisiGecerliMi(g) || !ortuDiziniGecerliMi(g.dizin)) return red('manifest-uyelik-bozuk');
      const dl = g.dizin.toLowerCase();
      if (dallar.has(dl)) return red('manifest-uyelik-bozuk');
      dallar.add(dl);
      if (g.durum === 'cikar') { d.cikarilan.add(dl); continue; }
      const kitap = {
        dizin: g.dizin, dosyalar: new Map(), turetilmis: false,
        arsivAdi: '', arsivSha: g.sha256.toLowerCase(), arsivBoyut: g.boyut, dogrulandi: true,
      };
      let dosyalar;
      if (g.dosyalar === undefined) {
        // Arşivden türetilmiş liste: etkin.json'daki liste İPUCUDUR; ilk istekte imzalı sha256'lı
        // arşiv nesnesinden yeniden türetilip kıyaslanır (kitapTuretilmisDogrula).
        const kl = listeler[g.dizin];
        if (!kl || kl.arsiv !== kitap.arsivSha + '.zip') return red('kitap-listesi-yok');
        dosyalar = kitapDosyalariDogrula(kl.dosyalar);
        if (!dosyalar) return red('kitap-listesi-yok');
        kitap.turetilmis = true;
        kitap.arsivAdi = kl.arsiv;
        kitap.dogrulandi = null;
        d.nesneler.add(kl.arsiv);
      } else {
        dosyalar = kitapDosyalariDogrula(g.dosyalar);
        if (!dosyalar) return red('kitap-listesi-yok');
      }
      d.eklenen.add(dl);
      for (const x of dosyalar) {
        kitap.dosyalar.set(x.yol, { sha256: x.sha256, boyut: x.boyut });
        d.nesneler.add(nesneAdi(x.sha256, g.dizin + '/' + x.yol));
      }
      d.kitaplar.set(dl, kitap);
    }
    for (const g of m.kabuk) {
      if (!kabukGirdisiGecerliMi(g)) return red('manifest-kabuk-bozuk');
      const y = goreliNormalle(g.yol);
      if (!yolGuvenliMi(y)) return red('manifest-kabuk-bozuk');
      if (ortudeEtkisizMi(y)) continue;
      if (y.includes('/') && d.cikarilan.has(y.split('/')[0].toLowerCase())) continue;
      d.harita.set(y, { sha256: g.sha256.toLowerCase(), boyut: g.boyut, kitap: false });
    }
    if (!Array.isArray(etkin.ortuYollari)) return red('etkin-bozuk');
    for (const y0 of etkin.ortuYollari) {
      const y = goreliNormalle(y0);
      const e = d.harita.get(y);
      if (!e) return red('etkin-uyusmaz');
      const ad = nesneAdi(e.sha256, y);
      // Kabuk nesnesi açılışta doğrulanır: biri bile bozuksa örtünün TAMAMI yüklenmez.
      if (!nesneDogrulaSenkron(fsS, d, ad, e)) return red('nesne-bozuk:' + y);
      d.ortuYollari.add(y);
      d.nesneler.add(ad);
    }
    if (!kumeEsit(etkin.eklenen, d.eklenen) || !kumeEsit(etkin.cikarilan, d.cikarilan)) {
      return red('etkin-uyusmaz');
    }
    d.nesneler.add(mAdi);
    d.surum = m.surum;
    d.gecerli = true;
    d.sebep = 'tamam';
    return d;
  } catch (e) {
    return red('beklenmeyen:' + (e && e.message));
  }
}

/**
 * Paket-göreli yol için örtü kararı. SAF (nesne doğrulaması hariç).
 * @returns {{tur:'ortu', yol:string} | {tur:'yok'} | null}  null = paketin kendi dosyası
 */
function ortuCoz(d, rel, fsS) {
  if (!d || !d.gecerli) return null;
  const y = goreliNormalle(rel);
  if (!yolGuvenliMi(y)) return null;
  const f = fsS || require('fs');
  const parca = y.split('/');
  const dal = parca[0].toLowerCase();
  // Kabuk örtüsü ÖNCE — eklenen kitabın içindeki imzalı kabuk girdisi (ör. motor) dahil.
  if (d.ortuYollari.has(y)) {
    const e = d.harita.get(y);
    const ad = nesneAdi(e.sha256, y);
    if (nesneDogrulaSenkron(f, d, ad, e)) return { tur: 'ortu', yol: nodePath.join(d.nesneKoku, ad) };
    // Oturum ortasında bozulan kabuk nesnesi yerine paketin (imzalı) kopyası sunulur; eklenen
    // kitapta ise kitabın kendi (arşivdeki) kopyasına düşülür.
    if (!d.eklenen.has(dal)) return null;
  }
  if (d.eklenen.has(dal)) {
    // Eklenen kitabın dizini TAMAMEN örtünündür: listede olmayan / bozuk dosya sunulmaz.
    const kitap = d.kitaplar.get(dal);
    if (!kitap || parca.length < 2) return { tur: 'yok' };
    if (kitap.dogrulandi === null) kitap.dogrulandi = kitapTuretilmisDogrula(f, d, kitap);
    if (!kitap.dogrulandi) return { tur: 'yok' };
    const e = kitap.dosyalar.get(parca.slice(1).join('/'));
    if (!e) return { tur: 'yok' };
    const ad = nesneAdi(e.sha256, y);
    return nesneDogrulaSenkron(f, d, ad, e) ? { tur: 'ortu', yol: nodePath.join(d.nesneKoku, ad) } : { tur: 'yok' };
  }
  if (d.cikarilan.has(dal)) return { tur: 'yok' };
  return null;
}

/**
 * Arşivden türetilmiş kitap listesini DOĞRULAR (süreç başına bir kez, ilk istekte): arşiv
 * nesnesinin boyutu + sha256'sı imzalı manifesttekiyle aynı mı, ve arşivden yeniden türetilen
 * liste `etkin.json`'daki listeyle birebir mi? Değilse kitabın hiçbir dosyası sunulmaz.
 */
function kitapTuretilmisDogrula(fsS, d, kitap) {
  try {
    const b = fsS.readFileSync(nodePath.join(d.nesneKoku, kitap.arsivAdi));
    if (b.length !== kitap.arsivBoyut || sha256(b) !== kitap.arsivSha) return false;
    const gorulen = new Map();
    arsivGez(b, (ge) => {
      const yol = goreliNormalle(ge && ge.yol);
      if (!yolGuvenliMi(yol) || gorulen.has(yol)) throw new Error('arsiv-bozuk');
      gorulen.set(yol, { sha256: sha256(ge.veri), boyut: ge.veri.length });
    });
    if (gorulen.size !== kitap.dosyalar.size) return false;
    for (const [yol, e] of kitap.dosyalar) {
      const g = gorulen.get(yol);
      if (!g || g.sha256 !== e.sha256 || g.boyut !== e.boyut) return false;
    }
    return true;
  } catch (e) { return false; }
}

/**
 * Örtünün ETKİN görünümü: paket-göreli yol → sunulacak mutlak dosya (paketten ya da örtüden).
 * Gizlenen yollar listede yoktur. Kabul/uçtan uca koşum ve tanı için (Electron gerektirmez).
 * @returns {Map<string,string>}
 */
function ortuGorunumu(d, kok, fsS) {
  const f = fsS || require('fs');
  const k = nodePath.resolve(String(kok || ''));
  const cikti = new Map();
  const koy = (y) => {
    if (cikti.has(y)) return;
    const r = ortuCoz(d, y, f);
    if (r === null) {
      const t = nodePath.join(k, y);
      try { if (f.statSync(t).isFile()) cikti.set(y, t); } catch (e) {}
    } else if (r.tur === 'ortu') cikti.set(y, r.yol);
  };
  const yigin = [''];
  while (yigin.length) {
    const on = yigin.pop();
    let girdiler = [];
    try { girdiler = f.readdirSync(on ? nodePath.join(k, on) : k, { withFileTypes: true }); } catch (e) { girdiler = []; }
    for (const g of girdiler) {
      const y = on ? on + '/' + g.name : g.name;
      if (g.isDirectory()) yigin.push(y);
      else if (g.isFile()) koy(y);
    }
  }
  if (d && d.gecerli) {
    for (const y of d.ortuYollari) koy(y);
    for (const kitap of d.kitaplar.values()) for (const ic of kitap.dosyalar.keys()) koy(kitap.dizin + '/' + ic);
  }
  return cikti;
}

/** Ana sürecin renderer'a bıraktığı örtü işaretleri (EMPP_WORK_DIR ile aynı yol: env). */
const ORTU_ENV_ETKIN = 'EMPP_G_ORTU_KOKU_ETKIN';
const ORTU_ENV_SURUM = 'EMPP_G_ORTU_SURUM_ETKIN';

/**
 * RENDERER fs-shim'i için örtü OKUYUCUSU — YALNIZ OKUMA (yazma yolu/WORK değişmez).
 *
 * NEDEN (2026-09-26 ölçümü, SM4 11811 build'i, `book1/ab436b32….main.js`): kitap okuyucusu kitap
 * dosyalarını renderer'da `window.require('fs')` ile okur — `assets/<id>/data/BookContent.xml`
 * `existsSync` + `readFileSync` (+DOMParser), kapak için `readdirSync(assets/<id>)`, `imKeys.dll`
 * ve `kurum.txt` `existsSync/readFileSync`. Yollar `path.join(window.__dirname, …)` =
 * `…/app.asar/bookN/…`. G ile EKLENEN kitap pakette olmadığı için bu okumalar `file:` zincirini
 * (zincirKur) HİÇ görmez → ENOENT. Bu okuyucu aynı imzalı etkin durumdan (ortuDurumuYukle)
 * mutlak paket yolunu örtü nesnesine çevirir; eklenen kitabın dizinlerini listeler.
 *
 * Ana süreç örtüyü kurunca `EMPP_G_ORTU_KOKU_ETKIN` + `EMPP_G_ORTU_SURUM_ETKIN` yazar; renderer
 * `surum` aynıysa kullanır (oturum ortasında uygulanan güncelleme sonraki açılışa kalır — ana
 * sürecin sunduğuyla karışmasın).
 * @param {{kok:string, ortuKoku:string, surum?:string, fsSenkron?:object}} o
 * @returns {null | {surum:string, yol:(mutlak:string)=>string|null,
 *   liste:(mutlakDizin:string)=>null|{tam:boolean, adlar:string[], cikar:string[], dizinMi:(ad:string)=>boolean}}}
 */
function ortuFsOkuyucu(o) {
  const fsS = (o && o.fsSenkron) || require('fs');
  const kok = nodePath.resolve(String((o && o.kok) || ''));
  if (!o || !o.ortuKoku) return null;
  const d = ortuDurumuYukle({ kok, ortuKoku: o.ortuKoku, fsSenkron: fsS });
  if (!d.gecerli) return null;
  if (o.surum && d.surum !== o.surum) return null;
  const goreli = (m) => {
    if (typeof m !== 'string' || !m) return null;
    const r = nodePath.relative(kok, nodePath.resolve(m));
    if (r === '') return '';
    if (r.startsWith('..') || nodePath.isAbsolute(r)) return null;
    return r.split(nodePath.sep).join('/');
  };
  // Örtünün getirdiği dizin → çocuk adları (eklenen kitapların tüm dizinleri + kabuk örtüsü yolları).
  const dizinler = new Map();
  const yolEkle = (y) => {
    const p = y.split('/');
    for (let i = 0; i < p.length; i++) {
      const ust = p.slice(0, i).join('/');
      if (!dizinler.has(ust)) dizinler.set(ust, new Set());
      dizinler.get(ust).add(p[i]);
    }
  };
  for (const kitap of d.kitaplar.values()) for (const ic of kitap.dosyalar.keys()) yolEkle(kitap.dizin + '/' + ic);
  for (const y of d.ortuYollari) yolEkle(y);
  const eklenenDal = (rel) => rel !== '' && d.eklenen.has(rel.split('/')[0].toLowerCase());
  const yokKoku = nodePath.join(d.ortuKoku, '.yok');
  return {
    surum: d.surum,
    yol(mutlak) {
      const rel = goreli(mutlak);
      if (rel == null || rel === '') return null;
      const r = ortuCoz(d, rel, fsS);
      if (r && r.tur === 'ortu') return r.yol;
      // Eklenen kitabın DİZİNİ (book4, book4/assets/1 …): var ve dizin görünsün.
      if (eklenenDal(rel) && dizinler.has(rel)) return d.nesneKoku;
      if (r && r.tur === 'yok') return nodePath.join(yokKoku, rel); // gizli → ENOENT
      return null;
    },
    liste(mutlakDizin) {
      const rel = goreli(mutlakDizin);
      if (rel == null) return null;
      const dizinMi = (ad) => dizinler.has(rel === '' ? ad : rel + '/' + ad);
      const adlar = dizinler.has(rel) ? [...dizinler.get(rel)] : [];
      if (eklenenDal(rel)) return { tam: true, adlar, cikar: [], dizinMi };
      const cikar = rel === '' ? [...d.cikarilan] : [];
      if (!adlar.length && !cikar.length) return null;
      return { tam: false, adlar, cikar, dizinMi };
    },
  };
}

/** Mutlak dosya yolu (file: isteği) → örtü kararı; paket kökü dışındaysa `null`. */
function ortuCozMutlak(d, kok, mutlak, fsS) {
  if (!d || !d.gecerli || typeof mutlak !== 'string' || !mutlak) return null;
  const r = nodePath.relative(nodePath.resolve(String(kok || '')), nodePath.resolve(mutlak));
  if (!r || r.startsWith('..') || nodePath.isAbsolute(r)) return null;
  return ortuCoz(d, r.split(nodePath.sep).join('/'), fsS);
}

/**
 * Paylaşılan `file:` örtü zinciri. Electron'da bir şemaya TEK kayıt yapılabilir; K kanalı
 * (`empp-icerik-guncelleme.js`, WORK) ile bu kanal (G, örtü) aynı anda gerekirse ikisi bu
 * zincire çözücü ekler, protokolü zincir kurar. Çözücü `{yol}` (sun), `{yok:true}` (404)
 * ya da `null` (sonrakine bırak) döner; hiçbiri söz almazsa istenen dosya aynen sunulur.
 */
function dosyaOrtusuZinciri(kapsam) {
  const g = kapsam || global;
  const mevcut = g[ZINCIR_ANAHTARI];
  if (mevcut && mevcut.surum === ZINCIR_SURUMU && typeof mevcut.ekle === 'function') return mevcut;
  const z = {
    surum: ZINCIR_SURUMU,
    cozuculer: [],
    kurulu: null,
    ekle(ad, oncelik, coz) {
      z.cozuculer = z.cozuculer.filter((c) => c.ad !== String(ad));
      z.cozuculer.push({ ad: String(ad), oncelik: Number(oncelik) || 0, coz });
      z.cozuculer.sort((a, b) => a.oncelik - b.oncelik);
    },
    coz(yol) {
      for (const c of z.cozuculer) {
        let r = null;
        try { r = c.coz(yol); } catch (e) { r = null; }
        if (r && (r.yol || r.yok)) return r;
      }
      return null;
    },
    kur(o) { return zincirKur(z, o || {}); },
  };
  g[ZINCIR_ANAHTARI] = z;
  return z;
}

/** Zincirin protokol kaydı — idempotent. Davranış K'nin eski doğrudan kaydıyla birebir. */
function zincirKur(z, o) {
  if (z.kurulu) return { yontem: z.kurulu, yeni: false };
  const protocol = o.protocol;
  const net = o.net;
  const log = typeof o.log === 'function' ? o.log : () => {};
  const urlMod = require('url');
  if (!protocol) return { yontem: 'yok', yeni: false };
  const yontem = o.yontem || (typeof protocol.interceptFileProtocol === 'function' ? 'intercept' : 'handle');
  const yolu = (adres) => {
    try { return urlMod.fileURLToPath(String(adres).split('#')[0].split('?')[0]); } catch (e) { return null; }
  };
  if (yontem === 'intercept' && typeof protocol.interceptFileProtocol === 'function') {
    const tamam = protocol.interceptFileProtocol('file', (istek, cb) => {
      const p = yolu(istek.url);
      const r = p ? z.coz(p) : null;
      if (r && r.yok) { cb({ error: NET_DOSYA_YOK }); return; }
      cb({ path: (r && r.yol) || p || '' });
    });
    if (tamam === false) {
      log('[empp-ortu] file: kancası kurulamadı (şemada başka kayıt var)');
      return { yontem: 'yok', yeni: false };
    }
    z.kurulu = 'intercept';
    return { yontem: 'intercept', yeni: true };
  }
  if (typeof protocol.handle === 'function' && net && typeof net.fetch === 'function') {
    protocol.handle('file', (istek) => {
      const p = yolu(istek.url);
      const r = p ? z.coz(p) : null;
      if (r && r.yok) return new Response('', { status: 404 });
      const hedef = (r && r.yol) ? urlMod.pathToFileURL(r.yol).toString() : istek.url;
      return net.fetch(hedef, { method: istek.method, headers: istek.headers, bypassCustomProtocolHandlers: true });
    });
    z.kurulu = 'handle';
    return { yontem: 'handle', yeni: true };
  }
  return { yontem: 'yok', yeni: false };
}

/** Örtü günlüğü: konsol + `<örtü>/empp-guncelleme.log` (1 MB'da bir kez döner). */
function ortuGunlukYazici(fsS, ortuKoku, ek) {
  const dosya = nodePath.join(ortuKoku, ORTU_GUNLUK);
  return (satir) => {
    try { console.log(satir); } catch (e) {}
    try { if (typeof ek === 'function') ek(satir); } catch (e) {}
    try {
      try { if (fsS.statSync(dosya).size > ORTU_GUNLUK_TAVANI) fsS.renameSync(dosya, dosya + '.1'); } catch (e) {}
      fsS.appendFileSync(dosya, new Date().toISOString() + ' ' + satir + '\n');
    } catch (e) {}
  };
}

/**
 * G çözücüsü: imzası doğrulanmış etkin durum `d` için `file:` zinciri çözücüsü. Açılışta
 * (ortuSunucusunuKur) ve canlı yenilemede (ortuyuTazele) AYNI çözücü kurulur.
 */
function gCozucuUret(d, kok, fsS, log) {
  let isabet = 0;
  return (mutlak) => {
    const r = ortuCozMutlak(d, kok, mutlak, fsS);
    if (!r) return null;
    if (isabet < 40) {
      isabet += 1;
      log(`[empp-ortu] ${r.tur === 'yok' ? 'gizli (404)' : 'örtüden'}: ${nodePath.relative(kok, mutlak)}`);
    }
    return r.tur === 'yok' ? { yok: true } : { yol: r.yol };
  };
}

/** Örtü kökü → ana süreç bağlamı (canlı yenileme durumu açılıştaki zincire/kayda geçirir). */
const SUNUCU = new Map();

/**
 * ANA SÜREÇ GİRİŞİ — enjekte edilen blok bunu main.js yüklenirken (senkron) çağırır.
 * Windows'ta (yerinde kip) protokole dokunmaz. Örtüde etkin durum yoksa protokole dokunmaz; ama
 * paylaşılan `file:` zincirini YİNE de kurar (2026-10-21, canlı yenileme): K kanalı çözücüsünü bu
 * zincire ekler, oturum ortasında inen İLK G durumu da aynı zincire eklenebilir (Electron'da
 * `file` şemasına tek kayıt yapılır; K doğrudan kayıt yapmışsa G sonradan bağlanamazdı). Etkin
 * durum varsa `ready` anında — pencere yüklenmeden — doğrular ve kurar. Her kipte kullanıcı
 * etkileşimi izleyicisini kurar (canlı yenilemenin "20 sn etkileşim yok" kuralı).
 * **İstisna fırlatmaz.**
 * @param {{electron:object, kok:string, env?:object, ortuKoku?:string, set?:object,
 *          platform?:string, gunluk?:function, kapsam?:object}} p
 */
function ortuSunucusunuKur(p) {
  const o = p || {};
  try {
    const env = o.env || process.env;
    if (!acikMi(env)) return { durum: 'kapali' };
    const electron = o.electron && typeof o.electron === 'object' ? o.electron : null;
    const app = electron ? electron.app : null;
    const kok = String(o.kok || '');
    if (!kok) return { durum: 'kok-yok' };
    if (canliAcikMi(env)) etkilesimIzleyicisiniKur(app, electron && electron.webContents);
    const fsS = require('fs');
    const kip = kipCoz({ kok, env, electron, platform: o.platform, ortuKoku: o.ortuKoku });
    if (kip.tur !== 'ortu') return { durum: kip.tur, sebep: kip.sebep || '' };
    const ortuKoku = kip.ortuKoku;
    if (!app) return { durum: 'app-yok', ortuKoku };
    const zincir = dosyaOrtusuZinciri(o.kapsam);
    const baglam = { kok, set: o.set, electron, zincir, env, gunluk: o.gunluk, log: null };
    SUNUCU.set(ortuKoku, baglam);
    if (!fsS.existsSync(nodePath.join(ortuKoku, ORTU_ETKIN))) return { durum: 'ortu-bos', ortuKoku };
    const log = ortuGunlukYazici(fsS, ortuKoku, o.gunluk);
    baglam.log = log;
    const sonuc = { durum: 'bekliyor', ortuKoku, yontem: null, sebep: '' };
    const kur = () => {
      try {
        const d = ortuDurumuYukle({ kok, ortuKoku, set: o.set, fsSenkron: fsS });
        OTURUM.set(ortuKoku, d.gecerli ? d.nesneler : new Set());
        sonuc.durumNesnesi = d;
        if (!d.gecerli) {
          sonuc.durum = 'gecersiz';
          sonuc.sebep = d.sebep;
          log(`[empp-ortu] örtü YÜKLENMEDİ (${d.sebep}) — paketin kendi dosyaları sunuluyor`);
          return;
        }
        zincir.ekle('set-guncelleme', G_ONCELIK, gCozucuUret(d, kok, fsS, log));
        const k = zincir.kur({ protocol: electron.protocol, net: electron.net, log });
        sonuc.durum = k.yontem === 'yok' ? 'kurulamadi' : 'kuruldu';
        sonuc.yontem = k.yontem;
        if (sonuc.durum === 'kuruldu') {
          // Renderer fs-shim'i (kitap okuyucusunun fs okumaları) AYNI etkin durumu okusun.
          env[ORTU_ENV_ETKIN] = ortuKoku;
          env[ORTU_ENV_SURUM] = String(d.surum);
          baglam.sunulanSurum = String(d.surum);
        }
        log(`[empp-ortu] örtü etkin: sürüm ${String(d.surum).slice(0, 12)}…, ${d.ortuYollari.size} kabuk `
          + `dosyası, eklenen [${[...d.eklenen].join(',')}], gizlenen [${[...d.cikarilan].join(',')}] `
          + `(file: ${k.yontem}, kök ${ortuKoku})`);
      } catch (e) {
        sonuc.durum = 'hata';
        sonuc.sebep = e && e.message;
        log(`[empp-ortu] örtü kurulamadı: ${e && e.message}`);
      }
    };
    if (typeof app.isReady === 'function' && app.isReady()) kur();
    else if (typeof app.prependOnceListener === 'function') app.prependOnceListener('ready', kur);
    else if (typeof app.once === 'function') app.once('ready', kur);
    return sonuc;
  } catch (e) {
    return { durum: 'hata', sebep: e && e.message };
  }
}

/**
 * ÖRTÜYÜ TAZELE — oturum ortasında uygulanan durumu (yeni `etkin.json`) ana sürecin SUNDUĞU durum
 * yapar: imza + nesneler açılıştaki gibi yeniden doğrulanır, G çözücüsü zincirde değiştirilir
 * (zincir kurulu değilse kurulur), renderer fs-shim işaretleri güncellenir. Canlı yenileme bunu
 * pencere yenilenmeden HEMEN ÖNCE çağırır: "Sonra" denirse oturum eski durumla tutarlı sürer.
 * **İstisna fırlatmaz.**
 * @returns {{tamam:boolean, sebep?:string, surum?:string, yontem?:string}}
 */
function ortuyuTazele(o) {
  try {
    const ortuKoku = nodePath.resolve(String((o && o.ortuKoku) || ''));
    const b = SUNUCU.get(ortuKoku) || {};
    const electron = (o && o.electron) || b.electron;
    const kok = String((o && o.kok) || b.kok || '');
    const env = (o && o.env) || b.env || process.env;
    const fsS = (o && o.fsSenkron) || require('fs');
    if (!electron || !kok) return { tamam: false, sebep: 'baglam-yok' };
    const log = b.log || ortuGunlukYazici(fsS, ortuKoku, (o && o.gunluk) || b.gunluk);
    b.log = log;
    const d = ortuDurumuYukle({ kok, ortuKoku, set: (o && o.set) || b.set, fsSenkron: fsS });
    if (!d.gecerli) return { tamam: false, sebep: d.sebep };
    const zincir = b.zincir || dosyaOrtusuZinciri((o && o.kapsam) || undefined);
    zincir.ekle('set-guncelleme', G_ONCELIK, gCozucuUret(d, kok, fsS, log));
    const k = zincir.kur({ protocol: electron.protocol, net: electron.net, log });
    if (k.yontem === 'yok') return { tamam: false, sebep: 'protokol-kurulamadi' };
    const onceki = OTURUM.get(ortuKoku) || new Set();
    OTURUM.set(ortuKoku, new Set([...onceki, ...d.nesneler]));
    env[ORTU_ENV_ETKIN] = ortuKoku;
    env[ORTU_ENV_SURUM] = String(d.surum);
    b.sunulanSurum = String(d.surum);
    log(`[empp-ortu] örtü tazelendi (canlı): sürüm ${d.surum}, ${d.ortuYollari.size} kabuk dosyası `
      + `(file: ${k.yontem})`);
    return { tamam: true, surum: String(d.surum), yontem: k.yontem };
  } catch (e) {
    return { tamam: false, sebep: 'hata:' + (e && e.message) };
  }
}

/* ==========================================================================
 * CANLI YENİLEME — güncelleme aynı oturumda görünür (2026-10-21)
 *
 * Nadir (21.10): "Normal kullanıcılara kapa aç diyemeyiz. Kendini yenilese, aynı yerde gelse."
 * ÖLÇÜM (LL2/LL4, ProBook): G açılıştan 7–10 sn sonra iniyordu, yeni motor ancak bir SONRAKİ
 * açılışta yükleniyordu. Sebep: ana süreç örtü durumunu `ready` anında BİR KEZ yükler, `file:`
 * çözücüsü o durumu kapatır; renderer kendini yenilese de eski dosyaları alırdı.
 *
 * AKIŞ: güncelleme `guncellendi` → hedef pencere (dosyası paket kökünde olan pencere) → sayfa
 * yüklenmesi biter → durum yoklaması (executeJavaScript) → karar → yenileme anında örtü tazelenir
 * (ortuyuTazele) → okunan sayfa `defaultPageNo`'ya yazılır → `reloadIgnoringCache`.
 * NEDEN ANA SÜREÇ: örtü durumunu yalnız ana süreç değiştirebilir; yoklama, rozet ve yenileme
 * preload ya da yeni renderer kodu gerektirmeden `webContents` üzerinden yapılır.
 *
 * KURALLAR (book-update 81af5082 PWA 5.95 ile AYNI):
 *   1) pencere gizli (simge durumunda / görünmez / document.hidden) → hemen yenile;
 *   2) görünür, açık etkinlik yok, son 20 sn'de dokunma/tuş yok → yenile;
 *   3) meşgul → rozet, 10 sn geri sayım (etkileşim baştan başlatmaz) · Şimdi · Sonra. "Sonra" =
 *      bu sürüm için otomatik yenileme yok; rozet "Yenile" düğmesiyle kalır;
 *   4) okunan sayfa korunur: `zkitapState.page.id + 1` → URL `defaultPageNo` (okunamazsa URL aynı);
 *   5) aynı sürüm için EN ÇOK BİR yenileme (ana süreç belleği; yenileme kararı önce yazılır).
 * Electron'a özel ek: kitap İNDİR sürüyorsa (`zkitapState.module.checkUpdates[*].status ===
 * 'START'`) yenileme yok — 5 sn'de bir yeniden bakılır (yenileme indirmeyi keserdi).
 * Etkileşim izlenemiyorsa (izleyici kurulamadı) kullanıcı meşgul sayılır: yalnız rozet.
 * Yoklama başarısızsa yenileme YOK (eski davranış: sonraki açılış).
 *
 * TEK YENİLEME SAHİBİ: Etkinlik'in 43 öz-güncellemesi (2b111 v3.6, m-bag.js) yenileme yapmaz
 * (etkisi sonraki açılış) ve asar paketlerde hiç koşmaz; v3.7'de `empp-set-guncelleyici.js`
 * görürse (kök ya da 43 klasörünün üstü) hiç koşmayacak. Bu dosyanın ADI ve YERİ işarettir —
 * değişirse Etkinlik oturumuna bildirilir.
 * Kapatma: `EMPP_G_CANLI_YENILEME=0`.
 * ========================================================================== */

const CANLI_ENV = 'EMPP_G_CANLI_YENILEME';
const CANLI_ETKILESIM_MS = 20000;
const CANLI_GERI_SAYIM_SN = 10;
const CANLI_YUKLEME_BEKLE_MS = 15000;
const CANLI_YERLESME_MS = 1500;
const CANLI_INDIRME_ARA_MS = 5000;
const CANLI_JS_SURESI_MS = 4000;
/** "Etkileşim" sayılan girdi türleri (PWA: pointerdown, mousedown, touchstart, keydown, wheel). */
const ETKILESIM_TURLERI = new Set(['mouseDown', 'pointerDown', 'touchStart', 'keyDown', 'rawKeyDown',
  'mouseWheel', 'gestureTap', 'gestureTapDown', 'gestureScrollBegin']);
/** webContents → son etkileşim (ms). */
const ETKILESIM = new WeakMap();
const IZLEYICI = { kuruldu: false, uygulamalar: new WeakSet() };
/** `<kök>|<sürüm>` → canlı yenileme durumu (kural 5: süreç boyunca tek yenileme). */
const CANLI = new Map();

function canliAcikMi(env = process.env) {
  return String((env && env[CANLI_ENV]) || '').trim() !== '0';
}

function etkilesimIzle(wc) {
  if (!wc || typeof wc.on !== 'function' || wc.__emppEtkilesim) return;
  wc.__emppEtkilesim = true;
  wc.on('input-event', (olay, girdi) => {
    try { if (girdi && ETKILESIM_TURLERI.has(girdi.type)) ETKILESIM.set(wc, Date.now()); } catch (e) {}
  });
}

/** Uygulama başına bir kez: her (gelecek ve var olan) webContents'in girdi olaylarını izler. */
function etkilesimIzleyicisiniKur(app, webContentsMod) {
  try {
    if (!app || typeof app.on !== 'function') return IZLEYICI.kuruldu;
    if (!IZLEYICI.uygulamalar.has(app)) {
      IZLEYICI.uygulamalar.add(app);
      app.on('web-contents-created', (olay, wc) => etkilesimIzle(wc));
    }
    try {
      if (webContentsMod && typeof webContentsMod.getAllWebContents === 'function') {
        webContentsMod.getAllWebContents().forEach(etkilesimIzle);
      }
    } catch (e) {}
    IZLEYICI.kuruldu = true;
  } catch (e) {}
  return IZLEYICI.kuruldu;
}

/**
 * KARAR — SAF. `g`: {gizli, etkinlik, indirme, sonEtkilesim (ms, 0 = hiç), simdi, izleniyor,
 * yenilendi, sonra}. Çıktı: `yok` | `bekle` | `yenile` | `rozet` | `rozet-elle`.
 */
function canliKarar(g) {
  if (!g || g.yenilendi) return 'yok';
  if (g.indirme) return 'bekle';
  if (g.sonra) return 'rozet-elle';
  if (g.gizli) return 'yenile';
  if (g.etkinlik) return 'rozet';
  if (!g.izleniyor) return 'rozet';
  const son = Number(g.sonEtkilesim) || 0;
  if (son > 0 && (Number(g.simdi) || 0) - son < CANLI_ETKILESIM_MS) return 'rozet';
  return 'yenile';
}

/* ---- renderer'da koşan parçalar (executeJavaScript ile; `W` = window). Bağımlılıksız ES5. ---- */

/** Yoklama: gizli mi, açık etkinlik / indirme var mı, okunan sayfa sırası. */
function rYokla(W) {
  var D = W.document, r = { gizli: !!(D && D.hidden), etkinlik: false, indirme: false, sira: null };
  try {
    var s = W.zkitapState;
    if (s) {
      if ((s.activity && s.activity.selectedActivity)
        || (s.interactionActivity && s.interactionActivity.selectedActivity)) r.etkinlik = true;
      if (s.page && typeof s.page.id === 'number' && s.page.id >= 0 && Math.floor(s.page.id) === s.page.id) r.sira = s.page.id;
      var cu = s.module && s.module.checkUpdates;
      if (cu) for (var k in cu) { if (cu[k] && cu[k].status === 'START') r.indirme = true; }
    }
  } catch (e) {}
  try { if (W.interactionFullscreen) r.etkinlik = true; } catch (e) {}
  try {
    var ler = D.querySelectorAll('iframe, [role="dialog"], [aria-modal="true"], dialog[open]');
    for (var i = 0; i < ler.length; i++) {
      var el = ler[i];
      if (el.tagName === 'IFRAME' && /[?&]prefetch=1/.test(el.getAttribute('src') || '')) continue;
      var b = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (b && (b.width < 2 || b.height < 2)) continue;
      r.etkinlik = true; break;
    }
  } catch (e) {}
  // Oynayan video / ses meşguldür (21.10 inceleme; fs-shim gkYokla ile aynı).
  try {
    var md = D.querySelectorAll('video, audio');
    for (var j = 0; j < md.length; j++) {
      if (md[j] && md[j].paused === false && !md[j].ended) { r.etkinlik = true; break; }
    }
  } catch (e) {}
  return r;
}

/**
 * Rozet (PWA #bk-surum ile aynı görünüm). `a.geriSayim` true: "Kitap güncellendi, N sn içinde
 * yenilenecek · Şimdi · Sonra"; false: "Kitabın yeni sürümü hazır · Yenile · Sonra".
 * Bir SONRAKİ kullanıcı kararını döner: `simdi` | `sure` (geri sayım bitti) | `sonra` (geri sayım
 * durdu, rozet elle kalır) | `kapat` (rozet kapandı).
 */
function rRozet(W, a) {
  var D = W.document;
  var g = W.__emppGCanli;
  if (!g || !g.kutu || !g.kutu.parentNode) {
    g = W.__emppGCanli = { bekleyen: [] };
    g.karar = function (k) {
      var l = g.bekleyen; g.bekleyen = [];
      for (var i = 0; i < l.length; i++) { try { l[i](k); } catch (e) {} }
    };
    if (!D.getElementById('empp-g-surum-css')) {
      var css = D.createElement('style');
      css.id = 'empp-g-surum-css';
      css.textContent = '#empp-g-surum{position:fixed;left:50%;bottom:20px;'
        + 'transform:translateX(-50%);z-index:2147483000;display:flex;align-items:center;'
        + 'gap:10px;max-width:calc(100vw - 32px);padding:10px 10px 10px 16px;'
        + 'border-radius:10px;background:#1f2430;color:#f2f4f8;'
        + 'font:500 14px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;'
        + 'box-shadow:0 6px 24px rgba(0,0,0,.28)}'
        + '#empp-g-surum button{font:inherit;border:0;border-radius:7px;cursor:pointer}'
        + '#empp-g-surum .bk-ev{background:#3b82f6;color:#fff;padding:7px 14px}'
        + '#empp-g-surum .bk-ev[disabled]{opacity:.7;cursor:default}'
        + '#empp-g-surum .bk-sonra{background:transparent;color:#aab2c0;padding:7px 10px}'
        + '@media(max-width:420px){#empp-g-surum{left:16px;right:16px;transform:none}}';
      (D.head || D.documentElement).appendChild(css);
    }
    var kutu = g.kutu = D.createElement('div');
    kutu.id = 'empp-g-surum';
    kutu.setAttribute('role', 'status');
    var metin = D.createElement('span');
    var evet = D.createElement('button'); evet.className = 'bk-ev'; evet.type = 'button';
    var sonra = D.createElement('button'); sonra.className = 'bk-sonra'; sonra.type = 'button';
    sonra.textContent = 'Sonra';
    g.kalan = a && a.geriSayim ? a.sn : 0;
    g.sayac = null;
    g.yaz = function () {
      if (g.sayac) { metin.textContent = 'Kitap güncellendi, ' + g.kalan + ' sn içinde yenilenecek.'; evet.textContent = 'Şimdi'; }
      else { metin.textContent = 'Kitabın yeni sürümü hazır.'; evet.textContent = 'Yenile'; }
    };
    var durdur = function () { if (g.sayac) { W.clearInterval(g.sayac); g.sayac = null; } };
    evet.addEventListener('click', function () {
      durdur(); evet.disabled = true; evet.textContent = 'Yenileniyor...'; g.karar('simdi');
    });
    sonra.addEventListener('click', function () {
      if (g.sayac) { durdur(); g.yaz(); g.karar('sonra'); return; }
      if (kutu.parentNode) kutu.parentNode.removeChild(kutu);
      g.karar('kapat');
    });
    if (a && a.geriSayim) {
      g.sayac = W.setInterval(function () {
        if (!g.sayac) return;
        g.kalan -= 1;
        if (g.kalan > 0) { g.yaz(); return; }
        durdur(); evet.disabled = true; evet.textContent = 'Yenileniyor...'; g.karar('sure');
      }, 1000);
    }
    g.yaz();
    kutu.appendChild(metin); kutu.appendChild(evet); kutu.appendChild(sonra);
    D.body.appendChild(kutu);
  }
  return new Promise(function (coz) { g.bekleyen.push(coz); });
}

/** Rozet duruyorsa bir sonraki kararı, yoksa `kapat` döner. */
function rRozetBekle(W) {
  var g = W.__emppGCanli;
  if (!g || !g.kutu || !g.kutu.parentNode) return 'kapat';
  return new Promise(function (coz) { g.bekleyen.push(coz); });
}

/**
 * Yenilemeden hemen önce: okunan sayfa URL'ye yazılır (history.replaceState — yeni geçmiş girdisi
 * YOK; okuyucu açılışta `defaultPageNo`'yu son sayfadan önce okur), renderer fs-shim işaretleri
 * tazelenir. Yazılan `defaultPageNo`'yu (ya da 0) döner.
 */
function rSayfayiKoru(W, a) {
  var no = 0;
  try {
    var s = W.zkitapState, id = s && s.page ? s.page.id : undefined;
    if (typeof id === 'number' && id >= 0 && Math.floor(id) === id) no = id + 1;
  } catch (e) {}
  if (no) {
    try {
      var u = new W.URL(W.location.href);
      u.searchParams.set('defaultPageNo', String(no));
      W.history.replaceState(W.history.state, '', u.toString());
    } catch (e) { no = 0; }
  }
  try {
    var env = W.process && W.process.env;
    if (env && a && a.env) for (var k in a.env) { if (a.env[k]) env[k] = a.env[k]; }
  } catch (e) {}
  return no;
}

/** Renderer işlevini `executeJavaScript` metnine çevirir: `(fn)(window, <arg>)`. */
function rCagri(fn, arg) {
  return '(' + fn.toString() + ')(window' + (arg === undefined ? '' : ', ' + JSON.stringify(arg)) + ')';
}

/** Hedef pencere: dosyası paket kökünde olan pencere (odaktaki önce). */
function canliPencereSec(BrowserWindow, kok) {
  try {
    const urlMod = require('url');
    const k = nodePath.resolve(String(kok || ''));
    const altinda = (w) => {
      try {
        if (!w || (w.isDestroyed && w.isDestroyed()) || !w.webContents) return false;
        const adres = String(w.webContents.getURL() || '');
        if (!/^file:/i.test(adres)) return false;
        const y = nodePath.resolve(urlMod.fileURLToPath(adres.split('#')[0].split('?')[0]));
        const r = nodePath.relative(k, y);
        return !r.startsWith('..') && !nodePath.isAbsolute(r);
      } catch (e) { return false; }
    };
    const odak = typeof BrowserWindow.getFocusedWindow === 'function' ? BrowserWindow.getFocusedWindow() : null;
    if (altinda(odak)) return odak;
    const hepsi = typeof BrowserWindow.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : [];
    return hepsi.find(altinda) || null;
  } catch (e) { return null; }
}

/**
 * CANLI YENİLEMEYİ BAŞLAT — `guncellemeyiBaslat` güncelleme `guncellendi` dönünce çağırır.
 * Hemen döner; akış arka planda koşar. **İstisna fırlatmaz.**
 * @param {{electron:object, kok:string, rapor:object, kip:{tur:string, ortuKoku?:string},
 *          env?:object, set?:object, gunluk?:function, izleniyor?:boolean, fsSenkron?:object,
 *          saat?:{simdi:function, zamanla:function}}} p
 * @returns {{durum:string, surum?:string, bitti?:Promise<object>, ic?:object}}
 */
function canliYenilemeyiBaslat(p) {
  const o = p || {};
  try {
    const env = o.env || process.env;
    if (!canliAcikMi(env)) return { durum: 'kapali' };
    const rapor = o.rapor || {};
    if (rapor.durum !== 'guncellendi') return { durum: 'gerek-yok' };
    const electron = o.electron && typeof o.electron === 'object' ? o.electron : null;
    const BW = electron && electron.BrowserWindow;
    if (!BW) return { durum: 'electron-yok' };
    const kip = o.kip || {};
    const ortuKipi = kip.tur === 'ortu' && !!kip.ortuKoku;
    const fsS = o.fsSenkron || require('fs');
    let surum = '';
    if (ortuKipi) {
      try {
        surum = String(JSON.parse(fsS.readFileSync(nodePath.join(kip.ortuKoku, ORTU_ETKIN), 'utf8')).surum || '');
      } catch (e) { surum = ''; }
      if (!surum) return { durum: 'surum-yok' };
      const b = SUNUCU.get(nodePath.resolve(kip.ortuKoku));
      if (b && b.sunulanSurum === surum) return { durum: 'zaten-sunuluyor', surum };
    } else {
      surum = 'yerinde:' + String(rapor.uygulananSurum || rapor.kuruluSurum || '?');
    }
    const anahtar = nodePath.resolve(String(ortuKipi ? kip.ortuKoku : (o.kok || ''))) + '|' + surum;
    if (CANLI.has(anahtar)) return { durum: 'zaten', surum };
    const durum = { surum, yenilendi: false, sonra: false, karar: [], sayfaNo: 0, son: '' };
    CANLI.set(anahtar, durum);
    const gunluk = typeof o.gunluk === 'function' ? o.gunluk : null;
    const log = ortuKipi
      ? ortuGunlukYazici(fsS, kip.ortuKoku, gunluk)
      : (m) => { try { (gunluk || console.log)(m); } catch (e) {} };
    const saat = o.saat || { simdi: () => Date.now(), zamanla: (f, ms) => setTimeout(f, ms) };
    const bekle = (ms) => new Promise((c) => saat.zamanla(c, ms));
    const sinirli = (pr, ms) => Promise.race([pr, bekle(ms).then(() => { throw new Error('zaman-asimi'); })]);
    const izleniyor = o.izleniyor !== undefined ? !!o.izleniyor : IZLEYICI.kuruldu;
    let bitir;
    const bitti = new Promise((c) => { bitir = c; });
    const son = (s) => { if (!durum.son) { durum.son = s; bitir(durum); } };

    const pencere = canliPencereSec(BW, o.kok);
    if (!pencere) {
      log(`[empp-canli] ${surum}: pencere yok — yenileme yok (sonraki açılış)`);
      son('pencere-yok');
      return { durum: 'pencere-yok', surum, bitti, ic: durum };
    }
    const wc = pencere.webContents;
    const js = (kod) => sinirli(Promise.resolve().then(() => wc.executeJavaScript(kod, true)), CANLI_JS_SURESI_MS);

    const yuklenmeyiBekle = () => new Promise((c) => {
      let tamam = false;
      const bit = () => { if (tamam) return; tamam = true; saat.zamanla(c, CANLI_YERLESME_MS); };
      try {
        if (typeof wc.isLoading !== 'function' || !wc.isLoading()) { bit(); return; }
        wc.once('did-stop-loading', bit);
      } catch (e) { bit(); return; }
      saat.zamanla(bit, CANLI_YUKLEME_BEKLE_MS);
    });

    const yenile = async (neden) => {
      if (durum.yenilendi) return;
      durum.yenilendi = true; // kural 5: karar önce yazılır
      if (ortuKipi) {
        const t = ortuyuTazele({
          ortuKoku: kip.ortuKoku, kok: o.kok, electron, env, set: o.set, fsSenkron: fsS, gunluk,
        });
        if (!t.tamam) {
          log(`[empp-canli] ${surum}: örtü tazelenemedi (${t.sebep}) — yenileme yok (sonraki açılış)`);
          son('tazelenemedi');
          return;
        }
      }
      const yEnv = {};
      if (ortuKipi) { yEnv[ORTU_ENV_ETKIN] = env[ORTU_ENV_ETKIN]; yEnv[ORTU_ENV_SURUM] = env[ORTU_ENV_SURUM]; }
      try { durum.sayfaNo = Number(await js(rCagri(rSayfayiKoru, { env: yEnv }))) || 0; } catch (e) { durum.sayfaNo = 0; }
      try {
        if (typeof wc.reloadIgnoringCache === 'function') wc.reloadIgnoringCache(); else wc.reload();
      } catch (e) {
        log(`[empp-canli] ${surum}: yenilenemedi (${e && e.message})`);
        son('yenilenemedi');
        return;
      }
      log(`[empp-canli] ${surum}: pencere yenilendi (${neden}; defaultPageNo ${durum.sayfaNo || 'yok'})`);
      son('yenilendi');
    };

    // NESİL: her değerlendirme yeni nesil açar (sayfa değişti, indirme yoklaması). Eski nesil
    // (kaybolan sayfanın rozeti, eski yoklama) sonuç doğursa da yok sayılır — çift rozet / çift
    // yoklama zinciri olmaz.
    let nesil = 0;
    const rozetSur = async (k, gecerli) => {
      log(`[empp-canli] ${surum}: kullanıcı meşgul — rozet (${k === 'rozet' ? CANLI_GERI_SAYIM_SN + ' sn geri sayım' : 'elle'})`);
      let kr;
      try {
        kr = await wc.executeJavaScript(rCagri(rRozet, { geriSayim: k === 'rozet', sn: CANLI_GERI_SAYIM_SN }), true);
      } catch (e) { return; } // sayfa değişti: did-finish-load yeniden değerlendirir
      while (gecerli()) {
        durum.karar.push('rozet:' + kr);
        if (kr === 'simdi' || kr === 'sure') { await yenile(kr); return; }
        if (kr === 'kapat') { log(`[empp-canli] ${surum}: rozet kapatıldı — sonraki açılışta`); return; }
        if (kr === 'sonra') {
          durum.sonra = true;
          log(`[empp-canli] ${surum}: Sonra — bu sürüm için otomatik yenileme yok`);
        }
        try { kr = await wc.executeJavaScript(rCagri(rRozetBekle), true); } catch (e) { return; }
      }
    };

    const degerlendir = async () => {
      const benim = ++nesil;
      const gecerli = () => benim === nesil && !durum.yenilendi && !durum.son;
      if (!gecerli()) return;
      try { if (pencere.isDestroyed && pencere.isDestroyed()) { son('pencere-kapandi'); return; } } catch (e) {}
      await yuklenmeyiBekle();
      if (!gecerli()) return;
      let y;
      try { y = await js(rCagri(rYokla)); } catch (e) {
        if (!gecerli()) return;
        log(`[empp-canli] ${surum}: sayfa yoklanamadı (${e && e.message}) — yenileme yok (sonraki açılış)`);
        son('yoklanamadi');
        return;
      }
      if (!gecerli()) return;
      let gizli = !!(y && y.gizli);
      try {
        gizli = gizli || !!(pencere.isMinimized && pencere.isMinimized())
          || !!(pencere.isVisible && !pencere.isVisible());
      } catch (e) {}
      const sonEtkilesim = ETKILESIM.get(wc) || 0;
      const k = canliKarar({
        gizli, etkinlik: !!(y && y.etkinlik), indirme: !!(y && y.indirme),
        sonEtkilesim, simdi: saat.simdi(), izleniyor,
        yenilendi: durum.yenilendi, sonra: durum.sonra,
      });
      durum.karar.push(k);
      if (k !== 'bekle' || durum.karar.length === 1) {
        log(`[empp-canli] ${surum}: karar ${k} (gizli ${gizli ? 1 : 0}, etkinlik ${y && y.etkinlik ? 1 : 0}, `
          + `indirme ${y && y.indirme ? 1 : 0}, etkileşim ${sonEtkilesim ? Math.round((saat.simdi() - sonEtkilesim) / 1000) + ' sn önce' : 'yok'}`
          + `${izleniyor ? '' : ', izleyici yok'})`);
      }
      if (k === 'yok') return;
      if (k === 'bekle') { saat.zamanla(() => { if (benim === nesil) degerlendir(); }, CANLI_INDIRME_ARA_MS); return; }
      if (k === 'yenile') { await yenile(gizli ? 'gizli' : 'bos'); return; }
      await rozetSur(k, gecerli);
    };

    // Sayfa değişirse (menü → kitap, kitap içi gezinme) rozet kaybolur: yeni sayfada yeniden değerlendir.
    try { wc.on('did-finish-load', () => { degerlendir(); }); } catch (e) {}
    log(`[empp-canli] ${surum}: güncelleme indi — canlı yenileme değerlendiriliyor`);
    degerlendir();
    return { durum: 'bekliyor', surum, bitti, ic: durum };
  } catch (e) {
    return { durum: 'hata', sebep: e && e.message };
  }
}

module.exports = {
  ISARET,
  IMZA_UZANTI,
  IMZA_ALG,
  adresGuvenliMi,
  acikAnahtarCoz,
  manifestImzasiGecerliMi,
  VARSAYILAN_ZAMAN_ASIMI,
  VARSAYILAN_SET_ADI,
  DAMGA_ADI,
  GECICI_UZANTI,
  SILINECEK_UZANTI,
  GECICI_DIZIN,
  acikMi,
  silmeAcikMi,
  zamanAsimiCoz,
  tabaniCoz,
  yolGuvenliMi,
  hedefYoluCoz,
  sha256,
  adiSadelestir,
  kullaniciAjani,
  istekSecenekleri,
  varsayilanGetir,
  varsayilanArsiviIndir,
  varsayilanFs,
  arsivCozVarsayilan,
  setiNormalize,
  manifestiDogrula,
  kabukGirdisiGecerliMi,
  uyelikGirdisiGecerliMi,
  artiklariTopla,
  guncellemeyiCalistir,
  guncellemeyiBaslat,
  // Kimlik + monoton sürüm + ya hep ya hiç (2026-09-26)
  KANAL,
  GUNCE_ADI,
  gSurumCoz,
  gSurumKiyasla,
  enBuyukGSurum,
  manifestKimligiDenetle,
  kitapDaliAl,
  damgaDurumuOku,
  damgayiYaz,
  yarimUygulamayiToparla,
  yerindeUygula,
  arsivGez,
  kitapTuretilmisDogrula,
  ortuGorunumu,
  ORTU_ENV_ETKIN,
  ORTU_ENV_SURUM,
  ortuFsOkuyucu,
  // Örtü (mac + Pardus, 2026-09-26)
  ORTU_DIZIN_ADI,
  ORTU_ETKIN,
  ORTU_NESNE,
  ORTU_GUNLUK,
  ORTU_ENV,
  ZINCIR_ANAHTARI,
  NET_DOSYA_YOK,
  ortudeEtkisizMi,
  ortuDiziniGecerliMi,
  uzantiAl,
  nesneAdi,
  kitapDosyalariDogrula,
  tabanKimligiHesapla,
  asarKoku,
  kipBelirle,
  kipCoz,
  yazilabilirMi,
  ortuyaUygula,
  ortuDurumuYukle,
  ortuCoz,
  ortuCozMutlak,
  dosyaOrtusuZinciri,
  zincirKur,
  ortuSunucusunuKur,
  // Canlı yenileme (2026-10-21)
  CANLI_ENV,
  CANLI_ETKILESIM_MS,
  CANLI_GERI_SAYIM_SN,
  ETKILESIM_TURLERI,
  canliAcikMi,
  canliKarar,
  canliPencereSec,
  canliYenilemeyiBaslat,
  etkilesimIzleyicisiniKur,
  gCozucuUret,
  ortuyuTazele,
  rCagri,
  rRozet,
  rRozetBekle,
  rSayfayiKoru,
  rYokla,
};
