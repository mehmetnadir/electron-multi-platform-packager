'use strict';

/**
 * WEB-Z v2 — İşlev 1, adım 2: YEREL DERLEME DİZİNİ.
 * (2026-09-27, koordinatör talimatı — adım 1'in `kaynak.js`'i devamı, webz-v2-sozlesmesi.md
 * İşlev 1 + Kapı A1/A3 çerçevesinde.)
 *
 * NE YAPAR: adım 1'in (`kaynak.js`) yazdığı GERÇEK (kuru olmayan) manifesti okur, A1'i GEÇMİŞ
 * her alt kitabın ZKitapZipH içeriğini (önbellekten/indirerek — `icerik-merdiven.js` İTHAL) açıp
 * `<cikti>/webz/<set_id>/<setSürüm>/<assetId>/**` düzenine yazar, `haricTutulur` listesini
 * uygular ve yerel bir DOSYA MANİFESTİ (yol+boyut+md5, toplam nesne/boyut) üretir — bu manifest
 * İLERİDE Kapı A3'ün (Yükleme — HeadObject ile sayı/boyut kıyası) TABANI olacak.
 *
 * A1 GEÇMEYEN kitap (ör. meşru yeniden render ama kimlik/alt-ağaç kapısını geçemeyen — bkz.
 * `merdiven-kimlik-73581-59835-20260927.md` 58237 v7→v14 örneği) İÇERİĞİ YAZILMAZ, `atlandi:true`
 * + neden ile raporlanır. KAPI GEVŞETİLMEZ — bu modülün tek görevi rapor etmektir, karar Nadir'in.
 *
 * `pages2X/`: origin'de (İmpark `/Uploads/WebDijitapDosyalar/<id>/pages2X/`) varsa AYNALANIR.
 * Varlık ucuzca yoklanır (HEAD `pages2X/1.png`); yoksa atlanır, manifestte `pages2X:false`.
 *
 * AYNI SÜRÜM ÖNEKİ ÜZERİNE YAZILMAZ: `<cikti>/webz/<set_id>/<setSürüm>/` zaten varsa HİÇBİR
 * dosyaya dokunmadan hata fırlatılır (idempotent yeniden koşu, silmeden önce doğrulama —
 * yanlışlıkla eski bir sürümü ezmemek için).
 *
 * YAPMAZ (K5/K6 henüz ONAYLANMADI): motor (`core/`, kök js/css) kopyası, sayfa WebP dönüşümü.
 * R2/yayın yükleme YOK — bu adım yalnız YEREL diskte çalışır.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const merdiven = require('../agent/icerik-merdiven');
const K = require('./kaynak');

const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');

// ─── adım 1 manifestini bulma ────────────────────────────────────────────────────────────────

/**
 * SET için en son GERÇEK (kuru olmayan) adım-1 manifestini okur (mtime'a göre en yenisi).
 * Dosya ADI TEK BAŞINA GÜVENİLMEZ: `kuru` koşusu, tüm alt kitapların `vs`'si bilinirse
 * setSürüm'ü hesaplar ve `kuru-` ÖNEKİ OLMAYAN bir ada yazar (`kaynak.js` `manifestYaz`) —
 * bu yüzden her adayın İÇERİĞİ açılıp üst düzey `kuru` bayrağına bakılır (kuru koşuda A1 HİÇ
 * ÇALIŞMADI; `gecti` yalnız "HEAD boyutu okunabildi" demektir, içerik DOĞRULANMADI). SAF DEĞİL.
 * @param {string|number} setId
 * @param {string} manifestKok
 * @returns {Promise<object>} adım-1 manifest içeriği
 */
