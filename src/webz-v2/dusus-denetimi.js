'use strict';

/**
 * İMPARK ZKİTAPZİPH DÜŞÜŞ DENETİMİ — 58237 tek örnek mi? (2026-09-27, koordinatör talimatı)
 *
 * NE YAPAR: kaynak arşivindeki (`~/.empp-agent/kaynak-arsivi/<set_id>/build.zip`) HER SET için,
 * her alt kitabın İmpark'taki GÜNCEL `ZKitapZipH/<id>-<Vs>.zip` dosyasının alt ağaç sayılarını
 * (`pages/thumbs/htmletk/audio/data/video`) İNDİRMEDEN çıkarır (`uzak-zip.js`, HTTP Range —
 * `kaynak.js` `guncelVsVeUrlCoz` ile TEK KAYNAK'tan Vs+URL çözülür), arşivdeki `bookN/assets/<id>/`
 * ile kıyaslar (`icerik-merdiven.js` `altAgacSayilari` İTHAL). İmpark'ta 0 olup arşivde >0 olan
 * her alt ağaç DÜŞÜŞ sayılır (58237 v7→v14 örneği: htmletk 529→0, audio 25→0). Düşüş bulunan her
 * kitap için origin'de (`/Uploads/WebDijitapDosyalar/<id>/...`) bir örnek dosyaya HEAD atılır —
 * canlıda da yoksa (58237'de doğrulandığı gibi) sorun İmpark yüklemesinde, bizim üretimimizde
 * DEĞİL. Salt okuma — hiçbir zip'in veri baytı indirilmez, İmpark'a yazılmaz.
 *
 * YAPMAZ: tam zip indirme, karar verme (İmpark'a bildirme/kanarya seçimi Nadir'in).
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const merdiven = require('../agent/icerik-merdiven');
const K = require('./kaynak');
const { arsivKoku } = require('../agent/kaynak-arsivi');
const uz = require('./uzak-zip');
const ig = require('../runtime/icerik-guncelleme');

const MENU = ig.MENU_GORELI;
// Sayfa/thumb sayısı meşru yeniden render'da DEĞİŞEBİLİR (58237: 120=120 ama başka kitapta
// farklı olabilir) — bu ikisi "düşüş" sayılmaz, ayrı bir not olarak (`sayfaFarki`) raporlanır.
const DUSUS_HARICI_TIPLER = new Set(['pages', 'thumbs']);

/**
 * İki alt ağaç sayı nesnesini kıyaslar: İmpark'ta (uzak) SIFIR olup arşivde (yerel) SIFIRDAN
 * BÜYÜK olan her tip bir DÜŞÜŞ sayılır (koordinatörün tanımı — genel azalma DEĞİL, sıfıra
 * düşüş). SAF.
 * @param {Object<string,number>} yerel arşivdeki build zip'in bookN/assets/<id>/ sayıları
 * @param {Object<string,number>} uzak İmpark'ın güncel ZKitapZipH zip'inin sayıları
 * @returns {string[]} düşüş satırları (`tip yerelSayı→0`)
 */
function dususlariBul(yerel, uzak) {
  const ihlaller = [];
  for (const tip of Object.keys(yerel || {})) {
    if (DUSUS_HARICI_TIPLER.has(tip)) continue;
    const y = yerel[tip] || 0;
    const u = (uzak || {})[tip] || 0;
    if (y > 0 && u === 0) ihlaller.push(`${tip} ${y}→0`);
  }
  return ihlaller;
}

/**
 * `.../Uploads/WebDijitapDosyalar/<id>/<goreliYol>` adresi. Host, çözülen ZKitapZipH adresinin
 * origin'inden türetilir (hardcode host YOK). SAF (URL ayrıştırma dışında I/O yok).
 */
function webDijitapUrl(zkitapUrl, id, goreliYol) {
  const u = new URL(zkitapUrl);
  return `${u.origin}/Uploads/WebDijitapDosyalar/${id}/${goreliYol}`;
}

