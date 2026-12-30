import { vi } from 'vitest'
import { load } from 'cheerio'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { signedIn } from '#/test-helpers/sign-in.js'

const cph = '01/036/8000'
const page = '/holdings/01/036/8000'

const ids = {
  alice: '11111111-1111-4111-8111-111111111111',
  bob: '22222222-2222-4222-8222-222222222222',
  phoned: '33333333-3333-4333-8333-333333333333',
  updated: '44444444-4444-4444-8444-444444444444',
  fixed: '55555555-5555-4555-8555-555555555555',
  died: '66666666-6666-4666-8666-666666666666',
  email: '77777777-7777-4777-8777-777777777777'
}

const issue = (id, ruleNumber, workflowStatus, extra = {}) => ({
  id,
  groupId: 'cts-sam',
  ruleId: ruleNumber,
  status: 'active',
  workflowStatus,
  version: 3,
  createdAtUtc: '2026-10-12T09:00:00Z',
  updatedAtUtc: '2026-10-13T09:00:00Z',
  context: {
    cph,
    ruleNumber,
    errorCode: `0${ruleNumber}`,
    errorDescription: `Finding ${ruleNumber}`,
    samFeatureName: 'Mount Farm',
    ctsLocationNumber: 'AH-01/036/8000'
  },
  ...extra
})

const holding = {
  groupId: 'cts-sam',
  cph,
  status: 'todo',
  suppressedUntilUtc: null,
  assignedTo: 'Alice Smith',
  assignedUserId: ids.alice,
  assignedUserFullName: 'Alice Smith',
  version: 2,
  issues: [
    issue('3-AAAA', '3', 'todo'),
    issue('10-BBBB', '10', 'todo'),
    issue('1-CCCC', '1', 'resolved', {
      status: 'inactive',
      outcomeReason: 'Fixed in SAM',
      outcomeReasonId: ids.fixed
    })
  ],
  notes: [
    {
      id: 'n2',
      text: 'Keeper confirmed they keep cattle.',
      context: 'Recorded: Phoned the keeper',
      issueId: null,
      createdAtUtc: '2026-11-24T10:42:00Z',
      createdById: ids.alice,
      createdByDisplayName: 'Alice Smith'
    },
    {
      id: 'n1',
      text: 'Keeper is away until the end of the month.',
      context: null,
      issueId: '1-CCCC',
      createdAtUtc: '2026-11-03T14:20:00Z',
      createdById: ids.bob,
      createdByDisplayName: 'Bob Jones'
    }
  ],
  history: [
    {
      kind: 'status-changed',
      atUtc: '2026-11-24T10:45:00Z',
      actorDisplayName: 'Alice Smith',
      issueId: '1-CCCC',
      workflowStatus: 'resolved',
      outcomeReason: 'Fixed in SAM',
      actions: []
    },
    {
      kind: 'actions-recorded',
      atUtc: '2026-11-24T10:42:00Z',
      actorDisplayName: 'Alice Smith',
      actions: ['Phoned the keeper', 'Updated SAM']
    },
    {
      kind: 'assignment-changed',
      atUtc: '2026-11-18T09:02:00Z',
      actorDisplayName: 'Bob Jones',
      assignedTo: 'Alice Smith',
      actions: []
    },
    {
      kind: 'contact',
      atUtc: '2026-11-01T00:00:00Z',
      actorDisplayName: 'spol-import',
      issueId: '3-AAAA',
      actions: ['PhoneCall'],
      detail: '1st Contact Date'
    }
  ]
}

const lists = {
  'action-types': [
    { id: ids.phoned, name: 'Phoned the keeper', isActive: true },
    { id: ids.updated, name: 'Updated SAM', isActive: true }
  ],
  'action-categories': [],
  'resolved-reasons': [{ id: ids.fixed, name: 'Fixed in SAM', isActive: true }],
  'cant-resolve-reasons': [
    { id: ids.died, name: 'Keeper has died', isActive: true }
  ]
}

