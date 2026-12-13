function buildModalHtml({ isMac }) {
  const deleteShortcutLabel = isMac ? '⌘+Enter' : 'Ctrl+Enter';
  const placeholderText = `Type to filter... (↑/↓ navigate, Enter reveals, ${deleteShortcutLabel} permanently deletes)`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>QuickImageModal</title>
<style>
  :root {
    color-scheme: dark light;
    --bg-backdrop: rgba(0, 0, 0, 0.56);
    --bg-modal: #1c1d22;
    --bg-surface: #25272e;
    --bg-item: #22242b;
    --bg-item-hover: #2c2f38;
    --border-color: rgba(255, 255, 255, 0.1);
    --text-normal: #eceef4;
    --text-muted: #9aa0ae;
    --accent: #5b7cfa;
    --text-on-accent: #ffffff;
    --danger: #e5484d;
    --danger-hover: #f2555a;
    --input-bg: #141519;
    --shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
  }

  @media (prefers-color-scheme: light) {
    :root {
      --bg-backdrop: rgba(15, 23, 42, 0.42);
      --bg-modal: #ffffff;
      --bg-surface: #f4f5f7;
      --bg-item: #f8f9fb;
      --bg-item-hover: #eef0f4;
      --border-color: rgba(15, 23, 42, 0.12);
      --text-normal: #16181d;
      --text-muted: #646b7a;
      --accent: #4c6ef5;
      --text-on-accent: #ffffff;
      --danger: #dc2626;
      --danger-hover: #ef4444;
      --input-bg: #ffffff;
      --shadow: 0 24px 64px rgba(15, 23, 42, 0.24);
    }
  }

  * {
    box-sizing: border-box;
  }

  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    color: var(--text-normal);
  }

  .backdrop {
    width: 100%;
    height: 100%;
    background: var(--bg-backdrop);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }

  .modal {
    width: 90vw;
    max-width: 1200px;
    height: 85vh;
    background: var(--bg-modal);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    padding: 16px;
    overflow: hidden;
    position: relative;
  }

  .search-header {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 8px;
    flex-shrink: 0;
  }

  .search-input {
    flex: 1;
    padding: 10px 14px;
    border-radius: 8px;
    font-size: 14px;
    border: 1px solid var(--border-color);
    background: var(--input-bg);
    color: var(--text-normal);
    outline: none;
  }

  .search-input:focus {
    border-color: var(--accent);
  }

  .exclude-header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
    flex-shrink: 0;
  }

  .exclude-label {
    font-size: 12px;
    font-weight: 500;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .exclude-input {
    flex: 1;
    padding: 6px 12px;
    border-radius: 7px;
    font-size: 12.5px;
    border: 1px solid var(--border-color);
    background: var(--input-bg);
    color: var(--text-normal);
    outline: none;
  }

  .exclude-input:focus {
    border-color: var(--accent);
  }

  .clear-btn {
    height: 28px;
    padding: 0 8px;
    font-size: 12px;
    display: none;
  }

  .count-badge {
    font-size: 12px;
    color: var(--text-muted);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .icon-btn {
    background: transparent;
    border: 1px solid var(--border-color);
    color: var(--text-muted);
    border-radius: 6px;
    height: 30px;
    padding: 0 9px;
    cursor: pointer;
    font-size: 13px;
    line-height: 1;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .icon-btn:hover {
    color: var(--text-normal);
    background: var(--bg-item-hover);
  }

  .split-container {
    display: flex;
    flex: 1;
    gap: 16px;
    overflow: hidden;
    min-height: 0;
  }

  .list-pane {
    width: 400px;
    flex-shrink: 0;
    overflow-y: auto;
    border-right: 1px solid var(--border-color);
    padding-right: 8px;
    position: relative;
  }

  .list-item {
    padding: 8px 10px;
    border-radius: 6px;
    cursor: pointer;
    margin-bottom: 4px;
    background: var(--bg-item);
    color: var(--text-normal);
    user-select: none;
  }

  .list-item:hover {
    background: var(--bg-item-hover);
  }

  .list-item.active {
    background: var(--accent);
    color: var(--text-on-accent);
  }

  .item-name {
    font-weight: 600;
    font-size: 13px;
    text-overflow: ellipsis;
    white-space: nowrap;
    overflow: hidden;
  }

  .item-dir {
    font-size: 11px;
    opacity: 0.75;
    text-overflow: ellipsis;
    white-space: nowrap;
    overflow: hidden;
    margin-top: 2px;
  }

  .empty-state {
    color: var(--text-muted);
    padding: 10px 8px;
    font-size: 13px;
  }

  .preview-pane {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: var(--bg-surface);
    border-radius: 8px;
    padding: 16px;
    overflow: hidden;
    position: relative;
  }

  .preview-img {
    max-width: 100%;
    max-height: calc(100% - 36px);
    object-fit: contain;
    border-radius: 4px;
    display: none;
  }

  .preview-caption {
    font-size: 12px;
    color: var(--text-muted);
    margin-top: 10px;
    text-overflow: ellipsis;
    white-space: nowrap;
    overflow: hidden;
    width: 100%;
    text-align: center;
  }

  .status-msg {
    color: var(--text-muted);
    font-size: 13px;
    text-align: center;
    max-width: 85%;
    line-height: 1.5;
    word-break: break-word;
  }

  .confirm-backdrop {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.55);
    display: none;
    align-items: center;
    justify-content: center;
    z-index: 20;
    padding: 20px;
  }

  .confirm-backdrop.open {
    display: flex;
  }

  .confirm-dialog {
    width: 100%;
    max-width: 460px;
    background: var(--bg-modal);
    border: 1px solid var(--border-color);
    border-radius: 10px;
    padding: 20px;
    box-shadow: var(--shadow);
  }

  .confirm-dialog h3 {
    margin: 0 0 10px 0;
    font-size: 16px;
  }

  .confirm-dialog p {
    color: var(--text-muted);
    font-size: 13px;
    line-height: 1.5;
    margin: 0 0 20px 0;
    word-break: break-word;
  }

  .confirm-warning {
    color: var(--danger);
    font-weight: 500;
    display: inline-block;
    margin-top: 6px;
  }

  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }

  .btn {
    padding: 7px 14px;
    border-radius: 6px;
    font-size: 13px;
    cursor: pointer;
    border: 1px solid var(--border-color);
    background: var(--bg-item);
    color: var(--text-normal);
  }

  .btn:hover {
    background: var(--bg-item-hover);
  }

  .btn-danger {
    background: var(--danger);
    border-color: var(--danger);
    color: #ffffff;
    font-weight: 600;
  }

  .btn-danger:hover {
    background: var(--danger-hover);
  }
</style>
</head>
<body>
  <div id="backdrop" class="backdrop">
    <div id="modal" class="modal" role="dialog" aria-modal="true" aria-label="QuickImageModal">
      <div class="search-header">
        <input id="searchInput" class="search-input" type="text" placeholder="${placeholderText}" autocomplete="off" spellcheck="false" />
        <div id="countBadge" class="count-badge">Scanning...</div>
        <button id="rescanBtn" class="icon-btn" title="Rescan images" aria-label="Rescan">↻</button>
        <button id="closeBtn" class="icon-btn" title="Close (Esc)" aria-label="Close">×</button>
      </div>

      <div class="exclude-header">
        <label for="excludeInput" class="exclude-label">Exclude folders:</label>
        <input id="excludeInput" class="exclude-input" type="text" placeholder="Comma-separated folders to hide (e.g. .vscode, dist)" autocomplete="off" spellcheck="false" />
        <button id="clearExcludeBtn" class="icon-btn clear-btn" title="Clear excluded folders" aria-label="Clear excluded folders">Clear</button>
      </div>

      <div class="split-container">
        <div id="listEl" class="list-pane"></div>
        <div id="previewPane" class="preview-pane">
          <img id="previewImg" class="preview-img" alt="" />
          <div id="statusEl" class="status-msg">⚡ Scanning all images on computer...</div>
          <div id="previewCaption" class="preview-caption"></div>
        </div>
      </div>

      <div id="confirmBackdrop" class="confirm-backdrop">
        <div class="confirm-dialog" role="alertdialog" aria-modal="true">
          <h3>Permanently Delete Image?</h3>
          <p id="confirmMessage"></p>
          <div class="confirm-actions">
            <button id="cancelDeleteBtn" class="btn">Cancel</button>
            <button id="confirmDeleteBtn" class="btn btn-danger">Delete permanently</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <script>
    (function () {
      const bridge = window.mirageOverlay;
      const backdropEl = document.getElementById('backdrop');
      const searchInput = document.getElementById('searchInput');
      const excludeInput = document.getElementById('excludeInput');
      const clearExcludeBtn = document.getElementById('clearExcludeBtn');
      const countBadge = document.getElementById('countBadge');
      const rescanBtn = document.getElementById('rescanBtn');
      const closeBtn = document.getElementById('closeBtn');
      const listEl = document.getElementById('listEl');
      const previewImg = document.getElementById('previewImg');
      const previewCaption = document.getElementById('previewCaption');
      const statusEl = document.getElementById('statusEl');
      const confirmBackdrop = document.getElementById('confirmBackdrop');
      const confirmMessage = document.getElementById('confirmMessage');
      const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');
      const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

      let images = [];
      let filteredImages = [];
      let homeDir = '';
      let selectedIndex = 0;
      let renderedCount = 0;
      const batchSize = 80;
      let previewTimeout = null;
      let previewRequestCounter = 0;
      let activePreviewRequestId = 0;
      let isScanning = true;
      let isConfirming = false;
      let pendingDeletePath = null;
      let lastExcludedCount = 0;
      let saveExcludeTimeout = null;

      function escapeHtml(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function splitPath(filePath) {
        const sepIdx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\\\'));
        const filename = sepIdx >= 0 ? filePath.slice(sepIdx + 1) : filePath;
        let dir = sepIdx >= 0 ? filePath.slice(0, sepIdx) : '';
        if (homeDir && dir.startsWith(homeDir)) {
          dir = '~' + dir.slice(homeDir.length);
        }
        return { filename, dir: dir || '/' };
      }

      function createItemElement(filePath, idx) {
        const item = document.createElement('div');
        item.className = 'list-item' + (idx === selectedIndex ? ' active' : '');

        const parts = splitPath(filePath);
        const nameEl = document.createElement('div');
        nameEl.className = 'item-name';
        nameEl.textContent = parts.filename;

        const dirEl = document.createElement('div');
        dirEl.className = 'item-dir';
        dirEl.textContent = parts.dir;

        item.appendChild(nameEl);
        item.appendChild(dirEl);

        item.addEventListener('click', () => {
          selectedIndex = idx;
          updateHighlight();
          queuePreview();
          if (document.activeElement !== excludeInput) {
            searchInput.focus();
          }
        });

        item.addEventListener('dblclick', () => {
          selectedIndex = idx;
          updateHighlight();
          revealSelected();
        });

        return item;
      }

      function updateCountBadge(visibleCount, excludedCount) {
        let text = visibleCount.toLocaleString() + ' images';
        if (excludedCount > 0) {
          text += ' (' + excludedCount.toLocaleString() + ' excluded)';
        }
        countBadge.textContent = text;
      }

      function syncClearExcludeBtn() {
        clearExcludeBtn.style.display = excludeInput.value.length > 0 ? 'flex' : 'none';
      }

      function persistExcludeFilter(immediate) {
        if (saveExcludeTimeout) {
          clearTimeout(saveExcludeTimeout);
          saveExcludeTimeout = null;
        }
        const value = excludeInput.value;
        if (immediate) {
          bridge.send('set-exclude-folders', { value });
        } else {
          saveExcludeTimeout = setTimeout(() => {
            saveExcludeTimeout = null;
            bridge.send('set-exclude-folders', { value });
          }, 200);
        }
      }

      function parseExcludePatterns(rawValue) {
        if (!rawValue) return [];
        const normHome = homeDir
          ? homeDir.replace(/\\\\/g, '/').replace(/^\\/+|\\/+$/g, '').toLowerCase()
          : '';
        const parts = rawValue.split(',');
        const patterns = [];
        for (let i = 0; i < parts.length; i++) {
          let term = parts[i].trim().toLowerCase();
          if (!term) continue;
          term = term.replace(/\\\\/g, '/');
          if (normHome && (term === '~' || term.startsWith('~/'))) {
            const rest = term.slice(2).replace(/^\\/+|\\/+$/g, '');
            term = rest ? normHome + '/' + rest : normHome;
          } else {
            term = term.replace(/^\\/+|\\/+$/g, '');
          }
          if (!term) continue;
          patterns.push('/' + term + '/');
        }
        return patterns;
      }

      function isPathExcluded(filePath, excludePatterns) {
        if (!excludePatterns.length) return false;
        const sepIdx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\\\'));
        if (sepIdx <= 0) return false;
        let dir = filePath.slice(0, sepIdx);
        if (dir.indexOf('\\\\') !== -1) {
          dir = dir.replace(/\\\\/g, '/');
        }
        const wrappedDir = '/' + dir.replace(/^\\/+/, '').toLowerCase() + '/';
        for (let i = 0; i < excludePatterns.length; i++) {
          if (wrappedDir.indexOf(excludePatterns[i]) !== -1) {
            return true;
          }
        }
        return false;
      }

      function resetAndRender() {
        if (isScanning) return;
        listEl.innerHTML = '';
        selectedIndex = 0;
        renderedCount = 0;
        updateCountBadge(filteredImages.length, lastExcludedCount);

        if (filteredImages.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'empty-state';
          empty.textContent = images.length === 0 ? 'No images found' : 'No matching images found';
          listEl.appendChild(empty);
          previewImg.style.display = 'none';
          previewImg.removeAttribute('src');
          previewCaption.textContent = '';
          if (images.length > 0) {
            statusEl.textContent = lastExcludedCount >= images.length
              ? 'All scanned images are hidden by your excluded folders filter.'
              : 'No images match your filter.';
            statusEl.style.display = 'block';
          }
          return;
        }

        statusEl.style.display = 'none';
        renderBatch();
        queuePreview();
      }

      function renderBatch() {
        const nextBatch = filteredImages.slice(renderedCount, renderedCount + batchSize);
        const frag = document.createDocumentFragment();
        nextBatch.forEach((filePath, offset) => {
          const idx = renderedCount + offset;
          frag.appendChild(createItemElement(filePath, idx));
        });
        listEl.appendChild(frag);
        renderedCount += nextBatch.length;
      }

      function updateHighlight() {
        const items = listEl.children;
        for (let i = 0; i < items.length; i++) {
          if (i === selectedIndex) {
            items[i].classList.add('active');
          } else {
            items[i].classList.remove('active');
          }
        }
      }

      function scrollActiveIntoView() {
        const activeEl = listEl.children[selectedIndex];
        if (!activeEl) return;

        const listTop = listEl.scrollTop;
        const listBottom = listTop + listEl.clientHeight;
        const itemTop = activeEl.offsetTop;
        const itemBottom = itemTop + activeEl.offsetHeight;

        if (itemTop < listTop) {
          listEl.scrollTop = itemTop;
        } else if (itemBottom > listBottom) {
          listEl.scrollTop = itemBottom - listEl.clientHeight;
        }
      }

      function queuePreview() {
        if (previewTimeout) clearTimeout(previewTimeout);
        previewTimeout = setTimeout(() => requestPreview(), 30);
      }

      function requestPreview() {
        const activePath = filteredImages[selectedIndex];
        if (!activePath) return;

        activePreviewRequestId = ++previewRequestCounter;
        bridge.send('request-preview', {
          path: activePath,
          requestId: activePreviewRequestId
        });
      }

      function filterList() {
        if (isScanning) return;
        const raw = searchInput.value.toLowerCase().trim();
        const tokens = raw ? raw.split(/\\s+/).filter(Boolean) : [];
        const excludePatterns = parseExcludePatterns(excludeInput.value);

        if (tokens.length === 0 && excludePatterns.length === 0) {
          lastExcludedCount = 0;
          filteredImages = images.slice();
        } else {
          let excludedCount = 0;
          const nextFiltered = [];
          for (let i = 0; i < images.length; i++) {
            const img = images[i];
            if (excludePatterns.length > 0 && isPathExcluded(img, excludePatterns)) {
              excludedCount++;
              continue;
            }
            if (tokens.length > 0) {
              const lower = img.toLowerCase();
              let matches = true;
              for (let j = 0; j < tokens.length; j++) {
                if (lower.indexOf(tokens[j]) === -1) {
                  matches = false;
                  break;
                }
              }
              if (!matches) continue;
            }
            nextFiltered.push(img);
          }
          lastExcludedCount = excludedCount;
          filteredImages = nextFiltered;
        }
        resetAndRender();
      }

      function revealSelected() {
        const activePath = filteredImages[selectedIndex];
        if (!activePath) return;
        bridge.send('reveal-image', { path: activePath });
      }

      function openConfirmDelete() {
        const activePath = filteredImages[selectedIndex];
        if (!activePath) return;

        pendingDeletePath = activePath;
        isConfirming = true;
        const parts = splitPath(activePath);
        confirmMessage.innerHTML =
          'Are you sure you want to permanently delete <strong>' +
          escapeHtml(parts.filename) +
          '</strong>?<br><span class="confirm-warning">⚠️ This action cannot be undone and bypasses system Trash.</span>';
        confirmBackdrop.classList.add('open');
        confirmDeleteBtn.focus();
      }

      function closeConfirmDelete() {
        isConfirming = false;
        pendingDeletePath = null;
        confirmBackdrop.classList.remove('open');
        searchInput.focus();
      }

      function confirmDelete() {
        const target = pendingDeletePath;
        closeConfirmDelete();
        if (target) {
          bridge.send('delete-image', { path: target });
        }
      }

      function refreshAfterDelete(deletedPath) {
        images = images.filter((p) => p !== deletedPath);
        filteredImages = filteredImages.filter((p) => p !== deletedPath);

        if (selectedIndex >= filteredImages.length) {
          selectedIndex = Math.max(0, filteredImages.length - 1);
        }

        listEl.innerHTML = '';
        updateCountBadge(filteredImages.length, lastExcludedCount);

        if (filteredImages.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'empty-state';
          empty.textContent = images.length === 0 ? 'No images found' : 'No matching images found';
          listEl.appendChild(empty);
          previewImg.style.display = 'none';
          previewImg.removeAttribute('src');
          previewCaption.textContent = '';
          return;
        }

        const targetRenderCount = Math.max(batchSize, selectedIndex + 15);
        renderedCount = 0;
        const slice = filteredImages.slice(0, targetRenderCount);
        const frag = document.createDocumentFragment();
        slice.forEach((filePath, idx) => {
          frag.appendChild(createItemElement(filePath, idx));
        });
        listEl.appendChild(frag);
        renderedCount = slice.length;

        scrollActiveIntoView();
        queuePreview();
      }

      listEl.addEventListener('mousedown', (e) => {
        if (e.target !== searchInput) {
          e.preventDefault();
        }
      });

      listEl.addEventListener('scroll', () => {
        if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 200) {
          if (renderedCount < filteredImages.length) {
            renderBatch();
          }
        }
      });

      searchInput.addEventListener('input', filterList);
      excludeInput.addEventListener('input', () => {
        syncClearExcludeBtn();
        persistExcludeFilter(false);
        filterList();
      });
      clearExcludeBtn.addEventListener('click', () => {
        excludeInput.value = '';
        syncClearExcludeBtn();
        persistExcludeFilter(true);
        filterList();
        excludeInput.focus();
      });
      closeBtn.addEventListener('click', () => bridge.close());
      rescanBtn.addEventListener('click', () => {
        isScanning = true;
        images = [];
        filteredImages = [];
        listEl.innerHTML = '';
        previewImg.style.display = 'none';
        previewImg.removeAttribute('src');
        previewCaption.textContent = '';
        countBadge.textContent = 'Scanning...';
        statusEl.textContent = '⚡ Rescanning all images on computer...';
        statusEl.style.display = 'block';
        searchInput.focus();
        bridge.send('rescan');
      });

      backdropEl.addEventListener('mousedown', (e) => {
        if (!isConfirming && e.target === backdropEl) {
          bridge.close();
        }
      });

      confirmBackdrop.addEventListener('mousedown', (e) => {
        if (e.target === confirmBackdrop) {
          closeConfirmDelete();
        }
      });

      cancelDeleteBtn.addEventListener('click', closeConfirmDelete);
      confirmDeleteBtn.addEventListener('click', confirmDelete);

      window.addEventListener('keydown', (e) => {
        if (isConfirming) {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeConfirmDelete();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            confirmDelete();
          }
          return;
        }

        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          bridge.close();
          return;
        }

        if (e.key === 'ArrowDown' || (e.ctrlKey && e.key.toLowerCase() === 'n')) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          if (selectedIndex < filteredImages.length - 1) {
            selectedIndex++;
            if (selectedIndex >= renderedCount - 5 && renderedCount < filteredImages.length) {
              renderBatch();
            }
            updateHighlight();
            scrollActiveIntoView();
            queuePreview();
          }
        } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'p')) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          if (selectedIndex > 0) {
            selectedIndex--;
            updateHighlight();
            scrollActiveIntoView();
            queuePreview();
          }
        } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          openConfirmDelete();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          revealSelected();
        }
      }, { capture: true });

      bridge.onMessage((channel, data) => {
        if (channel === 'init-state' && data) {
          if (typeof data.excludeFolders === 'string') {
            excludeInput.value = data.excludeFolders;
            syncClearExcludeBtn();
            if (!isScanning) {
              filterList();
            }
          }
          return;
        }

        if (channel === 'scan-status' && data && data.message) {
          if (isScanning) {
            statusEl.textContent = data.message;
            statusEl.style.display = 'block';
          }
          return;
        }

        if (channel === 'images-loaded') {
          isScanning = false;
          homeDir = (data && data.homeDir) || '';
          images = (data && Array.isArray(data.images)) ? data.images : [];
          if (data && data.error) {
            statusEl.textContent = data.error;
            statusEl.style.display = 'block';
          } else if (images.length === 0) {
            statusEl.textContent = 'No images found.';
            statusEl.style.display = 'block';
          } else {
            statusEl.style.display = 'none';
          }
          filterList();
          if (document.activeElement !== excludeInput) {
            searchInput.focus();
          }
          return;
        }

        if (channel === 'preview-data' && data) {
          if (data.requestId !== activePreviewRequestId) return;
          if (data.error || !data.dataUrl) {
            previewImg.style.display = 'none';
            previewImg.removeAttribute('src');
            statusEl.textContent = data.error || 'Unable to preview image.';
            statusEl.style.display = 'block';
            previewCaption.textContent = data.caption || '';
            return;
          }
          statusEl.style.display = 'none';
          previewImg.src = data.dataUrl;
          previewImg.style.display = 'block';
          previewCaption.textContent = data.caption || '';
          return;
        }

        if (channel === 'delete-success' && data && data.path) {
          refreshAfterDelete(data.path);
        }
      });

      searchInput.focus();
      bridge.send('ready');
    })();
  </script>
</body>
</html>`;
}

module.exports = { buildModalHtml };
