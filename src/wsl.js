import os from 'node:os';

export const isWsl = ({ platform = process.platform, release = os.release() } = {}) => platform === 'linux' && /microsoft/i.test(release);

// Windows adds its own PATH after the Linux one. Its programs cannot run in a Linux folder and are slow to look up, so
// only what is meant to be a Windows program is searched there.
export const isWindowsDir = (dir) => /^\/mnt\/[a-z](?:\/|$)/i.test(dir);
