// @vitest-environment happy-dom
import { initSpolOnlyFilter } from './spol-only-filter.js'

/** The list's filter form, with the SPOL only filter hidden as the page renders it unless in use. */
function page(inUse = false) {
  document.body.innerHTML = `
    <form>
      <input type="text" name="searchTerm">
      <div data-module="app-spol-only"${inUse ? '' : ' hidden'}>
        <input type="checkbox" name="spolOnly" value="true"${inUse ? ' checked' : ''}>
      </div>
    </form>`
  initSpolOnlyFilter()
  return document.querySelector('[data-module="app-spol-only"]')
}

const press = (keys) =>
  document.body.dispatchEvent(
    new window.KeyboardEvent('keydown', {
      code: 'KeyS',
      bubbles: true,
      cancelable: true,
      ...keys
    })
  )

describe('#initSpolOnlyFilter', () => {
  test('Should show the filter on Ctrl + Alt + Shift + S, and move focus to it', () => {
    const filter = page()

    const handled = !press({ ctrlKey: true, altKey: true, shiftKey: true })

    expect(filter.hidden).toBe(false)
    expect(document.activeElement).toBe(filter.querySelector('input'))
    expect(handled).toBe(true)
  })

  test.each([
    ['S alone', {}],
    ['Ctrl + Shift + S', { ctrlKey: true, shiftKey: true }],
    ['Alt + Shift + S', { altKey: true, shiftKey: true }],
    ['Ctrl + Alt + S', { ctrlKey: true, altKey: true }],
    [
      'with the Windows or Command key too',
      { ctrlKey: true, altKey: true, shiftKey: true, metaKey: true }
    ]
  ])('Should keep the filter hidden on %s', (_, keys) => {
    const filter = page()

    press(keys)

    expect(filter.hidden).toBe(true)
  })

  test('Should do nothing on a page without the filter', () => {
    document.body.innerHTML = '<p>No list here</p>'
    initSpolOnlyFilter()

    expect(() =>
      press({ ctrlKey: true, altKey: true, shiftKey: true })
    ).not.toThrow()
  })
})
