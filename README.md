# Topin

Topin is a browser-based screen-casting MVP. One device shares its screen and a second device joins with a six-digit room code or by scanning the invitation QR code. The screen stream travels directly between browsers using WebRTC; the Node server only serves the app and relays connection setup messages.

**投屏网页（临时预览）:** https://94136308-a6a1-4345-b522-a5bb75111e6d--3000.eastus.adcproxy.io

**Download source ZIP:** https://github.com/MeowHuiling/topin/archive/refs/heads/main.zip

## Run locally

```sh
npm start
```

Open `http://localhost:3000` in a recent browser. The sharing browser asks you to choose a screen, window, or tab, targeting up to 4K at 60 FPS when supported by the browser, source display, hardware, and network. The viewer can enter the displayed room code or scan the QR code with a phone or tablet camera. Either side can end its session at any time.

## Deploy

Run the Node server on a host reachable by both browsers and serve it over HTTPS. Screen capture requires a secure browser context (HTTPS, or localhost for local development). Room and signaling state is held in server memory, so use one server instance; rooms are lost when it restarts. A room currently supports one sharing device and one viewer. WebRTC uses a public STUN service to help peers connect; restrictive networks may need a TURN service.

The room code is a temporary access token, not user authentication. Join attempts are rate-limited by the network address seen by the server. Share the code or QR invitation only with people who should be able to watch.
