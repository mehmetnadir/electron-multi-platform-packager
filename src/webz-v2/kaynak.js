'use strict';

/**
 * WEB-Z v2 — İşlev 1 "v2 derleme", adım 1: SET kaynağını ÇÖZ + DOĞRULA + MANİFEST yaz.
 * (2026-09-27, Nadir K1 kararı — `~/01dev/book-update/.claude/docs/webz-v2-sozlesmesi.md`
 * İşlev 1 + Kapı A1 + §Kararlar K1; ölçüm: `~/.empp-agent/arastirma/webz-v2-k1-esllik-20260926.md`)
 *
 * NE YAPAR: bir SET panel id'sinden (ör. 59835 = SM2 Set, 3 kitap) alt kitapları çözer, her biri
 * için İmpark'ın GÜNCEL içerik sürümünü (`Vs`) ve `Uploads/ZKitapZipH/<ID>-<Vs>.zip` adresini
 * sorar, zip'i indirir/önbellekten alır, bütünlük kapısından (A1) geçirir ve bir manifest yazar.
 *
 * YAPMAZ: R2/yayın yükleme, işaretçi çevirme, WebP dönüşümü, motor anlık görüntüsü (İşlev 2-11,
 * ayrı adımlar). İmpark paneline/SQL'e/SMB'ye yazmaz — yalnız GET + salt okuma.
 *
 * ALT KİTAP KAYNAĞI: SET'in alt kitap listesi ve her kitabın (id, mevcut sürüm, app.config.js
 * `updateBookEndPoint` şablonu) BİLGİSİ, kaynak arşivindeki (`agent/kaynak-arsivi.js`) build
 * zip'inin SET menüsünden okunur — bu menü çözümü (`menuKonumlari`, `ucSablonu`, `teklifUrl`,
 * `teklifYorumla`, `zipDizini`/`zipGirdiOku`) `agent/icerik-merdiven.js`'İN AYNEN İTHAL EDİLMİŞ
 * halidir (YENİDEN YAZILMADI — "packager'da var" talimatı). Fark: icerik-merdiven S0 sorusunu
 * kitabın KENDİ menü sürümüyle sorar ("bu sürümden yeni bir şey var mı"); burada SENTİNEL sürüm
 * 0 ile sorulur ("İmpark'taki GÜNCEL ne") — çünkü amaç "güncelleme var mı" değil "kaynağı çöz".
 * `teklifYorumla`nın URL biçimi/ID eşleşme/`Vs` tutarlılık doğrulaması bu yolla da AYNEN çalışır.
 *
 * AÇIK KALAN (bu adımda çözülmedi, rapora yazılır): panelden BAĞIMSIZ (arşiv build zip'i olmayan
 * bir SET için) alt kitap listesi sorgusu packager'da yok — bu adım yalnız kaynak arşivinde
 * (`~/.empp-agent/kaynak-arsivi/<set_id>/`) kaydı olan setleri çözebilir. 59835 (SM2 Set) kayıtlı.
 *
 * A1 — BÜTÜNLÜK KAPISI (kitap-kaynak-sozlesmesi.md "Bütünlük kapısı" + webz-v2-sozlesmesi.md
 * "Kapılar → A1"): sayfa = thumbs = `show.xml`, alt ağaç düşüşü yok, kimlik `thumbs/1.jpg` md5.
 *   - sayfa = thumbs: pages/*, thumbs/* dosya sayıları BİREBİR eşit olmalı.
 *   - show.xml: mod1 şifreli (`sayfa-webp.js` ile AYNI cipher, ama İLK N BAYT DEĞİL, TÜM
 *     dosya — ölçüldü 27.09, bkz. `showXmlDogrula`). Çoğu kitapta ya YOK ya da boş
 *     (`<swfItem></swfItem>`) — bu yüzden LİTERAL "sayfa sayısı == show.xml sayısı" eşitliği
 *     ÖLÇÜLEN veriyle TUTMUYOR (25775/25830/58123: pages=thumbs=192/96/192 ama show.xml boş).
 *     Ölçülebilir, savunulabilir karşılık: show.xml VARSA ve `<item><page>N</page>…` referansı
 *     TAŞIYORSA, azami referans sayfa numarası kitabın kendi sayfa sayısını AŞMAMALI (yetim
 *     etkinlik referansı = bütünlük ihlali). Dosya yok/boşsa kapı GEÇER (bilgi notuyla).
 *   - alt ağaç düşüşü: yeni ZKitapZipH içeriğinin her alt ağacı (pages/thumbs/htmletk/audio/
 *     video/data), kaynak arşivindeki mevcut build zip'in aynı kitabına göre AZALAMAZ
 *     (`icerik-merdiven.js` S1'in aynı kuralı, `altAgacSayilari` İTHAL).
 *   - kimlik: `icerik-merdiven.js`in `kimlikKarari`/`ornekAdlari`SI AYNEN kullanılır — kapak
 *     `thumbs/1.jpg` md5 kaynak arşivindeki mevcut içerikle eşleşmeli (+ varsa iç sayfa örneği).
 *     NOT (açık kalan, `merdiven-kimlik-73581-59835-20260927.md`): meşru "yeniden render"
 *     durumunda kapak md5'i DE değişebilir (58237 v7→v14 örneği) — bu adım bunu henüz ayırmıyor,
 *     böyle bir kitap A1'de kimlik nedeniyle GEÇMEZ olarak işaretlenir, insan onayı gerekir.
 *
 * setSürüm (K1): alt kitapların `<ID>.<Vs>` listesi ID'YE GÖRE SIRALANIP birleştirilir (girdi
 * sırasından BAĞIMSIZ, kararlı), sha256'nın ilk 12 hex hanesi.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const merdiven = require('../agent/icerik-merdiven');
const { arsivKaynagi, arsivKoku, md5Hesapla } = require('../agent/kaynak-arsivi');
const ig = require('../runtime/icerik-guncelleme');

const KAYNAK_ETIKETI = 'ZKitapZipH';
const MENU = ig.MENU_GORELI;
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');

// ─── Derlemeye ALINMAYACAKLAR (tek sabit) ───────────────────────────────────────────────────
// `_` önekli kök dizinler (kitap-kaynak-sozlesmesi.md "Kabuk" §4 — `_eski` vb. yedek/arşiv),
// `imKeys.dll` / `storage.im` (anahtar/lisans kanalı — R2'ye asla girmez), masaüstü kabuğu
// (`set-kabuk.js` beyaz listesindeki kök adlar — SET'in kendisi, kitap İÇERİĞİ değil).
const DISLANAN_ONEK = '_';
const DISLANAN_DOSYA_ADLARI = new Set(['imKeys.dll', 'storage.im']);
const MASAUSTU_KABUK_KOK = new Set([
  'assets2', 'core', 'i18n', 'config', 'features', 'images', 'languages', 'scripts', 'styles',
]);

/**
 * Bir zip-içi göreli yol (`ad`) derlemeye alınmaz mı? SAF.
 * @param {string} ad zip içi göreli yol (posix, `/` ayraçlı)
 * @returns {boolean}
 */
