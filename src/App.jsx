import { useEffect, useMemo, useState } from 'react'
import './App.css'

const STORAGE_KEY_PREFIX = 'diabetes-diet-glucose-records'
const USERS_STORAGE_KEY = 'diabetes-diet-users'
const CURRENT_USER_STORAGE_KEY = 'diabetes-diet-current-user'
const LEGACY_STORAGE_KEY = 'diabetes-diet-glucose-records'
const LEGACY_MIGRATED_KEY = 'diabetes-diet-glucose-records-migrated'

const mealFields = [
  ['breakfast', '早餐'],
  ['lunch', '午餐'],
  ['dinner', '晚餐'],
  ['snack', '加餐/零食'],
]

const scenes = [
  '空腹',
  '早餐后2小时',
  '午餐前',
  '午餐后2小时',
  '晚餐前',
  '晚餐后2小时',
  '睡前',
  '其他',
]

const rangeOptions = [3, 5, 7, 14, 30]

function pad(value) {
  return String(value).padStart(2, '0')
}

function toDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function todayKey() {
  return toDateKey(new Date())
}

function addDays(dateKey, days) {
  const date = new Date(`${dateKey}T00:00:00`)
  date.setDate(date.getDate() + days)
  return toDateKey(date)
}

function toDateTimeInput(date = new Date()) {
  return `${toDateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatDate(dateKey) {
  const date = new Date(`${dateKey}T00:00:00`)
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

function formatDateLong(dateKey) {
  const date = new Date(`${dateKey}T00:00:00`)
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}

function formatDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isNaN(date.getTime())) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`
  }

  const match = String(value || '').match(/(\d{1,2}):(\d{2})/)
  if (!match) return String(value || '')
  return `${pad(match[1])}:${match[2]}`
}

function emptyRecord() {
  return {
    diet: {
      breakfast: '',
      lunch: '',
      dinner: '',
      snack: '',
    },
    glucose: [],
    note: '',
  }
}

function getTimeParts(value) {
  const date = new Date(value)
  if (!Number.isNaN(date.getTime())) {
    return {
      hour: date.getHours(),
      minute: date.getMinutes(),
      timestamp: date.getTime(),
    }
  }

  const match = String(value || '').match(/(\d{1,2}):(\d{2})/)
  if (!match) return null

  return {
    hour: Number(match[1]),
    minute: Number(match[2]),
    timestamp: Number.POSITIVE_INFINITY,
  }
}

function sortGlucoseByTime(glucose) {
  return [...glucose].sort((a, b) => {
    const aTime = getTimeParts(a.time)
    const bTime = getTimeParts(b.time)

    if (!aTime && !bTime) return 0
    if (!aTime) return 1
    if (!bTime) return -1

    const hourDiff = aTime.hour - bTime.hour
    if (hourDiff !== 0) return hourDiff

    const minuteDiff = aTime.minute - bTime.minute
    if (minuteDiff !== 0) return minuteDiff

    return aTime.timestamp - bTime.timestamp
  })
}

function normalizeRecord(record) {
  return {
    ...emptyRecord(),
    ...record,
    diet: {
      ...emptyRecord().diet,
      ...(record?.diet || {}),
    },
    glucose: Array.isArray(record?.glucose) ? sortGlucoseByTime(record.glucose) : [],
  }
}

function readJSONStorage(key, fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback))
    return parsed && typeof parsed === 'object' ? parsed : fallback
  } catch {
    return fallback
  }
}

function getUserStorageKey(username) {
  return `${STORAGE_KEY_PREFIX}:${username}`
}

function normalizeUsername(username) {
  return String(username || '').trim()
}

function readUsers() {
  const users = readJSONStorage(USERS_STORAGE_KEY, {})
  return Array.isArray(users) ? {} : users
}

function readCurrentUser() {
  return normalizeUsername(localStorage.getItem(CURRENT_USER_STORAGE_KEY))
}

function readUserStorage(username) {
  if (!username) return {}
  return readJSONStorage(getUserStorageKey(username), {})
}

