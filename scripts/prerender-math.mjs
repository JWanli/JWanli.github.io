import { mathjax } from 'mathjax-full/js/mathjax.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)
const document = mathjax.document('', {
  InputJax: new TeX({ formatError: (_, error) => { throw error } }),
  // Standalone paths need neither a font download nor a shared DOM font cache.
  OutputJax: new SVG({ fontCache: 'none' })
})

export function prerenderMath() {
  return {
    name: 'prerender-fixed-math',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.vue') || !code.includes('class="math-formula" v-pre')) return
      return code.replace(/(<div class="math-formula" v-pre[^>]*>)([\s\S]*?)<\/div>/g, (_, opening, content) => {
        const match = content.trim().match(/^\\\[([\s\S]*?)\\\]$/)
        if (!match) throw new Error(`Expected a display TeX formula in ${id}`)
        const tex = match[1].trim()
        const container = document.convert(tex, { display: true })
        const svg = adaptor.firstChild(container)
        adaptor.removeAttribute(svg, 'aria-hidden')
        adaptor.setAttribute(svg, 'role', 'img')
        adaptor.setAttribute(svg, 'aria-label', tex)
        return `${opening}${adaptor.outerHTML(svg)}</div>`
      })
    }
  }
}
