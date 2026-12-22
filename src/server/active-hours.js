const minutesOf = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

// Days are Monday=1 to Sunday=7. A window that wraps midnight belongs to the day it opened on.
export function withinActiveHours(hours, date) {
  if (!hours) return true;
  const minutes = date.getHours() * 60 + date.getMinutes();
  const start = minutesOf(hours.start);
  const end = minutesOf(hours.end);
  const day = ((date.getDay() + 6) % 7) + 1;
  if (start < end) return hours.days.includes(day) && minutes >= start && minutes < end;
  if (minutes >= start) return hours.days.includes(day);
  return minutes < end && hours.days.includes(day === 1 ? 7 : day - 1);
}
