'use strict';
// MERKEZİ MOTOR BEKÇİSİ (21.10) — kasa kendi bayat kanoniğine göre "guncel" diyordu (Windows 42/42
// 03e8af70a0f3). Karar merkezden çıkar; canlı DB'ye istek GİTMEZ (SQL koşucusu sahte).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const B = require('./motor-bekcisi');

const MERKEZ = '85504b3ce229';
const ESKI = '03e8af70a0f3';
const KOK = path.join(__dirname, '..', '..');

/** Doğrulanabilir sahte merkez kanonik (kancasız motor → eşlik gerekmez). */
function sahteKanonik() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'motor-bekci-'));
  const motor = Buffer.from('/* sahte motor */ var a = 1;\n');
  const sha12 = crypto.createHash('sha256').update(motor).digest('hex').slice(0, 12);
  fs.writeFileSync(path.join(d, '43e23fce2b7009474555a77.js'), motor);
  fs.writeFileSync(path.join(d, 'kanonik.json'), JSON.stringify({ sha12, surum: '2026.10.21.3', boyut: motor.length }));
  return { d, yol: path.join(d, 'kanonik.json'), sha12 };
}

const tsv = (satirlar) => ['id\tbook_id\tplatform\tmotor_sha12\tmotor_durum',
  ...satirlar.map((s) => s.join('\t'))].join('\n');

test('kararVer: 03e8af70a0f3 satırı (kendi kanoniğine göre "guncel") → "eski" [GERİLEME]', () => {
  const r = B.kararVer([{ id: '7', book_id: '72378', platform: 'windows', motor_sha12: ESKI, motor_durum: 'guncel' }], MERKEZ);
  assert.deepEqual(r.guncelle, [{ id: 7, durum: 'eski', sha12: ESKI }]);
  assert.equal(r.ozet.windows.eski, 1);
  assert.deepEqual(r.ozet.windows.eskiSha, [ESKI]);
});

test('kararVer: merkezle aynı → guncel (zaten guncelse yazılmaz; eski işaretliyse düzelir)', () => {
  const r = B.kararVer([
    { id: '1', book_id: '1', platform: 'mac', motor_sha12: MERKEZ, motor_durum: 'guncel' },
    { id: '2', book_id: '2', platform: 'mac', motor_sha12: MERKEZ, motor_durum: 'eski' },
  ], MERKEZ);
  assert.deepEqual(r.guncelle, [{ id: 2, durum: 'guncel', sha12: MERKEZ }]);
  assert.equal(r.ozet.mac.guncel, 2);
  assert.equal(r.ozet.mac.eski, 0);
});

test('kararVer: NULL / biçimsiz sha / biçimsiz kimlik → dokunulmaz (bilinmiyor)', () => {
  const r = B.kararVer([
    { id: '3', book_id: '3', platform: 'pardus', motor_sha12: null, motor_durum: null },
    { id: '4', book_id: '4', platform: 'pardus', motor_sha12: 'XYZ', motor_durum: 'guncel' },
    { id: 'x', book_id: '5', platform: 'pardus', motor_sha12: ESKI, motor_durum: 'guncel' },
  ], MERKEZ);
  assert.deepEqual(r.guncelle, []);
  assert.equal(r.ozet.pardus.bilinmiyor, 3);
  assert.throws(() => B.kararVer([], 'kisa'), /merkez sha12 geçersiz/);
});

test('E1: üreticinin durumları (karisik/hata/bilinmiyor/motor-yok/NULL) işlenmez — merkezle aynı sha da yeşile dönmez [GERİLEME]', () => {
  const durumlar = ['karisik', 'hata', 'bilinmiyor', 'motor-yok', null];
  for (const sha of [MERKEZ, ESKI]) {
    const r = B.kararVer(durumlar.map((d, i) => ({ id: String(20 + i), book_id: String(i), platform: 'windows',
      motor_sha12: sha, motor_durum: d })), MERKEZ);
    assert.deepEqual(r.guncelle, [], `sha ${sha}`);
    assert.equal(r.ozet.windows.bilinmiyor, 5);
    assert.equal(r.ozet.windows.guncel + r.ozet.windows.eski, 0);
    assert.deepEqual(B.guncellemeSql(r.guncelle), []);
  }
});

test('guncellemeSql: sha12 korumalı, sha başına tek cümle; biçimsiz girdi SQL\'e girmez', () => {
  const c = B.guncellemeSql([
    { id: 1, durum: 'eski', sha12: ESKI }, { id: 2, durum: 'eski', sha12: ESKI },
    { id: 3, durum: 'guncel', sha12: MERKEZ }, { id: 4, durum: 'eski', sha12: "x' OR 1=1 --" },
  ]);
  assert.deepEqual(c, [
    `UPDATE pipeline_platform_summaries SET motor_durum = 'eski' WHERE id IN (1,2) AND motor_sha12 = '${ESKI}' AND motor_durum IN ('guncel', 'eski')`,
    `UPDATE pipeline_platform_summaries SET motor_durum = 'guncel' WHERE id IN (3) AND motor_sha12 = '${MERKEZ}' AND motor_durum IN ('guncel', 'eski')`,
  ]);
});

