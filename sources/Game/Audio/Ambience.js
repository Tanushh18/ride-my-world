/**
 * Opt-in procedural ambience. No audio files: everything is synthesised with
 * Web Audio so it costs no download and nothing plays until the visitor asks.
 *
 *  - engine:  a soft two-stroke hum whose pitch and level follow ride speed
 *  - wind:    filtered noise that rises with speed
 *  - birds:   occasional chirps in the forest stretch
 *  - water:   band-passed noise near the river and waterfall
 *  - city:    a low distant traffic rumble through the city stretch
 *
 * Every layer is shaped by where the scooter is on the road (`progress`) so
 * the sound follows the world without any extra scene queries.
 */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const smooth = (edge0, edge1, x) =>
{
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
    return t * t * (3 - 2 * t)
}
const band = (x, a, b, c, d) => smooth(a, b, x) * (1 - smooth(c, d, x))

/** Pure: how loud each environment layer is at a point on the road. */
export const ambienceMix = (progress, speed = 0) =>
{
    const p = clamp(progress, 0, 1)
    const s = clamp(Math.abs(speed) / 11, 0, 1.6)
    return {
        engine: 0.18 + s * 0.5,
        wind: 0.05 + s * 0.32,
        birds: band(p, 0.0, 0.06, 0.36, 0.46) * 0.9 + band(p, 0.8, 0.84, 0.9, 0.94) * 0.4,
        water: band(p, 0.46, 0.52, 0.64, 0.7),
        city: band(p, 0.66, 0.71, 0.8, 0.86) + band(p, 0.92, 0.95, 1.01, 1.02) * 0.45
    }
}

const STORAGE_KEY = 'rmw-sound'

export class Ambience
{
    constructor()
    {
        this.enabled = false
        this.context = null
        this.nodes = null
        this.nextChirp = 0
        this.supported = typeof window !== 'undefined' && Boolean(window.AudioContext || window.webkitAudioContext)
        try { this.wanted = window.localStorage.getItem(STORAGE_KEY) === 'on' }
        catch { this.wanted = false }
    }

    createNoise(context, seconds = 2)
    {
        const length = Math.floor(context.sampleRate * seconds)
        const buffer = context.createBuffer(1, length, context.sampleRate)
        const data = buffer.getChannelData(0)
        // Pink-ish noise (Paul Kellet's economy filter) sounds far less harsh than white
        let b0 = 0, b1 = 0, b2 = 0
        for(let i = 0; i < length; i++)
        {
            const white = Math.random() * 2 - 1
            b0 = 0.99765 * b0 + white * 0.099046
            b1 = 0.963 * b1 + white * 0.2965164
            b2 = 0.57 * b2 + white * 1.0526913
            data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.16
        }
        const source = context.createBufferSource()
        source.buffer = buffer
        source.loop = true
        return source
    }

    build()
    {
        const AudioContext = window.AudioContext || window.webkitAudioContext
        const context = new AudioContext({ latencyHint: 'playback' })
        const master = context.createGain()
        master.gain.value = 0
        const compressor = context.createDynamicsCompressor()
        compressor.threshold.value = -18
        compressor.ratio.value = 3
        master.connect(compressor).connect(context.destination)

        const layer = (gainValue = 0) =>
        {
            const gain = context.createGain()
            gain.gain.value = gainValue
            gain.connect(master)
            return gain
        }

        // Engine: two detuned sawtooth partials through a low-pass, amplitude-modulated
        const engineGain = layer()
        const engineFilter = context.createBiquadFilter()
        engineFilter.type = 'lowpass'
        engineFilter.frequency.value = 420
        engineFilter.Q.value = 0.7
        engineFilter.connect(engineGain)
        const engineA = context.createOscillator()
        engineA.type = 'sawtooth'
        engineA.frequency.value = 52
        const engineB = context.createOscillator()
        engineB.type = 'triangle'
        engineB.frequency.value = 104.6
        const engineMix = context.createGain()
        engineMix.gain.value = 0.32
        engineA.connect(engineMix)
        engineB.connect(engineMix)
        engineMix.connect(engineFilter)
        const throb = context.createOscillator()
        throb.frequency.value = 13
        const throbDepth = context.createGain()
        throbDepth.gain.value = 0.12
        throb.connect(throbDepth).connect(engineMix.gain)

        // Wind: noise through a slowly wandering band-pass
        const windGain = layer()
        const wind = this.createNoise(context, 3)
        const windFilter = context.createBiquadFilter()
        windFilter.type = 'bandpass'
        windFilter.frequency.value = 600
        windFilter.Q.value = 0.6
        wind.connect(windFilter).connect(windGain)

        // Water: brighter noise, gently modulated
        const waterGain = layer()
        const water = this.createNoise(context, 2.4)
        const waterFilter = context.createBiquadFilter()
        waterFilter.type = 'bandpass'
        waterFilter.frequency.value = 1400
        waterFilter.Q.value = 0.4
        const waterLow = context.createBiquadFilter()
        waterLow.type = 'lowshelf'
        waterLow.frequency.value = 300
        waterLow.gain.value = 6
        water.connect(waterFilter).connect(waterLow).connect(waterGain)

        // City: low rumble
        const cityGain = layer()
        const city = this.createNoise(context, 3.2)
        const cityFilter = context.createBiquadFilter()
        cityFilter.type = 'lowpass'
        cityFilter.frequency.value = 180
        city.connect(cityFilter).connect(cityGain)

        // Birds: short synthesised chirps scheduled from update()
        const birdGain = layer(0.0)

        for(const source of [engineA, engineB, throb, wind, water, city])
            source.start()

        this.context = context
        this.nodes = { master, engineGain, engineFilter, engineA, engineB, throb, windGain, windFilter, waterGain, cityGain, birdGain }
    }

