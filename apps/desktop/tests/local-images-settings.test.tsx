import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { AIConnections } from '../src/settings/providers/AIConnections'

const key = 'redstein.localImageCheckpoint'
const checkpoint = 'local.safetensors'

async function openLocal(listCheckpoints: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('localImages', { listCheckpoints })
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  vi.stubGlobal('chatGPTSignIn', { account: async () => null })
  const user = userEvent.setup()
  const view = render(<AIConnections />)
  await user.click(screen.getByRole('button', { name: 'Local' }))
  const select = screen.getByRole('combobox', { name: 'Image checkpoint' })
  const check = screen.getByRole('button', { name: 'Check connection' })
  return { user, select, check, unmount: view.unmount }
}

test('checking ComfyUI is explicit and only selecting a checkpoint enables image generation', async () => {
  const list = vi.fn().mockResolvedValue({ checkpoints: [checkpoint] })
  const { user, select, check, unmount } = await openLocal(list)
  expect(list).not.toHaveBeenCalled()
  expect(select).toBeDisabled()
  const notify = vi.fn()
  window.addEventListener('local-image-settings', notify)
  try {
    await user.click(check)
    expect(list).toHaveBeenCalledOnce()
    expect(select).toHaveValue('')
    expect(localStorage.getItem(key)).toBeNull()
    expect(notify).not.toHaveBeenCalled()
    await user.selectOptions(select, checkpoint)
    expect(localStorage.getItem(key)).toBe(checkpoint)
    expect(notify).toHaveBeenCalledOnce()
    unmount()
    const reopened = await openLocal(list)
    expect(reopened.select).toHaveValue(checkpoint)
    expect(list).toHaveBeenCalledOnce()
    await reopened.user.selectOptions(reopened.select, '')
    expect(localStorage.getItem(key)).toBeNull()
    expect(notify).toHaveBeenCalledTimes(2)
  } finally {
    window.removeEventListener('local-image-settings', notify)
  }
})

test('connection failures and missing checkpoints never silently switch the saved selection', async () => {
  localStorage.setItem(key, checkpoint)
  const list = vi.fn().mockRejectedValueOnce(new Error('private'))
    .mockResolvedValueOnce({ error: 'ComfyUI is unavailable.' })
    .mockResolvedValueOnce({ checkpoints: [] })
    .mockResolvedValueOnce({ checkpoints: ['other.safetensors'] })
  const { user, select, check } = await openLocal(list)
  await user.click(check)
  expect(screen.getByRole('alert')).toHaveTextContent('Could not reach ComfyUI')
  await user.click(check)
  expect(screen.getByRole('alert')).toHaveTextContent('ComfyUI is unavailable.')
  await user.click(check)
  expect(screen.getByRole('status')).toHaveTextContent('Add a .safetensors file')
  await user.click(check)
  expect(screen.getByRole('status')).toHaveTextContent('saved checkpoint is unavailable')
  expect(select).toHaveValue(checkpoint)
  expect(localStorage.getItem(key)).toBe(checkpoint)
})
