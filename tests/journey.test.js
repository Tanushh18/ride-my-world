import { describe, expect, it } from 'vitest'
import { createMotionState, stepMotion, brakingDistance, travelTime } from '../sources/Game/utilities/motion.js'
import { buildViewVolume, sphereVolumeDistance, sphereIntersectsVolume, rectOverlap } from '../sources/Game/utilities/visibility.js'
import { stops, chapterProgress, chapterOrder, panelWords, readingSeconds, BOARD_SIZE } from '../sources/Game/Journey/stops.js'
import portfolio from '../sources/data/portfolio.js'

const RIDE = { maxSpeed: 11, accel: 3.2, decel: 4.4, jerk: 8 }

const simulate = (start, target, limits = RIDE, seconds = 20, dt = 1 / 60) =>
{
    let state = createMotionState(start)
    const trace = []
    for(let time = 0; time < seconds; time += dt)
    {
        state = stepMotion(state, target, { ...limits, dt })
        trace.push(state)
        if(state.arrived)
            break
    }
    return { state, trace }
}

describe('ride motion model', () =>
{
    it('arrives exactly on the target without overshooting', () =>
    {
        const { state, trace } = simulate(0, 40)
        expect(state.arrived).toBe(true)
        expect(state.position).toBe(40)
        expect(Math.max(...trace.map(step => step.position))).toBeLessThanOrEqual(40)
    })

    it('never exceeds the speed limit', () =>
    {
        const { trace } = simulate(0, 200)
        expect(Math.max(...trace.map(step => Math.abs(step.velocity)))).toBeLessThanOrEqual(RIDE.maxSpeed + 1e-6)
    })

    it('accelerates smoothly: acceleration changes no faster than the jerk limit (braking may ramp in 1.8x faster)', () =>
    {
        const dt = 1 / 60
        const { trace } = simulate(0, 120, RIDE, 30, dt)
        for(let i = 1; i < trace.length; i++)
        {
            const jerk = Math.abs(trace[i].acceleration - trace[i - 1].acceleration) / dt
            // Allow the final landing step, which snaps to rest
            if(!trace[i].arrived)
                expect(jerk).toBeLessThanOrEqual(RIDE.jerk * 1.8 + 1e-6)
        }
    })

    it('rides backwards as well as forwards', () =>
    {
        const { state } = simulate(50, 20)
        expect(state.arrived).toBe(true)
        expect(state.position).toBe(20)
    })

    it('is stable at very low and uneven frame rates', () =>
    {
        let state = createMotionState(0)
        const steps = [1 / 15, 1 / 144, 1 / 24, 1 / 60, 1 / 10]
        for(let i = 0; i < 2000 && !state.arrived; i++)
            state = stepMotion(state, 30, { ...RIDE, dt: steps[i % steps.length] })
        expect(state.arrived).toBe(true)
        expect(state.position).toBe(30)
        expect(Number.isFinite(state.velocity)).toBe(true)
    })

    it('computes braking distance and a positive travel time', () =>
    {
        expect(brakingDistance(10, 5)).toBeCloseTo(10)
        expect(travelTime(100, RIDE)).toBeGreaterThan(100 / RIDE.maxSpeed)
    })
})

describe('sight-line volumes', () =>
{
    const corners = [
        { x: -3, y: 0, z: 0 },
        { x: 3, y: 0, z: 0 },
        { x: 3, y: 4, z: 0 },
        { x: -3, y: 4, z: 0 }
    ]
    const apex = { x: 0, y: 2, z: 12 }
    const volume = buildViewVolume(apex, corners)

    it('contains a point on the line between camera and board', () =>
    {
        expect(sphereIntersectsVolume(volume, { x: 0, y: 2, z: 6 }, 0.2)).toBe(true)
    })

    it('does not contain points beside, behind the board or behind the camera', () =>
    {
        expect(sphereIntersectsVolume(volume, { x: 8, y: 2, z: 6 }, 0.5)).toBe(false)
        expect(sphereIntersectsVolume(volume, { x: 0, y: 2, z: -2 }, 0.5)).toBe(false)
        expect(sphereIntersectsVolume(volume, { x: 0, y: 2, z: 16 }, 0.5)).toBe(false)
    })

    it('reports a positive clearance outside and a negative one inside', () =>
    {
        expect(sphereVolumeDistance(volume, { x: 0, y: 2, z: 6 })).toBeLessThan(0)
        expect(sphereVolumeDistance(volume, { x: 10, y: 2, z: 6 })).toBeGreaterThan(0)
    })

    it('measures rectangle overlap area', () =>
    {
        expect(rectOverlap({ left: 0, right: 10, top: 0, bottom: 10 }, { left: 5, right: 15, top: 5, bottom: 15 })).toBe(25)
        expect(rectOverlap({ left: 0, right: 10, top: 0, bottom: 10 }, { left: 11, right: 15, top: 0, bottom: 10 })).toBe(0)
    })
})

describe('landmarks', () =>
{
    it('are in route order and inside the road', () =>
    {
        for(let i = 1; i < stops.length; i++)
            expect(stops[i].t).toBeGreaterThan(stops[i - 1].t)
        expect(stops[0].t).toBeGreaterThan(0)
        expect(stops[stops.length - 1].t).toBeLessThan(1)
    })

    it('are far enough apart to brake into each one comfortably', () =>
    {
        const roadLength = 341
        for(let i = 1; i < stops.length; i++)
            expect((stops[i].t - stops[i - 1].t) * roadLength).toBeGreaterThan(brakingDistance(RIDE.maxSpeed, RIDE.decel) * 0.5)
    })

    it('have unique ids and a board with short copy', () =>
    {
        const ids = new Set(stops.map(stop => stop.id))
        expect(ids.size).toBe(stops.length)
        for(const stop of stops)
        {
            expect(stop.board.title.length).toBeLessThanOrEqual(34)
            expect(stop.board.tags.length).toBeLessThanOrEqual(6)
            expect([1, -1]).toContain(stop.side)
        }
        expect(BOARD_SIZE.width / BOARD_SIZE.height).toBeGreaterThan(1.5)
    })

    it('only show facts that exist in the portfolio data', () =>
    {
        const source = JSON.stringify(portfolio).toUpperCase()
        for(const stop of stops.filter(stop => stop.panel.type === 'experience'))
        {
            const entry = portfolio.experience[stop.panel.index]
            expect(stop.board.subtitle).toContain(entry.company)
            expect(source).toContain(entry.title.toUpperCase())
        }
        const contact = stops.find(stop => stop.panel.type === 'contact')
        expect(JSON.stringify(contact.board)).toContain(portfolio.contact.email)
    })

    it('cover every chapter, with every experience entry its own stop', () =>
    {
        for(const chapter of chapterOrder)
            expect(chapterProgress[chapter]).toBeTypeOf('number')
        expect(stops.filter(stop => stop.panel.type === 'experience')).toHaveLength(portfolio.experience.length)
    })

    it('estimate reading time from the panel content', () =>
    {
        for(const stop of stops)
        {
            const words = panelWords(stop)
            expect(words).toBeGreaterThan(5)
            const seconds = readingSeconds(words)
            expect(seconds).toBeGreaterThanOrEqual(7)
            expect(seconds).toBeLessThanOrEqual(24)
        }
    })
})
