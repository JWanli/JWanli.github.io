import { onBeforeUnmount } from 'vue'
import { prefetchRoute } from '../router/loaders.js'

export function useLinkPrefetch() {
  let timer, activeLink
  function cancelPrefetch(event) {
    if (event?.relatedTarget && activeLink?.contains(event.relatedTarget)) return
    clearTimeout(timer)
    activeLink = undefined
  }
  function schedulePrefetch(event) {
    const connection = navigator.connection
    if (event.pointerType === 'touch' || connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '')) return
    const link = event.target.closest?.('a[href]')
    if (!link || link === activeLink || link.target === '_blank' || link.hasAttribute('download')) return
    const url = new URL(link.href, location.href)
    if (url.origin !== location.origin || url.pathname !== location.pathname || !url.hash.startsWith('#/')) return
    cancelPrefetch()
    activeLink = link
    // A brief pause avoids downloads when the pointer just passes over links.
    timer = setTimeout(() => prefetchRoute(url.hash.slice(1).split('?')[0]), 120)
  }
  onBeforeUnmount(cancelPrefetch)
  return { schedulePrefetch, cancelPrefetch }
}
