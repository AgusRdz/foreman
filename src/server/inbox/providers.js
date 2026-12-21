import { createGithubProvider } from './github.js';
import { createGitlabProvider } from './gitlab.js';

// Providers are kept between refreshes so the gitlab one remembers whose username it already looked up.
export function createProviderSet({ run }) {
  const github = createGithubProvider({ run });
  const gitlabByHost = new Map();
  const gitlab = (host) => {
    if (!gitlabByHost.has(host)) gitlabByHost.set(host, createGitlabProvider({ run, host }));
    return gitlabByHost.get(host);
  };
  return {
    forConfig: ({ inbox }) => [
      ...(inbox.github.enabled ? [github] : []),
      ...(inbox.gitlab.enabled ? [gitlab(inbox.gitlab.host)] : []),
    ],
  };
}
