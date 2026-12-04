# Online free roam setup

## Deploy on Netlify

1. In Cloudflare, open **Realtime → TURN Server** and create a TURN key. Copy its key ID and key secret. You can also generate them with `npx cf realtime turn keys create --name production`. [Cloudflare TURN credential setup](https://developers.cloudflare.com/realtime/turn/generate-credentials/)
2. In the Netlify project, open **Project configuration → Environment variables → Add a variable**. Set `TURN_KEY_ID` to the Cloudflare TURN key ID (`uid`) and `TURN_API_KEY` to the TURN key secret (`secret`). Mark `TURN_API_KEY` as secret. Include **Functions** if Netlify offers scope selection, and set the values for **Production** or the deploy context you plan to test. [Netlify Functions environment variables](https://docs.netlify.com/build/functions/environment-variables/)
3. Deploy the updated branch and open the new production HTTPS URL. The existing `npm run build` command publishes `dist`, and Netlify picks up `netlify/functions/ice.js` from its default functions directory. [Netlify Functions configuration](https://docs.netlify.com/build/functions/configuration/)
4. Open `https://<your-site>/.netlify/functions/ice` on that deployment. Expect HTTP 200 and a JSON `iceServers` array with temporary `username` and `credential` values. The function issues two-hour Cloudflare credentials for TURN over UDP, plain TCP, and TLS over TCP on port 443. If it returns 503, check the two Netlify variables and redeploy. If it returns 502, check the Cloudflare key ID and secret.

PeerJS Cloud provides signaling, so there is no PeerServer to deploy. The game uses several public STUN servers and adds the TURN servers returned by the function. If the fetch fails, the game uses STUN only and records the reason in Network diagnostics.

## Test from two different networks

1. On a laptop connected to home Wi-Fi, open the deployed HTTPS game, choose **Play with a friend**, and enter your name. Wait for the room to be ready, then use **Copy link**, **Share**, or the QR code. Select **Ride**.
2. On a phone with Wi-Fi turned off, open the same invitation using mobile data. Enter a different name and tap **Join**. Finish or skip the first-run tutorial if it appears.
3. Drive both vehicles and verify that both screens show the other rider moving with their name and ping. Try a jump and a preset emote. For a reconnect check, briefly turn off mobile data, restore it, and verify that the phone returns to the same room while the host stays open.
4. Open Network diagnostics with **F6** on the laptop and **Settings → Network** on the phone. Expect the same room code and game version, PeerJS `open`, and ICE `connected` or `completed`. Packet rates should appear after a few seconds. `TURN relay yes` confirms the selected path uses TURN. `TURN relay no` with connected ICE means the browsers found a direct path.
5. Have the host pause, reopen **Play with a friend**, and choose **Leave Room**. The guest should see **Host left**. Retrying the expired code should show **Room not found**.

If joining fails, compare both reports using **Copy debug info**. `STUN only` points to the ICE function. PeerJS errors point to signaling. ICE `checking` or `failed` with no `relay` candidates points to TURN configuration or reachability. Different game versions require a reload on the older device. Localhost and LAN addresses can be used for local code-entry tests. Public invites require the deployed HTTPS hostname.

## Run the browser tests locally

Run `npx playwright install chromium webkit` and then `npm test`. The online test uses two independent browser contexts, local signaling, and real WebRTC data channels. The Wi-Fi/mobile-data test above exercises Netlify and the public TURN service. Screenshots are written to `verification/`.
