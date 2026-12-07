#!/usr/bin/env python3
"""Service PortalFlow pour passerelle (OpenWrt, Raspberry Pi, Linux).

API utilisée par l'application Android :
  GET  /portalflow/health -> {"name": ..., "apiVersion": "1"}
  GET  /portalflow/config -> {"redirectUrl": ...}
  POST /portalflow/config  {"redirectUrl": "https://..."}
  GET  /portalflow/go     -> redirection 302 vers l'URL enregistrée
                             (à utiliser comme destination dans votre portail)

Sécurité : seuls les clients du réseau local (adresses privées) sont acceptés.
Démarrage : python3 portalflow_gateway.py [port]   (port par défaut : 8787)
"""
import ipaddress
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8787
STORE = os.environ.get("PORTALFLOW_STORE", os.path.join(os.path.dirname(os.path.abspath(__file__)), "portalflow.json"))
DEFAULT_URL = "https://www.facebook.com/"


def load():
    try:
        with open(STORE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"redirectUrl": DEFAULT_URL}


def save(data):
    tmp = STORE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f)
    os.replace(tmp, STORE)


def valid_target(value):
    try:
        u = urlparse(value)
    except ValueError:
        return False
    return u.scheme in ("http", "https") and "." in (u.hostname or "") and not u.username and not u.password and len(value) < 2048


class Handler(BaseHTTPRequestHandler):
    server_version = "PortalFlow/1"

    def _local_only(self):
        try:
            ip = ipaddress.ip_address(self.client_address[0].split("%")[0])
        except ValueError:
            return False
        return ip.is_private or ip.is_loopback or ip.is_link_local

    def _send(self, code, payload=None, headers=None):
        body = json.dumps(payload).encode() if payload is not None else b""
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self._local_only():
            return self._send(403, {"error": "local network only"})
        path = self.path.split("?")[0].rstrip("/")
        if path == "/portalflow/health":
            return self._send(200, {"name": "PortalFlow Gateway", "apiVersion": "1"})
        if path == "/portalflow/config":
            return self._send(200, load())
        if path == "/portalflow/go":
            return self._send(302, None, {"Location": load()["redirectUrl"]})
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if not self._local_only():
            return self._send(403, {"error": "local network only"})
        if self.path.split("?")[0].rstrip("/") != "/portalflow/config":
            return self._send(404, {"error": "not found"})
        try:
            length = min(int(self.headers.get("Content-Length", 0)), 4096)
            data = json.loads(self.rfile.read(length) or b"{}")
        except (ValueError, TypeError):
            return self._send(400, {"error": "invalid json"})
        target = str(data.get("redirectUrl", "")).strip()
        if not valid_target(target):
            return self._send(400, {"error": "invalid redirectUrl"})
        save({"redirectUrl": target})
        self._send(200, {"ok": True, "redirectUrl": target})

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.client_address[0], fmt % args))


if __name__ == "__main__":
    print(f"PortalFlow Gateway sur le port {PORT} (config : {STORE})")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