function haricTutulur(ad) {
  const a = String(ad || '');
  if (!a) return true;
  const ilkParca = a.split('/')[0];
  if (ilkParca.startsWith(DISLANAN_ONEK)) return true;
  if (DISLANAN_DOSYA_ADLARI.has(path.basename(a))) return true;
  if (MASAUSTU_KABUK_KOK.has(ilkParca)) return true;
  return false;
}

// ─── setSürüm (K1) ───────────────────────────────────────────────────────────────────────────

/**
 * `setSürüm`: alt kitapların `<ID>.<Vs>` listesi ID'ye göre (sayısal) sıralanıp birleştirilir,
 * sha256'nın ilk 12 hex hanesi. Girdi sırasından BAĞIMSIZ (kararlı) — SAF.
 * @param {Array<{id: string|number, vs: number}>} kitaplar
 * @returns {string} 12 hex hane
 */
function setSurumOzeti(kitaplar) {
  const siralanmis = [...(kitaplar || [])]
    .map((k) => ({ id: String(k.id), vs: Number(k.vs) }))
    .sort((a, b) => (Number(a.id) - Number(b.id)) || (a.vs - b.vs));
  const metin = siralanmis.map((k) => `${k.id}.${k.vs}`).join(',');
  return crypto.createHash('sha256').update(metin).digest('hex').slice(0, 12);
}

