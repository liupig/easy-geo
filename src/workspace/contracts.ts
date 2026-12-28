import type { Draft, Platform, Media } from '../catalog.ts'
export type Profile = {
  id: string
  platform: Platform
  label: string
  state: string
  updated: number
  primary: boolean
}
export type Group = { id: string; name: string; members: string[] }
export type Topic = { id: string; name: string; notes: string; created: number }
export type DocumentRow = {
  id: string
  topic: string | null
  title: string
  kind: Draft['kind']
  head: string
  updated: number
  archived: number
  count: number
}
export type Revision = {
  id: string
  doc: string
  parent: string | null
  created: number
  content: Draft
  locks: string[]
  source: string
  media: Media[]
}
export type Schedule = {
  id: string
  batch: string
  profile: string
  platform: Platform
  label: string
  executor: 'local' | 'buffer' | 'now'
  zone: string
  due: number
  state: string
  version: number
  job: string | null
  message: string
  title: string
  remoteDue: number | null
  status: string | null
  revision: string | null
}
export type Evidence = {
  id: string
  job: string
  platform: Platform
  profile: string
  label: string
  mode: string
  version: number
  attempt: number
  workId: string | null
  url: string | null
  source: string | null
  review: string
  visibility: string
  published: number | null
  remoteStatus: string | null
  remoteDue: number | null
  revision: string | null
  scheduled: number | null
  state: string
  payload: Draft
}
export type ReceiptEvent = {
  id: number
  at: number
  attempt: number
  state: string
  source: string
  detail: string
}
export type WorkLink = { workId: string; url?: string }
