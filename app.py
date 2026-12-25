import io
import getpass
import ipaddress
import json
import mimetypes
import os
import secrets
import socket
import sys
import threading
import time
import webbrowser
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from flask import Flask, jsonify, redirect, render_template, request, send_file, send_from_directory, session, url_for
from flask_socketio import SocketIO, emit, join_room
from werkzeug.utils import secure_filename

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)
ITEMS_FILE = UPLOAD_DIR / "_items.json"
AUTH_FILE = BASE_DIR / ".beam_auth.json"

PORT = 5050
TLS_CERT = os.environ.get("BEAM_TLS_CERT")
TLS_KEY = os.environ.get("BEAM_TLS_KEY")
AUTO_HTTPS = os.environ.get("BEAM_AUTO_HTTPS") == "1"
URL_SCHEME = "https" if AUTO_HTTPS or (TLS_CERT and TLS_KEY) else "http"
MAX_SNIPPET_CHARS = 200_000
SNIPPET_LANGUAGES = {"text", "javascript", "python", "json", "html", "css", "sql", "bash", "typescript", "markdown"}

app = Flask(__name__)
app.secret_key = os.environ.get("BEAM_SECRET_KEY") or secrets.token_hex(32)
app.config["JSON_SORT_KEYS"] = False
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = URL_SCHEME == "https"
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(hours=12)
app.config["SESSION_REFRESH_EACH_REQUEST"] = False
password_hasher = PasswordHasher()
login_failures = {}

socketio = SocketIO(
    app,
    async_mode="threading",
)

direct_transfers = {}
direct_receivers = set()


@socketio.on("connect")
def authorize_socket_connection(auth=None):
    if password_protection_enabled() and not session.get("beam_authenticated"):
        return False


@socketio.on("direct:receiver_ready")
def direct_receiver_ready():
    direct_receivers.add(request.sid)
    join_room("direct_receivers")


@socketio.on("direct:start")
def direct_start(data):
    if not isinstance(data, dict):
        return
    transfer_id = data.get("id")
    files = data.get("files")
    if not isinstance(transfer_id, str) or len(transfer_id) > 80 or transfer_id in direct_transfers or not isinstance(files, list) or not files or len(files) > 100:
        return
    if any(not isinstance(file, dict) or not isinstance(file.get("name"), str) or len(file["name"]) > 500 or not isinstance(file.get("size"), int) or file["size"] < 0 for file in files):
        return
    direct_transfers[transfer_id] = {"sender": request.sid, "receiver": None}
    emit("direct:incoming", {"id": transfer_id, "files": files}, room="direct_receivers", include_self=False)


@socketio.on("direct:accept")
def direct_accept(data):
    transfer = direct_transfers.get((data or {}).get("id")) if isinstance(data, dict) else None
    if not transfer or transfer["receiver"] is not None or request.sid not in direct_receivers:
        return
    transfer["receiver"] = request.sid
    socketio.emit("direct:accepted", {"id": data["id"], "peer": request.sid}, to=transfer["sender"])


@socketio.on("direct:decline")
def direct_decline(data):
    transfer_id = data.get("id") if isinstance(data, dict) else None
    transfer = direct_transfers.get(transfer_id)
    if transfer and transfer["receiver"] is None and request.sid in direct_receivers:
        socketio.emit("direct:declined", {"id": transfer_id}, to=transfer["sender"])


@socketio.on("direct:signal")
def direct_signal(data):
    if not isinstance(data, dict):
        return
    transfer = direct_transfers.get(data.get("id"))
    if not transfer or request.sid not in {transfer["sender"], transfer["receiver"]} or not transfer["receiver"]:
        return
    peer = transfer["receiver"] if request.sid == transfer["sender"] else transfer["sender"]
    signal = data.get("signal")
    if isinstance(signal, dict):
        socketio.emit("direct:signal", {"id": data["id"], "signal": signal}, to=peer)


@socketio.on("direct:finish")
def direct_finish(data):
    transfer_id = data.get("id") if isinstance(data, dict) else None
    transfer = direct_transfers.get(transfer_id)
    if transfer and request.sid in {transfer["sender"], transfer["receiver"]}:
        direct_transfers.pop(transfer_id, None)
        peer = transfer["receiver"] if request.sid == transfer["sender"] else transfer["sender"]
        if peer:
            socketio.emit("direct:finished", {"id": transfer_id}, to=peer)


@socketio.on("disconnect")
def direct_client_disconnected():
    direct_receivers.discard(request.sid)
    for transfer_id, transfer in list(direct_transfers.items()):
        if request.sid in {transfer["sender"], transfer["receiver"]}:
            direct_transfers.pop(transfer_id, None)
            peer = transfer["receiver"] if request.sid == transfer["sender"] else transfer["sender"]
            if peer:
                socketio.emit("direct:finished", {"id": transfer_id}, to=peer)


