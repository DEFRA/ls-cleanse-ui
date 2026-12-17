import { vi } from 'vitest'
import { load } from 'cheerio'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { signedInAsAdmin } from '#/test-helpers/sign-in.js'

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })

const entries = {
  'action-categories': [],
  'action-types': [
    { id: 'a1', name: 'Phoned the keeper', isActive: true },
    { id: 'a2', name: '<b>Old</b> letter', isActive: false }
  ],
  'resolved-reasons': [{ id: 'r1', name: 'Fixed in SAM', isActive: true }],
  'cant-resolve-reasons': []
}

/** Lists come from the backend; a write is answered by `respond`, and recorded. */
function stubBackend(respond = () => json({}, 201), lists = entries) {
  const writes = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const { pathname } = new URL(url)
    if (init.method && init.method !== 'GET') {
      const write = {
        method: init.method,
        pathname,
        body: JSON.parse(init.body)
      }
      writes.push(write)
      return respond(write)
    }
    const name = pathname.slice('/v1/lists/'.length)
    // As the backend answers a list it does not have.
    return name in lists
      ? json(lists[name])
      : json({ title: 'Not found', status: 404 }, 404)
  })
  return writes
}

const categorisedEntries = {
  'action-categories': [
    { id: 'c2', name: 'Cattle unit', isActive: false },
    { id: 'c1', name: 'Email', isActive: true }
  ],
  'action-types': [
    { id: 'a1', name: 'Phoned the keeper', isActive: true },
    { id: 'a3', name: 'Email added', isActive: true, categoryId: 'c1' },
    { id: 'a4', name: 'Cattle unit added', isActive: true, categoryId: 'c2' }
  ]
}

