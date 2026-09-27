'use strict';

/**
 * UZAK ZIP MERKEZİ DİZİNİ — bir ZIP URL'sinin girdi listesini (ad/CRC/boyut) İNDİRMEDEN okur.
 * (2026-09-27, koordinatör talimatı — 13+ setin ~48 alt kitabını tam indirmeden denetlemek için;
 * memory `zkitapzip-delta-zkitapziph-duz.md`de bu yolla ölçüldüğü not düşülmüştü, betiği YOKTU.)
 *
 * NASIL: ZIP biçiminde girdi ADLARI dosyanın SONUNDAKİ "merkezi dizin"de (End Of Central
 * Directory → Central Directory) durur; veri baytları hiç okunmadan yalnız bu kuyruk kısmı HTTP
 * Range ile çekilerek TÜM girdi listesi (ad/CRC/boyut/yöntem) elde edilir — 90-400 MB'lık bir
 * ZKitapZipH zip'i için tipik olarak birkaç on-yüz KB'lık toplam transfer (2 Range GET + 1 HEAD).
 *
 * NEDEN AYRI YAZILDI (icerik-merdiven.js'in `zipDizini`'sinin KOPYASI DEĞİL, PARALELİ): EOCD/
 * Zip64/merkezi-dizin-girdisi biçimi ZIP DOSYA FORMATI SABİTİDİR (iş mantığı değil) — burada
 * AYNI biçim ayrıştırılıyor ama I/O kaynağı temelden farklı: `zipDizini` SENKRON yerel `fs` fd
 * okur, bu modül ASENKRON HTTP Range okur. Aynı fonksiyonu iki I/O modeline zorlamak (sync/async
 * karışımı, yerel dosya tanıtıcısı kavramının uzak istekle değişmesi) daha riskli olurdu —
 * `icerik-merdiven.js`e DOKUNULMADI. SONUÇ üzerinde çalışan fonksiyonlar (`altAgacSayilari`)
 * AYNEN ithal edilir (bkz. `dusus-denetimi.js`).
 *
 * SUNUCU TUZAĞI (ölçüldü 27.09, akillitahta.ydspublishing.com/ARR — Cloudflare arkasında IIS):
 * `HEAD` isteğine `Range` başlığı eklenirse SUNUCU HER ZAMAN 416 döner (bozuk/tutarsız davranış
 * — `content-range: bytes * / 0` (yıldız-eğik çizgi-sıfır), gerçek boyutla İLGİSİZ). Toplam
 * boyut bu yüzden DÜZ `HEAD`
 * (Range'siz) ile alınır; parça `GET` + `Range` ile (bu YOLDA 206 + doğru `content-range`
 * ÇALIŞIYOR, doğrulandı). Sunucu 206 DÖNMEZSE (Range yok sayılıp tam gövde 200 ile gelirdi)
 * gövde OKUNMADAN KESİLİR (`ReadableStream.cancel()`) — "tam indirme YOK" kuralı burada canlı;
 * hiçbir koşulda sessizce tam dosyaya düşülmez.
 */

const EOCD_IMZA = 0x06054b50;
const CD_IMZA = 0x02014b50;
const ZIP64_EOCD_BULUCU_IMZA = 0x07064b50;
const ZIP64_EOCD_IMZA = 0x06064b50;
const MAX_KUYRUK = 22 + 65535 + 20; // EOCD sabit + azami yorum + zip64 bulucu

/** Gerçek ağ: HEAD (boyut) / GET+Range (parça). SAF DEĞİL. */
async function varsayilanUzakGetir(url, { yontem = 'GET', araligi } = {}) {
  const basliklar = araligi ? { Range: araligi } : {};
  const r = await fetch(url, {
    method: yontem, headers: basliklar, signal: AbortSignal.timeout(30000),
  });
  const cevapBasliklari = {};
  r.headers.forEach((v, k) => { cevapBasliklari[k.toLowerCase()] = v; });
  if (yontem === 'HEAD') return { status: r.status, basliklar: cevapBasliklari, govde: null };
  if (araligi && r.status !== 206) {
    // Range yok sayılıp tam gövde geliyor olabilir — OKUMADAN kes (tam indirme YOK kuralı).
    if (r.body && typeof r.body.cancel === 'function') { await r.body.cancel().catch(() => {}); }
    return { status: r.status, basliklar: cevapBasliklari, govde: null };
  }
  const govde = Buffer.from(await r.arrayBuffer());
  return { status: r.status, basliklar: cevapBasliklari, govde };
}

/** Toplam dosya boyutu — düz HEAD (Range YOK; bu sunucuda HEAD+Range 416 veriyor). */
async function uzakBoyutOgren(url, { getir }) {
  const r = await getir(url, { yontem: 'HEAD' });
  if (r.status !== 200) throw new Error(`HEAD ${r.status}: ${url}`);
  const boyut = Number(r.basliklar && r.basliklar['content-length']);
  if (!Number.isFinite(boyut) || boyut <= 0) throw new Error(`content-length okunamadı: ${url}`);
  return boyut;
}

/** `[start, start+uzunluk)` aralığını GET+Range ile okur. 206 dönmezse ya da boyut tutmazsa FIRLATIR. */
async function araligiOku(url, start, uzunluk, { getir }) {
  const end = start + uzunluk - 1;
  const r = await getir(url, { yontem: 'GET', araligi: `bytes=${start}-${end}` });
  if (r.status !== 206) {
    throw new Error(`Range desteklenmiyor (HTTP ${r.status}, beklenen 206) — tam indirme YAPILMADI: ${url}`);
  }
  if (!r.govde || r.govde.length !== uzunluk) {
    throw new Error(`Range boyutu tutmuyor (istenen ${uzunluk}, gelen ${r.govde ? r.govde.length : 0}): ${url}`);
  }
  return r.govde;
}

