# foreman

A local workspace for running and supervising parallel Claude Code sessions: start sessions from your GitHub and GitLab
work, watch every terminal in one place, run sessions on a schedule, and let it review the pull requests waiting on you.

It runs on your machine only, on `127.0.0.1`, under your own `claude`, `gh` and `glab` logins.

## Requirements

- Node.js 22 or newer
- [Claude Code](https://docs.claude.com/en/docs/claude-code) (`claude` on `PATH`)
- Optional: [GitHub CLI](https://cli.github.com/) (`gh`) and [GitLab CLI](https://gitlab.com/gitlab-org/cli) (`glab`),
  logged in, for the Inbox

## Development

```sh
npm install
npm test
```

Before every push, run `npm run check-clean`. It fails if any file, or the commit history, contains a term listed in
`~/.foreman/forbidden.txt` (one term per line, `#` for comments). The list stays outside the repo.

## Status

Early work in progress. Milestones:

1. Skeleton
2. Sessions and terminals
3. Actions, New session and worktrees
4. Inbox (GitHub, GitLab)
5. Schedules
6. Auto-review
7. Polish
