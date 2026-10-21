#!/bin/bash
# KANONİK EŞLEME — Mac → ProBook: 43e23 motor + okuyucu kabuğu kanoniği (21.10).
#
# NEDEN (ölçüldü 21.10): Mac motor kanoniği 14:20Z'de 937f3eb196e2 oldu, ProBook 769fcd46469b'de
# kaldı; ProBook kuyruktaki Pardus işlerini ESKİ motorla üretti, DB 47/47 satırda motor_durum=guncel
# gösterdi (üretici kendi yerel kanoniğiyle kıyaslıyor). Kök neden: motor/kabuk yalnız `kur.sh` (tam
# kurulum) ve `arsiv-esle.sh` (20 GB arşivle, "yalnız LAN" kuralı) ile gidiyordu; Mac evdeyken ikisi de
# koşmaz. Motor 1,2 MB, kabuk 13 MB: LAN kuralı onlar için gereksiz. Bu betik arşivden AYRIDIR.
#
# Sıra: Mac durumu → ProBook durumu (tek ssh) → eşitse çık (damga güncel değilse yalnız damga yaz)
#   → FARK varsa ProBook'u DURAKLAT (fail-closed, kendi imzasıyla) → merkez DAMGASI
#   (~/.empp-agent/merkez-kanonik.json; kilit GEREKTİRMEZ, kilitten ÖNCE) → ortak kabul KİLİDİ
#   (tools/pardus/probook-kilit.sh) → motor → eşlik → kabuk dizini → kanonik.json'lar (en son: yarım
#   aktarım doğrulanmaz) → ProBook node'uyla motor-kanonik.js / kabuk-kanonik.js `on` rc 0 + durum
#   yeniden okuma → kilidi bırak → duraklatmayı kaldır (yalnız kendi koyduğunu). Doğrulama düşerse
#   bayrak KALIR (rc=1), ntfy `bekci` kanalına tek bildirim (sapma BEKLE_SN dolduğunda, bölüm başına
#   en çok 1; saatte en çok 1).
# LAN şartı YOK: Tailscale (röle dahil) yeter. Mac runner (runner.js → probook-kanonik.js) her nabızda
#   tetikler; eşitken ucuz yol tek ssh'tır.
#
# DAYANIKLILIK (bağımsız inceleme 21.10, agy review bulguları):
#  - Mac'te bir bileşen ANLIK okunamıyorsa (yazma anı: 43e23 yeni, kanonik.json eski → hash tutmaz) ama
#    daha önce biliniyorsa (son-esit / ProBook damgası) bu nabızda HİÇBİR ŞEY değişmez: bayrak kalkmaz,
#    damgaya `-` yazılmaz, "eşitlendi" denmez. Sonraki nabızda yeniden denenir.
#  - Her ssh / rsync çağrısı zaman aşımlıdır (macOS'ta `timeout` yok → perl alarm). Mac kilit dizini
#    KILIT_YAS_DK'dan eskiyse ve sahibi hâlâ kanonik-esle ise takılı sayılır: sonlandırılır, kilit devralınır,
#    sahibinin sızdırdığı uzak kabul kilidi (kosu-id) bırakılır. Sahibi başka bir süreçse (pid yeniden
#    kullanımı) kilit bayattır, o sürece DOKUNULMAZ.
#  - Uzak kabul kilidi `al` yanıtı kaybolsa bile (ssh düştü) çıkışta `birak` denenir.
#  - Yalnız İLERİ eşler: Mac kanoniği ProBook'unkinden kesin yeni sürümde değilse (ikinci/bayat Mac)
#    hiçbir şey yazılmaz, bildirim gider. Bilinçli geri alma: KANONIK_ESLE_GERI=1.
#  - Damga yazılamazsa DUR (veri aktarılmaz). rsync `--partial-dir=.kismi`: yarım dosya nihai adda kalmaz.
#  - Uzak argümanlar `printf %q` ile tırnaklanır.
# Erişilemeyen ProBook: duraklatma YAZILAMAZ. Mac kanoniği son doğrulanan eşit durumdan DEĞİŞMEDİYSE
#   sapma yok sayılır (kapalı ProBook sessiz); değiştiyse olay + bildirim (ProBook kendi kendine eski
#   motorla üretebilir — damga ProBook runner'ında yedek kapıdır, bkz. probook-kanonik.js).
# Kullanım: kanonik-esle.sh [--host etapadmin@100.73.161.76] [--kuru | --kapat]
#   --kapat: eşleme yapmaz; ProBook'ta KENDİ koyduğumuz duraklatmayı kaldırır ve sapma izini temizler
#            (EMPP_PROBOOK_KANONIK_ESITLE=0 iken runner bunu saatte bir çağırır → kapatılmış eşleyici
#            ProBook'u asılı bırakmaz).
# Test: KANONIK_ESLE_SSH ("bash -c" = sahte ProBook, HOME ayrı) + KANONIK_ESLE_MOTOR_HEDEF /
#   KANONIK_ESLE_KABUK_HEDEF (rsync hedefleri) + KANONIK_ESLE_UZAK_NODE / _UZAK_REPO + _KILIT / _LOG /
#   _DURUM / _BILDIR / _BEKLE_SN / _BILDIRIM_ARALIK_SN / _UZAK_SN / _RSYNC_SN / _KILIT_YAS_DK / _GERI.
# Çıkış: 0 eşit ya da eşitlendi · 1 sapma giderilemedi (ProBook duraklatılmış) · 2 kullanım.
set -uo pipefail
HOST="${PROBOOK_SSH:-etapadmin@100.73.161.76}"
KURU=0
KAPAT=0
while [ $# -gt 0 ]; do case "$1" in
  --host) HOST="$2"; shift 2 ;;
  --kuru) KURU=1; shift ;;
  --kapat) KAPAT=1; shift ;;
  *) echo "bilinmeyen: $1" >&2; exit 2 ;;
