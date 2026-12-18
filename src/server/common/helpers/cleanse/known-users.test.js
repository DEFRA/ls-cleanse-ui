import { vi } from 'vitest'
import { knownUsers, userOptions } from './known-users.js'

describe('Known user choices', () => {
  test('loads all pages, including users beyond the first fifty', async () => {
    const first = Array.from({ length: 50 }, (_, index) => ({
      id: `${index}`,
      fullName: `User ${index}`
    }))
    const last = { id: 'last-user', fullName: 'Last User' }
    const client = {
      searchUsers: vi
        .fn()
        .mockResolvedValueOnce({ items: first, totalCount: 51 })
        .mockResolvedValueOnce({ items: [last], totalCount: 51 })
    }
    expect(await knownUsers(client)).toEqual([...first, last])
    expect(client.searchUsers.mock.calls[1][0].pageNumber).toBe(2)
  })

  test('fails explicitly for incomplete directory responses', async () => {
    await expect(
      knownUsers({
        searchUsers: async () => ({ items: [], totalCount: 2 })
      })
    ).rejects.toThrow('incomplete page')
  })

  test('loads every page without any Entra scope', async () => {
    const client = {
      searchUsers: vi.fn().mockResolvedValue({ items: [], totalCount: 0 })
    }
    await knownUsers(client)
    expect(client.searchUsers).toHaveBeenCalledWith({
      pageNumber: 1,
      pageSize: 50
    })
  })

  test('disambiguates duplicate names by email, or by ID without one', () => {
    const options = userOptions(
      [
        { id: 'first', fullName: 'Same Name', email: 'same.name@example.test' },
        { id: 'second', fullName: 'same name' },
        { id: 'third', fullName: 'Unique Name' }
      ],
      'second'
    )
    expect(options[0].text).toBe('Same Name (same.name@example.test)')
    expect(options[1]).toMatchObject({
      text: 'same name (second)',
      selected: true
    })
    expect(options[2].text).toBe('Unique Name')
  })

  test('offers only people who can be assigned, and whoever is chosen already', () => {
    const users = [
      { id: 'admin', fullName: 'Admin Only', isAssignable: false },
      { id: 'caseworker', fullName: 'Case Worker', isAssignable: true },
      { id: 'older', fullName: 'From An Older Backend' }
    ]
    expect(userOptions(users, '').map((option) => option.value)).toEqual([
      'caseworker',
      'older'
    ])
    expect(userOptions(users, 'admin')[0]).toEqual({
      value: 'admin',
      text: "Admin Only (can't be assigned)",
      selected: true
    })
  })
})
