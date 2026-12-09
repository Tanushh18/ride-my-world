import { describe, expect, it } from 'vitest'
import * as THREE from 'three/webgpu'
import { mergeStatic } from '../sources/Game/World/mergeStatic.js'

const box = (material, x, options = {}) =>
{
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material)
    mesh.position.x = x
    Object.assign(mesh, options)
    return mesh
}

describe('mergeStatic', () =>
{
    it('merges parts that share a material and keeps their world placement', () =>
    {
        const paint = new THREE.MeshStandardMaterial()
        const glass = new THREE.MeshStandardMaterial()
        const group = new THREE.Group()
        group.add(box(paint, 0), box(paint, 4), box(paint, -4), box(glass, 1))

        const removed = mergeStatic(group)
        expect(removed).toBe(2)
        const meshes = group.children.filter(child => child.isMesh)
        expect(meshes).toHaveLength(2)

        const merged = meshes.find(mesh => mesh.material === paint)
        merged.geometry.computeBoundingBox()
        expect(merged.geometry.boundingBox.min.x).toBeCloseTo(-4.5)
        expect(merged.geometry.boundingBox.max.x).toBeCloseTo(4.5)
    })

    it('leaves moving parts, groups, mirrored and flagged meshes alone', () =>
    {
        const paint = new THREE.MeshStandardMaterial()
        const group = new THREE.Group()
        const wheel = new THREE.Group()
        wheel.add(box(paint, 0))
        const mirrored = box(paint, 2)
        mirrored.scale.x = -1
        const kept = box(paint, 3)
        kept.userData.keep = true
        group.add(wheel, mirrored, kept, box(paint, 5))

        expect(mergeStatic(group)).toBe(0)
        expect(group.children).toHaveLength(4)
        expect(wheel.children).toHaveLength(1)
    })

    it('keeps shadow settings apart', () =>
    {
        const paint = new THREE.MeshStandardMaterial()
        const group = new THREE.Group()
        group.add(box(paint, 0, { castShadow: true }), box(paint, 2, { castShadow: true }), box(paint, 4, { castShadow: false }))
        mergeStatic(group)
        const meshes = group.children.filter(child => child.isMesh)
        expect(meshes).toHaveLength(2)
        expect(meshes.filter(mesh => mesh.castShadow)).toHaveLength(1)
    })
})
