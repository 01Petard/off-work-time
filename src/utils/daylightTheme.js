const DEFAULT_COORDS = {
  latitude: 39.9042,
  longitude: 116.4074,
  label: '北京（近似位置）',
  fallback: true,
}

const COORD_CACHE_KEY = 'off-work-time:coords'
const SUN_CACHE_PREFIX = 'off-work-time:sun:'
const COORD_TTL_MS = 7 * 24 * 60 * 60 * 1000
const REQUEST_TIMEOUT_MS = 8000
const UPDATE_INTERVAL_MS = 60 * 1000

function pad(value) {
  return String(value).padStart(2, '0')
}

function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function readCache(key) {
  if (typeof localStorage === 'undefined') return null

  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeCache(key, value) {
  if (typeof localStorage === 'undefined') return

  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 存储不可用时不影响主题切换
  }
}

function isValidCoords(value) {
  return (
    value &&
    Number.isFinite(Number(value.latitude)) &&
    Number.isFinite(Number(value.longitude))
  )
}

async function fetchJson(url, fetchImpl) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const response = await fetchImpl(url, { signal: controller.signal, cache: 'no-store' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.json()
  } finally {
    clearTimeout(timeout)
  }
}

function hasGrantedGeolocation() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(false)
  if (!navigator.permissions?.query) return Promise.resolve(false)

  return navigator.permissions
    .query({ name: 'geolocation' })
    .then((status) => status.state === 'granted')
    .catch(() => false)
}

function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(position.coords),
      reject,
      { timeout: REQUEST_TIMEOUT_MS, maximumAge: COORD_TTL_MS },
    )
  })
}

async function resolveCoords(fetchImpl) {
  const cached = readCache(COORD_CACHE_KEY)
  if (isValidCoords(cached) && Date.now() - Number(cached.fetchedAt || 0) < COORD_TTL_MS) {
    return cached
  }

  if (await hasGrantedGeolocation()) {
    try {
      const position = await getCurrentPosition()
      const coords = {
        latitude: position.latitude,
        longitude: position.longitude,
        label: '当前设备位置',
        fetchedAt: Date.now(),
      }
      writeCache(COORD_CACHE_KEY, coords)
      return coords
    } catch {
      // 定位失败时继续走 IP 定位
    }
  }

  try {
    const data = await fetchJson(
      'https://ipwho.is/?fields=latitude,longitude,city,country,timezone',
      fetchImpl,
    )
    if (data?.success && isValidCoords(data)) {
      const coords = {
        latitude: Number(data.latitude),
        longitude: Number(data.longitude),
        label: data.city || data.country || 'IP 定位',
        fetchedAt: Date.now(),
      }
      writeCache(COORD_CACHE_KEY, coords)
      return coords
    }
  } catch {
    // IP 定位失败时使用兜底坐标
  }

  return { ...DEFAULT_COORDS, fetchedAt: Date.now() }
}

function sunCacheKey(dateKey, coords) {
  const latitude = Number(coords.latitude).toFixed(2)
  const longitude = Number(coords.longitude).toFixed(2)
  return `${SUN_CACHE_PREFIX}${dateKey}:${latitude}:${longitude}`
}

async function fetchSunTimes(coords, dateKey, fetchImpl) {
  const key = sunCacheKey(dateKey, coords)
  const cached = readCache(key)
  if (cached?.sunrise && cached?.sunset) return cached

  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', String(coords.latitude))
  url.searchParams.set('longitude', String(coords.longitude))
  url.searchParams.set('daily', 'sunrise,sunset')
  url.searchParams.set('timezone', 'auto')
  url.searchParams.set('timeformat', 'unixtime')
  url.searchParams.set('start_date', dateKey)
  url.searchParams.set('end_date', dateKey)

  const data = await fetchJson(url.toString(), fetchImpl)
  const sunrise = Number(data?.daily?.sunrise?.[0]) * 1000
  const sunset = Number(data?.daily?.sunset?.[0]) * 1000

  if (!Number.isFinite(sunrise) || !Number.isFinite(sunset) || sunrise <= 0 || sunset <= sunrise) {
    throw new Error('日出日落数据无效')
  }

  const result = {
    sunrise,
    sunset,
    location: coords.label,
    fetchedAt: Date.now(),
  }

  writeCache(key, result)
  return result
}

function formatClock(timestamp) {
  const date = new Date(timestamp)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function systemPrefersDark() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  )
}

export function resolveTheme(now, sunTimes) {
  if (sunTimes) {
    const isDaytime = now.getTime() >= sunTimes.sunrise && now.getTime() < sunTimes.sunset
    const detail = `${sunTimes.location} · ${formatClock(sunTimes.sunrise)} 日出 / ${formatClock(sunTimes.sunset)} 日落`
    return {
      theme: isDaytime ? 'light' : 'dark',
      label: `${isDaytime ? '日间模式' : '夜间模式'} · ${detail}`,
    }
  }

  return {
    theme: systemPrefersDark() ? 'dark' : 'light',
    label: '日出日落数据暂不可用，已按系统偏好显示',
  }
}

export function startAutoTheme(onUpdate, fetchImpl = fetch) {
  let stopped = false
  let coords = null
  let sunTimes = null
  let sunDateKey = ''
  let timer = null

  const mediaQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null

  function apply(info) {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = info.theme
    }
    onUpdate(info)
  }

  async function update() {
    const now = new Date()
    const dateKey = localDateKey(now)

    if (!coords) coords = await resolveCoords(fetchImpl)

    if (sunDateKey !== dateKey) {
      try {
        sunTimes = await fetchSunTimes(coords, dateKey, fetchImpl)
      } catch {
        sunTimes = null
      }
      sunDateKey = dateKey
    }

    if (!stopped) apply(resolveTheme(now, sunTimes))
  }

  const handleChange = () => {
    update()
  }

  update()
  timer = setInterval(handleChange, UPDATE_INTERVAL_MS)
  document.addEventListener('visibilitychange', handleChange)
  mediaQuery?.addEventListener?.('change', handleChange)

  return () => {
    stopped = true
    clearInterval(timer)
    document.removeEventListener('visibilitychange', handleChange)
    mediaQuery?.removeEventListener?.('change', handleChange)
  }
}
