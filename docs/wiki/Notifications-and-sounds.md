# Notifications and sounds

## Notifications

When a session waits for you, you get one notification, never two:

- With a foreman window open, even minimized or behind others, that window shows it, as foreman, and a click opens the
  session. It needs your permission once: **Allow notifications** in the header, or in Settings, Notifications.
- With no foreman window open, the system shows it.
- A window in front of you shows none, since you see foreman already.

The system's own notifications:

- **Windows**: a click opens the session.
- **macOS**: they come from foreman, with its icon, and a click opens the session: in the foreman app when you
  installed it from Chrome, Edge or Brave (its window comes forward, without opening another), in the browser
  otherwise. For this foreman builds a small notifier app on your Mac the first time, in `~/.foreman/notifier`, with the
  Command Line Tools (`xcode-select --install` if you do not have them); macOS then asks once whether foreman may send
  notifications. Without the Command Line Tools they come from Script Editor and a click opens nothing: allow
  notifications for Script Editor in System Settings, Notifications.
- **Linux**: they need `notify-send`.
- **WSL**: they are Windows ones, sent through `powershell.exe`.

Turn notifications off in Settings, Notifications.

A [phone](Phone.md) gets none: its page tells you what is new only while it is open.

### Your own pull requests

After each refresh of the [Inbox](Inbox.md), foreman tells what is new about your own open pull requests and merge
requests:

| Told | Told again |
| - | - |
| its CI failed | when it fails after a retry, or after a push |
| changes were requested | once the request was gone and there is a new one |
| it has conflicts | when they come back, or are still there after a push |
| it is ready to merge: nothing blocks it, and its CI passed or someone approved it | after a push |

- A click on the notification opens the pull request. With more than three at once there is a single notification with
  the counts, and a click on it opens foreman.
- The foreman window also lists them in its corner, the newest first, until you open or dismiss each one. Loading the
  page again empties the list.
- Drafts are left out until they are ready for review.
- The first refresh of each source tells nothing. A restart repeats nothing, and what changed while foreman was off is
  told at the next start.
- They come as often as the Inbox refreshes, and only within its hours.

Turn them off in Settings, Notifications, **Tell me when one of my own pull requests needs me**. With notifications off
altogether, only the list in the window says it.

### Little usage left

Settings, Notifications, **Tell me when little Claude usage is left** does so when the 5-hour window or the week of your plan is
down to the percentage you choose, with when it starts over. It is off until you choose one. Each window is told once,
until it starts over or foreman restarts. A window in front of you says it itself, and so do the open ones when
notifications are off.

It uses the readings of the [meter in the header](The-app.md#claude-usage) and never starts one of its own. So it needs a
foreman window open, and with several accounts it covers the one the header shows. The readings
[auto-review](Auto-review.md#limits) takes for its usage limits count too.

## Sounds

The page plays a sound when a session waits for you and when one finishes a turn, with a choice of sound for each. The
browser holds sound back until you click or type in the page once after loading it.

### Your own sounds

1. Put the files in `~/.foreman/sounds`, one per sound, named with lowercase letters, digits and dashes, such as
   `ding-dong.mp3`.
2. In Settings, Notifications, press **Look for new sounds**. They are offered next to the built-in ones.

- MP3 and WAV play in every browser, OGG and M4A in most.
- Short ones work best: 0.3 to 1.5 seconds. Files of 1 MB or more are not offered.
- They play a little below full volume, so trim any silence at the start and keep them about as loud as the built-in
  ones.
- If the file chosen is gone or cannot play, the built-in default for that event plays instead.
