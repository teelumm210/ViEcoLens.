(() => {
    'use strict';

    const LS = {
        auto: 'eco_voice_auto',
        rate: 'eco_voice_rate',
        engine: 'eco_voice_engine',
        device: 'eco_voice_device',
        gvoice: 'eco_voice_gvoice'
    };

    const store = {
        get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
    };

    const settings = (window.ecoState && window.ecoState.voice) || {
        autoSpeak: store.get(LS.auto) === '1',
        rate: parseFloat(store.get(LS.rate)) || 0.9,
        engine: store.get(LS.engine) || 'auto',
        deviceVoice: store.get(LS.device) || '',
        geminiVoice: store.get(LS.gvoice) || 'Kore'
    };
    if (!settings.engine) settings.engine = 'auto';
    if (settings.deviceVoice == null) settings.deviceVoice = '';
    if (!settings.geminiVoice) settings.geminiVoice = 'Kore';

    const synth = window.speechSynthesis;

    let speaking = false;
    let speakId = 0;
    let currentSource = null;
    let currentUtterance = null;
    let startTimer = null;
    let watchdog = null;
    let playCancel = null;
    let doneCb = null;

    function toast(msg, ms = 3200) {
        let el = document.getElementById('voice-toast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'voice-toast';
            document.body.appendChild(el);
        }
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(toast._t);
        toast._t = setTimeout(() => el.classList.remove('show'), ms);
    }

    function cleanText(raw) {
        if (!raw) return '';
        const html = String(raw)
            .replace(/<\s*br\s*\/?>/gi, '. ')
            .replace(/<\/\s*(p|div|li|ul|ol|h[1-6]|tr)\s*>/gi, '. ');
        const text = new DOMParser().parseFromString(html, 'text/html').body.textContent || '';
        return normalize(text);
    }

    function normalize(text) {
        text = String(text || '')
            .replace(/https?:\/\/\S+/g, ' ')
            .replace(/^\s*[-•*]\s+/gm, '')
            .replace(/[*_`#~>]+/g, ' ')
            .replace(/\p{Extended_Pictographic}/gu, ' ')
            .replace(/(\d)\s*%/g, '$1 phần trăm')
            .replace(/°\s*C\b/g, ' độ xê')
            .replace(/\bkg\b/gi, ' ki-lô-gam')
            .replace(/\bml\b/gi, ' mi-li-lít')
            .replace(/\bHDPE\b/g, 'hát đê pê ê')
            .replace(/\bLDPE\b/g, 'eo đê pê ê')
            .replace(/\bPET\b/g, 'pê ê tê')
            .replace(/\bPVC\b/g, 'pê vê xê')
            .replace(/\bPP\b/g, 'pê pê')
            .replace(/&/g, ' và ')
            .replace(/(\p{L})\s*\/\s*(\p{L})/gu, '$1 hoặc $2')
            .replace(/\b\d{1,3}(?:\.\d{3})+\b/g, (m) => m.replace(/\./g, ''))
            .replace(/(\d)[.,](\d)/g, '$1 phẩy $2')
            .replace(/\s*\n\s*/g, '. ')
            .replace(/\s+/g, ' ')
            .replace(/([.!?…])(\s*[.,;:])+/g, '$1')
            .replace(/([,;:])\s*\./g, '$1')
            .replace(/\s+([.,;:!?…])/g, '$1')
            .replace(/[,;:\s]+$/, '')
            .trim();
        if (text && !/[.!?…]$/.test(text)) text += '.';
        return text;
    }

    function chunk(text, max = 120) {
        const sentences = text.match(/[\s\S]+?(?:[.!?…]+(?=\s|$)|$)/g) || [text];
        const out = [];
        let cur = '';
        sentences.forEach((s) => {
            s = s.trim();
            if (!s) return;
            if ((cur + ' ' + s).trim().length <= max) {
                cur = (cur + ' ' + s).trim();
            } else {
                if (cur) out.push(cur);
                while (s.length > max) {
                    let cut = Math.max(s.lastIndexOf(',', max), s.lastIndexOf(';', max));
                    if (cut < 40) cut = s.lastIndexOf(' ', max);
                    if (cut < 1) cut = max;
                    out.push(s.slice(0, cut + 1).trim());
                    s = s.slice(cut + 1).trim();
                }
                cur = s;
            }
        });
        if (cur) out.push(cur);
        return out;
    }

    function composeScan(name, tag, suggestion) {
        name = String(name || '').trim().replace(/[.!?…]+$/, '');
        const t = String(tag || '').trim().toLowerCase();
        const skipTag = !t || /không rõ|lỗi/.test(t);
        let head = '';
        if (name) head = skipTag ? `Đây là ${name}.` : `Đây là ${name}, thuộc nhóm ${t}.`;
        return `${head} ${suggestion || ''}`.trim();
    }

    const isViVoice = (v) => /^vi([-_]|$)/i.test(v.lang || '') || /vi[eệ]t/i.test(v.name || '');

    function voiceScore(v) {
        let s = 0;
        const n = v.name || '';
        if (/natural|neural|online/i.test(n)) s += 4;
        if (/google/i.test(n)) s += 3;
        if (v.localService) s += 1;
        if (/^vi[-_]VN$/i.test(v.lang || '')) s += 1;
        return s;
    }

    function getViVoices() {
        if (!synth || !synth.getVoices) return [];
        return (synth.getVoices() || []).filter(isViVoice).sort((a, b) => voiceScore(b) - voiceScore(a));
    }

    function getDeviceVoice() {
        const list = getViVoices();
        if (settings.deviceVoice) {
            const chosen = list.find((v) => v.name === settings.deviceVoice);
            if (chosen) return chosen;
        }
        return list[0] || null;
    }

    function resolveEngine() {
        const hasVi = !!getDeviceVoice();
        if (settings.engine === 'gemini') return 'gemini';
        if (settings.engine === 'device') return hasVi ? 'device' : 'none';
        return hasVi ? 'device' : 'gemini';
    }

    function loadVoices() {
        populateVoiceSelect();
        refreshVoiceStatus();
    }

    function speakDevice(text, id, wait, lax) {
        if (!synth) { toast('Trình duyệt chưa hỗ trợ đọc to.'); finish(id); return; }
        const voice = getDeviceVoice();
        if (!voice && !lax) { noViVoiceHint(); finish(id); return; }

        const parts = chunk(text, 120);

        const next = (i) => {
            if (id !== speakId) return;
            if (i >= parts.length) { finish(id); return; }

            const u = new SpeechSynthesisUtterance(parts[i]);
            if (voice) u.voice = voice;
            u.lang = (voice && voice.lang) || 'vi-VN';
            u.rate = settings.rate || 1;
            u.pitch = 1;
            u.volume = 1;

            let advanced = false;
            const advance = () => {
                if (advanced) return;
                advanced = true;
                clearTimeout(watchdog);
                next(i + 1);
            };
            u.onend = advance;
            u.onerror = (e) => {
                if (id !== speakId) return;
                if (e && (e.error === 'canceled' || e.error === 'interrupted')) return;
                advance();
            };

            currentUtterance = u;
            synth.speak(u);

            clearTimeout(watchdog);
            watchdog = setTimeout(() => {
                if (id === speakId && !advanced && !synth.speaking && !synth.pending) advance();
            }, Math.max(4000, (parts[i].length * 140) / (settings.rate || 1)));
        };

        clearTimeout(startTimer);
        startTimer = setTimeout(() => next(0), wait ? 150 : 0);
    }

    function noViVoiceHint() {
        toast('Thiết bị chưa có giọng đọc tiếng Việt. Hãy chọn "Giọng AI Gemini" trong Cài đặt › Giọng nói, hoặc cài giọng Tiếng Việt cho thiết bị.', 6000);
    }

    const GEMINI_TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview'];
    let workingModel = null;
    const audioCache = new Map();
    const ttsAudio = new Audio();

    function geminiBody(model, text) {
        const voice = settings.geminiVoice || 'Kore';
        const legacy = /3\.1|2\.5/.test(model);
        return {
            contents: [{ role: 'user', parts: [{ text }] }],
            generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                    voiceConfig: legacy ? { prebuiltVoiceConfig: { voiceName: voice } } : { voice }
                }
            }
        };
    }

    function b64ToBytes(b64) {
        return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    }

    function pcmToWav(pcm, rate = 24000) {
        const buf = new ArrayBuffer(44 + pcm.length);
        const v = new DataView(buf);
        const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
        str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); str(8, 'WAVE');
        str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
        str(36, 'data'); v.setUint32(40, pcm.length, true);
        new Uint8Array(buf, 44).set(pcm);
        return new Blob([buf], { type: 'audio/wav' });
    }

    function audioPartToBlob(inlineData) {
        const bytes = b64ToBytes(inlineData.data);
        const mime = inlineData.mimeType || inlineData.mime_type || '';
        const isWav = /wav/i.test(mime) || (bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF');
        if (isWav) return new Blob([bytes], { type: 'audio/wav' });
        const rate = parseInt((/rate=(\d+)/i.exec(mime) || [])[1], 10) || 24000;
        return pcmToWav(bytes, rate);
    }

    async function fetchGeminiAudio(text) {
        const models = workingModel ? [workingModel, ...GEMINI_TTS_MODELS.filter((m) => m !== workingModel)] : GEMINI_TTS_MODELS;
        let lastStatus = 0;

        for (const model of models) {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 25000);
            try {
                const res = await window.ecoGeminiGateway.generateContent(model, geminiBody(model, text), { signal: ctrl.signal });
                if (!res.ok) {
                    lastStatus = res.status;
                    if (res.status === 503) {
                        const eb = await res.json().catch(() => null);
                        if (window.ecoGeminiGateway.isNoKeyError(eb)) { const e = new Error('Máy chủ chưa có API Key Gemini'); e.code = 'nokey'; throw e; }
                    }
                    if (res.status === 401 || res.status === 403) { const e = new Error('API Key không hợp lệ'); e.code = 'badkey'; throw e; }
                    continue;
                }
                const json = await res.json();
                const part = (json.candidates?.[0]?.content?.parts || []).find((p) => (p.inlineData || p.inline_data)?.data);
                if (!part) { lastStatus = 204; continue; }
                workingModel = model;
                return audioPartToBlob(part.inlineData || part.inline_data);
            } catch (e) {
                if (e.code === 'badkey' || e.code === 'nokey') throw e;
                lastStatus = lastStatus || -1;
            } finally {
                clearTimeout(timer);
            }
        }
        const err = new Error('Gemini TTS lỗi ' + lastStatus);
        err.code = lastStatus === 429 ? 'quota' : 'fail';
        throw err;
    }

    function geminiAudio(text) {
        const k = (settings.geminiVoice || 'Kore') + '|' + text;
        if (audioCache.has(k)) return audioCache.get(k);
        const p = fetchGeminiAudio(text);
        audioCache.set(k, p);
        p.catch(() => audioCache.delete(k));
        if (audioCache.size > 30) audioCache.delete(audioCache.keys().next().value);
        return p;
    }

    function playBlob(blob) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(blob);
            const done = (err) => {
                ttsAudio.onended = null;
                ttsAudio.onerror = null;
                playCancel = null;
                URL.revokeObjectURL(url);
                err ? reject(err) : resolve();
            };
            playCancel = () => { try { ttsAudio.pause(); } catch (e) { } done(); };
            ttsAudio.onended = () => done();
            ttsAudio.onerror = () => done(new Error('audio'));
            ttsAudio.src = url;
            const rate = Math.min(1.3, Math.max(0.7, settings.rate || 1));
            ttsAudio.defaultPlaybackRate = rate;
            ttsAudio.playbackRate = rate;
            const p = ttsAudio.play();
            if (p && p.catch) p.catch((e) => done(e));
        });
    }

    async function speakGemini(text, id) {
        let parts = chunk(text, 220);
        if (parts.length && parts[0].length > 110) {
            const first = chunk(parts[0], 100)[0];
            const rest = text.slice(text.indexOf(first) + first.length).trim();
            if (first && first.length < parts[0].length && rest) parts = [first, ...chunk(rest, 220)];
        }
        let played = false;
        try {
            let pending = geminiAudio(parts[0]);
            for (let i = 0; i < parts.length; i++) {
                const blob = await pending;
                if (id !== speakId) return;
                pending = i + 1 < parts.length ? geminiAudio(parts[i + 1]) : null;
                if (pending) pending.catch(() => {});
                played = true;
                await playBlob(blob);
                if (id !== speakId) return;
            }
            finish(id);
        } catch (e) {
            if (id !== speakId) return;
            console.warn('[Voice] Gemini TTS:', e);
            const blocked = e && e.name === 'NotAllowedError';
            if ((!played || blocked) && synth && e.code !== 'nokey' && e.code !== 'badkey') {
                toast('Giọng AI chưa dùng được, chuyển sang giọng của thiết bị.');
                speakDevice(text, id, false, true);
                return;
            }
            if (e && e.name === 'NotAllowedError') toast('Trình duyệt chặn tự phát âm thanh. Hãy bấm nút "Đọc to".');
            else if (e && e.code === 'nokey') toast('Chưa có API Key Gemini để dùng giọng AI.');
            else if (e && e.code === 'badkey') toast('API Key Gemini không hợp lệ.');
            else if (e && e.code === 'quota') toast('Giọng AI Gemini đang hết hạn mức, hãy thử lại sau.');
            else toast('Không tải được giọng AI Gemini. Kiểm tra mạng và thử lại.');
            finish(id);
        }
    }

    function finish(id) {
        if (id !== speakId) return;
        clearTimeout(watchdog);
        speaking = false;
        currentSource = null;
        currentUtterance = null;
        refreshUI();
        const cb = doneCb;
        doneCb = null;
        if (cb) { try { cb(); } catch (e) { console.warn('[Voice] onDone lỗi:', e); } }
    }

    function speak(raw, source, opts) {
        const text = cleanText(raw);
        if (!text) { if (opts && opts.onDone) opts.onDone(); return; }

        const wasActive = !!(synth && (synth.speaking || synth.pending));
        stopSpeaking();
        try { document.dispatchEvent(new CustomEvent('eco:tts-start')); } catch (e) { }

        const engine = resolveEngine();
        const id = ++speakId;
        doneCb = (opts && opts.onDone) || null;
        currentSource = source || null;
        speaking = true;
        refreshUI();

        if (engine === 'gemini') speakGemini(text, id);
        else if (engine === 'none') speakDevice(text, id, wasActive, true);
        else speakDevice(text, id, wasActive);
    }

    function stopSpeaking() {
        speakId++;
        doneCb = null;
        clearTimeout(startTimer);
        clearTimeout(watchdog);
        if (synth) synth.cancel();
        if (playCancel) playCancel();
        speaking = false;
        currentSource = null;
        currentUtterance = null;
        refreshUI();
    }

    function unlockAudio() {
        try {
            if (synth) {
                const u = new SpeechSynthesisUtterance('');
                u.volume = 0;
                synth.speak(u);
            }
        } catch (e) { }
        try {
            const url = URL.createObjectURL(pcmToWav(new Uint8Array(480), 24000));
            ttsAudio.src = url;
            const p = ttsAudio.play();
            if (p && p.then) {
                p.then(() => { if (!speaking) ttsAudio.pause(); URL.revokeObjectURL(url); })
                 .catch(() => URL.revokeObjectURL(url));
            }
        } catch (e) { }
    }

    function bindSpeakButton() {
        const btn = document.getElementById('voice-speak-btn');
        if (!btn || btn.dataset.voiceBound) return;
        btn.dataset.voiceBound = '1';
        btn.addEventListener('click', () => {
            if (speaking && currentSource === 'scan-screen') stopSpeaking();
            else speak(buildScanText(), 'scan-screen');
        });
    }

    function populateVoiceSelect() {
        const sel = document.getElementById('voice-device');
        if (!sel) return;
        const list = getViVoices();
        const html = ['<option value="">Tự chọn giọng tốt nhất</option>']
            .concat(list.map((v) => `<option value="${v.name.replace(/"/g, '&quot;')}">${v.name.replace(/</g, '&lt;')}</option>`));
        const sig = html.join('');
        if (sel.dataset.sig !== sig) {
            sel.innerHTML = sig;
            sel.dataset.sig = sig;
        }
        sel.value = list.some((v) => v.name === settings.deviceVoice) ? settings.deviceVoice : '';
        sel.disabled = list.length === 0;
    }

    function refreshVoiceStatus() {
        const el = document.getElementById('voice-status');
        if (!el) return;
        const dev = getDeviceVoice();
        let msg;
        if (settings.engine === 'gemini') {
            msg = 'Đang dùng giọng AI Gemini (cần mạng).';
        } else if (dev) {
            msg = `Giọng thiết bị đang dùng: ${dev.name}.`;
        } else if (settings.engine === 'device') {
            msg = 'Thiết bị chưa có giọng tiếng Việt nên chưa đọc được. Hãy cài giọng hoặc chọn "Giọng AI Gemini".';
        } else {
            msg = 'Thiết bị chưa có giọng tiếng Việt, tự động dùng giọng AI Gemini.';
        }
        el.textContent = msg;
    }

    function bindSettings() {
        const auto = document.getElementById('voice-auto-toggle');
        const rate = document.getElementById('voice-rate');
        const rateVal = document.getElementById('voice-rate-val');
        const engine = document.getElementById('voice-engine');
        const device = document.getElementById('voice-device');
        const gvoice = document.getElementById('voice-gemini-voice');
        const test = document.getElementById('voice-test-btn');
        if (!auto || !rate || auto.dataset.voiceBound) return;
        auto.dataset.voiceBound = '1';

        auto.checked = settings.autoSpeak;
        rate.value = settings.rate;
        if (rateVal) rateVal.textContent = (settings.rate || 1).toFixed(1) + 'x';
        if (engine) engine.value = settings.engine;
        if (gvoice) gvoice.value = settings.geminiVoice;
        populateVoiceSelect();
        refreshVoiceStatus();

        auto.addEventListener('change', () => {
            settings.autoSpeak = auto.checked;
            store.set(LS.auto, auto.checked ? '1' : '0');
            if (!auto.checked) stopSpeaking();
        });
        rate.addEventListener('input', () => {
            settings.rate = parseFloat(rate.value) || 1;
            if (rateVal) rateVal.textContent = settings.rate.toFixed(1) + 'x';
            store.set(LS.rate, String(settings.rate));
        });
        engine?.addEventListener('change', () => {
            settings.engine = engine.value;
            store.set(LS.engine, settings.engine);
            refreshVoiceStatus();
        });
        device?.addEventListener('change', () => {
            settings.deviceVoice = device.value;
            store.set(LS.device, settings.deviceVoice);
            refreshVoiceStatus();
        });
        gvoice?.addEventListener('change', () => {
            settings.geminiVoice = gvoice.value;
            store.set(LS.gvoice, settings.geminiVoice);
        });
        test?.addEventListener('click', () => {
            if (speaking) { stopSpeaking(); return; }
            speak('Xin chào, mình là Greeny. Chai nhựa thuộc nhóm rác tái chế. Hãy rửa sạch rồi bỏ vào thùng nhé.', null);
        });
    }

    function refreshUI() {
        document.getElementById('voice-speak-btn')?.classList.toggle('speaking', speaking && currentSource === 'scan-screen');
        const test = document.getElementById('voice-test-btn');
        if (test) test.textContent = speaking && currentSource === null ? 'Dừng' : 'Nghe thử';
    }

    const $ = (id) => document.getElementById(id);
    const textOf = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
    const asSentence = (t) => {
        t = String(t || '').trim();
        return t && !/[.!?…:]$/.test(t) ? t + '.' : t;
    };
    const isShown = (el) => !!el && !el.classList.contains('hidden');

    function readSafetyPercent() {
        const dash = $('safety-circle')?.style.strokeDasharray || '';
        const m = /^\s*([\d.]+)/.exec(dash);
        if (m) return Math.round(parseFloat(m[1]));
        const t = parseInt(textOf($('safety-percentage-text')), 10);
        return Number.isFinite(t) ? t : null;
    }

    function creativeText() {
        const section = $('diy-section');
        const ideas = $('diy-ideas');
        if (!isShown(section) || !isShown(ideas)) return '';
        const cards = Array.from(ideas.querySelectorAll('.diy-idea-card'));
        if (!cards.length) return '';
        const parts = ['Ý tưởng tái chế sáng tạo.'];
        cards.forEach((card, i) => {
            const title = textOf(card.querySelector('h5'));
            const level = textOf(card.querySelector('.diy-difficulty'));
            parts.push(asSentence(`Ý tưởng ${i + 1}: ${title}`));
            if (level) parts.push(asSentence(`Mức độ ${level.toLowerCase()}`));
            const steps = Array.from(card.querySelectorAll('li')).map((li) => textOf(li)).filter(Boolean);
            steps.forEach((st, k) => parts.push(asSentence(`Bước ${k + 1}: ${st}`)));
        });
        return parts.join(' ');
    }

    function composeAll(info) {
        const name = info ? info.name : textOf($('item-name'));
        const tag = info ? info.tag : textOf($('item-tag'));
        const pct = info && info.percentage != null ? Math.round(info.percentage) : readSafetyPercent();
        const desc = info ? info.description : textOf($('safety-description'));
        const sug = info ? info.suggestion : ($('ai-suggestion')?.innerHTML || '');

        const parts = [composeScan(name, tag, '')];
        const lvl = info && info.trust ? info.trust.level : Number($('trust-badge')?.dataset.level);
        if (lvl && lvl <= 2) parts.push('Mình chưa chắc lắm, bạn kiểm tra lại giúp nhé.');
        if (!info) {
            const yolo = $('yolo-detection-info');
            if (isShown(yolo)) parts.push(asSentence(textOf(yolo).replace(/YOLO\s*:?/i, 'Máy nhận diện được:')));
        }
        if (pct != null || desc) {
            parts.push('Mức thân thiện môi trường' + (pct != null ? `: ${pct}%` : '') + '.');
            if (desc) parts.push(asSentence(cleanText(desc)));
        }
        if (sug) parts.push('Giải pháp từ AI. ' + asSentence(cleanText(sug)));
        if (!info) {
            const creative = creativeText();
            if (creative) parts.push(creative);
        }
        return parts.filter(Boolean).join(' ');
    }

    function buildScanText() {
        return composeAll(null);
    }

    function speakReply(text) {
        if (settings.autoSpeak) speak(text, 'chat-screen');
    }

    function speakScanResult(result) {
        if (!settings.autoSpeak || !result) return;
        speak(composeAll(result), 'scan-screen');
    }

    function speakCreative() {
        if (!settings.autoSpeak) return;
        const t = creativeText();
        if (t) speak(t, 'scan-screen');
    }

    function init() {
        bindSpeakButton();
        bindSettings();

        if (synth) {
            loadVoices();
            synth.addEventListener?.('voiceschanged', loadVoices);
            let tries = 0;
            const poll = setInterval(() => {
                loadVoices();
                if (getViVoices().length || ++tries > 12) clearInterval(poll);
            }, 400);
        }

        window.addEventListener('pagehide', () => { stopSpeaking(); });

        const events = ['pointerdown', 'keydown', 'touchend'];
        const unlockOnce = () => {
            unlockAudio();
            events.forEach((ev) => document.removeEventListener(ev, unlockOnce, true));
        };
        events.forEach((ev) => document.addEventListener(ev, unlockOnce, true));
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.ecoVoice = {
        speak,
        unlock: unlockAudio,
        speakReply,
        speakScanResult,
        speakCreative,
        stop: stopSpeaking,
        settings,
        get isSpeaking() { return speaking; },
        get isSupported() { return { tts: !!synth, viVoice: !!getDeviceVoice() }; }
    };
})();
