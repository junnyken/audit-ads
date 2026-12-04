// Source-only contract. Run with node --test in the required OS sandbox.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
const readView = name => readFileSync(new URL(`../views/${name}.tsx`, import.meta.url), 'utf8')
function block(selector) {
  const start = css.indexOf(`${selector} {`)
  assert.ok(start >= 0, `Missing selector: ${selector}`)
  return css.slice(start, css.indexOf('}', start))
}
function token(rule, name) {
  const value = rule.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]
  assert.ok(value, `Missing token: ${name}`)
  return value
}
function rgb(value) {
  if (value.startsWith('#')) return value.slice(1).match(/../g).map(c => parseInt(c, 16) / 255)
  const [h, s0, l0] = value.match(/[\d.]+/g).map(Number)
  const s = s0 / 100, l = l0 / 100, a = s * Math.min(l, 1 - l)
  return [0, 8, 4].map(n => {
    const k = (n + h / 30) % 12
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  })
}
function luminance(color) {
  return rgb(color).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

for (const [theme, baseSelector, scopeSelector] of [
  ['Light', '.light', '.group-backup-contrast'],
  ['Obsidian', '.dark[data-palette="obsidian"]', '.dark .group-backup-contrast'],
  ['Emerald', '.dark[data-palette="emerald"]', '.dark[data-palette="emerald"] .group-backup-contrast'],
]) {
  test(`${theme}: scoped CSS text, border and focus contrast`, () => {
    const base = block(baseSelector), scoped = block(scopeSelector)
    for (const name of ['gb-primary', 'gb-primary-hover']) {
      assert.ok(contrast('#ffffff', token(scoped, name)) >= 4.5, `${theme} ${name}`)
    }
    for (const surface of ['background', 'card', 'popover']) {
      const bg = token(base, surface)
      assert.ok(contrast(token(scoped, 'gb-error'), bg) >= 4.5, `${theme} error/${surface}`)
      for (const name of ['gb-border', 'gb-focus']) {
        assert.ok(contrast(token(scoped, name), bg) >= 3, `${theme} ${name}/${surface}`)
      }
    }
  })
}

test('scope includes Group descendants, portaled confirmation and Backup only', () => {
  const groups = readView('GroupsTab'), backup = readView('BackupSettings')
  assert.match(groups, /<section className="group-backup-contrast /)
  assert.match(groups, /<DialogContent className="group-backup-contrast"/)
  assert.match(backup, /<section className="group-backup-contrast /)
  assert.match(block('.group-backup-contrast button.bg-primary'), /color: #ffffff;/)
  assert.match(block('.group-backup-contrast button.bg-primary'), /background-color: var\(--gb-primary\);/)
  assert.match(block('.group-backup-contrast button.bg-primary'), /border: 1px solid var\(--gb-border\);/)
  assert.match(block('.group-backup-contrast button.bg-primary:hover'), /background-color: var\(--gb-primary-hover\);/)
  assert.match(block('.group-backup-contrast button.bg-primary:focus-visible'), /outline: 2px solid var\(--gb-focus\);/)
  assert.match(block('.group-backup-contrast button.bg-primary:focus-visible'), /outline-offset: 2px;/)
  assert.match(block('.group-backup-contrast [role="alert"]'), /color: var\(--gb-error\);/)
})
