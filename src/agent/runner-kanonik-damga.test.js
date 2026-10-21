'use strict';
/**
 * runner ↔ ProBook merkez damgası (21.10). Gerçek runner modülü; /result gövdesi sahte API'ye gerçekten
 * POST edilir. Ölçülen: ProBook eski kanonikle `guncel` yazmaz (`kanonik-sapma`), Mac'te (damga yok)
 * davranış aynen kalır, ana döngüde iş-alma kapısı + nabız tetikleyicisi yerinde.
 */
const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { izoleOrtam } = require('./test-yalitim');
const YALITIM = izoleOrtam();
const runner = require('./runner.js');

YALITIM.configUygula(runner.CONFIG);
after(() => YALITIM.temizle());

const SRC = fs.readFileSync(path.join(__dirname, 'runner.js'), 'utf8');
const damgaYolu = () => process.env.EMPP_MERKEZ_KANONIK_DAMGA;
const damgaYaz = (o) => fs.writeFileSync(damgaYolu(), JSON.stringify(o));
const damgaSil = () => fs.rmSync(damgaYolu(), { force: true });
const crypto = require('node:crypto');
// Sağlam YEREL motor kanoniği (ProBook'ta olan): sha12'si içeriğinin özeti. Döner: sha12. env dönüşü için geri al().
function yerelKanonikKur(icerik) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-yerel-kanonik-'));
  fs.writeFileSync(path.join(dizin, '43e23fce2b7009474555a77.js'), icerik);
  const sha = crypto.createHash('sha256').update(icerik).digest('hex').slice(0, 12);
  fs.writeFileSync(path.join(dizin, 'kanonik.json'), JSON.stringify({ sha12: sha, surum: '2026.10.21.4' }));
  const eski = process.env.EMPP_MOTOR_KANONIK;
  process.env.EMPP_MOTOR_KANONIK = path.join(dizin, 'kanonik.json');
  return { sha, geriAl() { if (eski === undefined) delete process.env.EMPP_MOTOR_KANONIK; else process.env.EMPP_MOTOR_KANONIK = eski; } };
}
const ESKI = { motorSha12: '769fcd46469b', motorDurum: 'guncel', kabukSurum: '1.13.14', kabukDurum: 'guncel' };

async function resultGovdesi(kanonikSurum) {
  const gelen = [];
  const s = http.createServer((req, res) => {
    const p = [];
    req.on('data', (d) => p.push(d));
    req.on('end', () => {
      const yol = req.url.split('?')[0];
      if (yol === '/agents/test/result/presign') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ uploadUrl: `http://127.0.0.1:${s.address().port}/put`, r2ObjectKey: 'k', publicUrl: 'p' }));
      }
      if (yol === '/agents/test/result') gelen.push(JSON.parse(Buffer.concat(p).toString()));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{}');
    });
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const eski = runner.CONFIG.apiBase;
  const eskiRate = process.env.AGENT_UPLOAD_RATE;
  runner.CONFIG.apiBase = `http://127.0.0.1:${s.address().port}`;
  process.env.AGENT_UPLOAD_RATE = '';
  const orj = { log: console.log, warn: console.warn };
  const uyarilar = [];
  console.log = () => {};
  console.warn = (...a) => uyarilar.push(a.join(' '));
  try {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kanonik-damga-')), 'a.impark');
    fs.writeFileSync(f, 'paket');
    await runner.postResultSuccess({ agentId: 'test', token: 'x' }, { bookId: '1', platform: 'pardus', kanonikSurum }, f);
  } finally {
    Object.assign(console, orj);
    runner.CONFIG.apiBase = eski;
    if (eskiRate === undefined) delete process.env.AGENT_UPLOAD_RATE; else process.env.AGENT_UPLOAD_RATE = eskiRate;
    await new Promise((r) => { if (s.closeAllConnections) s.closeAllConnections(); s.close(r); });
  }
  return { govde: gelen[0], uyarilar };
}

test('/result: damga yok (Mac) → ProBook özeti aynen gider (guncel)', async () => {
  damgaSil();
  const { govde } = await resultGovdesi(ESKI);
  assert.equal(govde.motorDurum, 'guncel');
  assert.equal(govde.motorSha12, '769fcd46469b');
});

test('/result: merkez damgası farklı motor → motorDurum=kanonik-sapma, gerçek sha12 gider, kabuk (eşit) guncel kalır', async () => {
  damgaYaz({ motorSha12: '937f3eb196e2', motorImza: '937f3eb196e2', kabukSurum: '1.13.14', zaman: 'z' });
  try {
    const { govde, uyarilar } = await resultGovdesi(ESKI);
    assert.equal(govde.motorDurum, 'kanonik-sapma');
    assert.equal(govde.motorSha12, '769fcd46469b', 'DB paketteki GERÇEK motoru görür');
    assert.equal(govde.kabukDurum, 'guncel');
    assert.match(uyarilar.join('\n'), /kanonik sapma: paket merkez kanoniğinden farklı — motor 769fcd46469b \(merkez 937f3eb196e2\)/);
  } finally { damgaSil(); }
});

test('/result: paket motoru merkezle aynı (+ sağlam yerel kanonik) → guncel; kabuk sürümü farklı → kabukDurum=kanonik-sapma', async () => {
  const yerel = yerelKanonikKur('MOTOR-AYNI');
  damgaYaz({ motorSha12: yerel.sha, motorImza: yerel.sha, kabukSurum: '1.13.15' });
  try {
    const { govde } = await resultGovdesi({ ...ESKI, motorSha12: yerel.sha });
    assert.equal(govde.motorDurum, 'guncel');
    assert.equal(govde.kabukDurum, 'kanonik-sapma');
  } finally { damgaSil(); yerel.geriAl(); }
});

