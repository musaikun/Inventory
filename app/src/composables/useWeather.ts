import { reactive } from 'vue'
import { mapDailyToWeather, type DayWeather } from '../services/weatherCodes.js'
import { isRecord } from './configShape.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

// 天気（Open-Meteo・APIキー不要・CORS対応）。過去31日＋予報16日を日付マップで保持。
// 位置は端末に保存（localStorage）。取得結果は1時間キャッシュ。
const LOC_KEY   = STORAGE_KEYS.weatherLoc    // { lat, lon, name }
const CACHE_KEY = STORAGE_KEYS.weatherCache  // { updatedAt, weather }
const TTL_MS    = 3600 * 1000

export interface WeatherLoc { lat: number, lon: number, name: string }
interface WeatherState {
  weather: Record<string, DayWeather>
  loc: WeatherLoc | null
  loading: boolean
  error: string | null
  updatedAt: number | null
}
const state = reactive<WeatherState>({ weather: {}, loc: null, loading: false, error: null, updatedAt: null })
let _generation = 0

// 端末に残った値を読む。形が崩れていたら（緯度・経度が数でない・1日の天気の項目が違う）読まない
function _loc(v: unknown): WeatherLoc | null {
  if (!isRecord(v) || typeof v['lat'] !== 'number' || typeof v['lon'] !== 'number') return null
  const name = v['name']
  return { lat: v['lat'], lon: v['lon'], name: typeof name === 'string' ? name : '' }
}
const _numOrNull = (v: unknown): v is number | null => v === null || typeof v === 'number'
function _days(v: unknown): Record<string, DayWeather> {
  const out: Record<string, DayWeather> = {}
  if (!isRecord(v)) return out
  for (const [day, w] of Object.entries(v)) {
    if (!isRecord(w)) continue
    const { icon, label, tempHi, tempLo, pop } = w
    if (typeof icon !== 'string' || typeof label !== 'string' || !_numOrNull(tempHi) || !_numOrNull(tempLo) || !_numOrNull(pop)) continue
    out[day] = { icon, label, tempHi, tempLo, pop }
  }
  return out
}

function _isCurrent(generation: number, loc: WeatherLoc): boolean {
  return generation === _generation
    && state.loc?.lat === loc.lat
    && state.loc?.lon === loc.lon
}

function _load(): void {
  try { const r = localStorage.getItem(LOC_KEY);   if (r) state.loc = _loc(JSON.parse(r)) } catch { /* 端末に保存できない・読めないときは諦める */ }
  try {
    const r = localStorage.getItem(CACHE_KEY)
    if (r) {
      const c: unknown = JSON.parse(r)
      if (isRecord(c)) {
        state.weather = _days(c['weather'])
        const at = c['updatedAt']
        state.updatedAt = typeof at === 'number' && at ? at : null
      }
    }
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}
function _saveLoc(): void { try { localStorage.setItem(LOC_KEY, JSON.stringify(state.loc)) } catch { /* 端末に保存できない・読めないときは諦める */ } }
function _saveCache(): void { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ updatedAt: state.updatedAt, weather: state.weather })) } catch { /* 端末に保存できない・読めないときは諦める */ } }

_load()

export async function fetchWeather(force = false): Promise<void> {
  if (!state.loc) return
  if (!force && state.updatedAt && Date.now() - state.updatedAt < TTL_MS && Object.keys(state.weather).length) return
  const generation = _generation
  const loc = { ...state.loc }
  state.loading = true
  state.error = null
  try {
    const { lat, lon } = loc
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
      + `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code`
      + `&timezone=auto&past_days=31&forecast_days=16`
    const r = await fetch(url)
    if (!r.ok) throw new Error('weather http ' + r.status)
    const j: unknown = await r.json()
    // アカウント削除や位置変更より前に開始した応答で、消去済みデータを復活させない。
    if (!_isCurrent(generation, loc)) return
    state.weather = mapDailyToWeather(isRecord(j) ? j['daily'] : undefined)
    state.updatedAt = Date.now()
    _saveCache()
  } catch {
    if (_isCurrent(generation, loc)) state.error = '天気の取得に失敗しました'
  } finally {
    if (_isCurrent(generation, loc)) state.loading = false
  }
}

