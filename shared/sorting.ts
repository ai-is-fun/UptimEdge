export const UNGROUPED_KEY = ''

export function normalizeGroupKey(groupName: string | null | undefined): string {
  return (groupName ?? '').trim()
}

export function compareMonitors(
  a: { pinned?: boolean; sortOrder: number; createdAt: number },
  b: { pinned?: boolean; sortOrder: number; createdAt: number }
): number {
  const aPinned = Boolean(a.pinned)
  const bPinned = Boolean(b.pinned)
  if (aPinned !== bPinned) return aPinned ? -1 : 1
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
  return a.createdAt - b.createdAt
}

export function orderGroupKeys(
  presentKeys: string[],
  groupOrder: string[] = [],
  pinnedGroups: string[] = []
): string[] {
  const discoveryIdx = new Map<string, number>()
  const uniqueKeys: string[] = []
  for (const raw of presentKeys) {
    const k = normalizeGroupKey(raw)
    if (discoveryIdx.has(k)) continue
    discoveryIdx.set(k, uniqueKeys.length)
    uniqueKeys.push(k)
  }

  const pinnedSet = new Set(pinnedGroups.map((k) => normalizeGroupKey(k)))
  const pinnedIdx = new Map<string, number>()
  for (const raw of pinnedGroups) {
    const k = normalizeGroupKey(raw)
    if (!pinnedIdx.has(k)) pinnedIdx.set(k, pinnedIdx.size)
  }

  const orderIdx = new Map<string, number>()
  for (const raw of groupOrder) {
    const k = normalizeGroupKey(raw)
    if (!orderIdx.has(k)) orderIdx.set(k, orderIdx.size)
  }

  const pinned = uniqueKeys.filter((k) => pinnedSet.has(k))
  pinned.sort((a, b) => {
    const pa = pinnedIdx.get(a)
    const pb = pinnedIdx.get(b)
    if (pa !== undefined && pb !== undefined && pa !== pb) return pa - pb
    if (pa !== undefined && pb === undefined) return -1
    if (pa === undefined && pb !== undefined) return 1
    const oa = orderIdx.get(a)
    const ob = orderIdx.get(b)
    if (oa !== undefined && ob !== undefined && oa !== ob) return oa - ob
    if (oa !== undefined && ob === undefined) return -1
    if (oa === undefined && ob !== undefined) return 1
    return (discoveryIdx.get(a) ?? 0) - (discoveryIdx.get(b) ?? 0)
  })

  const unpinned = uniqueKeys.filter((k) => !pinnedSet.has(k))
  const ordered = unpinned
    .filter((k) => orderIdx.has(k))
    .sort((a, b) => orderIdx.get(a)! - orderIdx.get(b)!)
  const newNamed = unpinned.filter((k) => k !== UNGROUPED_KEY && !orderIdx.has(k))
  const hasUnorderedUngrouped = unpinned.some((k) => k === UNGROUPED_KEY && !orderIdx.has(k))

  return [...pinned, ...ordered, ...newNamed, ...(hasUnorderedUngrouped ? [UNGROUPED_KEY] : [])]
}
