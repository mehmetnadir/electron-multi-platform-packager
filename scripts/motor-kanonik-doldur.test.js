'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { surumUret, kanonikKur } = require('./motor-kanonik-doldur');

const T = new Date(2026, 8, 12, 19, 57);

test('surumUret: ilk derleme tarih sürümü alır', () => {
  assert.equal(surumUret(T, 'aaaaaaaaaaaa', null), '2026.9.12');
});

test('surumUret: aynı sha tekrar yazılırsa sürüm DEĞİŞMEZ (idempotent)', () => {
  const onceki = { sha12: 'aaaaaaaaaaaa', surum: '2026.9.12', surumler: {} };
  assert.equal(surumUret(new Date(2026, 8, 30), 'aaaaaaaaaaaa', onceki), '2026.9.12');
});

test('surumUret: aynı gün farklı sha → .N eki (kıyas yönü korunur)', () => {
  const onceki = { sha12: 'aaaaaaaaaaaa', surum: '2026.9.12', surumler: {} };
  assert.equal(surumUret(T, 'bbbbbbbbbbbb', onceki), '2026.9.12.1');
});

test('kanonikKur: önceki kanonik surumler haritasına eklenir', () => {
  const onceki = { sha12: 'aaaaaaaaaaaa', surum: '2026.9.12', surumler: { cccccccccccc: '2026.9.1' } };
  const g = kanonikKur({ sha12: 'bbbbbbbbbbbb', boyut: 1, surum: '2026.9.24', kaynak: 'x', onceki, zaman: 'z' });
  assert.deepEqual(g.surumler, {
    cccccccccccc: '2026.9.1', aaaaaaaaaaaa: '2026.9.12', bbbbbbbbbbbb: '2026.9.24',
  });
  assert.equal(g.sha12, 'bbbbbbbbbbbb');
});

// ---------------------------------------------------------------------------
// KANCALI KAYNAK + EŞLİK (21.10): doldurucu canlı kancalı 43e23'ü ve eşliğini doğrulayıp yazar.
// ---------------------------------------------------------------------------
const path = require('path');
const os = require('os');
const fs = require('fs-extra');
const M = require('../src/packaging/motor-surumu');
const { surumSec, ana } = require('./motor-kanonik-doldur');

const ESLIK_AD = M.ESLIK_AD_VARSAYILAN;
// node --check geçen, sağlamlık simgelerini taşıyan sahte motorlar.
const TABAN = 'var s="createKeyboardWriteActivity kbwrite completionAction regions answerKeysVisible";';
const KANCALI = `${TABAN}\n;var __q8h=1,m="${ESLIK_AD}";\n`;
const ESLIK = 'var katman=1;\n';

async function alan() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'motor-doldur-test-'));
  const kaynakDizin = path.join(tmp, 'kaynak');
  await fs.ensureDir(kaynakDizin);
  return { tmp, kaynakDizin, hedef: path.join(tmp, 'hedef') };
}

test('surumSec: elle sürüm; geçersiz, çelişen, başka motora ait ve geriye giden sürüm REDDEDİLİR', () => {
  const T2 = new Date(2026, 9, 21);
  const onceki = { sha12: 'aaaaaaaaaaaa', surum: '2026.10.10', surumler: { aaaaaaaaaaaa: '2026.10.10' } };
  assert.equal(surumSec({ elle: '2026.10.21', tarih: T2, sha12: 'bbbbbbbbbbbb', onceki }), '2026.10.21');
  assert.equal(surumSec({ elle: null, tarih: T2, sha12: 'bbbbbbbbbbbb', onceki }), '2026.10.21', 'derleme tarihi kuralı');
  assert.throws(() => surumSec({ elle: 'x.y', tarih: T2, sha12: 'bbbbbbbbbbbb', onceki }), /geçersiz/);
  assert.throws(() => surumSec({ elle: '2026.10.10', tarih: T2, sha12: 'bbbbbbbbbbbb', onceki }), /başka bir motora/);
  assert.throws(() => surumSec({ elle: '2026.10.5', tarih: T2, sha12: 'bbbbbbbbbbbb', onceki }), /yüksek değil/);
  assert.throws(() => surumSec({ elle: '2026.10.21', tarih: T2, sha12: 'aaaaaaaaaaaa', onceki }), /çelişir/);
  // bayat dosya (eski mtime) yeni kanonik olamaz
  assert.throws(() => surumSec({ elle: null, tarih: new Date(2026, 8, 1), sha12: 'cccccccccccc', onceki }), /yüksek değil/);
  // aynı sha tekrar: idempotent, geriye gitme sınaması uygulanmaz
  assert.equal(surumSec({ elle: null, tarih: T2, sha12: 'aaaaaaaaaaaa', onceki }), '2026.10.10');
});

