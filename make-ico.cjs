// make-ico.cjs — 从任意 PNG 生成多分辨率 ICO 文件
const sharp = require('sharp');
const fs    = require('fs');

const src  = process.argv[2] || 'public/favicon (2).png';
const dest = process.argv[3] || 'public/favicon.ico';

const SIZES = [16, 32, 48, 256]; // Windows 快捷方式需要的分辨率

async function main() {
  const source = sharp(src);
  const meta   = await source.metadata();
  console.log(`Source: ${meta.width}x${meta.height}`);

  // 生成各尺寸 PNG 缓冲
  const pngs = [];
  for (const size of SIZES) {
    const buf = await sharp(src).resize(size, size, { fit: 'contain', background: { r:0,g:0,b:0,alpha:0} }).png().toBuffer();
    pngs.push({ size, buf });
    console.log(`  ${size}x${size}: ${buf.length} bytes`);
  }

  // 组装 ICO 头部
  const count    = pngs.length;
  const headerSz = 6;
  const dirSz    = 16 * count;
  let   offset   = headerSz + dirSz; // PNG 数据起始位置

  const dirs     = [];
  const chunks   = [];

  for (const p of pngs) {
    const w = p.size >= 256 ? 0 : p.size; // 256 在 ICO 格式中编码为 0
    dirs.push(Buffer.from([
      w, w,        // width, height
      0,           // palette
      0,           // reserved
      1, 0,        // planes (1)
      32, 0,       // bpp (32)
      p.buf.length & 0xff,
      (p.buf.length >> 8) & 0xff,
      (p.buf.length >> 16) & 0xff,
      (p.buf.length >> 24) & 0xff,
      offset & 0xff,
      (offset >> 8) & 0xff,
      (offset >> 16) & 0xff,
      (offset >> 24) & 0xff,
    ]));
    chunks.push(p.buf);
    offset += p.buf.length;
  }

  // 写文件
  const header = Buffer.from([0,0, 1,0,  count & 0xff, (count >> 8) & 0xff]);
  const out = Buffer.concat([header, ...dirs, ...chunks]);
  fs.writeFileSync(dest, out);

  // 复制到根目录
  const rootDest = dest.includes('public') ? 'favicon.ico' : dest;
  if (rootDest !== dest) fs.copyFileSync(dest, rootDest);

  console.log(`\n${dest}: ${out.length} bytes (${count} resolutions)`);
  console.log(`${rootDest}: synced`);
}

main().catch(e => { console.error(e); process.exit(1); });
