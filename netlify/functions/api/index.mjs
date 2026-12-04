// Netlify Function "api": tài khoản thật + điểm + bảng xếp hạng (lưu bằng Netlify Blobs). Logic ở ./core.mjs.
//   POST /api/auth/register   { username, displayName, password, migrate? }  -> 201 { profile, recoveryCode }
//   POST /api/auth/login      { username, password }                         -> 200 { profile }
//   POST /api/auth/logout                                                    -> 200
//   GET  /api/auth/me                                                        -> 200 { profile } | 401
//   POST /api/auth/reset      { username, recoveryCode, newPassword }        -> 200 { profile, recoveryCode }
//   POST /api/me/award        { amount, name, tag, icon }                    -> 200 { points, entry }
//   GET  /api/leaderboard                                                    -> 200 { leaderboard, total, me? }
//   GET  /api/eco                                                            -> 200 { state }        (Eco Streak: chuỗi, huy hiệu, cây, nhiệm vụ, cửa hàng)
//   POST /api/eco/checkin | plant | water | harvest | mission | buy | equip   -> 200 { state, ... }   (logic ở ./eco.mjs)
//   GET  /api/social/feed | /api/social/mine                                 -> 200 { posts }        (Eco Social, logic ở ./social.mjs)
//   POST /api/social/post { text } | /api/social/delete { id }               -> 200 { post, points } | { ok }
// Phiên đăng nhập = cookie HttpOnly (JavaScript trên trang không đọc được token).
import { getStore } from '@netlify/blobs';
import * as core from './core.mjs';
import * as eco from './eco.mjs';
import * as social from './social.mjs';

const MAX_BODY_BYTES = 64 * 1024;
const COOKIE = 'eco_sid';
const COOKIE_MAX_AGE = 30 * 24 * 3600;

// Chấm bài Eco Social bằng Gemini (chạy ở máy chủ: người dùng không tự đặt được điểm). Lỗi -> ném ra, bài chưa được đăng.
const REVIEW_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
async function geminiReview(text, gists) {
    const apiKey = Netlify.env.get('GEMINI_API_KEY');
    if (!apiKey) throw new Error('NOKEY');
    let last = null;
    for (const model of REVIEW_MODELS) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 9000);
        try {
            const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify({
                    systemInstruction: { parts: [{ text: social.REVIEW_SYSTEM }] },
                    contents: [{ role: 'user', parts: [{ text: social.reviewPrompt(text, gists) }] }],
                    generationConfig: { temperature: 0.2, maxOutputTokens: 600, responseMimeType: 'application/json', responseSchema: social.REVIEW_SCHEMA }
                }),
                signal: ctrl.signal
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data) { last = new Error('HTTP ' + res.status); continue; }
            const t = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
            return JSON.parse(t.replace(/```json|```/g, '').trim());
        } catch (e) {
            last = e;
        } finally {
            clearTimeout(timer);
        }
    }
    throw last || new Error('review failed');
}

const respond = (status, obj, extraHeaders = {}) => {
    const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    for (const [k, v] of Object.entries(extraHeaders)) headers.append(k, v);
    return new Response(JSON.stringify(obj), { status, headers });
};
const err = (status, code, message) => respond(status, { error: { status: code, message } });

