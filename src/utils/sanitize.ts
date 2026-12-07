const SAFE_PROTOCOL_RE = /^(?:https?:|mailto:)/i

export function sanitizeSafeUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  // Allow relative URLs starting with / or # (but block protocol-relative //)
  if ((trimmed.startsWith('/') && !trimmed.startsWith('//')) || trimmed.startsWith('#')) {
    return trimmed
  }

  // Strip ASCII control chars & whitespace before protocol check
  let normalized = ''
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i)
    const ch = trimmed[i]
    if (code > 0x1f && code !== 0x7f && !/\s/.test(ch)) {
      normalized += ch
    }
  }
  if (!SAFE_PROTOCOL_RE.test(normalized)) {
    return null
  }

  try {
    const parsed = new URL(trimmed)
    if (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    ) {
      return trimmed
    }
    return null
  } catch {
    return null
  }
}

const ALLOWED_TAGS = new Set([
  'a',
  'b',
  'strong',
  'i',
  'em',
  'u',
  'span',
  'br',
  'p',
  'small',
  'code',
])

const DROP_SUBTREE_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math'])

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === 3) {
    return doc.createTextNode(node.textContent ?? '')
  }
  if (node.nodeType !== 1) {
    return null
  }

  const el = node as Element
  const tag = el.tagName.toLowerCase()
  if (DROP_SUBTREE_TAGS.has(tag)) {
    return null
  }

  if (!ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment()
    for (const child of Array.from(el.childNodes)) {
      const clean = sanitizeNode(child, doc)
      if (clean) frag.appendChild(clean)
    }
    return frag
  }

  const cleanEl = doc.createElement(tag)
  const titleAttr = el.getAttribute('title')
  if (titleAttr) cleanEl.setAttribute('title', titleAttr)

  const classAttr = el.getAttribute('class')
  if (classAttr) cleanEl.setAttribute('class', classAttr)

  if (tag === 'a') {
    const safeHref = sanitizeSafeUrl(el.getAttribute('href'))
    if (safeHref) {
      cleanEl.setAttribute('href', safeHref)
      if (!safeHref.startsWith('/') && !safeHref.startsWith('#')) {
        cleanEl.setAttribute('target', '_blank')
        cleanEl.setAttribute('rel', 'noopener noreferrer')
      }
    }
  }

  if (tag !== 'br') {
    for (const child of Array.from(el.childNodes)) {
      const clean = sanitizeNode(child, doc)
      if (clean) cleanEl.appendChild(clean)
    }
  }

  return cleanEl
}

export function sanitizeFooterHtml(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''

  if (typeof DOMParser === 'undefined' || typeof document === 'undefined') {
    return escapeHtmlText(trimmed)
  }

  const parser = new DOMParser()
  const parsedDoc = parser.parseFromString(trimmed, 'text/html')
  const container = parsedDoc.createElement('div')

  for (const child of Array.from(parsedDoc.body.childNodes)) {
    const clean = sanitizeNode(child, parsedDoc)
    if (clean) container.appendChild(clean)
  }

  return container.innerHTML
}
