import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

type Desktop = ReturnType<typeof setupDesktop>

function button(name: string | RegExp) {
  return screen.getByRole('button', { name })
}

async function choose({ user }: Desktop, trigger: RegExp, option: string) {
  await user.click(await screen.findByRole('button', { name: trigger }))
  await user.click(button(option))
}

async function send(desktop: Desktop, question: string) {
  const index = desktop.requests.length
  await desktop.user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), question)
  await desktop.user.click(button('Send message'))
  await waitFor(() => expect(desktop.requests).toHaveLength(index + 1))
  return index
}

async function complete(desktop: Desktop, index: number) {
  await act(async () => desktop.finish(index, 'OK'))
  await screen.findByRole('button', { name: 'Send message' })
  await waitFor(() => expect(screen.getByRole('textbox')).not.toHaveAttribute('readonly'))
}

test('offers available models and locks both selectors during a reply', async () => {
  const desktop = setupDesktop()
  const { user, requests } = desktop
  await user.click(await screen.findByRole('button', { name: 'Select model, current model GPT-6.2 Sol' }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeInTheDocument()
  expect(menu.getByRole('button', { name: 'GPT-6 Luna', pressed: false })).toBeInTheDocument()
  expect(menu.queryByRole('button', { name: /Default/ })).toBeNull()
  await user.click(menu.getByRole('button', { name: 'GPT-6.2 Astra' }))
  const index = await send(desktop, 'Hello')
  expect(requests[index]).toMatchObject({ model: 'gpt-6.2-astra', effort: 'medium' })
  expect(button(/current model GPT-6.2 Astra/)).toBeDisabled()
  expect(button('Intelligence level, Medium')).toBeDisabled()
  await complete(desktop, index)
  expect(screen.queryByRole('note')).toBeNull()
})

test('model search filters display names without changing the selection and clears after picking', async () => {
  const { user } = setupDesktop()
  await user.click(await screen.findByRole('button', { name: 'Select model, current model GPT-6.2 Sol' }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  const search = menu.getByRole('searchbox', { name: 'Search models' })
  await user.type(search, '6.2 aStRa')
  expect(menu.getByRole('button', { name: 'GPT-6.2 Astra', pressed: false })).toBeInTheDocument()
  expect(menu.queryByRole('button', { name: 'GPT-6.2 Sol' })).toBeNull()
  expect(menu.queryByRole('button', { name: 'GPT-6 Luna' })).toBeNull()
  expect(button('Select model, current model GPT-6.2 Sol')).toBeInTheDocument()

  await user.click(menu.getByRole('button', { name: 'GPT-6.2 Astra' }))
  await user.click(button('Select model, current model GPT-6.2 Astra'))
  expect(menu.getByRole('searchbox', { name: 'Search models' })).toHaveValue('')
  expect(menu.getByRole('button', { name: 'GPT-6.2 Astra', pressed: true })).toBeInTheDocument()
  expect(menu.getByRole('button', { name: 'GPT-6 Luna' })).toBeInTheDocument()
})

test('keyboard model selection never submits the chat draft', async () => {
  const { user, requests } = setupDesktop()
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(draft, 'Keep this draft')
  await user.click(await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ }))
  await user.type(screen.getByRole('searchbox', { name: 'Search models' }), 'gpt-6.2{Enter}{ArrowDown}{ArrowDown}')
  expect(button('GPT-6.2 Astra')).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(button(/current model GPT-6.2 Astra/)).toBeInTheDocument()
  expect(draft).toHaveValue('Keep this draft')
  expect(requests).toHaveLength(0)
})

test('clearing an unmatched model search restores the options and original selection', async () => {
  const { user } = setupDesktop()
  await user.click(await screen.findByRole('button', { name: 'Select model, current model GPT-6.2 Sol' }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await user.type(menu.getByRole('searchbox', { name: 'Search models' }), 'missing')
  expect(menu.getByText(/No matching models/)).toBeInTheDocument()
  expect(menu.queryByRole('button', { name: /^GPT-/ })).toBeNull()
  await user.click(menu.getByRole('button', { name: 'Clear search' }))
  expect(menu.getByRole('searchbox', { name: 'Search models' })).toHaveValue('')
  expect(menu.queryByText(/No matching models/)).toBeNull()
  expect(menu.getAllByRole('button', { name: /^GPT-/ })).toHaveLength(3)
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeInTheDocument()
})

test('reopening a draft restores its model and intelligence without changing new chat defaults', async () => {
  const desktop = setupDesktop()
  const { user, requests } = desktop
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Sample')
  await choose(desktop, /^Select model/, 'GPT-6 Luna')
  await choose(desktop, /^Intelligence level, Medium$/, 'None')
  await user.click(button('New chat'))
  expect(button(/current model GPT-6.2 Sol/)).toBeInTheDocument()
  expect(button('Intelligence level, Medium')).toBeInTheDocument()

  await user.click(button('Draft · Sample'))
  expect(button(/current model GPT-6 Luna/)).toBeInTheDocument()
  expect(button('Intelligence level, None')).toBeInTheDocument()
  expect(requests).toHaveLength(0)
  await user.click(button('Send message'))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toMatchObject({ question: 'Sample', model: 'gpt-6-luna', effort: 'none' })
})

test('a draft keeps its initial API model when another chat changes the default', async () => {
  const desktop = setupDesktop()
  const { user, requests } = desktop
  await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Untouched choice')
  await user.click(button('New chat'))
  await choose(desktop, /^Select model/, 'GPT-6.2 Astra')
  await complete(desktop, await send(desktop, 'Different choice'))
  await user.click(button('Draft · Untouched choice'))
  expect(button(/current model GPT-6.2 Sol/)).toBeVisible()
  await user.click(button('Send message'))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1]).toMatchObject({ question: 'Untouched choice', model: 'gpt-6.2-sol' })
})

test('changing only the intelligence level keeps the draft on its model after another chat sends', async () => {
  const desktop = setupDesktop()
  const { user, requests } = desktop
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Review')
  await choose(desktop, /^Intelligence level, Medium$/, 'High')
  await user.click(button('New chat'))
  await choose(desktop, /^Select model/, 'GPT-6.2 Astra')
  await complete(desktop, await send(desktop, 'Other topic'))

  await user.click(button('Draft · Review'))
  await user.click(button('Send message'))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1]).toMatchObject({ question: 'Review', model: 'gpt-6.2-sol', effort: 'high' })
})