const setCookie = (token) => `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${COOKIE_MAX_AGE}`;
const clearCookie = () => `${COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

function readCookie(req, name) {
    const raw = req.headers.get('cookie') || '';
    for (const part of raw.split(';')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
    return '';
}

// Chỉ nhận yêu cầu ghi từ chính trang web này (cùng với SameSite=Strict giúp chống CSRF).
function sameSite(req) {
    const origin = req.headers.get('origin');
    if (!origin) return false;
    try { return new URL(origin).host === new URL(req.url).host; } catch (e) { return false; }
}

async function readJson(req) {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return { error: err(413, 'TOO_LARGE', 'Dữ liệu quá lớn.') };
    if (!raw) return { body: {} };
    try { return { body: JSON.parse(raw) }; } catch (e) { return { error: err(400, 'BAD_REQUEST', 'JSON không hợp lệ.') }; }
}

// Chuyển kết quả của core thành Response (kèm cookie khi có token mới)
const out = (r) => respond(r.status, r.body, r.token ? { 'Set-Cookie': setCookie(r.token) } : {});

export default async (req) => {
    const store = getStore({ name: 'ecolens', consistency: 'strong' });
    const path = new URL(req.url).pathname.replace(/\/+$/, '');

    try {
        // --- GET ---
        if (req.method === 'GET') {
            if (path === '/api/leaderboard') {
                const me = await core.resolveSession(store, readCookie(req, COOKIE));
                return out(await core.getBoard(store, { meUsername: me?.username }));
            }
            if (path === '/api/eco') {
                const acc = await core.resolveSession(store, readCookie(req, COOKIE));
                if (!acc) return err(401, 'NO_SESSION', 'Chưa đăng nhập.');
                return out(await eco.getState(store, acc.username));
            }
            if (path === '/api/social/feed') {
                const me = await core.resolveSession(store, readCookie(req, COOKIE));
                return out(await social.getFeed(store, me?.username));
            }
            if (path === '/api/social/mine') {
                const acc = await core.resolveSession(store, readCookie(req, COOKIE));
                if (!acc) return err(401, 'NO_SESSION', 'Chưa đăng nhập.');
                return out(await social.getMine(store, acc.username));
            }
            if (path === '/api/auth/me') {
                const acc = await core.resolveSession(store, readCookie(req, COOKIE));
                if (!acc) return err(401, 'NO_SESSION', 'Chưa đăng nhập.');
                return respond(200, { profile: core.publicProfile(acc) });
            }
            return err(404, 'NOT_FOUND', 'Không tìm thấy.');
        }

        // --- POST ---
        if (req.method !== 'POST') return err(405, 'METHOD', 'Method not allowed');
        if (!sameSite(req)) return err(403, 'FORBIDDEN', 'Yêu cầu không hợp lệ.');
        const parsed = await readJson(req);
        if (parsed.error) return parsed.error;
        const body = parsed.body;

        switch (path) {
            case '/api/auth/register': return out(await core.register(store, body));
            case '/api/auth/login': return out(await core.login(store, body));
            case '/api/auth/reset': return out(await core.resetPassword(store, body));
            case '/api/auth/logout': {
                await core.destroySession(store, readCookie(req, COOKIE));
                return respond(200, { ok: true }, { 'Set-Cookie': clearCookie() });
            }
            case '/api/me/award': {
                const acc = await core.resolveSession(store, readCookie(req, COOKIE));
                if (!acc) return err(401, 'NO_SESSION', 'Phiên đăng nhập đã hết hạn.');
                return out(await core.award(store, acc.username, body));
            }
            default: break;
        }

        // Eco Streak + Eco Social: cần đăng nhập, máy chủ quyết định mọi thứ
        if (path.startsWith('/api/eco/') || path.startsWith('/api/social/')) {
            const acc = await core.resolveSession(store, readCookie(req, COOKIE));
            if (!acc) return err(401, 'NO_SESSION', 'Phiên đăng nhập đã hết hạn.');
            const u = acc.username;
            switch (path) {
                case '/api/eco/checkin': return out(await eco.checkin(store, u));
                case '/api/eco/plant': return out(await eco.plant(store, u));
                case '/api/eco/water': return out(await eco.water(store, u));
                case '/api/eco/harvest': return out(await eco.harvest(store, u));
                case '/api/eco/mission': return out(await eco.completeMission(store, u));
                case '/api/eco/buy': return out(await eco.buy(store, u, body));
                case '/api/eco/equip': return out(await eco.equip(store, u, body));
                case '/api/social/post': return out(await social.submitPost(store, u, body, geminiReview));
                case '/api/social/delete': return out(await social.deletePost(store, u, body));
                default: break;
            }
        }
        return err(404, 'NOT_FOUND', 'Không tìm thấy.');
    } catch (e) {
        console.error('[api]', path, e);
        return err(500, 'SERVER', 'Máy chủ gặp lỗi, hãy thử lại sau.');
    }
};

export const config = {
    path: ['/api/auth/*', '/api/me/*', '/api/leaderboard', '/api/eco', '/api/eco/*', '/api/social/*'],
    method: ['GET', 'POST']
};