test('kanonikKur: eslik yalnız doluysa yazılır; eski sha12 haritada kalır', () => {
  const onceki = { sha12: 'aaaaaaaaaaaa', surum: '2026.10.10', surumler: {} };
  const e = [{ ad: ESLIK_AD, sha12: 'eeeeeeeeeeee', boyut: 5 }];
  const g = kanonikKur({ sha12: 'bbbbbbbbbbbb', boyut: 1, surum: '2026.10.21', surumKaynagi: 'elle',
    kaynak: 'x', onceki, zaman: 'z', eslik: e });
  assert.deepEqual(g.eslik, e);
  assert.equal(g.surumKaynagi, 'elle');
  assert.equal(g.surumler.aaaaaaaaaaaa, '2026.10.10');
  assert.equal('eslik' in kanonikKur({ sha12: 'b', boyut: 1, surum: '2026.10.21', kaynak: 'x', onceki, zaman: 'z',
    eslik: [] }), false);
});

test('ana: KANCASIZ kaynak eşliksiz yazılır (eski davranış), kanonik yüklenir', async () => {
  const a = await alan();
  try {
    const k = path.join(a.kaynakDizin, M.MOTOR_DOSYA_ADI);
    await fs.writeFile(k, TABAN);
    const govde = ana(['--kaynak', k, '--hedef', a.hedef, '--surum', '2026.10.10']);
    assert.equal('eslik' in govde, false);
    const y = await M.kanonikYukle(path.join(a.hedef, 'kanonik.json'));
    assert.equal(y.kancali, false);
    assert.deepEqual(y.eslikDosyalar, []);
    assert.deepEqual((await fs.readdir(a.hedef)).sort(), ['43e23fce2b7009474555a77.js', 'kanonik.json'],
      'geçici dosya kalmadı');
  } finally { await fs.remove(a.tmp); }
});

test('ana: KANCALI kaynak + yandaki eşlik → eşlik doğrulanıp kanonik.json\'a yazılır; kanonikYukle geçer', async () => {
  const a = await alan();
  try {
    const k = path.join(a.kaynakDizin, M.MOTOR_DOSYA_ADI);
    await fs.writeFile(k, KANCALI);
    await fs.writeFile(path.join(a.kaynakDizin, ESLIK_AD), ESLIK);
    const govde = ana(['--kaynak', k, '--hedef', a.hedef, '--surum', '2026.10.21']);
    assert.deepEqual(govde.eslik, [{ ad: ESLIK_AD, sha12: M.sha12Hesapla(ESLIK), boyut: ESLIK.length }]);
    const y = await M.kanonikYukle(path.join(a.hedef, 'kanonik.json'));
    assert.equal(y.kancali, true);
    assert.equal(y.surum, '2026.10.21');
    assert.equal(await fs.readFile(path.join(a.hedef, ESLIK_AD), 'utf8'), ESLIK);
  } finally { await fs.remove(a.tmp); }
});

