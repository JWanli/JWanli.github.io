import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Only preload the route the visitor actually opened. Hash fragments never
// reach Pages, so the HTML selects the hints before Vue Router starts up.
export function routeHints(apiUrl) {
  const catalog = JSON.stringify(JSON.parse(readFileSync('public/data/events.json', 'utf8')))
  const version = createHash('sha256').update(catalog).digest('hex').slice(0, 12)
  const catalogPath = 'data/events.json?v=' + version
  return {
    name: 'ratings-route-hints',
    apply: 'build',
    config: () => ({ define: { 'import.meta.env.EVENT_CATALOG': JSON.stringify(catalogPath) } }),
    writeBundle({ dir }) {
      // Keep the reviewed, human-readable source intact.
      writeFileSync(join(dir, 'data/events.json'), catalog)
    },
    transformIndexHtml(html, { bundle }) {
      const chunks = Object.values(bundle).filter(file => file.type === 'chunk')
      const initial = new Set(chunks.filter(chunk => chunk.isEntry).flatMap(chunk => chunk.imports))
      function assetsFor(name) {
        const assets = new Set()
        const visit = chunk => {
          if (!chunk || chunk.isEntry || initial.has(chunk.fileName) || assets.has(chunk.fileName)) return
          assets.add(chunk.fileName)
          for (const css of chunk.viteMetadata.importedCss) assets.add(css)
          for (const dep of chunk.imports) visit(bundle[dep])
        }
        visit(chunks.find(chunk => chunk.name === name))
        return [...assets]
      }
      const routes = { rank: assetsFor('Leaderboard'), events: assetsFor('Events'), profile: assetsFor('Profile'), info: assetsFor('Info') }
      // Place the hints before blocking stylesheets, after the charset declaration.
      return html.replace('<!-- route-hints -->', `<script>(() => {
          const route = location.hash.slice(2).split(/[/?]/)[0]
          const assets = ${JSON.stringify(routes)}[route]
          if (!Array.isArray(assets)) return
          const hint = (rel, href, as) => {
            const link = document.createElement('link')
            link.rel = rel
            link.crossOrigin = 'anonymous'
            if (as) link.as = as
            link.href = href
            document.head.appendChild(link)
          }
          if (route === 'rank' || route === 'profile') hint('preconnect', ${JSON.stringify(new URL(apiUrl).origin)})
          if (route === 'events' || route === 'profile') {
            window.__dqCatalogRequest = fetch(${JSON.stringify('/' + catalogPath)})
            window.__dqCatalogRequest.catch(() => {})
          }
          for (const file of assets) {
            if (file.endsWith('.css')) hint('preload', '/' + file, 'style')
            else hint('modulepreload', '/' + file)
          }
        })()</script>`)
    }
  }
}
