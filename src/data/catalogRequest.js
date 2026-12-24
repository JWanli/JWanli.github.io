const path = import.meta.env?.EVENT_CATALOG || 'data/events.json'
export const catalogUrl = (import.meta.env?.BASE_URL || '/') + path

// A direct visit starts this download in HTML. In-app navigation starts it
// before importing the view. Use the response once, including a failed first
// response, so an explicit retry always makes a fresh request.
let first = globalThis.__dqCatalogRequest
delete globalThis.__dqCatalogRequest
let started = Boolean(first)

export function startCatalog() {
  if (started) return
  started = true
  first = fetch(catalogUrl)
  first.catch(() => {}) // The view reports the error when it consumes first.
}

export function requestCatalog(url, options) {
  const request = first
  first = undefined
  return request ?? fetch(url, options)
}
