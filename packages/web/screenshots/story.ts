// What is on the board in the docs' screenshots: a made-up shop, two months into its work.
// NOW is a Wednesday, the third day of Sprint 9.
export const NOW = '2026-12-09T10:30:00Z'

export const PEOPLE = [
  { username: 'eli', access: 'admin' },
  { username: 'leo', access: 'maintainer' },
  { username: 'noah', access: 'member' },
  { username: 'ivy', access: 'viewer' },
] as const

export const EPICS = {
  checkout: 'Faster checkout',
  accounts: 'Customer accounts',
  search: 'Product search',
  returns: 'Self-service returns',
  loyalty: 'Loyalty points',
} as const
export type Epic = keyof typeof EPICS

export const CATEGORIES: { name: string; epics: Epic[] }[] = [
  { name: 'Buying', epics: ['checkout', 'search', 'loyalty'] },
  { name: 'After the order', epics: ['accounts', 'returns'] },
]

export const PHASES: Record<Epic, [type: string, start: string, end: string][]> = {
  checkout: [
    ['design', '2026-11-23', '2026-12-04'],
    ['dev', '2026-12-07', '2027-01-08'],
  ],
  search: [
    ['research', '2026-11-30', '2026-12-11'],
    ['design', '2026-12-14', '2026-12-24'],
    ['dev', '2027-01-04', '2027-01-29'],
  ],
  loyalty: [
    ['research', '2027-01-04', '2027-01-15'],
    ['design', '2027-01-18', '2027-02-05'],
  ],
  accounts: [['dev', '2026-11-23', '2026-12-18']],
  returns: [
    ['research', '2026-12-07', '2026-12-18'],
    ['design', '2027-01-04', '2027-01-15'],
    ['dev', '2027-01-18', '2027-02-12'],
  ],
}
export const TAGS: Partial<Record<Epic, string>> = {
  checkout: 'MVP',
  accounts: 'MVP',
  returns: 'MMP',
}
export const HOLIDAYS = [{ name: 'Winter break', start: '2026-12-25', end: '2027-01-01' }]

export interface Card {
  title: string
  body?: string
  epic?: Epic
  points?: number
  who?: string
  due?: string
}

// A finished sprint's cards. The one called `late` came in on the Wednesday, `again` is sent back
// once from review, and `left` was not done in it and went on to the next.
export const PAST: { cards: Card[]; late?: string; again?: string; left?: string }[] = [
  {
    cards: [
      { title: 'Show stock on the product page', epic: 'search', points: 3 },
      { title: 'Send an email when an order ships', epic: 'accounts', points: 2 },
      { title: 'Fix rounding on the cart total', epic: 'checkout', points: 1 },
      { title: 'List past orders by month', epic: 'accounts', points: 5 },
    ],
    again: 'List past orders by month',
  },
  {
    cards: [
      { title: 'Let customers rename an address', epic: 'accounts', points: 2 },
      { title: 'Filter products by size', epic: 'search', points: 3 },
      { title: 'Show delivery days at checkout', epic: 'checkout', points: 3 },
      { title: 'Speed up the category page', epic: 'search', points: 5 },
      { title: 'Log out of every device', epic: 'accounts', points: 2 },
    ],
    late: 'Log out of every device',
  },
  {
    cards: [
      { title: 'Remember the last payment method', epic: 'checkout', points: 5 },
      { title: 'Print a packing slip', epic: 'returns', points: 2 },
      { title: 'Suggest products while typing', epic: 'search', points: 8 },
      { title: 'Warn before a card expires', epic: 'checkout', points: 2 },
    ],
    left: 'Suggest products while typing',
  },
  {
    cards: [
      { title: 'Change an email address safely', epic: 'accounts', points: 3 },
      { title: 'Show discounts in the cart', epic: 'checkout', points: 3 },
      { title: 'Sort products by rating', epic: 'search', points: 2 },
      { title: 'Block orders without a phone number', epic: 'checkout', points: 1 },
      { title: 'Export an order as PDF', epic: 'accounts', points: 3 },
    ],
    again: 'Show discounts in the cart',
  },
  {
    cards: [
      { title: 'Pay with a saved card in one step', epic: 'checkout', points: 5 },
      { title: 'Merge duplicate accounts', epic: 'accounts', points: 5 },
      { title: 'Hide sold-out sizes', epic: 'search', points: 2 },
      { title: 'Retry webhooks that time out', epic: 'checkout', points: 3 },
      { title: 'Show the return window on an order', epic: 'returns', points: 1 },
    ],
    late: 'Retry webhooks that time out',
    left: 'Merge duplicate accounts',
  },
  {
    cards: [
      { title: 'Add a guest checkout', epic: 'checkout', points: 5 },
      { title: 'Download invoices in bulk', epic: 'accounts', points: 3 },
      { title: 'Search by product code', epic: 'search', points: 2 },
      { title: 'Show tax on every line', epic: 'checkout', points: 2 },
    ],
  },
  {
    cards: [
      { title: 'Split a payment over two cards', epic: 'checkout', points: 8 },
      { title: 'Turn off marketing emails', epic: 'accounts', points: 1 },
      { title: 'Show similar products', epic: 'search', points: 5 },
      { title: 'Check addresses as they are typed', epic: 'checkout', points: 3 },
      { title: 'Fix the empty cart on Safari', epic: 'checkout', points: 2 },
      { title: 'Track a parcel from the order', epic: 'accounts', points: 3 },
    ],
    late: 'Fix the empty cart on Safari',
    again: 'Check addresses as they are typed',
  },
  {
    cards: [
      { title: 'Save a cart for later', epic: 'checkout', points: 3 },
      { title: 'Sign in with a passkey', epic: 'accounts', points: 5 },
      { title: 'Correct typos in a search', epic: 'search', points: 3 },
      { title: 'Show the refund on the order', epic: 'returns', points: 2 },
      { title: 'Let customers delete their account', epic: 'accounts', points: 3 },
    ],
    left: 'Let customers delete their account',
  },
]

