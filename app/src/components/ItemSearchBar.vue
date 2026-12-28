<script setup lang="ts">
import LineIcon from './LineIcon.vue'
// 完了した記録の品目検索。**絞り込むだけ**で、無い品目を足す導線は持たない
// （入力画面の検索は「無ければ追加」へ繋がるが、完了済みの記録に足す意味は無い）。
// 絞り込み自体は InventoryTable の searchTerm がやる。詳細画面と共有の閲覧画面で使う。
const term = defineModel({ type: String, default: '' })
// Enter で入力を終える（キーボードを閉じる）
function blurTarget(e: KeyboardEvent) { if (e.target instanceof HTMLElement) e.target.blur() }
</script>

<template>
  <div class="item-search-bar">
    <input
      v-model="term"
      type="search"
      class="item-search"
      placeholder="品目名で絞り込み"
      enterkeyhint="search"
      @keydown.enter="blurTarget"
    />
    <button v-if="term" class="item-search-clear" title="クリア" @click="term = ''"><LineIcon name="close" /></button>
  </div>
</template>

<style scoped>
.item-search-bar {
  display: flex; align-items: center; gap: 6px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border, #e3e3e3);
  background: var(--surface, #fff);
}
.item-search {
  flex: 1; min-width: 0;
  border: 1.5px solid #d6e6ea; border-radius: 10px;
  padding: 9px 12px; font-size: 14px;
}
.item-search:focus { outline: none; border-color: #587076; }
.item-search-clear {
  flex: none; border: none; background: transparent;
  font-size: 15px; padding: 6px 8px; cursor: pointer; opacity: .6;
}
</style>