def password_hash():
    if not AUTH_FILE.exists():
        return None
    try:
        data = json.loads(AUTH_FILE.read_text(encoding="utf-8"))
        value = data.get("password_hash") if isinstance(data, dict) else None
        if not isinstance(value, str) or not value.startswith("$argon2id$"):
            raise ValueError("Password settings file is invalid")
        return value
    except (OSError, json.JSONDecodeError, ValueError) as error:
        raise RuntimeError(f"Could not read Beam password settings: {error}") from error


def password_protection_enabled():
    return AUTH_FILE.exists()


def is_loopback_client():
    address = request.remote_addr or ""
    try:
        parsed = ipaddress.ip_address(address)
        if parsed.is_loopback:
            return True
        return isinstance(parsed, ipaddress.IPv6Address) and parsed.ipv4_mapped is not None and parsed.ipv4_mapped.is_loopback
    except ValueError:
        return False


def write_password_hash(value):
    temporary = AUTH_FILE.with_suffix(".tmp")
    temporary.write_text(json.dumps({"password_hash": value}), encoding="utf-8")
    try:
        temporary.chmod(0o600)
    except OSError:
        pass
    os.replace(temporary, AUTH_FILE)


def configure_startup_password(enable):
    if not enable:
        if AUTH_FILE.exists():
            AUTH_FILE.unlink()
        return
    if password_protection_enabled():
        try:
            password_hash()
        except RuntimeError as error:
            raise SystemExit(str(error)) from error
        return
    if URL_SCHEME != "https":
        raise SystemExit("Password protection requires HTTPS.")
    if not sys.stdin.isatty():
        raise SystemExit("Set a password from an interactive terminal before enabling protection.")

    for _ in range(3):
        password = getpass.getpass("Set a password (at least 12 characters): ")
        if len(password) < 12:
            print("Use at least 12 characters.\n")
            continue
        if len(password) > 1024:
            print("Password is too long.\n")
            continue
        confirmation = getpass.getpass("Confirm password: ")
        if password != confirmation:
            print("The passwords do not match. Try again.\n")
            continue
        write_password_hash(password_hasher.hash(password))
        print("Password saved securely.\n")
        return
    raise SystemExit("Password was not set. Beam has not started.")


def choose_startup_profile():
    global AUTO_HTTPS, URL_SCHEME, TLS_CERT, TLS_KEY
    if not sys.stdin.isatty() or TLS_CERT or TLS_KEY or AUTO_HTTPS:
        return False, None
    saved_password = password_protection_enabled()
    default = "3" if saved_password else "1"
    print("\nBeam setup")
    print("Choose how devices connect:")
    print("  1  Local network       HTTP; anyone on this network can connect")
    print("  2  Encrypted            HTTPS; browser may show a certificate warning")
    print("  3  Encrypted + password HTTPS; other devices must unlock Beam")
    if saved_password:
        print("\nA network password is saved. Choose 3 to keep using it.")
    while True:
        choice = input(f"\nSetup [{default}]: ").strip() or default
        if choice in {"1", "2", "3"}:
            break
        print("Enter 1, 2, or 3.")
    AUTO_HTTPS = choice in {"2", "3"}
    URL_SCHEME = "https" if AUTO_HTTPS else "http"
    fingerprint = None
    if AUTO_HTTPS:
        try:
            TLS_CERT, TLS_KEY, fingerprint = create_local_tls_certificate()
        except RuntimeError as error:
            raise SystemExit(str(error)) from error
    configure_startup_password(choice == "3")
    print()
    return True, fingerprint


@app.before_request
def require_authentication():
    if password_protection_enabled() and URL_SCHEME != "https":
        return "Beam password protection requires HTTPS. Restart Beam with HTTPS enabled.", 503
    if password_protection_enabled() and is_loopback_client():
        session.permanent = True
        session["beam_authenticated"] = True
        return None
    if not password_protection_enabled() or session.get("beam_authenticated"):
        return None
    if request.endpoint in {"static", "auth_page", "auth_login"}:
        return None
    if request.path.startswith("/api/") or request.path == "/upload" or request.path.startswith("/uploads/"):
        return jsonify({"error": "Authentication required", "login_url": url_for("auth_page")}), 401
    return redirect(url_for("auth_page"))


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
    return render_template(
        "index.html",
        password_enabled=password_protection_enabled(),
        local_access=is_loopback_client(),
    )


@app.route("/auth")
def auth_page():
    if not password_protection_enabled() or session.get("beam_authenticated"):
        return redirect(url_for("index"))
    return render_template("auth.html")


