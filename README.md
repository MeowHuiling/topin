# Topin

**下次更新：2027年2月以后。**

Topin is a screen-casting app for Windows, macOS, and Linux, with mobile receiver wrappers for Android and iOS. **Web screen projection needs to start Topin on the computer first; a temporary web page link will be generated when the software is running, and the link will be invalid after closing the software.** Open that link or scan its QR code on another device, then enter the six-digit connection code; the screen stream travels directly between devices using WebRTC.

**Download installers for Windows, macOS, Linux, Android, and iOS:** [Latest release](https://github.com/MeowHuiling/topin/releases/latest)

**Download source ZIP:** https://github.com/MeowHuiling/topin/archive/refs/heads/main.zip

## Run locally

```sh
npm install
npm run desktop
```

The desktop app starts the local server and a Cloudflare Quick Tunnel. It displays a temporary HTTPS webpage URL each time it runs. Click **Open casting page** to open the local page in your desktop browser. For other devices to join that session, open the exact temporary link shown by the app (or scan its QR code); the local page and remote webpage use the same room, even though their addresses differ. A phone or tablet can receive a computer's screen in its browser without installing an app. Sharing a phone/tablet screen requires a browser that supports screen capture, which many mobile browsers do not.

Topin uses its own six-digit-room WebRTC casting flow rather than AirPlay, Miracast, or Google Cast. The sender requests the highest resolution and frame rate exposed by the device/browser and avoids intentional downscaling; the receiver renders the incoming stream at the highest size it can display. Actual capture and playback remain limited by each device, browser, network, and display, so 4K/60 FPS cannot be guaranteed universally. Mobile devices can receive a cast in the app or browser; mobile screen sharing is available only where the browser supports `getDisplayMedia`. Native Android MediaProjection and iOS ReplayKit screen capture are not included. The language picker searches all listed languages; translations are currently curated for Simplified Chinese, English, Japanese, Spanish, French, German, and Russian, with English fallback for other choices. Security controls include session credentials, rate limits, and resource caps; automatic discovery and repair of arbitrary unknown attacks is not provided.

The webpage checks its served version against GitHub when opened and every five minutes. If a newer page is available, the desktop app syncs it in the background and shows download progress; the browser reloads when safe, and an active cast is never interrupted. The temporary link stays the same during a page update. The desktop app checks for a newer release on startup and every 30 minutes. Use **Download update** in the app to download the matching platform installer with progress shown; after the download, open its folder and install when convenient. Downloading is optional and does not interrupt casting; installing is manual and may close the app.

Each successful build publishes Windows x64, macOS x64 and arm64, Linux x64 and arm64, an Android APK, and an iOS IPA as assets on a versioned GitHub Release. New releases include a `SHA256SUMS` manifest and GitHub build-provenance attestations; the desktop updater verifies the release asset's SHA-256 digest before making a download available. The Android and iOS apps open a pasted temporary link and can receive a cast; use a compatible browser for mobile screen sharing.

The Android app requires Android 8 (API 26) or later; the iOS app requires iOS 15 or later. Release packages contain the complete app; the web and Windows versions do not depend on signing and retain their full features. Signing only affects platform trust prompts, direct-install requirements, and whether a later Android package can update the current installation. Signing credentials and provisioning are the user's responsibility and are not managed by this project. The Android workflow uses a temporary key, so a later APK update may require uninstalling the previous build first. The iOS release is an **unsigned IPA**; Apple requires users installing it directly to sign it with their own developer certificate and a provisioning profile for the target devices.

Open [Releases](https://github.com/MeowHuiling/topin/releases/latest) to download a package manually. The temporary webpage and its link stop working when you quit the desktop app.

The temporary link is public while the desktop app is running. Only share it and the room code with intended viewers. The app uses a public Cloudflare Quick Tunnel; the webpage is not a permanent hosted service. Host and viewer signaling requests use separate random session credentials, and the server applies request and resource limits. The bundled Cloudflare Tunnel binary is pinned to a specific release and SHA-256 digest at build time. These controls reduce known risks but cannot guarantee detection or automatic repair of every unknown attack. Windows and macOS may show an unsigned-app warning because this project does not have paid platform code-signing certificates.

Before a room is joined, its six-digit code refreshes every 15 seconds. Screen sharing requests the selected display's highest available resolution and a high frame rate without imposing a 60 FPS cap; the browser and device determine the actual capture rate. The receiving page compares the source size and actual incoming frame rate with its own display and connection, and warns about significant differences. While casting, both devices show elapsed time, connection latency, and frame rate in the lower-left overlay. Either device can stop the session; the other is notified and returns to the connection screen. Use **Small window of the screen** where supported to keep the video visible while using other apps; the desktop control window can also be minimized. The web and desktop interfaces have an adjustable glass-transparency setting.

A room supports one sharing device and one viewer; either device can take either role. Screen capture on phones and tablets depends on browser and operating-system support, so those devices can receive a cast even when they cannot share their own screen. Room state is in memory and ends when the desktop app closes. WebRTC uses public STUN servers; restrictive networks may need a TURN service.

The language menu is searchable and lists the ISO 639-1 language codes plus common regional variants. Curated interface translations currently include Simplified Chinese, English, Japanese, Spanish, French, German, and Russian. Other language choices remain selectable and use the English interface fallback.
