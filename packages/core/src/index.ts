export type AppMeta = {
  name: string
  version: string
}

export const appMeta: AppMeta = {
  name: 'NiceHunch',
  version: '0.0.1',
}

export type HealthResponse = {
  status: 'ok'
  timestamp: string
}
export * from './goal.js'
export * from './social.js'
export * from './email.js'
export * from './watchlist.js'
export * from './clinic-brief.js'
