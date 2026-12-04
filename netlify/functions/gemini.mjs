// Netlify Function: proxy gọi Gemini để API key nằm ở SERVER (biến môi trường GEMINI_API_KEY),
// không còn nằm trong mã nguồn / trình duyệt.
//
// Client gửi:  POST /.netlify/functions/gemini   { "model": "gemini-2.5-flash", "body": { ...generateContent body... } }
// Function trả nguyên trạng thái + JSON của Google (client xử lý lỗi như khi gọi trực tiếp).
//
// Hạn chế lạm dụng (không thể chặn tuyệt đối với endpoint công khai):
//   - chỉ nhận yêu cầu từ chính trang web này (kiểm tra Origin cùng host)
//   - chỉ cho phép model gemini-*, chỉ hành động generateContent
//   - chỉ chuyển tiếp các trường contents / systemInstruction / generationConfig / tools
//     (tools chỉ nhận ĐÚNG công cụ tra cứu Google: [{ google_search: {} }], không cho công cụ nào khác)
//   - giới hạn kích thước yêu cầu và số token trả về
//   - CHỈ cho phép đúng các model app đang dùng (danh sách trắng), không nhận model khác (đắt hơn)
//   - giới hạn số lần gọi theo địa chỉ IP (mỗi phút / mỗi ngày), lưu bằng Netlify Blobs;
//     nếu Blobs lỗi thì cho qua (không làm hỏng chatbot), vì Origin chỉ chặn được trình duyệt chứ không chặn được curl

const MAX_BODY_BYTES = 5.5 * 1024 * 1024;   // giới hạn payload của Netlify Functions là 6 MB
const MAX_OUTPUT_TOKENS = 4096;
// Netlify cắt function ở ~30 giây và trả về trang lỗi dạng chữ (client không đọc được).
// Tự ngắt sớm ở 25 giây để trả JSON rõ ràng, client sẽ chuyển sang model dự phòng.
const UPSTREAM_TIMEOUT_MS = 25000;
// Danh sách trắng: đúng các model mà js/gemini.js và js/voice.js đang gọi. Thêm model mới trong app thì phải thêm vào đây.
const ALLOWED_MODELS = new Set([
    'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash',
    'gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview'
]);
// Giới hạn theo IP (mức rộng tay để cả lớp học dùng chung một mạng vẫn dùng được)
const LIMIT_PER_MIN = 60;
const LIMIT_PER_DAY = 1500;
const ALLOWED_FIELDS = ['contents', 'systemInstruction', 'generationConfig'];

// Chỉ cho phép Grounding with Google Search; bất kỳ công cụ nào khác (code_execution, url_context, function...) bị bỏ.
function safeTools(tools) {
    if (!Array.isArray(tools)) return null;
    const ok = tools.some((t) => t && typeof t === 'object' && !Array.isArray(t)
        && Object.keys(t).length === 1 && t.google_search && typeof t.google_search === 'object');
    return ok ? [{ google_search: {} }] : null;
}

const json = (status, obj) =>
    new Response(JSON.stringify(obj), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });

const fail = (status, message, code) => json(status, { error: { code: status, status: code || 'ERROR', message } });

function sameSite(req) {
    const origin = req.headers.get('origin');
    if (!origin) return false;
    try {
        return new URL(origin).host === new URL(req.url).host;
    } catch (e) {
        return false;
    }
}

