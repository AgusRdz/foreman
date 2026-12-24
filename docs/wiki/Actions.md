# Actions

An action is a named prompt that starts a session. Make them in Settings, Actions; the arrows set their order, which is
the order of their buttons.

## The prompt

A prompt may use:

| Placeholder | Becomes |
| - | - |
| `{key}` | the pull request, merge request or issue number |
| `{url}` | its link |
| `{repo}` | `owner/name` or `group/project` |
| `{title}` | its title |

An action with no placeholders, or with only `{key}`, can also start from New session and from a
[schedule](Schedules.md); one with `{key}` asks for the number.

## Options

- **Applies to**: the inbox lists the action appears on: GitHub or GitLab, review requested, mine or assigned issues.
- **Isolated**: the session runs in its own git worktree, named after the action and the number, so several reviews of
  one repository can run at once. A non-isolated action waits until the repository has no other live session.
- **Folder**: the action always opens there, also from the Inbox (even with no local clone) and from schedules.

An action that applies to review requests can be the one [auto-review](Auto-review.md) runs.