async function enSonGercekManifestiOku(setId, manifestKok) {
  const dizin = path.join(manifestKok, String(setId));
  let adlar;
  try {
    adlar = await fsp.readdir(dizin);
  } catch (e) {
    throw new Error(`webz-v2 derle: SET ${setId} için adım-1 manifesti bulunamadı (${dizin}) — `
      + "önce 'kaynak' komutunu (kuru DEĞİL) çalıştır");
  }
  const adaylar = adlar.filter((a) => a.endsWith('.json'));
  const damgali = await Promise.all(adaylar.map(async (ad) => {
    const tam = path.join(dizin, ad);
    const st = await fsp.stat(tam);
    return { tam, mtime: st.mtimeMs };
  }));
  damgali.sort((a, b) => b.mtime - a.mtime);
  for (const { tam } of damgali) {
    let icerik;
    try { icerik = JSON.parse(await fsp.readFile(tam, 'utf8')); } catch (e) { continue; } // bozuk JSON → atla
    if (!icerik.kuru) return icerik; // ilk GERÇEK (kuru olmayan) manifest — en yenisi
  }
  throw new Error(`webz-v2 derle: SET ${setId} için GERÇEK (kuru olmayan) adım-1 manifesti yok `
    + `(${dizin}) — yalnız --kuru koşusu var, A1 hiç çalışmamış`);
}

// ─── dosya manifesti (SAF — sayım/toplam) ───────────────────────────────────────────────────

/**
 * Yazılan dosyaların (yol+boyut+md5) toplam nesne sayısı ve toplam boyutu. SAF.
 * @param {Array<{yol: string, boyut: number, md5: string}>} dosyalar
 * @returns {{toplamNesne: number, toplamBoyut: number}}
 */
function dosyaManifestiOzet(dosyalar) {
  return {
    toplamNesne: (dosyalar || []).length,
    toplamBoyut: (dosyalar || []).reduce((s, d) => s + (d.boyut || 0), 0),
  };
}

// ─── pages2X ─────────────────────────────────────────────────────────────────────────────────

/**
 * `.../Uploads/WebDijitapDosyalar/<id>/pages2X/<n>.png` adresi. Host, ÇÖZÜLEN ZKitapZipH
 * adresinin origin'inden türetilir (hardcode host YOK — hangi yayınevi/host olursa aynı çalışır).
 * SAF (URL ayrıştırma dışında I/O yok).
 * @param {string} zkitapUrl adım-1'in çözdüğü ZKitapZipH URL'i (aynı origin)
 * @param {string|number} id
 * @param {number} n sayfa numarası
 * @returns {string}
 */
function pages2XUrl(zkitapUrl, id, n) {
  const u = new URL(zkitapUrl);
  return `${u.origin}/Uploads/WebDijitapDosyalar/${id}/pages2X/${n}.png`;
}

/**
 * `pages2X/` origin'de var mı (ucuz HEAD kontrolü) — varsa aynı sayfa sayısı kadar indirir
 * (`sayfaGetir`, sayfa-webp.js'teki gibi mod1 şifreli PNG olabilir — burada dokunulmadan
 * OLDUĞU GİBİ yazılır, K6 onaylanmadan dönüştürme YOK). Ortadan bir sayfa 200 dönmezse orada
 * durur (kaç sayfa gerçekten aynalandıysa o kadarı rapor edilir — sessiz eksik YOK).
 * @param {{url: string, id: string, sayfaSayisi: number, hedefKitapKok: string,
 *   headGetir: Function, sayfaGetir: Function}} o
 * @returns {Promise<{varMi: boolean, dosyalar: Array<{yol: string, boyut: number, md5: string}>}>}
 */
async function pages2XIsle({
  url, id, sayfaSayisi, hedefKitapKok, headGetir, sayfaGetir,
}) {
  const ilkUrl = pages2XUrl(url, id, 1);
  let head;
  try { head = await headGetir(ilkUrl); } catch (e) { head = null; }
  if (!head || head.status !== 200) return { varMi: false, dosyalar: [] };

  const dosyalar = [];
  const tavan = sayfaSayisi > 0 ? sayfaSayisi : 1;
  for (let i = 1; i <= tavan; i++) {
    const u = pages2XUrl(url, id, i);
    let r;
    try { r = await sayfaGetir(u); } catch (e) { r = null; }
    if (!r || r.status !== 200 || !r.veri || !r.veri.length) break;
    const hedef = path.join(hedefKitapKok, 'pages2X', `${i}.png`);
    await fsp.mkdir(path.dirname(hedef), { recursive: true });
    await fsp.writeFile(hedef, r.veri);
    dosyalar.push({ yol: `pages2X/${i}.png`, boyut: r.veri.length, md5: md5(r.veri) });
  }
  return { varMi: true, dosyalar };
}

