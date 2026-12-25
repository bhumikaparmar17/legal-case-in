// Date and time at the office. Hosting servers run on UTC, so the office time zone is
// set here. Override with APP_TIMEZONE if the office is outside India.
const TIME_ZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata'

function officeDate(date = new Date()) {
  return date.toLocaleDateString('en-CA', { timeZone: TIME_ZONE }) // YYYY-MM-DD
}

function officeDateTime(date = new Date()) {
  const time = date.toLocaleTimeString('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' })
  return `${officeDate(date)} ${time}`
}

module.exports = { officeDate, officeDateTime }
