# Dew

A calm, quick video app for Windows and Linux, with a liquid glass interface that moves with your hand.

- **Home** greets you with videos picked from what you watch.
- **Drops** is a stack of short videos. Each one says why it's there.
- **Following** gathers new videos from the channels you follow.
- **Subtitles** sit on their own piece of glass. Change the look, letters, colour, size and timing, or drag them where you want.
- **Comments** load under a video when you scroll to them, with replies.
- **YouTube sign-in** by code or QR brings in the channels you follow and the videos you liked. It can only look, never change anything. You register the app with Google once, for free; Dew shows how.
- **Library** holds your downloads, saved videos, history and settings.

What Dew learns about you stays on your device. Signing in is optional.

## Download

Get the newest version from the [Releases page](https://github.com/HSG2-ALT/dew/releases/latest), or try Dew [in your browser](https://hsg2-alt.github.io/dew/).

- **Windows:** open `Dew-Setup.exe`. It installs for you only and adds Dew to the Start menu. Windows may warn about it, because Dew isn't signed.
- **Linux:** right-click `Dew.AppImage`, allow it to run as a program, then open it. It needs WebKitGTK 4.1, which many desktops already have.

## Status

| | |
|---|---|
| Windows 10 and 11 | Works |
| Linux (WebKitGTK 4.1) | Experimental: opens on an automatic test machine, playback not tried yet |

## How it fits together

| Folder | What it is |
|---|---|
| `Dew/ui` | The interface, the same on Windows and Linux. Plain HTML, CSS and JavaScript, no build step. |
| `engine` | The desktop app in Rust: window, video finding, downloads, MP4 writing. |
| `packaging` | What the Windows installer and the Linux AppImage are made from. |
| `site` | The website, with the real interface running in it. Put your repository name in `site/config.js`. After changing `Dew/ui`, run `site/make/make-web.ps1` to update it. |

## Building

**Desktop:** install [Rust](https://rustup.rs), then run `cargo build --release` in `engine`. Put the program next to `Dew/ui` and a `tools` folder holding [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [Deno](https://github.com/denoland/deno).

**Everything at once:** on GitHub, open Actions, choose Build, then Run workflow. Both versions land on the Releases page.

## Please note

Dew is an independent project. It isn't connected to or endorsed by YouTube or Google. Playing videos without ads and downloading them go against YouTube's terms of service. It's meant for personal use, and only for saving videos you have the right to keep.

## Licence

MIT, see `LICENSE`. Other people's work in Dew is listed in `THIRD-PARTY.md`.
