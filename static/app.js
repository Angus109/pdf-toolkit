// ---------------------------------------------------------------------------
// Tab switching
// ---------------------------------------------------------------------------
const tabs = document.querySelectorAll(".tab");
const views = document.querySelectorAll(".tool-view");

tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    tabs.forEach((t) => { t.classList.remove("active"); t.setAttribute("aria-selected", "false"); });
    views.forEach((v) => v.classList.remove("active"));

    tab.classList.add("active");
    tab.setAttribute("aria-selected", "true");
    document.getElementById(`tool-${tab.dataset.tool}`).classList.add("active");
  });
});

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function renderFileList(ul, files, onRemove) {
  ul.innerHTML = "";
  files.forEach((file, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${file.name} · ${formatBytes(file.size)}</span><span class="remove" data-i="${i}">✕</span>`;
    ul.appendChild(li);
  });
  ul.querySelectorAll(".remove").forEach((el) => {
    el.addEventListener("click", () => onRemove(Number(el.dataset.i)));
  });
}

function setupDropzone(zoneSelector, inputEl, onFiles) {
  const zone = document.querySelector(zoneSelector);
  zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("dragover"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("dragover");
    onFiles(Array.from(e.dataTransfer.files).filter((f) => f.type === "application/pdf"));
  });
  inputEl.addEventListener("change", () => onFiles(Array.from(inputEl.files)));
}

async function downloadResult(resp, fallbackName) {
  const blob = await resp.blob();
  const disposition = resp.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename=([^;]+)/);
  const filename = match ? match[1].trim() : fallbackName;
  const url = URL.createObjectURL(blob);
  return { url, filename, blob };
}

function showLoading(resultEl, message) {
  resultEl.innerHTML = `<div class="loading">${message}</div>`;
}

function showError(resultEl, message) {
  resultEl.innerHTML = `<div class="error">${message}</div>`;
}

function showSuccess(resultEl, url, filename, extra = "") {
  resultEl.innerHTML = `
    <div class="success">
      <span>Done${extra ? " — " + extra : ""}</span>
      <a href="${url}" download="${filename}">Download ${filename}</a>
    </div>`;
}

// ---------------------------------------------------------------------------
// MERGE
// ---------------------------------------------------------------------------
(() => {
  let files = [];
  const input = document.getElementById("merge-input");
  const list = document.getElementById("merge-filelist");
  const runBtn = document.getElementById("merge-run");
  const resultEl = document.getElementById("merge-result");

  function refresh() {
    renderFileList(list, files, (i) => { files.splice(i, 1); refresh(); });
    runBtn.disabled = files.length < 2;
  }

  setupDropzone('[data-drop="merge"]', input, (newFiles) => {
    files = files.concat(newFiles);
    refresh();
  });

  runBtn.addEventListener("click", async () => {
    showLoading(resultEl, "Merging files…");
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    try {
      const resp = await fetch("/api/merge", { method: "POST", body: form });
      if (!resp.ok) throw new Error((await resp.json()).detail || "Merge failed");
      const { url, filename } = await downloadResult(resp, "merged.pdf");
      showSuccess(resultEl, url, filename, `${files.length} files combined`);
    } catch (err) {
      showError(resultEl, err.message);
    }
  });
})();

// ---------------------------------------------------------------------------
// SPLIT
// ---------------------------------------------------------------------------
(() => {
  let file = null;
  const input = document.getElementById("split-input");
  const list = document.getElementById("split-filelist");
  const runBtn = document.getElementById("split-run");
  const resultEl = document.getElementById("split-result");
  const rangesInput = document.getElementById("split-ranges");

  function refresh() {
    renderFileList(list, file ? [file] : [], () => { file = null; refresh(); });
    runBtn.disabled = !file || !rangesInput.value.trim();
  }

  setupDropzone('[data-drop="split"]', input, (newFiles) => {
    if (newFiles.length) { file = newFiles[0]; refresh(); }
  });
  rangesInput.addEventListener("input", refresh);

  runBtn.addEventListener("click", async () => {
    showLoading(resultEl, "Extracting pages…");
    const form = new FormData();
    form.append("file", file);
    form.append("ranges", rangesInput.value.trim());
    try {
      const resp = await fetch("/api/split", { method: "POST", body: form });
      if (!resp.ok) throw new Error((await resp.json()).detail || "Split failed");
      const fallback = resp.headers.get("Content-Type").includes("zip") ? "split_parts.zip" : "split.pdf";
      const { url, filename } = await downloadResult(resp, fallback);
      showSuccess(resultEl, url, filename);
    } catch (err) {
      showError(resultEl, err.message);
    }
  });
})();

// ---------------------------------------------------------------------------
// COMPRESS
// ---------------------------------------------------------------------------
(() => {
  let file = null;
  const input = document.getElementById("compress-input");
  const list = document.getElementById("compress-filelist");
  const runBtn = document.getElementById("compress-run");
  const resultEl = document.getElementById("compress-result");

  function refresh() {
    renderFileList(list, file ? [file] : [], () => { file = null; refresh(); });
    runBtn.disabled = !file;
  }

  setupDropzone('[data-drop="compress"]', input, (newFiles) => {
    if (newFiles.length) { file = newFiles[0]; refresh(); }
  });

  runBtn.addEventListener("click", async () => {
    showLoading(resultEl, "Compressing…");
    const form = new FormData();
    form.append("file", file);
    try {
      const resp = await fetch("/api/compress", { method: "POST", body: form });
      if (!resp.ok) throw new Error((await resp.json()).detail || "Compression failed");
      const before = Number(resp.headers.get("X-Original-Size") || 0);
      const after = Number(resp.headers.get("X-Compressed-Size") || 0);
      const { url, filename } = await downloadResult(resp, "compressed.pdf");
      const pct = before ? Math.max(0, Math.round((1 - after / before) * 100)) : 0;
      showSuccess(resultEl, url, filename, `${formatBytes(before)} → ${formatBytes(after)} (${pct}% smaller)`);
    } catch (err) {
      showError(resultEl, err.message);
    }
  });
})();

// ---------------------------------------------------------------------------
// EXTRACT TEXT
// ---------------------------------------------------------------------------
(() => {
  let file = null;
  const input = document.getElementById("extract-input");
  const list = document.getElementById("extract-filelist");
  const runBtn = document.getElementById("extract-run");
  const resultEl = document.getElementById("extract-result");

  function refresh() {
    renderFileList(list, file ? [file] : [], () => { file = null; refresh(); });
    runBtn.disabled = !file;
  }

  setupDropzone('[data-drop="extract"]', input, (newFiles) => {
    if (newFiles.length) { file = newFiles[0]; refresh(); }
  });

  runBtn.addEventListener("click", async () => {
    showLoading(resultEl, "Extracting text…");
    const form = new FormData();
    form.append("file", file);
    try {
      const resp = await fetch("/api/extract-text", { method: "POST", body: form });
      if (!resp.ok) throw new Error((await resp.json()).detail || "Extraction failed");
      const { url, filename } = await downloadResult(resp, "extracted_text.txt");
      showSuccess(resultEl, url, filename);
    } catch (err) {
      showError(resultEl, err.message);
    }
  });
})();