/** Varsayılan HEAD (gerçek ağ). */
async function varsayilanHead(url) {
  try {
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
    return { status: r.status };
  } catch (e) {
    return { status: null, hata: e && e.message };
  }
}

/** Varsayılan sayfa indirici (gerçek ağ) — ham baytları OLDUĞU GİBİ döner (dönüştürme YOK). */
async function varsayilanSayfaGetir(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (r.status !== 200) return { status: r.status, veri: null };
    return { status: 200, veri: Buffer.from(await r.arrayBuffer()) };
  } catch (e) {
    return { status: null, veri: null, hata: e && e.message };
  }
}

// ─── Giriş noktası ──────────────────────────────────────────────────────────────────────────

/**
 * Adım-1 manifestini okuyup her A1-GEÇEN kitabın ZKitapZipH içeriğini yerel derleme dizinine
 * açar + `pages2X/` aynalar + yerel dosya manifestini yazar. R2/yayın YOK, motor/WebP YOK.
 * @param {string|number} setId
 * @param {{cikti?: string, manifestYolu?: string, manifestKok?: string, onbellek?: string,
 *   indir?: Function, headGetir?: Function, sayfaGetir?: Function, log?: Function}} [o]
 * @returns {Promise<{set_id: string, setSurum: string, hedefKok: string, kitaplar: Array<object>,
 *   toplamNesne: number, toplamBoyut: number, hepsiTamam: boolean}>}
 */
