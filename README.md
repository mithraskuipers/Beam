# Beam

Send files between devices on your local network from any browser. No cloud, no accounts.

## Features

- Pick or drag in any files (up to 1 GB each)
- Share notes, commands, and code snippets with a language label
- Files appear live on the receive page
- Preview snippets, copy text or images, download singly, as a selection, or all at once as a zip
- QR code on the receive page for quick pairing with another device

## Requirements

- Python 3.9+
- Both devices on the same network

## Run

Windows: double-click `start.bat`. It creates a virtual environment, installs dependencies, asks whether to enable HTTPS, and opens the home page at `http://localhost:5050/` by default.

Manual:

```bash
python -m venv venv
venv\Scripts\activate        # Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
python app.py
```

## Usage

1. Open `http://localhost:5050/` on the receiving device. The home page links to Send and Receive.
2. On the sending device, open the send URL shown in the terminal, or click "Add device" for a QR code.
3. Choose **Files** to send files, or **Text & code** to share a note or snippet. They appear on the receive page as they arrive.

## Notes

- Uploads are stored in `uploads/` (git-ignored).
- Zip downloads are built in memory, so very large batches need enough free RAM.
- The server listens on all interfaces on port 5050 with no authentication, so only use it on networks you trust.
- By default, browser traffic uses HTTP. On Windows, choose **Y** at the `start.bat` prompt and Beam creates a local certificate automatically. The certificate and private key are cached in `.beam_tls/` and are not served by the app. For manual startup, set `BEAM_AUTO_HTTPS=1`; custom certificates can still be supplied with `BEAM_TLS_CERT` and `BEAM_TLS_KEY`.
- A locally generated certificate is self-signed, so browsers may show a trust warning on each device. Beam prints the certificate's SHA-256 fingerprint so you can verify it before installing/trusting it. Proceeding past the warning encrypts traffic but does not authenticate the server against an active network attacker. The home page shows whether the current connection uses HTTPS.
- Example in PowerShell:

  ```powershell
  $env:BEAM_AUTO_HTTPS = "1"
  .\venv\Scripts\python.exe app.py
  ```

- HTTPS encrypts data while it travels between devices. Files are still stored unencrypted in `uploads/` on the computer running Beam.

## Stack

Flask, Flask-SocketIO, qrcode, vanilla JS.

## Network protocol

Uploads, snippets, downloads, and Socket.IO updates travel over TCP (HTTP or HTTPS, with WebSocket upgrades for live updates). Beam uses a UDP socket only for best-effort local IP address discovery; file contents do not travel over UDP.
