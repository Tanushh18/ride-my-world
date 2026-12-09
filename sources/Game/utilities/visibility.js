/**
 * Pure, three-free geometry for sight-line protection.
 *
 * A view volume is the convex pyramid between a camera position (the apex)
 * and a board rectangle (the base), described by inward-facing planes. Any
 * point object can then be tested with plain dot products, which keeps this
 * testable in Node and cheap enough to run per instance at build time.
 *
 * Points are `{ x, y, z }`.
 */

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const scale = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s })
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const normalize = (a) =>
{
    const length = Math.hypot(a.x, a.y, a.z) || 1
    return { x: a.x / length, y: a.y / length, z: a.z / length }
}

const plane = (normal, point) => ({ normal, constant: -dot(normal, point) })
const signed = (p, point) => dot(p.normal, point) + p.constant

/**
 * Build the pyramid from `apex` to the quad `corners` (4 points, in order).
 * The base plane sits a few centimetres in front of the board so the board
 * itself and things mounted flush behind it never count as occluders, while
 * anything poking through its face does.
 */
export const buildViewVolume = (apex, corners, { baseInset = 0.06, apexInset = 0.35 } = {}) =>
{
    const centroid = scale(corners.reduce((total, corner) => add(total, corner), { x: 0, y: 0, z: 0 }), 1 / corners.length)
    const inside = add(apex, scale(sub(centroid, apex), 0.5))
    const planes = []

    for(let i = 0; i < corners.length; i++)
    {
        const a = corners[i]
        const b = corners[(i + 1) % corners.length]
        let normal = normalize(cross(sub(a, apex), sub(b, apex)))
        let candidate = plane(normal, apex)
        if(signed(candidate, inside) < 0)
        {
            normal = scale(normal, -1)
            candidate = plane(normal, apex)
        }
        planes.push(candidate)
    }

    // Toward the camera from the board face
    const axis = normalize(sub(apex, centroid))
    planes.push(plane(axis, add(centroid, scale(axis, baseInset))))
    // Nothing behind (or right at) the lens counts
    const back = scale(axis, -1)
    planes.push(plane(back, add(apex, scale(back, apexInset))))

    return { apex, corners, planes, length: Math.hypot(...Object.values(sub(apex, centroid))) }
}

/**
 * Conservative signed distance of a sphere from the volume: negative when the
 * sphere may overlap it. (Exact for faces, slightly conservative at edges.)
 */
export const sphereVolumeDistance = (volume, center, radius = 0) =>
{
    let distance = Infinity
    for(const p of volume.planes)
    {
        const d = signed(p, center) + radius
        // A plane the sphere is entirely outside of separates it
        if(d < 0)
            return -d
        distance = Math.min(distance, d)
    }
    return -distance
}

export const sphereIntersectsVolume = (volume, center, radius = 0) => sphereVolumeDistance(volume, center, radius) < 0

/**
 * Screen-space overlap of two rectangles `{ left, right, top, bottom }`
 * (any consistent units). Returns the overlapping area.
 */
export const rectOverlap = (a, b) =>
{
    const width = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    return width > 0 && height > 0 ? width * height : 0
}
