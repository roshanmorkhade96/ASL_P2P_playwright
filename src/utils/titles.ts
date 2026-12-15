/**
 * A title for a record the test creates: "QA auto HH:MM <label> <4 random characters>".
 * The suffix keeps titles unique when two runs start in the same minute, so a test can find its own row by title.
 */
export function uniqueTitle(label: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const suffix = Math.random().toString(36).slice(2, 6);
  return `QA auto ${pad(now.getHours())}:${pad(now.getMinutes())} ${label} ${suffix}`;
}
