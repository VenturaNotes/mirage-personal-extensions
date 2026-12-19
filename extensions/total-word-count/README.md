# Total Word Count

## Overview
The Total Word Count extension for Mirage Editor scans your entire workspace asynchronously to calculate the exact word count across your notes. It features a non-blocking background scanning engine and a real-time visual progress overlay banner.

## Features
- Asynchronous workspace scanning that yields to the main thread to prevent UI freezing.
- Real-time progress tracking overlay with percentage, file counts, and running word totals.
- Support for counting words in Markdown (.md, .markdown) files, with optional inclusion of plain text (.txt) files.
- Automatic ignoring of system and hidden directories (such as .git, .mirage-editor, .trash, and node_modules).
- Option to exclude YAML frontmatter blocks and task list prefixes from word calculations.
- Reads from currently open editor tabs to ensure unsaved changes are included in the count.

## Commands
- **Count Total Words** (`count-total-words`): Initiates a complete scan of all countable files in your vault and displays the progress banner.

## Usage
1. Open your vault in Mirage Editor.
2. Run the **Count Total Words** command from the command palette or menu.
3. Monitor the progress overlay in the top right corner.
4. Once complete, view the final word and note statistics in the banner.

## Configuration
Access the extension settings via the Mirage Editor settings panel:
- **Include Plain Text (.txt) Files**: Toggle whether to count words in `.txt` files in addition to markdown notes.
- **Exclude YAML Frontmatter**: Toggle whether to ignore YAML metadata blocks at the top of markdown notes.