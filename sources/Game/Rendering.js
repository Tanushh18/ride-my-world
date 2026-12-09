import * as THREE from 'three/webgpu'
import { pass, renderOutput, screenUV, vec2, vec4, mix, float } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { smaa } from 'three/addons/tsl/display/SMAANode.js'
import { Game } from './Game.js'

/**
 * Renderer setup, the post-processing chain and the render call.
 *
 * WebGPURenderer falls back to WebGL2 on its own when WebGPU is unavailable, so
 * one code path serves every browser.
 *
 * Colour: physically based materials render in linear HDR and are tone mapped
 * with Khronos PBR Neutral, which keeps the palette's hues intact below the
 * highlights (AgX and ACES both shift the pastel greens and corals).
 *
 * The post chain is chosen by the quality tier and rebuilt when it changes:
 *
 *   ultra        scene → GTAO → bloom → grade → tone map → SMAA
 *   high         scene → bloom → grade → tone map → FXAA
 *   balanced     scene → grade → tone map → FXAA
 *   performance  direct render (no offscreen pass at all)
 *   mobile       direct render with hardware MSAA
 *
 * Bloom has a threshold above 1, so only genuinely emissive things glow — the
 * headlight, lamp strips, the sun disc — never the boards' white faces.
 */
export class Rendering
{
    constructor()
    {
        this.game = Game.getInstance()
        this.backend = 'unknown'
        this.pipeline = null
        this.postProcessing = null
        this.exposure = 1
    }

    async setRenderer()
    {
        const quality = this.game.quality
        this.renderer = new THREE.WebGPURenderer({
            canvas: this.game.canvasElement,
            powerPreference: quality.tier === 'mobile' ? 'default' : 'high-performance',
            forceWebGL: /forcewebgl/i.test(window.location.hash),
            // Only the direct-render tiers use hardware MSAA; the others
            // anti-alias in post, where MSAA on the canvas would be wasted
            antialias: quality.tier === 'mobile' || (quality.tier === 'performance' && this.game.viewport.pixelRatio < 1.5)
        })

        this.renderer.setSize(this.game.viewport.width, this.game.viewport.height)
        this.renderer.setPixelRatio(this.game.viewport.pixelRatio)
        this.renderer.shadowMap.enabled = quality.shadows
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
        this.renderer.toneMapping = THREE.NeutralToneMapping
        this.renderer.toneMappingExposure = this.exposure
        this.renderer.outputColorSpace = THREE.SRGBColorSpace

        // Transparency and draw order are controlled explicitly rather than by
        // distance, so the sky dome and overlays stay predictable
        this.renderer.sortObjects = false
        this.renderer.setOpaqueSort((a, b) => a.renderOrder - b.renderOrder)
        this.renderer.setTransparentSort((a, b) => a.renderOrder - b.renderOrder)

        await this.renderer.init()

        this.backend = this.renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL'
        document.documentElement.dataset.backend = this.backend.toLowerCase()
        console.log(`Rendering > backend: ${this.backend}`)

        return this.renderer
    }

