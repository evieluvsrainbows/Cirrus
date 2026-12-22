# Cirrus

A native macOS client for [Bluesky](https://bsky.app), built with AppKit.

This repository hosts **downloads** and the **issue tracker** for Cirrus. The app's source code is not published here.

## Download

Get the latest build from [Releases](../../releases):

- **Stable releases** are tagged `vX.Y`.
- **Nightly builds** are prereleases tagged `nightly-<build>`, built from the latest development changes. They may be unstable. They also go out often, sometimes several times a day, so a newer one will usually replace yours before long. Only the 20 most recent are kept.

Requires macOS 15 (Sequoia) or later.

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
