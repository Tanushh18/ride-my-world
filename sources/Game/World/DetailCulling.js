import * as THREE from 'three/webgpu'
import { Game } from '../Game.js'

/**
 * Small-detail culling.
 *
 * From some reading poses the camera looks across the whole map: the city,
 * the airport and their hundreds of small parts (windows, wheels, lamp heads,
 * bollards) sit 150–250 m away in the haze, most of them a pixel or two wide.
 * Frustum culling keeps every one of them, and each is a draw call.
 *
 * This skips any ordinary mesh whose projected radius is below a few pixels,
 * or that lies wholly beyond the fog. It works through the camera layer mask
 * rather than `visible`, so it never fights the sight-line protection that
 * hides foreground props in front of a board. Instanced meshes are one draw
 * call already and are left alone, as is anything flagged
 * `userData.noDetailCull`. A small hysteresis stops details flickering at the
 * threshold.
 */
const LAYER = 0
const INTERVAL = 0.2 // seconds between passes
const FOG_LIMIT = 250 // metres: past this the fog has swallowed everything small

// Projected radius, in CSS pixels, below which a mesh is skipped, per tier
const THRESHOLDS = { ultra: 1.1, high: 1.5, balanced: 2, performance: 2.6, mobile: 2.6 }

export class DetailCulling
{
    constructor(root)
    {
        this.game = Game.getInstance()
        this.root = root
        this.entries = []
        this.elapsed = INTERVAL
        this.center = new THREE.Vector3()
        this.culled = 0
        this.enabled = !/nocull/i.test(window.location.hash)

        this.collect()
        this.game.ticker.events.on('tick', () => { this.update() }, 900)
    }

    collect()
    {
        this.root.traverse((object) =>
        {
            if(!object.isMesh || object.isInstancedMesh || object.isSkinnedMesh || object.userData.noDetailCull)
                return
            const geometry = object.geometry
            if(!geometry?.attributes?.position)
                return
            if(!geometry.boundingSphere)
                geometry.computeBoundingSphere()
            const sphere = geometry.boundingSphere
            if(!sphere || !Number.isFinite(sphere.radius) || sphere.radius <= 0)
                return
            this.entries.push({ object, center: sphere.center, radius: sphere.radius, culled: false })
        })
    }

    threshold()
    {
        return THRESHOLDS[this.game.quality.tier] ?? 1.6
    }

    update()
    {
        this.elapsed += this.game.ticker.rawDelta ?? this.game.ticker.delta
        if(this.elapsed < INTERVAL)
            return
        this.elapsed = 0

        const camera = this.game.view.camera
        const position = camera.position
        const height = this.game.viewport?.height ?? window.innerHeight
        const pixelsPerUnit = height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
        const hide = this.enabled ? this.threshold() : -1
        const show = hide * 1.3

        let culled = 0
        for(const entry of this.entries)
        {
            const object = entry.object
            this.center.copy(entry.center).applyMatrix4(object.matrixWorld)
            const radius = entry.radius * object.matrixWorld.getMaxScaleOnAxis()
            const distance = Math.max(0.01, this.center.distanceTo(position) - radius)
            const pixels = radius / distance * pixelsPerUnit

            const beyondFog = distance > FOG_LIMIT && radius < 12
            const cull = this.enabled && (beyondFog || (entry.culled ? pixels < show : pixels < hide))
            if(cull !== entry.culled)
            {
                entry.culled = cull
                if(cull)
                    object.layers.disable(LAYER)
                else
                    object.layers.enable(LAYER)
            }
            if(cull)
                culled++
        }
        this.culled = culled
    }

    setEnabled(enabled)
    {
        this.enabled = enabled
        this.elapsed = INTERVAL
    }
}
