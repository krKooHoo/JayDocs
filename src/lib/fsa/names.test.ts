import { describe, expect, it } from 'vitest'
import { copyName } from './names'

const among = (...names: string[]) => {
  const set = new Set(names.map((n) => n.toLowerCase()))
  return (lower: string) => set.has(lower)
}

describe('복제 이름 (DESIGN §63 D1)', () => {
  it('복사본 → 복사본 2 → 복사본 3', () => {
    expect(copyName('개요.md', among())).toBe('개요 복사본.md')
    expect(copyName('개요.md', among('개요 복사본.md'))).toBe('개요 복사본 2.md')
    expect(copyName('개요.md', among('개요 복사본.md', '개요 복사본 2.md'))).toBe('개요 복사본 3.md')
  })
  it('대소문자를 가리지 않고 겹침을 본다 (Windows)', () => {
    expect(copyName('Note.md', among('note 복사본.MD'))).toBe('Note 복사본 2.md')
  })
  it('복사본을 다시 복제하면 꼬리를 떼고 다음 번호', () => {
    expect(copyName('개요 복사본.md', among('개요 복사본.md'))).toBe('개요 복사본 2.md')
    expect(copyName('개요 복사본 2.md', among('개요 복사본 2.md', '개요 복사본 3.md'))).toBe('개요 복사본 4.md')
  })
  it('확장자가 없거나 점이 여럿인 이름', () => {
    expect(copyName('README', among())).toBe('README 복사본')
    expect(copyName('data.v2.tsv', among())).toBe('data.v2 복사본.tsv')
    expect(copyName('.env', among())).toBe('.env 복사본')
  })
  it('이름 안의 "복사본" 은 꼬리가 아니면 그대로', () => {
    expect(copyName('복사본.md', among())).toBe('복사본 복사본.md')
    expect(copyName('복사본 정리.md', among())).toBe('복사본 정리 복사본.md')
  })
})