// ─── show.xml doğrulaması ────────────────────────────────────────────────────────────────────

/** mod1: TÜM baytı (256 − x) ile çevirir (show.xml'de ilk N bayt DEĞİL — sayfa-webp.js'teki
 * PNG cipher'ından farkı ölçüldü 27.09: kısmi çözümde yalnız `<swfItem …>` başlığı okunabiliyor,
 * gövde (item/page listesi) TAM çözümde çıkıyor). SAF. */
function mod1Tam(buf) {
  const out = Buffer.from(buf);
  for (let i = 0; i < out.length; i++) out[i] = (256 - out[i]) & 0xff;
  return out;
}

/**
 * show.xml doğrulaması. Ölçülen gerçek: çoğu kitapta dosya YOK ya da boş (`<swfItem></swfItem>`)
 * — bu yüzden LİTERAL "sayfa sayısı == show.xml sayısı" burada uygulanmaz (bkz. dosya başı notu).
 * Yerine: referans varsa (`<item><page>N</page>…`), azami N kitabın sayfa sayısını AŞMAMALI. SAF.
 * @param {Buffer|null} buf show.xml'in ÇÖZÜLMEMİŞ (mod1 şifreli) ham baytları, yoksa null
 * @param {number} sayfaSayisi kitabın pages/* dosya sayısı
 * @returns {{varMi: boolean, gecti: boolean, maxSayfa: number|null, not: string}}
 */
function showXmlDogrula(buf, sayfaSayisi) {
  if (!buf || !buf.length) return { varMi: false, gecti: true, maxSayfa: null, not: 'show.xml yok' };
  let xml;
  try { xml = mod1Tam(buf).toString('utf8'); } catch (_) {
    return { varMi: true, gecti: false, maxSayfa: null, not: 'show.xml çözülemedi' };
  }
  const sayfalar = [...xml.matchAll(/<page>(\d+)<\/page>/g)].map((m) => Number(m[1]));
  if (!sayfalar.length) {
    return { varMi: true, gecti: true, maxSayfa: 0, not: 'show.xml boş (etkinlik referansı yok)' };
  }
  const maxSayfa = Math.max(...sayfalar);
  const gecti = maxSayfa <= sayfaSayisi;
  return {
    varMi: true,
    gecti,
    maxSayfa,
    not: gecti
      ? `show.xml ${sayfalar.length} referans, azami sayfa ${maxSayfa} ≤ ${sayfaSayisi}`
      : `show.xml azami sayfa ${maxSayfa} kitabın sayfa sayısını (${sayfaSayisi}) aşıyor`,
  };
}

// ─── Alt ağaç düşüşü (SAF — zip'ten bağımsız, düz sayı nesneleriyle çalışır) ────────────────────

/**
 * Kaynak arşivindeki mevcut alt ağaç sayılarına göre (`once`) yeni içeriğin (`sonra`) düştüğü
 * alt ağaçları listeler. `once`'ta olmayan bir tip (ör. yeni kitapta hiç `video/` yoksa) 0 kabul
 * edilir — düşüş sayılmaz. SAF.
 * @param {Object<string, number>} once
 * @param {Object<string, number>} sonra
 * @returns {string[]} ihlal satırları (boşsa düşüş yok)
 */
function altAgacDususuBul(once, sonra) {
  const ihlaller = [];
  for (const tip of Object.keys(once || {})) {
    const eski = once[tip] || 0;
    const yeni = (sonra || {})[tip] || 0;
    if (yeni < eski) ihlaller.push(`${tip} ${eski} → ${yeni}`);
  }
  return ihlaller;
}

