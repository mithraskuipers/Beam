(() => {
  "use strict";

  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  const queueSection = document.getElementById("queueSection");
  const queueEl = document.getElementById("queue");
  const filesTab = document.getElementById("filesTab");
  const snippetTab = document.getElementById("snippetTab");
  const filesPanel = document.getElementById("filesPanel");
  const snippetPanel = document.getElementById("snippetPanel");
  const snippetForm = document.getElementById("snippetForm");
  const snippetTitle = document.getElementById("snippetTitle");
  const snippetText = document.getElementById("snippetText");
  const snippetLanguage = document.getElementById("snippetLanguage");
  const snippetCount = document.getElementById("snippetCount");
  const sendSnippetBtn = document.getElementById("sendSnippetBtn");
  const directTransfer = document.getElementById("directTransfer");
  const directStatus = document.getElementById("directStatus");

  const statusPill = document.getElementById("statusPill");
  const statusText = document.getElementById("statusText");
  const toastStack = document.getElementById("toastStack");
  if (!window.isSecureContext || !window.RTCPeerConnection || typeof window.io !== "function") {
    directTransfer.disabled = true;
    directTransfer.checked = false;
    directStatus.textContent = !window.isSecureContext || !window.RTCPeerConnection
      ? "Direct transfer needs HTTPS. Enable HTTPS when Beam starts, then reopen this page."
      : "Direct transfer needs the live Beam connection. Check that the Socket.IO client loaded.";
  }

  // ---------------------------------------------------------------- toasts

  function toast(message) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    toastStack.appendChild(el);
    setTimeout(() => {
      el.classList.add("leaving");
      setTimeout(() => el.remove(), 240);
    }, 2200);
  }

  function formatFileSize(bytes) {
    const size = Math.max(0, Number(bytes) || 0);
    if (size < 1024) return `${Math.round(size)} B`;
    const units = ["KB", "MB", "GB", "TB"];
    const index = Math.min(Math.floor(Math.log(size) / Math.log(1024)) - 1, units.length - 1);
    const value = size / (1024 ** (index + 1));
    return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: value < 10 ? 1 : 0 }).format(value)} ${units[index]}`;
  }

  function escapeAttribute(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  // ---------------------------------------------------------------- socket status

  const socket = typeof window.io === "function" ? io({ transports: ["websocket", "polling"] }) : null;
  if (socket) {
    socket.on("connect", () => {
      statusPill.classList.add("online");
      statusText.textContent = "Connected";
    });
    socket.on("disconnect", () => {
      statusPill.classList.remove("online");
      statusText.textContent = "Offline";
    });
  } else {
    statusText.textContent = "Live updates unavailable; uploads still work";
  }

  function chooseTab(tab) {
    const snippets = tab === snippetTab;
    filesTab.classList.toggle("active", !snippets);
    snippetTab.classList.toggle("active", snippets);
    filesTab.setAttribute("aria-selected", String(!snippets));
    snippetTab.setAttribute("aria-selected", String(snippets));
    filesTab.tabIndex = snippets ? -1 : 0;
    snippetTab.tabIndex = snippets ? 0 : -1;
    filesPanel.hidden = snippets;
    snippetPanel.hidden = !snippets;
    if (snippets) snippetText.focus();
  }
  filesTab.addEventListener("click", () => chooseTab(filesTab));
  snippetTab.addEventListener("click", () => chooseTab(snippetTab));
  [filesTab, snippetTab].forEach((tab) => tab.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const next = tab === filesTab ? snippetTab : filesTab;
      chooseTab(next);
      next.focus();
    }
  }));

  snippetText.addEventListener("input", () => {
    snippetCount.textContent = `${snippetText.value.length.toLocaleString()} of 200,000 characters`;
  });
  snippetForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = snippetText.value;
    if (!text.trim()) {
      snippetText.focus();
      return;
    }
    sendSnippetBtn.disabled = true;
    sendSnippetBtn.textContent = "Sending…";
    try {
      const response = await fetch("/api/snippets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: snippetTitle.value,
          language: snippetLanguage.value,
          text,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not send this snippet.");
      toast("Snippet sent");
      snippetForm.reset();
      snippetCount.textContent = "0 of 200,000 characters";
      snippetText.focus();
    } catch (error) {
      toast(error.message || "Could not send this snippet.");
    } finally {
      sendSnippetBtn.disabled = false;
      sendSnippetBtn.textContent = "Send snippet";
    }
  });

  // ---------------------------------------------------------------- file picking

  dropzone.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    sendFiles(Array.from(fileInput.files));
    fileInput.value = "";
  });

  ["dragenter", "dragover"].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add("drag-over");
    })
  );
  ["dragleave", "drop"].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove("drag-over");
    })
  );
  dropzone.addEventListener("drop", (e) => {
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files) sendFiles(Array.from(files));
  });

  // ---------------------------------------------------------------- upload

  function iconSvg(kind) {
    if (kind === "image") {
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>';
    }
    if (kind === "video") {
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';
  }

  const checkSvg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
  const errorSvg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

  function sendFiles(files) {
    if (directTransfer.checked && !directTransfer.disabled) startDirectTransfer(files);
    else files.forEach(uploadFile);
  }

  function startDirectTransfer(files) {
    if (!files.length) return;
    if (!socket) {
      toast("Direct transfer needs the live Beam connection. Check the network and reload.");
      return;
    }
    if (!window.isSecureContext || !window.RTCPeerConnection) {
      toast("Direct transfer requires HTTPS. Enable HTTPS in Beam and reopen this page.");
      return;
    }
    const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const rows = files.map((file) => {
      const row = document.createElement("div");
      row.className = "queue-item";
      row.innerHTML = '<div class="queue-info"><div class="queue-name"></div><div class="queue-file-size"></div><div class="queue-bar-track"><div class="queue-bar-fill"></div></div></div><div class="queue-status" role="status">Waiting</div>';
      row.querySelector(".queue-name").textContent = file.name;
      row.querySelector(".queue-file-size").textContent = formatFileSize(file.size);
      queueEl.prepend(row);
      queueSection.hidden = false;
      return { file, row };
    });
    const fail = (message) => {
      rows.forEach(({ row }) => { row.classList.add("error"); row.querySelector(".queue-status").textContent = "Failed"; });
      directStatus.textContent = message;
      socket.emit("direct:finish", { id });
    };
    directStatus.textContent = "Waiting for a receiver to accept…";
    socket.emit("direct:start", { id, files: files.map((file) => ({ name: file.name, size: file.size, type: file.type })) });
    const timeout = setTimeout(() => fail("Could not connect directly. Keep both Beam pages open and try again."), 30000);
    socket.on("direct:accepted", async (data) => {
      if (data.id !== id) return;
      clearTimeout(timeout);
      const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      const pendingCandidates = [];
      const channel = peer.createDataChannel("beam-files");
      peer.onicecandidate = (event) => { if (event.candidate) socket.emit("direct:signal", { id, signal: { candidate: event.candidate } }); };
      socket.on("direct:signal", async (signalData) => {
        if (signalData.id !== id) return;
        if (signalData.signal.candidate) {
          if (peer.remoteDescription) await peer.addIceCandidate(signalData.signal.candidate);
          else pendingCandidates.push(signalData.signal.candidate);
        }
        if (signalData.signal.description) {
          await peer.setRemoteDescription(signalData.signal.description);
          while (pendingCandidates.length) await peer.addIceCandidate(pendingCandidates.shift());
        }
      });
      channel.bufferedAmountLowThreshold = 256 * 1024;
      const waitForBuffer = () => channel.bufferedAmount < 1024 * 1024 ? Promise.resolve() : new Promise((resolve) => channel.addEventListener("bufferedamountlow", resolve, { once: true }));
      channel.onopen = async () => {
        directStatus.textContent = "Direct connection established. Sending peer to peer.";
        for (const [index, { file, row }] of rows.entries()) {
          channel.send(JSON.stringify({ index, name: file.name, size: file.size, type: file.type }));
          let sent = 0;
          while (sent < file.size) {
            await waitForBuffer();
            const chunk = await file.slice(sent, sent + 16 * 1024).arrayBuffer();
            channel.send(chunk);
            sent += chunk.byteLength;
            row.querySelector(".queue-bar-fill").style.width = `${Math.round((sent / file.size) * 100)}%`;
          }
          row.classList.add("done");
          row.querySelector(".queue-status").textContent = "Sent directly";
        }
        channel.send(JSON.stringify({ done: true }));
        directStatus.textContent = "Files sent directly. Waiting for the receiver to confirm they arrived.";
      };
      peer.onconnectionstatechange = () => {
        if (["failed", "disconnected"].includes(peer.connectionState)) fail("The direct connection was interrupted. No server-upload fallback was used.");
      };
      await peer.setLocalDescription(await peer.createOffer());
      socket.emit("direct:signal", { id, signal: { description: peer.localDescription } });
    });
    socket.on("direct:declined", (data) => { if (data.id === id) { clearTimeout(timeout); fail("The receiver declined the transfer."); } });
    socket.on("direct:finished", (data) => { if (data.id === id) { directStatus.textContent = "Direct transfer complete. Beam did not store these files."; } });
  }

  function uploadFile(file) {
    queueSection.hidden = false;

    const kind = file.type.startsWith("image/")
      ? "image"
      : file.type.startsWith("video/")
      ? "video"
      : "file";

    const row = document.createElement("div");
    row.className = "queue-item";
    row.innerHTML = `
      <div class="queue-thumb" aria-hidden="true">${iconSvg(kind)}</div>
      <div class="queue-info">
        <div class="queue-name"></div>
        <div class="queue-file-size"></div>
      <div class="queue-bar-track" role="progressbar" aria-label="Uploading ${escapeAttribute(file.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="queue-bar-fill"></div></div>
      </div>
      <div class="queue-status" role="status" aria-label="Waiting to upload">${iconSvg(kind)}</div>
    `;
    row.querySelector(".queue-name").textContent = file.name;
    row.querySelector(".queue-file-size").textContent = formatFileSize(file.size);
    queueEl.prepend(row);

    let previewUrl = null;
    const thumb = row.querySelector(".queue-thumb");
    if (kind === "image") {
      thumb.innerHTML = "";
      const img = document.createElement("img");
      img.style.width = "100%";
      img.style.height = "100%";
      img.style.objectFit = "cover";
      previewUrl = URL.createObjectURL(file);
      img.src = previewUrl;
      thumb.appendChild(img);
    }

    const bar = row.querySelector(".queue-bar-fill");
    const progressTrack = row.querySelector(".queue-bar-track");
    const statusIcon = row.querySelector(".queue-status");

    const formData = new FormData();
    formData.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/upload");

    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable) {
        const pct = Math.max(4, Math.round((e.loaded / e.total) * 100));
        bar.style.width = pct + "%";
        progressTrack.setAttribute("aria-valuenow", String(pct));
        progressTrack.setAttribute("aria-label", "Uploading " + file.name);
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        row.classList.add("done");
        statusIcon.innerHTML = checkSvg;
        statusIcon.setAttribute("aria-label", "Sent");
        toast(`Sent ${file.name}`);
      } else {
        row.classList.add("error");
        statusIcon.innerHTML = errorSvg;
        statusIcon.setAttribute("aria-label", "Upload failed");
        toast(`Couldn't send ${file.name}`);
      }
    });

    xhr.addEventListener("error", () => {
      row.classList.add("error");
      statusIcon.innerHTML = errorSvg;
      statusIcon.setAttribute("aria-label", "Upload failed");
      toast(`Couldn't send ${file.name}`);
    });

    xhr.addEventListener("abort", () => {
      row.classList.add("error");
      statusIcon.setAttribute("aria-label", "Upload canceled");
      toast(`Canceled ${file.name}`);
    });

    xhr.addEventListener("loadend", () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    });

    xhr.send(formData);
  }
})();
