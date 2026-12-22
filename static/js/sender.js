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

  const statusPill = document.getElementById("statusPill");
  const statusText = document.getElementById("statusText");
  const toastStack = document.getElementById("toastStack");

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

  // ---------------------------------------------------------------- socket status

  const socket = io({ transports: ["websocket", "polling"] });
  socket.on("connect", () => {
    statusPill.classList.add("online");
    statusText.textContent = "Connected";
  });
  socket.on("disconnect", () => {
    statusPill.classList.remove("online");
    statusText.textContent = "Offline";
  });

  function chooseTab(tab) {
    const snippets = tab === snippetTab;
    filesTab.classList.toggle("active", !snippets);
    snippetTab.classList.toggle("active", snippets);
    filesTab.setAttribute("aria-selected", String(!snippets));
    snippetTab.setAttribute("aria-selected", String(snippets));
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
    snippetCount.textContent = `${snippetText.value.length.toLocaleString()} / 200,000`;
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
      snippetCount.textContent = "0 / 200,000";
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
  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener("change", () => {
    Array.from(fileInput.files).forEach(uploadFile);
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
    if (files) Array.from(files).forEach(uploadFile);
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
      <div class="queue-thumb">${iconSvg(kind)}</div>
      <div class="queue-info">
        <div class="queue-name"></div>
        <div class="queue-bar-track"><div class="queue-bar-fill"></div></div>
      </div>
      <div class="queue-status">${iconSvg(kind)}</div>
    `;
    row.querySelector(".queue-name").textContent = file.name;
    queueEl.prepend(row);

    const thumb = row.querySelector(".queue-thumb");
    if (kind === "image") {
      thumb.innerHTML = "";
      const img = document.createElement("img");
      img.style.width = "100%";
      img.style.height = "100%";
      img.style.objectFit = "cover";
      img.src = URL.createObjectURL(file);
      thumb.appendChild(img);
    }

    const bar = row.querySelector(".queue-bar-fill");
    const statusIcon = row.querySelector(".queue-status");

    const formData = new FormData();
    formData.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/upload");

    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable) {
        const pct = Math.max(4, Math.round((e.loaded / e.total) * 100));
        bar.style.width = pct + "%";
      }
    });

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        row.classList.add("done");
        statusIcon.innerHTML = checkSvg;
        toast(`Sent ${file.name}`);
      } else {
        row.classList.add("error");
        statusIcon.innerHTML = errorSvg;
        toast(`Couldn't send ${file.name}`);
      }
    });

    xhr.addEventListener("error", () => {
      row.classList.add("error");
      statusIcon.innerHTML = errorSvg;
      toast(`Couldn't send ${file.name}`);
    });

    xhr.send(formData);
  }
})();