// Đếm số lần gọi theo IP trong một khoản "cửa sổ" phút và ngày. store: đối tượng có get(key,{type:'json'}) và setJSON(key,value).
// Trả về { ok, retryAfter }. Mỗi IP chỉ một khóa (ghi đè), nên dữ liệu không phình ra theo thời gian.
export async function checkRate(store, ip, now = Date.now()) {
    const key = 'ip:' + String(ip).replace(/[^a-zA-Z0-9.:_-]/g, '_').slice(0, 80);
    const minute = Math.floor(now / 60000);
    const day = Math.floor(now / 86400000);
    let r = null;
    try { r = await store.get(key, { type: 'json' }); } catch (e) { r = null; }
    if (!r || typeof r !== 'object') r = {};
    if (r.m !== minute) { r.m = minute; r.mn = 0; }
    if (r.d !== day) { r.d = day; r.dn = 0; }
    r.mn = (Number(r.mn) || 0) + 1;
    r.dn = (Number(r.dn) || 0) + 1;
    await store.setJSON(key, r);
    if (r.mn > LIMIT_PER_MIN) return { ok: false, retryAfter: 60 };
    if (r.dn > LIMIT_PER_DAY) return { ok: false, retryAfter: 3600 };
    return { ok: true };
}

function clientIp(req, context) {
    return (context && context.ip) || req.headers.get('x-nf-client-connection-ip') || '';
}

export default async (req, context) => {
    if (req.method !== 'POST') return fail(405, 'Method not allowed');
    if (!sameSite(req)) return fail(403, 'Yêu cầu không hợp lệ.', 'FORBIDDEN');

    // Giới hạn tần suất theo IP. Lỗi hạ tầng (Blobs) -> cho qua để chatbot vẫn chạy.
    try {
        const ip = clientIp(req, context);
        if (ip) {
            const { getStore } = await import('@netlify/blobs');
            const rl = await checkRate(getStore({ name: 'ecolens-ratelimit', consistency: 'strong' }), ip);
            if (!rl.ok) {
                const res = fail(429, `Bạn gửi quá nhanh, hãy thử lại sau. (retry in ${rl.retryAfter}s)`, 'RATE_LIMITED');
                res.headers.set('Retry-After', String(rl.retryAfter));
                return res;
            }
        }
    } catch (e) {
        console.warn('[gemini] bỏ qua giới hạn tần suất:', e && e.message);
    }

    const apiKey = Netlify.env.get('GEMINI_API_KEY');
    if (!apiKey) return fail(503, 'Máy chủ chưa cấu hình GEMINI_API_KEY.', 'NOKEY');

    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return fail(413, 'Dữ liệu gửi lên quá lớn.', 'TOO_LARGE');

    let payload;
    try {
        payload = JSON.parse(raw);
    } catch (e) {
        return fail(400, 'JSON không hợp lệ.', 'BAD_REQUEST');
    }

    const model = payload && payload.model;
    const body = payload && payload.body;
    if (typeof model !== 'string' || !ALLOWED_MODELS.has(model)) return fail(400, 'Model không được phép.', 'BAD_MODEL');
    if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.contents)) {
        return fail(400, 'Thiếu nội dung yêu cầu.', 'BAD_REQUEST');
    }

    const safeBody = {};
    for (const k of ALLOWED_FIELDS) if (body[k] !== undefined) safeBody[k] = body[k];
    const tools = safeTools(body.tools);
    if (tools) safeBody.tools = tools;
    if (safeBody.generationConfig && typeof safeBody.generationConfig === 'object') {
        const g = { ...safeBody.generationConfig };
        const want = Number(g.maxOutputTokens);
        g.maxOutputTokens = Number.isFinite(want) && want > 0 ? Math.min(want, MAX_OUTPUT_TOKENS) : MAX_OUTPUT_TOKENS;
        safeBody.generationConfig = g;
    } else if (!safeBody.generationConfig) {
        safeBody.generationConfig = { maxOutputTokens: MAX_OUTPUT_TOKENS };     // không nêu giới hạn -> vẫn bị chặn trần
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
    let upstream;
    let text;
    try {
        upstream = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify(safeBody),
                signal: ctrl.signal
            }
        );
        text = await upstream.text();
    } catch (e) {
        if (e && e.name === 'AbortError') return fail(504, 'Model AI phản hồi quá lâu (hơn 25 giây).', 'TIMEOUT');
        return fail(502, 'Không kết nối được tới Gemini.', 'UPSTREAM');
    } finally {
        clearTimeout(timer);
    }

    return new Response(text, {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
};
