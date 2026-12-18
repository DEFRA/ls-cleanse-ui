// @vitest-environment happy-dom
import { vi } from 'vitest'

import { initAssignableUsers } from './assignable-users.js'

/** One row's form, as the Users page renders it. */
function row(checked) {
  document.body.innerHTML = `
    <form method="post" action="/admin/users/someone/assignable" data-module="app-assignable">
      <input type="hidden" name="crumb" value="token">
      <input type="hidden" name="page" value="2">
      <input type="checkbox" name="assignable" value="true"${checked ? ' checked' : ''}>
      <button class="app-assignable__save">Save</button>
      <span class="app-assignable__status"></span>
    </form>`
  initAssignableUsers()
  return {
    box: document.querySelector('input[type="checkbox"]'),
    status: () => document.querySelector('.app-assignable__status').textContent
  }
}

/** Ticks or unticks the box as a person would, and lets the save finish. */
async function click(box) {
  box.checked = !box.checked
  box.dispatchEvent(new Event('change'))
  await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve))
}

describe('#initAssignableUsers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('Should save a tick at once, with the crumb, and take away the Save button', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ isAssignable: false }), { status: 200 })
        )
    )
    const { box, status } = row(true)

    expect(document.querySelector('.app-assignable__save')).toBeNull()
    await click(box)

    const [url, options] = globalThis.fetch.mock.calls[0]
    expect(url).toMatch(/\/admin\/users\/someone\/assignable$/)
    expect(options.headers.Accept).toBe('application/json')
    expect(Object.fromEntries(options.body)).toEqual({
      crumb: 'token',
      page: '2'
    })
    expect(box.checked).toBe(false)
    expect(status()).toBe('Saved')
  })

  test('Should put the box back and say so when the save fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('{}', { status: 502 }))
    )
    const { box, status } = row(false)

    await click(box)

    expect(box.checked).toBe(false)
    expect(status()).toBe('Not saved. Try again.')
  })
})
