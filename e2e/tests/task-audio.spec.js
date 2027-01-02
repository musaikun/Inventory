// 業務に付けた音声を、その場で鳴らす（UX-001・User 2027-01-02）。本番と同じ media-src の CSP をかけて確かめる
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { acceptDialogs, registerStore } from './helpers.js'

/** 1秒の無音の WAV（8kHz・8bit） */
function wav() {
  const n = 8000, b = Buffer.alloc(44 + n, 128)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(n, 24); b.writeUInt32LE(n, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40)
  return b
}

test('音声を付けて、その場で再生し、消せる', async ({ page }) => {
  const media = readFileSync(join(__dirname, '../../app/public/_headers'), 'utf8').match(/media-src[^;]*/)[0]
  acceptDialogs(page)
  await page.goto('/')
  await registerStore(page, '音声の店')
  await page.evaluate(m => { document.head.append(Object.assign(document.createElement('meta'), { httpEquiv: 'Content-Security-Policy', content: m })) }, media)
  const wf = page.locator('.wf'), voice = { name: '引き継ぎ.wav', mimeType: 'audio/wav', buffer: wav() }
  await page.getByRole('button', { name: '業務を追加', exact: true }).tap()
  await page.locator('.wk-g [data-k=task]').tap()
  await wf.locator('.wf-t').fill('朝の引き継ぎ')
  await wf.locator('.wd-g [data-k=more]').tap()
  await wf.locator('input[type=file]').setInputFiles(voice)
  await expect(wf.getByText('引き継ぎ.wav')).toBeVisible()
  await wf.getByRole('button', { name: '登録', exact: true }).tap()
  await expect(wf).toHaveCount(0)
  await page.getByRole('button', { name: /朝の引き継ぎを開く/ }).first().tap()
  await page.locator('.wp .wd-grip').tap()
  const row = page.locator('.task-files'), audio = row.locator('audio')
  await row.getByRole('button', { name: /^引き継ぎ\.wav ·/ }).tap()
  await expect.poll(() => audio.evaluate(a => [a.error?.code ?? 0, Math.round(a.duration)])).toEqual([0, 1])
  await expect(row.getByRole('alert')).toHaveCount(0)
  await row.getByRole('button', { name: /^引き継ぎ\.wav ·/ }).tap()
  await expect(audio).toHaveCount(0)
  await row.getByRole('button', { name: '引き継ぎ.wavを削除' }).tap()
  await page.getByRole('button', { name: '削除', exact: true }).last().tap()
  await expect(row.getByText('引き継ぎ.wav')).toHaveCount(0)
})
