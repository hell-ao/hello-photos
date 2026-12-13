/* ============================================================
 * scan.js —— 自动扫描 images 目录并生成 js/data.js
 *
 * 目录约定：
 *   images/<城市>/<区域>/照片.jpg|视频.mp4
 *   images/<城市>/<区域>/说明.txt  （每组卡片的标题 / 标签 / 地图链接）
 *
 * txt 写法（同一区域可写多组，按“第N组”区分；UTF-8 编码）：
 *   第一组：外滩夜景 · 江风与灯
 *   第一组：生活、暖色、江景！、复古、
 *   第二组：午后咖啡馆窗边
 *   第二组：生活、暖色、复古
 *   百度地图地址：https://map.baidu.com/poi/....
 *
 * 照片归组：文件名前缀数字对应组序号，如
 *   1.hf_0110.jpg → 第 1 组；2.hf_0142.jpg → 第 2 组；无前缀默认第 1 组。
 *
 * 标签规则：
 *   普通标签（生活、暖色…）→ 卡片上的小标签 chips，进“特点”筛选；
 *   带感叹号的标签（江景！）→ 去掉感叹号，进顶部类型 Tab cats。
 *
 * 用法：在 album 根目录执行  node tools/scan.js
 * 注意：txt 请用 UTF-8 编码保存（记事本“另存为”时编码选 UTF-8）。
 * ============================================================ */

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const IMAGES_DIR = path.join(ROOT, "images");
const DATA_FILE = path.join(ROOT, "js", "data.js");

/* 客服文案：首次生成时写入；重跑脚本会保留 data.js 里已有的 SERVICE，不会覆盖 */
const DEFAULT_SERVICE = {
  desc: "这里写客服说明文字",
  wechat: "your-wechat",
  phone: "138-0000-0000"
};

/* 进入相册的默认密码；重跑脚本会保留已有密码 */
const DEFAULT_PASSWORD = "123456";

const IMG_EXT = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
const VIDEO_EXT = [".mp4", ".mov", ".webm", ".m4v"];
let codeSeq = 101; // 卡片编号起始号，可按需修改

/* ---------- 读取并保留已有 SERVICE ---------- */
function loadExistingService() {
  try {
    if (!fs.existsSync(DATA_FILE)) return DEFAULT_SERVICE;
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const m = raw.match(/window\.SERVICE\s*=\s*(\{[\s\S]*?\});/);
    if (m) {
      // eslint-disable-next-line no-eval
      return Object.assign({}, DEFAULT_SERVICE, eval("(" + m[1] + ")"));
    }
  } catch (e) {
    console.warn("读取已有 SERVICE 失败，使用默认值：", e.message);
  }
  return DEFAULT_SERVICE;
}

/* ---------- 读取并保留已有密码 ---------- */
function loadExistingPassword() {
  try {
    if (!fs.existsSync(DATA_FILE)) return DEFAULT_PASSWORD;
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    const m = raw.match(/window\.PASSWORD\s*=\s*["']([^"']*)["']/);
    if (m) return m[1];
  } catch (e) {
    console.warn("读取已有密码失败，使用默认值：", e.message);
  }
  return DEFAULT_PASSWORD;
}

/* 中文数字 → 序号（支持 一~十） */
const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function toIndex(token) {
  if (/^\d+$/.test(token)) return parseInt(token, 10);
  return CN_NUM[token] || 1;
}

function uniq(arr) { return [...new Set(arr)]; }

/* 标签分流：带 ！/! → cats（去掉感叹号），其余 → chips */
function splitFeats(feats) {
  const chips = [], cats = [];
  (feats || []).forEach(function (raw) {
    const tag = (raw || "").trim();
    if (!tag) return;
    if (/[！!]$/.test(tag)) {
      cats.push(tag.replace(/[！!]$/g, "").trim());
    } else {
      chips.push(tag);
    }
  });
  return { chips: uniq(chips), cats: uniq(cats) };
}

