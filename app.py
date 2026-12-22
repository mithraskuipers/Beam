import io
import ipaddress
import json
import mimetypes
import os
import socket
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from flask import Flask, jsonify, render_template, request, send_file, send_from_directory
from flask_socketio import SocketIO
from werkzeug.utils import secure_filename

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)
ITEMS_FILE = UPLOAD_DIR / "_items.json"

PORT = 5050
TLS_CERT = os.environ.get("BEAM_TLS_CERT")
TLS_KEY = os.environ.get("BEAM_TLS_KEY")
AUTO_HTTPS = os.environ.get("BEAM_AUTO_HTTPS") == "1"
URL_SCHEME = "https" if AUTO_HTTPS or (TLS_CERT and TLS_KEY) else "http"
MAX_SNIPPET_CHARS = 200_000
SNIPPET_LANGUAGES = {"text", "javascript", "python", "json", "html", "css", "sql", "bash", "typescript", "markdown"}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 1024 * 1024 * 1024  # 1 GB per upload
app.config["JSON_SORT_KEYS"] = False

socketio = SocketIO(
    app,
    cors_allowed_origins="*",
    async_mode="threading",
    max_http_buffer_size=1024 * 1024 * 1024,
)


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

def load_items():
    if ITEMS_FILE.exists():
        try:
            return json.loads(ITEMS_FILE.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            return []
    return []


def save_items(items):
    ITEMS_FILE.write_text(json.dumps(items, indent=2), encoding="utf-8")


def category_for(mimetype: str) -> str:
    if not mimetype:
        return "file"
    if mimetype.startswith("image/"):
        return "image"
    if mimetype.startswith("video/"):
        return "video"
    return "file"


def get_lan_ip() -> str:
    """Best-effort LAN IP so other devices on the same network can reach us."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def create_local_tls_certificate():
    """Create and cache a self-signed cert for this machine's local addresses."""
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import ec
        from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
    except ImportError as error:
        raise RuntimeError("HTTPS certificate generation needs cryptography. Run start.bat or install requirements.txt.") from error

    ip = get_lan_ip()
    hostname = socket.gethostname()
    cert_dir = BASE_DIR / ".beam_tls"
    cert_dir.mkdir(exist_ok=True)
    cert_path = cert_dir / "beam-local.crt"
    key_path = cert_dir / "beam-local.key"

    if cert_path.exists() and key_path.exists():
        try:
            cert = x509.load_pem_x509_certificate(cert_path.read_bytes())
            key = serialization.load_pem_private_key(key_path.read_bytes(), password=None)
            cert_public_key = cert.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
            key_public_key = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
            sans = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
            names = set(sans.get_values_for_type(x509.DNSName))
            addresses = set(sans.get_values_for_type(x509.IPAddress))
            if (
                cert_public_key == key_public_key
                and "localhost" in names
                and hostname in names
                and ipaddress.ip_address(ip) in addresses
                and cert.not_valid_after_utc > datetime.now(timezone.utc)
            ):
                fingerprint = cert.fingerprint(hashes.SHA256()).hex(":").upper()
                return str(cert_path), str(key_path), fingerprint
        except (OSError, ValueError, x509.ExtensionNotFound):
            pass

    private_key = ec.generate_private_key(ec.SECP256R1())
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    names = [x509.DNSName("localhost"), x509.DNSName(hostname)]
    ip_addresses = [ipaddress.ip_address("127.0.0.1")]
    try:
        current_ip = ipaddress.ip_address(ip)
        if current_ip not in ip_addresses:
            ip_addresses.append(current_ip)
    except ValueError:
        pass
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, hostname)])
    certificate = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=365))
        .add_extension(x509.SubjectAlternativeName(names + [x509.IPAddress(address) for address in ip_addresses]), critical=False)
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
        .sign(private_key, hashes.SHA256())
    )
    key_data = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    cert_data = certificate.public_bytes(serialization.Encoding.PEM)
    key_path.write_bytes(key_data)
    cert_path.write_bytes(cert_data)
    try:
        key_path.chmod(0o600)
    except OSError:
        pass
    fingerprint = certificate.fingerprint(hashes.SHA256()).hex(":").upper()
    return str(cert_path), str(key_path), fingerprint


# ---------------------------------------------------------------------------
# Pages
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/send")
def send_page():
    return render_template("sender.html")


@app.route("/receive")
def receive_page():
    return render_template("receiver.html")


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

@app.route("/api/info")
def api_info():
    ip = get_lan_ip()
    return jsonify(
        {
            "lan_ip": ip,
            "port": PORT,
            "sender_url": f"{URL_SCHEME}://{ip}:{PORT}/send",
            "receiver_url": f"{URL_SCHEME}://{ip}:{PORT}/receive",
        }
    )


@app.route("/api/qr")
def api_qr():
    import qrcode

    ip = get_lan_ip()
    url = f"{URL_SCHEME}://{ip}:{PORT}/send"
    img = qrcode.make(url, box_size=8, border=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return send_file(buf, mimetype="image/png")


@app.route("/api/items")
def api_items():
    items = load_items()
    items.sort(key=lambda it: it["timestamp"], reverse=True)
    for item in items:
        if item.get("category") == "snippet":
            try:
                item["text"] = (UPLOAD_DIR / item["stored_name"]).read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError):
                item["text"] = ""
    return jsonify(items)