function migrateLegacyRecords(username) {
  if (!username) return

  const hasMigrated = localStorage.getItem(LEGACY_MIGRATED_KEY) === 'true'
  const legacyRecords = readJSONStorage(LEGACY_STORAGE_KEY, {})
  const hasLegacyRecords = Object.keys(legacyRecords).length > 0
  const hasUserRecords = Object.keys(readUserStorage(username)).length > 0

  if (hasMigrated || !hasLegacyRecords || hasUserRecords) return

  localStorage.setItem(getUserStorageKey(username), JSON.stringify(legacyRecords))
  localStorage.setItem(LEGACY_MIGRATED_KEY, 'true')
}

function getStats(glucose) {
  const values = glucose
    .map((item) => Number(item.value))
    .filter((value) => Number.isFinite(value))

  if (!values.length) {
    return { max: '--', min: '--', avg: '--', count: 0 }
  }

  const sum = values.reduce((total, value) => total + value, 0)
  return {
    max: Math.max(...values).toFixed(1),
    min: Math.min(...values).toFixed(1),
    avg: (sum / values.length).toFixed(1),
    count: values.length,
  }
}

function getDateRange(days, endDateKey = todayKey()) {
  return Array.from({ length: days }, (_, index) => addDays(endDateKey, index - days + 1))
}

function compareRecordTimeDesc(a, b) {
  const aTime = getTimeParts(a.time)
  const bTime = getTimeParts(b.time)

  if (!aTime && !bTime) return 0
  if (!aTime) return 1
  if (!bTime) return -1

  const hourDiff = bTime.hour - aTime.hour
  if (hourDiff !== 0) return hourDiff

  const minuteDiff = bTime.minute - aTime.minute
  if (minuteDiff !== 0) return minuteDiff

  return bTime.timestamp - aTime.timestamp
}

