// PRIV-001: PostHogは明示同意後だけ初期化し、許可済みcustom eventだけを送信する。
// build設定・同意・EU hostのいずれかが欠ける場合は通信もSDK初期化も行わない。
import { ref } from 'vue'
import { STORAGE_KEYS } from './storageKeys.js'
import type { PostHog } from 'posthog-js/dist/module.slim.no-external.js'

export type AnalyticsConsent = 'granted' | 'denied' | 'unset'
export interface AnalyticsPayload { event: string; properties: Record<string, unknown> }

const POSTHOG_EU_HOST = 'https://eu.i.posthog.com'
const CONSENT_KEY = STORAGE_KEYS.analyticsConsent
const ANALYTICS_ID_KEY = STORAGE_KEYS.analyticsId
const CONSENT_GRANTED = 'granted'
const CONSENT_DENIED = 'denied'

export const ANALYTICS_RETENTION_DAYS = 365
export const ANALYTICS_EVENT_ALLOWLIST = Object.freeze([
  'session_started',
  'session_completed',
  'item_added',
  'voice_used',
])

const EVENT_NAMES = new Set(ANALYTICS_EVENT_ALLOWLIST)
const ALLOWED_POSTHOG_PROPERTIES = new Set([
  'token',
  'distinct_id',
  '$device_id',
  '$lib',
  '$lib_version',
  '$process_person_profile',
  'item_count_bucket',
  'mode',
  'method',
])

export function isAnalyticsConfigured(env: Record<string, unknown> | null | undefined = import.meta.env): boolean {
  const key = env?.VITE_POSTHOG_KEY
  return env?.VITE_POSTHOG_ENABLED === 'true'
    && typeof key === 'string'
    && key.trim().length > 0
    && env?.VITE_POSTHOG_HOST === POSTHOG_EU_HOST
}

export const ANALYTICS_ENABLED = isAnalyticsConfigured()
export const analyticsConsent = ref(readConsent())

let posthogClient: PostHog | null = null
let posthogPromise: Promise<PostHog | null> | null = null

function readConsent(): AnalyticsConsent {
  try {
    const value = localStorage.getItem(CONSENT_KEY)
    return value === CONSENT_GRANTED || value === CONSENT_DENIED ? value : 'unset'
  } catch {
    return 'unset'
  }
}

function writeConsent(value: AnalyticsConsent): void {
  analyticsConsent.value = value
  try { localStorage.setItem(CONSENT_KEY, value) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

function clearPostHogStorage(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key && (
        /^ph_.*_posthog(?:$|_)/.test(key)
        || key.startsWith('__posthog')
        || key.startsWith('__ph_opt_in_out_')
      )) {
        localStorage.removeItem(key)
      }
    }
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

function createAnalyticsId(): string | null {
  try {
    if (typeof crypto?.randomUUID !== 'function') return null
    const id = `a_${crypto.randomUUID()}`
    localStorage.setItem(ANALYTICS_ID_KEY, id)
    return id
  } catch {
    return null
  }
}

function getOrCreateAnalyticsId(): string | null {
  try {
    const current = localStorage.getItem(ANALYTICS_ID_KEY)
    if (current && /^a_[0-9a-f-]{36}$/i.test(current)) return current
  } catch { /* 端末に保存できない・読めないときは諦める */ }
  return createAnalyticsId()
}

export function toCountBucket(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  if (value === 0) return '0'
  if (value <= 10) return '1-10'
  if (value <= 50) return '11-50'
  if (value <= 100) return '51-100'
  return '101+'
}

export function normalizeAnalyticsEvent(event: string, rawProps: Record<string, unknown> = {}): AnalyticsPayload | null {
  if (event === 'item_added_walk') return { event: 'item_added', properties: { method: 'walk' } }
  if (event === 'item_added_manual') return { event: 'item_added', properties: { method: 'manual' } }

  if (!EVENT_NAMES.has(event)) return null

  if (event === 'session_started' || event === 'voice_used') {
    return { event, properties: {} }
  }

  if (event === 'session_completed') {
    const itemCountBucket = toCountBucket(rawProps.item_count)
    if (!itemCountBucket || rawProps.mode !== 'solo') return null
    return { event, properties: { item_count_bucket: itemCountBucket, mode: 'solo' } }
  }

  if (event === 'item_added') {
    if (rawProps.method !== 'walk' && rawProps.method !== 'manual') return null
    return { event, properties: { method: rawProps.method } }
  }

  return null
}

// SDK側・call site側の二重防御。URL、自由記述、店舗・端末識別子などはここで落とす。
export function sanitizePostHogEvent<E extends { event: string; properties?: Record<string, unknown> | null }>(
  event: E | null | undefined,
): (E & { properties: Record<string, unknown> }) | null {
  if (!event || !EVENT_NAMES.has(event.event)) return null

  const properties: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(event.properties || {})) {
    if (ALLOWED_POSTHOG_PROPERTIES.has(key)) properties[key] = value
  }

  if (event.event === 'session_completed') {
    const bucket = properties.item_count_bucket
    if (typeof bucket !== 'string' || !['0', '1-10', '11-50', '51-100', '101+'].includes(bucket)
      || properties.mode !== 'solo') return null
  } else if (event.event === 'item_added') {
    const method = properties.method
    if (typeof method !== 'string' || !['walk', 'manual'].includes(method)) return null
  }

  return { ...event, properties }
}

