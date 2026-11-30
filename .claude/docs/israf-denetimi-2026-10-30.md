# İsraf denetimi — 30.10.2026 (masaüstü kabuk + paketleme hattı)

> Soru (Nadir, 30.10): *"bizim projemizin sunucuda veya bilgisayarda MB cinsinden israfa sebebiyet verdiği
> durumlar var mı? Çok detaylı kanıtlar toplar mısın"*. Salt okunur ölçüm; hiçbir dosya silinmedi, taşınmadı.
> Dört yüzey: öğretmen bilgisayarı (kabuk) · CDN/R2 · srv21 · bu Mac. Ham çıktılar oturum scratchpad'inde
> `israf/` (mac-01dev-du.txt, mac-worktrees.txt, r2-onek-boyut.tsv, r2-softwares.ls, r2-kaynak.lsl, srv21-hafif.txt).

## 0. Özet — en büyük 12 kalem

| # | Yüzey | Kalem | Boyut | Sınıf |
|---|---|---|---|---|
| 1 | R2 `ydsdigital` | `interactive-yedek/`: 6 haftalık tam arşiv (71,5–98,4 GB), yalnız sonuncusu gerekli | 520,5 GB, 422 GB fazla | yedek tasarımı |
| 2 | R2 | `silinecek/` öneki (2023-04 → 2026-10-28) | 91,8 GB | kalıcı silme kararı |
| 3 | R2 | `softwares/`: aynı kitap+uzantıda eski yapıt sürümleri (94 dosya) | 52,1 GB | eski sürüm |
| 4 | Bu Mac | `~/01dev/_worktrees`: 54 dizin, çoğu `prunable` (etk 113 kayıtlı / 79 prunable) | 47 GB | oturum artığı |
| 5 | R2 | `kaynak/`: 34 kitabın eski build.zip sürümleri (41 dosya) | 39,6 GB | eski sürüm |
| 6 | Bu Mac | `~/Silinecekler` (EHSP CDN kopyaları 19,9 GB + wedding statik 13 dizin ≈10 GB + yds-yks 3 GB) | 34 GB | kalıcı silme kararı |
| 7 | Bu Mac | `~/.empp-agent/kaynak-arsivi`: R2 `kaynak/` ile bayt-eşit 31 build.zip | 31,5 GB | yerel kopya (önbellek, tavansız) |
| 8 | srv21 | `/tmp`: `webz-konum-olcum` 26,7 GB (21.10) + `proback-drill` 26,8 GB (01.10), lsof 0 | 53,5 GB | ölçüm artığı |
| 9 | srv21 | `/root/Silinecekler` (wpfd-yerel 28,7 · temizlik 13,1 · oldweb 6,7 · …) | ≈61 GB | kalıcı silme kararı |
| 10 | Bu Mac | Kabuk klonları `dist/`: 0.7.0/0.7.1/0.7.2 yapıtları CDN'de zaten var | 8,0 GB (toplam dist 12,0 GB) | eski sürüm |
| 11 | Bu Mac | `kabuk-ek-calisma/45477/merdiven-sahne-*`: 13 geçici sahne dizini silinmemiş | 5,87 GB | scratch sızıntısı |
| 12 | Öğretmen PC | Her güncelleme tam indirme (blockmap yok) + Chromium önbelleği = depo kopyası | set başına ≈ +0,5 GB; güncelleme başına 112–229 MB | kabuk tasarımı |

srv21 diski **%100** (791 GB, 4,8 GB boş; `df` 11:46). R2 kovası toplam **≈1,32 TB**; israf adayı ≈ 620 GB (%47).
R2 depolama 0,015 $/GB-ay → 620 GB ≈ 9,3 $/ay (küçük para, büyük disk).

## 1. Öğretmen bilgisayarı (YDS Digital / Gold kabuğu, 0.7.3)

Ölçüm verisi: bu Mac'teki `~/Library/Application Support/YDS Digital` (22.10, 0.7.1 koşusu, set `dr276`, 1 kitap 72378).