function getGroupedGlucoseDetails(records) {
  return Object.entries(records)
    .map(([dateKey, record]) => {
      const glucose = normalizeRecord(record).glucose
        .slice()
        .sort(compareRecordTimeDesc)

      if (!glucose.length) return null

      const stats = getStats(glucose)

      return {
        dateKey,
        dateLabel: formatDate(dateKey),
        glucose,
        stats,
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
}

function getDailySummary(records, dateKey) {
  const glucose = normalizeRecord(records[dateKey]).glucose
  const values = glucose.map((item) => Number(item.value)).filter(Number.isFinite)

  if (!values.length) {
    return {
      dateKey,
      date: formatDate(dateKey),
      max: null,
      min: null,
      avg: null,
      count: 0,
    }
  }

  const sum = values.reduce((total, value) => total + value, 0)

  return {
    dateKey,
    date: formatDate(dateKey),
    max: Number(Math.max(...values).toFixed(1)),
    min: Number(Math.min(...values).toFixed(1)),
    avg: Number((sum / values.length).toFixed(1)),
    count: values.length,
  }
}

function getTrendData(records, range) {
  return getDateRange(range).map((dateKey) => getDailySummary(records, dateKey))
}

function getQualifiedAverage(records, range) {
  const rangeDates = getDateRange(range)

  const validDateCount = rangeDates.filter((dateKey) => {
    return normalizeRecord(records[dateKey]).glucose.length > 0
  }).length

  if (validDateCount < range) {
    return null
  }

  const values = rangeDates
    .flatMap((dateKey) => normalizeRecord(records[dateKey]).glucose)
    .map((item) => Number(item.value))
    .filter(Number.isFinite)

  if (!values.length) return null

  return (values.reduce((total, value) => total + value, 0) / values.length).toFixed(1)
}

function drawMultilineText(ctx, text, x, y, maxWidth, lineHeight) {
  const content = String(text || '无')
  let line = ''

  for (let i = 0; i < content.length; i++) {
    const testLine = line + content[i]
    const { width } = ctx.measureText(testLine)

    if (width > maxWidth && i > 0) {
      ctx.fillText(line, x, y)
      line = content[i]
      y += lineHeight
    } else {
      line = testLine
    }
  }

  ctx.fillText(line, x, y)
  return y
}

function downloadDailyReport(dateKey, record) {
  const sortedGlucose = sortGlucoseByTime(record.glucose)
  const stats = getStats(sortedGlucose)

  const canvas = document.createElement('canvas')
  const width = 900
  const lineHeight = 34

  // ✅ 动态高度（关键）
  const noteLines = Math.ceil((record.note || '').length / 25) || 1
  const height = 720 + noteLines * lineHeight

  const scale = window.devicePixelRatio || 2

  canvas.width = width * scale
  canvas.height = height * scale
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  let y = 72
  const x = 64
  const maxWidth = width - x * 2

  // 标题
  ctx.fillStyle = '#0f1720'
  ctx.font = '700 38px sans-serif'
  ctx.fillText('糖尿病饮食与血糖日报', x, y)

  y += 46
  ctx.fillStyle = '#6b7280'
  ctx.font = '24px sans-serif'
  ctx.fillText(formatDateLong(dateKey), x, y)

  // 饮食
  y += 54
  ctx.fillStyle = '#0f1720'
  ctx.font = '700 26px sans-serif'
  ctx.fillText('饮食记录', x, y)

  ctx.font = '22px sans-serif'
  mealFields.forEach(([key, label]) => {
    y += lineHeight
    ctx.fillStyle = '#475569'
    y = drawMultilineText(
      ctx,
      `${label}：${record.diet[key] || '未填写'}`,
      x,
      y,
      maxWidth,
      lineHeight
    )
  })

  // 血糖
  y += 56
  ctx.fillStyle = '#0f1720'
  ctx.font = '700 26px sans-serif'
  ctx.fillText('血糖记录', x, y)

  ctx.font = '22px sans-serif'

  if (sortedGlucose.length) {
    sortedGlucose.forEach((item) => {
      y += lineHeight
      ctx.fillStyle = '#475569'

      const text = `${formatDateTime(item.time)}  ${item.scene}  ${Number(item.value).toFixed(1)} mmol/L${
        item.note ? `  ${item.note}` : ''
      }`

      y = drawMultilineText(ctx, text, x, y, maxWidth, lineHeight)
    })
  } else {
    y += lineHeight
    ctx.fillStyle = '#94a3b8'
    ctx.fillText('暂无血糖记录', x, y)
  }

  // 统计
  y += 58
  ctx.fillStyle = '#0f1720'
  ctx.font = '700 26px sans-serif'
  ctx.fillText('今日统计', x, y)

  ctx.font = '22px sans-serif'
  ;[
    `最高血糖：${stats.max} mmol/L`,
    `最低血糖：${stats.min} mmol/L`,
    `平均血糖：${stats.avg} mmol/L`,
    `测量次数：${stats.count} 次`,
  ].forEach((line) => {
    y += lineHeight
    ctx.fillStyle = '#475569'
    ctx.fillText(line, x, y)
  })

  // ✅ 备注（关键修复）
  y += 56
  ctx.fillStyle = '#0f1720'
  ctx.font = '700 26px sans-serif'
  ctx.fillText('当日备注', x, y)

  y += lineHeight
  ctx.fillStyle = '#475569'
  ctx.font = '22px sans-serif'

  drawMultilineText(
    ctx,
    record.note || '无',
    x,
    y,
    maxWidth,
    lineHeight
  )

  // 下载
  const link = document.createElement('a')
  link.download = `糖尿病日报-${dateKey}.png`
  link.href = canvas.toDataURL('image/png')
  link.click()
}

function StatCard({ label, value, suffix = 'mmol/L' }) {
  return (
    <div className="stat-card">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{value === '--' ? '' : suffix}</small>
    </div>
  )
}

function DateSwitcher({ value, onChange }) {
  return (
    <div className="date-switcher">
      <button type="button" className="icon-button" onClick={() => onChange(addDays(value, -1))} aria-label="前一天">
        ‹
      </button>
      <label className="date-input-wrap">
        <span>{formatDate(value)}</span>
        <input type="date" value={value} onChange={(event) => onChange(event.target.value)} />
      </label>
      <button type="button" className="icon-button" onClick={() => onChange(addDays(value, 1))} aria-label="后一天">
        ›
      </button>
    </div>
  )
}

function GlucoseModal({ onClose, onSubmit }) {
  const [form, setForm] = useState({
    value: '',
    time: toDateTimeInput(),
    scene: scenes[0],
    note: '',
  })

  const canSubmit = Number(form.value) > 0 && form.time

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function submit(event) {
    event.preventDefault()
    if (!canSubmit) return
    onSubmit({
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      value: Number(form.value),
      time: form.time,
      scene: form.scene,
      note: form.note.trim(),
    })
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="modal-sheet" onSubmit={submit}>
        <div className="modal-header">
          <h2>添加血糖记录</h2>
          <button type="button" className="text-button" onClick={onClose}>
            取消
          </button>
        </div>

        <label className="field">
          <span>血糖值</span>
          <div className="unit-input">
            <input
              type="number"
              min="0"
              step="0.1"
              inputMode="decimal"
              placeholder="例如 6.8"
              value={form.value}
              onChange={(event) => updateField('value', event.target.value)}
              autoFocus
            />
            <em>mmol/L</em>
          </div>
        </label>

        <label className="field">
          <span>测量时间</span>
          <input type="datetime-local" value={form.time} onChange={(event) => updateField('time', event.target.value)} />
        </label>

        <label className="field">
          <span>测量场景</span>
          <select value={form.scene} onChange={(event) => updateField('scene', event.target.value)}>
            {scenes.map((scene) => (
              <option key={scene} value={scene}>
                {scene}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>备注</span>
          <textarea rows="3" placeholder="可选" value={form.note} onChange={(event) => updateField('note', event.target.value)} />
        </label>

        <button type="submit" className="primary-button" disabled={!canSubmit}>
          保存血糖记录
        </button>
      </form>
    </div>
  )
}

function TodayPage({ dateKey, record, onDateChange, onUpdateRecord }) {
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [savedText, setSavedText] = useState('')
  const stats = useMemo(() => getStats(record.glucose), [record.glucose])
  const sortedGlucose = useMemo(() => sortGlucoseByTime(record.glucose), [record.glucose])

  function updateDiet(key, value) {
    onUpdateRecord({ ...record, diet: { ...record.diet, [key]: value } })
  }

  function addGlucose(item) {
    onUpdateRecord({ ...record, glucose: sortGlucoseByTime([...record.glucose, item]) })
    setIsModalOpen(false)
  }

  function removeGlucose(id) {
    onUpdateRecord({ ...record, glucose: record.glucose.filter((item) => item.id !== id) })
  }

  function saveRecord() {
    onUpdateRecord(record)
    setSavedText('已保存')
    window.setTimeout(() => setSavedText(''), 1400)
  }

  return (
    <main className="page">
      <header className="page-header">
        <h1>今日记录</h1>
        <DateSwitcher value={dateKey} onChange={onDateChange} />
      </header>

      <section className="section-card">
        <div className="section-title">
          <h2>饮食记录</h2>
        </div>
        <div className="meal-list">
          {mealFields.map(([key, label]) => (
            <label className="field" key={key}>
              <span>{label}</span>
              <textarea
                rows="3"
                placeholder={`记录${label}内容`}
                value={record.diet[key]}
                onChange={(event) => updateDiet(key, event.target.value)}
              />
            </label>
          ))}
        </div>
      </section>

      <section className="section-card">
        <div className="section-title row-title">
          <h2>血糖记录</h2>
          <button type="button" className="small-button" onClick={() => setIsModalOpen(true)}>
            添加
          </button>
        </div>
        {sortedGlucose.length ? (
          <div className="glucose-list">
            {sortedGlucose.map((item) => (
              <article className="glucose-item" key={item.id}>
                <div>
                  <strong>{Number(item.value).toFixed(1)}</strong>
                  <span>mmol/L</span>
                </div>
                <p>{item.scene}</p>
                <small>
                  {formatDateTime(item.time)}
                  {item.note ? ` · ${item.note}` : ''}
                </small>
                <button type="button" onClick={() => removeGlucose(item.id)} aria-label="删除血糖记录">
                  删除
                </button>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-state">暂无血糖记录</div>
        )}
      </section>

      <section className="stats-grid">
        <StatCard label="最高" value={stats.max} />
        <StatCard label="最低" value={stats.min} />
        <StatCard label="平均" value={stats.avg} />
        <StatCard label="次数" value={stats.count} suffix="次" />
      </section>

      <section className="section-card">
        <label className="field">
          <span>当日备注</span>
          <textarea
            rows="4"
            placeholder="身体感受、运动、用药等"
            value={record.note}
            onChange={(event) => onUpdateRecord({ ...record, note: event.target.value })}
          />
        </label>
      </section>

      <div className="action-stack">
        <button type="button" className="primary-button" onClick={saveRecord}>
          保存今日记录
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={() => downloadDailyReport(dateKey, { ...record, glucose: sortedGlucose })}
        >
          导出当日日报图片
        </button>
        {savedText ? <span className="save-hint">{savedText}</span> : null}
      </div>

      <div className="export-report" aria-hidden="true">
        <h2>糖尿病饮食与血糖日报</h2>
        <p>{formatDateLong(dateKey)}</p>
      </div>

      {isModalOpen ? <GlucoseModal onClose={() => setIsModalOpen(false)} onSubmit={addGlucose} /> : null}
    </main>
  )
}

function TrendChart({ points }) {
  const [activePoint, setActivePoint] = useState(null)
  const chartPoints = points.filter((point) => point.count > 0)

  const validValues = chartPoints
    .flatMap((item) => [item.max, item.min, item.avg])
    .filter((value) => Number.isFinite(value))

  if (!validValues.length) {
    return <div className="chart-empty">暂无趋势数据</div>
  }

  const minValue = Math.floor(Math.min(...validValues))
  const maxValue = Math.ceil(Math.max(...validValues))
  const span = Math.max(maxValue - minValue, 1)

  const width = 340
  const height = 240
  const paddingLeft = 44
  const paddingRight = 24
  const paddingTop = 24
  const paddingBottom = 52

  function getX(index) {
    return chartPoints.length === 1
      ? width / 2
      : paddingLeft + (index * (width - paddingLeft - paddingRight)) / (chartPoints.length - 1)
  }

  function getY(value) {
    return height - paddingBottom - ((value - minValue) / span) * (height - paddingTop - paddingBottom)
  }

  function shouldShowDateLabel(index) {
    if (chartPoints.length <= 7) return true
    if (index === 0 || index === chartPoints.length - 1) return true

    const interval = Math.ceil((chartPoints.length - 2) / 3)
    return (index - 1) % interval === 0
  }

  function buildPath(key) {
    const validPoints = chartPoints
      .map((point, index) => {
        if (!Number.isFinite(point[key])) return null
        return {
          x: getX(index),
          y: getY(point[key]),
        }
      })
      .filter(Boolean)

    if (!validPoints.length) return ''

    if (validPoints.length === 1) {
      return `M ${validPoints[0].x} ${validPoints[0].y}`
    }

    return validPoints.reduce((path, point, index) => {
      if (index === 0) {
        return `M ${point.x} ${point.y}`
      }

      const prev = validPoints[index - 1]
      const midX = (prev.x + point.x) / 2

      return `${path} C ${midX} ${prev.y}, ${midX} ${point.y}, ${point.x} ${point.y}`
    }, '')
  }
  const lines = [
    { key: 'max', label: '最高值', color: '#d97706' },
    { key: 'avg', label: '平均值', color: '#15803d' },
    { key: 'min', label: '最低值', color: '#2563eb' },
  ]

  const yTicks = [maxValue, Number(((maxValue + minValue) / 2).toFixed(1)), minValue]

  return (
    <div className="chart-wrap multi-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="血糖趋势折线图">
        {/* Y轴 */}
        <line
          x1={paddingLeft}
          y1={paddingTop}
          x2={paddingLeft}
          y2={height - paddingBottom}
          className="axis-line"
        />

        {/* X轴 */}
        <line
          x1={paddingLeft}
          y1={height - paddingBottom}
          x2={width - paddingRight}
          y2={height - paddingBottom}
          className="axis-line"
        />

        {/* Y轴刻度 */}
        {yTicks.map((tick) => (
          <g key={tick}>
            <text
              x={paddingLeft - 10}
              y={getY(tick) + 5}
              textAnchor="end"
              className="axis-text"
            >
              {tick}
            </text>
          </g>
        ))}

        {/* X轴日期 */}
        {chartPoints.map((point, index) =>
          shouldShowDateLabel(index) ? (
            <text
              key={point.dateKey}
              x={getX(index)}
              y={height - 18}
              textAnchor="middle"
              className="axis-text"
            >
              {point.date}
            </text>
          ) : null,
        )}

        {/* 三条线 */}
        {lines.map((line) => (
          <path
            key={line.key}
            d={buildPath(line.key)}
            style={{
              fill: 'none',
              stroke: line.color,
              strokeWidth: 4,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }}
          />
        ))}

        {/* 数据点 */}
        {chartPoints.map((point, index) =>
          lines.map((line) =>
            Number.isFinite(point[line.key]) ? (
              <circle
                key={`${point.dateKey}-${line.key}`}
                cx={getX(index)}
                cy={getY(point[line.key])}
                r="5"
                style={{
                  fill: '#fff',
                  stroke: line.color,
                  strokeWidth: 3,
                  cursor: 'pointer',
                }}
                onMouseEnter={() => setActivePoint(point)}
                onMouseLeave={() => setActivePoint(null)}
                onTouchStart={() => setActivePoint(point)}
              />
            ) : null,
          ),
        )}
      </svg>

      <div className="chart-legend">
        {lines.map((line) => (
          <span key={line.key}>
            <i style={{ background: line.color }} />
            {line.label}
          </span>
        ))}
      </div>

      {activePoint ? (
        <div className="chart-tooltip">
          <strong>{activePoint.date}</strong>
          <p>最高值：{activePoint.max ?? '--'} mmol/L</p>
          <p>最低值：{activePoint.min ?? '--'} mmol/L</p>
          <p>平均值：{activePoint.avg ?? '--'} mmol/L</p>
          <p>测量次数：{activePoint.count} 次</p>
        </div>
      ) : null}
    </div>
  )
}

function DashboardPage({ records }) {
  const [range, setRange] = useState(7)

  const trendData = useMemo(() => getTrendData(records, range), [records, range])
  const periodAverage = useMemo(() => getQualifiedAverage(records, range), [records, range])

  return (
    <main className="page">
      <header className="page-header">
        <h1>仪表盘</h1>
      </header>

      <section className="section-card">
        <div className="section-title">
          <h2>日期范围</h2>
        </div>
        <div className="segmented-control">
          {rangeOptions.map((days) => (
            <button
              type="button"
              className={range === days ? 'active' : ''}
              key={days}
              onClick={() => setRange(days)}
            >
              近{days}天
            </button>
          ))}
        </div>
      </section>

      <section className="section-card">
        <div className="section-title">
          <h2>血糖趋势</h2>
        </div>
        <TrendChart points={trendData} />
      </section>

      <section className="section-card">
        <div className="section-title">
          <h2>周期平均值</h2>
        </div>
        <div className="period-item single-period">
          <span>近{range}天平均值</span>
          {periodAverage ? (
            <>
              <strong>{periodAverage}</strong>
              <small>mmol/L</small>
            </>
          ) : (
            <em>暂无足够数据</em>
          )}
        </div>
      </section>
    </main>
  )
}

function GlucoseDetailPage({ records }) {
  const groupedDetails = useMemo(() => getGroupedGlucoseDetails(records), [records])
  const [expandedDates, setExpandedDates] = useState({})

  useEffect(() => {
    if (!groupedDetails.length) {
      setExpandedDates({})
      return
    }

    const latestDateKey = groupedDetails[0].dateKey
    setExpandedDates((current) => {
      const next = {}

      groupedDetails.forEach((group) => {
        if (group.dateKey in current) {
          next[group.dateKey] = current[group.dateKey]
        } else {
          next[group.dateKey] = group.dateKey === latestDateKey
        }
      })

      return next
    })
  }, [groupedDetails])

  function toggleDate(dateKey) {
    setExpandedDates((current) => ({
      ...current,
      [dateKey]: !current[dateKey],
    }))
  }

  return (
    <main className="page">
      <header className="page-header">
        <h1>血糖明细</h1>
      </header>

      <section className="section-card">
        {groupedDetails.length ? (
          <div className="detail-group-list">
            {groupedDetails.map((group) => {
              const isExpanded = Boolean(expandedDates[group.dateKey])

              return (
                <article className="detail-group-card" key={group.dateKey}>
                  <button
                    type="button"
                    className="detail-group-toggle"
                    onClick={() => toggleDate(group.dateKey)}
                    aria-expanded={isExpanded}
                  >
                    <div className="detail-group-main">
                      <strong>{group.dateLabel}</strong>
                      <span>{group.stats.count}次</span>
                      <span>平均 {group.stats.avg} mmol/L</span>
                    </div>
                    <span className={`detail-group-arrow ${isExpanded ? 'expanded' : ''}`} aria-hidden="true">
                      ▾
                    </span>
                  </button>

                  {isExpanded ? (
                    <div className="detail-group-content">
                      <div className="detail-summary-row">
                        <span>最高 {group.stats.max} mmol/L</span>
                        <span>最低 {group.stats.min} mmol/L</span>
                        <span>{group.stats.count}次测量</span>
                      </div>

                      <div className="detail-day-list">
                        {group.glucose.map((item) => (
                          <article className="detail-record" key={`${group.dateKey}-${item.id}`}>
                            <div className="detail-record-top">
                              <div className="detail-record-meta">
                                <p>{item.scene}</p>
                                <small>{formatTime(item.time)}</small>
                              </div>
                              <div className="detail-record-value">
                                <strong>{Number(item.value).toFixed(1)}</strong>
                                <span>mmol/L</span>
                              </div>
                            </div>
                            {item.note ? <div className="detail-record-note">{item.note}</div> : null}
                          </article>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </article>
              )
            })}
          </div>
        ) : (
          <div className="empty-state">暂无血糖明细</div>
        )}
      </section>
    </main>
  )
}

function AuthPage({ mode, form, error, onModeChange, onFieldChange, onSubmit }) {
  const isLogin = mode === 'login'

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-hero">
          <span className="auth-badge">Diabetes Care</span>
          <h1>糖尿病饮食与血糖记录</h1>
          <p>先完成本地登录与注册，后续我们可以平滑切到后端 API 和数据库。</p>
        </div>

        <div className="auth-switch" role="tablist" aria-label="登录注册切换">
          <button
            type="button"
            className={isLogin ? 'active' : ''}
            onClick={() => onModeChange('login')}
          >
            登录
          </button>
          <button
            type="button"
            className={!isLogin ? 'active' : ''}
            onClick={() => onModeChange('register')}
          >
            注册
          </button>
        </div>

        <form className="auth-form" onSubmit={onSubmit}>
          <label className="field">
            <span>用户名</span>
            <input
              type="text"
              value={form.username}
              onChange={(event) => onFieldChange('username', event.target.value)}
              placeholder="请输入用户名"
              autoComplete="username"
              autoFocus
            />
          </label>

          <label className="field">
            <span>密码</span>
            <input
              type="password"
              value={form.password}
              onChange={(event) => onFieldChange('password', event.target.value)}
              placeholder="至少 6 位"
              autoComplete={isLogin ? 'current-password' : 'new-password'}
            />
          </label>

          {error ? <div className="form-error">{error}</div> : null}

          <button type="submit" className="primary-button">
            {isLogin ? '登录并进入今日记录' : '注册并进入今日记录'}
          </button>
        </form>
      </section>
    </main>
  )
}

export default function App() {
  const [activeTab, setActiveTab] = useState('today')
  const [selectedDate, setSelectedDate] = useState(todayKey())
  const [authMode, setAuthMode] = useState('login')
  const [authForm, setAuthForm] = useState({ username: '', password: '' })
  const [authError, setAuthError] = useState('')
  const [currentUser, setCurrentUser] = useState(() => readCurrentUser())
  const [records, setRecords] = useState(() => readUserStorage(readCurrentUser()))

  useEffect(() => {
    if (!currentUser) {
      setRecords({})
      localStorage.removeItem(CURRENT_USER_STORAGE_KEY)
      return
    }

    migrateLegacyRecords(currentUser)
    setRecords(readUserStorage(currentUser))
    localStorage.setItem(CURRENT_USER_STORAGE_KEY, currentUser)
  }, [currentUser])

  useEffect(() => {
    if (!currentUser) return
    localStorage.setItem(getUserStorageKey(currentUser), JSON.stringify(records))
  }, [currentUser, records])

  const selectedRecord = normalizeRecord(records[selectedDate])

  function updateAuthField(key, value) {
    setAuthForm((current) => ({ ...current, [key]: value }))
  }

  function switchAuthMode(mode) {
    setAuthMode(mode)
    setAuthError('')
  }

  function finishAuth(username) {
    setCurrentUser(username)
    setAuthForm({ username: '', password: '' })
    setAuthError('')
    setActiveTab('today')
    setSelectedDate(todayKey())
  }

  function handleAuthSubmit(event) {
    event.preventDefault()

    const username = normalizeUsername(authForm.username)
    const password = authForm.password
    const users = readUsers()

    if (authMode === 'register') {
      if (!username) {
        setAuthError('用户名不能为空')
        return
      }

      if (password.length < 6) {
        setAuthError('密码至少 6 位')
        return
      }

      if (users[username]) {
        setAuthError('用户名已存在')
        return
      }

      const nextUsers = { ...users, [username]: { password } }
      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(nextUsers))
      localStorage.setItem(getUserStorageKey(username), JSON.stringify({}))
      finishAuth(username)
      return
    }

    if (!users[username]) {
      setAuthError('用户名不存在')
      return
    }

    if (users[username].password !== password) {
      setAuthError('密码错误')
      return
    }

    finishAuth(username)
  }

  function logout() {
    setCurrentUser('')
    setRecords({})
    setAuthError('')
    setAuthForm({ username: '', password: '' })
    setAuthMode('login')
    setActiveTab('today')
    setSelectedDate(todayKey())
  }

  function updateSelectedRecord(nextRecord) {
    setRecords((current) => ({
      ...current,
      [selectedDate]: normalizeRecord(nextRecord),
    }))
  }

  if (!currentUser) {
    return (
      <AuthPage
        mode={authMode}
        form={authForm}
        error={authError}
        onModeChange={switchAuthMode}
        onFieldChange={updateAuthField}
        onSubmit={handleAuthSubmit}
      />
    )
  }

  return (
    <div className="app-shell">
      <header className="user-bar">
        <span>当前用户：{currentUser}</span>
        <button type="button" className="text-button" onClick={logout}>
          退出登录
        </button>
      </header>

      {activeTab === 'today' ? (
        <TodayPage
          dateKey={selectedDate}
          record={selectedRecord}
          onDateChange={setSelectedDate}
          onUpdateRecord={updateSelectedRecord}
        />
      ) : activeTab === 'dashboard' ? (
        <DashboardPage records={records} />
      ) : (
        <GlucoseDetailPage records={records} />
      )}

      <nav className="bottom-tabs" aria-label="底部导航">
        <button type="button" className={activeTab === 'today' ? 'active' : ''} onClick={() => setActiveTab('today')}>
          <span>○</span>
          今日记录
        </button>
        <button type="button" className={activeTab === 'dashboard' ? 'active' : ''} onClick={() => setActiveTab('dashboard')}>
          <span>◇</span>
          仪表盘
        </button>
        <button type="button" className={activeTab === 'detail' ? 'active' : ''} onClick={() => setActiveTab('detail')}>
          <span>◎</span>
          血糖明细
        </button>
      </nav>
    </div>
  )
}