/* ---------- 解析单个 txt ---------- */
function parseTxt(text) {
  const groups = {}; // index -> { title, feats: [] }
  let map = "";

  text.split(/\r?\n/).forEach(function (line) {
    line = line.trim();
    if (!line) return;

    const mapM = line.match(/百度地图地址[：:]\s*(\S+)/);
    if (mapM) { map = mapM[1]; return; }

    const gm = line.match(/^第\s*([0-9]+|[一二三四五六七八九十]+)\s*组[：:]\s*(.+)$/);
    if (!gm) return;
    const idx = toIndex(gm[1]) - 1;
    const content = gm[2].trim();
    if (!groups[idx]) groups[idx] = { title: "", feats: [] };

    // 含顿号 / 逗号 → 标签行；否则 → 标题行
    if (/[、,，]/.test(content)) {
      const feats = content.split(/[、,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
      groups[idx].feats = groups[idx].feats.concat(feats);
    } else {
      groups[idx].title = content;
    }
  });

  return { groups, map };
}

/* ---------- 扫描图片 ---------- */
function scanImages() {
  const result = [];
  if (!fs.existsSync(IMAGES_DIR)) return result;

  const cities = fs.readdirSync(IMAGES_DIR, { withFileTypes: true })
    .filter(function (d) { return d.isDirectory(); }).map(function (d) { return d.name; });

  cities.forEach(function (city) {
    const cityDir = path.join(IMAGES_DIR, city);
    const districts = fs.readdirSync(cityDir, { withFileTypes: true })
      .filter(function (d) { return d.isDirectory(); }).map(function (d) { return d.name; });

    districts.forEach(function (district) {
      const distDir = path.join(cityDir, district);
      const files = fs.readdirSync(distDir);

      // 解析 txt（可能多个，合并）
      let groups = {}, map = "";
      files.filter(function (f) { return f.toLowerCase().endsWith(".txt"); }).forEach(function (f) {
        const text = fs.readFileSync(path.join(distDir, f), "utf8");
        const parsed = parseTxt(text);
        Object.keys(parsed.groups).forEach(function (k) {
          groups[k] = Object.assign(groups[k] || {}, parsed.groups[k]);
        });
        if (parsed.map) map = parsed.map;
      });

      // 收集图片 / 视频，按前缀归组
      const mediaByIndex = {};
      files
        .filter(function (f) {
          const ext = path.extname(f).toLowerCase();
          return IMG_EXT.includes(ext) || VIDEO_EXT.includes(ext);
        })
        .sort(function (a, b) { return a.localeCompare(b, "zh-CN"); })
        .forEach(function (f) {
          const ext = path.extname(f).toLowerCase();
          const type = VIDEO_EXT.includes(ext) ? "video" : "img";
          const prefix = f.match(/^(\d+)\./);
          const idx = prefix ? parseInt(prefix[1], 10) - 1 : 0;
          (mediaByIndex[idx] = mediaByIndex[idx] || []).push({ type: type, src: `./images/${city}/${district}/${f}` });
        });

      // 该区域下实际出现的组序号（txt 定义过的 + 前缀出现过的）
      const indexes = uniq([
        ...Object.keys(groups).map(Number),
        ...Object.keys(mediaByIndex).map(Number)
      ]).sort(function (a, b) { return a - b; });

      indexes.forEach(function (idx) {
        const info = groups[idx] || {};
        const media = mediaByIndex[idx] || [];
        if (!media.length) return;

        const { chips, cats } = splitFeats(info.feats || []);
        result.push({
          code: String(codeSeq++),
          city: city,
          district: district,
          map: map,
          title: info.title || "标题",
          chips: chips,
          cats: cats,
          media: media
        });
      });
    });
  });

  return result;
}

/* ---------- 写出 data.js ---------- */
function main() {
  const service = loadExistingService();
  const password = loadExistingPassword();
  const groups = scanImages();
  const cityList = uniq(groups.map(function (g) { return g.city; }));

  const header = `/* 相册数据（由 tools/scan.js 自动生成；照片/标签/地图来自 images 目录与 txt）
 * 如需改密码 / 客服文案，编辑本文件顶部 PASSWORD、SERVICE；重新运行工具不会覆盖它们。
 * 重新扫描：在 album 根目录执行  node tools/scan.js */`;

  const body =
    `window.PASSWORD = ${JSON.stringify(password)};\n\n` +
    `window.SERVICE = ${JSON.stringify(service, null, 2)};\n\n` +
    `window.CITIES = ${JSON.stringify(cityList, null, 2)};\n\n` +
    `window.PHOTOS = ${JSON.stringify(groups, null, 2)};\n`;

  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, header + "\n" + body, "utf8");
  console.log(`✅ 已生成 js/data.js，共 ${groups.length} 组卡片，城市：${cityList.join("、") || "无"}。`);
}

main();
//（注：内容由AI生成）
