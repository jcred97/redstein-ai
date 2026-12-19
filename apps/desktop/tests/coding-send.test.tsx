import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })

async function openCoding() {
  const send = vi.fn<Window['sendCodexMessage']>().mockResolvedValue({ status: 'success', text: 'Done' })
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('codexModelPreference', {
    read: async () => ({ accountKey: 'account', model: null }),
    save: async () => ({ ok: true }),
  })
  vi.stubGlobal('listCodexModels', async () => ({
    status: 'success', models: [{ id: 'entry', model: 'code', displayName: 'Code model' }],
  }))
  const desktop = setupDesktop()
  desktop.codingProjects.set('app', 'Desktop')
  desktop.codingProjects.set('api', 'Backend')
  await desktop.user.click(button('Coding'))
  const input = screen.getByRole('textbox', { name: 'Coding message' })
  await desktop.user.type(input, '  Build a timer  ')
  await desktop.user.click(button('Select model'))
  await desktop.user.click(await screen.findByRole('button', { name: 'Code model' }))
  return { ...desktop, input, send }
}

test('no project blocks submit and a rejected project restores the exact Coding draft', async () => {
  const { user, input, bridge, send } = await openCoding()
  expect(button('Send message')).toBeDisabled()
  expect(screen.getByText('Choose a Coding project before sending.')).toBeVisible()
  fireEvent.submit(input.closest('form')!)
  await user.type(input, '{Enter}')
  expect(input).toHaveValue('  Build a timer  ')
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Desktop'))
  send.mockResolvedValueOnce({ status: 'project-required' })
  await user.click(button('Send message'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose an available Coding project')
  expect(input).toHaveValue('  Build a timer  ')
  expect(send).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askOllama).not.toHaveBeenCalled()
})

test('a Coding save retry retains the verified project and a new chat gets a fresh ID', async () => {
  const { user, input, send, bridge } = await openCoding()
  const save = bridge.desktopChats.save
  save.mockResolvedValueOnce({ error: 'Storage busy' })
  await user.click(button('Desktop'))
  await user.click(button('Send message'))
  const retry = await screen.findByRole('button', { name: 'Retry saving reply' })
  expect(button('New chat')).toBeDisabled()
  expect(button('Backend')).toBeDisabled()
  expect(button('Choose project')).toBeDisabled()
  await user.click(retry)
  await waitFor(() => expect(button('New chat')).toBeEnabled())
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
  expect(send).toHaveBeenCalledOnce()
  expect(button('Choose project')).toBeDisabled()
  expect(button('Select model, current model Code model')).toBeDisabled()
  await user.type(input, 'Next{Enter}')
  await waitFor(() => expect(save).toHaveBeenCalledTimes(3))
  expect(save.mock.calls[2][6]).toBe('app')
  expect(save.mock.calls[2][7]).toMatchObject({ workspace: 'coding', previousTurnId: send.mock.calls[0][0] })
  await waitFor(() => expect(button('New chat')).toBeEnabled())
  await user.click(button('New chat'))
  expect(button('Choose project')).toHaveTextContent('Choose project')
  expect(screen.queryByText('Done')).toBeNull()
  await user.click(button('Backend'))
  await user.click(button('Select model'))
  await user.click(await screen.findByRole('button', { name: 'Code model' }))
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'New task{Enter}')
  expect(send.mock.calls[2][1].chatId).not.toBe(send.mock.calls[0][1].chatId)
  expect(send.mock.calls[2][1].projectId).toBe('api')
  expect(send.mock.calls[2][1].previousTurnId).toBeUndefined()
  await waitFor(() => expect(button('New chat')).toBeEnabled())
})
