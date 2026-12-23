import { expect, test } from 'vitest'
import { canvasIntent, shouldOpenCanvas } from '../src/chat/session/canvasIntent'

test.each([
  'open a canvas', 'use canvas', 'Open Canvas!', '  Please, open a new canvas. ',
  'Could you please open Canvas?', 'Open a blank canvas, please!', 'USE   CANVAS',
])('recognizes a local Canvas command: %s', question => {
  expect(canvasIntent(question)).toBe('open')
})

test.each([
  'Use canvas to write a JavaScript function', 'Write a JavaScript function in Canvas',
  'Use canvas to write a plan', 'Open a canvas and draft a business proposal.',
  'Please use Canvas: outline our trip', 'In Canvas, write a letter.',
  'Can you write an essay in canvas?', 'Put this into a new canvas, please.',
  'Draft the report using Canvas', 'Write a story. Use Canvas!', 'Build a game and use canvas.',
])('recognizes a Canvas drafting request: %s', question => {
  expect(canvasIntent(question)).toBe('draft')
})

test.each([
  '', 'What is Canvas?', 'How do I open Canvas?', 'Can you explain how to use Canvas?',
  'I normally use canvas.', 'Use canvas.getContext("2d")', 'Use canvas to draw a circle in JavaScript',
  'Use HTML canvas to draw a chart', 'Use Canvas to render a scene', 'Create a game using HTML5 canvas',
  'Write HTML canvas code', 'Show me an HTML canvas', 'Why should I use canvas?',
  'Open a canvas in Photoshop', 'Do not use Canvas', 'Write a story without Canvas',
])('leaves ordinary messages in chat: %s', question => {
  expect(canvasIntent(question)).toBeNull()
})

const report = '# Proposal\n\n## Background\n\n' + 'A'.repeat(600)
const script = (count: number) => ['```python', ...Array(count).fill('print(42)'), '```'].join('\n')

test('opens substantial structured writing requested as a document', () => {
  expect(shouldOpenCanvas('Write a business proposal', report)).toBe(true)
  expect(shouldOpenCanvas('Could you create a detailed report?', report)).toBe(true)
  expect(shouldOpenCanvas('Write a short note', report.slice(0, 599))).toBe(false)
  expect(shouldOpenCanvas('Write a report', 'A'.repeat(700))).toBe(false)
})

test('opens one substantial code block, ignoring blank lines, short snippets and unfinished fences', () => {
  expect(shouldOpenCanvas('Write a Python script', script(12))).toBe(true)
  expect(shouldOpenCanvas('Write a Python script', script(11) + '\n' + script(11))).toBe(false)
  expect(shouldOpenCanvas('Write a Python script', script(11).replace('print', '\n\nprint'))).toBe(false)
  expect(shouldOpenCanvas('Write a Python script', script(12).slice(0, -3))).toBe(false)
})

test.each([
  'What is a business proposal?', 'Explain this program', 'Write an explanation',
  'Create a list of ideas', 'Write a report without Canvas', 'Write a short snippet',
])('does not open Canvas for ordinary answers or opt-outs: %s', question => {
  expect(shouldOpenCanvas(question, report)).toBe(false)
  expect(shouldOpenCanvas(question, script(14))).toBe(false)
})
