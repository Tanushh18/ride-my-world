import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * Merge the direct mesh children of `parent` that share a material (and the
 * same shadow flags) into one mesh per material, baking each child's local
 * transform. One draw call per material instead of one per part.
 *
 * Only for parts that never move relative to their parent once built: a car
 * body, a bench, a building's trim. Children that are groups (wheels, signs),
 * instanced meshes, meshes with children, mirrored meshes and anything with
 * `userData.keep` are left exactly as they were. The parent itself can still
 * move, hide and be hidden by the sight-line protection as before.
 */
export const mergeStatic = (parent, { minimum = 2 } = {}) =>
{
    const buckets = new Map()
    for(const child of parent.children)
    {
        if(!child.isMesh || child.isInstancedMesh || child.isSkinnedMesh || child.children.length || child.userData.keep)
            continue
        if(Array.isArray(child.material) || !child.visible || child.morphTargetInfluences)
            continue
        child.updateMatrix()
        if(child.matrix.determinant() <= 0)
            continue
        const geometry = child.geometry
        const signature = Object.keys(geometry.attributes).sort().join(',') + (geometry.index ? '#i' : '#n')
        const key = [child.material.uuid, child.castShadow, child.receiveShadow, child.renderOrder, child.frustumCulled, signature].join('|')
        if(!buckets.has(key))
            buckets.set(key, [])
        buckets.get(key).push(child)
    }

    let removed = 0
    for(const meshes of buckets.values())
    {
        if(meshes.length < minimum)
            continue
        const geometries = meshes.map(mesh => mesh.geometry.clone().applyMatrix4(mesh.matrix))
        const merged = mergeGeometries(geometries, false)
        geometries.forEach(geometry => geometry.dispose())
        if(!merged)
            continue
        merged.computeBoundingSphere()
        merged.computeBoundingBox()

        const first = meshes[0]
        const mesh = new THREE.Mesh(merged, first.material)
        mesh.name = (first.name || 'Merged') + '_merged'
        mesh.castShadow = first.castShadow
        mesh.receiveShadow = first.receiveShadow
        mesh.renderOrder = first.renderOrder
        mesh.frustumCulled = first.frustumCulled
        mesh.userData.merged = meshes.length
        parent.add(mesh)
        for(const old of meshes)
            parent.remove(old)
        removed += meshes.length - 1
    }
    return removed
}

/** `mergeStatic` on a group and each of the given descendants. */
export const mergeStaticDeep = (groups, options) =>
    groups.reduce((total, group) => total + (group ? mergeStatic(group, options) : 0), 0)
