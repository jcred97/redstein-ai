import { afterEach, expect, test, vi } from 'vitest'
import { exportChat, replyBlocks } from '../src/components/chat/exportChat'
import { formatChatTime } from '../src/components/chat/chatTime'

const chat = { id: '42', title: 'Notes: trip / ideas?' }
const turn = {
  id: '1', question: 'private question', reply: '### Answer\n\n**Yes**',
  questionAt: '2026-12-16T02:30:00Z', replyAt: '2026-12-16T02:31:00Z',
  attachments: [{ name: 'trip.pdf', size: 15, mime: 'application/pdf', data: 'secret bytes' }],
}

function setup() {
  const load = vi.fn().mockResolvedValue({ exchanges: [turn, { id: '2', question: 'Next', reply: '' }] })
  vi.stubGlobal('desktopChats', { load })
  const createObjectURL = vi.fn().mockReturnValue('blob:export')
  vi.stubGlobal('URL', class extends URL { static createObjectURL = createObjectURL })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const read = () => new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(createObjectURL.mock.calls[0][0])
  })
  return { load, click, read }
}

afterEach(() => { vi.restoreAllMocks() })

test('exports all saved messages in order with local times, file names and safe filenames', async () => {
  const { load, click, read } = setup()
  await exportChat({ chat }, 'md')
  expect(load).toHaveBeenCalledWith('42')
  expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('Redstein - Notes- trip - ideas-.md')
  expect(await read()).toBe([
    '# ' + chat.title, '## You · ' + formatChatTime(turn.questionAt), turn.question, 'Attachments: trip.pdf',
    '## Redstein · ' + formatChatTime(turn.replyAt), turn.reply, '## You', 'Next\n',
  ].join('\n\n'))
})

test('reply-only download excludes questions, filenames and other chat data', async () => {
  const { load, read } = setup()
  const reply = 'Pay ~~₱900~~ ₱700[^Fee].\n\n[^Fee]: Includes tax.'
  await exportChat({ reply: { ...turn, reply } }, 'md')
  expect(load).not.toHaveBeenCalled()
  expect(await read()).toBe('# Redstein reply\n\n## Redstein · ' + formatChatTime(turn.replyAt) + '\n\n' + reply + '\n')
})

test('missing and empty records do not create files', async () => {
  const { load, click } = setup()
  load.mockResolvedValueOnce({ error: 'Missing' }).mockResolvedValueOnce({ exchanges: [] })
  await expect(exportChat({ chat }, 'md')).rejects.toThrow('Missing')
  await expect(exportChat({ chat }, 'md')).rejects.toThrow('no saved messages')
  expect(click).not.toHaveBeenCalled()
})

test('printable blocks retain links, task state, table cells and literal code', () => {
  expect(replyBlocks([
    '## **Trip**', '> [Source](https://example.org)', '- [x] Book\n- [ ] Go',
    '| Item | Price |\n| --- | --- |\n| Hotel | ₱500 |\n| Unknown |',
    '~~~js\n  const a = 2 * 3\n~~~',
  ].join('\n\n'))).toEqual([
    { kind: 'heading', text: 'Trip' }, { kind: 'quote', text: 'Source (https://example.org)' },
    { kind: 'paragraph', text: '• [x] Book\n• [ ] Go' },
    { kind: 'table', rows: [['Item', 'Price'], ['Hotel', '₱500'], ['Unknown', '']] },
    { kind: 'code', text: '  const a = 2 * 3' },
  ])
})

test('nested quotes keep the same formatted cells and notes as ordinary tables', () => {
  const table = '| Item | Price |\n| --- | --- |\n| Tea | ~~60~~ 50[^fee] |\n| Coffee |'
  const quoted = table.split('\n').map(row => '> > ' + row).join('\n')
  const note = '\n\n[^fee]: Includes tax.'
  const [plain, ...notes] = replyBlocks(table + note)
  expect(replyBlocks('> Menu\n>\n> Today\n>\n' + quoted + '\n>\n> End' + note)).toEqual([
    { kind: 'quote', text: 'Menu\nToday' },
    { ...plain, quoted: true },
    { kind: 'quote', text: 'End' },
    ...notes,
  ])
})

test('tables in quoted list items keep readable row and cell separators', () => {
  expect(replyBlocks('> - | Item | Price |\n>   | --- | --- |\n>   | Tea | 50 |')).toEqual([
    { kind: 'quote', text: '• Item | Price\nTea | 50' },
  ])
})

test('only deleted text is struck in formatted lists and table cells', () => {
  expect(replyBlocks([
    '- [x] ~~Book **hotel**~~ Reserve hostel\n- Pack',
    '| Item | Price |\n| --- | --- |\n| Room | ~~₱900~~ ₱700[^fee] |',
    '[^fee]: Includes tax.',
  ].join('\n\n'))).toEqual([
    { kind: 'paragraph', text: [
      { text: '• [x] ' }, { text: 'Book hotel', strike: true }, { text: ' Reserve hostel\n• Pack' },
    ] },
    { kind: 'table', rows: [
      ['Item', 'Price'],
      ['Room', [{ text: '₱900', strike: true }, { text: ' ₱700[1]' }]],
    ] },
    { kind: 'heading', text: 'Notes' },
    { kind: 'paragraph', text: '[1] Includes tax.' },
  ])
})

test('each reply numbers notes by first use and retains unused definitions', () => {
  expect(replyBlocks([
    'Price[^Fee], date[^day], total[^fee].',
    '[^day]: Monday.',
    '[^fee]: Includes tax.\n\n    No deposit.',
    '[^extra]: Keep this too.',
  ].join('\n\n'))).toEqual([
    { kind: 'paragraph', text: 'Price[1], date[2], total[1].' },
    { kind: 'heading', text: 'Notes' },
    { kind: 'paragraph', text: '[1] Includes tax.\nNo deposit.' },
    { kind: 'paragraph', text: '[2] Monday.' },
    { kind: 'paragraph', text: '[3] Keep this too.' },
  ])
  expect(replyBlocks('Date[^day]\n\n[^day]: Tuesday.')).toEqual([
    { kind: 'paragraph', text: 'Date[1]' },
    { kind: 'heading', text: 'Notes' },
    { kind: 'paragraph', text: '[1] Tuesday.' },
  ])
})

test('corrections stay separate in a quote and its nested note', () => {
  expect(replyBlocks('> ~~500~~ 300 and ~~200~~ 100[^a]\n>\n> [^a]: ~~Estimate~~ Actual')).toEqual([
    { kind: 'quote', text: [
      { text: '500', strike: true }, { text: ' 300 and ' }, { text: '200', strike: true }, { text: ' 100[1]' },
    ] },
    { kind: 'heading', text: 'Notes' },
    { kind: 'paragraph', text: [{ text: '[1] ' }, { text: 'Estimate', strike: true }, { text: ' Actual' }] },
  ])
})

test('single tildes, unresolved references and code stay literal', () => {
  expect(replyBlocks('~keep~ [^missing] `~~old~~[^id]`\n\n~~~\n~~old~~\n[^id]: example\n~~~')).toEqual([
    { kind: 'paragraph', text: '~keep~ [^missing] ~~old~~[^id]' },
    { kind: 'code', text: '~~old~~\n[^id]: example' },
  ])
})
