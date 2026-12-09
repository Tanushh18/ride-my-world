/**
 * Pure one-dimensional ride kinematics, in metres along the road.
 *
 * The scooter never "eases" toward the scroll target any more. It has a
 * velocity and an acceleration, both limited, and acceleration itself changes
 * at a limited rate (jerk), so pulling away and braking feel like a real
 * vehicle instead of an exponential slide. The braking profile is the classic
 * v = sqrt(2·a·d), with a safety margin, so the scooter arrives at a stop with
 * no overshoot and no crawl.
 */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export const createMotionState = (position = 0) => ({ position, velocity: 0, acceleration: 0 })

/** Distance needed to brake from `speed` to rest at `decel`. */
export const brakingDistance = (speed, decel) => (speed * speed) / (2 * Math.max(decel, 1e-6))

/**
 * Advance `state` toward `target`.
 *
 * Options:
 *   maxSpeed  m/s cap
 *   accel     m/s² when speeding up
 *   decel     m/s² when slowing down
 *   jerk      m/s³ limit on how fast acceleration may change (comfort)
 *   dt        seconds
 *
 * Returns a new state; `arrived` is true when the target was reached this step.
 */
export const stepMotion = (state, target, { maxSpeed, accel, decel, jerk = 9, dt, response = 3.4 }) =>
{
    const step = Math.max(0, Math.min(dt, 0.1))
    const distance = target - state.position
    const absDistance = Math.abs(distance)
    const direction = Math.sign(distance)

    if(step === 0)
        return { ...state, arrived: absDistance < 1e-4 }

    // Speed that still allows a comfortable stop at the target. The 0.8 factor
    // leaves margin for the jerk-limited ramp into braking.
    let desired = 0
    if(absDistance > 1e-4)
    {
        const profile = Math.sqrt(2 * decel * 0.8 * absDistance)
        const creep = Math.min(0.6, absDistance / step)
        desired = direction * Math.min(maxSpeed, Math.max(creep, profile))
    }

    const speedingUp = Math.abs(desired) > Math.abs(state.velocity)
        && Math.sign(desired) * Math.sign(state.velocity) >= 0
    const limit = speedingUp ? accel : decel
    const wanted = clamp((desired - state.velocity) * response, -limit, limit)

    // Braking toward a nearer stop is allowed to ramp in faster than pulling away
    const jerkLimit = (speedingUp ? jerk : jerk * 1.8) * step
    const acceleration = state.acceleration + clamp(wanted - state.acceleration, -jerkLimit, jerkLimit)

    let velocity = state.velocity + acceleration * step
    // Never accelerate past the wanted speed within one step
    if(Math.sign(desired - state.velocity) !== Math.sign(desired - velocity) && desired !== state.velocity)
        velocity = desired

    let position = state.position + velocity * step

    // No overshoot: crossing the target lands on it, at rest
    const crossed = direction !== 0 && Math.sign(target - position) !== direction
    if(crossed || (Math.abs(target - position) < 0.004 && Math.abs(velocity) < 0.12))
        return { position: target, velocity: 0, acceleration: 0, arrived: true }

    return { position, velocity, acceleration, arrived: false }
}

/** Seconds needed to cover `distance` from rest to rest under the limits (approximate). */
export const travelTime = (distance, { maxSpeed, accel, decel }) =>
{
    const d = Math.abs(distance)
    const rampUp = brakingDistance(maxSpeed, accel)
    const rampDown = brakingDistance(maxSpeed, decel)
    if(rampUp + rampDown >= d)
    {
        const peak = Math.sqrt(2 * d * accel * decel / (accel + decel))
        return peak / accel + peak / decel
    }
    return maxSpeed / accel + maxSpeed / decel + (d - rampUp - rampDown) / maxSpeed
}
