import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const dbPath = path.join(__dirname, 'data', 'app.db')

const db = new Database(dbPath)

function run(sql, params = []) {
  const result = db.prepare(sql).run(params)
  return Promise.resolve({ id: result.lastInsertRowid, changes: result.changes })
}

function get(sql, params = []) {
  return Promise.resolve(db.prepare(sql).get(params))
}

function all(sql, params = []) {
  return Promise.resolve(db.prepare(sql).all(params))
}

async function initDb() {
  await run('PRAGMA foreign_keys = ON')

  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `)

  await run(`
    CREATE TABLE IF NOT EXISTS daily_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      breakfast TEXT NOT NULL DEFAULT '',
      lunch TEXT NOT NULL DEFAULT '',
      dinner TEXT NOT NULL DEFAULT '',
      snack TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, date),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `)

  await run(`
    CREATE TABLE IF NOT EXISTS glucose_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      time TEXT NOT NULL,
      scene TEXT NOT NULL,
      value REAL NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `)

  await run('CREATE INDEX IF NOT EXISTS idx_daily_records_user_date ON daily_records(user_id, date)')
  await run('CREATE INDEX IF NOT EXISTS idx_glucose_records_user_date ON glucose_records(user_id, date)')
}

export { all, db, get, initDb, run }
