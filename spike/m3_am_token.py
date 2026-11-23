"""M3 spike: fetch the Apple Music web player's developer token and decode its claims. Throwaway."""
import base64, json, re, sys, urllib.request

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"


def get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8", "replace")


html = get("https://music.apple.com/us/browse")
scripts = re.findall(r'src="(/assets/index[^"]*\.js)"', html)
print("scripts:", scripts)
token = None
for s in scripts:
    js = get("https://music.apple.com" + s)
    for t in re.findall(r'(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)', js):
        body = t.split(".")[1]; body += "=" * (-len(body) % 4)
        claims = json.loads(base64.urlsafe_b64decode(body))
        print("found token iss", claims.get("iss"), claims)
        if claims.get("iss") == "AMPWebPlay":
            token = t
    if token:
        break
if not token:
    sys.exit("no token found")
payload = token.split(".")[1]
payload += "=" * (-len(payload) % 4)
print("claims:", json.loads(base64.urlsafe_b64decode(payload)))
open(".tokens/am_dev_token", "w").write(token)
print("saved .tokens/am_dev_token, length", len(token))
