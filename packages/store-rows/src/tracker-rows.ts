import type { Attachment, Comment, CommentAuthor, CommentKind } from '@souzu/core'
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
