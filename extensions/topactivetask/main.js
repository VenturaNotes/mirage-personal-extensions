const STATUS_BAR_ID = 'topactivetask-status';

const DEFAULT_SETTINGS = {
  enabled: true,
  filePath: '',
  showInStatusBar: true,
  stripPrefix: true,
  notifyOnChange: false
};

function normalizePath(p) {
  return String(p || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
}

function detectEol(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function parseTopTask(content) {
  if (typeof content !== 'string' || content.length === 0) {
    return { task: null, lineIndex: -1, lineNumber: -1, bodyStartIndex: 0, lines: [''], eol: '\n' };
  }

  const eol = detectEol(content);
  const lines = content.split(/\r?\n/);
  let bodyStartIndex = 0;

  if (lines.length > 0 && /^\uFEFF?---\s*$/.test(lines[0])) {
    for (let i = 1; i < lines.length; i++) {
      if (/^(?:---|\.\.\.)\s*$/.test(lines[i])) {
        bodyStartIndex = i + 1;
        break;
      }
    }
  }

  for (let i = bodyStartIndex; i < lines.length; i++) {
    if (lines[i].trim().length > 0) {
      return {
        task: lines[i],
        lineIndex: i,
        lineNumber: i + 1,
        bodyStartIndex,
        lines,
        eol
      };
    }
  }

  return {
    task: null,
    lineIndex: -1,
    lineNumber: -1,
    bodyStartIndex,
    lines,
    eol
  };
}

/** @param {import('../../mirage').AppContext} app */
module.exports = class TopActiveTaskExtension {
  constructor(app, manifest) {
    this.app = app;
    this.manifest = manifest;
    this.settings = Object.assign({}, DEFAULT_SETTINGS);
    this.currentTask = null;
    this.statusEl = null;
    this.statusLabelEl = null;
    this._refreshTimer = null;
    this._onRootKeyUp = null;
    this._lastNotifiedKey = null;
  }

  async onload() {
    const saved = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, saved || {});

    this.addSettingTab({
      name: 'TopActiveTask',
      description: 'Use the first non-empty line (excluding YAML frontmatter) of a chosen markdown file as your active task.',
      settings: [
        {
          key: 'enabled',
          name: 'Active Task Tracking Enabled',
          description: 'Enable or deactivate active task parsing and status bar display.',
          type: 'toggle',
          default: this.settings.enabled
        },
        {
          key: 'filePath',
          name: 'Task Markdown File',
          description: 'Workspace-relative path to the markdown file whose top line is your active task (e.g. Tasks/Active.md).',
          type: 'text',
          placeholder: 'Tasks/Active.md',
          default: this.settings.filePath
        },
        {
          key: 'browseFile',
          name: 'Choose File from Workspace',
          description: 'Open the fuzzy file picker to select your active task markdown file.',
          type: 'button',
          buttonLabel: 'Browse Workspace...',
          action: 'browse-file'
        },
        {
          key: 'showInStatusBar',
          name: 'Show in Status Bar',
          description: 'Display the current active task in the Mirage Editor status bar.',
          type: 'toggle',
          default: this.settings.showInStatusBar
        },
        {
          key: 'stripPrefix',
          name: 'Strip Markdown Task/List Prefix',
          description: 'Hide leading list or checkbox markers (e.g. "- [ ] ") when displaying the active task.',
          type: 'toggle',
          default: this.settings.stripPrefix
        },
        {
          key: 'notifyOnChange',
          name: 'Notify When Active Task Changes',
          description: 'Show a notification whenever the top task in the configured file changes.',
          type: 'toggle',
          default: this.settings.notifyOnChange
        }
      ]
    });

    this.addCommand({
      id: 'topactivetask:toggle-enabled',
      name: 'TopActiveTask: Toggle Active Task Tracking (Turn On/Off)',
      callback: () => this.toggleEnabled()
    });

    this.addCommand({
      id: 'topactivetask:select-file',
      name: 'TopActiveTask: Select Active Task File',
      callback: () => this.selectTaskFile()
    });

    if (typeof this.registerEvent === 'function') {
      this.registerEvent(
        this.app.workspace.onChange((ev) => {
          if (!this.settings.enabled) return;
          if (this.isTargetPath(ev && ev.path)) {
            this.scheduleRefresh(40);
          }
        })
      );

      this.registerEvent(
        this.app.events.on('file-modified', (filePath) => {
          if (!this.settings.enabled) return;
          if (this.isTargetPath(filePath)) {
            this.scheduleRefresh(40);
          }
        })
      );

      this.registerEvent(
        this.app.events.on('file-deleted', (filePath) => {
          if (!this.settings.enabled) return;
          if (this.isTargetPath(filePath)) {
            this.scheduleRefresh(40);
          }
        })
      );

      this.registerEvent(
        this.app.events.on('cache-updated', (filePath) => {
          if (!this.settings.enabled) return;
          if (this.isTargetPath(filePath)) {
            this.scheduleRefresh(40);
          }
        })
      );

      this.registerEvent(
        this.app.events.on('workspace-opened', () => {
          if (!this.settings.enabled) return;
          this.scheduleRefresh(60);
        })
      );

      this.registerEvent(
        this.app.layout.events.on('active-tab-change', () => {
          if (!this.settings.enabled) return;
          this.scheduleRefresh(40);
        })
      );
    }

    if (this.app.layout && this.app.layout.rootEl) {
      this._onRootKeyUp = () => {
        if (!this.settings.enabled) return;
        const active = this.app.layout.getActiveFile();
        if (active && this.isTargetPath(active.path)) {
          this.scheduleRefresh(120);
        }
      };
      this.app.layout.rootEl.addEventListener('keyup', this._onRootKeyUp);
    }

    this.syncStatusBarVisibility();
    this.refresh({ silent: true });
  }

  onunload() {
    if (this._refreshTimer) {
      clearTimeout(this._refreshTimer);
      this._refreshTimer = null;
    }
    if (this._onRootKeyUp && this.app.layout && this.app.layout.rootEl) {
      this.app.layout.rootEl.removeEventListener('keyup', this._onRootKeyUp);
      this._onRootKeyUp = null;
    }
    this.removeStatusBar();
  }

  async toggleEnabled() {
    await this.setEnabled(!this.settings.enabled);
  }

  async setEnabled(enabled) {
    const nextState = Boolean(enabled);
    if (this.settings.enabled === nextState) {
      this.app.notify({
        title: 'TopActiveTask',
        body: nextState ? 'Active task tracking is already active.' : 'Active task tracking is already deactivated.',
        type: 'info'
      });
      return;
    }

    this.settings.enabled = nextState;
    if (!nextState && this._refreshTimer) {
      clearTimeout(this._refreshTimer);
      this._refreshTimer = null;
    }

    if (this.settingTab && Array.isArray(this.settingTab.settings)) {
      const item = this.settingTab.settings.find((s) => s.key === 'enabled');
      if (item) item.default = this.settings.enabled;
    }

    await this.saveData(this.settings);
    this.syncStatusBarVisibility();
    this.refresh({ silent: true });

    this.app.notify({
      title: 'TopActiveTask',
      body: nextState ? 'Active task tracking activated.' : 'Active task tracking deactivated.',
      type: nextState ? 'success' : 'info'
    });
  }

  async onSettingChange(key, value) {
    if (key === 'filePath') {
      this.settings.filePath = normalizePath(value);
      this._lastNotifiedKey = null;
    } else {
      this.settings[key] = value;
    }

    if (key === 'enabled' && !value && this._refreshTimer) {
      clearTimeout(this._refreshTimer);
      this._refreshTimer = null;
    }

    if (this.settingTab && Array.isArray(this.settingTab.settings)) {
      const item = this.settingTab.settings.find((s) => s.key === key);
      if (item) item.default = this.settings[key];
    }

    await this.saveData(this.settings);
    this.syncStatusBarVisibility();
    this.refresh({ silent: true });
  }

  async onSettingAction(action) {
    if (action === 'browse-file') {
      await this.selectTaskFile();
    }
  }

  isTargetPath(candidatePath) {
    if (!this.settings.enabled) return false;
    const target = normalizePath(this.settings.filePath);
    if (!target || !candidatePath) return false;
    return normalizePath(candidatePath) === target;
  }

  scheduleRefresh(delay = 50) {
    if (!this.settings.enabled) return;
    if (this._refreshTimer) {
      clearTimeout(this._refreshTimer);
    }
    this._refreshTimer = setTimeout(() => {
      this._refreshTimer = null;
      this.refresh({ silent: false });
    }, delay);
  }

  findOpenMarkdownTabs(relPath) {
    const target = normalizePath(relPath);
    const tabs = [];
    const allLeaves = [
      ...(Array.isArray(this.app.layout.leaves) ? this.app.layout.leaves : []),
      ...(Array.isArray(this.app.layout.floatingLeaves) ? this.app.layout.floatingLeaves : [])
    ];
    for (const leaf of allLeaves) {
      if (!leaf || !Array.isArray(leaf.tabs)) continue;
      for (const tab of leaf.tabs) {
        if (tab && tab.type === 'markdown' && tab.editor && normalizePath(tab.filePath) === target) {
          tabs.push(tab);
        }
      }
    }
    return tabs;
  }

  findExistingTab(relPath) {
    const target = normalizePath(relPath);
    if (!target || !this.app.layout) return null;

    const allLeaves = [
      ...(Array.isArray(this.app.layout.leaves) ? this.app.layout.leaves : []),
      ...(Array.isArray(this.app.layout.floatingLeaves) ? this.app.layout.floatingLeaves : [])
    ];

    for (const leaf of allLeaves) {
      if (!leaf || !Array.isArray(leaf.tabs)) continue;
      for (const tab of leaf.tabs) {
        if (tab && normalizePath(tab.filePath) === target) {
          return { leaf, tab };
        }
      }
    }
    return null;
  }

  readTargetContent(relPath) {
    const target = normalizePath(relPath);
    if (!target) return null;

    const openTabs = this.findOpenMarkdownTabs(target);
    if (openTabs.length > 0) {
      return openTabs[0].editor.getContent();
    }

    if (this.app.workspace && this.app.workspace.isOpen() && this.app.workspace.exists(target)) {
      return this.app.workspace.readFile(target);
    }

    return null;
  }

  writeTargetContent(relPath, newContent) {
    const target = normalizePath(relPath);
    if (!target) return;

    const openTabs = this.findOpenMarkdownTabs(target);
    for (const tab of openTabs) {
      tab.editor.setContentIfDifferent(newContent);
      tab.editor.flush();
    }

    if (this.app.workspace && this.app.workspace.isOpen()) {
      this.app.workspace.writeFile(target, newContent);
    }
  }

  formatTaskText(rawLine) {
    if (!rawLine) return '';
    let text = rawLine.trim();
    if (this.settings.stripPrefix) {
      text = text.replace(/^(?:[-*+]\s+(?:\[[^\]]\]\s+)?|\d+[.)]\s+)/, '').trim();
    }
    return text || rawLine.trim();
  }

  getActiveTaskInfo() {
    if (!this.settings.enabled) {
      return { status: 'disabled', filePath: '', task: null, displayText: '', lineIndex: -1, lineNumber: -1 };
    }

    const filePath = normalizePath(this.settings.filePath);
    if (!filePath) {
      return { status: 'unconfigured', filePath: '', task: null, displayText: '', lineIndex: -1, lineNumber: -1 };
    }

    const content = this.readTargetContent(filePath);
    if (content === null) {
      return { status: 'missing', filePath, task: null, displayText: '', lineIndex: -1, lineNumber: -1 };
    }

    const parsed = parseTopTask(content);
    if (!parsed.task) {
      return { status: 'empty', filePath, task: null, displayText: '', lineIndex: -1, lineNumber: -1, parsed };
    }

    return {
      status: 'active',
      filePath,
      task: parsed.task,
      displayText: this.formatTaskText(parsed.task),
      lineIndex: parsed.lineIndex,
      lineNumber: parsed.lineNumber,
      parsed
    };
  }

  syncStatusBarVisibility() {
    if (!this.settings.enabled || !this.settings.showInStatusBar) {
      this.removeStatusBar();
      return;
    }

    if (!this.statusEl) {
      const el = this.app.statusBar.addItem(STATUS_BAR_ID, { alignment: 'left', priority: 50 });
      el.classList.add('topactivetask-status');

      const dot = document.createElement('span');
      dot.className = 'topactivetask-dot';

      const label = document.createElement('span');
      label.className = 'topactivetask-label';

      el.textContent = '';
      el.appendChild(dot);
      el.appendChild(label);
      el.addEventListener('click', () => this.openTaskFile());

      this.statusEl = el;
      this.statusLabelEl = label;
    }
  }

  removeStatusBar() {
    if (this.statusEl) {
      this.app.statusBar.removeItem(STATUS_BAR_ID);
      this.statusEl = null;
      this.statusLabelEl = null;
    }
  }

  refresh(options = {}) {
    if (!this.settings.enabled) {
      this.currentTask = null;
      this._lastNotifiedKey = null;
      if (this._refreshTimer) {
        clearTimeout(this._refreshTimer);
        this._refreshTimer = null;
      }
      return;
    }

    const info = this.getActiveTaskInfo();
    const prevTask = this.currentTask;
    this.currentTask = info;

    this.renderStatusBar(info);

    if (!options.silent && this.settings.notifyOnChange && info.status === 'active') {
      const key = `${info.filePath}::${info.task}`;
      if (this._lastNotifiedKey !== null && this._lastNotifiedKey !== key && prevTask && prevTask.task !== info.task) {
        this.app.notify({
          title: 'Active Task Updated',
          body: info.displayText,
          type: 'info'
        });
      }
      this._lastNotifiedKey = key;
    } else if (info.status === 'active') {
      this._lastNotifiedKey = `${info.filePath}::${info.task}`;
    } else {
      this._lastNotifiedKey = null;
    }
  }

  renderStatusBar(info) {
    if (!this.statusEl || !this.statusLabelEl) return;

    this.statusEl.classList.remove('is-active', 'is-empty', 'is-unconfigured');

    if (info.status === 'unconfigured') {
      this.statusEl.classList.add('is-unconfigured');
      this.statusLabelEl.textContent = 'Set task file in settings';
      this.statusEl.title = 'Click or open TopActiveTask settings to choose your markdown file';
      return;
    }

    if (info.status === 'missing') {
      this.statusEl.classList.add('is-empty');
      this.statusLabelEl.textContent = `File not found (${info.filePath})`;
      this.statusEl.title = `Configured file not found in vault: ${info.filePath}`;
      return;
    }

    if (info.status === 'empty') {
      this.statusEl.classList.add('is-empty');
      this.statusLabelEl.textContent = 'No tasks';
      this.statusEl.title = `${info.filePath} has no lines after frontmatter. Click to open.`;
      return;
    }

    this.statusEl.classList.add('is-active');
    this.statusLabelEl.textContent = info.displayText;
    this.statusEl.title = `${info.displayText}\n\nFile: ${info.filePath} (line ${info.lineNumber}) — Click to open`;
  }

  async selectTaskFile() {
    const result = await this.app.ui.suggestFile({
      title: 'Select Active Task Markdown File',
      placeholder: 'Search markdown files in vault...'
    });

    if (!result || !result.item) return;

    const chosen = normalizePath(result.item.path || result.item.id || result.item.title);
    if (!chosen) return;

    await this.onSettingChange('filePath', chosen);
    this.app.notify({
      title: 'TopActiveTask',
      body: `Active task file set to: ${chosen}`,
      type: 'success'
    });
  }

  async openTaskFile() {
    if (!this.settings.enabled) {
      this.app.notify({
        title: 'TopActiveTask',
        body: 'Active task tracking is deactivated. Enable it to view active tasks.',
        type: 'warning'
      });
      return;
    }

    const info = this.getActiveTaskInfo();
    if (info.status === 'unconfigured') {
      await this.selectTaskFile();
      return;
    }

    if (info.status === 'missing') {
      this.app.notify({
        title: 'TopActiveTask',
        body: `File not found in vault: ${info.filePath}`,
        type: 'warning'
      });
      return;
    }

    const existing = this.findExistingTab(info.filePath);
    if (existing) {
      if (typeof this.app.layout.setActiveLeaf === 'function') {
        this.app.layout.setActiveLeaf(existing.leaf);
      }
      if (typeof existing.leaf.setActiveTab === 'function') {
        existing.leaf.setActiveTab(existing.tab);
      }
      if (existing.tab.editor && existing.tab.editor.view) {
        const view = existing.tab.editor.view;
        const targetLine = info.lineNumber > 0 ? info.lineNumber : 1;
        try {
          if (view.state && view.state.doc && targetLine <= view.state.doc.lines) {
            const line = view.state.doc.line(targetLine);
            view.dispatch({
              selection: { anchor: line.from },
              scrollIntoView: true
            });
          }
          if (typeof view.focus === 'function') {
            view.focus();
          }
        } catch (_) {}
      }
      return;
    }

    const targetLine = info.lineIndex >= 0 ? info.lineIndex : (info.lineNumber > 1 ? info.lineNumber - 1 : 0);
    if (typeof this.app.layout.fileOpener === 'function') {
      this.app.layout.fileOpener(info.filePath, targetLine);
    } else if (this.app.layout.editorFactory) {
      const leaf = this.app.layout.getOrCreateActiveLeaf();
      leaf.openFileTab(info.filePath, this.app.layout.editorFactory);
    }

    const opened = this.findExistingTab(info.filePath);
    if (opened && opened.tab && opened.tab.editor && opened.tab.editor.view) {
      const view = opened.tab.editor.view;
      const lineNum = info.lineNumber > 0 ? info.lineNumber : 1;
      try {
        if (view.state && view.state.doc && lineNum <= view.state.doc.lines) {
          const line = view.state.doc.line(lineNum);
          view.dispatch({
            selection: { anchor: line.from },
            scrollIntoView: true
          });
        }
        if (typeof view.focus === 'function') {
          view.focus();
        }
      } catch (_) {}
    }
  }

  showCurrentTaskNotification() {
    if (!this.settings.enabled) {
      this.app.notify({
        title: 'TopActiveTask',
        body: 'Active task tracking is currently deactivated.',
        type: 'warning'
      });
      return;
    }

    const info = this.getActiveTaskInfo();
    if (info.status === 'unconfigured') {
      this.app.notify({
        title: 'TopActiveTask',
        body: 'No task file configured yet. Use Settings -> Extensions -> TopActiveTask to choose a file.',
        type: 'warning'
      });
      return;
    }

    if (info.status === 'missing') {
      this.app.notify({
        title: 'TopActiveTask',
        body: `Configured file not found: ${info.filePath}`,
        type: 'error'
      });
      return;
    }

    if (info.status === 'empty') {
      this.app.notify({
        title: 'TopActiveTask',
        body: `No active task in ${info.filePath}.`,
        type: 'info'
      });
      return;
    }

    this.app.notify({
      title: 'Current Active Task',
      subtitle: `${info.filePath}:${info.lineNumber}`,
      body: info.displayText,
      type: 'info'
    });
  }

  async addTopTaskPrompt() {
    if (!this.settings.enabled) {
      this.app.notify({
        title: 'TopActiveTask',
        body: 'Active task tracking is currently deactivated.',
        type: 'warning'
      });
      return;
    }

    const filePath = normalizePath(this.settings.filePath);
    if (!filePath) {
      this.app.notify({
        title: 'TopActiveTask',
        body: 'Please select a task file first.',
        type: 'warning'
      });
      await this.selectTaskFile();
      return;
    }

    const input = await this.app.prompt('New Active Task (inserted at top)', '', '- [ ] Next task...');
    if (input === null || input.trim() === '') return;

    const content = this.readTargetContent(filePath);
    if (content === null) {
      this.app.notify({
        title: 'TopActiveTask',
        body: `File not found: ${filePath}`,
        type: 'error'
      });
      return;
    }

    const parsed = parseTopTask(content);
    const lines = parsed.lines.slice();
    const newLine = input.replace(/\r?\n/g, ' ').trim();

    if (parsed.lineIndex !== -1) {
      lines.splice(parsed.lineIndex, 0, newLine);
    } else if (parsed.bodyStartIndex < lines.length) {
      let insertAt = parsed.bodyStartIndex;
      if (lines[insertAt] !== undefined && lines[insertAt].trim() === '') {
        insertAt += 1;
      }
      lines.splice(insertAt, 0, newLine);
    } else {
      lines.push(newLine);
    }

    this.writeTargetContent(filePath, lines.join(parsed.eol));
    this.refresh({ silent: true });
    this.app.notify({
      title: 'TopActiveTask',
      body: `Active task set to: ${this.formatTaskText(newLine)}`,
      type: 'success'
    });
  }

  completeTopTask() {
    if (!this.settings.enabled) {
      this.app.notify({
        title: 'TopActiveTask',
        body: 'Active task tracking is currently deactivated.',
        type: 'warning'
      });
      return;
    }

    const info = this.getActiveTaskInfo();
    if (info.status !== 'active') {
      this.showCurrentTaskNotification();
      return;
    }

    const lines = info.parsed.lines.slice();
    const completedText = info.displayText;
    lines.splice(info.lineIndex, 1);

    this.writeTargetContent(info.filePath, lines.join(info.parsed.eol));
    this.refresh({ silent: true });

    const next = this.getActiveTaskInfo();
    const nextMsg = next.status === 'active' ? `Next active: ${next.displayText}` : 'No remaining tasks.';
    this.app.notify({
      title: 'Completed Top Task',
      subtitle: completedText,
      body: nextMsg,
      type: 'success'
    });
  }

  deferTopTask() {
    if (!this.settings.enabled) {
      this.app.notify({
        title: 'TopActiveTask',
        body: 'Active task tracking is currently deactivated.',
        type: 'warning'
      });
      return;
    }

    const info = this.getActiveTaskInfo();
    if (info.status !== 'active') {
      this.showCurrentTaskNotification();
      return;
    }

    const lines = info.parsed.lines.slice();
    const [removed] = lines.splice(info.lineIndex, 1);

    let trailingEmpty = 0;
    while (trailingEmpty < lines.length && lines[lines.length - 1 - trailingEmpty].trim() === '') {
      trailingEmpty++;
    }

    const insertAt = lines.length - trailingEmpty;
    lines.splice(insertAt, 0, removed);

    this.writeTargetContent(info.filePath, lines.join(info.parsed.eol));
    this.refresh({ silent: true });

    const next = this.getActiveTaskInfo();
    this.app.notify({
      title: 'Deferred Top Task',
      body: next.status === 'active' ? `Now active: ${next.displayText}` : info.displayText,
      type: 'info'
    });
  }
};