// The sprint under way. at: the status it is in when the pictures are taken.
export const CURRENT: (Card & { at: string; entered: string; late?: true })[] = [
  {
    title: 'Send a receipt after checkout',
    epic: 'checkout',
    points: 2,
    who: 'leo',
    at: 'done',
    entered: '2026-12-07T09:20:00Z',
  },
  {
    title: 'Keep the cart after signing in',
    body: [
      'A customer who fills a cart, then signs in, finds it empty. The cart belongs to the',
      'browser session, and signing in starts a new one.',
      '',
      'Carry the items over. When the account already has a cart, add the two together.',
    ].join('\n'),
    epic: 'checkout',
    points: 3,
    who: 'eli',
    due: '2026-12-11',
    at: 'in-review',
    entered: '2026-12-07T10:00:00Z',
  },
  {
    title: 'Show delivery cost before payment',
    epic: 'checkout',
    points: 3,
    who: 'noah',
    at: 'in-progress',
    entered: '2026-12-07T14:00:00Z',
  },
  {
    title: 'Ask for a phone number only when the courier needs it',
    epic: 'checkout',
    points: 2,
    who: 'leo',
    at: 'in-progress',
    entered: '2026-12-08T09:00:00Z',
  },
  {
    title: 'Pay again after a failed payment',
    body: [
      'When a payment fails, the customer lands on an error page and has to fill the cart again.',
      '',
      'Keep the order open for 30 minutes and offer **Pay again** on that page.',
    ].join('\n'),
    epic: 'checkout',
    points: 5,
    who: 'eli',
    due: '2026-12-16',
    at: 'split-review',
    entered: '2026-12-08T10:00:00Z',
  },
  {
    title: 'Export orders to CSV',
    body: 'The finance team copies orders into a spreadsheet by hand every month. Add an export to the orders page.',
    epic: 'accounts',
    points: 3,
    who: 'noah',
    at: 'needs-answers',
    entered: '2026-12-08T13:00:00Z',
  },
  {
    title: 'Send order updates by text message',
    epic: 'accounts',
    points: 3,
    who: 'leo',
    at: 'blocked',
    entered: '2026-12-08T15:00:00Z',
  },
  {
    title: 'Refund part of an order',
    epic: 'returns',
    points: 5,
    who: 'eli',
    at: 'refining',
    entered: '2026-12-09T08:00:00Z',
    late: true,
  },
  {
    title: 'Print a return label at home',
    epic: 'returns',
    points: 3,
    at: 'to-do',
    entered: '',
  },
]

export const NEXT: Card[] = [
  { title: 'Remember filters between visits', epic: 'search', points: 2 },
  { title: 'Choose a pickup point on a map', epic: 'checkout', points: 5 },
  { title: 'Tell customers when a refund arrives', epic: 'returns', points: 2 },
]
export const BACKLOG: Card[] = [
  { title: 'Earn points on every order', epic: 'loyalty', points: 8 },
  { title: 'Pay with points', epic: 'loyalty', points: 8 },
  { title: 'Compare two products side by side', epic: 'search', points: 5 },
  { title: 'Give a reason for a return', epic: 'returns', points: 2 },
  { title: 'Clean up unused product photos' },
]

