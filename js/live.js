// live.js — Greeny Live: nhận diện NHIỀU vật thể theo thời gian thực + trò chuyện bằng giọng nói rảnh tay.
//
//   camera -> YOLO (ONNX, chạy trên máy) -> theo dõi vật thể ổn định -> khung + nhãn + nhóm rác gợi ý
//   micro  -> nhận dạng tiếng Việt -> Gemini (kèm danh sách vật thể + khung hình hiện tại) -> đọc to câu trả lời
//
// VOICE CHAT REALTIME là chức năng RIÊNG, độc lập với "giọng nói -> chữ" ở ô chat (js/stt.js):
// module này tự có bộ nhận dạng giọng nói (listenOnce bên dưới); chỉ dùng ecoVoice để ĐỌC câu trả lời.
//
// Đây là chuỗi "gần realtime" (phát hiện ~3-8 khung/giây tùy máy; hội thoại theo lượt nói), không dùng Gemini Live WebSocket.
// Khung hình chỉ được gửi cho Gemini khi bạn hỏi (và có thể tắt bằng nút con mắt), không gửi liên tục.
(() => {
    'use strict';

    const TARGET_FRAME_MS = 120;        // nhịp vòng lặp phát hiện (nhanh hơn nếu máy kịp)
    const WORK_MAX = 640;               // cạnh dài tối đa của ảnh đưa vào YOLO
    const SEND_MAX = 512;               // cạnh dài tối đa của ảnh gửi Gemini (nhỏ hơn -> tải lên nhanh trên 4G, Gemini vẫn nhìn rõ)
    const SEND_QUALITY = 0.55;
    const MAX_TRACKS = 12;
    // minHits/showConf: chỉ hiện vật đã thấy ổn định qua >=3 khung và đủ chắc chắn -> bớt nhận sai thoáng qua.
    // voteDecay: nhãn của mỗi vật được "bỏ phiếu" theo thời gian, nhãn mới phải vượt trội mới đổi (tránh nhảy chai <-> cốc).
    const TRACK = { minHits: 3, maxAgeMs: 900, alpha: 0.4, matchIou: 0.3, crossIou: 0.5, showConf: 0.5, voteDecay: 0.75, switchRatio: 1.3 };
    const MIN_DET_CONF = 0.45;          // bỏ phát hiện yếu ngay từ đầu
    const MIN_AREA = 0.012;             // bỏ khung quá nhỏ (nhiễu), tính theo tỉ lệ diện tích khung hình
    const MAX_AREA = 0.9;               // bỏ khung phủ gần hết khung hình (thường là nền)
    const ASK_DEADLINE_MS = 18000;      // chờ Gemini tối đa ~18 giây rồi trả lời dự phòng
    const MAX_SILENT_LISTENS = 4;       // im lặng 4 lượt liên tiếp thì tắt chế độ nghe để khỏi kêu bíp mãi

    // Các lớp COCO không phải rác/đồ dùng cần phân loại (đồ nội thất, biển báo...) -> bỏ để khỏi gán nhầm "nhóm rác".
    const LIVE_IGNORE = new Set([
        'bicycle', 'traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'bench', 'skis', 'snowboard',
        'kite', 'baseball bat', 'baseball glove', 'chair', 'couch', 'bed', 'dining table', 'toilet', 'sink',
        'refrigerator', 'microwave', 'oven'
    ]);

    function keepDetection(d) {
        if (!d || !d.bboxRel || LIVE_IGNORE.has(d.class)) return false;
        if (d.confidence < (S.minDetConf ?? MIN_DET_CONF)) return false;
        const area = d.bboxRel.width * d.bboxRel.height;
        return area >= MIN_AREA && area <= MAX_AREA;
    }

    // Tỉ lệ % hiển thị = điểm cố định theo nhóm rác, dùng CHUNG với chế độ chụp ảnh.
    const scoreOf = (group) => (window.ecoScore ? window.ecoScore.forGroup(group) : 50);

    // ---------- Nhóm rác gợi ý nhanh cho các lớp COCO (Gemini sẽ giải thích chi tiết khi được hỏi) ----------
    const GROUPS = {
        tai_che: { label: 'tái chế', color: '#27C860' },
        huu_co: { label: 'hữu cơ', color: '#F59E0B' },
        nguy_hiem: { label: 'nguy hại', color: '#EF4444' },
        vo_co: { label: 'vô cơ', color: '#94A3B8' }
    };

    const WASTE_MAP = {
        bottle: 'tai_che', 'wine glass': 'tai_che', cup: 'tai_che', book: 'tai_che',
        fork: 'tai_che', knife: 'tai_che', spoon: 'tai_che', scissors: 'tai_che',
        banana: 'huu_co', apple: 'huu_co', orange: 'huu_co', broccoli: 'huu_co', carrot: 'huu_co',
        sandwich: 'huu_co', 'hot dog': 'huu_co', pizza: 'huu_co', donut: 'huu_co', cake: 'huu_co', 'potted plant': 'huu_co',
        laptop: 'nguy_hiem', 'cell phone': 'nguy_hiem', keyboard: 'nguy_hiem', mouse: 'nguy_hiem',
        remote: 'nguy_hiem', tv: 'nguy_hiem', microwave: 'nguy_hiem', oven: 'nguy_hiem',
        toaster: 'nguy_hiem', 'hair drier': 'nguy_hiem', clock: 'nguy_hiem',
        // Mô hình rác riêng (8 nhóm chất liệu)
        cardboard: 'tai_che', paper: 'tai_che', glass: 'tai_che', metal: 'tai_che', plastic: 'tai_che',
        organic: 'huu_co', 'e-waste': 'nguy_hiem', medical: 'nguy_hiem'
    };

    // Mô hình rác chỉ biết CHẤT LIỆU và đoán chất liệu còn lẫn (kính <-> nhựa...): khi chưa đủ chắc chỉ nói tên nhóm thùng rác.
    const MATERIAL_NAME_MIN_CONF = 0.6;
    const isWasteModel = () => window.yoloDetector?.profileId === 'waste';
    // Lớp nhì luôn xuất hiện và điểm bầu của 2 lớp sát nhau (hoặc độ chênh YOLO nhỏ) -> đang phân vân giữa 2 chất liệu.
    function runnerUp(t) {
        const ks = Object.keys(t.votes).sort((a, b) => t.votes[b].score - t.votes[a].score);
        return ks.length > 1 ? t.votes[ks[1]] : null;
    }
    function isAmbiguous(t) {
        if (!t.hits || (t.altHits || 0) < 0.6 * t.hits) return false;
        const ru = runnerUp(t);
        const lead = t.votes[t.class];
        const close = !!(ru && lead && ru.score * TRACK.switchRatio > lead.score);
        return close || (t.margin != null && t.margin < 0.12);
    }
    function nameOf(t) {
        if (isWasteModel() && (t.conf < MATERIAL_NAME_MIN_CONF || isAmbiguous(t))) return `Vật ${GROUPS[t.group].label}`;
        return t.classVi;
    }
    // Mức chữ thay cho số %: chắc chắn / tương đối / chưa chắc (tính từ độ tin cậy + độ chênh của YOLO).
    function liveLevel(t) {
        const T = window.ecoTrust;
        if (!T) return { level: 2, word: 'tương đối' };
        let level = T.assessLive(t).level;
        if (isAmbiguous(t)) level = Math.min(level, 2);
        return { level, word: T.LIVE_WORD[level] };
    }

    // Ngưỡng phụ thuộc mô hình: mô hình rác cho điểm tin cậy thấp hơn mô hình COCO.
    function tuneForModel(avgInferMs) {
        const waste = isWasteModel();
        TRACK.showConf = waste ? 0.4 : 0.5;
        S.minDetConf = waste ? 0.35 : 0.45;
        // Mô hình nặng chạy chậm (vài giây/khung): giữ vật lâu hơn và chỉ cần thấy 2 lần là hiện.
        const slow = avgInferMs > 700;
        TRACK.minHits = slow ? 2 : 3;
        TRACK.maxAgeMs = Math.max(900, Math.round(avgInferMs * 2.6));
    }

    const groupOf = (cls) => WASTE_MAP[cls] || 'vo_co';

    const $ = (id) => document.getElementById(id);
    const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

    // ---------- Theo dõi vật thể (thuần túy, dễ kiểm thử) ----------
    let nextTrackId = 0;

    function iou(a, b) {
        const x1 = Math.max(a.x, b.x);
        const y1 = Math.max(a.y, b.y);
        const x2 = Math.min(a.x + a.width, b.x + b.width);
        const y2 = Math.min(a.y + a.height, b.y + b.height);
        const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
        const union = a.width * a.height + b.width * b.height - inter;
        return union > 0 ? inter / union : 0;
    }

    // Cập nhật phiếu bầu nhãn của một vật; chỉ đổi nhãn hiển thị khi nhãn mới vượt trội rõ rệt.
    function castVote(t, d, opts) {
        for (const k of Object.keys(t.votes)) t.votes[k].score *= opts.voteDecay;
        const v = t.votes[d.class] || (t.votes[d.class] = { score: 0, conf: d.confidence, classVi: d.classVi || d.class });
        v.score += d.confidence;
        v.conf = v.conf * (1 - opts.alpha) + d.confidence * opts.alpha;

        let leader = t.class;
        for (const k of Object.keys(t.votes)) if (t.votes[k].score > t.votes[leader].score) leader = k;
        if (leader !== t.class && t.votes[leader].score > t.votes[t.class].score * opts.switchRatio) {
            t.class = leader;
            t.classVi = t.votes[leader].classVi;
            t.group = groupOf(leader);
        }
        t.conf = t.votes[t.class].conf;
    }

    // Ghép phát hiện mới vào các track cũ (IoU cao) để khung không nhấp nháy và nhãn ổn định.
    function updateTracks(tracks, dets, now, opts = TRACK) {
        tracks.forEach((t) => { t._matched = false; });

        for (const d of dets) {
            let best = null;
            let bestIou = 0;
            for (const t of tracks) {
                if (t._matched) continue;
                const v = iou(t.box, d.bboxRel);
                const need = t.class === d.class ? opts.matchIou : (opts.crossIou ?? opts.matchIou);
                if (v >= need && v > bestIou) { bestIou = v; best = t; }
            }
            if (best) {
                const a = opts.alpha;
                best._matched = true;
                best.box = {
                    x: best.box.x * (1 - a) + d.bboxRel.x * a,
                    y: best.box.y * (1 - a) + d.bboxRel.y * a,
                    width: best.box.width * (1 - a) + d.bboxRel.width * a,
                    height: best.box.height * (1 - a) + d.bboxRel.height * a
                };
                best.hits++;
                best.lastSeen = now;
                best.margin = (best.margin ?? 1) * (1 - a) + (d.margin ?? 1) * a;       // độ chênh giữa lớp nhất và lớp nhì của YOLO
                if (d.alt) best.altHits = (best.altHits || 0) + 1;                      // số khung có lớp nhì gần bằng lớp nhất
                castVote(best, d, opts);
            } else {
                tracks.push({
                    id: ++nextTrackId,
                    class: d.class,
                    classVi: d.classVi || d.class,
                    box: { ...d.bboxRel },
                    conf: d.confidence,
                    margin: d.margin ?? 1,
                    altHits: d.alt ? 1 : 0,
                    votes: { [d.class]: { score: d.confidence, conf: d.confidence, classVi: d.classVi || d.class } },
                    hits: 1,
                    lastSeen: now,
                    group: groupOf(d.class),
                    _matched: true
                });
            }
        }
        return tracks.filter((t) => now - t.lastSeen <= opts.maxAgeMs);
    }

    const visibleTracks = (tracks, opts = TRACK) =>
        tracks.filter((t) => t.hits >= opts.minHits && t.conf >= (opts.showConf || 0)).sort((a, b) => b.conf - a.conf).slice(0, MAX_TRACKS);

    function positionOf(box) {
        const cx = box.x + box.width / 2;
        return cx < 0.33 ? 'bên trái' : cx > 0.66 ? 'bên phải' : 'ở giữa';
    }

    // Tóm tắt cho Gemini: mỗi dòng một vật.
    function summarize(tracks) {
        const list = visibleTracks(tracks);
        if (!list.length) return 'Máy chưa phát hiện được vật thể nào (hãy dựa vào ảnh nếu có).';
        return list.map((t) => {
            const ru = isAmbiguous(t) ? runnerUp(t) : null;
            return `- ${t.classVi} (${positionOf(t.box)}, mức chắc chắn của máy: ${liveLevel(t).word}${ru ? `, dễ nhầm với ${ru.classVi}` : ''}) → gợi ý nhóm: rác ${GROUPS[t.group].label}`;
        }).join('\n');
    }

    // Đổi khung tương đối (0..1 trên khung hình video) sang tọa độ hiển thị với object-fit: cover.
    function mapBox(box, vw, vh, cw, ch) {
        const scale = Math.max(cw / vw, ch / vh);
        const ox = (cw - vw * scale) / 2;
        const oy = (ch - vh * scale) / 2;
        return { x: ox + box.x * vw * scale, y: oy + box.y * vh * scale, w: box.width * vw * scale, h: box.height * vh * scale };
    }

    // ---------- Trạng thái ----------
    const S = {
        running: false,
        voice: false,                 // chế độ trò chuyện rảnh tay
        state: 'idle',                // idle | listening | thinking | speaking
        stream: null,
        facing: 'environment',
        tracks: [],
        history: [],                  // các lượt hội thoại (chỉ văn bản) gửi kèm cho Gemini
        sendFrame: true,
        speakReplies: true,
        detectorReady: false,
        loopTimer: null,
        rec: null,
        askId: 0,
        work: null,
        selectedClass: null,          // lớp vật thể đang được chọn xem chi tiết
        avgInferMs: 0,                // thời gian nhận diện trung bình mỗi khung (ms), để chỉnh bộ theo dõi
        minDetConf: MIN_DET_CONF,
        chipSig: '',                  // chữ ký danh sách nhãn (chỉ dựng lại khi thay đổi, để chạm không bị mất)
        fails: 0,                     // số lần liên tiếp Gemini không trả lời được
        silent: 0,                    // số lượt nghe liên tiếp không có tiếng nói
        heard: false,                 // đã nhận được ít nhất một câu nói (để phân biệt "mất quyền micro" với "iOS đòi chạm lại")
        speakTimer: null              // chốt chặn khi giọng đọc không báo "xong" (hay gặp trên điện thoại)
    };

    // ---------- Giao diện ----------
    const STATE_LABEL = {
        idle: 'Trò chuyện',
        listening: 'Đang nghe…',
        thinking: 'Đang nghĩ…',
        speaking: 'Chạm để ngắt'
    };

    function setStatus(msg) {
        const el = $('live-status');
        if (el) el.textContent = msg;
    }

    function setState(st) {
        S.state = st;
        const mic = $('live-mic-btn');
        if (mic) {
            mic.dataset.state = st;
            mic.classList.toggle('active', S.voice);
        }
        const label = $('live-mic-label');
        if (label) label.textContent = S.voice || st !== 'idle' ? STATE_LABEL[st] || STATE_LABEL.idle : STATE_LABEL.idle;
    }

    function setUser(text, interim) {
        const el = $('live-user');
        if (!el) return;
        el.textContent = text ? `Bạn: ${text}` : '';
        el.classList.toggle('interim', !!interim);
    }

    function setBot(text) {
        const el = $('live-bot');
        if (el) el.textContent = text;
    }

    const GROUP_TIP = {
        tai_che: 'Thường là rác tái chế: làm sạch, làm khô rồi bỏ vào thùng rác tái chế.',
        huu_co: 'Thường là rác hữu cơ: bỏ vào thùng rác hữu cơ hoặc ủ phân compost.',
        nguy_hiem: 'Có thể là rác nguy hại/điện tử: không vứt chung rác thường, hãy mang đến điểm thu gom riêng.',
        vo_co: 'Thường là rác vô cơ (rác còn lại): bỏ đúng thùng, không xả ra môi trường.'
    };

    function renderDetail() {
        const box = $('live-detail');
        if (!box) return;
        const list = visibleTracks(S.tracks).filter((t) => t.class === S.selectedClass);
        if (!S.selectedClass || !list.length) {
            S.selectedClass = null;
            box.classList.add('hidden');
            return;
        }
        const t = list[0];
        const g = GROUPS[t.group];
        $('live-detail-name').textContent = list.length > 1 ? `${nameOf(t)} ×${list.length}` : nameOf(t);
        const gl = $('live-detail-group');
        gl.textContent = `rác ${g.label} · ${liveLevel(t).word}`;
        gl.style.setProperty('--c', g.color);
        $('live-detail-tip').textContent = GROUP_TIP[t.group];
        box.classList.remove('hidden');
    }

    function selectClass(cls) {
        S.selectedClass = S.selectedClass === cls ? null : cls;
        S.chipSig = '';
        renderChips();
        render();
    }

    function renderChips() {
        const box = $('live-chips');
        if (!box) return;
        const list = visibleTracks(S.tracks);
        const counts = new Map();
        list.forEach((t) => {
            const c = counts.get(t.class) || { t, n: 0 };
            c.n++;
            counts.set(t.class, c);
        });
        if (S.selectedClass && !counts.has(S.selectedClass)) S.selectedClass = null;

        const sig = [...counts.entries()].map(([k, v]) => `${k}:${v.n}:${nameOf(v.t)}`).join('|') + `#${S.selectedClass || ''}#${S.detectorReady ? 1 : 0}`;
        if (sig !== S.chipSig) {
            S.chipSig = sig;
            box.textContent = '';
            counts.forEach(({ t, n }, cls) => {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'live-chip' + (S.selectedClass === cls ? ' active' : '');
                chip.style.setProperty('--c', GROUPS[t.group].color);
                chip.textContent = `${nameOf(t)}${n > 1 ? ' ×' + n : ''} · ${GROUPS[t.group].label}`;
                chip.addEventListener('click', () => selectClass(cls));
                box.appendChild(chip);
            });
            if (!counts.size && S.detectorReady) {
                const hint = document.createElement('span');
                hint.className = 'live-chip empty';
                hint.textContent = 'Hướng camera vào vật cần xem';
                box.appendChild(hint);
            }
        }
        renderDetail();
    }

    function render() {
        const video = $('live-video');
        const canvas = $('live-overlay');
        if (!video || !canvas) return;

        const dpr = window.devicePixelRatio || 1;
        const cw = canvas.clientWidth;
        const ch = canvas.clientHeight;
        if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
            canvas.width = Math.round(cw * dpr);
            canvas.height = Math.round(ch * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cw, ch);

        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) return;

        visibleTracks(S.tracks).forEach((t) => {
            const b = mapBox(t.box, vw, vh, cw, ch);
            const color = GROUPS[t.group].color;
            const dim = S.selectedClass && t.class !== S.selectedClass;
            const hot = S.selectedClass && t.class === S.selectedClass;
            ctx.globalAlpha = dim ? 0.35 : 1;

            ctx.lineWidth = hot ? 5 : 3;
            ctx.strokeStyle = color;
            ctx.fillStyle = color + '22';
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(b.x, b.y, b.w, b.h, 10);
            else ctx.rect(b.x, b.y, b.w, b.h);
            ctx.fill();
            ctx.stroke();

            const label = `${nameOf(t)} · ${liveLevel(t).word}`;
            ctx.font = '700 13px Inter, sans-serif';
            const tw = ctx.measureText(label).width;
            const ly = Math.max(0, b.y - 24);
            ctx.fillStyle = color;
            ctx.fillRect(b.x, ly, tw + 14, 22);
            ctx.fillStyle = '#fff';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, b.x + 7, ly + 11);
            ctx.globalAlpha = 1;
        });
    }

    // ---------- Khung hình ----------
    function drawToWork(video) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const scale = Math.min(1, WORK_MAX / Math.max(vw, vh));
        const w = Math.max(1, Math.round(vw * scale));
        const h = Math.max(1, Math.round(vh * scale));
        if (!S.work) S.work = document.createElement('canvas');
        if (S.work.width !== w) S.work.width = w;
        if (S.work.height !== h) S.work.height = h;
        S.work.getContext('2d').drawImage(video, 0, 0, w, h);
        return S.work;
    }

    function grabFrameBase64() {
        const video = $('live-video');
        if (!video || !video.videoWidth) return null;
        try {
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            const scale = Math.min(1, SEND_MAX / Math.max(vw, vh));
            const w = Math.max(1, Math.round(vw * scale));
            const h = Math.max(1, Math.round(vh * scale));
            if (!S.sendCanvas) S.sendCanvas = document.createElement('canvas');
            if (S.sendCanvas.width !== w) S.sendCanvas.width = w;
            if (S.sendCanvas.height !== h) S.sendCanvas.height = h;
            S.sendCanvas.getContext('2d').drawImage(video, 0, 0, w, h);
            const url = S.sendCanvas.toDataURL('image/jpeg', SEND_QUALITY);
            return url.split(',')[1] || null;
        } catch (e) {
            return null;
        }
    }

    // ---------- Vòng lặp phát hiện ----------
    async function loop() {
        if (!S.running) return;
        const t0 = performance.now();
        try {
            const video = $('live-video');
            if (video && video.videoWidth > 0 && video.readyState >= 2) {
                if (S.detectorReady && window.yoloDetector) {
                    const tInfer = performance.now();
                    const dets = await window.yoloDetector.detectFrame(drawToWork(video));
                    if (dets) {
                        const ms = performance.now() - tInfer;
                        S.avgInferMs = S.avgInferMs ? S.avgInferMs * 0.7 + ms * 0.3 : ms;
                        tuneForModel(S.avgInferMs);
                    }
                    if (dets && S.running) S.tracks = updateTracks(S.tracks, dets.filter(keepDetection).slice(0, 12), Date.now());
                }
                render();
                renderChips();
            }
        } catch (e) {
            console.warn('[Live] lỗi vòng lặp:', e);
        }
        if (!S.running) return;
        const dt = performance.now() - t0;
        // Nhận diện chạy trên luồng chính: nếu mỗi khung tốn nhiều thời gian, nghỉ tương ứng để trình duyệt kịp
        // xử lý micro, mạng, giọng đọc và cảm ứng. Khi đang hỏi đáp (nghe/nghĩ/nói) nghỉ nhiều hơn để ưu tiên phản hồi.
        const busy = S.state !== 'idle';
        const breathe = S.avgInferMs > 250 ? S.avgInferMs * (busy ? 1.2 : 0.35) : 0;
        const wait = Math.max(busy ? 120 : 30, TARGET_FRAME_MS - dt, breathe);
        S.loopTimer = setTimeout(loop, wait);
    }

    async function openCamera() {
        const placeholder = $('live-placeholder');
        if (!navigator.mediaDevices?.getUserMedia) {
            if (placeholder) { placeholder.textContent = 'Trình duyệt không hỗ trợ camera (cần HTTPS).'; placeholder.style.display = 'flex'; }
            return false;
        }
        try {
            S.stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: S.facing, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: false
            });
            if (!S.running) { S.stream.getTracks().forEach((t) => t.stop()); S.stream = null; return false; }
            const video = $('live-video');
            video.srcObject = S.stream;
            if (video.play) video.play().catch(() => {});
            if (placeholder) placeholder.style.display = 'none';
            return true;
        } catch (e) {
            console.error('[Live] camera:', e);
            if (placeholder) { placeholder.textContent = 'Không thể truy cập camera. Hãy cấp quyền rồi thử lại.'; placeholder.style.display = 'flex'; }
            return false;
        }
    }

    async function start() {
        if (S.running) return;
        S.running = true;
        S.tracks = [];
        setUser('');
        setState('idle');
        setStatus('Đang khởi động camera…');

        const ok = await openCamera();
        if (!ok) { setStatus('Chưa có camera'); }

        // nạp mô hình nhận diện (nếu lỗi vẫn trò chuyện được, Greeny nhìn khung hình)
        const yolo = window.yoloDetector;
        if (yolo) {
            setStatus('Đang tải mô hình nhận diện…');
            let ready = yolo.isReady;
            if (!ready) { try { ready = await yolo.init(); } catch (e) { ready = false; } }
            S.detectorReady = !!ready && typeof yolo.detectFrame === 'function';
            setStatus(S.detectorReady ? 'Đang nhận diện trực tiếp' : 'Không tải được mô hình — Greeny vẫn có thể nhìn khung hình');
        } else {
            setStatus('Chưa có mô hình nhận diện — Greeny vẫn có thể nhìn khung hình');
        }

        if (S.running) loop();
    }

    function stop() {
        S.running = false;
        S.voice = false;
        S.askId++;
        clearTimeout(S.loopTimer);
        clearTimeout(S.speakTimer);
        S.fails = 0; S.silent = 0; S.heard = false;
        if (S.rec) { try { S.rec.abort(); } catch (e) { /* bỏ qua */ } S.rec = null; }
        window.ecoVoice?.stop();
        if (S.stream) { S.stream.getTracks().forEach((t) => t.stop()); S.stream = null; }
        const video = $('live-video');
        if (video) video.srcObject = null;
        S.tracks = [];
        setState('idle');
        const canvas = $('live-overlay');
        canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
        const box = $('live-chips');
        if (box) box.textContent = '';
        S.selectedClass = null;
        S.chipSig = '';
        $('live-detail')?.classList.add('hidden');
    }

    async function flip() {
        if (!S.running) return;
        if (S.stream) { S.stream.getTracks().forEach((t) => t.stop()); S.stream = null; }
        S.facing = S.facing === 'environment' ? 'user' : 'environment';
        S.tracks = [];
        await openCamera();
    }

    // ---------- Chip "Kiểm chứng": chạy câu hỏi gần nhất qua Gemini có tra cứu Google và hiện nguồn ----------
    function showVerify(on) {
        $('live-verify-btn')?.classList.toggle('hidden', !on);
        if (!on) $('live-verify-box')?.classList.add('hidden');
    }

    async function verifyLast() {
        const gem = window.ecoGemini;
        const T = window.ecoTrust;
        const box = $('live-verify-box');
        const out = $('live-verify-out');
        if (!S.lastQ || !gem || !T || !box || !out) return;
        box.classList.remove('hidden');
        out.textContent = '';
        const wait = document.createElement('p');
        wait.textContent = 'Đang tra cứu internet...';
        out.appendChild(wait);
        try {
            const q = `${S.lastQ}\nBối cảnh: người dùng đang chỉ camera vào các vật sau (máy nhận diện có thể sai):\n${summarize(S.tracks)}`;
            const full = await gem._askGrounded(q, true);
            out.textContent = '';
            const p = document.createElement('p');
            T.richText(p, full.cited);
            out.appendChild(p);
            const badge = document.createElement('div');
            out.appendChild(badge);
            T.renderGroundBadge(badge, full, { note: !full.grounded && !full.groundingFailed ? 'Mình chưa tìm thấy nguồn xác nhận cho nội dung này.' : '' });
        } catch (e) {
            console.warn('[Live] Kiểm chứng lỗi:', e);
            out.textContent = '';
            const p = document.createElement('p');
            p.textContent = 'Hiện chưa tra cứu được. Bạn thử lại sau nhé.';
            out.appendChild(p);
        }
    }

    // ---------- Hội thoại với Greeny ----------
    function buildSystem() {
        return 'Bạn là Greeny — trợ lý môi trường của ứng dụng ViEcoLens — đang trò chuyện bằng GIỌNG NÓI với người dùng qua camera trực tiếp. ' +
            'Trả lời bằng tiếng Việt, tự nhiên như đang nói chuyện, tối đa 3 câu ngắn, KHÔNG dùng markdown, emoji hay gạch đầu dòng. ' +
            'Khi được hỏi về vật trong camera, dựa vào danh sách vật thể máy phát hiện bên dưới (có thể sai — hãy đối chiếu với ảnh nếu có) ' +
            'và hướng dẫn cách phân loại / xử lý (rác tái chế, hữu cơ, nguy hại, vô cơ). Nếu câu hỏi không liên quan, trả lời ngắn rồi nhẹ nhàng gợi ý quay lại chủ đề môi trường. ' +
            'Không bao giờ đọc con số phần trăm. Nếu máy chưa chắc, nói rõ "mình chưa chắc, có thể là ...". ' +
            'Nếu người dùng hỏi về số liệu hoặc quy định pháp lý, chỉ nêu "mình trả lời theo kiến thức chung, bạn bấm Kiểm chứng để xem nguồn", không bịa số liệu.\n\n' +
            'Vật thể đang thấy:\n' + summarize(S.tracks);
    }

    // Trả lời dự phòng bằng dữ liệu nhận diện trên máy khi Gemini không phản hồi (mạng yếu, quá tải...).
    function localAnswer() {
        const list = visibleTracks(S.tracks);
        if (!list.length) return 'Mình chưa nhìn thấy vật nào rõ ràng. Bạn đưa camera lại gần vật cần xem nhé.';
        const names = [...new Set(list.map((t) => t.classVi))].slice(0, 4).join(', ');
        const first = list[0];
        return `Mình đang thấy ${names}. ${first.classVi}: ${GROUP_TIP[first.group]}`;
    }

    // Hiện chữ + đọc to câu trả lời, rồi chuyển sang lượt kế tiếp.
    function deliver(my, reply, ok) {
        setBot(clip(reply.replace(/[*_`#>]+/g, ' '), 600));
        clearTimeout(S.speakTimer);
        if (S.speakReplies && window.ecoVoice) {
            setState('speaking');
            // Điện thoại đôi khi không bắn sự kiện "đọc xong" -> tự chuyển lượt sau thời gian hợp lý.
            const ms = Math.min(60000, 8000 + reply.length * 130);
            S.speakTimer = setTimeout(() => {
                if (my !== S.askId || !S.running || S.state !== 'speaking') return;
                window.ecoVoice?.stop();
                afterReply(my, ok);
            }, ms);
            try {
                window.ecoVoice.speak(reply, 'live-screen', {
                    onDone: () => { clearTimeout(S.speakTimer); afterReply(my, ok); }
                });
            } catch (err) {                                          // lỗi giọng đọc không được làm treo lượt hội thoại
                console.warn('[Live] đọc to lỗi:', err);
                clearTimeout(S.speakTimer);
                afterReply(my, ok);
            }
        } else {
            afterReply(my, ok);
        }
    }

    async function ask(rawText) {
        const text = clip(rawText, 300);
        if (!text || !S.running) return;
        const ai = window.ecoAI;
        const my = ++S.askId;
        clearTimeout(S.speakTimer);
        S.silent = 0;

        setUser(text);
        setState('thinking');
        S.lastQ = text;
        showVerify(false);

        if (!ai) { setBot('Chưa nạp được module AI.'); return afterReply(my, false); }

        const parts = [{ text }];
        if (S.sendFrame) {
            const img = grabFrameBase64();
            if (img) parts.push({ inlineData: { mimeType: 'image/jpeg', data: img } });
        }

        try {
            // Có hạn chót cứng: dù mạng điện thoại chậm, vài chục giây sau vẫn có câu trả lời (không treo ở "Đang nghĩ…").
            const reply = await Promise.race([
                ai.chat({
                    system: buildSystem(),
                    contents: [...S.history.slice(-4), { role: 'user', parts }],
                    temperature: 0.6,
                    maxOutputTokens: 300,
                    fast: true,
                    deadlineMs: ASK_DEADLINE_MS
                }),
                new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), ASK_DEADLINE_MS + 4000))
            ]);
            if (my !== S.askId || !S.running) return;               // đã bị ngắt hoặc thoát màn hình

            S.fails = 0;
            showVerify(true);
            S.history.push({ role: 'user', parts: [{ text }] }, { role: 'model', parts: [{ text: reply }] });
            S.history = S.history.slice(-12);
            deliver(my, reply, true);
        } catch (e) {
            if (my !== S.askId || !S.running) return;
            console.warn('[Live] Gemini lỗi:', e);

            if (e.code === 'nokey' || e.code === 'badkey') {         // lỗi cấu hình: không thể tự khỏi -> dừng hẳn
                setBot(e.code === 'nokey' ? 'Chưa có API Key Gemini để trò chuyện.' : 'API Key Gemini không hợp lệ.');
                S.voice = false;
                setState('idle');
                return;
            }

            // Lỗi tạm thời (quá tải, mạng chậm...): vẫn trả lời bằng dữ liệu trên máy để người dùng không bị im lặng.
            S.fails++;
            const why = e.code === 'quota' ? 'Greeny đang hết hạn mức AI nên mình trả lời nhanh bằng dữ liệu trên máy. '
                : 'Greeny đang bận nên mình trả lời nhanh bằng dữ liệu trên máy. ';
            if (S.fails >= 3) S.voice = false;                       // lỗi liên tục thì thôi chế độ rảnh tay để không lặp vô hạn
            deliver(my, why + localAnswer(), S.fails < 3);
        }
    }

    // Sau khi Greeny trả lời xong: rảnh tay thì nghe tiếp, không thì về trạng thái chờ.
    function afterReply(id, ok) {
        if (id !== S.askId || !S.running) return;
        clearTimeout(S.speakTimer);
        if (S.voice && ok) setTimeout(() => { if (id === S.askId && S.voice && S.running && S.state !== 'listening') beginListening(); }, 150);
        else setState('idle');
    }

    // Nghe MỘT câu bằng SpeechRecognition riêng của Greeny Live (không dùng chung với ô chat).
    // Trả về { stop(), abort() } hoặc null nếu không bắt đầu được.
    function listenOnce({ onInterim, onFinal, onEnd, onError } = {}) {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) { if (onError) onError({ error: 'unsupported' }); if (onEnd) onEnd(); return null; }
        const rec = new SR();
        rec.lang = 'vi-VN';
        rec.interimResults = true;
        rec.continuous = false;
        rec.maxAlternatives = 1;

        let transcript = '';
        let aborted = false;
        let delivered = false;         // chỉ gửi câu hỏi đi MỘT lần
        let ended = false;
        let silenceTimer = null;       // hết nói một lúc -> tự chốt câu (Android/iOS hay không bắn isFinal/onend đúng lúc)
        let hardTimer = null;          // chốt chặn cứng: không bao giờ treo ở trạng thái nghe

        const clearTimers = () => { clearTimeout(silenceTimer); clearTimeout(hardTimer); };
        const stopRec = () => { try { rec.stop(); } catch (e) { /* bỏ qua */ } };
        const deliver = () => {
            if (delivered || aborted || !transcript) return;
            delivered = true;
            clearTimers();
            if (onFinal) onFinal(transcript);
        };
        const finish = () => {
            if (ended) return;
            ended = true;
            clearTimers();
            deliver();
            if (onEnd) onEnd();
        };

        rec.onresult = (e) => {
            transcript = Array.from(e.results).map((r) => r[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
            if (onInterim) onInterim(transcript);
            clearTimeout(silenceTimer);
            const last = e.results[e.results.length - 1];
            if (last && last.isFinal) { deliver(); stopRec(); }
            else silenceTimer = setTimeout(() => { deliver(); stopRec(); }, 1000);
        };
        rec.onerror = (e) => { if (e.error !== 'aborted' && onError) onError(e); };
        rec.onend = finish;

        try {
            rec.start();
        } catch (err) {
            if (onError) onError({ error: 'start' });
            finish();
            return null;
        }
        hardTimer = setTimeout(() => { stopRec(); setTimeout(finish, 1500); }, 15000);
        return {
            stop() { stopRec(); },
            abort() { aborted = true; clearTimers(); try { rec.abort(); } catch (e) { /* bỏ qua */ } }
        };
    }

    function beginListening() {
        if (!S.voice || !S.running) return;

        setState('listening');
        setUser('');
        let handle = null;
        handle = S.rec = listenOnce({
            onInterim: (t) => setUser(t, true),
            onFinal: (t) => { S.heard = true; S.silent = 0; ask(t); },
            onError: (e) => {
                if (e.error === 'unsupported') {
                    S.voice = false;
                    setBot('Trình duyệt chưa hỗ trợ nhận dạng giọng nói. Hãy dùng Chrome/Edge hoặc gõ câu hỏi bên dưới.');
                } else if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
                    S.voice = false;
                    // Safari trên iPhone chỉ cho bật mic khi người dùng chạm -> sau câu trả lời cần chạm micro lại.
                    setBot(S.heard ? 'Chạm vào micro để nói tiếp nhé.' : 'Chưa cấp quyền micro cho trang này (hoặc trình duyệt không cho nhận giọng nói). Bạn có thể gõ câu hỏi bên dưới.');
                } else if (e.error === 'audio-capture') {
                    S.voice = false;
                    setBot('Không mở được micro. Hãy kiểm tra quyền micro rồi thử lại, hoặc gõ câu hỏi bên dưới.');
                } else if (e.error === 'network') {
                    S.voice = false;
                    setBot('Lỗi mạng khi nhận dạng giọng nói. Bạn thử lại hoặc gõ câu hỏi bên dưới nhé.');
                }
            },
            onEnd: () => {
                if (S.rec === handle) S.rec = null;
                if (S.voice && S.running && S.state === 'listening') {
                    // im lặng / chưa nói gì -> nghe tiếp, nhưng quá nhiều lượt im lặng thì tạm dừng (đỡ bíp liên tục trên Android)
                    if (++S.silent >= MAX_SILENT_LISTENS) {
                        S.voice = false;
                        S.silent = 0;
                        setBot('Mình chưa nghe thấy gì nên tạm dừng nghe. Chạm vào micro để nói tiếp nhé.');
                        setState('idle');
                        return;
                    }
                    setTimeout(beginListening, 200);
                } else if (!S.voice && S.state === 'listening') setState('idle');
            }
        });
        if (!S.rec && S.state === 'listening') { S.voice = false; setState('idle'); }
    }

    function stopVoiceMode() {
        S.voice = false;
        S.askId++;
        clearTimeout(S.speakTimer);
        if (S.rec) { try { S.rec.abort(); } catch (e) { /* bỏ qua */ } S.rec = null; }
        window.ecoVoice?.stop();
        setState('idle');
    }

    function onMic() {
        if (!S.running) return;
        try { window.ecoVoice && window.ecoVoice.unlock && window.ecoVoice.unlock(); } catch (e) { /* bỏ qua */ }
        if (!S.voice) {
            S.voice = true;
            S.silent = 0;
            S.fails = 0;
            window.ecoVoice?.stop();
            beginListening();
            return;
        }
        if (S.state === 'speaking') {                               // ngắt lời Greeny, chuyển sang nghe
            S.askId++;
            clearTimeout(S.speakTimer);
            window.ecoVoice?.stop();
            beginListening();
            return;
        }
        stopVoiceMode();                                            // đang nghe / nghĩ -> thoát chế độ rảnh tay
    }

    // ---------- Khởi tạo ----------
    function init() {
        if (!$('live-screen') || $('live-screen').dataset.bound) return;
        $('live-screen').dataset.bound = '1';

        $('open-live-btn')?.addEventListener('click', () => window.navigateTo?.('live-screen'));
        $('close-live-btn')?.addEventListener('click', () => window.navigateTo?.('scan-screen'));
        $('live-flip-btn')?.addEventListener('click', flip);
        $('live-verify-btn')?.addEventListener('click', verifyLast);
        $('live-verify-close')?.addEventListener('click', () => $('live-verify-box')?.classList.add('hidden'));
        $('live-detail-close')?.addEventListener('click', () => { S.selectedClass = null; S.chipSig = ''; renderChips(); render(); });
        $('live-detail-ask')?.addEventListener('click', () => {
            const t = visibleTracks(S.tracks).find((x) => x.class === S.selectedClass);
            if (!t) return;
            window.ecoVoice?.stop();
            if (S.rec) { try { S.rec.abort(); } catch (err) { /* bỏ qua */ } S.rec = null; }
            ask(`Cho mình biết ${t.classVi} này là loại rác nào và nên xử lý thế nào?`);
        });
        $('live-mic-btn')?.addEventListener('click', onMic);

        $('live-frame-toggle')?.addEventListener('click', (e) => {
            S.sendFrame = !S.sendFrame;
            e.currentTarget.classList.toggle('off', !S.sendFrame);
            e.currentTarget.title = S.sendFrame ? 'Greeny đang xem khung hình khi bạn hỏi (chạm để tắt)' : 'Greeny không xem khung hình (chạm để bật)';
        });

        $('live-speak-toggle')?.addEventListener('click', (e) => {
            S.speakReplies = !S.speakReplies;
            e.currentTarget.classList.toggle('off', !S.speakReplies);
            if (!S.speakReplies) window.ecoVoice?.stop();
        });

        $('live-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const input = $('live-input');
            const text = input?.value.trim();
            if (!text) return;
            input.value = '';
            window.ecoVoice?.stop();
            if (S.rec) { try { S.rec.abort(); } catch (err) { /* bỏ qua */ } S.rec = null; }
            ask(text);
        });

        setState('idle');
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.ecoLive = {
        start, stop, ask, flip,
        // phục vụ kiểm thử
        updateTracks, visibleTracks, summarize, mapBox, groupOf, iou, positionOf, renderChips, selectClass,
        _state: S
    };
})();
