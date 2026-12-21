import { describe, it, expect } from 'vitest'
import { errorText } from './errorText.js'

describe('errorText', () => {
  it('Error の文面を返す', () => expect(errorText(new Error('だめ'), '既定')).toBe('だめ'))
  it('message を持つ値も読む', () => expect(errorText({ message: 'x' }, '既定')).toBe('x'))
  it('空・文字でない・値でないときは既定', () => {
    expect(errorText(new Error(''), '既定')).toBe('既定')
    expect(errorText({ message: 3 }, '既定')).toBe('既定')
    expect(errorText(null, '既定')).toBe('既定')
    expect(errorText('文字', '既定')).toBe('既定')
  })
})
