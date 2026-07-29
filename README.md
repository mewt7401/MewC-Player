# MewC Player - A foobar2000+beefweb web-terminal modern controller.

Desktop-class music library browser with a Safari-style internal web browser — browse local FLAC/DSF collections or surf any website through the built-in proxy.
- PLAY WITH FOOBAR2000+BEEFWEB PLUGIN(PORT 8880 BASED)
- (test lyrics-plugin shall start with command line:npx NetExxxMuxxcApi)
- BASIC V0.8 VIDEO:https://www.bilibili.com/video/BV1MAMc6zEfP/

<img width="2558" height="1239" alt="image" src="https://github.com/user-attachments/assets/4fdccb75-5dcb-422c-8d0a-54a0d5b5c559" />

## ✨ Features

### 🎧 Local Music Library
- **High-res scanning** — FLAC, DSF, WAV, MP3, M4A, OGG, WMA with full ExifTool metadata
- **Album Grid / List** views with tilt-3D perspective mode
- **Album Detail** — track list, genre, year, sample rate, bit depth, comments
- **Dark & Light themes** — NeonMix / SakuraMix animated backgrounds
- **auto-watch** — chokidar file watcher with incremental re-scan

### 🌐 Internal Browser
- **Any website** — `X-Frame-Options` and CSP stripped via proxy middleware
- **Safari-style UI** — traffic-light close/mini/fullscreen controls
- **3 zoom levels** — MINI (draggable PiP) / Standard / Fullscreen
- **Cookie session** — login state persists within the proxy

### 🎬 Video
- YouTube, Bilibili, Vimeo — full native pages with player controls
- Paste any URL — the internal browser handles the rest

### 📊 Export
- **Excel .xlsx** — `AlbumList` + `SongList` worksheets, UTC+8 timestamp filename

## 🛠 Tech Stack

| Layer | Technology |
|---|---|
| Framework | React 18 + TypeScript |
| Build | Vite 5 |
| Styling | Tailwind CSS 3 |
| Metadata | exiftool-vendored |
| Images | sharp |
| Spreadsheet | xlsx (SheetJS) |
| File watch | chokidar |

## 📦 Quick Start

```bash
git clone https://github.com/your-username/mewc-player.git
cd mewc-player
npm install
npm run dev        # → http://localhost:5678
```

### Prerequisites
- **Node.js** ≥ 18
- **exiftool** — bundled via `exiftool-vendored`
- **ffmpeg** — bundled via `@ffmpeg-installer/ffmpeg`

### First Launch
Edit your music directory in `vite.config.ts`:
```ts
const DEFAULT_MUSIC_DIR = 'Z:\\Album Music Library';
```
Then use **Library Setup → Scan Library** from the top-left menu to build `library.json`.

## 📁 Project Structure

```
├── public/
│   ├── favicon.png
│   └── library.json          # auto-generated music catalog
├── src/
│   ├── components/           # React components
│   │   ├── VideoPlayer.tsx    # Safari-style internal browser
│   │   ├── GridViewPanel.tsx  # Album grid
│   │   ├── ListViewPanel.tsx  # Album list
│   │   ├── AlbumDetail.tsx    # Track detail
│   │   ├── LibraryMenu.tsx    # Scan / Export menu
│   │   └── SearchBox.tsx      # Local / Web / URL search
│   ├── hooks/                # Custom React hooks
│   ├── services/             # Storage & scan logic
│   ├── server/               # scan.ts — Vite middleware
│   └── main.tsx
├── vite.config.ts            # Dev server + /web/* proxy middleware
├── scan.cjs                  # Standalone CLI scanner
├── fix-covers.cjs            # Cover art repair utility
└── package.json
```

## 🔧 Scripts

| Command | Description |
|---|---|
| `npm run dev` | Dev server on :5678 |
| `npm run build` | TypeScript check + production build |
| `npm run preview` | Preview production build |
| `node scan.cjs` | Manual CLI library scan |

## 🌐 Internal Browser Architecture

```
User enters URL → VideoPlayer
       ↓
parseVideoUrl → /web/https/www.example.com/path
       ↓
iframe loads proxy URL
       ↓
Vite /web/* middleware:
  · Strip X-Frame-Options
  · Remove CSP frame-ancestors
  · Forward cookies + sub-resources
       ↓
Any website rendered ✓
```

## 📄 License

MIT

---

<p align="center">Made with 🎵 and ☕</p>
