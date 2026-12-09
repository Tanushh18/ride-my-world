import portfolio from '../../data/portfolio.js'
import { stops } from './stops.js'
import { addText, appendTags, button, element, link } from './dom.js'

/**
 * The HTML reading panel: the full, selectable, accessible detail for the
 * landmark the scooter has stopped at. Boards in the world carry the headline;
 * this panel carries the substance. Everything comes from `portfolio.js`.
 *
 * Laptop: a panel docked to the right of the 3D view.
 * Phone:  a bottom sheet that can be collapsed to a single line.
 */
export class ReadingPanel
{
    constructor(tour)
    {
        this.tour = tour
        this.root = document.querySelector('.js-reading-panel')
        this.body = this.root?.querySelector('.js-reading-body')
        this.step = this.root?.querySelector('.js-reading-step')
        this.previousButton = this.root?.querySelector('[data-reading="previous"]')
        this.nextButton = this.root?.querySelector('[data-reading="next"]')
        this.toggleButton = this.root?.querySelector('[data-reading="toggle"]')
        this.announcer = document.querySelector('.js-announcer')
        this.index = null
        this.collapsed = false

        if(!this.root)
            return

        this.previousButton?.addEventListener('click', () => this.tour.previous())
        this.nextButton?.addEventListener('click', () => this.tour.next())
        this.toggleButton?.addEventListener('click', () => this.setCollapsed(!this.collapsed))
        this.root.querySelector('.js-reading-handle')?.addEventListener('click', () => this.setCollapsed(!this.collapsed))

        this.root.addEventListener('click', (event) =>
        {
            const action = event.target.closest('[data-panel-action]')?.dataset.panelAction
            if(action === 'next')
                this.tour.next()
            else if(action === 'restart')
                this.tour.goToStop(0)
        })

        tour.events.on('panel', (index) => this.show(index))
        this.show(tour.panelIndex)
    }

    setCollapsed(collapsed)
    {
        this.collapsed = collapsed
        this.root.classList.toggle('is-collapsed', collapsed)
        this.toggleButton?.setAttribute('aria-expanded', String(!collapsed))
        if(this.toggleButton)
            this.toggleButton.textContent = collapsed ? 'Show details' : 'Hide'
    }

    show(index)
    {
        if(!this.root)
            return
        const open = index !== null && index !== undefined
        document.documentElement.classList.toggle('has-panel', open)
        this.root.classList.toggle('is-open', open)
        this.root.setAttribute('aria-hidden', String(!open))
        this.root.inert = !open
        if(!open || index === this.index)
        {
            if(!open)
                this.index = null
            return
        }

        this.index = index
        const stop = stops[index]
        this.root.style.setProperty('--panel-accent', stop.accent)
        this.step.textContent = 'Stop ' + String(index + 1).padStart(2, '0') + ' of ' + String(stops.length).padStart(2, '0') + ' · ' + stop.label
        this.body.replaceChildren(...this.render(stop))
        this.body.scrollTop = 0

        const last = index === stops.length - 1
        this.previousButton.disabled = index === 0
        this.nextButton.textContent = last ? 'Ride again ↺' : 'Continue to ' + stops[index + 1].label + ' →'
        this.nextButton.setAttribute('aria-label', last ? 'Ride the journey again from the start' : 'Continue to the next stop: ' + stops[index + 1].label)

        if(this.announcer)
            this.announcer.textContent = 'Stop ' + (index + 1) + ' of ' + stops.length + ': ' + stop.label
    }

    heading(eyebrow, title, lede)
    {
        const header = element('header', 'panel-head')
        addText(header, 'p', 'panel-eyebrow', eyebrow)
        const h2 = addText(header, 'h2', 'panel-title', title)
        h2.id = 'reading-title'
        if(lede)
            addText(header, 'p', 'panel-lede', lede)
        return header
    }

    render(stop)
    {
        switch(stop.panel.type)
        {
            case 'welcome': return this.renderWelcome(stop)
            case 'about': return this.renderAbout(stop)
            case 'skills': return this.renderSkills(stop)
            case 'experience': return this.renderExperience(stop)
            case 'projects': return this.renderProjects(stop)
            case 'education': return this.renderEducation(stop)
            case 'certifications': return this.renderCertifications(stop)
            case 'achievements': return this.renderAchievements(stop)
            case 'contact': return this.renderContact(stop)
            default: return []
        }
    }