/**
 * Bir kapağın GERÇEK arşiv asset klasörünü menü kaydının `xmlSource` alanından çözer —
 * `assets/<ID>/` VARSAYIMI HER KİTAPTA DOĞRU DEĞİL (2026-09-27, koordinatör bulgusu: 45695/3358,
 * 45695/3781, 11859/25377, 45538/6376 için arşiv klasörü ID DEĞİL, kitap adı slug'ı —
 * `English-Up-5-Workbook` gibi — ile adlandırılmış; menüdeki `<cover ... xmlSource="assets/
 * <gerçek-klasör>/data/BookContent.xml">` alanı DOĞRU yolu zaten taşıyor, kimlik kaybı YOK,
 * yalnız bu betiğin `assets/<id>/` varsayımı yanlıştı). `xmlSource` okunamazsa/yoksa eski
 * varsayıma (`assets/<id>/`) düşülür (geriye dönük güvenli). SAF.
 * @param {string} etiket `<cover ...>` ham etiket metni (`ig.kapaklar()`'ın döndürdüğü)
 * @param {string} kitapKok örn. `book2/`
 * @param {string} id
 * @returns {string} örn. `book2/assets/English-Up-5-Workbook/`
 */
function gercekAssetOneki(etiket, kitapKok, id) {
  const m = /\bxmlSource="([^"]*)"/.exec(String(etiket || ''));
  if (m) {
    const yol = m[1].replace(/\/?data\/BookContent\.xml$/i, '').replace(/\/+$/, '');
    if (yol) return `${kitapKok}${yol}/`;
  }
  return `${kitapKok}assets/${id}/`;
}

/** Gerçek ağ: origin örnek dosyasına HEAD. */
async function varsayilanOriginHead(url) {
  try {
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
    return { status: r.status };
  } catch (e) {
    return { status: null, hata: e && e.message };
  }
}

/**
 * TEK SET denetimi. Arşiv zip'i LOKAL okunur (ağ YOK); yalnız İmpark'a soru (JSON, ~150 B) ve
 * güncel zip'in merkezi dizinine Range GET gider.
 * @param {string} setId
 * @param {string} kok kaynak arşivi kökü
 * @param {{getir?: Function, uzakGetir?: Function, headGetir?: Function, log?: Function}} [o]
 */
