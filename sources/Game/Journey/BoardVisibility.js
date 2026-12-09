import * as THREE from 'three/webgpu'
import { boardCorners } from './geometry.js'
import { buildViewVolume, sphereVolumeDistance } from '../utilities/visibility.js'

/**
 * Keeps every information board readable from the cameras that read it.
 *
 * For each stop a protected view volume is built: the pyramid between each
 * reading / approach camera position and the (slightly enlarged) board. At
 * build time every static prop, tree, bush, lamp or sign whose bounds enter a
 * volume is slid along the road until it is clear, and only hidden when no
 * clear spot exists — so the forest stays dense everywhere except the narrow
 * sight-line itself. Moving things (people, cars, animals) ask `clearance()`
 * each frame and fade out while they would cover the board being read.
 *
 * `validate()` is the camera-aware check used by the tests: it casts a grid of
 * rays from a camera to the board face and reports anything that blocks them.
 */
export class BoardVisibility
{
    constructor(game, director)
    {
        this.game = game
        this.director = director
        this.world = game.world.scrollWorld
        this.raycaster = new THREE.Raycaster()
        this.report = { moved: 0, hidden: 0, checked: 0, volumes: 0 }
        this.volumes = []
        this.roadSamples = this.world.roadCurve.getSpacedPoints(900)

        // Large structures shape the camera (it stands in front of them);
        // everything small enough to move is moved out of the sight-lines.
        this.solids = this.collectSolids()
        this.director.setSolids(this.solids)
        this.buildVolumes()
        this.protect()
    }

