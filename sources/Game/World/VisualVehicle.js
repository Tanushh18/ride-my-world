import * as THREE from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { Game } from '../Game.js'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const damp = (current, target, rate, delta) => current + (target - current) * (1 - Math.exp(-rate * delta))
const UP = new THREE.Vector3(0, 1, 0)

/**
 * The scooter and its rider.
 *
 * A procedural, original model built from lathed, rounded and curved parts with
 * physically based materials: clear-coated paint, chrome, rubber, smoked glass
 * and real emissive lamps. It is rigged rather than static:
 *
 *   chassis   pitches and rolls on its suspension
 *   steer     the front end (fork, fender, wheel, headset, bars) turns about
 *             a raked steering axis
 *   wheels    spin from the distance actually travelled, compress and extend
 *   rider     hips sit on the seat, the hands stay on the grips through a
 *             two-bone IK solve, and when the scooter stops the left foot
 *             goes down to the road
 *
 * The underlying Rapier vehicle still exists for the #debug playground; when
 * the scroll journey is active it is ScrollTour that drives `applyRide()`.
 */
export class VisualVehicle
{
    constructor()
    {
        this.game = Game.getInstance()

        this.settings = this.game.physicsVehicle.wheels.settings
        this.rideHeight = this.settings.restLength + this.settings.radius

        this.group = new THREE.Group()
        this.group.name = 'Scooter'
        this.chassis = new THREE.Group()
        this.chassis.name = 'ScooterChassis'
        this.group.add(this.chassis)
        this.game.scene.add(this.group)

        this.state = {
            lean: 0, pitch: 0, steer: 0, bob: 0, footDown: 0, stoppedFor: 0,
            frontCompress: 0, rearCompress: 0, brake: 0, blink: 0, look: 0, breathe: 0, headlight: 0
        }

        this.setMaterials()
        this.setBody()
        this.setSteering()
        this.setWheels()
        this.setRider()
        this.setContactShadow()

        this.game.ticker.events.on('tick', () => { this.update() }, 8)
    }

    setMaterials()
    {
        const physical = (parameters) => new THREE.MeshPhysicalNodeMaterial(parameters)
        const standard = (parameters) => new THREE.MeshStandardNodeMaterial(parameters)
        this.materials = {
            paint: physical({ color: '#e9a54a', roughness: 0.3, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.07 }),
            paintCream: physical({ color: '#f2e6cf', roughness: 0.34, metalness: 0.05, clearcoat: 0.9, clearcoatRoughness: 0.1 }),
            chrome: standard({ color: '#e2e6ea', roughness: 0.12, metalness: 1 }),
            darkMetal: standard({ color: '#30323a', roughness: 0.42, metalness: 0.7 }),
            rubber: standard({ color: '#1c1d21', roughness: 0.92, metalness: 0 }),
            tread: standard({ color: '#26272c', roughness: 0.85, metalness: 0 }),
            seat: physical({ color: '#4f3428', roughness: 0.55, metalness: 0, sheen: 0.4, sheenColor: '#8a6a58', sheenRoughness: 0.6 }),
            plastic: standard({ color: '#2a2b31', roughness: 0.6, metalness: 0.05 }),
            caliper: standard({ color: '#c2453c', roughness: 0.4, metalness: 0.3 }),
            disc: standard({ color: '#9da3a8', roughness: 0.3, metalness: 0.9 }),
            headlight: standard({ color: '#fff7e6', emissive: '#fff1d0', emissiveIntensity: 1.6, roughness: 0.1 }),
            tail: standard({ color: '#7a1a17', emissive: '#ff3b30', emissiveIntensity: 0.6, roughness: 0.25 }),
            indicator: standard({ color: '#7a4a10', emissive: '#ffa21f', emissiveIntensity: 0, roughness: 0.25 }),
            plate: standard({ color: '#f4f0e2', roughness: 0.6 }),
            jacket: physical({ color: '#2f5560', roughness: 0.78, sheen: 0.6, sheenColor: '#7fb3b8', sheenRoughness: 0.7 }),
            jacketTrim: standard({ color: '#e7c08a', roughness: 0.7 }),
            jeans: physical({ color: '#2b3a56', roughness: 0.88, sheen: 0.35, sheenColor: '#5d7397' }),
            shoe: standard({ color: '#3b2b23', roughness: 0.72 }),
            sole: standard({ color: '#e9e3d6', roughness: 0.8 }),
            glove: standard({ color: '#24252b', roughness: 0.7 }),
            skin: standard({ color: '#c98f6c', roughness: 0.75 }),
            helmet: physical({ color: '#f4efe6', roughness: 0.22, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05 }),
            helmetStripe: physical({ color: '#d8643f', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 }),
            visor: physical({ color: '#121c24', roughness: 0.04, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.02 }),
            backpack: standard({ color: '#b5683f', roughness: 0.8 })
        }
    }

