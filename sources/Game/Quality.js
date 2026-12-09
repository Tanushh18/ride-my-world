import { Events } from './Events.js'

/**
 * How much work the renderer is allowed to do.
 *
 * Five tiers. The tier is chosen once at start-up (URL override, then the
 * visitor's saved choice, then device detection) and can be changed from the
 * quality menu. Settings that only need a uniform, a pixel ratio or the post
 * stack change live; settings that rebuild geometry (grass density, scenery
 * density) apply from the next visit, which the menu says plainly.
 *
 * While the tier is automatic, a frame-time governor trims the live settings
 * (post effects first, then resolution) if the device cannot keep up, and
 * gives them back once it can.
 */
export const tiers = {
    ultra: {
        label: 'Ultra',
        grassSubdivisions: 340,
        grassSize: 62,
        shadowMapSize: 4096,
        shadows: true,
        sceneryScale: 1,
        lifeScale: 1,
        pixelRatioCap: 2,
        antialias: 'smaa',
        ao: true,
        bloom: true,
        particles: 1,
        environment: true
    },
    high: {
        label: 'High',
        grassSubdivisions: 300,
        grassSize: 58,
        shadowMapSize: 2048,
        shadows: true,
        sceneryScale: 1,
        lifeScale: 1,
        pixelRatioCap: 1.75,
        antialias: 'fxaa',
        ao: false,
        bloom: true,
        particles: 0.85,
        environment: true
    },
    balanced: {
        label: 'Balanced',
        grassSubdivisions: 200,
        grassSize: 50,
        shadowMapSize: 2048,
        shadows: true,
        sceneryScale: 0.75,
        lifeScale: 0.8,
        pixelRatioCap: 1.5,
        antialias: 'fxaa',
        ao: false,
        bloom: false,
        particles: 0.6,
        environment: true
    },
    performance: {
        label: 'Performance',
        grassSubdivisions: 110,
        grassSize: 42,
        shadowMapSize: 1024,
        shadows: true,
        sceneryScale: 0.45,
        lifeScale: 0.55,
        pixelRatioCap: 1,
        antialias: 'none',
        ao: false,
        bloom: false,
        particles: 0.35,
        environment: false
    },
    mobile: {
        label: 'Mobile',
        grassSubdivisions: 90,
        grassSize: 38,
        shadowMapSize: 1024,
        shadows: true,
        sceneryScale: 0.4,
        lifeScale: 0.45,
        pixelRatioCap: 1.5,
        antialias: 'none',
        ao: false,
        bloom: false,
        particles: 0.3,
        environment: false
    }
}

export const tierOrder = ['ultra', 'high', 'balanced', 'performance', 'mobile']

const STORAGE_KEY = 'rmw-quality'
const aliases = { low: 'performance', medium: 'balanced', max: 'ultra' }

/** Pure: pick a tier from what the device tells us. */
export const detectTier = ({ userAgent = '', touch = false, width = 1440, cores = 8, memory = 8, renderer = '' } = {}) =>
{
    const gpu = renderer.toLowerCase()
    if(/swiftshader|llvmpipe|software|softpipe|microsoft basic render/.test(gpu))
        return 'performance'
    const phone = /iphone|ipod|android.*mobile|windows phone/i.test(userAgent) || (touch && width < 820)
    if(phone)
        return 'mobile'
    const tablet = /ipad|android|tablet/i.test(userAgent) || (touch && width < 1200 && /macintosh/i.test(userAgent))
    if(tablet)
        return 'balanced'
    if(cores <= 2 || memory <= 2)
        return 'performance'
    if(/mali|adreno|powervr|intel\(r\) (hd|uhd) graphics [0-9]{3}\b|intel.*hd graphics/.test(gpu) || cores <= 4 || memory <= 4)
        return 'balanced'
    return 'high'
}

/** Pure: normalise a tier name from a URL, storage or menu. */
export const resolveTierName = (name) =>
{
    if(!name)
        return null
    const lower = String(name).toLowerCase()
    const tier = aliases[lower] ?? lower
    return tiers[tier] ? tier : null
}

const readRendererString = () =>
{
    try
    {
        const canvas = document.createElement('canvas')
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
        if(!gl)
            return ''
        const info = gl.getExtension('WEBGL_debug_renderer_info')
        const value = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
        gl.getExtension('WEBGL_lose_context')?.loseContext()
        return String(value ?? '')
    }
    catch
    {
        return ''
    }
}

const readStored = () =>
{
    try { return window.localStorage.getItem(STORAGE_KEY) }
    catch { return null }
}

