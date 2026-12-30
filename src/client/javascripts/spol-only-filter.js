/**
 * The issue lists' SPOL only filter stays hidden until someone presses Ctrl + Alt + Shift + S, or
 * it is in use. Browsers and screen readers leave that combination alone, and the S is matched by
 * its place on the keyboard, so it works whatever the layout. Revealing the filter moves focus to
 * it, so a keyboard or screen reader user lands on what appeared.
 */
export function initSpolOnlyFilter(root = document) {
  const filter = root.querySelector('[data-module="app-spol-only"]')
  if (!filter) {
    return
  }

  root.addEventListener('keydown', (event) => {
    const shortcut =
      event.code === 'KeyS' &&
      event.ctrlKey &&
      event.altKey &&
      event.shiftKey &&
      !event.metaKey
    if (!shortcut) {
      return
    }

    event.preventDefault()
    filter.hidden = false
    filter.querySelector('input')?.focus()
  })
}
