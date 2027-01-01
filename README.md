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

Screen sharing requests the selected display's highest available resolution and up to 60 FPS; actual quality depends on the browser, display, hardware, and network. The receiving page compares the source size with the receiver's reported display resolution and warns when they differ significantly. A room supports one sharing device and one viewer. Room state is in memory and ends when the desktop app closes. WebRTC uses public STUN servers; restrictive networks may need a TURN service.
