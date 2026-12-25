// Today's date (or the given date) as YYYY-MM-DD in the user's own time zone.
// toISOString() uses UTC, which in India is still "yesterday" until 5:30 AM.
export function localDate(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}
