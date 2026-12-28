import { isInaccessible, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// A role query looks at every element under it, and after any change to the DOM
// jsdom works out the style of each of them again: over the whole app one
// getByRole costs about a quarter of a second, several times that on a CI
// runner. These find the parts a screen test opens by their label, which costs
// next to nothing, so a test can then query by role inside them
// (docs/ui/electron/development.md, Tests of a whole screen).

// A button of the title bar, such as Settings or Speakers, named by its aria-label.
export const getTitlebarButton = (label: string) => screen.getByLabelText(label, { selector: 'button' })
export const findTitlebarButton = (label: string) => screen.findByLabelText(label, { selector: 'button' })

// A dialog by its accessible name, which Radix gives it from the title.
export const getDialog = (name: string) => screen.getByLabelText(name, { selector: '[role="dialog"]' })
export const queryDialog = (name: string) => screen.queryByLabelText(name, { selector: '[role="dialog"]' })
export const findDialog = (name: string) => screen.findByLabelText(name, { selector: '[role="dialog"]' })

// A tab by its text, inside a panel or a window.
export const getTab = (scope: HTMLElement, name: string) => within(scope).getByText(name, { selector: '[role="tab"], [role="tab"] *' }).closest<HTMLElement>('[role="tab"]')!

// The toasts, in the region Radix names Notifications with its hotkey.
export const toasts = () => within(screen.getByLabelText(/^Notifications/, { selector: '[role="region"]' }))

// A button of the whole screen by its name, for tests of a screen with all its panels.
// getByRole works out the name and the style of every button there is; this compares the
// aria-label, or else the text, and then checks only the one found: as with getByRole, it
// has to be the only one, and one the user can reach.
export function getButton(name: string | RegExp, scope: HTMLElement = document.body): HTMLElement {
  const found = [...scope.querySelectorAll<HTMLElement>('button, [role="button"]')].filter(button => {
    const own = (button.getAttribute('aria-label') ?? button.textContent ?? '').replace(/\s+/g, ' ').trim()
    return typeof name === 'string' ? own === name : name.test(own)
  }).filter(button => !isInaccessible(button))
  if (found.length !== 1) throw new Error(`${found.length || 'No'} buttons named ${name}`)
  return found[0]
}
export const findButton = (name: string | RegExp, scope?: HTMLElement) => waitFor(() => getButton(name, scope))

// Text put into a field at once. Typed, every key renders the whole screen again: only
// for a test about something else than the typing.
export async function paste(field: HTMLElement, text: string) {
  await userEvent.click(field)
  await userEvent.paste(text)
}