    /** Reading camera positions that must see the board clearly. */
    cameraPositionsFor(index)
    {
        const director = this.director
        const positions = []
        // Reading compositions for the common viewport shapes, including a tall
        // phone where the camera stands furthest back.
        for(const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 820, height: 1180 }, { width: 390, height: 844 }])
            positions.push(director.readingPose(index, viewport).position.clone())
        // Approach and departure, as blended by the director
        for(const sample of director.transitionSamples(index))
            positions.push(sample)
        return positions
    }

    buildVolumes()
    {
        this.volumes = this.director.geometries.map((geometry, index) =>
        {
            const corners = boardCorners(geometry, 0.45)
            const apexes = this.cameraPositionsFor(index)
            const volumes = apexes.map(apex => buildViewVolume(apex, corners))
            return { index, geometry, apexes, volumes }
        })
        this.report.volumes = this.volumes.reduce((total, entry) => total + entry.volumes.length, 0)
    }

    /** Signed clearance of a sphere against one stop's volumes (negative = inside). */
    distanceTo(index, center, radius = 0)
    {
        const entry = this.volumes[index]
        if(!entry)
            return Infinity
        let best = Infinity
        for(const volume of entry.volumes)
            best = Math.min(best, sphereVolumeDistance(volume, center, radius))
        return best
    }

    intersectsAny(center, radius)
    {
        for(const entry of this.volumes)
            for(const volume of entry.volumes)
                if(sphereVolumeDistance(volume, center, radius) < 0)
                    return entry.index
        return -1
    }

    roadOffset(point)
    {
        let best = Infinity
        for(const sample of this.roadSamples)
        {
            const dx = sample.x - point.x
            const dz = sample.z - point.z
            const distance = dx * dx + dz * dz
            if(distance < best)
                best = distance
        }
        return Math.sqrt(best)
    }

    isProtected(object)
    {
        for(let node = object; node; node = node.parent)
        {
            if(node.userData?.board || node.userData?.ignoreVisibility)
                return true
        }
        return false
    }

    /** Things that may never be moved: ground planes, road, the rider, the sky. */
    collectUnits()
    {
        const units = []
        const skip = new Set([
            this.game.world.sky?.mesh,
            this.game.world.ground?.mesh,
            this.game.world.grass?.mesh,
            this.game.world.visualVehicle?.group
        ].filter(Boolean))

        const visit = (parent) =>
        {
            for(const child of parent.children)
            {
                if(!child.visible || skip.has(child) || this.isProtected(child) || child.isLight || child.isPoints || child.isLine || child.isSprite)
                    continue
                if(child.userData?.groundLayer || child.userData?.dynamic)
                    continue
                if(child === this.world.life?.ctx?.group || child === this.world.group || child.name === 'Effects')
                {
                    if(child.name !== 'Effects')
                        visit(child)
                    continue
                }
                units.push(child)
            }
        }
        visit(this.world.group)
        visit(this.game.scene)
        return units
    }

    /**
     * World boxes of the solid parts of big structures (building bodies,
     * terminal, campus blocks) near any board. Thin or small parts are left to
     * protect(), which can move or hide them.
     */
    collectSolids()
    {
        const boxes = []
        const box = new THREE.Box3()
        const size = new THREE.Vector3()
        const sphere = new THREE.Sphere()
        const centers = this.director.geometries.map(geometry => geometry.boardCenter)
        this.game.scene.updateMatrixWorld(true)
        for(const unit of this.collectUnits())
        {
            if(unit.isInstancedMesh)
                continue
            box.setFromObject(unit, true)
            if(box.isEmpty())
                continue
            box.getBoundingSphere(sphere)
            if(sphere.radius <= 9)
                continue
            unit.traverseVisible((node) =>
            {
                if(!node.isMesh || node.isInstancedMesh || this.isProtected(node))
                    return
                const material = Array.isArray(node.material) ? node.material[0] : node.material
                if(material?.transparent && material.opacity < 0.5)
                    return
                const meshBox = new THREE.Box3().setFromObject(node, true)
                meshBox.getSize(size)
                // Solid bodies only: tall enough to block a view, thick in plan
                if(size.y < 2.2 || Math.min(size.x, size.z) < 0.6 || Math.max(size.x, size.z) < 2)
                    return
                // Mountains and other distant masses never matter to a reading camera
                const near = centers.some(center => meshBox.distanceToPoint(center) < 32)
                if(!near || centers.some(center => meshBox.containsPoint(center)))
                    return
                boxes.push(meshBox.expandByScalar(0.25))
            })
        }
        this.report.solids = boxes.length
        return boxes
    }

    protect()
    {
        const box = new THREE.Box3()
        const sphere = new THREE.Sphere()
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const quaternion = new THREE.Quaternion()
        const scale = new THREE.Vector3()
        const zero = new THREE.Matrix4().makeScale(0, 0, 0)

        this.game.scene.updateMatrixWorld(true)

        for(const unit of this.collectUnits())
        {
            if(unit.isInstancedMesh)
            {
                const geometry = unit.geometry
                if(!geometry.boundingSphere)
                    geometry.computeBoundingSphere()
                let changed = false
                for(let i = 0; i < unit.count; i++)
                {
                    unit.getMatrixAt(i, matrix)
                    sphere.copy(geometry.boundingSphere).applyMatrix4(matrix).applyMatrix4(unit.matrixWorld)
                    if(sphere.radius <= 0.0001)
                        continue
                    this.report.checked++
                    if(this.intersectsAny(sphere.center, sphere.radius) < 0)
                        continue
                    matrix.decompose(position, quaternion, scale)
                    const moved = this.relocate(sphere, (delta) =>
                    {
                        position.add(delta)
                        matrix.compose(position, quaternion, scale)
                        unit.setMatrixAt(i, matrix)
                    })
                    if(!moved)
                    {
                        unit.setMatrixAt(i, zero)
                        this.report.hidden++
                    }
                    else
                        this.report.moved++
                    changed = true
                }
                if(changed)
                {
                    unit.instanceMatrix.needsUpdate = true
                    unit.computeBoundingSphere?.()
                }
                continue
            }

            box.setFromObject(unit, true)
            if(box.isEmpty())
                continue
            box.getBoundingSphere(sphere)
            // Very large structures (buildings, cliffs, terminal) are placed by
            // hand and checked by the validation pass instead of being moved.
            if(sphere.radius > 9)
                continue
            this.report.checked++
            if(this.intersectsAny(sphere.center, sphere.radius * 0.9) < 0)
                continue
            const moved = this.relocate(sphere, (delta) =>
            {
                unit.position.add(unit.parent ? this.toParentDelta(unit.parent, delta) : delta)
                unit.updateMatrixWorld(true)
            }, sphere.radius * 0.9)
            if(!moved)
            {
                unit.visible = false
                this.report.hidden++
            }
            else
                this.report.moved++
        }
    }

    toParentDelta(parent, delta)
    {
        // Parents in this world are translated/rotated groups with unit scale
        const inverse = new THREE.Quaternion()
        parent.getWorldQuaternion(inverse).invert()
        return delta.clone().applyQuaternion(inverse)
    }

    /**
     * Try sliding along the road direction at the nearest stop, both ways, until
     * the bounds are clear of every volume and off the carriageway.
     */
    relocate(sphere, apply, radius = sphere.radius)
    {
        const index = this.intersectsAny(sphere.center, radius)
        const entry = this.volumes[index]
        const tangent = entry.geometry.boardFrame.tangent
        const offsetHere = this.roadOffset(sphere.center)
        const candidate = new THREE.Vector3()
        for(let step = 1; step <= 14; step++)
        {
            for(const direction of [-1, 1])
            {
                const distance = step * 1.4 * direction
                candidate.copy(sphere.center).addScaledVector(tangent, distance)
                if(this.intersectsAny(candidate, radius) >= 0)
                    continue
                // Stay off the road (a lamp may stand by the kerb, never in the lane)
                if(offsetHere > 4.8 && this.roadOffset(candidate) < Math.min(offsetHere, 5.4) - 0.3)
                    continue
                if(this.world.life?.ctx?.inRiver?.(candidate.x, candidate.z, 0.5) && !this.world.life.ctx.inRiver(sphere.center.x, sphere.center.z, 0.5))
                    continue
                const delta = candidate.clone().sub(sphere.center)
                apply(delta)
                return true
            }
        }
        return false
    }

    /**
     * 1 when a moving object at `position` is clear of the board currently being
     * read, fading to 0 as it enters the protected volume.
     */
    clearance(index, position, radius = 0.6)
    {
        if(index === null || index === undefined || index < 0)
            return 1
        const distance = this.distanceTo(index, position, radius)
        return THREE.MathUtils.clamp(distance / 1.2, 0, 1)
    }

    /**
     * Cast rays from `cameraPosition` to a grid over the board face and report
     * occluders. Board parts, the sky, particles and lines are ignored.
     */
    validate(index, cameraPosition, { columns = 7, rows = 4 } = {})
    {
        const entry = this.volumes[index]
        const board = this.world.storyBoards[index]
        if(!entry || !board)
            return { index, samples: 0, blocked: 0, hits: [] }

        this.game.scene.updateMatrixWorld(true)
        const geometry = entry.geometry
        const corners = boardCorners(geometry, -0.25)
        const [bottomLeft, bottomRight, , topLeft] = corners
        const across = bottomRight.clone().sub(bottomLeft)
        const up = topLeft.clone().sub(bottomLeft)
        const targets = []
        for(let row = 0; row < rows; row++)
            for(let column = 0; column < columns; column++)
                targets.push(bottomLeft.clone()
                    .addScaledVector(across, (column + 0.5) / columns)
                    .addScaledVector(up, (row + 0.5) / rows)
                    .addScaledVector(geometry.boardNormal, 0.16))

        const candidates = []
        const consider = (object) =>
        {
            object.traverseVisible(node =>
            {
                if(!(node.isMesh || node.isInstancedMesh) || node.isPoints || node.isLine || node.isSprite)
                    return
                if(this.isProtected(node) || node === this.game.world.sky?.mesh || node === this.game.world.grass?.mesh)
                    return
                const material = Array.isArray(node.material) ? node.material[0] : node.material
                if(material && (material.blending === THREE.AdditiveBlending || (material.transparent && material.opacity < 0.35)))
                    return
                candidates.push(node)
            })
        }
        consider(this.game.scene)

        const hits = []
        let blocked = 0
        const direction = new THREE.Vector3()
        for(const target of targets)
        {
            direction.copy(target).sub(cameraPosition)
            const far = direction.length()
            this.raycaster.set(cameraPosition, direction.normalize())
            this.raycaster.near = 0.05
            this.raycaster.far = far
            const hit = this.raycaster.intersectObjects(candidates, false)[0]
            if(hit)
            {
                blocked++
                hits.push(hit.object.name || hit.object.parent?.name || hit.object.type)
            }
        }
        return { index, samples: targets.length, blocked, hits: [...new Set(hits)] }
    }
}
