import {
  InvalidInput,
  type Attachment,
  type Comment,
  type CommentAuthor,
  type CommentKind,
} from '@souzu/core'
import type { Row } from './store-rows'

export function toComment(row: Row): Comment {
  return {
    id: String(row['id']),
    target: String(row['target']),
    author: row['author'] as CommentAuthor,
    ...(typeof row['author_name'] === 'string' ? { authorName: row['author_name'] } : {}),
    kind: row['kind'] as CommentKind,
    body: String(row['body']),
    createdAt: String(row['created_at']),
  }
}

export const ATTACHMENT_COLUMNS = 'id, target, filename, mime_type, size, created_at'

export function toAttachment(row: Row): Attachment {
  return {
    id: String(row['id']),
    target: String(row['target']),
    filename: String(row['filename']),
    mimeType: String(row['mime_type']),
    size: Number(row['size']),
    createdAt: String(row['created_at']),
  }
}

// Comment and attachment ids are bigints in postgres, mysql and mssql: one that is not a
// number names nothing.
export const isNumericId = (id: string): boolean => /^\d+$/.test(id)

// The ref a new unit brings along, or the next of the tracker's own (D229). One with the
// tracker's prefix could be a number it gives out later.
export function refFor(given: string | undefined, prefix: string, next: () => string): string
export function refFor(
  given: string | undefined,
  prefix: string,
  next: () => Promise<string>,
): Promise<string> | string
export function refFor(
  given: string | undefined,
  prefix: string,
  next: () => string | Promise<string>,
): string | Promise<string> {
  if (given === undefined) return next()
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(given))
    throw new InvalidInput(`"${given}" is not a ref such as KAN-12`)
  if (given.startsWith(`${prefix}-`))
    throw new InvalidInput(
      `${given} could clash with a card this board numbers itself: its refs start with ${prefix} too`,
    )
  return given
}
