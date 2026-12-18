/**
 * Saves a tick on the admin Users page as soon as it is made, and says so beside it. Without
 * JavaScript each row keeps its own Save button, which posts the same form.
 */
export function initAssignableUsers(root = document) {
  root.querySelectorAll('[data-module="app-assignable"]').forEach((form) => {
    const box = form.querySelector('input[type="checkbox"]')
    const status = form.querySelector('.app-assignable__status')
    form.querySelector('.app-assignable__save')?.remove()

    box.addEventListener('change', async () => {
      const wanted = box.checked
      status.textContent = 'Saving'
      try {
        const response = await fetch(form.action, {
          method: 'POST',
          headers: { Accept: 'application/json' },
          body: new URLSearchParams(new FormData(form)),
          credentials: 'same-origin'
        })
        if (!response.ok) {
          throw new Error(`Saving failed with ${response.status}`)
        }
        box.checked = (await response.json()).isAssignable
        status.textContent = 'Saved'
      } catch {
        box.checked = !wanted
        status.textContent = 'Not saved. Try again.'
      }
    })
  })
}
