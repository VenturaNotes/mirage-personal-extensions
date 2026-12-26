# TopActiveTask

## Overview
TopActiveTask integrates a dedicated task management workflow into Mirage Editor. By designating a specific markdown file in your workspace, the extension automatically parses the top non-empty line (ignoring YAML frontmatter) and displays it directly in your status bar as your current active task.

## Features
- **Status Bar Integration**: Displays the active task with a live status indicator and clean text truncation.
- **Frontmatter Support**: Automatically skips standard YAML frontmatter blocks when searching for your top task.
- **Prefix Stripping**: Optionally strips leading markdown list markers, checkboxes, and ordered list numbers for a cleaner appearance.
- **Change Notifications**: Optional notifications whenever the active task changes in the source file.
- **Interactive Navigation**: Click the status bar item to instantly jump directly to the target task line in your markdown file.
- **Workspace & Editor Sync**: Listens to workspace changes, file modifications, tab updates, and keyup events to instantly update active tasks in real-time.

## Commands
- `TopActiveTask: Toggle Active Task Tracking (Turn On/Off)`: Toggles active task tracking on or off.
- `TopActiveTask: Select Active Task File`: Opens a fuzzy file picker to choose the workspace markdown file containing your active tasks.

## Usage
1. Open settings or run the `TopActiveTask: Select Active Task File` command to choose your task markdown file.
2. Add tasks as lines within your selected markdown file. The topmost non-empty line automatically becomes your active task.
3. View your active task in the status bar.
4. Click the status bar item to jump straight to the source file and line.

## Configuration
- **Active Task Tracking Enabled** (`enabled`): Toggle whether active task parsing and status bar display are active.
- **Task Markdown File** (`filePath`): The workspace-relative path to the markdown file acting as your active task source.
- **Show in Status Bar** (`showInStatusBar`): Toggle whether the active task appears in the Mirage Editor status bar.
- **Strip Markdown Task/List Prefix** (`stripPrefix`): Toggle automatic removal of list/checkbox markers from the displayed task text.
- **Notify When Active Task Changes** (`notifyOnChange`): Toggle notifications whenever the top task in the configured file changes.