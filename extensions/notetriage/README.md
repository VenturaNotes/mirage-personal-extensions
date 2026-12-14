# NoteTriage

## Overview
NoteTriage is a powerful keyboard-driven workflow extension for Mirage Editor designed to help you process, organize, tag, schedule, and move Markdown content block by block with maximum efficiency.

## Features
- **Block-by-Block Scanning**: Automatically parses Markdown documents into distinct block items (ignoring frontmatter, code blocks, and headers) for seamless triage.
- **Interactive HUD & Live Indicator**: Features a floating visual highlight bracket and docked HUD showing live stats, keyboard hints, and current mode.
- **Keyboard-Driven Workflow**: Quickly navigate blocks, assign priorities, toggle task completion, schedule dates/times, and refile blocks without touching the mouse.
- **Advanced Scheduling Modal**: Assign or edit dates, optional times, and recurrence rules via an intuitive overlay with quick-select chips.
- **Quick Switcher Integration**: Move blocks instantly to other notes in your vault using Mirage's native quick switcher, with recently used and modified destinations pinned for fast access.

## Commands
- **NoteTriage: Start / Exit Triage** (`notetriage:toggle`): Starts or stops triage mode on the active Markdown note.

## Usage
1. Open any Markdown note with content items.
2. Run the **NoteTriage: Start / Exit Triage** command.
3. Use keyboard shortcuts in Triage Mode:
   - <kbd>J</kbd> / <kbd>K</kbd> (or <kbd>Alt</kbd> + <kbd>J</kbd>/<kbd>K</kbd>): Navigate down and up through blocks.
   - <kbd>T</kbd> (or <kbd>Alt</kbd> + <kbd>T</kbd>): Assign date, time, and recurrence.
   - <kbd>H</kbd> / <kbd>M</kbd> / <kbd>L</kbd> (or <kbd>Alt</kbd> + <kbd>H</kbd>/<kbd>M</kbd>/<kbd>L</kbd>): Tag block as `#high`, `#medium`, or `#low` priority.
   - <kbd>Q</kbd> (or <kbd>Alt</kbd> + <kbd>Q</kbd>): Move the current block to another note.
   - <kbd>D</kbd> (or <kbd>Alt</kbd> + <kbd>D</kbd>): Toggle task done status.
   - <kbd>X</kbd> (or <kbd>Alt</kbd> + <kbd>X</kbd>): Delete the current block.
   - <kbd>Enter</kbd> / <kbd>I</kbd>: Enter inline editing mode for the block (press <kbd>Esc</kbd> to return to Triage Mode).
   - <kbd>Esc</kbd>: Exit Triage Mode entirely.

## Configuration
NoteTriage operates out-of-the-box with zero mandatory configuration. It automatically detects and respects your Quick Switcher folder defaults and prefix rules if configured in Mirage Editor.