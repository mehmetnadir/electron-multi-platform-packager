#!/usr/bin/env node
'use strict';
/**
 * MERKEZİ MOTOR BEKÇİSİ (21.10) — paket özetlerindeki motor, MERKEZ kanonikle aynı mı?
 *
 * NEDEN (ölçüldü 21.10): `pipeline_platform_summaries`'te Windows 42/42 satır
 * `motor_sha12 = 03e8af70a0f3` (2026.9.12) + `motor_durum = guncel`. Kasa kendi bayat
 * `kanonik.json`'una göre "güncel" diyordu; merkez kanonik 85504b3ce229. Makinenin kendi
 * kıyası yetmez: karar Mac'teki MERKEZ `~/.empp-agent/motor/kanonik.json`'dan çıkar.
 *
 * Karar (satır başına, saf): motor_sha12 = merkez → `guncel` · farklı → `eski` · NULL/biçimsiz →
 * dokunulmaz (bilinmiyor; önceki değer başka pakete atfedilmez). Yalnız DEĞİŞEN satır yazılır.
 * Bekçi YALNIZ kendi iki durumunu (`guncel`, `eski`) işler: `karisik`, `hata`, `bilinmiyor`,
 * `motor-yok`, NULL üreticinin kararıdır, dokunulmaz (inceleme E1: bunlar yeşile dönüp
 * otomatik yayını açıyordu).
 * Merkez kanonik doğrulanamazsa (json + motor + eşlik sha12) HİÇBİR şey yazılmaz, çıkış 2.
 *
 * Kullanım: node tools/motor-bekcisi/motor-bekcisi.js [--uygula] [--json]
 *   --uygula  değişen satırlara UPDATE (yoksa yalnız rapor — kuru)
 * Ortam: EMPP_MOTOR_KANONIK (merkez kanonik.json) · MOTOR_BEKCI_SQL (SQL koşucusu; varsayılan
 *   `ssh srv21 pipeline-sql`, sorgu stdin'den değil tek argümandan; çıktı TSV, ilk satır başlık).
 * Çıkış: 0 eski yok · 1 eski var · 2 ölçülemedi ya da yazılamadı (kanonik/DB). Silme yok.
 */
const { execFileSync } = require('child_process');
const M = require('../../src/packaging/motor-surumu');

const SHA12 = /^[0-9a-f]{12}$/;
/** Bekçinin yazabildiği / üzerine yazabildiği durumlar (E1). Ötekiler üreticinindir. */
const KENDI = new Set(['guncel', 'eski']);
const OKU_SQL = 'SELECT id, book_id, platform, motor_sha12, motor_durum FROM pipeline_platform_summaries '
  + "WHERE deleted_at IS NULL AND status = 'completed' AND motor_sha12 IS NOT NULL";

/** TSV (ilk satır başlık) → nesne listesi. `NULL` → null. */
function tsvAyristir(metin) {
  const satirlar = String(metin || '').split('\n').map((s) => s.replace(/\r$/, '')).filter(Boolean);
  if (!satirlar.length) return [];
  const baslik = satirlar[0].split('\t');
  return satirlar.slice(1).map((s) => {
    const h = s.split('\t');
    const o = {};
    baslik.forEach((b, i) => { o[b] = h[i] === undefined || h[i] === 'NULL' ? null : h[i]; });
    return o;
  });
}

/**
 * Saf karar. @param {Array<{id,book_id,platform,motor_sha12,motor_durum}>} satirlar
 * @param {string} merkezSha12
 * @returns {{guncelle: Array<{id:number, durum:string, sha12:string}>, ozet: Object<string,
 *   {eski:number, guncel:number, bilinmiyor:number, eskiOrnek:string[], eskiSha:string[]}>}}
 */
function kararVer(satirlar, merkezSha12) {
  if (!SHA12.test(String(merkezSha12 || ''))) throw new Error(`merkez sha12 geçersiz: ${merkezSha12}`);
  const guncelle = [];
  const ozet = {};
  for (const s of satirlar || []) {
    const p = String((s && s.platform) || '?');
    const o = ozet[p] || (ozet[p] = { eski: 0, guncel: 0, bilinmiyor: 0, eskiOrnek: [], eskiSha: [] });
    const id = Number(s && s.id);
    const sha = s && typeof s.motor_sha12 === 'string' ? s.motor_sha12.trim() : '';
    if (!Number.isSafeInteger(id) || id <= 0 || !SHA12.test(sha)) { o.bilinmiyor++; continue; }
    if (!KENDI.has(s.motor_durum)) { o.bilinmiyor++; continue; }
    const durum = sha === merkezSha12 ? 'guncel' : 'eski';
    o[durum]++;
    if (durum === 'eski') {
      if (o.eskiOrnek.length < 5) o.eskiOrnek.push(String(s.book_id));
      if (!o.eskiSha.includes(sha)) o.eskiSha.push(sha);
    }
    if (s.motor_durum !== durum) guncelle.push({ id, durum, sha12: sha });
  }
  return { guncelle, ozet };
}

