// edu.js — Eco Education: một ít kiến thức về xu hướng + Eco Social (bản thử nghiệm).
//
// Eco Social: người dùng đăng bài về tái chế / phân loại rác / sống xanh; AI (Gemini, chạy ở MÁY CHỦ) nhận xét theo 3 tiêu chí
// đóng góp - hợp lý - sáng tạo rồi mới cộng điểm. Hai bài giống nhau về nội dung từ cùng tài khoản chỉ được cộng điểm một lần.
// Mọi nội dung (kể cả bài của người khác) dựng bằng DOM + textContent, không bao giờ chèn thành HTML.
(() => {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const auth = () => window.ecoAuth;
    const POST_MIN = 30;
    const POST_MAX = 600;

    // Kiến thức tham khảo tổng quát (không phải văn bản pháp lý)
    const TOPICS = [
        { id: 'circular', icon: 'fa-arrows-spin', title: 'Kinh tế tuần hoàn',
          text: 'Thay vì "khai thác - sản xuất - vứt bỏ", kinh tế tuần hoàn thiết kế sản phẩm để dùng lâu, sửa được, tái sử dụng và tái chế, giữ vật liệu trong vòng đời càng lâu càng tốt.' },
        { id: '5r', icon: 'fa-recycle', title: '5R thay cho 3R',
          text: 'Refuse (từ chối thứ không cần), Reduce (giảm), Reuse (tái sử dụng), Recycle (tái chế), Rot (ủ rác hữu cơ). Ưu tiên theo thứ tự từ trên xuống: tránh phát sinh rác hiệu quả hơn xử lý rác.' },
        { id: 'ewaste', icon: 'fa-plug-circle-bolt', title: 'Rác điện tử và quyền sửa chữa',
          text: 'Điện thoại, pin, sạc hỏng chứa cả kim loại quý lẫn chất độc hại nên cần thu gom riêng. Xu hướng "quyền sửa chữa" thúc đẩy thiết kế dễ sửa, linh kiện thay được, kéo dài tuổi thọ thiết bị.' },
        { id: 'ai', icon: 'fa-camera-retro', title: 'AI hỗ trợ phân loại rác',
          text: 'Thị giác máy tính nhận diện vật liệu trên băng chuyền và trong ứng dụng như ViEcoLens. Vật bẩn, bị che hoặc giống nhau về hình dáng dễ bị nhầm, nên hệ thống tốt cần nói rõ mức chắc chắn và cho người dùng kiểm tra lại.' },
        { id: 'bioplastic', icon: 'fa-flask', title: 'Nhựa sinh học không tự biến mất',
          text: 'Nhiều loại "phân hủy sinh học" chỉ phân hủy tốt trong điều kiện ủ công nghiệp có kiểm soát nhiệt độ và độ ẩm; ngoài tự nhiên có thể tồn tại rất lâu. Hãy đọc kỹ nhãn và ưu tiên giảm đồ dùng một lần.' },
        { id: 'gamify', icon: 'fa-ranking-star', title: 'Sống xanh có động lực',
          text: 'Điểm, chuỗi ngày và huy hiệu giúp biến hành động nhỏ thành thói quen. Điều quan trọng là thưởng cho đóng góp thật, có giới hạn mỗi ngày để tránh "cày điểm".' }
    ];

    const ROADMAP = {
        icon: 'fa-users-gear', title: 'Hướng phát triển: Eco Social',
        text: 'Một nền tảng cộng đồng nơi mọi người đăng bài về tái chế, phân loại rác và mẹo sống xanh. AI nhận xét mức đóng góp, độ hợp lý và sáng tạo rồi cộng điểm; bài trùng nội dung từ cùng tài khoản chỉ được tính một lần. Hướng mở rộng: kèm ảnh, bình luận, thử thách theo trường hoặc khu phố và kiểm duyệt cộng đồng.'
    };

    const STATUS = {
        scored: 'Bài đã được chấm điểm',
        capped: 'Bài đã đăng nhưng không cộng thêm điểm hôm nay',
        duplicate: 'Bài trùng nội dung nên không cộng điểm',
        offtopic: 'Bài chưa liên quan đến môi trường nên không được đăng',
        rejected: 'Bài chưa phù hợp nên không được đăng'
    };

    let tab = 'learn';         // learn | social
    let feedTab = 'feed';      // feed | mine
    let busy = false;
    let lastResult = null;

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }
    function icon(cls) { const i = el('i', cls); i.setAttribute('aria-hidden', 'true'); return i; }
    function button(cls, label, onClick, iconCls) {
        const b = el('button', cls);
        b.type = 'button';
        if (iconCls) { b.appendChild(icon(iconCls)); b.appendChild(document.createTextNode(' ')); }
        b.appendChild(document.createTextNode(label));
        if (onClick) b.addEventListener('click', onClick);
        return b;
    }
    const toast = (m) => (auth() && auth().toast) ? auth().toast(m) : null;
    const isServer = () => !!(auth() && auth().isServerMode && auth().isServerMode());

    async function share(title, text) {
        const payload = { title, text: `${title}: ${text}\n— ViEcoLens`, url: location.origin };
        try {
            if (navigator.share) { await navigator.share(payload); return; }
        } catch (e) {
            if (e && e.name === 'AbortError') return;       // người dùng đóng hộp chia sẻ
        }
        try {
            await navigator.clipboard.writeText(`${payload.text}\n${payload.url}`);
            toast('Đã sao chép nội dung để chia sẻ.');
        } catch (e) {
            toast('Không chia sẻ được trên thiết bị này.');
        }
    }

    // ---------- Tab "Kiến thức" ----------
    function topicCard(t, extraCls) {
        const c = el('article', 'edu-card' + (extraCls ? ' ' + extraCls : ''));
        const head = el('div', 'edu-card-head');
        const ic = el('div', 'edu-card-icon'); ic.appendChild(icon('fa-solid ' + t.icon)); head.appendChild(ic);
        head.appendChild(el('h4', '', t.title));
        c.appendChild(head);
        c.appendChild(el('p', '', t.text));
        c.appendChild(button('edu-share', 'Chia sẻ', () => share(t.title, t.text), 'fa-solid fa-share-nodes'));
        return c;
    }

    function renderLearn(root) {
        root.appendChild(el('p', 'edu-intro', 'Kiến thức ngắn gọn về xu hướng bảo vệ môi trường. Nhấn "Chia sẻ" để gửi cho bạn bè. Đây là nội dung tham khảo tổng quát.'));
        const road = topicCard(ROADMAP, 'edu-road');
        road.appendChild(button('edu-go', 'Thử Eco Social ngay', () => { tab = 'social'; render(); }, 'fa-solid fa-arrow-right'));
        root.appendChild(road);
        TOPICS.forEach((t) => root.appendChild(topicCard(t)));
    }

    // ---------- Tab "Eco Social" ----------
    function scoreBar(label, v) {
        const r = el('div', 'edu-score');
        r.appendChild(el('span', '', label));
        const bar = el('div', 'edu-score-bar');
        const f = el('div', 'edu-score-fill'); f.style.width = Math.max(0, Math.min(10, v)) * 10 + '%';
        bar.appendChild(f); r.appendChild(bar);
        r.appendChild(el('b', '', String(v)));
        return r;
    }

    function renderResult(parent, p) {
        const c = el('div', 'edu-result ' + (p.points > 0 ? 'good' : 'neutral'));
        c.appendChild(el('strong', '', STATUS[p.status] || 'Kết quả'));
        if (p.scores) {
            c.appendChild(scoreBar('Đóng góp', p.scores.contribution));
            c.appendChild(scoreBar('Hợp lý', p.scores.reasonableness));
            c.appendChild(scoreBar('Sáng tạo', p.scores.creativity));
        }
        if (p.feedback) c.appendChild(el('p', 'edu-feedback', 'AI nhận xét: ' + p.feedback));
        c.appendChild(el('div', 'edu-points', p.points > 0 ? `+${p.points} Eco Points` : 'Không cộng điểm'));
        parent.appendChild(c);
    }

    function timeAgo(iso) {
        return window.ecoState && window.ecoState.timeAgo ? window.ecoState.timeAgo(iso) : '';
    }

    function postCard(p, mineList) {
        const c = el('article', 'edu-post');
        const head = el('div', 'edu-post-head');
        head.appendChild(el('strong', '', p.mine ? `${p.name} (bạn)` : p.name));
        head.appendChild(el('small', '', timeAgo(p.at)));
        c.appendChild(head);
        c.appendChild(el('p', 'edu-post-text', p.text));
        if (p.scores) {
            c.appendChild(el('div', 'edu-post-scores', `AI chấm · Đóng góp ${p.scores.contribution} · Hợp lý ${p.scores.reasonableness} · Sáng tạo ${p.scores.creativity}`));
        }
        if (p.feedback) c.appendChild(el('p', 'edu-post-fb', p.feedback));
        if (mineList) {
            const st = p.published ? 'Đang hiển thị trên bảng tin' : (STATUS[p.status] || '');
            c.appendChild(el('small', 'edu-post-status', `${st}${p.points > 0 ? ` · +${p.points} điểm` : ''}`));
        }
        if (p.mine) {
            c.appendChild(button('edu-del', 'Xóa bài', async () => {
                if (!window.confirm('Xóa bài đăng này? Điểm đã nhận sẽ không bị thu hồi và đăng lại cũng không được cộng thêm.')) return;
                const r = await auth().api('POST', '/api/social/delete', { id: p.id });
                if (r.ok) { toast('Đã xóa bài đăng.'); loadList(); } else toast((r.data && r.data.error && r.data.error.message) || 'Không xóa được.');
            }, 'fa-regular fa-trash-can'));
        }
        return c;
    }

    async function loadList() {
        const box = $('edu-list');
        if (!box) return;
        box.textContent = '';
        box.appendChild(el('p', 'edu-note', 'Đang tải...'));
        const r = await auth().api('GET', feedTab === 'mine' ? '/api/social/mine' : '/api/social/feed');
        box.textContent = '';
        if (!r.ok) { box.appendChild(el('p', 'edu-note', 'Chưa tải được bài đăng. Hãy thử lại sau.')); return; }
        const posts = r.data.posts || [];
        if (!posts.length) { box.appendChild(el('p', 'edu-note', feedTab === 'mine' ? 'Bạn chưa có bài đăng nào.' : 'Chưa có bài nào trên bảng tin. Hãy là người đầu tiên!')); return; }
        posts.forEach((p) => box.appendChild(postCard(p, feedTab === 'mine')));
    }

    async function submit(ta, btn, counter) {
        if (busy) return;
        const text = ta.value.trim();
        if (text.length < POST_MIN) { toast(`Bài đăng cần ít nhất ${POST_MIN} ký tự.`); return; }
        busy = true;
        btn.disabled = true;
        btn.textContent = 'AI đang đọc và chấm bài...';
        const r = await auth().api('POST', '/api/social/post', { text }, 30000);
        busy = false;
        if (r.unavailable) { toast('Không kết nối được máy chủ. Bài chưa được đăng.'); }
        else if (r.status === 401) { toast('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'); auth().showPanel('login'); }
        else if (!r.ok) { toast((r.data && r.data.error && r.data.error.message) || 'Không đăng được bài.'); }
        else {
            lastResult = r.data.post;
            ta.value = '';
            if (r.data.post.points > 0) {
                window.ecoState?.setServerPoints(r.data.points);
                if (auth().refresh) auth().refresh();
            }
        }
        render();
    }

    function renderSocial(root) {
        if (!isServer()) {
            const c = el('section', 'edu-card');
            const local = auth() && auth().isSignedIn && auth().isSignedIn() && auth().currentUser;
            c.appendChild(el('p', '', local
                ? 'Tài khoản của bạn đang lưu trên thiết bị này. Hãy đăng nhập lại (cùng tên đăng nhập và mật khẩu) để chuyển lên máy chủ rồi đăng bài lên Eco Social (cần có mạng).'
                : 'Đăng nhập tài khoản để đăng bài lên Eco Social và nhận điểm (cần có mạng).'));
            c.appendChild(button('edu-go', 'Đăng nhập / Đăng ký', () => auth() && auth().showPanel('login'), 'fa-solid fa-right-to-bracket'));
            root.appendChild(c);
            return;
        }
        const comp = el('section', 'edu-composer');
        comp.appendChild(el('h4', '', 'Chia sẻ việc làm xanh của bạn'));
        const ta = el('textarea', 'edu-textarea');
        ta.maxLength = POST_MAX;
        ta.rows = 5;
        ta.placeholder = 'Ví dụ: cách bạn tái sử dụng chai nhựa, mẹo phân loại rác ở nhà, sáng kiến ở trường hoặc khu phố...';
        comp.appendChild(ta);
        const row = el('div', 'edu-composer-row');
        const counter = el('small', 'edu-counter', `0/${POST_MAX}`);
        ta.addEventListener('input', () => { counter.textContent = `${ta.value.length}/${POST_MAX}`; });
        row.appendChild(counter);
        const btn = button('edu-go', 'Đăng và nhờ AI chấm', null, 'fa-solid fa-paper-plane');
        btn.addEventListener('click', () => submit(ta, btn, counter));
        row.appendChild(btn);
        comp.appendChild(row);
        comp.appendChild(el('p', 'edu-note', `AI chấm theo đóng góp, độ hợp lý và sáng tạo. Mỗi bài tối đa 20 Eco Points, tối đa 3 bài được cộng điểm mỗi ngày. Bài giống nhau về nội dung chỉ được cộng điểm một lần.`));
        if (lastResult) renderResult(comp, lastResult);
        root.appendChild(comp);

        const tabs = el('div', 'edu-subtabs');
        [['feed', 'Bảng tin'], ['mine', 'Bài của tôi']].forEach(([id, label]) => {
            const b = button('edu-subtab' + (feedTab === id ? ' active' : ''), label, () => { feedTab = id; render(); });
            tabs.appendChild(b);
        });
        root.appendChild(tabs);
        const list = el('div', 'edu-list'); list.id = 'edu-list';
        root.appendChild(list);
        loadList();
    }

    function render() {
        const root = $('edu-root');
        if (!root) return;
        root.textContent = '';
        const tabs = el('div', 'edu-tabs');
        [['learn', 'Kiến thức'], ['social', 'Eco Social (thử nghiệm)']].forEach(([id, label]) => {
            tabs.appendChild(button('edu-tab' + (tab === id ? ' active' : ''), label, () => { tab = id; render(); }));
        });
        root.appendChild(tabs);
        if (tab === 'learn') renderLearn(root); else renderSocial(root);
    }

    async function onEnter() {
        if (auth() && auth().ready) await auth().ready;
        render();
    }

    function init() {
        $('edu-open-btn')?.addEventListener('click', () => window.navigateTo && window.navigateTo('edu-screen'));
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.ecoEdu = { onEnter, TOPICS, _render: render };
})();
