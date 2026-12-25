import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { ImageManagerStatus } from '../src/bridge/window'
import { FirstLaunchSetup } from '../src/settings/providers/FirstLaunchSetup'

const checkpoint = 'redstein.localImageCheckpoint'
const complete = 'redstein.imageSetupComplete'
const idle: ImageManagerStatus = {
  directory: 'D:/Redstein/image-models',
  installed: { comfy: false, sdxl: false, sd15: false },
  downloadBytes: { comfy: 2e9, sdxl: 7e9, sd15: 4e9 },
}

function bridge(initial = idle) {
  const managerStatus = vi.fn().mockResolvedValue(initial)
  const install = vi.fn(async target => {
    const running = { ...idle, active: { target, phase: 'Downloading ComfyUI', received: 1e9, total: 2e9 } }
    managerStatus.mockResolvedValue(running)
    return running
  })
  const cancelInstall = vi.fn(async () => { managerStatus.mockResolvedValue(idle) })
  vi.stubGlobal('localImages', { managerStatus, install, cancelInstall })
  return { managerStatus, install, cancelInstall }
}

const button = (name: string) => screen.getByRole('button', { name })
const choice = (name: string) => screen.getByRole('checkbox', { name })

test('first launch waits for a choice and remembers skipping setup', async () => {
  const { install } = bridge()
  const user = userEvent.setup()
  const view = render(<FirstLaunchSetup />)
  expect(await screen.findByRole('dialog')).toHaveTextContent(idle.directory)
  expect(button('Install selected')).toBeDisabled()
  await user.click(button('Skip for now'))
  expect(localStorage.getItem(complete)).toBe('1')
  expect(screen.queryByRole('dialog')).toBeNull()
  view.unmount()
  await act(async () => { render(<FirstLaunchSetup />) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(install).not.toHaveBeenCalled()
})

test.each(['managed', 'external', 'checkpoint'])('bypasses existing %s configuration', async kind => {
  if (kind === 'checkpoint') localStorage.setItem(checkpoint, 'custom.safetensors')
  const { install } = bridge({
    ...idle, external: kind === 'external', installed: { ...idle.installed, comfy: kind === 'managed' },
  })
  await act(async () => { render(<FirstLaunchSetup />) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(install).not.toHaveBeenCalled()
  if (kind === 'checkpoint') expect(localStorage.getItem(checkpoint)).toBe('custom.safetensors')
  expect(localStorage.getItem(complete)).toBe('1')
})

test.each([
  ['sdxl', ['SDXL Base 1.0'], 'sd_xl_base_1.0.safetensors'],
  ['sd15', ['Stable Diffusion 1.5'], 'v1-5-pruned-emaonly.safetensors'],
  ['all', ['SDXL Base 1.0', 'Stable Diffusion 1.5'], 'sd_xl_base_1.0.safetensors'],
  ['comfy', ['ComfyUI only'], null],
] as const)('installs %s and saves the preferred checkpoint only after success', async (target, names, expected) => {
  const { install, managerStatus } = bridge()
  const user = userEvent.setup()
  render(<FirstLaunchSetup />)
  await screen.findByRole('dialog')
  for (const name of names) await user.click(choice(name))
  if (target === 'all') expect(screen.getByText('13.00 GB')).toBeVisible()
  expect(install).not.toHaveBeenCalled()
  await user.click(button('Install selected'))
  expect(install).toHaveBeenCalledExactlyOnceWith(target)
  expect(await screen.findByRole('progressbar')).toHaveValue(1e9)
  expect(localStorage.getItem(checkpoint)).toBeNull()
  managerStatus.mockResolvedValue({
    ...idle, restartRequired: true,
    installed: { comfy: true, sdxl: target === 'all' || target === 'sdxl', sd15: target === 'all' || target === 'sd15' },
  })
  await user.click(await screen.findByRole('button', { name: 'Done' }, { timeout: 2500 }))
  expect(localStorage.getItem(checkpoint)).toBe(expected)
  expect(localStorage.getItem(complete)).toBe('1')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('failed verification allows retry and cancelling keeps setup available on next launch', async () => {
  const { managerStatus, cancelInstall } = bridge()
  const user = userEvent.setup()
  const view = render(<FirstLaunchSetup />)
  await screen.findByRole('dialog')
  await user.click(choice('SDXL Base 1.0'))
  await user.click(button('Install selected'))
  managerStatus.mockResolvedValue({ ...idle, error: 'File verification failed.' })
  expect(await screen.findByRole('alert', {}, { timeout: 2500 })).toHaveTextContent('File verification failed.')
  await user.click(button('Install selected'))
  await user.click(await screen.findByRole('button', { name: 'Cancel installation' }))
  expect(cancelInstall).toHaveBeenCalledOnce()
  expect(localStorage.getItem(complete)).toBeNull()
  expect(localStorage.getItem(checkpoint)).toBeNull()
  view.unmount()
  render(<FirstLaunchSetup />)
  expect(await screen.findByRole('dialog')).toBeVisible()
})