test('ana: KANCALI kaynak eşliksiz → HATA, hedefe hiçbir şey yazılmaz', async () => {
  const a = await alan();
  try {
    const k = path.join(a.kaynakDizin, M.MOTOR_DOSYA_ADI);
    await fs.writeFile(k, KANCALI);
    assert.throws(() => ana(['--kaynak', k, '--hedef', a.hedef, '--surum', '2026.10.21']), /eşlik dosyası bulunamadı/);
    assert.equal(await fs.pathExists(a.hedef), false);
  } finally { await fs.remove(a.tmp); }
});

test('ana: KANCASIZ kaynağa eşlik verilemez; kancalı kaynak eşlik adını anmıyorsa / eşlik bozuksa reddedilir', async () => {
  const a = await alan();
  try {
    const k = path.join(a.kaynakDizin, M.MOTOR_DOSYA_ADI);
    const e = path.join(a.kaynakDizin, ESLIK_AD);
    await fs.writeFile(e, ESLIK);
    await fs.writeFile(k, TABAN);
    assert.throws(() => ana(['--kaynak', k, '--eslik', e, '--hedef', a.hedef]), /kancasız/);
    await fs.writeFile(k, KANCALI);
    await fs.writeFile(e, 'bu geçerli js değil (((');
    assert.throws(() => ana(['--kaynak', k, '--eslik', e, '--hedef', a.hedef, '--surum', '2026.10.21']));
    await fs.writeFile(e, '');
    assert.throws(() => ana(['--kaynak', k, '--eslik', e, '--hedef', a.hedef, '--surum', '2026.10.21']), /boş/);
    assert.equal(await fs.pathExists(a.hedef), false, 'hiçbir red hedefe yazmadı');
  } finally { await fs.remove(a.tmp); }
});

test('ana: --kaynak-url indirir, eşlik adresini AYNI klasörden türetir (curl yerine enjekte)', async () => {
  const a = await alan();
  try {
    const cagrilar = [];
    const indir = (url, hedef) => {
      cagrilar.push(url);
      fs.writeFileSync(hedef, url.endsWith(ESLIK_AD) ? ESLIK : KANCALI);
    };
    const url = `https://ornek.test/WebZKitap/${M.MOTOR_DOSYA_ADI}`;
    const govde = ana(['--kaynak-url', url, '--hedef', a.hedef, '--surum', '2026.10.21'], { indir });
    assert.deepEqual(cagrilar, [url, `https://ornek.test/WebZKitap/${ESLIK_AD}`]);
    assert.equal(govde.kaynak, url);
    assert.equal((await M.kanonikYukle(path.join(a.hedef, 'kanonik.json'))).kancali, true);
    assert.throws(() => ana(['--kaynak-url', 'http://acik.test/x.js', '--hedef', a.hedef], { indir: undefined }), /https/);
  } finally { await fs.remove(a.tmp); }
});

test('ana: geriye giden yeni kanonik YAZILMAZ — mevcut kanonik ve dosyalar aynen kalır', async () => {
  const a = await alan();
  try {
    const k = path.join(a.kaynakDizin, M.MOTOR_DOSYA_ADI);
    await fs.writeFile(k, KANCALI);
    await fs.writeFile(path.join(a.kaynakDizin, ESLIK_AD), ESLIK);
    ana(['--kaynak', k, '--hedef', a.hedef, '--surum', '2026.10.21']);
    const once = await fs.readFile(path.join(a.hedef, 'kanonik.json'), 'utf8');
    await fs.writeFile(k, `${TABAN}\n// baska`);
    assert.throws(() => ana(['--kaynak', k, '--hedef', a.hedef, '--surum', '2026.10.10']), /yüksek değil/);
    assert.equal(await fs.readFile(path.join(a.hedef, 'kanonik.json'), 'utf8'), once);
    assert.equal((await M.kanonikYukle(path.join(a.hedef, 'kanonik.json'))).kancali, true);
  } finally { await fs.remove(a.tmp); }
});
