export const CHARACTER_DELAY_MS = 6

export function playComposerTransition(element: HTMLElement | null) {
  return element?.animate?.([
    { transform: 'translateY(-14px)', opacity: 0.6 },
    { transform: 'translateY(0)', opacity: 1 },
  ], { duration: 180, easing: 'ease-out' })
}
