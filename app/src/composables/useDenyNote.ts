// できない操作は押した時点で止めて理由を出す（段 2-3。サーバーでも同じ表で止める）。理由は少しの間だけ出す（SessionListPage から分けた）
import { ref, onUnmounted } from 'vue'
import { can, denyMessage } from './useAuth.js'

export function useDenyNote() {
  const denyNote = ref('')
  let _denyT: ReturnType<typeof setTimeout> | undefined
  function allowed(perm: string): boolean {
    if (can(perm)) return true
    denyNote.value = denyMessage(perm)
    clearTimeout(_denyT); _denyT = setTimeout(() => { denyNote.value = '' }, 3200)
    return false
  }
  onUnmounted(() => clearTimeout(_denyT))
  return { denyNote, allowed }
}