| Kalem | Ölçüm | Kanıt |
|---|---|---|
| **Chromium önbelleği depoyu bir kez daha tutar** | `Partitions/yds-digital/Cache` **511 MB** ↔ `depo` **510,6 MB** (aynı set) | `main.js:2958` `session.fromPartition(MARKA.bolum)` (cache seçeneği yok); `agIstegi` (`main.js:152-158`) `net.request({session: ses})` → her indirilen dosya hem Chromium diskine hem depoya yazılır; "Hemen Aç" de depoya yazar (`getirVeSakla`), yani önbellek tümüyle fazladır |
| Set kaldırma önbelleği silmez | "Kaldır" sonrası 511 MB kalır | `main.js:2431-2460` `setiKaldir`: depo + setler/ silinir, `ses.clearCache()` yok |
| 0.7.1 çift URL kaydı | 108 sha grubu iki ayrı inode, **94,6 MB / 531,5 MB (%17,8)**; sert bağ 0 | depo meta `sha256` analizi (`/Uploads/WebDijitapDosyalar/72378/pages/1.png` ↔ `/book1/pages/1.png` 7,34 MB ×2). 0.7.2 `esle`/`eskiKayitBagla` yeni okumada sert bağlar; eski kayıt yerinde kalır (`depo.js:344-346`), toplu birleştirme yok |
| **Her güncelleme tam indirme** | Win **111,7 MB** · Linux **125,7 MB** · Mac zip **228,7 MB** (0.7.3 manifestleri) | CDN `…Setup-0.7.3-x64.exe.blockmap` → **404** (yds ve gold); `yds/latest.yml` `blockMapSize` yok; `win-imza-sonrasi.js:13-14` imzadan sonra `.blockmap`i `_imzasiz/`e taşır ("yoksa electron-updater tam indirmeye düşer"); R2 listesinde 0.7.1–0.7.3 hiçbir platformda `.blockmap` yok (yalnız 0.7.0 exe, 0.7.0/0.7.2 mac) |
| Bekleyen kurulum dosyası kalır | kurulumdan sonra `pending/` içindeki 111,7 MB (Win) / 228,7 MB (Mac zip) bir sonraki sürüm inene kadar diskte | electron-updater 6.8.9 `DownloadedUpdateHelper.js:74-80` (`emptyDir` yalnız `clear()` ve uyuşmazlıkta, satır 101-126); `NsisUpdater.js:101-135` kurulumdan sonra silme yok |
| Mac universal ikili | Electron Framework x86_64 dilimi **219,6 MB** + arm64 **201,8 MB**; `YDS Digital.app` 510 MB; kullanıcı tek dilimi koşar | `lipo -detailed_info`; dmg/zip 229 MB (tek mimari ≈ 120 MB) |
| Windows yerel dil paketleri | `locales/` **55 dil, 48 MB** (Linux 8,7 MB) | `dist/win-unpacked/locales`; `package.json build.electronLanguages` yok |
| Ölçüm günlüğü sınırsız | `f0-olcum.jsonl` istek başına 1 satır (~195 B), döndürme yok; test verisi 555 satır / 108 KB | `main.js:139` `fs.appendFile` |

Toplam (bu örnek set): 437 MB tekil içerik için diskte **1,04 GB** (depo 511 + önbellek 511 + çift kayıt 95) → 2,4 kat.
Beş setli bir öğretmen bilgisayarında fazladan ≈ 2,5–3 GB; her sürümde 112–229 MB tam indirme.

## 2. CDN / R2 (`ydsr2:ydsdigital`, rclone size, 11:42–11:45)

