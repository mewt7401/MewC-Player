const fs = require('fs');
const path = require('path');
const { exiftool } = require('exiftool-vendored');
const { exec } = require('child_process');
const { promisify } = require('util');
// 🌟 引入高性能图像处理库 sharp
const sharp = require('sharp');

const execPromise = promisify(exec);

// ============== 配置区域 ==============
const MUSIC_ROOT = process.env.MUSIC_ROOT || 'Z:\\Album Music Library';
const OUTPUT_JSON = path.join(__dirname, 'public', 'library.json');
const AUDIO_EXTENSIONS = ['.mp3', '.flac', '.wav', '.ogg', '.m4a', '.wma' , '.dsf' , 'alac'];

// exiftool 可执行文件的绝对路径（请根据实际位置修改）
const EXIFTOOL_PATH = '"E:\\Program Files (x86)\\MewC Player\\node_modules\\exiftool-vendored.exe\\bin\\exiftool.exe"';

// 🌟【图片压缩高级自定义配置 - 升级自适应无损比例模式】
const IMAGE_CONFIG = {
  maxEdge: 600,     // 限制长边最大为 300 像素，短边按数学比例自动缩放，绝不裁剪
  quality: 75,      // JPEG 压缩质量 (1-100)，75 是肉眼无差且体积最小的黄金平衡点
  format: 'jpeg'    // 统一输出为高兼容、高压缩比的 jpeg 格式
};
// =====================================

// 递归遍历音乐文件夹（寻找音频）
function walkDir(dir, fileList = []) {
  if (!fs.existsSync(dir)) return fileList;
  try {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      // 如果未启用 cache 扫描，跳过 __web_cache__ 目录
      const filePath = path.join(dir, file);
      if (path.basename(filePath) === '__web_cache__' && process.env.INCLUDE_CACHE !== 'true') continue;
      const stat = fs.statSync(filePath);
      if (stat.isDirectory()) {
        walkDir(filePath, fileList);
      } else {
        const ext = path.extname(file).toLowerCase();
        if (AUDIO_EXTENSIONS.includes(ext)) {
          fileList.push(filePath);
        }
      }
    }
  } catch (e) {}
  return fileList;
}

// 格式化采样率
function formatSampleRate(raw) {
  if (!raw) return undefined;
  const num = parseInt(raw, 10);
  if (isNaN(num)) return String(raw);
  return num >= 1000 ? `${(num / 1000).toFixed(1)}kHz` : `${num}Hz`;
}

// 🆕 通过命令行调用 exiftool 获取完整的元数据（尤其针对 DSF 文件中的专辑艺术家）
async function getFullMetadata(filePath) {
  try {
    // 统一路径分隔符为正斜杠，避免转义问题
    const normalizedPath = filePath.replace(/\\/g, '/');
    const command = `${EXIFTOOL_PATH} -j "${normalizedPath}"`;
    const { stdout } = await execPromise(command);
    const metadataArray = JSON.parse(stdout);
    if (metadataArray && metadataArray.length > 0) {
      return metadataArray[0];
    }
    return null;
  } catch (err) {
    console.error(`命令行获取元数据失败 ${filePath}: ${err.message}`);
    return null;
  }
}

// 🆕 从完整元数据中提取艺术家（DSF 专用回退）
function extractArtist(tags) {
  if (!tags) return '';
  return tags.Artist || tags.artist || tags.TPE1 || tags['TXXX:Artist'] || '';
}

// 🆕 从完整元数据中提取专辑艺术家（按优先级）
function extractAlbumArtist(tags) {
  if (!tags) return '';
  return tags['TXXX:AlbumArtist'] ||
         tags.TPE2 ||
         tags.Band ||
         tags.AlbumArtist ||
         tags.Albumartist ||
         tags.albumartist ||
         '';
}

