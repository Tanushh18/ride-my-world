import { Color } from 'three/webgpu'

/**
 * Time-of-day keyframes along the road, and their interpolation. Kept free
 * of the renderer so it can be unit-tested in Node; `Atmosphere` applies the
 * result to the sky, fog, lights and exposure.
 */
export const keyframes = [
    {
        at: 0,
        name: 'morning',
        zenith: '#5b87bd', horizon: '#f2d4bb', fog: '#e7d5c4',
        sun: '#fff0da', sunStrength: 1.04, light: 1.3, elevation: 0.62,
        shadow: '#7d86a3', hemiSky: '#e1eaf2', hemiGround: '#596b4c', hemi: 0.8,
        rim: '#ffd9c0', rimStrength: 0.28, exposure: 1, environment: 0.45, glow: 0.9
    },
    {
        at: 0.4,
        name: 'afternoon',
        zenith: '#4f84c4', horizon: '#f0dcc6', fog: '#e4d9ca',
        sun: '#fff4e4', sunStrength: 1.08, light: 1.38, elevation: 0.74,
        shadow: '#7a88a8', hemiSky: '#e4edf5', hemiGround: '#5b6e4e', hemi: 0.82,
        rim: '#ffe2c8', rimStrength: 0.26, exposure: 1, environment: 0.5, glow: 0.8
    },
    {
        at: 0.66,
        name: 'golden',
        zenith: '#5a74a8', horizon: '#f5c39a', fog: '#e9c4a6',
        sun: '#ffe0b2', sunStrength: 1.06, light: 1.32, elevation: 0.42,
        shadow: '#7f7a9c', hemiSky: '#f3dccb', hemiGround: '#5f5a4c', hemi: 0.76,
        rim: '#ffc59e', rimStrength: 0.42, exposure: 1.02, environment: 0.48, glow: 1.05
    },
    {
        at: 0.86,
        name: 'late golden',
        zenith: '#4b5788', horizon: '#f4ad86', fog: '#e7ad92',
        sun: '#ffcc95', sunStrength: 1.0, light: 1.22, elevation: 0.28,
        shadow: '#7a6f96', hemiSky: '#f6d2c4', hemiGround: '#584c50', hemi: 0.74,
        rim: '#ffb08a', rimStrength: 0.5, exposure: 1.04, environment: 0.44, glow: 1.2
    },
    {
        at: 1,
        name: 'sunset',
        zenith: '#3b3f6a', horizon: '#f29274', fog: '#e19b88',
        sun: '#ffb27c', sunStrength: 0.95, light: 1.08, elevation: 0.17,
        shadow: '#6f6592', hemiSky: '#f6c4bc', hemiGround: '#4f4456', hemi: 0.72,
        rim: '#ff9f7f', rimStrength: 0.55, exposure: 1.06, environment: 0.4, glow: 1.35
    }
]

const colorKeys = ['zenith', 'horizon', 'fog', 'sun', 'shadow', 'hemiSky', 'hemiGround', 'rim']
const numberKeys = ['sunStrength', 'light', 'elevation', 'hemi', 'rimStrength', 'exposure', 'environment', 'glow']

/** Pure: the blended atmosphere at a point on the road (colours as hex strings → THREE.Color). */
export const sampleAtmosphere = (progress, target = {}) =>
{
    const p = Math.min(1, Math.max(0, progress))
    let index = 0
    while(index < keyframes.length - 2 && keyframes[index + 1].at <= p)
        index++
    const a = keyframes[index]
    const b = keyframes[index + 1]
    const raw = (p - a.at) / Math.max(1e-6, b.at - a.at)
    const t = raw * raw * (3 - 2 * raw)
    for(const key of colorKeys)
    {
        target[key] ??= new Color()
        target[key].set(a[key]).lerp(new Color(b[key]), t)
    }
    for(const key of numberKeys)
        target[key] = a[key] + (b[key] - a[key]) * t
    target.name = t < 0.5 ? a.name : b.name
    return target
}
