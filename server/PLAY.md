# DUSTLINE · Dish Crater

Run this folder with Node.js 22. No package installation or account is needed. The browser game, original artwork, physics and two-seat room service are included.

## Play on one computer

From the extracted DUSTLINE folder, run `node server/game.mjs` and open [DUSTLINE](http://127.0.0.1:5189/). By default the server listens only on this machine. Press Control+C to stop it.

Choose **Chase** for the 1,260 m route, **Quick run** for the original 420 m sprint, or **1 v 1 duel** to race the bot or open a private room.

## Two computers on a trusted network

1. Run `node server/game.mjs --lan --port 5190` on one of them. This makes the game reachable on that network.
2. Use the **network address** printed in the terminal to open the game on the host computer. A link beginning with 127.0.0.1 only works on the host.
3. Choose **1 v 1 duel** and **Invite a friend**. Copy the invitation. Open it on the other device and select **Join duel**. If the browser blocks clipboard access, select the link and copy it manually.
4. Drive through the cell and then the blue gate. The active gate changes after a delivery. Pulse a carrier to dislodge the cell after their shield fades. Three deliveries win. Both drivers can vote to rematch. Starting sides and the opening gate swap.

## Playing over the internet

Use one running Node process with an HTTPS address and a WebSocket-capable proxy. Forward the original host header and route both the game at `/` and the WebSocket upgrade at `/duel` to the same process. Configure `DUSTLINE_HOST=0.0.0.0` on a host that needs an external bind. The server reads `PORT` or uses 5189. For a container, the included Dockerfile runs the same service on port 5189. No static-only host can run the room service.

Room membership uses the random link. Anyone with it can take an open seat. Send it privately. There are two seats per room and a limit of 12 simultaneous rooms per process. Rooms live only in memory. Restarting the server closes them. The cap limits resource usage and has not been load-tested as a capacity claim. There are no public listings or accounts.

## Drive

Use W to accelerate, A and D to turn, S to reverse and Space to brake into a slide. The mouse aims. Click or hold to pulse. Hold Q or the right mouse button for rear view. V switches to the cockpit, M toggles audio and F toggles fullscreen. R restarts a solo drive or recovers your rover in a duel, giving up the cell. Escape opens the menu. A private match keeps running.

The game targets desktop WebGL 2 with hardware acceleration. The six-second replay can be saved in supported browsers. Its format depends on the browser encoder. Choose Photo on the results screen to scrub the replay, drag to orbit the rover and save a full-resolution PNG with no interface. All credits and licenses are in `dist/credits`.