async function setiDenetle(setId, kok, {
  getir = merdiven.varsayilanGetir,
  uzakGetir = uz.varsayilanUzakGetir,
  headGetir = varsayilanOriginHead,
  log = () => {},
} = {}) {
  const arsivDizin = path.join(kok, setId);
  let kayit;
  try {
    kayit = JSON.parse(await fsp.readFile(path.join(arsivDizin, 'kaynak.json'), 'utf8'));
  } catch (e) {
    return { setId, hata: `kaynak.json okunamadı: ${e.message}`, kitaplar: [] };
  }
  const zip = path.join(arsivDizin, kayit.dosya || 'build.zip');
  let dizin;
  try {
    dizin = merdiven.zipDizini(zip);
  } catch (e) {
    return { setId, etiket: kayit.etiket, hata: `arşiv zip'i okunamadı: ${e.message}`, kitaplar: [] };
  }
  const { set, konumlar } = merdiven.menuKonumlari(dizin.keys());

  const kitaplar = [];
  for (const { kitap, kok: kitapKok } of konumlar) {
    const menuGirdi = dizin.get(`${kitapKok}${MENU}`);
    if (!menuGirdi) continue;
    let xml;
    try { xml = ig.menuCoz(merdiven.zipGirdiOku(zip, menuGirdi)); } catch (_) { xml = null; }
    if (!xml) { kitaplar.push({ kitap, hata: 'menü çözülemedi' }); continue; }

    let sablon = null;
    try {
      const appConfigGirdi = dizin.get(`${kitapKok}app.config.js`);
      if (appConfigGirdi) sablon = merdiven.ucSablonu(merdiven.zipGirdiOku(zip, appConfigGirdi).toString('utf8'));
    } catch (_) { sablon = null; }

    const kapaklar = ig.kapaklar(xml).filter((c) => merdiven.imparkKimligiMi(c.ID));
    for (const c of kapaklar) {
      const id = String(c.ID);
      log(`[dusus-denetimi] ${setId} ${kitap} ${id}: İmpark'a soruluyor`);
      const cozum = await K.guncelVsVeUrlCoz({ id, sablon, getir });
      if (cozum.durum !== merdiven.DURUM.GERIDE) {
        kitaplar.push({ kitap, id, hata: cozum.not || cozum.durum });
        continue;
      }

      let uzakDizin;
      let uzakBoyut = null;
      try {
        uzakDizin = await uz.uzakZipDizini(cozum.url, { getir: uzakGetir });
        // Toplam indirme boyutu (rapor özetinde "en küçük temiz kanarya" seçimi için) — ayrı
        // HEAD, `uzakZipDizini` kendi içinde zaten bir HEAD yapıyor (Map şeklini bozmamak için
        // burada tekrar edildi, ikinci istek de HEAD/Range-siz, ucuz).
        uzakBoyut = await uz.uzakBoyutOgren(cozum.url, { getir: uzakGetir });
      } catch (e) {
        kitaplar.push({
          kitap, id, vs: cozum.vs, url: cozum.url, hata: `uzak zip okunamadı: ${e.message}`,
        });
        continue;
      }

      const yerelOnek = gercekAssetOneki(c.etiket, kitapKok, id);
      const yerelAlt = merdiven.altAgacSayilari(dizin, yerelOnek);
      const uzakAlt = merdiven.altAgacSayilari(uzakDizin, '');
      const dususler = dususlariBul(yerelAlt, uzakAlt);
      const sayfaFarki = (yerelAlt.pages || 0) !== (uzakAlt.pages || 0)
        ? `${yerelAlt.pages || 0}→${uzakAlt.pages || 0}` : null;
      // Arşivde bu ID için HİÇBİR alt ağaç bulunamadıysa (`{}`), `dususlariBul` bunu KAÇIRIR
      // (döngü `yerel`in kendi anahtarları üzerinden gider — boşsa hiç iterasyon yok). Bu, İmpark
      // düşüşünden TAMAMEN AYRI bir anomali. NOT (27.09 ikinci tur): `yerelOnek` artık `xmlSource`
      // ile çözülüyor — 4 bilinen "slug klasör" vakası (45695/3358,3781, 11859/25377, 45538/6376)
      // bu düzeltmeyle GERÇEK klasörü buluyor ve `yerelBos` artık bunlar için TETİKLENMİYOR
      // (doğrulandı: bkz. testler). Bu bayrak yalnız `xmlSource` ile de HİÇBİR şey bulunamayan
      // (gerçekten kayıp) durumlar için backstop olarak kalır.
      const yerelBos = Object.keys(yerelAlt).length === 0;

      let ornek = null;
      if (dususler.length) {
        const ilkTip = dususler[0].split(' ')[0];
        const onekTamAd = `${yerelOnek}${ilkTip}/`;
        const ornekAd = [...dizin.keys()].find((a) => a.startsWith(onekTamAd) && !dizin.get(a).dizin);
        if (ornekAd) {
          const goreli = ornekAd.slice(yerelOnek.length);
          const originUrl = webDijitapUrl(cozum.url, id, goreli);
          const head = await headGetir(originUrl);
          ornek = { yol: goreli, url: originUrl, status: head.status };
        }
      }

      kitaplar.push({
        kitap, id, vs: cozum.vs, url: cozum.url, boyut: uzakBoyut, yerelAlt, uzakAlt, dususler, sayfaFarki, ornek, yerelBos,
      });
    }
  }
  return {
    setId, etiket: kayit.etiket, set, kitaplar,
  };
}

