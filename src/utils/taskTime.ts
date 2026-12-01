export function parseTime(value: string | null) {
  if (!value || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return { hour: Number(value.slice(0,2)), minute: Number(value.slice(3)) };
}
export function formatTime(hour: number, minute: number) {
  const time = [hour, minute].map(n => String(n).padStart(2,'0')).join(':');
  if (!parseTime(time)) throw new RangeError('Invalid time');
  return time;
}
export function reminderDate(date: string, time: string | null) {
  if (!parseTime(time) || !/^\d{4}-\d\d-\d\d$/.test(date)) return null;
  const at = new Date(date+'T'+time+':00');
  if (!Number.isFinite(at.getTime()) || at.getDate() !== Number(date.slice(-2)) || at.getHours() !== Number(time!.slice(0,2))) return null;
  return at;
}
export function reminderTiming(date: string, time: string, previousTime: string | null | undefined, now: number) {
  const when = reminderDate(date, time);
  if (when && when.getTime() > now) return 'upcoming';
  if (when && time === previousTime) return 'elapsed';
  return 'invalid';
}
