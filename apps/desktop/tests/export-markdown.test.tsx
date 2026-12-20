import { render } from '@testing-library/react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { afterEach, expect, test, vi } from 'vitest'
import { exportChat } from '../src/chat/history/exportChat'

const first = '[A][source] here[^1].\n\n[source]: https://example.org/a\n\n[^1]: Alpha'
const second = '[B][source] here[^1] and again[^1].\n\n[source]: https://example.org/b\n\n[^1]: Beta'

afterEach(() => { vi.restoreAllMocks() })

async function downloadChat(replies: string[], question = 'Question', title = 'Sources') {
  const exchanges = replies.map((reply, index) => ({ id: String(index), question, reply }))
  vi.stubGlobal('desktopChats', { load: async () => ({ exchanges }) })
  const createObjectURL = vi.fn().mockReturnValue('blob:chat')
  vi.stubGlobal('URL', class extends URL { static createObjectURL = createObjectURL })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await exportChat({ chat: { id: 'sources', title } }, 'md')
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(createObjectURL.mock.calls[0][0])
  })
}

function renderMarkdown(text: string) {
  return render(<Markdown skipHtml remarkPlugins={[[remarkGfm, { singleTilde: false }]]}>{text}</Markdown>)
}

test.each(['~~~js\nlet x = 1', '````js\nlet x = 1\n```'])(
  'an unfinished fence in %s ends before the next message', async reply => {
    const text = await downloadChat([reply, first])
    const { getAllByRole, getByRole, container } = renderMarkdown(text)
    expect(getAllByRole('heading', { name: 'You' })).toHaveLength(2)
    expect(getAllByRole('heading', { name: 'Redstein' })).toHaveLength(2)
    expect(container.querySelector('code')?.textContent).toBe(reply.slice(reply.indexOf('\n') + 1) + '\n')
    expect(getByRole('link', { name: 'A' })).toHaveAttribute('href', 'https://example.org/a')
  },
)

test('closed fences and the last message keep their original Markdown', async () => {
  const closed = '~~~js\nlet x = 1\n~~~~'
  const last = '~~~js\nlet x = 2'
  const text = await downloadChat([closed, last])
  expect(text).toContain(closed + '\n\n## You')
  expect(text.endsWith(last + '\n')).toBe(true)
})

test('whole-chat Markdown resolves a shared link label to the source in each reply', async () => {
  const { getByRole } = renderMarkdown(await downloadChat([first, second]))
  expect(getByRole('link', { name: 'A' })).toHaveAttribute('href', 'https://example.org/a')
  expect(getByRole('link', { name: 'B' })).toHaveAttribute('href', 'https://example.org/b')
})

test('whole-chat Markdown shares repeated footnotes only within their own reply', async () => {
  const { container } = renderMarkdown(await downloadChat([first, second]))
  const refs = container.querySelectorAll<HTMLAnchorElement>('a[data-footnote-ref]')
  const notes = Array.from(refs, ref => document.getElementById(ref.hash.slice(1)))
  expect(notes).toHaveLength(3)
  expect(notes[0]).toHaveTextContent('Alpha')
  expect(notes[1]).toHaveTextContent('Beta')
  expect(notes[1]).not.toBe(notes[0])
  expect(notes[2]).toBe(notes[1])
})

test('whole-chat Markdown preserves the source of replies with unique labels', async () => {
  const guide = '[Guide][Travel Site] here[^fee].\n\n[Travel Site]: https://example.org/b "Guide"\n\n[^fee]: Tax'
  const text = await downloadChat([first, guide])
  expect(text).toContain(first)
  expect(text).toContain(guide)
})

test('shortcut links, collapsed links and images keep their captions and local destinations', async () => {
  const reply = '[Source] [source][] [![Map][SOURCE]][source]\n\n[Source]: https://example.org/map "Map"'
  const { getByRole } = renderMarkdown(await downloadChat([first, reply]))
  for (const name of ['Source', 'source', 'Map']) {
    expect(getByRole('link', { name })).toHaveAttribute('href', 'https://example.org/map')
  }
  expect(getByRole('img', { name: 'Map' })).toHaveAttribute('src', 'https://example.org/map')
})

test('undefined references in the title and question cannot borrow a reply definition', async () => {
  const title = 'About [source]'
  const question = 'Explain [source], [^1], [ref-1] and [^ref-2].'
  const { getByRole, getByText } = renderMarkdown(await downloadChat([first], question, title))
  expect(getByRole('heading', { level: 1 })).toHaveTextContent(title)
  expect(getByText(question)).toBeInTheDocument()
  expect(getByRole('link', { name: 'A' })).toHaveAttribute('href', 'https://example.org/a')
})

test('adjacent undefined labels stay literal when Markdown can pair them in different ways', async () => {
  const literal = '[A][B][C][D]'
  const definitions = '[B]: /b\n[C]: /c\n[D]: /d'
  const { getByText, queryByRole } = renderMarkdown(await downloadChat([literal, definitions]))
  expect(queryByRole('link')).toBeNull()
  expect(getByText(literal)).toBeInTheDocument()
})

test('renaming escaped labels in notes leaves literal examples and link titles untouched', async () => {
  const example = '`[A][ref\\]:id]`\n\n~~~md\n[ref\\]:id]: /sample\n~~~'
  const reply = (caption: string) => [
    'Source[^a]', example, '[^a]: [' + caption + '][Ref\\]:id]',
    '[ref\\]:id]: https://example.org/' + caption + ' "Read me"',
  ].join('\n\n')
  const text = await downloadChat([reply('one'), reply('two')])
  expect(text.split(example)).toHaveLength(3)
  const { getByRole } = renderMarkdown(text)
  for (const name of ['one', 'two']) {
    const link = getByRole('link', { name })
    expect(link).toHaveAttribute('href', 'https://example.org/' + name)
    expect(link).toHaveAttribute('title', 'Read me')
  }
})