    /** Build (or rebuild) the post chain for the live quality settings. */
    setPostProcessing()
    {
        const live = this.game.quality.live
        const wantsPipeline = live.ao || live.bloom || live.antialias === 'fxaa' || live.antialias === 'smaa' || /bloom/i.test(window.location.hash)
        const key = [live.ao, live.bloom, live.antialias, wantsPipeline].join('|')
        if(key === this.pipelineKey)
            return
        this.pipelineKey = key

        if(!wantsPipeline)
        {
            this.disposePipeline()
            return
        }

        try
        {
            const scene = this.game.scene
            const camera = this.game.view.camera
            const scenePass = pass(scene, camera)
            const sceneColor = scenePass.getTextureNode('output')
            let color = sceneColor

            if(live.ao)
            {
                // Normals are reconstructed from depth: no MRT, so the
                // stylised and custom-output materials need no changes
                const aoPass = ao(scenePass.getTextureNode('depth'), null, camera)
                aoPass.resolutionScale = 0.5
                aoPass.radius.value = 0.9
                aoPass.distanceExponent.value = 1.4
                aoPass.samples.value = 12
                this.aoPass = aoPass
                color = vec4(sceneColor.rgb.mul(mix(float(1), aoPass.getTextureNode().r, 0.85)), sceneColor.a)
            }
            else
                this.aoPass = null

            if(live.bloom || /bloom/i.test(window.location.hash))
            {
                this.bloomPass = bloom(color, 0.24, 0.42, 1.04)
                color = color.add(this.bloomPass)
            }
            else
                this.bloomPass = null

            // A soft optical vignette: frames the shot without darkening the boards
            const vignette = screenUV.sub(0.5).mul(vec2(1.0, 0.82)).length().mul(1.5).pow(2.6).clamp(0, 1)
            color = vec4(color.rgb.mul(mix(float(1), float(0.84), vignette)), 1)

            let output = renderOutput(color)
            if(live.antialias === 'smaa')
                output = smaa(output)
            else if(live.antialias === 'fxaa')
                output = fxaa(output)

            if(!this.pipeline)
                this.pipeline = new THREE.RenderPipeline(this.renderer)
            this.pipeline.outputColorTransform = false
            this.pipeline.outputNode = output
            this.pipeline.needsUpdate = true
            this.postProcessing = this.pipeline

            this.setDebug()
        }
        catch(error)
        {
            console.warn('Rendering > post-processing unavailable, rendering directly', error)
            this.disposePipeline()
        }
    }

    disposePipeline()
    {
        this.pipeline?.dispose?.()
        this.pipeline = null
        this.postProcessing = null
        this.bloomPass = null
        this.aoPass = null
    }

    start()
    {
        // The renderer owns the loop, and the loop drives the ticker. This is
        // the only requestAnimationFrame in the project.
        this.renderer.setAnimationLoop((elapsed) => { this.game.ticker.update(elapsed) })

        this.game.ticker.events.on('tick', () => { this.render() }, 998)
        this.game.viewport.events.on('change', () => { this.resize() })
        this.game.quality.events.on('change', () => { this.applyQuality() })

        // Pause rendering entirely while the tab is hidden
        document.addEventListener('visibilitychange', () =>
        {
            if(document.hidden)
                this.renderer.setAnimationLoop(null)
            else
                this.renderer.setAnimationLoop((elapsed) => { this.game.ticker.update(elapsed) })
        })
    }

    applyQuality()
    {
        this.game.viewport.measure()
        this.resize()
        this.setPostProcessing()
        this.game.atmosphere?.setEnvironmentEnabled(this.game.quality.environment)
        this.game.lighting?.setShadowMapSize(this.game.quality.shadowMapSize)
    }

    resize()
    {
        this.renderer.setSize(this.game.viewport.width, this.game.viewport.height)
        this.renderer.setPixelRatio(this.game.viewport.pixelRatio)
    }

    render()
    {
        const ticker = this.game.ticker
        this.game.quality.sample(ticker.rawDelta, ticker.elapsed)
        this.renderer.toneMappingExposure = this.exposure

        if(this.pipeline)
            this.pipeline.render()
        else
            this.renderer.render(this.game.scene, this.game.view.camera)
    }

    setDebug()
    {
        if(this.debugReady)
            return
        const panel = this.game.debug.addFolder({ title: 'Rendering' })

        if(!panel)
            return
        this.debugReady = true

        panel.addBinding(this, 'exposure', { label: 'exposure', min: 0.4, max: 2, step: 0.01 })
        if(this.bloomPass)
        {
            panel.addBinding(this.bloomPass.strength, 'value', { label: 'bloomStrength', min: 0, max: 2, step: 0.01 })
            panel.addBinding(this.bloomPass.threshold, 'value', { label: 'bloomThreshold', min: 0, max: 2, step: 0.01 })
            panel.addBinding(this.bloomPass.radius, 'value', { label: 'bloomRadius', min: 0, max: 1, step: 0.01 })
        }
    }
}
