// Eco Streak: điểm danh, chuỗi ngày, huy hiệu, Eco Plant, nhiệm vụ xanh mỗi ngày, cửa hàng Eco Rewards.
// Thuần túy (nhận "store" từ ngoài) và do MÁY CHỦ quyết định: ngày tính theo giờ Việt Nam (UTC+7),
// dữ liệu nằm trong hồ sơ tài khoản nên đăng xuất / đăng nhập lại / đổi thiết bị đều không nhận thêm điểm trong ngày.
//
// Eco Points khả dụng = points (tổng điểm tích lũy, dùng cho hạng + bảng xếp hạng) - eco.spent (đã tiêu ở cửa hàng).
// Mua đồ KHÔNG làm tụt hạng hay vị trí trên bảng xếp hạng.
import { createHash } from 'node:crypto';
import { VN_OFFSET_MS, bad, getAcct, putLb } from './core.mjs';

// ---------- Cấu hình (chỉnh số tại đây) ----------
export const CHECKIN_POINTS = 10;
export const MISSION_POINTS = 5;
export const MILESTONES = [
    { days: 3, id: 'seedling', name: 'Seedling', icon: 'fa-seedling', desc: 'Giữ chuỗi 3 ngày liên tiếp' },
    { days: 7, id: 'green_explorer', name: 'Green Explorer', icon: 'fa-compass', desc: 'Giữ chuỗi 7 ngày liên tiếp' },
    { days: 14, id: 'eco_warrior', name: 'Eco Warrior', icon: 'fa-shield-halved', desc: 'Giữ chuỗi 14 ngày liên tiếp' },
    { days: 30, id: 'eco_master', name: 'Eco Master', icon: 'fa-crown', desc: 'Giữ chuỗi 30 ngày liên tiếp' }
];
// Eco Plant: mỗi lần tưới +1 tiến độ. 30 lần tưới -> ra hoa, 60 lần -> ra quả (thu hoạch nhận điểm lớn).
export const FLOWER_AT = 30;
export const FRUIT_AT = 60;
export const HARVEST_POINTS = 600;
const MAX_HISTORY = 200;

export const SHOP = [
    { id: 'frame_leaf', kind: 'frame', name: 'Khung Lá Xanh', price: 150, icon: 'fa-leaf' },
    { id: 'frame_sun', kind: 'frame', name: 'Khung Nắng Vàng', price: 350, icon: 'fa-sun' },
    { id: 'frame_aurora', kind: 'frame', name: 'Khung Cực Quang', price: 800, icon: 'fa-wand-magic-sparkles' },
    { id: 'badge_recycler', kind: 'badge', name: 'Huy hiệu Người Tái Chế', price: 200, icon: 'fa-recycle' },
    { id: 'badge_ocean', kind: 'badge', name: 'Huy hiệu Bạn Của Biển', price: 300, icon: 'fa-water' },
    { id: 'decor_dove', kind: 'decor', name: 'Chim sẻ nhỏ', price: 120, icon: 'fa-dove' },
    { id: 'decor_lamp', kind: 'decor', name: 'Đèn đom đóm', price: 220, icon: 'fa-lightbulb' },
    { id: 'decor_mountain', kind: 'decor', name: 'Núi xa', price: 400, icon: 'fa-mountain-sun' }
];

