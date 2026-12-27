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

### A skill as the prompt

A prompt can be a slash command, such as `/review-pr {url}`: the session then starts by running that Claude Code skill
with the link as its arguments. A skill has no length limit, can carry files of its own, and works in any terminal too.
When it lives in `~/.claude/skills`, or in `skills` in the folder of the action's account, the action's row and its editor have **Open skill**, which opens its `SKILL.md` in
the editor your system gives text files. A skill of a plugin or of the repository runs the same, without the button.

## Options

- **Applies to**: the inbox lists the action appears on: GitHub or GitLab, review requested or assigned, mine or assigned issues.
- **Isolated**: the session runs in its own git worktree, named after the action and the number, so several reviews of
  one repository can run at once. A non-isolated action waits until the repository has no other live session.
- **Folder**: the action always opens there, also from the Inbox (even with no local clone) and from schedules.
- **Model**, **Effort** and **Permission mode**: how `claude` starts, wherever the action starts: Inbox, New session,
  schedules and auto-review. Default leaves each to Claude Code.
- **Account**, when Settings has any: the [Claude account](Launching-sessions.md#another-claude-account) it runs with,
  `account` in `config.json`. Left out, it is Default, or that of the repository once an account lists folders; then
  `"Default"` names the default one.

| Option | In `config.json` | Flag | Values |
| - | - | - | - |
| Model | `model` | `--model` | `fable`, `opus`, `sonnet`, `haiku`, or any model name under **Other…** |
| Effort | `effort` | `--effort` | `low`, `medium`, `high`, `xhigh`, `max` |
| Permission mode | `permissionMode` | `--permission-mode` | `manual`, `acceptEdits`, `plan`, `auto`, `dontAsk` |

**Other…** asks for a model name before **Save** or **Launch** goes on.

`dontAsk` denies what is not already allowed instead of asking, which suits schedules and auto-review: nothing waits on a
question nobody will answer. `bypassPermissions` is not offered, and a `config.json` that has it is refused.

An action that applies to review requests can be the one [auto-review](Auto-review.md) runs. To have its
sessions closed when they finish, [its skill has to say so](Auto-review.md#adapting-your-review-skill).
