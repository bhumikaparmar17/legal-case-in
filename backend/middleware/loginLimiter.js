// Slows down password guessing: after MAX_FAILURES wrong attempts from the same
// address for the same username, login is refused for the rest of the window.
const MAX_FAILURES = 10
const WINDOW_MS = 15 * 60 * 1000

const attempts = new Map() // "ip|username" -> { count, resetAt }

function loginKey(req) {
  return `${req.ip}|${String(req.body?.username || '').trim().toLowerCase()}`
}

function limitLogin(req, res, next) {
  const now = Date.now()
  if (attempts.size > 1000) {
    for (const [key, entry] of attempts) if (entry.resetAt <= now) attempts.delete(key)
  }

  const key = loginKey(req)
  let entry = attempts.get(key)
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + WINDOW_MS }
    attempts.set(key, entry)
  }

  if (entry.count >= MAX_FAILURES) {
    const minutes = Math.ceil((entry.resetAt - now) / 60000)
    return res.status(429).json({ ok: false, message: `Too many failed attempts. Try again in ${minutes} minute(s).` })
  }

  entry.count += 1 // counted up front so parallel guesses cannot slip through
  req.clearLoginAttempts = () => attempts.delete(key)
  next()
}

module.exports = { limitLogin }
