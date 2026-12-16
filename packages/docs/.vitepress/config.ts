import { defineConfig, type DefaultTheme } from 'vitepress'

const repo = 'https://github.com/bingeli1379/souzu'

type Labels = Record<string, string>

const guide = (p: string, t: Labels): DefaultTheme.SidebarItem[] => [
  {
    text: t.start,
    items: [
      { text: t.what, link: `${p}/guide/what-is-souzu` },
      { text: t.useCases, link: `${p}/guide/use-cases` },
      { text: t.quick, link: `${p}/guide/quick-start` },
      { text: t.container, link: `${p}/guide/container` },
    ],
  },
  {
    text: t.concepts,
    items: [
      { text: t.cards, link: `${p}/guide/concepts/cards-and-tasks` },
      { text: t.flow, link: `${p}/guide/concepts/flow` },
      { text: t.rules, link: `${p}/guide/concepts/rules` },
      { text: t.agents, link: `${p}/guide/concepts/agents` },
    ],
  },
  {
    text: t.trackers,
    items: [
      { text: t.sqlite, link: `${p}/guide/trackers/sqlite` },
      { text: 'Jira Cloud', link: `${p}/guide/trackers/jira` },
      { text: 'GitHub Issues', link: `${p}/guide/trackers/github` },
      { text: 'GitLab Issues', link: `${p}/guide/trackers/gitlab` },
    ],
  },
  {
    text: t.daily,
    items: [
      { text: t.board, link: `${p}/guide/daily/board` },
      { text: t.userMcp, link: `${p}/guide/daily/user-mcp` },
      { text: t.stop, link: `${p}/guide/daily/stop-and-recover` },
      { text: t.backup, link: `${p}/guide/daily/backup` },
    ],
  },
  {
    text: t.advanced,
    items: [
      { text: t.customFlow, link: `${p}/guide/advanced/custom-flow` },
      { text: t.stores, link: `${p}/guide/advanced/stores` },
      { text: t.security, link: `${p}/guide/advanced/security` },
    ],
  },
]

const reference = (p: string, t: Labels): DefaultTheme.SidebarItem[] => [
  {
    text: t.reference,
    items: [
      { text: t.cli, link: `${p}/reference/cli` },
      { text: t.config, link: `${p}/reference/config` },
      { text: t.mcpTools, link: `${p}/reference/user-mcp-tools` },
      { text: t.doctor, link: `${p}/reference/doctor` },
    ],
  },
]

const extend = (p: string, t: Labels): DefaultTheme.SidebarItem[] => [
  {
    text: t.extend,
    items: [
      { text: t.plugins, link: `${p}/extend/plugins` },
      { text: t.trackerPlugin, link: `${p}/extend/tracker-plugin` },
      { text: t.otherRoles, link: `${p}/extend/other-roles` },
      { text: t.contract, link: `${p}/extend/contract-tests` },
      { text: t.publish, link: `${p}/extend/publishing` },
    ],
  },
]

const en: Labels = {
  start: 'Getting Started',
  what: 'What is Souzu?',
  useCases: 'Which Setup Fits',
  quick: 'Quick Start',
  container: 'Docker',
  concepts: 'Core Concepts',
  cards: 'Cards, Tasks and Runs',
  flow: 'Flow',
  rules: 'Rules',
  agents: 'Agents',
  trackers: 'Connect a Tracker',
  sqlite: 'SQLite',
  daily: 'Day to Day',
  board: 'The Board',
  userMcp: 'From Your AI Client',
  stop: 'Stop and Recover',
  backup: 'Backup',
  advanced: 'Advanced',
  customFlow: 'Custom Flow',
  stores: 'Databases',
  security: 'Security',
  reference: 'Reference',
  cli: 'CLI',
  config: 'Config File',
  mcpTools: 'MCP Tools',
  doctor: 'doctor',
  extend: 'Extending',
  plugins: 'Plugins',
  trackerPlugin: 'Tracker Plugins',
  otherRoles: 'Other Roles',
  contract: 'Contract Tests',
  publish: 'Publishing',
}