esac; done
case "${PROBOOK_KEY:-}" in
  *[[:space:]\'\"]*) echo "PROBOOK_KEY boşluk/tırnak içeremez (rsync -e ayrıştırması)" >&2; exit 2 ;;
esac
BETIK_DIZIN="$(cd "$(dirname "$0")" && pwd -P)"
REPO="$(cd "$BETIK_DIZIN/../.." && pwd -P)"
# shellcheck source=kanonik-ortak.sh
. "$BETIK_DIZIN/kanonik-ortak.sh"
MOTOR_YOL="${EMPP_MOTOR_KANONIK:-$HOME/.empp-agent/motor/kanonik.json}"
KABUK_YOL="${EMPP_KABUK_KANONIK:-$HOME/.empp-agent/kabuk/kanonik.json}"
KILIT="${KANONIK_ESLE_KILIT:-$HOME/.empp-agent/kanonik-esle.kilit.d}"
LOGF="${KANONIK_ESLE_LOG:-$HOME/.empp-agent/kanonik-esle.log}"
DURUM="${KANONIK_ESLE_DURUM:-$HOME/.empp-agent/kanonik-esle}"
BEKLE_SN="${KANONIK_ESLE_BEKLE_SN:-600}"
ARALIK_SN="${KANONIK_ESLE_BILDIRIM_ARALIK_SN:-3600}"
UZAK_SN="${KANONIK_ESLE_UZAK_SN:-120}"      # tek ssh çağrısı (kabuk doğrulaması 13 MB karma dahil)
RSYNC_SN="${KANONIK_ESLE_RSYNC_SN:-900}"    # tek rsync (--timeout=120 boşta kalmayı yakalar; bu toplam tavan)
KILIT_SN=30                                  # uzak kabul kilidi al/bırak
KILIT_YAS_DK="${KANONIK_ESLE_KILIT_YAS_DK:-30}"
BILDIR="${KANONIK_ESLE_BILDIR:-${EMPP_BILDIR_IKILI:-$HOME/.local/bin/bildir}}"
UZAK_NODE="${KANONIK_ESLE_UZAK_NODE:--}"
UZAK_REPO="${KANONIK_ESLE_UZAK_REPO:--}"
TAILSCALE_HOST="etapadmin@100.73.161.76"
ssh_kur(){ # HOST'a göre SSH / rsync hedefleri (test kipinde sahte ProBook: bash -c + yerel dizin)
  if [ -n "${KANONIK_ESLE_SSH:-}" ]; then
    read -r -a SSH <<< "$KANONIK_ESLE_SSH"
    MOTOR_HEDEF="${KANONIK_ESLE_MOTOR_HEDEF:-$HOME/.empp-agent/motor/}"
    KABUK_HEDEF="${KANONIK_ESLE_KABUK_HEDEF:-$HOME/.empp-agent/kabuk/}"
    RSH=()
  else
    SSH=(ssh -o ConnectTimeout=10 -o BatchMode=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3
      ${PROBOOK_KEY:+-i "$PROBOOK_KEY"} "$HOST")
    MOTOR_HEDEF="$HOST:.empp-agent/motor/"
    KABUK_HEDEF="$HOST:.empp-agent/kabuk/"
    RSH=(-e "ssh -o ConnectTimeout=10 -o BatchMode=yes ${PROBOOK_KEY:+-i $PROBOOK_KEY}")
  fi
}
ssh_kur
SIMDI="$(date +%s)"
KOSU_ID="$(date +%Y%m%d-%H%M%S)-$$"
IMZA_ONEK="kanonik-esle:"
IMZA="${IMZA_ONEK}$$:${KOSU_ID}"
mkdir -p "$DURUM" "$(dirname "$LOGF")"
soyle(){ printf '[kanonik-esle %s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
log(){ soyle "$@" | tee -a "$LOGF"; }

# macOS'ta `timeout` yok: perl alarm (exec'ten sonra da sürer; süre dolunca SIGALRM → rc 142).
zaman_asimli(){ # zaman_asimli <sn> <komut...>
  local sn="$1"; shift
  if command -v perl >/dev/null 2>&1; then
    perl -e 'alarm shift; exec @ARGV or exit 127' "$sn" "$@"
  else
    "$@"
  fi
}

# Tek kopya: mkdir kilidi (arsiv-esle.sh ile aynı desen) + takılı sahibin devralınması.
# Sahip yalnız pid'i canlıysa VE komut satırı kanonik-esle ise "canlı eşleme"dir (pid yeniden kullanımı:
# alakasız süreç ne öldürülür ne beklenir). Canlı ama dizin KILIT_YAS_DK'dan eskiyse takılıdır.
ESKI_KOSU_ID=""
if ! mkdir "$KILIT" 2>/dev/null; then
  ESKI=$(cat "$KILIT/pid" 2>/dev/null || echo 0)
  ESKI_KOSU_ID=$(cat "$KILIT/kosu-id" 2>/dev/null || echo "")
  SAHIP_CANLI=0
  if [ "$ESKI" != "0" ] && kill -0 "$ESKI" 2>/dev/null; then
    case "$(ps -p "$ESKI" -o command= 2>/dev/null)" in *kanonik-esle*) SAHIP_CANLI=1 ;; esac
  fi
  if [ "$SAHIP_CANLI" = "1" ]; then
    if [ -z "$(find "$KILIT" -maxdepth 0 -mmin +"$KILIT_YAS_DK" 2>/dev/null)" ]; then
      soyle "başka eşleme sürüyor (pid $ESKI) — çıkılıyor"; exit 0
    fi
    if [ "$KURU" = "1" ]; then soyle "kuru koşu: takılı eşleme (pid $ESKI, ${KILIT_YAS_DK} dk'dan eski) — dokunulmadı"; exit 0; fi
    log "takılı eşleme (pid $ESKI, kilit ${KILIT_YAS_DK} dk'dan eski) sonlandırıldı; kilit devralınıyor"
    kill -TERM "$ESKI" 2>/dev/null
    for _ in 1 2 3 4 5; do kill -0 "$ESKI" 2>/dev/null || break; sleep 1; done
    kill -0 "$ESKI" 2>/dev/null && kill -KILL "$ESKI" 2>/dev/null
    [ -f "$DURUM/ilk-sapma" ] || echo "$SIMDI" > "$DURUM/ilk-sapma"
  fi
  mv "$KILIT" "$KILIT.kaldirildi-$KOSU_ID" 2>/dev/null; mkdir "$KILIT" || { log "kilit alınamadı"; exit 1; }
fi
echo $$ > "$KILIT/pid"
echo "$KOSU_ID" > "$KILIT/kosu-id"
UZAK_KILIT_ALINDI=0
temizle(){
  if [ "$UZAK_KILIT_ALINDI" = "1" ]; then uzak_kilit birak >/dev/null 2>&1; UZAK_KILIT_ALINDI=0; fi
  rm -f "$KILIT/pid" "$KILIT/kosu-id"; rmdir "$KILIT" 2>/dev/null
}
trap temizle EXIT
trap 'exit 143' TERM INT HUP

# ProBook'ta yardımcıyı koşturur: stdin = ortak + uzak betik. uzak <komut> [ek...]
# Argümanlar uzak kabukta yeniden ayrıştırılır → printf %q ile tırnaklanır.
uzak(){
  local komut="$1" arg; shift
  arg="$(printf '%q ' "$komut" "$UZAK_NODE" "$UZAK_REPO" "$@")"
  cat "$BETIK_DIZIN/kanonik-ortak.sh" "$BETIK_DIZIN/kanonik-uzak.sh" \
    | zaman_asimli "$UZAK_SN" "${SSH[@]}" "bash -s -- $arg"
}
# Ortak kabul kilidi (probook-kilit.sh: ~/.kabul.lock, O_EXCL). uzak_kilit al|birak [kosu-id]
uzak_kilit(){
  local arg
  arg="$(printf '%q ' "$1" "${2:-$KOSU_ID}" "$(hostname)" "$$")"
  zaman_asimli "$KILIT_SN" "${SSH[@]}" "bash -s $arg" < "$REPO/tools/pardus/probook-kilit.sh"
}
rsync_kos(){ zaman_asimli "$RSYNC_SN" rsync "$@"; }

# Özet 'm=<imza|->;k=<sürüm|->' bileşenleri (biçim dışı → '-')
ozet_al(){ # ozet_al <m|k> <özet>
  local o="$2" x
  case "$o" in m=*";k="*) ;; *) printf '%s' "-"; return 0 ;; esac
  if [ "$1" = "m" ]; then x="${o#m=}"; printf '%s' "${x%%;k=*}"; else printf '%s' "${o##*;k=}"; fi
}

