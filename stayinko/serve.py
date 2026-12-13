from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit
import argparse
import base64
import binascii
import io
import json


def is_local_anon_key(key):
    try:
        _, payload, _ = key.split(".")
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return isinstance(claims, dict) and claims.get("role") == "anon"
    except (ValueError, binascii.Error):
        return False


class SiteHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, auth_config, **kwargs):
        self.auth_config = auth_config
        super().__init__(*args, **kwargs)

    def send_head(self):
        url = urlsplit(self.path)
        path = url.path
        legacy = {"/help": ("cat", "help"), "/housing": ("cat", "housing"),
                  "/search": ("cat", "housing"), "/write": ("compose", "1")}
        if path.rstrip("/") in legacy:
            key, value = legacy[path.rstrip("/")]
            query = [(name, item) for name, item in parse_qsl(url.query, keep_blank_values=True) if name != key]
            query.append((key, value))
            self.send_response(302)
            self.send_header("Location", "/community/?" + urlencode(query))
            self.end_headers()
            return None
        if path == "/auth-config.json":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(self.auth_config)))
            self.end_headers()
            return io.BytesIO(self.auth_config)
        if "." not in Path(path).name and not Path(self.translate_path(path)).exists():
            self.path = "/index.html"
        return super().send_head()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Serve the StayInKo frontend.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4173)
    parser.add_argument("--strictPort", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--auth-config", type=Path, help="Path to a development Supabase public configuration.")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent / "dist"
    config = {}
    if args.auth_config:
        try:
            config = json.loads(args.auth_config.read_text())
            project = urlsplit(config["url"])
            production = urlsplit(json.loads((root / "auth-config.json").read_text())["url"])
            key = config["publishableKey"]
            local = project.hostname in {"127.0.0.1", "localhost", "::1"}
            if (project.scheme != "https" and not (local and project.scheme == "http")
                    or not project.hostname or project.username or project.password
                    or project.hostname == production.hostname
                    or not (key.startswith("sb_publishable_") or local and is_local_anon_key(key))):
                raise ValueError("Use a local Supabase URL or a development HTTPS URL with a public key.")
            config = {"url": project.geturl(), "publishableKey": key,
                      "helpIntake": config.get("helpIntake") is True}
        except (OSError, ValueError, KeyError, AttributeError, TypeError) as error:
            parser.error(f"Invalid development auth configuration ({type(error).__name__}).")
    handler = partial(SiteHandler, directory=str(root), auth_config=json.dumps(config).encode())
    with ThreadingHTTPServer((args.host, args.port), handler) as server:
        print(f"StayInKo: http://{args.host}:{server.server_port}", flush=True)
        server.serve_forever()