export class Quality
{
    constructor()
    {
        this.events = new Events()
        this.renderer = readRendererString()

        const forced = window.location.hash.match(/quality=([a-z]+)/i)
        const forcedTier = resolveTierName(forced?.[1])
        const storedTier = resolveTierName(readStored())
        const detected = detectTier({
            userAgent: navigator.userAgent,
            touch: navigator.maxTouchPoints > 0 && window.matchMedia('(pointer: coarse)').matches,
            width: Math.min(window.screen?.width ?? window.innerWidth, window.innerWidth || 9999),
            cores: navigator.hardwareConcurrency || 8,
            memory: navigator.deviceMemory || 8,
            renderer: this.renderer
        })

        this.detected = detected
        this.source = forcedTier ? 'url' : storedTier ? 'saved' : 'auto'
        this.auto = this.source === 'auto'
        this.tier = forcedTier ?? storedTier ?? detected
        this.saveData = Boolean(navigator.connection?.saveData)
        this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

        this.apply(this.tier)
        // Live trims made by the governor (never below the tier's floor)
        this.governor = { level: 0, samples: [], lastChange: 0, warmup: 3.5, slow: 0, fast: 0 }

        console.log(`Quality > ${this.tier} (${this.source}${this.renderer ? ' · ' + this.renderer : ''})`)
    }

    apply(tier)
    {
        this.tier = tier
        // `level` is kept for the systems that only know high/low
        this.level = tier === 'performance' || tier === 'mobile' ? 'low' : 'high'
        Object.assign(this, tiers[tier])
        this.live = {
            pixelRatioCap: tiers[tier].pixelRatioCap,
            ao: tiers[tier].ao,
            bloom: tiers[tier].bloom,
            antialias: tiers[tier].antialias,
            shadows: tiers[tier].shadows
        }
        document.documentElement.dataset.quality = tier
    }

    /** Called from the quality menu. Live settings change now; geometry next visit. */
    choose(name)
    {
        if(name === 'auto')
        {
            try { window.localStorage.removeItem(STORAGE_KEY) } catch { /* private mode */ }
            this.auto = true
            this.source = 'auto'
            this.setTier(this.detected)
            return
        }
        const tier = resolveTierName(name)
        if(!tier)
            return
        try { window.localStorage.setItem(STORAGE_KEY, tier) } catch { /* private mode */ }
        this.auto = false
        this.source = 'saved'
        this.setTier(tier)
    }

    setTier(tier)
    {
        const structural = tiers[tier].grassSubdivisions !== this.grassSubdivisions || tiers[tier].sceneryScale !== this.sceneryScale
        this.apply(tier)
        this.governor.level = 0
        this.events.trigger('change', [{ tier, structural }])
    }

    /** Live pixel ratio, after any governor trim. */
    pixelRatio(devicePixelRatio)
    {
        const trims = [1, 0.85, 0.72]
        const cap = this.live.pixelRatioCap * trims[Math.max(0, this.governor.level - 2)]
        return Math.max(0.6, Math.min(devicePixelRatio, cap))
    }

    /**
     * Frame-time governor. Two seconds of frames are averaged; sustained
     * slowness steps down (AO, then bloom, then resolution twice), sustained
     * headroom steps back up. Only active while the tier is automatic.
     */
    sample(delta, elapsed)
    {
        if(!this.auto || !(delta > 0) || elapsed < this.governor.warmup)
            return
        const governor = this.governor
        governor.samples.push(delta)
        if(governor.samples.length < 90)
            return
        const average = governor.samples.reduce((sum, value) => sum + value, 0) / governor.samples.length
        governor.samples.length = 0
        const fps = 1 / average
        governor.slow = fps < 38 ? governor.slow + 1 : 0
        governor.fast = fps > 57 ? governor.fast + 1 : 0
        const maxLevel = 4
        if(governor.slow >= 2 && governor.level < maxLevel && elapsed - governor.lastChange > 4)
        {
            governor.level++
            governor.slow = 0
            governor.lastChange = elapsed
            this.trim()
        }
        else if(governor.fast >= 5 && governor.level > 0 && elapsed - governor.lastChange > 10)
        {
            governor.level--
            governor.fast = 0
            governor.lastChange = elapsed
            this.trim()
        }
    }

    trim()
    {
        const base = tiers[this.tier]
        const level = this.governor.level
        this.live.ao = base.ao && level < 1
        this.live.bloom = base.bloom && level < 2
        this.events.trigger('change', [{ tier: this.tier, structural: false, governor: level }])
    }
}