/** One action type in a category, one in none. */
const categorisedLists = {
  ...lists,
  'action-categories': [{ id: ids.email, name: 'Email', isActive: true }],
  'action-types': [
    { id: ids.phoned, name: 'Phoned the keeper', isActive: true },
    {
      id: ids.updated,
      name: 'Email <updated>',
      isActive: true,
      categoryId: ids.email
    }
  ]
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })

const people = [
  { id: ids.alice, fullName: 'Alice Smith' },
  { id: ids.bob, fullName: 'Bob Jones' }
]

/** Answers each backend call the page makes, and records the writes. */
function stubBackend({
  current = holding,
  listsNow = lists,
  onWrite,
  users = people
} = {}) {
  const writes = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init = {}) => {
    const { pathname } = new URL(url)
    const method = init.method ?? 'GET'

    if (method !== 'GET') {
      const write = {
        method,
        pathname,
        headers: init.headers,
        body: JSON.parse(init.body)
      }
      writes.push(write)
      return onWrite ? onWrite(write) : json({ actions: [], ...current })
    }
    if (pathname === '/v1/holdings') {
      return json(current)
    }
    if (pathname === '/v1/users') {
      return json({ items: users, totalCount: users.length })
    }
    if (pathname.startsWith('/v1/lists/')) {
      const name = pathname.slice('/v1/lists/'.length)
      // As the backend answers a list it does not have.
      return name in listsNow
        ? json(listsNow[name])
        : json({ title: 'Not found', status: 404 }, 404)
    }
    if (pathname.startsWith('/v1/issues/')) {
      return json(current.issues[0])
    }
    return json({})
  })
  return writes
}

