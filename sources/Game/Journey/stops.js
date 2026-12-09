import portfolio from '../../data/portfolio.js'

/**
 * The single source of truth for every landmark on the ride.
 *
 * `t` is where the scooter comes to rest (route progress, 0–1). The roadside
 * board stands `BOARD_LEAD` metres further along on `side`, angled so its face
 * points straight at the reading camera. Boards carry only the short, glanceable
 * copy; the full resume detail for each stop lives in the HTML reading panel
 * (`ReadingPanel`), built from the same portfolio data so nothing is duplicated
 * or invented.
 */
export const BOARD_LEAD = 6
export const BOARD_OFFSET = 8.6
export const BOARD_HEIGHT = 3.45
export const BOARD_SIZE = { width: 6.6, height: 3.7 }

const shortDates = (dates) => dates
    .replace(/January/g, 'Jan').replace(/February/g, 'Feb').replace(/March/g, 'Mar')
    .replace(/April/g, 'Apr').replace(/June/g, 'Jun').replace(/July/g, 'Jul')
    .replace(/August/g, 'Aug').replace(/September/g, 'Sep').replace(/October/g, 'Oct')
    .replace(/November/g, 'Nov').replace(/December/g, 'Dec')

const experienceStop = (index, t, side, accent) =>
{
    const entry = portfolio.experience[index]
    return {
        id: 'experience-' + (index + 1),
        chapter: 'experience',
        t,
        side,
        accent,
        label: entry.title,
        board: {
            kicker: '04 · EXPERIENCE · ' + String(index + 1).padStart(2, '0') + ' OF ' + String(portfolio.experience.length).padStart(2, '0'),
            title: entry.title.replace(/\s*\(.*\)\s*/, '').toUpperCase(),
            subtitle: entry.company + ' · ' + shortDates(entry.dates),
            tags: [entry.kind === 'INTERNSHIP' ? 'Internship' : 'Professional', entry.location || 'On-site'].filter(Boolean)
        },
        panel: { type: 'experience', index }
    }
}

