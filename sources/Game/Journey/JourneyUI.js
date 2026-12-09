import { stops } from './stops.js'
import { tiers, tierOrder } from '../Quality.js'
import { button, element } from './dom.js'

/**
 * The journey dock: one compact control bar for the single journey view.
 *
 *   ← Previous · stop counter · Next →    Pause    Stops    Quality    Sound
 *
 * Everything here is a real <button> with a label, works with the keyboard
 * and announces state with aria-pressed / aria-expanded.
 */
export class JourneyUI
{
    constructor(tour, { quality = null, audio = null } = {})
    {
        this.tour = tour
        this.quality = quality
        this.audio = audio
        this.openMenu = null

        this.root = element('nav', 'journey-dock')
        this.root.setAttribute('aria-label', 'Journey controls')

        // Navigation group
        const nav = element('div', 'dock-group dock-group--nav')
        this.previousButton = button('', 'dock-button dock-button--icon', { 'aria-label': 'Previous stop' })
        this.previousButton.innerHTML = '<span aria-hidden="true">←</span>'
        this.counter = element('span', 'dock-counter')
        this.counter.setAttribute('aria-live', 'off')
        this.counterNumber = element('strong', '', '01')
        this.counterLabel = element('span', 'dock-counter-label', stops[0].label)
        const counterTop = element('span', 'dock-counter-top')
        counterTop.append(this.counterNumber, element('span', 'dock-counter-total', ' / ' + String(stops.length).padStart(2, '0')))
        this.counter.append(counterTop, this.counterLabel)
        this.nextButton = button('', 'dock-button dock-button--next', { 'aria-label': 'Next stop' })
        this.nextButton.innerHTML = '<span class="dock-next-text">Next</span><span aria-hidden="true">→</span>'
        nav.append(this.previousButton, this.counter, this.nextButton)

        // Utility group
        const tools = element('div', 'dock-group dock-group--tools')
        this.pauseButton = button('', 'dock-button dock-button--icon', { 'aria-pressed': 'false', 'aria-label': 'Pause the ride' })
        this.pauseButton.innerHTML = '<span class="dock-icon dock-icon--pause" aria-hidden="true"></span>'
        this.stopsButton = button('', 'dock-button', { 'aria-expanded': 'false', 'aria-haspopup': 'true', 'aria-controls': 'journey-destinations' })
        this.stopsButton.innerHTML = '<span class="dock-icon dock-icon--list" aria-hidden="true"></span><span class="dock-label">Stops</span>'
        this.qualityButton = button('', 'dock-button', { 'aria-expanded': 'false', 'aria-haspopup': 'true', 'aria-controls': 'journey-quality' })
        this.qualityButton.innerHTML = '<span class="dock-icon dock-icon--quality" aria-hidden="true"></span><span class="dock-label js-quality-label">Quality</span>'
        this.soundButton = button('', 'dock-button dock-button--icon', { 'aria-pressed': 'false', 'aria-label': 'Turn ambient sound on' })
        this.soundButton.innerHTML = '<span class="dock-icon dock-icon--sound" aria-hidden="true"></span>'
        if(!audio?.supported)
            this.soundButton.hidden = true
        tools.append(this.pauseButton, this.stopsButton, this.qualityButton, this.soundButton)

        this.root.append(nav, tools)

        this.destinations = this.buildDestinations()
        this.qualityMenu = this.buildQualityMenu()

        document.body.append(this.root, this.destinations, this.qualityMenu)

        this.bind()
        this.render(tour.state())
    }

    buildDestinations()
    {
        const menu = element('div', 'destinations-menu dock-popover')
        menu.id = 'journey-destinations'
        menu.setAttribute('role', 'dialog')
        menu.setAttribute('aria-label', 'All stops')
        menu.hidden = true
        const head = element('div', 'dock-popover-head')
        head.append(element('strong', '', 'All stops'), element('span', '', 'Jump anywhere on the road'))
        const list = element('ol', 'destinations-list')
        this.destinationButtons = stops.map((stop, index) =>
        {
            const item = element('li')
            const entry = button('', 'destination', { 'data-stop': String(index) })
            entry.style.setProperty('--stop-accent', stop.accent)
            entry.append(
                element('span', 'destination-number', String(index + 1).padStart(2, '0')),
                element('span', 'destination-label', stop.label),
                element('span', 'destination-kicker', stop.board.kicker)
            )
            item.append(entry)
            list.append(item)
            return entry
        })
        menu.append(head, list)
        return menu
    }

    buildQualityMenu()
    {
        const menu = element('div', 'quality-menu dock-popover')
        menu.id = 'journey-quality'
        menu.setAttribute('role', 'dialog')
        menu.setAttribute('aria-label', 'Graphics quality')
        menu.hidden = true
        const head = element('div', 'dock-popover-head')
        head.append(element('strong', '', 'Graphics quality'), element('span', 'js-quality-detected', ''))
        const list = element('div', 'quality-options')
        list.setAttribute('role', 'radiogroup')
        list.setAttribute('aria-label', 'Quality tier')
        const options = ['auto', ...tierOrder]
        this.qualityButtons = options.map((name) =>
        {
            const label = name === 'auto' ? 'Auto' : tiers[name].label
            const entry = button('', 'quality-option', { role: 'radio', 'aria-checked': 'false', 'data-quality': name })
            const notes = {
                auto: 'Picks for this device and adapts if it struggles',
                ultra: 'Ambient occlusion, bloom, sharpest image',
                high: 'Bloom and full scenery',
                balanced: 'Lighter scenery, no bloom',
                performance: 'For older laptops',
                mobile: 'Tuned for phones'
            }
            entry.append(element('span', 'quality-option-label', label), element('span', 'quality-option-note', notes[name]))
            list.append(entry)
            return entry
        })
        this.qualityNote = element('p', 'quality-note', '')
        menu.append(head, list, this.qualityNote)
        return menu
    }

