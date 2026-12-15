/** A date typed into the app's date boxes (DD-MM-YYYY), `daysFromToday` days after today (negative = before). */
export function ddmmyyyy(daysFromToday = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromToday);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
}

/** "29 Dec 2026" (September is "Sept"): the date format of the printed purchase order. */
export function printedDate(daysFromToday = 0): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  const date = new Date();
  date.setDate(date.getDate() + daysFromToday);
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}