# --- Bildirim / sapma izi ------------------------------------------------------------------------
sapma_kaydet(){ [ -f "$DURUM/ilk-sapma" ] || echo "$SIMDI" > "$DURUM/ilk-sapma"; }
sapma_temizle(){ rm -f "$DURUM/ilk-sapma" "$DURUM/bildirildi" "$DURUM/son-hata"; }
bildir_gerekirse(){
  local mesaj="$1" ilk son
  [ -f "$DURUM/bildirildi" ] && return 0
  ilk=$(cat "$DURUM/ilk-sapma" 2>/dev/null || echo "$SIMDI")
  [ $((SIMDI - ilk)) -ge "$BEKLE_SN" ] || return 0
  son=$(cat "$DURUM/son-bildirim" 2>/dev/null || echo 0)
  [ $((SIMDI - son)) -ge "$ARALIK_SN" ] || return 0
  [ "${EMPP_BILDIRIM:-1}" != "0" ] && [ -x "$BILDIR" ] || return 0
  if "$BILDIR" bekci "$mesaj" -b "ProBook kanonik" -p yuksek -e warning >/dev/null 2>&1; then
    echo "$SIMDI" > "$DURUM/son-bildirim"; : > "$DURUM/bildirildi"
    soyle "bekci bildirimi gönderildi"
  fi
}
hata(){ # hata <mesaj> — sapmayı kaydeder, bildirir, rc=1 ile çıkar (duraklatma KALIR)
  sapma_kaydet
  if [ "$(cat "$DURUM/son-hata" 2>/dev/null)" != "$1" ]; then log "$1"; echo "$1" > "$DURUM/son-hata"; else soyle "$1"; fi
  bildir_gerekirse "$1"
  exit 1
}
duraklat_kaldir(){
  local s
  s=$(uzak duraklat-kaldir "$IMZA_ONEK" "$KOSU_ID" 2>/dev/null) || return 0
  [ "$s" = "KALDIRILDI" ] && log "duraklatma kaldırıldı (kendi bayrağımız)"
  return 0
}

