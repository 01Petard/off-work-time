const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000
const FLEX_MINUTES = 15
const REQUIRED_WORK_MINUTES = 7 * 60 + 30
const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function pad(value) {
  return String(value).padStart(2, '0')
}

export function formatDateKey(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`
}

function parseTime(time) {
  const [hour, minute] = time.split(':').map(Number)
  return { hour, minute }
}

function addMinutesToTime(time, minutes) {
  const { hour, minute } = parseTime(time)
  const total = hour * 60 + minute + minutes
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`
}

export function getBeijingParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    hour12: false,
  }).formatToParts(date)

  const values = {}
  for (const { type, value } of parts) {
    if (type !== 'literal') values[type] = Number(value)
  }

  const year = values.year
  const month = values.month
  const day = values.day
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()

  return {
    year,
    month,
    day,
    hour: values.hour % 24,
    minute: values.minute,
    second: values.second,
    weekday,
    weekdayLabel: WEEKDAY_LABELS[weekday],
    dateKey: formatDateKey(year, month, day),
  }
}

export function getSchedule(month) {
  const isSummer = month >= 5 && month <= 9

  if (isSummer) {
    return buildSchedule({
      key: 'summer',
      label: '夏令时',
      period: '5月1日-9月30日',
      morningStart: '08:30',
      morningEnd: '12:00',
      afternoonStart: '13:30',
      afternoonEnd: '17:30',
    })
  }

  return buildSchedule({
    key: 'winter',
    label: '冬令时',
    period: '10月1日-4月30日',
    morningStart: '09:00',
    morningEnd: '12:00',
    afternoonStart: '13:00',
    afternoonEnd: '17:30',
  })
}

function buildSchedule(config) {
  return {
    ...config,
    flexUntil: addMinutesToTime(config.morningStart, FLEX_MINUTES),
    fullWorkEnd: addMinutesToTime(config.afternoonEnd, FLEX_MINUTES),
    summary: `${config.morningStart}-${config.morningEnd} / ${config.afternoonStart}-${config.afternoonEnd}`,
    requiredHoursText: `${REQUIRED_WORK_MINUTES / 60} 小时`,
  }
}

export function resolveDayInfo(parts, calendars = {}) {
  const calendar = calendars[parts.year] ?? null
  const holiday = calendar?.holidays.find(
    (item) => parts.dateKey >= item.start && parts.dateKey <= item.end,
  )
  const isMakeupWorkday = calendar?.makeupWorkdays.includes(parts.dateKey) ?? false
  const isWeekend = parts.weekday === 0 || parts.weekday === 6

  if (holiday) {
    return {
      type: 'holiday',
      label: `${holiday.name}假期`,
      workday: false,
      hasCalendar: true,
    }
  }

  if (isMakeupWorkday) {
    return {
      type: 'makeup',
      label: '调休补班',
      workday: true,
      hasCalendar: true,
    }
  }

  if (isWeekend) {
    return {
      type: 'weekend',
      label: '周末休息',
      workday: false,
      hasCalendar: Boolean(calendar),
    }
  }

  return {
    type: 'workday',
    label: '工作日',
    workday: true,
    hasCalendar: Boolean(calendar),
  }
}

function toBeijingTimestamp(parts, time) {
  const { hour, minute } = parseTime(time)
  return Date.UTC(parts.year, parts.month - 1, parts.day, hour, minute, 0) - BEIJING_OFFSET_MS
}

function toNowTimestamp(parts) {
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) -
    BEIJING_OFFSET_MS
  )
}

