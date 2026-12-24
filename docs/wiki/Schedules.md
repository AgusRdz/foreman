# Schedules

A schedule starts an [action](Actions.md), or runs a shell command, on a five-field cron schedule while foreman runs. Make
them in Settings, Schedules.

- The time zone is optional; without one, the computer's is used.
- The form says the schedule in words and previews the next runs.
- A command is stopped after 30 minutes, or the limit you set, from 1 to 1440.
- **Catch up** runs once, when foreman starts, a run missed in the last 12 hours.
- **Open session** goes to the session an action last started.
- Each run keeps a log; the last 20 are kept, in `~/.foreman/schedule-runs`.

An action used by a schedule can use no placeholder that only an inbox item fills, such as `{url}`.
