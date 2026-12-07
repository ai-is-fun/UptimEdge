import { describe, expect, it } from 'vitest'
import { sanitizeFooterHtml, sanitizeSafeUrl } from '@/utils/sanitize'

describe('sanitizeSafeUrl', () => {
  it('allows https, http, mailto, relative paths, and anchors', () => {
    expect(sanitizeSafeUrl('https://example.com/status')).toBe('https://example.com/status')
    expect(sanitizeSafeUrl('http://localhost:8787')).toBe('http://localhost:8787')
    expect(sanitizeSafeUrl('mailto:ops@example.com')).toBe('mailto:ops@example.com')
    expect(sanitizeSafeUrl('/s/default')).toBe('/s/default')
    expect(sanitizeSafeUrl('#section')).toBe('#section')
  })

  it('rejects dangerous schemes, obfuscated protocols, protocol-relative URLs, and blanks', () => {
    expect(sanitizeSafeUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeSafeUrl('JaVaScRiPt:alert(1)')).toBeNull()
    expect(sanitizeSafeUrl('java\nscript:alert(1)')).toBeNull()
    expect(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(sanitizeSafeUrl('vbscript:msgbox(1)')).toBeNull()
    expect(sanitizeSafeUrl('//evil.example/phish')).toBeNull()
    expect(sanitizeSafeUrl('   ')).toBeNull()
    expect(sanitizeSafeUrl(null)).toBeNull()
    expect(sanitizeSafeUrl(undefined)).toBeNull()
  })
})

describe('sanitizeFooterHtml', () => {
  it('strips script, iframe, svg event handlers, and javascript anchor hrefs', () => {
    const dirty =
      '<b>Status</b><script>alert(1)<' +
      '/script><iframe srcdoc="<p>bad</p>"></iframe>' +
      '<svg onload="alert(2)"></svg><a href="javascript:alert(3)" onclick="evil()">bad</a>'
    const clean = sanitizeFooterHtml(dirty)
    expect(clean).toContain('<b>Status</b>')
    expect(clean).not.toContain('<script')
    expect(clean).not.toContain('alert(1)')
    expect(clean).not.toContain('<iframe')
    expect(clean).not.toContain('<svg')
    expect(clean).not.toContain('javascript:')
    expect(clean).not.toContain('onclick')
    expect(clean).toContain('<a>bad</a>')
  })

  it('keeps safe links and adds target/rel for external URLs only', () => {
    const html =
      '<p>Run by <a href="https://example.com" class="link" title="Org"><strong>Acme</strong></a>' +
      ' · <a href="/incidents">Incidents</a></p>'
    const clean = sanitizeFooterHtml(html)
    expect(clean).toContain('href="https://example.com"')
    expect(clean).toContain('target="_blank"')
    expect(clean).toContain('rel="noopener noreferrer"')
    expect(clean).toContain('<strong>Acme</strong>')
    expect(clean).toContain('href="/incidents"')
    expect(clean).not.toMatch(/href="\/incidents"[^>]*target="_blank"/)
  })

  it('unwraps disallowed container elements cleanly while keeping safe text', () => {
    const clean = sanitizeFooterHtml('<div><span>Safe text</span></div>')
    expect(clean).toBe('<span>Safe text</span>')
  })
})
