// 重複をまとめたあと: 数秒「元に戻す」を出す（品目・在庫の画面 StockPage.vue から分けた・REF-001）
import { ref, onUnmounted } from 'vue'

interface MergeMsg { text: string; undo?: unknown; unhide?: string }

interface Options {
  unhideItem: (name: string) => void
  undoMerge: (before: unknown) => boolean
  /** まとめ終えたら、候補の一覧と品目の情報を閉じる */
  close: () => void
}

export function useDuplicateMerge(o: Options) {
  const mergeMsg = ref<MergeMsg | null>(null)
  let mergeT: ReturnType<typeof setTimeout> | undefined
  function onMerged({ keep, drop, undo }: { keep: string; drop: string; undo: unknown }): void {
    o.close()
    mergeMsg.value = { text: `「${drop}」を「${keep}」にまとめました`, undo }
    clearTimeout(mergeT); mergeT = setTimeout(() => { mergeMsg.value = null }, 8000)
  }
  function undoMergeNow(): void {
    if (mergeMsg.value?.unhide) o.unhideItem(mergeMsg.value.unhide)
    if (mergeMsg.value?.undo) o.undoMerge(mergeMsg.value.undo)
    mergeMsg.value = null
    clearTimeout(mergeT)
  }
  onUnmounted(() => clearTimeout(mergeT))
  return { mergeMsg, onMerged, undoMergeNow }
}
