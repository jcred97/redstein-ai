import { screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const divider = () => screen.getByRole('separator', { name: 'Resize Coding sidebar' })
const filesDivider = () => screen.getByRole('separator', { name: 'Resize file explorer' })

async function openCoding() {
  vi.stubGlobal('innerWidth', 1280)
  const { user } = setupDesktop()
  await user.click(button('Coding'))
  return user
}

test('the Coding sidebar divider supports keyboard resizing, limits and double-click reset', async () => {
  const user = await openCoding()
  const handle = divider()
  expect(handle).toHaveAttribute('aria-orientation', 'vertical')
  const initial = handle.getAttribute('aria-valuenow')
  handle.focus()
  await user.keyboard('{Home}{ArrowLeft}')
  expect(handle).toHaveAttribute('aria-valuenow', '190')
  await user.keyboard('{ArrowRight}')
  expect(handle).toHaveAttribute('aria-valuenow', '200')
  await user.keyboard('{End}{ArrowRight}')
  expect(handle).toHaveAttribute('aria-valuenow', '480')
  await user.keyboard('{ArrowLeft}')
  expect(handle).toHaveAttribute('aria-valuenow', '470')
  await user.dblClick(handle)
  expect(handle.getAttribute('aria-valuenow')).toBe(initial)
})

test('collapsing the Coding sidebar hides the divider and reopening preserves its width', async () => {
  const user = await openCoding()
  divider().focus()
  await user.keyboard('{Home}{ArrowRight}')
  await user.click(button('Collapse coding sidebar'))
  expect(screen.queryByRole('separator', { name: 'Resize Coding sidebar' })).toBeNull()
  await user.click(button('Expand coding sidebar'))
  expect(divider()).toHaveAttribute('aria-valuenow', '200')
})

async function openFiles() {
  vi.stubGlobal('innerWidth', 1600)
  const { user, codingProjects } = setupDesktop()
  codingProjects.set('app', 'Redstein')
  await user.click(button('Coding'))
  await user.click(await screen.findByRole('button', { name: 'Redstein' }))
  await user.click(button('Files'))
  return user
}

test('the Files divider widens to the left, respects limits and resets on double-click', async () => {
  const user = await openFiles()
  const handle = filesDivider()
  expect(handle).toHaveAttribute('aria-orientation', 'vertical')
  const initial = handle.getAttribute('aria-valuenow')
  handle.focus()
  await user.keyboard('{Home}{ArrowRight}')
  expect(handle).toHaveAttribute('aria-valuenow', '250')
  await user.keyboard('{ArrowLeft}')
  expect(handle).toHaveAttribute('aria-valuenow', '260')
  await user.keyboard('{End}{ArrowLeft}')
  expect(handle).toHaveAttribute('aria-valuenow', '480')
  await user.keyboard('{ArrowRight}')
  expect(handle).toHaveAttribute('aria-valuenow', '470')
  await user.dblClick(handle)
  expect(handle.getAttribute('aria-valuenow')).toBe(initial)
})

test('Files remembers its width independently of the Projects sidebar', async () => {
  const user = await openFiles()
  filesDivider().focus()
  await user.keyboard('{End}{ArrowRight}')
  divider().focus()
  await user.keyboard('{Home}{ArrowRight}')
  await user.click(button('Close files'))
  expect(screen.queryByRole('separator', { name: 'Resize file explorer' })).toBeNull()
  await user.click(button('Files'))
  expect(filesDivider()).toHaveAttribute('aria-valuenow', '470')
  expect(divider()).toHaveAttribute('aria-valuenow', '200')
})
