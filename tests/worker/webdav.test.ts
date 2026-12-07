import { describe, expect, it } from 'vitest'
import { sanitizeFilenamePrefix } from '@shared/schemas/settings'
import { parseWebDavPropfindXml } from '../../worker/services/webdav'

describe('worker/services/webdav', () => {
  it('sanitizes filename prefixes safely', () => {
    expect(sanitizeFilenamePrefix(undefined)).toBe('uptimedge-backup')
    expect(sanitizeFilenamePrefix('   ')).toBe('uptimedge-backup')
    expect(sanitizeFilenamePrefix('---my/backup prefix!---')).toBe('my-backup-prefix')
    expect(sanitizeFilenamePrefix('prod_edge.v1')).toBe('prod_edge.v1')
  })

  it('parses PROPFIND XML responses, filters non-json/dir entries, decodes entities, and sorts newest first', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
    <D:multistatus xmlns:D="DAV:">
      <D:response>
        <D:href>/dav/uptimedge/</D:href>
        <D:propstat><D:prop><D:getcontentlength>0</D:getcontentlength></D:prop></D:propstat>
      </D:response>
      <D:response>
        <D:href>/dav/uptimedge/notes.txt</D:href>
        <D:propstat><D:prop><D:getcontentlength>12</D:getcontentlength></D:prop></D:propstat>
      </D:response>
      <D:response>
        <D:href>https://cloud.example.com/dav/uptimedge/backup-old.json</D:href>
        <D:propstat>
          <D:prop>
            <D:getcontentlength>1024</D:getcontentlength>
            <D:getlastmodified>Mon, 01 Dec 2025 10:00:00 GMT</D:getlastmodified>
          </D:prop>
        </D:propstat>
      </D:response>
      <response>
        <href>/dav/uptimedge/backup%20new&#x21;.json</href>
        <propstat>
          <prop>
            <getcontentlength>2048</getcontentlength>
            <getlastmodified>Tue, 02 Dec 2025 10:00:00 GMT</getlastmodified>
          </prop>
        </propstat>
      </response>
    </D:multistatus>`

    const files = parseWebDavPropfindXml(xml, '/dav/uptimedge/')
    expect(files).toEqual([
      {
        name: 'backup new!.json',
        size: 2048,
        lastModified: 'Tue, 02 Dec 2025 10:00:00 GMT',
      },
      {
        name: 'backup-old.json',
        size: 1024,
        lastModified: 'Mon, 01 Dec 2025 10:00:00 GMT',
      },
    ])
  })
})
