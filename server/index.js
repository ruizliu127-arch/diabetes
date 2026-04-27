import bcrypt from 'bcryptjs'
import cors from 'cors'
import express from 'express'
import jwt from 'jsonwebtoken'
import { all, get, initDb, run } from './db.js'

const app = express()
const PORT = Number(process.env.PORT || 3001)
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me'
const TOKEN_EXPIRES_IN = '7d'

app.use(cors())
app.use(express.json())

function createToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, {
    expiresIn: TOKEN_EXPIRES_IN,
  })
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
  }
}

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || ''
  const [scheme, token] = header.split(' ')

  if (scheme !== 'Bearer' || !token) {
    res.status(401).json({ error: '请先登录' })
    return
  }

  try {
    req.user = jwt.verify(token, JWT_SECRET)
    next()
  } catch {
    res.status(401).json({ error: '登录已过期，请重新登录' })
  }
}

function buildEmptyRecord(glucose = []) {
  return {
    diet: {
      breakfast: '',
      lunch: '',
      dinner: '',
      snack: '',
    },
    glucose,
    note: '',
  }
}

function toRecordPayload(dailyRecord, glucose) {
  if (!dailyRecord) return buildEmptyRecord(glucose)

  return {
    diet: {
      breakfast: dailyRecord.breakfast || '',
      lunch: dailyRecord.lunch || '',
      dinner: dailyRecord.dinner || '',
      snack: dailyRecord.snack || '',
    },
    glucose,
    note: dailyRecord.note || '',
  }
}

function validateDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true })
})

app.post('/api/auth/register', async (req, res, next) => {
  try {
    const username = normalizeText(req.body.username)
    const password = String(req.body.password || '')

    if (!username) {
      res.status(400).json({ error: '请输入用户名' })
      return
    }

    if (password.length < 6) {
      res.status(400).json({ error: '密码至少 6 位' })
      return
    }

    const existingUser = await get('SELECT id FROM users WHERE username = ?', [username])
    if (existingUser) {
      res.status(409).json({ error: '用户名已存在' })
      return
    }

    const passwordHash = await bcrypt.hash(password, 10)
    const result = await run('INSERT INTO users (username, password_hash) VALUES (?, ?)', [username, passwordHash])
    const user = { id: result.id, username }

    res.status(201).json({ token: createToken(user), user })
  } catch (error) {
    next(error)
  }
})

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const username = normalizeText(req.body.username)
    const password = String(req.body.password || '')

    const user = await get('SELECT * FROM users WHERE username = ?', [username])
    if (!user) {
      res.status(401).json({ error: '账号或密码错误' })
      return
    }

    const isValid = await bcrypt.compare(password, user.password_hash)
    if (!isValid) {
      res.status(401).json({ error: '账号或密码错误' })
      return
    }

    res.json({ token: createToken(user), user: publicUser(user) })
  } catch (error) {
    next(error)
  }
})

app.get('/api/auth/me', requireAuth, async (req, res, next) => {
  try {
    const user = await get('SELECT id, username FROM users WHERE id = ?', [req.user.id])
    if (!user) {
      res.status(401).json({ error: '用户不存在' })
      return
    }

    res.json({ user })
  } catch (error) {
    next(error)
  }
})

app.get('/api/records/:date', requireAuth, async (req, res, next) => {
  try {
    const { date } = req.params
    if (!validateDate(date)) {
      res.status(400).json({ error: '日期格式不正确' })
      return
    }

    const dailyRecord = await get('SELECT * FROM daily_records WHERE user_id = ? AND date = ?', [req.user.id, date])
    const glucose = await all(
      `SELECT id, date, time, scene, value, note, created_at, updated_at
       FROM glucose_records
       WHERE user_id = ? AND date = ?
       ORDER BY time ASC, id ASC`,
      [req.user.id, date],
    )

    res.json(toRecordPayload(dailyRecord, glucose))
  } catch (error) {
    next(error)
  }
})

app.put('/api/records/:date', requireAuth, async (req, res, next) => {
  try {
    const { date } = req.params
    if (!validateDate(date)) {
      res.status(400).json({ error: '日期格式不正确' })
      return
    }

    const diet = req.body.diet || {}
    const values = {
      breakfast: normalizeText(diet.breakfast),
      lunch: normalizeText(diet.lunch),
      dinner: normalizeText(diet.dinner),
      snack: normalizeText(diet.snack),
      note: typeof req.body.note === 'string' ? req.body.note : '',
    }

    await run(
      `INSERT INTO daily_records (user_id, date, breakfast, lunch, dinner, snack, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, date) DO UPDATE SET
         breakfast = excluded.breakfast,
         lunch = excluded.lunch,
         dinner = excluded.dinner,
         snack = excluded.snack,
         note = excluded.note,
         updated_at = CURRENT_TIMESTAMP`,
      [req.user.id, date, values.breakfast, values.lunch, values.dinner, values.snack, values.note],
    )

    const dailyRecord = await get('SELECT * FROM daily_records WHERE user_id = ? AND date = ?', [req.user.id, date])
    const glucose = await all(
      `SELECT id, date, time, scene, value, note, created_at, updated_at
       FROM glucose_records
       WHERE user_id = ? AND date = ?
       ORDER BY time ASC, id ASC`,
      [req.user.id, date],
    )

    res.json(toRecordPayload(dailyRecord, glucose))
  } catch (error) {
    next(error)
  }
})

app.post('/api/glucose', requireAuth, async (req, res, next) => {
  try {
    const date = normalizeText(req.body.date)
    const time = normalizeText(req.body.time)
    const scene = normalizeText(req.body.scene)
    const value = Number(req.body.value)
    const note = typeof req.body.note === 'string' ? req.body.note.trim() : ''

    if (!validateDate(date) || !time || !scene || !Number.isFinite(value) || value <= 0) {
      res.status(400).json({ error: '血糖记录参数不完整' })
      return
    }

    const result = await run(
      `INSERT INTO glucose_records (user_id, date, time, scene, value, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.user.id, date, time, scene, value, note],
    )

    const glucose = await get(
      `SELECT id, date, time, scene, value, note, created_at, updated_at
       FROM glucose_records
       WHERE id = ? AND user_id = ?`,
      [result.id, req.user.id],
    )

    res.status(201).json({ glucose })
  } catch (error) {
    next(error)
  }
})

app.delete('/api/glucose/:id', requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: '血糖记录 ID 不正确' })
      return
    }

    const result = await run('DELETE FROM glucose_records WHERE id = ? AND user_id = ?', [id, req.user.id])
    if (!result.changes) {
      res.status(404).json({ error: '记录不存在' })
      return
    }

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

app.get('/api/glucose', requireAuth, async (req, res, next) => {
  try {
    const start = normalizeText(req.query.start)
    const end = normalizeText(req.query.end)

    if (!validateDate(start) || !validateDate(end)) {
      res.status(400).json({ error: '日期范围格式不正确' })
      return
    }

    const glucose = await all(
      `SELECT id, date, time, scene, value, note, created_at, updated_at
       FROM glucose_records
       WHERE user_id = ? AND date >= ? AND date <= ?
       ORDER BY date ASC, time ASC, id ASC`,
      [req.user.id, start, end],
    )

    res.json({ glucose })
  } catch (error) {
    next(error)
  }
})

app.use((error, req, res, next) => {
  void next
  console.error(error)
  res.status(500).json({ error: '服务器错误' })
})

await initDb()

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`API server listening on http://localhost:${PORT}`)
})

const keepAlive = setInterval(() => {}, 60 * 60 * 1000)

function shutdown() {
  clearInterval(keepAlive)
  server.close(() => {
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
