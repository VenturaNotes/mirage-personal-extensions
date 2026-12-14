const fs = require('fs');
const path = require('path');

/** @param {import('../../mirage').AppContext} app */
module.exports = class NoteTriageExtension {
  constructor(app, manifest) {
    this.app = app;
    this.manifest = manifest;
    this.activeSession = null;
    this.activeOverlay = null;
    this.recentDestinations = [];
  }

  async onload() {
    this.recentDestinations = [];
    try {
      const data = await this.loadData?.();
      if (data && Array.isArray(data.recentDestinations)) {
        this.recentDestinations = data.recentDestinations;
      }
    } catch (_) {}

    this.addCommand({
      id: "notetriage:toggle",
      name: "NoteTriage: Start / Exit Triage",
      callback: () => this.toggleTriage()
    });

    // Handle workspace active tab switches
    if (this.app.workspace?.events) {
      const unsub = this.app.workspace.events.on('active-tab-change', (activeTab) => {
        if (!this.activeSession) return;
        if (!activeTab || activeTab.id !== this.activeSession.tab.id) {
          this.activeSession.setVisible(false);
        } else {
          this.activeSession.setVisible(true);
          this.activeSession.updateIndicator();
        }
      });
      if (typeof this.registerEvent === 'function') {
        this.registerEvent(unsub);
      }
    }
  }

  onunload() {
    this.stopTriage();
    this.closeOverlay();
  }

  getActiveMarkdownTab() {
    const leaf = this.app.workspace.activeLeaf;
    if (!leaf) return null;
    const tab = leaf.activeTab;
    if (!tab || tab.type !== 'markdown' || !tab.editor || !tab.filePath) {
      return null;
    }
    return { leaf, tab };
  }

  toggleTriage() {
    const active = this.getActiveMarkdownTab();
    if (!active) {
      this.app.notify({
        title: "NoteTriage",
        body: "Please open a Markdown note to start triage.",
        type: "warning"
      });
      return;
    }

    if (this.activeSession && this.activeSession.tab.id === active.tab.id) {
      this.stopTriage();
      this.app.notify({ title: "NoteTriage", body: "Exited Triage Mode.", type: "info" });
      return;
    }

    if (this.activeSession) {
      this.stopTriage();
    }

    this.startTriage(active.leaf, active.tab);
  }

  startTriage(leaf, tab) {
    this.activeSession = new TriageSession(this, leaf, tab);
    const initialized = this.activeSession.init();
    if (!initialized) {
      this.activeSession = null;
    }
  }

  stopTriage() {
    if (this.activeSession) {
      this.activeSession.destroy();
      this.activeSession = null;
    }
    this.closeOverlay();
  }

  closeOverlay() {
    if (this.activeOverlay) {
      const ov = this.activeOverlay;
      this.activeOverlay = null;
      try {
        ov.destroy();
      } catch (_) {}
    }
  }
};

/**
 * Active triage controller pinned to a specific Markdown editor tab
 */
class TriageSession {
  /**
   * @param {NoteTriageExtension} plugin
   * @param {import('../../mirage').WorkspaceLeaf} leaf
   * @param {import('../../mirage').WorkspaceTab} tab
   */
  constructor(plugin, leaf, tab) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.leaf = leaf;
    this.tab = tab;
    this.editor = tab.editor;
    this.blocks = [];
    this.currentIndex = 0;
    this.isEditing = false;
    this.lastModalCloseTime = 0;

