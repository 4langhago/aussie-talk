/**
 * (선택) 온라인일 때 더 자연스러운 번역을 쓰기 위한 Cloudflare Worker 프록시.
 * 키를 앱에 넣지 않으려고 둔다. 배포:
 *   npx wrangler deploy server/worker.js --name aussie-talk-api --compatibility-date 2026-01-01
 *   npx wrangler secret put GOOGLE_TRANSLATE_KEY --name aussie-talk-api
 *   npx wrangler secret put ALLOWED_ORIGIN --name aussie-talk-api     (예: https://4langhago.github.io)
 * 그다음 public/config.json 의 cloudEndpoint 에 Worker 주소를 넣는다.
 */
export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') ?? '';
    const headers = {
      'access-control-allow-origin': env.ALLOWED_ORIGIN,
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '86400',
    };
    if (origin !== env.ALLOWED_ORIGIN) return new Response('forbidden', { status: 403 });
    if (req.method === 'OPTIONS') return new Response(null, { headers });
    if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers });

    const { text, from, to } = await req.json().catch(() => ({}));
    if (typeof text !== 'string' || !text || text.length > 1000 || !/^[a-z]{2}$/.test(from) || !/^[a-z]{2}$/.test(to))
      return Response.json({ error: 'bad request' }, { status: 400, headers });

    const r = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${env.GOOGLE_TRANSLATE_KEY}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ q: text, source: from, target: to, format: 'text' }),
    });
    if (!r.ok) return Response.json({ error: 'upstream' }, { status: 502, headers });
    const d = await r.json();
    return Response.json({ text: d.data.translations[0].translatedText }, { headers });
  },
};
