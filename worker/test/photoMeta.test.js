// 写真の付加情報を取り除く（shared/photoMeta.ts）。画像は 16×8 の赤。機種名 SECRETCAM と北緯35度39分を入れてある
import { describe, it, expect } from 'vitest'
import { stripPhotoMeta, isPhotoName } from '../../shared/photoMeta.js'

const FX = {
  jpg: '/9j/4AAQSkZJRgABAQAAAQABAAD/4QB2RXhpZgAATU0AKgAAAAgAAwEPAAIAAAAKAAAAMgESAAMAAAABAAYAAIglAAQAAAABAAAAPAAAAABTRUNSRVRDQU0AAAIAAQACAAAAAk4AAAAAAgAFAAAAAwAAAFYAAAAjAAAAAQAAACcAAAABAAAAAAAAAAH//gALU0VDUkVUQ09N/9sAQwAbEhQXFBEbFxYXHhwbIChCKyglJShROj0wQmBVZWRfVV1baniZgWpxkHNbXYW1hpCeo6utq2eAvMm6pseZqKuk/9sAQwEcHh4oIyhOKytOpG5dbqSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSk/8AAEQgACAAQAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8AoUUUVxn0h//Z',
  png: 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAIAAAB/FOjAAAAAC3RFWHRrAFNFQ1JFVFRYVCZzlmwAAABuZVhJZk1NACoAAAAIAAMBDwACAAAACgAAADIBEgADAAAAAQAGAACIJQAEAAAAAQAAADwAAAAAU0VDUkVUQ0FNAAACAAEAAgAAAAJOAAAAAAIABQAAAAMAAABWAAAAIwAAAAEAAAAnAAAAAQAAAAAAAAABLyJuGwAAABRJREFUeJxj/M9AGmAiUf2oBqIAAJNQAQ/5cRcVAAAAAElFTkSuQmCC',
  webp: 'UklGRsQAAABXRUJQVlA4WAoAAAAIAAAADwAABwAAVlA4IDAAAADQAQCdASoQAAgAAUAmJaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAABFWElGbgAAAE1NACoAAAAIAAMBDwACAAAACgAAADIBEgADAAAAAQAGAACIJQAEAAAAAQAAADwAAAAAU0VDUkVUQ0FNAAACAAEAAgAAAAJOAAAAAAIABQAAAAMAAABWAAAAIwAAAAEAAAAnAAAAAQAAAAAAAAAB',
  heic: 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAcdtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAADRpbG9jAAAAAERAAAIAAQAAAAAB6wABAAAAAAAAACcAAgAAAAACEgABAAAAAAAAAHgAAAA4aWluZgAAAAAAAgAAABVpbmZlAgAAAAABAABodmMxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAAA5waXRtAAAAAAABAAABBmlwcnAAAADlaXBjbwAAAHVodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQApQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbqrprm4CGgwIAAAAyAAAADAIRiAAEABkQBwXPBiQAAABNjb2xybmNseAABAA0ABoAAAAAUaXNwZQAAAAAAAABAAAAAQAAAAChjbGFwAAAAEAAAAAEAAAAIAAAAAf///9AAAAAC////yAAAAAIAAAAQcGl4aQAAAAADCAgIAAAACWlyb3QDAAAAGWlwbWEAAAAAAAAAAQABBoECAwWEhgAAABppcmVmAAAAAAAAAA5jZHNjAAIAAQABAAAAp21kYXQAAAAjKAGvBBITjOD46cJoP91R/FqVtJ7yftCrK+NJn3exGJKp/6AAAAAGRXhpZgAATU0AKgAAAAgAAwEPAAIAAAAKAAAAMgESAAMAAAABAAYAAIglAAQAAAABAAAAPAAAAABTRUNSRVRDQU0AAAIAAQACAAAAAk4AAAAAAgAFAAAAAwAAAFYAAAAjAAAAAQAAACcAAAABAAAAAAAAAAE=',
}
const load = k => new Uint8Array(Buffer.from(FX[k], 'base64'))
const text = b => Buffer.from(b).toString('latin1')
const GPS = '\0\0\0\x23\0\0\0\x01\0\0\0\x27\0\0\0\x01'   // 35/1, 39/1

describe('写真の付加情報', () => {
  it.each(Object.keys(FX))('%s: 位置情報・機種名・文字が消える', k => {
    expect(text(load(k))).toContain('SECRET')
    expect(text(load(k))).toContain(GPS)
    const out = stripPhotoMeta(load(k))
    expect(text(out)).not.toContain('SECRET')
    expect(text(out)).not.toContain(GPS)
    expect(stripPhotoMeta(out)).toEqual(out)   // もう一度通しても変わらない（端末と Worker の両方で通る）
  })
  it('JPEG の向きは残し、画像の後ろに付いた2枚目は捨てる', () => {
    const one = stripPhotoMeta(load('jpg'))
    expect(text(one)).toContain('Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06')
    expect(stripPhotoMeta(new Uint8Array([...load('jpg'), ...load('jpg')]))).toEqual(one)
  })
  it('HEIC は長さを変えない（中の位置がずれない）', () => {
    expect(stripPhotoMeta(load('heic'))).toHaveLength(load('heic').length)
  })
  it('写真として読めないもの・途中で切れたものは null', () => {
    expect(stripPhotoMeta(new TextEncoder().encode('内容'))).toBeNull()
    expect(stripPhotoMeta(new Uint8Array())).toBeNull()
    for (const k of Object.keys(FX)) expect(stripPhotoMeta(load(k).slice(0, 60)), k).toBeNull()
  })
  it('写真の名前だけを対象にする', () => {
    expect(['a.JPG', 'b.heic', 'c.pdf', 'd.docx'].map(isPhotoName)).toEqual([true, true, false, false])
  })
})
