# Topin

Topin is a desktop screen-casting app for Windows and macOS. It runs the local casting page and creates a temporary public webpage so a phone or tablet can join using a six-digit room code or QR code. The screen stream travels directly between browsers using WebRTC.

**Get the latest Windows/macOS builds:** [GitHub Actions](https://github.com/MeowHuiling/topin/actions/workflows/desktop-builds.yml)

**Download source ZIP:** https://github.com/MeowHuiling/topin/archive/refs/heads/main.zip

## Run locally

```sh
npm install
npm run desktop
```

The desktop app starts the local server and a Cloudflare Quick Tunnel. It displays a new temporary HTTPS webpage URL each time it runs. Click **Open casting page** to open the local page in your desktop browser, start sharing, and give the temporary URL or room QR code to the receiving device. The running app checks GitHub `main` every five minutes and refreshes the webpage assets and tunnel link when it detects a web update; share the new link after an update. The tunnel and URL stop working when you quit the desktop app.

Each push to `main` automatically builds Windows and macOS installers. Open the latest successful [desktop build](https://github.com/MeowHuiling/topin/actions/workflows/desktop-builds.yml), then download the installer from its **Artifacts** section. Build artifacts are temporary and expire. Web page updates arrive automatically while the desktop app is running; server and desktop-software changes require installing the newer build.

The temporary link is public while the desktop app is running. Only share it and the room code with intended viewers. The app uses a public Cloudflare Quick Tunnel; the webpage is not a permanent hosted service. Windows and macOS may show an unsigned-app warning because this project does not have paid platform code-signing certificates.

Screen sharing targets up to 4K at 60 FPS when supported by the browser, display, and hardware. A room supports one sharing device and one viewer. Room state is in memory and ends when the desktop app closes. WebRTC uses public STUN servers; restrictive networks may need a TURN service.
