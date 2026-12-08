<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { startAutoTheme } from './utils/daylightTheme.js'
import { loadHolidayCalendars } from './utils/holidaySources.js'
import { buildViewState } from './utils/workClock.js'

const now = ref(new Date())
const calendars = ref({})
const syncState = ref('loading')
const syncError = ref('')
const themeInfo = ref({ theme: 'light', label: '正在获取所在地日出日落…' })
const view = computed(() => buildViewState(now.value, calendars.value))
const progressStyle = computed(() => ({ width: `${view.value.progress}%` }))

let timer = null
let stopTheme = null

function refresh() {
  now.value = new Date()
}

async function syncCalendars() {
  syncState.value = 'loading'

  try {
    const years = [view.value.year, view.value.year + 1]
    const result = await loadHolidayCalendars(years)
    calendars.value = { ...calendars.value, ...result.calendars }
    syncError.value = result.errors.join('；')
    syncState.value = result.errors.length ? 'error' : 'ready'
  } catch (error) {
    syncError.value = error?.message || '未知错误'
    syncState.value = 'error'
  }
}

onMounted(() => {
  syncCalendars()
  stopTheme = startAutoTheme((info) => {
    themeInfo.value = info
  })
  timer = window.setInterval(refresh, 1000)
  document.addEventListener('visibilitychange', refresh)
})

onUnmounted(() => {
  window.clearInterval(timer)
  document.removeEventListener('visibilitychange', refresh)
  stopTheme?.()
})
</script>

<template>
  <main class="page">
    <div class="ambient ambient-one" aria-hidden="true"></div>
    <div class="ambient ambient-two" aria-hidden="true"></div>
    <div class="ambient ambient-three" aria-hidden="true"></div>

    <section class="card" aria-labelledby="page-title">
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true"></span>
          <span id="page-title">下班倒数</span>
        </div>
        <div class="top-actions">
          <span class="badge" :class="`tone-${view.badgeTone}`">{{ view.badge }}</span>
          <div class="tooltip-wrap">
            <button class="info-button" type="button" aria-label="查看考勤说明" aria-describedby="rules-tip">
              i
            </button>
            <div id="rules-tip" class="tooltip" role="tooltip">
              <div class="tooltip-head">
                <strong>考勤提醒</strong>
                <span>依据勤假管理办法（试行）</span>
              </div>
              <ul>
                <li>上、下班各打卡一次，系统取最早与最晚记录</li>
                <li>弹性窗口内首次打卡不计迟到，当日工时需满 7.5 小时</li>
                <li>每月 5 次补卡机会，超时记缺卡并扣半日基本工资</li>
                <li>法定节假日与周末休息，调休补班日照常上班</li>
              </ul>
              <a v-if="view.sourceUrl" :href="view.sourceUrl" target="_blank" rel="noreferrer">
                {{ view.source }}
              </a>
              <p v-else>{{ view.source }}</p>
              <div class="theme-line">
                <span class="theme-dot" :class="themeInfo.theme" aria-hidden="true"></span>
                <span>{{ themeInfo.label }}</span>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div class="hero">
        <p class="eyebrow">{{ view.headline }}</p>
        <h1 class="countdown" :class="{ 'is-text': view.mode !== 'work' }" aria-live="polite">
          {{ view.countdown }}
        </h1>
        <p class="status">{{ view.statusText }}</p>
      </div>

      <div class="progress" role="progressbar" :aria-valuenow="view.progress" aria-valuemin="0" aria-valuemax="100">
        <div class="progress-fill" :style="progressStyle"></div>
      </div>
      <p class="target">{{ view.targetText }}</p>

      <p v-if="syncState === 'loading'" class="sync-status" role="status">正在同步节假日数据…</p>
      <div v-if="syncState === 'error'" class="sync-error" role="alert">
        <strong>节假日数据同步失败</strong>
        <span>{{ syncError }}</span>
      </div>

      <dl class="meta-grid">
        <div class="meta-item wide">
          <dt>当前时间</dt>
          <dd class="datetime-line">
            <span class="num">{{ view.nowText }}</span>
            <span class="datetime-date">{{ view.dateText }}</span>
          </dd>
        </div>
        <div class="meta-item wide">
          <dt class="meta-label-row">
            <span>今日作息</span>
            <span class="season-badge">{{ view.schedule.label }}</span>
          </dt>
          <dd v-if="view.mode === 'rest'" class="schedule-time">休息日无需打卡</dd>
          <dd v-else class="schedule-time-group">
            <span class="time-segment">
              <span class="time-segment-label">上午</span>
              <span class="num">{{ view.schedule.morningStart }}-{{ view.schedule.morningEnd }}</span>
            </span>
            <span class="time-segment">
              <span class="time-segment-label">下午</span>
              <span class="num">{{ view.schedule.afternoonStart }}-{{ view.schedule.afternoonEnd }}</span>
            </span>
          </dd>
        </div>
      </dl>

      <p class="note"><span class="note-dot" aria-hidden="true"></span>{{ view.note }}</p>
    </section>
  </main>
</template>