# --- ProBook durumu (tek ssh) --------------------------------------------------------------------
PB_MOTOR=""; PB_KABUK=""; PB_DAMGA=""; PB_BAYRAK=""; PB_MSURUM=""
ucuz_oku(){
  local out rc
  out=$(uzak oku 2>/dev/null); rc=$?
  PB_MOTOR=""; PB_KABUK=""; PB_DAMGA=""; PB_BAYRAK=""; PB_MSURUM=""
  [ "$rc" -eq 0 ] && printf '%s\n' "$out" | grep -q '^MOTOR=' || return 1
  PB_MOTOR=$(printf '%s\n' "$out" | sed -n 's/^MOTOR=//p' | head -1)
  PB_KABUK=$(printf '%s\n' "$out" | sed -n 's/^KABUK=//p' | head -1)
  PB_DAMGA=$(printf '%s\n' "$out" | sed -n 's/^DAMGA=//p' | head -1)
  PB_BAYRAK=$(printf '%s\n' "$out" | sed -n 's/^BAYRAK=//p' | head -1)
  PB_MSURUM=$(printf '%s\n' "$out" | sed -n 's/^MSURUM=//p' | head -1)
  [ "$PB_MSURUM" != "yok" ] || PB_MSURUM=""
  return 0
}
oku_yedekli(){ # ucuz_oku + bayat LAN adresinde Tailscale'e düşme; OKU_RC döner
  ucuz_oku; OKU_RC=$?
  if [ "$OKU_RC" -ne 0 ] && [ -z "${KANONIK_ESLE_SSH:-}" ] && [ "$HOST" != "$TAILSCALE_HOST" ]; then
    # run-agent.sh PROBOOK_HOST'u ajan başlarken seçer (ofiste LAN); Mac sonra ağ değiştirdiyse bayat kalır.
    soyle "ProBook $HOST'ta yok — Tailscale ($TAILSCALE_HOST) deneniyor"
    HOST="$TAILSCALE_HOST"; ssh_kur
    ucuz_oku; OKU_RC=$?
  fi
}
kendi_bayrak(){ case "$PB_BAYRAK" in "$IMZA_ONEK"*) return 0 ;; esac; return 1; }