/** UPDATE cümleleri — kimlik + sha12 + durum korumalı (arada yeniden üretilen ya da üreticinin
 * başka duruma çektiği satır ezilmez). */
function guncellemeSql(guncelle) {
  const out = [];
  for (const durum of ['eski', 'guncel']) {
    const grup = new Map();
    for (const g of guncelle) {
      if (g.durum !== durum || !Number.isSafeInteger(g.id) || !SHA12.test(g.sha12)) continue;
      if (!grup.has(g.sha12)) grup.set(g.sha12, []);
      grup.get(g.sha12).push(g.id);
    }
    for (const [sha, idler] of grup) {
      out.push(`UPDATE pipeline_platform_summaries SET motor_durum = '${durum}' `
        + `WHERE id IN (${idler.join(',')}) AND motor_sha12 = '${sha}' AND motor_durum IN ('guncel', 'eski')`);
    }
  }
  return out;
}

/** Hata → tek satır: koşucunun stderr'i varsa o ("Command failed: …" + bütün SQL değil). */
function hataSatiri(e) {
  const err = e && e.stderr ? String(e.stderr).trim() : '';
  return String(err || (e && e.message) || e).split('\n')[0];
}

function sqlKos(sorgu, env = process.env) {
  const k = (env.MOTOR_BEKCI_SQL || 'ssh -o BatchMode=yes -o ConnectTimeout=15 srv21 pipeline-sql')
    .split(' ').filter(Boolean);
  const arg = k[0] === 'ssh' ? [...k.slice(1), JSON.stringify(sorgu)] : [...k.slice(1), sorgu];
  return execFileSync(k[0], arg, { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 120000 });
}

function calistir(argv, { env = process.env, sql = sqlKos } = {}) {
  const uygula = argv.includes('--uygula');
  const kanonik = M.kanonikDogrulaEsz(env.EMPP_MOTOR_KANONIK || M.KANONIK_YOLU_VARSAYILAN);
  if (!kanonik) return { cikis: 2, sonuc: { hata: 'merkez kanonik doğrulanamadı — hiçbir şey yazılmadı' } };
  let satirlar;
  try {
    satirlar = tsvAyristir(sql(OKU_SQL, env));
  } catch (e) {
    return { cikis: 2, sonuc: { hata: `DB okunamadı: ${hataSatiri(e)}` } };
  }
  const { guncelle, ozet } = kararVer(satirlar, kanonik.sha12);
  const cumleler = guncellemeSql(guncelle);
  // Yazım hatası = ölçüm hatası (O2): çıkış 2, sarmalayıcının RC=2 dalı alarm verir.
  let yazilan = 0;
  if (uygula) {
    try {
      for (const c of cumleler) { sql(c, env); yazilan++; }
    } catch (e) {
      return { cikis: 2, sonuc: { hata: `DB yazılamadı (${yazilan}/${cumleler.length} cümle yazıldı): `
        + hataSatiri(e), merkez: { sha12: kanonik.sha12, surum: kanonik.surum } } };
    }
  }
  const eskiToplam = Object.values(ozet).reduce((t, o) => t + o.eski, 0);
  return {
    cikis: eskiToplam > 0 ? 1 : 0,
    sonuc: { merkez: { sha12: kanonik.sha12, surum: kanonik.surum }, uygulandi: uygula,
      degisen: guncelle.length, eskiToplam, ozet },
  };
}

if (require.main === module) {
  const r = calistir(process.argv.slice(2));
  if (process.argv.includes('--json')) process.stdout.write(`${JSON.stringify(r.sonuc)}\n`);
  else {
    const s = r.sonuc;
    if (s.hata) console.log(`motor-bekçisi: ${s.hata}`);
    else {
      console.log(`motor-bekçisi: merkez ${s.merkez.sha12} (${s.merkez.surum}) · eski ${s.eskiToplam} · `
        + `değişen ${s.degisen}${s.uygulandi ? ' (yazıldı)' : ' (kuru)'}`);
      for (const [p, o] of Object.entries(s.ozet)) {
        console.log(`  ${p}: eski ${o.eski} guncel ${o.guncel} bilinmiyor ${o.bilinmiyor}`
          + (o.eski ? ` — ${o.eskiSha.join(',')} · ör. ${o.eskiOrnek.join(',')}` : ''));
      }
    }
  }
  process.exit(r.cikis);
}

module.exports = { OKU_SQL, tsvAyristir, kararVer, guncellemeSql, calistir };
