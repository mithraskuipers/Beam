(() => {
  "use strict";

  const galleryEl = document.getElementById("gallery");
  const emptyState = document.getElementById("emptyState");
  const itemCountEl = document.getElementById("itemCount");
  const toastStack = document.getElementById("toastStack");
  const directIncoming = document.getElementById("directIncoming");
  const directDescription = document.getElementById("directDescription");
  const directReceiverStatus = document.getElementById("directReceiverStatus");
  const directAccept = document.getElementById("directAccept");
  const directDecline = document.getElementById("directDecline");

  const statusPill = document.getElementById("statusPill");
  const statusText = document.getElementById("statusText");

  const toggleSelectBtn = document.getElementById("toggleSelectBtn");
  const downloadAllBtn = document.getElementById("downloadAllBtn");
  const clearAllBtn = document.getElementById("clearAllBtn");
  const selectionBar = document.getElementById("selectionBar");
  const selCount = document.getElementById("selCount");
  const selDownloadBtn = document.getElementById("selDownloadBtn");
  const selDeleteBtn = document.getElementById("selDeleteBtn");
  const selCancelBtn = document.getElementById("selCancelBtn");

  const lightbox = document.getElementById("lightbox");
  const lightboxStage = document.getElementById("lightboxStage");
  const lightboxTitle = document.getElementById("lightboxTitle");
  const lightboxCopyBtn = document.getElementById("lightboxCopyBtn");
  const lightboxDownloadBtn = document.getElementById("lightboxDownloadBtn");
  const lightboxCloseBtn = document.getElementById("lightboxCloseBtn");
  const lightboxPrev = document.getElementById("lightboxPrev");
  const lightboxNext = document.getElementById("lightboxNext");

  let items = [];
  let selectMode = false;
  const selected = new Set();
  let lightboxIndex = -1;
  let lastPreviewTrigger = null;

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

  // ---------------------------------------------------------------- helpers

  function formatSize(bytes) {
    const size = Math.max(0, Number(bytes) || 0);
    const units = ["B", "KB", "MB", "GB", "TB"];
    if (size < 1024) return `${Math.round(size)} B`;
    const unitIndex = Math.min(Math.floor(Math.log(size) / Math.log(1024)), units.length - 1);
    const value = size / (1024 ** unitIndex);
    const digits = value < 10 ? 1 : 0;
    return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(value)} ${units[unitIndex]}`;
  }

  function formatTime(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Date unavailable";
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(d);
  }

  function extOf(name) {
    const parts = name.split(".");
    return parts.length > 1 ? parts.pop().toUpperCase() : "FILE";
  }

  const fileSvg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';
  const playSvg =
    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7Z"/></svg>';
  const downloadSvg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>';
  const copySvg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  const checkSvg =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

  // ---------------------------------------------------------------- rendering

  function updateCount() {
    const count = items.length;
    const hasItems = count > 0;
    itemCountEl.textContent = `${count.toLocaleString()} ${count === 1 ? "item" : "items"}`;
    emptyState.hidden = hasItems;
    toggleSelectBtn.disabled = !hasItems;
    downloadAllBtn.disabled = !hasItems;
    clearAllBtn.disabled = !hasItems;
    if (!hasItems && selectMode) setSelectMode(false);
  }

  function buildCard(item) {
    const name = String(item.original_name || "Untitled item");
    const safeName = escapeHtml(name);
    const card = document.createElement("article");
    card.className = "card";
    card.dataset.id = item.id;

    let mediaHtml = "";
    if (item.category === "image") {
      mediaHtml = '<img class="card-media" src="' + escapeHtml(item.url) + '" alt="" loading="lazy">';
    } else if (item.category === "video") {
      mediaHtml = '<video class="card-media" src="' + escapeHtml(item.url) + '#t=0.5" preload="metadata" muted playsinline aria-hidden="true"></video><span class="video-badge" aria-hidden="true">' + playSvg + '</span>';
    } else if (item.category === "snippet") {
      mediaHtml = '<div class="snippet-face"><span class="snippet-language">' + escapeHtml(item.language || "text") + '</span><pre class="snippet-preview"></pre></div>';
    } else {
      mediaHtml = '<div class="file-face">' + fileSvg + '<span class="file-ext">' + escapeHtml(extOf(name)) + '</span></div>';
    }

    const selectedNow = selected.has(item.id);
    card.innerHTML =
      '<div class="card-preview">' + mediaHtml +
        '<button class="card-open" type="button" aria-label="Preview ' + safeName + '"></button>' +
        '<button class="card-checkbox" type="button" aria-label="' + (selectedNow ? "Deselect " : "Select ") + safeName + '" aria-pressed="' + String(selectedNow) + '">' + checkSvg + '</button>' +
      '</div>' +
      '<div class="card-info">' +
        '<strong class="card-name" title="' + safeName + '">' + safeName + '</strong>' +
        '<div class="card-meta"><span>' + formatSize(item.size) + '</span><time datetime="' + escapeHtml(item.timestamp || "") + '">' + formatTime(item.timestamp) + '</time></div>' +
        '<div class="card-actions">' +
          '<button class="btn btn-ghost btn-sm qa-download" type="button">' + downloadSvg + '<span>Download</span></button>' +
          (item.category === "image" || item.category === "snippet" ? '<button class="btn btn-ghost btn-sm qa-copy" type="button">' + copySvg + '<span>Copy</span></button>' : "") +
        '</div>' +
      '</div>';

    const snippetPreview = card.querySelector(".snippet-preview");
    if (snippetPreview) snippetPreview.textContent = item.text || "";

    const openButton = card.querySelector(".card-open");
    openButton.addEventListener("click", () => onCardActivate(item.id, openButton));
    card.querySelector(".card-checkbox").addEventListener("click", () => toggleSelect(item.id));
    card.querySelector(".qa-download").addEventListener("click", () => downloadItem(item));

    const copyButton = card.querySelector(".qa-copy");
    if (copyButton) copyButton.addEventListener("click", () => copyToClipboard(item));

    if (selectMode) card.classList.add("selecting");
    if (selectedNow) card.classList.add("selected");
    return card;
  }
  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function renderAll() {
    galleryEl.innerHTML = "";
    items.forEach((item) => galleryEl.appendChild(buildCard(item)));
    updateCount();
  }

  function prependItem(item) {
    items.unshift(item);
    const card = buildCard(item);
    galleryEl.prepend(card);
    updateCount();
  }

  function removeItemsByIds(ids) {
    const idSet = new Set(ids);
    if (lightboxIndex >= 0 && items[lightboxIndex] && idSet.has(items[lightboxIndex].id)) closeLightbox();
    items = items.filter((it) => !idSet.has(it.id));
    ids.forEach((id) => {
      selected.delete(id);
      const card = galleryEl.querySelector(`.card[data-id="${id}"]`);
      if (card) card.remove();
    });
    updateCount();
    updateSelectionBar();
  }

  // ---------------------------------------------------------------- selection

  function onCardActivate(id, trigger) {
    if (selectMode) {
      toggleSelect(id);
    } else {
      openLightbox(id, trigger);
    }
  }

  function toggleSelect(id) {
    const card = galleryEl.querySelector(`.card[data-id="${id}"]`);
    if (selected.has(id)) {
      selected.delete(id);
      if (card) card.classList.remove("selected");
    } else {
      selected.add(id);
      if (card) card.classList.add("selected");
    }
    if (card) {
      const checkbox = card.querySelector(".card-checkbox");
      const isSelected = selected.has(id);
      const item = items.find((entry) => entry.id === id);
      checkbox.setAttribute("aria-pressed", String(isSelected));
      checkbox.setAttribute("aria-label", `${isSelected ? "Deselect" : "Select"} ${item?.original_name || "item"}`);
    }
    updateSelectionBar();
  }

  function updateSelectionBar() {
    const n = selected.size;
    selCount.textContent = n === 1 ? "1 selected" : `${n} selected`;
    const visible = selectMode && n > 0;
    selectionBar.hidden = !visible;
    selectionBar.classList.toggle("visible", visible);
  }

  function setSelectMode(on) {
    selectMode = on;
    galleryEl.classList.toggle("select-mode", on);
    toggleSelectBtn.textContent = on ? "Done" : "Select";
    toggleSelectBtn.setAttribute("aria-pressed", String(on));
    toggleSelectBtn.classList.toggle("btn-primary", on);
    toggleSelectBtn.classList.toggle("btn-ghost", !on);
    if (!on) {
      selected.clear();
      galleryEl.querySelectorAll(".card.selected").forEach((c) => c.classList.remove("selected"));
    }
    galleryEl.querySelectorAll(".card").forEach((c) => c.classList.toggle("selecting", on));
    updateSelectionBar();
  }

  toggleSelectBtn.addEventListener("click", () => setSelectMode(!selectMode));
  selCancelBtn.addEventListener("click", () => setSelectMode(false));

  async function downloadZip(ids, filename) {
    toast("Zipping files…");
    try {
      const res = await fetch("/api/download-zip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) throw new Error("The download could not be prepared.");
      const blob = await res.blob();
      triggerBlobDownload(blob, filename);
      toast(ids.length === 1 ? "Downloaded 1 item" : `Downloaded ${ids.length.toLocaleString()} items`);
    } catch (err) {
      toast("The download could not be prepared.");
    }
  }

  selDownloadBtn.addEventListener("click", () => {
    if (selected.size === 0) return;
    downloadZip(Array.from(selected), "beam_files.zip");
  });

  downloadAllBtn.addEventListener("click", () => {
    if (items.length === 0) return;
    downloadZip(items.map((it) => it.id), "beam_all.zip");
  });

  selDeleteBtn.addEventListener("click", async () => {
    if (selected.size === 0) return;
    const ids = Array.from(selected);
    try {
      const response = await fetch("/api/delete-many", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!response.ok) throw new Error("Those items could not be deleted.");
      removeItemsByIds(ids);
      setSelectMode(false);
    } catch (err) {
      toast("Those items could not be deleted.");
    }
  });

  clearAllBtn.addEventListener("click", async () => {
    if (items.length === 0) return;
    if (!confirm("Delete every received item? This can't be undone.")) return;
    try {
      const response = await fetch("/api/clear", { method: "POST" });
      if (!response.ok) throw new Error("The inbox could not be cleared.");
      items = [];
      selected.clear();
      galleryEl.innerHTML = "";
      updateCount();
      updateSelectionBar();
    } catch (err) {
      toast("The inbox could not be cleared.");
    }
  });

  // ---------------------------------------------------------------- download / copy

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function downloadItem(item) {
    const a = document.createElement("a");
    a.href = item.url;
    a.download = item.original_name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Downloading ${item.original_name}`);
  }

  async function copyToClipboard(item) {
    if (item.category === "snippet") {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(item.text || "");
        } else {
          const field = document.createElement("textarea");
          field.value = item.text || "";
          field.style.position = "fixed";
          field.style.opacity = "0";
          document.body.appendChild(field);
          field.select();
          if (!document.execCommand("copy")) throw new Error("copy unavailable");
          field.remove();
        }
        toast("Snippet copied");
      } catch (_error) {
        toast("Could not copy this snippet");
      }
      return;
    }
    if (!window.isSecureContext || !navigator.clipboard || !window.ClipboardItem) {
      toast("Copy needs this page opened via localhost or https");
      return;
    }
    try {
      const res = await fetch(item.url);
      const srcBlob = await res.blob();
      // Clipboard image writes are commonly limited to PNG - convert if needed.
      const pngBlob = await toPngBlob(srcBlob);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
      toast("Copied to clipboard");
    } catch (err) {
      toast("Couldn't copy, downloading instead");
      downloadItem(item);
    }
  }

  function toPngBlob(blob) {
    if (blob.type === "image/png") return Promise.resolve(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(blob);
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext("2d").drawImage(img, 0, 0);
        canvas.toBlob((out) => (out ? resolve(out) : reject(new Error("convert failed"))), "image/png");
      };
      img.onerror = (error) => {
        URL.revokeObjectURL(objectUrl);
        reject(error);
      };
      img.src = objectUrl;
    });
  }

  // ---------------------------------------------------------------- lightbox

  function openLightbox(id, trigger) {
    const idx = items.findIndex((it) => it.id === id);
    if (idx === -1) return;
    lightboxIndex = idx;
    lastPreviewTrigger = trigger || document.activeElement;
    renderLightbox();
    lightbox.hidden = false;
    lightbox.setAttribute("aria-hidden", "false");
    lightbox.classList.add("open");
    document.body.classList.add("lightbox-open");
    const canNavigate = items.length > 1;
    lightboxPrev.hidden = !canNavigate;
    lightboxNext.hidden = !canNavigate;
    lightboxCloseBtn.focus();
  }

  function closeLightbox() {
    lightbox.classList.remove("open");
    lightbox.hidden = true;
    lightbox.setAttribute("aria-hidden", "true");
    lightboxStage.innerHTML = "";
    document.body.classList.remove("lightbox-open");
    lastPreviewTrigger?.focus();
  }

  function stepLightbox(delta) {
    if (items.length === 0) return;
    lightboxIndex = (lightboxIndex + delta + items.length) % items.length;
    renderLightbox();
  }

  function renderLightbox() {
    const item = items[lightboxIndex];
    if (!item) return closeLightbox();
    lightboxTitle.textContent = item.original_name;
    lightboxStage.innerHTML = "";

    if (item.category === "image") {
      const img = document.createElement("img");
      img.src = item.url;
      img.alt = item.original_name;
      lightboxStage.appendChild(img);
      lightboxCopyBtn.hidden = false;
      lightboxCopyBtn.setAttribute("aria-label", "Copy image");
    } else if (item.category === "video") {
      const video = document.createElement("video");
      video.src = item.url;
      video.controls = true;
      video.playsInline = true;
      lightboxStage.appendChild(video);
      lightboxCopyBtn.hidden = true;
    } else if (item.category === "snippet") {
      const wrap = document.createElement("div");
      wrap.className = "lightbox-snippet";
      const language = document.createElement("span");
      language.className = "snippet-language";
      language.textContent = item.language || "text";
      const pre = document.createElement("pre");
      pre.textContent = item.text || "";
      wrap.append(language, pre);
      lightboxStage.appendChild(wrap);
      lightboxCopyBtn.hidden = false;
      lightboxCopyBtn.setAttribute("aria-label", "Copy text");
    } else {
      const wrap = document.createElement("div");
      wrap.className = "lightbox-file";
      wrap.innerHTML = fileSvg;
      const name = document.createElement("strong");
      name.textContent = item.original_name;
      const size = document.createElement("span");
      size.textContent = formatSize(item.size);
      wrap.append(name, size);
      lightboxStage.appendChild(wrap);
      lightboxCopyBtn.hidden = true;
    }
  }

  lightboxCloseBtn.addEventListener("click", closeLightbox);
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  lightboxPrev.addEventListener("click", () => stepLightbox(-1));
  lightboxNext.addEventListener("click", () => stepLightbox(1));
  lightboxDownloadBtn.addEventListener("click", () => {
    const item = items[lightboxIndex];
    if (item) downloadItem(item);
  });
  lightboxCopyBtn.addEventListener("click", () => {
    const item = items[lightboxIndex];
    if (item) copyToClipboard(item);
  });

  document.addEventListener("keydown", (e) => {
    if (!lightbox.classList.contains("open")) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") stepLightbox(-1);
    if (e.key === "ArrowRight") stepLightbox(1);
    if (e.key === "Tab") {
      const controls = Array.from(lightbox.querySelectorAll("button:not(:disabled), video[controls]"))
        .filter((element) => !element.hidden && getComputedStyle(element).display !== "none");
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // ---------------------------------------------------------------- socket + initial load

  const socket = typeof window.io === "function" ? io({ transports: ["websocket", "polling"] }) : null;
  let directRequest = null;
  let directPeer = null;
  let directFiles = [];
  let receivingFile = null;
  const pendingDirectCandidates = [];
  if (socket) socket.on("connect", () => socket.emit("direct:receiver_ready"));
  if (socket) socket.on("direct:incoming", (requestData) => {
    directRequest = requestData;
    directFiles = requestData.files || [];
    directDescription.textContent = `${directFiles.length} file${directFiles.length === 1 ? "" : "s"} · ${directFiles.map((file) => file.name).join(", ")}`;
    directIncoming.hidden = false;
    directAccept.hidden = false;
    directAccept.disabled = false;
    directDecline.hidden = false;
    directReceiverStatus.textContent = "Accept to receive directly. The files will not be saved on the Beam server.";
  });
  directAccept.addEventListener("click", () => {
    if (!directRequest) return;
    if (!socket) return;
    directPeer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    directPeer.onicecandidate = (event) => { if (event.candidate) socket.emit("direct:signal", { id: directRequest.id, signal: { candidate: event.candidate } }); };
    directPeer.ondatachannel = (event) => {
      const channel = event.channel;
      channel.binaryType = "arraybuffer";
      channel.onmessage = (message) => {
        if (typeof message.data === "string") {
          const meta = JSON.parse(message.data);
          if (meta.done) {
            directReceiverStatus.textContent = "Direct transfer finished. Save the received file above.";
            socket.emit("direct:finish", { id: directRequest.id });
            return;
          }
          receivingFile = { ...meta, chunks: [], received: 0 };
          directReceiverStatus.textContent = `Receiving ${meta.name}…`;
          if (meta.size === 0) {
            const emptyBlob = new Blob([], { type: meta.type || "application/octet-stream" });
            const emptyLink = document.createElement("a");
            emptyLink.className = "btn btn-primary direct-download";
            emptyLink.href = URL.createObjectURL(emptyBlob);
            emptyLink.download = meta.name;
            emptyLink.textContent = `Save ${meta.name}`;
            directIncoming.appendChild(emptyLink);
            receivingFile = null;
          }
          return;
        }
        if (!receivingFile) return;
        receivingFile.chunks.push(message.data);
        receivingFile.received += message.data.byteLength;
        if (receivingFile.received >= receivingFile.size) {
          const blob = new Blob(receivingFile.chunks, { type: receivingFile.type || "application/octet-stream" });
          const link = document.createElement("a");
          link.className = "btn btn-primary direct-download";
          link.href = URL.createObjectURL(blob);
          link.download = receivingFile.name;
          link.textContent = `Save ${receivingFile.name}`;
          directIncoming.appendChild(link);
          receivingFile = null;
        }
      };
    };
    directPeer.onconnectionstatechange = () => {
      if (directPeer.connectionState === "connected") directReceiverStatus.textContent = "Direct connection established. Receiving peer to peer.";
      if (["failed", "disconnected"].includes(directPeer.connectionState)) directReceiverStatus.textContent = "Direct connection failed. No server-upload fallback was used.";
    };
    directAccept.disabled = true;
    directReceiverStatus.textContent = "Connecting directly…";
    socket.emit("direct:accept", { id: directRequest.id });
  });
  directDecline.addEventListener("click", () => {
    if (directRequest) socket.emit("direct:decline", { id: directRequest.id });
    directIncoming.hidden = true;
    directRequest = null;
  });
  if (socket) socket.on("direct:signal", async (data) => {
    if (!directRequest || data.id !== directRequest.id || !directPeer) return;
    try {
      if (data.signal.candidate) {
        if (directPeer.remoteDescription) await directPeer.addIceCandidate(data.signal.candidate);
        else pendingDirectCandidates.push(data.signal.candidate);
      }
      if (data.signal.description) {
        await directPeer.setRemoteDescription(data.signal.description);
        while (pendingDirectCandidates.length) await directPeer.addIceCandidate(pendingDirectCandidates.shift());
        if (data.signal.description.type === "offer") {
          await directPeer.setLocalDescription(await directPeer.createAnswer());
          socket.emit("direct:signal", { id: data.id, signal: { description: directPeer.localDescription } });
        }
      }
    } catch (error) {
      directReceiverStatus.textContent = "Could not establish a direct connection. No server-upload fallback was used.";
    }
  });
  if (socket) socket.on("direct:finished", (data) => {
      if (directRequest && data.id === directRequest.id) {
      directReceiverStatus.textContent = "Direct transfer finished. Save the received file above.";
      directAccept.hidden = true;
      directDecline.hidden = true;
      directPeer?.close();
    }
  });
  if (socket) socket.on("connect", () => {
    statusPill.classList.add("online");
    statusText.textContent = "Live";
  });
  if (socket) socket.on("disconnect", () => {
    statusPill.classList.remove("online");
    statusText.textContent = "Offline";
  });

  if (socket) socket.on("new_item", (item) => {
    prependItem(item);
    const label = item.category === "snippet" ? "New snippet" : item.category === "image" ? "New photo" : item.category === "video" ? "New video" : "New file";
    toast(`${label} received`);
  });

  if (socket) socket.on("items_deleted", (data) => {
    removeItemsByIds(data.ids || []);
  });

  if (socket) socket.on("items_cleared", () => {
    items = [];
    selected.clear();
    galleryEl.innerHTML = "";
    updateCount();
    updateSelectionBar();
  });

  fetch("/api/items")
    .then((r) => r.json())
    .then((data) => {
      items = data;
      renderAll();
    })
    .catch(() => {
      toast("Couldn't load received files");
    });
  if (!socket) {
    statusText.textContent = "Live updates unavailable; checking periodically";
    setInterval(() => fetch("/api/items").then((response) => response.json()).then((data) => {
      if (data.length !== items.length || data.some((item, index) => item.id !== items[index]?.id)) {
        items = data;
        renderAll();
      }
    }).catch(() => {}), 4000);
  }
})();