# --- --kapat: eşleme yok, yalnız kendi duraklatmamızı bırak ----------------------------------------
if [ "$KAPAT" = "1" ]; then
  oku_yedekli
  if [ "$OKU_RC" -ne 0 ]; then soyle "kapat: ProBook'a ulaşılamadı — iş yok"; exit 0; fi
  sapma_temizle
  if kendi_bayrak; then duraklat_kaldir; else soyle "kapat: kendi bayrağımız yok"; fi
  exit 0
fi

# --- Mac (merkez) durumu -------------------------------------------------------------------------
MAC_MOTOR=$(node -e "$MOTOR_JS" "$MOTOR_YOL" 2>/dev/null) || MAC_MOTOR=yok
[ -n "$MAC_MOTOR" ] || MAC_MOTOR=yok
KABUK_JS='const K=require(process.argv[1]+"/src/packaging/okuyucu-kabugu.js");K.kanonikKabukYukle(process.argv[2]).then(function(k){console.log(k?k.surum+" "+k.dizin:"yok")},function(){console.log("yok")})'
mac_kabuk(){
  local b
  b=$(node -e "$KABUK_JS" "$REPO" "$KABUK_YOL" 2>/dev/null) || b=yok
  [ -n "$b" ] || b=yok
  KABUK_BILGI="$b"
  MAC_KABUK="${b%% *}"
  KABUK_KAYNAK="${b#* }"
  [ "$MAC_KABUK" != "yok" ] || KABUK_KAYNAK=""
}
mac_kabuk
mac_motor_surum(){
  node -e 'try{console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).surum||"")}catch(e){console.log("")}' "$MOTOR_YOL" 2>/dev/null
}
damga_ozeti(){ # motor imzası + kabuk sürümü; yok → '-'
  local m="$1" k="$2"
  [ "$m" != "yok" ] || m="-"
  [ "$k" != "yok" ] || k="-"
  printf 'm=%s;k=%s' "$m" "$k"
}
ISTENEN="$(damga_ozeti "$MAC_MOTOR" "$MAC_KABUK")"
SON_ESIT=$(cat "$DURUM/son-esit" 2>/dev/null || echo "")

# Bir bileşen Mac'te ŞİMDİ okunamıyor ama DAHA ÖNCE biliniyorsa (son-esit ya da ProBook damgası) bu
# GEÇİCİ okuma sayılır (kanonik.json yazma anı vb.): hiçbir şey değiştirilmez. Hiç bilinmemişse
# (Mac'te o bileşen yok) bileşen yok sayılır.
bilinen(){ [ "$(ozet_al "$1" "$SON_ESIT")" != "-" ] || [ "$(ozet_al "$1" "$PB_DAMGA")" != "-" ]; }
gecici_yok(){
  GECICI=""
  if [ "$MAC_MOTOR" = "yok" ] && bilinen m; then GECICI="motor"; fi
  if [ "$MAC_KABUK" = "yok" ] && bilinen k; then GECICI="${GECICI:+$GECICI,}kabuk"; fi
}

oku_yedekli
if [ "$OKU_RC" -ne 0 ]; then
  gecici_yok
  if [ -n "$GECICI" ]; then
    soyle "Mac kanoniği anlık doğrulanamadı ($GECICI) ve ProBook'a ulaşılamadı — önceki durum korundu, işlem yok"; exit 0
  fi
  if [ "$MAC_MOTOR" = "yok" ] && [ "$MAC_KABUK" = "yok" ]; then
    soyle "Mac'te doğrulanmış kanonik yok (motor/kabuk) — kıyas yok"; exit 0
  fi
  if [ "$SON_ESIT" = "$ISTENEN" ]; then
    soyle "ProBook'a ulaşılamadı; Mac kanoniği son doğrulanan eşit durumdan değişmedi ($ISTENEN) — sapma yok"
    exit 0
  fi
  [ "$KURU" = "1" ] && { soyle "kuru koşu: ProBook'a ulaşılamadı (Mac $ISTENEN, son eşit ${SON_ESIT:-yok})"; exit 0; }
  hata "ProBook'a ulaşılamadı — Mac kanoniği ($ISTENEN) son eşit durumdan (${SON_ESIT:-yok}) farklı; duraklatma YAZILAMADI, ProBook eski motorla üretebilir"
