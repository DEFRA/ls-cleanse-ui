/**
 * Every page of the directory, so users beyond the first page remain assignable and filterable.
 * It includes people who have not signed in yet, whatever the sign-in mode.
 */
export async function knownUsers(client) {
  const users = []
  let pageNumber = 1
  let totalCount
  do {
    const page = await client.searchUsers({ pageNumber, pageSize: 50 })
    if (!Array.isArray(page.items) || !Number.isSafeInteger(page.totalCount)) {
      throw new Error('The user directory returned an invalid page')
    }
    users.push(...page.items)
    totalCount = page.totalCount
    if (users.length < totalCount && page.items.length === 0) {
      throw new Error('The user directory returned an incomplete page')
    }
    pageNumber++
  } while (users.length < totalCount)
  return users
}

/**
 * The people holdings can be given to, and whoever is chosen already even if they no longer can
 * be, so a form never quietly drops them. People who share a name are told apart by email, or by
 * ID when no email is recorded.
 */
export function userOptions(users, selected) {
  const offered = users.filter(
    (user) => user.isAssignable !== false || user.id === selected
  )
  const nameCounts = new Map()
  for (const user of offered) {
    const name = user.fullName.trim().toLowerCase()
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
  }
  return offered.map((user) => {
    const name =
      nameCounts.get(user.fullName.trim().toLowerCase()) > 1
        ? `${user.fullName} (${user.email ?? user.id})`
        : user.fullName
    return {
      value: user.id,
      text: user.isAssignable === false ? `${name} (can't be assigned)` : name,
      selected: selected === user.id
    }
  })
}
