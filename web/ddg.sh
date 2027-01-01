# Gets the DuckDuckGo app from DuckDuckGo's own releases, and installs it on this throwaway test phone only if it carries the signature DuckDuckGo names on its own site.
set -x
BT=$ANDROID_HOME/build-tools/$(ls $ANDROID_HOME/build-tools | grep -v rc | sort -V | tail -1); mkdir -p app; 
curl -sSfL https://api.github.com/repos/duckduckgo/Android/releases/latest -o app/rel.json; jq -r '.tag_name, (.assets[]|.name+" "+(.size|tostring))' app/rel.json
URL=$(jq -r '[.assets[]|select(.name|endswith(".apk"))|.browser_download_url][0]' app/rel.json); echo "$URL"
# GitHub only answers so many questions from one address. The file itself is always there, and its signature is checked below either way.
[ -n "$URL" ] || URL=https://github.com/duckduckgo/Android/releases/download/5.308.0/duckduckgo-5.308.0-play-release.apk
case "$URL" in https://github.com/duckduckgo/Android/releases/download/*) ;; *) echo "not from DuckDuckGo"; exit 3;; esac
curl -sSfL "$URL" -o app/ddg.apk; ls -la app
curl -sSfL https://duckduckgo.com/.well-known/assetlinks.json -o app/links.json; jq -r '.[]|.target|select(.package_name=="com.duckduckgo.mobile.android")|.sha256_cert_fingerprints[]' app/links.json | tr -d ':' | tr A-F a-f | sort -u > app/named.txt; cat app/named.txt
$BT/apksigner verify --print-certs app/ddg.apk | tee app/certs.txt; HAS=$(grep -m1 -oE 'SHA-256 digest: [0-9a-f]{64}' app/certs.txt | awk '{print $3}'); $BT/aapt2 dump badging app/ddg.apk | grep -m3 -E "^package|native-code|^sdkVersion"
if [ -n "$HAS" ] && grep -qx "$HAS" app/named.txt; then adb install -r -g app/ddg.apk; else echo "signature not named by DuckDuckGo, not installed"; exit 4; fi
