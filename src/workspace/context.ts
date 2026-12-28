import type { FastifyInstance } from 'fastify'
import type { Store } from '../store.ts'
import type { Queue } from '../queue.ts'
import type { Draft } from '../shared.ts'
import type { Generator } from '../ai.ts'
import { z } from 'zod'
import { catalog } from '../catalog.ts'
export type Context = {
  app: FastifyInstance
  store: Store
  queue: Queue
  draft: (input: unknown) => Draft
  validate: (d: Draft) => string[]
  generator?: Generator
}
export const platform = z.enum(catalog.map((p) => p.id))
export const idParams = z.object({ id: z.uuid() })
export const keySchema = z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/)
export const label = z.string().trim().min(1).max(100)
export const when = z.number().int().min(1).max(253402300799999)
