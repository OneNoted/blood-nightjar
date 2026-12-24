#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out=build/site
rm -rf "$out"
mkdir -p "$out/guide" "$out/open"

blood build -o build/nightjar
blood build nightjar.wasm --target wasm32-unknown-unknown --emit cdylib --opt z -o build/nightjar.wasm
nightjar=build/nightjar
bracken=examples/bracken

$nightjar atlas $bracken 20261221 07:00 300 build/bracken.html --replace --guide web --engine build/nightjar.wasm \
    --variants examples/guide.csv --include-step-free --with-recovery --demand examples/operations/demand.csv \
    --capacity examples/operations/capacity.csv --delays examples/operations/delays.csv

parts=$(mktemp -d)
trap 'rm -rf "$parts"' EXIT
escape() { sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }

sed -n 's/.*id="inputs-data">{"files":\({.*}\),"request":.*/\1/p' build/bracken.html > "$out/bracken.json"
[ -s "$out/bracken.json" ]

$nightjar stops $bracken | awk -F '  +' '$3 != "station" && $1 != "DH" { print $2 "\t" $1 }' | LC_ALL=C sort > "$parts/stops"
for chosen in RID PARK; do
    escape < "$parts/stops" | awk -F '\t' -v chosen=$chosen '
        { print "          <option value=\"" $2 "\"" ($2 == chosen ? " selected" : "") ">" $1 "</option>" }' > "$parts/stops $chosen"
done
sed -n '/<svg id="map"/,/^      <\/svg>/p' web/index.html > "$parts/map"
$nightjar plan $bracken RID PARK 2026-12-21 07:56 | escape > "$parts/plan"

$nightjar study $bracken examples/operations/protect.csv examples/operations/demand.csv --updates examples/updates/channel.json | escape | awk -F '  +' '
    BEGIN { print "      <tbody>" }
    $2 ~ /^[0-9]+$/ && NF >= 6 {
        style = $6 == "gained" ? " class=\"won\"" : ($6 == "lost" ? " class=\"lost\"" : "")
        change = $6 == "gained" ? "now in time" : ($6 == "lost" ? "too late" : ($6 == "no change" ? "none" : $6))
        print "        <tr" style "><td>" $3 "</td><td>" $2 "</td><td>" ($4 == "-" ? "too late" : $4) "</td><td>" ($5 == "-" ? "too late" : $5) "</td><td>" change "</td></tr>"
    }
    END { print "      </tbody>" }' > "$parts/groups"

show() {
    printf '$ nightjar %s\n' "$*"
    $nightjar "$@"
}
{
    show recover $bracken RID PARK 2026-12-21 07:56 | sed '/^Lose 1 min 1 s at Glass/,$d'
    show board $bracken JCT 2026-12-21 08:15 3
} | escape > "$parts/session"

echo $(($(wc -c < build/nightjar.wasm) / 1000)) > "$parts/size"
awk "BEGIN { printf \"%.1f\", $(wc -c < build/bracken.html) / 1000000 }" > "$parts/weight"

fill() {
    awk -v parts="$parts" '{
        while (match($0, /[{][{][^}]*[}][}]/)) {
            file = parts "/" substr($0, RSTART + 2, RLENGTH - 4)
            printf "%s", substr($0, 1, RSTART - 1)
            rest = substr($0, RSTART + RLENGTH)
            between = ""
            while ((status = (getline line < file)) > 0) { printf "%s%s", between, line; between = "\n" }
            if (status < 0) { print "no part " file > "/dev/stderr"; exit 1 }
            close(file)
            $0 = rest
        }
        print
    }' "$1"
}
fill site/index.html > "$out/index.html"
fill site/open/index.html > "$out/open/index.html"

cp build/nightjar.wasm web/nightjar.js web/town.js "$out"
cp site/*.js site/style.css site/sofia.woff2 site/mark.svg site/*.png site/*.webp site/sitemap.xml "$out"
cp site/open/*.js "$out/open"
chmod 644 "$out/nightjar.wasm"

awk -v own="img-src 'self' data:" '
    FNR == NR { head = head $0 "\n"; next }
    /^<title>/ { printf "%s", head; next }
    /Content-Security-Policy/ { sub(/img-src data:/, own) }
    { print }' site/guide.html build/bracken.html > "$out/guide/index.html"
