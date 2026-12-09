import * as THREE from 'three/webgpu'

import { Debug } from './Debug.js'
import { Ticker } from './Ticker.js'
import { Viewport } from './Viewport.js'
import { Quality } from './Quality.js'
import { Inputs } from './Inputs/Inputs.js'
import { Rendering } from './Rendering.js'
import { Physics } from './Physics/Physics.js'
import { PhysicsVehicle } from './Physics/PhysicsVehicle.js'
import { Objects } from './Objects.js'
import { Player } from './Player.js'
import { Zones } from './Zones.js'
import { View } from './View.js'
import { Fog } from './Fog.js'
import { Lighting } from './Lighting.js'
import { Materials } from './Materials.js'
import { World } from './World/World.js'
import { Atmosphere } from './Atmosphere.js'
import { buildGroundMask } from './World/GroundMask.js'
import { DetailCulling } from './World/DetailCulling.js'
import { ProjectCard } from './Interface/ProjectCard.js'
import palette from '../data/palette.js'

/**
 * Singleton that owns every subsystem.
 *
 * Construction order below is the dependency order, and it is load-bearing:
 * materials read the lighting and fog uniforms while building their shader
 * graphs, so those two must exist first. The render loop starts last, so no
 * system can ever tick against a half-built world.
 */
export class Game
{
    static instance = null

    static getInstance()
    {
        return Game.instance
    }

    constructor()
    {
        if(Game.instance)
            return Game.instance

        Game.instance = this

        this.readyPromise = this.init()
    }

    setLoadingStage(stage, title, note, progress)
    {
        document.dispatchEvent(new CustomEvent('portfolio:loading', {
            detail: { stage, title, note, progress }
        }))
    }

    /** Let the browser paint (and the loader animate) between heavy steps. */
    nextFrame()
    {
        return new Promise(resolve => window.requestAnimationFrame(() => window.setTimeout(resolve, 0)))
    }

    async init()
    {
        this.setLoadingStage('boot', 'Warming up the engine', 'Starting the renderer and preparing the scene…')
        this.domElement = document.querySelector('.js-game')
        this.canvasElement = this.domElement.querySelector('.js-canvas')

        this.scene = new THREE.Scene()

        // Only ever seen for a frame — the sky dome covers the view. Fog is a
        // `scene.fogNode` set up by Fog.js (the stylised materials, which have
        // a custom output, apply the same fog themselves).
        this.scene.background = new THREE.Color(palette.skyHorizon)

        // Core services
        this.debug = new Debug()
        await this.debug.init()

        this.ticker = new Ticker()
        this.quality = new Quality()
        this.viewport = new Viewport(this.domElement, this.quality)
        this.inputs = new Inputs()

        this.rendering = new Rendering()
        await this.rendering.setRenderer()
        this.setLoadingStage('renderer', 'Painting the world', 'WebGL renderer ready · shaping the light…')

        // Rapier ships as WASM, so it is imported dynamically and awaited
        this.RAPIER = await import('@dimforge/rapier3d')
        this.setLoadingStage('physics', 'Tuning the ride', 'Preparing the road physics and rider…')
        await this.nextFrame()

        // Simulation
        this.physics = new Physics()
        this.objects = new Objects()
        this.physicsVehicle = new PhysicsVehicle()
        this.player = new Player()
        this.zones = new Zones()

        // Presentation
        this.view = new View()
        this.fog = new Fog()
        this.lighting = new Lighting()
        this.materials = new Materials()
        this.setLoadingStage('world', 'Building the city', 'Trees, river, waterfall and skyline are coming into view…')
        await this.nextFrame()
        this.world = new World()
        await this.nextFrame()

        // Vegetation, wildlife, traffic and effects build one system at a time,
        // yielding between them so the loader keeps moving.
        await this.world.scrollWorld.buildLife((label, progress) =>
        {
            this.setLoadingStage('life', 'Bringing it to life', label, progress)
            return this.nextFrame()
        })

        // After the world, because the zones it reacts to are registered there
        this.projectCard = new ProjectCard()

        // Wild grass stays off the road, the pavements, the river and the apron
        this.world.grass.setMask(buildGroundMask(this.world.scrollWorld))

        // Time of day along the road; needs the sky, the world's lights and the renderer
        this.atmosphere = new Atmosphere()

        // Skip details too small or too deep in the haze to see (draw calls)
        this.detailCulling = new DetailCulling(this.scene)

        this.rendering.setPostProcessing()
        this.setLoadingStage('ready', 'The road is yours', 'Almost there · your journey is ready.')

        // Switch to banner-first mode only after the 3D world is fully ready.
        // If initialisation fails, semantic HTML chapters remain visible as fallback.
        document.documentElement.classList.add('is-ready', 'is-tour-ready')

        // Last, so the first tick sees a complete game
        this.rendering.start()

        return this
    }
}
