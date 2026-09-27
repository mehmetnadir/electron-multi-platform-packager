'use strict';

/**
 * ANAHTARLI SETLERİN İMPARK DÜŞÜŞ DENETİMİ (2026-09-27 üçüncü tur — koordinatör görev 2)
 *
 * NE YAPAR: keypanel'in aktivasyon TAKİP ETTİĞİ 11 set (`setler.panel_paket_id`, 45448…45496)
 * için, `dusus-denetimi.js`nin 13 temiz seti denetlediği YÖNTEMİN AYNISI — ama arşiv YOK
 * (bu 11 set kaynak arşivinde hiç kayıtlı değil, K1 kararıyla kaynak zaten ZKitapZipH olduğu
 * için arşiv gerekmiyor). Alt kitap listesi Web-Z KV'sinden (`webz-kv.js`, `panelIdIleBul`),
 * kıyas TABANI ARŞİV DEĞİL origin'in kendi `data/BookContent.xml`si:
 *   - BookContent.xml'deki `<trigger type="htmletk" ...>` / `<trigger type="audio" ...>`
 *     etiketleri kitabın HTML etkinliği/ses BEKLEDİĞİNİ gösterir (27.09 ölçüldü: gerçek örnekler
 *     — 5907 English Up 6: 294× `type="htmletk"`, htmletk/uN/index.html yolları; 58123 Shall We
 *     Maarif: 50× `type="audio"` + 301× `type="htmletk"`; 33574 Influence 11 Grammar: HİÇBİRİ
 *     yok — meşru olarak salt PDF/sayfa kitabı, "beklenmiyor" doğru sınıflama).
 *   - ZKitapZipH zip'inin merkezi dizini İNDİRMEDEN okunur (`uzak-zip.js`, Range — `dusus-
 *     denetimi.js` ile AYNI araç). BookContent.xml htmletk/audio BEKLİYOR ama zip'te o alt ağaç
 *     0 ise DÜŞÜŞ sayılır; düşüş bulunan kitap için origin'de (BookContent.xml'den çıkarılan
 *     GERÇEK bir yol, ör. `htmletk/u1/index.html`) 1 örnek dosyaya HEAD atılır.
 *   - Vs/dosya adı uyuşmazlığı (`teklifYorumla`'nın ÖLÇÜLEMEDİ sınıfı — `dusus-denetimi.js`de
 *     45481/45482'de görülen sınıf) ayrı tutulur; düşüş SAYILMAZ.
 *
 * YAPMAZ: tam zip indirme (yalnız Range + BookContent.xml gibi zaten küçük dosyaların TAMAMI —
 * bunlar zip DEĞİL, birkaç on-KB'lık düz XML), KV'ye/keypanel'e/İmpark'a yazma, karar verme.
 */

const K = require('./kaynak');
const KV = require('./webz-kv');
const merdiven = require('../agent/icerik-merdiven');
const uz = require('./uzak-zip');
const { webDijitapUrl, varsayilanOriginHead } = require('./dusus-denetimi');

/**
 * origin BookContent.xml metninden htmletk/audio BEKLENTİSİNİ çıkarır. SAF.
 * @param {string} xmlMetni
 * @returns {{htmletkBekleniyor: boolean, audioBekleniyor: boolean}}
 */
function beklentiCoz(xmlMetni) {
  const m = String(xmlMetni || '');
  return {
    htmletkBekleniyor: /type="htmletk"/.test(m),
    audioBekleniyor: /type="audio"/.test(m),
  };
}

/**
 * BookContent.xml metninden bir alt ağaç tipinin GERÇEK bir örnek yolunu çıkarır (origin HEAD'i
 * için) — ör. `htmletk/u1/index.html`. SAF.
 * @param {string} xmlMetni
 * @param {string} tip `htmletk` | `audio`
 * @returns {string|null}
 */
