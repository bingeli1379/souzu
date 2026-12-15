export interface Person {
  id: string
  name: string
  // A picture anyone can load, without signing in to the tracker.
  avatar?: string
}

// Every row a round avatar of one size, so they line up: the picture, else the initials the
// avatar makes of the name, as Jira shows someone without one.
export const avatarOf = (p: Person): { alt: string; text: string; src?: string } => ({
  alt: p.name,
  // Upper case whatever the name's case, as Jira draws them.
  text: p.name
    .split(/\s+/)
    .map((w) => w.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase(),
  ...(p.avatar === undefined ? {} : { src: p.avatar }),
})

export const UNASSIGNED_AVATAR = { icon: 'i-lucide-user-x' }