async function ensurePostHog(): Promise<PostHog | null> {
  if (posthogClient) return posthogClient
  if (posthogPromise) return posthogPromise
  if (!ANALYTICS_ENABLED || analyticsConsent.value !== CONSENT_GRANTED) return null

  const analyticsId = getOrCreateAnalyticsId()
  if (!analyticsId) return null

  posthogPromise = import('posthog-js/dist/module.slim.no-external.js')
    .then(({ default: posthog }) => {
      posthog.init(String(import.meta.env.VITE_POSTHOG_KEY).trim(), {
        api_host: POSTHOG_EU_HOST,
        defaults: '2026-05-30',
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        capture_dead_clicks: false,
        capture_exceptions: false,
        capture_heatmaps: false,
        capture_performance: false,
        disable_session_recording: true,
        disable_surveys: true,
        advanced_disable_flags: true,
        person_profiles: 'never',
        persistence: 'localStorage',
        cross_subdomain_cookie: false,
        secure_cookie: true,
        respect_dnt: true,
        opt_out_capturing_by_default: true,
        opt_out_persistence_by_default: true,
        opt_out_capturing_persistence_type: 'localStorage',
        request_batching: false,
        bootstrap: { distinctID: analyticsId, isIdentifiedID: false },
        before_send: sanitizePostHogEvent,
      })
      posthog.opt_in_capturing({ captureEventName: false })
      posthogClient = posthog
      return posthog
    })
    .catch(() => null)
    .finally(() => { posthogPromise = null })

  return posthogPromise
}

export async function initAnalytics(): Promise<boolean> {
  // 未構成buildは旧buildのPostHog永続dataだけを消してno-opにする。
  if (!ANALYTICS_ENABLED) {
    clearPostHogStorage()
    return false
  }
  if (analyticsConsent.value !== CONSENT_GRANTED) return false
  return Boolean(await ensurePostHog())
}

export function track(event: string, props: Record<string, unknown> = {}): boolean {
  const payload = normalizeAnalyticsEvent(event, props)
  if (!payload || !ANALYTICS_ENABLED || analyticsConsent.value !== CONSENT_GRANTED) return false

  void ensurePostHog().then(posthog => {
    posthog?.capture(payload.event, payload.properties)
  })
  return true
}

export async function setAnalyticsConsent(granted: boolean): Promise<boolean> {
  if (!granted) {
    writeConsent(CONSENT_DENIED)
    try { posthogClient?.reset() } catch { /* 計測の失敗で操作を止めない */ }
    try { posthogClient?.opt_out_capturing() } catch { /* 計測の失敗で操作を止めない */ }
    try { localStorage.removeItem(ANALYTICS_ID_KEY) } catch { /* 端末に保存できない・読めないときは諦める */ }
    clearPostHogStorage()
    return false
  }

  writeConsent(CONSENT_GRANTED)
  if (!ANALYTICS_ENABLED) return false
  return Boolean(await ensurePostHog())
}

// account削除時は同意状態とanalytics専用IDも消去する。server側event削除は有効化前gate。
export function resetAnalytics(): boolean {
  try { posthogClient?.reset() } catch { /* 計測の失敗で操作を止めない */ }
  try { posthogClient?.opt_out_capturing() } catch { /* 計測の失敗で操作を止めない */ }
  try {
    localStorage.removeItem(CONSENT_KEY)
    localStorage.removeItem(ANALYTICS_ID_KEY)
  } catch { /* 端末に保存できない・読めないときは諦める */ }
  analyticsConsent.value = 'unset'
  clearPostHogStorage()
  return false
}
