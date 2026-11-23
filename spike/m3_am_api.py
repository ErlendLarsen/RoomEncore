"""M3 spike: call the Apple Music API with the web player token. Usage: m3_am_api.py <path> [POST json]. Throwaway."""
import json, os, sys, urllib.error, urllib.request

dev = open(".tokens/am_dev_token").read().strip()
user = open(".tokens/am_user_token").read().strip() if os.path.exists(".tokens/am_user_token") else None


def call(path: str, method: str = "GET", body: dict | None = None):
    headers = {
        "Authorization": f"Bearer {dev}",
        "Origin": "https://music.apple.com",
        "Referer": "https://music.apple.com/",
        "User-Agent": "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15",
    }
    if user:
        headers["Music-User-Token"] = user
    data = json.dumps(body).encode() if body is not None else None
    if data:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request("https://amp-api.music.apple.com" + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read()
            return r.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:500]


if __name__ == "__main__":
    method = sys.argv[2] if len(sys.argv) > 2 else "GET"
    body = json.loads(sys.argv[3]) if len(sys.argv) > 3 else None
    status, out = call(sys.argv[1], method, body)
    print(status)
    print(json.dumps(out, indent=1)[:6000] if not isinstance(out, str) else out)
