import * as THREE from 'three/webgpu'
import { color, float, max, mix, positionLocal, uniform } from 'three/tsl'
import { Game } from '../Game.js'
import palette from '../../data/palette.js'

/**
 * A gradient dome that rides along with the camera, with a sun.
 *
 * An inverted sphere is used rather than `scene.backgroundNode` because its
 * shading is plain local-space maths — predictable, and driven by the same
 * uniforms the atmosphere animates along the ride. The horizon colour matches
 * the fog colour, so distant geometry dissolves into the sky with no seam.
 *
 * The sun is three terms around the light direction: a wide warm halo, a
 * tighter glow and a disc bright enough (above 1) to bloom on capable tiers.
 */
export class Sky
{
    constructor()
    {
        this.game = Game.getInstance()
        const lighting = this.game.lighting

        this.radius = 320
        this.horizonColor = uniform(color(palette.skyHorizon))
        this.zenithColor = uniform(color(palette.skyZenith))
        this.horizonHeight = uniform(0.02)
        this.zenithHeight = uniform(0.55)
        this.sunGlow = uniform(1)

        const material = new THREE.MeshBasicNodeMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            fog: false
        })

        // -1 at the bottom of the dome, 1 at the top
        const heightRatio = positionLocal.y.div(this.radius)
        const gradient = mix(
            this.horizonColor,
            this.zenithColor,
            heightRatio.smoothstep(this.horizonHeight, this.zenithHeight)
        )

        const viewDirection = positionLocal.normalize()
        const facing = max(viewDirection.dot(lighting.directionUniform), float(0))
        const halo = facing.pow(6).mul(0.16)
        const glow = facing.pow(64).mul(0.5)
        const disc = facing.smoothstep(0.9988, 0.9994).mul(2.6)
        // The sun sinks into the haze rather than sitting on top of it
        const aboveHaze = heightRatio.smoothstep(-0.02, 0.05)

        material.colorNode = gradient.add(lighting.colorUniform.mul(halo.add(glow).add(disc.mul(aboveHaze)).mul(this.sunGlow)))

        this.mesh = new THREE.Mesh(new THREE.SphereGeometry(this.radius, 48, 24), material)
        this.mesh.frustumCulled = false
        this.mesh.renderOrder = -1
        this.game.scene.add(this.mesh)

        this.game.ticker.events.on('tick', () => { this.update() }, 10)

        this.setDebug()
    }

    update()
    {
        // Keeping the dome centred on the camera makes it unreachable
        this.mesh.position.copy(this.game.view.camera.position)
    }

    setDebug()
    {
        const panel = this.game.debug.addFolder({ title: 'Sky' })

        if(!panel)
            return

        panel.addBinding(this.horizonHeight, 'value', { label: 'horizon', min: -0.5, max: 1, step: 0.01 })
        panel.addBinding(this.zenithHeight, 'value', { label: 'zenith', min: 0, max: 1, step: 0.01 })
        panel.addBinding(this.sunGlow, 'value', { label: 'sunGlow', min: 0, max: 3, step: 0.01 })
    }
}