export function formatCountdown(milliseconds) {
  if (milliseconds <= 0) return '00:00:00'

  const totalSeconds = Math.floor(milliseconds / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
}

function getNextWorkday(parts, calendars) {
  const cursor = new Date(Date.UTC(parts.year, parts.month - 1, parts.day))

  for (let offset = 1; offset <= 31; offset += 1) {
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    const candidate = {
      year: cursor.getUTCFullYear(),
      month: cursor.getUTCMonth() + 1,
      day: cursor.getUTCDate(),
    }
    candidate.weekday = cursor.getUTCDay()
    candidate.weekdayLabel = WEEKDAY_LABELS[candidate.weekday]
    candidate.dateKey = formatDateKey(candidate.year, candidate.month, candidate.day)

    const info = resolveDayInfo(candidate, calendars)
    if (info.workday) return { ...candidate, ...info }
  }

  return null
}

function formatWorkday(workday) {
  if (!workday) return '暂无后续工作日数据'
  return `${workday.month}月${workday.day}日 ${workday.weekdayLabel}${workday.type === 'makeup' ? '（调休补班）' : ''}`
}

export function buildViewState(date = new Date(), calendars = {}) {
  const parts = getBeijingParts(date)
  const day = resolveDayInfo(parts, calendars)
  const schedule = getSchedule(parts.month)
  const calendar = calendars[parts.year] ?? null
  const nextWorkday = getNextWorkday(parts, calendars)
  const nowText = `${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}`
  const dateText = `${parts.month}月${parts.day}日 ${parts.weekdayLabel}`

  const base = {
    year: parts.year,
    nowText,
    dateText,
    day,
    schedule,
    nextWorkdayText: formatWorkday(nextWorkday),
    source: calendar?.source ?? `未内置 ${parts.year} 年调休安排`,
    sourceUrl: calendar?.sourceUrl ?? '',
    hasCalendar: Boolean(calendar),
  }

  if (!day.workday) {
    return {
      ...base,
      mode: 'rest',
      badge: day.label,
      badgeTone: day.type === 'holiday' ? 'holiday' : 'rest',
      headline: '今天不用上班',
      countdown: '休息中',
      targetText: '好好过一天',
      statusText: `下一个工作日：${base.nextWorkdayText}`,
      progress: 0,
      note: calendar
        ? `已按国务院通知处理法定节假日与周末休息${day.type === 'holiday' ? `，今日为${day.label}` : ''}。`
        : `未内置 ${parts.year} 年调休数据，当前仅按周六、周日休息判断。`,
    }
  }

  const nowTs = toNowTimestamp(parts)
  const startTs = toBeijingTimestamp(parts, schedule.morningStart)
  const flexDeadlineTs = startTs + FLEX_MINUTES * 60 * 1000
  const noonStartTs = toBeijingTimestamp(parts, schedule.morningEnd)
  const noonEndTs = toBeijingTimestamp(parts, schedule.afternoonStart)
  const endTs = toBeijingTimestamp(parts, schedule.afternoonEnd)
  const workSpan = endTs - startTs
  const progress = Math.max(0, Math.min(100, ((nowTs - startTs) / workSpan) * 100))

  const common = {
    ...base,
    mode: 'work',
    badge: day.label,
    badgeTone: day.type === 'makeup' ? 'makeup' : 'work',
    headline: '距下班还有',
    countdown: formatCountdown(endTs - nowTs),
    targetText: `${schedule.afternoonEnd} 下班 · ${schedule.label}`,
    progress: Number(progress.toFixed(1)),
    note: `弹性窗口 ${schedule.morningStart}-${schedule.flexUntil}；首次打卡不计迟到，但每日工时需满 ${schedule.requiredHoursText}，卡点打卡时请在 ${schedule.fullWorkEnd} 后下班或补足工时。`,
  }

  if (nowTs < startTs) {
    return {
      ...common,
      statusText: `未到上班时间 · ${schedule.morningStart} 开始 · ${formatCountdown(startTs - nowTs)} 后打卡`,
    }
  }

  if (nowTs <= flexDeadlineTs) {
    return {
      ...common,
      badge: '弹性打卡中',
      badgeTone: 'flex',
      statusText: `弹性窗口内 · ${schedule.flexUntil} 前首次打卡不计迟到 · 剩余 ${formatCountdown(flexDeadlineTs - nowTs)}`,
    }
  }

  if (nowTs < noonStartTs) {
    return {
      ...common,
      badge: '迟到判定',
      badgeTone: 'late',
      statusText: '已超过弹性窗口，未打卡将按迟到记录；迟到、早退按月累计时数处理。',
    }
  }

  if (nowTs < noonEndTs) {
    return {
      ...common,
      badge: '午休中',
      badgeTone: 'rest',
      statusText: `午休中 · ${schedule.afternoonStart} 继续上班 · 下班前仍需满足当日工时`,
    }
  }

  if (nowTs < endTs) {
    return {
      ...common,
      statusText: '工作中 · 下班打卡请取当天最晚一条记录',
    }
  }

  return {
    ...base,
    mode: 'off',
    badge: '已下班',
    badgeTone: 'off',
    headline: '今天下班啦',
    countdown: '好好休息',
    targetText: `下一个工作日：${base.nextWorkdayText}`,
    statusText: '运行状态已切换为非工作时间，无需打卡。',
    progress: 100,
    note: '上、下班各打卡一次，系统自动取最早一条作为上班记录、最晚一条作为下班记录。',
  }
}