// ─── Kimlik (icerik-merdiven kimlikKarari/ornekAdlari İTHAL) ────────────────────────────────────

/**
 * SET'in referans (arşivdeki build zip) kitap klasörü ile yeni indirilen ZKitapZipH zip'inin
 * kimliğini karşılaştırır. `merdiven.kimlikKarari`/`ornekAdlari` AYNEN kullanılır (yeniden
 * yazılmadı) — yalnız iki ayrı zip'ten örnek toplama burada.
 * @param {{referansZip: string, referansDizin: Map, referansOnek: string, yeniZip: string,
 *   yeniDizin: Map}} o `referansOnek` = kitabın asset KÖKÜ (`<kok>assets/<id>/` —
 *   `altAgacSayilari`'nda kullanılanla AYNI), `thumbs/` burada EKLENİR (icerik-merdiven'in
 *   `kimlikOlc`'ünden farkı — orada onek zaten `.../thumbs/` içeriyordu).
 * @returns {{eslesti: boolean, neden: string}}
 */
function kimlikDogrulaSetKitabi({
  referansZip, referansDizin, referansOnek, yeniZip, yeniDizin,
}) {
  const referansThumbOnek = `${referansOnek}thumbs/`;
  const numara = (ad, bas) => (ad.startsWith(bas) && /^\d+\.jpg$/.test(ad.slice(bas.length))
    ? Number(ad.slice(bas.length, -4)) : null);
  const referansNo = [...referansDizin.keys()]
    .map((a) => numara(a, referansThumbOnek)).filter((n) => n != null);
  const yeniNo = [...yeniDizin.keys()]
    .map((a) => numara(a, 'thumbs/')).filter((n) => n != null);
  if (!referansNo.length) {
    return { eslesti: false, neden: `referans yok (arşivde ${referansThumbOnek} boş)` };
  }
  const ornekler = merdiven.ornekAdlari(referansNo, yeniNo).map((ad) => {
    const r = referansDizin.get(`${referansThumbOnek}${ad}`);
    const y = yeniDizin.get(`thumbs/${ad}`);
    return {
      ad,
      arsiv: r ? md5(merdiven.zipGirdiOku(referansZip, r)) : null,
      impark: y ? md5(merdiven.zipGirdiOku(yeniZip, y)) : null,
    };
  });
  return merdiven.kimlikKarari(ornekler);
}

// ─── İmpark sorgusu (sentinel sürüm 0 — "güncel ne" sorusu) ────────────────────────────────────

/**
 * Tek alt kitabın İmpark'taki GÜNCEL sürümünü + ZKitapZipH adresini çözer. Motorun sorduğu
 * "bu sürümden yeni var mı" sorusu DEĞİL — sentinel `versiyon=0` ile "şu an İmpark'ta ne var"
 * sorulur (0 her zaman gerçek ZipVersiyon'dan küçüktür → İmpark her zaman GERİDE döner ve Data
 * URL'sini verir). `teklifUrl`/`teklifYorumla` (URL biçimi + ID eşleşmesi + Vs tutarlılığı
 * doğrulaması) AYNEN kullanılır.
 * @param {{id: string, sablon: string|null, getir: Function}} o
 * @returns {Promise<{durum: string, vs?: number, url?: string, not?: string, soru?: string}>}
 */
async function guncelVsVeUrlCoz({ id, sablon, getir }) {
  if (!sablon || !/^https?:\/\//i.test(sablon)) {
    return { durum: merdiven.DURUM.OLCULEMEDI, not: "app.config.js updateBookEndPoint yok" };
  }
  const soru = merdiven.teklifUrl(sablon, id, 0);
  const cevap = await getir(soru, {});
  const y = merdiven.teklifYorumla({ id, surum: 0 }, cevap);
  if (y.durum === merdiven.DURUM.GUNCEL) {
    // surum 0 HER ZAMAN ZipVersiyon'dan küçük olmalı; GUNCEL çıkması İmpark'ta kayıt/veri
    // olmadığı anlamına gelir (teklifYorumla: "Data boş" → GUNCEL, vs: kapak.surum=0).
    return { durum: merdiven.DURUM.OLCULEMEDI, not: `İmpark'ta kaynak bulunamadı (${y.not})`, soru };
  }
  if (y.durum !== merdiven.DURUM.GERIDE) return { durum: y.durum, not: y.not, soru };
  return {
    durum: merdiven.DURUM.GERIDE, vs: y.vs, url: y.data, soru,
  };
}

