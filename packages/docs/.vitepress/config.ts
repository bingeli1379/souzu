import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type DefaultTheme } from 'vitepress'

const repo = 'https://github.com/bingeli1379/souzu'
const siteUrl = 'https://bingeli1379.github.io/souzu/'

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
      { text: t.cards, link: `${p}/guide/concepts/cards` },
      { text: t.flow, link: `${p}/guide/concepts/flow` },
      { text: t.rules, link: `${p}/guide/concepts/rules` },
    ],
  },
  {
    text: t.ai,
    items: [
      { text: t.agents, link: `${p}/guide/ai/agents` },
      { text: t.userMcp, link: `${p}/guide/ai/mcp` },
      { text: t.assistant, link: `${p}/guide/ai/assistant` },
    ],
  },
  {
    text: t.trackers,
    items: [
      { text: t.database, link: `${p}/guide/trackers/database` },
      { text: 'Jira Cloud', link: `${p}/guide/trackers/jira` },
      { text: 'GitHub Issues', link: `${p}/guide/trackers/github` },
      { text: 'GitLab Issues', link: `${p}/guide/trackers/gitlab` },
      { text: t.custom, link: `${p}/guide/trackers/custom` },
    ],
  },
  {
    text: t.daily,
    items: [
      { text: t.board, link: `${p}/guide/daily/board` },
      { text: t.sprints, link: `${p}/guide/daily/sprints` },
      { text: t.roadmap, link: `${p}/guide/daily/roadmap` },
      { text: t.statistics, link: `${p}/guide/daily/statistics` },
      { text: t.stop, link: `${p}/guide/daily/stop-and-recover` },
      { text: t.backup, link: `${p}/guide/daily/backup` },
      { text: t.upgrade, link: `${p}/guide/daily/upgrade` },
      { text: t.trouble, link: `${p}/guide/daily/troubleshooting` },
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
  concepts: 'Concepts',
  cards: 'Cards',
  flow: 'Flow',
  rules: 'Rules',
  ai: 'AI',
  agents: 'Agents',
  trackers: 'Connect a Tracker',
  database: 'Databases',
  custom: 'Custom',
  daily: 'Day to Day',
  board: 'The Board',
  sprints: 'Sprints and Backlog',
  roadmap: 'Roadmap',
  statistics: 'Statistics',
  userMcp: 'From Your AI Client',
  assistant: 'The Board Assistant',
  stop: 'Stop and Recover',
  backup: 'Backup',
  upgrade: 'Upgrade',
  trouble: 'Troubleshooting',
  advanced: 'Advanced',
  customFlow: 'Custom Flow',
  stores: 'Store',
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
  concepts: '概念',
  cards: '卡片',
  flow: '流程',
  rules: '規則',
  ai: 'AI',
  agents: 'Agent',
  trackers: '接上 tracker',
  database: '資料庫',
  custom: '自訂',
  daily: '日常操作',
  board: '看板',
  sprints: 'Sprint 與 backlog',
  roadmap: 'Roadmap',
  statistics: '統計',
  userMcp: '用 AI 操作看板',
  assistant: '看板上的助理',
  stop: '停止與復原',
  backup: '備份與搬家',
  upgrade: '升級',
  trouble: '疑難排解',
  advanced: '進階',
  customFlow: '自訂流程',
  stores: 'Store',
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

// Served from GitHub Pages as a project site: bingeli1379.github.io/souzu/.
const base = '/souzu/'

export default defineConfig({
  title: 'Souzu',
  base,
  cleanUrls: true,
  lastUpdated: true,
  sitemap: { hostname: siteUrl },
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: '/souzu/favicon.svg' }]],
  transformPageData(pageData, { siteConfig }) {
    const zh = pageData.relativePath.startsWith('zh/')
    const home = pageData.frontmatter.layout === 'home'
    const siteDescription = siteConfig.site.locales[zh ? 'zh' : 'root'].description

    // Every page opens with a paragraph that sums it up, so the description is taken
    // from there instead of being written twice and drifting from the page.
    if (!home && !pageData.frontmatter.description) {
      const source = readFileSync(join(siteConfig.srcDir, pageData.relativePath), 'utf8')
        .replace(/^---\n[\s\S]*?\n---\n/, '')
        .replace(/<script[\s\S]*?<\/script>/g, '')
      const lines: string[] = []
      for (const line of source.split('\n')) {
        const text = line.trim()
        if (!text) {
          if (lines.length) break
          continue
        }
        if (/^(#|:::|```|<|\||-|>|!|\d+\.)/.test(text)) {
          if (lines.length) break
          continue
        }
        lines.push(text)
      }
      const paragraph = lines
        .join(' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/:$/, '.')
        .replace(/：$/, '。')
      // Search results cut off around 160 Latin characters or about half that in CJK.
      const limit = zh ? 90 : 160
      let description = ''
      for (const sentence of paragraph.split(/(?<=\.)\s+|(?<=。)/)) {
        if (description && (description + sentence).length > limit) break
        description += (description && !zh ? ' ' : '') + sentence
      }
      pageData.description = description
    }
    if (home) pageData.titleTemplate = siteDescription

    const url =
      siteUrl + pageData.relativePath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')
    pageData.frontmatter.head ??= []
    pageData.frontmatter.head.push(
      ['link', { rel: 'canonical', href: url }],
      ['meta', { property: 'og:type', content: 'website' }],
      ['meta', { property: 'og:site_name', content: 'Souzu' }],
      ['meta', { property: 'og:locale', content: zh ? 'zh_TW' : 'en_US' }],
      ['meta', { property: 'og:url', content: url }],
      ['meta', { property: 'og:title', content: home ? 'Souzu' : `${pageData.title} | Souzu` }],
      ['meta', { property: 'og:description', content: pageData.description || siteDescription }],
      ['meta', { name: 'twitter:card', content: 'summary' }],
    )
  },
  markdown: {
    config(md) {
      // A screenshot is shrunk to the text's width, so it opens in full on a click.
      const image = md.renderer.rules.image!
      md.renderer.rules.image = (tokens, i, ...rest) => {
        const src = tokens[i]?.attrGet('src') ?? ''
        const shown = image(tokens, i, ...rest)
        if (!src.startsWith('/images/')) return shown
        return `<a class="screenshot" href="${base}${src.slice(1)}" target="_blank">${shown}</a>`
      }
    },
  },
  themeConfig: {
    logo: '/favicon.svg',
    socialLinks: [{ icon: 'github', link: repo }],
    // Shown only on pages without a sidebar, which here means the home page.
    footer: { message: 'AGPL-3.0 · © 2026 Eli Ye' },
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
        docFooter: { prev: '上一頁', next: '下一頁' },
        darkModeSwitchLabel: '外觀',
        sidebarMenuLabel: '選單',
        returnToTopLabel: '回到頂端',
        langMenuLabel: '語言',
      },
    },
  },
})
