import * as THREE from 'three/webgpu'

/**
 * A top-down mask of where wild grass may grow (white) and where it may not
 * (black): the carriageway and its shoulders, the city's pavements and plots,
 * the campus, the airport apron and the river. Drawn once on a 2D canvas —
 * cheap, and exact enough at half a metre per pixel.
 *
 * Returned as a texture plus the world rectangle it covers; the grass shader
 * samples it per blade.
 */
export const buildGroundMask = (world, { metresPerPixel = 0.5, margin = 70 } = {}) =>
{
    const curve = world.roadCurve
    const samples = curve.getSpacedPoints(600)
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    for(const point of samples)
    {
        minX = Math.min(minX, point.x)
        maxX = Math.max(maxX, point.x)
        minZ = Math.min(minZ, point.z)
        maxZ = Math.max(maxZ, point.z)
    }
    minX -= margin
    minZ -= margin
    maxX += margin
    maxZ += margin

    const width = Math.ceil((maxX - minX) / metresPerPixel)
    const height = Math.ceil((maxZ - minZ) / metresPerPixel)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)

    const px = (x) => (x - minX) / metresPerPixel
    const pz = (z) => (z - minZ) / metresPerPixel

    ctx.strokeStyle = '#000000'
    ctx.fillStyle = '#000000'
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    const strokeRoad = (fromT, toT, halfWidth) =>
    {
        ctx.lineWidth = halfWidth * 2 / metresPerPixel
        ctx.beginPath()
        const steps = Math.max(2, Math.ceil((toT - fromT) * 600))
        for(let i = 0; i <= steps; i++)
        {
            const point = curve.getPointAt(fromT + (toT - fromT) * i / steps)
            if(i === 0)
                ctx.moveTo(px(point.x), pz(point.z))
            else
                ctx.lineTo(px(point.x), pz(point.z))
        }
        ctx.stroke()
    }

    const circle = (x, z, radius) =>
    {
        ctx.beginPath()
        ctx.arc(px(x), pz(z), radius / metresPerPixel, 0, Math.PI * 2)
        ctx.fill()
    }

    // Carriageway plus a gravel shoulder
    strokeRoad(0, 1, 5.3)
    // City: pavements, plots and squares are paved from the bridge onwards
    strokeRoad(0.68, 1, 31)

    // Campus quad
    const frame = (t) =>
    {
        const position = curve.getPointAt(t)
        const tangent = curve.getTangentAt(t).setY(0).normalize()
        const side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize()
        return { position, tangent, side }
    }
    const campus = frame(0.845)
    const campusCentre = campus.position.clone().addScaledVector(campus.side, -31)
    circle(campusCentre.x, campusCentre.z, 17)

    // Airport apron and runway
    const end = frame(1)
    const runway = end.position.clone().addScaledVector(end.tangent, 34)
    circle(runway.x, runway.z, 46)

    // River (same transform as the water plane), with a muddy bank
    const river = new THREE.Object3D()
    river.position.set(15, 0.018, -34)
    river.rotation.set(-Math.PI / 2, -0.86, 0, 'YXZ')
    river.updateMatrix()
    const half = { x: 24 + 1.2, y: 8 + 1.2 }
    const corners = [[-half.x, -half.y], [half.x, -half.y], [half.x, half.y], [-half.x, half.y]]
        .map(([u, v]) => new THREE.Vector3(u, v, 0).applyMatrix4(river.matrix))
    ctx.beginPath()
    corners.forEach((corner, index) =>
    {
        if(index === 0)
            ctx.moveTo(px(corner.x), pz(corner.z))
        else
            ctx.lineTo(px(corner.x), pz(corner.z))
    })
    ctx.closePath()
    ctx.fill()

    const texture = new THREE.CanvasTexture(canvas)
    texture.flipY = false
    texture.colorSpace = THREE.NoColorSpace
    texture.generateMipmaps = false
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.wrapS = THREE.ClampToEdgeWrapping
    texture.wrapT = THREE.ClampToEdgeWrapping
    texture.needsUpdate = true

    return { texture, bounds: new THREE.Vector4(minX, minZ, maxX - minX, maxZ - minZ), canvas }
}
