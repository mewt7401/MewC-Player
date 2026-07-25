const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { promisify } = require('util');

const execPromise = promisify(exec);

// ============== 核心配置区域 ==============
const MUSIC_ROOT = 'Z:\\Album Music Library';               // 音乐库根目录
// 注意：扩展名必须包含点号，原代码中的 'alac' 已修正为 '.alac'
const AUDIO_EXTENSIONS = ['.mp3', '.flac', '.wav', '.ogg', '.m4a', '.wma', '.dsf', '.alac'];
// exiftool 可执行文件的完整路径（请根据实际安装位置修改）
const EXIFTOOL_PATH = '"E:\\Program Files (x86)\\MewC Player\\node_modules\\exiftool-vendored.exe\\bin\\exiftool.exe"';
// =========================================

// 递归找出所有包含音频文件的文件夹
function findMusicFolders(dir, folderMap = new Map()) {
  if (!fs.existsSync(dir)) return folderMap;
  const files = fs.readdirSync(dir);
  
  for (const file of files) {
    const filePath = path.join(dir, file);
    try {
      const stat = fs.statSync(filePath);
      if (stat.isDirectory()) {
        findMusicFolders(filePath, folderMap);
      } else {
        const ext = path.extname(file).toLowerCase();
        if (AUDIO_EXTENSIONS.includes(ext)) {
          if (!folderMap.has(dir)) {
            folderMap.set(dir, []);
          }
          folderMap.get(dir).push(filePath);
        }
      }
    } catch (e) {
      // 忽略权限等错误
    }
  }
  return folderMap;
}

async function run() {
  console.log(`正在深度检索音乐库: ${MUSIC_ROOT}...`);
  const folderMap = findMusicFolders(MUSIC_ROOT);
  console.log(`共找到 ${folderMap.size} 个专辑文件夹。开始提取封面...\n`);

  let successCount = 0;
  let skipCount = 0;
  let noEmbeddedCount = 0;

  for (const [folderPath, filePaths] of folderMap.entries()) {
    const folderName = path.basename(folderPath);
    if (filePaths.length === 0) continue;

    const firstSongPath = filePaths[0];
    const finalCoverPath = path.join(folderPath, 'cover.jpg');

    // 如果已经存在 cover.jpg，跳过该文件夹
    if (fs.existsSync(finalCoverPath)) {
      console.log(`  [现有] 专辑【${folderName}】已存在 cover.jpg，跳过。`);
      skipCount++;
      continue;
    }

    // 调用 exiftool 命令行提取封面
    try {
      // 构造命令：-b 输出二进制，-Picture 提取图片，重定向到 cover.jpg
      // 注意：路径中的反斜杠在 Windows 下可以正常工作，双引号包裹防止空格问题
      const command = `${EXIFTOOL_PATH} -b -Picture "${firstSongPath}" > "${finalCoverPath}"`;
      await execPromise(command);

      // 验证生成的封面文件是否存在且不为空
      if (fs.existsSync(finalCoverPath) && fs.statSync(finalCoverPath).size > 0) {
        console.log(`\x1b[32m  [生成]\x1b[0m 专辑【${folderName}】成功提取封面`);
        successCount++;
      } else {
        console.log(`  [无封面] 专辑【${folderName}】音频本身无内嵌封面`);
        noEmbeddedCount++;
        // 如果文件存在但大小为0，删除空文件
        if (fs.existsSync(finalCoverPath)) {
          fs.unlinkSync(finalCoverPath);
        }
      }
    } catch (err) {
      // 执行出错（例如 exiftool 找不到或命令失败）
      console.error(`  [失败] 处理【${folderName}】时出错: ${err.message}`);
      noEmbeddedCount++;
    }
  }

  console.log(`\n====================================`);
  console.log(`🎉 操作完成！`);
  console.log(`✨ 成功生成 cover.jpg: ${successCount} 个专辑`);
  console.log(`⏭️ 已跳过 (cover.jpg 已存在): ${skipCount} 个专辑`);
  console.log(`⚠️ 无内嵌封面或提取失败: ${noEmbeddedCount} 个专辑`);
  console.log(`====================================\n`);
}

run();