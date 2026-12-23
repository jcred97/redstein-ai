import { screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const divider = () => screen.getByRole('separator', { name: 'Resize chat sidebar' })
const codingDivider = () => screen.getByRole('separator', { name: 'Resize Coding sidebar' })

test('Ask Redstein sidebar supports keyboard resizing, width limits and double-click reset', async () => {
  vi.stubGlobal('innerWidth', 1280)
  const { user } = setupDesktop()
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

test('Ask Redstein remembers its width across collapse and restart independently of Coding', async () => {
  vi.stubGlobal('innerWidth', 1280)
  const { user, remount } = setupDesktop()
  divider().focus()
  await user.keyboard('{Home}{ArrowRight}')
  await user.click(button('Collapse chat sidebar'))
  expect(screen.queryByRole('separator', { name: 'Resize chat sidebar' })).toBeNull()
  await user.click(button('Expand chat sidebar'))
  expect(divider()).toHaveAttribute('aria-valuenow', '200')
  await user.click(button('Coding'))
  codingDivider().focus()
  await user.keyboard('{End}')
  remount()
  expect(divider()).toHaveAttribute('aria-valuenow', '200')
  await user.click(button('Coding'))
  expect(codingDivider()).toHaveAttribute('aria-valuenow', '480')
})
