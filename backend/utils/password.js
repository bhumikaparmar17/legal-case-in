// Password hashing with Node's built-in scrypt. Passwords saved earlier as plain
// SHA-256 are still accepted, and are upgraded at the next successful login.
const crypto = require('crypto')

const PREFIX = 'scrypt$'

function scrypt(plain, salt) {
  return crypto.scryptSync(String(plain || ''), salt, 64).toString('hex')
}

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex')
  return `${PREFIX}${salt}$${scrypt(plain, salt)}`
}

function isLegacyHash(stored) {
  return !String(stored).startsWith(PREFIX)
}

function verifyPassword(plain, stored) {
  let expected
  let actual
  if (isLegacyHash(stored)) {
    expected = String(stored)
    actual = crypto.createHash('sha256').update(String(plain || '')).digest('hex')
  } else {
    const [, salt, hash] = String(stored).split('$')
    expected = hash || ''
    actual = scrypt(plain, salt || '')
  }
  const a = Buffer.from(actual)
  const b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

module.exports = { hashPassword, verifyPassword, isLegacyHash }