test('ikinci tur bulgu 6 /result: damga var + sha12 aynı AMA yerel motor kanoniği okunamıyor → guncel DEĞİL, kanonik-bilinmiyor', async () => {
  // test ortamında EMPP_MOTOR_KANONIK var olmayan dosyaya yalıtılı → yerelDurum().motorImza === null
  damgaYaz({ motorSha12: '769fcd46469b', motorImza: '769fcd46469b', kabukSurum: '1.13.14' });
  try {
    const { govde } = await resultGovdesi(ESKI);
    assert.equal(govde.motorDurum, 'kanonik-bilinmiyor');
    assert.equal(govde.motorSha12, '769fcd46469b', 'gerçek sha12 korunur');
    assert.equal(govde.kabukDurum, 'guncel');
  } finally { damgaSil(); }
});

test('kanonikMerkezeGore: kanonikSurum yok/null → null/aynen (asla fırlatmaz)', () => {
  damgaYaz({ motorSha12: '937f3eb196e2', motorImza: '937f3eb196e2', kabukSurum: '1.13.14' });
  try {
    assert.equal(runner.kanonikMerkezeGore(null), null);
    assert.equal(runner.kanonikMerkezeGore(undefined), undefined);
    assert.deepEqual(runner.kanonikMerkezeGore({}), {});
  } finally { damgaSil(); }
});

test('sentinel: ana döngüde iş-alma kapısı duraklatma bayrağından SONRA, claim\'den ÖNCE; nabız eşleyiciyi tetikler', () => {
  const dongu = SRC.slice(SRC.indexOf('async function main()'));
  const iBayrak = dongu.indexOf('pauseRequested(CONFIG.pauseFlag)');
  const iSapma = dongu.indexOf('probookKanonikSapma()');
  const iClaim = dongu.indexOf('await siradakiIs(auth)');
  assert.ok(iBayrak > 0 && iBayrak < iSapma && iSapma < iClaim, 'sıra: bayrak → kanonik sapma → claim');
  assert.match(dongu, /if \(kanonikSapma\) \{[\s\S]*?await sleep\(CONFIG\.pollMs\);\s*continue;/);
  const hb = SRC.slice(SRC.indexOf('function guncelYetenekler()'), SRC.indexOf('const imza = caps.join'));
  assert.match(hb, /if \(probookKanonikEsle\) probookKanonikEsle\('nabız'\);/);
  assert.match(SRC, /\.\.\.kanonikGovdeAlanlari\(kanonikMerkezeGore\(job\.kanonikSurum\)\)/);
  assert.match(SRC, /platform: require\.main === module \? process\.platform : 'test',\s*\n\s*host: probookHostSec\(process\.env\)/,
    'testler/ikincil yüklemeler ssh tetiklemez');
});

test('eşleyici bu test sürecinde KAPALI (platform=test): runner yüklemesi ProBook\'a dokunmaz', () => {
  // runner.main() çalışmadan modül olarak yüklendi → probookKanonikEsle null. guncelYetenekler() çağrısı
  // spawn etmemeli; sahte olarak child_process.spawn'ı izleyerek doğrula.
  const cp = require('node:child_process');
  // pardus kabul erişim ölçümü gerçek TCP açmasın (canlı ProBook'a istek yok): sonuç enjekte edilir.
  runner._probookErisimAyarla({ t: Date.now(), erisilir: true, suruyor: false });
  const orijinal = cp.spawn;
  const cagrilar = [];
  cp.spawn = (...a) => { cagrilar.push(a); return orijinal(...a); };
  try { runner.guncelYetenekler(); } finally { cp.spawn = orijinal; }
  assert.equal(cagrilar.filter((c) => /kanonik-esle\.sh/.test(String(c[1]))).length, 0);
});

// ---------------------------------------------------------------------------
// Bağımsız inceleme (21.10) — ORTA-6: ProBook'ta damga yok/bozuk → guncel DEĞİL
// ---------------------------------------------------------------------------

test('ORTA-6 /result: ProBook (PROBOOK_HOST=yerel) damgasız → motorDurum=kanonik-bilinmiyor, uyarı; Mac davranışı değişmez', async () => {
  const eski = process.env.PROBOOK_HOST;
  damgaSil();
  try {
    process.env.PROBOOK_HOST = 'yerel';
    const { govde, uyarilar } = await resultGovdesi(ESKI);
    assert.equal(govde.motorDurum, 'kanonik-bilinmiyor');
    assert.equal(govde.kabukDurum, 'kanonik-bilinmiyor');
    assert.equal(govde.motorSha12, '769fcd46469b', 'gerçek motor DB\'ye gider');
    assert.match(uyarilar.join('\n'), /merkez damgası yok|bilinmiyor/);
    process.env.PROBOOK_HOST = 'etapadmin@100.73.161.76'; // Mac / uzak: damga beklenmez
    const mac = await resultGovdesi(ESKI);
    assert.equal(mac.govde.motorDurum, 'guncel');
  } finally {
    if (eski === undefined) delete process.env.PROBOOK_HOST; else process.env.PROBOOK_HOST = eski;
  }
});

test('ORTA-6 sentinel: ana döngü damga yokluğunu uyarır (iş alma kapısını DEĞİL, yalnız log); kanonikMerkezeGore yerel imzayı da geçirir', () => {
  const dongu = SRC.slice(SRC.indexOf('async function main()'));
  assert.match(dongu, /probookDamgaYok\(\)/);
  assert.ok(dongu.indexOf('probookDamgaYok()') < dongu.indexOf('await siradakiIs(auth)'));
  assert.match(SRC, /ozeteUygula\(ozet, damga, \{ damgaBeklenir, yerel \}\)/);
});
