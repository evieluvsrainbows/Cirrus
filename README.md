# Cirrus

A native macOS client for [Bluesky](https://bsky.app), built with AppKit.

This repository hosts **downloads** and the **issue tracker** for Cirrus. The app's source code is not published here.

## Download

**[Cirrus 2027.1 Alpha 1](../../releases/tag/v2027.1-alpha.1)** is the first alpha, and the best build to start with. It covers everyday reading and posting, but it isn't finished: notifications, search and attaching media are still missing, for example. The release notes list what to try and what doesn't work yet.

All builds are on the [releases page](../../releases):

- **Alphas** are prereleases tagged `vX.Y-alpha.N`, made when there is something new to try on the way to a stable release.
- **Stable releases** will be tagged `vX.Y`. There are none yet.
- **Nightly builds** are prereleases tagged `nightly-<build>`, built from the latest development changes. They come out overnight when the app has changed, and may be unstable. Only the 20 most recent are kept.

Requires a Mac with Apple silicon and macOS 15 (Sequoia) or later. Cirrus doesn't check for updates yet, so look here for newer builds.

### Installing

Builds are currently **not notarized**, so macOS blocks them on first launch.

1. Unzip the download and move `Cirrus.app` to `/Applications`.
2. Try to open it once, then go to System Settings → Privacy & Security and choose **Open Anyway**.
   Or clear the quarantine flag in Terminal:

   ```bash
   xattr -dr com.apple.quarantine /Applications/Cirrus.app
   ```

### Verifying your download

Each release includes a `.sha256` file. From the folder containing both files:

```bash
shasum -a 256 -c Cirrus-*.zip.sha256
```

## Reporting problems and ideas

Use [Issues](../../issues). Please search existing issues first, and include your macOS version and the Cirrus version and build number (Cirrus → About Cirrus).

Never include your password or app password in an issue.

## License

Copyright © 2026. All rights reserved. The Cirrus binaries are provided as-is for personal use.
