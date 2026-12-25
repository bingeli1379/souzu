import { createRestClient, type RestClient } from '@souzu/rest-client'

export class GitLabHttpError extends Error {
  override name = 'GitLabHttpError'
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export function createHttp(baseUrl: string, token: string): RestClient {
  return createRestClient({
    base: `${baseUrl}/api/v4`,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
}
