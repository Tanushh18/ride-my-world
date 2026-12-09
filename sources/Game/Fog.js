import { cameraPosition, color, fog, positionWorld, uniform } from 'three/tsl'
import { Game } from './Game.js'
import palette from '../data/palette.js'

/**
 * Aerial perspective: distance fog that thins with altitude.
 *
 * One strength node serves two consumers:
 *  - the stylised materials (grass, ground) mix it into their custom output;
 *  - every other node material gets it through `scene.fogNode`, applied after
 *    lighting, so fogged surfaces fade to the sky colour instead of being lit
 *    as if the haze were paint.
 * Materials with a custom output never receive `scene.fogNode`, so nothing is
 * fogged twice. The colour is driven by the atmosphere along with the sky's
 * horizon, so distant geometry dissolves into the sky with no seam.
 */
export class Fog
{
    constructor()
    {
        this.game = Game.getInstance()

        this.colorUniform = uniform(color(palette.fog))
        this.nearUniform = uniform(55)
        this.farUniform = uniform(210)
        this.heightFalloff = uniform(110)

        const distance = positionWorld.sub(cameraPosition).length()
        // High ground (mountain tops, the tops of towers) keeps more contrast
        const altitude = positionWorld.y.div(this.heightFalloff).clamp(0, 1).oneMinus().mul(0.4).add(0.6)

        // 0 up close, 1 in the far distance
        this.strengthNode = distance
            .smoothstep(this.nearUniform, this.farUniform)
            .mul(altitude)

        this.game.scene.fogNode = fog(this.colorUniform, this.strengthNode)

        this.setDebug()
    }

    setDebug()
    {
        const panel = this.game.debug.addFolder({ title: 'Fog' })

        if(!panel)
            return

        panel.addBinding(this.nearUniform, 'value', { label: 'near', min: 0, max: 200, step: 1 })
        panel.addBinding(this.farUniform, 'value', { label: 'far', min: 10, max: 400, step: 1 })
    }
}
