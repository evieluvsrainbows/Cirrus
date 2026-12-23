# Cirrus

Cirrus is a Bluesky app made for the Mac. It isn't a website in a window: it has real menus, proper keyboard shortcuts, a sidebar and toolbar, and it behaves the way you'd expect a Mac app to.

It's still early. You can read, post, reply, and look after your profile, but some big things are [still missing](#whats-missing), so you'll want to keep another Bluesky app around for now.

This is the place to download Cirrus and to tell me when something's wrong with it. The source code isn't published here.

**[Download the latest alpha](../../releases/latest)** (you'll need a Mac with Apple silicon, running macOS 15 Sequoia or later)

## Installing it

Cirrus isn't notarized by Apple yet, so your Mac will refuse to open it the first time. Here's how to get past that:

1. Unzip the download and drag **Cirrus** into your Applications folder.
2. Try to open it. macOS will stop you.
3. Go to **System Settings > Privacy & Security** and choose **Open Anyway**.

If you're comfortable in Terminal, you can do this instead:

```bash
xattr -dr com.apple.quarantine /Applications/Cirrus.app
```

Cirrus doesn't update itself or tell you when there's a new version, so check back here now and then. After updating, your Mac may ask to let Cirrus use your Keychain, or you may have to sign in again.

### Which build should I get?

The [releases page](../../releases) has a few kinds:

- **Alphas, betas, and release candidates** are the ones to try. There's something new in them, and they come with notes on what to look at.
- **Nightlies** have the very latest changes, built overnight. They're more likely to break. Only the 20 newest are kept.
- **Stable releases** don't exist yet.

Every download comes with a `.sha256` file if you want to check that it arrived intact. Put both in the same folder and run this there:

```bash
shasum -a 256 -c Cirrus-*.zip.sha256
```

## Signing in

Use your handle or email address and an **App Password**. It's a separate password just for one app, and you can revoke it whenever you like. The sign-in window has a link to where you make one.

Your main password works too, including the emailed code if you use two-factor authentication. If your account lives somewhere other than Bluesky, open **Custom Hosting Provider** and enter your server's address.

Your sign-in is stored in your Mac's Keychain, and signing out removes it.

## What you can do

**Read.** Your Following feed, with replies threaded under the posts they answer. New posts wait behind a button, so the feed never jumps while you're reading. Open any post to follow the conversation, even a busy one, one branch at a time. If you'd rather not see replies, reposts, or quotes in your feed, you can turn each of them off.

**Write.** Post, reply, and quote. Cirrus tries hard not to lose your words: if you quit, it crashes, or you're signed out halfway through, your draft is still there when you come back.

**Join in.** Like, repost, save, and share. Follow people, and mute a thread when it gets to be too much.

**Look around.** Open profiles and go back and forward between them like in a browser. Edit your own, including your links, picture, and banner.

**Stay comfortable.** Cirrus follows your Bluesky moderation settings and labelers, and you can mute or block people. (Muting is private. Blocks are public on Bluesky, so Cirrus checks with you first.)

**Make it yours.** Pick light or dark, hide like, repost, and reply counts, shorten `@name.bsky.social` to `@name`, or show exact dates. GIFs can autoplay or stay still.

## What's missing

Planned:

- Notifications (there's only a placeholder for now)
- Search (same)
- A nicer way to sign in, without App Passwords (OAuth)

Also not there yet:

- Attaching photos, videos, or GIFs to posts
- Playing videos (clicking a photo or video opens the post on Bluesky)
- Custom feeds and lists
- Muted words
- Some kinds of attachments, such as starter packs
- Hashtags and links to other posts open on Bluesky, not in Cirrus
- More than one account at a time
- Reporting posts, accounts, or anything else to Bluesky or a labeler (for now, use another Bluesky app for that)

## Keyboard shortcuts

<details>
<summary>Show all shortcuts</summary>

| Shortcut | What it does |
| --- | --- |
| `⌘1`–`⌘4` | Home, Notifications, Search, Profile |
| `⌘[` / `⌘]` | Back and forward |
| `⌥⌘1`–`⌥⌘5` | Profile tabs |
| `⇧⌘[` / `⇧⌘]` | Previous and next profile tab |
| `⌘R` | Refresh |
| `⌘N` | New post |
| `⌘↩` | Send your post |
| `↑` / `↓` | Select a post |
| `↩` or `⌘O` | Open the selected post's thread |
| `Esc` | Deselect |
| `⇧⌘R` | Reply |
| `⌥⌘R` | Repost |
| `⌘L` | Like |
| `⌘D` | Save |
| `⌘0` | Show the main window |
| `⌘,` | Settings |
| `⌃⌘S` | Show or hide the sidebar |
| `⌥⌘T` | Show or hide the toolbar |
| `⌃⌘F` | Full screen |

</details>

## Found a bug? Have an idea?

I'd love to hear it. In Cirrus, choose **Help > Report a Problem** (your version details get filled in for you) or **Help > Request a Feature**. You can also [open an issue](../../issues) here, or find me on Bluesky at [@evieluvsrainbows.bsky.social](https://bsky.app/profile/evieluvsrainbows.bsky.social).

If you're writing an issue by hand, have a quick look to see whether someone's already reported it, and include your macOS version and the Cirrus version from **Cirrus > About Cirrus**. Issues are public, so please never put a password in one.

---

Cirrus is an independent project and isn't affiliated with Bluesky. Copyright © 2026. All rights reserved. The Cirrus binaries are provided as-is for personal use.
