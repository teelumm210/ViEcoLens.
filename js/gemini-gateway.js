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


    const GOOD_KEY = 'eco_gemini_good_model';
    const dead = new Map();
    let good = '';
    try { good = sessionStorage.getItem(GOOD_KEY) || ''; } catch (e) { }

    function orderModels(list, forGrounding) {
        const now = Date.now();
        const alive = list.filter((m) => !(dead.get(m) > now));
        const base0 = alive.length ? alive : list;
        if (forGrounding) {
            const g = base0.filter((m) => !isLimited(m, true));
            return good && g.includes(good) ? [good, ...g.filter((m) => m !== good)] : g;
        }
        const ok = base0.filter((m) => !isLimited(m, false));
        const base = ok.length ? ok : base0;
        return good && base.includes(good) ? [good, ...base.filter((m) => m !== good)] : base;
    }
    function markGood(model) {
        good = model;
        dead.delete(model);
        try { sessionStorage.setItem(GOOD_KEY, model); } catch (e) { }
    }
    function markDead(model, ms = 600000) { dead.set(model, Date.now() + ms); if (good === model) good = ''; }

    const limited = new Map();
    const groundLimited = new Map();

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
    function groundWaitSec(models) {
        const now = Date.now();
        const waits = models.map((m) => Math.max(0, (groundLimited.get(m) || 0) - now));
        return waits.length && Math.min(...waits) > 0 ? Math.ceil(Math.min(...waits) / 1000) : 0;
    }

    function thinkingFor(model) {
        if (/^gemini-3/.test(model)) return { thinkingLevel: 'minimal' };
        if (/^gemini-2\.5-flash/.test(model)) return { thinkingBudget: 0 };
        return null;
    }

    const isNoKeyError = (errBody) => !!errBody && !!errBody.error && errBody.error.status === 'NOKEY';

    window.ecoGeminiGateway = { generateContent, hasOwnKey: () => !!ownKey(), isNoKeyError, orderModels, markGood, markDead, thinkingFor, retryDelayMs, markLimited, groundWaitSec };
})();
