/**
 * Browser smoke test for the guided ride.
 *
 *   npm run dev            (in another terminal)
 *   npm run smoke:tour
 *
 * Env: SMOKE_URL (default http://127.0.0.1:5173/), SMOKE_QUALITY (default
 * performance), CHROMIUM_PATH (a Chromium binary when Playwright's own is not
 * installed), SMOKE_MOBILE=0 to skip the phone pass.
 *
 * Software rendering runs at a handful of frames per second, so every wait
 * here is on a state, never on a fixed number of frames.
 */
import { chromium } from 'playwright'

const base = (process.env.SMOKE_URL ?? 'http://127.0.0.1:5173/').replace(/#.*$/, '')
const quality = process.env.SMOKE_QUALITY ?? 'performance'
const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist']
})

const assert = (condition, message) =>
{
    if(!condition)
        throw new Error(message)
}

const open = async (options) =>
{
    const context = await browser.newContext(options)
    const page = await context.newPage()
    const pageErrors = []
    const consoleErrors = []
    page.on('pageerror', error => pageErrors.push(String(error)))
    page.on('console', message =>
    {
        if(message.type() === 'error')
            consoleErrors.push(message.text())
    })

    await page.goto(`${base}#quality=${quality}`, { waitUntil: 'load' })
    await page.waitForFunction(() =>
        document.documentElement.classList.contains('is-ready')
        || document.documentElement.classList.contains('is-failed'),
        null,
        { timeout: 240000 }
    )
    if(await page.evaluate(() => document.documentElement.classList.contains('is-failed')))
        throw new Error('3D initialization failed: ' + await page.locator('.js-error-message').textContent())
    await page.waitForFunction(() => Boolean(window.game?.view?.scrollTour) && window.game.ticker.frame > 8, null, { timeout: 120000 })
    return { context, page, pageErrors, consoleErrors }
}

const waitForStop = async (page, index, timeout = 90000) =>
{
    try
    {
        await page.waitForFunction((index) =>
        {
            const tour = window.game.view.scrollTour
            return tour.holding === index && tour.panelIndex === index && document.querySelector('.js-reading-panel')?.classList.contains('is-open')
        }, index, { timeout })
    }
    catch(error)
    {
        const state = await page.evaluate(() =>
        {
            const tour = window.game.view.scrollTour
            return { holding: tour.holding, panel: tour.panelIndex, position: tour.motion.position, goal: tour.goal, transit: tour.transit, paused: tour.paused }
        })
        throw new Error(`Did not settle at stop ${index}: ${JSON.stringify(state)}`)
    }
}

const report = {}