    mesh(geometry, material, parent = this.chassis, { shadow = true } = {})
    {
        const mesh = new THREE.Mesh(geometry, material)
        mesh.castShadow = shadow
        mesh.receiveShadow = true
        parent.add(mesh)
        return mesh
    }

    rounded(size, radius, position, material, parent = this.chassis, segments = 3)
    {
        const mesh = this.mesh(new RoundedBoxGeometry(size[0], size[1], size[2], segments, radius), material, parent)
        mesh.position.set(...position)
        return mesh
    }

    tube(start, end, radius, material, parent = this.chassis, radial = 10)
    {
        const a = new THREE.Vector3(...start)
        const b = new THREE.Vector3(...end)
        const direction = b.clone().sub(a)
        const mesh = this.mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), radial), material, parent)
        mesh.position.copy(a).add(b).multiplyScalar(0.5)
        mesh.quaternion.setFromUnitVectors(UP, direction.normalize())
        return mesh
    }

    /** Chassis-local y for a height above the road. */
    road(height)
    {
        return height - this.rideHeight
    }

    setBody()
    {
        const m = this.materials
        const r = (h) => this.road(h)

        // Floorboard with rubber mat strips
        this.rounded([0.98, 0.06, 0.4], 0.025, [0.06, r(0.36), 0], m.paintCream)
        for(let i = 0; i < 5; i++)
            this.rounded([0.82, 0.012, 0.03], 0.005, [0.06, r(0.395), -0.14 + i * 0.07], m.rubber)

        // Rear body: a smooth, bulbous cowl made from a stretched sphere
        const cowl = this.mesh(new THREE.SphereGeometry(1, 32, 20), m.paint)
        cowl.position.set(-0.66, r(0.6), 0)
        cowl.scale.set(0.56, 0.3, 0.26)
        const cowlBelly = this.mesh(new THREE.SphereGeometry(1, 24, 14), m.paint)
        cowlBelly.position.set(-0.5, r(0.47), 0)
        cowlBelly.scale.set(0.34, 0.16, 0.22)
        // Side panel seam and vent
        for(const z of [-1, 1])
        {
            const seam = this.mesh(new THREE.TorusGeometry(0.22, 0.008, 6, 32, Math.PI * 1.1), m.darkMetal, this.chassis, { shadow: false })
            seam.position.set(-0.72, r(0.58), z * 0.258)
            seam.rotation.z = Math.PI * 0.95
            for(let v = 0; v < 4; v++)
                this.rounded([0.1, 0.012, 0.01], 0.004, [-0.86 + v * 0.0, r(0.52) + v * 0.03, z * 0.262], m.darkMetal)
        }

        // Seat: rounded leather with a contrast welt
        this.rounded([0.74, 0.11, 0.33], 0.05, [-0.62, r(0.95), 0], m.seat, this.chassis, 4)
        this.rounded([0.76, 0.02, 0.34], 0.01, [-0.62, r(0.9), 0], m.plastic)
        // Rear rack
        this.tube([-0.98, r(0.97), -0.13], [-1.18, r(0.97), -0.13], 0.014, m.chrome)
        this.tube([-0.98, r(0.97), 0.13], [-1.18, r(0.97), 0.13], 0.014, m.chrome)
        this.tube([-1.18, r(0.97), -0.13], [-1.18, r(0.97), 0.13], 0.014, m.chrome)
        this.tube([-1.08, r(0.97), -0.13], [-1.08, r(0.97), 0.13], 0.01, m.chrome)

        // Tail lamp, indicators and plate
        const tail = this.rounded([0.05, 0.07, 0.2], 0.02, [-1.205, r(0.72), 0], m.tail)
        tail.castShadow = false
        this.tailLamp = tail
        this.rearIndicators = []
        for(const z of [-1, 1])
        {
            const indicator = this.mesh(new THREE.SphereGeometry(0.03, 12, 8), m.indicator.clone(), this.chassis, { shadow: false })
            indicator.position.set(-1.17, r(0.72), z * 0.17)
            indicator.scale.set(1, 0.8, 1.3)
            indicator.userData.side = z
            this.rearIndicators.push(indicator)
        }
        this.rounded([0.02, 0.12, 0.2], 0.008, [-1.18, r(0.55), 0], m.plate)

        // Exhaust: chrome heat shield and a dark tip
        const exhaust = this.mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.5, 14), m.chrome)
        exhaust.rotation.z = Math.PI / 2 - 0.12
        exhaust.position.set(-0.82, r(0.3), 0.2)
        const tip = this.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 12), m.darkMetal)
        tip.rotation.z = Math.PI / 2 - 0.12
        tip.position.set(-1.09, r(0.33), 0.2)

        // Rear shock absorber (animated) on the left side
        this.rearShock = this.tube([-0.62, r(0.62), -0.17], [-0.86, r(0.36), -0.17], 0.022, m.caliper)
        this.rearShockSpring = this.mesh(new THREE.TorusKnotGeometry(0.034, 0.006, 48, 5, 7, 1), m.chrome, this.chassis, { shadow: false })
        this.rearShockSpring.position.set(-0.74, r(0.49), -0.17)
        this.rearShockSpring.rotation.z = 0.83
        this.rearShockSpring.scale.set(1, 1, 3.3)

        // Engine block peeking under the cowl
        this.rounded([0.36, 0.16, 0.18], 0.04, [-0.74, r(0.37), -0.04], m.darkMetal)

        // Kickstand (folded)
        this.tube([-0.3, r(0.32), 0.15], [-0.6, r(0.26), 0.17], 0.012, m.darkMetal)
    }

    setSteering()
    {
        const m = this.materials
        const r = (h) => this.road(h)

        // The whole front end pivots about a raked steering axis
        this.steerPivot = new THREE.Group()
        this.steerPivot.position.set(0.62, r(0.98), 0)
        this.steerPivot.rotation.z = -0.32
        this.chassis.add(this.steerPivot)
        this.steer = new THREE.Group()
        this.steerPivot.add(this.steer)

        // Leg shield: a curved partial cylinder in body paint
        const shield = this.mesh(new THREE.CylinderGeometry(0.27, 0.22, 0.66, 28, 1, true, Math.PI * 0.62, Math.PI * 0.76), m.paint)
        shield.material = m.paint
        shield.material.side = THREE.DoubleSide
        shield.position.set(-0.02, -0.33, 0)
        shield.rotation.z = 0.32
        // Keep the shield fixed with the body rather than turning with the bars
        this.chassis.attach(shield)
        const shieldBack = this.mesh(new THREE.CylinderGeometry(0.255, 0.21, 0.64, 24, 1, true, Math.PI * 0.62, Math.PI * 0.76), m.paintCream, this.chassis, { shadow: false })
        shieldBack.material = m.paintCream.clone()
        shieldBack.material.side = THREE.BackSide
        shieldBack.position.copy(shield.position)
        shieldBack.quaternion.copy(shield.quaternion)

        // Headset with headlight
        this.rounded([0.26, 0.14, 0.3], 0.06, [0.0, 0.0, 0], m.paint, this.steer)
        const bezel = this.mesh(new THREE.TorusGeometry(0.075, 0.016, 10, 28), m.chrome, this.steer)
        bezel.position.set(0.13, 0.0, 0)
        bezel.rotation.y = Math.PI / 2
        const lens = this.mesh(new THREE.CircleGeometry(0.072, 28), m.headlight, this.steer, { shadow: false })
        lens.position.set(0.132, 0, 0)
        lens.rotation.y = Math.PI / 2
        this.headlightLens = lens

        // Handlebars, grips, levers, mirrors and front indicators
        this.tube([0.0, 0.06, -0.36], [0.0, 0.06, 0.36], 0.018, m.chrome, this.steer)
        this.grips = []
        this.frontIndicators = []
        for(const z of [-1, 1])
        {
            const grip = this.mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.12, 12), m.rubber, this.steer)
            grip.rotation.x = Math.PI / 2
            grip.position.set(0, 0.06, z * 0.3)
            this.grips.push(grip)
            this.tube([0.03, 0.08, z * 0.2], [0.1, 0.05, z * 0.32], 0.007, m.darkMetal, this.steer)
            this.tube([-0.01, 0.08, z * 0.2], [-0.07, 0.3, z * 0.26], 0.008, m.chrome, this.steer)
            const mirror = this.mesh(new THREE.SphereGeometry(0.055, 16, 10), m.chrome, this.steer)
            mirror.position.set(-0.07, 0.32, z * 0.27)
            mirror.scale.set(0.45, 0.75, 1.1)
            const indicator = this.mesh(new THREE.SphereGeometry(0.028, 12, 8), m.indicator.clone(), this.steer, { shadow: false })
            indicator.position.set(0.07, 0.02, z * 0.17)
            indicator.scale.set(1.2, 0.8, 1)
            indicator.userData.side = z
            this.frontIndicators.push(indicator)
        }

        // Steering column and fork down to the front axle
        const axle = new THREE.Vector3(0.88, r(this.settings.radius), 0)
        this.steerPivot.updateMatrixWorld(true)
        this.chassis.updateMatrixWorld(true)
        const axleLocal = this.steer.worldToLocal(this.chassis.localToWorld(axle.clone()))
        this.frontAxleLocal = axleLocal
        this.tube([0, -0.06, 0], [axleLocal.x * 0.55, axleLocal.y * 0.55, 0], 0.028, m.darkMetal, this.steer)
        this.forkLegs = []
        for(const z of [-1, 1])
        {
            const leg = this.tube([axleLocal.x * 0.5, axleLocal.y * 0.5, z * 0.075], [axleLocal.x, axleLocal.y, z * 0.075], 0.022, m.chrome, this.steer)
            this.forkLegs.push(leg)
        }
        // Front fender: an arc over the wheel, painted
        const fender = this.mesh(new THREE.TorusGeometry(this.settings.radius + 0.06, 0.07, 10, 28, Math.PI * 0.72), m.paint, this.steer)
        fender.position.copy(axleLocal)
        fender.rotation.z = Math.PI * 0.24 + 0.32
        fender.scale.set(1, 1, 1.25)
        this.frontFender = fender

        this.frontHolder = new THREE.Group()
        this.frontHolder.position.copy(axleLocal)
        this.steer.add(this.frontHolder)
    }

    buildWheel(front)
    {
        const m = this.materials
        const { radius, width } = this.settings
        const spinner = new THREE.Group()

        // Tyre: a fat torus with a slightly squared profile
        const tyre = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.075, 0.075, 14, 40), m.rubber)
        tyre.scale.set(1, 1, width / 0.15)
        tyre.castShadow = true
        spinner.add(tyre)
        // Tread blocks
        const tread = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.02, width * 0.72), m.tread, 28)
        const dummy = new THREE.Object3D()
        for(let i = 0; i < 28; i++)
        {
            const angle = i / 28 * Math.PI * 2
            dummy.position.set(Math.cos(angle) * (radius - 0.002), Math.sin(angle) * (radius - 0.002), 0)
            dummy.rotation.set(0, 0, angle)
            dummy.updateMatrix()
            tread.setMatrixAt(i, dummy.matrix)
        }
        tread.instanceMatrix.needsUpdate = true
        spinner.add(tread)

        // Rim and five spokes
        const rimGeometry = new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width * 0.7, 28, 1, true)
        rimGeometry.rotateX(Math.PI / 2)
        const rim = new THREE.Mesh(rimGeometry, m.chrome)
        rim.material.side = THREE.DoubleSide
        spinner.add(rim)
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, width * 0.9, 16).rotateX(Math.PI / 2), m.darkMetal)
        spinner.add(hub)
        for(let i = 0; i < 5; i++)
        {
            const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.56, 0.03, 0.035), m.chrome)
            const angle = i / 5 * Math.PI * 2
            spoke.position.set(Math.cos(angle) * radius * 0.3, Math.sin(angle) * radius * 0.3, 0)
            spoke.rotation.z = angle
            spinner.add(spoke)
        }
        // Disc brake on the front, a drum cover on the back
        if(front)
        {
            const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, 0.008, 28).rotateX(Math.PI / 2), m.disc)
            disc.position.z = -width * 0.42
            spinner.add(disc)
        }
        else
        {
            const drum = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.38, radius * 0.38, 0.05, 20).rotateX(Math.PI / 2), m.darkMetal)
            drum.position.z = width * 0.4
            spinner.add(drum)
        }
        return spinner
    }

    setWheels()
    {
        const { radius } = this.settings
        this.wheels = []

        // The controller keeps four raycast wheels for stability; the scooter
        // shows the two centreline ones.
        for(const index of [0, 2])
        {
            const front = index === 0
            const physical = this.game.physicsVehicle.wheels.items[index]
            const holder = front ? this.frontHolder : new THREE.Group()
            const spinner = this.buildWheel(front)
            holder.add(spinner)
            if(!front)
            {
                holder.position.set(physical.basePosition.x, this.road(radius), 0)
                this.chassis.add(holder)
            }
            else
            {
                const caliper = this.rounded([0.07, 0.09, 0.04], 0.015, [0.0, 0.12, -this.settings.width * 0.52], this.materials.caliper, holder)
                caliper.position.set(radius * 0.32, radius * 0.32, -this.settings.width * 0.52)
            }
            this.wheels.push({ holder, spinner, physical, front, rest: holder.position.clone() })
        }
    }

    // ------------------------------------------------------------------ rider

    limb(radiusTop, radiusBottom, material)
    {
        const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, 1, 12)
        geometry.translate(0, -0.5, 0)
        const mesh = this.mesh(geometry, material, this.rider)
        return mesh
    }

    joint(radius, material)
    {
        return this.mesh(new THREE.SphereGeometry(radius, 14, 10), material, this.rider)
    }

    setRider()
    {
        const m = this.materials
        const r = (h) => this.road(h)
        this.rider = new THREE.Group()
        this.rider.name = 'Rider'
        this.chassis.add(this.rider)

        this.riderRig = {
            hip: new THREE.Vector3(-0.56, r(1.07), 0),
            shoulderHeight: 0.52,
            hipWidth: 0.11,
            shoulderWidth: 0.19
        }

        // Pelvis and torso (the torso group leans and breathes)
        this.pelvis = this.rounded([0.26, 0.17, 0.3], 0.07, [this.riderRig.hip.x, this.riderRig.hip.y, 0], m.jeans, this.rider)
        this.torso = new THREE.Group()
        this.torso.position.copy(this.riderRig.hip)
        this.torso.rotation.z = -0.2
        this.rider.add(this.torso)
        const chest = this.mesh(new THREE.CapsuleGeometry(0.15, 0.3, 6, 14), m.jacket, this.torso)
        chest.position.set(0, 0.29, 0)
        chest.scale.set(0.95, 1, 1.18)
        const zipper = this.mesh(new THREE.BoxGeometry(0.01, 0.34, 0.016), m.jacketTrim, this.torso, { shadow: false })
        zipper.position.set(0.148, 0.29, 0)
        const collar = this.mesh(new THREE.TorusGeometry(0.085, 0.028, 8, 20), m.jacket, this.torso)
        collar.position.set(0, 0.53, 0)
        collar.rotation.x = Math.PI / 2
        const backpack = this.rounded([0.13, 0.3, 0.26], 0.05, [-0.19, 0.33, 0], m.backpack, this.torso)
        backpack.rotation.z = 0.05
        this.rounded([0.02, 0.2, 0.05], 0.01, [-0.258, 0.33, 0], m.jacketTrim, this.torso)

        // Head: neck, helmet shell with stripe, smoked visor
        this.head = new THREE.Group()
        this.head.position.set(0.02, 0.6, 0)
        this.torso.add(this.head)
        const neck = this.mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 10), m.skin, this.head)
        neck.position.y = 0.01
        const helmet = this.mesh(new THREE.SphereGeometry(0.15, 28, 20), m.helmet, this.head)
        helmet.position.set(0, 0.16, 0)
        helmet.scale.set(1.05, 1, 0.95)
        const stripe = this.mesh(new THREE.TorusGeometry(0.152, 0.018, 8, 36, Math.PI * 1.1), m.helmetStripe, this.head, { shadow: false })
        stripe.position.set(0, 0.16, 0)
        stripe.rotation.set(0, Math.PI / 2, Math.PI * 0.42)
        const visor = this.mesh(new THREE.SphereGeometry(0.153, 24, 14, -Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.34, Math.PI * 0.3), m.visor, this.head, { shadow: false })
        visor.position.set(0.004, 0.16, 0)
        visor.scale.set(1.06, 1, 0.97)
        const chin = this.mesh(new THREE.SphereGeometry(0.1, 16, 10, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.4), m.helmet, this.head)
        chin.position.set(0.06, 0.12, 0)

        // Limbs are posed every frame with IK
        this.arms = [-1, 1].map(z => ({
            z,
            upper: this.limb(0.052, 0.045, m.jacket),
            lower: this.limb(0.045, 0.038, m.jacket),
            elbow: this.joint(0.047, m.jacket),
            hand: this.rounded([0.08, 0.05, 0.07], 0.022, [0, 0, 0], m.glove, this.rider)
        }))
        this.legs = [-1, 1].map(z => ({
            z,
            upper: this.limb(0.07, 0.058, m.jeans),
            lower: this.limb(0.056, 0.045, m.jeans),
            knee: this.joint(0.06, m.jeans),
            foot: this.rounded([0.22, 0.08, 0.1], 0.03, [0, 0, 0], m.shoe, this.rider),
            sole: this.rounded([0.23, 0.02, 0.105], 0.008, [0, 0, 0], m.sole, this.rider)
        }))

        this.tmp = {
            a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(),
            shoulder: new THREE.Vector3(), hip: new THREE.Vector3(), target: new THREE.Vector3(), pole: new THREE.Vector3(),
            matrix: new THREE.Matrix4(), q: new THREE.Quaternion()
        }
    }

    /** Analytic two-bone IK in chassis space. Returns the joint position. */
    solveTwoBone(root, target, lengthA, lengthB, pole, out)
    {
        const toTarget = this.tmp.c.copy(target).sub(root)
        let distance = toTarget.length()
        distance = clamp(distance, Math.abs(lengthA - lengthB) + 0.001, lengthA + lengthB - 0.001)
        toTarget.normalize()
        const a = (lengthA * lengthA - lengthB * lengthB + distance * distance) / (2 * distance)
        const h = Math.sqrt(Math.max(0, lengthA * lengthA - a * a))
        const bend = this.tmp.d.copy(pole).addScaledVector(toTarget, -pole.dot(toTarget)).normalize()
        return out.copy(root).addScaledVector(toTarget, a).addScaledVector(bend, h)
    }

    placeSegment(mesh, from, to)
    {
        const direction = this.tmp.a.copy(from).sub(to)
        const length = direction.length()
        mesh.position.copy(from)
        mesh.quaternion.setFromUnitVectors(UP, direction.normalize())
        mesh.scale.set(1, length, 1)
    }

    poseRider(delta)
    {
        const s = this.state
        const rig = this.riderRig

        // Torso: forward lean, a breath at rest, a slight lean into bends
        s.breathe += delta * (s.footDown > 0.5 ? 1.6 : 2.4)
        const breath = Math.sin(s.breathe) * 0.008 * (0.4 + s.footDown)
        this.torso.rotation.z = -0.22 - s.pitch * 0.6 + s.footDown * 0.06
        this.torso.rotation.x = -s.lean * 0.35
        this.torso.position.set(rig.hip.x, rig.hip.y + breath, 0)
        this.head.rotation.y = s.look * 0.55
        this.head.rotation.z = 0.18 + s.pitch * 0.4 - s.footDown * 0.06
        this.torso.updateMatrix()

        // Shoulders in chassis space
        const shoulderLocal = this.tmp.b
        this.steer.updateMatrixWorld(true)
        this.chassis.updateMatrixWorld(true)
        for(const arm of this.arms)
        {
            shoulderLocal.set(0.02, rig.shoulderHeight, arm.z * rig.shoulderWidth).applyMatrix4(this.torso.matrix)
            const shoulder = this.tmp.shoulder.copy(shoulderLocal)
            // Grip position, following the steering
            const grip = this.grips[arm.z < 0 ? 0 : 1]
            const target = this.tmp.target.setFromMatrixPosition(grip.matrixWorld)
            this.chassis.worldToLocal(target)
            const pole = this.tmp.pole.set(-0.3, -1, arm.z * 0.9).normalize()
            const elbow = this.solveTwoBone(shoulder, target, 0.3, 0.3, pole, new THREE.Vector3())
            this.placeSegment(arm.upper, shoulder, elbow)
            this.placeSegment(arm.lower, elbow, target)
            arm.elbow.position.copy(elbow)
            arm.hand.position.copy(target)
            arm.hand.position.x += 0.01
        }

        // Legs: feet on the floorboard, the left foot down when stopped
        for(const leg of this.legs)
        {
            const hip = this.tmp.hip.set(rig.hip.x + 0.04, rig.hip.y - 0.04, leg.z * rig.hipWidth)
            const ride = this.tmp.target.set(0.08, this.road(0.47), leg.z * 0.13)
            if(leg.z > 0 && s.footDown > 0)
            {
                const down = new THREE.Vector3(-0.12, this.road(0.06) + s.lean * 0.2, 0.42)
                ride.lerp(down, s.footDown)
            }
            const pole = this.tmp.pole.set(1, 0.4, leg.z * 0.25).normalize()
            const knee = this.solveTwoBone(hip, ride, 0.46, 0.44, pole, new THREE.Vector3())
            this.placeSegment(leg.upper, hip, knee)
            this.placeSegment(leg.lower, knee, ride)
            leg.knee.position.copy(knee)
            leg.foot.position.set(ride.x + 0.06, ride.y - 0.02, ride.z)
            leg.sole.position.set(ride.x + 0.06, ride.y - 0.065, ride.z)
        }
    }

    setContactShadow()
    {
        const size = 128
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        const ctx = canvas.getContext('2d')
        const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
        gradient.addColorStop(0, 'rgba(20,14,18,0.62)')
        gradient.addColorStop(0.55, 'rgba(20,14,18,0.28)')
        gradient.addColorStop(1, 'rgba(20,14,18,0)')
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, size, size)
        const texture = new THREE.CanvasTexture(canvas)
        texture.colorSpace = THREE.SRGBColorSpace
        this.contactShadow = new THREE.Mesh(
            new THREE.PlaneGeometry(2.7, 0.95),
            new THREE.MeshBasicNodeMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false })
        )
        this.contactShadow.rotation.x = -Math.PI / 2
        this.contactShadow.renderOrder = 2
        this.contactShadow.name = 'ScooterContactShadow'
        this.game.scene.add(this.contactShadow)
    }

    /**
     * Pose the scooter on the road for the scroll journey.
     * `ride`: { position, yaw, curvature, speed, acceleration, distance,
     *           holding, stopSide, focus, progress, delta, reducedMotion }
     */
    applyRide(ride)
    {
        const s = this.state
        const delta = Math.min(ride.delta || 1 / 60, 1 / 20)
        const speed = ride.speed
        const absSpeed = Math.abs(speed)
        const { radius } = this.settings

        // Lean from real lateral acceleration: tan(lean) = v²·κ / g
        const lateral = speed * speed * ride.curvature
        const lean = ride.reducedMotion ? 0 : clamp(Math.atan2(lateral, 9.81) * 1.05, -0.4, 0.4)
        s.lean = damp(s.lean, lean, 4, delta)
        // Pitch: nose dips under braking, squats a touch when pulling away
        const pitch = ride.reducedMotion ? 0 : clamp(-ride.acceleration * 0.011, -0.05, 0.04)
        s.pitch = damp(s.pitch, pitch, 6, delta)
        // Steering follows curvature; at walking pace a little more lock
        const steer = clamp(Math.atan(1.76 * ride.curvature) * (1 + 1.5 / (1 + absSpeed)), -0.35, 0.35)
        s.steer = damp(s.steer, absSpeed < 0.05 ? s.steer * 0.98 : steer, 5, delta)

        // Suspension: braking compresses the fork, accelerating the rear
        const roadNoise = ride.reducedMotion ? 0 : (Math.sin(ride.distance * 2.7) * 0.6 + Math.sin(ride.distance * 6.1 + 1.3) * 0.4) * 0.006 * clamp(absSpeed / 8, 0, 1)
        s.frontCompress = damp(s.frontCompress, clamp(-ride.acceleration * 0.012, -0.02, 0.045) + roadNoise, 10, delta)
        s.rearCompress = damp(s.rearCompress, clamp(ride.acceleration * 0.01, -0.02, 0.035) + roadNoise * 0.8, 10, delta)
        s.bob = (s.frontCompress + s.rearCompress) * 0.5

        // Foot down after the scooter has been still for a moment
        s.stoppedFor = absSpeed < 0.25 ? s.stoppedFor + delta : 0
        s.footDown = damp(s.footDown, s.stoppedFor > 0.35 ? 1 : 0, absSpeed < 0.25 ? 3.2 : 9, delta)
        // Look toward the board being approached or read
        s.look = damp(s.look, ride.focus > 0.4 ? ride.stopSide * -0.9 * ride.focus : 0, 2.5, delta)

        // Lights
        s.brake = damp(s.brake, ride.acceleration < -0.6 || (ride.holding && s.footDown < 0.5) ? 1 : 0, 10, delta)
        this.materials.tail.emissiveIntensity = 0.5 + s.brake * 2.6
        s.headlight = damp(s.headlight, ride.progress > 0.66 ? 2.6 : 1.4, 1.5, delta)
        this.materials.headlight.emissiveIntensity = s.headlight
        const indicating = ride.focus > 0.08 && ride.focus < 0.98 && absSpeed > 0.2 && ride.stopSide !== 0
        s.blink += delta
        const on = indicating && Math.sin(s.blink * Math.PI * 3) > 0
        for(const lamp of [...this.frontIndicators, ...this.rearIndicators])
            lamp.material.emissiveIntensity = on && Math.sign(lamp.userData.side) === Math.sign(-ride.stopSide) ? 3.2 : 0

        // Place: the group sits on the road, the chassis rides on the suspension
        this.group.position.copy(ride.position)
        this.group.rotation.set(0, ride.yaw, 0)
        this.chassis.position.set(0, this.rideHeight - s.bob, 0)
        // Roll about the tyre contact line, pitch about the centre
        this.chassis.rotation.set(s.lean, 0, s.pitch)
        this.chassis.position.x = 0
        this.chassis.position.z = -Math.sin(s.lean) * this.rideHeight * 0.02
        this.group.visible = true

        this.steer.rotation.y = s.steer
        for(const wheel of this.wheels)
        {
            const compress = wheel.front ? s.frontCompress : s.rearCompress
            wheel.holder.position.copy(wheel.rest)
            wheel.holder.position.y += wheel.front ? compress * 0.6 : compress
            wheel.spinner.rotation.z = -ride.distance / radius
        }
        this.rearShockSpring.scale.z = 3.3 * (1 - s.rearCompress * 4)

        this.poseRider(delta)

        // Contact shadow stays flat on the road, under the wheels
        this.contactShadow.position.set(ride.position.x, ride.position.y + 0.012, ride.position.z)
        this.contactShadow.rotation.set(-Math.PI / 2, 0, ride.yaw)
        this.contactShadow.visible = true
    }

    update()
    {
        // During the journey ScrollTour drives applyRide(); this path is the
        // physics playground (#debug without a tour).
        if(this.game.view.scrollTour?.active)
            return

        const vehicle = this.game.physicsVehicle
        this.group.position.copy(vehicle.position)
        this.group.quaternion.copy(vehicle.quaternion)
        this.chassis.position.set(0, 0, 0)
        this.chassis.rotation.set(0, 0, 0)

        for(const wheel of this.wheels)
        {
            const { suspensionLength, steering, rotation } = wheel.physical
            if(wheel.front)
                this.steer.rotation.y = steering
            else
                wheel.holder.position.set(wheel.physical.basePosition.x, wheel.physical.basePosition.y - suspensionLength, 0)
            wheel.spinner.rotation.z = -rotation
        }
        this.state.stoppedFor = 0
        this.poseRider(this.game.ticker.delta)
        this.contactShadow.visible = false
    }
}
