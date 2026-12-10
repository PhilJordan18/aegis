import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

function keyframes(source: string, name: string): string {
  const start = source.indexOf(`@keyframes ${name}`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1)
  }
  throw new Error(`unterminated @keyframes ${name}`)
}

// The loading sheens run for as long as a page waits. Animating a layout property re-ran
// layout and paint on the main thread every frame: the route-change long tasks of #268 QA.
describe('loading sheens animate on the compositor only', () => {
  it.each([
    ['src/styles/glass.css', 'ag-sheen'],
    ['src/ui/button.css', 'ag-btn-sheen'],
  ])('%s @keyframes %s changes transform and nothing else', (path, name) => {
    const block = keyframes(css(path), name)
    const properties = [...block.matchAll(/([a-z-]+)\s*:/g)].map((match) => match[1])
    expect(properties.length).toBeGreaterThan(0)
    expect(new Set(properties)).toEqual(new Set(['transform']))
  })
})
