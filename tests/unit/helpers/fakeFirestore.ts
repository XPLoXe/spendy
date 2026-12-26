import type { Firestore } from 'firebase-admin/firestore'

type Data = Record<string, unknown>

// The Admin SDK refuses undefined values unless told to ignore them.
const rejectUndefined = (data: Data) => {
  const field = Object.keys(data).find(key => data[key] === undefined)
  if (field) throw new Error(`Cannot use "undefined" as a Firestore value (found in field "${field}")`)
}

// An in-memory stand-in for the parts of the Admin SDK's Firestore the server
// uses: equality `where` queries, document get/set/update/delete, getAll and
// atomic batches. `commits` counts batch commits.
export const createFakeFirestore = (seed: Record<string, Record<string, Data>> = {}) => {
  const store = new Map<string, Map<string, Data>>()
  Object.entries(seed).forEach(([name, docs]) => {
    store.set(name, new Map(Object.entries(docs).map(([id, data]) => [id, { ...data }])))
  })
  let nextId = 1
  let commits = 0

  const docsOf = (name: string) => {
    if (!store.has(name)) store.set(name, new Map())
    return store.get(name)!
  }

  const docRef = (name: string, id: string) => {
    const ref = {
      id,
      path: `${name}/${id}`,
      get: async () => snapshot(ref),
      set: async (data: Data) => {
        rejectUndefined(data)
        docsOf(name).set(id, { ...data })
      },
      update: async (data: Data) => {
        rejectUndefined(data)
        const current = docsOf(name).get(id)
        if (!current) throw new Error(`NOT_FOUND: ${name}/${id}`)
        docsOf(name).set(id, { ...current, ...data })
      },
      delete: async () => { docsOf(name).delete(id) }
    }
    const snapshot = (r: typeof ref) => {
      const data = docsOf(name).get(id)
      return { id, ref: r, exists: data !== undefined, data: () => (data ? { ...data } : undefined) }
    }
    return ref
  }

  type Ref = ReturnType<typeof docRef>

  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, op: string, value: unknown) => {
      if (op !== '==') throw new Error(`Unsupported operator ${op}`)
      return query(name, [...filters, [field, value]])
    },
    get: async () => ({
      docs: [...docsOf(name).entries()]
        .filter(([, data]) => filters.every(([field, value]) => data[field] === value))
        .map(([id]) => {
          const ref = docRef(name, id)
          return { id, ref, exists: true, data: () => ({ ...docsOf(name).get(id) }) }
        })
    })
  })

  const db = {
    collection: (name: string) => ({
      ...query(name, []),
      doc: (id?: string) => docRef(name, id ?? `auto-${nextId++}`)
    }),
    getAll: async (...refs: Ref[]) => Promise.all(refs.map(ref => ref.get())),
    batch: () => {
      const ops: [Ref, Data][] = []
      return {
        update: (ref: Ref, data: Data) => {
          rejectUndefined(data)
          ops.push([ref, data])
        },
        commit: async () => {
          if (ops.length > 500) throw new Error('Batch too large')
          // Validate first so a failing batch writes nothing, like Firestore.
          ops.forEach(([ref]) => {
            const [name, id] = ref.path.split('/') as [string, string]
            if (!docsOf(name).has(id)) throw new Error(`NOT_FOUND: ${ref.path}`)
          })
          for (const [ref, data] of ops) await ref.update(data)
          commits++
        }
      }
    }
  }

  return {
    db: db as unknown as Firestore,
    doc: (name: string, id: string) => docsOf(name).get(id),
    all: (name: string) => [...docsOf(name).entries()].map(([id, data]) => ({ id, ...data })),
    get commits () { return commits }
  }
}