export const stops = [
    {
        id: 'welcome',
        chapter: 'home',
        t: 0.012,
        side: 1,
        accent: '#cc805e',
        label: 'Welcome',
        board: {
            kicker: '01 · WELCOME',
            title: portfolio.name.toUpperCase(),
            subtitle: 'AI/ML · Data Analytics · Backend Engineering',
            tags: [portfolio.location, 'Live product: GGN Home']
        },
        panel: { type: 'welcome' }
    },
    {
        id: 'about',
        chapter: 'about',
        t: 0.125,
        side: -1,
        accent: '#3a9a8a',
        label: 'About',
        board: {
            kicker: '02 · THE PERSON BEHIND THE BUILD',
            title: 'AI. DATA. SYSTEMS.',
            subtitle: 'Machine learning, analytics and backend engineering',
            tags: ['Python', 'SQL', 'REST APIs', 'Azure']
        },
        panel: { type: 'about' }
    },
    {
        id: 'skills',
        chapter: 'skills',
        t: 0.27,
        side: 1,
        accent: '#3a9a8a',
        label: 'Skills',
        board: {
            kicker: '03 · TOOLS OF THE TRADE',
            title: 'THE TOOLKIT',
            subtitle: portfolio.skills.items.length + ' resume-backed skill groups',
            tags: portfolio.skills.items.map(item => item.title.replace(' & ', ' + ')).slice(0, 4)
        },
        panel: { type: 'skills' }
    },
    experienceStop(0, 0.395, -1, '#cc805e'),
    experienceStop(1, 0.455, 1, '#3a9a8a'),
    experienceStop(2, 0.52, -1, '#cc805e'),
    {
        id: 'projects',
        chapter: 'projects',
        t: 0.695,
        side: 1,
        accent: '#3a9a8a',
        label: 'Projects',
        board: {
            kicker: '05 · SELECTED BUILDS',
            title: 'BUILT & SHIPPED',
            subtitle: portfolio.projects.length + ' builds, from live products to ML systems',
            tags: ['GGN Home', 'NIDS', 'RAG Agent', 'Stashr', 'WeCode', 'DealRadar']
        },
        panel: { type: 'projects' }
    },
    {
        id: 'education',
        chapter: 'education',
        t: 0.815,
        side: -1,
        accent: '#cc805e',
        label: 'Education',
        board: {
            kicker: '06 · THE LEARNING ROUTE',
            title: 'THE FOUNDATION',
            subtitle: 'B.Tech CSE (AI & ML) · ' + portfolio.education[0].institution,
            tags: [portfolio.education[0].result, 'Class XII ' + portfolio.education[1].result, 'Class X ' + portfolio.education[2].result]
        },
        panel: { type: 'education' }
    },
    {
        id: 'certifications',
        chapter: 'certifications',
        t: 0.885,
        side: -1,
        accent: '#3a9a8a',
        label: 'Certifications',
        board: {
            kicker: '07 · CERTIFIED LEARNING',
            title: 'CLOUD. AI. PRACTICE.',
            subtitle: 'Three Microsoft Azure credentials · Google IT Support',
            tags: ['AI-102', 'AI-900', 'AZ-900', 'Google']
        },
        panel: { type: 'certifications' }
    },
    {
        id: 'achievements',
        chapter: 'achievements',
        t: 0.945,
        side: 1,
        accent: '#cc805e',
        label: 'Achievements',
        board: {
            kicker: '08 · PROGRESS YOU CAN POINT TO',
            title: 'CONSISTENCY COMPOUNDS.',
            subtitle: portfolio.achievements.map(item => item.value).slice(0, 3).join(' · ') + ' · a live product',
            tags: portfolio.achievements.map(item => item.title).slice(0, 3)
        },
        panel: { type: 'achievements' }
    },
    {
        id: 'contact',
        chapter: 'contact',
        t: 0.978,
        side: 1,
        accent: '#3a9a8a',
        label: 'Contact',
        board: {
            kicker: '09 · THE NEXT DESTINATION',
            title: 'LET’S BUILD WHAT’S NEXT.',
            subtitle: portfolio.contact.email,
            tags: ['LinkedIn', 'GitHub', 'LeetCode', 'Résumé']
        },
        panel: { type: 'contact' }
    }
]

/** The progress each HTML chapter maps to: the first stop of that chapter. */
export const chapterProgress = (() =>
{
    const map = {}
    for(const stop of stops)
        if(map[stop.chapter] === undefined)
            map[stop.chapter] = stop.t
    return map
})()

export const chapterOrder = ['home', 'about', 'skills', 'experience', 'projects', 'education', 'certifications', 'achievements', 'contact']

/** Estimated words of reading for a stop's panel (used for autoplay hold time). */
export const panelWords = (stop) =>
{
    const words = (text) => String(text ?? '').split(/\s+/).filter(Boolean).length
    switch(stop.panel.type)
    {
        case 'welcome': return words(portfolio.about.lede) + 20
        case 'about': return words(portfolio.about.lede) + words(portfolio.about.description) + words(portfolio.about.note)
        case 'skills': return portfolio.skills.items.reduce((total, item) => total + words(item.description) + item.tags.length + 2, 0)
        case 'experience': return portfolio.experience[stop.panel.index].bullets.reduce((total, line) => total + words(line), 12)
        case 'projects': return portfolio.projects.reduce((total, item) => total + words(item.description) + 6, 0)
        case 'education': return portfolio.education.reduce((total, item) => total + words(item.title) + words(item.details) + 6, 0)
        case 'certifications': return portfolio.certifications.reduce((total, item) => total + words(item.title) + 4, 0)
        case 'achievements': return portfolio.achievements.reduce((total, item) => total + words(item.description) + 3, 0)
        case 'contact': return 30
        default: return 40
    }
}

/** Seconds of comfortable reading for autoplay: ~210 wpm, clamped. */
export const readingSeconds = (words) => Math.min(24, Math.max(7, words / 210 * 60 + 3))
