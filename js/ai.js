(() => {
    'use strict';

    const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash'];
    const TIMEOUT_MS = 30000;

    function makeError(message, code) {
        const err = new Error(message);
        err.code = code;
        return err;
    }

    const noThink = new Set();
    const gw = () => window.ecoGeminiGateway;
    const thinkingFor = (model) => gw().thinkingFor(model);

    async function request(body, opts = {}) {
        let lastErr = null;
        let sentBody = body;
        const startedAt = Date.now();
        const deadline = opts.deadlineMs || 0;

        const order = gw().orderModels(MODELS);
        for (let mi = 0; mi < order.length; mi++) {
            const model = order[mi];
            const left = deadline ? deadline - (Date.now() - startedAt) : TIMEOUT_MS;
            if (left < 2500) { lastErr = lastErr || makeError('Gemini phản hồi quá lâu.', 'timeout'); break; }
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), Math.min(TIMEOUT_MS, left));
            try {
                let sendBody = sentBody;
                const think = opts.fast && !noThink.has(model) ? thinkingFor(model) : null;
                if (think) sendBody = { ...sentBody, generationConfig: { ...sentBody.generationConfig, thinkingConfig: think } };
                const res = await window.ecoGeminiGateway.generateContent(model, sendBody, { signal: ctrl.signal });

                if (!res.ok) {
                    const errBody = await res.json().catch(() => ({}));
                    const msg = errBody.error?.message || `HTTP ${res.status}`;

                    if (window.ecoGeminiGateway.isNoKeyError(errBody)) throw makeError('Máy chủ chưa có API Key Gemini.', 'nokey');

                    if (res.status === 401 || res.status === 403 || /api key/i.test(msg)) {
                        throw makeError('API Key Gemini không hợp lệ.', 'badkey');
                    }
                    if (res.status === 400 && /schema/i.test(msg) && sentBody.generationConfig?.responseSchema) {
                        sentBody = {
                            ...sentBody,
                            generationConfig: { ...sentBody.generationConfig, responseSchema: undefined }
                        };
                    }
                    if (res.status === 400 && think && /think/i.test(msg)) {
                        noThink.add(model);
                        mi--;
                        continue;
                    }
                    if (res.status === 404 || (res.status === 400 && /not (found|supported)|no longer/i.test(msg))) gw().markDead(model);
                    lastErr = makeError(msg, res.status === 429 ? 'quota' : 'fail');
                    continue;
                }

                const data = await res.json();
                const text = (data.candidates?.[0]?.content?.parts || [])
                    .filter((p) => !p.thought)
                    .map((p) => p.text || '')
                    .join('')
                    .trim();
                if (!text) { lastErr = makeError('Gemini không trả về nội dung.', 'empty'); continue; }
                gw().markGood(model);
                return text;
            } catch (e) {
                if (e.code === 'badkey' || e.code === 'nokey') throw e;
                lastErr = e.name === 'AbortError' ? makeError('Gemini phản hồi quá lâu.', 'timeout') : e;
            } finally {
                clearTimeout(timer);
            }
        }
        throw lastErr || makeError('Không gọi được Gemini.', 'fail');
    }

    function parseJSON(text) {
        let t = String(text || '').trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/, '')
            .trim();
        try {
            return JSON.parse(t);
        } catch (e) {
            const a = t.search(/[\[{]/);
            const b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
            if (a >= 0 && b > a) {
                try { return JSON.parse(t.slice(a, b + 1)); } catch (e2) { }
            }
            throw makeError('AI trả về dữ liệu không đúng định dạng JSON.', 'badjson');
        }
    }

    async function generateJSON({ system, prompt, schema, temperature = 0.9 }) {
        const generationConfig = { temperature, responseMimeType: 'application/json' };
        if (schema) generationConfig.responseSchema = schema;
        const text = await request({
            systemInstruction: { parts: [{ text: (system || '') + (window.ecoI18n ? window.ecoI18n.aiInstruction() : '') }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig
        });
        return parseJSON(text);
    }

    async function chat({ system, contents, temperature = 0.7, maxOutputTokens = 2048, deadlineMs = 0, fast = false }) {
        return request({
            systemInstruction: { parts: [{ text: (system || '') + (window.ecoI18n ? window.ecoI18n.aiInstruction() : '') }] },
            contents,
            generationConfig: { temperature, maxOutputTokens }
        }, { deadlineMs, fast });
    }

    window.ecoAI = { generateJSON, chat, parseJSON, hasKey: () => true };
})();
