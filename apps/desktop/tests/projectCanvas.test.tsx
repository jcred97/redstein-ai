import { act, renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import { useProjectCanvas } from '../src/canvas/useProjectCanvas'

test('a generated draft separates the title for export while preserving Markdown indentation', () => {
  const { result } = renderHook(useProjectCanvas)
  const title = '🎨'.repeat(100)
  act(() => result.current.openDocument('a', `\r\n# ${title}X\r\n\r\n    code\n`))
  expect(result.current.panels.a).toMatchObject({
    visible: true, dirty: true, seed: { title, content: '    code\n' },
  })
})

test('a delayed response respects new edits and simultaneous drafts in each project', () => {
  const { result } = renderHook(useProjectCanvas)
  const { openDocument } = result.current
  act(() => result.current.open('a'))
  act(() => result.current.panels.a.onDirtyChange(true))
  act(() => {
    openDocument('a', '# Later\nBody')
    openDocument('b', '## No title')
    openDocument('b', '# Concurrent\nBody')
    openDocument('c', '  ')
  })
  expect(result.current.panels.a.seed).toBeUndefined()
  expect(result.current.panels.b.seed).toMatchObject({ title: 'Untitled', content: '## No title' })
  expect(result.current.panels.c).toBeUndefined()
  act(() => result.current.panels.a.onDirtyChange(false))
  act(() => openDocument('a', '# Ready\nBody'))
  expect(result.current.panels.a.seed).toMatchObject({ title: 'Ready', content: 'Body' })
})
