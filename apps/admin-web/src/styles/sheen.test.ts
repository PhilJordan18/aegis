import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

function block(source: string, header: string): string {
  const start = source.indexOf(header)
  expect(start, header).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1)
  }
  throw new Error(`unterminated ${header}`)
}

// #268 QA, item 10. Animating a layout property re-ran layout and paint on every frame; a moving band inside the
// glass made the compositor re-blur every card on every frame while a page loaded.
describe('loading sheens', () => {
  it('the skeleton band is static', () => {
    const glass = css('src/styles/glass.css')
    expect(block(glass, '.ag-sk::after')).not.toMatch(/animation/)
    expect(glass).not.toContain('@keyframes ag-sheen')
  })

  it('the busy-button band moves by transform and nothing else', () => {
    const keyframes = block(css('src/ui/button.css'), '@keyframes ag-btn-sheen')
    const properties = [...keyframes.matchAll(/([a-z-]+)\s*:/g)].map((match) => match[1])
    expect(properties.length).toBeGreaterThan(0)
    expect(new Set(properties)).toEqual(new Set(['transform']))
  })
})