/**
 * EOCD'yi (gerekirse Zip64 bulucusunu) çözer — kuyruk aralığı + (varsa) tek bir ek 56 baytlık
 * Zip64 kaydı okunarak. `icerik-merdiven.js` `zipDizini`nin EOCD/Zip64 arama mantığıyla BİREBİR
 * aynı sabitler/ofsetler (ZIP biçimi) — I/O kaynağı Range GET.
 * @returns {Promise<{adet: number, cdBoy: number, cdOfs: number}>}
 */
async function eocdCoz(url, boyut, { getir }) {
  const kuyrukBoy = Math.min(boyut, MAX_KUYRUK);
  const kuyruk = await araligiOku(url, boyut - kuyrukBoy, kuyrukBoy, { getir });
  let e = -1;
  for (let i = kuyrukBoy - 22; i >= 0; i--) {
    if (kuyruk.readUInt32LE(i) === EOCD_IMZA) { e = i; break; }
  }
  if (e < 0) throw new Error(`zip değil (merkez dizin sonu yok): ${url}`);
  let adet = kuyruk.readUInt16LE(e + 10);
  let cdBoy = kuyruk.readUInt32LE(e + 12);
  let cdOfs = kuyruk.readUInt32LE(e + 16);
  if (adet === 0xffff || cdBoy === 0xffffffff || cdOfs === 0xffffffff) {
    const l = e - 20;
    if (l < 0 || kuyruk.readUInt32LE(l) !== ZIP64_EOCD_BULUCU_IMZA) throw new Error(`zip64 bulucusu yok: ${url}`);
    const zip64Ofs = Number(kuyruk.readBigUInt64LE(l + 8));
    const z = await araligiOku(url, zip64Ofs, 56, { getir });
    if (z.readUInt32LE(0) !== ZIP64_EOCD_IMZA) throw new Error(`zip64 dizin sonu yok: ${url}`);
    adet = Number(z.readBigUInt64LE(32));
    cdBoy = Number(z.readBigUInt64LE(40));
    cdOfs = Number(z.readBigUInt64LE(48));
  }
  return { adet, cdBoy, cdOfs };
}

/**
 * Merkezi dizin baytlarını `Map<ad, {ad,crc,boyut,sikisik,yontem,bayrak,yerelOfs,dizin}>`'a
 * çevirir — `icerik-merdiven.js` `zipDizini`nin girdi-ayrıştırma döngüsüyle BİREBİR aynı (ZIP
 * biçimi sabiti). SAF (yalnız bellekteki buffer'ı okur, I/O YOK).
 * @param {Buffer} cd
 * @param {number} adet
 */
function cdAyristir(cd, adet) {
  const girdiler = new Map();
  let p = 0;
  for (let k = 0; k < adet; k++) {
    if (cd.readUInt32LE(p) !== CD_IMZA) throw new Error('zip merkez dizini bozuk');
    const bayrak = cd.readUInt16LE(p + 8);
    const yontem = cd.readUInt16LE(p + 10);
    const crc = cd.readUInt32LE(p + 16);
    let sikisik = cd.readUInt32LE(p + 20);
    let acik = cd.readUInt32LE(p + 24);
    const adBoy = cd.readUInt16LE(p + 28);
    const ekBoy = cd.readUInt16LE(p + 30);
    const yorumBoy = cd.readUInt16LE(p + 32);
    let yerelOfs = cd.readUInt32LE(p + 42);
    const ad = cd.subarray(p + 46, p + 46 + adBoy).toString('utf8');
    if (acik === 0xffffffff || sikisik === 0xffffffff || yerelOfs === 0xffffffff) {
      let q = p + 46 + adBoy;
      const son = q + ekBoy;
      while (q + 4 <= son) {
        const id = cd.readUInt16LE(q);
        const n = cd.readUInt16LE(q + 2);
        if (id === 0x0001) {
          let r = q + 4;
          if (acik === 0xffffffff) { acik = Number(cd.readBigUInt64LE(r)); r += 8; }
          if (sikisik === 0xffffffff) { sikisik = Number(cd.readBigUInt64LE(r)); r += 8; }
          if (yerelOfs === 0xffffffff) { yerelOfs = Number(cd.readBigUInt64LE(r)); r += 8; }
        }
        q += 4 + n;
      }
    }
    girdiler.set(ad, {
      ad, crc, boyut: acik, sikisik, yontem, bayrak, yerelOfs, dizin: ad.endsWith('/'),
    });
    p += 46 + adBoy + ekBoy + yorumBoy;
  }
  return girdiler;
}

/**
 * Bir ZIP URL'sinin TAM girdi dizinini (ad→{crc,boyut,...}) İNDİRMEDEN döner. 2 Range GET
 * (kuyruk + merkezi dizin) + 1 HEAD (boyut) — veri bölümüne HİÇ dokunulmaz.
 * @param {string} url
 * @param {{getir?: Function}} [o]
 * @returns {Promise<Map<string, object>>}
 */
async function uzakZipDizini(url, { getir = varsayilanUzakGetir } = {}) {
  const boyut = await uzakBoyutOgren(url, { getir });
  const { adet, cdBoy, cdOfs } = await eocdCoz(url, boyut, { getir });
  const cd = await araligiOku(url, cdOfs, cdBoy, { getir });
  return cdAyristir(cd, adet);
}

module.exports = {
  varsayilanUzakGetir,
  uzakBoyutOgren,
  araligiOku,
  eocdCoz,
  cdAyristir,
  uzakZipDizini,
};
