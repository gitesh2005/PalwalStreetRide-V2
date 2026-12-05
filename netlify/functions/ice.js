const TTL_SECONDS = 7200;
const UPSTREAM_TIMEOUT_MS = 3000;
const headers = { 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin' };
const relayUrl = /^turns?:turn\.cloudflare\.com:(?:80|443|3478|5349)\?transport=(?:udp|tcp)$/;

export default async function ice(request) {
  if (request.method !== 'GET') {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
  }
  const origin = request.headers.get('Origin');
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  if ((origin && origin !== new URL(request.url).origin) || fetchSite === 'cross-site' || fetchSite === 'same-site') {
    return Response.json({ error: 'Use the game’s own HTTPS site' }, { status: 403, headers });
  }
  const { TURN_KEY_ID, TURN_API_KEY } = process.env;
  if (!TURN_KEY_ID || !TURN_API_KEY) {
    return Response.json({ error: 'TURN is not configured' }, { status: 503, headers });
  }
  try {
    const url = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(TURN_KEY_ID)}/credentials/generate-ice-servers`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TURN_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL_SECONDS }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error('TURN provider error');
    const { iceServers } = await response.json();
    const relays = [];
    for (const server of Array.isArray(iceServers) ? iceServers : []) {
      if (typeof server?.username !== 'string' || !server.username || typeof server.credential !== 'string' || !server.credential) continue;
      const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(url => typeof url === 'string' && relayUrl.test(url));
      if (urls.length) relays.push({ urls, username: server.username, credential: server.credential });
    }
    if (!relays.length) throw new Error('Missing TURN credentials');
    return Response.json({ iceServers: relays, expiresIn: TTL_SECONDS }, { headers });
  } catch {
    return Response.json({ error: 'TURN credentials unavailable' }, { status: 502, headers });
  }
}
