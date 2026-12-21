<script setup lang="ts">
/**
 * pantops の文字ロゴ（User決定 2026-11-29・モック https://claude.ai/artifact/XeriUExTsJyFsrNMGi5Rv2 の案1）。
 * 丸みのある字（Quicksand・同梱）で、2つめの「o」をアプリの輪（AppMark と同じ傾いた楕円・青→水色→緑）にする。
 * 読み上げ・検索用には「pantops」をそのまま持つ（見た目の文字は aria-hidden）。
 * light: 暗い地の上（起動画面など）で字を明るくする
 */
import '@fontsource/quicksand/latin-700.css'

defineProps({
  size: { type: Number, default: 20 },   // 字の大きさ(px)
  light: { type: Boolean, default: false },
})
const gid = `aw-${Math.random().toString(36).slice(2, 9)}`
</script>

<template>
  <span :class="['aw', { light }]" :style="{ fontSize: `${size}px` }">
    <span class="aw-sr">pantops</span>
    <span class="aw-t" aria-hidden="true">pant<span class="aw-o"><svg viewBox="0 0 40 26">
      <defs><linearGradient :id="gid" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2563eb" /><stop offset=".55" stop-color="#22d3ee" /><stop offset="1" stop-color="#34d399" /></linearGradient></defs>
      <ellipse cx="20" cy="13" rx="17" ry="9.5" transform="rotate(-18 20 13)" fill="none" :stroke="`url(#${gid})`" stroke-width="4.2" />
    </svg></span>ps</span>
  </span>
</template>

<style scoped>
.aw { display: inline-flex; align-items: baseline; line-height: 1; color: #0b3b48;
  font-family: "Quicksand", "Nunito", "Hiragino Maru Gothic ProN", system-ui, sans-serif; font-weight: 700; letter-spacing: .02em; }
.aw.light { color: #e6fbff; }
.aw-t { display: inline-flex; align-items: baseline; }
.aw-o { display: inline-block; width: .7em; height: .46em; margin: 0 .02em; position: relative; top: .05em; }
.aw-o svg { display: block; width: 100%; height: 100%; overflow: visible; }
.aw-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
</style>
