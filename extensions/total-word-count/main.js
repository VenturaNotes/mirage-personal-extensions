const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  includeTextFiles: false,
  excludeFrontmatter: true,
};

const IGNORED_DIRS = new Set(['.git', '.mirage-editor', '.trash', 'node_modules']);
const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
const TASK_PREFIX_RE = /^[ \t]*(?:[-*+]|\d+\.)[ \t]+\[[^\]]\][ \t]*/gm;
const CJK_OR_WORD_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}]+(?:['’\-_][\p{L}\p{N}]+)*/gu;

function yieldToMainThread() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function normalizeRelPath(relPath) {
  return String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function countWords(text, excludeFrontmatter) {
  if (!text) return 0;
  let body = text;
  if (excludeFrontmatter) {
    body = body.replace(FRONTMATTER_RE, '');
  }
  body = body.replace(TASK_PREFIX_RE, '');

  CJK_OR_WORD_RE.lastIndex = 0;
  let count = 0;
  while (CJK_OR_WORD_RE.exec(body) !== null) {
    count++;
  }
  return count;
}

/** @param {import('../../mirage').AppContext} app */
module.exports = class TotalWordCountExtension {
  constructor(app, manifest) {
    this.app = app;
    this.manifest = manifest;
    this.settings = { ...DEFAULT_SETTINGS };
    this._isScanning = false;
    this._scanToken = 0;
    this._activeScanToken = 0;
    this._unloaded = false;
    this._overlay = null;
    this._onResize = null;
  }

  async onload() {
    const saved = (await this.loadData()) || {};
    this.settings = { ...DEFAULT_SETTINGS, ...saved };

    this.addSettingTab({
      name: 'Total Word Count',
      description: 'Configure how words are counted across all files.',
      settings: [
        {
          key: 'includeTextFiles',
          name: 'Include Plain Text (.txt) Files',
          description: 'Count words in .txt files in addition to .md / .markdown notes.',
          type: 'toggle',
          default: DEFAULT_SETTINGS.includeTextFiles,
        },
        {
          key: 'excludeFrontmatter',
          name: 'Exclude YAML Frontmatter',
          description: 'Ignore YAML metadata blocks at the top of Markdown notes.',
          type: 'toggle',
          default: DEFAULT_SETTINGS.excludeFrontmatter,
        },
      ],
    });

    this.addCommand({
      id: 'count-total-words',
      name: 'Count Total Words',
      callback: () => this.countTotalWords(),
    });
  }

  onunload() {
    this._unloaded = true;
    this._activeScanToken = 0;
    this._isScanning = false;
    this._destroyBanner();
  }

  async onSettingChange(key, value) {
    this.settings[key] = value;
    await this.saveData(this.settings);
  }

  _getOverlayBounds() {
    const width = 384;
    const height = 150;
    const winWidth = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1200;
    const x = Math.max(0, winWidth - width - 16);
    const y = 14;
    return { x, y, width, height };
  }

  _onWindowResize() {
    if (this._overlay && typeof this._overlay.setBounds === 'function') {
      this._overlay.setBounds(this._getOverlayBounds());
    }
  }

  _getOverlayHtml(initialData = {}) {
    const title = escapeHtml(initialData.title || 'Counting Total Words');
    const subtitle = escapeHtml(initialData.subtitle || '0% — Discovering files...');
    const body = escapeHtml(initialData.body || 'Scanning files in the background.');
    const percent = Math.max(0, Math.min(100, Math.round(initialData.percent || 0)));
    const isComplete = initialData.state === 'complete';
    const stateClass = isComplete ? 'twc-banner--complete' : 'twc-banner--running';

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    html, body {
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      background: transparent !important;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      user-select: none;
      -webkit-user-select: none;
    }
    .twc-banner {
      width: 360px;
      margin: 0 12px 14px 12px;
      padding: 12px 14px 13px 16px;
      border-radius: 10px;
      background: #1e1f22;
      color: #f3f4f6;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-left: 3px solid #3b82f6;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.45);
      box-sizing: border-box;
    }
    .twc-banner--complete {
      border-left-color: #22c55e;
    }
    .twc-banner-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 8px;
    }
    .twc-banner-title {
      font-size: 13.5px;
      font-weight: 600;
      line-height: 1.3;
      color: #ffffff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .twc-banner-header-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .twc-banner-percent {
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: #60a5fa;
    }
    .twc-banner--complete .twc-banner-percent {
      color: #4ade80;
    }
    .twc-banner-close {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      padding: 0;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: #9ca3af;
      font-size: 17px;
      line-height: 1;
      cursor: pointer;
      transition: background-color 0.15s ease, color 0.15s ease;
    }
    .twc-banner-close:hover {
      background: rgba(255, 255, 255, 0.1);
      color: #ffffff;
    }
    .twc-banner-progress-track {
      width: 100%;
      height: 4px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.12);
      overflow: hidden;
      margin-bottom: 8px;
    }
    .twc-banner-progress-fill {
      width: ${percent}%;
      height: 100%;
      border-radius: 999px;
      background: #60a5fa;
      transition: width 0.08s linear;
    }
    .twc-banner--complete .twc-banner-progress-fill {
      background: #22c55e;
    }
    .twc-banner-subtitle {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11.5px;
      line-height: 1.4;
      color: #9ca3af;
      margin-bottom: 4px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .twc-banner-body {
      font-size: 12.5px;
      line-height: 1.4;
      color: #d1d5db;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    @media (prefers-color-scheme: light) {
      .twc-banner {
        background: #ffffff;
        color: #111827;
        border: 1px solid rgba(0, 0, 0, 0.1);
        border-left: 3px solid #3b82f6;
        box-shadow: 0 10px 24px rgba(0, 0, 0, 0.15);
      }
      .twc-banner--complete {
        border-left-color: #16a34a;
      }
      .twc-banner-title {
        color: #111827;
      }
      .twc-banner-percent {
        color: #2563eb;
      }
      .twc-banner--complete .twc-banner-percent {
        color: #16a34a;
      }
      .twc-banner-close {
        color: #6b7280;
      }
      .twc-banner-close:hover {
        background: rgba(0, 0, 0, 0.06);
        color: #111827;
      }
      .twc-banner-progress-track {
        background: rgba(0, 0, 0, 0.08);
      }
      .twc-banner-progress-fill {
        background: #2563eb;
      }
      .twc-banner--complete .twc-banner-progress-fill {
        background: #16a34a;
      }
      .twc-banner-subtitle {
        color: #6b7280;
      }
      .twc-banner-body {
        color: #374151;
      }
    }
  </style>
</head>
<body>
  <div id="root" class="twc-banner ${stateClass}" role="status" aria-live="polite">
    <div class="twc-banner-header">
      <div id="title" class="twc-banner-title">${title}</div>
      <div class="twc-banner-header-right">
        <span id="percent" class="twc-banner-percent">${percent}%</span>
        <button id="closeBtn" type="button" class="twc-banner-close" aria-label="Close notification" title="Close">×</button>
      </div>
    </div>
    <div class="twc-banner-progress-track">
      <div id="fill" class="twc-banner-progress-fill"></div>
    </div>
    <div id="subtitle" class="twc-banner-subtitle">${subtitle}</div>
    <div id="body" class="twc-banner-body">${body}</div>
  </div>
  <script>
    const root = document.getElementById('root');
    const titleEl = document.getElementById('title');
    const percentEl = document.getElementById('percent');
    const fillEl = document.getElementById('fill');
    const subtitleEl = document.getElementById('subtitle');
    const bodyEl = document.getElementById('body');
    const closeBtn = document.getElementById('closeBtn');

    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (window.mirageOverlay) {
        window.mirageOverlay.send('close');
        window.mirageOverlay.close();
      }
    });

    if (window.mirageOverlay) {
      window.mirageOverlay.onMessage((channel, data) => {
        if (channel === 'update' && data) {
          const isComplete = data.state === 'complete';
          root.classList.toggle('twc-banner--running', !isComplete);
          root.classList.toggle('twc-banner--complete', isComplete);

          const clamped = Math.max(0, Math.min(100, Math.round(data.percent || 0)));
          if (data.title !== undefined) titleEl.textContent = data.title;
          percentEl.textContent = clamped + '%';
          fillEl.style.width = clamped + '%';
          if (data.subtitle !== undefined) subtitleEl.textContent = data.subtitle;
          if (data.body !== undefined) bodyEl.textContent = data.body;
        }
      });
    }
  </script>
</body>
</html>`;
  }

  async _ensureBanner(initialData) {
    if (this._overlay) {
      this._updateBanner(initialData);
      return this._overlay;
    }

    if (!this.app.ui || typeof this.app.ui.createOverlay !== 'function') {
      return null;
    }

    const bounds = this._getOverlayBounds();
    const html = this._getOverlayHtml(initialData);

    try {
      this._overlay = await this.app.ui.createOverlay({
        html,
        bounds,
        transparent: true,
        visible: true,
        focus: false,
        closeOnEscape: true,
      });
    } catch (err) {
      console.error('Failed to create Total Word Count overlay:', err);
      return null;
    }

    if (this._unloaded) {
      this._destroyBanner();
      return null;
    }

    this._overlay.onClose(() => this._handleBannerClose());
    this._overlay.onMessage((channel) => {
      if (channel === 'close') {
        this._handleBannerClose();
      }
    });

    if (!this._onResize) {
      this._onResize = () => this._onWindowResize();
      window.addEventListener('resize', this._onResize);
    }

    return this._overlay;
  }

  _updateBanner(data) {
    if (this._unloaded || !this._overlay) return;
    try {
      this._overlay.send('update', data);
    } catch (_) {}
  }

  _destroyBanner() {
    if (this._onResize) {
      window.removeEventListener('resize', this._onResize);
      this._onResize = null;
    }
    if (this._overlay) {
      const ov = this._overlay;
      this._overlay = null;
      try {
        ov.destroy();
      } catch (_) {}
    }
  }

  _handleBannerClose() {
    this._activeScanToken = 0;
    this._isScanning = false;
    this._destroyBanner();
  }

  _isCountableFile(relPath) {
    const ext = path.extname(relPath).toLowerCase();
    if (ext === '.md' || ext === '.markdown') return true;
    if (this.settings.includeTextFiles && ext === '.txt') return true;
    return false;
  }

  _collectOpenEditorContents() {
    const map = new Map();
    const { layout: workspace } = this.app;
    if (!workspace) return map;

    const leaves = [
      ...(workspace.leaves || []),
      ...(workspace.floatingLeaves || []),
    ];

    for (const leaf of leaves) {
      for (const tab of leaf.tabs || []) {
        if (
          tab.type === 'markdown' &&
          tab.filePath &&
          tab.editor &&
          typeof tab.editor.getContent === 'function'
        ) {
          map.set(normalizeRelPath(tab.filePath), tab.editor.getContent());
        }
      }
    }
    return map;
  }

  async _discoverAllFiles(token) {
    const { workspace: vault } = this.app;
    if (!vault.path) {
      const files = await vault.listFilesAsync();
      return (files || []).map(normalizeRelPath);
    }

    const rootDir = vault.path;
    const allFiles = [];
    const stack = [rootDir];
    let sliceStart = performance.now();

    while (stack.length > 0) {
      if (this._unloaded || token !== this._activeScanToken) return null;

      const currentDir = stack.pop();
      let entries = [];
      try {
        entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
      } catch (_) {
        continue;
      }

      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) {
            continue;
          }
          stack.push(path.join(currentDir, entry.name));
        } else if (entry.isFile()) {
          const fullPath = path.join(currentDir, entry.name);
          const relPath = normalizeRelPath(path.relative(rootDir, fullPath));
          allFiles.push(relPath);
        }
      }

      if (performance.now() - sliceStart >= 12) {
        await yieldToMainThread();
        sliceStart = performance.now();
      }
    }

    return allFiles;
  }

  async _readFileAsync(relPath, openEditorContents) {
    if (openEditorContents.has(relPath)) {
      return openEditorContents.get(relPath);
    }

    const { workspace: vault } = this.app;
    if (vault.path) {
      const absPath = path.join(vault.path, ...relPath.split('/'));
      return fs.promises.readFile(absPath, 'utf8');
    }

    return vault.readFile(relPath);
  }

  async countTotalWords() {
    const { workspace: vault } = this.app;

    if (!vault.isOpen()) {
      this.app.notify({
        title: 'Total Word Count',
        body: 'No workspace is currently open.',
        type: 'warning',
      });
      return;
    }

    if (this._isScanning) {
      return;
    }

    this._destroyBanner();
    const token = ++this._scanToken;
    this._activeScanToken = token;
    this._isScanning = true;

    await this._ensureBanner({
      state: 'running',
      title: 'Counting Total Words',
      percent: 0,
      subtitle: '0% — Discovering files...',
      body: 'Scanning files in the background.',
    });

    if (this._unloaded || token !== this._activeScanToken) {
      this._destroyBanner();
      return;
    }

    try {
      const allFiles = await this._discoverAllFiles(token);
      if (!allFiles || this._unloaded || token !== this._activeScanToken) {
        return;
      }

      const totalFiles = allFiles.length;
      if (totalFiles === 0) {
        this._updateBanner({
          state: 'complete',
          title: 'Total Word Count Complete',
          percent: 100,
          subtitle: '100% (0 / 0 files) — 0 total words',
          body: 'No files found.',
        });
        return;
      }

      const openEditorContents = this._collectOpenEditorContents();
      let processed = 0;
      let countedFiles = 0;
      let totalWords = 0;
      let lastRenderAt = performance.now();
      let lastPercent = 0;
      let sliceStart = performance.now();

      for (const relPath of allFiles) {
        if (this._unloaded || token !== this._activeScanToken) {
          return;
        }

        if (this._isCountableFile(relPath)) {
          try {
            const content = await this._readFileAsync(relPath, openEditorContents);
            totalWords += countWords(content, this.settings.excludeFrontmatter);
            countedFiles++;
          } catch (_) {
            // Skip unreadable files without halting the scan
          }
        }

        if (this._unloaded || token !== this._activeScanToken) {
          return;
        }

        processed++;
        const percent = Math.min(99, Math.floor((processed / totalFiles) * 100));
        const now = performance.now();

        if (
          (percent !== lastPercent && now - lastRenderAt >= 80) ||
          now - lastRenderAt >= 250
        ) {
          lastPercent = percent;
          lastRenderAt = now;

          this._updateBanner({
            state: 'running',
            title: 'Counting Total Words',
            percent,
            subtitle: `${percent}% (${processed.toLocaleString()} / ${totalFiles.toLocaleString()} files)`,
            body: `${totalWords.toLocaleString()} words across ${countedFiles.toLocaleString()} notes`,
          });
        }

        if (now - sliceStart >= 12) {
          await yieldToMainThread();
          sliceStart = performance.now();
        }
      }

      if (this._unloaded || token !== this._activeScanToken) {
        return;
      }

      this._updateBanner({
        state: 'complete',
        title: 'Total Word Count Complete',
        percent: 100,
        subtitle: `100% (${totalFiles.toLocaleString()} / ${totalFiles.toLocaleString()} files) — ${totalWords.toLocaleString()} words`,
        body: `Scanned ${totalFiles.toLocaleString()} files (${countedFiles.toLocaleString()} notes counted).`,
      });
    } finally {
      if (token === this._activeScanToken) {
        this._isScanning = false;
      }
    }
  }
};