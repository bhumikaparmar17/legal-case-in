// Signed login token (HMAC-SHA256) and the middleware that protects the API.
const crypto = require('crypto')

const TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000

// Requests that must work before login (method + path relative to /api)
const PUBLIC_ROUTES = new Set(['POST /auth/login', 'GET /advocate-profile'])

let secret = process.env.AUTH_SECRET
if (!secret) {
  secret = crypto.randomBytes(32).toString('hex')
  console.warn('AUTH_SECRET is not set: using a temporary secret, so users must log in again after every restart.')
}

function sign(payload) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url')
}

function createToken(username) {
  const payload = Buffer.from(
    JSON.stringify({ username, expiresAt: Date.now() + TOKEN_LIFETIME_MS })
  ).toString('base64url')
  return `${payload}.${sign(payload)}`
}

function isValidToken(token) {
  const [payload, signature] = String(token || '').split('.')
  if (!payload || !signature) return false

  const expected = Buffer.from(sign(payload))
  const received = Buffer.from(signature)
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return false

  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).expiresAt > Date.now()
  } catch {
    return false
  }
}

function requireAuth(req, res, next) {
  if (PUBLIC_ROUTES.has(`${req.method} ${req.path}`)) return next()

  const [scheme, token] = String(req.headers.authorization || '').split(' ')
  if (scheme === 'Bearer' && isValidToken(token)) return next()

  // `code` lets the frontend tell an expired login apart from a wrong current password
  return res.status(401).json({ error: 'Please log in to continue', code: 'AUTH_REQUIRED' })
}

module.exports = { createToken, requireAuth }
