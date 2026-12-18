// Build production: gom file cần thiết vào dist/, xóa chú thích, nén, làm rối JS, không sinh source map.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { minify } from 'terser';
import JavaScriptObfuscator from 'javascript-obfuscator';
import { transform } from 'esbuild';

const OUT = 'dist';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'js'), { recursive: true });
mkdirSync(join(OUT, 'css'), { recursive: true });
mkdirSync(join(OUT, 'models'), { recursive: true });

// Chỉ copy những gì trình duyệt thật sự cần (không đưa .pt, tools, patch, mã máy chủ lên web)
cpSync('data', join(OUT, 'data'), { recursive: true });
for (const m of ['yolov8n.onnx', 'waste_384_fp16.onnx']) cpSync(join('models', m), join(OUT, 'models', m));

// Tùy chọn làm rối ở mức nhẹ để không làm chậm máy yếu / điện thoại
const OBF = {
    compact: true,
    renameGlobals: false,            // giữ tên biến/hàm toàn cục: các file js và onclick trong HTML dùng chung
    identifierNamesGenerator: 'hexadecimal',
    stringArray: true,
    stringArrayThreshold: 0.6,
    stringArrayEncoding: [],
    splitStrings: false,
    controlFlowFlattening: false,
    deadCodeInjection: false,
    selfDefending: false,
    debugProtection: false,
    sourceMap: false
};

// Gắn mã băm vào tên file JS/CSS để bật cache dài hạn (đổi nội dung -> đổi tên -> trình duyệt tải bản mới)
const renames = [];
const hashed = (name, code) => {
    const h = createHash('sha1').update(code).digest('hex').slice(0, 8);
    return name.replace(/\.(js|css)$/, `.${h}.$1`);
};

let jsBefore = 0, jsAfter = 0;
for (const f of readdirSync('js').filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(join('js', f), 'utf8');
    const min = await minify(src, {
        compress: { drop_console: true, drop_debugger: true, passes: 1 },
        mangle: true,
        format: { comments: false },
        sourceMap: false
    });
    if (!min.code) throw new Error('Terser lỗi ở ' + f);
    const out = JavaScriptObfuscator.obfuscate(min.code, OBF).getObfuscatedCode();
    const outName = hashed(f, out);
    writeFileSync(join(OUT, 'js', outName), out);
    renames.push([`js/${f}`, `js/${outName}`]);
    jsBefore += src.length; jsAfter += out.length;
}

for (const f of readdirSync('css').filter((n) => n.endsWith('.css'))) {
    const src = readFileSync(join('css', f), 'utf8');
    const { code } = await transform(src, { loader: 'css', minify: true, legalComments: 'none' });
    const outName = hashed(f, code);
    writeFileSync(join(OUT, 'css', outName), code);
    renames.push([`css/${f}`, `css/${outName}`]);
}

// HTML: bỏ chú thích <!-- -->, giữ nguyên phần còn lại (không đổi giao diện)
let html = readFileSync('index.html', 'utf8');
html = html.replace(/<!--(?!\[if)[\s\S]*?-->/g, '');
for (const [from, to] of renames) html = html.split(`"${from}"`).join(`"${to}"`);
writeFileSync(join(OUT, 'index.html'), html);

for (const extra of ['_redirects', '_headers', 'favicon.ico', 'favicon.svg']) {
    if (existsSync(extra)) cpSync(extra, join(OUT, extra));
}
console.log(`Build xong -> ${OUT}/  (JS ${Math.round(jsBefore / 1024)} KB -> ${Math.round(jsAfter / 1024)} KB)`);