function ornekYolCoz(xmlMetni, tip) {
  const re = tip === 'htmletk'
    ? /(htmletk\/[^"<]+)/
    : /(audio\/[^"<]+\.(?:mp3|wav|m4a))/i;
  const m = re.exec(String(xmlMetni || ''));
  return m ? m[1] : null;
}

/** Gerçek ağ: origin `data/BookContent.xml`sini TAM okur (küçük düz XML, zip DEĞİL). */
async function varsayilanBookContentGetir(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (r.status !== 200) return { status: r.status, metin: null };
    return { status: 200, metin: await r.text() };
  } catch (e) {
    return { status: null, metin: null, hata: e && e.message };
  }
}

/**
 * TEK anahtarlı SET denetimi (KV'den kitap listesi, arşiv YOK).
 * @param {string|number} panelId keypanel `setler.panel_paket_id`
 * @param {{kvListele?, kvTopluGetir?, getir?, uzakGetir?, bookContentGetir?, headGetir?,
 *   sablon?: string, log?: Function}} [o]
 */
async function setiDenetle(panelId, {
  kvListele = KV.varsayilanListele,
  kvTopluGetir = KV.varsayilanTopluGetir,
  getir = merdiven.varsayilanGetir,
  uzakGetir = uz.varsayilanUzakGetir,
  bookContentGetir = varsayilanBookContentGetir,
  headGetir = varsayilanOriginHead,
  sablon = K.VARSAYILAN_UC_SABLONU,
  log = () => {},
} = {}) {
  const kvSonuc = await KV.panelIdIleBul(panelId, { listele: kvListele, topluGetir: kvTopluGetir });
  if (!kvSonuc) return { panelId: String(panelId), hata: 'Web-Z KV\'de bu panelId ile eşleşen set yok', kitaplar: [] };
  const { sc, kayit } = kvSonuc;
  const kvKitaplar = KV.kitaplariCoz(kayit);
  if (!kvKitaplar.length) return { panelId: String(panelId), sc, etiket: kayit.setTitle, hata: 'KV kaydında books yok', kitaplar: [] };

  const kitaplar = [];
  for (const { kitap, id } of kvKitaplar) {
    log(`[anahtarli-set-denetimi] ${panelId}(${sc}) ${kitap} ${id}: İmpark'a soruluyor`);
    // eslint-disable-next-line no-await-in-loop
    const cozum = await K.guncelVsVeUrlCoz({ id, sablon, getir });
    if (cozum.durum !== merdiven.DURUM.GERIDE) {
      kitaplar.push({ kitap, id, olculemedi: true, nedenler: [cozum.not || cozum.durum] });
      continue; // eslint-disable-line no-continue
    }

    let uzakDizin;
    let uzakBoyut = null;
    try {
      // eslint-disable-next-line no-await-in-loop
      uzakDizin = await uz.uzakZipDizini(cozum.url, { getir: uzakGetir });
      // eslint-disable-next-line no-await-in-loop
      uzakBoyut = await uz.uzakBoyutOgren(cozum.url, { getir: uzakGetir });
    } catch (e) {
      kitaplar.push({
        kitap, id, vs: cozum.vs, url: cozum.url, olculemedi: true, nedenler: [`uzak zip okunamadı: ${e.message}`],
      });
      continue; // eslint-disable-line no-continue
    }
    const uzakAlt = merdiven.altAgacSayilari(uzakDizin, '');

    // eslint-disable-next-line no-await-in-loop
    const bc = await bookContentGetir(webDijitapUrl(cozum.url, id, 'data/BookContent.xml'));
    const beklenti = bc.metin ? beklentiCoz(bc.metin) : { htmletkBekleniyor: false, audioBekleniyor: false };

    const dususler = [];
    if (beklenti.htmletkBekleniyor && !(uzakAlt.htmletk > 0)) dususler.push('htmletk bekleniyor (BookContent.xml) ama zip\'te 0');
    if (beklenti.audioBekleniyor && !(uzakAlt.audio > 0)) dususler.push('audio bekleniyor (BookContent.xml) ama zip\'te 0');

    let ornek = null;
    if (dususler.length) {
      const ilkTip = dususler[0].startsWith('htmletk') ? 'htmletk' : 'audio';
      const goreli = bc.metin ? ornekYolCoz(bc.metin, ilkTip) : null;
      if (goreli) {
        const originUrl = webDijitapUrl(cozum.url, id, goreli);
        // eslint-disable-next-line no-await-in-loop
        const head = await headGetir(originUrl);
        ornek = { yol: goreli, url: originUrl, status: head.status };
      }
    }

    kitaplar.push({
      kitap,
      id,
      vs: cozum.vs,
      url: cozum.url,
      boyut: uzakBoyut,
      uzakAlt,
      beklentiOkunamadi: !bc.metin,
      beklenti,
      dususler,
      ornek,
      olculemedi: false,
    });
  }

  return {
    panelId: String(panelId), sc, etiket: kayit.setTitle || null, kitaplar,
  };
}

/**
 * Verilen TÜM panelId'leri sırayla denetler.
 * @param {Array<string|number>} panelIdler
 */
async function tumSetleriDenetle(panelIdler, o = {}) {
  const sonuclar = [];
  for (const panelId of panelIdler) {
    (o.log || (() => {}))(`[anahtarli-set-denetimi] === SET ${panelId} ===`);
    // eslint-disable-next-line no-await-in-loop
    sonuclar.push(await setiDenetle(panelId, o));
  }
  return sonuclar;
}

/** Bayt → "X.X MB". SAF. */
function mb(bayt) {
  return `${(Number(bayt || 0) / 1e6).toFixed(1)} MB`;
}

/**
 * `tumSetleriDenetle` sonucundan bir markdown bölüm üretir: set · sc · kitap sayısı ·
 * temiz/düşüş · toplam zip boyutu.
 * @param {Array<object>} sonuclar
 * @returns {string}
 */
function raporYaz(sonuclar) {
  const satirlar = [];
  satirlar.push('| Set (panelId) | sc | Kitap sayısı | Temiz/Düşüş | Toplam zip boyutu |');
  satirlar.push('|---|---|---|---|---|');

  const detaylar = [];
  for (const s of sonuclar) {
    if (s.hata) {
      satirlar.push(`| ${s.panelId} | — | — | HATA: ${s.hata} | — |`);
      continue; // eslint-disable-line no-continue
    }
    let boyut = 0;
    const dusenKitaplar = [];
    const olculemeyenKitaplar = [];
    for (const k of s.kitaplar) {
      boyut += Number(k.boyut) || 0;
      if (k.olculemedi) { olculemeyenKitaplar.push(k); continue; } // eslint-disable-line no-continue
      if (k.dususler && k.dususler.length) dusenKitaplar.push(k);
    }
    const temizMi = dusenKitaplar.length === 0;
    let durum = temizMi ? 'Temiz' : `Düşüş (${dusenKitaplar.length} kitap)`;
    if (olculemeyenKitaplar.length) durum += ` · ${olculemeyenKitaplar.length} ölçülemedi`;
    satirlar.push(`| ${s.panelId} (${s.etiket || '?'}) | ${s.sc} | ${s.kitaplar.length} | ${durum} | ${mb(boyut)} |`);
    detaylar.push({
      panelId: s.panelId, sc: s.sc, etiket: s.etiket, boyut, temizMi, dusenKitaplar, olculemeyenKitaplar,
    });
  }

  satirlar.push('');
  satirlar.push('## Düşüş bulunan kitaplar (İmpark\'a bildirilecek)');
  satirlar.push('');
  const dusenSatirlar = [];
  for (const d of detaylar) {
    for (const k of d.dusenKitaplar) {
      dusenSatirlar.push(`- SET ${d.panelId} (${d.etiket}, sc=${d.sc}) ${k.kitap} ${k.id}: `
        + `${k.dususler.join(', ')}${k.ornek ? ` — origin örneği ${k.ornek.yol} → HTTP ${k.ornek.status}` : ''}`);
    }
  }
  satirlar.push(...(dusenSatirlar.length ? dusenSatirlar : ['Yok.']));

  satirlar.push('');
  satirlar.push('## Vs/dosya adı uyuşmazlığı — ayrı sınıf, düşüş SAYILMADI');
  satirlar.push('');
  const olculemeyenSatirlar = [];
  for (const d of detaylar) {
    for (const k of d.olculemeyenKitaplar) {
      olculemeyenSatirlar.push(`- SET ${d.panelId} (${d.etiket}, sc=${d.sc}) ${k.kitap} ${k.id}: ${(k.nedenler || []).join('; ')}`);
    }
  }
  satirlar.push(...(olculemeyenSatirlar.length ? olculemeyenSatirlar : ['Yok.']));

  satirlar.push('');
  satirlar.push('## Temiz anahtarlı setler');
  satirlar.push('');
  const temizler = detaylar.filter((d) => d.temizMi && !d.olculemeyenKitaplar.length).sort((a, b) => a.boyut - b.boyut);
  if (temizler.length) {
    for (const d of temizler) satirlar.push(`- ${d.panelId} (${d.etiket}, sc=${d.sc}) — ${mb(d.boyut)}`);
    satirlar.push('');
    const en = temizler[0];
    satirlar.push(`**En küçük temiz anahtarlı set (0K dalgası önerisi):** ${en.panelId} (${en.etiket}, sc=${en.sc}) — ${mb(en.boyut)}.`);
  } else {
    satirlar.push('Hiçbir anahtarlı set tamamen temiz çıkmadı (0 ölçülemedi + 0 düşüş).');
  }

  return satirlar.join('\n');
}

module.exports = {
  beklentiCoz, ornekYolCoz, varsayilanBookContentGetir, setiDenetle, tumSetleriDenetle, raporYaz, mb,
};

// CLI: node src/webz-v2/anahtarli-set-denetimi.js --panelIds 45448,45449,... [--rapor <yol>]
if (require.main === module) {
  (async () => {
    const fs = require('fs'); // eslint-disable-line global-require
    const args = process.argv.slice(2);
    const idx = args.indexOf('--panelIds');
    if (idx < 0 || !args[idx + 1]) {
      console.error('kullanım: node src/webz-v2/anahtarli-set-denetimi.js --panelIds <id,id,...> [--rapor <yol>]');
      process.exit(2);
      return;
    }
    const panelIdler = args[idx + 1].split(',').map((s) => s.trim()).filter(Boolean);
    const raporIdx = args.indexOf('--rapor');
    const raporYolu = raporIdx >= 0 ? args[raporIdx + 1] : null;
    try {
      const sonuclar = await tumSetleriDenetle(panelIdler, { log: (m) => console.log(m) });
      const rapor = raporYaz(sonuclar);
      console.log(rapor);
      if (raporYolu) {
        fs.appendFileSync(raporYolu, `\n${rapor}\n`);
        console.log(`rapora eklendi: ${raporYolu}`);
      }
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  })();
}
