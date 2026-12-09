import * as THREE from 'three/webgpu'
import { Events } from './Events.js'
import { stops, chapterProgress, chapterOrder } from './Journey/stops.js'
import { CameraDirector, approachWeight, departWeight } from './Journey/CameraDirector.js'
import { BoardVisibility } from './Journey/BoardVisibility.js'
import { createMotionState, stepMotion, brakingDistance } from './utilities/motion.js'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

// Ride feel. Speeds are metres per second along the road.
const RIDE = { maxSpeed: 11, accel: 3.2, decel: 4.4, jerk: 8 }
const TRANSIT = { maxSpeed: 24, accel: 7, decel: 7.5, jerk: 22 }

// Humanised throttle: input pushes the goal ahead of the scooter, but never
// more than MAX_LEAD metres, so the ride moves only while someone is scrolling
// and settles within a couple of seconds after they stop.
const MAX_LEAD = 18
const WHEEL_METRES_PER_PIXEL = 0.045
const TOUCH_METRES_PER_PIXEL = 0.075
const MAX_WHEEL_STEP = 6
const GESTURE_GAP_MS = 220
const MIN_HOLD_MS = 1100
const ARRIVE_EPSILON = 0.6
const PANEL_CLOSE_DISTANCE = 2.6
const MAGNET_BEFORE = 7
const MAGNET_AFTER = 3.5
const MAGNET_IDLE_MS = 380
const FADE_CUT_DISTANCE = 70

const isInteractive = (target) => Boolean(target?.closest?.('.reading-panel, .journey-dock, .journey-sheet, .destinations-menu, .quality-menu, input, textarea, select, [contenteditable="true"]'))
// Surfaces that scroll their own content under the wheel
const OWN_SCROLL = '.reading-panel, .journey-sheet, .destinations-menu, .quality-menu, input, textarea, select, [contenteditable="true"]'

/** True when something between `target` and `root` can still scroll by `delta`. */
const canScrollWithin = (target, root, delta) =>
{
    for(let node = target; node && node !== root.parentElement; node = node.parentElement)
    {
        if(!(node instanceof HTMLElement) || node.scrollHeight <= node.clientHeight + 1)
            continue
        const overflow = getComputedStyle(node).overflowY
        if(overflow !== 'auto' && overflow !== 'scroll')
            continue
        if(delta > 0 ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0)
            return true
    }
    return false
}

/**
 * The journey controller: one scooter, one road, one source of motion.
 *
 * Input (wheel, touch, keys, the dock buttons) never moves the scooter
 * directly. It moves a goal along the road; the scooter follows that goal with
 * a jerk-limited acceleration model, brakes smoothly into landmarks and holds
 * there while the visitor reads. Holds are released only by a new, deliberate
 * gesture or an explicit Continue — never by the momentum of an earlier fling.
 *
 * The page scroll position mirrors the ride (so the scrollbar, anchors and the
 * HTML chapters stay in step), and dragging the scrollbar is treated as a seek.
 *
 * Everything happens in one view: the ride, the landmark boards, and an
 * accessible HTML reading panel with the full detail for each stop.
 */
