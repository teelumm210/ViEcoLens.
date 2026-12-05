
// Không còn API Key mặc định trong mã nguồn: key hệ thống nằm trên máy chủ (Netlify Function, xem js/gemini-gateway.js).

// Từ vựng chất liệu dùng CHUNG với mô hình YOLO rác (8 lớp) để so khớp chính xác trong ecoTrust.assess().
const MATERIALS = ['cardboard', 'e-waste', 'glass', 'medical', 'metal', 'organic', 'paper', 'plastic', 'other'];

const SURE_RULE = `Luôn đưa ra tên dự đoán khả dĩ nhất; nếu chưa chắc, đặt certainty thấp và liệt kê vật dễ bị nhầm trong confusable_with. Không được bịa chi tiết không thấy trong ảnh.`;

const TRUST_FIELDS = `"material":"cardboard|e-waste|glass|medical|metal|organic|paper|plastic|other (chất liệu chính của vật)","certainty":"cao|trung_binh|thap","confusable_with":["tên vật dễ bị nhầm, tối đa 2, mảng rỗng nếu chắc chắn"],"visual_cues":"1 câu ngắn nêu dấu hiệu NHÌN THẤY trong ảnh đã dùng để quyết định (VD: thấy ren nắp và đường ép khuôn)","retake_hint":"chuỗi ngắn hướng dẫn chụp lại khi cần, rỗng nếu không cần"`;

const VISION_SYSTEM_INSTRUCTION = `Bạn là chuyên gia phân loại rác thông minh. Hãy tập trung vào vật thể nằm ở GIỮA khung hình (vật mà người dùng đang hướng camera vào). Bỏ qua các vật nền hoặc vật ở rìa ảnh. ${SURE_RULE}
Trả về JSON thuần (không markdown) theo cấu trúc:
{"name":"Tên vật thể (VD: Chai nhựa PET, Vỏ chuối, Hộp bìa carton)","tag":"RÁC TÁI CHẾ|RÁC HỮU CƠ|RÁC NGUY HIỂM|RÁC VÔ CƠ","description":"1-2 câu tác động môi trường","suggestion":"1-2 câu cách phân loại/xử lý","icon":"fa-icon-name",${TRUST_FIELDS},"boundingBox":{"x":0-1,"y":0-1,"width":0-1,"height":0-1}}
boundingBox: tọa độ tương đối từ 0-1 bao quanh vật. Trả lời bằng tiếng Việt.`;

const YOLO_ENHANCED_INSTRUCTION = `Bạn là chuyên gia phân loại rác thông minh. Hệ thống nhận diện vật thể (YOLO) đưa ra GIẢ THUYẾT về vật thể trong ảnh, giả thuyết này có thể sai. Hãy tự kiểm tra bằng ảnh cắt rồi phân loại rác chi tiết. ${SURE_RULE}
Trả về JSON thuần (không markdown) theo cấu trúc:
{"name":"Tên vật thể chi tiết bằng tiếng Việt (VD: Chai nhựa PET, Vỏ lon nhôm, Hộp bìa carton)","tag":"RÁC TÁI CHẾ|RÁC HỮU CƠ|RÁC NGUY HIỂM|RÁC VÔ CƠ","description":"1-2 câu tác động môi trường","suggestion":"1-2 câu cách phân loại/xử lý","icon":"fa-icon-name",${TRUST_FIELDS}}
Trả lời bằng tiếng Việt. Hãy phân tích thật chính xác.`;

const MULTI_SYSTEM_INSTRUCTION = `Bạn là chuyên gia phân loại rác thông minh. Hãy nhận diện TẤT CẢ các vật thể riêng biệt nhìn thấy trong ảnh (tối đa 8 vật, kể cả vật nhỏ hoặc ở rìa ảnh nếu nhận ra được) và phân loại rác cho TỪNG vật. Bỏ qua người, động vật, xe cộ, tường, sàn nhà, bầu trời. Mỗi vật chỉ liệt kê một lần. Nếu chỉ có một vật thì trả về mảng một phần tử. Đặt tên cụ thể cho mỗi vật. ${SURE_RULE}
Trả về JSON thuần (không markdown) là MỘT MẢNG, mỗi phần tử theo cấu trúc:
{"name":"Tên vật thể cụ thể (VD: Chai nhựa PET, Vỏ chuối, Hộp bìa carton)","tag":"RÁC TÁI CHẾ|RÁC HỮU CƠ|RÁC NGUY HIỂM|RÁC VÔ CƠ","description":"1 câu tác động môi trường","suggestion":"1 câu cách phân loại/xử lý","icon":"fa-icon-name",${TRUST_FIELDS},"boundingBox":{"x":0-1,"y":0-1,"width":0-1,"height":0-1}}
boundingBox: tọa độ tương đối từ 0-1 bao quanh vật. Trả lời bằng tiếng Việt.`;

// JSON schema (kiểu của Gemini REST): ép đúng cấu trúc. Model nào không hỗ trợ -> callGeminiFull tự bỏ schema.
const _S = { type: 'STRING' };
const _N = { type: 'NUMBER' };
const _ITEM_PROPS = {
    name: _S,
    tag: { type: 'STRING', enum: ['RÁC TÁI CHẾ', 'RÁC HỮU CƠ', 'RÁC NGUY HIỂM', 'RÁC VÔ CƠ'] },
    description: _S,
    suggestion: _S,
    icon: _S,
    material: { type: 'STRING', enum: MATERIALS },
    certainty: { type: 'STRING', enum: ['cao', 'trung_binh', 'thap'] },
    confusable_with: { type: 'ARRAY', items: _S },
    visual_cues: _S,
    retake_hint: _S
};
const _BBOX = { type: 'OBJECT', properties: { x: _N, y: _N, width: _N, height: _N } };
const _REQUIRED = ['name', 'tag', 'description', 'suggestion', 'material', 'certainty'];
const ITEM_SCHEMA = { type: 'OBJECT', properties: { ..._ITEM_PROPS, boundingBox: _BBOX }, required: _REQUIRED };
const ITEM_SCHEMA_NOBOX = { type: 'OBJECT', properties: _ITEM_PROPS, required: _REQUIRED };
const MULTI_SCHEMA = { type: 'ARRAY', items: ITEM_SCHEMA };

// Chống chèn HTML từ nội dung AI/web.
const escapeHtml = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Greeny (chat): tiếng Việt, ưu tiên nguồn Việt Nam, bắt buộc tra cứu số liệu/quy định, không bịa.
const GREENY_SYSTEM = `Bạn là Greeny, trợ lý AI thân thiện của ứng dụng ViEcoLens. Bạn giúp người dùng phân loại rác và tìm hiểu về bảo vệ môi trường. Luôn trả lời bằng tiếng Việt, ngắn gọn, lịch sự, dễ hiểu.
Quy tắc về độ chính xác:
- Người dùng ở Việt Nam: ưu tiên quy định và hướng dẫn của Việt Nam (cơ quan nhà nước, tên miền .gov.vn), sau đó đến tổ chức quốc tế uy tín (UNEP, WHO...). Nếu nguồn thuộc nước khác, nói rõ "theo quy định của ...".
- Với số liệu, thời gian phân hủy, quy định pháp lý, mức độ độc hại: phải tra cứu trước khi trả lời.
- Nếu không tìm thấy nguồn xác nhận, nói "mình chưa tìm thấy nguồn xác nhận". Không được bịa số liệu hay điều luật.
- Không đọc hay in ra đường dẫn (URL). Không nêu con số phần trăm về độ chắc chắn của máy nhận diện.`;

const DIY_SYSTEM_INSTRUCTION = `Gợi ý một ý tưởng tái chế sáng tạo. Trả JSON thuần (không markdown):
[{"title":"Tên ý tưởng","emoji":"emoji","difficulty":"easy|medium|hard","steps":["Bước 1","Bước 2"]}]
Mỗi ý tưởng 2-3 bước, thực tế, tiếng Việt.`;

// Chỉ trả về key CÁ NHÂN người dùng tự nhập ('' nếu không có -> app gọi qua máy chủ).
function getApiKey() {
    return localStorage.getItem('eco_gemini_api_key') || '';
}

