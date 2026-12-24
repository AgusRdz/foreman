# Notifications and sounds

## Notifications

When a session waits for you, you get one notification, never two:

- With a foreman window open, even minimized or behind others, that window shows it, as foreman, and a click opens the
  session. It needs your permission once: **Allow notifications** in the header, or in Settings, Notifications.
- With no foreman window open, the system shows it.
- A window in front of you shows none, since you see foreman already.

The system's own notifications:

- **Windows**: a click opens the session.
- **macOS**: they come from Script Editor, and a click does not open foreman. Allow notifications for Script Editor in
  System Settings, Notifications.
- **Linux**: they need `notify-send`.
- **WSL**: they are Windows ones, sent through `powershell.exe`.

Turn notifications off in Settings, Notifications.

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
