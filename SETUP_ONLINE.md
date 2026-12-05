# Online free roam

Online free roam uses PeerJS Cloud for signaling and WebRTC data channels for gameplay. Both devices open the full game on HTTPS. The separate phone-controller page still controls local split-screen play.

## Deploy on Netlify

1. In Cloudflare, open **Realtime → TURN Server** and create a TURN key named `production`. Save its key ID (`uid`) and key secret (`secret`). The Cloudflare CLI equivalent is `npx cf realtime turn keys create --name production`. [Cloudflare TURN setup](https://developers.cloudflare.com/realtime/turn/generate-credentials/)
2. In Netlify, open the site’s **Project configuration → Environment variables**. Add these two variables in the **Production** context. If scope selection is available, use **Functions**. Set the same variables in the **Deploy Previews** context only if you intend to test a preview.

   | Variable | Value |
   | --- | --- |
   | `TURN_KEY_ID` | Cloudflare TURN key ID from `uid` |
   | `TURN_API_KEY` | Cloudflare TURN key secret from `secret`. Mark it as secret. |

   Store both values in Netlify. The function uses the TURN key secret as its Bearer credential. Keep it out of Git, frontend code, `VITE_*` variables, and the build output. The function returns two-hour TURN credentials to the browser with `Cache-Control: no-store`. Replace the Cloudflare key and redeploy if its long-lived secret is exposed. [Netlify function environment variables](https://docs.netlify.com/build/functions/environment-variables/)

3. Connect the Netlify site to the repository and deploy the branch containing these changes. Use the repository root as the base, Node 24, build command `npm run build`, publish directory `dist`, and functions directory `netlify/functions`. The checked-in `netlify.toml` sets these values. Use a Git deployment so Netlify builds the function alongside the site. Deploy again after changing function environment variables. [Netlify function configuration](https://docs.netlify.com/build/functions/configuration/)
4. Open the new deployment’s HTTPS URL on both devices. For the existing production site, that is `https://palwalstreetride.netlify.app/` once the update is published. Opening **Play with a friend** starts a room and shows its six-character code, invite link, QR code, and sharing controls when ready. The link uses the HTTPS deployment currently open in the host’s browser. Localhost and LAN testing use code entry.
5. Check the new deployment’s ICE endpoint. On Windows, replace `<your-site>` below with the hostname and run this from PowerShell.

   ```powershell
   curl.exe -sS -o NUL -w "%{http_code}\n" "https://<your-site>/.netlify/functions/ice"
   ```

   Expect **200**. In the JSON response, `expiresIn` should be `7200`, and `iceServers` should include TURN over UDP and TCP on 3478, plus TURN over TLS on TCP 443. Cloudflare can also return its alternate ports. The client supplies public STUN servers and renews the temporary credentials while the room remains open. The credential endpoint serves the anonymous game, with same-origin browser access. [Cloudflare TURN transports and ports](https://developers.cloudflare.com/realtime/turn/)

   | HTTP status | What to check |
   | --- | --- |
   | 404 | The deployed branch contains `netlify/functions/ice.js` and the deploy lists the `ice` function. |
   | 503 | Both Netlify variables exist in the deploy’s context and are available to Functions. Save them and redeploy. |
   | 502 | The ID and secret belong to the same Cloudflare TURN key, the key is active, and Cloudflare accepts the request. |
   | 403 | Use the game’s own HTTPS hostname. The endpoint rejects cross-origin browser requests. |

## Test across two networks

1. On a laptop in Palwal on home Wi-Fi, open the deployed game. Choose **Play with a friend**, enter your name, wait for **Room … ready**, then choose **Copy link** or **Share**. Select **Ride**.
2. In Mathura, open that link on a phone with Wi-Fi off and mobile data on. Enter a second name and select **Join**. To test code entry, open the same deployed site separately and paste the six-character room code. Both players should be able to ride independently and see each other move and jump.
3. Open Network diagnostics using **F6** on desktop or **Settings → Network** on the phone. Check that the room and game build match. Look for PeerJS Cloud `open`, ICE `connected` or `completed`, and an open data channel. **Selected path** shows the local and remote ICE candidate types and transport when the browser reports them. **TURN relay yes** means the selected connection uses a relay. A healthy direct connection may show **TURN relay no**.
4. To verify Cloudflare TURN explicitly, open `https://<your-site>/?relay=1` on the host and create a fresh room. Use its invite link, which carries the relay-only setting to the guest. Repeat the test across Wi-Fi and mobile data. Expect **TURN relay yes** and a `relay` candidate in the selected path. Afterward, open the ordinary HTTPS URL for automatic direct or relay routing.
5. With both devices riding, turn off the guest’s mobile data briefly, then restore it while the host keeps the room open. Verify reconnect and rider movement. Then have the host pause, open **Play with a friend**, and choose **Leave Room**. The guest should see **Host left**. Retrying the old code should show **Room not found**.
6. If one device sees **Update needed**, reload both devices on the same deployment. The room handshake checks the Vite build fingerprint. For join or reconnect issues, compare both **Copy debug info** reports. **STUN only** identifies a TURN credential or endpoint failure. Signaling errors point to PeerJS Cloud reachability. ICE errors and the candidate types help distinguish network restrictions from signaling failures.

## Local build and tests

Run these commands with Node 24.

```sh
npm ci
npx playwright install chromium webkit
npm run build
npm test
```

The tests use a local signaling fixture with real browser WebRTC data channels. Separate fixtures check Cloudflare credential handling, TURN configuration and renewal, invite URLs, incompatible builds, and reconnects. The relay-only test above verifies real Cloudflare traffic on the deployed site. Browser screenshots are saved under `verification/`.