export class ScrollTour
{
    constructor(game)
    {
        this.game = game
        this.active = true
        this.events = new Events()
        this.paceScale = 1
        this.paused = false
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

        this.roadCurve = this.game.world.scrollWorld.roadCurve
        this.roadLength = this.roadCurve.getLength()
        this.stops = stops
        this.stopMetres = stops.map(stop => stop.t * this.roadLength)
        this.startMetres = 0
        this.endMetres = this.stopMetres[this.stopMetres.length - 1]

        this.director = new CameraDirector(game)
        this.visibility = new BoardVisibility(game, this.director)
        this.game.world.scrollWorld.visibility = this.visibility

        // Ride state
        this.motion = createMotionState(this.stopMetres[0])
        this.goal = this.stopMetres[0]
        this.progress = this.motion.position / this.roadLength
        this.targetProgress = this.progress
        this.holding = 0
        this.holdStart = performance.now() - MIN_HOLD_MS
        this.released = null
        this.transit = null
        this.arrivedIndex = 0
        this.lastStopIndex = 0
        this.panelIndex = null
        this.lastInputAt = 0
        this.lastWheelAt = 0
        this.surfaceInputAt = -Infinity
        this.distance = this.motion.position

        // Compatibility with systems that read the old tour fields
        this.bannerPauseAt = this.stops[0].t
        this.bannerPauseCount = 0
        this.storyFocusWeight = 0
        this.storyFocusStop = null
        this.focusIndex = null
        this.chapterStops = chapterProgress
        this.storyFocusStops = this.director.geometries.map(geometry => ({
            t: geometry.stop.t,
            side: geometry.stop.side,
            target: geometry.boardCenter,
            normal: geometry.boardNormal
        }))

        this.ridePosition = new THREE.Vector3()
        this.routePoint = new THREE.Vector3()
        this.tangent = new THREE.Vector3()
        this.side = new THREE.Vector3()
        this.cameraTarget = new THREE.Vector3()
        this.lookDirection = new THREE.Vector3()
        this.pointer = { x: 0, y: 0 }
        this.pointerTarget = { x: 0, y: 0 }
        this.focusSmoothed = 0
        this.panelWeight = 0
        this.intro = 1
        this.introRunning = false
        this.chapter = null

        this.sections = Array.from(document.querySelectorAll('[data-chapter]'))
        this.navLinks = Array.from(document.querySelectorAll('[data-nav-target]'))
        this.progressBar = document.querySelector('.js-progress-bar')
        this.progressLabel = document.querySelector('.js-progress-label')
        this.sectionTops = []
        this.syncedScrollY = null

        this.measureSections()
        this.bindInput()

        const camera = this.game.view.camera
        this.updateRide(0)
        this.update(camera, true)
        this.syncScroll(true)

        // Deep link: #stop=projects or #stop=7 opens the ride at that landmark
        const deepLink = window.location.hash.match(/stop=([\w-]+)/i)?.[1]
        if(deepLink)
        {
            const byId = this.stops.findIndex(stop => stop.id === deepLink || stop.chapter === deepLink)
            const index = byId !== -1 ? byId : Number(deepLink) - 1
            if(Number.isInteger(index) && index >= 0 && index < this.stops.length)
            {
                this.intro = 0
                this.place(index)
            }
        }
    }

    // ------------------------------------------------------------------ input

