import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach(() => {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

HTMLDialogElement.prototype.showModal = function () { this.open = true }
HTMLDialogElement.prototype.close = function () { this.open = false }
HTMLElement.prototype.showPopover = function () { this.style.display = 'block' }
HTMLElement.prototype.hidePopover = function () { this.style.display = 'none' }

document.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return
  const id = event.target.closest('[popovertarget]')?.getAttribute('popovertarget')
  if (!id) return
  const menu = document.getElementById(id)
  if (menu?.style.display === 'block') menu.hidePopover()
  else menu?.showPopover()
})
