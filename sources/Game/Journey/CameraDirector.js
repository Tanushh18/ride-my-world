import * as THREE from 'three/webgpu'
import { stops } from './stops.js'
import { stopGeometry } from './geometry.js'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const smootherstep = (edge0, edge1, value) =>
{
    const t = clamp((value - edge0) / (edge1 - edge0), 0, 1)
    return t * t * t * (t * (t * 6 - 15) + 10)
}
const window01 = (t, start, full, release, end) =>
    smootherstep(start, full, t) * (1 - smootherstep(release, end, t))

export const APPROACH_START = 26
export const APPROACH_FULL = 1.2
export const DEPART_END = 13

/** Approach weight from the metres still to ride before the stop. */
export const approachWeight = (metresAhead) => 1 - smootherstep(APPROACH_FULL, APPROACH_START, metresAhead)
/** Departure weight from the metres ridden since leaving the stop. */
export const departWeight = (metresBehind) => 1 - smootherstep(0.4, DEPART_END, metresBehind)

/**
 * Cinematic shots along the route. Each is a window over progress and a pose
 * expressed relative to the rider, blended on top of the base chase camera:
 *
 *   chase       the default: behind, a little above, looking down the road
 *   closeup     low tracking shot alongside the scooter on quiet straights
 *   scenic      lifted, wider frames that let the forest, the waterfall
 *               and the skyline read as places
 *   reveal      a rising beat as the campus comes into view
 *   reading     framed on a landmark board (from `readingPose`)
 *   destination the final stop's wide sunset composition
 */
const SHOTS = [
    { name: 'closeup', windows: [[0.165, 0.18, 0.225, 0.24], [0.61, 0.625, 0.655, 0.668]], pose: { back: 1.6, across: 2.3, height: 1.05, ahead: 2.2, lookHeight: 0.85, fov: 46 } },
    { name: 'scenic', windows: [[0.315, 0.335, 0.36, 0.378]], pose: { back: 9.5, across: -2.6, height: 6.2, ahead: 15, lookHeight: 2.6, fov: 57 } },
    { name: 'scenic', windows: [[0.556, 0.57, 0.605, 0.62]], pose: { back: 8.5, across: -3.2, height: 4.4, ahead: 10, lookHeight: 3.4, lookAcross: 6.5, fov: 58 } },
    { name: 'scenic', windows: [[0.725, 0.738, 0.77, 0.785]], pose: { back: 10, across: 0.6, height: 7.8, ahead: 18, lookHeight: 8, fov: 58 } },
    { name: 'reveal', windows: [[0.785, 0.795, 0.8, 0.806]], pose: { back: 7.5, across: 1.6, height: 4.6, ahead: 9, lookHeight: 3.2, lookAcross: -9, fov: 54 } }
]

const CHASE = { back: 5.4, across: 0, height: 2.3, ahead: 6.4, lookHeight: 1.12, fov: 52 }

export class CameraDirector
{
    constructor(game)
    {
        this.game = game
        this.world = game.world.scrollWorld
        this.curve = this.world.roadCurve
        this.roadLength = this.world.roadLength
        this.geometries = stops.map(stop => stopGeometry(this.curve, this.roadLength, stop))

        this.position = new THREE.Vector3()
        this.target = new THREE.Vector3()
        this.lookTarget = new THREE.Vector3()
        this.fov = CHASE.fov
        this.shift = { x: 0, y: 0 }
        this.introWeight = 0
        this.readingCache = new Map()

        this.tmp = {
            frame: { position: new THREE.Vector3(), tangent: new THREE.Vector3(), side: new THREE.Vector3() },
            ahead: new THREE.Vector3(),
            pos: new THREE.Vector3(),
            tgt: new THREE.Vector3(),
            shotPos: new THREE.Vector3(),
            shotTgt: new THREE.Vector3()
        }

        this.solids = this.world.solidBoxes ?? []
    }

    frame(t, target = this.tmp.frame)
    {
        const clamped = clamp(t, 0, 1)
        this.curve.getPointAt(clamped, target.position)
        this.curve.getTangentAt(clamped, target.tangent).setY(0).normalize()
        target.side.set(-target.tangent.z, 0, target.tangent.x).normalize()
        return target
    }

    /** Free part of the screen around the reading panel, in pixels. */
    layout(viewport)
    {
        const { width, height } = viewport
        const masthead = width < 760 ? 64 : 84
        const desktop = width >= 900 && width / height >= 1.05
        if(desktop)
        {
            const panel = clamp(width * 0.3, 360, 470) + 40
            return { left: 0, right: width - panel, top: masthead, bottom: height - 92, width, height, desktop }
        }
        const sheet = Math.min(height * 0.5, 470)
        return { left: 0, right: width, top: masthead, bottom: height - sheet, width, height, desktop }
    }

