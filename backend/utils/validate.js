// Small checks shared by the save and edit routes
const MAX_AMOUNT = 99999999.99 // largest value a DECIMAL(10,2) column holds

// Rejects a money field that is not a number, is negative or is too large.
// Fields that are not sent or are left blank are allowed, as before.
function checkAmounts(...fields) {
  return (req, res, next) => {
    for (const field of fields) {
      const value = req.body?.[field]
      if (value === undefined || value === null || value === '') continue
      const amount = Number(value)
      if (!Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT) {
        return res.status(400).json({ error: `"${field}" must be a number, 0 or more` })
      }
    }
    next()
  }
}

// A name is needed when creating a record, and cannot be blanked when editing one
function requireName(...fields) {
  return (req, res, next) => {
    const sent = fields.filter((field) => req.body?.[field] !== undefined)
    const hasName = sent.some((field) => String(req.body[field] || '').trim())
    if (!hasName && (req.method === 'POST' || sent.length > 0)) {
      return res.status(400).json({ error: 'Name is required' })
    }
    next()
  }
}

module.exports = { checkAmounts, requireName }