try
{
    // ---------------------------------------------------------------- desktop
    const desktop = await open({ viewport: { width: 1440, height: 900 } })
    const { page } = desktop

    const initial = await page.evaluate(() =>
    {
        const game = window.game
        const world = game.world.scrollWorld
        const life = world.life
        return {
            backend: game.rendering.backend,
            tier: game.quality.tier,
            stops: game.view.scrollTour.stops.length,
            storyBoards: world.storyBoards?.length ?? 0,
            riftGates: world.riftGates?.length ?? 0,
            facadeLabels: world.facadeLabels?.length ?? 0,
            energyNodes: world.energyInstances?.count ?? 0,
            motes: world.moteCount ?? 0,
            leaves: world.leafCount ?? 0,
            aircraft: Boolean(world.aircraft),
            life: life ? { failed: life.failed, counts: life.counts, built: life.built } : null,
            rider: game.world.visualVehicle.group.position.toArray(),
            wheel: game.world.visualVehicle.wheels[0].spinner.rotation.z,
            triangles: game.rendering.renderer.info.render.triangles,
            name: document.querySelector('.brand-copy strong')?.textContent,
            loaderStage: document.querySelector('#portfolio-loader')?.dataset.stage,
            dock: Boolean(document.querySelector('.journey-dock'))
        }
    })

    assert(initial.stops === 11, 'Expected 11 landmarks; got ' + initial.stops)
    assert(initial.storyBoards === 11, 'Expected 11 roadside boards; got ' + initial.storyBoards)
    assert(initial.riftGates === 3, 'Expected 3 energy gates; got ' + initial.riftGates)
    assert(initial.facadeLabels === 6, 'Expected 6 project labels on city façades; got ' + initial.facadeLabels)
    assert(initial.energyNodes === 32, 'Road light trail missing; got ' + initial.energyNodes)
    assert(initial.motes >= 60 && initial.leaves >= 24, `Ambient particles missing: motes ${initial.motes}, leaves ${initial.leaves}`)
    assert(initial.aircraft, 'Airport aircraft is missing')
    assert(initial.triangles > 0, 'Renderer did not draw the scene')
    assert(initial.name?.includes('TANUSH'), 'Expected Tanush branding; got ' + initial.name)
    assert(initial.loaderStage === 'ready', 'Loader did not reach the ready stage; got ' + initial.loaderStage)
    assert(initial.dock, 'Journey dock missing')
    assert(initial.life?.built && !initial.life.failed.length, 'World life systems failed: ' + JSON.stringify(initial.life?.failed))
    {
        const { vegetation, wildlife, traffic, pedestrians, roadProps, airport, effects } = initial.life.counts
        assert((vegetation?.total ?? 0) >= 200, 'Vegetation too thin: ' + vegetation?.total)
        assert(wildlife?.flyingBirds > 0 && wildlife?.deer > 0 && wildlife?.fish > 0 && wildlife?.butterflies > 0, 'Wildlife missing: ' + JSON.stringify(wildlife))
        assert(traffic?.moving > 0 && traffic?.parked > 0 && traffic?.bus === 1, 'Traffic missing: ' + JSON.stringify(traffic))
        assert(pedestrians?.walkers > 0 && pedestrians?.crossers > 0 && pedestrians?.cyclists > 0, 'Pedestrians missing: ' + JSON.stringify(pedestrians))
        assert(roadProps?.dashes > 0 && roadProps?.crossings === 4 && roadProps?.utilityPoles > 0, 'Road props missing: ' + JSON.stringify(roadProps))
        assert(airport?.runwayLights > 0 && airport?.service > 0, 'Airport extras missing: ' + JSON.stringify(airport))
        assert(effects?.spray > 0 && effects?.sparkle > 0, 'Effects missing: ' + JSON.stringify(effects))
    }

    // The ride rolls up to the welcome landmark on its own
    await waitForStop(page, 0)
    const welcome = await page.evaluate(() => document.querySelector('.js-reading-body')?.textContent ?? '')
    assert(welcome.length > 40, 'Welcome panel is empty')

    // Scrolling rides the scooter on, and it stops by itself at the next landmark
    // (A new, deliberate scroll after a beat releases a landmark, so the test
    // stops scrolling the moment the scooter arrives, as a reader would.)
    await page.mouse.move(600, 450)
    await page.evaluate(() =>
    {
        window.__arrivals = []
        const tour = window.game.view.scrollTour
        tour.events.on('arrive', (index) =>
        {
            window.__arrivals.push(index)
            // Software rendering delivers queued wheel events late; keep them
            // from releasing the hold this test is about to inspect
            if(index === 1)
                tour.holdStart = performance.now() + 4000
        })
    })
    const rideStart = Date.now()
    while(Date.now() - rideStart < 120000)
    {
        if(await page.evaluate(() => window.__arrivals.includes(1)))
            break
        await page.mouse.wheel(0, 240)
        await page.waitForTimeout(200)
    }
    await waitForStop(page, 1, 30000)
    const firstStop = await page.evaluate(() => ({
        rider: window.game.world.visualVehicle.group.position.toArray(),
        wheel: window.game.world.visualVehicle.wheels[0].spinner.rotation.z,
        title: document.querySelector('.js-reading-body h2, .js-reading-body h3')?.textContent ?? ''
    }))
    const travelled = Math.hypot(firstStop.rider[0] - initial.rider[0], firstStop.rider[2] - initial.rider[2])
    assert(travelled > 20, 'Scooter did not ride when scrolling; moved ' + travelled.toFixed(2))
    assert(Math.abs(firstStop.wheel - initial.wheel) > 1, 'Wheels did not turn with the ride')
    assert(firstStop.title.length > 0, 'Reading panel opened without content')

    // A landmark holds against the tail of a scroll gesture and lets go only
    // to a new, deliberate one after a beat (timing is forced: software
    // rendering is too slow to rely on real gaps between wheel events)
    const hold = await page.evaluate(() =>
    {
        const tour = window.game.view.scrollTour
        tour.holdStart = performance.now()
        tour.push(4, true)
        const tooSoon = tour.holding
        tour.holdStart = performance.now() - 5000
        tour.push(4, false)
        const sameGesture = tour.holding
        tour.push(4, true)
        return { tooSoon, sameGesture, fresh: tour.holding }
    })
    assert(hold.tooSoon === 1 && hold.sameGesture === 1, 'The ride skipped a landmark mid-gesture: ' + JSON.stringify(hold))
    assert(hold.fresh === null, 'A fresh scroll did not release the landmark')

    // Continue button rides to the next landmark
    await page.click('[data-reading="next"]')
    await waitForStop(page, 2)

    // Pause holds the ride; resume releases it
    await page.click('.dock-button[aria-label="Pause the ride"]')
    assert(await page.evaluate(() => window.game.view.scrollTour.paused === true), 'Pause did not pause the ride')
    const pausedAt = await page.evaluate(() => window.game.view.scrollTour.motion.position)
    await page.mouse.wheel(0, 400)
    await page.waitForTimeout(500)
    assert(await page.evaluate((at) => Math.abs(window.game.view.scrollTour.motion.position - at) < 0.05, pausedAt), 'Scrolling moved a paused ride')
    await page.click('.journey-dock [aria-pressed="true"]')
    assert(await page.evaluate(() => window.game.view.scrollTour.paused === false), 'Resume did not release the ride')

    // Stops menu jumps across the map with a cut
    await page.click('.dock-button[aria-controls="journey-destinations"]')
    await page.click('#journey-destinations .destination[data-stop="7"]')
    await waitForStop(page, 7)

    // Keyboard: arrow right goes on, arrow left comes back
    await page.mouse.click(300, 500)
    await page.keyboard.press('ArrowRight')
    await waitForStop(page, 8)
    await page.keyboard.press('ArrowLeft')
    await waitForStop(page, 7)

    // Every reading pose keeps the board in clear view
    const sightLines = await page.evaluate(async () =>
    {
        const tour = window.game.view.scrollTour
        const result = []
        for(let index = 0; index < tour.stops.length; index++)
        {
            tour.place(index)
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            const check = tour.validateStop(index)
            result.push({ index, samples: check.samples, blocked: check.blocked })
        }
        return result
    })
    const blocked = sightLines.filter(line => line.blocked > 0)
    assert(!blocked.length, 'Boards hidden behind scenery: ' + JSON.stringify(blocked))

    // The finale carries the real contact details
    const contact = await page.evaluate(() => document.querySelector('.js-reading-body')?.textContent ?? '')
    assert(contact.includes('tanushchawla16@gmail.com'), 'Contact panel is missing the email address')

    // Quality can be changed live without errors
    await page.click('.dock-button[aria-controls="journey-quality"]')
    await page.click('#journey-quality [data-quality="balanced"]')
    await page.waitForFunction(() => window.game.quality.tier === 'balanced', null, { timeout: 10000 })
    const framesBefore = await page.evaluate(() => window.game.ticker.frame)
    await page.waitForFunction((before) => window.game.ticker.frame > before + 5, framesBefore, { timeout: 60000 })
    // The quality menu is a radio group: it stays open after a choice
    if(await page.locator('#journey-quality').isHidden())
        await page.click('.dock-button[aria-controls="journey-quality"]')
    await page.click('#journey-quality [data-quality="auto"]')
    await page.waitForFunction(() => window.game.quality.auto === true, null, { timeout: 10000 })
    await page.keyboard.press('Escape')
    assert(await page.locator('#journey-quality').isHidden(), 'Escape did not close the quality menu')

    assert(!desktop.pageErrors.length, 'Browser errors: ' + desktop.pageErrors.join(' | '))
    assert(!desktop.consoleErrors.length, 'Console errors: ' + desktop.consoleErrors.join(' | ').slice(0, 900))

    report.desktop = {
        backend: initial.backend,
        tier: initial.tier,
        triangles: initial.triangles,
        travelledToSecondStop: Number(travelled.toFixed(2)),
        sightLines: sightLines.map(line => `${line.index}:${line.blocked}/${line.samples}`).join(' '),
        fps: await page.evaluate(() => Number((1 / window.game.ticker.rawDeltaAverage).toFixed(1)))
    }
    await desktop.context.close()

    // ------------------------------------------------------------------ phone
    if(process.env.SMOKE_MOBILE !== '0')
    {
        const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
        await phone.page.evaluate(() => window.game.view.scrollTour.place(3))
        await waitForStop(phone.page, 3)
        const sheet = await phone.page.evaluate(() =>
        {
            const rect = document.querySelector('.js-reading-panel').getBoundingClientRect()
            const dock = document.querySelector('.journey-dock').getBoundingClientRect()
            return { top: rect.top, bottom: rect.bottom, width: rect.width, dockBottom: dock.bottom, height: window.innerHeight, overflow: document.documentElement.scrollWidth > window.innerWidth }
        })
        assert(sheet.top > sheet.height * 0.4, 'Phone panel should be a bottom sheet; top=' + sheet.top)
        assert(sheet.width <= 390 && !sheet.overflow, 'Phone layout overflows horizontally')
        assert(sheet.dockBottom <= sheet.height, 'Dock is off screen on the phone')
        assert(await phone.page.evaluate(() => window.game.view.scrollTour.validateStop(3).blocked === 0), 'Board hidden on the phone')
        assert(!phone.pageErrors.length, 'Phone browser errors: ' + phone.pageErrors.join(' | '))
        assert(!phone.consoleErrors.length, 'Phone console errors: ' + phone.consoleErrors.join(' | ').slice(0, 900))
        report.phone = { tier: await phone.page.evaluate(() => window.game.quality.tier), sheetTop: Math.round(sheet.top) }
        await phone.context.close()
    }

    console.log(JSON.stringify({ status: 'PASS', ...report }, null, 2))
}
finally
{
    await browser.close()
}
