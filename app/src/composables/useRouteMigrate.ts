// 今の並び替えに「保管場所」のような分け方があれば、導線へ移すか1回だけ訊く（この端末で）。HomeTop と HomeSortSheet が使う
import { computed } from 'vue'
import { useSortSetup } from './useSortSetup.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const PLACE_RE = /保管|場所|棚|ロケーション|置き場|location/i

/** もう訊いたか（読めなければ訊かない） */
export function migrateAsked(): boolean {
  try { return localStorage.getItem(STORAGE_KEYS.routeMigrateAsked) === '1' } catch (_) { return true }
}
export function markMigrateAsked(): void {
  try { localStorage.setItem(STORAGE_KEYS.routeMigrateAsked, '1') } catch (_) { /* 覚えられなくても動く */ }
}

export function useRouteMigrate() {
  const { axesProgress, routeStats } = useSortSetup()
  const hasRoute = computed(() => routeStats.value.places.length > 0)
  const migrateFrom = computed(() => (hasRoute.value ? null : axesProgress.value.find(a => PLACE_RE.test(a.name ?? '')) || null))
  return { hasRoute, migrateFrom }
}
