/**
 * 品目リスト（設定）の保存と受け取り。App.vue から移した（TS-001 段階A）。
 * - ルームから届いた設定を当てる（ゲストには知らせる）・ホストに品目リストが無ければ空に揃える
 * - D1 から読んだ設定を当て、「前に受けた版」として覚える（次の保存は差分だけ・SYNC-1b）
 * - 保存の間に他の人が変えていたら、サーバーの設定にそろえて手元の変更を重ね直す
 * - 変わったら 2 秒待って D1 へ保存（すぐ保存・失効時にキューへ入れる道もある）
 */
import { useConfig, applyRemoteConfig, setConfigChangedCallback, noteConfigSplit } from './useConfig.js'
import { setConfigCallback, setResetConfigCallback } from './useSync.js'
import { saveConfigToD1, queuePendingSave, noteConfigBase, setConfigRebaseHook } from './useStore.js'
import { diffConfig, applyConfigPatch } from '../../../shared/configPatch.js'
import { isRecord } from './configShape.js'
import type { Ref } from 'vue'

export function useConfigSave({ syncActive, syncIsHost, showToast }: {
  syncActive: Readonly<Ref<boolean>>,
  syncIsHost: Readonly<Ref<boolean>>,
  showToast: (msg: string, duration?: number, type?: string) => void,
}) {
  const { clearConfig, serializeConfigData } = useConfig()

  setConfigCallback((cfg) => {
    applyRemoteConfig(cfg)
    if (syncActive.value && !syncIsHost.value) {
      showToast('品目一覧が更新されました', 3000, 'update')
    }
  })
  // ホストに品目リストが無いルームへ参加した場合はローカルを空に揃える
  setResetConfigCallback(() => clearConfig())

  function _configPayload() {
    return serializeConfigData()
  }

  // サーバーの設定を手元に当て、そこを「前に受けた版」として覚える（次の保存は差分だけ・SYNC-1b）
  function _adoptConfigFromD1(remote: unknown): void {
    const r = isRecord(remote) ? remote : {}
    noteConfigSplit(r['_split'])   // 品目ごとの行へ分けた店か（CAP-001 段2・上限の測り方）
    applyRemoteConfig(remote)
    noteConfigBase(_configPayload(), r['_version'])
  }
  // 保存の間に他の人が設定を変えていた: サーバーの重ねた設定にそろえ、送った後に手元で変えた分を重ね直す
  setConfigRebaseHook((serverCfg, version, sent) => {
    const mine = diffConfig(sent, _configPayload())
    applyRemoteConfig(serverCfg)
    noteConfigBase(_configPayload(), version)
    if (mine) {
      applyRemoteConfig(applyConfigPatch(_configPayload(), mine))
      _persistConfigToD1()
    }
    showToast('他の端末の変更も取り込みました', 2500, 'update')
  })

  let _configSaveTimer: ReturnType<typeof setTimeout> | undefined

  // 即時に現在の config を D1 へ保存（空リスト開始の確定など、デバウンスを待てない場面用）
  function _persistConfigToD1(): void {
    clearTimeout(_configSaveTimer)
    _configSaveTimer = undefined
    saveConfigToD1(_configPayload())
  }

  setConfigChangedCallback(() => {
    clearTimeout(_configSaveTimer)
    _configSaveTimer = setTimeout(() => {
      _configSaveTimer = undefined
      saveConfigToD1(_configPayload())
    }, 2000)
  })

  // 店の鍵が失効したとき: 待っている保存を送らずにキューへ入れる（App の _flushDebouncedSavesToQueue から）
  function queueConfigSave(code?: string): void {
    if (_configSaveTimer) {
      clearTimeout(_configSaveTimer)
      _configSaveTimer = undefined
      queuePendingSave('config', _configPayload(), { shopCode: code })
    }
  }

  return { _configPayload, _adoptConfigFromD1, _persistConfigToD1, queueConfigSave }
}
