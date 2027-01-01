# Topin

Topin is a desktop screen-casting app for Windows, macOS, and Linux. It runs the same casting webpage used by phones and tablets and creates a temporary public link. The local page opened by the desktop app and remote devices on that link share the same room and signaling service. Use the six-digit room code or QR code to connect; the screen stream travels directly between browsers using WebRTC.

**Download installers for Windows, macOS, and Linux:** [Latest release](https://github.com/MeowHuiling/topin/releases/latest)

**Download source ZIP:** https://github.com/MeowHuiling/topin/archive/refs/heads/main.zip

## Run locally

```sh
npm install
npm run desktop
```

The desktop app starts the local server and a Cloudflare Quick Tunnel. It displays a temporary HTTPS webpage URL each time it runs. Click **Open casting page** to open the local page in your desktop browser. For other devices to join that session, open the exact temporary link shown by the app (or scan its QR code); the local page and remote webpage use the same room, even though their addresses differ. A phone or tablet can receive a computer's screen in its browser without installing an app. Sharing a phone/tablet screen requires a browser that supports screen capture, which many mobile browsers do not.

The webpage checks its served version against GitHub when opened and every five minutes. If a newer page is available, the desktop app syncs it in the background and the browser reloads when safe; an active cast is never interrupted. The temporary link stays the same during a page update. The desktop app checks for a newer release on startup and every 30 minutes. Use **Download update** in the app when you want to update; it is optional, and the current version continues working if you skip it. The download opens the matching platform installer.

Each successful build publishes Windows x64, macOS x64 and arm64, and Linux x64 and arm64 installers as assets on a versioned GitHub Release in this repository. Open [Releases](https://github.com/MeowHuiling/topin/releases/latest) to download a package manually. The temporary webpage and its link stop working when you quit the desktop app.

The temporary link is public while the desktop app is running. Only share it and the room code with intended viewers. The app uses a public Cloudflare Quick Tunnel; the webpage is not a permanent hosted service. Windows and macOS may show an unsigned-app warning because this project does not have paid platform code-signing certificates.

Before a room is joined, its six-digit code refreshes every 15 seconds. Screen sharing requests the selected display's highest available resolution and a high frame rate without imposing a 60 FPS cap; the browser and device determine the actual capture rate. The receiving page compares the source size and actual incoming frame rate with its own display and connection, and warns about significant differences. While casting, both devices show elapsed time, connection latency, and frame rate in the lower-left overlay. Either device can stop the session; the other is notified and returns to the connection screen. Use **画面小窗** where supported to keep the video visible while using other apps; the desktop control window can also be minimized. The web and desktop interfaces have an adjustable glass-transparency setting.

A room supports one sharing device and one viewer; either device can take either role. Screen capture on phones and tablets depends on browser and operating-system support, so those devices can receive a cast even when they cannot share their own screen. Room state is in memory and ends when the desktop app closes. WebRTC uses public STUN servers; restrictive networks may need a TURN service.
