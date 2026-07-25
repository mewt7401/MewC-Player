// vite.config.ts
import { defineConfig } from "file:///E:/Program%20Files%20(x86)/MewC%20Player/node_modules/vite/dist/node/index.js";
import react from "file:///E:/Program%20Files%20(x86)/MewC%20Player/node_modules/@vitejs/plugin-react/dist/index.js";
import * as path2 from "path";
import * as fs2 from "fs";
import https from "https";
import http from "http";
import chokidar from "file:///E:/Program%20Files%20(x86)/MewC%20Player/node_modules/chokidar/index.js";

// src/server/scan.ts
import fs from "fs";
import path from "path";
import { exiftool } from "file:///E:/Program%20Files%20(x86)/MewC%20Player/node_modules/exiftool-vendored/dist/ExifTool.js";
import { exec } from "child_process";
import { promisify } from "util";
import sharp from "file:///E:/Program%20Files%20(x86)/MewC%20Player/node_modules/sharp/lib/index.js";
var execPromise = promisify(exec);
var EXIFTOOL_PATH = '"E:\\Program Files (x86)\\MewC Player\\node_modules\\exiftool-vendored.exe\\bin\\exiftool.exe"';
var AUDIO_EXTENSIONS = [".mp3", ".flac", ".wav", ".ogg", ".m4a", ".wma", ".dsf", "alac"];
var IMAGE_CONFIG = { maxEdge: 600, quality: 75, format: "jpeg" };
function walkDir(dir, includeCache, fileList = []) {
  if (!fs.existsSync(dir)) return fileList;
  try {
    for (const file of fs.readdirSync(dir)) {
      const fp = path.join(dir, file);
      if (path.basename(fp) === "__web_cache__" && !includeCache) continue;
      const stat = fs.statSync(fp);
      if (stat.isDirectory()) walkDir(fp, includeCache, fileList);
      else if (AUDIO_EXTENSIONS.includes(path.extname(file).toLowerCase())) fileList.push(fp);
    }
  } catch {
  }
  return fileList;
}
function formatSampleRate(raw) {
  if (!raw) return void 0;
  const num = parseInt(raw, 10);
  if (isNaN(num)) return String(raw);
  return num >= 1e3 ? `${(num / 1e3).toFixed(1)}kHz` : `${num}Hz`;
}
async function getFullMetadata(filePath) {
  try {
    const normalizedPath = filePath.replace(/\\/g, "/");
    const { stdout } = await execPromise(`${EXIFTOOL_PATH} -j "${normalizedPath}"`);
    const arr = JSON.parse(stdout);
    return arr?.[0] || null;
  } catch {
    return null;
  }
}
function extractAlbumArtist(tags) {
  return tags?.["TXXX:AlbumArtist"] || tags?.TPE2 || tags?.Band || tags?.AlbumArtist || tags?.Albumartist || tags?.albumartist || "";
}
async function scanSingleAlbum(folderPath, filePaths, startPlaylistIndex) {
  const folderName = path.basename(folderPath) || "\u672A\u77E5\u4E13\u8F91";
  filePaths.sort((a, b) => a.localeCompare(b, void 0, { numeric: true, sensitivity: "base" }));
  let albumName = "";
  let albumArtist = "";
  let coverBase64 = "";
  const coverPath = path.join(folderPath, "cover.jpg");
  if (fs.existsSync(coverPath)) {
    try {
      const buf = fs.readFileSync(coverPath);
      const compressed = await sharp(buf).resize({ width: IMAGE_CONFIG.maxEdge, height: IMAGE_CONFIG.maxEdge, fit: "inside", withoutEnlargement: true }).toFormat(IMAGE_CONFIG.format, { quality: IMAGE_CONFIG.quality }).toBuffer();
      coverBase64 = `data:image/jpeg;base64,${compressed.toString("base64")}`;
    } catch {
    }
  }
  if (filePaths.length > 0) {
    try {
      const leadTags = await exiftool.read(filePaths[0]);
      albumArtist = leadTags.AlbumArtist || leadTags.Albumartist || leadTags.albumartist || "";
      albumName = leadTags.Album || leadTags.album || "";
    } catch {
      const full = await getFullMetadata(filePaths[0]);
      const extracted = extractAlbumArtist(full);
      if (extracted) {
        albumArtist = extracted;
        console.log(`  \u2705 DSF \u547D\u4EE4\u884C\u8865\u5145\u4E13\u8F91\u827A\u672F\u5BB6: ${albumArtist}`);
      }
    }
  }
  if (!albumName) albumName = folderName;
  if (!albumArtist) albumArtist = "\u672A\u77E5\u827A\u672F\u5BB6";
  const songs = [];
  let idx = startPlaylistIndex;
  for (const fp of filePaths) {
    let title = "";
    let artist = "";
    let tags = {};
    try {
      tags = await exiftool.read(fp) || {};
      title = tags.Title || tags.title || "";
      artist = tags.Artist || tags.artist || "";
    } catch {
      const full = await getFullMetadata(fp);
      if (full) {
        if (!title) title = full.Title || full.title || "";
        if (!artist) artist = full.Artist || full.artist || full.TPE1 || "";
      }
    }
    if (!title) title = path.basename(fp, path.extname(fp));
    if (!artist) artist = "\u672A\u77E5\u827A\u672F\u5BB6";
    const rawDur = tags.Duration || tags.DurationSong || tags.duration;
    const duration = rawDur ? typeof rawDur === "number" ? Math.round(rawDur) : Math.round(parseFloat(rawDur)) : void 0;
    const rawTrack = tags.Track || tags.TrackNumber || tags.track || tags.tracknumber;
    let trackNumber;
    if (rawTrack) {
      const n = parseInt(String(rawTrack).split("/")[0], 10);
      if (!isNaN(n)) trackNumber = n;
    }
    songs.push({ title: String(title).trim(), index: idx++, playlistId: "__local_scan__", duration, trackNumber, artist: String(artist).trim(), filePath: fp, genre: tags.Genre || tags.genre || void 0, year: (tags.Year || tags.year || tags.Date || tags.date || void 0)?.toString().substring(0, 4), sampleRate: formatSampleRate(tags.SampleRate || tags.samplerate), bitsPerSample: tags.BitsPerSample || tags.bitsPerSample || void 0, comment: (tags.Comment || tags.comment || tags.Description || tags.Copyright || void 0)?.toString().trim() });
  }
  songs.sort((a, b) => (a.trackNumber || 0) - (b.trackNumber || 0));
  const album = { id: folderPath, albumName, albumArtist: String(albumArtist).trim(), coverBase64, songs, genre: songs[0]?.genre, year: songs[0]?.year, sampleRate: songs[0]?.sampleRate, bitsPerSample: songs[0]?.bitsPerSample, comment: songs[0]?.comment };
  return { album, songCount: songs.length };
}
async function scanLibrary(musicRoot, includeCache, outputJsonPath, onProgress) {
  const report = (phase, current, total, folderName) => {
    onProgress?.({ phase, current, total, folderName, percent: total > 0 ? Math.round(current / total * 100) : 0 });
  };
  report("walking", 0, 0);
  const allFiles = walkDir(musicRoot, includeCache);
  const folderMap = /* @__PURE__ */ new Map();
  for (const f of allFiles) {
    const dir = path.dirname(f);
    if (!folderMap.has(dir)) folderMap.set(dir, []);
    folderMap.get(dir).push(f);
  }
  const folders = [...folderMap.entries()];
  const totalAlbums = folders.length;
  let totalSongs = 0;
  report("scanning", 0, totalAlbums);
  const albums = [];
  let playlistItemIndex = 0;
  for (let i = 0; i < folders.length; i++) {
    const [folderPath, filePaths] = folders[i];
    report("scanning", i + 1, totalAlbums, path.basename(folderPath) || "\u672A\u77E5\u4E13\u8F91");
    const { album, songCount } = await scanSingleAlbum(folderPath, filePaths, playlistItemIndex);
    albums.push(album);
    playlistItemIndex += songCount;
    totalSongs += songCount;
  }
  const outputDir = path.dirname(outputJsonPath);
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputJsonPath, JSON.stringify(albums, null, 2));
  await exiftool.end();
  report("done", totalAlbums, totalAlbums);
  return { albums, totalAlbums, totalSongs };
}
var isMain = process.argv[1] && (process.argv[1].endsWith("scan.ts") || process.argv[1].endsWith("scan.cjs") || process.argv[1].endsWith("scan.js"));
if (isMain) {
  const root = process.argv[2] || process.env.MUSIC_ROOT || "Z:\\Album Music Library";
  const out = path.join(process.cwd(), "public", "library.json");
  scanLibrary(root, process.env.INCLUDE_CACHE === "true", out, (p) => {
    if (p.phase === "scanning") console.log(`[${p.percent}%] ${p.folderName}`);
  }).then((r) => console.log(`Done: ${r.totalAlbums} albums, ${r.totalSongs} songs`));
}

