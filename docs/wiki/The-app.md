# The app

foreman is a web page, served by the foreman server on your machine. Installed as an app, it has a window of its own,
with its icon in the Dock or the taskbar and no browser around it.

## Installing it

Browsers install an app only when you ask, so it takes one click: the install script opens the page, and **Install
app** in its header installs it.

- **Chrome, Edge or Brave**: **Install app** shows the browser's own prompt; **Install foreman** in the address bar or
  the menu does the same.
- **Safari**: **File, Add to Dock**; **Install app** says so.

An app of Chrome, Edge or Brave is connected together with its browser. A Safari web app keeps its own storage, so it asks
once more: open **Using a private window or another browser?** in it, run `foreman open --code` in a terminal and paste
the code ([why](Security-and-privacy.md#local-only)).

Once installed, or turned down, the button goes away; the palette (`Alt+K`) still offers **Install foreman as an app**.

A link to foreman opened from elsewhere, such as a notification's, brings the app's window forward and opens what it
points at, instead of opening a second window.

The app is the page at that address. Changing the port means installing it again from the new address.

## Its icon

While a foreman window is open, even minimized, its icon counts the sessions waiting for you. On macOS this needs the
same permission as [notifications](Notifications-and-sounds.md): allow them once.

## While the server is stopped

The app shows that foreman is not running and how to start it, and comes back by itself when the server does. When the
new server is a newer version, after `foreman update` for instance, the page loads again, unless Settings has changes
you have not saved.

A browser tab does the same.

## Updates

foreman checks GitHub for a newer release a minute after it starts and every 12 hours. When there is one, the header
says **foreman 0.9.2 is out**: it opens what is new and **Update now**, which installs it as `foreman update` does,
checked against its signature, and starts foreman again; your sessions keep running. The dialog says what it is doing
until the page loads the new version by itself and says it is running; when the update fails, it says why, and
`~/.foreman/update.log` has the details. Settings, Integrations, Updates turns the check off or runs it now, and so does **Check for updates**
in the palette. From a checkout, update with `git pull` and `npm install` instead.

## Claude usage

The header shows how much is left of your plan's 5-hour session and of its week, such as **5h 35% left**, with a bar that
empties as you use it. Each is green, amber from 20% left and red from 10%. Hover one, or reach it with `Tab`, for how much
of it is used and when it starts over. [A notification](Notifications-and-sounds.md#little-usage-left) can tell you when little is left. With less room it drops the bars, then the word. It is read at most every five
minutes.

With other [Claude accounts](Launching-sessions.md#another-claude-account) in Settings, it is that of the account of the
session on screen, whose name it shows, and that of Default elsewhere, such as in the Inbox, or on a session started
outside foreman.

## Quitting

Closing the window does not stop foreman: the server keeps running, and so do your sessions and their notifications.

- **Quit foreman**, in Settings, Sessions or in the palette, stops the server. Sessions keep running in the pty-host.
- **Quit and end every session** also stops the pty-host, after asking. Each conversation can be resumed later.

After a quit, foreman starts again with `foreman start`, or at the next logon with autostart.