describe('#admin lists', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  const get = (url, cookie) =>
    server.inject({
      method: 'GET',
      url,
      headers: cookie ? { cookie } : {},
      auth: signedInAsAdmin
    })

  const cookiesFrom = (...responses) =>
    [
      ...new Map(
        responses
          .flatMap((response) => response.headers['set-cookie'] ?? [])
          .map((cookie) => cookie.split(';')[0].split(/=(.*)/s))
      )
    ]
      .map(([name, value]) => `${name}=${value}`)
      .join('; ')

  async function post(page, url, payload) {
    const shown = await get(page)
    const crumb = /name="crumb" value="([^"]+)"/.exec(shown.result)?.[1]
    const response = await server.inject({
      method: 'POST',
      url,
      headers: { cookie: cookiesFrom(shown) },
      payload: { crumb, ...payload },
      auth: signedInAsAdmin
    })
    response.cookies = cookiesFrom(shown, response)
    return response
  }

  test('Should list the action types, safely, and whether each is switched on', async () => {
    stubBackend()

    const { statusCode, result } = await get('/admin/action-types')

    expect(statusCode).toBe(statusCodes.ok)
    const $ = load(result)
    expect($('h1').text()).toBe('Action types')
    const rows = $('tbody tr')
    expect(rows.first().text()).toContain('Phoned the keeper')
    expect(rows.first().text()).toContain('Active')
    expect(rows.first().find('button').text()).toContain('Switch off')
    expect(rows.last().find('button').text()).toContain('Switch on')
    expect(result).toContain('&lt;b&gt;Old&lt;/b&gt; letter')
    expect(result).not.toContain('<b>Old</b>')
  })

  test('Should show both outcome lists, each with its own form', async () => {
    stubBackend()

    const $ = load((await get('/admin/outcome-reasons')).result)

    expect(
      $('main h2')
        .map((_, heading) => $(heading).text())
        .get()
    ).toEqual(['Resolved reasons', "Can't resolve reasons"])
    expect(
      $('input[name="list"]')
        .map((_, input) => $(input).val())
        .get()
    ).toEqual(['resolved-reasons', 'resolved-reasons', 'cant-resolve-reasons'])
    expect($('main').text()).toContain('None yet.')
  })

  test('Should add an entry to the list it was added under, and say so', async () => {
    const writes = stubBackend()
    const page = '/admin/outcome-reasons'

    const added = await post(page, page, {
      list: 'cant-resolve-reasons',
      name: '  Keeper has died  '
    })
    const shown = await get(page, added.cookies)

    expect(added.statusCode).toBe(statusCodes.found)
    expect(added.headers.location).toBe(page)
    expect(writes).toEqual([
      {
        method: 'POST',
        pathname: '/v1/lists/cant-resolve-reasons',
        body: { name: 'Keeper has died' }
      }
    ])
    expect(load(shown.result)('.govuk-notification-banner').text()).toContain(
      '"Keeper has died" added'
    )
  })

  test.each([
    [{ list: 'action-types', name: ' ' }, 'Enter the name of the action type'],
    [
      { list: 'action-types', name: 'x'.repeat(101) },
      'A name can be up to 100 characters'
    ],
    [{ list: 'resolved-reasons', name: 'Fixed' }, 'Choose which list to add to']
  ])('Should add nothing when given %o', async (payload, message) => {
    const writes = stubBackend()

    const { statusCode, result } = await post(
      '/admin/action-types',
      '/admin/action-types',
      payload
    )

    expect(statusCode).toBe(statusCodes.badRequest)
    expect(load(result)('.govuk-error-summary').text()).toContain(message)
    expect(writes).toHaveLength(0)
  })

  test('Should say when the name is already in the list', async () => {
    stubBackend(() =>
      json({ code: 'coded_value.duplicate_name' }, statusCodes.conflict)
    )

    const { statusCode, result } = await post(
      '/admin/action-types',
      '/admin/action-types',
      { list: 'action-types', name: 'Phoned the keeper' }
    )

    expect(statusCode).toBe(statusCodes.badRequest)
    expect(load(result)('.govuk-error-summary').text()).toContain(
      '"Phoned the keeper" is already in the list'
    )
    expect(load(result)('#name-action-types').val()).toBe('Phoned the keeper')
  })

  test('Should switch an entry off, and say which', async () => {
    const writes = stubBackend(() =>
      json({ id: 'a1', name: 'Phoned the keeper', isActive: false })
    )

    const { statusCode, headers } = await post(
      '/admin/action-types',
      '/admin/action-types/a1/active',
      { list: 'action-types', active: 'false' }
    )

    expect(statusCode).toBe(statusCodes.found)
    expect(headers.location).toBe('/admin/action-types')
    expect(writes).toEqual([
      {
        method: 'PUT',
        pathname: '/v1/lists/action-types/a1/active',
        body: { isActive: false }
      }
    ])
  })

  describe('Categories', () => {
    const page = '/admin/action-types'

    test('Should still list the action types when the backend predates categories', async () => {
      const older = { ...entries }
      delete older['action-categories']
      stubBackend(undefined, older)

      const { statusCode, result } = await get(page)

      expect(statusCode).toBe(statusCodes.ok)
      const $ = load(result)
      expect($('tbody tr').first().text()).toContain('Phoned the keeper')
      expect($('#category-new')).toHaveLength(0)
    })

    test('Should list the categories, then each action type by its category, those in none last', async () => {
      stubBackend(undefined, categorisedEntries)

      const $ = load((await get(page)).result)

      expect(
        $('main h2')
          .map((_, heading) => $(heading).text())
          .get()
      ).toEqual(['Categories', 'Action types'])
      const types = $('tbody')
        .last()
        .find('tr')
        .map((_, row) => $(row).find('th').text())
        .get()
      expect(types).toEqual([
        'Cattle unit added',
        'Email added',
        'Phoned the keeper'
      ])
      expect($('#category-a3').val()).toBe('c1')
      expect($('#category-a1').val()).toBe('')
      expect(
        $('#category-a1 option')
          .map((_, option) => $(option).text())
          .get()
      ).toEqual(['No category', 'Email'])
      expect($('#category-a4 option:selected').text()).toBe('Cattle unit')
    })

    test('Should add an action type to the category chosen', async () => {
      const writes = stubBackend(undefined, categorisedEntries)

      const added = await post(page, page, {
        list: 'action-types',
        name: 'Email removed',
        categoryId: 'c1'
      })

      expect(added.statusCode).toBe(statusCodes.found)
      expect(writes).toEqual([
        {
          method: 'POST',
          pathname: '/v1/lists/action-types',
          body: { name: 'Email removed', categoryId: 'c1' }
        }
      ])
    })

    test('Should keep the category chosen when an action type is refused', async () => {
      stubBackend(
        () =>
          json({ code: 'coded_value.duplicate_name' }, statusCodes.conflict),
        categorisedEntries
      )

      const { statusCode, result } = await post(page, page, {
        list: 'action-types',
        name: 'Email added',
        categoryId: 'c1'
      })

      expect(statusCode).toBe(statusCodes.badRequest)
      const $ = load(result)
      expect($('.govuk-error-summary').text()).toContain(
        '"Email added" is already in the category'
      )
      expect($('#category-new').val()).toBe('c1')
    })

    test.each([
      ['c1', 'c1', '"Phoned the keeper" moved to Email'],
      ['', null, '"Phoned the keeper" now has no category']
    ])(
      'Should move an action type given category %o, and say so',
      async (chosen, sent, message) => {
        const writes = stubBackend(
          () =>
            json({
              id: 'a1',
              name: 'Phoned the keeper',
              isActive: true,
              categoryId: sent
            }),
          categorisedEntries
        )

        const moved = await post(page, `${page}/a1/category`, {
          categoryId: chosen
        })
        const shown = await get(page, moved.cookies)

        expect(moved.statusCode).toBe(statusCodes.found)
        expect(moved.headers.location).toBe(page)
        expect(writes).toEqual([
          {
            method: 'PUT',
            pathname: '/v1/lists/action-types/a1/category',
            body: { categoryId: sent }
          }
        ])
        expect(
          load(shown.result)('.govuk-notification-banner').text()
        ).toContain(message)
      }
    )

    test('Should say, against the action type, when its new category has one of that name', async () => {
      stubBackend(
        () =>
          json({ code: 'coded_value.duplicate_name' }, statusCodes.conflict),
        categorisedEntries
      )

      const { statusCode, result } = await post(page, `${page}/a1/category`, {
        categoryId: 'c1'
      })

      expect(statusCode).toBe(statusCodes.badRequest)
      const $ = load(result)
      const message = 'That category already has an action type with this name'
      expect($('.govuk-error-summary a').attr('href')).toBe('#category-a1')
      expect($('.govuk-error-summary').text()).toContain(message)
      expect($('#category-a1-error').text()).toContain(message)
    })
  })
})