// 逆ジオコーディング（BigDataCloud・APIキー不要・CORS対応）→ 「都道府県＋市区町村」
async function _reverseGeocode(lat: number, lon: number): Promise<string> {
  try {
    const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=ja`)
    if (!r.ok) return ''
    const got: unknown = await r.json()
    const j = isRecord(got) ? got : {}
    const parts = [j['principalSubdivision'], j['locality']].filter(Boolean)
    return [...new Set(parts)].join('') || String(j['city'] || '')
  } catch { return '' }
}

export function setLocation(lat: number, lon: number, name = ''): Promise<void> {
  const generation = _generation
  const loc = { lat: Math.round(lat * 10000) / 10000, lon: Math.round(lon * 10000) / 10000, name }
  state.loc = loc
  _saveLoc()
  // 地名を非同期取得して更新（未指定時のみ）
  if (!name) {
    _reverseGeocode(loc.lat, loc.lon).then(n => {
      if (n && _isCurrent(generation, loc)) {
        state.loc = { ...loc, ...state.loc, name: n }
        _saveLoc()
      }
    })
  }
  return fetchWeather(true)
}

// 端末の位置情報から取得（ユーザー操作起点で呼ぶ）
export function requestGeolocation(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { reject(new Error('no geolocation')); return }
    const generation = _generation
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (generation !== _generation) { resolve(); return }
        setLocation(pos.coords.latitude, pos.coords.longitude).then(resolve).catch(reject)
      },
      (err) => generation === _generation ? reject(err) : resolve(),
      { timeout: 10000, maximumAge: 3600 * 1000 },
    )
  })
}

/**
 * アカウント削除の完了時だけ呼ぶ（D-019）。ログアウト・アカウント切替では呼ばない
 * （端末の物理的な位置は、利用する店舗が変わっても同じであるため）。
 *
 * 位置情報と天気キャッシュを localStorage から消し、メモリ上の state も初期化する。
 * state を戻さないと、削除後もリロードするまで前の位置・天気が表示され続ける。
 */
export function resetLocalData(): void {
  // 進行中のfetch / geolocation / reverse-geocodeを論理的に失効させる。
  _generation++
  state.weather   = {}
  state.loc       = null
  state.loading   = false
  state.error     = null
  state.updatedAt = null
  try { localStorage.removeItem(LOC_KEY) }   catch { /* 端末に保存できない・読めないときは諦める */ }
  try { localStorage.removeItem(CACHE_KEY) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

// ── 天気を表示するか一度だけ訊く（User決定 2026-10-04）─────────────────
// カレンダーを初めて開いたときに訊き、許可してもしなくても以降は訊かない（変更は各種設定から）。
// 端末ごと（位置と同じく、店舗を替えても端末の場所は同じ）
const ASK_KEY = STORAGE_KEYS.weatherAsked
function _readAsked(): boolean { try { return localStorage.getItem(ASK_KEY) === '1' } catch { return true } }
export const weatherAsk = reactive({ asked: _readAsked() })
export function markWeatherAsked(): void {
  weatherAsk.asked = true
  try { localStorage.setItem(ASK_KEY, '1') } catch { /* 端末に保存できない・読めないときは諦める */ }
}
/** 天気の表示をやめる（位置と天気を消す）。各種設定から */
export function disableWeather(): void { resetLocalData() }

// 位置が既にあればアプリ起動時に更新（TTL内はスキップ）
if (state.loc) fetchWeather()

export function useWeather() {
  return { state, fetchWeather, setLocation, requestGeolocation }
}