export const MISSIONS = [
    { id: 'm01', icon: 'fa-recycle', text: 'Phân loại đúng 3 món rác trong nhà vào đúng thùng.' },
    { id: 'm02', icon: 'fa-bottle-water', text: 'Mang theo bình nước cá nhân thay vì mua chai nhựa.' },
    { id: 'm03', icon: 'fa-plug', text: 'Rút phích cắm các thiết bị không dùng (sạc, quạt, TV).' },
    { id: 'm04', icon: 'fa-bag-shopping', text: 'Mang túi vải đi chợ hoặc siêu thị.' },
    { id: 'm05', icon: 'fa-lightbulb', text: 'Tắt đèn và quạt khi ra khỏi phòng.' },
    { id: 'm06', icon: 'fa-droplet', text: 'Tắm nhanh hơn 1 phút hoặc tắt vòi khi đánh răng.' },
    { id: 'm07', icon: 'fa-seedling', text: 'Ủ vỏ rau củ thành phân hữu cơ thay vì bỏ chung rác.' },
    { id: 'm08', icon: 'fa-box-open', text: 'Gom bìa carton và giấy sạch để tái chế.' },
    { id: 'm09', icon: 'fa-utensils', text: 'Ăn hết phần cơm của mình, không bỏ thừa thức ăn.' },
    { id: 'm10', icon: 'fa-shirt', text: 'Tìm một món đồ cũ để tái sử dụng hoặc tặng lại.' },
    { id: 'm11', icon: 'fa-bicycle', text: 'Đi bộ, đạp xe hoặc đi xe buýt cho một quãng đường ngắn.' },
    { id: 'm12', icon: 'fa-mug-hot', text: 'Dùng cốc hoặc ly của mình khi mua đồ uống.' },
    { id: 'm13', icon: 'fa-battery-half', text: 'Gom pin cũ hoặc đồ điện tử hỏng vào một hộp riêng.' },
    { id: 'm14', icon: 'fa-hand-holding-heart', text: 'Nhắc một người thân phân loại rác đúng cách.' },
    { id: 'm15', icon: 'fa-pen', text: 'In hoặc viết hai mặt giấy, dùng lại mặt giấy trắng còn trống.' },
    { id: 'm16', icon: 'fa-fan', text: 'Mở cửa đón gió thay vì bật điều hòa trong một buổi.' },
    { id: 'm17', icon: 'fa-camera', text: 'Dùng ViEcoLens quét một món rác mà bạn chưa chắc nên bỏ đâu.' },
    { id: 'm18', icon: 'fa-jar', text: 'Rửa sạch và giữ lại một hũ thủy tinh để tái sử dụng.' },
    { id: 'm19', icon: 'fa-broom', text: 'Nhặt 5 mảnh rác nhỏ ở khu vực bạn đi qua và bỏ đúng nơi.' },
    { id: 'm20', icon: 'fa-leaf', text: 'Tìm hiểu một điều mới về rác thải trong mục Học & Chơi.' }
];