fi

gecici_yok
if [ -n "$GECICI" ]; then
  # Kendi duraklatmamız sürüyorsa (önceki koşu düşmüş) bayrak KALIR; bildirim yolu açık (rc 1).
  if [ "$KURU" != "1" ] && kendi_bayrak; then
    hata "Mac kanoniği anlık doğrulanamıyor ($GECICI) — ProBook DURAKLATILMIŞ kalır; damga ve durum korundu, sonraki nabızda yeniden denenecek"
  fi
  soyle "Mac kanoniği anlık doğrulanamadı ($GECICI) — önceki durum korundu, bu nabızda işlem yok"; exit 0
fi
if [ "$MAC_MOTOR" = "yok" ] && [ "$MAC_KABUK" = "yok" ]; then
  soyle "Mac'te doğrulanmış kanonik yok (motor/kabuk) — kıyas yok"
  if [ "$KURU" != "1" ]; then
    sapma_temizle
    if kendi_bayrak; then duraklat_kaldir; fi
  fi
  exit 0
fi

FARK=""
if [ "$MAC_MOTOR" != "yok" ] && [ "$PB_MOTOR" != "$MAC_MOTOR" ]; then FARK="$FARK motor"; fi
if [ "$MAC_KABUK" != "yok" ] && [ "$PB_KABUK" != "$MAC_KABUK" ]; then FARK="$FARK kabuk"; fi
DAMGA_FARK=0
[ "$PB_DAMGA" = "$ISTENEN" ] || DAMGA_FARK=1

if [ -z "$FARK" ]; then
  # --kuru HİÇBİR durumu değiştirmez: son-esit yazmaz, sapma/bildirim sayacını (ilk-sapma, bildirildi) sıfırlamaz.
  if [ "$KURU" != "1" ]; then
    echo "$ISTENEN" > "$DURUM/son-esit"
    sapma_temizle
    # Önceki başarısız koşudan KALAN kendi bayrağımız (imza öneki) varsa şimdi kalkar; başkasınınkine dokunulmaz.
    if kendi_bayrak; then duraklat_kaldir; fi
  fi
  if [ "$DAMGA_FARK" = "0" ]; then soyle "eşit ($ISTENEN) — iş yok"; exit 0; fi
fi
log "Mac: $ISTENEN | ProBook: motor=${PB_MOTOR:-yok} kabuk=${PB_KABUK:-yok} damga=${PB_DAMGA:-yok} |" \
  "fark:${FARK:- (yalnız damga)}"
if [ "$KURU" = "1" ]; then log "kuru koşu: eşleme yapılmadı"; exit 0; fi

# --- Yalnız İLERİ: Mac kanoniği ProBook'unkinden kesin yeni olmalı --------------------------------
# surumSec her yeni sha için kesin yüksek sürüm zorlar; eşit/düşük sürüm = bayat ya da ayrışmış Mac
# (ikinci Mac ajanı). Sürüm okunamıyorsa (ProBook'ta eski biçim) kıyas yok → izin (log'lanır).
kiyas(){ # kiyas <mac> <probook> → 1 Mac yeni · 0 eşit · -1 Mac eski · ? kıyaslanamadı
  if [ -z "$1" ] || [ -z "$2" ]; then printf '?'; return 0; fi
  node -e 'const M=require(process.argv[1]+"/src/packaging/motor-surumu.js");const c=M.surumKiyasla(process.argv[2],process.argv[3]);process.stdout.write(c===null?"?":String(c))' \
    "$REPO" "$1" "$2" 2>/dev/null || printf '?'
}
if [ -n "$FARK" ] && [ "${KANONIK_ESLE_GERI:-0}" != "1" ]; then
  GERI=""
  case "$FARK" in *motor*)
    if [ -n "$PB_MOTOR" ] && [ "$PB_MOTOR" != "yok" ]; then
      MS="$(mac_motor_surum)"
      case "$(kiyas "$MS" "$PB_MSURUM")" in
        1) ;;
        "?") soyle "motor sürüm sırası doğrulanamadı (Mac '${MS:-?}', ProBook '${PB_MSURUM:-?}') — izin verildi" ;;
        *) GERI="$GERI motor (Mac $MS ≤ ProBook $PB_MSURUM)" ;;
      esac
    fi ;;
  esac
  case "$FARK" in *kabuk*)
    if [ -n "$PB_KABUK" ] && [ "$PB_KABUK" != "yok" ]; then
      case "$(kiyas "$MAC_KABUK" "$PB_KABUK")" in
        1) ;;
        "?") soyle "kabuk sürüm sırası doğrulanamadı (Mac '$MAC_KABUK', ProBook '$PB_KABUK') — izin verildi" ;;
        *) GERI="$GERI kabuk (Mac $MAC_KABUK ≤ ProBook $PB_KABUK)" ;;
      esac
    fi ;;
  esac
  if [ -n "$GERI" ]; then
    hata "Mac kanoniği ProBook'tan ileri değil (geride ya da aynı sürümde:$GERI); HİÇBİR ŞEY yazılmadı (bayat ya da ikinci Mac?). Bilinçli geri alma: KANONIK_ESLE_GERI=1"
  fi
