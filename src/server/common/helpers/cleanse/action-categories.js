import { CleanseApiError } from './client.js'

/**
 * The action categories. A backend from before they were added has no such list and answers 404,
 * which is read as none, so the pages that offer action types keep working whichever of the front
 * end and the backend is deployed first.
 */
export async function listActionCategories(client, options) {
  try {
    return await client.listCodedValues('action-categories', options)
  } catch (error) {
    if (error instanceof CleanseApiError && error.status === 404) {
      return []
    }
    throw error
  }
}