    /**
     * The reading composition for one stop: square on to the board, sized to
     * fit the free part of the screen, with an off-axis shift that slides the
     * board beside the HTML panel instead of under it.
     */
    readingPose(index, viewport = { width: window.innerWidth, height: window.innerHeight })
    {
        const key = index + ':' + viewport.width + 'x' + viewport.height
        const cached = this.readingCache.get(key)
        if(cached)
            return cached

        const geometry = this.geometries[index]
        const layout = this.layout(viewport)
        const aspect = viewport.width / Math.max(1, viewport.height)
        const baseFov = layout.desktop ? 40 : 46
        const tanV = Math.tan(THREE.MathUtils.degToRad(baseFov) / 2)
        const tanH = tanV * aspect

        // Free region in NDC
        const ndcLeft = layout.left / viewport.width * 2 - 1
        const ndcRight = layout.right / viewport.width * 2 - 1
        const ndcTop = 1 - layout.top / viewport.height * 2
        const ndcBottom = 1 - layout.bottom / viewport.height * 2
        const centerX = (ndcLeft + ndcRight) / 2
        const centerY = (ndcTop + ndcBottom) / 2 + (layout.desktop ? 0.04 : 0)
        const freeHalfW = (ndcRight - ndcLeft) / 2 * 0.88
        const freeHalfH = (ndcTop - ndcBottom) / 2 * 0.86

        const fitW = (geometry.boardSize.width / 2) / (tanH * freeHalfW)
        const fitH = (geometry.boardSize.height / 2) / (tanV * freeHalfH)
        const finale = geometry.stop.id === 'contact'
        // The finale stands a little further back to take in the airport, but
        // the board must still read at the size of every other stop
        const preferred = finale ? Math.min(geometry.canonicalDistance, Math.max(fitW, fitH) * 1.12) : Math.min(geometry.canonicalDistance, layout.desktop ? 12.5 : 11)
        let distance = Math.max(preferred, fitW, fitH)
        let fov = baseFov

        // Never stand inside or behind a building: pull in front of it and
        // widen the lens just enough to keep the board framed the same way
        const clear = this.clearDistance(geometry.boardCenter, geometry.viewAxis, distance)
        if(clear < distance)
        {
            distance = Math.max(4.2, clear - 0.8)
            const needV = Math.max((geometry.boardSize.height / 2) / (distance * freeHalfH), (geometry.boardSize.width / 2) / (distance * aspect * freeHalfW))
            fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(needV)), baseFov, 74)
        }

        const position = geometry.boardCenter.clone().addScaledVector(geometry.viewAxis, distance)
        // Never below eye height of a standing person, never into the ground
        position.y = Math.max(position.y, 1.6)

        const pose = {
            position,
            target: geometry.boardCenter.clone(),
            fov,
            shift: { x: -centerX, y: -centerY },
            distance,
            layout
        }
        this.readingCache.set(key, pose)
        return pose
    }

    clearCache()
    {
        this.readingCache.clear()
    }

    /** Solid structures (Box3 list) the camera may never stand in or look through. */
    setSolids(boxes)
    {
        this.solids = boxes
        this.clearCache()
    }

    /** How far from `origin` along `direction` the line stays clear of every solid. */
    clearDistance(origin, direction, maxDistance)
    {
        const ray = this.ray ?? (this.ray = new THREE.Ray())
        const hit = this.hit ?? (this.hit = new THREE.Vector3())
        ray.set(origin, direction)
        let limit = maxDistance
        for(const box of this.solids)
        {
            if(box.containsPoint(origin))
                continue
            if(ray.intersectBox(box, hit))
                limit = Math.min(limit, hit.distanceTo(origin))
        }
        return limit
    }

    /** Base chase pose plus whichever cinematic shot windows are active. */
    chasePose(progress, speed, outPosition, outTarget)
    {
        const f = this.frame(progress)
        const speedFactor = clamp(speed / 11, 0, 1.4)

        let back = CHASE.back + speedFactor * 0.9
        let across = CHASE.across
        let height = CHASE.height + speedFactor * 0.15
        let ahead = CHASE.ahead + speedFactor * 1.6
        let lookHeight = CHASE.lookHeight
        let lookAcross = 0
        let fov = CHASE.fov + speedFactor * 3

        // Establishing: opens wide on the first stretch of road
        const establishing = 1 - smootherstep(0.012, 0.06, progress)
        back += establishing * 3.6
        height += establishing * 2.1
        ahead += establishing * 3

        for(const shot of SHOTS)
        {
            let weight = 0
            for(const [a, b, c, d] of shot.windows)
                weight = Math.max(weight, window01(progress, a, b, c, d))
            if(weight <= 0)
                continue
            const pose = shot.pose
            back += (pose.back - back) * weight
            across += (pose.across - across) * weight
            height += (pose.height - height) * weight
            ahead += (pose.ahead - ahead) * weight
            lookHeight += (pose.lookHeight - lookHeight) * weight
            lookAcross += ((pose.lookAcross ?? 0) - lookAcross) * weight
            fov += (pose.fov - fov) * weight
        }

        outPosition.copy(f.position)
            .addScaledVector(f.tangent, -back)
            .addScaledVector(f.side, across)
        outPosition.y = f.position.y + height

        this.curve.getPointAt(clamp(progress + ahead / this.roadLength, 0, 1), outTarget)
        outTarget.addScaledVector(f.side, lookAcross)
        outTarget.y = f.position.y + lookHeight

        return fov
    }

    /** Intro crane: high above the start, looking down the first stretch. */
    introPose(outPosition, outTarget)
    {
        const f = this.frame(0)
        outPosition.copy(f.position)
            .addScaledVector(f.tangent, -24)
            .addScaledVector(f.side, -14)
        outPosition.y = 19
        this.curve.getPointAt(0.05, outTarget)
        outTarget.y = 2
        return 50
    }

    /** Approximate approach/departure camera positions, for the visibility guard. */
    transitionSamples(index)
    {
        const geometry = this.geometries[index]
        const reading = this.readingPose(index, { width: 1440, height: 900 })
        const samples = []
        const position = new THREE.Vector3()
        const target = new THREE.Vector3()
        for(const metres of [3, 6, 10])
        {
            const t = clamp((geometry.riderMeters - metres) / this.roadLength, 0, 1)
            this.chasePose(t, 4, position, target)
            samples.push(position.clone().lerp(reading.position, approachWeight(metres)))
        }
        for(const metres of [3, 6])
        {
            const t = clamp((geometry.riderMeters + metres) / this.roadLength, 0, 1)
            this.chasePose(t, 4, position, target)
            samples.push(position.clone().lerp(reading.position, departWeight(metres)))
        }
        return samples
    }

    /** Push the camera out of solid buildings so it never clips into walls. */
    avoidSolids(position, toward)
    {
        for(const box of this.solids)
        {
            if(!box.containsPoint(position))
                continue
            // Rise above, or back toward the rider, whichever is shorter
            const rise = box.max.y + 0.8 - position.y
            const direction = toward.clone().sub(position)
            const length = direction.length()
            if(rise < length || length < 0.001)
                position.y += rise
            else
                position.addScaledVector(direction.normalize(), Math.min(length, rise))
        }
        position.y = Math.max(position.y, 0.7)
    }

    /**
     * Compute the desired camera for this frame.
     * `state`: { progress, speed, focus: { index, weight }, panel, explore, pointer, intro }
     */
    compose(state)
    {
        const { pos, tgt, shotPos, shotTgt } = this.tmp
        let fov = this.chasePose(state.progress, state.speed, pos, tgt)

        // Gentle pointer parallax on the chase shots only
        if(state.pointer)
        {
            const f = this.frame(state.progress)
            pos.addScaledVector(f.side, state.pointer.x * 0.35)
            pos.y -= state.pointer.y * 0.14
        }

        let shiftX = 0
        let shiftY = 0
        const focus = state.focus
        if(focus && focus.index !== null && focus.weight > 0.0001)
        {
            const reading = this.readingPose(focus.index)
            const w = focus.weight
            pos.lerp(reading.position, w)
            tgt.lerp(reading.target, w)
            fov += (reading.fov - fov) * w
            shiftX = reading.shift.x * w * state.panel
            shiftY = reading.shift.y * w * state.panel
        }

        if(state.intro > 0.0001)
        {
            const introFov = this.introPose(shotPos, shotTgt)
            const w = smootherstep(0, 1, state.intro)
            pos.lerp(shotPos, w)
            tgt.lerp(shotTgt, w)
            fov += (introFov - fov) * w
            shiftX *= 1 - w
            shiftY *= 1 - w
        }

        this.avoidSolids(pos, tgt)

        return { position: pos, target: tgt, fov, shift: { x: shiftX, y: shiftY } }
    }

    /** Apply a composed pose with critically-damped smoothing. */
    apply(camera, pose, delta, { immediate = false, ease = 4, focusWeight = 0 } = {})
    {
        const positionEase = immediate ? 1 : 1 - Math.exp(-delta * ease)
        const targetEase = immediate ? 1 : 1 - Math.exp(-delta * (ease * 1.25 + focusWeight * 2))
        this.position.lerp(pose.position, positionEase)
        this.lookTarget.lerp(pose.target, targetEase)
        if(immediate)
        {
            this.position.copy(pose.position)
            this.lookTarget.copy(pose.target)
        }
        camera.position.copy(this.position)
        camera.lookAt(this.lookTarget)

        const fovEase = immediate ? 1 : 1 - Math.exp(-delta * 3)
        this.fov += (pose.fov - this.fov) * fovEase
        this.shift.x += (pose.shift.x - this.shift.x) * (immediate ? 1 : 1 - Math.exp(-delta * 4.5))
        this.shift.y += (pose.shift.y - this.shift.y) * (immediate ? 1 : 1 - Math.exp(-delta * 4.5))

        camera.fov = this.fov
        camera.aspect = this.game.viewport.ratio
        camera.updateProjectionMatrix()
        // Off-axis projection: slide the image without rotating the camera, so
        // a framed board stays square-on beside the reading panel.
        if(Math.abs(this.shift.x) > 1e-5 || Math.abs(this.shift.y) > 1e-5)
        {
            camera.projectionMatrix.elements[8] += this.shift.x
            camera.projectionMatrix.elements[9] += this.shift.y
            camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
        }
    }
}
