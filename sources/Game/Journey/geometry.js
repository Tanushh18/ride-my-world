import * as THREE from 'three/webgpu'
import { BOARD_HEIGHT, BOARD_LEAD, BOARD_OFFSET, BOARD_SIZE } from './stops.js'

/**
 * Shared landmark geometry. The board builder, the camera director and the
 * visibility guard all derive their numbers from here, so a board is always
 * angled at exactly the camera that is meant to read it.
 *
 * The canonical reading camera stands behind and slightly to the far side of
 * the stopped rider. From there the rider sits in the lower foreground and the
 * board — set ahead on the other verge — fills the upper part of the frame.
 * The board is then yawed to face that camera squarely, the way roadside
 * billboards are angled toward oncoming traffic.
 */
export const READING = {
    back: 4.6,
    across: 1.7,
    height: 2.45,
    // A grander destination composition for the final stop
    finaleBack: 8.5,
    finaleAcross: 3.4,
    finaleHeight: 4.1
}

export const frameAt = (curve, t, target = {}) =>
{
    const clamped = THREE.MathUtils.clamp(t, 0, 1)
    const position = curve.getPointAt(clamped, target.position ?? new THREE.Vector3())
    const tangent = curve.getTangentAt(clamped, target.tangent ?? new THREE.Vector3()).setY(0).normalize()
    const side = (target.side ?? new THREE.Vector3()).set(-tangent.z, 0, tangent.x).normalize()
    return { position, tangent, side, yaw: Math.atan2(-tangent.z, tangent.x) }
}

/**
 * Everything static about one stop: where the rider halts, where its board
 * stands and which way it faces, and the canonical camera it faces.
 */
export const stopGeometry = (curve, roadLength, stop) =>
{
    const rider = frameAt(curve, stop.t)
    const boardT = Math.min(1, stop.t + BOARD_LEAD / roadLength)
    const boardFrame = frameAt(curve, boardT)

    const boardCenter = boardFrame.position.clone().addScaledVector(boardFrame.side, stop.side * BOARD_OFFSET)
    boardCenter.y = BOARD_HEIGHT

    const back = stop.id === 'contact' ? READING.finaleBack : READING.back
    const across = stop.id === 'contact' ? READING.finaleAcross : READING.across
    const height = stop.id === 'contact' ? READING.finaleHeight : READING.height

    const camera = rider.position.clone()
        .addScaledVector(rider.tangent, -back)
        .addScaledVector(rider.side, -stop.side * across)
    camera.y = rider.position.y + height

    // Horizontal facing only: posts stay vertical
    const normal = camera.clone().sub(boardCenter).setY(0).normalize()
    const yaw = Math.atan2(normal.x, normal.z)

    // Direction from the board to the camera including height, used to slide
    // the camera nearer or further while keeping the board square on.
    const viewAxis = camera.clone().sub(boardCenter).normalize()

    return {
        stop,
        riderT: stop.t,
        riderMeters: stop.t * roadLength,
        rider,
        boardT,
        boardFrame,
        boardCenter,
        boardNormal: normal,
        boardYaw: yaw,
        boardSize: BOARD_SIZE,
        canonicalCamera: camera,
        canonicalDistance: camera.distanceTo(boardCenter),
        viewAxis
    }
}

/** World-space corners of a board rectangle, expanded by `margin` metres. */
export const boardCorners = (geometry, margin = 0) =>
{
    const halfW = geometry.boardSize.width / 2 + margin
    const halfH = geometry.boardSize.height / 2 + margin
    const right = new THREE.Vector3(geometry.boardNormal.z, 0, -geometry.boardNormal.x)
    const c = geometry.boardCenter
    return [
        c.clone().addScaledVector(right, -halfW).setY(c.y - halfH),
        c.clone().addScaledVector(right, halfW).setY(c.y - halfH),
        c.clone().addScaledVector(right, halfW).setY(c.y + halfH),
        c.clone().addScaledVector(right, -halfW).setY(c.y + halfH)
    ]
}
