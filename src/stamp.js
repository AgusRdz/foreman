// "20261221-125501-123": sortable, and unique enough for one person pasting by hand or one schedule firing.
export function stamp(date) {
  const iso = date.toISOString();
  return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}-${iso.slice(20, 23)}`;
}