// vite.config.ts
var __vite_injected_original_import_meta_url = "file:///E:/Program%20Files%20(x86)/MewC%20Player/vite.config.ts";
var _scanState = { scanning: false, progress: { phase: "done", current: 0, total: 0, percent: 0 } };
var _autoWatch = {
  active: false,
  dir: "",
  scanning: false,
  lastResult: null
};
var _autoWatchWatcher = null;
var _debounceTimer = null;
var _wsServer = null;
async function runAutoPipeline(dir, mewcDir, libraryJsonPath) {
  if (_autoWatch.scanning) return;
  _autoWatch.scanning = true;
  console.log(`
====== [\u81EA\u52A8\u76D1\u542C] \u68C0\u6D4B\u5230\u53D8\u5316\uFF0C\u542F\u52A8\u6D41\u6C34\u7EBF ======`);
  try {
    const { execSync } = await import("child_process");
    execSync(`node "${mewcDir}\\fix-covers.cjs"`, { cwd: mewcDir, stdio: "pipe" });
    console.log("[\u81EA\u52A8\u76D1\u542C] \u2705 fix-covers \u5B8C\u6210");
  } catch (err) {
    console.log("[\u81EA\u52A8\u76D1\u542C] \u26A0\uFE0F fix-covers:", err.message);
  }
  try {
    const added = await incrementalScan(dir, libraryJsonPath);
    const existing = JSON.parse(fs2.readFileSync(libraryJsonPath, "utf-8"));
    _autoWatch.lastResult = { timestamp: Date.now(), albums: existing.length, songs: existing.reduce((n, a) => n + (a.songs?.length || 0), 0) };
    console.log(`====== [\u81EA\u52A8\u76D1\u542C] \u589E\u91CF\u626B\u63CF\u5B8C\u6210: +${added} \u5F20\u65B0\u4E13\u8F91 ======`);
    if (_wsServer) {
      _wsServer.send("auto-scan:done");
    }
  } catch (err) {
    console.error("[\u81EA\u52A8\u76D1\u542C] \u274C \u626B\u63CF\u5931\u8D25:", err.message);
  }
  _autoWatch.scanning = false;
}
async function incrementalScan(musicDir, libraryJsonPath) {
  let existing = [];
  try {
    existing = JSON.parse(fs2.readFileSync(libraryJsonPath, "utf-8"));
  } catch {
  }
  const existingIds = new Set(existing.map((a) => a.id));
  const allFiles = walkDir(musicDir, true);
  const folderMap = /* @__PURE__ */ new Map();
  for (const f of allFiles) {
    const d = path2.dirname(f);
    if (!folderMap.has(d)) folderMap.set(d, []);
    folderMap.get(d).push(f);
  }
  const newFolders = [...folderMap.entries()].filter(([fp]) => !existingIds.has(fp));
  if (newFolders.length === 0) {
    console.log("[\u589E\u91CF\u626B\u63CF] \u65E0\u65B0\u4E13\u8F91");
    return 0;
  }
  console.log(`[\u589E\u91CF\u626B\u63CF] \u53D1\u73B0 ${newFolders.length} \u4E2A\u65B0\u4E13\u8F91`);
  let nextIdx = 0;
  for (const a of existing) {
    for (const s of a.songs || []) {
      if (typeof s.index === "number" && s.index >= nextIdx) nextIdx = s.index + 1;
    }
  }
  for (const [folderPath, filePaths] of newFolders) {
    const name = path2.basename(folderPath);
    console.log(`[\u589E\u91CF\u626B\u63CF] \u{1F3B5} ${name}`);
    const { album, songCount } = await scanSingleAlbum(folderPath, filePaths, nextIdx);
    existing.push(album);
    nextIdx += songCount;
  }
  fs2.writeFileSync(libraryJsonPath, JSON.stringify(existing, null, 2));
  console.log(`[\u589E\u91CF\u626B\u63CF] \u2705 \u5DF2\u8FFD\u52A0 ${newFolders.length} \u5F20\u4E13\u8F91`);
  return newFolders.length;
}
function startAutoWatch(dir, mewcDir, libraryJsonPath) {
  stopAutoWatch();
  _autoWatch.active = true;
  _autoWatch.dir = dir;
  console.log(`[\u81EA\u52A8\u76D1\u542C] \u25B6 \u542F\u52A8 chokidar (\u76EE\u5F55: ${dir})`);
  _autoWatchWatcher = chokidar.watch(dir, {
    ignored: /(^|[\/\\])\./,
    // 忽略点文件
    persistent: true,
    ignoreInitial: true,
    // 不触发已有文件的事件
    usePolling: true,
    // stat 轮询 — 兼容网络驱动器 Z:\
    interval: 5e3
    // 每 5 秒检查一次目录变化
  });
  _autoWatchWatcher.on("ready", () => {
    console.log("[\u81EA\u52A8\u76D1\u542C] \u2705 chokidar \u5C31\u7EEA\uFF0C\u6B63\u5728\u76D1\u542C\u6587\u4EF6\u53D8\u5316");
  });
  _autoWatchWatcher.on("error", (err) => {
    console.error("[\u81EA\u52A8\u76D1\u542C] \u274C chokidar \u9519\u8BEF:", err.message || err);
  });
  const schedule = (event, p) => {
    console.log(`[\u81EA\u52A8\u76D1\u542C] \u{1F514} ${event}: ${p}`);
    if (_autoWatch.scanning) return;
    if (_debounceTimer) clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => {
      runAutoPipeline(dir, mewcDir, libraryJsonPath);
    }, 5e3);
  };
  _autoWatchWatcher.on("add", (p) => schedule("add", p));
  _autoWatchWatcher.on("change", (p) => schedule("change", p));
  _autoWatchWatcher.on("unlink", (p) => schedule("unlink", p));
  _autoWatchWatcher.on("addDir", (p) => schedule("addDir", p));
  _autoWatchWatcher.on("unlinkDir", (p) => schedule("unlinkDir", p));
}
function stopAutoWatch() {
  if (_autoWatchWatcher) {
    _autoWatchWatcher.close();
    _autoWatchWatcher = null;
  }
  if (_debounceTimer) {
    clearTimeout(_debounceTimer);
    _debounceTimer = null;
  }
  _autoWatch.active = false;
  _autoWatch.scanning = false;
}
var vite_config_default = defineConfig({
  plugins: [
    react(),
    // 🌟 本地工具调度插件：拦截 /local-scan 和 /local-fix-covers
    {
      name: "vite-plugin-local-tools",
      configureServer(server) {
        _wsServer = server.ws;
        const DEFAULT_MUSIC_DIR = "Z:\\Album Music Library";
        const MEWC_DIR = `E:\\Program Files (x86)\\MewC Player`;
        const LIBRARY_JSON_PATH = `${MEWC_DIR}\\public\\library.json`;
        incrementalScan(DEFAULT_MUSIC_DIR, LIBRARY_JSON_PATH).then((added) => {
          console.log(`[\u542F\u52A8] \u589E\u91CF\u626B\u63CF: +${added} \u5F20\u65B0\u4E13\u8F91`);
          startAutoWatch(DEFAULT_MUSIC_DIR, MEWC_DIR, LIBRARY_JSON_PATH);
        });
        server.middlewares.use((req, res, next) => {
          if (req.url === "/api/scan-progress") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ scanning: _scanState.scanning, progress: _scanState.progress }));
            return;
          }
          if (req.url?.startsWith("/local-scan")) {
            const u = new URL(req.url, "http://localhost");
            const includeCache = u.searchParams.get("includeCache") === "true";
            const musicDir = u.searchParams.get("dir") || "Z:\\Album Music Library";
            console.log(`
====== [Vite \u540E\u53F0] \u5F00\u59CB\u626B\u63CF (dir=${musicDir}, includeCache=${includeCache}) ======`);
            _scanState = { scanning: true, progress: { phase: "walking", current: 0, total: 0, percent: 0 } };
            scanLibrary(decodeURIComponent(musicDir), includeCache, LIBRARY_JSON_PATH, (p) => {
              _scanState.progress = p;
            }).then((r) => {
              _scanState = { scanning: false, progress: { phase: "done", current: r.totalAlbums, total: r.totalAlbums, percent: 100 } };
              console.log(`====== [Vite \u540E\u53F0] \u626B\u63CF\u5B8C\u6210: ${r.totalAlbums} \u4E13\u8F91, ${r.totalSongs} \u9996 ======`);
              startAutoWatch(decodeURIComponent(musicDir), MEWC_DIR, LIBRARY_JSON_PATH);
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ success: true, message: "\u626B\u63CF\u5B8C\u6210", albums: r.albums, autoWatchStarted: true }));
            }).catch((err) => {
              _scanState = { scanning: false, progress: { phase: "done", current: 0, total: 0, percent: 0 } };
              console.error("[Vite \u540E\u53F0] \u626B\u63CF\u5931\u8D25:", err);
              res.writeHead(500, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ success: false, error: err.message }));
            });
            return;
          }
          if (req.url?.startsWith("/local-fix-covers")) {
            import("child_process").then(({ execSync }) => {
              try {
                execSync(`node "${MEWC_DIR}\\fix-covers.cjs"`, { cwd: MEWC_DIR, stdio: "inherit" });
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ success: true, message: "\u5C01\u9762\u4FEE\u590D\u5B8C\u6210" }));
              } catch (err) {
                res.writeHead(500, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ success: false, error: err.message }));
              }
            });
            return;
          }
          if (req.url === "/api/web-cache-info") {
            const cacheDir = `Z:\\Album Music Library\\__web_cache__`;
            let count = 0;
            let size = 0;
            if (fs2.existsSync(cacheDir)) {
              const files = fs2.readdirSync(cacheDir);
              count = files.length;
              size = files.reduce((s, f) => s + fs2.statSync(path2.join(cacheDir, f)).size, 0);
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ count, size: `${(size / 1024 / 1024).toFixed(1)} MB` }));
            return;
          }
          if (req.url === "/api/clear-web-cache" && req.method === "POST") {
            const cacheDir = `Z:\\Album Music Library\\__web_cache__`;
            let count = 0;
            let skipped = 0;
            if (fs2.existsSync(cacheDir)) {
              const files = fs2.readdirSync(cacheDir);
              for (const f of files) {
                try {
                  fs2.unlinkSync(path2.join(cacheDir, f));
                  count++;
                } catch (_) {
                  skipped++;
                }
              }
            }
            const msg = skipped > 0 ? `\u5DF2\u6E05\u9664 ${count} \u4E2A\u6587\u4EF6\uFF0C${skipped} \u4E2A\u88AB\u5360\u7528\uFF08\u8BF7\u5148\u505C\u6B62\u64AD\u653E\uFF09` : `\u5DF2\u6E05\u9664 ${count} \u4E2A\u6587\u4EF6`;
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: true, count, skipped, message: msg }));
            return;
          }
          if (req.url?.startsWith("/api/web-cover")) {
            const u = new URL(req.url, "http://localhost");
            const artist = (u.searchParams.get("artist") || "").toLowerCase().trim().replace(/[\/\\]/g, "_");
            const title = (u.searchParams.get("title") || "").toLowerCase().trim();
            const album = (u.searchParams.get("album") || "").toLowerCase().trim().replace(/[\/\\]/g, "_");
            const cacheDir = `Z:\\Album Music Library\\__web_cache__`;
            let found = "";
            if (fs2.existsSync(cacheDir)) {
              const pickNewest = (files) => {
                let best = "";
                let bestTs = 0;
                for (const f of files) {
                  const ts = parseInt(f.split("_")[0], 10) || 0;
                  if (ts > bestTs) {
                    bestTs = ts;
                    best = f;
                  }
                }
                return best;
              };
              const exact = [];
              const albumOnly = [];
              const artistTitle = [];
              const titleOnly = [];
              for (const f of fs2.readdirSync(cacheDir)) {
                if (!f.endsWith(".jpg")) continue;
                const base = f.replace(".jpg", "").toLowerCase();
                if (album && base.includes(artist) && base.includes(album)) exact.push(f);
                else if (album && base.includes(album)) albumOnly.push(f);
                else if (base.includes(title) && base.includes(artist)) artistTitle.push(f);
                else if (base.includes(title)) titleOnly.push(f);
              }
              found = pickNewest(exact) || pickNewest(albumOnly) || pickNewest(artistTitle) || pickNewest(titleOnly);
            }
            if (found) {
              const buf = fs2.readFileSync(path2.join(cacheDir, found));
              const b64 = `data:image/jpeg;base64,${buf.toString("base64")}`;
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ cover: b64 }));
            } else {
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ cover: "" }));
            }
            return;
          }
          if (req.url?.startsWith("/temp-songs/")) {
            const tmpDir = `Z:\\Album Music Library\\__web_cache__`;
            const filePath = path2.join(tmpDir, path2.basename(req.url));
            if (fs2.existsSync(filePath)) {
              const stat = fs2.statSync(filePath);
              res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": stat.size });
              fs2.createReadStream(filePath).pipe(res);
            } else {
              res.writeHead(404);
              res.end();
            }
            return;
          }
          if (req.url === "/api/download-song" && req.method === "POST") {
            let body = "";
            req.on("data", (c) => body += c);
            req.on("end", async () => {
              try {
                const { url, metadata } = JSON.parse(body);
                const LIB_ROOT = `Z:\\Album Music Library`;
                const tmpDir = path2.join(LIB_ROOT, "__web_cache__");
                if (!fs2.existsSync(tmpDir)) fs2.mkdirSync(tmpDir, { recursive: true });
                const files = fs2.readdirSync(tmpDir).filter((f) => /\.(flac)$/.test(f)).map((f) => path2.join(tmpDir, f));
                while (files.length >= 10) {
                  const oldest = files.sort((a, b) => fs2.statSync(a).mtimeMs - fs2.statSync(b).mtimeMs)[0];
                  fs2.unlinkSync(oldest);
                  files.splice(files.indexOf(oldest), 1);
                }
                const safeArtist = (metadata.artist || "unknown").replace(/[<>:"/\\|?*]/g, "_");
                const safeTitle = (metadata.title || "unknown").replace(/[<>:"/\\|?*]/g, "_");
                const safeAlbum = (metadata.album || "").replace(/[<>:"/\\|?*]/g, "_");
                const ts = Date.now();
                const songBase = `${safeArtist} - ${safeTitle}`;
                const coverBase = safeAlbum ? `${safeArtist} - ${safeAlbum}` : safeArtist;
                const mp3Path = path2.join(tmpDir, `${ts}_raw.mp3`);
                const flacPath = path2.join(tmpDir, `${ts}_${songBase}.flac`);
                let coverFinalPath = "";
                const existingCovers = fs2.readdirSync(tmpDir).filter((f) => f.endsWith(".jpg"));
                const albumCover = existingCovers.find((f) => {
                  const base = f.replace(/^\d+_/, "").replace(".jpg", "").toLowerCase();
                  return base === coverBase.toLowerCase();
                });
                if (albumCover) {
                  coverFinalPath = path2.join(tmpDir, albumCover);
                  console.log(`[Vite] \u267B \u590D\u7528\u5DF2\u6709\u5C01\u9762: ${albumCover}`);
                } else {
                  coverFinalPath = path2.join(tmpDir, `${ts}_${coverBase}.jpg`);
                }
                const ws = fs2.createWriteStream(mp3Path);
                await new Promise((resolve, reject) => {
                  const proto = url.startsWith("https") ? https : http;
                  proto.get(url, { headers: { Referer: "https://music.163.com" } }, (r2) => {
                    if (r2.statusCode >= 300 && r2.statusCode < 400 && r2.headers.location) {
                      const proto2 = r2.headers.location.startsWith("https") ? https : http;
                      proto2.get(r2.headers.location, { headers: { Referer: "https://music.163.com" } }, (rr) => rr.pipe(ws)).on("error", reject);
                      return;
                    }
                    r2.pipe(ws);
                    ws.on("finish", resolve);
                  }).on("error", reject);
                });
                console.log(`[Vite] \u{1F4E5} MP3 \u4E0B\u8F7D\u5B8C\u6210`);
                let coverPath = albumCover ? coverFinalPath : "";
                if (!coverPath && metadata.coverUrl) {
                  try {
                    coverPath = coverFinalPath;
                    const cws = fs2.createWriteStream(coverPath);
                    await new Promise((resolve, rej) => {
                      const proto = metadata.coverUrl.startsWith("https") ? https : http;
                      proto.get(metadata.coverUrl, (r2) => {
                        r2.pipe(cws);
                        cws.on("finish", resolve);
                      }).on("error", rej);
                    });
                  } catch {
                    coverPath = "";
                  }
                }
                const { createRequire } = await import("module");
                const _require = createRequire(__vite_injected_original_import_meta_url);
                const ffmpegPath = _require("@ffmpeg-installer/ffmpeg").path;
                const { spawnSync } = await import("child_process");
                const args = ["-y", "-i", mp3Path];
                if (coverPath) args.push("-i", coverPath, "-map", "0:a", "-map", "1:v", "-disposition:v", "attached_pic");
                args.push("-c:a", "flac");
                if (metadata.title) args.push("-metadata", `title=${metadata.title}`);
                if (metadata.artist) args.push("-metadata", `artist=${metadata.artist}`);
                if (metadata.albumArtist) args.push("-metadata", `album_artist=${metadata.albumArtist}`);
                if (metadata.album) args.push("-metadata", `album=${metadata.album}`);
                args.push(flacPath);
                console.log(`[Vite] \u{1F504} \u8F6C\u6362 FLAC...`);
                const r = spawnSync(ffmpegPath, args, { stdio: "pipe" });
                if (r.status !== 0) throw new Error(r.stderr.toString());
                console.log(`[Vite] \u2705 FLAC \u8F6C\u6362\u5B8C\u6210: ${path2.basename(flacPath)}`);
                try {
                  fs2.unlinkSync(mp3Path);
                } catch {
                }
                console.log(`[Vite] \u{1F5BC} \u5C01\u9762\u5DF2\u4FDD\u7559: ${path2.basename(coverPath || "")}`);
                const serveUrl = `/temp-songs/${path2.basename(flacPath)}`;
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ success: true, filePath: flacPath, serveUrl, title: metadata.title }));
              } catch (e) {
                console.error("[Vite] \u274C \u4E0B\u8F7D\u5931\u8D25:", e.message);
                res.writeHead(500, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ success: false, error: e.message }));
              }
            });
            return;
          }
          if (req.url === "/api/auto-scan-status") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({
              active: _autoWatch.active,
              dir: _autoWatch.dir,
              scanning: _autoWatch.scanning,
              lastResult: _autoWatch.lastResult
            }));
            return;
          }
          if (req.url === "/api/start-auto-watch" && req.method === "POST") {
            let body = "";
            req.on("data", (c) => body += c);
            req.on("end", () => {
              try {
                const { dir } = JSON.parse(body);
                startAutoWatch(dir || "Z:\\Album Music Library", MEWC_DIR, LIBRARY_JSON_PATH);
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ success: true, dir: _autoWatch.dir }));
              } catch (err) {
                res.writeHead(400, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ success: false, error: err.message }));
              }
            });
            return;
          }
          if (req.url === "/api/stop-auto-watch" && req.method === "POST") {
            stopAutoWatch();
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: true }));
            return;
          }
          next();
        });
      }
    }
  ],
  server: {
    port: 5173,
    fs: { allow: ["..", "Z:\\Album Music Library"] },
    proxy: {
      "/api": {
        target: "http://localhost:8880",
        // 📡 100% 完美保留你的原版 Beefweb 代理，不改动半分
        changeOrigin: true,
        ws: true,
        autoRewrite: true
      }
    }
  }
});
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZS5jb25maWcudHMiLCAic3JjL3NlcnZlci9zY2FuLnRzIl0sCiAgInNvdXJjZXNDb250ZW50IjogWyJjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZGlybmFtZSA9IFwiRTpcXFxcUHJvZ3JhbSBGaWxlcyAoeDg2KVxcXFxNZXdDIFBsYXllclwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiRTpcXFxcUHJvZ3JhbSBGaWxlcyAoeDg2KVxcXFxNZXdDIFBsYXllclxcXFx2aXRlLmNvbmZpZy50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vRTovUHJvZ3JhbSUyMEZpbGVzJTIwKHg4NikvTWV3QyUyMFBsYXllci92aXRlLmNvbmZpZy50c1wiO2ltcG9ydCB7IGRlZmluZUNvbmZpZyB9IGZyb20gJ3ZpdGUnO1xuaW1wb3J0IHJlYWN0IGZyb20gJ0B2aXRlanMvcGx1Z2luLXJlYWN0JztcbmltcG9ydCAqIGFzIHBhdGggZnJvbSAncGF0aCc7XG5pbXBvcnQgKiBhcyBmcyBmcm9tICdmcyc7XG5pbXBvcnQgaHR0cHMgZnJvbSAnaHR0cHMnO1xuaW1wb3J0IGh0dHAgZnJvbSAnaHR0cCc7XG5pbXBvcnQgY2hva2lkYXIgZnJvbSAnY2hva2lkYXInO1xuaW1wb3J0IHsgc2NhbkxpYnJhcnksIHNjYW5TaW5nbGVBbGJ1bSwgd2Fsa0RpciwgdHlwZSBTY2FuUHJvZ3Jlc3MgfSBmcm9tICcuL3NyYy9zZXJ2ZXIvc2Nhbic7XG5cbi8vIFx1NTE2OFx1NUM0MFx1NjI2Qlx1NjNDRlx1NzJCNlx1NjAwMVx1RkYwOFx1NEY5QiAvYXBpL3NjYW4tcHJvZ3Jlc3MgXHU4RjZFXHU4QkUyXHVGRjA5XG5sZXQgX3NjYW5TdGF0ZTogeyBzY2FubmluZzogYm9vbGVhbjsgcHJvZ3Jlc3M6IFNjYW5Qcm9ncmVzcyB9ID0geyBzY2FubmluZzogZmFsc2UsIHByb2dyZXNzOiB7IHBoYXNlOiAnZG9uZScsIGN1cnJlbnQ6IDAsIHRvdGFsOiAwLCBwZXJjZW50OiAwIH0gfTtcblxuLy8gXHUyNTAwXHUyNTAwIFx1ODFFQVx1NTJBOFx1NzZEMVx1NTQyQ1x1NzJCNlx1NjAwMSBcdTI1MDBcdTI1MDBcbmxldCBfYXV0b1dhdGNoID0ge1xuICBhY3RpdmU6IGZhbHNlLFxuICBkaXI6ICcnLFxuICBzY2FubmluZzogZmFsc2UsXG4gIGxhc3RSZXN1bHQ6IG51bGwgYXMgeyB0aW1lc3RhbXA6IG51bWJlcjsgYWxidW1zOiBudW1iZXI7IHNvbmdzOiBudW1iZXIgfSB8IG51bGwsXG59O1xubGV0IF9hdXRvV2F0Y2hXYXRjaGVyOiBjaG9raWRhci5GU1dhdGNoZXIgfCBudWxsID0gbnVsbDtcbmxldCBfZGVib3VuY2VUaW1lcjogUmV0dXJuVHlwZTx0eXBlb2Ygc2V0VGltZW91dD4gfCBudWxsID0gbnVsbDtcbmxldCBfd3NTZXJ2ZXI6IGFueSA9IG51bGw7XG5cbmFzeW5jIGZ1bmN0aW9uIHJ1bkF1dG9QaXBlbGluZShkaXI6IHN0cmluZywgbWV3Y0Rpcjogc3RyaW5nLCBsaWJyYXJ5SnNvblBhdGg6IHN0cmluZykge1xuICBpZiAoX2F1dG9XYXRjaC5zY2FubmluZykgcmV0dXJuO1xuICBfYXV0b1dhdGNoLnNjYW5uaW5nID0gdHJ1ZTtcbiAgY29uc29sZS5sb2coYFxcbj09PT09PSBbXHU4MUVBXHU1MkE4XHU3NkQxXHU1NDJDXSBcdTY4QzBcdTZENEJcdTUyMzBcdTUzRDhcdTUzMTZcdUZGMENcdTU0MkZcdTUyQThcdTZENDFcdTZDMzRcdTdFQkYgPT09PT09YCk7XG4gIC8vIFN0ZXAgMTogXHU1QzAxXHU5NzYyXHU2M0QwXHU1M0Q2XG4gIHRyeSB7XG4gICAgY29uc3QgeyBleGVjU3luYyB9ID0gYXdhaXQgaW1wb3J0KCdjaGlsZF9wcm9jZXNzJyk7XG4gICAgZXhlY1N5bmMoYG5vZGUgXCIke21ld2NEaXJ9XFxcXGZpeC1jb3ZlcnMuY2pzXCJgLCB7IGN3ZDogbWV3Y0Rpciwgc3RkaW86ICdwaXBlJyB9KTtcbiAgICBjb25zb2xlLmxvZygnW1x1ODFFQVx1NTJBOFx1NzZEMVx1NTQyQ10gXHUyNzA1IGZpeC1jb3ZlcnMgXHU1QjhDXHU2MjEwJyk7XG4gIH0gY2F0Y2ggKGVycjogYW55KSB7XG4gICAgY29uc29sZS5sb2coJ1tcdTgxRUFcdTUyQThcdTc2RDFcdTU0MkNdIFx1MjZBMFx1RkUwRiBmaXgtY292ZXJzOicsIGVyci5tZXNzYWdlKTtcbiAgfVxuICAvLyBTdGVwIDI6IFx1NTg5RVx1OTFDRlx1NjI2Qlx1NjNDRlx1RkYwOFx1NEVDNVx1NjVCMFx1NjU4N1x1NEVGNlx1NTkzOVx1RkYwOVxuICB0cnkge1xuICAgIGNvbnN0IGFkZGVkID0gYXdhaXQgaW5jcmVtZW50YWxTY2FuKGRpciwgbGlicmFyeUpzb25QYXRoKTtcbiAgICBjb25zdCBleGlzdGluZyA9IEpTT04ucGFyc2UoZnMucmVhZEZpbGVTeW5jKGxpYnJhcnlKc29uUGF0aCwgJ3V0Zi04JykpO1xuICAgIF9hdXRvV2F0Y2gubGFzdFJlc3VsdCA9IHsgdGltZXN0YW1wOiBEYXRlLm5vdygpLCBhbGJ1bXM6IGV4aXN0aW5nLmxlbmd0aCwgc29uZ3M6IGV4aXN0aW5nLnJlZHVjZSgobjogbnVtYmVyLCBhOiBhbnkpID0+IG4gKyAoYS5zb25ncz8ubGVuZ3RoIHx8IDApLCAwKSB9O1xuICAgIGNvbnNvbGUubG9nKGA9PT09PT0gW1x1ODFFQVx1NTJBOFx1NzZEMVx1NTQyQ10gXHU1ODlFXHU5MUNGXHU2MjZCXHU2M0NGXHU1QjhDXHU2MjEwOiArJHthZGRlZH0gXHU1RjIwXHU2NUIwXHU0RTEzXHU4RjkxID09PT09PWApO1xuICAgIC8vIFx1OTAxQVx1OEZDNyBWaXRlIFdlYlNvY2tldCBcdTYzQThcdTkwMDFcdTUyMzdcdTY1QjBcdTkwMUFcdTc3RTVcdTUyMzBcdTUyNERcdTdBRUZcbiAgICBpZiAoX3dzU2VydmVyKSB7XG4gICAgICBfd3NTZXJ2ZXIuc2VuZCgnYXV0by1zY2FuOmRvbmUnKTtcbiAgICB9XG4gIH0gY2F0Y2ggKGVycjogYW55KSB7XG4gICAgY29uc29sZS5lcnJvcignW1x1ODFFQVx1NTJBOFx1NzZEMVx1NTQyQ10gXHUyNzRDIFx1NjI2Qlx1NjNDRlx1NTkzMVx1OEQyNTonLCBlcnIubWVzc2FnZSk7XG4gIH1cbiAgX2F1dG9XYXRjaC5zY2FubmluZyA9IGZhbHNlO1xufVxuXG4vKiogXHU1ODlFXHU5MUNGXHU2MjZCXHU2M0NGXHVGRjFBXHU0RUM1XHU2MjZCXHU2M0NGIGxpYnJhcnkuanNvbiBcdTRFMkRcdTRFMERcdTVCNThcdTU3MjhcdTc2ODRcdTY1QjBcdTRFMTNcdThGOTFcdTY1ODdcdTRFRjZcdTU5MzlcdUZGMENcdThGRkRcdTUyQTBcdTUxOTlcdTUxNjUgKi9cbmFzeW5jIGZ1bmN0aW9uIGluY3JlbWVudGFsU2NhbihtdXNpY0Rpcjogc3RyaW5nLCBsaWJyYXJ5SnNvblBhdGg6IHN0cmluZyk6IFByb21pc2U8bnVtYmVyPiB7XG4gIGxldCBleGlzdGluZzogYW55W10gPSBbXTtcbiAgdHJ5IHsgZXhpc3RpbmcgPSBKU09OLnBhcnNlKGZzLnJlYWRGaWxlU3luYyhsaWJyYXJ5SnNvblBhdGgsICd1dGYtOCcpKTsgfSBjYXRjaCB7fVxuICBjb25zdCBleGlzdGluZ0lkcyA9IG5ldyBTZXQoZXhpc3RpbmcubWFwKChhOiBhbnkpID0+IGEuaWQpKTtcblxuICBjb25zdCBhbGxGaWxlcyA9IHdhbGtEaXIobXVzaWNEaXIsIHRydWUpO1xuICBjb25zdCBmb2xkZXJNYXAgPSBuZXcgTWFwPHN0cmluZywgc3RyaW5nW10+KCk7XG4gIGZvciAoY29uc3QgZiBvZiBhbGxGaWxlcykge1xuICAgIGNvbnN0IGQgPSBwYXRoLmRpcm5hbWUoZik7XG4gICAgaWYgKCFmb2xkZXJNYXAuaGFzKGQpKSBmb2xkZXJNYXAuc2V0KGQsIFtdKTtcbiAgICBmb2xkZXJNYXAuZ2V0KGQpIS5wdXNoKGYpO1xuICB9XG5cbiAgY29uc3QgbmV3Rm9sZGVycyA9IFsuLi5mb2xkZXJNYXAuZW50cmllcygpXS5maWx0ZXIoKFtmcF0pID0+ICFleGlzdGluZ0lkcy5oYXMoZnApKTtcbiAgaWYgKG5ld0ZvbGRlcnMubGVuZ3RoID09PSAwKSB7IGNvbnNvbGUubG9nKCdbXHU1ODlFXHU5MUNGXHU2MjZCXHU2M0NGXSBcdTY1RTBcdTY1QjBcdTRFMTNcdThGOTEnKTsgcmV0dXJuIDA7IH1cblxuICBjb25zb2xlLmxvZyhgW1x1NTg5RVx1OTFDRlx1NjI2Qlx1NjNDRl0gXHU1M0QxXHU3M0IwICR7bmV3Rm9sZGVycy5sZW5ndGh9IFx1NEUyQVx1NjVCMFx1NEUxM1x1OEY5MWApO1xuXG4gIGxldCBuZXh0SWR4ID0gMDtcbiAgZm9yIChjb25zdCBhIG9mIGV4aXN0aW5nKSB7XG4gICAgZm9yIChjb25zdCBzIG9mIGEuc29uZ3MgfHwgW10pIHtcbiAgICAgIGlmICh0eXBlb2Ygcy5pbmRleCA9PT0gJ251bWJlcicgJiYgcy5pbmRleCA+PSBuZXh0SWR4KSBuZXh0SWR4ID0gcy5pbmRleCArIDE7XG4gICAgfVxuICB9XG5cbiAgZm9yIChjb25zdCBbZm9sZGVyUGF0aCwgZmlsZVBhdGhzXSBvZiBuZXdGb2xkZXJzKSB7XG4gICAgY29uc3QgbmFtZSA9IHBhdGguYmFzZW5hbWUoZm9sZGVyUGF0aCk7XG4gICAgY29uc29sZS5sb2coYFtcdTU4OUVcdTkxQ0ZcdTYyNkJcdTYzQ0ZdIFx1RDgzQ1x1REZCNSAke25hbWV9YCk7XG4gICAgY29uc3QgeyBhbGJ1bSwgc29uZ0NvdW50IH0gPSBhd2FpdCBzY2FuU2luZ2xlQWxidW0oZm9sZGVyUGF0aCwgZmlsZVBhdGhzLCBuZXh0SWR4KTtcbiAgICBleGlzdGluZy5wdXNoKGFsYnVtKTtcbiAgICBuZXh0SWR4ICs9IHNvbmdDb3VudDtcbiAgfVxuXG4gIGZzLndyaXRlRmlsZVN5bmMobGlicmFyeUpzb25QYXRoLCBKU09OLnN0cmluZ2lmeShleGlzdGluZywgbnVsbCwgMikpO1xuICBjb25zb2xlLmxvZyhgW1x1NTg5RVx1OTFDRlx1NjI2Qlx1NjNDRl0gXHUyNzA1IFx1NURGMlx1OEZGRFx1NTJBMCAke25ld0ZvbGRlcnMubGVuZ3RofSBcdTVGMjBcdTRFMTNcdThGOTFgKTtcbiAgcmV0dXJuIG5ld0ZvbGRlcnMubGVuZ3RoO1xufVxuXG5mdW5jdGlvbiBzdGFydEF1dG9XYXRjaChkaXI6IHN0cmluZywgbWV3Y0Rpcjogc3RyaW5nLCBsaWJyYXJ5SnNvblBhdGg6IHN0cmluZykge1xuICBzdG9wQXV0b1dhdGNoKCk7XG4gIF9hdXRvV2F0Y2guYWN0aXZlID0gdHJ1ZTtcbiAgX2F1dG9XYXRjaC5kaXIgPSBkaXI7XG4gIGNvbnNvbGUubG9nKGBbXHU4MUVBXHU1MkE4XHU3NkQxXHU1NDJDXSBcdTI1QjYgXHU1NDJGXHU1MkE4IGNob2tpZGFyIChcdTc2RUVcdTVGNTU6ICR7ZGlyfSlgKTtcblxuICBfYXV0b1dhdGNoV2F0Y2hlciA9IGNob2tpZGFyLndhdGNoKGRpciwge1xuICAgIGlnbm9yZWQ6IC8oXnxbXFwvXFxcXF0pXFwuLywgICAgICAgIC8vIFx1NUZGRFx1NzU2NVx1NzBCOVx1NjU4N1x1NEVGNlxuICAgIHBlcnNpc3RlbnQ6IHRydWUsXG4gICAgaWdub3JlSW5pdGlhbDogdHJ1ZSwgICAgICAgICAgICAgLy8gXHU0RTBEXHU4OUU2XHU1M0QxXHU1REYyXHU2NzA5XHU2NTg3XHU0RUY2XHU3Njg0XHU0RThCXHU0RUY2XG4gICAgdXNlUG9sbGluZzogdHJ1ZSwgICAgICAgICAgICAgICAgLy8gc3RhdCBcdThGNkVcdThCRTIgXHUyMDE0IFx1NTE3Q1x1NUJCOVx1N0Y1MVx1N0VEQ1x1OUE3MVx1NTJBOFx1NTY2OCBaOlxcXG4gICAgaW50ZXJ2YWw6IDUwMDAsICAgICAgICAgICAgICAgICAgLy8gXHU2QkNGIDUgXHU3OUQyXHU2OEMwXHU2N0U1XHU0RTAwXHU2QjIxXHU3NkVFXHU1RjU1XHU1M0Q4XHU1MzE2XG4gIH0pO1xuXG4gIF9hdXRvV2F0Y2hXYXRjaGVyLm9uKCdyZWFkeScsICgpID0+IHtcbiAgICBjb25zb2xlLmxvZygnW1x1ODFFQVx1NTJBOFx1NzZEMVx1NTQyQ10gXHUyNzA1IGNob2tpZGFyIFx1NUMzMVx1N0VFQVx1RkYwQ1x1NkI2M1x1NTcyOFx1NzZEMVx1NTQyQ1x1NjU4N1x1NEVGNlx1NTNEOFx1NTMxNicpO1xuICB9KTtcblxuICBfYXV0b1dhdGNoV2F0Y2hlci5vbignZXJyb3InLCAoZXJyOiBhbnkpID0+IHtcbiAgICBjb25zb2xlLmVycm9yKCdbXHU4MUVBXHU1MkE4XHU3NkQxXHU1NDJDXSBcdTI3NEMgY2hva2lkYXIgXHU5NTE5XHU4QkVGOicsIGVyci5tZXNzYWdlIHx8IGVycik7XG4gIH0pO1xuXG4gIGNvbnN0IHNjaGVkdWxlID0gKGV2ZW50OiBzdHJpbmcsIHA6IHN0cmluZykgPT4ge1xuICAgIGNvbnNvbGUubG9nKGBbXHU4MUVBXHU1MkE4XHU3NkQxXHU1NDJDXSBcdUQ4M0RcdUREMTQgJHtldmVudH06ICR7cH1gKTtcbiAgICBpZiAoX2F1dG9XYXRjaC5zY2FubmluZykgcmV0dXJuO1xuICAgIGlmIChfZGVib3VuY2VUaW1lcikgY2xlYXJUaW1lb3V0KF9kZWJvdW5jZVRpbWVyKTtcbiAgICBfZGVib3VuY2VUaW1lciA9IHNldFRpbWVvdXQoKCkgPT4ge1xuICAgICAgcnVuQXV0b1BpcGVsaW5lKGRpciwgbWV3Y0RpciwgbGlicmFyeUpzb25QYXRoKTtcbiAgICB9LCA1MDAwKTtcbiAgfTtcblxuICBfYXV0b1dhdGNoV2F0Y2hlci5vbignYWRkJywgICAgICAgKHA6IHN0cmluZykgPT4gc2NoZWR1bGUoJ2FkZCcsIHApKTtcbiAgX2F1dG9XYXRjaFdhdGNoZXIub24oJ2NoYW5nZScsICAgIChwOiBzdHJpbmcpID0+IHNjaGVkdWxlKCdjaGFuZ2UnLCBwKSk7XG4gIF9hdXRvV2F0Y2hXYXRjaGVyLm9uKCd1bmxpbmsnLCAgICAocDogc3RyaW5nKSA9PiBzY2hlZHVsZSgndW5saW5rJywgcCkpO1xuICBfYXV0b1dhdGNoV2F0Y2hlci5vbignYWRkRGlyJywgICAgKHA6IHN0cmluZykgPT4gc2NoZWR1bGUoJ2FkZERpcicsIHApKTtcbiAgX2F1dG9XYXRjaFdhdGNoZXIub24oJ3VubGlua0RpcicsIChwOiBzdHJpbmcpID0+IHNjaGVkdWxlKCd1bmxpbmtEaXInLCBwKSk7XG59XG5cbmZ1bmN0aW9uIHN0b3BBdXRvV2F0Y2goKSB7XG4gIGlmIChfYXV0b1dhdGNoV2F0Y2hlcikgeyBfYXV0b1dhdGNoV2F0Y2hlci5jbG9zZSgpOyBfYXV0b1dhdGNoV2F0Y2hlciA9IG51bGw7IH1cbiAgaWYgKF9kZWJvdW5jZVRpbWVyKSB7IGNsZWFyVGltZW91dChfZGVib3VuY2VUaW1lcik7IF9kZWJvdW5jZVRpbWVyID0gbnVsbDsgfVxuICBfYXV0b1dhdGNoLmFjdGl2ZSA9IGZhbHNlO1xuICBfYXV0b1dhdGNoLnNjYW5uaW5nID0gZmFsc2U7XG59XG5cbmV4cG9ydCBkZWZhdWx0IGRlZmluZUNvbmZpZyh7XG4gIHBsdWdpbnM6IFtcbiAgICByZWFjdCgpLFxuICAgIC8vIFx1RDgzQ1x1REYxRiBcdTY3MkNcdTU3MzBcdTVERTVcdTUxNzdcdThDMDNcdTVFQTZcdTYzRDJcdTRFRjZcdUZGMUFcdTYyRTZcdTYyMkEgL2xvY2FsLXNjYW4gXHU1NDhDIC9sb2NhbC1maXgtY292ZXJzXG4gICAge1xuICAgICAgbmFtZTogJ3ZpdGUtcGx1Z2luLWxvY2FsLXRvb2xzJyxcbiAgICAgIGNvbmZpZ3VyZVNlcnZlcihzZXJ2ZXIpIHtcbiAgICAgICAgX3dzU2VydmVyID0gc2VydmVyLndzOyAgLy8gXHU2MzU1XHU4M0I3IFZpdGUgV2ViU29ja2V0IFx1NUI5RVx1NEY4Qlx1RkYwQ1x1NEY5Qlx1ODFFQVx1NTJBOFx1NzZEMVx1NTQyQ1x1NjNBOFx1OTAwMVxuXG4gICAgICAgIC8vIFx1MjUwMFx1MjUwMCBcdTU0MkZcdTUyQThcdTY1RjZcdTU4OUVcdTkxQ0ZcdTYyNkJcdTYzQ0YgKyBcdTgxRUFcdTUyQThcdTc2RDFcdTU0MkMgXHUyNTAwXHUyNTAwXG4gICAgICAgIGNvbnN0IERFRkFVTFRfTVVTSUNfRElSID0gJ1o6XFxcXEFsYnVtIE11c2ljIExpYnJhcnknO1xuICAgICAgICBjb25zdCBNRVdDX0RJUiA9IGBFOlxcXFxQcm9ncmFtIEZpbGVzICh4ODYpXFxcXE1ld0MgUGxheWVyYDtcbiAgICAgICAgY29uc3QgTElCUkFSWV9KU09OX1BBVEggPSBgJHtNRVdDX0RJUn1cXFxccHVibGljXFxcXGxpYnJhcnkuanNvbmA7XG4gICAgICAgIGluY3JlbWVudGFsU2NhbihERUZBVUxUX01VU0lDX0RJUiwgTElCUkFSWV9KU09OX1BBVEgpLnRoZW4oYWRkZWQgPT4ge1xuICAgICAgICAgIGNvbnNvbGUubG9nKGBbXHU1NDJGXHU1MkE4XSBcdTU4OUVcdTkxQ0ZcdTYyNkJcdTYzQ0Y6ICske2FkZGVkfSBcdTVGMjBcdTY1QjBcdTRFMTNcdThGOTFgKTtcbiAgICAgICAgICBzdGFydEF1dG9XYXRjaChERUZBVUxUX01VU0lDX0RJUiwgTUVXQ19ESVIsIExJQlJBUllfSlNPTl9QQVRIKTtcbiAgICAgICAgfSk7XG5cbiAgICAgICAgc2VydmVyLm1pZGRsZXdhcmVzLnVzZSgocmVxLCByZXMsIG5leHQpID0+IHtcblxuICAgICAgICAgIC8vIFx1MjUwMFx1MjUwMCAvYXBpL3NjYW4tcHJvZ3Jlc3NcdUZGMUFcdThGNkVcdThCRTJcdTYyNkJcdTYzQ0ZcdThGREJcdTVFQTYgXHUyNTAwXHUyNTAwXG4gICAgICAgICAgaWYgKHJlcS51cmwgPT09ICcvYXBpL3NjYW4tcHJvZ3Jlc3MnKSB7XG4gICAgICAgICAgICByZXMud3JpdGVIZWFkKDIwMCwgeyAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nIH0pO1xuICAgICAgICAgICAgcmVzLmVuZChKU09OLnN0cmluZ2lmeSh7IHNjYW5uaW5nOiBfc2NhblN0YXRlLnNjYW5uaW5nLCBwcm9ncmVzczogX3NjYW5TdGF0ZS5wcm9ncmVzcyB9KSk7XG4gICAgICAgICAgICByZXR1cm47XG4gICAgICAgICAgfVxuXG4gICAgICAgICAgLy8gXHUyNTAwXHUyNTAwIC9sb2NhbC1zY2FuXHVGRjFBXHU3NkY0XHU2M0E1XHU4QzAzXHU3NTI4IHNjYW5MaWJyYXJ5IFx1NkEyMVx1NTc1N1x1RkYwOFx1NjVFMCBjaGlsZF9wcm9jZXNzXHVGRjA5IFx1MjUwMFx1MjUwMFxuICAgICAgICAgIGlmIChyZXEudXJsPy5zdGFydHNXaXRoKCcvbG9jYWwtc2NhbicpKSB7XG4gICAgICAgICAgICBjb25zdCB1ID0gbmV3IFVSTChyZXEudXJsLCAnaHR0cDovL2xvY2FsaG9zdCcpO1xuICAgICAgICAgICAgY29uc3QgaW5jbHVkZUNhY2hlID0gdS5zZWFyY2hQYXJhbXMuZ2V0KCdpbmNsdWRlQ2FjaGUnKSA9PT0gJ3RydWUnO1xuICAgICAgICAgICAgY29uc3QgbXVzaWNEaXIgPSB1LnNlYXJjaFBhcmFtcy5nZXQoJ2RpcicpIHx8ICdaOlxcXFxBbGJ1bSBNdXNpYyBMaWJyYXJ5JztcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKGBcXG49PT09PT0gW1ZpdGUgXHU1NDBFXHU1M0YwXSBcdTVGMDBcdTU5Q0JcdTYyNkJcdTYzQ0YgKGRpcj0ke211c2ljRGlyfSwgaW5jbHVkZUNhY2hlPSR7aW5jbHVkZUNhY2hlfSkgPT09PT09YCk7XG5cbiAgICAgICAgICAgIF9zY2FuU3RhdGUgPSB7IHNjYW5uaW5nOiB0cnVlLCBwcm9ncmVzczogeyBwaGFzZTogJ3dhbGtpbmcnLCBjdXJyZW50OiAwLCB0b3RhbDogMCwgcGVyY2VudDogMCB9IH07XG5cbiAgICAgICAgICAgIHNjYW5MaWJyYXJ5KGRlY29kZVVSSUNvbXBvbmVudChtdXNpY0RpciksIGluY2x1ZGVDYWNoZSwgTElCUkFSWV9KU09OX1BBVEgsIChwKSA9PiB7XG4gICAgICAgICAgICAgIF9zY2FuU3RhdGUucHJvZ3Jlc3MgPSBwO1xuICAgICAgICAgICAgfSkudGhlbihyID0+IHtcbiAgICAgICAgICAgICAgX3NjYW5TdGF0ZSA9IHsgc2Nhbm5pbmc6IGZhbHNlLCBwcm9ncmVzczogeyBwaGFzZTogJ2RvbmUnLCBjdXJyZW50OiByLnRvdGFsQWxidW1zLCB0b3RhbDogci50b3RhbEFsYnVtcywgcGVyY2VudDogMTAwIH0gfTtcbiAgICAgICAgICAgICAgY29uc29sZS5sb2coYD09PT09PSBbVml0ZSBcdTU0MEVcdTUzRjBdIFx1NjI2Qlx1NjNDRlx1NUI4Q1x1NjIxMDogJHtyLnRvdGFsQWxidW1zfSBcdTRFMTNcdThGOTEsICR7ci50b3RhbFNvbmdzfSBcdTk5OTYgPT09PT09YCk7XG4gICAgICAgICAgICAgIC8vIFx1ODFFQVx1NTJBOFx1NTQyRlx1NTJBOFx1NjU4N1x1NEVGNlx1NzZEMVx1NTQyQ1xuICAgICAgICAgICAgICBzdGFydEF1dG9XYXRjaChkZWNvZGVVUklDb21wb25lbnQobXVzaWNEaXIpLCBNRVdDX0RJUiwgTElCUkFSWV9KU09OX1BBVEgpO1xuICAgICAgICAgICAgICByZXMud3JpdGVIZWFkKDIwMCwgeyAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nIH0pO1xuICAgICAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgc3VjY2VzczogdHJ1ZSwgbWVzc2FnZTogJ1x1NjI2Qlx1NjNDRlx1NUI4Q1x1NjIxMCcsIGFsYnVtczogci5hbGJ1bXMsIGF1dG9XYXRjaFN0YXJ0ZWQ6IHRydWUgfSkpO1xuICAgICAgICAgICAgfSkuY2F0Y2goKGVycjogYW55KSA9PiB7XG4gICAgICAgICAgICAgIF9zY2FuU3RhdGUgPSB7IHNjYW5uaW5nOiBmYWxzZSwgcHJvZ3Jlc3M6IHsgcGhhc2U6ICdkb25lJywgY3VycmVudDogMCwgdG90YWw6IDAsIHBlcmNlbnQ6IDAgfSB9O1xuICAgICAgICAgICAgICBjb25zb2xlLmVycm9yKCdbVml0ZSBcdTU0MEVcdTUzRjBdIFx1NjI2Qlx1NjNDRlx1NTkzMVx1OEQyNTonLCBlcnIpO1xuICAgICAgICAgICAgICByZXMud3JpdGVIZWFkKDUwMCwgeyAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nIH0pO1xuICAgICAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgc3VjY2VzczogZmFsc2UsIGVycm9yOiBlcnIubWVzc2FnZSB9KSk7XG4gICAgICAgICAgICB9KTtcblxuICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgIH1cblxuICAgICAgICAgIC8vIFx1MjUwMFx1MjUwMCAvbG9jYWwtZml4LWNvdmVyc1x1RkYxQVx1NUMwMVx1OTc2Mlx1NEZFRVx1NTkwRFx1RkYwOFx1NEVDRFx1NTNFRlx1NzUyOCBub2RlIGZpeC1jb3ZlcnMuY2pzIFx1NTQ3RFx1NEVFNFx1ODg0Q1x1RkYwOSBcdTI1MDBcdTI1MDBcbiAgICAgICAgICBpZiAocmVxLnVybD8uc3RhcnRzV2l0aCgnL2xvY2FsLWZpeC1jb3ZlcnMnKSkge1xuICAgICAgICAgICAgaW1wb3J0KCdjaGlsZF9wcm9jZXNzJykudGhlbigoeyBleGVjU3luYyB9KSA9PiB7XG4gICAgICAgICAgICAgIHRyeSB7XG4gICAgICAgICAgICAgICAgZXhlY1N5bmMoYG5vZGUgXCIke01FV0NfRElSfVxcXFxmaXgtY292ZXJzLmNqc1wiYCwgeyBjd2Q6IE1FV0NfRElSLCBzdGRpbzogJ2luaGVyaXQnIH0pO1xuICAgICAgICAgICAgICAgIHJlcy53cml0ZUhlYWQoMjAwLCB7ICdDb250ZW50LVR5cGUnOiAnYXBwbGljYXRpb24vanNvbicgfSk7XG4gICAgICAgICAgICAgICAgcmVzLmVuZChKU09OLnN0cmluZ2lmeSh7IHN1Y2Nlc3M6IHRydWUsIG1lc3NhZ2U6ICdcdTVDMDFcdTk3NjJcdTRGRUVcdTU5MERcdTVCOENcdTYyMTAnIH0pKTtcbiAgICAgICAgICAgICAgfSBjYXRjaCAoZXJyOiBhbnkpIHtcbiAgICAgICAgICAgICAgICByZXMud3JpdGVIZWFkKDUwMCwgeyAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nIH0pO1xuICAgICAgICAgICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoeyBzdWNjZXNzOiBmYWxzZSwgZXJyb3I6IGVyci5tZXNzYWdlIH0pKTtcbiAgICAgICAgICAgICAgfVxuICAgICAgICAgICAgfSk7XG4gICAgICAgICAgICByZXR1cm47XG4gICAgICAgICAgfVxuXG4gICAgICAgICAgLy8gXHUyNTAwXHUyNTAwIC9hcGkvd2ViLWNhY2hlLWluZm9cdUZGMUFcdTY3RTVcdTc3MEJcdTdGMTNcdTVCNThcdTRGRTFcdTYwNkYgXHUyNTAwXHUyNTAwXG4gICAgICAgICAgaWYgKHJlcS51cmwgPT09ICcvYXBpL3dlYi1jYWNoZS1pbmZvJykge1xuICAgICAgICAgICAgY29uc3QgY2FjaGVEaXIgPSBgWjpcXFxcQWxidW0gTXVzaWMgTGlicmFyeVxcXFxfX3dlYl9jYWNoZV9fYDtcbiAgICAgICAgICAgIGxldCBjb3VudCA9IDA7IGxldCBzaXplID0gMDtcbiAgICAgICAgICAgIGlmIChmcy5leGlzdHNTeW5jKGNhY2hlRGlyKSkge1xuICAgICAgICAgICAgICBjb25zdCBmaWxlcyA9IGZzLnJlYWRkaXJTeW5jKGNhY2hlRGlyKTtcbiAgICAgICAgICAgICAgY291bnQgPSBmaWxlcy5sZW5ndGg7XG4gICAgICAgICAgICAgIHNpemUgPSBmaWxlcy5yZWR1Y2UoKHMsIGYpID0+IHMgKyBmcy5zdGF0U3luYyhwYXRoLmpvaW4oY2FjaGVEaXIsIGYpKS5zaXplLCAwKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIHJlcy53cml0ZUhlYWQoMjAwLCB7ICdDb250ZW50LVR5cGUnOiAnYXBwbGljYXRpb24vanNvbicgfSk7XG4gICAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgY291bnQsIHNpemU6IGAkeyhzaXplIC8gMTAyNCAvIDEwMjQpLnRvRml4ZWQoMSl9IE1CYCB9KSk7XG4gICAgICAgICAgICByZXR1cm47XG4gICAgICAgICAgfVxuXG4gICAgICAgICAgLy8gXHUyNTAwXHUyNTAwIC9hcGkvY2xlYXItd2ViLWNhY2hlXHVGRjFBXHU2RTA1XHU3QTdBIF9fd2ViX2NhY2hlX19cdUZGMDhcdThERjNcdThGQzdcdTg4QUJcdTY0QURcdTY1M0VcdTU2NjhcdTUzNjBcdTc1MjhcdTc2ODRcdTY1ODdcdTRFRjZcdUZGMDkgXHUyNTAwXHUyNTAwXG4gICAgICAgICAgaWYgKHJlcS51cmwgPT09ICcvYXBpL2NsZWFyLXdlYi1jYWNoZScgJiYgcmVxLm1ldGhvZCA9PT0gJ1BPU1QnKSB7XG4gICAgICAgICAgICBjb25zdCBjYWNoZURpciA9IGBaOlxcXFxBbGJ1bSBNdXNpYyBMaWJyYXJ5XFxcXF9fd2ViX2NhY2hlX19gO1xuICAgICAgICAgICAgbGV0IGNvdW50ID0gMDsgbGV0IHNraXBwZWQgPSAwO1xuICAgICAgICAgICAgaWYgKGZzLmV4aXN0c1N5bmMoY2FjaGVEaXIpKSB7XG4gICAgICAgICAgICAgIGNvbnN0IGZpbGVzID0gZnMucmVhZGRpclN5bmMoY2FjaGVEaXIpO1xuICAgICAgICAgICAgICBmb3IgKGNvbnN0IGYgb2YgZmlsZXMpIHtcbiAgICAgICAgICAgICAgICB0cnkgeyBmcy51bmxpbmtTeW5jKHBhdGguam9pbihjYWNoZURpciwgZikpOyBjb3VudCsrOyB9XG4gICAgICAgICAgICAgICAgY2F0Y2ggKF8pIHsgc2tpcHBlZCsrOyB9XG4gICAgICAgICAgICAgIH1cbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIGNvbnN0IG1zZyA9IHNraXBwZWQgPiAwID8gYFx1NURGMlx1NkUwNVx1OTY2NCAke2NvdW50fSBcdTRFMkFcdTY1ODdcdTRFRjZcdUZGMEMke3NraXBwZWR9IFx1NEUyQVx1ODhBQlx1NTM2MFx1NzUyOFx1RkYwOFx1OEJGN1x1NTE0OFx1NTA1Q1x1NkI2Mlx1NjRBRFx1NjUzRVx1RkYwOWAgOiBgXHU1REYyXHU2RTA1XHU5NjY0ICR7Y291bnR9IFx1NEUyQVx1NjU4N1x1NEVGNmA7XG4gICAgICAgICAgICByZXMud3JpdGVIZWFkKDIwMCwgeyAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nIH0pO1xuICAgICAgICAgICAgcmVzLmVuZChKU09OLnN0cmluZ2lmeSh7IHN1Y2Nlc3M6IHRydWUsIGNvdW50LCBza2lwcGVkLCBtZXNzYWdlOiBtc2cgfSkpO1xuICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgIH1cblxuICAgICAgICAgIC8vIFx1MjUwMFx1MjUwMCAvYXBpL3dlYi1jb3Zlclx1RkYxQVx1NjgzOVx1NjM2RSBhcnRpc3QrYWxidW0rdGl0bGUgXHU2N0U1XHU2MjdFXHU3RjEzXHU1QjU4XHU1QzAxXHU5NzYyIEpQRyBcdTIxOTIgYmFzZTY0IFx1MjUwMFx1MjUwMFxuICAgICAgICAgIGlmIChyZXEudXJsPy5zdGFydHNXaXRoKCcvYXBpL3dlYi1jb3ZlcicpKSB7XG4gICAgICAgICAgICBjb25zdCB1ID0gbmV3IFVSTChyZXEudXJsLCAnaHR0cDovL2xvY2FsaG9zdCcpO1xuICAgICAgICAgICAgY29uc3QgYXJ0aXN0ID0gKHUuc2VhcmNoUGFyYW1zLmdldCgnYXJ0aXN0JykgfHwgJycpLnRvTG93ZXJDYXNlKCkudHJpbSgpLnJlcGxhY2UoL1tcXC9cXFxcXS9nLCAnXycpO1xuICAgICAgICAgICAgY29uc3QgdGl0bGUgPSAodS5zZWFyY2hQYXJhbXMuZ2V0KCd0aXRsZScpIHx8ICcnKS50b0xvd2VyQ2FzZSgpLnRyaW0oKTtcbiAgICAgICAgICAgIGNvbnN0IGFsYnVtID0gKHUuc2VhcmNoUGFyYW1zLmdldCgnYWxidW0nKSB8fCAnJykudG9Mb3dlckNhc2UoKS50cmltKCkucmVwbGFjZSgvW1xcL1xcXFxdL2csICdfJyk7XG4gICAgICAgICAgICBjb25zdCBjYWNoZURpciA9IGBaOlxcXFxBbGJ1bSBNdXNpYyBMaWJyYXJ5XFxcXF9fd2ViX2NhY2hlX19gO1xuICAgICAgICAgICAgbGV0IGZvdW5kID0gJyc7XG4gICAgICAgICAgICBpZiAoZnMuZXhpc3RzU3luYyhjYWNoZURpcikpIHtcbiAgICAgICAgICAgICAgY29uc3QgcGlja05ld2VzdCA9IChmaWxlczogc3RyaW5nW10pID0+IHtcbiAgICAgICAgICAgICAgICBsZXQgYmVzdCA9ICcnOyBsZXQgYmVzdFRzID0gMDtcbiAgICAgICAgICAgICAgICBmb3IgKGNvbnN0IGYgb2YgZmlsZXMpIHtcbiAgICAgICAgICAgICAgICAgIGNvbnN0IHRzID0gcGFyc2VJbnQoZi5zcGxpdCgnXycpWzBdLCAxMCkgfHwgMDtcbiAgICAgICAgICAgICAgICAgIGlmICh0cyA+IGJlc3RUcykgeyBiZXN0VHMgPSB0czsgYmVzdCA9IGY7IH1cbiAgICAgICAgICAgICAgICB9XG4gICAgICAgICAgICAgICAgcmV0dXJuIGJlc3Q7XG4gICAgICAgICAgICAgIH07XG4gICAgICAgICAgICAgIGNvbnN0IGV4YWN0OiBzdHJpbmdbXSA9IFtdOyAgICAgICAvLyBhcnRpc3QgKyBhbGJ1bVxuICAgICAgICAgICAgICBjb25zdCBhbGJ1bU9ubHk6IHN0cmluZ1tdID0gW107ICAgIC8vIGFsYnVtIG9ubHlcdUZGMDhcdTY3MDBcdTUzRUZcdTk3NjBcdTc2ODRcdTU2REVcdTkwMDBcdUZGMDlcbiAgICAgICAgICAgICAgY29uc3QgYXJ0aXN0VGl0bGU6IHN0cmluZ1tdID0gW107ICAvLyBhcnRpc3QgKyB0aXRsZVx1RkYwOFx1NjVFN1x1NjgzQ1x1NUYwRlx1RkYwOVxuICAgICAgICAgICAgICBjb25zdCB0aXRsZU9ubHk6IHN0cmluZ1tdID0gW107XG4gICAgICAgICAgICAgIGZvciAoY29uc3QgZiBvZiBmcy5yZWFkZGlyU3luYyhjYWNoZURpcikpIHtcbiAgICAgICAgICAgICAgICBpZiAoIWYuZW5kc1dpdGgoJy5qcGcnKSkgY29udGludWU7XG4gICAgICAgICAgICAgICAgY29uc3QgYmFzZSA9IGYucmVwbGFjZSgnLmpwZycsICcnKS50b0xvd2VyQ2FzZSgpO1xuICAgICAgICAgICAgICAgIGlmIChhbGJ1bSAmJiBiYXNlLmluY2x1ZGVzKGFydGlzdCkgJiYgYmFzZS5pbmNsdWRlcyhhbGJ1bSkpIGV4YWN0LnB1c2goZik7XG4gICAgICAgICAgICAgICAgZWxzZSBpZiAoYWxidW0gJiYgYmFzZS5pbmNsdWRlcyhhbGJ1bSkpIGFsYnVtT25seS5wdXNoKGYpO1xuICAgICAgICAgICAgICAgIGVsc2UgaWYgKGJhc2UuaW5jbHVkZXModGl0bGUpICYmIGJhc2UuaW5jbHVkZXMoYXJ0aXN0KSkgYXJ0aXN0VGl0bGUucHVzaChmKTtcbiAgICAgICAgICAgICAgICBlbHNlIGlmIChiYXNlLmluY2x1ZGVzKHRpdGxlKSkgdGl0bGVPbmx5LnB1c2goZik7XG4gICAgICAgICAgICAgIH1cbiAgICAgICAgICAgICAgZm91bmQgPSBwaWNrTmV3ZXN0KGV4YWN0KSB8fCBwaWNrTmV3ZXN0KGFsYnVtT25seSkgfHwgcGlja05ld2VzdChhcnRpc3RUaXRsZSkgfHwgcGlja05ld2VzdCh0aXRsZU9ubHkpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgICAgaWYgKGZvdW5kKSB7XG4gICAgICAgICAgICAgIGNvbnN0IGJ1ZiA9IGZzLnJlYWRGaWxlU3luYyhwYXRoLmpvaW4oY2FjaGVEaXIsIGZvdW5kKSk7XG4gICAgICAgICAgICAgIGNvbnN0IGI2NCA9IGBkYXRhOmltYWdlL2pwZWc7YmFzZTY0LCR7YnVmLnRvU3RyaW5nKCdiYXNlNjQnKX1gO1xuICAgICAgICAgICAgICByZXMud3JpdGVIZWFkKDIwMCwgeyAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nIH0pO1xuICAgICAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgY292ZXI6IGI2NCB9KSk7XG4gICAgICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgICAgICByZXMud3JpdGVIZWFkKDIwMCwgeyAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL2pzb24nIH0pO1xuICAgICAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgY292ZXI6ICcnIH0pKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICB9XG5cbiAgICAgICAgICAvLyBcdTI1MDBcdTI1MDAgL3RlbXAtc29uZ3MvKlx1RkYxQVx1OTc1OVx1NjAwMVx1NjcwRFx1NTJBMVx1NEUwQlx1OEY3RFx1NzY4NFx1NkI0Q1x1NjZGMlx1NjU4N1x1NEVGNlx1RkYwOFx1OTdGM1x1NEU1MFx1NUU5M1x1N0YxM1x1NUI1OFx1NzZFRVx1NUY1NVx1RkYwOSBcdTI1MDBcdTI1MDBcbiAgICAgICAgICBpZiAocmVxLnVybD8uc3RhcnRzV2l0aCgnL3RlbXAtc29uZ3MvJykpIHtcbiAgICAgICAgICAgIGNvbnN0IHRtcERpciA9IGBaOlxcXFxBbGJ1bSBNdXNpYyBMaWJyYXJ5XFxcXF9fd2ViX2NhY2hlX19gO1xuICAgICAgICAgICAgY29uc3QgZmlsZVBhdGggPSBwYXRoLmpvaW4odG1wRGlyLCBwYXRoLmJhc2VuYW1lKHJlcS51cmwpKTtcbiAgICAgICAgICAgIGlmIChmcy5leGlzdHNTeW5jKGZpbGVQYXRoKSkge1xuICAgICAgICAgICAgICBjb25zdCBzdGF0ID0gZnMuc3RhdFN5bmMoZmlsZVBhdGgpO1xuICAgICAgICAgICAgICByZXMud3JpdGVIZWFkKDIwMCwgeyAnQ29udGVudC1UeXBlJzogJ2F1ZGlvL21wZWcnLCAnQ29udGVudC1MZW5ndGgnOiBzdGF0LnNpemUgfSk7XG4gICAgICAgICAgICAgIGZzLmNyZWF0ZVJlYWRTdHJlYW0oZmlsZVBhdGgpLnBpcGUocmVzKTtcbiAgICAgICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgICAgIHJlcy53cml0ZUhlYWQoNDA0KTsgcmVzLmVuZCgpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgIH1cblxuICAgICAgICAgIC8vIFx1MjUwMFx1MjUwMCAvYXBpL2Rvd25sb2FkLXNvbmdcdUZGMUFcdTRFMEJcdThGN0RcdTZCNENcdTY2RjIgKyBcdTUxOTkgSUQzIFx1NTE0M1x1NjU3MFx1NjM2RSArIFx1NEUzNFx1NjVGNlx1N0JBMVx1NzQwNiBcdTI1MDBcdTI1MDBcbiAgICAgICAgICBpZiAocmVxLnVybCA9PT0gJy9hcGkvZG93bmxvYWQtc29uZycgJiYgcmVxLm1ldGhvZCA9PT0gJ1BPU1QnKSB7XG4gICAgICAgICAgICBsZXQgYm9keSA9ICcnO1xuICAgICAgICAgICAgcmVxLm9uKCdkYXRhJywgYyA9PiBib2R5ICs9IGMpO1xuICAgICAgICAgICAgcmVxLm9uKCdlbmQnLCBhc3luYyAoKSA9PiB7XG4gICAgICAgICAgICAgIHRyeSB7XG4gICAgICAgICAgICAgICAgY29uc3QgeyB1cmwsIG1ldGFkYXRhIH0gPSBKU09OLnBhcnNlKGJvZHkpO1xuICAgICAgICAgICAgICAgIGNvbnN0IExJQl9ST09UID0gYFo6XFxcXEFsYnVtIE11c2ljIExpYnJhcnlgO1xuICAgICAgICAgICAgICAgIGNvbnN0IHRtcERpciA9IHBhdGguam9pbihMSUJfUk9PVCwgJ19fd2ViX2NhY2hlX18nKTtcbiAgICAgICAgICAgICAgICBpZiAoIWZzLmV4aXN0c1N5bmModG1wRGlyKSkgZnMubWtkaXJTeW5jKHRtcERpciwgeyByZWN1cnNpdmU6IHRydWUgfSk7XG5cbiAgICAgICAgICAgICAgICAvLyBcdTdCQTFcdTc0MDZcdTdGMTNcdTVCNThcdUZGMDhcdTY3MDBcdTU5MUEgMTAgXHU5OTk2XHVGRjA5XG4gICAgICAgICAgICAgICAgY29uc3QgZmlsZXMgPSBmcy5yZWFkZGlyU3luYyh0bXBEaXIpLmZpbHRlcihmID0+IC9cXC4oZmxhYykkLy50ZXN0KGYpKS5tYXAoZiA9PiBwYXRoLmpvaW4odG1wRGlyLCBmKSk7XG4gICAgICAgICAgICAgICAgd2hpbGUgKGZpbGVzLmxlbmd0aCA+PSAxMCkgeyBjb25zdCBvbGRlc3QgPSBmaWxlcy5zb3J0KChhLGIpID0+IGZzLnN0YXRTeW5jKGEpLm10aW1lTXMgLSBmcy5zdGF0U3luYyhiKS5tdGltZU1zKVswXTsgZnMudW5saW5rU3luYyhvbGRlc3QpOyBmaWxlcy5zcGxpY2UoZmlsZXMuaW5kZXhPZihvbGRlc3QpLCAxKTsgfVxuXG4gICAgICAgICAgICAgICAgLy8gXHU2NTg3XHU0RUY2XHU1NDBEXHVGRjFBXHU2QjRDXHU2NkYyXHU3NTI4IGFydGlzdC10aXRsZVx1RkYwQ1x1NUMwMVx1OTc2Mlx1NzUyOCBhcnRpc3QtYWxidW1cdUZGMDhcdTU0MENcdTRFMTNcdThGOTFcdTU5MERcdTc1MjhcdUZGMDlcbiAgICAgICAgICAgICAgICBjb25zdCBzYWZlQXJ0aXN0ID0gKG1ldGFkYXRhLmFydGlzdCB8fCAndW5rbm93bicpLnJlcGxhY2UoL1s8PjpcIi9cXFxcfD8qXS9nLCAnXycpO1xuICAgICAgICAgICAgICAgIGNvbnN0IHNhZmVUaXRsZSA9IChtZXRhZGF0YS50aXRsZSB8fCAndW5rbm93bicpLnJlcGxhY2UoL1s8PjpcIi9cXFxcfD8qXS9nLCAnXycpO1xuICAgICAgICAgICAgICAgIGNvbnN0IHNhZmVBbGJ1bSA9IChtZXRhZGF0YS5hbGJ1bSB8fCAnJykucmVwbGFjZSgvWzw+OlwiL1xcXFx8PypdL2csICdfJyk7XG4gICAgICAgICAgICAgICAgY29uc3QgdHMgPSBEYXRlLm5vdygpO1xuICAgICAgICAgICAgICAgIGNvbnN0IHNvbmdCYXNlID0gYCR7c2FmZUFydGlzdH0gLSAke3NhZmVUaXRsZX1gO1xuICAgICAgICAgICAgICAgIGNvbnN0IGNvdmVyQmFzZSA9IHNhZmVBbGJ1bSA/IGAke3NhZmVBcnRpc3R9IC0gJHtzYWZlQWxidW19YCA6IHNhZmVBcnRpc3Q7XG4gICAgICAgICAgICAgICAgY29uc3QgbXAzUGF0aCA9IHBhdGguam9pbih0bXBEaXIsIGAke3RzfV9yYXcubXAzYCk7XG4gICAgICAgICAgICAgICAgY29uc3QgZmxhY1BhdGggPSBwYXRoLmpvaW4odG1wRGlyLCBgJHt0c31fJHtzb25nQmFzZX0uZmxhY2ApO1xuICAgICAgICAgICAgICAgIC8vIFx1NTE0OFx1NjdFNVx1NjYyRlx1NTQyNlx1NURGMlx1NjcwOVx1NTQwQ1x1NEUxM1x1OEY5MVx1NUMwMVx1OTc2Mlx1RkYwQ1x1NjcwOVx1NTIxOVx1NTkwRFx1NzUyOFx1RkYwQ1x1NjVFMFx1NTIxOVx1NEUwQlx1OEY3RFxuICAgICAgICAgICAgICAgIGxldCBjb3ZlckZpbmFsUGF0aCA9ICcnO1xuICAgICAgICAgICAgICAgIGNvbnN0IGV4aXN0aW5nQ292ZXJzID0gZnMucmVhZGRpclN5bmModG1wRGlyKS5maWx0ZXIoZiA9PiBmLmVuZHNXaXRoKCcuanBnJykpO1xuICAgICAgICAgICAgICAgIGNvbnN0IGFsYnVtQ292ZXIgPSBleGlzdGluZ0NvdmVycy5maW5kKGYgPT4ge1xuICAgICAgICAgICAgICAgICAgY29uc3QgYmFzZSA9IGYucmVwbGFjZSgvXlxcZCtfLywgJycpLnJlcGxhY2UoJy5qcGcnLCAnJykudG9Mb3dlckNhc2UoKTtcbiAgICAgICAgICAgICAgICAgIHJldHVybiBiYXNlID09PSBjb3ZlckJhc2UudG9Mb3dlckNhc2UoKTtcbiAgICAgICAgICAgICAgICB9KTtcbiAgICAgICAgICAgICAgICBpZiAoYWxidW1Db3Zlcikge1xuICAgICAgICAgICAgICAgICAgY292ZXJGaW5hbFBhdGggPSBwYXRoLmpvaW4odG1wRGlyLCBhbGJ1bUNvdmVyKTtcbiAgICAgICAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbVml0ZV0gXHUyNjdCIFx1NTkwRFx1NzUyOFx1NURGMlx1NjcwOVx1NUMwMVx1OTc2MjogJHthbGJ1bUNvdmVyfWApO1xuICAgICAgICAgICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgICAgICAgICBjb3ZlckZpbmFsUGF0aCA9IHBhdGguam9pbih0bXBEaXIsIGAke3RzfV8ke2NvdmVyQmFzZX0uanBnYCk7XG4gICAgICAgICAgICAgICAgfVxuXG4gICAgICAgICAgICAgICAgLy8gU3RlcCAxOiBcdTRFMEJcdThGN0QgTVAzXG4gICAgICAgICAgICAgICAgY29uc3Qgd3MgPSBmcy5jcmVhdGVXcml0ZVN0cmVhbShtcDNQYXRoKTtcbiAgICAgICAgICAgICAgICBhd2FpdCBuZXcgUHJvbWlzZTx2b2lkPigocmVzb2x2ZSwgcmVqZWN0KSA9PiB7XG4gICAgICAgICAgICAgICAgICBjb25zdCBwcm90byA9IHVybC5zdGFydHNXaXRoKCdodHRwcycpID8gaHR0cHMgOiBodHRwO1xuICAgICAgICAgICAgICAgICAgcHJvdG8uZ2V0KHVybCwgeyBoZWFkZXJzOiB7IFJlZmVyZXI6ICdodHRwczovL211c2ljLjE2My5jb20nIH0gfSwgKHI6IGFueSkgPT4ge1xuICAgICAgICAgICAgICAgICAgICBpZiAoci5zdGF0dXNDb2RlID49IDMwMCAmJiByLnN0YXR1c0NvZGUgPCA0MDAgJiYgci5oZWFkZXJzLmxvY2F0aW9uKSB7XG4gICAgICAgICAgICAgICAgICAgICAgY29uc3QgcHJvdG8yID0gci5oZWFkZXJzLmxvY2F0aW9uLnN0YXJ0c1dpdGgoJ2h0dHBzJykgPyBodHRwcyA6IGh0dHA7XG4gICAgICAgICAgICAgICAgICAgICAgcHJvdG8yLmdldChyLmhlYWRlcnMubG9jYXRpb24sIHsgaGVhZGVyczogeyBSZWZlcmVyOiAnaHR0cHM6Ly9tdXNpYy4xNjMuY29tJyB9IH0sIChycjogYW55KSA9PiByci5waXBlKHdzKSkub24oJ2Vycm9yJywgcmVqZWN0KTtcbiAgICAgICAgICAgICAgICAgICAgICByZXR1cm47XG4gICAgICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgICAgICAgICAgci5waXBlKHdzKTtcbiAgICAgICAgICAgICAgICAgICAgd3Mub24oJ2ZpbmlzaCcsIHJlc29sdmUpO1xuICAgICAgICAgICAgICAgICAgfSkub24oJ2Vycm9yJywgcmVqZWN0KTtcbiAgICAgICAgICAgICAgICB9KTtcbiAgICAgICAgICAgICAgICBjb25zb2xlLmxvZyhgW1ZpdGVdIFx1RDgzRFx1RENFNSBNUDMgXHU0RTBCXHU4RjdEXHU1QjhDXHU2MjEwYCk7XG5cbiAgICAgICAgICAgICAgICAvLyBTdGVwIDI6IFx1NEUwQlx1OEY3RFx1NUMwMVx1OTc2Mlx1RkYwOFx1NURGMlx1NUI1OFx1NTcyOFx1NTIxOVx1OERGM1x1OEZDN1x1RkYwOVxuICAgICAgICAgICAgICAgIGxldCBjb3ZlclBhdGggPSBhbGJ1bUNvdmVyID8gY292ZXJGaW5hbFBhdGggOiAnJztcbiAgICAgICAgICAgICAgICBpZiAoIWNvdmVyUGF0aCAmJiBtZXRhZGF0YS5jb3ZlclVybCkge1xuICAgICAgICAgICAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgICAgICAgICAgY292ZXJQYXRoID0gY292ZXJGaW5hbFBhdGg7XG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IGN3cyA9IGZzLmNyZWF0ZVdyaXRlU3RyZWFtKGNvdmVyUGF0aCk7XG4gICAgICAgICAgICAgICAgICAgIGF3YWl0IG5ldyBQcm9taXNlPHZvaWQ+KChyZXNvbHZlLCByZWopID0+IHtcbiAgICAgICAgICAgICAgICAgICAgICBjb25zdCBwcm90byA9IG1ldGFkYXRhLmNvdmVyVXJsLnN0YXJ0c1dpdGgoJ2h0dHBzJykgPyBodHRwcyA6IGh0dHA7XG4gICAgICAgICAgICAgICAgICAgICAgcHJvdG8uZ2V0KG1ldGFkYXRhLmNvdmVyVXJsLCAocjogYW55KSA9PiB7XG4gICAgICAgICAgICAgICAgICAgICAgICByLnBpcGUoY3dzKTtcbiAgICAgICAgICAgICAgICAgICAgICAgIGN3cy5vbignZmluaXNoJywgcmVzb2x2ZSk7XG4gICAgICAgICAgICAgICAgICAgICAgfSkub24oJ2Vycm9yJywgcmVqKTtcbiAgICAgICAgICAgICAgICAgICAgfSk7XG4gICAgICAgICAgICAgICAgICB9IGNhdGNoIHsgY292ZXJQYXRoID0gJyc7IH1cbiAgICAgICAgICAgICAgICB9XG5cbiAgICAgICAgICAgICAgICAvLyBTdGVwIDM6IGZmbXBlZyBcdThGNkNcdTYzNjIgTVAzIFx1MjE5MiBGTEFDICsgXHU1MTk5XHU1MTY1XHU1MTQzXHU2NTcwXHU2MzZFXG4gICAgICAgICAgICAgICAgY29uc3QgeyBjcmVhdGVSZXF1aXJlIH0gPSBhd2FpdCBpbXBvcnQoJ21vZHVsZScpO1xuICAgICAgICAgICAgICAgIGNvbnN0IF9yZXF1aXJlID0gY3JlYXRlUmVxdWlyZShpbXBvcnQubWV0YS51cmwpO1xuICAgICAgICAgICAgICAgIGNvbnN0IGZmbXBlZ1BhdGggPSBfcmVxdWlyZSgnQGZmbXBlZy1pbnN0YWxsZXIvZmZtcGVnJykucGF0aDtcbiAgICAgICAgICAgICAgICBjb25zdCB7IHNwYXduU3luYyB9ID0gYXdhaXQgaW1wb3J0KCdjaGlsZF9wcm9jZXNzJyk7XG4gICAgICAgICAgICAgICAgY29uc3QgYXJncyA9IFsnLXknLCAnLWknLCBtcDNQYXRoXTtcbiAgICAgICAgICAgICAgICBpZiAoY292ZXJQYXRoKSBhcmdzLnB1c2goJy1pJywgY292ZXJQYXRoLCAnLW1hcCcsICcwOmEnLCAnLW1hcCcsICcxOnYnLCAnLWRpc3Bvc2l0aW9uOnYnLCAnYXR0YWNoZWRfcGljJyk7XG4gICAgICAgICAgICAgICAgYXJncy5wdXNoKCctYzphJywgJ2ZsYWMnKTtcbiAgICAgICAgICAgICAgICBpZiAobWV0YWRhdGEudGl0bGUpIGFyZ3MucHVzaCgnLW1ldGFkYXRhJywgYHRpdGxlPSR7bWV0YWRhdGEudGl0bGV9YCk7XG4gICAgICAgICAgICAgICAgaWYgKG1ldGFkYXRhLmFydGlzdCkgYXJncy5wdXNoKCctbWV0YWRhdGEnLCBgYXJ0aXN0PSR7bWV0YWRhdGEuYXJ0aXN0fWApO1xuICAgICAgICAgICAgICAgIGlmIChtZXRhZGF0YS5hbGJ1bUFydGlzdCkgYXJncy5wdXNoKCctbWV0YWRhdGEnLCBgYWxidW1fYXJ0aXN0PSR7bWV0YWRhdGEuYWxidW1BcnRpc3R9YCk7XG4gICAgICAgICAgICAgICAgaWYgKG1ldGFkYXRhLmFsYnVtKSBhcmdzLnB1c2goJy1tZXRhZGF0YScsIGBhbGJ1bT0ke21ldGFkYXRhLmFsYnVtfWApO1xuICAgICAgICAgICAgICAgIGFyZ3MucHVzaChmbGFjUGF0aCk7XG4gICAgICAgICAgICAgICAgY29uc29sZS5sb2coYFtWaXRlXSBcdUQ4M0RcdUREMDQgXHU4RjZDXHU2MzYyIEZMQUMuLi5gKTtcbiAgICAgICAgICAgICAgICBjb25zdCByID0gc3Bhd25TeW5jKGZmbXBlZ1BhdGgsIGFyZ3MsIHsgc3RkaW86ICdwaXBlJyB9KTtcbiAgICAgICAgICAgICAgICBpZiAoci5zdGF0dXMgIT09IDApIHRocm93IG5ldyBFcnJvcihyLnN0ZGVyci50b1N0cmluZygpKTtcbiAgICAgICAgICAgICAgICBjb25zb2xlLmxvZyhgW1ZpdGVdIFx1MjcwNSBGTEFDIFx1OEY2Q1x1NjM2Mlx1NUI4Q1x1NjIxMDogJHtwYXRoLmJhc2VuYW1lKGZsYWNQYXRoKX1gKTtcblxuICAgICAgICAgICAgICAgIC8vIFx1NkUwNVx1NzQwNlx1NTM5Rlx1NTlDQiBNUDNcdUZGMDhcdTVDMDFcdTk3NjIgSlBHIFx1NEZERFx1NzU1OVx1RkYwQ1x1NEUwRSBGTEFDIFx1NTQwQ1x1NTQwRFx1RkYwOVxuICAgICAgICAgICAgICAgIHRyeSB7IGZzLnVubGlua1N5bmMobXAzUGF0aCk7IH0gY2F0Y2gge31cbiAgICAgICAgICAgICAgICBjb25zb2xlLmxvZyhgW1ZpdGVdIFx1RDgzRFx1RERCQyBcdTVDMDFcdTk3NjJcdTVERjJcdTRGRERcdTc1NTk6ICR7cGF0aC5iYXNlbmFtZShjb3ZlclBhdGggfHwgJycpfWApO1xuXG4gICAgICAgICAgICAgICAgY29uc3Qgc2VydmVVcmwgPSBgL3RlbXAtc29uZ3MvJHtwYXRoLmJhc2VuYW1lKGZsYWNQYXRoKX1gO1xuICAgICAgICAgICAgICAgIHJlcy53cml0ZUhlYWQoMjAwLCB7ICdDb250ZW50LVR5cGUnOiAnYXBwbGljYXRpb24vanNvbicgfSk7XG4gICAgICAgICAgICAgICAgcmVzLmVuZChKU09OLnN0cmluZ2lmeSh7IHN1Y2Nlc3M6IHRydWUsIGZpbGVQYXRoOiBmbGFjUGF0aCwgc2VydmVVcmwsIHRpdGxlOiBtZXRhZGF0YS50aXRsZSB9KSk7XG4gICAgICAgICAgICAgIH0gY2F0Y2ggKGU6IGFueSkge1xuICAgICAgICAgICAgICAgIGNvbnNvbGUuZXJyb3IoJ1tWaXRlXSBcdTI3NEMgXHU0RTBCXHU4RjdEXHU1OTMxXHU4RDI1OicsIGUubWVzc2FnZSk7XG4gICAgICAgICAgICAgICAgcmVzLndyaXRlSGVhZCg1MDAsIHsgJ0NvbnRlbnQtVHlwZSc6ICdhcHBsaWNhdGlvbi9qc29uJyB9KTtcbiAgICAgICAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgc3VjY2VzczogZmFsc2UsIGVycm9yOiBlLm1lc3NhZ2UgfSkpO1xuICAgICAgICAgICAgICB9XG4gICAgICAgICAgICB9KTtcbiAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICB9XG5cbiAgICAgICAgICAvLyBcdTI1MDBcdTI1MDAgL2FwaS9hdXRvLXNjYW4tc3RhdHVzXHVGRjFBXHU1MjREXHU3QUVGXHU4RjZFXHU4QkUyXHU4MUVBXHU1MkE4XHU3NkQxXHU1NDJDXHU3MkI2XHU2MDAxIFx1MjUwMFx1MjUwMFxuICAgICAgICAgIGlmIChyZXEudXJsID09PSAnL2FwaS9hdXRvLXNjYW4tc3RhdHVzJykge1xuICAgICAgICAgICAgcmVzLndyaXRlSGVhZCgyMDAsIHsgJ0NvbnRlbnQtVHlwZSc6ICdhcHBsaWNhdGlvbi9qc29uJyB9KTtcbiAgICAgICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoe1xuICAgICAgICAgICAgICBhY3RpdmU6IF9hdXRvV2F0Y2guYWN0aXZlLFxuICAgICAgICAgICAgICBkaXI6IF9hdXRvV2F0Y2guZGlyLFxuICAgICAgICAgICAgICBzY2FubmluZzogX2F1dG9XYXRjaC5zY2FubmluZyxcbiAgICAgICAgICAgICAgbGFzdFJlc3VsdDogX2F1dG9XYXRjaC5sYXN0UmVzdWx0LFxuICAgICAgICAgICAgfSkpO1xuICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgIH1cblxuICAgICAgICAgIC8vIFx1MjUwMFx1MjUwMCAvYXBpL3N0YXJ0LWF1dG8td2F0Y2hcdUZGMUFcdTUyNERcdTdBRUZcdTU0MkZcdTUyQThcdTgxRUFcdTUyQThcdTc2RDFcdTU0MkMgXHUyNTAwXHUyNTAwXG4gICAgICAgICAgaWYgKHJlcS51cmwgPT09ICcvYXBpL3N0YXJ0LWF1dG8td2F0Y2gnICYmIHJlcS5tZXRob2QgPT09ICdQT1NUJykge1xuICAgICAgICAgICAgbGV0IGJvZHkgPSAnJztcbiAgICAgICAgICAgIHJlcS5vbignZGF0YScsIGMgPT4gYm9keSArPSBjKTtcbiAgICAgICAgICAgIHJlcS5vbignZW5kJywgKCkgPT4ge1xuICAgICAgICAgICAgICB0cnkge1xuICAgICAgICAgICAgICAgIGNvbnN0IHsgZGlyIH0gPSBKU09OLnBhcnNlKGJvZHkpO1xuICAgICAgICAgICAgICAgIHN0YXJ0QXV0b1dhdGNoKGRpciB8fCAnWjpcXFxcQWxidW0gTXVzaWMgTGlicmFyeScsIE1FV0NfRElSLCBMSUJSQVJZX0pTT05fUEFUSCk7XG4gICAgICAgICAgICAgICAgcmVzLndyaXRlSGVhZCgyMDAsIHsgJ0NvbnRlbnQtVHlwZSc6ICdhcHBsaWNhdGlvbi9qc29uJyB9KTtcbiAgICAgICAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgc3VjY2VzczogdHJ1ZSwgZGlyOiBfYXV0b1dhdGNoLmRpciB9KSk7XG4gICAgICAgICAgICAgIH0gY2F0Y2ggKGVycjogYW55KSB7XG4gICAgICAgICAgICAgICAgcmVzLndyaXRlSGVhZCg0MDAsIHsgJ0NvbnRlbnQtVHlwZSc6ICdhcHBsaWNhdGlvbi9qc29uJyB9KTtcbiAgICAgICAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgc3VjY2VzczogZmFsc2UsIGVycm9yOiBlcnIubWVzc2FnZSB9KSk7XG4gICAgICAgICAgICAgIH1cbiAgICAgICAgICAgIH0pO1xuICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgIH1cblxuICAgICAgICAgIC8vIFx1MjUwMFx1MjUwMCAvYXBpL3N0b3AtYXV0by13YXRjaFx1RkYxQVx1NTI0RFx1N0FFRlx1NTA1Q1x1NkI2Mlx1ODFFQVx1NTJBOFx1NzZEMVx1NTQyQyBcdTI1MDBcdTI1MDBcbiAgICAgICAgICBpZiAocmVxLnVybCA9PT0gJy9hcGkvc3RvcC1hdXRvLXdhdGNoJyAmJiByZXEubWV0aG9kID09PSAnUE9TVCcpIHtcbiAgICAgICAgICAgIHN0b3BBdXRvV2F0Y2goKTtcbiAgICAgICAgICAgIHJlcy53cml0ZUhlYWQoMjAwLCB7ICdDb250ZW50LVR5cGUnOiAnYXBwbGljYXRpb24vanNvbicgfSk7XG4gICAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgc3VjY2VzczogdHJ1ZSB9KSk7XG4gICAgICAgICAgICByZXR1cm47XG4gICAgICAgICAgfVxuXG4gICAgICAgICAgbmV4dCgpO1xuICAgICAgICB9KTtcbiAgICAgIH0sXG4gICAgfVxuICBdLFxuICBzZXJ2ZXI6IHtcbiAgICBwb3J0OiA1MTczLFxuICAgIGZzOiB7IGFsbG93OiBbJy4uJywgJ1o6XFxcXEFsYnVtIE11c2ljIExpYnJhcnknXSB9LFxuICAgIHByb3h5OiB7XG4gICAgICAnL2FwaSc6IHtcbiAgICAgICAgdGFyZ2V0OiAnaHR0cDovL2xvY2FsaG9zdDo4ODgwJywgLy8gXHVEODNEXHVEQ0UxIDEwMCUgXHU1QjhDXHU3RjhFXHU0RkREXHU3NTU5XHU0RjYwXHU3Njg0XHU1MzlGXHU3MjQ4IEJlZWZ3ZWIgXHU0RUUzXHU3NDA2XHVGRjBDXHU0RTBEXHU2NTM5XHU1MkE4XHU1MzRBXHU1MjA2XG4gICAgICAgIGNoYW5nZU9yaWdpbjogdHJ1ZSxcbiAgICAgICAgd3M6IHRydWUsXG4gICAgICAgIGF1dG9SZXdyaXRlOiB0cnVlLFxuICAgICAgfVxuICAgIH1cbiAgfVxufSk7IiwgImNvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9kaXJuYW1lID0gXCJFOlxcXFxQcm9ncmFtIEZpbGVzICh4ODYpXFxcXE1ld0MgUGxheWVyXFxcXHNyY1xcXFxzZXJ2ZXJcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZmlsZW5hbWUgPSBcIkU6XFxcXFByb2dyYW0gRmlsZXMgKHg4NilcXFxcTWV3QyBQbGF5ZXJcXFxcc3JjXFxcXHNlcnZlclxcXFxzY2FuLnRzXCI7Y29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ltcG9ydF9tZXRhX3VybCA9IFwiZmlsZTovLy9FOi9Qcm9ncmFtJTIwRmlsZXMlMjAoeDg2KS9NZXdDJTIwUGxheWVyL3NyYy9zZXJ2ZXIvc2Nhbi50c1wiOy8vIHNyYy9zZXJ2ZXIvc2Nhbi50cyBcdTIwMTQgXHU2MjZCXHU2M0NGXHU5N0YzXHU0RTUwXHU1RTkzXHVGRjBDXHU1QkZDXHU1MUZBXHU3RUQ5IHZpdGUuY29uZmlnLnRzIFx1NEY3Rlx1NzUyOFxuLy8gXHU0RTVGXHU1M0VGXHU3MkVDXHU3QUNCXHU4RkQwXHU4ODRDOiBucHggdHN4IHNyYy9zZXJ2ZXIvc2Nhbi50cyBbbXVzaWNSb290XVxuXG5pbXBvcnQgZnMgZnJvbSAnZnMnO1xuaW1wb3J0IHBhdGggZnJvbSAncGF0aCc7XG5pbXBvcnQgeyBleGlmdG9vbCB9IGZyb20gJ2V4aWZ0b29sLXZlbmRvcmVkJztcbmltcG9ydCB7IGV4ZWMgfSBmcm9tICdjaGlsZF9wcm9jZXNzJztcbmltcG9ydCB7IHByb21pc2lmeSB9IGZyb20gJ3V0aWwnO1xuaW1wb3J0IHNoYXJwIGZyb20gJ3NoYXJwJztcblxuY29uc3QgZXhlY1Byb21pc2UgPSBwcm9taXNpZnkoZXhlYyk7XG5cbmNvbnN0IEVYSUZUT09MX1BBVEggPSAnXCJFOlxcXFxQcm9ncmFtIEZpbGVzICh4ODYpXFxcXE1ld0MgUGxheWVyXFxcXG5vZGVfbW9kdWxlc1xcXFxleGlmdG9vbC12ZW5kb3JlZC5leGVcXFxcYmluXFxcXGV4aWZ0b29sLmV4ZVwiJztcbmNvbnN0IEFVRElPX0VYVEVOU0lPTlMgPSBbJy5tcDMnLCAnLmZsYWMnLCAnLndhdicsICcub2dnJywgJy5tNGEnLCAnLndtYScsICcuZHNmJywgJ2FsYWMnXTtcbmNvbnN0IElNQUdFX0NPTkZJRyA9IHsgbWF4RWRnZTogNjAwLCBxdWFsaXR5OiA3NSwgZm9ybWF0OiAnanBlZycgYXMgY29uc3QgfTtcblxuZXhwb3J0IGludGVyZmFjZSBTY2FuUHJvZ3Jlc3Mge1xuICBwaGFzZTogJ3dhbGtpbmcnIHwgJ3NjYW5uaW5nJyB8ICdkb25lJztcbiAgY3VycmVudDogbnVtYmVyOyAgICAvLyBcdTVGNTNcdTUyNERcdTdCMkNcdTUxRTBcdTVGMjBcdTRFMTNcdThGOTFcbiAgdG90YWw6IG51bWJlcjsgICAgICAvLyBcdTYwM0JcdTRFMTNcdThGOTFcdTY1NzBcbiAgZm9sZGVyTmFtZT86IHN0cmluZztcbiAgcGVyY2VudDogbnVtYmVyO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFNjYW5SZXN1bHQge1xuICBhbGJ1bXM6IGFueVtdO1xuICB0b3RhbEFsYnVtczogbnVtYmVyO1xuICB0b3RhbFNvbmdzOiBudW1iZXI7XG59XG5cbi8vIFx1MjUwMFx1MjUwMCBcdTVERTVcdTUxNzdcdTUxRkRcdTY1NzAgXHUyNTAwXHUyNTAwXG5cbmV4cG9ydCBmdW5jdGlvbiB3YWxrRGlyKGRpcjogc3RyaW5nLCBpbmNsdWRlQ2FjaGU6IGJvb2xlYW4sIGZpbGVMaXN0OiBzdHJpbmdbXSA9IFtdKTogc3RyaW5nW10ge1xuICBpZiAoIWZzLmV4aXN0c1N5bmMoZGlyKSkgcmV0dXJuIGZpbGVMaXN0O1xuICB0cnkge1xuICAgIGZvciAoY29uc3QgZmlsZSBvZiBmcy5yZWFkZGlyU3luYyhkaXIpKSB7XG4gICAgICBjb25zdCBmcCA9IHBhdGguam9pbihkaXIsIGZpbGUpO1xuICAgICAgaWYgKHBhdGguYmFzZW5hbWUoZnApID09PSAnX193ZWJfY2FjaGVfXycgJiYgIWluY2x1ZGVDYWNoZSkgY29udGludWU7XG4gICAgICBjb25zdCBzdGF0ID0gZnMuc3RhdFN5bmMoZnApO1xuICAgICAgaWYgKHN0YXQuaXNEaXJlY3RvcnkoKSkgd2Fsa0RpcihmcCwgaW5jbHVkZUNhY2hlLCBmaWxlTGlzdCk7XG4gICAgICBlbHNlIGlmIChBVURJT19FWFRFTlNJT05TLmluY2x1ZGVzKHBhdGguZXh0bmFtZShmaWxlKS50b0xvd2VyQ2FzZSgpKSkgZmlsZUxpc3QucHVzaChmcCk7XG4gICAgfVxuICB9IGNhdGNoIHt9XG4gIHJldHVybiBmaWxlTGlzdDtcbn1cblxuZnVuY3Rpb24gZm9ybWF0U2FtcGxlUmF0ZShyYXc6IGFueSkge1xuICBpZiAoIXJhdykgcmV0dXJuIHVuZGVmaW5lZDtcbiAgY29uc3QgbnVtID0gcGFyc2VJbnQocmF3LCAxMCk7XG4gIGlmIChpc05hTihudW0pKSByZXR1cm4gU3RyaW5nKHJhdyk7XG4gIHJldHVybiBudW0gPj0gMTAwMCA/IGAkeyhudW0gLyAxMDAwKS50b0ZpeGVkKDEpfWtIemAgOiBgJHtudW19SHpgO1xufVxuXG5hc3luYyBmdW5jdGlvbiBnZXRGdWxsTWV0YWRhdGEoZmlsZVBhdGg6IHN0cmluZykge1xuICB0cnkge1xuICAgIGNvbnN0IG5vcm1hbGl6ZWRQYXRoID0gZmlsZVBhdGgucmVwbGFjZSgvXFxcXC9nLCAnLycpO1xuICAgIGNvbnN0IHsgc3Rkb3V0IH0gPSBhd2FpdCBleGVjUHJvbWlzZShgJHtFWElGVE9PTF9QQVRIfSAtaiBcIiR7bm9ybWFsaXplZFBhdGh9XCJgKTtcbiAgICBjb25zdCBhcnIgPSBKU09OLnBhcnNlKHN0ZG91dCk7XG4gICAgcmV0dXJuIGFycj8uWzBdIHx8IG51bGw7XG4gIH0gY2F0Y2ggeyByZXR1cm4gbnVsbDsgfVxufVxuXG5mdW5jdGlvbiBleHRyYWN0QWxidW1BcnRpc3QodGFnczogYW55KSB7IHJldHVybiB0YWdzPy5bJ1RYWFg6QWxidW1BcnRpc3QnXSB8fCB0YWdzPy5UUEUyIHx8IHRhZ3M/LkJhbmQgfHwgdGFncz8uQWxidW1BcnRpc3QgfHwgdGFncz8uQWxidW1hcnRpc3QgfHwgdGFncz8uYWxidW1hcnRpc3QgfHwgJyc7IH1cblxuLy8gXHUyNTAwXHUyNTAwIFx1NTM1NVx1NEUxM1x1OEY5MVx1NjI2Qlx1NjNDRlx1RkYwOFx1NTg5RVx1OTFDRlx1NTkwRFx1NzUyOFx1RkYwOSBcdTI1MDBcdTI1MDBcblxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIHNjYW5TaW5nbGVBbGJ1bShcbiAgZm9sZGVyUGF0aDogc3RyaW5nLFxuICBmaWxlUGF0aHM6IHN0cmluZ1tdLFxuICBzdGFydFBsYXlsaXN0SW5kZXg6IG51bWJlcixcbik6IFByb21pc2U8eyBhbGJ1bTogYW55OyBzb25nQ291bnQ6IG51bWJlciB9PiB7XG4gIGNvbnN0IGZvbGRlck5hbWUgPSBwYXRoLmJhc2VuYW1lKGZvbGRlclBhdGgpIHx8ICdcdTY3MkFcdTc3RTVcdTRFMTNcdThGOTEnO1xuICBmaWxlUGF0aHMuc29ydCgoYSwgYikgPT4gYS5sb2NhbGVDb21wYXJlKGIsIHVuZGVmaW5lZCwgeyBudW1lcmljOiB0cnVlLCBzZW5zaXRpdml0eTogJ2Jhc2UnIH0pKTtcblxuICBsZXQgYWxidW1OYW1lID0gJyc7XG4gIGxldCBhbGJ1bUFydGlzdCA9ICcnO1xuICBsZXQgY292ZXJCYXNlNjQgPSAnJztcblxuICAvLyBDb3ZlclxuICBjb25zdCBjb3ZlclBhdGggPSBwYXRoLmpvaW4oZm9sZGVyUGF0aCwgJ2NvdmVyLmpwZycpO1xuICBpZiAoZnMuZXhpc3RzU3luYyhjb3ZlclBhdGgpKSB7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IGJ1ZiA9IGZzLnJlYWRGaWxlU3luYyhjb3ZlclBhdGgpO1xuICAgICAgY29uc3QgY29tcHJlc3NlZCA9IGF3YWl0IHNoYXJwKGJ1ZikucmVzaXplKHsgd2lkdGg6IElNQUdFX0NPTkZJRy5tYXhFZGdlLCBoZWlnaHQ6IElNQUdFX0NPTkZJRy5tYXhFZGdlLCBmaXQ6ICdpbnNpZGUnLCB3aXRob3V0RW5sYXJnZW1lbnQ6IHRydWUgfSkudG9Gb3JtYXQoSU1BR0VfQ09ORklHLmZvcm1hdCwgeyBxdWFsaXR5OiBJTUFHRV9DT05GSUcucXVhbGl0eSB9KS50b0J1ZmZlcigpO1xuICAgICAgY292ZXJCYXNlNjQgPSBgZGF0YTppbWFnZS9qcGVnO2Jhc2U2NCwke2NvbXByZXNzZWQudG9TdHJpbmcoJ2Jhc2U2NCcpfWA7XG4gICAgfSBjYXRjaCB7fVxuICB9XG5cbiAgLy8gTGVhZCB0cmFjayBtZXRhZGF0YVxuICBpZiAoZmlsZVBhdGhzLmxlbmd0aCA+IDApIHtcbiAgICB0cnkge1xuICAgICAgY29uc3QgbGVhZFRhZ3M6IGFueSA9IGF3YWl0IGV4aWZ0b29sLnJlYWQoZmlsZVBhdGhzWzBdKTtcbiAgICAgIGFsYnVtQXJ0aXN0ID0gbGVhZFRhZ3MuQWxidW1BcnRpc3QgfHwgbGVhZFRhZ3MuQWxidW1hcnRpc3QgfHwgbGVhZFRhZ3MuYWxidW1hcnRpc3QgfHwgJyc7XG4gICAgICBhbGJ1bU5hbWUgPSBsZWFkVGFncy5BbGJ1bSB8fCBsZWFkVGFncy5hbGJ1bSB8fCAnJztcbiAgICB9IGNhdGNoIHtcbiAgICAgIGNvbnN0IGZ1bGwgPSBhd2FpdCBnZXRGdWxsTWV0YWRhdGEoZmlsZVBhdGhzWzBdKTtcbiAgICAgIGNvbnN0IGV4dHJhY3RlZCA9IGV4dHJhY3RBbGJ1bUFydGlzdChmdWxsKTtcbiAgICAgIGlmIChleHRyYWN0ZWQpIHsgYWxidW1BcnRpc3QgPSBleHRyYWN0ZWQ7IGNvbnNvbGUubG9nKGAgIFx1MjcwNSBEU0YgXHU1NDdEXHU0RUU0XHU4ODRDXHU4ODY1XHU1MTQ1XHU0RTEzXHU4RjkxXHU4MjdBXHU2NzJGXHU1QkI2OiAke2FsYnVtQXJ0aXN0fWApOyB9XG4gICAgfVxuICB9XG4gIGlmICghYWxidW1OYW1lKSBhbGJ1bU5hbWUgPSBmb2xkZXJOYW1lO1xuICBpZiAoIWFsYnVtQXJ0aXN0KSBhbGJ1bUFydGlzdCA9ICdcdTY3MkFcdTc3RTVcdTgyN0FcdTY3MkZcdTVCQjYnO1xuXG4gIC8vIFBlci1zb25nIG1ldGFkYXRhXG4gIGNvbnN0IHNvbmdzOiBhbnlbXSA9IFtdO1xuICBsZXQgaWR4ID0gc3RhcnRQbGF5bGlzdEluZGV4O1xuICBmb3IgKGNvbnN0IGZwIG9mIGZpbGVQYXRocykge1xuICAgIGxldCB0aXRsZSA9ICcnO1xuICAgIGxldCBhcnRpc3QgPSAnJztcbiAgICBsZXQgdGFnczogYW55ID0ge307XG4gICAgdHJ5IHtcbiAgICAgIHRhZ3MgPSBhd2FpdCBleGlmdG9vbC5yZWFkKGZwKSB8fCB7fTtcbiAgICAgIHRpdGxlID0gdGFncy5UaXRsZSB8fCB0YWdzLnRpdGxlIHx8ICcnO1xuICAgICAgYXJ0aXN0ID0gdGFncy5BcnRpc3QgfHwgdGFncy5hcnRpc3QgfHwgJyc7XG4gICAgfSBjYXRjaCB7XG4gICAgICBjb25zdCBmdWxsID0gYXdhaXQgZ2V0RnVsbE1ldGFkYXRhKGZwKTtcbiAgICAgIGlmIChmdWxsKSB7XG4gICAgICAgIGlmICghdGl0bGUpIHRpdGxlID0gZnVsbC5UaXRsZSB8fCBmdWxsLnRpdGxlIHx8ICcnO1xuICAgICAgICBpZiAoIWFydGlzdCkgYXJ0aXN0ID0gZnVsbC5BcnRpc3QgfHwgZnVsbC5hcnRpc3QgfHwgZnVsbC5UUEUxIHx8ICcnO1xuICAgICAgfVxuICAgIH1cbiAgICBpZiAoIXRpdGxlKSB0aXRsZSA9IHBhdGguYmFzZW5hbWUoZnAsIHBhdGguZXh0bmFtZShmcCkpO1xuICAgIGlmICghYXJ0aXN0KSBhcnRpc3QgPSAnXHU2NzJBXHU3N0U1XHU4MjdBXHU2NzJGXHU1QkI2JztcblxuICAgIGNvbnN0IHJhd0R1ciA9IHRhZ3MuRHVyYXRpb24gfHwgdGFncy5EdXJhdGlvblNvbmcgfHwgdGFncy5kdXJhdGlvbjtcbiAgICBjb25zdCBkdXJhdGlvbiA9IHJhd0R1ciA/ICh0eXBlb2YgcmF3RHVyID09PSAnbnVtYmVyJyA/IE1hdGgucm91bmQocmF3RHVyKSA6IE1hdGgucm91bmQocGFyc2VGbG9hdChyYXdEdXIpKSkgOiB1bmRlZmluZWQ7XG4gICAgY29uc3QgcmF3VHJhY2sgPSB0YWdzLlRyYWNrIHx8IHRhZ3MuVHJhY2tOdW1iZXIgfHwgdGFncy50cmFjayB8fCB0YWdzLnRyYWNrbnVtYmVyO1xuICAgIGxldCB0cmFja051bWJlcjogbnVtYmVyIHwgdW5kZWZpbmVkO1xuICAgIGlmIChyYXdUcmFjaykgeyBjb25zdCBuID0gcGFyc2VJbnQoU3RyaW5nKHJhd1RyYWNrKS5zcGxpdCgnLycpWzBdLCAxMCk7IGlmICghaXNOYU4obikpIHRyYWNrTnVtYmVyID0gbjsgfVxuXG4gICAgc29uZ3MucHVzaCh7IHRpdGxlOiBTdHJpbmcodGl0bGUpLnRyaW0oKSwgaW5kZXg6IGlkeCsrLCBwbGF5bGlzdElkOiAnX19sb2NhbF9zY2FuX18nLCBkdXJhdGlvbiwgdHJhY2tOdW1iZXIsIGFydGlzdDogU3RyaW5nKGFydGlzdCkudHJpbSgpLCBmaWxlUGF0aDogZnAsIGdlbnJlOiB0YWdzLkdlbnJlIHx8IHRhZ3MuZ2VucmUgfHwgdW5kZWZpbmVkLCB5ZWFyOiAodGFncy5ZZWFyIHx8IHRhZ3MueWVhciB8fCB0YWdzLkRhdGUgfHwgdGFncy5kYXRlIHx8IHVuZGVmaW5lZCk/LnRvU3RyaW5nKCkuc3Vic3RyaW5nKDAsIDQpLCBzYW1wbGVSYXRlOiBmb3JtYXRTYW1wbGVSYXRlKHRhZ3MuU2FtcGxlUmF0ZSB8fCB0YWdzLnNhbXBsZXJhdGUpLCBiaXRzUGVyU2FtcGxlOiB0YWdzLkJpdHNQZXJTYW1wbGUgfHwgdGFncy5iaXRzUGVyU2FtcGxlIHx8IHVuZGVmaW5lZCwgY29tbWVudDogKHRhZ3MuQ29tbWVudCB8fCB0YWdzLmNvbW1lbnQgfHwgdGFncy5EZXNjcmlwdGlvbiB8fCB0YWdzLkNvcHlyaWdodCB8fCB1bmRlZmluZWQpPy50b1N0cmluZygpLnRyaW0oKSB9KTtcbiAgfVxuICBzb25ncy5zb3J0KChhOiBhbnksIGI6IGFueSkgPT4gKGEudHJhY2tOdW1iZXIgfHwgMCkgLSAoYi50cmFja051bWJlciB8fCAwKSk7XG5cbiAgY29uc3QgYWxidW0gPSB7IGlkOiBmb2xkZXJQYXRoLCBhbGJ1bU5hbWUsIGFsYnVtQXJ0aXN0OiBTdHJpbmcoYWxidW1BcnRpc3QpLnRyaW0oKSwgY292ZXJCYXNlNjQsIHNvbmdzLCBnZW5yZTogc29uZ3NbMF0/LmdlbnJlLCB5ZWFyOiBzb25nc1swXT8ueWVhciwgc2FtcGxlUmF0ZTogc29uZ3NbMF0/LnNhbXBsZVJhdGUsIGJpdHNQZXJTYW1wbGU6IHNvbmdzWzBdPy5iaXRzUGVyU2FtcGxlLCBjb21tZW50OiBzb25nc1swXT8uY29tbWVudCB9O1xuICByZXR1cm4geyBhbGJ1bSwgc29uZ0NvdW50OiBzb25ncy5sZW5ndGggfTtcbn1cblxuLy8gXHUyNTAwXHUyNTAwIFx1NEUzQlx1NjI2Qlx1NjNDRlx1NTFGRFx1NjU3MCBcdTI1MDBcdTI1MDBcblxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIHNjYW5MaWJyYXJ5KFxuICBtdXNpY1Jvb3Q6IHN0cmluZyxcbiAgaW5jbHVkZUNhY2hlOiBib29sZWFuLFxuICBvdXRwdXRKc29uUGF0aDogc3RyaW5nLFxuICBvblByb2dyZXNzPzogKHA6IFNjYW5Qcm9ncmVzcykgPT4gdm9pZCxcbik6IFByb21pc2U8U2NhblJlc3VsdD4ge1xuICBjb25zdCByZXBvcnQgPSAocGhhc2U6ICd3YWxraW5nJyB8ICdzY2FubmluZycgfCAnZG9uZScsIGN1cnJlbnQ6IG51bWJlciwgdG90YWw6IG51bWJlciwgZm9sZGVyTmFtZT86IHN0cmluZykgPT4ge1xuICAgIG9uUHJvZ3Jlc3M/Lih7IHBoYXNlLCBjdXJyZW50LCB0b3RhbCwgZm9sZGVyTmFtZSwgcGVyY2VudDogdG90YWwgPiAwID8gTWF0aC5yb3VuZCgoY3VycmVudCAvIHRvdGFsKSAqIDEwMCkgOiAwIH0pO1xuICB9O1xuXG4gIC8vIDEuIFdhbGtcbiAgcmVwb3J0KCd3YWxraW5nJywgMCwgMCk7XG4gIGNvbnN0IGFsbEZpbGVzID0gd2Fsa0RpcihtdXNpY1Jvb3QsIGluY2x1ZGVDYWNoZSk7XG5cbiAgLy8gXHU2MzA5XHU2NTg3XHU0RUY2XHU1OTM5XHU1MjA2XHU3RUM0XG4gIGNvbnN0IGZvbGRlck1hcCA9IG5ldyBNYXA8c3RyaW5nLCBzdHJpbmdbXT4oKTtcbiAgZm9yIChjb25zdCBmIG9mIGFsbEZpbGVzKSB7XG4gICAgY29uc3QgZGlyID0gcGF0aC5kaXJuYW1lKGYpO1xuICAgIGlmICghZm9sZGVyTWFwLmhhcyhkaXIpKSBmb2xkZXJNYXAuc2V0KGRpciwgW10pO1xuICAgIGZvbGRlck1hcC5nZXQoZGlyKSEucHVzaChmKTtcbiAgfVxuXG4gIGNvbnN0IGZvbGRlcnMgPSBbLi4uZm9sZGVyTWFwLmVudHJpZXMoKV07XG4gIGNvbnN0IHRvdGFsQWxidW1zID0gZm9sZGVycy5sZW5ndGg7XG4gIGxldCB0b3RhbFNvbmdzID0gMDtcbiAgcmVwb3J0KCdzY2FubmluZycsIDAsIHRvdGFsQWxidW1zKTtcblxuICAvLyAyLiBTY2FuIGVhY2ggYWxidW1cbiAgY29uc3QgYWxidW1zOiBhbnlbXSA9IFtdO1xuICBsZXQgcGxheWxpc3RJdGVtSW5kZXggPSAwO1xuXG4gIGZvciAobGV0IGkgPSAwOyBpIDwgZm9sZGVycy5sZW5ndGg7IGkrKykge1xuICAgIGNvbnN0IFtmb2xkZXJQYXRoLCBmaWxlUGF0aHNdID0gZm9sZGVyc1tpXTtcbiAgICByZXBvcnQoJ3NjYW5uaW5nJywgaSArIDEsIHRvdGFsQWxidW1zLCBwYXRoLmJhc2VuYW1lKGZvbGRlclBhdGgpIHx8ICdcdTY3MkFcdTc3RTVcdTRFMTNcdThGOTEnKTtcblxuICAgIGNvbnN0IHsgYWxidW0sIHNvbmdDb3VudCB9ID0gYXdhaXQgc2NhblNpbmdsZUFsYnVtKGZvbGRlclBhdGgsIGZpbGVQYXRocywgcGxheWxpc3RJdGVtSW5kZXgpO1xuICAgIGFsYnVtcy5wdXNoKGFsYnVtKTtcbiAgICBwbGF5bGlzdEl0ZW1JbmRleCArPSBzb25nQ291bnQ7XG4gICAgdG90YWxTb25ncyArPSBzb25nQ291bnQ7XG4gIH1cblxuICAvLyAzLiBXcml0ZSBvdXRwdXRcbiAgY29uc3Qgb3V0cHV0RGlyID0gcGF0aC5kaXJuYW1lKG91dHB1dEpzb25QYXRoKTtcbiAgaWYgKCFmcy5leGlzdHNTeW5jKG91dHB1dERpcikpIGZzLm1rZGlyU3luYyhvdXRwdXREaXIsIHsgcmVjdXJzaXZlOiB0cnVlIH0pO1xuICBmcy53cml0ZUZpbGVTeW5jKG91dHB1dEpzb25QYXRoLCBKU09OLnN0cmluZ2lmeShhbGJ1bXMsIG51bGwsIDIpKTtcbiAgYXdhaXQgZXhpZnRvb2wuZW5kKCk7XG5cbiAgcmVwb3J0KCdkb25lJywgdG90YWxBbGJ1bXMsIHRvdGFsQWxidW1zKTtcbiAgcmV0dXJuIHsgYWxidW1zLCB0b3RhbEFsYnVtcywgdG90YWxTb25ncyB9O1xufVxuXG4vLyBcdTI1MDBcdTI1MDAgXHU3MkVDXHU3QUNCXHU4RkQwXHU4ODRDIFx1MjUwMFx1MjUwMFxuY29uc3QgaXNNYWluID0gcHJvY2Vzcy5hcmd2WzFdICYmIChwcm9jZXNzLmFyZ3ZbMV0uZW5kc1dpdGgoJ3NjYW4udHMnKSB8fCBwcm9jZXNzLmFyZ3ZbMV0uZW5kc1dpdGgoJ3NjYW4uY2pzJykgfHwgcHJvY2Vzcy5hcmd2WzFdLmVuZHNXaXRoKCdzY2FuLmpzJykpO1xuaWYgKGlzTWFpbikge1xuICBjb25zdCByb290ID0gcHJvY2Vzcy5hcmd2WzJdIHx8IHByb2Nlc3MuZW52Lk1VU0lDX1JPT1QgfHwgJ1o6XFxcXEFsYnVtIE11c2ljIExpYnJhcnknO1xuICBjb25zdCBvdXQgPSBwYXRoLmpvaW4ocHJvY2Vzcy5jd2QoKSwgJ3B1YmxpYycsICdsaWJyYXJ5Lmpzb24nKTtcbiAgc2NhbkxpYnJhcnkocm9vdCwgcHJvY2Vzcy5lbnYuSU5DTFVERV9DQUNIRSA9PT0gJ3RydWUnLCBvdXQsIChwKSA9PiB7XG4gICAgaWYgKHAucGhhc2UgPT09ICdzY2FubmluZycpIGNvbnNvbGUubG9nKGBbJHtwLnBlcmNlbnR9JV0gJHtwLmZvbGRlck5hbWV9YCk7XG4gIH0pLnRoZW4ociA9PiBjb25zb2xlLmxvZyhgRG9uZTogJHtyLnRvdGFsQWxidW1zfSBhbGJ1bXMsICR7ci50b3RhbFNvbmdzfSBzb25nc2ApKTtcbn1cbiJdLAogICJtYXBwaW5ncyI6ICI7QUFBb1MsU0FBUyxvQkFBb0I7QUFDalUsT0FBTyxXQUFXO0FBQ2xCLFlBQVlBLFdBQVU7QUFDdEIsWUFBWUMsU0FBUTtBQUNwQixPQUFPLFdBQVc7QUFDbEIsT0FBTyxVQUFVO0FBQ2pCLE9BQU8sY0FBYzs7O0FDSHJCLE9BQU8sUUFBUTtBQUNmLE9BQU8sVUFBVTtBQUNqQixTQUFTLGdCQUFnQjtBQUN6QixTQUFTLFlBQVk7QUFDckIsU0FBUyxpQkFBaUI7QUFDMUIsT0FBTyxXQUFXO0FBRWxCLElBQU0sY0FBYyxVQUFVLElBQUk7QUFFbEMsSUFBTSxnQkFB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S0FBSyxFQUFFLGdCQUFnQixtQkFBbUIsQ0FBQztBQUN6RCxnQkFBSSxJQUFJLEtBQUssVUFBVTtBQUFBLGNBQ3JCLFFBQVEsV0FBVztBQUFBLGNBQ25CLEtBQUssV0FBVztBQUFBLGNBQ2hCLFVBQVUsV0FBVztBQUFBLGNBQ3JCLFlBQVksV0FBVztBQUFBLFlBQ3pCLENBQUMsQ0FBQztBQUNGO0FBQUEsVUFDRjtBQUdBLGNBQUksSUFBSSxRQUFRLDJCQUEyQixJQUFJLFdBQVcsUUFBUTtBQUNoRSxnQkFBSSxPQUFPO0FBQ1gsZ0JBQUksR0FBRyxRQUFRLE9BQUssUUFBUSxDQUFDO0FBQzdCLGdCQUFJLEdBQUcsT0FBTyxNQUFNO0FBQ2xCLGtCQUFJO0FBQ0Ysc0JBQU0sRUFBRSxJQUFJLElBQUksS0FBSyxNQUFNLElBQUk7QUFDL0IsK0JBQWUsT0FBTywyQkFBMkIsVUFBVSxpQkFBaUI7QUFDNUUsb0JBQUksVUFBVSxLQUFLLEVBQUUsZ0JBQWdCLG1CQUFtQixDQUFDO0FBQ3pELG9CQUFJLElBQUksS0FBSyxVQUFVLEVBQUUsU0FBUyxNQUFNLEtBQUssV0FBVyxJQUFJLENBQUMsQ0FBQztBQUFBLGNBQ2hFLFNBQVMsS0FBVTtBQUNqQixvQkFBSSxVQUFVLEtBQUssRUFBRSxnQkFBZ0IsbUJBQW1CLENBQUM7QUFDekQsb0JBQUksSUFBSSxLQUFLLFVBQVUsRUFBRSxTQUFTLE9BQU8sT0FBTyxJQUFJLFFBQVEsQ0FBQyxDQUFDO0FBQUEsY0FDaEU7QUFBQSxZQUNGLENBQUM7QUFDRDtBQUFBLFVBQ0Y7QUFHQSxjQUFJLElBQUksUUFBUSwwQkFBMEIsSUFBSSxXQUFXLFFBQVE7QUFDL0QsMEJBQWM7QUFDZCxnQkFBSSxVQUFVLEtBQUssRUFBRSxnQkFBZ0IsbUJBQW1CLENBQUM7QUFDekQsZ0JBQUksSUFBSSxLQUFLLFVBQVUsRUFBRSxTQUFTLEtBQUssQ0FBQyxDQUFDO0FBQ3pDO0FBQUEsVUFDRjtBQUVBLGVBQUs7QUFBQSxRQUNQLENBQUM7QUFBQSxNQUNIO0FBQUEsSUFDRjtBQUFBLEVBQ0Y7QUFBQSxFQUNBLFFBQVE7QUFBQSxJQUNOLE1BQU07QUFBQSxJQUNOLElBQUksRUFBRSxPQUFPLENBQUMsTUFBTSx5QkFBeUIsRUFBRTtBQUFBLElBQy9DLE9BQU87QUFBQSxNQUNMLFFBQVE7QUFBQSxRQUNOLFFBQVE7QUFBQTtBQUFBLFFBQ1IsY0FBYztBQUFBLFFBQ2QsSUFBSTtBQUFBLFFBQ0osYUFBYTtBQUFBLE1BQ2Y7QUFBQSxJQUNGO0FBQUEsRUFDRjtBQUNGLENBQUM7IiwKICAibmFtZXMiOiBbInBhdGgiLCAiZnMiLCAiciJdCn0K