test('D7: yalnız tamamlanmış (status=completed) silinmemiş satırlar okunur; okuma koşucuya bu SQL ile gider', () => {
  assert.match(B.OKU_SQL, /WHERE deleted_at IS NULL AND status = 'completed' AND motor_sha12 IS NOT NULL$/);
  const k = sahteKanonik();
  const okunan = [];
  B.calistir([], { env: { EMPP_MOTOR_KANONIK: k.yol }, sql: (q) => { okunan.push(q); return tsv([]); } });
  assert.deepEqual(okunan, [B.OKU_SQL]);
});

test('tsvAyristir: başlık + NULL', () => {
  assert.deepEqual(B.tsvAyristir('a\tb\n1\tNULL\n'), [{ a: '1', b: null }]);
  assert.deepEqual(B.tsvAyristir(''), []);
});

test('calistir: kuru → UPDATE yok, çıkış 1; --uygula → yalnız değişen satırlar yazılır', () => {
  const k = sahteKanonik();
  const env = { EMPP_MOTOR_KANONIK: k.yol };
  const satir = tsv([['10', '72378', 'windows', ESKI, 'guncel'], ['11', '45550', 'mac', k.sha12, 'guncel']]);
  const yazilan = [];
  const sql = (q) => { if (q.startsWith('UPDATE')) { yazilan.push(q); return ''; } return satir; };
  const kuru = B.calistir([], { env, sql });
  assert.equal(kuru.cikis, 1);
  assert.equal(kuru.sonuc.degisen, 1);
  assert.deepEqual(yazilan, []);
  const u = B.calistir(['--uygula'], { env, sql });
  assert.equal(u.cikis, 1);
  assert.deepEqual(yazilan, [`UPDATE pipeline_platform_summaries SET motor_durum = 'eski' WHERE id IN (10) AND motor_sha12 = '${ESKI}' AND motor_durum IN ('guncel', 'eski')`]);
});

test('calistir: merkez kanonik doğrulanamazsa (motor sha tutmuyor) DB\'ye HİÇ gidilmez, çıkış 2', () => {
  const k = sahteKanonik();
  fs.writeFileSync(path.join(k.d, '43e23fce2b7009474555a77.js'), 'bozuk');
  let cagri = 0;
  const r = B.calistir(['--uygula'], { env: { EMPP_MOTOR_KANONIK: k.yol }, sql: () => { cagri++; return ''; } });
  assert.equal(r.cikis, 2);
  assert.equal(cagri, 0);
  assert.match(r.sonuc.hata, /doğrulanamadı/);
});

test('calistir: DB okunamazsa çıkış 2, yazım yok', () => {
  const k = sahteKanonik();
  const r = B.calistir(['--uygula'], { env: { EMPP_MOTOR_KANONIK: k.yol }, sql: () => { throw new Error('ssh: timeout'); } });
  assert.equal(r.cikis, 2);
  assert.match(r.sonuc.hata, /DB okunamadı: ssh: timeout/);
});

test('O2: --uygula yazımı atarsa çıkış 2 + kaç cümle yazıldığı (yakalanmamış istisna yok)', () => {
  const k = sahteKanonik();
  const satir = tsv([['10', '72378', 'windows', ESKI, 'guncel'], ['11', '45550', 'mac', k.sha12, 'eski']]);
  let n = 0;
  const sql = (q) => { if (!q.startsWith('UPDATE')) return satir; if (++n === 2) throw new Error('ERROR 2013: Lost connection\nayrıntı'); return ''; };
  const r = B.calistir(['--uygula'], { env: { EMPP_MOTOR_KANONIK: k.yol }, sql });
  assert.equal(r.cikis, 2);
  assert.equal(r.sonuc.hata, 'DB yazılamadı (1/2 cümle yazıldı): ERROR 2013: Lost connection');
});