fi

# --- Fail-closed: önce duraklat ------------------------------------------------------------------
if [ -n "$FARK" ]; then
  sapma_kaydet
  D=$(uzak duraklat "$IMZA" 2>/dev/null) || D=""
  case "$D" in
    KOYDUK) log "ProBook ajanı duraklatıldı (bayrak: biz koyduk)" ;;
    VAR*) log "ProBook zaten duraklatılmış (${D#VAR }) — bayrağa dokunulmadı" ;;
    *) log "UYARI: ProBook duraklatılamadı (ssh)" ;;
  esac
fi

# --- Damga ÖNCE (kilit gerektirmez): bayrak yazılamasa / kilit meşgul olsa da ProBook merkezi bilir ---
# Yazılamazsa DUR: damgasız veri aktarımı ProBook runner'ının yedek kapısını (sapmaHesapla) kör eder.
Z="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
M_DEGER="$MAC_MOTOR"; [ "$M_DEGER" != "yok" ] || M_DEGER="-"
K_DEGER="$MAC_KABUK"; [ "$K_DEGER" != "yok" ] || K_DEGER="-"
if ! uzak damga-yaz "$M_DEGER" "$K_DEGER" "$Z" "kanonik-esle@$(hostname -s)" >/dev/null 2>&1; then
  hata "merkez damgası yazılamadı — veri aktarılmadı${FARK:+, ProBook DURAKLATILMIŞ kalır}"
fi
if [ -z "$FARK" ]; then
  log "yalnız damga yazıldı ($ISTENEN)"
  exit 0
fi

# --- Kilit ---------------------------------------------------------------------------------------
# Eski (takılı) koşunun sızdırdığı uzak kilit yalnız kendi damgasıyla bırakılır.
if [ -n "$ESKI_KOSU_ID" ]; then uzak_kilit birak "$ESKI_KOSU_ID" >/dev/null 2>&1; fi
# ALINDI `al`dan ÖNCE işaretlenir: yanıt kaybolsa (ssh düştü) bile çıkışta `birak` denenir.
UZAK_KILIT_ALINDI=1
K=$(uzak_kilit al 2>/dev/null); KRC=$?
if [ "$KRC" -eq 3 ]; then UZAK_KILIT_ALINDI=0; fi # 3 = başkası tutuyor (bizim değil)
if [ "$KRC" -eq 3 ]; then
  hata "kabul kilidi meşgul (${K:-?}) — kanonik sapması beklemede, ProBook duraklatılmış"
elif [ "$KRC" -ne 0 ]; then
  hata "kabul kilidi alınamadı (rc=$KRC ${K:-?}) — kanonik sapması beklemede, ProBook duraklatılmış"
fi
uzak hazirla >/dev/null 2>&1

# --- Veri sonra, kanonik.json en son -------------------------------------------------------------
RC=0
case "$FARK" in *motor*)
  MOTOR_DIZIN="$(dirname "$MOTOR_YOL")"
  rsync_kos -a -c --partial-dir=.kismi --timeout=120 ${RSH[@]+"${RSH[@]}"} \
    "$MOTOR_DIZIN/43e23fce2b7009474555a77.js" "$MOTOR_HEDEF" >>"$LOGF" 2>&1 || RC=$?
  if [ "$RC" = "0" ]; then
    while IFS= read -r ESLIK_AD; do
      [ -n "$ESLIK_AD" ] || continue
      rsync_kos -a -c --partial-dir=.kismi --timeout=120 ${RSH[@]+"${RSH[@]}"} \
        "$MOTOR_DIZIN/$ESLIK_AD" "$MOTOR_HEDEF" >>"$LOGF" 2>&1 || { RC=$?; break; }
    done < <(node -e "$ESLIK_JS" "$MOTOR_YOL" 2>/dev/null)
  fi
  log "motor rsync rc=$RC ($MAC_MOTOR)" ;;
