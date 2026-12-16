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
  await exportChat({ reply: turn }, 'md')
  expect(load).not.toHaveBeenCalled()
  expect(await read()).toBe('# Redstein reply\n\n## Redstein · ' + formatChatTime(turn.replyAt) + '\n\n' + turn.reply + '\n')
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
