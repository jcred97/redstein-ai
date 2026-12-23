import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const editor = () => screen.queryByRole('textbox', { name: 'Document content' })
const title = () => screen.getByRole('textbox', { name: 'Document title' })
const report = '# Progress report\n\n## Work completed\n\n' + 'The team completed the first review. '.repeat(20)

test('bare Canvas commands open locally without a model, preserve attachments and never toggle off', async () => {
  const { user, bridge, remount, requests, planRequests } = setupDesktop()
  bridge.listOpenAIModels.mockResolvedValue({ models: [], reasoning_efforts: {} })
  remount()
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['Notes'], 'notes.txt'))
  await screen.findByText('notes.txt')
  await user.type(composer(), 'Open a canvas')
  const open = screen.getByRole('button', { name: 'Open canvas' })
  expect(open).toHaveAttribute('title', 'Open Canvas locally without sending a message')
  await user.click(open)
  expect(editor()).toHaveValue('')
  expect(composer()).toHaveValue('')
  await user.type(editor()!, 'Preserve this draft')
  await user.type(composer(), 'Use canvas{Enter}')
  expect(editor()).toHaveValue('Preserve this draft')
  expect(screen.getByText('notes.txt')).toBeVisible()
  expect(requests).toHaveLength(0)
  expect(planRequests).toHaveLength(0)
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('an explicit request opens even a short draft and keeps unsaved edits safe', async () => {
  const { user, requests, finish } = setupDesktop()
  await user.type(composer(), 'Use canvas to write a plan{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].question).toContain('Use canvas to write a plan')
  await act(async () => finish(0, '# Plan\n\nFirst step'))
  await waitFor(() => expect(editor()).toHaveValue('First step'))
  expect(title()).toHaveValue('Plan')
  await user.type(composer(), 'Use canvas to write a letter{Enter}')
  expect(await screen.findByText(/Save or discard your Canvas edits before requesting/)).toBeVisible()
  expect(composer()).toHaveValue('Use canvas to write a letter')
  expect(editor()).toHaveValue('First step')
  expect(requests).toHaveLength(1)
})

test.each([
  ['Write a progress report', report],
  ['Write a Python script', '```python\n' + 'print(42)\n'.repeat(16) + '```'],
])('opens a finished long reply without changing the prompt or saving a document: %s', async (prompt, answer) => {
  const { user, requests, finish, bridge } = setupDesktop()
  await user.type(composer(), prompt + '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].question).toBe(prompt)
  expect(editor()).toBeNull()
  await act(async () => finish(0, answer))
  await waitFor(() => expect(editor()).toHaveValue(answer.replace(/^# Progress report\n\n/, '')))
  expect(bridge.desktopChats.createCanvasDocument).not.toHaveBeenCalled()
  expect(requests).toHaveLength(1)
})

test('an ordinary reply stays in chat and automatic opening respects edits made during generation', async () => {
  const { user, requests, finish } = setupDesktop()
  await user.type(composer(), 'Explain this report{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  await act(async () => finish(0, report))
  expect(editor()).toBeNull()
  await user.type(composer(), 'Open a canvas{Enter}')
  await user.type(composer(), 'Write a progress report{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  fireEvent.change(editor()!, { target: { value: 'My work' } })
  await act(async () => finish(1, report))
  expect(editor()).toHaveValue('My work')
})