esac
case "$FARK" in *kabuk*)
  if [ "$RC" = "0" ]; then
    KABUK_AD="$(basename "$KABUK_KAYNAK")"
    case "$KABUK_AD" in
      ''|*[!A-Za-z0-9._+-]*) hata "kabuk dizin adı güvensiz ('$KABUK_AD') — uzak yola konmadı, ProBook DURAKLATILMIŞ kalır" ;;
    esac
    KRC2=0
    rsync_kos -a -c --partial-dir=.kismi --timeout=120 ${RSH[@]+"${RSH[@]}"} \
      "$KABUK_KAYNAK/" "${KABUK_HEDEF}${KABUK_AD}/" >>"$LOGF" 2>&1 || KRC2=$?
    log "kabuk rsync rc=$KRC2 ($MAC_KABUK)"; RC=$KRC2
  fi ;;
esac
if [ "$RC" = "0" ]; then
  case "$FARK" in *motor*)
    rsync_kos -a --timeout=120 ${RSH[@]+"${RSH[@]}"} "$MOTOR_YOL" "${MOTOR_HEDEF}kanonik.json" >>"$LOGF" 2>&1 || RC=$? ;;
  esac
  case "$FARK" in *kabuk*)
    [ "$RC" != "0" ] || rsync_kos -a --timeout=120 ${RSH[@]+"${RSH[@]}"} "$KABUK_YOL" "${KABUK_HEDEF}kanonik.json" >>"$LOGF" 2>&1 || RC=$? ;;
  esac
fi

# --- Doğrula: ProBook node'uyla `on` rc 0 + durumun yeniden okunması ------------------------------
BILESEN=""
[ "$MAC_MOTOR" = "yok" ] || BILESEN="motor"
[ "$MAC_KABUK" = "yok" ] || BILESEN="${BILESEN:+$BILESEN,}kabuk"
if [ "$RC" != "0" ]; then
  hata "kanonik aktarımı düştü (rsync rc=$RC; fark:$FARK) — ProBook DURAKLATILMIŞ kalır"
fi
uzak dogrula "$BILESEN" >/dev/null 2>&1; DRC=$?
mac_kabuk
MAC_MOTOR2=$(node -e "$MOTOR_JS" "$MOTOR_YOL" 2>/dev/null) || MAC_MOTOR2=yok
[ -n "$MAC_MOTOR2" ] || MAC_MOTOR2=yok
ucuz_oku || { PB_MOTOR=""; PB_KABUK=""; }
if [ "$DRC" != "0" ]; then
  hata "ProBook'ta kanonik doğrulanamadı (motor-kanonik.js / kabuk-kanonik.js rc≠0; fark:$FARK) — ProBook DURAKLATILMIŞ kalır"
fi
# Başarı için Mac okuması da bu anda sağlam olmalı: doğrulamada okunamayan Mac bileşeni "eşit" sayılmaz.
case "$BILESEN" in *motor*)
  [ "$MAC_MOTOR2" != "yok" ] || hata "Mac motor kanoniği doğrulama sırasında okunamadı — eşitlendi denmez, ProBook DURAKLATILMIŞ kalır; sonraki nabızda yeniden denenecek" ;;
esac
case "$BILESEN" in *kabuk*)
  [ "$MAC_KABUK" != "yok" ] || hata "Mac kabuk kanoniği doğrulama sırasında okunamadı — eşitlendi denmez, ProBook DURAKLATILMIŞ kalır; sonraki nabızda yeniden denenecek" ;;
esac
ISTENEN2="$(damga_ozeti "$MAC_MOTOR2" "$MAC_KABUK")"
if { [ "$MAC_MOTOR2" = "yok" ] || [ "$PB_MOTOR" = "$MAC_MOTOR2" ]; } && { [ "$MAC_KABUK" = "yok" ] || [ "$PB_KABUK" = "$MAC_KABUK" ]; }; then
  echo "$ISTENEN2" > "$DURUM/son-esit"
  sapma_temizle
  log "eşitlendi ($ISTENEN2) ve ProBook node'uyla doğrulandı"
  uzak_kilit birak >/dev/null 2>&1; UZAK_KILIT_ALINDI=0
  duraklat_kaldir
  exit 0
fi
hata "kanonik eşitlenmedi (Mac motor=$MAC_MOTOR2 kabuk=$MAC_KABUK / ProBook motor=${PB_MOTOR:-yok} kabuk=${PB_KABUK:-yok}) — ProBook DURAKLATILMIŞ kalır"