| Önek | Boyut | Nesne | Not |
|---|---|---|---|
| interactive-yedek | 525,7 GB | 82 | haftalık tam `uploads-*.tar.gz.enc`: 13.09 71,5 · 20.09 71,8 · 04.10 88,1 · 11.10 95,1 · 18.10 95,6 · 25.10 98,4 GB + günlük SQL 0,06 GB; srv21'de rotasyon `-mtime +14` yalnız yerel (`interactive-backup.sh:26`), R2'de yok |
| softwares | 253,8 GB | 3091 | cm 36,1 · ehood 35,4 · signpost 16,4 GB; uzantı: dmg 72,6 · exe 45,3 · impark 41,6 · apk 39,3 · zip 17,9 GB; **aynı dizin+uzantıda eski yapıt 94 dosya = 52,1 GB** |
| gorsel-arsiv | 218,7 GB | 51 650 | dizgi/görsel arşivi (bu projenin dışı) |
| silinecek | 91,8 GB | 1279 | `2026-10-26-wpfd-eski`, `2026-10-28-ehsp-bayat-mac`, `2026-10-28-ehsp-kopya`, `kaynak` |
| kaynak | 77,8 GB | 103 | 38 kitap, 34'ü çok sürümlü; eski sürüm 41 dosya **39,6 GB** (ör. 45549: 2.50.9/13/14 = 1,34+1,39+1,39 GB) |
| videokayit | 63,8 GB | 4548 | proje dışı |
| wpfd-indir | 20,1 GB | 430 | download sitesi (26.10) |
| revizyon-backup / -paket / -arsiv-cache / -cold | 13,0 / 9,4 / 8,7 / 2,6 GB | — | `revizyon-arsiv-cache` 116 535 nesne (R2'de önbellek) |
| _onceki-paket | 10,9 GB | 11 | 21.10 Pardus eski paketleri (geri alma kopyası) |
| guncelleme/kutuphane | 4,2 GB | 49 | **0.7.0/0.7.1/0.7.2 yapıtları 3,13 GB (%69)**: yds 1,63 GB · gold 1,50 GB; manifestler yalnız 0.7.3'ü gösterir |
| guncelleme/set | 0,26 GB | 1001 | G kanalı |

## 3. srv21 (Tailscale, 11:46–11:54; VPN 10.0.0.21 kapalıydı)

| Kalem | Ölçüm | Kanıt |
|---|---|---|
| Disk | **%100** (753/791 GB, 4,8 GB boş) | `df -h /` |
| `/tmp` | 174 383 giriş; `proback-drill-d27w5dvs` 26,8 GB · `webz-konum-olcum` 26,7 GB · gc3 1,1 GB · thumbs-onar 0,6 GB · yarım yükleme `.partial` 0,8 GB | `du -xsk /tmp/*`; 27.10 ölçümünde de lsof 0 |
| `/root/Silinecekler` | wpfd-yerel 28,7 · 2026-10-01-temizlik 13,1 · oldweb 6,7 · onkontrol 4,3 · wedding konteyner 2×2,5 · … ≈ 61 GB | `du -xsk` |
| journald | **4,0 GB**; son 24 sa en gürültülü: biletalarmi-web 292 165 · init.scope 151 989 · **packaging-worker 135 280** satır | `journalctl --disk-usage`; `packaging-worker.service` `ActiveState=activating`, **NRestarts=393 965** (28.10 peer ölçümü 391 682; disable kararı Nadir'de) |
| Docker konteyner günlükleri | rotasyonsuz (`daemon.json` yalnız dns): inde-zurg 1082 · glitchtip-web 1073 · plane-mq 698 · glitchtip-worker 653 · rdt-client 285 · revizyon-pg 193 MB … ≈ 4,5 GB | `/var/lib/docker/containers/*/*-json.log` |
| `/var/log` | syslog+syslog.1 1,1 GB · **empp-packager.log 278 MB** (bizim, döndürme yok) · auth.log 311 MB · mongod 110 MB | `find -size +50M` |
| pm2 günlükleri | 208 MB; kpu-worker Haziran dosyaları 15 MB×n, interactive-ndr-api-out 21 MB | `ls -S /root/.pm2/logs` |
| `/var/backups/interactive` | 832 MB (15 günlük SQL; haftalık tar artık yalnız R2'de) | `ls` |
| apt önbelleği | 589 MB | `du` |
| Docker | imaj 36,3 GB (6,7 GB geri kazanılabilir), konteyner 57 | `docker system df` |

Ağır `du -x` (nice/ionice, 11:46–12:02) — bizim hatta ait kökler:

| Kök | Boyut | Bizim payımız / not |
|---|---|---|
| `/var/www/interactive` (book-update) | **102 GB** | `uploads/dizgi` **65,2 GB** (12.09'dan beri değişmiyor, her Pazar yeniden arşivleniyor → R2 yedek israfının kaynağı) · `kitap-projesi` 18,7 GB (6 vhost) · `yayin` 5,0 · `activities` 3,4 · `projects` 1,7 · `draft-assets` 1,1 · `_yetim` 0,4 GB |
| `/root/Silinecekler` | 72 GB | karantina (kalıcı silme kararı) |
| `/tmp` | 68 GB | 53,5 GB bayat ölçüm artığı + `.partial` yarım yüklemeler 0,8 GB (`manual-test2.zip`, `c-tek-akis.zip`) + wext zip 0,4 + faz2-72379 0,4 GB |
| `/var/www/yds-publishing` | 19 GB | `_kaldirilan` **9,4 GB** (eski oyunlar, 06.12'ye dek karantina) |
| `/var/backups` | 18 GB | yds-publishing-ayna 6,5 · videokayit 5,5 · proback 1,8 · `_graveyard` 1,4 · 2017-free-samples 0,9 GB |
| `/var/log` | 7,1 GB | journal 4,03 · syslog 1,04 · virtualmin 0,56 · **empp-packager.log 0,26** · nginx 0,23 GB |
| `/opt/empp-packager`, `/opt/electron-packager` | 0,56 + 0,17 GB | yalnız node_modules — paketleme artığı **yok** (19.09 saatlik süpürge çalışıyor) |
| Proje dışı büyükler | — | /home/wedding 32 · /home/ndr 29 · /home/ydspublishing 27 · goldelt 21 · tenant_yds 19 · videokayit 16 · soru-cozum-render 9,6 · konu-poster 9,5 GB |

## 4. Bu Mac

| Kalem | Ölçüm | Kanıt |
|---|---|---|
| `~/01dev/_worktrees` | **47 GB**, 54 dizin; etk-ana-hat 4,95 GB, `wt-pin-*` 13 × 0,89 GB (etkinlik-creator), book-update/packager listelerinde onlarca `prunable` | `git worktree list`, `du` |
| `~/.empp-agent/arastirma` | 13 GB: f0 4,3 (dist yayin-0.7.0 1,7 + 0.7.1 2,2 GB) · 072 2,5 · 072-gold 2,0 · 073 2,0 · 073-gold 2,0 GB; node_modules 2 gerçek kopya (411 MB ×2), 4 bağ | `du -sh`, `readlink` |
| `~/.empp-agent/kaynak-arsivi` | 33,9 GB / 36 id; **31 id R2 `kaynak/` ile bayt-eşit (31,5 GB)** | `stat` ↔ `rclone lsl` |
| `~/.empp-agent/kabuk-ek-calisma` | 12 GB: 45477 7,3 GB = build.zip 1,57 GB + **13 `merdiven-sahne-*` dizini 5,87 GB** (23–27.10) | `find -name 'merdiven-sahne-*'` |
| `kabuk-ek-calisma` ↔ `kabuk-ek-onbellek` | 45478/45479/45480/45487 `build.zip` ≡ `taban.zip` (md5 eşit, ör. `a4516b74…`) → **2,6 GB çift** | `md5 -q` |
| `~/.empp-agent/icerik-onbellek` | 8,6 GB / 184 zip (en büyük 25863 307 MB) | `du` |
| `~/.empp-agent/cache/12024` | 1,3 GB (exe türevi önbellek, 01.10'dan beri kullanılmıyor — gotchas) | `ls` |
| `~/.empp-agent/agent.log`, `packager.log` | 14 MB + 41 MB, döndürme yok | `ls` |
| `~/Silinecekler` | 34 GB (bkz. özet 6) | `du` |
| Docker | imaj 11,5 GB; **pardus-kapi:1 + :2 = 4,06 GB** (betikler `:3` kullanır); build cache 5,66 GB; durmuş konteynerler (postgres×2, redis) | `docker images`, `docker builder du`, grep |
| Paketleyici | `~/.electron-packager-tool/config/output` 2,6 GB (Impact 1070 · Flashy 881 · Super 700 MB, 27–28.10) + `packager/temp/5aa7859d…` **1070 MB (aynı Impact işi, ikinci kopya)** | `du`, `ls -lat` |
| Electron önbellekleri | `~/Library/Caches/electron` 885 MB (v27.3.11 arm64 + x64 zip) · electron-builder 305 MB | `du` |
| `~/01dev/_yedek` | 4,9 GB (korunan-kayitlar-20261021 4,6 GB) | `du` |
| Proje dışı | `~/.cache/huggingface` 16 GB · `~/.cache/etk-birlestir` 1,8 GB · gradle 2,2 · npm 2,1 GB | `du` |

## 5. Öneriler (hiçbiri uygulanmadı; silme/taşıma Nadir onayı ister)

### Kabuk 0.7.4 (kod, onay sonrası)
1. `session.fromPartition(bolum, { cache: false })` — depo zaten her statik dosyayı tutar; set başına ≈ 0,5 GB kazanım.
2. `setiKaldir` sonunda `ses.clearCache()`; açılışta 0.7.1 çift kayıtlarını bir kez sert bağla (94,6 MB/set).
3. İmzadan sonra `.blockmap`i yeniden üret ve `blockMapSize`i yaz (electron-builder `app-builder blockmap`), Linux/Mac blockmap'lerini de yükle → güncelleme 112–229 MB yerine fark kadar.
4. Açılışta `pending/` içindeki dosya kurulu sürüme eşit ya da küçükse sil (electron-updater bunu yapmaz).
5. `build.electronLanguages: ["tr", "en-US"]` (Windows −46 MB); Mac için x64 + arm64 ayrı yapıt (`latest-mac.yml` iki dosya; −110 MB indirme, −200 MB disk).
6. `f0-olcum.jsonl` 5 MB tavan + döndürme.

### R2 (onay)
7. `guncelleme/kutuphane` 0.7.0–0.7.2 (3,13 GB) → `_onceki/` ya da sil; `kaynak/` eski sürümler 39,6 GB; `softwares/` eski yapıtlar 52,1 GB (önce canlı link ölçümü).
8. `interactive-yedek`: R2 yaşam döngüsü kuralı (haftalık 2 tut) → 422 GB; `silinecek/` 91,8 GB kalıcı silme kararı.

### srv21 (onay)
9. `/tmp` bayat ölçüm artığı 53,5 GB → `~/Silinecekler` (27.10'dan beri bekliyor); `packaging-worker` disable (peer ⏸ KARAR); `journalctl --vacuum-size=1G`; Docker `log-opts` (50m×3); `empp-packager.log` logrotate; `/root/Silinecekler` 61 GB kalıcı silme kararı.

### Bu Mac (onay)
10. `git worktree prune` + 54 dizin → `~/Silinecekler`; eski `dist/` 8 GB; `merdiven-sahne-*` 5,9 GB; `kabuk-ek-onbellek` çiftleri 2,6 GB; `cache/12024` 1,3 GB; `pardus-kapi:1/2` imajları 4,1 GB + build cache 5,7 GB; `kaynak-arsivi` LRU tavanı (ör. 10 GB).

### Üretim mekanizması (kalıcı)
- `kabuk-ek` hattı: `merdiven-sahne` dizinleri `trap cleanup EXIT` ile silinir; `taban.zip` yerine sert bağ.
- `yayin.js`: yükleme sonrası eski sürüm yapıtlarını `_onceki/`ye taşır (yalnız manifestteki dosyalar kalır).
- `wt-ac.sh`: 7 günden eski `prunable` worktree'yi `~/Silinecekler`e taşır (gölge kipte ölçüm önce).