// ─── HEAD (yalnız --kuru) ───────────────────────────────────────────────────────────────────────

async function varsayilanHead(url) {
  try {
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
    const uzunluk = r.headers.get('content-length');
    return { boyut: uzunluk ? Number(uzunluk) : null, status: r.status };
  } catch (e) {
    return { boyut: null, status: null, hata: e && e.message };
  }
}

// ─── Manifest yolu ───────────────────────────────────────────────────────────────────────────

function manifestKoku(env = process.env) {
  return (env && env.EMPP_WEBZ_V2_MANIFEST) || path.join(os.homedir(), '.empp-agent', 'webz-v2-manifest');
}

/**
 * Manifesti `<kok>/<set_id>/<setSürüm|kuru-damga>.json` olarak yazar.
 * @returns {Promise<string>} yazılan dosyanın yolu
 */
async function manifestYaz(sonuc, { kok = manifestKoku() } = {}) {
  const dizin = path.join(kok, String(sonuc.set_id));
  await fsp.mkdir(dizin, { recursive: true });
  const ad = sonuc.setSurum ? `${sonuc.setSurum}.json` : `kuru-${Date.now()}.json`;
  const dosya = path.join(dizin, ad);
  await fsp.writeFile(dosya, `${JSON.stringify(sonuc, null, 2)}\n`);
  return dosya;
}

// ─── Giriş noktası ──────────────────────────────────────────────────────────────────────────

/**
 * SET kaynağını çözer + (kuru değilse) doğrular. Salt okuma (İmpark'a yalnız GET; panele/SQL'e/
 * SMB'ye yazmaz). R2/yayın YOK.
 * @param {string|number} setId panel SET id'si (ör. 59835)
 * @param {{arsivKok?: string, getir?: Function, indir?: Function, headGetir?: Function,
 *   onbellek?: string, kuru?: boolean, log?: Function, kitapIdler?: Iterable<string|number>}} [o]
 *   `kitapIdler` verilirse SET'in YALNIZ bu ID'lerine sahip alt kitapları işlenir (ör. bant
 *   genişliği kısıtlı bir test/derleme koşusu için tek kitaba daraltmak) — SONUÇTAKİ `setSurum`
 *   o zaman TAM SET'i DEĞİL yalnız işlenen alt kümeyi temsil eder (kısmi koşu, `kismi:true`).
 * @returns {Promise<{set_id: string, setSurum: string|null, kaynak: string, set: boolean,
 *   kitaplar: Array<object>, gectiTumu: boolean, kismi?: boolean}>}
 */