test.each(['with', 'without'])('a separate draft keeps its model and intelligence %s Retry on an earlier question', async mode => {
  const desktop = setupDesktop()
  const { user, requests } = desktop
  const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
  desktop.chats.set('original', {
    id: 'original', title: 'Original chat',
    exchanges: [{ id: 'earlier', question: 'Earlier question', reply: '', model: 'gpt-6.2-sol' }],
  })
  desktop.remount()
  await user.click(await screen.findByRole('button', { name: 'Original chat' }))
  await screen.findByText('Earlier question')
  await user.type(composer(), 'Separate followup')
  await choose(desktop, /^Intelligence level, Medium$/, 'High')
  if (mode === 'with') {
    await user.click(button('Retry'))
    await waitFor(() => expect(requests).toHaveLength(1))
    expect(requests[0]).toMatchObject({ chatId: 'original', id: 'earlier', question: 'Earlier question' })
    await complete(desktop, 0)
  }

  await user.click(button('New chat'))
  await choose(desktop, /^Select model/, 'GPT-6 Luna')
  const second = await send(desktop, 'Second')
  expect(requests[second]).toMatchObject({ model: 'gpt-6-luna', effort: 'medium' })
  await complete(desktop, second)

  await user.click(button('Original chat'))
  await waitFor(() => expect(composer()).toHaveValue('Separate followup'))
  expect(button(/current model GPT-6.2 Sol/)).toBeVisible()
  expect(button('Intelligence level, High')).toBeVisible()
  await user.click(button('Send message'))
  await waitFor(() => expect(requests).toHaveLength(second + 2))
  expect(requests[second + 1]).toMatchObject({
    chatId: 'original', question: 'Separate followup', model: 'gpt-6.2-sol', effort: 'high',
  })
  expect(requests[second + 1].id).not.toBe('earlier')
  await complete(desktop, second + 1)
})

