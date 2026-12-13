const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

try {
  delete require.cache[require.resolve('./helpers/modalHtml')];
} catch (_) {}
const { buildModalHtml } = require('./helpers/modalHtml');

let electronShell = null;
try {
  electronShell = require('electron').shell;
} catch (_) {
  electronShell = null;
}

const DEFAULT_EXCLUDES = [
  '.git',
  'node_modules',
  'Library',
  'Caches',
  '.Trash',
  '.cache',
  '.local',
  'site-packages',
  'venv',
  '.venv'
];

const EXTRA_NODE_EXCLUDES = new Set([
  '.npm',
  '.nvm',
  '.cargo',
  '.rustup',
  '.pyenv',
  '.conda',
  '.docker',
  '.vscode',
  '.cursor',
  'Applications',
  'Movies',
  'Music',
  'Public'
]);

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif', 'bmp'];
const IMAGE_EXT_SET = new Set(IMAGE_EXTENSIONS.map((e) => `.${e}`));
const MAX_PREVIEW_BYTES = 30 * 1024 * 1024; // 30 MB safety cap for base64 IPC preview

const MIME_MAP = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  bmp: 'image/bmp'
};

/** @param {import('../../mirage').AppContext} app */
module.exports = class QuickImageModalExtension {
  constructor(app, manifest) {
    this.app = app;
    this.manifest = manifest;
    this.activeOverlay = null;
    this.overlayUnsubMessage = null;
    this.overlayUnsubClose = null;
    this.scanChild = null;
    this.sessionToken = 0;
    this.overlayReady = false;
    this.pendingScanPayload = null;
    this.pendingStatusMessage = null;
    this.settings = {
      searchRoot: '',
      excludeDirs: DEFAULT_EXCLUDES.join(', '),
      filterExcludeFolders: '',
      closeOnReveal: false
    };
  }

  async onload() {
    const saved = await this.loadData();
    if (saved && typeof saved === 'object') {
      this.settings = { ...this.settings, ...saved };
    }

    this.addSettingTab({
      name: 'QuickImageModal',
      description: 'Configure image search root, excluded folders, and reveal behavior.',
      settings: [
        {
          key: 'searchRoot',
          name: 'Search Root Directory',
          description: 'Leave blank to search your entire home directory (~).',
          type: 'text',
          placeholder: os.homedir(),
          default: ''
        },
        {
          key: 'excludeDirs',
          name: 'Excluded Folder Names',
          description: 'Comma-separated folder names to skip during scanning.',
          type: 'text',
          placeholder: DEFAULT_EXCLUDES.join(', '),
          default: DEFAULT_EXCLUDES.join(', ')
        },
        {
          key: 'filterExcludeFolders',
          name: 'Modal Exclude Folders Filter',
          description: 'Comma-separated folder names hidden by the modal\'s Exclude folders bar (e.g. .vscode, dist).',
          type: 'text',
          placeholder: '.vscode, dist',
          default: ''
        },
        {
          key: 'closeOnReveal',
          name: 'Close Modal After Reveal',
          description: 'Automatically close the modal when pressing Enter to reveal an image.',
          type: 'toggle',
          default: false
        }
      ]
    });

    this.addCommand({
      id: 'quickimagemodal:open',
      name: 'QuickImageModal: Search All Computer Images',
      callback: () => this.openModal()
    });
  }

  async onSettingChange(key, value) {
    this.settings[key] = value;
    await this.saveData(this.settings);
  }

  onunload() {
    this.closeModal();
  }

  getSearchRoot() {
    const raw = (this.settings.searchRoot || '').trim();
    if (!raw) return os.homedir();
    if (raw === '~') return os.homedir();
    if (raw.startsWith('~/') || raw.startsWith('~\\')) {
      return path.join(os.homedir(), raw.slice(2));
    }
    return path.resolve(raw);
  }

  getExcludeList() {
    const raw = (this.settings.excludeDirs || '').trim();
    if (!raw) return [...DEFAULT_EXCLUDES];
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  async openModal() {
    if (this.activeOverlay) {
      this.activeOverlay.focus();
      return;
    }

    const token = ++this.sessionToken;
    this.overlayReady = false;
    this.pendingScanPayload = null;
    this.pendingStatusMessage = null;

    const overlay = await this.app.ui.createOverlay({
      html: buildModalHtml({ isMac: process.platform === 'darwin' }),
      fullWindow: true,
      transparent: true,
      focus: true,
      closeOnEscape: false
    });

    if (token !== this.sessionToken) {
      overlay.destroy();
      return;
    }

    this.activeOverlay = overlay;
    this.overlayUnsubClose = overlay.onClose(() => this.closeModal());
    this.overlayUnsubMessage = overlay.onMessage((channel, data) => {
      this.handleOverlayMessage(token, channel, data);
    });

    this.startImageScan(token);
  }

  closeModal() {
    this.sessionToken++;
    this.overlayReady = false;
    this.pendingScanPayload = null;
    this.pendingStatusMessage = null;

    if (this.scanChild) {
      try {
        this.scanChild.kill('SIGTERM');
      } catch (_) {}
      this.scanChild = null;
    }

    if (this.overlayUnsubMessage) {
      try { this.overlayUnsubMessage(); } catch (_) {}
      this.overlayUnsubMessage = null;
    }

    if (this.overlayUnsubClose) {
      try { this.overlayUnsubClose(); } catch (_) {}
      this.overlayUnsubClose = null;
    }

    if (this.activeOverlay) {
      const ov = this.activeOverlay;
      this.activeOverlay = null;
      ov.destroy();
    }
  }

  handleOverlayMessage(token, channel, data) {
    if (token !== this.sessionToken || !this.activeOverlay) return;

    if (channel === 'ready') {
      this.overlayReady = true;
      this.activeOverlay.send('init-state', {
        excludeFolders: this.settings.filterExcludeFolders || ''
      });
      if (this.pendingStatusMessage) {
        this.activeOverlay.send('scan-status', { message: this.pendingStatusMessage });
        this.pendingStatusMessage = null;
      }
      if (this.pendingScanPayload) {
        this.activeOverlay.send('images-loaded', this.pendingScanPayload);
        this.pendingScanPayload = null;
      }
      return;
    }

    if (channel === 'set-exclude-folders' && data && typeof data.value === 'string') {
      this.settings.filterExcludeFolders = data.value;
      this.saveData(this.settings);
      return;
    }

    if (channel === 'rescan') {
      if (this.scanChild) {
        try { this.scanChild.kill('SIGTERM'); } catch (_) {}
        this.scanChild = null;
      }
      const nextToken = ++this.sessionToken;
      this.overlayUnsubMessage && this.overlayUnsubMessage();
      this.overlayUnsubClose && this.overlayUnsubClose();
      this.overlayUnsubClose = this.activeOverlay.onClose(() => this.closeModal());
      this.overlayUnsubMessage = this.activeOverlay.onMessage((ch, d) => {
        this.handleOverlayMessage(nextToken, ch, d);
      });
      this.startImageScan(nextToken);
      return;
    }

    if (channel === 'close') {
      this.closeModal();
      return;
    }

    if (channel === 'request-preview' && data && data.path) {
      this.sendPreview(token, data.path, data.requestId);
      return;
    }

    if (channel === 'reveal-image' && data && data.path) {
      this.revealInFileManager(data.path);
      return;
    }

    if (channel === 'delete-image' && data && data.path) {
      this.executePermanentDelete(token, data.path);
    }
  }

  sendStatus(token, message) {
    if (token !== this.sessionToken || !this.activeOverlay) return;
    if (this.overlayReady) {
      this.activeOverlay.send('scan-status', { message });
    } else {
      this.pendingStatusMessage = message;
    }
  }

  deliverScanResult(token, payload) {
    if (token !== this.sessionToken || !this.activeOverlay) return;
    this.pendingStatusMessage = null;
    if (this.overlayReady) {
      this.activeOverlay.send('images-loaded', payload);
    } else {
      this.pendingScanPayload = payload;
    }
  }

  async resolveFdBinary() {
    const home = os.homedir();
    const candidates = [
      '/opt/homebrew/bin/fd',
      '/usr/local/bin/fd',
      path.join(home, '.cargo', 'bin', 'fd'),
      path.join(home, '.local', 'bin', 'fd'),
      '/opt/local/bin/fd',
      '/usr/bin/fd',
      '/usr/bin/fdfind'
    ];
    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch (_) {}
    }

    if (process.platform !== 'win32') {
      const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
      const resolved = await new Promise((resolve) => {
        execFile(shell, ['-lc', 'command -v fd || command -v fdfind'], { timeout: 1500 }, (err, stdout) => {
          if (err || !stdout) {
            resolve(null);
            return;
          }
          const first = stdout.trim().split('\n')[0].trim();
          resolve(first && fs.existsSync(first) ? first : null);
        });
      });
      if (resolved) return resolved;
    }

    return null;
  }

  async startImageScan(token) {
    const searchRoot = this.getSearchRoot();
    const excludes = this.getExcludeList();
    const homeDir = os.homedir();

    if (!fs.existsSync(searchRoot)) {
      this.deliverScanResult(token, {
        images: [],
        homeDir,
        searchRoot,
        error: `Search root does not exist: ${searchRoot}`
      });
      return;
    }

    this.sendStatus(token, `⚡ Locating fd and preparing scan in ${searchRoot}...`);
    const fdBin = await this.resolveFdBinary();
    if (token !== this.sessionToken) return;

    if (fdBin) {
      try {
        const fdResult = await this.scanWithFd(token, fdBin, searchRoot, excludes);
        if (token !== this.sessionToken) return;

        if (fdResult.images.length > 0) {
          this.deliverScanResult(token, {
            images: fdResult.images,
            homeDir,
            searchRoot,
            scanner: 'fd'
          });
          return;
        }

        const errDetail = fdResult.stderr ? ` Details: ${fdResult.stderr}` : '';
        const sandboxHint = searchRoot.includes('/Library/Containers/')
          ? ' Mirage Editor appears to be running in a macOS sandbox container; set a Search Root in Settings → Extensions → QuickImageModal.'
          : ' If your images are in Desktop/Documents/Downloads/Pictures, check System Settings → Privacy & Security → Files & Folders / Full Disk Access for Mirage Editor.';

        this.deliverScanResult(token, {
          images: [],
          homeDir,
          searchRoot,
          scanner: 'fd',
          error: `fd (${fdBin}) scanned "${searchRoot}" and found 0 images.${errDetail}${sandboxHint}`
        });
        return;
      } catch (fdErr) {
        if (token !== this.sessionToken) return;
        this.sendStatus(token, `⚠️ fd failed (${fdErr.message}). Falling back to folder scan in ${searchRoot}...`);
      }
    } else {
      this.sendStatus(token, `⚠️ fd not found. Scanning folders in ${searchRoot} (install fd for faster scans)...`);
    }

    try {
      const nodeResult = await this.scanWithNode(token, searchRoot, excludes);
      if (token !== this.sessionToken) return;

      let infoMsg = '';
      if (nodeResult.images.length === 0) {
        const permHint = nodeResult.permissionErrors > 0
          ? ` ${nodeResult.permissionErrors} folders were blocked by OS permissions (check System Settings → Privacy & Security → Files & Folders / Full Disk Access for Mirage Editor).`
          : '';
        infoMsg = `No images found in "${searchRoot}" (checked ${nodeResult.visitedDirs} folders).${permHint}`;
      }

      this.deliverScanResult(token, {
        images: nodeResult.images,
        homeDir,
        searchRoot,
        scanner: 'node',
        error: infoMsg || undefined
      });
    } catch (nodeErr) {
      if (token !== this.sessionToken) return;
      this.deliverScanResult(token, {
        images: [],
        homeDir,
        searchRoot,
        error: nodeErr.message || 'Failed to scan images.'
      });
    }
  }

  runFdProcess(token, fdBin, args, useStat, searchRoot) {
    return new Promise((resolve, reject) => {
      const home = os.homedir();
      const extraPaths = [
        '/opt/homebrew/bin',
        '/usr/local/bin',
        '/opt/local/bin',
        path.join(home, '.cargo', 'bin'),
        path.join(home, '.local', 'bin'),
        '/usr/bin',
        '/bin'
      ];
      const env = {
        ...process.env,
        PATH: `${extraPaths.join(':')}:${process.env.PATH || ''}`
      };

      let stdout = '';
      let stderr = '';
      let lineCountApprox = 0;
      let lastStatusAt = 0;
      let spawnError = null;

      this.sendStatus(token, `⚡ Scanning ${searchRoot} with ${path.basename(fdBin)}...`);
      const child = spawn(fdBin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
      this.scanChild = child;

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
        for (let i = 0; i < chunk.length; i++) {
          if (chunk.charCodeAt(i) === 10) lineCountApprox++;
        }
        const now = Date.now();
        if (now - lastStatusAt > 250) {
          lastStatusAt = now;
          this.sendStatus(token, `⚡ Scanning ${searchRoot}... (${lineCountApprox.toLocaleString()} images found so far)`);
        }
      });

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        if (stderr.length < 2048) {
          stderr += chunk;
        }
      });

      child.on('error', (err) => {
        spawnError = err;
      });

      child.on('close', (code) => {
        if (this.scanChild === child) {
          this.scanChild = null;
        }
        if (token !== this.sessionToken) {
          resolve({ images: [], stderr: '' });
          return;
        }
        if (spawnError) {
          reject(spawnError);
          return;
        }
        const trimmed = stdout.trim();
        const cleanErr = stderr.trim().split('\n')[0] || '';
        if (!trimmed) {
          if (code && code !== 0) {
            reject(new Error(cleanErr || `fd exited with code ${code}`));
            return;
          }
          resolve({ images: [], stderr: cleanErr });
          return;
        }

        const lines = trimmed.split('\n');
        if (useStat) {
          const parsed = [];
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const spaceIdx = line.indexOf(' ');
            if (spaceIdx === -1) continue;
            const mtime = Number(line.slice(0, spaceIdx)) || 0;
            const filePath = line.slice(spaceIdx + 1).trim();
            if (filePath) {
              parsed.push({ mtime, filePath });
            }
          }
          parsed.sort((a, b) => b.mtime - a.mtime);
          resolve({ images: parsed.map((p) => p.filePath), stderr: cleanErr });
        } else {
          resolve({
            images: lines.map((l) => l.trim()).filter(Boolean),
            stderr: cleanErr
          });
        }
      });
    });
  }

  async scanWithFd(token, fdBin, searchRoot, excludes) {
    const baseArgs = ['--type', 'f'];
    for (const ext of IMAGE_EXTENSIONS) {
      baseArgs.push('-e', ext);
    }
    baseArgs.push('--hidden', '--no-ignore');
    for (const ex of excludes) {
      baseArgs.push('--exclude', ex);
    }
    baseArgs.push('.', searchRoot);

    const useStat = process.platform === 'darwin' || process.platform === 'linux';
    if (useStat) {
      const statFmt = process.platform === 'darwin' ? '%m %N' : '%Y %n';
      const statBin = process.platform === 'darwin' && fs.existsSync('/usr/bin/stat') ? '/usr/bin/stat' : 'stat';
      const statArgs = [...baseArgs, '-X', statBin, process.platform === 'darwin' ? '-f' : '-c', statFmt];
      try {
        const res = await this.runFdProcess(token, fdBin, statArgs, true, searchRoot);
        if (res.images.length > 0 || token !== this.sessionToken) {
          return res;
        }
      } catch (_) {
        // Retry without -X stat
      }
    }

    return this.runFdProcess(token, fdBin, baseArgs, false, searchRoot);
  }

  async scanWithNode(token, searchRoot, excludes) {
    const excludeSet = new Set(excludes);
    for (const extra of EXTRA_NODE_EXCLUDES) {
      excludeSet.add(extra);
    }

    const results = [];
    const queue = [searchRoot];
    let visitedDirs = 0;
    let permissionErrors = 0;
    let lastStatusAt = 0;

    while (queue.length > 0) {
      if (token !== this.sessionToken) {
        return { images: [], visitedDirs, permissionErrors };
      }

      const batchDirs = queue.splice(0, 16);
      const dirListings = await Promise.all(
        batchDirs.map(async (dir) => {
          try {
            const entries = await fs.promises.readdir(dir, { withFileTypes: true });
            return { dir, entries, err: null };
          } catch (err) {
            return { dir, entries: null, err };
          }
        })
      );

      const statTasks = [];
      for (const item of dirListings) {
        if (item.err) {
          if (item.err.code === 'EPERM' || item.err.code === 'EACCES') {
            permissionErrors++;
          }
          continue;
        }
        visitedDirs++;
        for (const entry of item.entries) {
          const name = entry.name;
          if (entry.isDirectory()) {
            if (!excludeSet.has(name)) {
              queue.push(path.join(item.dir, name));
            }
          } else if (entry.isFile() || entry.isSymbolicLink()) {
            const ext = path.extname(name).toLowerCase();
            if (IMAGE_EXT_SET.has(ext)) {
              const fullPath = path.join(item.dir, name);
              statTasks.push(
                fs.promises.stat(fullPath).then(
                  (st) => (st.isFile() ? { mtime: st.mtimeMs, filePath: fullPath } : null),
                  () => null
                )
              );
            }
          }
        }
      }

      if (statTasks.length > 0) {
        const stats = await Promise.all(statTasks);
        for (const s of stats) {
          if (s) results.push(s);
        }
      }

      const now = Date.now();
      if (now - lastStatusAt > 250) {
        lastStatusAt = now;
        this.sendStatus(
          token,
          `⚡ Scanning folders in ${searchRoot}... (${visitedDirs.toLocaleString()} folders, ${results.length.toLocaleString()} images)`
        );
      }

      await new Promise((r) => setTimeout(r, 0));
    }

    results.sort((a, b) => b.mtime - a.mtime);
    return {
      images: results.map((r) => r.filePath),
      visitedDirs,
      permissionErrors
    };
  }

  async sendPreview(token, filePath, requestId) {
    if (token !== this.sessionToken || !this.activeOverlay) return;

    try {
      const stats = await fs.promises.stat(filePath);
      if (token !== this.sessionToken || !this.activeOverlay) return;

      const sizeMb = (stats.size / (1024 * 1024)).toFixed(2);
      const caption = `${path.basename(filePath)} (${sizeMb} MB) — ${filePath}`;

      if (stats.size > MAX_PREVIEW_BYTES) {
        this.activeOverlay.send('preview-data', {
          requestId,
          path: filePath,
          caption,
          error: `Image is too large for inline preview (${sizeMb} MB). Press Enter to reveal.`
        });
        return;
      }

      const ext = path.extname(filePath).slice(1).toLowerCase();
      const mime = MIME_MAP[ext] || `image/${ext || 'png'}`;
      const buf = await fs.promises.readFile(filePath);
      if (token !== this.sessionToken || !this.activeOverlay) return;

      this.activeOverlay.send('preview-data', {
        requestId,
        path: filePath,
        caption,
        dataUrl: `data:${mime};base64,${buf.toString('base64')}`
      });
    } catch (err) {
      if (token !== this.sessionToken || !this.activeOverlay) return;
      this.activeOverlay.send('preview-data', {
        requestId,
        path: filePath,
        caption: filePath,
        error: `Preview error: ${err.message}`
      });
    }
  }

  revealInFileManager(targetPath) {
    const filename = path.basename(targetPath);
    try {
      if (electronShell && typeof electronShell.showItemInFolder === 'function') {
        electronShell.showItemInFolder(targetPath);
      } else {
        this.revealFallback(targetPath);
      }
      this.app.notify({
        title: 'QuickImageModal',
        body: `📂 Revealed: ${filename}`,
        type: 'info'
      });
      if (this.settings.closeOnReveal) {
        this.closeModal();
      }
    } catch (err) {
      try {
        this.revealFallback(targetPath);
        this.app.notify({
          title: 'QuickImageModal',
          body: `📂 Revealed: ${filename}`,
          type: 'info'
        });
        if (this.settings.closeOnReveal) {
          this.closeModal();
        }
      } catch (fallbackErr) {
        this.app.notify({
          title: 'QuickImageModal',
          body: `Failed to reveal ${filename}: ${fallbackErr.message || err.message}`,
          type: 'error'
        });
      }
    }
  }

  revealFallback(targetPath) {
    if (process.platform === 'darwin') {
      execFile('open', ['-R', targetPath]);
    } else if (process.platform === 'win32') {
      execFile('explorer.exe', [`/select,${targetPath}`]);
    } else {
      execFile('xdg-open', [path.dirname(targetPath)]);
    }
  }

  async executePermanentDelete(token, targetPath) {
    const filename = path.basename(targetPath);
    try {
      await fs.promises.unlink(targetPath);
      this.app.notify({
        title: 'QuickImageModal',
        body: `💥 Permanently deleted: ${filename}`,
        type: 'success'
      });
      if (token === this.sessionToken && this.activeOverlay) {
        this.activeOverlay.send('delete-success', { path: targetPath });
      }
    } catch (err) {
      this.app.notify({
        title: 'QuickImageModal',
        body: `Failed to delete ${filename}: ${err.message}`,
        type: 'error'
      });
    }
  }
};