// How the agent works each card, by its title; agent.mjs reads this.
export const CARDS: Record<string, object> = {
  'Keep the cart after signing in': {
    tasks: [
      { title: 'Carry the session cart over at sign-in' },
      { title: 'Add up quantities when both carts have a product' },
      { title: 'Cover both cases with tests' },
    ],
    note: [
      'Pushed `feature/{ref}` to **web**.',
      '',
      '- The cart now follows the customer when they sign in.',
      '- A product in both carts keeps the sum, up to what is in stock.',
    ].join('\n'),
    done: 'The cart survives signing in, and two carts are added together.',
  },
  'Show delivery cost before payment': {
    tasks: [
      { title: 'Read the rates from the courier' },
      { title: 'Show the cost in the cart' },
      { title: 'Handle addresses the courier does not serve' },
      { title: 'Cover it with tests' },
    ],
    stopsAt: 2,
  },
  'Ask for a phone number only when the courier needs it': {
    tasks: [{ title: 'Make the field optional' }, { title: 'Require it for home delivery' }],
    stopsAt: 1,
    asks: { tool_name: 'Bash', input: { command: 'pnpm --filter web test:e2e checkout' } },
  },
  'Pay again after a failed payment': {
    tasks: [
      { title: 'Keep an unpaid order open for 30 minutes' },
      { title: 'Offer Pay again on the error page' },
      { title: 'Release the stock when the time runs out' },
      { title: 'Turn on retries in the payment provider', manual: true },
    ],
    plan: [
      '**Now:** a failed payment cancels the order and empties the cart.',
      '',
      '**After:** the order stays open for 30 minutes, and the error page has a **Pay again** button.',
      '',
      '🤖 The stock stays reserved for those 30 minutes.',
    ].join('\n'),
    split: 'Split into three tasks and one manual step in the payment provider.',
  },
  'Export orders to CSV': {
    question: [
      'Two things to decide before I split this:',
      '',
      '1. Should the export follow the filters on the page, or always hold every order? I recommend the filters.',
      '2. Are prices with or without tax? I recommend both, in two columns.',
    ].join('\n'),
    questionSummary: 'Two questions about what goes into the file.',
  },
  'Send order updates by text message': {
    tasks: [
      { title: 'Send a text when the order ships' },
      { title: 'Buy a sender number', body: 'Needs the company card.', manual: true },
    ],
    done: 'The code is ready. Someone has to buy the sender number.',
  },
}

export const ASKED = 'Look up Good Friday and Easter Monday 2027 and put them on the roadmap.'
export const CHAT: Record<string, object[]> = {
  [ASKED]: [
    { web: 'WebSearch' },
    { tool: 'list_roadmap', input: {} },
    {
      text: 'Good Friday is March 26 and Easter Monday is March 29. Confirm the change to add both.',
    },
    {
      tool: 'update_roadmap_settings',
      input: {
        holidays: [
          ...HOLIDAYS,
          { name: 'Good Friday', start: '2027-03-26', end: '2027-03-26' },
          { name: 'Easter Monday', start: '2027-03-29', end: '2027-03-29' },
        ],
      },
    },
  ],
}

// What the made-up Jira answers when the Tracker page looks its project up.
const named = (labels: string[]) => labels.map((label, i) => ({ value: String(i + 1), label }))
export const JIRA_CHOICES = {
  'issueTypes.items': named(['Story', 'Bug', 'Task']),
  'issueTypes.task': named(['Sub-task']),
  dependencyLinkType: named(['Blocks']),
  assignee: named(['Leo Brandt', 'Eli Jansen', 'Noah Lind']),
}

export const JIRA_EXPORT = [
  'Summary,Issue key,Issue id,Issue Type,Status,Description',
  'Faster checkout,WEB-1,101,Epic,In Progress,',
  'Pay with a gift card,WEB-12,112,Story,To Do,Take gift cards at checkout.',
  'Cart total is off by one cent,WEB-14,114,Bug,In Progress,Rounding again.',
  'Show the delivery day,WEB-15,115,Story,Done,',
  'Read the delivery day from the courier,WEB-16,116,Sub-task,Done,',
  'Send a gift receipt,WEB-18,118,Story,To Do,',
].join('\n')
