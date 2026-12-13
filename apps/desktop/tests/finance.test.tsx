import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

test('visiting Finance Overview preserves the Ask Redstein draft', async () => {
  const { user } = setupDesktop()
  const rail = within(screen.getByRole('navigation', { name: 'Main navigation' }))
  const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(composer(), 'Review my budget')

  await user.click(rail.getByRole('button', { name: 'Finance' }))
  expect(screen.getByRole('heading', { name: 'Overview' })).toBeVisible()
  expect(rail.getByRole('button', { name: 'Finance' })).toHaveAttribute('aria-current', 'page')

  await user.click(rail.getByRole('button', { name: 'Ask Redstein' }))
  expect(composer()).toHaveValue('Review my budget')
})