@app.route("/api/snippets", methods=["POST"])
def create_snippet():
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"error": "Expected a JSON object"}), 400

    text = data.get("text")
    title = str(data.get("title") or "").strip()[:120]
    language = data.get("language", "text")
    if not isinstance(text, str) or not text.strip():
        return jsonify({"error": "Enter some text or code first."}), 400
    if len(text) > MAX_SNIPPET_CHARS:
        return jsonify({"error": "Snippets must be 200,000 characters or fewer."}), 413
    if not isinstance(language, str) or language not in SNIPPET_LANGUAGES:
        language = "text"

    uid = uuid4().hex[:10]
    stored_name = f"{uid}.txt"
    (UPLOAD_DIR / stored_name).write_text(text, encoding="utf-8")
    item = {
        "id": uid,
        "stored_name": stored_name,
        "original_name": title or f"{language.title()} snippet.txt",
        "mimetype": "text/plain",
        "category": "snippet",
        "language": language,
        "size": len(text.encode("utf-8")),
        "timestamp": datetime.now().astimezone().isoformat(),
        "url": f"/uploads/{stored_name}",
        "text": text,
    }
    items = load_items()
    items.append(item)
    save_items(items)
    socketio.emit("new_item", item)
    return jsonify(item), 201


@app.route("/uploads/<path:filename>")
def uploaded_file(filename):
    return send_from_directory(UPLOAD_DIR, filename, conditional=True)


@app.route("/upload", methods=["POST"])
def upload():
    file = request.files.get("file")
    if not file or file.filename == "":
        return jsonify({"error": "No file provided"}), 400

    original_name = file.filename
    safe_name = secure_filename(original_name) or "file"
    uid = uuid4().hex[:10]
    stored_name = f"{uid}_{safe_name}"
    dest = UPLOAD_DIR / stored_name
    file.save(dest)

    mimetype = file.mimetype or mimetypes.guess_type(original_name)[0] or "application/octet-stream"
    size = dest.stat().st_size

    item = {
        "id": uid,
        "stored_name": stored_name,
        "original_name": original_name,
        "mimetype": mimetype,
        "category": category_for(mimetype),
        "size": size,
        "timestamp": datetime.now().isoformat(),
        "url": f"/uploads/{stored_name}",
    }

    items = load_items()
    items.append(item)
    save_items(items)

    socketio.emit("new_item", item)

    return jsonify(item), 201


@app.route("/api/delete-many", methods=["POST"])
def delete_many():
    data = request.get_json(silent=True) or {}
    ids = set(data.get("ids") or [])
    if not ids:
        return jsonify({"error": "No ids provided"}), 400

    items = load_items()
    remaining, removed_ids = [], []
    for it in items:
        if it["id"] in ids:
            removed_ids.append(it["id"])
            try:
                (UPLOAD_DIR / it["stored_name"]).unlink(missing_ok=True)
            except OSError:
                pass
        else:
            remaining.append(it)

    save_items(remaining)
    if removed_ids:
        socketio.emit("items_deleted", {"ids": removed_ids})
    return jsonify({"ok": True, "removed": removed_ids})


@app.route("/api/clear", methods=["POST"])
def clear_all():
    items = load_items()
    for it in items:
        try:
            (UPLOAD_DIR / it["stored_name"]).unlink(missing_ok=True)
        except OSError:
            pass
    save_items([])
    socketio.emit("items_cleared", {})
    return jsonify({"ok": True})


@app.route("/api/download-zip", methods=["POST"])
def download_zip():
    data = request.get_json(silent=True) or {}
    ids = data.get("ids") or []
    by_id = {it["id"]: it for it in load_items()}

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        used_names = set()
        for item_id in ids:
            it = by_id.get(item_id)
            if not it:
                continue
            path = UPLOAD_DIR / it["stored_name"]
            if not path.exists():
                continue
            name = Path(it["original_name"].replace("\\", "/")).name or "file"
            while name in used_names:
                name = f"_{name}"
            used_names.add(name)
            zf.write(path, arcname=name)
    buf.seek(0)

    return send_file(
        buf,
        mimetype="application/zip",
        as_attachment=True,
        download_name=f"beam_{datetime.now().strftime('%Y%m%d_%H%M%S')}.zip",
    )


if __name__ == "__main__":
    tls_fingerprint = None
    if AUTO_HTTPS:
        try:
            TLS_CERT, TLS_KEY, tls_fingerprint = create_local_tls_certificate()
        except RuntimeError as error:
            raise SystemExit(str(error)) from error
        URL_SCHEME = "https"
    elif bool(TLS_CERT) != bool(TLS_KEY):
        raise SystemExit("Set both BEAM_TLS_CERT and BEAM_TLS_KEY to enable HTTPS.")
    elif TLS_CERT and (not Path(TLS_CERT).is_file() or not Path(TLS_KEY).is_file()):
        raise SystemExit("The configured TLS certificate or private key file does not exist.")

    ip = get_lan_ip()
    print("=" * 56)
    print("  Beam is running")
    print(f"  Home page:      {URL_SCHEME}://localhost:{PORT}/")
    print(f"  Receive page:  {URL_SCHEME}://localhost:{PORT}/receive")
    print(f"  Send page:     {URL_SCHEME}://{ip}:{PORT}/send")
    if TLS_CERT:
        print("  HTTPS is enabled. The local certificate is self-signed.")
        if tls_fingerprint:
            print(f"  Certificate SHA-256 fingerprint: {tls_fingerprint}")
        print("  Browser trust warnings can be expected until you trust this certificate on each device.")
        print("  TLS protects data in transit; received files remain unencrypted on this computer.")
    print("  Press CTRL+C to stop.")
    print("=" * 56)
    ssl_context = (TLS_CERT, TLS_KEY) if TLS_CERT and TLS_KEY else None
    socketio.run(app, host="0.0.0.0", port=PORT, debug=False, allow_unsafe_werkzeug=True, ssl_context=ssl_context)
