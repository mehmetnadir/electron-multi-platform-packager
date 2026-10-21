#!/bin/bash
# kanonik-esle.sh'ın ProBook TARAFI — `bash -s -- <komut> <node|-> <repo|-> [ek...]` ile koşar.
# stdin = kanonik-ortak.sh + bu dosya (ProBook'ta repo eski/yok olsa da çalışsın diye betik her
# çağrıda taşınır; MOTOR_JS ortak dosyadan gelir). Komutlar:
#   oku                          MOTOR=<imza|yok> · KABUK=<sürüm|yok> · DAMGA=<m=…;k=…|yok> · BAYRAK=<ilk satır|yok>
#                                · MSURUM=<motor kanoniğinin sürümü|yok> (yalnız-ileri kıyası için)
#   dogrula [motor,kabuk]        ProBook node'uyla motor-kanonik.js / kabuk-kanonik.js `on` (rc 0 = tamam)
#   hazirla                      ~/.empp-agent/{motor,kabuk} dizinleri
#   duraklat <imza>              duraklatma bayrağını koyar (varsa dokunmaz): KOYDUK | VAR <ilk satır>
#   duraklat-kaldir <önek> <id>  ÖNCE kenara alır (atomik mv), SONRA sahibini sınar: <önek> ile başlıyorsa
#                                kenarda kalır (silmez) → KALDIRILDI; değilse yerine döner → BASKASININ | YOK
#   damga-yaz <imza|-> <sürüm|-> <zaman> <yazan>   ~/.empp-agent/merkez-kanonik.json (atomik)
# Stdin betiğin kendisidir: komutlar </dev/null ile koşar (kalan betiği yutmasın).
set -u
KOMUT="${1:-}"
N="${2:--}"
R="${3:--}"
shift 3 2>/dev/null || true
[ "$N" = "-" ] && N="$HOME/empp-serit/node/bin/node"
[ "$R" = "-" ] && R="$HOME/empp-serit/repo"
EA="$HOME/.empp-agent"
BAYRAK="$EA/duraklat.istek"
case "$KOMUT" in
  oku)
    M=$("$N" -e "$MOTOR_JS" "$EA/motor/kanonik.json" 2>/dev/null </dev/null)
    echo "MOTOR=${M:-yok}"
    K=$("$N" "$R/tools/pardus/kabuk-kanonik.js" on "$EA/kabuk/kanonik.json" 2>/dev/null </dev/null \
      | sed -n 's/^kabuk: kanonik \([^ ]*\) .*/\1/p' | head -1)
    echo "KABUK=${K:-yok}"
    D=$("$N" -e 'try{const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log("m="+(d.motorImza||"-")+";k="+(d.kabukSurum||"-"))}catch(e){console.log("yok")}' "$EA/merkez-kanonik.json" 2>/dev/null </dev/null)
    echo "DAMGA=${D:-yok}"
    MS=$("$N" -e 'try{console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).surum||"")}catch(e){console.log("")}' "$EA/motor/kanonik.json" 2>/dev/null </dev/null)
    echo "MSURUM=${MS:-yok}"
    B=$(head -1 "$BAYRAK" 2>/dev/null)
    echo "BAYRAK=${B:-yok}"
    ;;
  dogrula)
    BILESEN="${1:-motor,kabuk}"
    RC=0
    case "$BILESEN" in *motor*)
      "$N" "$R/tools/pardus/motor-kanonik.js" on "$EA/motor/kanonik.json" >/dev/null 2>&1 </dev/null || RC=1 ;;
    esac
    case "$BILESEN" in *kabuk*)
      "$N" "$R/tools/pardus/kabuk-kanonik.js" on "$EA/kabuk/kanonik.json" >/dev/null 2>&1 </dev/null || RC=1 ;;
    esac
    exit "$RC"
    ;;
  hazirla)
    mkdir -p "$EA/motor" "$EA/kabuk"
    ;;
  duraklat)
    IMZA="${1:?imza}"
    mkdir -p "$EA"
    if ( set -o noclobber; printf '%s\n' "$IMZA" > "$BAYRAK" ) 2>/dev/null; then
      echo KOYDUK
    else
      echo "VAR $(head -1 "$BAYRAK" 2>/dev/null)"
    fi
    ;;
  duraklat-kaldir)
    ONEK="${1:?önek}"
    ID="${2:?id}"
    # Kontrol-sonra-taşı yarışı yok: önce mv ile bayrağı AL (atomik), sonra sahibine bak. Başkasınınkiyse
    # geri koy (mv -n: bu arada yeni bayrak yazıldıysa ezme; o zaman alınan .baskasi- adıyla saklanır).
    T="$BAYRAK.alindi-$ID"
    if mv "$BAYRAK" "$T" 2>/dev/null; then
      case "$(head -1 "$T" 2>/dev/null)" in
        "$ONEK"*)
          mv "$T" "$BAYRAK.kaldirildi-$ID" && echo KALDIRILDI ;;
        *)
          mv -n "$T" "$BAYRAK" 2>/dev/null
          [ ! -e "$T" ] || mv "$T" "$BAYRAK.baskasi-$ID"
          echo BASKASININ ;;
      esac
    else
      echo YOK
    fi
    ;;
  damga-yaz)
    "$N" -e 'const a=process.argv.slice(1);const o={};if(a[0]!=="-"){o.motorSha12=a[0].split("+")[0];o.motorImza=a[0]}if(a[1]!=="-")o.kabukSurum=a[1];o.zaman=a[2];o.yazan=a[3];const f=require("fs"),p=require("path").join(process.env.HOME,".empp-agent","merkez-kanonik.json");f.mkdirSync(require("path").dirname(p),{recursive:true});const t=p+".tmp-"+process.pid;try{f.writeFileSync(t,JSON.stringify(o,null,1)+"\n");f.renameSync(t,p)}catch(e){try{f.unlinkSync(t)}catch(_){}throw e}' "${1:--}" "${2:--}" "${3:?zaman}" "${4:?yazan}" </dev/null
    ;;
  *)
    echo "bilinmeyen komut: $KOMUT" >&2
    exit 2
    ;;
esac