describe('#holding page', () => {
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

  const get = (url = page, headers = {}) =>
    server.inject({ method: 'GET', url, headers, auth: signedIn })

  /** Every cookie the responses set, later ones winning, as a browser would send them back. */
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

  /** A POST needs a valid crumb, so take one from the rendered page the way a browser would. */
  async function post(payload, url = page) {
    const shown = await get(url)
    const crumb = /name="crumb" value="([^"]+)"/.exec(shown.result)?.[1]
    const response = await server.inject({
      method: 'POST',
      url,
      headers: { cookie: cookiesFrom(shown) },
      payload: { crumb, ...payload },
      auth: signedIn
    })
    response.cookies = cookiesFrom(shown, response)
    return response
  }

  describe('Showing a holding', () => {
    test('Should show the holding, its status and every issue, with the open ones selected', async () => {
      stubBackend()

      const { statusCode, result } = await get()

      expect(statusCode).toBe(statusCodes.ok)
      const $ = load(result)
      expect($('h1').text()).toBe('Mount Farm')
      expect($('.govuk-caption-l').text()).toBe(`CPH ${cph}`)
      expect($('main .app-tag-row').first().text()).toContain('To do')
      expect($('main').text()).toContain('2 open issues')
      expect($('main').text()).toContain('1 closed')

      const boxes = $('input[name="issues"]')
      expect(boxes.map((_, box) => $(box).val()).get()).toEqual([
        '3:3-AAAA',
        '3:10-BBBB',
        '3:1-CCCC'
      ])
      expect(boxes.map((_, box) => $(box).is(':checked')).get()).toEqual([
        true,
        true,
        false
      ])
      expect($('#issue-1-CCCC').text()).toContain('Reason: Fixed in SAM')
      expect($('#issue-3-AAAA').text()).toContain('AH-01/036/8000')
    })

    test('Should ask which status to give the selected issues, with the reasons for each outcome', async () => {
      stubBackend()

      const $ = load((await get()).result)

      expect(
        $('input[name="workflowStatus"]')
          .map((_, radio) => $(radio).val())
          .get()
      ).toEqual(['resolved', 'nonactionable', 'suppressed', 'todo'])
      expect(
        $('#resolvedReason option')
          .map((_, option) => $(option).text())
          .get()
      ).toEqual(['No reason given', 'Fixed in SAM'])
      expect($('#cantResolveReason option').last().val()).toBe(ids.died)
      expect(
        $('#period option')
          .map((_, option) => $(option).text())
          .get()
      ).toEqual(['Select a period', '7 days', '14 days', '30 days'])
    })

    test("Should not offer Can't resolve while it has no reason to choose", async () => {
      stubBackend({ listsNow: { ...lists, 'cant-resolve-reasons': [] } })

      const $ = load((await get()).result)

      expect(
        $('input[name="workflowStatus"]')
          .map((_, radio) => $(radio).val())
          .get()
      ).not.toContain('nonactionable')
    })

    test('Should show the assignee, the actions to record, the notes and the history', async () => {
      stubBackend()

      const $ = load((await get()).result)

      expect($('#userId option:selected').text()).toBe('Alice Smith')
      expect($('input[name="expectedVersion"]').val()).toBe('2')
      expect(
        $('input[name="actionTypes"]')
          .map((_, box) => $(box).val())
          .get()
      ).toEqual([ids.phoned, ids.updated])

      const notes = $('#notes .app-notes__item')
      expect(notes.first().text()).toContain('Recorded: Phoned the keeper')
      expect(notes.last().text()).toContain('Comment on Rule 1')

      const history = $('#history table tbody tr')
        .map((_, row) => $(row).find('td').last().text().trim())
        .get()
      expect(history).toEqual([
        'Rule 1 moved to Resolved. Reason: Fixed in SAM',
        'Actions: Phoned the keeper, Updated SAM',
        'Assigned to Alice Smith',
        'Rule 3: Phone call (1st Contact Date)'
      ])
    })

    test('Should list the actions plainly when the backend predates categories', async () => {
      const older = { ...lists }
      delete older['action-categories']
      stubBackend({ listsNow: older })

      const { statusCode, result } = await get()

      expect(statusCode).toBe(statusCodes.ok)
      const $ = load(result)
      expect($('details.app-action-group')).toHaveLength(0)
      expect(
        $('input[name="actionTypes"]')
          .map((_, box) => $(box).val())
          .get()
      ).toEqual([ids.phoned, ids.updated])
    })

    test('Should group the actions under their categories, those in none last, all closed', async () => {
      stubBackend({ listsNow: categorisedLists })

      const { result } = await get()
      const $ = load(result)

      const groups = $('details.app-action-group')
      expect(
        groups.map((_, group) => $(group).find('summary').text().trim()).get()
      ).toEqual(['Email', 'Other actions'])
      expect(groups.filter('[open]')).toHaveLength(0)
      expect(groups.first().find('input[name="actionTypes"]').attr('id')).toBe(
        'actionTypes'
      )
      expect(groups.first().find('input[name="actionTypes"]').val()).toBe(
        ids.updated
      )
      expect(groups.last().find('input[name="actionTypes"]').val()).toBe(
        ids.phoned
      )
      expect(groups.first().find('label').text().trim()).toBe(
        'Email: Email <updated>'
      )
      expect(result).toContain('Email &lt;updated&gt;')
    })

    test("Should offer only people who can be assigned, keeping the holding's own assignee", async () => {
      stubBackend({
        users: [
          { id: ids.alice, fullName: 'Alice Smith', isAssignable: false },
          { id: ids.bob, fullName: 'Bob Jones', isAssignable: true },
          {
            id: '99999999-9999-4999-8999-999999999999',
            fullName: 'Carol Admin',
            isAssignable: false
          }
        ]
      })

      const $ = load((await get()).result)

      expect(
        $('#userId option')
          .map((_, option) => $(option).text())
          .get()
      ).toEqual(['Unassigned', "Alice Smith (can't be assigned)", 'Bob Jones'])
      expect($('#userId option:selected').val()).toBe(ids.alice)
    })

    test('Should show the history, then the notes, in tabs with a count in each label', async () => {
      stubBackend()

      const $ = load((await get()).result)

      const tabs = $('.govuk-tabs__tab')
      expect(tabs.map((_, tab) => $(tab).text().trim()).get()).toEqual([
        'History (4)',
        'Notes (2)'
      ])
      expect(tabs.map((_, tab) => $(tab).attr('href')).get()).toEqual([
        '#history',
        '#notes'
      ])
      expect($('.govuk-tabs__list-item--selected').text().trim()).toBe(
        'History (4)'
      )
    })

    test('Should take notes only on the Notes tab, and post them back to it', async () => {
      stubBackend()

      const $ = load((await get()).result)

      expect($('textarea')).toHaveLength(1)
      expect($('#notes form textarea').attr('id')).toBe('noteText')
      expect($('#notes form').attr('action')).toBe(`${page}#notes`)
    })

    test('Should answer a CPH with no issues with the page not found', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
        new URL(url).pathname === '/v1/holdings'
          ? json(
              { title: 'Not found', code: 'holding.not_found' },
              statusCodes.notFound
            )
          : json({ items: [], totalCount: 0 })
      )

      const { statusCode, result } = await get('/holdings/99/999/9999')

      expect(statusCode).toBe(statusCodes.notFound)
      expect(result).toContain('Page not found')
    })

    test("Should open an issue's holding page at that issue", async () => {
      stubBackend()

      const { statusCode, headers } = await get('/issues/3-AAAA')

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(`${page}#issue-3-AAAA`)
    })
  })

  describe('Changing the status of the selected issues', () => {
    test('Should give every selected issue the new status and reason in one call, without a note', async () => {
      const writes = stubBackend()

      const { statusCode, headers } = await post({
        form: 'issues',
        issues: ['3:3-AAAA', '3:10-BBBB'],
        workflowStatus: 'resolved',
        resolvedReason: ids.fixed,
        note: 'Fixed both in SAM'
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(page)
      expect(writes).toHaveLength(1)
      expect(writes[0].pathname).toBe('/v1/holdings/workflow-status')
      expect(writes[0].body).toEqual({
        groupId: 'cts-sam',
        cph,
        workflowStatus: 'resolved',
        issues: [
          { id: '3-AAAA', expectedVersion: 3 },
          { id: '10-BBBB', expectedVersion: 3 }
        ],
        reasonId: ids.fixed
      })
      expect(writes[0].body).not.toHaveProperty('note')
    })

    test.each([14, 30])(
      'Should suppress the selected issues until the end of a %i day period',
      async (period) => {
        const writes = stubBackend()

        await post({
          form: 'issues',
          issues: '3:3-AAAA',
          workflowStatus: 'suppressed',
          period: String(period)
        })

        const until = new Date(writes[0].body.suppressUntilUtc)
        const days = (until - Date.now()) / 86400000
        expect(days).toBeGreaterThan(period - 0.1)
        expect(days).toBeLessThan(period + 0.1)
        expect(writes[0].body.reasonId).toBeUndefined()
      }
    )

    test.each([
      [
        'no issue selected',
        { workflowStatus: 'resolved' },
        'Select the issues to update'
      ],
      ['no status chosen', { issues: '3:3-AAAA' }, 'Select a new status'],
      [
        'In progress, which is retired',
        { issues: '3:3-AAAA', workflowStatus: 'in-progress' },
        'Select a new status'
      ],
      [
        "Can't resolve without a reason",
        { issues: '3:3-AAAA', workflowStatus: 'nonactionable' },
        "Select why the issues can't be resolved"
      ],
      [
        'suppression without a period',
        { issues: '3:3-AAAA', workflowStatus: 'suppressed' },
        'Select how long to suppress the issues for'
      ],
      [
        'a resolved issue suppressed',
        {
          issues: ['3:3-AAAA', '3:1-CCCC'],
          workflowStatus: 'suppressed',
          period: '7'
        },
        "Rule 1 is Resolved, so it can't be moved to Suppressed"
      ]
    ])(
      'Should change nothing and explain when there is %s',
      async (_case, payload, message) => {
        const writes = stubBackend()

        const { statusCode, result } = await post({
          form: 'issues',
          ...payload
        })

        expect(statusCode).toBe(statusCodes.badRequest)
        expect(load(result)('.govuk-error-summary').text()).toContain(message)
        expect(writes).toHaveLength(0)
      }
    )

    test('Should keep what was chosen when the form is shown again', async () => {
      stubBackend()

      const { result } = await post({
        form: 'issues',
        issues: '3:1-CCCC',
        workflowStatus: 'nonactionable'
      })

      const $ = load(result)
      expect($('input[value="3:1-CCCC"]').is(':checked')).toBe(true)
      expect($('input[value="3:3-AAAA"]').is(':checked')).toBe(false)
      expect(
        $('input[name="workflowStatus"][value="nonactionable"]').is(':checked')
      ).toBe(true)
    })

    test('Should say so, and change nothing, when an issue has changed since the page was shown', async () => {
      stubBackend({
        onWrite: () =>
          json(
            {
              title: 'Conflict',
              code: 'issue.concurrency_conflict',
              subject: '3-AAAA'
            },
            statusCodes.conflict
          )
      })

      const { statusCode, result } = await post({
        form: 'issues',
        issues: '3:3-AAAA',
        workflowStatus: 'resolved'
      })

      expect(statusCode).toBe(statusCodes.conflict)
      expect(result).toContain(
        'Someone has changed these issues since you opened this page'
      )
    })

    test('Should reject a POST that carries no CSRF token', async () => {
      stubBackend()

      const { statusCode } = await server.inject({
        method: 'POST',
        url: page,
        payload: { form: 'note', text: 'Hello' },
        auth: signedIn
      })

      expect(statusCode).toBe(statusCodes.forbidden)
    })
  })

  describe('Assigning, recording actions and adding notes', () => {
    test('Should assign the holding with the version the page showed', async () => {
      const writes = stubBackend({
        onWrite: () => json({ ...holding, assignedTo: 'Bob Jones', version: 3 })
      })

      const { statusCode, headers } = await post({
        form: 'assignee',
        userId: ids.bob,
        expectedVersion: '2'
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(page)
      expect(writes[0]).toMatchObject({
        method: 'PUT',
        pathname: '/v1/holdings/assignee',
        body: { groupId: 'cts-sam', cph, userId: ids.bob, expectedVersion: 2 }
      })
    })

    test('Should unassign the holding when Unassigned is chosen', async () => {
      const writes = stubBackend({
        onWrite: () => json({ ...holding, assignedTo: null })
      })

      await post({ form: 'assignee', userId: '', expectedVersion: '2' })

      expect(writes[0].body.userId).toBeNull()
    })

    test('Should explain when someone else changed the assignee first', async () => {
      stubBackend({
        onWrite: () =>
          json({ code: 'holding.concurrency_conflict' }, statusCodes.conflict)
      })

      const { statusCode, result } = await post({
        form: 'assignee',
        userId: ids.bob,
        expectedVersion: '2'
      })

      expect(statusCode).toBe(statusCodes.conflict)
      expect(result).toContain(
        'Someone has changed who this holding is assigned to'
      )
    })

    test('Should record each ticked action, without a note', async () => {
      const writes = stubBackend({
        onWrite: () =>
          json(
            { actions: ['Phoned the keeper', 'Updated SAM'], note: null },
            201
          )
      })

      const { statusCode } = await post({
        form: 'actions',
        actionTypes: [ids.phoned, ids.updated],
        note: 'No answer'
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(writes[0]).toMatchObject({
        pathname: '/v1/holdings/actions',
        body: {
          groupId: 'cts-sam',
          cph,
          actionTypeIds: [ids.phoned, ids.updated]
        }
      })
      expect(writes[0].body).not.toHaveProperty('note')
    })

    test('Should ask for an action when none is ticked', async () => {
      const writes = stubBackend()

      const { statusCode, result } = await post({ form: 'actions', note: 'Hi' })

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(result).toContain('Select at least one action')
      expect(writes).toHaveLength(0)
    })

    test.each([
      ['none is ticked', [], undefined, ['Email']],
      [
        'the backend refuses one',
        [ids.phoned],
        () => json({ detail: 'Choose another action' }, 400),
        ['Email', 'Other actions']
      ]
    ])(
      'Should open the first group, and those ticked, when %s',
      async (_, actionTypes, onWrite, open) => {
        stubBackend({ listsNow: categorisedLists, onWrite })

        const { statusCode, result } = await post({
          form: 'actions',
          actionTypes
        })

        expect(statusCode).toBe(statusCodes.badRequest)
        const $ = load(result)
        expect($('.govuk-error-summary a').attr('href')).toBe('#actionTypes')
        expect(
          $('details.app-action-group[open] summary')
            .map((_, summary) => $(summary).text().trim())
            .get()
        ).toEqual(open)
        expect(
          $('input[name="actionTypes"]:checked')
            .map((_, box) => $(box).val())
            .get()
        ).toEqual(actionTypes)
      }
    )

    test('Should add a note, and refuse an empty one', async () => {
      const writes = stubBackend({ onWrite: () => json({ id: 'n3' }, 201) })

      const empty = await post({ form: 'note', text: '   ' })
      const added = await post({ form: 'note', text: ' Rang the keeper ' })

      expect(empty.statusCode).toBe(statusCodes.badRequest)
      expect(empty.result).toContain('Enter a note')
      expect(added.statusCode).toBe(statusCodes.found)
      expect(writes).toHaveLength(1)
      expect(writes[0]).toMatchObject({
        pathname: '/v1/holdings/notes',
        body: { groupId: 'cts-sam', cph, text: 'Rang the keeper' }
      })
    })

    test('Should go back to the Notes tab after adding a note', async () => {
      stubBackend({ onWrite: () => json({ id: 'n3' }, 201) })

      const { statusCode, headers } = await post({
        form: 'note',
        text: 'Rang the keeper'
      })

      expect(statusCode).toBe(statusCodes.found)
      expect(headers.location).toBe(`${page}#notes`)
    })

    test('Should show a refused note again as it was typed, line breaks included', async () => {
      const writes = stubBackend()
      const text = `Rang the keeper.\r\nNo answer.\r\n${'x'.repeat(2000)}`

      const { statusCode, result } = await post({ form: 'note', text })

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(result).toContain('A note can be up to 2,000 characters')
      expect(load(result)('#noteText').text()).toBe(
        text.replaceAll('\r\n', '\n')
      )
      expect(writes).toHaveLength(0)
    })

    test('Should say what was done after the change', async () => {
      stubBackend({ onWrite: () => json({ id: 'n3' }, 201) })

      const added = await post({ form: 'note', text: 'Rang the keeper' })
      const shown = await get(page, { cookie: added.cookies })

      expect(load(shown.result)('.govuk-notification-banner').text()).toContain(
        'Note added'
      )
    })
  })

  describe('Assisted digital and SPOL', () => {
    const assistedDigitalForm =
      'form:has(input[name="form"][value="assisted-digital"])'

    test.each([
      [true, 'Yes', 'yes'],
      [false, 'No', 'no'],
      [null, 'Not recorded', undefined],
      [undefined, 'Not recorded', undefined]
    ])(
      'Should say assisted digital %s is %s, and select it in the form',
      async (assistedDigital, name, choice) => {
        stubBackend({ current: { ...holding, assistedDigital } })

        const $ = load((await get()).result)

        expect($('main').text()).toContain(`Assisted digital: ${name}`)
        expect($('input[name="assistedDigital"]:checked').val()).toBe(choice)
        expect(
          $(`${assistedDigitalForm} input[name="expectedVersion"]`).val()
        ).toBe('2')
      }
    )

    test.each([
      ['yes', true, 'Holding marked as assisted digital'],
      ['no', false, 'Holding marked as not assisted digital']
    ])(
      'Should save %s at the version the page showed, and say so',
      async (choice, flag, message) => {
        const writes = stubBackend({
          onWrite: () => json({ ...holding, assistedDigital: flag, version: 3 })
        })

        const saved = await post({
          form: 'assisted-digital',
          assistedDigital: choice,
          expectedVersion: '2'
        })
        const shown = await get(page, { cookie: saved.cookies })

        expect(saved.statusCode).toBe(statusCodes.found)
        expect(saved.headers.location).toBe(page)
        expect(writes).toEqual([
          expect.objectContaining({
            method: 'PUT',
            pathname: '/v1/holdings/assisted-digital',
            body: {
              groupId: 'cts-sam',
              cph,
              assistedDigital: flag,
              expectedVersion: 2
            }
          })
        ])
        expect(
          load(shown.result)('.govuk-notification-banner').text()
        ).toContain(message)
      }
    )

    test('Should send version 0 for a holding with nothing recorded yet', async () => {
      const writes = stubBackend({
        current: { ...holding, assistedDigital: null, version: 0 }
      })

      const $ = load((await get()).result)
      const version = $(
        `${assistedDigitalForm} input[name="expectedVersion"]`
      ).val()
      await post({
        form: 'assisted-digital',
        assistedDigital: 'no',
        expectedVersion: version
      })

      expect(version).toBe('0')
      expect(writes[0].body).toMatchObject({
        assistedDigital: false,
        expectedVersion: 0
      })
    })

    test.each([
      ['neither is chosen', { expectedVersion: '2' }],
      [
        'the choice is not yes or no',
        { assistedDigital: 'maybe', expectedVersion: '2' }
      ],
      ['the version is missing', { assistedDigital: 'yes' }]
    ])(
      'Should change nothing and ask for yes or no when %s',
      async (_case, payload) => {
        const writes = stubBackend()

        const { statusCode, result } = await post({
          form: 'assisted-digital',
          ...payload
        })

        expect(statusCode).toBe(statusCodes.badRequest)
        const $ = load(result)
        expect($('.govuk-error-summary a').attr('href')).toBe(
          '#assistedDigital'
        )
        expect($('.govuk-error-summary').text()).toContain(
          'Select yes if the holding is assisted digital'
        )
        expect($('#assistedDigital-error').text()).toContain(
          'Select yes if the holding is assisted digital'
        )
        expect(writes).toHaveLength(0)
      }
    )

    test('Should explain, and show the holding as it is now, when it changed since the page was shown', async () => {
      stubBackend({
        current: { ...holding, assistedDigital: false },
        onWrite: () =>
          json({ code: 'holding.concurrency_conflict' }, statusCodes.conflict)
      })

      const { statusCode, result } = await post({
        form: 'assisted-digital',
        assistedDigital: 'yes',
        expectedVersion: '1'
      })

      expect(statusCode).toBe(statusCodes.conflict)
      const $ = load(result)
      expect($('.govuk-error-summary').text()).toContain(
        'Someone has changed this holding since you opened this page. Check whether it is assisted digital and try again.'
      )
      expect($('.govuk-error-summary a').attr('href')).toBe('#assistedDigital')
      expect($('input[name="assistedDigital"]:checked').val()).toBe('no')
    })

    test.each([
      [
        'why',
        { detail: 'expectedVersion must be 0 or more.' },
        'expectedVersion must be 0 or more.'
      ],
      ['that it was not saved', {}, 'Assisted digital could not be saved.']
    ])(
      'Should say %s when the backend refuses it, keeping the choice',
      async (_case, problem, message) => {
        stubBackend({
          onWrite: () =>
            json({ title: 'Bad request', ...problem }, statusCodes.badRequest)
        })

        const { statusCode, result } = await post({
          form: 'assisted-digital',
          assistedDigital: 'yes',
          expectedVersion: '2'
        })

        expect(statusCode).toBe(statusCodes.badRequest)
        const $ = load(result)
        expect($('.govuk-error-summary').text()).toContain(message)
        expect($('input[name="assistedDigital"]:checked').val()).toBe('yes')
      }
    )

    test('Should answer page not found when no issue in the group has the CPH any more', async () => {
      stubBackend({
        onWrite: () =>
          json(
            { title: 'Not found', code: 'holding.not_found' },
            statusCodes.notFound
          )
      })

      const { statusCode } = await post({
        form: 'assisted-digital',
        assistedDigital: 'yes',
        expectedVersion: '2'
      })

      expect(statusCode).toBe(statusCodes.notFound)
    })

    test.each([
      [
        '2026-11-20T10:15:00Z',
        [
          'Changed in Cleanse on 20 November 2026. SPOL imports no longer update this holding.'
        ]
      ],
      [null, []]
    ])(
      'Should say whether SPOL imports still update the holding, locked at %s',
      async (spolLockedAtUtc, insets) => {
        stubBackend({ current: { ...holding, spolLockedAtUtc } })

        const $ = load((await get()).result)

        expect(
          $('.govuk-inset-text')
            .map((_, inset) => $(inset).text().trim())
            .get()
        ).toEqual(insets)
      }
    )

    test('Should show an issue from SPOL with when SPOL received it, and that the rules leave it alone', async () => {
      const fromSpol = {
        cph,
        ruleNumber: '4',
        errorCode: '04',
        errorDescription: 'Keeper email missing',
        spolItemId: 31887,
        fsaNumber: 'FSA-0001'
      }
      stubBackend({
        current: {
          ...holding,
          issues: [
            issue('4-SPOL', '4', 'todo', {
              spolExclusive: true,
              externalReceivedAtUtc: '2026-09-01T08:00:00Z',
              context: fromSpol
            }),
            issue('5-SPOL', '5', 'todo', {
              spolExclusive: true,
              externalReceivedAtUtc: null,
              context: { ...fromSpol, ruleNumber: '5' }
            }),
            issue('3-AAAA', '3', 'todo', { spolExclusive: false })
          ]
        }
      })

      const $ = load((await get()).result)
      const card = (id) => $(`#issue-${id}`)
      const ruleLine = (id) =>
        card(id)
          .find('.app-secondary-text')
          .first()
          .text()
          .replace(/\s+/g, ' ')
          .trim()

      expect(ruleLine('4-SPOL')).toBe(
        'Rule 4, error code 04, received in SPOL 1 September 2026 From SPOL'
      )
      expect(ruleLine('5-SPOL')).toBe(
        'Rule 5, error code 04, received in SPOL 12 October 2026 From SPOL'
      )
      expect(ruleLine('3-AAAA')).toBe(
        'Rule 3, error code 03, first raised 12 October 2026'
      )
      const spolOnly =
        'Created from the SPOL dataset. The overnight rules do not update or close it.'
      expect(card('4-SPOL').text()).toContain(spolOnly)
      expect(card('3-AAAA').text()).not.toContain(spolOnly)
      expect(card('4-SPOL').text()).toContain('SPOL gave no SAM details.')
      expect(card('4-SPOL').text()).not.toContain(
        'SAM holds no holding for this CPH.'
      )
      expect(
        card('4-SPOL')
          .find('.govuk-summary-list__row')
          .map((_, row) => $(row).text().replace(/\s+/g, ' ').trim())
          .get()
      ).toEqual(['SPOL item 31887', 'FSA number FSA-0001'])
    })

    test('Should show changes to assisted digital, and actions from SPOL, in the history', async () => {
      stubBackend({
        current: {
          ...holding,
          history: [
            {
              kind: 'assisted-digital-changed',
              atUtc: '2026-11-25T10:00:00Z',
              actorDisplayName: 'Alice Smith',
              assistedDigital: true,
              actions: []
            },
            {
              kind: 'assisted-digital-changed',
              atUtc: '2026-11-24T10:00:00Z',
              actorDisplayName: 'Bob Jones',
              assistedDigital: false,
              actions: []
            },
            {
              kind: 'assisted-digital-changed',
              atUtc: '2026-11-23T10:00:00Z',
              actorDisplayName: 'Bob Jones',
              assistedDigital: null,
              actions: []
            },
            {
              kind: 'actions-recorded',
              atUtc: '2026-11-02T00:00:00Z',
              actorDisplayName: 'Alice Smith (from SPOL)',
              actions: ['Letter sent', 'Phone call']
            },
            {
              kind: 'actions-recorded',
              atUtc: '2026-11-01T00:00:00Z',
              actorDisplayName: 'SPOL',
              actions: ['Phone call']
            }
          ]
        }
      })

      const $ = load((await get()).result)

      expect(
        $('#history table tbody tr')
          .map((_, row) => [
            [
              $(row).find('td').eq(1).text().trim(),
              $(row).find('td').last().text().trim()
            ]
          ])
          .get()
      ).toEqual([
        ['Alice Smith', 'Marked as assisted digital'],
        ['Bob Jones', 'Marked as not assisted digital'],
        ['Bob Jones', 'Assisted digital not recorded'],
        ['Alice Smith (from SPOL)', 'Actions: Letter sent, Phone call'],
        ['SPOL', 'Actions: Phone call']
      ])
    })
  })
})
