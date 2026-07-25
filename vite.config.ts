import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import * as path from 'path';
import * as fs from 'fs';
import https from 'https';
import http from 'http';
import chokidar from 'chokidar';
import { scanLibrary, scanSingleAlbum, walkDir, type ScanProgress } from './src/server/scan';

// 全局扫描状态（供 /api/scan-progress 轮询）
let _scanState: { scanning: boolean; progress: ScanProgress } = { scanning: false, progress: { phase: 'done', current: 0, total: 0, percent: 0 } };

// ── 自动监听状态 ──
let _autoWatch = {
  active: false,
  dir: '',
  scanning: false,
  lastResult: null as { timestamp: number; albums: number; songs: number } | null,
};
let _autoWatchWatcher: chokidar.FSWatcher | null = null;
let _debounceTimer: ReturnType<typeof setTimeout> | null = null;
let _wsServer: any = null;

async function runAutoPipeline(dir: string, mewcDir: string, libraryJsonPath: string) {
  if (_autoWatch.scanning) return;
  _autoWatch.scanning = true;
  console.log(`\n====== [自动监听] 检测到变化，启动流水线 ======`);
  // Step 1: 封面提取
  try {
    const { execSync } = await import('child_process');
    execSync(`node "${mewcDir}\\fix-covers.cjs"`, { cwd: mewcDir, stdio: 'pipe' });
    console.log('[自动监听] ✅ fix-covers 完成');
  } catch (err: any) {
    console.log('[自动监听] ⚠️ fix-covers:', err.message);
  }
  // Step 2: 增量扫描（仅新文件夹）
  try {
    const added = await incrementalScan(dir, libraryJsonPath);
    const existing = JSON.parse(fs.readFileSync(libraryJsonPath, 'utf-8'));
    _autoWatch.lastResult = { timestamp: Date.now(), albums: existing.length, songs: existing.reduce((n: number, a: any) => n + (a.songs?.length || 0), 0) };
    console.log(`====== [自动监听] 增量扫描完成: +${added} 张新专辑 ======`);
    // 通过 Vite WebSocket 推送刷新通知到前端
    if (_wsServer) {
      _wsServer.send('auto-scan:done');
    }
  } catch (err: any) {
    console.error('[自动监听] ❌ 扫描失败:', err.message);
  }
  _autoWatch.scanning = false;
}

/** 增量扫描：仅扫描 library.json 中不存在的新专辑文件夹，追加写入 */
async function incrementalScan(musicDir: string, libraryJsonPath: string): Promise<number> {
  let existing: any[] = [];
  try { existing = JSON.parse(fs.readFileSync(libraryJsonPath, 'utf-8')); } catch {}
  const existingIds = new Set(existing.map((a: any) => a.id));

  const allFiles = walkDir(musicDir, true);
  const folderMap = new Map<string, string[]>();
  for (const f of allFiles) {
    const d = path.dirname(f);
    if (!folderMap.has(d)) folderMap.set(d, []);
    folderMap.get(d)!.push(f);
  }

  const newFolders = [...folderMap.entries()].filter(([fp]) => !existingIds.has(fp));
  if (newFolders.length === 0) { console.log('[增量扫描] 无新专辑'); return 0; }

  console.log(`[增量扫描] 发现 ${newFolders.length} 个新专辑`);

  let nextIdx = 0;
  for (const a of existing) {
    for (const s of a.songs || []) {
      if (typeof s.index === 'number' && s.index >= nextIdx) nextIdx = s.index + 1;
    }
  }

  for (const [folderPath, filePaths] of newFolders) {
    const name = path.basename(folderPath);
    console.log(`[增量扫描] 🎵 ${name}`);
    const { album, songCount } = await scanSingleAlbum(folderPath, filePaths, nextIdx);
    existing.push(album);
    nextIdx += songCount;
  }

  fs.writeFileSync(libraryJsonPath, JSON.stringify(existing, null, 2));
  console.log(`[增量扫描] ✅ 已追加 ${newFolders.length} 张专辑`);
  return newFolders.length;
}