// ---------- Ngày giờ ----------
export const dayKeyOf = (now) => new Date(now + VN_OFFSET_MS).toISOString().slice(0, 10);
export const prevDayKey = (key) => new Date(Date.parse(key + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);

export function missionFor(dayKey) {
    const n = parseInt(createHash('sha256').update('mission:' + dayKey).digest('hex').slice(0, 8), 16);
    return MISSIONS[n % MISSIONS.length];
}

// ---------- Dữ liệu eco trong hồ sơ ----------
export function ensureEco(acc) {
    const e = acc.eco && typeof acc.eco === 'object' ? acc.eco : {};
    e.streak = { current: 0, best: 0, lastDay: '', total: 0, ...(e.streak || {}) };
    e.badges = e.badges && typeof e.badges === 'object' ? e.badges : {};
    e.plant = { seeds: 0, water: 0, planted: false, waterings: 0, lastWaterDay: '', harvests: 0, seedGiven: false, ...(e.plant || {}) };
    e.mission = { day: '', id: '', done: false, ...(e.mission || {}) };
    e.shop = { owned: [], frame: '', ...(e.shop || {}) };
    e.spent = Math.max(0, Math.floor(Number(e.spent) || 0));
    acc.eco = e;
    return e;
}

export const plantStage = (p) => {
    if (!p.planted) return 'none';
    if (p.waterings >= FRUIT_AT) return 'fruit';
    if (p.waterings >= FLOWER_AT) return 'flower';
    if (p.waterings >= 10) return 'young';
    if (p.waterings >= 1) return 'sprout';
    return 'seed';
};

// Trạng thái gửi cho trình duyệt
export function view(acc, now = Date.now()) {
    const e = ensureEco(acc);
    const today = dayKeyOf(now);
    const yesterday = prevDayKey(today);
    const alive = e.streak.lastDay === today || e.streak.lastDay === yesterday;   // đứt chuỗi thì hiển thị 0 (lần điểm danh tới bắt đầu lại từ 1)
    const m = missionFor(today);
    const missionDone = e.mission.day === today && e.mission.done;
    const p = e.plant;
    return {
        today,
        points: acc.points,
        spent: e.spent,
        balance: Math.max(0, acc.points - e.spent),
        frame: e.shop.frame || '',
        streak: {
            current: alive ? e.streak.current : 0,
            best: e.streak.best,
            lastDay: e.streak.lastDay,
            total: e.streak.total,
            checkedInToday: e.streak.lastDay === today,
            checkinPoints: CHECKIN_POINTS
        },
        milestones: MILESTONES.map((ms) => ({ ...ms, unlocked: !!e.badges[ms.id], at: e.badges[ms.id] || '' })),
        plant: {
            seeds: p.seeds, water: p.water, planted: p.planted, waterings: p.waterings, stage: plantStage(p),
            wateredToday: p.lastWaterDay === today, flowerAt: FLOWER_AT, fruitAt: FRUIT_AT, harvests: p.harvests,
            harvestPoints: HARVEST_POINTS
        },
        mission: { id: m.id, text: m.text, icon: m.icon, done: missionDone, points: MISSION_POINTS },
        shop: SHOP.map((it) => ({ ...it, owned: e.shop.owned.includes(it.id), equipped: it.kind === 'frame' && e.shop.frame === it.id }))
    };
}

const pushHistory = (acc, now, name, icon, amount, tag = 'ECO STREAK') => {
    acc.history = [{ name, tag, icon, amount, time: new Date(now).toISOString() }, ...(acc.history || [])].slice(0, MAX_HISTORY);
};

// Đọc - sửa - ghi có kiểm tra phiên bản (etag): hai tab / hai thiết bị cùng bấm không thể cộng đôi.
async function mutate(store, username, now, fn) {
    for (let attempt = 0; attempt < 4; attempt++) {
        const entry = await getAcct(store, username);
        if (!entry) return bad(401, 'NO_ACCOUNT', 'Tài khoản không tồn tại.');
        const acc = entry.data;
        const result = fn(acc, ensureEco(acc), dayKeyOf(now));
        if (result && result.status) return result;           // lỗi nghiệp vụ -> không ghi gì
        if (result && result.noWrite) return { status: 200, body: { ...result.extra, state: view(acc, now) } };
        const res = await store.setJSON('acct/' + username, acc, { onlyIfMatch: entry.etag });
        if (res && res.modified === false) continue;           // có thay đổi xen vào -> đọc lại và thử lại
        if (result && result.touchLeaderboard) await putLb(store, acc);
        return { status: 200, body: { ...(result && result.extra), state: view(acc, now) } };
    }
    return bad(409, 'CONFLICT', 'Hệ thống đang bận, hãy thử lại.');
}

export async function getState(store, username, now = Date.now()) {
    const entry = await getAcct(store, username);
    if (!entry) return bad(401, 'NO_ACCOUNT', 'Tài khoản không tồn tại.');
    return { status: 200, body: { state: view(entry.data, now) } };
}

// ---------- Điểm danh ----------
export function checkin(store, username, now = Date.now()) {
    return mutate(store, username, now, (acc, e, today) => {
        if (e.streak.lastDay === today) return { noWrite: true, extra: { already: true, gained: null } };   // đã điểm danh hôm nay: không cộng thêm

        e.streak.current = e.streak.lastDay === prevDayKey(today) ? e.streak.current + 1 : 1;
        e.streak.best = Math.max(e.streak.best, e.streak.current);
        e.streak.lastDay = today;
        e.streak.total += 1;

        acc.points += CHECKIN_POINTS;
        pushHistory(acc, now, 'Điểm danh hằng ngày', 'fa-calendar-check', CHECKIN_POINTS);

        const newBadges = [];
        for (const ms of MILESTONES) {
            if (e.streak.current >= ms.days && !e.badges[ms.id]) { e.badges[ms.id] = today; newBadges.push({ id: ms.id, name: ms.name }); }
        }
        e.plant.water += 1;                                      // mỗi lần điểm danh nhận 1 bình nước
        let seed = false;
        if (!e.plant.seedGiven) { e.plant.seedGiven = true; e.plant.seeds += 1; seed = true; }   // hạt giống đầu tiên: ngày có chuỗi đầu tiên

        return { touchLeaderboard: true, extra: { already: false, gained: { points: CHECKIN_POINTS, water: 1, seed, badges: newBadges, streak: e.streak.current } } };
    });
}

// ---------- Eco Plant ----------
export function plant(store, username, now = Date.now()) {
    return mutate(store, username, now, (acc, e) => {
        if (e.plant.planted) return bad(409, 'PLANTED', 'Bạn đang có một cây rồi.');
        if (e.plant.seeds < 1) return bad(409, 'NO_SEED', 'Bạn chưa có hạt giống.');
        e.plant.seeds -= 1;
        e.plant.planted = true;
        e.plant.waterings = 0;
        e.plant.lastWaterDay = '';
        return {};
    });
}

export function water(store, username, now = Date.now()) {
    return mutate(store, username, now, (acc, e, today) => {
        const p = e.plant;
        if (!p.planted) return bad(409, 'NO_PLANT', 'Hãy gieo hạt giống trước.');
        if (p.waterings >= FRUIT_AT) return bad(409, 'READY', 'Cây đã ra quả, hãy thu hoạch.');
        if (p.lastWaterDay === today) return bad(409, 'WATERED', 'Hôm nay bạn đã tưới cây rồi, mai quay lại nhé.');
        if (p.water < 1) return bad(409, 'NO_WATER', 'Bạn hết bình nước. Điểm danh mỗi ngày để nhận thêm.');
        p.water -= 1;
        p.waterings += 1;
        p.lastWaterDay = today;
        return { extra: { stage: plantStage(p), waterings: p.waterings } };
    });
}

export function harvest(store, username, now = Date.now()) {
    return mutate(store, username, now, (acc, e) => {
        const p = e.plant;
        if (!p.planted || p.waterings < FRUIT_AT) return bad(409, 'NOT_READY', 'Cây chưa ra quả.');
        acc.points += HARVEST_POINTS;
        pushHistory(acc, now, 'Thu hoạch Eco Plant', 'fa-apple-whole', HARVEST_POINTS);
        p.planted = false;
        p.waterings = 0;
        p.lastWaterDay = '';
        p.harvests += 1;
        p.seeds += 1;                                           // thưởng thêm 1 hạt giống để trồng vụ mới
        return { touchLeaderboard: true, extra: { gained: { points: HARVEST_POINTS, seed: true } } };
    });
}

// ---------- Nhiệm vụ xanh mỗi ngày ----------
// Dựa trên sự tự giác (máy chủ không kiểm chứng được hành động ngoài đời): chỉ thưởng điểm nhỏ, tối đa 1 lần/ngày.
export function completeMission(store, username, now = Date.now()) {
    return mutate(store, username, now, (acc, e, today) => {
        if (e.mission.day === today && e.mission.done) return bad(409, 'DONE', 'Bạn đã hoàn thành nhiệm vụ hôm nay.');
        const m = missionFor(today);
        e.mission = { day: today, id: m.id, done: true };
        acc.points += MISSION_POINTS;
        pushHistory(acc, now, 'Nhiệm vụ xanh hằng ngày', 'fa-list-check', MISSION_POINTS);
        return { touchLeaderboard: true, extra: { gained: { points: MISSION_POINTS } } };
    });
}

// ---------- Cửa hàng ----------
export function buy(store, username, body, now = Date.now()) {
    const item = SHOP.find((it) => it.id === String(body?.itemId || ''));
    if (!item) return Promise.resolve(bad(400, 'BAD_ITEM', 'Vật phẩm không tồn tại.'));
    return mutate(store, username, now, (acc, e) => {
        if (e.shop.owned.includes(item.id)) return bad(409, 'OWNED', 'Bạn đã sở hữu vật phẩm này.');
        if (acc.points - e.spent < item.price) return bad(402, 'NOT_ENOUGH', 'Bạn chưa đủ Eco Points.');
        e.spent += item.price;
        e.shop.owned.push(item.id);
        if (item.kind === 'frame' && !e.shop.frame) e.shop.frame = item.id;     // khung đầu tiên tự đeo luôn
        return { extra: { bought: item.id } };
    });
}

// itemId rỗng = gỡ khung
export function equip(store, username, body, now = Date.now()) {
    const id = String(body?.itemId || '');
    const item = SHOP.find((it) => it.id === id);
    if (id && (!item || item.kind !== 'frame')) return Promise.resolve(bad(400, 'BAD_ITEM', 'Chỉ có thể đeo khung hồ sơ.'));
    return mutate(store, username, now, (acc, e) => {
        if (id && !e.shop.owned.includes(id)) return bad(409, 'NOT_OWNED', 'Bạn chưa sở hữu khung này.');
        e.shop.frame = id;
        return {};
    });
}
