#!/bin/sh
# Test local des scripts (sans routeur) avec de faux uci / jsonfilter / pidof.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
FILES="$HERE/../files"
T=$(mktemp -d)
export PF_ROOT="$T/root"
mkdir -p "$PF_ROOT" "$T/bin"
cp -r "$FILES/." "$PF_ROOT/"
mkdir -p "$PF_ROOT/etc/portalflow" "$PF_ROOT/etc/init.d"
printf 'secretkey123456\n' > "$PF_ROOT/etc/portalflow/key"
printf '#!/bin/sh\necho "$@" >> %s/nds.log\n' "$T" > "$PF_ROOT/etc/init.d/nodogsplash"; chmod +x "$PF_ROOT/etc/init.d/nodogsplash"

cat > "$T/bin/jsonfilter" <<'PY'
#!/usr/bin/env python3
import sys, json
a = sys.argv[1:]
src = None; expr = None
i = 0
while i < len(a):
    if a[i] == '-i': src = a[i+1]; i += 2
    elif a[i] == '-e': expr = a[i+1]; i += 2
    else: i += 1
try:
    data = json.load(open(src)) if src else json.loads(sys.stdin.read())
except Exception:
    sys.exit(1)
k = expr.replace('@.', '')
if k in data:
    print(data[k], end='')
    sys.exit(0)
sys.exit(1)
PY
cat > "$T/bin/uci" <<PY
#!/usr/bin/env python3
import sys, json, os
db = "$T/uci.json"
d = json.load(open(db)) if os.path.exists(db) else {}
a = [x for x in sys.argv[1:] if x != '-q']
if a[0] == 'get':
    if a[1] in d: print(d[a[1]]); sys.exit(0)
    sys.exit(1)
if a[0] == 'set':
    k, v = a[1].split('=', 1); d[k] = v; json.dump(d, open(db, 'w'))
sys.exit(0)
PY
printf '#!/bin/sh\nexit 0\n' > "$T/bin/pidof"
chmod +x "$T/bin/"*
export PATH="$T/bin:$PATH"

fail=0
check() { if [ "$2" = "$3" ]; then echo "OK   $1"; else echo "FAIL $1 (attendu '$3', obtenu '$2')"; fail=1; fi; }
cgi() { # method key body
  printf '%s' "${3:-}" | env REQUEST_METHOD="$1" HTTP_X_PORTALFLOW_KEY="$2" CONTENT_LENGTH="${#3}" "$PF_ROOT/www-portalflow/portalflow/config"
}

out=$("$PF_ROOT/www-portalflow/portalflow/health")
case "$out" in *'"apiVersion":"1"'*) echo "OK   health"; ;; *) echo "FAIL health"; fail=1;; esac

out=$(cgi POST wrongkey '{"redirectUrl":"https://www.facebook.com/x"}')
case "$out" in *401*) echo "OK   mauvaise clé refusée"; ;; *) echo "FAIL clé"; fail=1;; esac

out=$(cgi POST secretkey123456 '{"redirectUrl":"javascript:alert(1)"}')
case "$out" in *400*) echo "OK   URL javascript: refusée"; ;; *) echo "FAIL url js"; fail=1;; esac

out=$(cgi POST secretkey123456 '{"redirectUrl":"https://x.com/a\"b"}')
case "$out" in *400*) echo "OK   URL avec guillemet refusée"; ;; *) echo "FAIL url quote"; fail=1;; esac

out=$(cgi POST secretkey123456 '{"redirectUrl":"https://www.facebook.com/share/18gSYXqUHQ/","shopName":"Boutique <b>Tanit</b> & Fils $authtarget","message":"Bienvenue chez nous"}')
case "$out" in *'"ok":true'*) echo "OK   config acceptée"; ;; *) echo "FAIL config: $out"; fail=1;; esac
sleep 3
check "redirecturl uci" "$(python3 -c "import json;print(json.load(open('$T/uci.json'))['nodogsplash.@nodogsplash[0].redirecturl'])")" "https://www.facebook.com/share/18gSYXqUHQ/"
check "gatewayname uci" "$(python3 -c "import json;print(json.load(open('$T/uci.json'))['nodogsplash.@nodogsplash[0].gatewayname'])")" "Boutique bTanitb  Fils authtarget"
grep -q 'href="$authtarget"' "$PF_ROOT/etc/nodogsplash/htdocs/splash.html" && echo "OK   splash contient \$authtarget" || { echo "FAIL splash authtarget"; fail=1; }
if grep -q '<b>' "$PF_ROOT/etc/nodogsplash/htdocs/splash.html"; then echo "FAIL HTML injecté"; fail=1; else echo "OK   HTML neutralisé"; fi
grep -q 'Fils' "$PF_ROOT/etc/nodogsplash/htdocs/splash.html" && echo "OK   nom affiché" || { echo "FAIL nom"; fail=1; }
grep -q restart "$T/nds.log" && echo "OK   nodogsplash redémarré" || { echo "FAIL restart"; fail=1; }

out=$(cgi GET "" "")
case "$out" in *facebook.com/share*) echo "OK   GET config"; ;; *) echo "FAIL GET: $out"; fail=1;; esac
out=$("$PF_ROOT/www-portalflow/portalflow/go")
case "$out" in *'302 Found'*'Location: https://www.facebook.com/share/18gSYXqUHQ/'*) echo "OK   redirection /go"; ;; *) echo "FAIL go: $out"; fail=1;; esac

rm -rf "$T"
[ "$fail" = 0 ] && echo "TOUS LES TESTS OK" || { echo "ECHECS"; exit 1; }
