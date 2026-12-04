// eco.js — Eco Streak: điểm danh hằng ngày, chuỗi ngày, huy hiệu, Eco Plant, nhiệm vụ xanh, cửa hàng Eco Rewards.
//
// MÁY CHỦ quyết định tất cả (ngày tính theo giờ Việt Nam): trình duyệt chỉ hiển thị và "xin" thực hiện hành động.
// Vì dữ liệu nằm trên tài khoản, đăng xuất rồi đăng nhập lại (hay đổi thiết bị) cũng không nhận thêm điểm trong ngày.
// Cần đăng nhập tài khoản máy chủ; khách / tài khoản lưu cục bộ chỉ thấy lời mời đăng nhập.
// Mọi nội dung dựng bằng DOM (textContent), không dùng innerHTML với dữ liệu từ máy chủ.
(() => {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const auth = () => window.ecoAuth;

    let S = null;            // trạng thái từ máy chủ
    let busy = false;
    let bannerShown = false;

    const PLANT = {
        none: { emoji: '🪴', label: 'Chưa gieo hạt' },
        seed: { emoji: '🌰', label: 'Hạt giống đã gieo' },
        sprout: { emoji: '🌱', label: 'Nảy mầm' },
        young: { emoji: '🌿', label: 'Cây non' },
        flower: { emoji: '🌸', label: 'Cây ra hoa' },
        fruit: { emoji: '🍎', label: 'Cây ra quả' }
    };

    // ---------- tiện ích DOM ----------
    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }
    function icon(cls) {
        const i = el('i', cls);
        i.setAttribute('aria-hidden', 'true');
        return i;
    }
    function button(cls, label, onClick, iconCls) {
        const b = el('button', cls);
        b.type = 'button';
        if (iconCls) { b.appendChild(icon(iconCls)); b.appendChild(document.createTextNode(' ')); }
        b.appendChild(document.createTextNode(label));
        if (onClick) b.addEventListener('click', onClick);
        return b;
    }
    const fmtDay = (d) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) ? d.split('-').reverse().join('/') : 'Chưa có';
    const fmtNum = (n) => Number(n || 0).toLocaleString('vi-VN');
    const toast = (m) => (auth() && auth().toast) ? auth().toast(m) : null;
    const frameClass = (id) => (/^frame_[a-z]+$/.test(id || '') ? ' eco-frame ' + id : '');

    // ---------- gọi máy chủ ----------
    async function call(method, path, body) {
        const a = auth();
        if (!a || !a.api) return { unavailable: true };
        return a.api(method, path, body === undefined && method === 'POST' ? {} : body);
    }

    function applyState(st) {
        S = st;
        window.ecoState?.setServerPoints(st.points);
        applyFrameToAvatars();
        updateEntry();
    }

    function applyFrameToAvatars() {
        document.querySelectorAll('.mini-profile .avatar').forEach((a) => {
            a.className = a.className.replace(/\s*eco-frame frame_[a-z]+/g, '') + frameClass(S && S.frame);
        });
    }

    // Nút lối vào ở Hồ sơ: cho biết chuỗi hiện tại và nhắc điểm danh
    function updateEntry() {
        const t = $('eco-entry-text');
        const dot = $('eco-entry-dot');
        if (!t) return;
        if (!S) { t.textContent = 'Điểm danh mỗi ngày để nhận Eco Points'; dot?.classList.add('hidden'); return; }
        t.textContent = S.streak.current > 0 ? `🔥 ${S.streak.current} ngày liên tiếp` : 'Bắt đầu chuỗi ngày của bạn';
        dot?.classList.toggle('hidden', S.streak.checkedInToday);
    }

    async function load() {
        const a = auth();
        if (a && a.ready) await a.ready;
        if (!a || !a.isServerMode()) { S = null; updateEntry(); return { guest: true }; }
        const r = await call('GET', '/api/eco');
        if (r.ok) { applyState(r.data.state); return { ok: true }; }
        return { unavailable: !!r.unavailable, status: r.status };
    }

    // Thực hiện một hành động; trả về dữ liệu máy chủ hoặc null
    async function act(path, okMsg) {
        if (busy) return null;
        busy = true;
        $('eco-root')?.classList.add('busy');
        const beforePts = S ? S.points : 0;
        const r = await call('POST', path);
        busy = false;
        $('eco-root')?.classList.remove('busy');
        if (r.unavailable) { toast('Không kết nối được máy chủ. Hãy thử lại.'); return null; }
        if (r.status === 401) { toast('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'); auth().showPanel('login'); return null; }
        if (!r.ok) {
            toast((r.data && r.data.error && r.data.error.message) || 'Không thực hiện được.');
            await load();
            render();
            return null;
        }
        applyState(r.data.state);
        render();
        if (okMsg) toast(okMsg(r.data));
        if (S.points !== beforePts && auth().refresh) auth().refresh();      // đồng bộ lịch sử điểm ở Hồ sơ
        return r.data;
    }

    // ---------- Hành động ----------
    const doCheckin = () => act('/api/eco/checkin', (d) => {
        if (d.already) return 'Hôm nay bạn đã điểm danh rồi. Mai quay lại nhé!';
        const g = d.gained || {};
        const badges = (g.badges || []).map((b) => b.name);
        let m = `✅ Điểm danh thành công: +${g.points} Eco Points, chuỗi ${g.streak} ngày, +1 bình nước`;
        if (g.seed) m += ', +1 hạt giống';
        if (badges.length) m += `. 🎉 Mở khóa huy hiệu ${badges.join(', ')}!`;
        return m;
    });
    const doPlant = () => act('/api/eco/plant', () => '🌰 Đã gieo hạt giống. Hãy tưới cây mỗi ngày nhé!');
    const doWater = () => act('/api/eco/water', (d) => {
        const w = d.waterings;
        if (w === S.plant.flowerAt) return '🌸 Cây đã ra hoa!';
        if (w === S.plant.fruitAt) return '🍎 Cây đã ra quả, hãy thu hoạch!';
        return `💧 Đã tưới cây (${w}/${S.plant.fruitAt})`;
    });
    const doHarvest = () => act('/api/eco/harvest', (d) => `🍎 Thu hoạch xong: +${fmtNum(d.gained.points)} Eco Points và 1 hạt giống mới!`);
    const doMission = () => act('/api/eco/mission', (d) => `🌿 Hoàn thành nhiệm vụ: +${d.gained.points} Eco Points`);

    async function postWith(path, body, okMsg) {
        if (busy) return;
        busy = true;
        $('eco-root')?.classList.add('busy');
        const r = await call('POST', path, body);
        busy = false;
        $('eco-root')?.classList.remove('busy');
        if (r.unavailable) { toast('Không kết nối được máy chủ. Hãy thử lại.'); return; }
        if (!r.ok) { toast((r.data && r.data.error && r.data.error.message) || 'Không thực hiện được.'); await load(); render(); return; }
        applyState(r.data.state);
        render();
        if (okMsg) toast(okMsg);
    }
    const buy = (item) => postWith('/api/eco/buy', { itemId: item.id }, `🛍️ Đã mở khóa ${item.name}`);
    const equip = (id) => postWith('/api/eco/equip', { itemId: id }, id ? '✨ Đã đeo khung mới' : 'Đã gỡ khung');

    // ---------- Dựng giao diện ----------
    function card(title, iconCls) {
        const c = el('section', 'eco-card');
        if (title) {
            const h = el('h3', 'eco-card-title');
            if (iconCls) { h.appendChild(icon(iconCls)); h.appendChild(document.createTextNode(' ')); }
            h.appendChild(document.createTextNode(title));
            c.appendChild(h);
        }
        return c;
    }

    function renderHero(root) {
        const hero = el('section', 'eco-hero');
        const top = el('div', 'eco-hero-top');
        const av = el('div', 'eco-avatar' + frameClass(S.frame));
        av.appendChild(icon('fa-solid fa-seedling'));
        top.appendChild(av);
        const who = el('div', 'eco-hero-who');
        who.appendChild(el('strong', '', window.ecoState ? window.ecoState.displayName() : 'Bạn'));
        who.appendChild(el('span', '', window.ecoState ? window.ecoState.getRankTitle(S.points) : ''));
        top.appendChild(who);
        hero.appendChild(top);

        const flame = el('div', 'eco-flame');
        flame.appendChild(el('span', 'eco-flame-icon', S.streak.current > 0 ? '🔥' : '🌱'));
        const fn = el('div', 'eco-flame-text');
        fn.appendChild(el('strong', '', String(S.streak.current)));
        fn.appendChild(el('span', '', 'ngày liên tiếp'));
        flame.appendChild(fn);
        hero.appendChild(flame);

        const chips = el('div', 'eco-chips');
        [['Kỷ lục', `${S.streak.best} ngày`], ['Điểm danh gần nhất', fmtDay(S.streak.lastDay)], ['Tổng ngày điểm danh', String(S.streak.total)]]
            .forEach(([k, v]) => { const c = el('div', 'eco-chip'); c.appendChild(el('small', '', k)); c.appendChild(el('b', '', v)); chips.appendChild(c); });
        hero.appendChild(chips);

        const btn = S.streak.checkedInToday
            ? button('eco-checkin done', 'Hôm nay bạn đã điểm danh', null, 'fa-solid fa-circle-check')
            : button('eco-checkin', `Điểm danh hôm nay (+${S.streak.checkinPoints} Eco Points)`, doCheckin, 'fa-solid fa-calendar-check');
        btn.disabled = S.streak.checkedInToday;
        hero.appendChild(btn);

        const pts = el('div', 'eco-points');
        pts.appendChild(el('span', '', 'Eco Points dùng được'));
        pts.appendChild(el('b', '', fmtNum(S.balance)));
        pts.appendChild(el('small', '', `Tổng điểm xếp hạng: ${fmtNum(S.points)} (mua đồ không làm giảm hạng của bạn)`));
        hero.appendChild(pts);
        root.appendChild(hero);
    }

    function renderMission(root) {
        const c = card('Nhiệm vụ xanh hôm nay', 'fa-solid fa-list-check');
        const row = el('div', 'eco-mission' + (S.mission.done ? ' done' : ''));
        const ic = el('div', 'eco-mission-icon');
        ic.appendChild(icon('fa-solid ' + (/^fa-[a-z0-9-]+$/.test(S.mission.icon) ? S.mission.icon : 'fa-leaf')));
        row.appendChild(ic);
        row.appendChild(el('p', '', S.mission.text));
        c.appendChild(row);
        const b = S.mission.done
            ? button('eco-btn done', 'Đã hoàn thành hôm nay', null, 'fa-solid fa-check')
            : button('eco-btn', `Mình đã làm xong (+${S.mission.points} Eco Points)`, doMission, 'fa-solid fa-circle-check');
        b.disabled = S.mission.done;
        c.appendChild(b);
        c.appendChild(el('p', 'eco-note', 'Nhiệm vụ dựa trên sự trung thực của bạn, mỗi ngày nhận điểm một lần.'));
        root.appendChild(c);
    }

    function renderPlant(root) {
        const p = S.plant;
        const info = PLANT[p.stage] || PLANT.none;
        const c = card('Eco Plant', 'fa-solid fa-seedling');

        const stage = el('div', 'eco-plant-stage');
        stage.appendChild(el('div', 'eco-plant-emoji', info.emoji));
        stage.appendChild(el('strong', '', info.label));
        // vật trang trí đã mua
        const decor = S.shop.filter((it) => it.kind === 'decor' && it.owned);
        if (decor.length) {
            const d = el('div', 'eco-decor');
            decor.forEach((it) => { const s = el('span', 'eco-decor-item'); s.title = it.name; s.appendChild(icon('fa-solid ' + it.icon)); d.appendChild(s); });
            stage.appendChild(d);
        }
        c.appendChild(stage);

        const inv = el('div', 'eco-inventory');
        [['🌰', 'Hạt giống', p.seeds], ['💧', 'Bình nước', p.water]].forEach(([e, k, v]) => {
            const i = el('div', 'eco-inv'); i.appendChild(el('span', '', e)); i.appendChild(el('b', '', String(v))); i.appendChild(el('small', '', k)); inv.appendChild(i);
        });
        c.appendChild(inv);

        if (p.planted) {
            const bar = el('div', 'eco-progress');
            const fill = el('div', 'eco-progress-fill');
            fill.style.width = Math.min(100, (p.waterings / p.fruitAt) * 100) + '%';
            bar.appendChild(fill);
            const mark = el('i', 'eco-progress-mark');
            mark.style.left = (p.flowerAt / p.fruitAt) * 100 + '%';
            bar.appendChild(mark);
            c.appendChild(bar);
            c.appendChild(el('p', 'eco-note', `Đã tưới ${p.waterings}/${p.fruitAt} lần · ra hoa ở lần ${p.flowerAt} · ra quả ở lần ${p.fruitAt}`));
        }

        let b;
        if (!p.planted) {
            b = p.seeds > 0 ? button('eco-btn', 'Gieo hạt giống', doPlant, 'fa-solid fa-seedling') : button('eco-btn', 'Chưa có hạt giống', null, 'fa-solid fa-seedling');
            b.disabled = p.seeds < 1;
        } else if (p.waterings >= p.fruitAt) {
            b = button('eco-btn harvest', `Thu hoạch (+${fmtNum(p.harvestPoints)} Eco Points)`, doHarvest, 'fa-solid fa-apple-whole');
        } else if (p.wateredToday) {
            b = button('eco-btn done', 'Hôm nay đã tưới, mai quay lại nhé', null, 'fa-solid fa-droplet');
            b.disabled = true;
        } else if (p.water < 1) {
            b = button('eco-btn', 'Hết nước, điểm danh để nhận thêm', null, 'fa-solid fa-droplet');
            b.disabled = true;
        } else {
            b = button('eco-btn', 'Tưới cây', doWater, 'fa-solid fa-droplet');
        }
        c.appendChild(b);
        c.appendChild(el('p', 'eco-note', 'Mỗi lần điểm danh nhận 1 bình nước. Tưới tối đa 1 lần mỗi ngày; sau khi thu hoạch bạn được tặng hạt giống mới.'));
        root.appendChild(c);
    }

    function renderAchievements(root) {
        const c = card('Eco Achievements', 'fa-solid fa-trophy');
        const grid = el('div', 'eco-badges');
        S.milestones.forEach((m) => {
            const b = el('div', 'eco-badge' + (m.unlocked ? ' unlocked' : ''));
            const ic = el('div', 'eco-badge-icon');
            ic.appendChild(icon('fa-solid ' + (m.unlocked ? m.icon : 'fa-lock')));
            b.appendChild(ic);
            b.appendChild(el('strong', '', m.name));
            b.appendChild(el('small', '', m.unlocked ? `Mở khóa ${fmtDay(m.at)}` : `${m.days} ngày liên tiếp`));
            grid.appendChild(b);
        });
        c.appendChild(grid);
        const owned = S.shop.filter((it) => it.kind === 'badge' && it.owned);
        if (owned.length) {
            const row = el('div', 'eco-owned-badges');
            owned.forEach((it) => { const s = el('span', 'eco-owned-badge'); s.appendChild(icon('fa-solid ' + it.icon)); s.appendChild(document.createTextNode(' ' + it.name)); row.appendChild(s); });
            c.appendChild(row);
        }
        root.appendChild(c);
    }

    function renderShop(root) {
        const c = card('Eco Rewards', 'fa-solid fa-gift');
        c.appendChild(el('p', 'eco-note', `Bạn có ${fmtNum(S.balance)} Eco Points dùng được.`));
        const groups = [['frame', 'Khung hồ sơ'], ['badge', 'Huy hiệu'], ['decor', 'Vật trang trí cho vườn']];
        groups.forEach(([kind, title]) => {
            c.appendChild(el('h4', 'eco-shop-title', title));
            const grid = el('div', 'eco-shop');
            S.shop.filter((it) => it.kind === kind).forEach((it) => {
                const row = el('div', 'eco-item' + (it.owned ? ' owned' : ''));
                const ic = el('div', 'eco-item-icon'); ic.appendChild(icon('fa-solid ' + it.icon)); row.appendChild(ic);
                row.appendChild(el('strong', '', it.name));
                let b;
                if (!it.owned) {
                    b = button('eco-item-btn', `${fmtNum(it.price)} điểm`, () => buy(it));
                    b.disabled = S.balance < it.price;
                } else if (kind === 'frame') {
                    b = it.equipped ? button('eco-item-btn on', 'Đang đeo (gỡ)', () => equip('')) : button('eco-item-btn', 'Đeo', () => equip(it.id));
                } else {
                    b = button('eco-item-btn on', 'Đã sở hữu', null);
                    b.disabled = true;
                }
                row.appendChild(b);
                grid.appendChild(row);
            });
            c.appendChild(grid);
        });
        root.appendChild(c);
    }

    function renderMessage(root, title, text, withLogin) {
        const c = card(title, 'fa-solid fa-seedling');
        c.appendChild(el('p', 'eco-note', text));
        if (withLogin) c.appendChild(button('eco-btn', 'Đăng nhập / Đăng ký', () => auth() && auth().showPanel('login'), 'fa-solid fa-right-to-bracket'));
        root.appendChild(c);
    }

    function render() {
        const root = $('eco-root');
        if (!root) return;
        root.textContent = '';
        const a = auth();
        if (!a || !a.isServerMode || !a.isServerMode()) {
            const local = a && a.isSignedIn && a.isSignedIn() && a.currentUser;
            renderMessage(root, 'Eco Streak', local
                ? 'Tài khoản của bạn đang lưu trên thiết bị này. Hãy đăng nhập lại (cùng tên đăng nhập và mật khẩu) để chuyển lên máy chủ, điểm hiện có sẽ được giữ nguyên. Cần có mạng.'
                : 'Đăng nhập tài khoản để điểm danh mỗi ngày, giữ chuỗi, mở khóa huy hiệu và chăm cây Eco Plant. Dữ liệu được lưu trên máy chủ nên dùng được ở mọi thiết bị (cần có mạng).', true);
            return;
        }
        if (!S) { renderMessage(root, 'Eco Streak', 'Chưa kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.', false); return; }
        renderHero(root);
        renderMission(root);
        renderPlant(root);
        renderAchievements(root);
        renderShop(root);
    }

    async function onEnter() {
        const root = $('eco-root');
        if (root && !root.childElementCount) root.appendChild(el('p', 'eco-note', 'Đang tải...'));
        await load();
        render();
    }

    // ---------- Nhắc điểm danh (một lần mỗi lần mở trang, khi chưa điểm danh hôm nay) ----------
    function showBanner() {
        if (bannerShown || !S || S.streak.checkedInToday || $('eco-banner')) return;
        if ($('welcome-screen')) return;                          // đang ở màn hình chào
        bannerShown = true;
        const b = el('div', 'eco-banner');
        b.id = 'eco-banner';
        b.setAttribute('role', 'status');
        b.appendChild(el('span', 'eco-banner-text', `🔥 Điểm danh hôm nay nhận +${S.streak.checkinPoints} Eco Points`));
        b.appendChild(button('eco-banner-btn', 'Điểm danh', async () => { b.remove(); await doCheckin(); }));
        const x = button('eco-banner-x', '✕', () => b.remove());
        x.setAttribute('aria-label', 'Đóng');
        b.appendChild(x);
        document.body.appendChild(b);
        setTimeout(() => b.remove(), 15000);
    }

    async function initSession() {
        const res = await load();
        if (!res.ok) return;
        let tries = 0;
        const t = setInterval(() => {                             // chờ người dùng qua màn hình chào
            tries++;
            if (!$('welcome-screen') || tries > 40) { clearInterval(t); showBanner(); }
        }, 1500);
    }

    function init() {
        $('eco-open-btn')?.addEventListener('click', () => window.navigateTo && window.navigateTo('eco-screen'));
        window.addEventListener('eco:session', initSession);
        if (auth() && auth().ready) auth().ready.then(() => { if (auth().isServerMode()) initSession(); });
        updateEntry();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.ecoStreak = { onEnter, refresh: load, _state: () => S, _render: render };
})();
