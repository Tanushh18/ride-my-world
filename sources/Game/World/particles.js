import * as THREE from 'three/webgpu'
import { float, instancedBufferAttribute, length, materialOpacity, smoothstep, texture, uv, color as tslColor } from 'three/tsl'

/**
 * Particle clouds drawn as instanced, camera-facing quads.
 *
 * `THREE.Points` is a trap with the WebGPU backend: WebGPU only rasterises
 * point primitives one pixel wide, so a points cloud that looks right on the
 * WebGL2 fallback all but disappears on real WebGPU hardware. An instanced
 * `Sprite` with a `PointsNodeMaterial` honours `size` on both backends and
 * still costs one draw call.
 *
 * The returned sprite carries `particles.position` and `particles.color`
 * (instanced attributes, xyz and rgb) for systems that animate on the CPU.
 * Systems that animate on the GPU pass `positionNode`, a function that gets
 * the instanced position node and returns the final world position.
 */
export const softDisc = () => float(1).sub(smoothstep(0.16, 0.5, length(uv().sub(0.5))))

export const createParticles = (count, {
    size,
    color = '#ffffff',
    opacity = 0.7,
    additive = true,
    map = null,
    itemSize = 3,
    positionNode = null,
    alphaNode = null
} = {}) =>
{
    const position = new THREE.InstancedBufferAttribute(new Float32Array(count * itemSize), itemSize)
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3)
    position.setUsage(THREE.DynamicDrawUsage)
    tint.setUsage(THREE.DynamicDrawUsage)

    const material = new THREE.PointsNodeMaterial({
        size,
        sizeAttenuation: true,
        transparent: true,
        depthWrite: false,
        opacity,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    })
    material.alphaToCoverage = false
    const instanced = instancedBufferAttribute(position)
    material.positionNode = positionNode ? positionNode(instanced) : instanced.xyz
    material.colorNode = tslColor(color).mul(instancedBufferAttribute(tint))
    const shape = map ? texture(map).a : softDisc()
    material.opacityNode = materialOpacity.mul(shape).mul(alphaNode ? alphaNode(instanced) : 1)

    const sprite = new THREE.Sprite(material)
    sprite.count = count
    sprite.frustumCulled = false
    sprite.renderOrder = 4
    // Clouds of quads are not something to click or occlude against
    sprite.raycast = () => {}
    sprite.particles = { position, color: tint, count }
    return sprite
}
