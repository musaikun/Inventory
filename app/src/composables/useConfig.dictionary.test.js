// 品目を呼ぶ言葉の辞書: 自動で覚える呼び名とマスター辞書（REF-001: 別のファイルへ移すときに動きを留める）
import { describe, it, expect, beforeEach } from 'vitest'
import { computed, nextTick } from 'vue'
import { useConfig } from './useConfig.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const cfg = useConfig()

describe('useConfig 辞書', () => {
  beforeEach(() => {
    localStorage.clear()
    cfg.config.order = ['トマト', 'レタス']
    cfg.config.dictionary = { 'とまと': 'トマト' }
    for (const k of Object.keys(cfg.masterDict)) delete cfg.masterDict[k]
  })

  it('registerAlias: 呼び名を覚え、マスター辞書にも足す（同じ言葉・品目そのものの名前は覚えない）', async () => {
    const tomato = computed(() => (cfg.masterDict['あか'] ?? []).join(','))
    expect(tomato.value).toBe('')
    cfg.registerAlias(' あか ', 'トマト')
    await nextTick()
    expect(tomato.value).toBe('トマト')   // 新しく作った一覧も画面に届く
    cfg.registerAlias('あか', 'レタス')
    expect(tomato.value).toBe('トマト,レタス')
    expect(cfg.dictionary.value['あか']).toBe('レタス')
    expect(cfg.dictionary.value['とまと']).toBe('トマト')
    cfg.registerAlias('トマト', 'トマト')
    cfg.registerAlias('', 'トマト')
    expect(Object.keys(cfg.masterDict)).toEqual(['あか'])
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.master))).toEqual({ 'あか': ['トマト', 'レタス'] })
  })

  it('品目リストから消えた品目を指す呼び名は、取込で外れる', () => {
    cfg.registerAlias('はっぱ', 'レタス')
    cfg.loadFromCSV('品目名,単位\nトマト,個\n', { mode: 'replace' })
    expect(cfg.dictionary.value['はっぱ']).toBeUndefined()
    expect(cfg.masterDict['はっぱ']).toEqual(['レタス'])   // マスター辞書は残る
  })
})
