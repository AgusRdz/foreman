# Troubleshooting

**Run `foreman doctor` first.** It names what is missing and how to fix it.

| Problem | What to do |
| - | - |
| The header says the hooks are missing, or a session never leaves "starting", or shows no context meter | The hooks are missing or run another copy of foreman: **Install hooks** in Settings, Integrations, Health, or `foreman install-hooks`, then start a new session. |
| Claude Code says a foreman hook timed out after 5s | The computer was too busy to start the hook in time, and that event was lost. Hooks now have 15 seconds: run `foreman install-hooks` once to give them to hooks installed before, then start a new session. |
| Port already in use | Another program holds it. Set `FOREMAN_PORT`, or `port` in `config.json`. A second `foreman start` while foreman runs says so and ends without error. |
| The app says foreman is not running | `foreman start`. With autostart it starts at the next logon. |
| No notification appears | Allow notifications for foreman (**Allow notifications** in the header). On macOS, allow foreman in System Settings, Notifications (or Script Editor, without the Command Line Tools), and check that no Focus mode is on. |
| macOS notifications say Script Editor | foreman's notifier needs the Command Line Tools: `xcode-select --install`; it builds itself at the next notification. |
| The app icon shows no count | It needs the notifications permission, and a foreman window open. |
| No sound plays | The browser holds sound back until you click or type in the page once after it loads. |
| A sound of your own is not offered | Its name takes lowercase letters, digits and dashes; it must be MP3, WAV, OGG or M4A and under 1 MB. Press **Look for new sounds**. |
| A font just installed does not show | Restart the browser or the app. |
| A blue button sits at the terminal's cursor | The system's writing tools are on: turn them off in Settings, Sessions. |
| The usage meter says "usage unavailable" | foreman asks `claude -p "/usage"`. From Git Bash, a bare `/usage` argument becomes a Windows path, so try it from PowerShell or `cmd`. foreman itself is not affected. |
| Settings say they changed elsewhere | The file was edited by hand or from another tab: press Reload. |
| macOS: *"foreman" cannot be opened* or *Apple could not verify "foreman"* | The archive came from a browser. Check it, then `xattr -dr com.apple.quarantine ~/.foreman/bin` ([more](Getting-started.md#if-your-system-blocks-foreman)). |
| Windows: *Windows protected your PC* | **More info**, then **Run anyway**; or `Get-ChildItem -Recurse "$env:USERPROFILE\.foreman\bin" \| Unblock-File` ([more](Getting-started.md#if-your-system-blocks-foreman)). |
| `foreman update` refuses a release | Its signature or its hash did not match, and nothing was changed. Try again later, and report it if it stays. |

The server's log is in `~/.foreman/server.out.log` and `server.err.log` when it runs from autostart or the install
script.