    renderWelcome(stop)
    {
        const intro = element('div', 'panel-block')
        addText(intro, 'p', 'panel-copy', portfolio.about.lede)
        const meta = element('ul', 'panel-meta')
        meta.append(element('li', '', portfolio.location), element('li', '', 'AI/ML · Data · Backend'))
        intro.append(meta)

        const actions = element('div', 'panel-actions')
        actions.append(
            button('Start the ride →', 'panel-button panel-button--primary', { 'data-panel-action': 'next' }),
            link('Résumé ↗', portfolio.resumeUrl, 'panel-button')
        )
        const how = element('div', 'panel-hint')
        addText(how, 'strong', '', 'How to ride')
        addText(how, 'p', '', 'Scroll, swipe or press ↓ to ride — the scooter only moves while you do. It stops at every landmark so you can read. Use ← → or the stop list to jump anywhere.')
        return [this.heading('Welcome · ' + portfolio.title, portfolio.name, portfolio.roleLine), intro, actions, how]
    }

    renderAbout()
    {
        const block = element('div', 'panel-block')
        addText(block, 'p', 'panel-copy panel-copy--strong', portfolio.about.lede)
        addText(block, 'p', 'panel-copy', portfolio.about.description)
        const note = element('p', 'panel-note')
        note.append(element('span', 'panel-note-dot'), document.createTextNode(portfolio.about.note))
        block.append(note)
        const links = element('div', 'panel-actions')
        links.append(
            link('LinkedIn ↗', portfolio.links.linkedin, 'panel-button'),
            link('GitHub ↗', portfolio.links.github, 'panel-button'),
            link('LeetCode ↗', portfolio.links.leetcode, 'panel-button')
        )
        return [this.heading('About', portfolio.about.headline), block, links]
    }

    renderSkills()
    {
        const list = element('div', 'panel-cards')
        for(const skill of portfolio.skills.items)
        {
            const card = element('article', 'panel-card')
            const top = element('div', 'panel-card-top')
            addText(top, 'span', 'panel-card-index', skill.code)
            addText(top, 'h3', '', skill.title)
            card.append(top)
            addText(card, 'p', '', skill.description)
            appendTags(card, skill.tags, 'panel-tags')
            list.append(card)
        }
        return [this.heading('Skills', 'The toolkit', portfolio.skills.lede), list]
    }

    renderExperience(stop)
    {
        const entry = portfolio.experience[stop.panel.index]
        const meta = element('ul', 'panel-meta')
        meta.append(element('li', '', entry.kind === 'INTERNSHIP' ? 'Internship' : 'Professional experience'), element('li', '', entry.dates))
        if(entry.location)
            meta.append(element('li', '', entry.location))
        const block = element('div', 'panel-block')
        addText(block, 'p', 'panel-company', entry.company)
        block.append(meta)
        addText(block, 'h3', 'panel-subhead', 'What I did')
        const bullets = element('ul', 'panel-bullets')
        bullets.replaceChildren(...entry.bullets.map(text => element('li', '', text)))
        block.append(bullets)
        const position = 'Experience · ' + (stop.panel.index + 1) + ' of ' + portfolio.experience.length
        return [this.heading(position, entry.title), block]
    }

    renderProjects()
    {
        const list = element('div', 'panel-projects')
        for(const project of portfolio.projects)
        {
            const item = element('details', 'panel-project panel-project--' + project.accent)
            const summary = element('summary', 'panel-project-summary')
            const head = element('span', 'panel-project-head')
            head.append(element('span', 'panel-project-number', project.number), element('span', 'panel-project-category', project.category))
            summary.append(head)
            addText(summary, 'span', 'panel-project-title', project.title)
            addText(summary, 'span', 'panel-project-subtitle', project.subtitle)
            addText(summary, 'span', 'panel-project-toggle', 'Details')
            item.append(summary)

            const body = element('div', 'panel-project-body')
            addText(body, 'h4', 'panel-subhead', 'What it does')
            addText(body, 'p', '', project.description)
            if(project.details?.length)
            {
                addText(body, 'h4', 'panel-subhead', 'What I built')
                const bullets = element('ul', 'panel-bullets')
                bullets.replaceChildren(...project.details.map(text => element('li', '', text)))
                body.append(bullets)
            }
            addText(body, 'h4', 'panel-subhead', 'Stack')
            appendTags(body, project.tags, 'panel-tags')
            const actions = element('div', 'panel-actions')
            for(const item of project.links)
                actions.append(link(item.label + ' ↗', item.url, item.primary ? 'panel-button panel-button--primary' : 'panel-button'))
            body.append(actions)
            item.append(body)
            list.append(item)
        }
        // Open the first so the panel never reads as a bare list
        list.firstElementChild?.setAttribute('open', '')
        return [this.heading('Projects', 'Built & shipped', 'A mix of live product engineering, machine learning, retrieval systems and developer tools. Open any project for the details.'), list]
    }