function startAutoWatch(dir: string, mewcDir: string, libraryJsonPath: string) {
  stopAutoWatch();
  _autoWatch.active = true;
  _autoWatch.dir = dir;
  console.log(`[自动监听] ▶ 启动 chokidar (目录: ${dir})`);

  _autoWatchWatcher = chokidar.watch(dir, {
    ignored: /(^|[\/\\])\./,        // 忽略点文件
    persistent: true,
    ignoreInitial: true,             // 不触发已有文件的事件
    usePolling: true,                // stat 轮询 — 兼容网络驱动器 Z:\
    interval: 5000,                  // 每 5 秒检查一次目录变化
  });

  _autoWatchWatcher.on('ready', () => {
    console.log('[自动监听] ✅ chokidar 就绪，正在监听文件变化');
  });

  _autoWatchWatcher.on('error', (err: any) => {
    console.error('[自动监听] ❌ chokidar 错误:', err.message || err);
  });

  const schedule = (event: string, p: string) => {
    console.log(`[自动监听] 🔔 ${event}: ${p}`);
    if (_autoWatch.scanning) return;
    if (_debounceTimer) clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => {
      runAutoPipeline(dir, mewcDir, libraryJsonPath);
    }, 5000);
  };

  _autoWatchWatcher.on('add',       (p: string) => schedule('add', p));
  _autoWatchWatcher.on('change',    (p: string) => schedule('change', p));
  _autoWatchWatcher.on('unlink',    (p: string) => schedule('unlink', p));
  _autoWatchWatcher.on('addDir',    (p: string) => schedule('addDir', p));
  _autoWatchWatcher.on('unlinkDir', (p: string) => schedule('unlinkDir', p));
}

function stopAutoWatch() {
  if (_autoWatchWatcher) { _autoWatchWatcher.close(); _autoWatchWatcher = null; }
  if (_debounceTimer) { clearTimeout(_debounceTimer); _debounceTimer = null; }
  _autoWatch.active = false;
  _autoWatch.scanning = false;
}