/**
 * Kaynak arşivindeki TÜM setleri sırayla denetler.
 * @param {{kok?: string, getir?: Function, uzakGetir?: Function, headGetir?: Function,
 *   log?: Function}} [o]
 * @returns {Promise<Array<object>>}
 */
async function tumSetleriDenetle({
  kok = arsivKoku(), getir, uzakGetir, headGetir, log = () => {},
} = {}) {
  let adlar;
  try {
    adlar = (await fsp.readdir(kok, { withFileTypes: true }))
      .filter((d) => d.isDirectory()).map((d) => d.name).sort();
  } catch (e) {
    throw new Error(`dusus-denetimi: kaynak arşivi okunamadı (${kok}): ${e.message}`);
  }
  const sonuclar = [];
  for (const setId of adlar) {
    log(`[dusus-denetimi] === SET ${setId} ===`);
    // eslint-disable-next-line no-await-in-loop
    sonuclar.push(await setiDenetle(setId, kok, { getir, uzakGetir, headGetir, log }));
  }
  return sonuclar;
}

// ─── Rapor (markdown) ────────────────────────────────────────────────────────────────────────

/** Boyut baytı MB stringine (1 ondalık). SAF. */
function mb(bayt) {
  return `${(Number(bayt || 0) / 1e6).toFixed(1)} MB`;
}

/**
 * `tumSetleriDenetle` sonucundan bir markdown rapor üretir: tam tablo + özet (temiz setler,
 * en küçük temiz kanarya adayı, İmpark'a bildirilecek liste). SAF (yalnız sonuç nesnesini okur).
 * @param {Array<object>} sonuclar
 * @returns {string}
 */
