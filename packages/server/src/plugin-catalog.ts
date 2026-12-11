import manifest from '../package.json' with { type: 'json' }
import { configFileIn, tasukiHome } from './config'
import { pluginInstalled } from './plugin-loader'

// The @bingeli1379 plugins the Store and Tracker pages offer, with what each says on that page.
// SQLite and Jira ship with the CLI; the rest are installed with `tasuki plugin add` (D146).
const OFFICIAL: { package: string; label: string; store?: string; tracker?: string }[] = [
  {
    package: '@bingeli1379/sqlite',
    label: 'SQLite',
    store: 'Files in the data folder',
    tracker: 'Files in this folder',
  },
  {
    package: '@bingeli1379/postgres',
    label: 'Postgres',
    store: 'A database several machines reach',
    tracker: "The store's database, or another",
  },
  {
    package: '@bingeli1379/mysql',
    label: 'MySQL',
    store: 'A MySQL database several machines reach',
    tracker: "The store's database, or another",
  },
  {
    package: '@bingeli1379/mssql',
    label: 'SQL Server',
    store: 'A SQL Server database several machines reach',
    tracker: "The store's database, or another",
  },
  {
    package: '@bingeli1379/mongodb',
    label: 'MongoDB',
    store: 'A MongoDB replica set several machines reach',
    tracker: "The store's database, or another",
  },
  { package: '@bingeli1379/jira-cloud', label: 'Jira', tracker: 'A Jira Cloud project' },
  {
    package: '@bingeli1379/github',
    label: 'GitHub Issues',
    tracker: "A repo's open issues, worked on a board kept in the store",
  },
  {
    package: '@bingeli1379/gitlab',
    label: 'GitLab Issues',
    tracker: "A project's open issues, worked on a board kept in the store",
  },
]

export interface OfferedPlugin {
  package: string
  label: string
  description: string
  installed: boolean
  // The command that installs it into this instance, when it is not.
  install?: string
}

export function officialPluginSpec(spec: string): string {
  return OFFICIAL.some((p) => p.package === spec) ? `${spec}@${manifest.version}` : spec
}

export function offeredPlugins(role: 'store' | 'tracker', configDir: string): OfferedPlugin[] {
  // Without --config the command finds this instance's home by itself (D112).
  const flag = configDir === tasukiHome() ? '' : ` --config ${configFileIn(configDir)}`
  return OFFICIAL.flatMap((p) => {
    const description = p[role]
    if (description === undefined) return []
    const installed = pluginInstalled(p.package, configDir)
    return [
      {
        package: p.package,
        label: p.label,
        description,
        installed,
        ...(installed
          ? {}
          : { install: `tasuki plugin add ${officialPluginSpec(p.package)}${flag}` }),
      },
    ]
  })
}
