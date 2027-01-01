# Topin

Topin is a desktop screen-casting app for Windows, macOS, and Linux. It runs the same casting webpage used by phones and tablets and creates a temporary public link. The local page opened by the desktop app and remote devices on that link share the same room and signaling service. Use the six-digit room code or QR code to connect; the screen stream travels directly between browsers using WebRTC.

**Download installers for Windows, macOS, and Linux:** [Latest release](https://github.com/MeowHuiling/topin/releases/latest)

**Download source ZIP:** https://github.com/MeowHuiling/topin/archive/refs/heads/main.zip

## Run locally

```sh
npm install
npm run desktop
```

The desktop app starts the local server and a Cloudflare Quick Tunnel. It displays a new temporary HTTPS webpage URL each time it runs. Click **Open casting page** to open the local page in your desktop browser. For other devices to join that session, open the exact temporary link shown by the app (or scan its QR code); the local page and remote webpage use the same room, even though their addresses differ. A phone or tablet can receive a computer's screen in its browser without installing an app. Sharing a phone/tablet screen requires a browser that supports screen capture, which many mobile browsers do not. The running app checks GitHub `main` every five minutes and refreshes the webpage assets and tunnel link when it detects a web update; share the new link after an update. The tunnel and URL stop working when you quit the desktop app.

Each push to `main` builds Windows x64, macOS x64 and arm64, and Linux x64 and arm64 installers, then publishes them as assets on a versioned GitHub Release in this repository. Open [Releases](https://github.com/MeowHuiling/topin/releases/latest) and download the installer for your platform. Web page updates arrive automatically while the desktop app is running; server and desktop-software changes require installing the newer build.

The temporary link is public while the desktop app is running. Only share it and the room code with intended viewers. The app uses a public Cloudflare Quick Tunnel; the webpage is not a permanent hosted service. Windows and macOS may show an unsigned-app warning because this project does not have paid platform code-signing certificates.

Screen sharing targets up to 4K at 60 FPS when supported by the browser, display, and hardware. A room supports one sharing device and one viewer. Room state is in memory and ends when the desktop app closes. WebRTC uses public STUN servers; restrictive networks may need a TURN service.
