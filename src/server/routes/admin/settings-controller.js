import { CleanseApiError } from '#/server/common/helpers/cleanse/client.js'

const path = '/admin/settings'
const maxMinimumIssueAgeDays = 365

/** The number of days typed, or the message saying why it is not one. */
function readMinimumIssueAge(value) {
  const text = String(value ?? '').trim()

  if (!text) {
    return { error: 'Enter the minimum issue age' }
  }
  if (!/^-?\d+$/.test(text)) {
    return { error: 'Minimum issue age must be a whole number, like 14' }
  }

  const days = Number(text)
  if (days < 0 || days > maxMinimumIssueAgeDays) {
    return {
      error: `Minimum issue age must be between 0 and ${maxMinimumIssueAgeDays} days`
    }
  }

  return { days }
}

async function render(
  request,
  h,
  { value, rule04, error, statusCode = 200 } = {}
) {
  const settings =
    value === undefined ? await request.cleanse.getSettings() : null
  const flash = request.yar.flash('notification')

  return h
    .view('admin/settings', {
      pageTitle: 'Settings',
      minimumIssueAgeDays: value ?? settings.minimumIssueAgeDays,
      rule04IncludeSamKeepers:
        rule04?.includeSamKeepers ?? settings?.rule04IncludeSamKeepers === true,
      rule04IncludeCtsLocationEmail:
        rule04?.includeCtsLocationEmail ??
        settings?.rule04IncludeCtsLocationEmail === true,
      error,
      notification: flash.length ? flash[0] : null
    })
    .code(statusCode)
}

/** The email rule boxes ticked. An unticked box is not posted at all, so it reads as off. */
function readRule04(payload) {
  const ticked = [payload?.rule04 ?? []].flat()
  return {
    includeSamKeepers: ticked.includes('includeSamKeepers'),
    includeCtsLocationEmail: ticked.includes('includeCtsLocationEmail')
  }
}

/** What the banner says was saved: the age, and which emails the email rules now count. */
function describeSaved(days, rule04) {
  const age = `Minimum issue age set to ${days} ${days === 1 ? 'day' : 'days'}.`
  const keepers = rule04.includeSamKeepers
    ? "Rule 4 counts SAM keepers' emails."
    : "Rule 4 does not count SAM keepers' emails."
  const location = rule04.includeCtsLocationEmail
    ? 'Rules 4, 6 and 12 count the CTS location email.'
    : 'Rules 4, 6 and 12 do not count the CTS location email.'

  return `${age} ${keepers} ${location}`
}

export const settingsController = {
  handler: (request, h) => render(request, h)
}

export const updateSettingsController = {
  async handler(request, h) {
    const value = String(request.payload?.minimumIssueAgeDays ?? '').trim()
    const rule04 = readRule04(request.payload)
    const { days, error } = readMinimumIssueAge(value)
    if (error) {
      return render(request, h, { value, rule04, error, statusCode: 400 })
    }

    try {
      await request.cleanse.updateSettings({
        minimumIssueAgeDays: days,
        rule04IncludeSamKeepers: rule04.includeSamKeepers,
        rule04IncludeCtsLocationEmail: rule04.includeCtsLocationEmail
      })
    } catch (failure) {
      if (failure instanceof CleanseApiError && failure.status === 400) {
        return render(request, h, {
          value,
          rule04,
          error: failure.detail ?? 'Check the minimum issue age and try again',
          statusCode: 400
        })
      }
      throw failure
    }

    request.yar.flash('notification', describeSaved(days, rule04))
    return h.redirect(path)
  }
}