    renderEducation()
    {
        const list = element('ol', 'panel-timeline')
        for(const education of portfolio.education)
        {
            const item = element('li', 'panel-timeline-item')
            const top = element('div', 'panel-timeline-top')
            addText(top, 'h3', '', education.title)
            addText(top, 'span', 'panel-pill', education.result)
            item.append(top)
            if(education.subject)
                addText(item, 'p', 'panel-company', education.subject)
            addText(item, 'p', '', education.institution + (education.location ? ' · ' + education.location : ''))
            if(education.details)
                addText(item, 'p', 'panel-small', 'Coursework: ' + education.details)
            list.append(item)
        }
        return [this.heading('Education', 'The foundation', 'Computer Science Engineering with a focus on Artificial Intelligence and Machine Learning.'), list]
    }

    renderCertifications()
    {
        const list = element('ol', 'panel-timeline')
        for(const certification of portfolio.certifications)
        {
            const item = element('li', 'panel-timeline-item')
            addText(item, 'h3', '', certification.title)
            addText(item, 'p', 'panel-small', certification.issuer + (certification.date ? ' · ' + certification.date : ''))
            if(certification.url)
                item.append(link('View credential ↗', certification.url, 'panel-inline-link'))
            list.append(item)
        }
        return [this.heading('Certifications', 'Cloud. AI. Practice.', 'Industry credentials across Azure fundamentals, AI services and technical support.'), list]
    }

    renderAchievements()
    {
        const grid = element('div', 'panel-stats')
        for(const achievement of portfolio.achievements)
        {
            const card = element('article', 'panel-stat')
            addText(card, 'strong', 'panel-stat-value', achievement.value)
            addText(card, 'h3', '', achievement.title)
            addText(card, 'p', '', achievement.description)
            if(achievement.url)
                card.append(link('Explore ↗', achievement.url, 'panel-inline-link'))
            grid.append(card)
        }
        return [this.heading('Achievements', 'Consistency compounds.', 'A few concrete milestones from problem solving, academics, certifications and product delivery.'), grid]
    }

    renderContact()
    {
        const rows = element('dl', 'panel-contact')
        const add = (label, value, href) =>
        {
            const row = element('div', 'panel-contact-row')
            row.append(element('dt', '', label))
            const dd = element('dd')
            dd.append(href ? link(value, href) : document.createTextNode(value))
            row.append(dd)
            rows.append(row)
        }
        add('Email', portfolio.contact.email, 'mailto:' + portfolio.contact.email)
        add('Phone', portfolio.contact.phone, 'tel:' + portfolio.contact.phone.replace(/[^\d+]/g, ''))
        add('Location', portfolio.contact.location)

        const actions = element('div', 'panel-actions')
        actions.append(
            link('Email me ↗', 'mailto:' + portfolio.contact.email, 'panel-button panel-button--primary'),
            link('LinkedIn ↗', portfolio.links.linkedin, 'panel-button'),
            link('GitHub ↗', portfolio.links.github, 'panel-button'),
            link('LeetCode ↗', portfolio.links.leetcode, 'panel-button'),
            link('Résumé ↗', portfolio.resumeUrl, 'panel-button')
        )
        const thanks = element('p', 'panel-note')
        thanks.append(element('span', 'panel-note-dot'), document.createTextNode('Thanks for taking the ride.'))
        return [this.heading('Contact', 'Let’s build what’s next.', 'Interested in backend engineering, AI/ML, analytics, or building something useful together? Let’s connect.'), rows, actions, thanks]
    }
}
