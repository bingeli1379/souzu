import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createRestClient } from './rest-client'

describe('the rest client', () => {
  afterEach(() => vi.unstubAllGlobals())

  it("keeps a page that is not JSON as text, with its status, as a proxy's 502", async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Bad gateway</html>', { status: 502 }))
    const res = await createRestClient({ base: 'https://api.example', headers: {} })('GET', '/user')
    expect(res).toMatchObject({ status: 502, body: '<html>Bad gateway</html>' })
  })
})