async function scan() {
  console.log('🚀 开始扫描本地音乐库（模式：充分信任第一首歌曲的 AlbumArtist）...');
  const allFiles = walkDir(MUSIC_ROOT);
  
  // 按文件夹分组
  const folderMap = new Map();
  for (const file of allFiles) {
    const dir = path.dirname(file);
    if (!folderMap.has(dir)) folderMap.set(dir, []);
    folderMap.get(dir).push(file);
  }

  const albums = [];
  let playlistItemIndex = 0;

  for (const [folderPath, filePaths] of folderMap.entries()) {
    const folderName = path.basename(folderPath) || '未知专辑';
    console.log(`正在处理专辑: ${folderName}`);

    // 先对当前文件夹内的歌曲文件进行排序
    filePaths.sort((a, b) => a.localeCompare(b, undefined, {numeric: true, sensitivity: 'base'}));

    let albumName = '';
    let albumArtist = ''; 
    let coverBase64 = '';

    // 🌟【核心修复点】：智能自适应比例压缩
    const localCoverPath = path.join(folderPath, 'cover.jpg');
    if (fs.existsSync(localCoverPath)) {
      try {
        const rawBuffer = fs.readFileSync(localCoverPath);
        
        // 🔮 运行 sharp 魔法：限制长边最大 300px，利用 inside 模式自动保持原图物理比例
        const compressedBuffer = await sharp(rawBuffer)
          .resize({
            width: IMAGE_CONFIG.maxEdge,
            height: IMAGE_CONFIG.maxEdge,
            fit: 'inside',     // 👈 关键点：保持宽高比，使图完全进入 300x300 框内而不被裁剪
            withoutEnlargement: true // 如果原图本身就小于 300px，则不强行放大拉伸
          })
          .toFormat(IMAGE_CONFIG.format, { quality: IMAGE_CONFIG.quality })
          .toBuffer(); 

        // 输出完全符合物理长宽比例、且体积暴跌的 Base64
        coverBase64 = `data:image/jpeg;base64,${compressedBuffer.toString('base64')}`;
      } catch (err) {
        console.error(`❌ 压缩专辑封面失败: ${folderName}, 原因:`, err.message);
      }
    }

    // 充分信任第一首歌，直接专门提取全专元数据
    if (filePaths.length > 0) {
      try {
        const leadTags = await exiftool.read(filePaths[0]);
        // 兼容 exiftool 读取到的大写 AlbumArtist 和小写 albumartist
        albumArtist = leadTags.AlbumArtist || leadTags.Albumartist || leadTags.albumartist || '';
        albumName = leadTags.Album || leadTags.album || '';

        // 🆕 如果常规方式没有取到专辑艺术家（例如 DSF 文件），则通过命令行补充获取
        if (!albumArtist || !albumName) {
          const fullTags = await getFullMetadata(filePaths[0]);
          if (!albumArtist) {
            const extracted = extractAlbumArtist(fullTags);
            if (extracted) { albumArtist = extracted; console.log(`  ✅ 通过命令行补充获取到专辑艺术家: ${albumArtist}`); }
          }
          if (!albumName) {
            albumName = fullTags?.Album || fullTags?.album || '';
            if (albumName) console.log(`  ✅ 通过命令行补充获取到专辑名: ${albumName}`);
          }
        }
      } catch (err) {
        console.error(`读取第一首歌曲元数据失败: ${filePaths[0]}`, err.message);
      }
    }

    if (!albumName) albumName = folderName;
    if (!albumArtist) albumArtist = '未知艺术家';

    const songs = [];

    // 解析歌曲文本元数据
    for (const filePath of filePaths) {
      try {
        let tags = await exiftool.read(filePath);

        let title = tags.Title || tags.title || '';
        let artist = tags.Artist || tags.artist || '';

        // 🆕 DSF 回退：库读不到则用命令行 exiftool 强制提取
        if (!artist || !title) {
          const full = await getFullMetadata(filePath);
          if (full) {
            if (!title) title = full.Title || full.title || '';
            if (!artist) artist = extractArtist(full) || '';
          }
        }
        if (!title) title = path.basename(filePath, path.extname(filePath));
        if (!artist) artist = '未知艺术家';

        let duration = undefined;
        const rawDuration = tags.Duration || tags.DurationSong || tags.duration;
        if (rawDuration) {
          duration = typeof rawDuration === 'number' ? Math.round(rawDuration) : Math.round(parseFloat(rawDuration));
        }

        let trackNumber = undefined;
        const rawTrack = tags.Track || tags.TrackNumber || tags.track || tags.tracknumber;
        if (rawTrack) {
          const trackStr = String(rawTrack).split('/')[0];
          const trackNum = parseInt(trackStr, 10);
          if (!isNaN(trackNum)) trackNumber = trackNum;
        }

        const genre = tags.Genre || tags.genre || undefined;
        const yearRaw = tags.Year || tags.year || tags.Date || tags.date || tags.DateTimeOriginal || tags.ReleaseDate || undefined;
        const year = yearRaw ? String(yearRaw).substring(0, 4) : undefined;
        const sampleRate = formatSampleRate(tags.SampleRate || tags.samplerate);
        const bitsPerSample = tags.BitsPerSample || tags.bitsPerSample || undefined;
        const comment = tags.Comment || tags.comment || tags.Description || tags.Copyright || undefined;

        songs.push({
          title: String(title).trim(),
          index: playlistItemIndex++,
          playlistId: '__local_scan__', 
          duration: duration,
          trackNumber: trackNumber,
          artist: String(artist).trim(),
          filePath: filePath,
          genre,
          year,
          sampleRate,
          bitsPerSample,
          comment: comment ? String(comment).trim() : undefined
        });
      } catch (err) {
        console.error(`解析元数据失败: ${filePath}`, err.message);
      }
    }

    songs.sort((a, b) => (a.trackNumber || 0) - (b.trackNumber || 0));
    const leadSong = songs[0] || {};

    albums.push({
      id: folderPath,
      albumName: albumName,
      albumArtist: String(albumArtist).trim(), 
      coverBase64: coverBase64, 
      songs: songs,
      genre: leadSong.genre,
      year: leadSong.year,
      sampleRate: leadSong.sampleRate,
      bitsPerSample: leadSong.bitsPerSample,
      comment: leadSong.comment
    });
  }

  // 确保输出目录存在
  const outputDir = path.dirname(OUTPUT_JSON);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // 写入外部存储服务
  fs.writeFileSync(OUTPUT_JSON, JSON.stringify(albums, null, 2));
  console.log(`\n====================================`);
  console.log(`🎉 修复版扫描完成！高阶元数据已成功写入: ${OUTPUT_JSON}`);
  console.log(`====================================\n`);
  
  await exiftool.end();
}

scan();