    bindInput()
    {
        this.onWheel = (event) =>
        {
            if(event.ctrlKey || document.documentElement.classList.contains('is-awaiting-start'))
                return
            const lineHeight = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1
            const delta = (Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX) * lineHeight
            const surface = event.target?.closest?.(OWN_SCROLL)
            if(surface)
            {
                // Panels and menus scroll their own text. Once they cannot,
                // stop the page underneath from scrolling natively: the scroll
                // listener would read that as a seek along the road.
                if(!canScrollWithin(event.target, surface, delta))
                    event.preventDefault()
                this.surfaceInputAt = performance.now()
                return
            }
            // Anywhere else, the dock included, the wheel rides
            event.preventDefault()
            const now = performance.now()
            const fresh = now - this.lastWheelAt > GESTURE_GAP_MS
            this.lastWheelAt = now
            this.push(clamp(delta * WHEEL_METRES_PER_PIXEL, -MAX_WHEEL_STEP, MAX_WHEEL_STEP), fresh)
        }

        this.touch = null
        this.onTouchStart = (event) =>
        {
            if(isInteractive(event.target) || event.touches.length !== 1)
            {
                if(isInteractive(event.target))
                    this.surfaceInputAt = performance.now()
                this.touch = null
                return
            }
            const y = event.touches[0].clientY
            this.touch = { y, lastY: y, lastTime: performance.now(), velocity: 0, fresh: true }
        }
        this.onTouchMove = (event) =>
        {
            if(!this.touch)
                return
            event.preventDefault()
            const y = event.touches[0].clientY
            const now = performance.now()
            const dy = this.touch.lastY - y
            const dt = Math.max(1, now - this.touch.lastTime)
            this.touch.velocity = this.touch.velocity * 0.6 + (dy / dt) * 0.4
            this.touch.lastY = y
            this.touch.lastTime = now
            this.push(dy * TOUCH_METRES_PER_PIXEL, this.touch.fresh)
            this.touch.fresh = false
        }
        this.onTouchEnd = () =>
        {
            if(!this.touch)
                return
            // A flick carries a little momentum, as a human gesture would
            const carry = clamp(this.touch.velocity * 120 * TOUCH_METRES_PER_PIXEL, -8, 8)
            if(Math.abs(carry) > 0.3)
                this.push(carry, false)
            this.touch = null
        }

        this.onKeyDown = (event) =>
        {
            if(event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey)
                return
            if(document.documentElement.classList.contains('is-awaiting-start'))
                return
            const interactive = isInteractive(event.target) || event.target?.closest?.('a, button')
            const steps = { ArrowDown: 5, ArrowUp: -5, PageDown: 15, PageUp: -15, ' ': event.shiftKey ? -15 : 15 }
            if(event.key in steps && !interactive)
            {
                event.preventDefault()
                this.push(steps[event.key], !event.repeat)
                return
            }
            if(interactive)
                return
            if(event.key === 'ArrowRight' || event.key === 'Enter' || event.key === 'n')
            {
                event.preventDefault()
                this.next()
            }
            else if(event.key === 'ArrowLeft' || event.key === 'p')
            {
                event.preventDefault()
                this.previous()
            }
            else if(event.key === 'Home')
            {
                event.preventDefault()
                this.goToStop(0)
            }
            else if(event.key === 'End')
            {
                event.preventDefault()
                this.goToStop(this.stops.length - 1)
            }
        }

        this.onScroll = () =>
        {
            // Our own scroll sync lands within a pixel or two of what we set.
            // Anything else is the scrollbar, find-in-page or an anchor: a seek.
            if(this.syncedScrollY !== null && Math.abs(window.scrollY - this.syncedScrollY) < 4)
                return
            const now = performance.now()
            if(now - this.lastWheelAt < 160 || this.touch)
                return
            // A drag or wheel on the reading sheet can chain into the page
            // when the sheet has nothing left to scroll: that is not a seek
            if(now - this.surfaceInputAt < 900)
            {
                this.syncScroll(true)
                return
            }
            this.seek(this.progressForScroll(window.scrollY))
        }

        this.onPointerMove = (event) =>
        {
            if(event.pointerType === 'touch')
                return
            this.pointerTarget.x = clamp((event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2, -1, 1)
            this.pointerTarget.y = clamp((event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2, -1, 1)
            document.documentElement.style.setProperty('--cursor-x', event.clientX + 'px')
            document.documentElement.style.setProperty('--cursor-y', event.clientY + 'px')
        }

        this.onAnchorClick = (event) =>
        {
            const link = event.target.closest?.('a[href^="#"]')
            if(!link)
                return
            const id = link.dataset.navTarget ?? link.getAttribute('href').slice(1)
            const chapter = this.sections.find(section => section.id === id)?.dataset.chapter
            if(!chapter)
                return
            event.preventDefault()
            this.goToChapter(chapter)
        }

        this.onResize = () =>
        {
            this.director.clearCache()
            this.measureSections()
            this.syncScroll(true)
        }

        window.addEventListener('wheel', this.onWheel, { passive: false })
        window.addEventListener('touchstart', this.onTouchStart, { passive: true })
        window.addEventListener('touchmove', this.onTouchMove, { passive: false })
        window.addEventListener('touchend', this.onTouchEnd, { passive: true })
        window.addEventListener('touchcancel', this.onTouchEnd, { passive: true })
        window.addEventListener('keydown', this.onKeyDown)
        window.addEventListener('scroll', this.onScroll, { passive: true })
        window.addEventListener('pointermove', this.onPointerMove, { passive: true })
        window.addEventListener('resize', this.onResize)
        document.addEventListener('click', this.onAnchorClick)
    }

    /** Throttle input: move the goal, never further than MAX_LEAD ahead. */
    push(metres, freshGesture)
    {
        if(this.paused || !Number.isFinite(metres) || metres === 0)
            return
        this.lastInputAt = performance.now()

        if(this.holding !== null)
        {
            const held = performance.now() - this.holdStart
            // A hold yields only to a new, deliberate gesture after a beat
            if(!freshGesture || held < MIN_HOLD_MS)
                return
            this.release()
        }
        if(this.transit !== null)
        {
            // Taking the wheel during a transit cancels it where we are
            this.transit = null
            this.goal = this.motion.position
        }

        const base = Math.abs(this.goal - this.motion.position) > MAX_LEAD ? this.motion.position : this.goal
        this.goal = clamp(base + metres, this.motion.position - MAX_LEAD, this.motion.position + MAX_LEAD)
        this.goal = clamp(this.goal, this.startMetres, this.endMetres)
        this.emitState()
    }

    release()
    {
        if(this.holding === null)
            return
        this.released = this.holding
        this.holding = null
        this.bannerPauseAt = null
        this.emitState()
    }

    // ------------------------------------------------------------ navigation

    /** Index of the stop at or behind the scooter. */
    currentIndex()
    {
        if(this.holding !== null)
            return this.holding
        let index = 0
        for(let i = 0; i < this.stopMetres.length; i++)
            if(this.stopMetres[i] <= this.motion.position + ARRIVE_EPSILON)
                index = i
        return index
    }

    next()
    {
        const position = this.motion.position
        const ahead = this.stopMetres.findIndex(metres => metres > position + ARRIVE_EPSILON)
        if(ahead === -1)
            return this.goToStop(0)
        return this.goToStop(ahead)
    }

    previous()
    {
        const position = this.motion.position
        let behind = -1
        for(let i = 0; i < this.stopMetres.length; i++)
            if(this.stopMetres[i] < position - ARRIVE_EPSILON)
                behind = i
        return this.goToStop(Math.max(0, behind))
    }

    goToChapter(chapter)
    {
        const index = this.stops.findIndex(stop => stop.chapter === chapter)
        if(index === -1)
            return
        this.goToStop(index)
    }

    /**
     * Travel to a landmark. Short hops ride there (skipping holds on the way);
     * long jumps use a quick fade cut so nobody waits through half the map.
     */
    goToStop(index)
    {
        index = clamp(index, 0, this.stops.length - 1)
        const metres = this.stopMetres[index]
        this.paused = false
        if(this.holding === index)
        {
            this.emitState()
            return
        }
        this.holding = null
        this.bannerPauseAt = null
        this.released = null
        this.transit = index
        this.goal = metres

        const distance = Math.abs(metres - this.motion.position)
        if(distance > (this.reducedMotion ? 8 : FADE_CUT_DISTANCE))
            this.fadeCut(index)
        this.emitState()
    }

    /** Seek to a progress (scrollbar drag, find-in-page, deep link). */
    seek(progress)
    {
        const metres = clamp(progress * this.roadLength, this.startMetres, this.endMetres)
        // Land on a nearby landmark rather than just short of it
        let index = -1
        this.stopMetres.forEach((stop, i) =>
        {
            if(Math.abs(stop - metres) < 22 && (index === -1 || Math.abs(stop - metres) < Math.abs(this.stopMetres[index] - metres)))
                index = i
        })
        if(index !== -1)
            return this.goToStop(index)
        this.holding = null
        this.bannerPauseAt = null
        this.transit = -1
        this.goal = metres
        this.emitState()
    }

    fadeCut(index)
    {
        const root = document.documentElement
        root.classList.add('is-cutting')
        this.cutting = true
        window.setTimeout(() =>
        {
            const metres = this.stopMetres[index]
            const approach = Math.max(this.startMetres, metres - (this.reducedMotion ? 0 : 16))
            this.motion = createMotionState(approach)
            this.motion.velocity = this.reducedMotion ? 0 : 6
            this.distance += 0
            this.updateRide(0)
            this.update(this.game.view.camera, true)
            this.syncScroll(true)
            root.classList.remove('is-cutting')
            this.cutting = false
        }, this.reducedMotion ? 60 : 340)
    }

    /**
     * Put the scooter somewhere instantly, settled (deep links, tests, tools).
     * `place(index)` stops at a landmark; `place(null, metres)` parks on the road.
     */
    place(index, metres = null)
    {
        const at = index !== null && index !== undefined ? this.stopMetres[clamp(index, 0, this.stops.length - 1)] : clamp(metres ?? 0, this.startMetres, this.endMetres)
        this.motion = createMotionState(at)
        this.goal = at
        this.transit = null
        this.released = null
        this.holding = index !== null && index !== undefined ? clamp(index, 0, this.stops.length - 1) : null
        this.holdStart = performance.now() - MIN_HOLD_MS
        if(this.holding !== null)
        {
            this.lastStopIndex = this.holding
            this.bannerPauseAt = this.stops[this.holding].t
        }
        this.updateRide(0)
        this.update(this.game.view.camera, true)
        this.syncScroll(true)
        this.emitState()
    }

    setPaused(paused)
    {
        this.paused = paused
        if(paused)
        {
            this.transit = null
            const direction = Math.sign(this.motion.velocity)
            this.goal = clamp(this.motion.position + direction * brakingDistance(Math.abs(this.motion.velocity), RIDE.decel), this.startMetres, this.endMetres)
        }
        this.emitState()
    }

    startIntro()
    {
        this.intro = this.reducedMotion ? 0 : 1
        this.introRunning = true
    }

    // ------------------------------------------------------------ scroll map

    measureSections()
    {
        this.sectionTops = this.sections.map(section => section.getBoundingClientRect().top + window.scrollY)
        this.maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
    }

    sectionStops()
    {
        return this.sections.map((section, index) => chapterProgress[section.dataset.chapter] ?? index / Math.max(1, this.sections.length - 1))
    }

    progressForScroll(scrollY)
    {
        const tops = this.sectionTops
        const values = this.sectionStops()
        if(tops.length < 2)
            return clamp(scrollY / this.maxScroll, 0, 1) * (this.endMetres / this.roadLength)
        let index = 0
        while(index < tops.length - 1 && tops[index + 1] <= scrollY)
            index++
        if(index >= tops.length - 1)
            return values[values.length - 1]
        const span = Math.max(1, tops[index + 1] - tops[index])
        const ratio = clamp((scrollY - tops[index]) / span, 0, 1)
        return values[index] + (values[index + 1] - values[index]) * ratio
    }

    scrollForProgress(progress)
    {
        const tops = this.sectionTops
        const values = this.sectionStops()
        if(tops.length < 2)
            return progress * this.maxScroll
        if(progress <= values[0])
            return tops[0]
        for(let i = 0; i < values.length - 1; i++)
        {
            if(progress <= values[i + 1])
            {
                const ratio = (progress - values[i]) / Math.max(1e-6, values[i + 1] - values[i])
                return tops[i] + (tops[i + 1] - tops[i]) * ratio
            }
        }
        return Math.min(this.maxScroll, tops[tops.length - 1])
    }

    /** Retained for tests and tooling: refresh the target from the scroll position. */
    measureScroll()
    {
        this.measureSections()
        this.targetProgress = this.progressForScroll(window.scrollY)
        this.seek(this.targetProgress)
    }

    syncScroll(force = false)
    {
        const y = Math.round(this.scrollForProgress(this.progress))
        if(!force && this.syncedScrollY !== null && Math.abs(y - this.syncedScrollY) < 1)
            return
        this.syncedScrollY = y
        if(Math.abs(window.scrollY - y) >= 1)
            window.scrollTo({ top: y, behavior: 'instant' })
    }

    // ----------------------------------------------------------------- ride

    limits()
    {
        const base = this.transit !== null ? TRANSIT : RIDE
        const pace = this.paceScale
        const motionBoost = this.reducedMotion ? 2.2 : 1
        return {
            maxSpeed: base.maxSpeed * pace,
            accel: base.accel * pace * pace * motionBoost,
            decel: base.decel * pace * pace * motionBoost,
            jerk: base.jerk * pace * pace * pace * motionBoost
        }
    }

    /** The point the scooter is actually heading for this frame. */
    effectiveTarget(now)
    {
        if(this.holding !== null)
            return { metres: this.stopMetres[this.holding], stop: this.holding }

        const position = this.motion.position
        if(this.transit !== null && this.transit >= 0)
            return { metres: this.stopMetres[this.transit], stop: this.transit }
        if(this.transit === -1)
            return { metres: this.goal, stop: null }

        // Forget a released stop once we have ridden clear of it
        if(this.released !== null && Math.abs(position - this.stopMetres[this.released]) > 4)
            this.released = null

        // Brake for the first landmark between here and the goal
        const direction = Math.sign(this.goal - position)
        if(direction !== 0)
        {
            const order = direction > 0 ? this.stopMetres.map((m, i) => i) : this.stopMetres.map((m, i) => this.stopMetres.length - 1 - i)
            for(const i of order)
            {
                if(i === this.released)
                    continue
                const metres = this.stopMetres[i]
                const between = direction > 0
                    ? metres > position + 0.05 && metres <= this.goal
                    : metres < position - 0.05 && metres >= this.goal
                if(between)
                {
                    this.goal = metres
                    return { metres, stop: i }
                }
            }
        }

        // Gentle magnet: a goal left just short of (or just past) a landmark
        // after the visitor stops scrolling settles on it.
        if(now - this.lastInputAt > MAGNET_IDLE_MS)
        {
            for(let i = 0; i < this.stopMetres.length; i++)
            {
                if(i === this.released)
                    continue
                const delta = this.stopMetres[i] - this.goal
                if((delta >= 0 && delta < MAGNET_BEFORE) || (delta < 0 && -delta < MAGNET_AFTER))
                {
                    this.goal = this.stopMetres[i]
                    return { metres: this.goal, stop: i }
                }
            }
        }

        return { metres: this.goal, stop: null }
    }

    updateRide(delta)
    {
        const now = performance.now()
        const target = this.effectiveTarget(now)
        this.currentTarget = target
        const before = this.motion.position
        this.motion = stepMotion(this.motion, target.metres, { ...this.limits(), dt: delta })
        this.distance += Math.abs(this.motion.position - before)

        // Arrival
        if(this.motion.arrived && target.stop !== null)
        {
            if(this.holding === null && this.released !== target.stop)
            {
                this.holding = target.stop
                this.holdStart = now
                this.bannerPauseAt = this.stops[target.stop].t
                this.bannerPauseCount++
                this.lastStopIndex = target.stop
                this.events.trigger('arrive', [target.stop])
            }
            if(this.transit !== null)
            {
                this.transit = null
                this.syncScroll(true)
            }
            this.emitState()
        }
        else if(this.motion.arrived && this.transit === -1)
        {
            this.transit = null
            this.emitState()
        }

        this.progress = this.motion.position / this.roadLength
        this.targetProgress = target.metres / this.roadLength

        // Which landmark (if any) is the visitor at?
        let arrived = null
        this.stopMetres.forEach((metres, i) =>
        {
            if(Math.abs(metres - this.motion.position) < ARRIVE_EPSILON && Math.abs(this.motion.velocity) < 0.35)
                arrived = i
        })
        this.arrivedIndex = arrived

        let panel = this.panelIndex
        if(this.cutting)
            panel = null
        else if(this.holding !== null)
            panel = this.holding
        else if(arrived !== null)
            panel = arrived
        else if(panel !== null && Math.abs(this.stopMetres[panel] - this.motion.position) > PANEL_CLOSE_DISTANCE)
            panel = null
        if(this.intro > 0.2)
            panel = null
        if(panel !== this.panelIndex)
        {
            const previous = this.panelIndex
            this.panelIndex = panel
            if(previous !== null)
                this.events.trigger('depart', [previous])
            this.events.trigger('panel', [panel])
        }
    }

    /** Reading focus: approach, hold and departure blended into one weight. */
    updateFocus(delta, immediate)
    {
        let weight = 0
        let index = null
        {
            const position = this.motion.position
            const target = this.currentTarget ?? { stop: null }
            this.stopMetres.forEach((metres, i) =>
            {
                let w = 0
                const ahead = metres - position
                if(this.holding === i || this.arrivedIndex === i)
                    w = 1
                else if(target.stop === i && Math.sign(ahead) === Math.sign(this.motion.velocity || ahead))
                    w = approachWeight(Math.abs(ahead))
                else if((this.lastStopIndex === i || this.released === i) && Math.abs(ahead) < 14)
                    w = departWeight(Math.abs(ahead))
                if(w > weight)
                {
                    weight = w
                    index = i
                }
            })
        }

        const rate = immediate ? 1 : 1 - Math.exp(-delta * 5 * this.paceScale)
        if(index !== null)
            this.focusIndex = index
        this.focusSmoothed += (weight - this.focusSmoothed) * rate
        if(this.focusSmoothed < 0.0005 && weight === 0)
            this.focusIndex = null

        this.storyFocusWeight = this.focusSmoothed
        this.storyFocusStop = this.focusIndex !== null ? this.stops[this.focusIndex].t : null

        const panelTarget = this.panelIndex !== null ? 1 : 0
        this.panelWeight += (panelTarget - this.panelWeight) * (immediate ? 1 : 1 - Math.exp(-delta * 4.5))
    }

    updateVehicle()
    {
        const t = clamp(this.progress, 0, 1)
        this.roadCurve.getPointAt(t, this.routePoint)
        this.roadCurve.getTangentAt(t, this.tangent).setY(0).normalize()
        this.side.set(-this.tangent.z, 0, this.tangent.x).normalize()

        // Curvature from the heading change across a short arc
        const ds = 2.5 / this.roadLength
        const behind = this.roadCurve.getTangentAt(clamp(t - ds, 0, 1)).setY(0).normalize()
        const ahead = this.roadCurve.getTangentAt(clamp(t + ds, 0, 1)).setY(0).normalize()
        const yawBehind = Math.atan2(-behind.z, behind.x)
        const yawAhead = Math.atan2(-ahead.z, ahead.x)
        const yawDelta = Math.atan2(Math.sin(yawAhead - yawBehind), Math.cos(yawAhead - yawBehind))
        const curvature = yawDelta / 5

        this.ridePosition.copy(this.routePoint)

        const vehicle = this.game.world.visualVehicle
        if(!vehicle)
            return
        vehicle.applyRide({
            position: this.routePoint,
            yaw: Math.atan2(-this.tangent.z, this.tangent.x),
            curvature,
            speed: this.motion.velocity,
            acceleration: this.motion.acceleration,
            distance: this.motion.position,
            holding: this.holding !== null,
            stopSide: this.focusIndex !== null ? this.stops[this.focusIndex].side : 0,
            focus: this.storyFocusWeight,
            progress: t,
            delta: Math.min(this.game.ticker.rawDelta || 1 / 60, 0.1),
            reducedMotion: this.reducedMotion
        })
    }

    updateChapter()
    {
        // The active chapter follows the ride itself, not a scroll observer
        let chapter = chapterOrder[0]
        for(const name of chapterOrder)
            if(chapterProgress[name] !== undefined && chapterProgress[name] <= this.progress + 0.004)
                chapter = name
        if(chapter === this.chapter)
            return
        this.chapter = chapter
        document.documentElement.dataset.chapter = chapter
        for(const link of this.navLinks)
        {
            const active = link.dataset.navTarget === chapter
            link.classList.toggle('is-active', active)
            if(active)
                link.setAttribute('aria-current', 'location')
            else
                link.removeAttribute('aria-current')
        }
        const section = this.sections.find(item => item.dataset.chapter === chapter)
        section?.classList.add('is-in-view')
        const number = String(Math.max(1, chapterOrder.indexOf(chapter) + 1)).padStart(2, '0')
        if(this.progressLabel)
            this.progressLabel.textContent = number + ' / ' + String(chapterOrder.length).padStart(2, '0')
        this.events.trigger('chapter', [chapter])
    }

    emitState()
    {
        this.events.trigger('state', [this.state()])
    }

    state()
    {
        return {
            paused: this.paused,
            holding: this.holding,
            panel: this.panelIndex,
            transit: this.transit,
            index: this.currentIndex(),
            progress: this.progress,
            count: this.stops.length
        }
    }

    update(camera, immediate = false)
    {
        // Real frame time: a slow device must ride at the right pace, not in
        // slow motion. stepMotion is stable up to 0.1 s steps.
        const delta = Math.min(this.game.ticker.rawDelta || 1 / 60, 0.1)

        if(this.introRunning)
        {
            this.intro = Math.max(0, this.intro - delta / 3.4)
            if(this.intro === 0)
                this.introRunning = false
        }

        this.updateRide(immediate ? 0 : delta)
        this.updateFocus(delta, immediate)
        this.updateVehicle()
        this.updateChapter()
        if(!immediate)
            this.syncScroll()

        const pointerEase = immediate ? 1 : 1 - Math.exp(-delta * 2.4)
        this.pointer.x += (this.pointerTarget.x - this.pointer.x) * pointerEase
        this.pointer.y += (this.pointerTarget.y - this.pointer.y) * pointerEase

        const pose = this.director.compose({
            progress: this.progress,
            speed: Math.abs(this.motion.velocity),
            focus: { index: this.focusIndex, weight: this.storyFocusWeight },
            panel: this.panelWeight,
            pointer: this.reducedMotion ? null : { x: this.pointer.x * (1 - this.storyFocusWeight), y: this.pointer.y * (1 - this.storyFocusWeight) },
            intro: this.intro
        })
        this.cameraTarget.copy(pose.target)
        const ease = (this.reducedMotion ? 9 : 3.6 + this.storyFocusWeight * 1.6) * this.paceScale
        this.director.apply(camera, pose, delta, { immediate: immediate || this.cutting, ease, focusWeight: this.storyFocusWeight })

        // The grass patch (and anything else keyed to view.focusPoint) follows
        // what the camera is looking at, not the physics car parked at the origin
        camera.getWorldDirection(this.lookDirection).setY(0)
        if(this.lookDirection.lengthSq() > 1e-6)
            this.lookDirection.normalize()
        const reach = (this.game.quality.grassSize ?? 50) * 0.3
        this.game.view.focusPoint.set(camera.position.x + this.lookDirection.x * reach, 0, camera.position.z + this.lookDirection.z * reach)

        const reading = this.panelIndex !== null && this.storyFocusWeight > 0.6
        if(reading !== this.reading)
        {
            this.reading = reading
            document.documentElement.classList.toggle('is-reading', reading)
        }
        document.documentElement.classList.toggle('is-moving', Math.abs(this.motion.velocity) > 0.4)

        if(this.progressBar)
            this.progressBar.style.transform = 'scaleX(' + (this.progress / (this.endMetres / this.roadLength)).toFixed(4) + ')'
        document.documentElement.style.setProperty('--ride-progress', this.progress.toFixed(4))
        document.documentElement.style.setProperty('--ride-speed', clamp(Math.abs(this.motion.velocity) / RIDE.maxSpeed, 0, 1).toFixed(3))
        this.events.trigger('frame', [this])
    }

    /** Camera-aware check for one landmark (used by tests and #debug). */
    validateStop(index, cameraPosition = this.game.view.camera.position)
    {
        return this.visibility.validate(index, cameraPosition)
    }

    destroy()
    {
        window.removeEventListener('wheel', this.onWheel)
        window.removeEventListener('touchstart', this.onTouchStart)
        window.removeEventListener('touchmove', this.onTouchMove)
        window.removeEventListener('touchend', this.onTouchEnd)
        window.removeEventListener('touchcancel', this.onTouchEnd)
        window.removeEventListener('keydown', this.onKeyDown)
        window.removeEventListener('scroll', this.onScroll)
        window.removeEventListener('pointermove', this.onPointerMove)
        window.removeEventListener('resize', this.onResize)
        document.removeEventListener('click', this.onAnchorClick)
        document.documentElement.classList.remove('is-reading', 'is-moving')
    }
}
