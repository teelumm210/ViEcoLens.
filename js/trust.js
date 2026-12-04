/**
 * ViEcoLens - trust.js  ->  window.ecoTrust
 * Độ tin cậy hiển thị theo MỨC (không hiện số %), phân tích kết quả Grounding (nguồn internet)
 * và các hàm dựng giao diện bằng DOM (textContent) -> không chèn HTML từ AI/web vào trang.
 * Nạp trước gemini.js và live.js. Phần tính toán là hàm thuần nên chạy được cả bằng Node để kiểm thử.
 */
(() => {
    'use strict';

    const root = typeof window !== 'undefined' ? window : globalThis;

    // ---------------------------------------------------------------- Cấu hình
    const TAG2GROUP = { 'RÁC TÁI CHẾ': 'tai_che', 'RÁC HỮU CƠ': 'huu_co', 'RÁC NGUY HIỂM': 'nguy_hiem', 'RÁC VÔ CƠ': 'vo_co' };
    const MATERIAL2GROUP = {
        cardboard: 'tai_che', paper: 'tai_che', glass: 'tai_che', metal: 'tai_che', plastic: 'tai_che',
        organic: 'huu_co', 'e-waste': 'nguy_hiem', medical: 'nguy_hiem'
    };
    const BANDS = { 4: 'Rất chắc chắn', 3: 'Khá chắc chắn', 2: 'Nên kiểm tra lại', 1: 'Chưa chắc chắn' };
    const SHORT = { 4: 'chắc', 3: 'chắc', 2: 'kiểm tra', 1: 'kiểm tra' };
    const LIVE_WORD = { 3: 'chắc chắn', 2: 'tương đối', 1: 'chưa chắc' };

    // Chỉ là NHÃN hiển thị "Nguồn chính thống", không phải bộ lọc dữ liệu. Chỉnh danh sách tại đây.
    const OFFICIAL_SUFFIX = ['.gov.vn', '.gov', '.edu.vn', '.edu'];
    const OFFICIAL_HOSTS = ['who.int', 'unep.org', 'un.org', 'europa.eu'];

    // ---------------------------------------------------------------- Đánh giá độ chắc chắn
    function assess(s) {
        s = s || {};
        let pts = 50;
        let cap = 4;
        const reasons = [];
        const cert = s.certainty || 'trung_binh';
        if (cert === 'cao') pts += 20;
        else if (cert === 'thap') { pts -= 25; cap = Math.min(cap, 2); reasons.push('ai_unsure'); }

        // Chỉ đối chiếu với YOLO khi lớp của nó là CHẤT LIỆU (mô hình rác 8 lớp). Mô hình COCO dự phòng
        // (bottle, cup...) không cùng từ vựng nên không so khớp để khỏi trừ điểm oan.
        if (s.yoloClass && MATERIAL2GROUP[s.yoloClass]) {
            const gGem = TAG2GROUP[s.tag] || null;
            const gYolo = MATERIAL2GROUP[s.yoloClass];
            if (s.material && s.material === s.yoloClass) pts += 20;
            else if (gGem && gGem !== gYolo) { pts -= 25; cap = Math.min(cap, 2); reasons.push('group_mismatch'); }
            else if (s.material && s.material !== 'other') { pts -= 10; cap = Math.min(cap, 2); reasons.push('material_mismatch'); }

            if (s.yoloConf >= 0.6) pts += 10; else if (s.yoloConf < 0.4) pts -= 10;
            if (s.yoloMargin >= 0.25) pts += 10;
            else if (s.yoloMargin < 0.12) { pts -= 10; cap = Math.min(cap, 3); reasons.push('tight_margin'); }
        }
        if (s.confusableWith && s.confusableWith.length) { pts -= 10; cap = Math.min(cap, 3); reasons.push('confusable'); }

        let level = pts >= 80 ? 4 : pts >= 60 ? 3 : pts >= 40 ? 2 : 1;
        // Chỉ nhầm lẫn trong cùng nhóm (kính <-> nhựa...) thì tối thiểu "Nên kiểm tra lại", chưa tới "Chưa chắc".
        const hard = reasons.includes('group_mismatch') || reasons.includes('ai_unsure');
        if (!hard) level = Math.max(level, 2);
        level = Math.min(level, cap);
        return { level, label: BANDS[level], reasons };
    }

    // Chế độ Live: chỉ có tín hiệu từ YOLO (không có Gemini) -> 3 mức chữ.
    function assessLive(t) {
        let pts = 50;
        const conf = t && t.conf != null ? t.conf : 0;
        const margin = t && t.margin != null ? t.margin : null;
        if (conf >= 0.6) pts += 15; else if (conf < 0.4) pts -= 15;
        if (margin != null) { if (margin >= 0.25) pts += 15; else if (margin < 0.12) pts -= 15; }
        const level = pts >= 70 ? 3 : pts >= 45 ? 2 : 1;
        return { level, word: LIVE_WORD[level] };
    }

    function reasonText(reasons, confusable) {
        const out = [];
        const r = reasons || [];
        if (r.includes('confusable') && confusable && confusable.length) out.push(`Vật này dễ nhầm với ${confusable.slice(0, 2).join(' hoặc ')}.`);
        if (r.includes('group_mismatch')) out.push('Máy dò và AI đang cho hai nhóm rác khác nhau.');
        else if (r.includes('material_mismatch')) out.push('Máy dò và AI nhận ra chất liệu khác nhau.');
        if (r.includes('tight_margin')) out.push('Máy dò phân vân giữa hai chất liệu gần giống nhau.');
        if (r.includes('ai_unsure')) out.push('AI chưa chắc chắn về vật này.');
        return out.slice(0, 2).join(' ');
    }

    // ---------------------------------------------------------------- Nguồn / Grounding
    function hostOf(uri) {
        try { return new URL(uri).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
    }

    function isOfficial(host) {
        const h = String(host || '').toLowerCase().replace(/^www\./, '');
        if (!h) return false;
        if (OFFICIAL_SUFFIX.some((s) => h.endsWith(s))) return true;
        return OFFICIAL_HOSTS.some((d) => h === d || h.endsWith('.' + d));
    }

    // Chèn nhãn [n] vào chuỗi theo vị trí BYTE UTF-8 (cách Gemini đánh chỉ số) -> tiếng Việt có dấu vẫn đúng chỗ.
    function insertAtBytes(text, marks) {
        const enc = new TextEncoder();
        const dec = new TextDecoder('utf-8');
        const bytes = enc.encode(text);
        const byPos = new Map();
        marks.forEach((m) => { byPos.set(m.pos, (byPos.get(m.pos) || '') + m.label); });
        let out = '';
        let last = 0;
        [...byPos.keys()].sort((a, b) => a - b).forEach((p0) => {
            let pos = Math.min(Math.max(p0, 0), bytes.length);
            while (pos < bytes.length && (bytes[pos] & 0xC0) === 0x80) pos++;   // không cắt giữa ký tự
            if (pos < last) pos = last;
            out += dec.decode(bytes.subarray(last, pos)) + byPos.get(p0);
            last = pos;
        });
        return out + dec.decode(bytes.subarray(last));
    }

    /**
     * candidate = data.candidates[0] của generateContent.
     * -> { text (có [n]), plain (không [n]), grounded, sources:[{title,uri,official}], queries, searchHtml }
     */
    function parseGrounding(cand) {
        const parts = (cand && cand.content && cand.content.parts) || [];
        const gm = (cand && cand.groundingMetadata) || {};
        const chunks = gm.groundingChunks || [];

        // Nguồn: khử trùng lặp theo title (thường là tên miền); chỉ nhận https
        const sources = [];
        const byTitle = new Map();
        const chunkToSrc = new Map();
        chunks.forEach((ch, i) => {
            const w = ch && ch.web;
            if (!w || !/^https:\/\//i.test(String(w.uri || ''))) return;
            const title = String(w.title || hostOf(w.uri)).trim() || hostOf(w.uri);
            const key = title.toLowerCase();
            let n = byTitle.get(key);
            if (n == null) {
                sources.push({ title, uri: w.uri, official: isOfficial(title) || isOfficial(hostOf(w.uri)) });
                n = sources.length;
                byTitle.set(key, n);
            }
            chunkToSrc.set(i, n);
        });

        const texts = parts.map((p) => (p && !p.thought && typeof p.text === 'string') ? p.text : null);
        const firstText = texts.findIndex((t) => t != null);
        const plain = texts.filter((t) => t != null).join('');

        // Chèn trích dẫn trong câu. Bất kỳ lỗi nào ở bước này chỉ làm mất nhãn [n], không được làm hỏng câu trả lời.
        let cited = plain;
        try {
            const marksByPart = new Map();
            const enc = new TextEncoder();
            const dec = new TextDecoder('utf-8');
            (gm.groundingSupports || []).forEach((sp) => {
                const seg = sp && sp.segment;
                if (!seg || seg.endIndex == null) return;
                const pi = seg.partIndex != null ? seg.partIndex : firstText;
                const t = texts[pi];
                if (t == null) return;
                const nums = [...new Set((sp.groundingChunkIndices || []).map((i) => chunkToSrc.get(i)).filter(Boolean))].sort((a, b) => a - b);
                if (!nums.length) return;
                // Kiểm tra chỉ số khớp với đoạn văn Gemini báo; lệch thì bỏ [n] của đoạn này (vẫn còn danh sách nguồn bên dưới)
                if (seg.text) {
                    const bytes = enc.encode(t);
                    const got = dec.decode(bytes.subarray(seg.startIndex || 0, seg.endIndex)).trim();
                    if (got !== String(seg.text).trim()) return;
                }
                const list = marksByPart.get(pi) || [];
                list.push({ pos: seg.endIndex, label: nums.map((n) => `[${n}]`).join('') });
                marksByPart.set(pi, list);
            });
            cited = texts.map((t, i) => (t == null ? '' : (marksByPart.has(i) ? insertAtBytes(t, marksByPart.get(i)) : t))).join('');
        } catch (e) {
            cited = plain;
        }

        return {
            text: cited,
            plain,
            grounded: sources.length > 0,
            sources,
            queries: gm.webSearchQueries || [],
            searchHtml: (gm.searchEntryPoint && gm.searchEntryPoint.renderedContent) || ''
        };
    }

    // Bỏ nhãn [n], URL, ký hiệu markdown, "%" -> dùng cho giọng đọc.
    function speakable(text) {
        return String(text || '')
            .replace(/\[\d+\]/g, '')
            .replace(/https?:\/\/\S+/gi, '')
            .replace(/[*_`#>]+/g, ' ')
            .replace(/\s*%/g, ' phần trăm')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // ---------------------------------------------------------------- DOM (chỉ dùng textContent)
    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    // **đậm**, *nghiêng*, xuống dòng, [n] trích dẫn -> node DOM, không dùng innerHTML.
    function richText(target, text) {
        target.textContent = '';
        const re = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[\d+\](?:\[\d+\])*)/g;
        String(text == null ? '' : text).split('\n').forEach((line, li) => {
            if (li) target.appendChild(document.createElement('br'));
            let last = 0;
            let m;
            re.lastIndex = 0;
            while ((m = re.exec(line))) {
                if (m.index > last) target.appendChild(document.createTextNode(line.slice(last, m.index)));
                const tok = m[0];
                if (tok.startsWith('**')) target.appendChild(el('strong', '', tok.slice(2, -2)));
                else if (tok.startsWith('*')) target.appendChild(el('em', '', tok.slice(1, -1)));
                else target.appendChild(el('sup', 'cite-mark', tok));
                last = m.index + tok.length;
            }
            if (last < line.length) target.appendChild(document.createTextNode(line.slice(last)));
        });
    }

    function btn(cls, iconCls, text, onClick) {
        const b = el('button', cls);
        b.type = 'button';
        if (iconCls) { const i = el('i', iconCls); i.setAttribute('aria-hidden', 'true'); b.appendChild(i); b.appendChild(document.createTextNode(' ')); }
        b.appendChild(document.createTextNode(text));
        if (onClick) b.addEventListener('click', onClick);
        return b;
    }

    /**
     * Huy hiệu độ chắc chắn: thanh 4 ô + nhãn; mức 1-2 có câu giải thích + chip "Có thể là" + nút hành động.
     * o: { confusable:[], alts:[], retakeHint:'', onPick(name), onRetake(), onCompare(a,b) }
     */
    function renderBadge(box, trust, o) {
        if (!box) return;
        o = o || {};
        box.textContent = '';
        if (!trust) { box.classList.add('hidden'); return; }
        box.classList.remove('hidden');

        const badge = el('div', 'trust-badge trust-l' + trust.level);
        badge.id = 'trust-badge';
        badge.dataset.level = String(trust.level);
        badge.setAttribute('role', 'status');
        const bars = el('span', 'trust-bars');
        bars.setAttribute('aria-hidden', 'true');
        for (let i = 1; i <= 4; i++) bars.appendChild(el('i', i <= trust.level ? 'on' : ''));
        badge.appendChild(bars);
        badge.appendChild(el('span', 'trust-label', trust.label));
        box.appendChild(badge);

        if (trust.level > 2) return;

        const why = reasonText(trust.reasons, o.confusable);
        if (why) box.appendChild(el('p', 'trust-reason', why));

        const alts = (o.alts || []).slice(0, 3);
        if (alts.length) {
            const row = el('div', 'trust-alts');
            row.appendChild(el('span', 'trust-alts-title', 'Có thể là:'));
            alts.forEach((name) => row.appendChild(btn('trust-chip', '', name, () => o.onPick && o.onPick(name))));
            box.appendChild(row);
        }

        const acts = el('div', 'trust-actions');
        acts.appendChild(btn('trust-btn', 'fa-solid fa-camera-rotate', 'Chụp lại góc khác', () => o.onRetake && o.onRetake()));
        if (alts.length >= 2) acts.appendChild(btn('trust-btn', 'fa-solid fa-magnifying-glass', 'Tra cứu cách phân biệt', () => o.onCompare && o.onCompare(alts[0], alts[1])));
        box.appendChild(acts);
        if (o.retakeHint) box.appendChild(el('p', 'trust-hint', o.retakeHint));
    }

    // Danh sách nguồn + gợi ý tìm kiếm của Google (iframe sandbox, không chạy script).
    function renderSources(box, full) {
        if (!box || !full || !full.sources || !full.sources.length) return;
        const list = el('div', 'src-list');
        full.sources.forEach((s, i) => {
            const a = el('a', 'src-chip' + (s.official ? ' official' : ''));
            a.href = s.uri;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.appendChild(el('span', 'src-n', String(i + 1)));
            if (s.official) { const ic = el('i', 'fa-solid fa-landmark'); ic.setAttribute('aria-hidden', 'true'); a.appendChild(ic); }
            a.appendChild(el('span', 'src-title', s.title));
            if (s.official) a.title = 'Nguồn chính thống (cơ quan nhà nước / tổ chức quốc tế)';
            list.appendChild(a);
        });
        box.appendChild(list);
        if (full.searchHtml) {
            const f = document.createElement('iframe');
            f.className = 'src-suggest';
            f.title = 'Gợi ý tìm kiếm của Google';
            f.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');   // không có allow-scripts / allow-same-origin
            f.setAttribute('referrerpolicy', 'no-referrer');
            f.loading = 'lazy';
            f.srcdoc = full.searchHtml;
            box.appendChild(f);
        }
    }

    /**
     * Huy hiệu 3 trạng thái cho câu trả lời có tra cứu:
     *  grounded    : "Đã đối chiếu internet" + nguồn
     *  ai_only     : "Kiến thức chung của AI – chưa đối chiếu nguồn" + nút Kiểm chứng
     *  unavailable : như ai_only + "Hiện chưa tra cứu được."
     * o: { onVerify(), note }
     */
    function renderGroundBadge(box, full, o) {
        if (!box) return;
        o = o || {};
        box.textContent = '';
        const state = full && full.grounded ? 'grounded' : (full && full.groundingFailed ? 'unavailable' : 'ai_only');
        const wrap = el('div', 'ground-badge ' + state);

        const head = el('div', 'ground-head');
        const icon = el('i', state === 'grounded' ? 'fa-solid fa-circle-check' : state === 'unavailable' ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-circle-info');
        icon.setAttribute('aria-hidden', 'true');
        head.appendChild(icon);
        head.appendChild(el('span', 'ground-title', state === 'grounded' ? 'Đã đối chiếu internet' : 'Kiến thức chung của AI – chưa đối chiếu nguồn'));

        const tipBtn = btn('ground-info', '', 'i');
        tipBtn.setAttribute('aria-label', 'Greeny kiểm tra thông tin như thế nào?');
        const tip = el('div', 'ground-tip hidden', 'Greeny tra cứu Google và dẫn nguồn.\nNội dung có thể chưa đầy đủ – hãy xem nguồn để chắc chắn.');
        tipBtn.addEventListener('click', () => tip.classList.toggle('hidden'));
        head.appendChild(tipBtn);
        wrap.appendChild(head);
        wrap.appendChild(tip);

        if (state === 'unavailable') wrap.appendChild(el('p', 'ground-note', 'Hiện chưa tra cứu được.' + (' ' + ((full && full.groundingReason) || 'Không rõ nguyên nhân. Hãy thử lại sau.'))));
        else if (o.note) wrap.appendChild(el('p', 'ground-note', o.note));

        if (state === 'grounded') renderSources(wrap, full);
        else if (o.onVerify) wrap.appendChild(btn('trust-btn', 'fa-solid fa-magnifying-glass', 'Kiểm chứng bằng internet', () => o.onVerify(wrap)));
        box.appendChild(wrap);
    }

    root.ecoTrust = {
        assess, assessLive, BANDS, SHORT, LIVE_WORD, TAG2GROUP, MATERIAL2GROUP,
        reasonText, isOfficial, parseGrounding, insertAtBytes, speakable,
        richText, renderBadge, renderSources, renderGroundBadge
    };
})();