    this.indicatorEl = null;
    this.hudEl = null;
    this.scroller = null;
    this.observer = null;

    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleScroll = this.handleScroll.bind(this);
    this.handleLiveUpdate = this.handleLiveUpdate.bind(this);
  }

  init() {
    this.blocks = this.scanBlocks();
    if (this.blocks.length === 0) {
      this.app.notify({
        title: "NoteTriage",
        body: "No triagable items found in this note.",
        type: "warning"
      });
      return false;
    }

    const cmDom = this.editor.view.dom;
    this.scroller = cmDom.querySelector('.cm-scroller') || cmDom;

    // Ensure relative positioning anchor for indicator
    const scrollerComputed = window.getComputedStyle(this.scroller);
    if (scrollerComputed.position === 'static') {
      this.scroller.style.position = 'relative';
    }

    // Indicator highlight bracket
    this.indicatorEl = document.createElement('div');
    this.indicatorEl.className = 'triage-live-indicator';
    this.scroller.appendChild(this.indicatorEl);

    // Docked HUD in tab content holder
    this.hudEl = document.createElement('div');
    this.hudEl.className = 'triage-live-hud';
    const container = this.tab.contentHolder || cmDom;
    const containerComputed = window.getComputedStyle(container);
    if (containerComputed.position === 'static') {
      container.style.position = 'relative';
    }
    container.appendChild(this.hudEl);

    // Initial position based on cursor
    this.syncToCursor();
    this.scrollToCurrent();

    // Listeners
    window.addEventListener('keydown', this.handleKeyDown, true);
    this.scroller.addEventListener('scroll', this.handleScroll, { passive: true });

    const contentDOM = this.editor.view.contentDOM;
    if (contentDOM) {
      this.observer = new MutationObserver(() => this.handleLiveUpdate());
      this.observer.observe(contentDOM, { childList: true, subtree: true, characterData: true });
      contentDOM.addEventListener('keyup', this.handleLiveUpdate);
      contentDOM.addEventListener('click', () => {
        this.isEditing = true;
        this.handleLiveUpdate();
      });
    }

    return true;
  }

  setVisible(visible) {
    if (this.indicatorEl) this.indicatorEl.style.display = visible ? '' : 'none';
    if (this.hudEl) this.hudEl.style.display = visible ? '' : 'none';
  }

  getIndent(text) {
    const leading = text.match(/^\s*/)[0];
    return leading.replace(/\t/g, '    ').length;
  }

  scanBlocks() {
    const doc = this.editor.view.state.doc;
    const lineCount = doc.lines;
    const blocks = [];
    let i = 0;

    // Skip YAML Frontmatter at top of file
    if (lineCount > 0 && doc.line(1).text.trim() === '---') {
      for (let k = 1; k < lineCount; k++) {
        if (doc.line(k + 1).text.trim() === '---') {
          i = k + 1;
          break;
        }
      }
    }

    while (i < lineCount) {
      const lineText = doc.line(i + 1).text;
      const trimmed = lineText.trim();

      if (!trimmed || trimmed === '---' || trimmed === '***' || lineText.match(/^#{1,6}\s+/)) {
        i++;
        continue;
      }

      // Fenced Code Blocks (``` ... ```)
      if (trimmed.startsWith('```')) {
        const startLine = i;
        let j = i + 1;
        while (j < lineCount) {
          if (doc.line(j + 1).text.trim().startsWith('```')) {
            j++;
            break;
          }
          j++;
        }
        blocks.push({ startLine, endLine: j - 1 });
        i = j;
        continue;
      }

      // Parent Item (Tasks, Bullets, Paragraphs, Quotes)
      const startLine = i;
      const parentIndent = this.getIndent(lineText);
      let endLine = i;
      let j = i + 1;

      while (j < lineCount) {
        const nextLineText = doc.line(j + 1).text;
        const nextTrimmed = nextLineText.trim();

        if (nextLineText.match(/^#{1,6}\s+/) || nextTrimmed === '---' || nextTrimmed === '***') {
          break;
        }

        if (!nextTrimmed) {
          let hasChildrenAhead = false;
          for (let k = j + 1; k < lineCount; k++) {
            const peekLineText = doc.line(k + 1).text;
            if (!peekLineText.trim()) continue;
            if (peekLineText.match(/^#{1,6}\s+/) || peekLineText.trim() === '---') break;
            if (this.getIndent(peekLineText) > parentIndent) {
              hasChildrenAhead = true;
            }
            break;
          }
          if (hasChildrenAhead) {
            endLine = j;
            j++;
            continue;
          } else {
            break;
          }
        }

        if (this.getIndent(nextLineText) > parentIndent) {
          endLine = j;
          j++;
        } else {
          break;
        }
      }

      blocks.push({ startLine, endLine });
      i = j;
    }

    return blocks;
  }

  syncToCursor() {
    const doc = this.editor.view.state.doc;
    const headPos = this.editor.view.state.selection.main.head;
    const cursorLineNum = doc.lineAt(headPos).number - 1; // 0-based

    this.blocks = this.scanBlocks();
    if (this.blocks.length === 0) {
      this.destroy();
      this.app.notify({
        title: "NoteTriage",
        body: "🎉 All items cleaned up!",
        type: "success"
      });
      return;
    }

    let foundIdx = this.blocks.findIndex(b => cursorLineNum >= b.startLine && cursorLineNum <= b.endLine);
    if (foundIdx === -1) {
      foundIdx = this.blocks.findIndex(b => b.startLine >= cursorLineNum);
      if (foundIdx === -1) foundIdx = this.blocks.length - 1;
    }

    this.currentIndex = Math.max(0, Math.min(foundIdx, this.blocks.length - 1));
  }

  scrollToCurrent() {
    if (this.blocks.length === 0) return;
    const block = this.blocks[this.currentIndex];
    const doc = this.editor.view.state.doc;
    const startLineObj = doc.line(block.startLine + 1);

    this.editor.view.dispatch({
      selection: { anchor: startLineObj.from, head: startLineObj.from },
      scrollIntoView: true
    });

    requestAnimationFrame(() => this.updateIndicator());
  }

  step(delta) {
    this.syncToCursor();
    const next = this.currentIndex + delta;
    if (next >= 0 && next < this.blocks.length) {
      this.currentIndex = next;
      const target = this.blocks[this.currentIndex];
      const doc = this.editor.view.state.doc;
      const targetLineObj = doc.line(target.startLine + 1);
      this.editor.view.dispatch({
        selection: { anchor: targetLineObj.from, head: targetLineObj.from },
        scrollIntoView: true
      });
      this.scrollToCurrent();
    }
  }

  updateIndicator() {
    if (this.blocks.length === 0 || this.currentIndex >= this.blocks.length) return;
    if (!this.indicatorEl || !this.hudEl || !this.scroller) return;

    const block = this.blocks[this.currentIndex];
    const doc = this.editor.view.state.doc;
    if (block.startLine >= doc.lines || block.endLine >= doc.lines) {
      this.syncToCursor();
      return;
    }

    const startLineObj = doc.line(block.startLine + 1);
    const endLineObj = doc.line(block.endLine + 1);

    const cmView = this.editor.view;
    if (!cmView || typeof cmView.coordsAtPos !== 'function') return;

    const startCoords = cmView.coordsAtPos(startLineObj.from);
    let endCoords = cmView.coordsAtPos(endLineObj.to);
    if (!endCoords && endLineObj.to > 0) {
      endCoords = cmView.coordsAtPos(endLineObj.to - 1);
    }

    if (!startCoords || !endCoords) return;

    const scrollerRect = this.scroller.getBoundingClientRect();
    const top = startCoords.top - scrollerRect.top + this.scroller.scrollTop;
    const bottom = Math.max(endCoords.bottom, startCoords.bottom) - scrollerRect.top + this.scroller.scrollTop;
    const height = Math.max(26, bottom - top);

    this.indicatorEl.style.top = `${top - 4}px`;
    this.indicatorEl.style.height = `${height + 8}px`;

    const fileName = this.tab.filePath ? this.tab.filePath.split(/[\\/]/).pop() : this.tab.title;

    if (this.isEditing) {
      this.indicatorEl.style.borderLeft = '5px solid var(--text-warning, #f59e0b)';
      this.indicatorEl.style.borderTop = '1px solid rgba(245, 158, 11, 0.35)';
      this.indicatorEl.style.borderRight = '1px solid rgba(245, 158, 11, 0.35)';
      this.indicatorEl.style.borderBottom = '1px solid rgba(245, 158, 11, 0.35)';
      this.indicatorEl.style.background = 'rgba(245, 158, 11, 0.05)';
      this.indicatorEl.style.boxShadow = '0 0 14px rgba(245, 158, 11, 0.15)';

      this.hudEl.innerHTML = `
        <span style="font-weight: 700; color: #f59e0b; white-space: nowrap;">✏️ EDIT MODE</span>
        <span style="color: var(--text-normal, #f3f4f6); white-space: nowrap;">Typing enabled</span>
        <span class="triage-hud-separator"></span>
        <span style="white-space: nowrap;">Press <kbd>Esc</kbd> for Triage Mode</span>
        <span style="color: var(--text-muted, #9ca3af); white-space: nowrap;">(or Alt+T, Alt+Q, Alt+H/M/L)</span>
      `;
    } else {
      this.indicatorEl.style.borderLeft = '5px solid var(--interactive-accent, #a855f7)';
      this.indicatorEl.style.borderTop = '1px solid rgba(168, 85, 247, 0.35)';
      this.indicatorEl.style.borderRight = '1px solid rgba(168, 85, 247, 0.35)';
      this.indicatorEl.style.borderBottom = '1px solid rgba(168, 85, 247, 0.35)';
      this.indicatorEl.style.background = 'rgba(168, 85, 247, 0.05)';
      this.indicatorEl.style.boxShadow = '0 0 14px rgba(168, 85, 247, 0.15)';

      this.hudEl.innerHTML = `
        <span style="font-weight: 700; color: var(--text-normal, #f3f4f6); max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex-shrink: 0;">📄 ${fileName}</span>
        <span style="color: var(--interactive-accent, #a855f7); font-family: monospace; font-weight: 600; white-space: nowrap; flex-shrink: 0;">${this.currentIndex + 1} / ${this.blocks.length}</span>
        <span class="triage-hud-separator"></span>
        <span style="white-space: nowrap; flex-shrink: 0;"><kbd>T</kbd> Date</span>
        <span style="white-space: nowrap; flex-shrink: 0;"><kbd>H</kbd><kbd>M</kbd><kbd>L</kbd> Tag</span>
        <span style="white-space: nowrap; flex-shrink: 0;"><kbd>Q</kbd> Move</span>
        <span style="white-space: nowrap; flex-shrink: 0;"><kbd>D</kbd> Done</span>
        <span style="white-space: nowrap; flex-shrink: 0;"><kbd>X</kbd> Del</span>
        <span style="white-space: nowrap; flex-shrink: 0;"><kbd>J</kbd>/<kbd>K</kbd> Nav</span>
        <span style="white-space: nowrap; flex-shrink: 0;"><kbd>Enter</kbd> Edit</span>
        <span style="white-space: nowrap; flex-shrink: 0;"><kbd>Esc</kbd> Exit</span>
      `;
    }
  }

  setLineText(lineIndex, newText) {
    const doc = this.editor.view.state.doc;
    if (lineIndex < 0 || lineIndex >= doc.lines) return;
    const lineObj = doc.line(lineIndex + 1);
    this.editor.view.dispatch({
      changes: { from: lineObj.from, to: lineObj.to, insert: newText }
    });
  }

  tagCurrent(tag) {
    if (this.blocks.length === 0) return;
    const block = this.blocks[this.currentIndex];
    const doc = this.editor.view.state.doc;
    const line = doc.line(block.startLine + 1).text;
    const clean = line.replace(/\s*#(high|medium|low)\b/gi, '');
    this.setLineText(block.startLine, `${clean} ${tag}`);
    requestAnimationFrame(() => this.updateIndicator());
  }

  toggleDone() {
    if (this.blocks.length === 0) return;
    const block = this.blocks[this.currentIndex];
    const doc = this.editor.view.state.doc;
    const line = doc.line(block.startLine + 1).text;
    let updated;

    if (line.includes('- [x]')) {
      updated = line.replace(/- \[x\]/i, '- [ ]');
    } else if (line.includes('- [ ]')) {
      updated = line.replace(/- \[ \]/i, '- [x]');
    } else if (line.match(/^(\s*)[-*+]\s+/)) {
      updated = line.replace(/^(\s*)[-*+]\s+/, '$1- [x] ');
    } else {
      updated = `${line} ✅`;
    }

    this.setLineText(block.startLine, updated);
    requestAnimationFrame(() => this.updateIndicator());
  }

  deleteCurrent() {
    if (this.blocks.length === 0) return;
    const block = this.blocks[this.currentIndex];
    const doc = this.editor.view.state.doc;
    const startLineObj = doc.line(block.startLine + 1);
    const endLineObj = doc.line(block.endLine + 1);

    let from, to;
    if (block.endLine + 1 < doc.lines) {
      const nextLineObj = doc.line(block.endLine + 2);
      from = startLineObj.from;
      to = nextLineObj.from;
    } else if (block.startLine > 0) {
      const prevLineObj = doc.line(block.startLine);
      from = prevLineObj.to;
      to = endLineObj.to;
    } else {
      from = startLineObj.from;
      to = endLineObj.to;
    }

    this.editor.view.dispatch({
      changes: { from, to, insert: '' }
    });

    this.isEditing = false;
    this.syncToCursor();
    this.scrollToCurrent();
  }

  formatTimeDisplay(hhmm) {
    if (!hhmm) return '';
    const parts = hhmm.split(':');
    let hours = parseInt(parts[0], 10);
    const mins = parts[1] || '00';
    if (isNaN(hours)) return '';
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    if (hours === 0) hours = 12;
    return `${hours}:${mins}${ampm}`;
  }

  parseTimeToInputFormat(timeStr) {
    if (!timeStr) return '';
    const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!m) return '';
    let h = parseInt(m[1], 10);
    const mins = m[2];
    const ampm = m[3] ? m[3].toUpperCase() : null;
    if (ampm === 'PM' && h < 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${mins}`;
  }

  getTodayString() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  async assignDateTimeCurrent() {
    if (this.blocks.length === 0) return;
    const block = this.blocks[this.currentIndex];
    const doc = this.editor.view.state.doc;
    const lineText = doc.line(block.startLine + 1).text;

    let defaultDate = this.getTodayString();
    const dateMatch = lineText.match(/📅\s*(\d{4}-\d{2}-\d{2})/);
    if (dateMatch && dateMatch[1]) {
      defaultDate = dateMatch[1];
    }

    let defaultTime = '';
    const timeMatch = lineText.match(/⏰\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)/i);
    if (timeMatch && timeMatch[1]) {
      defaultTime = this.parseTimeToInputFormat(timeMatch[1]);
    }

    let defaultRecurrence = '';
    const recurrenceMatch = lineText.match(/🔁\s*([^📅⏰\n^]+)/);
    if (recurrenceMatch && recurrenceMatch[1]) {
      defaultRecurrence = recurrenceMatch[1].trim();
    }

    const result = await this.openScheduleModal({
      date: defaultDate,
      time: defaultTime,
      recurrence: defaultRecurrence
    });

    this.lastModalCloseTime = Date.now();
    if (!result || !result.date) return;

    const anchorMatch = lineText.match(/(\s*\^[a-zA-Z0-9-]+)\s*$/);
    const anchorSuffix = anchorMatch?.[1]?.trim() ?? "";

    const cleanText = lineText
      .replace(/(\s*\^[a-zA-Z0-9-]+)\s*$/, "")
      .replace(/🔁\s*[^📅⏰\n^]+/g, "")
      .replace(/📅\s*\d{4}-\d{2}-\d{2}/g, "")
      .replace(/⏰\s*\d{1,2}:\d{2}(?:\s*[APMapm]{2})?/gi, "")
      .trimEnd();

    const recurrenceString = result.recurrence?.trim() ? ` 🔁 ${result.recurrence.trim()}` : "";
    const dateString = ` 📅 ${result.date}`;
    const timeString = result.time ? ` ⏰ ${this.formatTimeDisplay(result.time)}` : "";
    const anchorPart = anchorSuffix ? (anchorSuffix.startsWith("^") ? ` ${anchorSuffix}` : ` ^${anchorSuffix}`) : "";

    const newText = `${cleanText}${recurrenceString}${dateString}${timeString}${anchorPart}`;
    this.setLineText(block.startLine, newText);
    requestAnimationFrame(() => this.updateIndicator());
  }

  async openScheduleModal(initial) {
    if (this.plugin.activeOverlay) {
      this.plugin.closeOverlay();
    }

    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: rgba(0, 0, 0, 0.65);
    backdrop-filter: blur(4px);
    height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #e2e8f0;
    user-select: none;
  }
  .modal-card {
    background: #18181b;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 12px;
    width: 440px;
    max-width: 92vw;
    box-shadow: 0 20px 48px rgba(0, 0, 0, 0.6);
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .modal-title {
    font-size: 16px;
    font-weight: 600;
    color: #f8fafc;
    letter-spacing: -0.01em;
  }
  .form-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .label-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  .label {
    font-size: 13px;
    font-weight: 500;
    color: #cbd5e1;
  }
  .hint {
    font-size: 11px;
    color: #94a3b8;
  }
  .chips {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    margin-top: 2px;
  }
  .chip {
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 4px;
    font-size: 11px;
    color: #cbd5e1;
    padding: 2px 7px;
    cursor: pointer;
  }
  .chip:hover {
    background: rgba(255, 255, 255, 0.16);
    color: #fff;
  }
  input[type="text"], input[type="date"], input[type="time"] {
    background: #27272a;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 6px;
    color: #f8fafc;
    font-size: 13px;
    padding: 8px 10px;
    outline: none;
    width: 100%;
    color-scheme: dark;
  }
  input:focus {
    border-color: #a855f7;
    box-shadow: 0 0 0 2px rgba(168, 85, 247, 0.25);
  }
  .btn-row {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 6px;
  }
  button {
    font-size: 13px;
    font-weight: 500;
    padding: 7px 16px;
    border-radius: 6px;
    cursor: pointer;
    border: none;
  }
  .btn-cancel {
    background: rgba(255, 255, 255, 0.08);
    color: #cbd5e1;
  }
  .btn-cancel:hover {
    background: rgba(255, 255, 255, 0.15);
    color: #fff;
  }
  .btn-apply {
    background: #a855f7;
    color: #ffffff;
  }
  .btn-apply:hover {
    background: #9333ea;
  }
</style>
</head>
<body>
<div class="modal-card">
  <div class="modal-title">Assign Date & Time</div>

  <div class="form-group">
    <div class="label-row">
      <span class="label">Date</span>
      <span class="hint">Pick a scheduled date</span>
    </div>
    <input type="date" id="dateInput" value="${initial.date || ''}">
    <div class="chips">
      <span class="chip" onclick="setDateOffset(0)">Today</span>
      <span class="chip" onclick="setDateOffset(1)">Tomorrow</span>
      <span class="chip" onclick="setDateOffset(7)">+1 Week</span>
    </div>
  </div>

  <div class="form-group">
    <div class="label-row">
      <span class="label">Time (Optional)</span>
      <span class="hint">Empty = No ⏰ tag</span>
    </div>
    <input type="time" id="timeInput" value="${initial.time || ''}">
    <div class="chips">
      <span class="chip" onclick="setTime('09:00')">9:00 AM</span>
      <span class="chip" onclick="setTime('12:00')">12:00 PM</span>
      <span class="chip" onclick="setTime('17:00')">5:00 PM</span>
      <span class="chip" onclick="setTime('')">Clear</span>
    </div>
  </div>

  <div class="form-group">
    <div class="label-row">
      <span class="label">Recurrence (Optional)</span>
      <span class="hint">Empty = No 🔁 tag</span>
    </div>
    <input type="text" id="recurrenceInput" placeholder="e.g. every day, every week" value="${initial.recurrence || ''}">
    <div class="chips">
      <span class="chip" onclick="setRecurrence('every day')">every day</span>
      <span class="chip" onclick="setRecurrence('every week')">every week</span>
      <span class="chip" onclick="setRecurrence('every month')">every month</span>
      <span class="chip" onclick="setRecurrence('')">Clear</span>
    </div>
  </div>

  <div class="btn-row">
    <button class="btn-cancel" id="cancelBtn">Cancel (Esc)</button>
    <button class="btn-apply" id="applyBtn">Apply (Cmd+Enter)</button>
  </div>
</div>

<script>
  const bridge = window.mirageOverlay;

  function setDateOffset(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    document.getElementById('dateInput').value = y + '-' + m + '-' + day;
  }

  function setTime(val) {
    document.getElementById('timeInput').value = val;
  }

  function setRecurrence(val) {
    document.getElementById('recurrenceInput').value = val;
  }

  function submit() {
    const date = document.getElementById('dateInput').value.trim();
    const time = document.getElementById('timeInput').value.trim();
    const recurrence = document.getElementById('recurrenceInput').value.trim();
    if (bridge) {
      bridge.send('submit', { date, time, recurrence });
      bridge.close();
    }
  }

  function cancel() {
    if (bridge) {
      bridge.send('cancel');
      bridge.close();
    }
  }

  document.getElementById('applyBtn').onclick = submit;
  document.getElementById('cancelBtn').onclick = cancel;

  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  });

  setTimeout(() => {
    document.getElementById('dateInput').focus();
  }, 40);
</script>
</body>
</html>`;

    const overlay = await this.app.ui.createOverlay({
      html,
      fullWindow: true,
      transparent: true,
      focus: true
    });

    this.plugin.activeOverlay = overlay;

    return new Promise((resolve) => {
      let resolved = false;

      overlay.onMessage((channel, data) => {
        if (channel === 'submit') {
          resolved = true;
          resolve(data);
        } else if (channel === 'cancel') {
          resolved = true;
          resolve(null);
        }
      });

      overlay.onClose(() => {
        this.plugin.closeOverlay();
        if (!resolved) resolve(null);
      });
    });
  }

  getQuickSwitcherConfig() {
    let config = null;
    const app = this.app;

    if (app) {
      config = app.quickSwitcher?.settings
        || app.quickSwitcher?.options
        || app.settings?.quickSwitcher
        || app.config?.quickSwitcher
        || app.internalPlugins?.plugins?.['quick-switcher']?.instance?.options
        || app.internalPlugins?.getPlugin?.('quick-switcher')?.instance?.options
        || app.plugins?.plugins?.['quick-switcher']?.settings;
    }

    if (!config && app?.vault?.path) {
      const candidateDirs = [
        path.join(app.vault.path, '.mirage-editor'),
        path.join(app.vault.path, '.mirage')
      ];

      for (const dir of candidateDirs) {
        if (!fs.existsSync(dir)) continue;

        const candidateFiles = [
          'quick-switcher.json',
          'quickswitcher.json',
          'switcher.json',
          'settings.json',
          'config.json',
          path.join('quick-switcher', 'settings.json'),
          path.join('extensions', 'quick-switcher', 'data.json')
        ];

        for (const rel of candidateFiles) {
          const fullPath = path.join(dir, rel);
          if (fs.existsSync(fullPath)) {
            try {
              const raw = fs.readFileSync(fullPath, 'utf8');
              const data = JSON.parse(raw);
              if (data && (data.prefixRules || data.rules || data.defaultFolder || data.defaultNewNoteFolder)) {
                config = data;
                break;
              }
              if (data?.quickSwitcher) {
                config = data.quickSwitcher;
                break;
              }
            } catch (_) {}
          }
        }
        if (config) break;

        try {
          const entries = fs.readdirSync(dir);
          for (const entry of entries) {
            if (entry.endsWith('.json') && !candidateFiles.includes(entry)) {
              try {
                const raw = fs.readFileSync(path.join(dir, entry), 'utf8');
                const data = JSON.parse(raw);
                if (data && (data.prefixRules || data.rules || data.defaultFolder || data.defaultNewNoteFolder)) {
                  config = data;
                  break;
                }
                if (data?.quickSwitcher) {
                  config = data.quickSwitcher;
                  break;
                }
              } catch (_) {}
            }
          }
        } catch (_) {}
        if (config) break;
      }
    }

    const defaultFolder = (
      config?.defaultFolder ||
      config?.defaultNewNoteFolder ||
      config?.defaultFolderForNewNotes ||
      config?.newNotesFolder ||
      ''
    ).trim();

    const rawRules = config?.prefixRules || config?.rules || [];
    const prefixRules = Array.isArray(rawRules) ? rawRules : [];

    return { defaultFolder, prefixRules };
  }

  resolveDestination(result, config) {
    if (!result) return null;
    const { defaultFolder, prefixRules } = config || {};

    // 1. Enter pressed on existing list item
    if (result.item && !result.openInNewTab) {
      const filePath = result.item.filePath || result.item.path || result.item.relPath || result.item.id;
      if (filePath && typeof filePath === 'string') {
        const title = result.item.title || filePath.replace(/\.md$/i, '').split(/[\\/]/).pop();
        return { filePath, title };
      }
    }

    const rawQuery = (result.query || '').trim();
    if (!rawQuery) {
      if (result.item) {
        const filePath = result.item.filePath || result.item.path || result.item.relPath || result.item.id;
        if (filePath && typeof filePath === 'string') {
          const title = result.item.title || filePath.replace(/\.md$/i, '').split(/[\\/]/).pop();
          return { filePath, title };
        }
      }
      return null;
    }

    // 2. Check if query matches any Quick Switcher prefix rule
    let matchedRule = null;
    let cleanQuery = rawQuery;

    for (const rule of prefixRules || []) {
      const p = (rule.prefix || '').trim();
      if (p && rawQuery.startsWith(p)) {
        matchedRule = rule;
        cleanQuery = rawQuery.slice(p.length).trim();
        break;
      }
    }

    let cleanName = cleanQuery.replace(/^[\\/]+/, '').replace(/[\\/]+$/, '');
    if (!cleanName) return null;

    const baseTitle = cleanName.replace(/\.md$/i, '');
    const noteFileName = cleanName.toLowerCase().endsWith('.md') ? cleanName : `${cleanName}.md`;

    let targetFolder = '';
    let scopeFolders = [];

    if (matchedRule) {
      const rawScopes = matchedRule.searchScopeFolders || matchedRule.scopeFolders || matchedRule.folders || '';
      if (Array.isArray(rawScopes)) {
        scopeFolders = rawScopes.map((s) => String(s).trim()).filter(Boolean);
      } else if (typeof rawScopes === 'string') {
        scopeFolders = rawScopes.split(',').map((s) => s.trim()).filter(Boolean);
      }

      const ruleDest = (matchedRule.newNoteDestinationFolder || matchedRule.destinationFolder || matchedRule.newNoteFolder || '').trim();
      if (ruleDest) {
        targetFolder = ruleDest;
      } else if (scopeFolders.length > 0) {
        targetFolder = scopeFolders[0];
      } else if (defaultFolder) {
        targetFolder = defaultFolder;
      }
    } else if (defaultFolder) {
      targetFolder = defaultFolder;
    }

    // 3. If Enter was pressed on a query with a prefix, check for an existing note in the scoped folder
    if (!result.openInNewTab && (matchedRule || scopeFolders.length > 0)) {
      const searchDirs = scopeFolders.length > 0 ? scopeFolders : (targetFolder ? [targetFolder] : []);
      for (const dir of searchDirs) {
        const directPath = `${dir}/${noteFileName}`.replace(/\\/g, '/');
        if (this.app.vault.exists(directPath)) {
          return { filePath: directPath, title: baseTitle };
        }
      }
      if (this.app.cache?.fileIndex) {
        for (const filePath of this.app.cache.fileIndex.keys()) {
          const norm = filePath.replace(/\\/g, '/');
          const fileBase = norm.split('/').pop().replace(/\.md$/i, '');
          if (fileBase.toLowerCase() === baseTitle.toLowerCase()) {
            const inScope = searchDirs.length === 0 || searchDirs.some((dir) => norm.startsWith(`${dir}/`));
            if (inScope) {
              return { filePath, title: fileBase };
            }
          }
        }
      }
    }

    // 4. Construct destination path with folder scoping
    let finalPath = noteFileName;
    if (targetFolder && !noteFileName.includes('/') && !noteFileName.includes('\\')) {
      const cleanDir = targetFolder.replace(/^[\\/]+/, '').replace(/[\\/]+$/, '');
      finalPath = `${cleanDir}/${noteFileName}`;
    }

    return { filePath: finalPath, title: baseTitle };
  }

  insertBelowFrontmatter(existingContent, blockText) {
    const cleanBlock = blockText.trimEnd();
    const fmMatch = existingContent.match(/^---\r?\n(?:[\s\S]*?\r?\n)?---(?:\r?\n|$)/);

    if (fmMatch) {
      const fmLength = fmMatch[0].length;
      const rawFrontmatter = existingContent.slice(0, fmLength);
      const frontmatter = rawFrontmatter.endsWith('\n') ? rawFrontmatter : `${rawFrontmatter}\n`;
      const rest = existingContent.slice(fmLength).trimStart();

      if (rest.length === 0) {
        return `${frontmatter}${cleanBlock}\n`;
      }
      return `${frontmatter}${cleanBlock}\n${rest}`;
    } else {
      const trimmed = existingContent.trimStart();
      if (trimmed.length === 0) {
        return `${cleanBlock}\n`;
      }
      return `${cleanBlock}\n${trimmed}`;
    }
  }

  async moveCurrent() {
    this.syncToCursor();
    if (this.blocks.length === 0) return;
    const block = this.blocks[this.currentIndex];
    const doc = this.editor.view.state.doc;
    const startLineObj = doc.line(block.startLine + 1);
    const endLineObj = doc.line(block.endLine + 1);
    const blockText = doc.sliceString(startLineObj.from, endLineObj.to);

    const currentNorm = (this.tab.filePath || '').replace(/\\/g, '/');

    // Collect recently triaged and modified destination files to promote to the top
    const recentPaths = [];
    const seen = new Set();
    if (currentNorm) seen.add(currentNorm);
    if (this.tab.filePath) seen.add(this.tab.filePath.replace(/\\/g, '/'));

    // 1. Files explicitly triaged/moved to in this session or persisted
    if (Array.isArray(this.plugin.recentDestinations)) {
      for (const p of this.plugin.recentDestinations) {
        const norm = p.replace(/\\/g, '/');
        if (!seen.has(norm) && (!this.app.vault?.exists || this.app.vault.exists(p))) {
          seen.add(norm);
          recentPaths.push(p);
        }
      }
    }

    // 2. Supplement with the most recently modified markdown files from cache
    if (this.app.cache?.fileIndex && recentPaths.length < 5) {
      const candidates = [];
      for (const [filePath, meta] of this.app.cache.fileIndex.entries()) {
        if (filePath.toLowerCase().endsWith('.md') && meta?.mtime) {
          const norm = filePath.replace(/\\/g, '/');
          if (!seen.has(norm)) {
            candidates.push({ filePath, mtime: meta.mtime });
          }
        }
      }
      candidates.sort((a, b) => b.mtime - a.mtime);
      for (const { filePath } of candidates) {
        const norm = filePath.replace(/\\/g, '/');
        if (!seen.has(norm)) {
          seen.add(norm);
          recentPaths.push(filePath);
          if (recentPaths.length >= 5) break;
        }
      }
    }

    const qsConfig = this.getQuickSwitcherConfig();

    // Build extraItems for suggestFile to pin latest changed files at the very top
    const extraItems = [];
    const excludeSet = new Set();
    if (this.tab.filePath) {
      excludeSet.add(this.tab.filePath);
      excludeSet.add(this.tab.filePath.replace(/\\/g, '/'));
    }

    for (const filePath of recentPaths) {
      const fileName = filePath.split(/[\\/]/).pop().replace(/\.md$/i, '');
      const dir = filePath.includes('/') || filePath.includes('\\')
        ? filePath.replace(/[\\/][^\\/]+$/, '')
        : '';
      extraItems.push({
        id: filePath,
        filePath,
        path: filePath,
        relPath: filePath,
        title: fileName,
        subtitle: dir || ''
      });
      excludeSet.add(filePath);
      excludeSet.add(filePath.replace(/\\/g, '/'));
      excludeSet.add(filePath.replace(/\//g, '\\'));
    }

    const excludePaths = Array.from(excludeSet);

    // Use Mirage's native Quick Switcher (suggestFile) with recently changed files pinned at top
    let result = null;
    if (typeof this.app.ui.suggestFile === 'function') {
      result = await this.app.ui.suggestFile({
        title: 'Move Block to Note',
        placeholder: 'Search recent notes or Shift+Enter to create...',
        extensions: ['md'],
        excludePaths,
        extraItems: extraItems.length > 0 ? extraItems : undefined
      });
    } else if (typeof this.app.ui.suggest === 'function') {
      // Fallback only if suggestFile is unavailable
      const cachedEntries = [];
      if (this.app.cache?.fileIndex) {
        for (const [filePath, meta] of this.app.cache.fileIndex.entries()) {
          if (filePath.toLowerCase().endsWith('.md')) {
            cachedEntries.push({ filePath, mtime: meta?.mtime || 0 });
          }
        }
        cachedEntries.sort((a, b) => b.mtime - a.mtime);
      }
      const mdItems = [];
      for (const { filePath } of cachedEntries) {
        const norm = filePath.replace(/\\/g, '/');
        if (norm === currentNorm) continue;
        const fileName = filePath.split(/[\\/]/).pop().replace(/\.md$/i, '');
        const dir = filePath.includes('/') || filePath.includes('\\')
          ? filePath.replace(/[\\/][^\\/]+$/, '')
          : '';
        mdItems.push({
          id: filePath,
          filePath,
          title: fileName,
          subtitle: dir || 'Markdown Note'
        });
      }
      result = await this.app.ui.suggest(mdItems, {
        title: 'Move Block to Note',
        placeholder: 'Search recent notes or Shift+Enter to create...'
      });
    }

    this.lastModalCloseTime = Date.now();
    if (!result) return;

    const resolved = this.resolveDestination(result, qsConfig);
    if (!resolved || !resolved.filePath) return;

    let destFilePath = resolved.filePath;
    let destTitle = resolved.title;

    if (!destFilePath || typeof destFilePath !== 'string') return;

    if (!destFilePath.toLowerCase().endsWith('.md') && this.app.vault.exists(`${destFilePath}.md`)) {
      destFilePath = `${destFilePath}.md`;
    }

    const destNorm = destFilePath.replace(/\\/g, '/');
    if (destNorm === currentNorm) {
      this.app.notify({
        title: 'NoteTriage',
        body: 'Block is already in this note.',
        type: 'warning'
      });
      return;
    }

    try {
      let existingContent = '';
      let openDestTab = null;

      if (this.app.workspace?.leaves) {
        for (const leaf of this.app.workspace.leaves) {
          for (const t of leaf.tabs || []) {
            if (t.type === 'markdown' && t.filePath && t.filePath.replace(/\\/g, '/') === destNorm) {
              openDestTab = t;
              break;
            }
          }
          if (openDestTab) break;
        }
      }

      if (openDestTab?.editor) {
        existingContent = openDestTab.editor.getContent();
      } else if (this.app.vault.exists(destFilePath)) {
        existingContent = this.app.vault.readFile(destFilePath);
      }

      if (this.app.vault?.path && (destFilePath.includes('/') || destFilePath.includes('\\'))) {
        try {
          const dirPath = path.dirname(path.join(this.app.vault.path, destFilePath));
          if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
          }
        } catch (_) {}
      }

      const updated = this.insertBelowFrontmatter(existingContent, blockText);
      this.app.vault.writeFile(destFilePath, updated);

      if (openDestTab?.editor) {
        openDestTab.editor.setContentIfDifferent(updated);
      }
      if (this.app.cache?.updateFile) {
        this.app.cache.updateFile(destFilePath, updated, Date.now());
      }

      // Track recently modified destination note at index 0
      const normDest = destFilePath.replace(/\\/g, '/');
      if (!Array.isArray(this.plugin.recentDestinations)) {
        this.plugin.recentDestinations = [];
      }
      this.plugin.recentDestinations = [
        destFilePath,
        ...this.plugin.recentDestinations.filter((p) => p.replace(/\\/g, '/') !== normDest)
      ].slice(0, 10);
      try {
        this.plugin.saveData?.({ recentDestinations: this.plugin.recentDestinations });
      } catch (_) {}

      if (this.app.events?.emit) {
        this.app.events.emit('file-modified', destFilePath);
        this.app.events.emit('cache-updated', destFilePath);
      }

      this.app.notify({
        title: 'NoteTriage',
        body: `Moved block to "${destTitle}"`,
        type: 'success'
      });

      this.isEditing = false;
      this.deleteCurrent();
    } catch (err) {
      this.app.notify({
        title: 'NoteTriage',
        body: `Failed to move block: ${err?.message || err}`,
        type: 'error'
      });
    }
  }

  handleKeyDown(e) {
    const active = this.plugin.getActiveMarkdownTab();
    if (!active || active.tab.id !== this.tab.id) return;

    if (Date.now() - this.lastModalCloseTime < 350) {
      if (e.key === 'Enter') {
        e.preventDefault();
        return;
      }
    }

    const target = e.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    const key = e.key.toLowerCase();
    const isAlt = e.altKey;

    if (isAlt) {
      if (key === 't') { e.preventDefault(); this.assignDateTimeCurrent(); return; }
      if (key === 'h') { e.preventDefault(); this.tagCurrent('#high'); return; }
      if (key === 'm') { e.preventDefault(); this.tagCurrent('#medium'); return; }
      if (key === 'l') { e.preventDefault(); this.tagCurrent('#low'); return; }
      if (key === 'q') { e.preventDefault(); this.moveCurrent(); return; }
      if (key === 'd') { e.preventDefault(); this.toggleDone(); return; }
      if (key === 'x' || e.key === 'Backspace') { e.preventDefault(); this.deleteCurrent(); return; }
      if (key === 'j' || key === 'arrowdown') { e.preventDefault(); this.step(1); return; }
      if (key === 'k' || key === 'arrowup') { e.preventDefault(); this.step(-1); return; }
    }

    if (this.isEditing) {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.isEditing = false;
        this.syncToCursor();
        this.updateIndicator();
      }
      return;
    }

    if (e.metaKey || e.ctrlKey) return;

    switch (key) {
      case 'enter':
      case 'i': {
        e.preventDefault();
        this.isEditing = true;
        const block = this.blocks[this.currentIndex];
        const doc = this.editor.view.state.doc;
        const startLineObj = doc.line(block.startLine + 1);
        this.editor.view.dispatch({
          selection: { anchor: startLineObj.to, head: startLineObj.to },
          scrollIntoView: true
        });
        this.editor.view.focus();
        this.updateIndicator();
        break;
      }
      case 't':
        e.preventDefault();
        this.assignDateTimeCurrent();
        break;
      case 'h':
        e.preventDefault();
        this.tagCurrent('#high');
        break;
      case 'm':
        e.preventDefault();
        this.tagCurrent('#medium');
        break;
      case 'l':
        e.preventDefault();
        this.tagCurrent('#low');
        break;
      case 'q':
        e.preventDefault();
        this.moveCurrent();
        break;
      case 'd':
        e.preventDefault();
        this.toggleDone();
        break;
      case 'x':
        e.preventDefault();
        this.deleteCurrent();
        break;
      case 'j':
      case 'arrowdown':
        e.preventDefault();
        this.step(1);
        break;
      case 'k':
      case 'arrowup':
        e.preventDefault();
        this.step(-1);
        break;
      case 'escape':
        e.preventDefault();
        this.destroy();
        this.app.notify({ title: "NoteTriage", body: "Exited Triage Mode.", type: "info" });
        break;
      default:
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
          e.preventDefault();
        }
        break;
    }
  }

  handleScroll() {
    this.updateIndicator();
  }

  handleLiveUpdate() {
    requestAnimationFrame(() => {
      this.syncToCursor();
      this.updateIndicator();
    });
  }

  destroy() {
    window.removeEventListener('keydown', this.handleKeyDown, true);
    if (this.scroller) {
      this.scroller.removeEventListener('scroll', this.handleScroll);
    }
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    const contentDOM = this.editor?.view?.contentDOM;
    if (contentDOM) {
      contentDOM.removeEventListener('keyup', this.handleLiveUpdate);
    }
    if (this.indicatorEl) {
      this.indicatorEl.remove();
      this.indicatorEl = null;
    }
    if (this.hudEl) {
      this.hudEl.remove();
      this.hudEl = null;
    }
    if (this.plugin.activeSession === this) {
      this.plugin.activeSession = null;
    }
  }
};
