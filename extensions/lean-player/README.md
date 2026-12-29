# Lean Player

## Overview
Lean Player is a lightweight, zero-build local music player extension for Mirage Editor. It allows you to scan your local music directories, manage playback queues, search songs globally, and control your audio directly from the status bar without ever leaving your editor.

## Features
- **Local Library Scanning**: Recursively scans your music directory for supported audio formats (.mp3, .m4a, .flac, .wav, .ogg, .aac) with event loop yielding to keep the UI snappy.
- **Instant Startup Caching**: Caches scanned tracks and recent playback history in `data.json` for lightning-fast application launches.
- **Audio Engine & Playback Control**: Built-in HTML5 audio playback supporting play, pause, stop, next/previous tracks, repeat modes, and live volume adjustments.
- **Status Bar Integration**: Displays the currently playing track and play/pause indicator in the bottom status bar with quick click-to-toggle functionality.
- **Global Search & Queue Modals**: Quick switcher modal integration to search your library, view recent songs, and inspect the playback queue.

## Commands
- **Search and Play Music** (`lean-player:search-and-play`): Opens the global search modal to browse and instantly play tracks.
- **View Queue / Up Next** (`lean-player:view-queue`): Opens the playback queue modal showing previous tracks, current track, and upcoming songs.
- **Toggle Play/Pause** (`lean-player:toggle-play-pause`): Toggles playback state between playing and paused.
- **Play Next Track** (`lean-player:next-track`): Skips to the next track in the playback queue.
- **Play Previous Track** (`lean-player:prev-track`): Returns to the previous track in the playback queue.
- **Stop Playback** (`lean-player:stop`): Stops audio playback and resets the current position.

## Usage
1. Open the Lean Player settings tab and specify your local music directory (e.g., `~/Music`).
2. Click the **Scan Library Now** button to index your local audio files.
3. Run the **Search and Play Music** command or click the status bar item to browse your library and start playing music.
4. Use the playback queue command to inspect upcoming tracks or jump directly to any song.

## Configuration
- **Music Directory**: Absolute path to your local music directory (default: `~/Music`).
- **Max Search Results**: Maximum songs shown in the search and browse modal (default: `40`).
- **Volume**: Playback volume percentage from 0 to 100 (default: `80`).
- **Show in Status Bar**: Toggle displaying the currently playing song in the bottom status bar (default: `true`).
- **When Song Ends**: Choose behavior when a track finishes—play next song, repeat current song, or stop playback (default: `next`).