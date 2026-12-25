import { createRestClient, type RestClient } from '@souzu/rest-client'

export class GitHubHttpError extends Error {
  override name = 'GitHubHttpError'
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export function createHttp(token: string): RestClient {
  return createRestClient({
    base: 'https://api.github.com',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  })
}
