'use strict';

/**
 * webz-kv.js — TÜMÜ sahte okuyucularla (tekGetir/listele/topluGetir enjekte edilir). Ağa/wrangler
 * CLI'ye HİÇ istek GİTMEZ.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const KV = require('./webz-kv');

const KAYIT_5540 = {
  type: 'webz-set', shortCode: '5cnam', setTitle: 'English Up 6 Set', bookId: '45540',
  isPublished: true, useNewProxy: true,
  books: {
    book1: { assetId: '5907', title: 'EU6 Student Book' },
    book2: { assetId: '5909', title: 'EU6 Workbook' },
  },
};

// ─── scIleGetir ──────────────────────────────────────────────────────────────────────────────

test('scIleGetir: kayıt varsa {sc, kayit} döner', async () => {
  const tekGetir = async (anahtar) => (anahtar === 'page:5cnam' ? JSON.stringify(KAYIT_5540) : null);
  const sonuc = await KV.scIleGetir('5cnam', { tekGetir });
  assert.equal(sonuc.sc, '5cnam');
  assert.equal(sonuc.kayit.setTitle, 'English Up 6 Set');
});

test('scIleGetir: anahtar yoksa null döner (tam indirme/hata değil)', async () => {
  const tekGetir = async () => null;
  const sonuc = await KV.scIleGetir('yok-boyle-bir-sc', { tekGetir });
  assert.equal(sonuc, null);
});

test('scIleGetir: değer JSON değilse anlaşılır hata verir', async () => {
  const tekGetir = async () => 'bu-json-degil{{{';
  await assert.rejects(() => KV.scIleGetir('bozuk', { tekGetir }), /JSON değil/);
});

// ─── panelIdIleBul ───────────────────────────────────────────────────────────────────────────

test('panelIdIleBul: bookId eşleşen kaydı TÜM page: kayıtları arasından bulur', async () => {
  const listele = async () => ['page:5cnam', 'page:xeaah'];
  const topluGetir = async (anahtarlar) => {
    assert.deepEqual(anahtarlar, ['page:5cnam', 'page:xeaah']);
    return {
      'page:5cnam': JSON.stringify(KAYIT_5540),
      'page:xeaah': JSON.stringify({ ...KAYIT_5540, bookId: '11811', setTitle: 'Super Monsters 4 Set' }),
    };
  };
  const sonuc = await KV.panelIdIleBul(45540, { listele, topluGetir });
  assert.equal(sonuc.sc, '5cnam');
  assert.equal(sonuc.kayit.setTitle, 'English Up 6 Set');
});

test('panelIdIleBul: sayı/string tip farkı sorun yaratmaz (bookId string, panelId number)', async () => {
  const listele = async () => ['page:5cnam'];
  const topluGetir = async () => ({ 'page:5cnam': JSON.stringify(KAYIT_5540) });
  const sonuc = await KV.panelIdIleBul(45540, { listele, topluGetir });
  assert.ok(sonuc);
});

test('panelIdIleBul: eşleşme yoksa null döner', async () => {
  const listele = async () => ['page:5cnam'];
  const topluGetir = async () => ({ 'page:5cnam': JSON.stringify(KAYIT_5540) });
  const sonuc = await KV.panelIdIleBul(99999999, { listele, topluGetir });
  assert.equal(sonuc, null);
});

test('panelIdIleBul: hiç anahtar yoksa (boş liste) topluGetir HİÇ ÇAĞRILMAZ, null döner', async () => {
  const listele = async () => [];
  let cagrildi = false;
  const topluGetir = async () => { cagrildi = true; return {}; };
  const sonuc = await KV.panelIdIleBul(45540, { listele, topluGetir });
  assert.equal(sonuc, null);
  assert.equal(cagrildi, false);
});

test('panelIdIleBul: bozuk bir kayıt (JSON değil) sessizce atlanır, diğerleri taranmaya devam eder', async () => {
  const listele = async () => ['page:bozuk', 'page:5cnam'];
  const topluGetir = async () => ({ 'page:bozuk': '{{{degil', 'page:5cnam': JSON.stringify(KAYIT_5540) });
  const sonuc = await KV.panelIdIleBul(45540, { listele, topluGetir });
  assert.equal(sonuc.sc, '5cnam');
});

// ─── kitaplariCoz (SAF) ──────────────────────────────────────────────────────────────────────

test('kitaplariCoz: books map\'ini {kitap,id,baslik} listesine çevirir', () => {
  const liste = KV.kitaplariCoz(KAYIT_5540);
  assert.deepEqual(liste.sort((a, b) => a.kitap.localeCompare(b.kitap)), [
    { kitap: 'book1', id: '5907', baslik: 'EU6 Student Book' },
    { kitap: 'book2', id: '5909', baslik: 'EU6 Workbook' },
  ]);
});

test('kitaplariCoz: kayıt yoksa/books yoksa boş liste döner (çökmez)', () => {
  assert.deepEqual(KV.kitaplariCoz(null), []);
  assert.deepEqual(KV.kitaplariCoz({}), []);
  assert.deepEqual(KV.kitaplariCoz({ books: null }), []);
});
