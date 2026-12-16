"""Self-signed certificates made at test time with the openssl CLI."""

import subprocess
from pathlib import Path


def make_cert(dir: Path, san: str | None = "DNS:music.example.com",
              newkey: tuple[str, ...] = ("rsa:2048",)) -> tuple[Path, Path]:
    cert, key = dir / "cert.pem", dir / "key.pem"
    ext = ["-addext", f"subjectAltName={san}"] if san else []
    subprocess.run(["openssl", "req", "-x509", "-newkey", *newkey, "-nodes", "-days", "1",
                    "-subj", "/CN=music.example.com", "-keyout", str(key), "-out", str(cert),
                    *ext], check=True, capture_output=True)
    return cert, key
