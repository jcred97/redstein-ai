import { expect, test } from 'vitest'
import { pixelArt } from '../src/shared/pixelArt'

test('reads a rectangular emoji picture inside a reply and preserves colors and orientation', () => {
  const rows = pixelArt('A little alien 👾\r\n\r\n⬛️ 🟩 🟩 ⬛️\r\n🟩⬜⬛🟩\r\n🟩\t⬛ ⬛ 🟩\r\n\r\nDone!')
  expect(rows).toEqual([
    ['#302e39', '#48c78e', '#48c78e', '#302e39'],
    ['#48c78e', '#f4f5f7', '#302e39', '#48c78e'],
    ['#48c78e', '#302e39', '#302e39', '#48c78e'],
  ])
})

test('maps each supported square to a distinct CSS color', () => {
  const rows = pixelArt('🟥🟧🟨\n🟩🟦🟪\n🟫⬛⬜')
  const palette = new Set(rows?.flat())
  expect(palette.size).toBe(9)
  for (const color of palette) expect(color).toMatch(/^#[0-9a-f]{6}$/)
})

const grid = '⬛🟩⬛\n🟩⬛🟩\n⬛🟩⬛'

test.each([
  'A single square 🟩',
  '🟩🟩\n🟩🟩\n🟩🟩',
  '🟩🟩🟩\n🟩🟩🟩',
  grid + '\n⬛🟩',
  grid + '\n🟩❌🟩',
  grid + ' trailing text',
  grid + '\n\n' + grid,
  grid + '\ncaption\n' + grid,
])('rejects ambiguous or incomplete grids (%#)', text => {
  expect(pixelArt(text)).toBeUndefined()
})

test('limits both image dimensions', () => {
  const solid = (width: number, height: number) => Array(height).fill('🟩'.repeat(width)).join('\n')
  expect(pixelArt(solid(128, 128))).toHaveLength(128)
  expect(pixelArt(solid(129, 3))).toBeUndefined()
  expect(pixelArt(solid(3, 129))).toBeUndefined()
})
