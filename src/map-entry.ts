// Keep the 2D map usable even when the device cannot create a WebGL context.
// Load it before the 3D entry when requested so it does not need a GPU.
const mode = new URL(location.href).searchParams.get('view')
if (mode === '2d') {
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
