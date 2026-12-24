<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/icon-dark.png">
  <img src="assets/icon-light.png" width="96" height="96" alt="Cirrus app icon">
</picture>

# Cirrus

**A Bluesky app made for the Mac.**

[**Download the latest alpha**](../../releases/latest)

Apple silicon · macOS 15 Sequoia or later

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/cirrus-home-dark.png">
  <img src="assets/cirrus-home-light.png" width="100%" alt="The Cirrus window: a sidebar beside the Home feed, showing a photo post with a reply threaded under it, and a link card">
</picture>

[Features](#what-you-can-do) · [Install](#installing-it) · [What's missing](#whats-missing) · [Shortcuts](#keyboard-shortcuts) · [Feedback](#found-a-bug-have-an-idea)

</div>

Real menus, proper keyboard shortcuts, a sidebar and toolbar: Cirrus behaves the way you'd expect a Mac app to.

> [!NOTE]
> Cirrus is still early. You can read, post, reply, and look after your profile, but some big things are [still missing](#whats-missing), so you'll want to keep another Bluesky app around for now.

## What you can do

- **Read.** Your Following feed, with replies threaded under the posts they answer. New posts wait behind a button, so the feed never jumps while you're reading. Open any post to follow the conversation one branch at a time. You can leave replies, reposts, or quotes out of your feed.
- **Write.** Post, reply, and quote. If you quit, Cirrus crashes, or you're signed out halfway through, your draft is still there when you come back.
- **Join in.** Like, repost, save, and share. Follow people, and mute a thread when it gets to be too much.
- **Look around.** Open profiles and go back and forward between them like in a browser. Edit your own, including your links, picture, and banner.
- **Stay comfortable.** Cirrus follows your Bluesky moderation settings and labelers, and you can mute or block people. (Muting is private. Blocks are public on Bluesky, so Cirrus checks with you first.)
- **Make it yours.** Pick light or dark, hide like, repost, and reply counts, shorten `@name.bsky.social` to `@name`, or show exact dates. GIFs can autoplay or stay still.

This is the place to download Cirrus and to tell me when something's wrong with it. The source code isn't published here.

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

## What's missing

Bluesky's own app does a lot that Cirrus doesn't yet. Open a topic to see what you'd notice.

<details>
<summary><strong>Planned</strong></summary>

- Notifications, including per-account post alerts (there's only a placeholder for now)
- Search, including its filters (same)
- Signing in without an App Password (OAuth)

</details>

<details>
<summary><strong>Messages</strong></summary>

- Direct messages and group chats
- Sending a post to a chat

</details>

<details>
<summary><strong>Finding people and posts</strong></summary>

- Discover, trending topics, custom feeds, and lists. Home is your Following feed only.
- Starter packs
- Suggestions for who to follow
- Seeing who's in someone's followers or following
- Seeing who liked, reposted, or quoted a post
- Hashtags, cashtags, and links to other posts open on Bluesky, not in Cirrus

</details>

<details>
<summary><strong>Posting</strong></summary>

- Attaching photos, videos, or GIFs
- Link preview cards
- Writing a whole thread in one go
- Editing a post
- Saving several drafts (Cirrus only keeps the one you were interrupted on)
- Suggestions while you type an `@mention`
- Choosing who can reply to or quote your post
- Adding content warnings
- Pinning a post

</details>

<details>
<summary><strong>Reading and sharing</strong></summary>

- Looking back through your saved posts. You can save them, but not browse them here yet.
- Playing videos (clicking a photo or video opens the post on Bluesky)
- Translating posts
- Saving a post as an image
- Verification checkmarks, live badges, and pinned posts on profiles
- QR codes for sharing a profile

</details>

<details>
<summary><strong>Safety and privacy</strong></summary>

- Reporting posts, accounts, or anything else (use another Bluesky app for that)
- The moderation inbox, for following your reports and appeals
- Muted words, muting just someone's reposts, and hiding individual posts or replies
- Changing your content filters or subscribing to labelers. Cirrus follows the choices you've made elsewhere.
- Privacy settings, such as keeping your posts out of Discover or away from signed-out visitors

</details>

<details>
<summary><strong>Your account</strong></summary>

- Creating an account
- Changing your handle, email, password, or two-factor settings
- Managing App Passwords
- Using more than one account at a time

</details>

## Keyboard shortcuts

<details>
<summary>Show all shortcuts</summary>

### Getting around

| Shortcut | What it does |
| --- | --- |
| `⌘1`–`⌘4` | Home, Notifications, Search, Profile |
| `⌘[` / `⌘]` | Back and forward |
| `⌥⌘1`–`⌥⌘5` | Profile tabs |
| `⇧⌘[` / `⇧⌘]` | Previous and next profile tab |
| `⌘R` | Refresh |

### Posts

| Shortcut | What it does |
| --- | --- |
| `⌘N` | New post |
| `⌘↩` | Send your post |
| `↑` / `↓` | Select a post |
| `↩` or `⌘O` | Open the selected post's thread |
| `Esc` | Deselect |
| `⇧⌘R` | Reply |
| `⌥⌘R` | Repost |
| `⌘L` | Like |
| `⌘D` | Save |

### Window

| Shortcut | What it does |
| --- | --- |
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