function raporYaz(sonuclar) {
  const satirlar = [];
  satirlar.push('# İmpark ZKitapZipH Düşüş Denetimi');
  satirlar.push('');
  satirlar.push('> 27.09 — koordinatör talimatı: 58237 (htmletk 529→0, audio 25→0) tek örnek mi?'
    + ' Kaynak arşivindeki tüm setler, tam indirmeden (HTTP Range) denetlendi.');
  satirlar.push('');
  satirlar.push('## Tablo');
  satirlar.push('');
  satirlar.push('| Set | Kitap | ID | Vs | İmpark alt ağaç | Arşiv alt ağaç | Sayfa farkı | Düşüş | Origin örneği |');
  satirlar.push('|---|---|---|---|---|---|---|---|---|');

  const temizSetler = [];
  const bildirilecek = [];
  const yerelBosKitaplar = [];

  for (const s of sonuclar) {
    if (s.hata) {
      satirlar.push(`| ${s.setId} | — | — | — | — | — | — | HATA: ${s.hata} | — |`);
      continue;
    }
    let setTemiz = true;
    let setBoyut = 0;
    let setKitapAdedi = 0;
    for (const k of s.kitaplar) {
      if (k.hata) {
        satirlar.push(`| ${s.setId} | ${k.kitap || '?'} | ${k.id || '?'} | — | — | — | — | HATA: ${k.hata} | — |`);
        setTemiz = false;
        continue;
      }
      setKitapAdedi += 1;
      setBoyut += Number(k.boyut) || 0;
      const impAlt = JSON.stringify(k.uzakAlt);
      const arsAlt = JSON.stringify(k.yerelAlt);
      const dususVarMi = k.dususler.length > 0;
      let dususMetni = dususVarMi ? k.dususler.join(', ') : '—';
      if (k.yerelBos) dususMetni = 'ANOMALİ: arşivde eşleşen içerik yok (kimlik uyuşmazlığı olabilir)';
      const ornekMetni = k.ornek ? `${k.ornek.yol} → HTTP ${k.ornek.status}` : '—';
      satirlar.push(`| ${s.setId} | ${k.kitap} | ${k.id} | ${k.vs} | ${impAlt} | ${arsAlt} | `
        + `${k.sayfaFarki || '—'} | ${dususMetni} | ${ornekMetni} |`);
      if (dususVarMi) {
        setTemiz = false;
        bildirilecek.push({ setId: s.setId, etiket: s.etiket, kitap: k.kitap, id: k.id, dususler: k.dususler, ornek: k.ornek });
      }
      if (k.yerelBos) {
        setTemiz = false; // "temiz" listesinde yanlış güven vermesin — ayrı listede raporlanır
        yerelBosKitaplar.push({ setId: s.setId, etiket: s.etiket, kitap: k.kitap, id: k.id });
      }
    }
    if (setTemiz && setKitapAdedi > 0) temizSetler.push({ setId: s.setId, etiket: s.etiket, kitapAdedi: setKitapAdedi, boyut: setBoyut });
  }

  satirlar.push('');
  satirlar.push('## Temiz setler (Web-Z v2 kanarya adayı)');
  satirlar.push('');
  if (!temizSetler.length) {
    satirlar.push('Hiçbir set tamamen temiz çıkmadı.');
  } else {
    temizSetler.sort((a, b) => a.boyut - b.boyut);
    for (const t of temizSetler) {
      satirlar.push(`- ${t.setId} (${t.etiket || '-'}) — ${t.kitapAdedi} kitap, ${mb(t.boyut)}`);
    }
    satirlar.push('');
    satirlar.push(`**En küçük temiz aday (toplam boyuta göre):** ${temizSetler[0].setId} `
      + `(${temizSetler[0].etiket || '-'}) — ${temizSetler[0].kitapAdedi} kitap, ${mb(temizSetler[0].boyut)}.`);
  }

  satirlar.push('');
  satirlar.push('## İmpark\'a bildirilecek kitaplar (düşüş bulunanlar)');
  satirlar.push('');
  if (!bildirilecek.length) {
    satirlar.push('Yok.');
  } else {
    for (const b of bildirilecek) {
      const ornekMetni = b.ornek ? ` — origin örneği ${b.ornek.yol} → HTTP ${b.ornek.status}` : '';
      satirlar.push(`- SET ${b.setId} (${b.etiket || '-'}) ${b.kitap} ${b.id}: ${b.dususler.join(', ')}${ornekMetni}`);
    }
  }

  satirlar.push('');
  satirlar.push('## AÇIK ANOMALİ — arşivde eşleşen içerik bulunamayan kitaplar');
  satirlar.push('');
  satirlar.push('Bunlar İmpark düşüşü DEĞİL: menüdeki ID ile arşivdeki `assets/<id>/` klasörü hiç '
    + 'eşleşmedi (0 girdi) — kimlik uyuşmazlığı/kayması olabilir (bkz. memory '
    + '`merdiven-kimlik-…` bilinen "kayma vakası" deseni). Ayrı incelenmeli; bu setler yukarıdaki '
    + '"temiz" listeden bu yüzden ÇIKARILDI.');
  satirlar.push('');
  if (!yerelBosKitaplar.length) {
    satirlar.push('Yok.');
  } else {
    for (const b of yerelBosKitaplar) {
      satirlar.push(`- SET ${b.setId} (${b.etiket || '-'}) ${b.kitap} ${b.id}`);
    }
  }

  return `${satirlar.join('\n')}\n`;
}

module.exports = {
  dususlariBul,
  webDijitapUrl,
  gercekAssetOneki,
  varsayilanOriginHead,
  setiDenetle,
  tumSetleriDenetle,
  raporYaz,
  mb,
};

// CLI: node src/webz-v2/dusus-denetimi.js [--rapor <yol>]
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const raporIdx = args.indexOf('--rapor');
    const raporYolu = raporIdx >= 0 ? args[raporIdx + 1] : null;
    try {
      const sonuclar = await tumSetleriDenetle({ log: (m) => console.log(m) });
      const raporMetni = raporYaz(sonuclar);
      console.log(raporMetni);
      if (raporYolu) {
        await fsp.mkdir(path.dirname(raporYolu), { recursive: true });
        await fsp.writeFile(raporYolu, raporMetni);
        console.log(`rapor: ${raporYolu}`);
      }
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  })();
}
