import { campuses, campusFromUrl } from './core/campuses'

// Keep the 2D map usable even when the device cannot create a WebGL context.
// Load it before the 3D entry when requested so it does not need a GPU.
const url = new URL(location.href)
const key = campusFromUrl(url)
if (key) document.title = campuses[key].name + '导航 · CampusNav'
if (!key || !campuses[key].ready) {
  const { showWaiting } = await import('./ui/campus-waiting')
  showWaiting(key)
} else if (url.searchParams.get('view') === '2d') {
  await import('./flat-map')
} else {
  try {
    await import('./main')
  } catch (error) {
    // Preserve other startup errors instead of silently masking them.
    if (!(error instanceof Error) || !document.querySelector('.webgl-fallback')) throw error
    await import('./flat-map')
  }
}