async function cozSetKaynaklari(setId, {
  arsivKok = arsivKoku(),
  getir = merdiven.varsayilanGetir,
  indir = merdiven.varsayilanIndir,
  headGetir = varsayilanHead,
  onbellek = merdiven.icerikOnbellekKoku(),
  kuru = false,
  log = () => {},
  kitapIdler,
} = {}) {
  const idSuzgeci = kitapIdler ? new Set([...kitapIdler].map(String)) : null;
  const arsiv = await arsivKaynagi(setId, { kok: arsivKok, bilgi: log });
  if (!arsiv) {
    throw new Error(`webz-v2 kaynak: SET ${setId} için kaynak arşivi kaydı yok (${arsivKok}) — `
      + 'alt kitap listesi bu adımda YALNIZ arşivdeki build zip menüsünden çözülüyor (açık kalan)');
  }
  const dizin = merdiven.zipDizini(arsiv.zip);
  const { set, konumlar } = merdiven.menuKonumlari(dizin.keys());
  if (!konumlar.length) {
    throw new Error(`webz-v2 kaynak: SET ${setId} — menü (${MENU}) bulunamadı (${arsiv.zip})`);
  }

  const kitaplar = [];
  for (const { kitap, kok } of konumlar) {
    const menuGirdi = dizin.get(`${kok}${MENU}`);
    if (!menuGirdi) { kitaplar.push({ kitap, kok, gecti: false, nedenler: ['menü girdisi yok'] }); continue; }
    let xml;
    try { xml = ig.menuCoz(merdiven.zipGirdiOku(arsiv.zip, menuGirdi)); } catch (_) { xml = null; }
    if (!xml) { kitaplar.push({ kitap, kok, gecti: false, nedenler: ['menü çözülemedi'] }); continue; }

    let sablon = null;
    try {
      const appConfigGirdi = dizin.get(`${kok}app.config.js`);
      if (appConfigGirdi) sablon = merdiven.ucSablonu(merdiven.zipGirdiOku(arsiv.zip, appConfigGirdi).toString('utf8'));
    } catch (_) { sablon = null; }

    let kapakListesi = ig.kapaklar(xml).filter((c) => merdiven.imparkKimligiMi(c.ID));
    if (idSuzgeci) kapakListesi = kapakListesi.filter((c) => idSuzgeci.has(String(c.ID)));
    if (!kapakListesi.length) {
      // Süzgeç yüzünden boşsa (o kitap klasöründe aranan ID yoksa) SESSİZCE atla — bu bir A1
      // ihlali değil, kullanıcının bilinçli kapsam daraltması. Süzgeç YOKSA gerçek bir ihlaldir.
      if (!idSuzgeci) kitaplar.push({ kitap, kok, gecti: false, nedenler: ['menüde İmpark kapağı yok'] });
      continue;
    }

    for (const c of kapakListesi) {
      const id = String(c.ID);
      log(`[webz-v2 kaynak] ${kitap} ${id}: İmpark'a soruluyor`);
      const cozum = await guncelVsVeUrlCoz({ id, sablon, getir });
      if (cozum.durum !== merdiven.DURUM.GERIDE) {
        kitaplar.push({ kitap, kok, id, gecti: false, nedenler: [cozum.not || cozum.durum] });
        continue;
      }

      if (kuru) {
        const head = await headGetir(cozum.url);
        kitaplar.push({
          kitap, kok, id, vs: cozum.vs, url: cozum.url, boyut: head.boyut, kuru: true,
          gecti: head.boyut != null, nedenler: head.boyut != null ? [] : [`HEAD boyutu okunamadı (${head.hata || head.status})`],
        });
        continue;
      }

      const nedenler = [];
      let guncellemeZip;
      try {
        guncellemeZip = await merdiven.icerikZipiGetir({
          id, vs: cozum.vs, url: cozum.url, onbellek, indir, log,
        });
      } catch (e) {
        kitaplar.push({ kitap, kok, id, vs: cozum.vs, url: cozum.url, gecti: false, nedenler: [`indirilemedi: ${e.message}`] });
        continue;
      }
      const gDizin = merdiven.zipDizini(guncellemeZip);
      const stat = await fsp.stat(guncellemeZip);
      const md5Deger = await md5Hesapla(guncellemeZip);

      const yasakli = [...gDizin.keys()].filter((ad) => haricTutulur(ad));
      if (yasakli.length) {
        nedenler.push(`izin dışı içerik: ${yasakli[0]}${yasakli.length > 1 ? ` (+${yasakli.length - 1})` : ''}`);
      }

      const altAgacYeni = merdiven.altAgacSayilari(gDizin, '');
      const sayfa = altAgacYeni.pages || 0;
      const thumbs = altAgacYeni.thumbs || 0;
      if (sayfa !== thumbs) nedenler.push(`sayfa(${sayfa}) ≠ thumbs(${thumbs})`);

      const showGirdi = gDizin.get('data/show.xml');
      const showBuf = showGirdi ? merdiven.zipGirdiOku(guncellemeZip, showGirdi) : null;
      const show = showXmlDogrula(showBuf, sayfa);
      if (!show.gecti) nedenler.push(show.not);

      const refOnek = `${kok}assets/${id}/`;
      const altAgacEski = merdiven.altAgacSayilari(dizin, refOnek);
      for (const d of altAgacDususuBul(altAgacEski, altAgacYeni)) nedenler.push(`alt ağaç düşüşü: ${d}`);

      const kimlik = kimlikDogrulaSetKitabi({
        referansZip: arsiv.zip, referansDizin: dizin, referansOnek: refOnek,
        yeniZip: guncellemeZip, yeniDizin: gDizin,
      });
      if (!kimlik.eslesti) nedenler.push(`kimlik: ${kimlik.neden}`);

      const kapakThumbGirdi = gDizin.get('thumbs/1.jpg');
      const kimlikMd5 = kapakThumbGirdi ? md5(merdiven.zipGirdiOku(guncellemeZip, kapakThumbGirdi)) : null;

      kitaplar.push({
        kitap,
        kok,
        id,
        vs: cozum.vs,
        url: cozum.url,
        md5: md5Deger,
        boyut: stat.size,
        sayfa,
        thumbs,
        kimlik_md5: kimlikMd5,
        gecti: nedenler.length === 0,
        nedenler,
      });
    }
  }

  if (idSuzgeci && !kitaplar.length) {
    throw new Error(`webz-v2 kaynak: SET ${setId} içinde belirtilen kitap ID'leri bulunamadı `
      + `(${[...idSuzgeci].join(',')})`);
  }

  const vsBilinenler = kitaplar.filter((k) => k.id != null && k.vs != null).map((k) => ({ id: k.id, vs: k.vs }));
  const setSurum = vsBilinenler.length === kitaplar.filter((k) => k.id != null).length && vsBilinenler.length
    ? setSurumOzeti(vsBilinenler)
    : null;

  return {
    set_id: String(setId),
    setSurum,
    kaynak: KAYNAK_ETIKETI,
    set,
    kitaplar,
    // kuru:true AÇIKÇA taşınır — dosya ADI (setSürüm bilindiğinde kuru da olsa `kuru-` ÖNEKİ
    // ALMAZ) tek başına ayırt edici DEĞİLDİR; derle.js bu alana bakar (kuru koşuda A1 HİÇ
    // ÇALIŞMADI, `gecti` yalnız "HEAD boyutu okunabildi" anlamına gelir — içerik doğrulanmadı).
    ...(kuru ? { kuru: true } : {}),
    gectiTumu: kitaplar.length > 0 && kitaplar.every((k) => k.gecti),
    ...(idSuzgeci ? { kismi: true } : {}),
  };
}

