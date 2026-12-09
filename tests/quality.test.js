import { describe, expect, it } from 'vitest'
import { detectTier, resolveTierName, tiers, tierOrder } from '../sources/Game/Quality.js'
import { keyframes, sampleAtmosphere } from '../sources/Game/utilities/timeOfDay.js'
import { ambienceMix } from '../sources/Game/Audio/Ambience.js'

describe('quality tiers', () =>
{
    it('defines every tier with the same settings', () =>
    {
        const keys = Object.keys(tiers.high).sort()
        for(const name of tierOrder)
            expect(Object.keys(tiers[name]).sort()).toEqual(keys)
    })

    it('gets cheaper down the list (except the phone tier, which is tuned separately)', () =>
    {
        const desktop = ['ultra', 'high', 'balanced', 'performance']
        for(let i = 1; i < desktop.length; i++)
        {
            expect(tiers[desktop[i]].grassSubdivisions).toBeLessThanOrEqual(tiers[desktop[i - 1]].grassSubdivisions)
            expect(tiers[desktop[i]].pixelRatioCap).toBeLessThanOrEqual(tiers[desktop[i - 1]].pixelRatioCap)
        }
        expect(tiers.mobile.bloom).toBe(false)
        expect(tiers.mobile.ao).toBe(false)
    })

    it('detects software rendering, phones, tablets and desktops', () =>
    {
        expect(detectTier({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))' })).toBe('performance')
        expect(detectTier({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', touch: true, width: 390 })).toBe('mobile')
        expect(detectTier({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile', touch: true, width: 412 })).toBe('mobile')
        expect(detectTier({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', touch: true, width: 820 })).toBe('balanced')
        expect(detectTier({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)', cores: 4, memory: 8, renderer: 'Intel(R) UHD Graphics 620' })).toBe('balanced')
        expect(detectTier({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)', cores: 2, memory: 2 })).toBe('performance')
        expect(detectTier({ userAgent: 'Mozilla/5.0 (Macintosh)', cores: 10, memory: 16, renderer: 'Apple M2' })).toBe('high')
    })

    it('resolves names from URLs, storage and legacy values', () =>
    {
        expect(resolveTierName('low')).toBe('performance')
        expect(resolveTierName('HIGH')).toBe('high')
        expect(resolveTierName('medium')).toBe('balanced')
        expect(resolveTierName('nonsense')).toBe(null)
        expect(resolveTierName(null)).toBe(null)
    })
})

describe('time of day', () =>
{
    it('starts in the morning and ends at sunset', () =>
    {
        expect(sampleAtmosphere(0).name).toBe('morning')
        expect(sampleAtmosphere(1).name).toBe('sunset')
        expect(keyframes[0].at).toBe(0)
        expect(keyframes[keyframes.length - 1].at).toBe(1)
    })

    it('lowers the sun towards the end of the ride', () =>
    {
        expect(sampleAtmosphere(1).elevation).toBeLessThan(sampleAtmosphere(0.4).elevation)
    })

    it('interpolates continuously between keyframes', () =>
    {
        let previous = sampleAtmosphere(0)
        for(let p = 0.01; p <= 1; p += 0.01)
        {
            const next = sampleAtmosphere(p)
            expect(Math.abs(next.elevation - previous.elevation)).toBeLessThan(0.05)
            expect(Math.abs(next.horizon.r - previous.horizon.r)).toBeLessThan(0.05)
            previous = { elevation: next.elevation, horizon: next.horizon.clone() }
        }
    })

    it('clamps outside the road', () =>
    {
        expect(sampleAtmosphere(-1).elevation).toBe(sampleAtmosphere(0).elevation)
        expect(sampleAtmosphere(2).elevation).toBe(sampleAtmosphere(1).elevation)
    })
})

describe('ambient sound mix', () =>
{
    it('puts birds in the forest, water at the river and traffic in the city', () =>
    {
        expect(ambienceMix(0.15).birds).toBeGreaterThan(0.5)
        expect(ambienceMix(0.15).city).toBeLessThan(0.05)
        expect(ambienceMix(0.58).water).toBeGreaterThan(0.5)
        expect(ambienceMix(0.75).city).toBeGreaterThan(0.5)
    })

    it('raises engine and wind with speed', () =>
    {
        expect(ambienceMix(0.3, 10).engine).toBeGreaterThan(ambienceMix(0.3, 0).engine)
        expect(ambienceMix(0.3, 10).wind).toBeGreaterThan(ambienceMix(0.3, 0).wind)
    })
})
