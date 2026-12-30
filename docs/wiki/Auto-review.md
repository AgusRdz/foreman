# Auto-review

Auto-review starts a review [action](Actions.md) of your choice on each pull request waiting for your review, or assigned to you and not your own, that:

- has a local clone in your repository folders,
- is not a draft, and
- whose CI has finished. It waits up to 90 minutes for a CI that still runs.

Turn it on in Settings, Auto-review, and choose the action, which must apply to a review list such as GitHub, review
requested or assigned.

## Limits

| Setting | Default |
| - | - |
| Reviews running at once | 2 (1 to 10) |
| Rounds per pull request | 3 (1 to 20) |
| Review again when the author pushes after your review | off |
| Close a review some minutes after it posted its result | off (0 to 1440) |
| Pause above a 5-hour or a 7-day usage percentage | none |
| When to review: always, or only during some hours by weekday | always |

The usage is that of the [Claude account](Launching-sessions.md#another-claude-account) the action runs with. When the
repository chooses it, each account is looked at apart: one at its limit holds back only its own reviews.

With **Review again** on and an isolated action, a push after a review whose session is still open, but has finished,
starts a new session in a worktree of its own, such as `review-11-2`. While that one works or waits for you, the new review waits too.

A review you interrupt gives its place to the next one. One that an API error stopped, such as a usage limit, keeps its
place, so the next pull requests do not run into the same error; when no place is left, the status line says so. Go on
with that session, or kill it, to free the place.

## Hold a review

When you are asked to wait with a review, press **Hold** on it in the Inbox, or `h`. Auto-review then leaves it alone,
whatever is pushed or commented, until you press **Release**. The item stays in the list and says **auto-review on hold**.

- The button shows while auto-review is on.
- A review you start yourself still runs, and one already running goes on.
- **Release** refreshes the Inbox, so the review starts right away if nothing else holds it back.
- A hold lasts through a restart, and while the item is away from your list.

## Closing finished reviews

A review stays open when it ends, so you can read it. With **Close a review this many minutes after it posted its result**,
foreman closes the ones auto-review started, as **Kill** does. The conversation stays in Claude Code, and the next push gets a new
session as always.

It works only with a review skill that tells foreman when it has posted. foreman cannot tell a review whose result is on
the pull request from one that ends with a question, or with something only you should read, so without that every review stays open.

### Adapting your review skill

Add this to the skill, or to the prompt of your review [action](Actions.md):

````markdown
Once the review is posted on the pull request, and only then, tell foreman that it is finished:

```sh
[ -z "$FOREMAN_SESSION" ] || sed 's/^/x-foreman-key: /' "${FOREMAN_HOME:-$HOME/.foreman}/page.key" |
  curl -fsS -m 5 -H @- -H 'content-type: application/json' -d '{}' "http://127.0.0.1:$FOREMAN_PORT/api/sessions/$FOREMAN_SESSION/finish"
```

Do not run it when nothing was posted, when posting failed, or when I have something to read or decide in this session.
````

- foreman sets `FOREMAN_SESSION` and `FOREMAN_PORT` in every session it starts. In any other terminal the command does nothing.
- The key is the one [foreman's commands](Security-and-privacy.md#local-only) use. It is read from its file, so it is not shown in the session.
- It answers `{"ok":true}`. A foreman before this option answers 404, and the review just stays open.
- If your skill posts with a script, put the command at the end of the script: then it cannot be forgotten, nor run when
  posting failed, and it asks for no permission of its own.
- A skill that posts nothing, and leaves the review for you to read, should not use it.

The minutes count from the end of the turn that ran it. A review also stays open while it waits for you, when an error or an
interruption stopped it, when it is [parked](Sessions.md#parking), and when you sent it another prompt, until it says again
that it finished.

## The record

A head already reviewed is written to `~/.foreman/auto-review.json` and never launched twice. Auto-review starts from an
Inbox refresh, so while it is on and within its hours the Inbox refreshes whatever its own hours say, and also while the
screen is locked. A computer that sleeps reviews nothing until it wakes.