const ALARM = path.join(process.env.HOME || '', '.empp-agent', 'alarm-bildir.sh');
test('motor-bekcisi.sh: eski satır → UPDATE + ntfy "bekci" bildirimi', { skip: !fs.existsSync(ALARM) }, () => {
  const k = sahteKanonik();
  const d = k.d;
  const sqlLog = path.join(d, 'sql.log');
  const bildirLog = path.join(d, 'bildir.log');
  fs.writeFileSync(path.join(d, 'sahte-sql.js'), `const f=require('fs');const q=process.argv[2];
if(q.startsWith('UPDATE')){f.appendFileSync(${JSON.stringify(sqlLog)},q+'\\n');process.exit(0)}
process.stdout.write(${JSON.stringify(tsv([['10', '72378', 'windows', ESKI, 'guncel']]))});`);
  fs.writeFileSync(path.join(d, 'bildir'), `#!/bin/bash\nprintf '%s|' "$@" >> ${JSON.stringify(bildirLog)}\necho >> ${JSON.stringify(bildirLog)}\n`);
  fs.chmodSync(path.join(d, 'bildir'), 0o755);
  const r = spawnSync('bash', [path.join(KOK, 'tools/mac/motor-bekcisi.sh')], {
    encoding: 'utf8', timeout: 60000,
    env: { ...process.env, MB_REPO: KOK, MB_NODE: process.execPath, EMPP_MOTOR_KANONIK: k.yol,
      MOTOR_BEKCI_SQL: `${process.execPath} ${path.join(d, 'sahte-sql.js')}`,
      ALARM_KOK: path.join(d, 'alarm'), ALARM_KOMUT: path.join(d, 'bildir'), ALARM_BILDIR: ALARM },
  });
  assert.equal(r.status, 1, r.stderr);
  assert.match(fs.readFileSync(sqlLog, 'utf8'), new RegExp(`SET motor_durum = 'eski' WHERE id IN \\(10\\) AND motor_sha12 = '${ESKI}'`));
  const b = fs.readFileSync(bildirLog, 'utf8');
  assert.match(b, /^bekci\|/m);
  assert.match(b, new RegExp(`windows: 1 paket eski motor \\(${ESKI}`));
});

test('O2: motor-bekcisi.sh: DB yazımı düşerse RC=2 + ntfy "bekci" alarmı', { skip: !fs.existsSync(ALARM) }, () => {
  const k = sahteKanonik();
  const d = k.d;
  const bildirLog = path.join(d, 'bildir.log');
  fs.writeFileSync(path.join(d, 'sahte-sql.js'), `const q=process.argv[2];
if(q.startsWith('UPDATE')){process.stderr.write('ERROR 1205: Lock wait timeout');process.exit(1)}
process.stdout.write(${JSON.stringify(tsv([['10', '72378', 'windows', ESKI, 'guncel']]))});`);
  fs.writeFileSync(path.join(d, 'bildir'), `#!/bin/bash\nprintf '%s|' "$@" >> ${JSON.stringify(bildirLog)}\necho >> ${JSON.stringify(bildirLog)}\n`);
  fs.chmodSync(path.join(d, 'bildir'), 0o755);
  const r = spawnSync('bash', [path.join(KOK, 'tools/mac/motor-bekcisi.sh')], {
    encoding: 'utf8', timeout: 60000,
    env: { ...process.env, MB_REPO: KOK, MB_NODE: process.execPath, EMPP_MOTOR_KANONIK: k.yol,
      MOTOR_BEKCI_SQL: `${process.execPath} ${path.join(d, 'sahte-sql.js')}`,
      ALARM_KOK: path.join(d, 'alarm'), ALARM_KOMUT: path.join(d, 'bildir'), ALARM_BILDIR: ALARM },
  });
  assert.equal(r.status, 2, r.stderr);
  const b = fs.readFileSync(bildirLog, 'utf8');
  assert.match(b, /^bekci\|/m);
  assert.match(b, /motor bekçisi ölçemedi\/yazamadı: DB yazılamadı \(0\/1 cümle yazıldı\): ERROR 1205: Lock wait timeout/);
});

test('motor-bekcisi.sh: MB_UYGULA=0 → DB\'ye yazmaz', { skip: !fs.existsSync(ALARM) }, () => {
  const k = sahteKanonik();
  const sqlLog = path.join(k.d, 'sql.log');
  fs.writeFileSync(path.join(k.d, 'sahte-sql.js'), `const f=require('fs');const q=process.argv[2];
if(q.startsWith('UPDATE')){f.appendFileSync(${JSON.stringify(sqlLog)},q+'\\n');process.exit(0)}
process.stdout.write(${JSON.stringify(tsv([['10', '72378', 'windows', ESKI, 'guncel']]))});`);
  const r = spawnSync('bash', [path.join(KOK, 'tools/mac/motor-bekcisi.sh')], {
    encoding: 'utf8', timeout: 60000,
    env: { ...process.env, MB_REPO: KOK, MB_NODE: process.execPath, MB_UYGULA: '0', EMPP_MOTOR_KANONIK: k.yol,
      MOTOR_BEKCI_SQL: `${process.execPath} ${path.join(k.d, 'sahte-sql.js')}`,
      ALARM_KOK: path.join(k.d, 'alarm'), ALARM_KOMUT: '/usr/bin/true', ALARM_BILDIR: ALARM },
  });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(fs.existsSync(sqlLog), false);
});
