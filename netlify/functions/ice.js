const TTL_SECONDS = 7200;
const UPSTREAM_TIMEOUT_MS = 3000;
const headers = { 'Cache-Control': 'no-store' };

export default async function ice(request) {
  if (request.method !== 'GET') {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } });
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
    if (!Array.isArray(iceServers) || !iceServers.some(server => server.username && server.credential)) {
      throw new Error('Missing TURN credentials');
    }
    return Response.json({ iceServers }, { headers });
  } catch {
    return Response.json({ error: 'TURN credentials unavailable' }, { status: 502, headers });
  }
}