const zh: Labels = {
  start: '開始',
  what: 'Souzu 是什麼',
  useCases: '選哪種用法',
  quick: '快速開始',
  container: 'Docker',
  concepts: '核心概念',
  cards: '卡片、task 與 Run',
  flow: '流程',
  rules: '規則',
  agents: 'Agent',
  trackers: '接上 tracker',
  sqlite: 'SQLite',
  daily: '日常操作',
  board: '看板',
  userMcp: '用 AI 操作看板',
  stop: '停止與復原',
  backup: '備份與搬家',
  advanced: '進階',
  customFlow: '自訂流程',
  stores: '資料庫',
  security: '安全性',
  reference: '參考',
  cli: 'CLI',
  config: '設定檔',
  mcpTools: 'MCP tools',
  doctor: 'doctor',
  extend: '擴充',
  plugins: '認識 plugin',
  trackerPlugin: 'Tracker plugin',
  otherRoles: '其他角色',
  contract: '契約測試',
  publish: '發佈',
}

export default defineConfig({
  title: 'Souzu',
  // Served from GitHub Pages as a project site: bingeli1379.github.io/souzu/.
  base: '/souzu/',
  cleanUrls: true,
  lastUpdated: true,
  sitemap: { hostname: 'https://bingeli1379.github.io/souzu/' },
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: '/souzu/favicon.svg' }]],
  themeConfig: {
    logo: '/favicon.svg',
    socialLinks: [{ icon: 'github', link: repo }],
    // Shown only on pages without a sidebar, which here means the home page.
    footer: {
      message: 'Released under the AGPL-3.0 License.',
      copyright: 'Copyright © 2026 Eli Ye',
    },
    search: {
      provider: 'local',
      options: {
        locales: {
          zh: {
            translations: {
              button: { buttonText: '搜尋', buttonAriaLabel: '搜尋' },
              modal: {
                noResultsText: '找不到結果',
                resetButtonTitle: '清除',
                footer: { selectText: '選擇', navigateText: '切換', closeText: '關閉' },
              },
            },
          },
        },
      },
    },
  },
  locales: {
    root: {
      label: 'English',
      lang: 'en',
      description: 'Let AI work right on your board, with Claude Code or Codex.',
      themeConfig: {
        nav: [
          { text: 'Guide', link: '/guide/what-is-souzu', activeMatch: '^/guide/' },
          { text: 'Reference', link: '/reference/cli', activeMatch: '^/reference/' },
          { text: 'Extending', link: '/extend/plugins', activeMatch: '^/extend/' },
          { text: 'Changelog', link: `${repo}/blob/main/CHANGELOG.md` },
        ],
        sidebar: {
          '/guide/': guide('', en),
          '/reference/': reference('', en),
          '/extend/': extend('', en),
        },
        editLink: {
          pattern: `${repo}/edit/main/packages/docs/:path`,
          text: 'Edit this page on GitHub',
        },
      },
    },
    zh: {
      label: '繁體中文',
      lang: 'zh-TW',
      link: '/zh/',
      description: '讓 AI 直接在看板上工作，用 Claude Code 或 Codex。',
      themeConfig: {
        nav: [
          { text: '指南', link: '/zh/guide/what-is-souzu', activeMatch: '^/zh/guide/' },
          { text: '參考', link: '/zh/reference/cli', activeMatch: '^/zh/reference/' },
          { text: '擴充', link: '/zh/extend/plugins', activeMatch: '^/zh/extend/' },
          { text: '版本紀錄', link: `${repo}/blob/main/CHANGELOG.md` },
        ],
        sidebar: {
          '/zh/guide/': guide('/zh', zh),
          '/zh/reference/': reference('/zh', zh),
          '/zh/extend/': extend('/zh', zh),
        },
        editLink: {
          pattern: `${repo}/edit/main/packages/docs/:path`,
          text: '在 GitHub 上編輯這頁',
        },
        outline: { label: '這一頁' },
        footer: {
          message: '以 AGPL-3.0 授權釋出。',
          copyright: 'Copyright © 2026 Eli Ye',
        },
        docFooter: { prev: '上一頁', next: '下一頁' },
        darkModeSwitchLabel: '外觀',
        sidebarMenuLabel: '選單',
        returnToTopLabel: '回到頂端',
        langMenuLabel: '語言',
      },
    },
  },
})