    bind()
    {
        this.previousButton.addEventListener('click', () => this.tour.previous())
        this.nextButton.addEventListener('click', () => this.tour.next())
        this.pauseButton.addEventListener('click', () => this.tour.setPaused(!this.tour.paused))
        this.stopsButton.addEventListener('click', () => this.toggleMenu('destinations'))
        this.qualityButton.addEventListener('click', () => this.toggleMenu('quality'))
        this.soundButton.addEventListener('click', async() =>
        {
            const on = await this.audio?.toggle()
            this.renderSound(Boolean(on))
        })

        this.destinations.addEventListener('click', (event) =>
        {
            const entry = event.target.closest('[data-stop]')
            if(!entry)
                return
            this.closeMenus()
            this.tour.goToStop(Number(entry.dataset.stop))
        })

        this.qualityMenu.addEventListener('click', (event) =>
        {
            const entry = event.target.closest('[data-quality]')
            if(!entry || !this.quality)
                return
            this.quality.choose(entry.dataset.quality)
            this.renderQuality()
        })

        this.onKeyDown = (event) =>
        {
            if(event.key === 'Escape' && this.openMenu)
            {
                const trigger = this.openMenu === 'destinations' ? this.stopsButton : this.qualityButton
                this.closeMenus()
                trigger.focus()
            }
        }
        this.onPointerDown = (event) =>
        {
            if(!this.openMenu)
                return
            if(event.target.closest('.dock-popover, .journey-dock'))
                return
            this.closeMenus()
        }
        window.addEventListener('keydown', this.onKeyDown)
        window.addEventListener('pointerdown', this.onPointerDown)

        this.tour.events.on('state', (state) => this.render(state))
        this.tour.events.on('panel', () => this.render(this.tour.state()))
        this.quality?.events.on('change', () => this.renderQuality())
    }

    toggleMenu(name)
    {
        const open = this.openMenu === name ? null : name
        this.closeMenus()
        if(!open)
            return
        this.openMenu = open
        const menu = open === 'destinations' ? this.destinations : this.qualityMenu
        const trigger = open === 'destinations' ? this.stopsButton : this.qualityButton
        menu.hidden = false
        trigger.setAttribute('aria-expanded', 'true')
        document.documentElement.classList.add('has-dock-menu')
        if(open === 'destinations')
            this.destinationButtons[this.tour.currentIndex()]?.focus({ preventScroll: true })
        else
            this.renderQuality()
    }

    closeMenus()
    {
        this.openMenu = null
        this.destinations.hidden = true
        this.qualityMenu.hidden = true
        this.stopsButton.setAttribute('aria-expanded', 'false')
        this.qualityButton.setAttribute('aria-expanded', 'false')
        document.documentElement.classList.remove('has-dock-menu')
    }

    render(state)
    {
        const index = state.index
        const stop = stops[index]
        this.counterNumber.textContent = String(index + 1).padStart(2, '0')
        this.counterLabel.textContent = stop.label
        this.previousButton.disabled = index === 0 && state.holding === 0

        const last = state.holding === stops.length - 1 || index === stops.length - 1
        const nextLabel = last ? 'Ride again' : state.holding !== null ? 'Continue' : 'Next'
        this.nextButton.querySelector('.dock-next-text').textContent = nextLabel
        this.nextButton.setAttribute('aria-label', last ? 'Ride again from the start' : 'Go to the next stop: ' + stops[Math.min(stops.length - 1, index + 1)].label)
        this.nextButton.classList.toggle('is-ready', state.holding !== null)

        this.pauseButton.setAttribute('aria-pressed', String(state.paused))
        this.pauseButton.setAttribute('aria-label', state.paused ? 'Resume the ride' : 'Pause the ride')
        this.pauseButton.classList.toggle('is-paused', state.paused)
        document.documentElement.classList.toggle('is-paused', state.paused)

        this.destinationButtons.forEach((entry, i) =>
        {
            entry.classList.toggle('is-current', i === index)
            if(i === index)
                entry.setAttribute('aria-current', 'step')
            else
                entry.removeAttribute('aria-current')
        })
    }

    renderQuality()
    {
        if(!this.quality)
        {
            this.qualityButton.hidden = true
            return
        }
        const current = this.quality.auto ? 'auto' : this.quality.tier
        this.qualityButtons.forEach((entry) =>
        {
            entry.setAttribute('aria-checked', String(entry.dataset.quality === current))
        })
        const label = this.root.querySelector('.js-quality-label')
        label.textContent = this.quality.auto ? 'Auto' : tiers[this.quality.tier].label
        const detected = this.qualityMenu.querySelector('.js-quality-detected')
        detected.textContent = 'Running: ' + tiers[this.quality.tier].label + (this.quality.auto && this.quality.governor.level > 0 ? ' · adapted for speed' : '')
        this.qualityNote.textContent = 'Lighting, effects and resolution change now. Grass and scenery density follow on your next visit.'
    }

    renderSound(on)
    {
        this.soundButton.setAttribute('aria-pressed', String(on))
        this.soundButton.setAttribute('aria-label', on ? 'Turn ambient sound off' : 'Turn ambient sound on')
        this.soundButton.classList.toggle('is-on', on)
    }

    destroy()
    {
        window.removeEventListener('keydown', this.onKeyDown)
        window.removeEventListener('pointerdown', this.onPointerDown)
        this.root.remove()
        this.destinations.remove()
        this.qualityMenu.remove()
    }
}
