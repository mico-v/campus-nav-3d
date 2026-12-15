import type { Vec2 } from './geo'

// For orthogonal plans, opposing offsets meet at each corner even at reflex
// vertices. Scaling around the centroid can put walls outside an L-shaped room.
export function insetOrthogonal(ring: Vec2[], inset: number): Vec2[] | null {
  const normals: Vec2[] = []
  let twiceArea = 0
  for (let i = 0; i < ring.length; i++) {
    const [x,z] = ring[i], [u,v] = ring[(i + 1) % ring.length]
    if ((u !== x && v !== z) || Math.hypot(u - x, v - z) <= inset * 2) return null
    twiceArea += x * v - u * z
    normals.push([Math.sign(z - v), Math.sign(u - x)])
  }
  const d = Math.sign(twiceArea) * inset
  return ring.map(([x,z],i) => {
    const [a,b] = normals[(i + ring.length - 1) % ring.length]
    return [x + d * (a + normals[i][0]), z + d * (b + normals[i][1])]
  })
}

// Horizontal scan-line midpoint with the largest clearance. A vertex mean can
// be outside a concave room, particularly the journal office on 10F and 11F.
export function interiorAnchor(ring: Vec2[]): Vec2 {
  const rows = [...new Set(ring.map(p => p[1]))].sort((a,b) => a - b)
  let best = ring[0], score = -1
  for (let j = 1; j < rows.length; j++) {
    const z = (rows[j] + rows[j - 1]) / 2
    const xs: number[] = []
    for (let i = 0; i < ring.length; i++) {
      const [x,y] = ring[i], [u,v] = ring[(i + 1) % ring.length]
      if ((y > z) !== (v > z)) xs.push(x + (u - x) * (z - y) / (v - y))
    }
    xs.sort((a,b) => a - b)
    for (let k = 1; k < xs.length; k += 2) {
      const area = (xs[k] - xs[k - 1]) * (rows[j] - rows[j - 1])
      if (area > score) { best = [(xs[k - 1] + xs[k]) / 2, z]; score = area }
    }
  }
  return best
}
