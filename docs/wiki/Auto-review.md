# Auto-review

Auto-review starts a review [action](Actions.md) of your choice on each pull request waiting for your review that:

- has a local clone in your repository folders,
- is not a draft, and
- whose CI has finished. It waits up to 90 minutes for a CI that still runs.

Turn it on in Settings, Auto-review, and choose the action, which must apply to a review list such as GitHub, review
requested.

## Limits

| Setting | Default |
| - | - |
| Reviews running at once | 2 (1 to 10) |
| Rounds per pull request | 3 (1 to 20) |
| Review again when the author pushes after your review | off |
| Pause above a 5-hour or a 7-day usage percentage | none |
| Active hours by weekday | always |

A head already reviewed is written to `~/.foreman/auto-review.json` and never launched twice. Auto-review starts from an
Inbox refresh, so the Inbox's active hours and its pause while the screen is locked hold it back too.