test('a draft whose model became unavailable requires a new selection before sending', async () => {
  const desktop = setupDesktop()
  const { user, bridge, requests } = desktop
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Review')
  await choose(desktop, /^Select model/, 'GPT-6 Luna')
  await user.click(button('New chat'))
  bridge.listOpenAIModels.mockResolvedValueOnce({
    models: ['gpt-6.2-sol'], reasoning_efforts: { 'gpt-6.2-sol': ['low', 'medium'] },
  })
  await choose(desktop, /^Select model/, 'Refresh')
  await waitFor(() => expect(screen.queryByRole('button', { name: 'GPT-6 Luna' })).toBeNull())

  await user.click(button('Draft · Review'))
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Review')
  expect(button('Select model')).toBeEnabled()
  expect(button('Send message')).toBeDisabled()
  expect(requests).toHaveLength(0)
  await choose(desktop, /^Select model/, 'GPT-6.2 Sol')
  expect(button('Send message')).toBeEnabled()
})

test('returning to a draft keeps its model and falls back if the intelligence level is unavailable', async () => {
  const desktop = setupDesktop()
  const { user, bridge, requests } = desktop
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Compare')
  await choose(desktop, /^Select model/, 'GPT-6 Luna')
  await choose(desktop, /^Intelligence level, Medium$/, 'None')
  await user.click(button('My desk'))
  bridge.listOpenAIModels.mockResolvedValueOnce({
    models: ['gpt-6.2-sol', 'gpt-6-luna'],
    reasoning_efforts: { 'gpt-6.2-sol': ['medium'], 'gpt-6-luna': ['low', 'medium'] },
  })
  await user.click(button('Ask Redstein'))
  expect(button('Intelligence level, None')).toBeVisible()
  await choose(desktop, /^Select model/, 'Refresh')
  expect(await screen.findByRole('button', { name: 'Intelligence level, Medium' })).toBeVisible()
  expect(button(/current model GPT-6 Luna/)).toBeVisible()
  await user.click(button('GPT-6 Luna'))
  await user.click(button('Send message'))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toMatchObject({ question: 'Compare', model: 'gpt-6-luna', effort: 'medium' })
})

test('restores the last sent model and remembers effort separately for each model', async () => {
  const desktop = setupDesktop()
  const { user, requests, remount } = desktop
  await choose(desktop, /^Intelligence level, Medium$/, 'High')
  const first = await send(desktop, 'First')
  expect(requests[first]).toMatchObject({ model: 'gpt-6.2-sol', effort: 'high' })
  await complete(desktop, first)

  await choose(desktop, /^Select model/, 'GPT-6 Luna')
  await choose(desktop, /^Intelligence level, Medium$/, 'None')
  const second = await send(desktop, 'Second')
  expect(requests[second]).toMatchObject({ model: 'gpt-6-luna', effort: 'none' })
  await complete(desktop, second)
  await choose(desktop, /^Select model/, 'GPT-6.2 Astra')
  remount()
  await screen.findByRole('button', { name: 'Select model, current model GPT-6 Luna' })
  expect(button('Intelligence level, None')).toBeInTheDocument()
  await choose(desktop, /^Select model/, 'GPT-6.2 Sol')
  await user.click(button('Intelligence level, High'))
  const menu = within(screen.getByRole('group', { name: 'Intelligence level' }))
  expect(menu.getByRole('button', { name: 'High', pressed: true })).toBeInTheDocument()
  expect(menu.queryByRole('button', { name: 'None' })).toBeNull()
})

