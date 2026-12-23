# Beam

Send files between devices on your local network from any browser. No cloud, no accounts.

## Features

- Pick or drag in files of any size supported by your disk and network
- Share notes, commands, and code snippets with a language label
- Files appear live on the receive page
- Preview snippets, copy text or images, download singly, as a selection, or all at once as a zip
- Home-page QR code that opens Beam on another device
- Optional password protection for the whole service, using salted Argon2id hashes

## Requirements

- Python 3.9+
- Both devices on the same network

## Run

Windows: double-click `start.bat`. It checks the configured Git upstream for new commits and asks before applying a safe fast-forward update. Local changes are preserved and prevent automatic updates. Then it creates a virtual environment, installs dependencies, asks whether to enable HTTPS, and asks whether to set a password before Beam starts listening. If enabled, enter and confirm the password in the terminal. The browser opens the home page after startup configuration; with HTTPS disabled the address is `http://localhost:5050/`.

Manual:

```bash
python -m venv venv
venv\Scripts\activate        # Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
python check_updates.py
pip install -r requirements.txt  # install any dependencies added by an update
python app.py
```

## Usage

1. On the device running Beam, open the home page and choose **Receive**.
2. On the sending device, scan the home-page QR code or open the **Network page** address printed in the terminal. Do not use `localhost` on the sending device; that points back to itself. Choose **Send** on the Beam home page.
3. Choose **Files** to send files, or **Text & code** to share a note or snippet. They appear on the receive page as they arrive.
4. To require a password before Beam becomes reachable, choose **Y** for HTTPS and **Y** at the startup password prompt. Other devices will need that password to use Beam. You can later change or disable protection from the home-page **Password protection** section. Use **Lock this device** to sign out from the current browser.

## Notes

- Uploads are stored in `uploads/` (git-ignored).
- Beam does not impose a per-file upload size limit. Available disk space, network stability, and the operating system still constrain very large transfers.
- Zip downloads are built in memory, so very large batches need enough free RAM.
- The server listens on all interfaces on port 5050. Password protection is optional and requires HTTPS; without it, anyone who can reach the service can use it.
- Passwords are never stored in reversible form. Beam stores an Argon2id hash with a random salt in the ignored `.beam_auth.json` file. Sessions expire after 12 hours and are cleared when the server restarts. The first password must be configured in the startup terminal or from the computer running Beam. Once enabled, Beam refuses to start over HTTP until HTTPS is enabled.
- If you forget the password, stop Beam and delete `.beam_auth.json` to turn password protection off, then restart it.
- By default, browser traffic uses HTTP. On Windows, choose **Y** at the `start.bat` prompt and Beam creates a local certificate automatically. The certificate and private key are cached in `.beam_tls/` and are not served by the app. For manual startup, set `BEAM_AUTO_HTTPS=1`; custom certificates can still be supplied with `BEAM_TLS_CERT` and `BEAM_TLS_KEY`.
- A locally generated certificate is self-signed, so browsers may show a trust warning on each device. Beam prints the certificate's SHA-256 fingerprint so you can verify it before installing/trusting it. Proceeding past the warning encrypts traffic but does not authenticate the server against an active network attacker. The home page shows whether the current connection uses HTTPS.
- When connecting from another device, use the `Network page` IP printed at startup or scan the home-page QR. If the browser times out, allow Python/Beam through the host computer's firewall on the private network and confirm both devices are on the same network. A certificate warning is separate from a network timeout.
- Example in PowerShell:

  ```powershell
  $env:BEAM_AUTO_HTTPS = "1"
  .\venv\Scripts\python.exe app.py
  ```

- HTTPS encrypts data while it travels between devices. Files are still stored unencrypted in `uploads/` on the computer running Beam.

## Stack

Flask, Flask-SocketIO, Argon2, qrcode, vanilla JS.

## Network protocol

Uploads, snippets, downloads, and Socket.IO updates travel over TCP (HTTP or HTTPS, with WebSocket upgrades for live updates). Beam uses a UDP socket only for best-effort local IP address discovery; file contents do not travel over UDP.