    chirp(time, level)
    {
        const { context, nodes } = this
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        oscillator.type = 'sine'
        const base = 2400 + Math.random() * 1800
        oscillator.frequency.setValueAtTime(base, time)
        oscillator.frequency.exponentialRampToValueAtTime(base * (1.25 + Math.random() * 0.4), time + 0.07)
        oscillator.frequency.exponentialRampToValueAtTime(base * 0.8, time + 0.14)
        gain.gain.setValueAtTime(0.0001, time)
        gain.gain.exponentialRampToValueAtTime(0.05 * level, time + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.16)
        oscillator.connect(gain).connect(nodes.birdGain)
        nodes.birdGain.gain.value = 1
        oscillator.start(time)
        oscillator.stop(time + 0.2)
    }

    async setEnabled(enabled)
    {
        if(!this.supported)
            return false
        this.enabled = enabled
        try { window.localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off') } catch { /* private mode */ }
        if(enabled && !this.context)
            this.build()
        if(!this.context)
            return false
        const now = this.context.currentTime
        if(enabled)
        {
            await this.context.resume()
            this.nodes.master.gain.cancelScheduledValues(now)
            this.nodes.master.gain.setTargetAtTime(0.55, now, 0.4)
        }
        else
        {
            this.nodes.master.gain.cancelScheduledValues(now)
            this.nodes.master.gain.setTargetAtTime(0, now, 0.15)
            window.setTimeout(() =>
            {
                if(!this.enabled)
                    this.context?.suspend()
            }, 600)
        }
        return enabled
    }

    toggle()
    {
        return this.setEnabled(!this.enabled)
    }

    /** Called every frame by the journey with the scooter's progress and speed. */
    update(progress, speed)
    {
        if(!this.enabled || !this.context || this.context.state !== 'running')
            return
        const mix = ambienceMix(progress, speed)
        const now = this.context.currentTime
        const n = this.nodes
        const s = clamp(Math.abs(speed) / 11, 0, 1.6)
        n.engineGain.gain.setTargetAtTime(mix.engine * 0.5, now, 0.12)
        n.engineA.frequency.setTargetAtTime(48 + s * 46, now, 0.15)
        n.engineB.frequency.setTargetAtTime(97 + s * 93, now, 0.15)
        n.throb.frequency.setTargetAtTime(11 + s * 16, now, 0.2)
        n.engineFilter.frequency.setTargetAtTime(320 + s * 900, now, 0.2)
        n.windGain.gain.setTargetAtTime(mix.wind * 0.8, now, 0.3)
        n.windFilter.frequency.setTargetAtTime(420 + s * 700 + Math.sin(now * 0.3) * 120, now, 0.5)
        n.waterGain.gain.setTargetAtTime(mix.water * 0.5, now, 0.6)
        n.cityGain.gain.setTargetAtTime(mix.city * 0.7, now, 0.6)

        if(mix.birds > 0.05 && now > this.nextChirp)
        {
            const count = 1 + Math.floor(Math.random() * 3)
            for(let i = 0; i < count; i++)
                this.chirp(now + 0.05 + i * 0.18, mix.birds)
            this.nextChirp = now + 1.6 + Math.random() * 3.5 / mix.birds
        }
    }

    destroy()
    {
        this.context?.close()
        this.context = null
    }
}
