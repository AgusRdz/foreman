# On your phone

Read your sessions and write to them from a phone, as chats, while they run on your computer. It is off until you turn
it on, and with it off foreman answers on this computer only, as always.

## Set it up

The phone reaches the computer through [Tailscale](https://tailscale.com), a private network between your own devices.
Its free plan is enough. foreman opens nothing to the internet and has no servers of its own.

1. Install Tailscale on the computer and on the phone, and sign in to the same network on both. `tailscale status` on the
   computer lists the two once they are connected. With Homebrew it is `brew install --cask tailscale-app`, in a terminal
   that can ask for your password.
2. On the computer, open Settings, **Phone access**, and press **Turn on**. It says what is missing, if anything:
   Tailscale off, or MagicDNS, HTTPS certificates or Serve to be allowed in your network, with a link to each.
3. Press **Pair a phone** and point the phone's camera at the QR code.
4. On the phone, press **Pair**. The computer tells you that a phone was paired.

The first time, the page can take a while to open, while Tailscale gets its certificate.

**On an iPhone or iPad**, Safari and an app on the Home Screen count as two devices. To have foreman on the Home Screen,
open the link, add the page to the Home Screen without pressing Pair, open it from there and type the code the computer
shows.

It stays on after a restart, until you press **Turn off**.

## What to know first

- The computer has to be awake and online.
- A phone runs one VPN at a time: turning another one on there disconnects foreman.
- Tailscale encrypts the connection to foreman on any Wi-Fi, but by default not the rest of what the phone does.
- Turning it on asks for an HTTPS certificate, and every certificate is listed in public logs for good. So the name of
  the computer in Tailscale, such as `my-laptop.tail1234.ts.net`, is public from then on. Rename it in Tailscale first if
  it says too much. The name lets nobody in.

## Devices

There is room for one phone and, with **A tablet too**, one tablet. Pairing starts only from the computer, with a code
that works once, for five minutes. **Replace** pairs another device in the place of one, which works until then;
**Remove** cuts one off at once. A paired device can do in your sessions whatever you can, so remove one you lose.

## The page

- **The list** has the sessions that wait for you first, then those with an answer you have not read, then the rest, each
  with the last thing said in it.
- **A session** is a conversation: your prompts and Claude's answers, the latest first to load, with a box to write in.
  What Claude does in between is in the terminal. While a session waits for an answer the box is closed, so what you
  write never lands in a dialog.
- **What a session asks** comes in the conversation, with buttons: allow a command or an edit once or deny it, answer
  Claude's questions, approve a plan or keep planning. You see the whole command or change first; one too long to show
  can only be denied there, or answered in the terminal. The same dialog is open on the computer, and the first answer
  counts. Always allowing something stays in the terminal.
- **Terminal** shows the session's terminal in the size it has on the computer, to move around in: it never changes the
  computer's. A row of keys has those a phone lacks, such as Esc, the arrows and Ctrl+C.

A session started outside foreman can be read but not written to. Starting sessions, Settings and the rest stay on the
computer.

While the page is open it tells you when a session waits or finishes. There are no push notifications. What you missed is
in the list when you come back, and an answer read on the phone or on the computer is read on both.

You can see the page on the computer too, without phone access: `Alt+K`, **Open the phone page in a window**.

## When it does not connect

- **A session waits, and there are only words and no buttons**: foreman's hooks are from an earlier version (the header on
  the computer says so; press **Install hooks** in Settings, Integrations), the session was already waiting when you
  paired the phone, or foreman restarted meanwhile. Answer it in the terminal.
- **The page does not open**: check that the computer is awake, and that Tailscale is on in the phone. Another VPN app
  turns it off.
- **It asks for a code again**: the device was removed or replaced on the computer, or the browser cleared its data. Pair
  it again.
- **Settings, Phone access shows a problem**: foreman tries again every minute while it is on, so once Tailscale is back
  there is nothing to press.
- **Port 443 is taken**: foreman uses port 443 of the computer's address, or else 8443 or 10000, and leaves alone what
  Tailscale already serves there and what another program holds, such as Traefik or nginx in Docker.
- **The page does not load or warns about its certificate**: a program that took the port after you turned phone access on
  may answer in its place. Press **Turn off** and **Turn on**, and pair the phone again if the address changed.
- **On Linux, Tailscale does not let your user change this**: run `sudo tailscale set --operator=$USER` once.
