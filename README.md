# Beam

Send files between devices on your local network from any browser. No cloud, no accounts.

## Features

- Pick or drag in files of any size supported by your disk and network
- Share notes, commands, and code snippets with a language label
- Files appear live on the receive page
- Preview snippets, copy text or images, download singly, as a selection, or all at once as a zip
- Home-page QR code that opens Beam on another device
- Optional password protection for the whole service, using salted Argon2id hashes
- Optional direct browser-to-browser file transfers using WebRTC data channels

## Requirements

- Python 3.9+
- Both devices on the same network

## Run

Windows: double-click `start.bat`. It checks the configured Git upstream for new commits and asks before applying a safe fast-forward update. Local changes are preserved and prevent automatic updates. Then it creates a virtual environment, installs dependencies, asks whether to enable HTTPS, and asks whether to enable password protection before Beam starts listening. Set and confirm a new password in the terminal. Password protection is remembered between runs, and the terminal asks whether to keep it enabled. The browser opens the home page after startup configuration; with HTTPS disabled the address is `http://localhost:5050/`.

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
   For files, leave **Send directly to a device** unchecked to use Beam's server inbox. Check it to negotiate a direct WebRTC connection; the receiver must keep the inbox open and accept. Direct files are not uploaded or saved by Beam, and Beam does not fall back to server upload if the connection fails.
4. To require a password for network devices, choose **Y** for HTTPS and **Y** at the startup password prompt, then set and confirm a password in the terminal. The computer running Beam opens directly; other devices need the password. On later starts, choose whether to keep the saved protection enabled. You can also change the password from the home-page **Password protection** section.

## Notes

- Uploads are stored in `uploads/` (git-ignored).
- Direct transfers require HTTPS in the browser and an open receiver page. WebRTC encrypts the data channel between browsers; Beam relays only connection setup messages and file names/sizes. A public STUN service helps devices find a route, but no TURN relay is configured, so restrictive networks may prevent a direct connection. Beam will report failure without uploading the files.
- Beam does not impose a per-file upload size limit. Available disk space, network stability, and the operating system still constrain very large transfers.
- Zip downloads are built in memory, so very large batches need enough free RAM.
- The server listens on all interfaces on port 5050. Password protection is optional and requires HTTPS; without it, anyone who can reach the service can use it.
- Passwords are never stored in reversible form. Beam stores an Argon2id hash with a random salt in the ignored `.beam_auth.json` file. Sessions expire after 12 hours and are cleared when the server restarts. At startup, you can keep or turn off saved network password protection; the local computer is trusted automatically, while other devices must unlock with the password. Password protection requires HTTPS.
- If you forget the password, stop Beam and delete `.beam_auth.json` to turn password protection off, then restart it.
- By default, browser traffic uses HTTP. On Windows, choose **Y** at the `start.bat` prompt and Beam creates a local certificate automatically. The certificate and private key are cached in `.beam_tls/` and are not served by the app. For manual startup, set `BEAM_AUTO_HTTPS=1`; custom certificates can still be supplied with `BEAM_TLS_CERT` and `BEAM_TLS_KEY`.
- A locally generated certificate is self-signed, so browsers may show a trust warning on each device. Beam prints the certificate's SHA-256 fingerprint so you can verify it before installing/trusting it. Proceeding past the warning encrypts traffic but does not authenticate the server against an active network attacker. The home page shows whether the current connection uses HTTPS.
- Let's Encrypt cannot issue certificates for `localhost`. Its public certificates can work with a domain you own (including a LAN-only service validated with DNS-01), but you must control public DNS and use that domain to open Beam. That requires DNS setup and certificate renewal; it cannot transparently replace the automatic local certificate for arbitrary private LAN IPs.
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
