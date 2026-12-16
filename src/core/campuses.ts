// Public URL keys stay independent of historical editor / pack IDs.
export const campuses = {
  shihu: { name: '石湖校区', packId: 'usts-tianping', ready: true },
  tianping: { name: '天平校区', packId: 'usts-tianping-campus', ready: false },
} as const

export type CampusKey = keyof typeof campuses

export function campusFromUrl(url: URL): CampusKey | null {
  const keys = url.searchParams.getAll('campus')
  if (!keys.length) return 'shihu'
  return keys.length === 1 && Object.hasOwn(campuses, keys[0]) ? keys[0] as CampusKey : null
}

// Switch documents so WebGL resources, searches and routes never leak across campuses.
// Preserve the site subdirectory (GitHub Pages) and the native app's shell flag.
export function campusUrl(current: URL, key: CampusKey): URL {
  const next = new URL(current.href)
  next.search = ''
  next.hash = ''
  next.searchParams.set('campus', key)
  next.searchParams.set('view', current.searchParams.get('view') === '2d' ? '2d' : '3d')
  if (current.searchParams.get('shell') === '1') next.searchParams.set('shell', '1')
  return next
}