window.saveApiKey = function () {
    const input = document.getElementById('api-key-input-pad');
    if (!input) return;
    const val = input.value.trim();
    if (val) {
        localStorage.setItem('eco_gemini_api_key', val);
        alert('Đã lưu API Key của bạn!');
    } else {
        localStorage.removeItem('eco_gemini_api_key');
        alert('Đã xóa API Key cá nhân. Thay vào đó sẽ dùng Key mặc định của hệ thống.');
    }
};

const GeminiManager = {
    currentContext: null,
    diyLoaded: false,

    init() {
        this.setupChat();
        this.setupChatAboutBtn();
        this.setupDIYButton();
        this.setupMultiList();
        document.getElementById('lookup-reg-btn')?.addEventListener('click', () => this.lookupRegulation());

        const input = document.getElementById('api-key-input-pad');
        const savedKey = localStorage.getItem('eco_gemini_api_key');
        if (input && savedKey) {
            input.value = savedKey;
        }

        if (window.ecoState && window.ecoState.aiEngine === 'yolo_gemini') {
            this._preloadYolo();
        }
    },

    async _preloadYolo() {
        if (window.yoloDetector && !window.yoloDetector.isReady) {
            window.yoloDetector._updateStatusBadge('loading');
            await window.yoloDetector.init();
        }
    },

    // opts.fast: giảm bước "suy nghĩ" nội bộ của model (chat, nhận diện) để trả lời nhanh hơn.
    // opts.maxOutputTokens: giới hạn độ dài câu trả lời (chat ngắn gọn -> về sớm hơn).
    // opts.schema: ép JSON đúng cấu trúc (model không hỗ trợ -> tự bỏ schema).
    // opts.grounding: bật Grounding with Google Search -> chỉ trả VĂN BẢN thường (không dùng chung với schema).
    // Giữ nguyên kiểu trả về cũ (chuỗi) để các nơi gọi khác không bị vỡ; bản đầy đủ là callGeminiFull.
    async callGeminiAPI(systemInstruction, contents, temperature = 0.7, opts = {}) {
        return (await this.callGeminiFull(systemInstruction, contents, temperature, opts)).text;
    },

    // Lý do tra cứu thất bại, viết cho người dùng đọc (hiện dưới huy hiệu cảnh báo vàng).
    _groundReason(status, msg) {
        // Kèm thông báo gốc (rút gọn) để biết nguyên nhân thật khi lỗi không thuộc nhóm quen thuộc.
        const detail = String(msg || '').replace(/\s+/g, ' ').trim().slice(0, 140);
        const tail = detail ? ` [${detail}]` : '';
        if (status === 429) return 'Google báo hết hạn mức tra cứu của khóa API (lỗi 429). Hãy thử lại sau ít phút.';
        if (status === 'TIMEOUT' || status === 504) return 'Máy chủ phản hồi quá lâu.';
        if (status === 400) return 'Model hiện tại chưa hỗ trợ tra cứu.' + tail;
        if (status === 401 || status === 403) return 'Khóa API chưa được phép dùng tính năng tra cứu.' + tail;
        if (status === 404) return 'Không tìm thấy model tra cứu hoặc hàm Gemini trên máy chủ.' + tail;
        if (status === 503 || status === 502) return 'Dịch vụ AI đang quá tải.';
        return `Không rõ nguyên nhân${status ? ` (mã ${status})` : ''}.` + tail;
    },

    // Trả về { text, cited, grounded, sources:[{title,uri,official}], queries, searchHtml, groundingFailed, groundingReason }
    //   text  : văn bản thuần;  cited: văn bản có nhãn trích dẫn [1][2]
    async callGeminiFull(systemInstruction, contents, temperature = 0.7, opts = {}) {
        // Thứ tự: model nhanh còn được cấp -> model mạnh hơn -> alias mới nhất -> model cũ.
        // (gemini-2.0-* đã ngừng; gemini-2.5-* chỉ còn với tài khoản đã dùng từ trước -> key mới có thể báo 404.)
        // Model chạy tốt lần trước được đưa lên đầu; model đã 404 được bỏ qua một thời gian -> không mất vòng mạng vô ích.
        const gw = window.ecoGeminiGateway;
        const ALL_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash'];
        const forGround = !!opts.grounding && !opts._noGround;
        // Tra cứu: bỏ các model vừa báo hết hạn mức tra cứu (429); người dùng bấm "Kiểm chứng" thì cứ thử lại (ignoreBlocks).
        let modelsToTry = gw.orderModels(ALL_MODELS, forGround && !opts.ignoreBlocks);
        if (forGround) modelsToTry = modelsToTry.slice(0, 3);       // tra cứu chậm hơn: tối đa 3 model rồi trả lời không tra cứu
        let groundReason = '';
        if (forGround && !modelsToTry.length) {
            const wait = gw.groundWaitSec(ALL_MODELS);
            groundReason = `Tra cứu đang tạm nghỉ do hết hạn mức, có thể thử lại sau khoảng ${wait || 60} giây.`;
        }

        const generationConfig = { temperature: temperature };
        if (opts.maxOutputTokens) generationConfig.maxOutputTokens = opts.maxOutputTokens;

        let useTools = !!opts.grounding;
        let useSchema = !!opts.schema && !opts.grounding;       // không dùng schema chung với google_search (groundingMetadata có thể rỗng)
        let groundingFailed = false;
        let thinkOff = false;
        const buildBody = () => {
            const gc = { ...generationConfig };
            if (useSchema) { gc.responseMimeType = 'application/json'; gc.responseSchema = opts.schema; }
            const langNote = window.ecoI18n ? window.ecoI18n.aiInstruction() : '';
            const b = { systemInstruction: { parts: [{ text: (systemInstruction || '') + langNote }] }, contents: contents, generationConfig: gc };
            if (useTools) b.tools = [{ google_search: {} }];
            return b;
        };

        this._noThink = this._noThink || new Set();
        let lastError = null;

        for (let mi = 0; mi < modelsToTry.length; mi++) {
            const model = modelsToTry[mi];
            const think = opts.fast && !thinkOff && !this._noThink.has(model) ? gw.thinkingFor(model) : null;
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 28000);
            try {
                console.log(`[Gemini] Đang thử model: ${model}...`);
                const body = buildBody();
                const sendBody = think ? { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: think } } : body;
                const res = await gw.generateContent(model, sendBody, { signal: ctrl.signal });

                if (!res.ok) {
                    const errBody = await res.json().catch(() => ({}));
                    const errMsg = errBody.error?.message || 'Lỗi kết nối';
                    if (gw.isNoKeyError(errBody)) throw new Error('Chưa cấu hình API key trên máy chủ. Hãy nhập API Key cá nhân trong Setting.');

                    if (think && res.status === 400 && /think/i.test(errMsg)) {   // model không nhận thinkingConfig -> thử lại chính nó, không kèm
                        this._noThink.add(model);
                        mi--;
                        continue;
                    }
                    if (useSchema && res.status === 400 && /schema|response_?mime/i.test(errMsg)) {   // model không hỗ trợ schema -> bỏ, vẫn yêu cầu JSON bằng prompt
                        useSchema = false;
                        mi--;
                        continue;
                    }
                    if (useTools && res.status === 400 && /tool|search|ground/i.test(errMsg)) {      // không nhận công cụ tra cứu -> thử lại cùng model, không kèm tools/thinking
                        useTools = false;
                        groundingFailed = true;
                        groundReason = this._groundReason(400, errMsg);
                        thinkOff = true;
                        mi--;
                        continue;
                    }
                    if (res.status === 404) gw.markDead(model);
                    if (res.status === 429) {
                        // Hết hạn mức: cho model nghỉ đúng thời gian Google yêu cầu (riêng cho tra cứu / gọi thường)
                        gw.markLimited(model, gw.retryDelayMs(errMsg), useTools);
                        console.warn(`[Gemini] ${model} báo hết hạn mức (429)${useTools ? ' khi tra cứu' : ''}:`, errMsg.slice(0, 200));
                    }

                    if (res.status === 503 || errMsg.toLowerCase().includes('high demand') || errMsg.toLowerCase().includes('overloaded')) {
                        console.warn(`[Gemini] Model ${model} đang quá tải, chuyển sang model dự phòng...`);
                        lastError = new Error(errMsg);
                        lastError.status = 503;
                        continue;
                    }

                    const httpErr = new Error(errMsg);
                    httpErr.status = res.status;
                    throw httpErr;
                }

                const data = await res.json();
                if (!data.candidates || data.candidates.length === 0) {
                    throw new Error('Gemini không phản hồi dữ liệu hợp lệ');
                }

                console.log(`[Gemini] Thành công với model: ${model}`);
                gw.markGood(model);
                const cand = data.candidates[0];
                const g = window.ecoTrust.parseGrounding(cand);
                let text = g.plain;
                if (!text) text = (cand.content?.parts || []).map((p) => p.text || '').join('');   // phòng khi model chỉ trả phần "thought"
                return {
                    text,
                    cited: g.plain ? g.text : text,
                    grounded: g.grounded,
                    sources: g.sources,
                    queries: g.queries,
                    searchHtml: g.searchHtml,
                    groundingFailed: groundingFailed || (!!opts.grounding && !useTools),
                    groundingReason: groundingFailed ? groundReason : ''
                };

            } catch (err) {
                if (err.name === 'AbortError') {
                    lastError = new Error('Gemini phản hồi quá lâu.');
                    lastError.status = 'TIMEOUT';
                } else if (err.message !== 'Gemini không phản hồi dữ liệu hợp lệ' && !err.message.includes('API key')) {
                    lastError = err;
                } else {
                    throw err;
                }
            } finally {
                clearTimeout(timer);
            }
        }

        // Tra cứu thất bại hẳn (chậm/lỗi): vẫn trả lời được bằng kiến thức của AI, đánh dấu để giao diện báo "chưa tra cứu được".
        if (opts.grounding && !opts._noGround) {
            if (!groundReason) groundReason = this._groundReason(lastError && lastError.status, lastError && lastError.message);
            console.warn('[Gemini] Tra cứu không thành công, trả lời không tra cứu:', groundReason, lastError && lastError.message);
            const r = await this.callGeminiFull(systemInstruction, contents, temperature, { ...opts, grounding: false, _noGround: true });
            r.groundingFailed = true;
            r.groundingReason = groundReason || 'Không rõ nguyên nhân.';
            return r;
        }

        throw new Error(`Hệ thống AI đang bảo trì do quá tải. Xin vui lòng thử lại sau vài giây. Lỗi: ${lastError?.message || 'Unknown'}`);
    },

    parseJSONResponse(text) {
        try {
            if (text.startsWith('```json')) text = text.replace(/^```json\n/, '').replace(/\n```$/, '');
            else if (text.startsWith('```')) text = text.replace(/^```\n/, '').replace(/\n```$/, '');
            return JSON.parse(text.trim());
        } catch (e) {
            console.error("Failed to parse AI response:", text);
            throw new Error("Dữ liệu phản hồi từ AI không đúng định dạng JSON");
        }
    },

    // ================= NHẬN DIỆN ĐA VẬT THỂ (1 lần chụp) =================
    _tagHex(tag) {
        if (tag === 'RÁC NGUY HIỂM') return '#FF4757';
        if (tag === 'RÁC VÔ CƠ') return '#F5A623';
        if (tag === 'RÁC HỮU CƠ') return '#1E9F4A';
        return '#27C860';
    },

    _normalizeItem(it, detections) {
        if (!it || typeof it !== 'object') return null;
        const r = { ...it };
        r.name = String(r.name || '').trim();
        if (!r.name) return null;
        r.tag = r.tag || 'KHÔNG RÕ';
        r.description = r.description || 'Không có mô tả chi tiết về tác động môi trường.';
        r.suggestion = r.suggestion || 'Hãy phân loại và bỏ rác đúng nơi quy định để bảo vệ môi trường.';

        r.percentage = window.ecoScore.forTag(r.tag);   // cố định theo nhóm rác

        const b = r.boundingBox;
        let box = null;
        if (b && [b.x, b.y, b.width, b.height].every((n) => typeof n === 'number' && isFinite(n))
            && b.x <= 1 && b.y <= 1 && b.width <= 1.01 && b.height <= 1.01) {
            const x = Math.max(0, Math.min(1, b.x));
            const y = Math.max(0, Math.min(1, b.y));
            const width = Math.min(b.width, 1 - x);
            const height = Math.min(b.height, 1 - y);
            if (width > 0.01 && height > 0.01) box = { x, y, width, height };
        }
        r.boundingBox = box;

        this._normalizeTrustFields(r);
        this._attachTrust(r, this._matchDetection(box, detections));

        this._applyTagColors(r);
        r._multi = true;
        return r;
    },

    // ---- Độ chắc chắn: chuẩn hoá trường AI trả về + gắn tín hiệu từ YOLO ----
    _normalizeTrustFields(r) {
        const mat = String(r.material || '').toLowerCase().trim();
        r.material = MATERIALS.includes(mat) ? mat : undefined;
        r.certainty = ['cao', 'trung_binh', 'thap'].includes(r.certainty) ? r.certainty : 'trung_binh';
        const seen = new Set([String(r.name || '').toLowerCase()]);
        r.confusable_with = (Array.isArray(r.confusable_with) ? r.confusable_with : [])
            .map((x) => String(x || '').trim())
            .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
            .slice(0, 2);
        r.visual_cues = String(r.visual_cues || '').trim().slice(0, 240);
        r.retake_hint = String(r.retake_hint || '').trim().slice(0, 200);
    },

    // det: phát hiện YOLO tương ứng (có thể null). Tính trust = mức 1..4 từ nhiều tín hiệu.
    _attachTrust(r, det) {
        if (det) {
            r.yoloClass = det.class;
            r.yoloClassVi = det.classVi;
            r.yoloConfidence = det.confidence;
            r.yoloMargin = det.margin;
            r.yoloAlt = det.alt || null;
        }
        r.trust = window.ecoTrust.assess({
            certainty: r.certainty, tag: r.tag, material: r.material, confusableWith: r.confusable_with,
            yoloClass: r.yoloClass, yoloConf: r.yoloConfidence, yoloMargin: r.yoloMargin
        });
    },

    _boxIou(a, b) {
        const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
        const x2 = Math.min(a.x + a.width, b.x + b.width), y2 = Math.min(a.y + a.height, b.y + b.height);
        const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
        const union = a.width * a.height + b.width * b.height - inter;
        return union > 0 ? inter / union : 0;
    },

    // Ghép vật của Gemini với phát hiện YOLO có khung trùng nhiều nhất (IoU >= 0.2).
    _matchDetection(box, detections) {
        if (!box || !detections || !detections.length) return null;
        let best = null, bestIou = 0.2;
        detections.forEach((d) => {
            if (!d.bboxRel) return;
            const v = this._boxIou(box, d.bboxRel);
            if (v > bestIou) { bestIou = v; best = d; }
        });
        return best;
    },

    _posText(b) {
        const cx = b.x + b.width / 2;
        return cx < 0.33 ? 'bên trái' : cx > 0.66 ? 'bên phải' : 'ở giữa';
    },

    // Giả thuyết TRUNG LẬP gửi cho Gemini (thay cho câu khẳng định + % tin cậy trước đây).
    _hypothesisText(dets) {
        const what = window.yoloDetector && window.yoloDetector.profileId === 'waste' ? 'chất liệu' : 'loại vật';
        const list = dets.slice(0, 8);
        const lines = list.map((d, i) => {
            let l = `- Vật ${i + 1}${list.length > 1 && d.bboxRel ? ` (${this._posText(d.bboxRel)})` : ''}: ${what} A "${d.classVi}"`;
            if (d.alt) l += `; ${what} thay thế B "${d.alt.classVi}"`;
            return l;
        });
        return 'Máy dò đưa ra giả thuyết (có thể SAI, hãy tự kiểm tra bằng ảnh, đừng mặc định đồng ý):\n' + lines.join('\n') +
            '\nNếu ảnh ủng hộ giả thuyết khác, hãy chọn theo ảnh và ghi rõ trong visual_cues.';
    },

    // Trả về true nếu đã hiển thị kết quả đa vật thể; false -> để luồng cũ (1 vật) xử lý.
    // Ảnh camera có thể tới 1920px (vài trăm KB): thu nhỏ bản gửi cho AI -> tải lên nhanh hơn, độ chính xác gần như không đổi.
    // Chỉ đổi bản gửi đi; ảnh hiển thị và khung (tọa độ tương đối) giữ nguyên.
    _shrinkForAI(dataUrl, maxSide = 1280) {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                const k = Math.min(1, maxSide / Math.max(img.width, img.height));
                if (k >= 1) return resolve(dataUrl);
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * k);
                c.height = Math.round(img.height * k);
                const ctx = c.getContext('2d');
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/jpeg', 0.85));
            };
            img.onerror = () => resolve(dataUrl);
            img.src = dataUrl;
        });
    },

    async _analyzeMulti(imageDataUrl, detections) {
        try {
            this._srcImage = imageDataUrl;
            this._updateStepIndicator('gemini', 'Đang nhận diện các vật thể trong ảnh...');
            const [header, base64Data] = (await this._shrinkForAI(imageDataUrl)).split(',');
            const mimeType = header.split(':')[1].split(';')[0];

            let hint = '';
            if (detections && detections.length) hint = '\n' + this._hypothesisText(detections);   // giả thuyết trung lập, không gửi %
            const contents = [{
                role: 'user',
                parts: [
                    { inlineData: { mimeType, data: base64Data } },
                    { text: 'Nhận diện TẤT CẢ vật thể riêng biệt trong ảnh và phân loại rác cho từng vật.' + hint }
                ]
            }];

            const aiText = await this.callGeminiAPI(MULTI_SYSTEM_INSTRUCTION, contents, 0.4, { fast: true, schema: MULTI_SCHEMA });
            const m = aiText.match(/\[[\s\S]*\]/);
            let parsed = this.parseJSONResponse(m ? m[0] : aiText);
            if (parsed && !Array.isArray(parsed)) parsed = parsed.items || parsed.objects || [parsed];
            if (!Array.isArray(parsed) || !parsed.length) return false;

            const items = parsed.slice(0, 8).map((it) => this._normalizeItem(it, detections)).filter(Boolean);
            if (!items.length) return false;

            await this._showMulti(imageDataUrl, items);
            return true;
        } catch (err) {
            console.warn('[Multi] Không nhận diện đa vật thể được, dùng cách cũ:', err);
            return false;
        }
    },

    async _showMulti(imageDataUrl, items) {
        this.multiItems = items;
        this.multiImage = imageDataUrl;

        // Vật hiển thị đầu tiên: vật gần giữa khung và lớn nhất (giống cách chọn trước đây)
        let primary = 0;
        let bestScore = -1;
        items.forEach((it, i) => {
            const b = it.boundingBox;
            let sc = 0.3;
            if (b) {
                const d = Math.hypot(b.x + b.width / 2 - 0.5, b.y + b.height / 2 - 0.5) / Math.SQRT2;
                sc = (1 - d * 0.7) + Math.min(b.width * b.height * 2, 0.3);
            }
            if (sc > bestScore) { bestScore = sc; primary = i; }
        });

        this._updateStepIndicator('done', '');
        await this.selectMultiItem(primary);
        if (window.ecoState) window.ecoState.addPoints(items[primary].points || 10, items[primary]);
    },

    async selectMultiItem(idx) {
        const items = this.multiItems || [];
        const item = items[idx];
        if (!item) return;
        this.multiSelected = idx;
        item.otherItems = items.filter((_, i) => i !== idx).map((o) => o.name);

        this.currentContext = item;
        this.diyLoaded = false;

        const annotated = await this.createMultiAnnotatedImage(this.multiImage, items, idx);
        this.updateResultUI(item, annotated);
        this.renderMultiList();
    },

    renderMultiList() {
        const card = document.getElementById('multi-items-card');
        const list = document.getElementById('multi-items-list');
        const count = document.getElementById('multi-items-count');
        if (!card || !list) return;

        const items = this.multiItems || [];
        list.textContent = '';
        if (items.length < 2) { card.classList.add('hidden'); return; }

        if (count) count.textContent = items.length;
        items.forEach((it, i) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'multi-chip' + (i === this.multiSelected ? ' active' : '');
            btn.dataset.idx = String(i);
            btn.style.setProperty('--c', this._tagHex(it.tag));
            btn.textContent = `${i + 1}. ${it.name}`;
            list.appendChild(btn);
        });
        card.classList.remove('hidden');
    },

    setupMultiList() {
        const list = document.getElementById('multi-items-list');
        if (!list || list.dataset.bound) return;
        list.dataset.bound = '1';
        list.addEventListener('click', (e) => {
            const btn = e.target.closest('.multi-chip');
            if (!btn) return;
            const idx = parseInt(btn.dataset.idx, 10);
            if (idx === this.multiSelected) return;
            this.selectMultiItem(idx);
        });
    },

    createMultiAnnotatedImage(imageDataUrl, items, selectedIdx) {
        return new Promise((resolve) => {
            if (!items.some((it) => it.boundingBox)) { resolve(imageDataUrl); return; }
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.width;
                canvas.height = img.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);

                // Vẽ vật không chọn trước, vật được chọn vẽ sau cùng để nằm trên
                const order = items.map((_, i) => i).sort((a, b) => (a === selectedIdx) - (b === selectedIdx));
                order.forEach((i) => {
                    const it = items[i];
                    const bb = it.boundingBox;
                    if (!bb) return;
                    const sel = i === selectedIdx;
                    const x = bb.x * img.width, y = bb.y * img.height;
                    const w = bb.width * img.width, h = bb.height * img.height;
                    const color = this._tagHex(it.tag);

                    ctx.globalAlpha = sel ? 1 : 0.75;
                    ctx.strokeStyle = color;
                    ctx.lineWidth = sel ? Math.max(4, img.width * 0.006) : Math.max(2, img.width * 0.003);
                    ctx.beginPath();
                    if (ctx.roundRect) ctx.roundRect(x, y, w, h, 8); else ctx.rect(x, y, w, h);
                    ctx.stroke();
                    if (sel) {
                        const r = parseInt(color.slice(1, 3), 16), g = parseInt(color.slice(3, 5), 16), b = parseInt(color.slice(5, 7), 16);
                        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.12)`;
                        ctx.fill();
                    }

                    const name = it.name.length > 22 ? it.name.slice(0, 21) + '…' : it.name;
                    const label = `${i + 1}. ${name}`;
                    const fontSize = Math.max(sel ? 14 : 12, img.width * (sel ? 0.022 : 0.017));
                    ctx.font = `bold ${fontSize}px Inter, sans-serif`;
                    const tw = ctx.measureText(label).width;
                    const px = 10, badgeH = fontSize + 12;
                    const bx = x, by = Math.max(0, y - badgeH - 3);
                    ctx.fillStyle = color;
                    ctx.beginPath();
                    if (ctx.roundRect) ctx.roundRect(bx, by, tw + px * 2, badgeH, 6); else ctx.rect(bx, by, tw + px * 2, badgeH);
                    ctx.fill();
                    ctx.fillStyle = '#FFF';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(label, bx + px, by + badgeH / 2);
                    ctx.globalAlpha = 1;
                });

                resolve(canvas.toDataURL('image/jpeg', 0.9));
            };
            img.onerror = () => resolve(imageDataUrl);
            img.src = imageDataUrl;
        });
    },

    async analyzeWithYolo(imageDataUrl) {
        try {
            this._srcImage = imageDataUrl;
            this._updateStepIndicator('yolo', 'Đang quét hình ảnh...');

            const yoloResult = await window.yoloDetector.detect(imageDataUrl);

            // Ưu tiên nhận diện tất cả vật thể trong ảnh; lỗi thì rơi về luồng 1 vật như cũ
            if (await this._analyzeMulti(imageDataUrl, yoloResult && yoloResult.detections)) return;

            if (!yoloResult || !yoloResult.bestDetection) {

                this._updateStepIndicator('gemini', 'Đang phân tích chi tiết...');
                return await this.analyzeImage(imageDataUrl, true);
            }

            const best = yoloResult.bestDetection;
            console.log(`[Pipeline] YOLO detected: ${best.class} (${(best.confidence * 100).toFixed(1)}%)`);   // chỉ để dev xem ở console

            this._updateStepIndicator('gemini', `Đang phân loại rác thải...`);

            const croppedImage = yoloResult.croppedDataUrl;
            const [header, base64Data] = croppedImage.split(',');
            const mimeType = header.split(':')[1].split(';')[0];

            const contextMessage = this._hypothesisText([best]) + '\nDựa trên ảnh cắt này, hãy phân loại rác chi tiết.';

            const contents = [{
                role: "user",
                parts: [
                    { inlineData: { mimeType: mimeType, data: base64Data } },
                    { text: contextMessage }
                ]
            }];

            const aiText = await this.callGeminiAPI(YOLO_ENHANCED_INSTRUCTION, contents, 0.4, { fast: true, schema: ITEM_SCHEMA_NOBOX });
            const resultJson = this.parseJSONResponse(aiText);

            resultJson.tag = resultJson.tag || 'KHÔNG RÕ';
            resultJson.name = resultJson.name || best.classVi || 'Vật thể không xác định';
            resultJson.description = resultJson.description || 'Không có mô tả chi tiết về tác động môi trường.';
            resultJson.suggestion = resultJson.suggestion || 'Hãy phân loại và bỏ rác đúng nơi quy định để bảo vệ môi trường.';

            resultJson.percentage = window.ecoScore.forTag(resultJson.tag);   // cố định theo nhóm rác

            resultJson.boundingBox = best.bboxRel;
            resultJson.yoloClass = best.class;
            resultJson.yoloClassVi = best.classVi;
            resultJson.yoloConfidence = best.confidence;
            resultJson.allDetections = yoloResult.detections;
            resultJson._crop = croppedImage;

            this._normalizeTrustFields(resultJson);
            this._attachTrust(resultJson, best);
            this._applyTagColors(resultJson);

            this.currentContext = resultJson;
            this.diyLoaded = false;

            const annotatedUrl = await this.createAnnotatedImage(imageDataUrl, resultJson);
            this._updateStepIndicator('done', '');
            this.updateResultUI(resultJson, annotatedUrl);

            if (window.ecoState) window.ecoState.addPoints(resultJson.points || 10, resultJson);

        } catch (err) {
            console.error('[Pipeline] Hybrid error:', err);
            this._updateStepIndicator('done', '');
            this.showAnalysisError(err);
        }
    },

    async _drawYoloAnnotations(imageDataUrl, yoloResult, resultJson) {
        const detections = yoloResult.detections.map((det, idx) => {
            let wasteColor = '#3B82F6';
            if (idx === 0) {
                if (resultJson.tag === 'RÁC TÁI CHẾ') wasteColor = '#27C860';
                else if (resultJson.tag === 'RÁC HỮU CƠ') wasteColor = '#1E9F4A';
                else if (resultJson.tag === 'RÁC NGUY HIỂM') wasteColor = '#FF4757';
                else if (resultJson.tag === 'RÁC VÔ CƠ') wasteColor = '#F5A623';
            }
            return {
                ...det,
                wasteColor,
                displayName: idx === 0 ? resultJson.name : det.classVi
            };
        });

        return window.yoloDetector.drawDetections(imageDataUrl, detections);
    },

    _updateStepIndicator(step, message) {
        const skeleton = document.getElementById('analysis-skeleton');
        if (!skeleton) return;

        let indicator = document.getElementById('pipeline-step-indicator');
        if (!indicator) {
            indicator = document.createElement('div');
            indicator.id = 'pipeline-step-indicator';
            indicator.style.cssText = 'text-align:center; padding: 12px 16px; font-size: 13px; font-weight: 600; color: var(--text-muted); display: flex; align-items: center; justify-content: center; gap: 10px;';
            skeleton.parentNode.insertBefore(indicator, skeleton);
        }

        if (step === 'done') {
            indicator.remove();
            return;
        }

        const icons = {
            yolo: '<i class="fa-solid fa-crosshairs fa-spin" style="color: var(--primary);"></i>',
            gemini: '<i class="fa-solid fa-brain fa-beat" style="color: #3B82F6;"></i>'
        };

        indicator.innerHTML = `${icons[step] || ''} ${message}`;
    },


    async analyzeImage(imageDataUrl, skipMulti = false) {
        try {
            this._srcImage = imageDataUrl;
            if (!skipMulti && await this._analyzeMulti(imageDataUrl, null)) return;

            const [header, base64Data] = (await this._shrinkForAI(imageDataUrl)).split(',');
            const mimeType = header.split(':')[1].split(';')[0];

            const contents = [{
                role: "user",
                parts: [
                    { inlineData: { mimeType: mimeType, data: base64Data } },
                    { text: "Hãy tập trung vào vật thể nằm ở GIỮA ảnh (vật mà người dùng đang chĩa camera vào). Nhận diện vật thể đó và cho biết nếu vứt bỏ đi thì nó thuộc loại rác nào." }
                ]
            }];

            const aiText = await this.callGeminiAPI(VISION_SYSTEM_INSTRUCTION, contents, 0.4, { fast: true, schema: ITEM_SCHEMA });
            const resultJson = this.parseJSONResponse(aiText);

            resultJson.tag = resultJson.tag || 'KHÔNG RÕ';
            resultJson.name = resultJson.name || 'Vật thể không xác định';
            resultJson.description = resultJson.description || 'Không có mô tả chi tiết về tác động môi trường.';
            resultJson.suggestion = resultJson.suggestion || 'Hãy phân loại và bỏ rác đúng nơi quy định để bảo vệ môi trường.';

            resultJson.percentage = window.ecoScore.forTag(resultJson.tag);   // cố định theo nhóm rác

            this._normalizeTrustFields(resultJson);
            this._attachTrust(resultJson, null);
            this._applyTagColors(resultJson);

            this.currentContext = resultJson;
            this.diyLoaded = false;

            const annotatedUrl = await this.createAnnotatedImage(imageDataUrl, resultJson);
            this._updateStepIndicator('done', '');
            this.updateResultUI(resultJson, annotatedUrl);

            if (window.ecoState) window.ecoState.addPoints(resultJson.points || 10, resultJson);

        } catch (err) {
            console.error('Analyze error:', err);
            this._updateStepIndicator('done', '');
            this.showAnalysisError(err);
        }
    },

    _applyTagColors(resultJson) {
        if (resultJson.tag === 'RÁC TÁI CHẾ') {
            resultJson.tagColor = 'var(--primary-dark)';
            resultJson.points = 50;
        } else if (resultJson.tag === 'RÁC HỮU CƠ') {
            resultJson.tagColor = 'var(--primary-dark)';
            resultJson.points = 30;
        } else if (resultJson.tag === 'RÁC NGUY HIỂM') {
            resultJson.tagColor = 'var(--danger)';
            resultJson.points = 100;
        } else {
            resultJson.tagColor = 'var(--text-muted)';
            resultJson.points = 10;
        }

        const pct = resultJson.percentage || 0;
        if (pct >= 60) {
            resultJson.strokeColor = '#1B9E4B';
        } else if (pct >= 35) {
            resultJson.strokeColor = 'var(--warning)';
        } else {
            resultJson.strokeColor = 'var(--danger)';
        }
    },

    createAnnotatedImage(imageDataUrl, result) {
        return new Promise((resolve) => {
            if (!result.boundingBox) { resolve(imageDataUrl); return; }

            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.width;
                canvas.height = img.height;
                const ctx = canvas.getContext('2d');

                ctx.drawImage(img, 0, 0);

                const bbox = result.boundingBox;
                const x = bbox.x * img.width;
                const y = bbox.y * img.height;
                const w = bbox.width * img.width;
                const h = bbox.height * img.height;

                let color = '#27C860';
                if (result.tag === 'RÁC NGUY HIỂM') color = '#FF4757';
                else if (result.tag === 'RÁC VÔ CƠ') color = '#F5A623';

                ctx.strokeStyle = color;
                ctx.lineWidth = Math.max(3, img.width * 0.004);
                ctx.beginPath();
                ctx.roundRect(x, y, w, h, 8);
                ctx.stroke();

                const r = parseInt(color.slice(1, 3), 16);
                const g = parseInt(color.slice(3, 5), 16);
                const b = parseInt(color.slice(5, 7), 16);
                ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.1)`;
                ctx.fill();

                const cLen = Math.min(28, w * 0.15, h * 0.15);
                ctx.strokeStyle = color;
                ctx.lineWidth = Math.max(5, img.width * 0.006);

                [[x, y + cLen, x, y, x + cLen, y],
                [x + w - cLen, y, x + w, y, x + w, y + cLen],
                [x, y + h - cLen, x, y + h, x + cLen, y + h],
                [x + w - cLen, y + h, x + w, y + h, x + w, y + h - cLen]
                ].forEach(([x1, y1, x2, y2, x3, y3]) => {
                    ctx.beginPath();
                    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3);
                    ctx.stroke();
                });

                if (result.name) {
                    const fontSize = Math.max(14, img.width * 0.022);
                    ctx.font = `bold ${fontSize}px Inter, sans-serif`;
                    const tm = ctx.measureText(result.name);
                    const px = 12, badgeH = fontSize + 14;
                    const bx = x, by = Math.max(0, y - badgeH - 4);

                    ctx.shadowColor = 'rgba(0,0,0,0.2)';
                    ctx.shadowBlur = 6;
                    ctx.fillStyle = color;
                    ctx.beginPath();
                    ctx.roundRect(bx, by, tm.width + px * 2, badgeH, 6);
                    ctx.fill();

                    ctx.shadowBlur = 0;
                    ctx.fillStyle = '#FFF';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(result.name, bx + px, by + badgeH / 2);
                }

                resolve(canvas.toDataURL('image/jpeg', 0.9));
            };
            img.onerror = () => resolve(imageDataUrl);
            img.src = imageDataUrl;
        });
    },

    updateResultUI(result, imageDataUrl) {
        if (!result._multi) { this.multiItems = []; this.renderMultiList(); }   // kết quả 1 vật: ẩn danh sách
        window.currentMapReportImage = imageDataUrl;
        window.currentMapReportDesc = result.name;

        document.getElementById('analysis-skeleton')?.classList.add('hidden');
        const content = document.getElementById('analysis-content');
        if (content) content.classList.remove('hidden');

        const itemTag = document.getElementById('item-tag');
        const itemName = document.getElementById('item-name');
        const safeDesc = document.getElementById('safety-description');
        const aiSug = document.getElementById('ai-suggestion');

        if (itemTag) { itemTag.innerText = result.tag; itemTag.style.color = result.tagColor || 'var(--primary-dark)'; }
        if (itemName) itemName.innerText = result.name;
        if (safeDesc) safeDesc.innerText = result.description;
        if (aiSug) aiSug.textContent = result.suggestion;   // nội dung AI: không chèn HTML
        this._renderTrust(result);
        this._resetLookup();

        const yoloBadge = document.getElementById('yolo-detection-info');
        if (yoloBadge) {
            yoloBadge.classList.add('hidden'); 
        }

        const circle = document.getElementById('safety-circle');
        const pctText = document.getElementById('safety-percentage-text');

        if (circle) {
            circle.classList.remove('animate');
            void circle.offsetWidth;
            circle.style.stroke = result.strokeColor || 'var(--primary)';
            circle.style.strokeDasharray = `${result.percentage}, 100`;
        }

        if (pctText) {
            let v = 0;
            const step = Math.max(1, result.percentage / 60);
            const t = setInterval(() => {
                v += step;
                if (v >= result.percentage) { pctText.innerText = result.percentage; clearInterval(t); }
                else pctText.innerText = Math.floor(v);
            }, 16);
        }

        this.updateChatContextBadge(result);
        window.ecoVoice?.speakScanResult(result);

        const imageCard = document.getElementById('scanned-image-card');
        const imagePreview = document.getElementById('scanned-image-preview');
        if (imageCard && imagePreview && imageDataUrl) {
            imagePreview.src = imageDataUrl;
            imageCard.classList.remove('hidden');
        }

        const diySection = document.getElementById('diy-section');
        const diyIdeas = document.getElementById('diy-ideas');
        const diySkeleton = document.getElementById('diy-skeleton');
        if (diySection) diySection.classList.add('hidden');
        if (diyIdeas) { diyIdeas.classList.add('hidden'); diyIdeas.innerHTML = ''; }
        if (diySkeleton) diySkeleton.classList.remove('hidden');
    },

    // ================= ĐỘ CHẮC CHẮN, "CÓ THỂ LÀ", TRA CỨU =================
    _altNames(r) {
        const out = [];
        const seen = new Set();
        const push = (n) => {
            const t = String(n || '').trim();
            if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); }
        };
        push(r.name);
        (r.confusable_with || []).forEach(push);
        if (r.yoloAlt) push(r.yoloAlt.classVi);
        return out.slice(0, 3);
    },

    _renderTrust(result) {
        const box = document.getElementById('trust-box');
        if (!box || !window.ecoTrust) return;
        window.ecoTrust.renderBadge(box, result.trust, {
            confusable: result.confusable_with,
            alts: this._altNames(result),
            retakeHint: result.retake_hint,
            onPick: (name) => this.reclassify(name),
            onRetake: () => { if (window.ecoCamera) window.ecoCamera.resetCamera(); },
            onCompare: (a, b) => this.lookupCompare(a, b)
        });
    },

    _trustNote(text, full) {
        const box = document.getElementById('trust-box');
        if (!box) return;
        box.querySelector('.trust-note')?.remove();
        const note = document.createElement('div');
        note.className = 'trust-note';
        const p = document.createElement('p');
        window.ecoTrust.richText(p, text);
        note.appendChild(p);
        if (full && full.grounded) window.ecoTrust.renderSources(note, full);
        box.appendChild(note);
    },

    _cropToDataUrl(dataUrl, box, pad = 0.08) {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                const x = Math.max(0, box.x - pad * box.width), y = Math.max(0, box.y - pad * box.height);
                const w = Math.min(1 - x, box.width * (1 + 2 * pad)), h = Math.min(1 - y, box.height * (1 + 2 * pad));
                const sw = Math.max(8, Math.round(w * img.width)), sh = Math.max(8, Math.round(h * img.height));
                const k = Math.min(1, 768 / Math.max(sw, sh));
                const c = document.createElement('canvas');
                c.width = Math.round(sw * k); c.height = Math.round(sh * k);
                c.getContext('2d').drawImage(img, x * img.width, y * img.height, sw, sh, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/jpeg', 0.85));
            };
            img.onerror = () => resolve(dataUrl);
            img.src = dataUrl;
        });
    },

    // Ảnh của vật đang xem: ảnh cắt của YOLO, hoặc cắt theo khung của Gemini, hoặc cả ảnh.
    async _getItemImage(ctx) {
        if (ctx._crop) return ctx._crop;
        const src = (ctx._multi ? this.multiImage : null) || this._srcImage || this.multiImage;
        if (!src) return null;
        if (ctx.boundingBox) return this._cropToDataUrl(src, ctx.boundingBox);
        return src;
    },

    // Hỏi Greeny kèm tra cứu; dùng chung cho nút "Tra cứu..." và "Kiểm chứng".
    async _askGrounded(question, force) {
        let sys = GREENY_SYSTEM + '\nTrả lời ngắn gọn (tối đa 6 câu), không dùng tiêu đề.';
        const q = force ? `${question}\n\n(BẮT BUỘC tra cứu internet và dẫn nguồn trước khi trả lời.)` : question;
        return this.callGeminiFull(sys, [{ role: 'user', parts: [{ text: q }] }], 0.4, { grounding: true, maxOutputTokens: 700, ignoreBlocks: !!force });
    },

    _resetLookup() {
        const card = document.getElementById('lookup-result');
        if (card) { card.textContent = ''; card.classList.add('hidden'); }
        document.querySelectorAll('.lookup-btn').forEach((b) => { b.disabled = false; });
    },

    async _runLookup(title, question, force = false) {
        const card = document.getElementById('lookup-result');
        if (!card) return;
        card.textContent = '';
        card.classList.remove('hidden');
        const h = document.createElement('h6');
        h.textContent = title;
        card.appendChild(h);
        const body = document.createElement('div');
        body.className = 'lookup-body';
        const wait = document.createElement('p');
        wait.className = 'lookup-wait';
        wait.textContent = 'Đang tra cứu internet...';
        body.appendChild(wait);
        card.appendChild(body);
        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        try {
            const full = await this._askGrounded(question, force);
            body.textContent = '';
            const p = document.createElement('p');
            window.ecoTrust.richText(p, full.cited);
            body.appendChild(p);
            const badge = document.createElement('div');
            body.appendChild(badge);
            window.ecoTrust.renderGroundBadge(badge, full, {
                note: force && !full.grounded && !full.groundingFailed ? 'Mình chưa tìm thấy nguồn xác nhận cho nội dung này.' : '',
                onVerify: () => this._runLookup(title, question, true)
            });
        } catch (err) {
            console.error('Lookup error:', err);
            body.textContent = '';
            const p = document.createElement('p');
            p.textContent = 'Phiên bản hiện tại không hỗ trợ tra cứu.';
            body.appendChild(p);
        }
    },

    lookupRegulation() {
        const c = this.currentContext;
        if (!c || !c.name) return;
        this._runLookup('Cách xử lý theo quy định', `Cách phân loại và xử lý ${c.name} (${c.tag}) ở Việt Nam theo quy định hiện hành?`);
    },

    lookupCompare(a, b) {
        this._runLookup('Cách phân biệt', `Làm sao phân biệt ${a} và ${b} bằng mắt thường, và hai loại này xử lý khác nhau thế nào ở Việt Nam?`);
    },

    // Người dùng bấm chip "Có thể là: X": gửi lại ảnh + giả thuyết của người dùng để AI KIỂM TRA (không mặc định đồng ý).
    async reclassify(userHint) {
        const ctx = this.currentContext;
        if (!ctx || !ctx.name || this._reclassBusy) return;
        this._reclassBusy = true;
        const box = document.getElementById('trust-box');
        box?.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        this._trustNote('Đang kiểm tra lại bằng ảnh và internet...');
        try {
            const img = await this._getItemImage(ctx);
            const parts = [];
            if (img) {
                const [header, data] = img.split(',');
                parts.push({ inlineData: { mimeType: header.split(':')[1].split(';')[0], data } });
            }
            parts.push({ text: `Người dùng cho rằng đây là ${userHint}. Hãy kiểm tra bằng ảnh có hợp lý không; nếu không, nói rõ vì sao.\n` +
                `Kết quả hiện tại của hệ thống: "${ctx.name}" (${ctx.tag}).\n` +
                `Trả về JSON thuần (không markdown): {"agrees":true hoặc false,"name":"tên vật thể đúng nhất","tag":"RÁC TÁI CHẾ|RÁC HỮU CƠ|RÁC NGUY HIỂM|RÁC VÔ CƠ","material":"${MATERIALS.join('|')}","description":"1-2 câu tác động môi trường","suggestion":"1-2 câu cách phân loại/xử lý","reason":"1-2 câu giải thích dựa trên dấu hiệu nhìn thấy trong ảnh"}` });
            const sys = 'Bạn là chuyên gia phân loại rác. Người dùng đề xuất một tên khác cho vật trong ảnh. KHÔNG mặc định đồng ý: chỉ đồng ý khi ảnh thật sự ủng hộ; nếu không, giữ kết luận theo ảnh và nói rõ vì sao. Tra cứu khi cần. Trả lời bằng tiếng Việt.';
            const full = await this.callGeminiFull(sys, [{ role: 'user', parts }], 0.3, { grounding: true, maxOutputTokens: 700 });
            const m = full.text.match(/\{[\s\S]*\}/);
            let obj = null;
            try { obj = this.parseJSONResponse(m ? m[0] : full.text); } catch (e) { obj = null; }

            if (!obj) {
                this._renderTrust(ctx);
                this._trustNote(full.cited, full);
                return;
            }
            const reason = String(obj.reason || '').trim();
            if (obj.agrees === true || String(obj.agrees).toLowerCase() === 'true') {
                if (obj.name) ctx.name = String(obj.name).trim();
                if (['RÁC TÁI CHẾ', 'RÁC HỮU CƠ', 'RÁC NGUY HIỂM', 'RÁC VÔ CƠ'].includes(obj.tag)) ctx.tag = obj.tag;
                const mat = String(obj.material || '').toLowerCase();
                if (MATERIALS.includes(mat)) ctx.material = mat;
                if (obj.description) ctx.description = String(obj.description);
                if (obj.suggestion) ctx.suggestion = String(obj.suggestion);
                ctx.certainty = 'cao';
                ctx.confusable_with = [];
                ctx.retake_hint = '';
                this._attachTrust(ctx, null);          // vẫn tính lại với tín hiệu YOLO đã có
                await this._refreshAfterEdit(ctx);
                this._trustNote('Đã kiểm tra lại: ' + (reason || 'ảnh ủng hộ nhận định này.'), full);
            } else {
                this._renderTrust(ctx);
                const other = obj.name && String(obj.name).trim().toLowerCase() !== String(ctx.name).toLowerCase() ? ` AI cho rằng đây vẫn là **${String(obj.name).trim()}**.` : '';
                this._trustNote('Sau khi kiểm tra ảnh, AI chưa đồng ý với "' + userHint + '". ' + reason + other, full);
            }
        } catch (err) {
            console.error('Reclassify error:', err);
            this._renderTrust(ctx);
            this._trustNote('Hiện chưa kiểm tra lại được. Bạn thử lại sau nhé.');
        } finally {
            this._reclassBusy = false;
        }
    },

    // Cập nhật chữ + vòng tròn + danh sách vật sau khi sửa kết quả (không tính điểm lại, không đọc to lại).
    async _refreshAfterEdit(ctx) {
        ctx.percentage = window.ecoScore.forTag(ctx.tag);
        this._applyTagColors(ctx);
        const set = (id, v) => { const e = document.getElementById(id); if (e) e.innerText = v; };
        const tagEl = document.getElementById('item-tag');
        if (tagEl) { tagEl.innerText = ctx.tag; tagEl.style.color = ctx.tagColor || 'var(--primary-dark)'; }
        set('item-name', ctx.name);
        set('safety-description', ctx.description);
        const sug = document.getElementById('ai-suggestion');
        if (sug) sug.textContent = ctx.suggestion;
        const circle = document.getElementById('safety-circle');
        if (circle) { circle.style.stroke = ctx.strokeColor || 'var(--primary)'; circle.style.strokeDasharray = `${ctx.percentage}, 100`; }
        set('safety-percentage-text', ctx.percentage);
        window.currentMapReportDesc = ctx.name;
        this.updateChatContextBadge(ctx);
        this._renderTrust(ctx);
        try {
            let url = null;
            if (ctx._multi && this.multiItems) { this.renderMultiList(); url = await this.createMultiAnnotatedImage(this.multiImage, this.multiItems, this.multiSelected); }
            else if (this._srcImage) url = await this.createAnnotatedImage(this._srcImage, ctx);
            const prev = document.getElementById('scanned-image-preview');
            if (url && prev) { prev.src = url; window.currentMapReportImage = url; }
        } catch (e) { /* ảnh chú thích không cập nhật được cũng không sao */ }
    },

    showAnalysisError(err) {
        document.getElementById('analysis-skeleton')?.classList.add('hidden');
        const content = document.getElementById('analysis-content');
        if (content) content.classList.remove('hidden');

        const itemTag = document.getElementById('item-tag');
        const itemName = document.getElementById('item-name');
        const safeDesc = document.getElementById('safety-description');
        const aiSug = document.getElementById('ai-suggestion');
        const circle = document.getElementById('safety-circle');

        const errMsg = err && err.message ? err.message : 'Không xác định';

        if (itemTag) { itemTag.innerText = 'LỖI HỆ THỐNG'; itemTag.style.color = 'var(--danger)'; }
        if (itemName) itemName.innerText = 'Không thể phân tích';
        if (safeDesc) safeDesc.innerText = 'Lỗi chi tiết: ' + errMsg;
        if (aiSug) aiSug.textContent = 'Hệ thống AI từ chối phân tích bức ảnh này. Xin vui lòng thử một bức ảnh nhỏ hơn hoặc khác định dạng.';
        document.getElementById('trust-box')?.classList.add('hidden');
        this._resetLookup();
        if (circle) {
            circle.style.stroke = 'var(--danger)';
            circle.style.strokeDasharray = '0, 100';
        }
        const pctText = document.getElementById('safety-percentage-text');
        if (pctText) pctText.innerText = '0';

        const yoloBadge = document.getElementById('yolo-detection-info');
        if (yoloBadge) yoloBadge.classList.add('hidden');
    },

    updateChatContextBadge(result) {
        const badge = document.getElementById('chat-context-badge');
        const text = document.getElementById('chat-context-text');
        if (badge && text) {
            text.innerText = result.name;
            badge.classList.remove('hidden');
        }
    },

    setupChatAboutBtn() {
        const btn = document.getElementById('chat-about-btn');
        if (!btn) return;
        btn.addEventListener('click', () => {
            if (window.navigateTo) window.navigateTo('chat-screen');
        });
    },


    setupDIYButton() {
        const btn = document.getElementById('diy-btn');
        if (!btn) return;

        btn.addEventListener('click', async () => {
            if (!this.currentContext || !this.currentContext.name) {
                return;
            }

            const diySection = document.getElementById('diy-section');
            const diyIdeas = document.getElementById('diy-ideas');
            const diySkeleton = document.getElementById('diy-skeleton');

            if (this.diyLoaded) {
                diySection?.classList.toggle('hidden');
                if (diySection && !diySection.classList.contains('hidden')) window.ecoVoice?.speakCreative();
                return;
            }
            if (diySection) diySection.classList.remove('hidden');
            if (diySkeleton) diySkeleton.classList.remove('hidden');
            if (diyIdeas) diyIdeas.classList.add('hidden');

            try {
                const contents = [{
                    role: "user",
                    parts: [{ text: `${this.currentContext.name} (${this.currentContext.tag})` }]
                }];

                const aiText = await this.callGeminiAPI(DIY_SYSTEM_INSTRUCTION, contents, 0.8);
                const ideas = this.parseJSONResponse(aiText);

                if (diySkeleton) diySkeleton.classList.add('hidden');
                if (diyIdeas) {
                    diyIdeas.innerHTML = ideas.map(idea => {
                        const diffClass = idea.difficulty === 'easy' ? 'easy' : idea.difficulty === 'hard' ? 'hard' : 'medium';
                        const diffLabel = idea.difficulty === 'easy' ? 'Dễ' : idea.difficulty === 'hard' ? 'Khó' : 'Trung bình';
                        const stepsHtml = (idea.steps || []).map(st => `<li>${escapeHtml(st)}</li>`).join('');

                        return `
                            <div class="diy-idea-card">
                                <div class="diy-idea-title">
                                    <span class="diy-idea-emoji">${escapeHtml(idea.emoji || '♻️')}</span>
                                    <h5>${escapeHtml(idea.title || 'Ý tưởng thú vị')}</h5>
                                </div>
                                <span class="diy-difficulty ${diffClass}">${diffLabel}</span>
                                <ul class="diy-steps">${stepsHtml}</ul>
                            </div>
                        `;
                    }).join('');
                    diyIdeas.classList.remove('hidden');
                }

                this.diyLoaded = true;
                window.ecoVoice?.speakCreative();

            } catch (err) {
                console.error('DIY error:', err);
                if (diySkeleton) diySkeleton.classList.add('hidden');
                if (diyIdeas) {
                    diyIdeas.innerHTML = `
                        <div class="diy-error">
                            <i class="fa-solid fa-triangle-exclamation"></i>
                            <p>Không thể tạo ý tưởng. Hãy thử lại sau nhé!</p>
                        </div>
                    `;
                    diyIdeas.classList.remove('hidden');
                }
            }
        });
    },

    // ---- CHAT ----
    setupChat() {
        const input = document.getElementById('chat-input');
        const sendBtn = document.getElementById('send-btn');

        const sendMessage = async () => {
            const text = input?.value.trim();
            if (!text) return;

            this.appendChatMessage(text, 'sent');
            if (input) input.value = '';
            await this.greenyReply(text);
        };

        if (sendBtn) sendBtn.addEventListener('click', sendMessage);
        if (input) input.addEventListener('keypress', (e) => { if (e.key === 'Enter') sendMessage(); });
    },

    // Greeny trả lời bằng kiến thức của AI (chat không tra cứu internet, không có huy hiệu/nút "Kiểm chứng").
    async greenyReply(text) {
        this.appendChatMessage('Greeny đang soạn...', 'received', true);

        try {
            let systemInstruction = GREENY_SYSTEM;

            if (this.currentContext && this.currentContext.name) {
                const c = this.currentContext;
                systemInstruction += `\nNgười dùng vừa quét: "${c.name}" (${c.tag}).`;
                if (c.yoloClass) systemInstruction += ` Máy dò gợi ý "${c.yoloClassVi || c.yoloClass}" nhưng có thể sai.`;
                if (c.trust) systemInstruction += ` Mức chắc chắn của kết quả quét: ${c.trust.label}.` + (c.trust.level <= 2 ? ' Nếu liên quan, nói rõ "mình chưa chắc, có thể là ...".' : '');
                if (c.otherItems && c.otherItems.length) {
                    systemInstruction += ` Cùng bức ảnh còn có: ${c.otherItems.join(', ')}.`;
                }
                systemInstruction += ` Khi liên quan, hãy dựa vào ngữ cảnh này để tư vấn cụ thể.`;
            }
            // Chat hiện không có công cụ tra cứu internet: không nói là đã tra cứu; số liệu/quy định không chắc thì nói rõ.
            systemInstruction += `\nLưu ý: bạn không tra cứu được internet trong cuộc trò chuyện này. Trả lời bằng kiến thức của bạn, không nói rằng đã tra cứu hay dẫn nguồn. Nếu không chắc về số liệu hay quy định, hãy nói rõ là mình chưa chắc.`;

            const contents = [{ role: 'user', parts: [{ text }] }];

            const full = await this.callGeminiFull(systemInstruction, contents, 0.7, { maxOutputTokens: 700 });

            this.removeTypingIndicator();
            this.appendChatMessage(full.text, 'received');
            window.ecoVoice?.speakReply(window.ecoTrust.speakable(full.text));   // không đọc [n], URL, số %

        } catch (err) {
            console.error('Chat error:', err);
            this.removeTypingIndicator();
            const errText = 'Xin lỗi, kết nối thất bại. Hãy kiểm tra API Key và thử lại sau nhé.';
            this.appendChatMessage(errText, 'received');
            window.ecoVoice?.speakReply(errText);
        }
    },

    // Dựng bằng DOM (textContent): nội dung AI/web không bao giờ được chèn thành HTML.
    appendChatMessage(text, cls, isTyping = false) {
        const container = document.getElementById('chat-container');
        if (!container) return null;

        const wrapper = document.createElement('div');
        wrapper.className = `message ${cls}`;

        const bubble = document.createElement('div');
        bubble.className = 'bubble';
        if (isTyping) {
            wrapper.id = 'typing-indicator';
            bubble.style.cssText = 'opacity:0.65;font-style:italic;';
        }
        window.ecoTrust.richText(bubble, text);
        wrapper.appendChild(bubble);

        container.appendChild(wrapper);
        container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
        return wrapper;
    },

    removeTypingIndicator() {
        document.getElementById('typing-indicator')?.remove();
    }
};

window.ecoGemini = GeminiManager;

document.addEventListener('DOMContentLoaded', () => GeminiManager.init());
