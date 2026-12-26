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
| Pause above a 5-hour or a 7-day usage percentage | none |
| When to review: always, or only during some hours by weekday | always |

With **Review again** on and an isolated action, a push after a review whose session is still open, but has finished,
starts a new session in a worktree of its own, such as `review-11-2`. While that one works or waits for you, the new review waits too.

A review you interrupt gives its place to the next one. One that an API error stopped, such as a usage limit, keeps its
place, so the next pull requests do not run into the same error; when no place is left, the status line says so. Go on
with that session, or kill it, to free the place.

A head already reviewed is written to `~/.foreman/auto-review.json` and never launched twice. Auto-review starts from an
Inbox refresh, so while it is on and within its hours the Inbox refreshes whatever its own hours say, and also while the
screen is locked. A computer that sleeps reviews nothing until it wakes.