export default defineConfig({
  plugins: [
    react(),
    // 🌟 本地工具调度插件：拦截 /local-scan 和 /local-fix-covers
    {
      name: 'vite-plugin-local-tools',
      configureServer(server) {
        _wsServer = server.ws;  // 捕获 Vite WebSocket 实例，供自动监听推送

        // ── 启动时增量扫描 + 自动监听 ──
        const DEFAULT_MUSIC_DIR = 'Z:\\Album Music Library';
        const MEWC_DIR = `E:\\Program Files (x86)\\MewC Player`;
        const LIBRARY_JSON_PATH = `${MEWC_DIR}\\public\\library.json`;
        incrementalScan(DEFAULT_MUSIC_DIR, LIBRARY_JSON_PATH).then(added => {
          console.log(`[启动] 增量扫描: +${added} 张新专辑`);
          startAutoWatch(DEFAULT_MUSIC_DIR, MEWC_DIR, LIBRARY_JSON_PATH);
        });

        server.middlewares.use((req, res, next) => {

          // ── /api/scan-progress：轮询扫描进度 ──
          if (req.url === '/api/scan-progress') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ scanning: _scanState.scanning, progress: _scanState.progress }));
            return;
          }

          // ── /local-scan：直接调用 scanLibrary 模块（无 child_process） ──
          if (req.url?.startsWith('/local-scan')) {
            const u = new URL(req.url, 'http://localhost');
            const includeCache = u.searchParams.get('includeCache') === 'true';
            const musicDir = u.searchParams.get('dir') || 'Z:\\Album Music Library';
            console.log(`\n====== [Vite 后台] 开始扫描 (dir=${musicDir}, includeCache=${includeCache}) ======`);

            _scanState = { scanning: true, progress: { phase: 'walking', current: 0, total: 0, percent: 0 } };

            scanLibrary(decodeURIComponent(musicDir), includeCache, LIBRARY_JSON_PATH, (p) => {
              _scanState.progress = p;
            }).then(r => {
              _scanState = { scanning: false, progress: { phase: 'done', current: r.totalAlbums, total: r.totalAlbums, percent: 100 } };
              console.log(`====== [Vite 后台] 扫描完成: ${r.totalAlbums} 专辑, ${r.totalSongs} 首 ======`);
              // 自动启动文件监听
              startAutoWatch(decodeURIComponent(musicDir), MEWC_DIR, LIBRARY_JSON_PATH);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, message: '扫描完成', albums: r.albums, autoWatchStarted: true }));
            }).catch((err: any) => {
              _scanState = { scanning: false, progress: { phase: 'done', current: 0, total: 0, percent: 0 } };
              console.error('[Vite 后台] 扫描失败:', err);
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: err.message }));
            });

            return;
          }

          // ── /local-fix-covers：封面修复（仍可用 node fix-covers.cjs 命令行） ──
          if (req.url?.startsWith('/local-fix-covers')) {
            import('child_process').then(({ execSync }) => {
              try {
                execSync(`node "${MEWC_DIR}\\fix-covers.cjs"`, { cwd: MEWC_DIR, stdio: 'inherit' });
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, message: '封面修复完成' }));
              } catch (err: any) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
              }
            });
            return;
          }

          // ── /api/web-cache-info：查看缓存信息 ──
          if (req.url === '/api/web-cache-info') {
            const cacheDir = `Z:\\Album Music Library\\__web_cache__`;
            let count = 0; let size = 0;
            if (fs.existsSync(cacheDir)) {
              const files = fs.readdirSync(cacheDir);
              count = files.length;
              size = files.reduce((s, f) => s + fs.statSync(path.join(cacheDir, f)).size, 0);
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ count, size: `${(size / 1024 / 1024).toFixed(1)} MB` }));
            return;
          }

          // ── /api/clear-web-cache：清空 __web_cache__（跳过被播放器占用的文件） ──
          if (req.url === '/api/clear-web-cache' && req.method === 'POST') {
            const cacheDir = `Z:\\Album Music Library\\__web_cache__`;
            let count = 0; let skipped = 0;
            if (fs.existsSync(cacheDir)) {
              const files = fs.readdirSync(cacheDir);
              for (const f of files) {
                try { fs.unlinkSync(path.join(cacheDir, f)); count++; }
                catch (_) { skipped++; }
              }
            }
            const msg = skipped > 0 ? `已清除 ${count} 个文件，${skipped} 个被占用（请先停止播放）` : `已清除 ${count} 个文件`;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, count, skipped, message: msg }));
            return;
          }

          // ── /api/web-cover：根据 artist+album+title 查找缓存封面 JPG → base64 ──
          if (req.url?.startsWith('/api/web-cover')) {
            const u = new URL(req.url, 'http://localhost');
            const artist = (u.searchParams.get('artist') || '').toLowerCase().trim().replace(/[\/\\]/g, '_');
            const title = (u.searchParams.get('title') || '').toLowerCase().trim();
            const album = (u.searchParams.get('album') || '').toLowerCase().trim().replace(/[\/\\]/g, '_');
            const cacheDir = `Z:\\Album Music Library\\__web_cache__`;
            let found = '';
            if (fs.existsSync(cacheDir)) {
              const pickNewest = (files: string[]) => {
                let best = ''; let bestTs = 0;
                for (const f of files) {
                  const ts = parseInt(f.split('_')[0], 10) || 0;
                  if (ts > bestTs) { bestTs = ts; best = f; }
                }
                return best;
              };
              const exact: string[] = [];       // artist + album
              const albumOnly: string[] = [];    // album only（最可靠的回退）
              const artistTitle: string[] = [];  // artist + title（旧格式）
              const titleOnly: string[] = [];
              for (const f of fs.readdirSync(cacheDir)) {
                if (!f.endsWith('.jpg')) continue;
                const base = f.replace('.jpg', '').toLowerCase();
                if (album && base.includes(artist) && base.includes(album)) exact.push(f);
                else if (album && base.includes(album)) albumOnly.push(f);
                else if (base.includes(title) && base.includes(artist)) artistTitle.push(f);
                else if (base.includes(title)) titleOnly.push(f);
              }
              found = pickNewest(exact) || pickNewest(albumOnly) || pickNewest(artistTitle) || pickNewest(titleOnly);
            }
            if (found) {
              const buf = fs.readFileSync(path.join(cacheDir, found));
              const b64 = `data:image/jpeg;base64,${buf.toString('base64')}`;
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ cover: b64 }));
            } else {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ cover: '' }));
            }
            return;
          }

          // ── /temp-songs/*：静态服务下载的歌曲文件（音乐库缓存目录） ──
          if (req.url?.startsWith('/temp-songs/')) {
            const tmpDir = `Z:\\Album Music Library\\__web_cache__`;
            const filePath = path.join(tmpDir, path.basename(req.url));
            if (fs.existsSync(filePath)) {
              const stat = fs.statSync(filePath);
              res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': stat.size });
              fs.createReadStream(filePath).pipe(res);
            } else {
              res.writeHead(404); res.end();
            }
            return;
          }

          // ── /api/download-song：下载歌曲 + 写 ID3 元数据 + 临时管理 ──
          if (req.url === '/api/download-song' && req.method === 'POST') {
            let body = '';
            req.on('data', c => body += c);
            req.on('end', async () => {
              try {
                const { url, metadata } = JSON.parse(body);
                const LIB_ROOT = `Z:\\Album Music Library`;
                const tmpDir = path.join(LIB_ROOT, '__web_cache__');
                if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

                // 管理缓存（最多 10 首）
                const files = fs.readdirSync(tmpDir).filter(f => /\.(flac)$/.test(f)).map(f => path.join(tmpDir, f));
                while (files.length >= 10) { const oldest = files.sort((a,b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs)[0]; fs.unlinkSync(oldest); files.splice(files.indexOf(oldest), 1); }

                // 文件名：歌曲用 artist-title，封面用 artist-album（同专辑复用）
                const safeArtist = (metadata.artist || 'unknown').replace(/[<>:"/\\|?*]/g, '_');
                const safeTitle = (metadata.title || 'unknown').replace(/[<>:"/\\|?*]/g, '_');
                const safeAlbum = (metadata.album || '').replace(/[<>:"/\\|?*]/g, '_');
                const ts = Date.now();
                const songBase = `${safeArtist} - ${safeTitle}`;
                const coverBase = safeAlbum ? `${safeArtist} - ${safeAlbum}` : safeArtist;
                const mp3Path = path.join(tmpDir, `${ts}_raw.mp3`);
                const flacPath = path.join(tmpDir, `${ts}_${songBase}.flac`);
                // 先查是否已有同专辑封面，有则复用，无则下载
                let coverFinalPath = '';
                const existingCovers = fs.readdirSync(tmpDir).filter(f => f.endsWith('.jpg'));
                const albumCover = existingCovers.find(f => {
                  const base = f.replace(/^\d+_/, '').replace('.jpg', '').toLowerCase();
                  return base === coverBase.toLowerCase();
                });
                if (albumCover) {
                  coverFinalPath = path.join(tmpDir, albumCover);
                  console.log(`[Vite] ♻ 复用已有封面: ${albumCover}`);
                } else {
                  coverFinalPath = path.join(tmpDir, `${ts}_${coverBase}.jpg`);
                }

                // Step 1: 下载 MP3
                const ws = fs.createWriteStream(mp3Path);
                await new Promise<void>((resolve, reject) => {
                  const proto = url.startsWith('https') ? https : http;
                  proto.get(url, { headers: { Referer: 'https://music.163.com' } }, (r: any) => {
                    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
                      const proto2 = r.headers.location.startsWith('https') ? https : http;
                      proto2.get(r.headers.location, { headers: { Referer: 'https://music.163.com' } }, (rr: any) => rr.pipe(ws)).on('error', reject);
                      return;
                    }
                    r.pipe(ws);
                    ws.on('finish', resolve);
                  }).on('error', reject);
                });
                console.log(`[Vite] 📥 MP3 下载完成`);

                // Step 2: 下载封面（已存在则跳过）
                let coverPath = albumCover ? coverFinalPath : '';
                if (!coverPath && metadata.coverUrl) {
                  try {
                    coverPath = coverFinalPath;
                    const cws = fs.createWriteStream(coverPath);
                    await new Promise<void>((resolve, rej) => {
                      const proto = metadata.coverUrl.startsWith('https') ? https : http;
                      proto.get(metadata.coverUrl, (r: any) => {
                        r.pipe(cws);
                        cws.on('finish', resolve);
                      }).on('error', rej);
                    });
                  } catch { coverPath = ''; }
                }

                // Step 3: ffmpeg 转换 MP3 → FLAC + 写入元数据
                const { createRequire } = await import('module');
                const _require = createRequire(import.meta.url);
                const ffmpegPath = _require('@ffmpeg-installer/ffmpeg').path;
                const { spawnSync } = await import('child_process');
                const args = ['-y', '-i', mp3Path];
                if (coverPath) args.push('-i', coverPath, '-map', '0:a', '-map', '1:v', '-disposition:v', 'attached_pic');
                args.push('-c:a', 'flac');
                if (metadata.title) args.push('-metadata', `title=${metadata.title}`);
                if (metadata.artist) args.push('-metadata', `artist=${metadata.artist}`);
                if (metadata.albumArtist) args.push('-metadata', `album_artist=${metadata.albumArtist}`);
                if (metadata.album) args.push('-metadata', `album=${metadata.album}`);
                args.push(flacPath);
                console.log(`[Vite] 🔄 转换 FLAC...`);
                const r = spawnSync(ffmpegPath, args, { stdio: 'pipe' });
                if (r.status !== 0) throw new Error(r.stderr.toString());
                console.log(`[Vite] ✅ FLAC 转换完成: ${path.basename(flacPath)}`);

                // 清理原始 MP3（封面 JPG 保留，与 FLAC 同名）
                try { fs.unlinkSync(mp3Path); } catch {}
                console.log(`[Vite] 🖼 封面已保留: ${path.basename(coverPath || '')}`);

                const serveUrl = `/temp-songs/${path.basename(flacPath)}`;
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, filePath: flacPath, serveUrl, title: metadata.title }));
              } catch (e: any) {
                console.error('[Vite] ❌ 下载失败:', e.message);
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: e.message }));
              }
            });
            return;
          }

          // ── /api/auto-scan-status：前端轮询自动监听状态 ──
          if (req.url === '/api/auto-scan-status') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              active: _autoWatch.active,
              dir: _autoWatch.dir,
              scanning: _autoWatch.scanning,
              lastResult: _autoWatch.lastResult,
            }));
            return;
          }

          // ── /api/start-auto-watch：前端启动自动监听 ──
          if (req.url === '/api/start-auto-watch' && req.method === 'POST') {
            let body = '';
            req.on('data', c => body += c);
            req.on('end', () => {
              try {
                const { dir } = JSON.parse(body);
                startAutoWatch(dir || 'Z:\\Album Music Library', MEWC_DIR, LIBRARY_JSON_PATH);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, dir: _autoWatch.dir }));
              } catch (err: any) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
              }
            });
            return;
          }

          // ── /api/stop-auto-watch：前端停止自动监听 ──
          if (req.url === '/api/stop-auto-watch' && req.method === 'POST') {
            stopAutoWatch();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true }));
            return;
          }

          next();
        });
      },
    }
  ],
  server: {
    port: 5678,
    strictPort: true,
    fs: { allow: ['..', 'Z:\\Album Music Library'] },
    proxy: {
      '/api': {
        target: 'http://localhost:8880', // 📡 100% 完美保留你的原版 Beefweb 代理，不改动半分
        changeOrigin: true,
        ws: true,
        autoRewrite: true,
      },
      // 🎬 Bilibili API 代理 — 解决 CORS + Referer 校验
      '/bl-api': {
        target: 'https://api.bilibili.com',
        changeOrigin: true,
        secure: false,
        rewrite: (path) => path.replace(/^\/bl-api/, ''),
        configure(proxy) {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('Referer', 'https://www.bilibili.com');
            proxyReq.setHeader('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');
          });
        },
      },
    }
  }
});