async function derleSet(setId, {
  cikti = path.join(os.homedir(), '.empp-agent', 'webz-v2-derleme'),
  manifestYolu,
  manifestKok = K.manifestKoku(),
  onbellek = merdiven.icerikOnbellekKoku(),
  indir = merdiven.varsayilanIndir,
  headGetir = varsayilanHead,
  sayfaGetir = varsayilanSayfaGetir,
  log = () => {},
} = {}) {
  const kaynakManifest = manifestYolu
    ? JSON.parse(await fsp.readFile(manifestYolu, 'utf8'))
    : await enSonGercekManifestiOku(setId, manifestKok);

  if (!kaynakManifest.setSurum) {
    throw new Error(`webz-v2 derle: SET ${setId} adım-1 manifesti setSürüm taşımıyor `
      + '(muhtemelen kısmi/başarısız bir koşu) — derleme başlatılmadı');
  }

  const hedefKok = path.join(cikti, 'webz', String(kaynakManifest.set_id || setId), String(kaynakManifest.setSurum));
  if (fs.existsSync(hedefKok)) {
    throw new Error(`webz-v2 derle: hedef ZATEN VAR, üzerine YAZILMAZ: ${hedefKok}`);
  }

  const kitaplarSonuc = [];
  for (const kaynak of kaynakManifest.kitaplar || []) {
    if (!kaynak.gecti) {
      const neden = `A1 GEÇMEDİ: ${(kaynak.nedenler || []).join('; ') || 'bilinmeyen'}`;
      log(`[webz-v2 derle] ${kaynak.kitap || '?'} ${kaynak.id || '?'}: ATLANDI — ${neden}`);
      kitaplarSonuc.push({
        kitap: kaynak.kitap, id: kaynak.id, atlandi: true, neden, dosyaSayisi: 0, boyut: 0,
      });
      continue;
    }

    log(`[webz-v2 derle] ${kaynak.kitap} ${kaynak.id}: içerik açılıyor`);
    const guncellemeZip = await merdiven.icerikZipiGetir({
      id: kaynak.id, vs: kaynak.vs, url: kaynak.url, onbellek, indir, log,
    });
    const gDizin = merdiven.zipDizini(guncellemeZip);
    const hedefKitapKok = path.join(hedefKok, String(kaynak.id));

    const dosyalar = [];
    for (const [ad, g] of gDizin) {
      if (g.dizin) continue;
      if (K.haricTutulur(ad)) { log(`[webz-v2 derle] ${kaynak.id}: dışlandı ${ad}`); continue; }
      const veri = merdiven.zipGirdiOku(guncellemeZip, g);
      const hedefDosya = path.join(hedefKitapKok, ad);
      await fsp.mkdir(path.dirname(hedefDosya), { recursive: true });
      await fsp.writeFile(hedefDosya, veri);
      dosyalar.push({ yol: ad, boyut: veri.length, md5: md5(veri) });
    }

    let pages2X = { varMi: false, dosyalar: [] };
    try {
      pages2X = await pages2XIsle({
        url: kaynak.url, id: kaynak.id, sayfaSayisi: kaynak.sayfa || 0, hedefKitapKok, headGetir, sayfaGetir,
      });
    } catch (e) {
      log(`[webz-v2 derle] ${kaynak.id}: pages2X kontrolü başarısız — atlandı (${e.message})`);
    }
    if (pages2X.varMi) log(`[webz-v2 derle] ${kaynak.id}: pages2X aynalandı (${pages2X.dosyalar.length} dosya)`);
    else log(`[webz-v2 derle] ${kaynak.id}: pages2X yok`);

    const tumDosyalar = [...dosyalar, ...pages2X.dosyalar];
    const ozet = dosyaManifestiOzet(tumDosyalar);
    kitaplarSonuc.push({
      kitap: kaynak.kitap,
      id: kaynak.id,
      atlandi: false,
      dosyaSayisi: ozet.toplamNesne,
      boyut: ozet.toplamBoyut,
      pages2X: pages2X.varMi,
      dosyalar: tumDosyalar.map((d) => ({ yol: path.posix.join(String(kaynak.id), d.yol), boyut: d.boyut, md5: d.md5 })),
    });
  }

  const genelOzet = dosyaManifestiOzet(kitaplarSonuc.flatMap((k) => k.dosyalar || []));
  const dosyaManifesti = {
    set_id: String(kaynakManifest.set_id || setId),
    setSurum: kaynakManifest.setSurum,
    kaynak: kaynakManifest.kaynak,
    hedefKok,
    kitaplar: kitaplarSonuc,
    toplamNesne: genelOzet.toplamNesne,
    toplamBoyut: genelOzet.toplamBoyut,
    hepsiTamam: kitaplarSonuc.length > 0 && kitaplarSonuc.every((k) => !k.atlandi),
  };

  await fsp.mkdir(hedefKok, { recursive: true });
  await fsp.writeFile(path.join(hedefKok, 'MANIFEST.json'), `${JSON.stringify(dosyaManifesti, null, 2)}\n`);

  return dosyaManifesti;
}

module.exports = {
  enSonGercekManifestiOku,
  dosyaManifestiOzet,
  pages2XUrl,
  pages2XIsle,
  varsayilanHead,
  varsayilanSayfaGetir,
  derleSet,
};

// CLI: node src/webz-v2/derle.js --set <id> [--cikti <dizin>] [--manifest <yol>]
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const setIdx = args.indexOf('--set');
    const setId = setIdx >= 0 ? args[setIdx + 1] : null;
    const ciktiIdx = args.indexOf('--cikti');
    const cikti = ciktiIdx >= 0 ? args[ciktiIdx + 1] : undefined;
    const manifestIdx = args.indexOf('--manifest');
    const manifestYolu = manifestIdx >= 0 ? args[manifestIdx + 1] : undefined;
    if (!setId) {
      console.error('kullanım: node src/webz-v2/derle.js --set <id> [--cikti <dizin>] [--manifest <yol>]');
      process.exit(2);
      return;
    }
    try {
      const sonuc = await derleSet(setId, {
        ...(cikti ? { cikti } : {}), ...(manifestYolu ? { manifestYolu } : {}), log: (m) => console.log(m),
      });
      console.log(JSON.stringify(sonuc, null, 2));
      process.exit(sonuc.hepsiTamam ? 0 : 1);
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  })();
}
