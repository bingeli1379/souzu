// One call to a REST API: the body it answered, and the next page when there is one.
export interface RestResponse {
  status: number
  body: unknown
  next?: string
}

// Paths are the API's own, /repos/o/r/issues, or a full next-page URL the API handed back.
export type RestClient = (method: string, path: string, body?: unknown) => Promise<RestResponse>

export interface RestClientOptions {
  // Put in front of a path that is not a full URL, e.g. https://api.github.com.
  base: string
  headers: Record<string, string>
}

// A request that never answers would hold the poll round with it.
const TIMEOUT_MS = 30_000

export function createRestClient({ base, headers }: RestClientOptions): RestClient {
  return async (method, path, body) => {
    const res = await fetch(/^https?:\/\//.test(path) ? path : `${base}${path}`, {
      method,
      headers: {
        ...headers,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const next = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') ?? '')?.[1]
    const text = await res.text()
    let parsed: unknown
    try {
      parsed = text === '' ? undefined : (JSON.parse(text) as unknown)
    } catch {
      // A proxy's error page, e.g. a 502 in HTML: kept as text, so the status still tells
      // which request failed and how.
      parsed = text
    }
    return {
      status: res.status,
      body: parsed,
      ...(next === undefined ? {} : { next }),
    }
  }
}

// Every page of a GET, following each answer's next link until there is none.
export async function* pages(client: RestClient, path: string): AsyncGenerator<RestResponse> {
  for (let next: string | undefined = path; next !== undefined;) {
    const res: RestResponse = await client('GET', next)
    yield res
    next = res.next
  }
}
