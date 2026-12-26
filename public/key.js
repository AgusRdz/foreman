// What this browser shows the server with every request. It is kept in localStorage, not in a cookie: a cookie of
// 127.0.0.1 also goes to every other port, such as a development server's.
const KEY = 'foreman.key';

export const savedKey = () => localStorage.getItem(KEY) ?? '';
export const saveKey = (key) => localStorage.setItem(KEY, key);
export const keyHeader = () => ({ 'x-foreman-key': savedKey() });
// Another window of this browser was unlocked.
export const onKeySaved = (fn) => addEventListener('storage', (ev) => { if (ev.key === KEY && ev.newValue) fn(); });
