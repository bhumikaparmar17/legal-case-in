const fs = require('fs')
const path = require('path')

// Where uploaded documents and Extra Briefs are kept. Hosts such as Railway rebuild the app
// folder on every deploy, so there they must be on a volume (Railway sets
// RAILWAY_VOLUME_MOUNT_PATH when one is attached). Without a volume it is the backend folder.
const APP_DIR = path.join(__dirname, '..')
const ROOT = process.env.STORAGE_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || APP_DIR

const DATA_DIR = path.join(ROOT, 'data')
const UPLOADS_DIR = path.join(ROOT, 'uploads')
const UPLOADS_DOCS_DIR = path.join(UPLOADS_DIR, 'documents')

fs.mkdirSync(DATA_DIR, { recursive: true })
fs.mkdirSync(UPLOADS_DOCS_DIR, { recursive: true })

// First start on an empty volume: bring along the lists shipped with the app.
// A file that is already on the volume is never overwritten.
for (const name of ['documents.json', 'extra_briefs.json']) {
  const source = path.join(APP_DIR, 'data', name)
  const target = path.join(DATA_DIR, name)
  if (fs.existsSync(source) && !fs.existsSync(target)) fs.copyFileSync(source, target)
}

module.exports = { DATA_DIR, UPLOADS_DIR, UPLOADS_DOCS_DIR }