test('restores GPT-6.3 Astra effort and falls back when refresh removes the saved level', async () => {
  const desktop = setupDesktop()
  const { user, bridge, requests } = desktop
  const model = 'gpt-6.3-astra'
  await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })
  bridge.listOpenAIModels.mockResolvedValue({
    models: [model],
    reasoning_efforts: { [model]: ['low', 'medium', 'high', 'xhigh', 'max'] },
  })
  await choose(desktop, /^Select model/, 'Refresh')
  await user.click(await screen.findByRole('button', { name: 'GPT-6.3 Astra' }))
  await user.click(button('Intelligence level, Medium'))
  const menu = within(screen.getByRole('group', { name: 'Intelligence level' }))
  expect(menu.getAllByRole('button')).toHaveLength(5)
  for (const name of ['Low', 'Medium', 'High', 'Extra High', 'Max']) {
    expect(menu.getByRole('button', { name })).toBeInTheDocument()
  }
  await user.click(menu.getByRole('button', { name: 'Max' }))
  const first = await send(desktop, 'First')
  expect(requests[first]).toMatchObject({ model, effort: 'max' })
  await complete(desktop, first)

  desktop.remount()
  await screen.findByRole('button', { name: 'Intelligence level, Max' })
  bridge.listOpenAIModels.mockResolvedValue({ models: [model], reasoning_efforts: { [model]: ['low', 'medium'] } })
  await choose(desktop, /^Select model/, 'Refresh')
  await screen.findByRole('button', { name: 'Intelligence level, Medium' })
  await user.click(button('GPT-6.3 Astra'))
  const second = await send(desktop, 'Second')
  expect(requests[second]).toMatchObject({ model, effort: 'medium' })
  await complete(desktop, second)
})

test('shows one notice for a sent model switch and restores it from chat history', async () => {
  const desktop = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })
  await complete(desktop, await send(desktop, 'Original topic'))
  await choose(desktop, /^Intelligence level,/, 'High')
  await complete(desktop, await send(desktop, 'Same model'))
  await choose(desktop, /^Select model/, 'GPT-6 Luna')
  expect(screen.queryByRole('note')).toBeNull()
  await complete(desktop, await send(desktop, 'Different model'))
  const notice = 'Model changed from GPT-6.2 Sol to GPT-6 Luna.'
  expect(screen.getByRole('note')).toHaveTextContent(notice)
  desktop.remount()
  await desktop.user.click(await screen.findByRole('button', { name: 'Original topic' }))
  expect(await screen.findByRole('note')).toHaveTextContent(notice)
})

test('refresh clears unavailable choices and preserves the draft through a retry', async () => {
  const desktop = setupDesktop()
  const { user, requests, bridge } = desktop
  await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })
  bridge.listOpenAIModels
    .mockResolvedValueOnce({ models: [], reasoning_efforts: {} })
    .mockResolvedValueOnce({ error: 'Model list unavailable' })
    .mockResolvedValueOnce({ models: ['gpt-7-2030-01-01'], reasoning_efforts: { 'gpt-7-2030-01-01': [] } })
  await user.type(screen.getByRole('textbox'), 'Keep this draft')
  await user.click(button(/^Select model/))
  await user.click(button('Refresh'))
  await screen.findByText('No compatible models available.')
  expect(bridge.listOpenAIModels).toHaveBeenCalledWith(true)
  expect(button('Send message')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'GPT-6.2 Sol' })).toBeNull()
  await user.click(button('Refresh'))
  await user.click(await screen.findByRole('button', { name: 'Retry' }))
  await user.click(await screen.findByRole('button', { name: 'GPT-7 (2030-01-01)' }))
  expect(screen.queryByRole('button', { name: /^Intelligence level,/ })).toBeNull()
  await user.click(button('Send message'))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toMatchObject({ question: 'Keep this draft', model: 'gpt-7-2030-01-01' })
  expect(requests[0].effort).toBeUndefined()
  await complete(desktop, 0)
})
