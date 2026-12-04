/**
 * ViEcoLens - gemini-gateway.js
 * Cổng gọi Gemini duy nhất cho toàn app (gemini.js, ai.js, voice.js dùng chung).
 * Đối tượng công khai: window.ecoGeminiGateway
 * (KHÔNG đặt tên ecoGemini: tên đó đã dùng cho GeminiManager trong gemini.js).
 *
 *  - Người dùng tự nhập API Key (Setting) -> gọi thẳng Google bằng key đó (key nằm trong header).
 *  - Không có key cá nhân -> gọi qua Netlify Function /.netlify/functions/gemini;
 *    key hệ thống nằm ở máy chủ (biến môi trường GEMINI_API_KEY), KHÔNG có trong mã nguồn.
 * Trả về Response của fetch nên nơi gọi vẫn xử lý res.ok / res.json() như cũ.
 */
(() => {
    'use strict';

    const LS_KEY = 'eco_gemini_api_key';
    const PROXY_URL = '/.netlify/functions/gemini';

    function ownKey() {
        try { return (localStorage.getItem(LS_KEY) || '').trim(); } catch (e) { return ''; }
    }

    function generateContent(model, body, opts = {}) {
        const key = ownKey();
        if (key) {
            return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
                body: JSON.stringify(body),
                signal: opts.signal
            });
        }
        return fetch(PROXY_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, body }),
            signal: opts.signal
        });
    }


    // ---- Nhớ model đang chạy tốt (đỡ mất 1-3 vòng mạng mỗi lần hỏi khi model đầu danh sách lỗi/không tồn tại) ----
    const GOOD_KEY = 'eco_gemini_good_model';
    const dead = new Map();                       // model -> thời điểm được thử lại (404/không hỗ trợ: nghỉ 10 phút)
    let good = '';
    try { good = sessionStorage.getItem(GOOD_KEY) || ''; } catch (e) { /* bỏ qua */ }

    // forGrounding=true: bỏ các model đang nghỉ vì hết hạn mức tra cứu (có thể trả về mảng rỗng)
    function orderModels(list, forGrounding) {
        const now = Date.now();
        const alive = list.filter((m) => !(dead.get(m) > now));
        const base0 = alive.length ? alive : list;                // tất cả đều "chết" thì vẫn thử lại hết
        if (forGrounding) {
            const g = base0.filter((m) => !isLimited(m, true));
            return good && g.includes(good) ? [good, ...g.filter((m) => m !== good)] : g;
        }
        const ok = base0.filter((m) => !isLimited(m, false));
        const base = ok.length ? ok : base0;                      // tất cả đều đang nghỉ thì vẫn thử lại hết
        return good && base.includes(good) ? [good, ...base.filter((m) => m !== good)] : base;
    }
    function markGood(model) {
        good = model;
        dead.delete(model);
        try { sessionStorage.setItem(GOOD_KEY, model); } catch (e) { /* bỏ qua */ }
    }
    function markDead(model, ms = 600000) { dead.set(model, Date.now() + ms); if (good === model) good = ''; }

    // ---- Hết hạn mức (429): hạn mức của Google tính RIÊNG theo model, và RIÊNG cho công cụ tra cứu Google Search ----
    // Model vừa báo 429 được cho nghỉ đúng thời gian Google yêu cầu (mặc định 60 giây) để không phí 1-2 lượt gọi mỗi lần hỏi.
    const limited = new Map();      // model -> thời điểm thử lại (gọi thường)
    const groundLimited = new Map();// model -> thời điểm thử lại (riêng cho tra cứu)

    // Đọc thời gian chờ Google yêu cầu: "Please retry in 27.6s" / retryDelay "27s". Hạn mức theo NGÀY thì nghỉ lâu hơn.
    function retryDelayMs(message) {
        const m = String(message || '');
        const sec = /retry in ([\d.]+)\s*s/i.exec(m) || /retryDelay\W+(\d+(?:\.\d+)?)s/i.exec(m);
        if (sec) return Math.min(30 * 60000, Math.max(5000, Math.ceil(parseFloat(sec[1]) * 1000) + 1000));
        if (/per ?day|daily|RPD/i.test(m)) return 30 * 60000;
        return 60000;
    }
    function markLimited(model, ms, forGrounding) {
        (forGrounding ? groundLimited : limited).set(model, Date.now() + ms);
    }
    const isLimited = (model, forGrounding) => ((forGrounding ? groundLimited : limited).get(model) || 0) > Date.now();
    // Giây còn phải chờ để có model tra cứu được trở lại (0 = có ngay)
    function groundWaitSec(models) {
        const now = Date.now();
        const waits = models.map((m) => Math.max(0, (groundLimited.get(m) || 0) - now));
        return waits.length && Math.min(...waits) > 0 ? Math.ceil(Math.min(...waits) / 1000) : 0;
    }

    // Giảm bước "suy nghĩ" nội bộ để trả lời nhanh (model nào không hỗ trợ trả 400 -> nơi gọi thử lại không kèm nó).
    function thinkingFor(model) {
        if (/^gemini-3/.test(model)) return { thinkingLevel: 'minimal' };
        if (/^gemini-2\.5-flash/.test(model)) return { thinkingBudget: 0 };
        return null;
    }

    // Máy chủ báo chưa cấu hình key hệ thống (status NOKEY).
    const isNoKeyError = (errBody) => !!errBody && !!errBody.error && errBody.error.status === 'NOKEY';

    window.ecoGeminiGateway = { generateContent, hasOwnKey: () => !!ownKey(), isNoKeyError, orderModels, markGood, markDead, thinkingFor, retryDelayMs, markLimited, groundWaitSec };
})();
