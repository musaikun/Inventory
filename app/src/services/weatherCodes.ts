// WMO weather code → アイコン/ラベル（Open-Meteo の weather_code 用・純関数）。
import { isRecord } from '../composables/configShape.js'
// https://open-meteo.com/en/docs（WMO Weather interpretation codes）

export interface WeatherInfo { icon: string, label: string }
export interface DayWeather extends WeatherInfo { tempHi: number | null, tempLo: number | null, pop: number | null }

export function weatherCodeInfo(code: unknown): WeatherInfo {
  const c = Number(code)
  if (c === 0) return { icon: 'sun', label: '快晴' }
  if (c === 1) return { icon: 'cloud-sun', label: '晴れ' }
  if (c === 2) return { icon: 'cloud-sun', label: '晴れ時々曇り' }
  if (c === 3) return { icon: 'cloud', label: '曇り' }
  if (c === 45 || c === 48) return { icon: 'fog', label: '霧' }
  if (c >= 51 && c <= 57) return { icon: 'drizzle', label: '霧雨' }
  if (c >= 61 && c <= 67) return { icon: 'rain', label: '雨' }
  if (c >= 71 && c <= 77) return { icon: 'snow', label: '雪' }
  if (c >= 80 && c <= 82) return { icon: 'rain', label: 'にわか雨' }
  if (c === 85 || c === 86) return { icon: 'snow', label: 'にわか雪' }
  if (c >= 95 && c <= 99) return { icon: 'thunder', label: '雷雨' }
  return { icon: '', label: '' }
}

// Open-Meteo daily レスポンス → { 'YYYY-MM-DD': { icon, label, tempHi, tempLo, pop } }
export function mapDailyToWeather(daily: unknown): Record<string, DayWeather> {
  const out: Record<string, DayWeather> = {}
  if (!isRecord(daily) || !Array.isArray(daily.time)) return out
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  // 応答の列（配列）の i 番目。列が無ければ無いものとする
  const at = (col: unknown, i: number): unknown => (Array.isArray(col) ? col[i] : undefined)
  for (let i = 0; i < daily.time.length; i++) {
    const wc = weatherCodeInfo(at(daily.weather_code, i))
    out[String(daily.time[i])] = {
      icon:   wc.icon,
      label:  wc.label,
      tempHi: num(at(daily.temperature_2m_max, i)),
      tempLo: num(at(daily.temperature_2m_min, i)),
      pop:    num(at(daily.precipitation_probability_max, i)),
    }
  }
  return out
}
