# Inbox

The Inbox (`Alt+I`) lists your pull requests on GitHub and merge requests on GitLab: those waiting for your review or
assigned to you, and your own. Under them come the open issues assigned to you. It is what foreman shows when no session is selected.

![The Inbox, with review requests, your own pull requests and the issues assigned to you](../images/inbox.png)

Turn GitHub or GitLab on in Settings, Integrations. foreman asks `gh` and `glab`, under your own logins, every few
minutes (5 by default), and optionally only during some hours and while the screen is unlocked. [Auto-review](Auto-review.md) has its own hours, and
while it is on the Inbox refreshes during them too. GitLab can be a
self-hosted host.

## An item

Each item shows its repository, author and age; a pull or merge request then shows its CI, conflicts, approvals, whether someone else asked for changes
and, on a review request, what your own review says; only what needs attention is in color. An item whose repository has
a local clone in your repository folders gets the buttons of your [actions](Actions.md), which start a session on it.
The first is outlined on every row and filled on the row you mark with `j` and `k` or a click, the one `Enter` runs.

An issue has no branch to review, so give it an action of its own, such as one that starts work on it (see
[Actions](Actions.md)); with none, its row has only the link.

Until GitHub or GitLab first answers, the Inbox says it is loading. **Nothing waits for you** means they answered with
nothing; **Nothing matches** means nothing fits the filter.

When a project was renamed or moved, a clone with the old address is still found, and the item says **origin uses old
path**.

Tick the box before an item's number, or press `x` on it, to pick several: a bar above the list then offers the actions
every picked item has, with how many each would start, and starts one session per item, each in the list without
opening it. An item already running that action is left out.

One that is only assigned to you says **assigned**. It gets the same buttons as a review request, and
[auto-review](Auto-review.md) takes it too.

**Snooze** hides a review request, or one assigned to you, until it changes in any way. The **snoozed** button next to the heading shows the
hidden ones. It does not stop [auto-review](Auto-review.md#hold-a-review); **Hold** does.

## Keys

| Key | Does |
| - | - |
| `/` | focus the filter box |
| `j` / `k` | move |
| `Enter` | run the first action, or show the session already working on it |
| `o` | open in the browser |
| `s` | snooze a review request |
| `h` | hold or release its [auto-review](Auto-review.md#hold-a-review) |
| `x` | pick the marked item, to run one action on several |
| `r` | refresh |