@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    if not password_protection_enabled():
        return jsonify({"error": "Password protection is not enabled"}), 400

    now = time.monotonic()
    address = request.remote_addr or "unknown"
    attempts, blocked_until = login_failures.get(address, (0, 0.0))
    if blocked_until > now:
        return jsonify({"error": "Too many attempts. Wait a minute and try again."}), 429

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Expected a JSON object"}), 400
    candidate = data.get("password", "")
    encoded = password_hash()
    valid = False
    if isinstance(candidate, str) and len(candidate) <= 1024 and encoded:
        try:
            valid = password_hasher.verify(encoded, candidate)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            valid = False

    if not valid:
        attempts += 1
        login_failures[address] = (attempts, now + 60 if attempts >= 5 else 0.0)
        return jsonify({"error": "Incorrect password"}), 401

    login_failures.pop(address, None)
    if password_hasher.check_needs_rehash(encoded):
        write_password_hash(password_hasher.hash(candidate))
    session.clear()
    session.permanent = True
    session["beam_authenticated"] = True
    return jsonify({"ok": True})


@app.route("/api/auth/password", methods=["POST"])
def configure_password():
    if URL_SCHEME != "https":
        return jsonify({"error": "Enable HTTPS before setting a password. HTTP does not encrypt passwords in transit."}), 400

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Expected a JSON object"}), 400
    current_hash = password_hash()
    current_password = data.get("current_password", "")

    if current_hash:
        if not session.get("beam_authenticated"):
            return jsonify({"error": "Authentication required"}), 401
        if not isinstance(current_password, str) or len(current_password) > 1024:
            current_password = ""
        try:
            password_hasher.verify(current_hash, current_password)
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return jsonify({"error": "Current password is incorrect"}), 401
    else:
        try:
            is_local_setup = ipaddress.ip_address(request.remote_addr or "").is_loopback
        except ValueError:
            is_local_setup = False
        if not is_local_setup:
            return jsonify({"error": "Enable password protection from the computer running Beam."}), 403

    if data.get("disable") is True:
        if not current_hash:
            return jsonify({"error": "Password protection is already off"}), 400
        AUTH_FILE.unlink(missing_ok=True)
        session.clear()
        return jsonify({"ok": True, "enabled": False})

    new_password = data.get("password", "")
    confirmation = data.get("confirm_password", "")
    if not isinstance(new_password, str) or len(new_password) < 12:
        return jsonify({"error": "Use a password or passphrase with at least 12 characters."}), 400
    if len(new_password) > 1024:
        return jsonify({"error": "Password is too long."}), 400
    if new_password != confirmation:
        return jsonify({"error": "The passwords do not match."}), 400

    write_password_hash(password_hasher.hash(new_password))
    session.clear()
    session.permanent = True
    session["beam_authenticated"] = True
    return jsonify({"ok": True, "enabled": True})


@app.route("/api/auth/logout", methods=["POST"])
def auth_logout():
    session.clear()
    return jsonify({"ok": True})


@app.route("/send")
def send_page():
    return render_template("sender.html")


@app.route("/receive")
def receive_page():
    return render_template("receiver.html")


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

@app.route("/api/qr")
def api_qr():
    import qrcode

    ip = get_lan_ip()
    url = f"{URL_SCHEME}://{ip}:{PORT}/"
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
    profile_selected, tls_fingerprint = choose_startup_profile()
    if not profile_selected and AUTO_HTTPS:
        try:
            TLS_CERT, TLS_KEY, tls_fingerprint = create_local_tls_certificate()
        except RuntimeError as error:
            raise SystemExit(str(error)) from error
        URL_SCHEME = "https"
    elif not profile_selected and bool(TLS_CERT) != bool(TLS_KEY):
        raise SystemExit("Set both BEAM_TLS_CERT and BEAM_TLS_KEY to enable HTTPS.")
    elif not profile_selected and TLS_CERT and (not Path(TLS_CERT).is_file() or not Path(TLS_KEY).is_file()):
        raise SystemExit("The configured TLS certificate or private key file does not exist.")

    if password_protection_enabled() and URL_SCHEME != "https":
        raise SystemExit("Password protection needs HTTPS. Restart Beam and choose setup 2 or 3.")
    app.config["SESSION_COOKIE_SECURE"] = URL_SCHEME == "https"
    ip = get_lan_ip()
    print("\nBeam is ready")
    print(f"  This computer  {URL_SCHEME}://localhost:{PORT}/")
    print(f"  Other devices  {URL_SCHEME}://{ip}:{PORT}/")
    if TLS_CERT:
        print("  HTTPS is enabled. The local certificate is self-signed.")
        if tls_fingerprint:
            print(f"  Certificate SHA-256 fingerprint: {tls_fingerprint}")
        print("  Browser trust warnings can be expected until you trust this certificate on each device.")
        print("  TLS protects data in transit; received files remain unencrypted on this computer.")
    print("  Press Ctrl+C to stop.\n")
    ssl_context = (TLS_CERT, TLS_KEY) if TLS_CERT and TLS_KEY else None
    threading.Timer(1.5, lambda: webbrowser.open(f"{URL_SCHEME}://localhost:{PORT}/")).start()
    socketio.run(app, host="0.0.0.0", port=PORT, debug=False, allow_unsafe_werkzeug=True, ssl_context=ssl_context)
