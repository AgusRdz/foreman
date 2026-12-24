# The app

foreman is a web page, served by the foreman server on your machine. Installed as an app, it has a window of its own,
with its icon in the Dock or the taskbar and no browser around it.

## Installing it

- **Chrome, Edge or Brave**: **Install foreman**, in the address bar or the menu.
- **Safari**: **File, Add to Dock**.

The app is the page at that address. Changing the port means installing it again from the new address.

## Its icon

While a foreman window is open, even minimized, its icon counts the sessions waiting for you. On macOS this needs the
same permission as [notifications](Notifications-and-sounds.md): allow them once.

## While the server is stopped

The app shows that foreman is not running and how to start it, and comes back by itself when the server does. When the
new server is a newer version, after `foreman update` for instance, the page loads again, unless Settings has changes
you have not saved.

A browser tab does the same.

## Quitting

Closing the window does not stop foreman: the server keeps running, and so do your sessions and their notifications.

- **Quit foreman**, in Settings, Sessions or in the palette, stops the server. Sessions keep running in the pty-host.
- **Quit and end every session** also stops the pty-host, after asking. Each conversation can be resumed later.

After a quit, foreman starts again with `foreman start`, or at the next logon with autostart.
