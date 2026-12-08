const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const CACHE_PREFIX = 'off-work-time:calendar:'
const REQUEST_TIMEOUT_MS = 8000

const SOURCES = [
  {
    id: 'holiday-cn',
    label: 'holiday-cn 开源日历（自动同步）',
    url: (year) => `https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/${year}.json`,
    parse: normalizeHolidayCn,
  },
  {
    id: 'timor',
    label: 'timor.tech 节假日 API（自动同步）',
    url: (year) => `https://timor.tech/api/holiday/year/${year}/`,
    parse: normalizeTimor,
  },
]

function isDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function buildCalendar(year, entries, source) {
  const validEntries = entries.filter((entry) => isDateKey(entry.date))

  if (!validEntries.length) {
    throw new Error(`${source.label}未返回有效日期`)
  }

  const holidays = validEntries
    .filter((entry) => entry.isOffDay)
    .map((entry) => ({ name: entry.name || '节假日', start: entry.date, end: entry.date }))

  const makeupWorkdays = validEntries
    .filter((entry) => !entry.isOffDay)
    .map((entry) => entry.date)

  return {
    year,
    source: source.label,
    sourceUrl: source.url(year),
    holidays,
    makeupWorkdays,
    fetchedAt: Date.now(),
  }
}

function normalizeHolidayCn(data, year, source) {
  if (!data || Number(data.year) !== year || !Array.isArray(data.days) || !data.days.length) {
    throw new Error('holiday-cn 数据为空或年份不匹配')
  }

  return buildCalendar(
    year,
    data.days.map((day) => ({
      name: day.name,
      date: day.date,
      isOffDay: day.isOffDay === true,
    })),
    source,
  )
}

function normalizeTimor(data, year, source) {
  if (!data || data.code !== 0 || !data.holiday) {
    throw new Error('timor.tech 返回状态异常')
  }

  const entries = Object.values(data.holiday).map((day) => ({
    name: day.name,
    date: day.date,
    isOffDay: day.holiday === true,
  }))

  return buildCalendar(year, entries, source)
}

function readCache(year) {
  if (typeof localStorage === 'undefined') return null

  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${year}`)
    if (!raw) return null

    const cached = JSON.parse(raw)
    if (!Array.isArray(cached.holidays) || !Array.isArray(cached.makeupWorkdays)) return null
    return cached
  } catch {
    return null
  }
}

function writeCache(year, calendar) {
  if (typeof localStorage === 'undefined') return

  try {
    localStorage.setItem(`${CACHE_PREFIX}${year}`, JSON.stringify(calendar))
  } catch {
    // 存储不可用时不影响当前页面运行
  }
}

async function fetchJson(url, fetchImpl) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const response = await fetchImpl(url, { signal: controller.signal, cache: 'no-store' })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    return await response.json()
  } finally {
    clearTimeout(timeout)
  }
}

function errorMessage(error) {
  if (error?.name === 'AbortError') return '请求超时'
  return error?.message || '未知错误'
}

export async function loadHolidayCalendars(years, fetchImpl = fetch) {
  const calendars = {}
  const errors = []

  for (const year of years) {
    const cached = readCache(year)
    if (cached && Date.now() - Number(cached.fetchedAt || 0) < CACHE_TTL_MS) {
      calendars[year] = cached
      continue
    }

    let calendar = null
    const failures = []

    for (const source of SOURCES) {
      try {
        const raw = await fetchJson(source.url(year), fetchImpl)
        calendar = source.parse(raw, year, source)
        writeCache(year, calendar)
        break
      } catch (error) {
        failures.push(`${source.id}: ${errorMessage(error)}`)
      }
    }

    if (calendar) {
      calendars[year] = calendar
      continue
    }

    if (cached) {
      calendars[year] = cached
    }

    errors.push(`${year} 年两个数据源均失败（${failures.join('；')}）`)
  }

  return { calendars, errors }
}