module.exports = {
  haricTutulur,
  setSurumOzeti,
  showXmlDogrula,
  altAgacDususuBul,
  kimlikDogrulaSetKitabi,
  guncelVsVeUrlCoz,
  varsayilanHead,
  manifestKoku,
  manifestYaz,
  cozSetKaynaklari,
};

// CLI: node src/webz-v2/kaynak.js --set <id> [--kuru] [--kitap <id>[,<id>...]]
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const setIdx = args.indexOf('--set');
    const setId = setIdx >= 0 ? args[setIdx + 1] : null;
    const kuru = args.includes('--kuru');
    const kitapIdx = args.indexOf('--kitap');
    const kitapIdler = kitapIdx >= 0 ? args[kitapIdx + 1].split(',').map((s) => s.trim()).filter(Boolean) : undefined;
    if (!setId) {
      console.error('kullanım: node src/webz-v2/kaynak.js --set <id> [--kuru] [--kitap <id>[,<id>...]]');
      process.exit(2);
      return;
    }
    try {
      const sonuc = await cozSetKaynaklari(setId, { kuru, kitapIdler, log: (m) => console.log(m) });
      const dosya = await manifestYaz(sonuc);
      console.log(JSON.stringify(sonuc, null, 2));
      console.log(`manifest: ${dosya}`);
      process.exit(sonuc.gectiTumu ? 0 : 1);
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  })();
}
