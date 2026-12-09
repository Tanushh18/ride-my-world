import * as THREE from 'three/webgpu'
import { Game } from './Game.js'
import { sampleAtmosphere } from './utilities/timeOfDay.js'

export { keyframes, sampleAtmosphere } from './utilities/timeOfDay.js'

/**
 * Time of day along the road: a soft morning in the forest, a clear afternoon
 * at the river, golden hour through the city and campus, sunset at the
 * airport. One set of keyframes drives the sky, the fog, the sun (colour,
 * strength, elevation), the sky fill and rim lights, exposure and the
 * environment map, so every material agrees about the light.
 *
 * Keyframes are interpolated in linear colour space and the ride position is
 * eased, so a fade-cut jump across the map settles in about a second instead
 * of snapping.
 */
export class Atmosphere
{
    constructor()
    {
        this.game = Game.getInstance()
        this.progress = 0
        this.state = sampleAtmosphere(0)
        // Sun azimuth stays put; only its height changes through the day
        this.azimuth = new THREE.Vector2(0.55, 0.42).normalize()
        this.sunDirection = new THREE.Vector3()

        this.environmentTarget = null
        this.environmentBakedAt = -1
        this.lastBakeTime = -Infinity
        this.setEnvironmentEnabled(this.game.quality.environment)

        this.apply(true)
        this.game.ticker.events.on('tick', () => { this.update() }, 8)
    }

    /** Bake the sky (plus a ground disc) into a small PMREM for reflections and ambient. */
    setEnvironmentEnabled(enabled)
    {
        this.environmentEnabled = Boolean(enabled)
        if(!this.environmentEnabled)
        {
            this.game.scene.environment = null
            return
        }
        if(!this.environmentScene)
        {
            this.environmentScene = new THREE.Scene()
            const sky = this.game.world?.sky?.mesh
            if(sky)
            {
                const dome = new THREE.Mesh(sky.geometry, sky.material)
                this.environmentScene.add(dome)
            }
            this.groundMaterial = new THREE.MeshBasicNodeMaterial({ color: '#56704a', fog: false })
            const ground = new THREE.Mesh(new THREE.CircleGeometry(300, 24), this.groundMaterial)
            ground.rotation.x = -Math.PI / 2
            ground.position.y = -2
            this.environmentScene.add(ground)
        }
        this.bake()
    }

    bake()
    {
        const renderer = this.game.rendering?.renderer
        if(!renderer || !this.environmentEnabled)
            return
        try
        {
            this.pmrem ??= new THREE.PMREMGenerator(renderer)
            this.groundMaterial.color.copy(this.state.hemiGround)
            this.environmentTarget = this.pmrem.fromScene(this.environmentScene, 0.04, 0.1, 400, { size: 128, renderTarget: this.environmentTarget })
            this.game.scene.environment = this.environmentTarget.texture
            this.environmentBakedAt = this.progress
            this.lastBakeTime = this.game.ticker.elapsed
        }
        catch(error)
        {
            console.warn('Atmosphere > environment bake unavailable', error)
            this.environmentEnabled = false
            this.game.scene.environment = null
        }
    }

    update()
    {
        const tour = this.game.view?.scrollTour
        const target = tour?.active ? tour.progress : this.progress
        const delta = Math.min(this.game.ticker.rawDelta || 0, 0.1)
        const before = this.progress
        this.progress += (target - this.progress) * (1 - Math.exp(-delta * 1.6))
        if(Math.abs(this.progress - before) < 1e-5 && this.applied)
            return
        this.apply(false)

        // Re-bake the environment as the light changes (rarely: every few
        // percent of the road, at most every couple of seconds)
        if(this.environmentEnabled && Math.abs(this.progress - this.environmentBakedAt) > 0.06 && this.game.ticker.elapsed - this.lastBakeTime > 2)
            this.bake()
    }

    apply()
    {
        const state = sampleAtmosphere(this.progress, this.state)
        const game = this.game
        this.applied = true

        const sky = game.world?.sky
        if(sky)
        {
            sky.horizonColor.value.copy(state.horizon)
            sky.zenithColor.value.copy(state.zenith)
            sky.sunGlow.value = state.glow
        }
        game.fog.colorUniform.value.copy(state.fog)
        game.scene.background?.copy?.(state.horizon)

        const lighting = game.lighting
        const horizontal = Math.cos(state.elevation)
        this.sunDirection.set(this.azimuth.x * horizontal, Math.sin(state.elevation), this.azimuth.y * horizontal).normalize()
        lighting.direction.copy(this.sunDirection)
        lighting.directionUniform.value.copy(this.sunDirection)
        lighting.colorUniform.value.copy(state.sun)
        lighting.intensityUniform.value = state.sunStrength
        lighting.shadowColorUniform.value.copy(state.shadow)
        lighting.light.color.copy(state.sun)
        lighting.light.intensity = state.light
        // Long, low shadows need a deeper shadow camera
        lighting.light.shadow.camera.far = 80 + (1 - Math.sin(state.elevation)) * 50

        const world = game.world?.scrollWorld
        if(world?.skyFill)
        {
            world.skyFill.color.copy(state.hemiSky)
            world.skyFill.groundColor.copy(state.hemiGround)
            // With an environment map providing ambient, the fill steps back
            world.skyFill.intensity = state.hemi * (this.environmentEnabled ? 0.72 : 1)
        }
        if(world?.warmRim)
        {
            world.warmRim.color.copy(state.rim)
            world.warmRim.intensity = state.rimStrength
        }

        game.scene.environmentIntensity = state.environment
        if(game.rendering)
            game.rendering.exposure = state.exposure
    }
}
