import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

/**
 * BlockShooter — a voxel / Minecraft-style 3D open-field shooter.
 *
 * Controls:
 *   WASD / Arrows — move
 *   Mouse         — look
 *   Space         — jump
 *   Left click    — shoot (when gun equipped) / break block (no gun)
 *   Right click   — place block
 *   1 / 2 / 3     — switch gun (when owned)
 *   B             — switch to "block" (no gun) mode
 *   R             — reload
 *   Esc           — release mouse
 */

type GunKey = 'pistol' | 'shotgun' | 'rifle' | 'bazooka' | 'minigun' | 'bumper'

interface GunSpec {
  name: string
  damage: number
  fireRate: number // seconds between shots
  magazine: number
  reloadTime: number
  pellets: number
  spread: number // radians
  range: number
  color: number
  auto: boolean
  recoil: number
}

const GUNS: Record<GunKey, GunSpec> = {
  pistol: {
    name: 'Pistol',
    damage: 22,
    fireRate: 0.18,
    magazine: 24, // 2x
    reloadTime: 1.1,
    pellets: 1,
    spread: 0.01,
    range: 80,
    color: 0xc0c8d0,
    auto: false,
    recoil: 0.08,
  },
  shotgun: {
    name: 'Shotgun',
    damage: 14, // per pellet
    fireRate: 0.85,
    magazine: 12, // 2x
    reloadTime: 1.9,
    pellets: 7,
    spread: 0.13,
    range: 40,
    color: 0x8a5a2b,
    auto: false,
    recoil: 0.22,
  },
  rifle: {
    name: 'Rifle',
    damage: 18,
    fireRate: 0.11,
    magazine: 60, // 2x
    reloadTime: 2.2,
    pellets: 1,
    spread: 0.02,
    range: 140,
    color: 0x2e7d4f,
    auto: true,
    recoil: 0.05,
  },
  bazooka: {
    name: 'Bazooka',
    damage: 320, // MUCH bigger direct hit
    fireRate: 1.2,
    magazine: 2, // 2x
    reloadTime: 2.5,
    pellets: 1,
    spread: 0.003,
    range: 180,
    color: 0x3a5f0b,
    auto: false,
    recoil: 0.45,
  },
  minigun: {
    name: 'Minigun',
    damage: 9, // low per bullet, but fires fast
    fireRate: 0.05, // 20 rps
    magazine: 200,
    reloadTime: 4.2,
    pellets: 1,
    spread: 0.06,
    range: 110,
    color: 0x4a4a4a,
    auto: true,
    recoil: 0.03,
  },
  bumper: {
    name: 'Bumper',
    damage: 54, // 3x — still mainly a knockback gun
    fireRate: 0.7,
    magazine: 6,
    reloadTime: 1.8,
    pellets: 1,
    spread: 0.02,
    range: 120,
    color: 0xff69b4, // pink
    auto: false,
    recoil: 0.15,
  },
}

// Bumper shockwave config
const BUMPER = {
  grenadeSpeed: 24,
  pushRadius: 8.0,
  pushForce: 66, // 3x — launch enemies across the map
  damage: 54, // 3x
}

// Bazooka rocket — slow projectile with splash damage
const BAZOOKA = {
  rocketSpeed: 32,
  splashRadius: 8.5,
  splashDamage: 220, // huge splash
  blockBlastRadius: 5.0, // bigger crater
}

interface HudState {
  health: number
  blocks: number
  gun: GunKey | null
  ammo: Record<GunKey, number>
  reserves: Record<GunKey, number>
  owned: Record<GunKey, boolean>
  reloading: boolean
  kills: number
  wave: number
  message: string
  alive: boolean
}

interface Props {
  onExit: () => void
}

export default function BlockShooter({ onExit }: Props) {
  const mountRef = useRef<HTMLDivElement>(null)
  const [hud, setHud] = useState<HudState>({
    health: 100,
    blocks: 80,
    gun: null,
    ammo: { pistol: 0, shotgun: 0, rifle: 0, bazooka: 0, minigun: 0, bumper: 0 },
    reserves: { pistol: 0, shotgun: 0, rifle: 0, bazooka: 0, minigun: 0, bumper: 0 },
    owned: { pistol: false, shotgun: false, rifle: false, bazooka: false, minigun: false, bumper: false },
    reloading: false,
    kills: 0,
    wave: 1,
    message: 'Find the houses for guns. The glowing orange beacons mark the BAZOOKA!',
    alive: true,
  })
  const [locked, setLocked] = useState(false)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    // ---------- Renderer / Scene / Camera ----------
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap // faster than PCFSoft
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x87ceeb)
    scene.fog = new THREE.Fog(0x87ceeb, 90, 260)

    const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 500)
    camera.position.set(0, 2.6, 0)

    // ---------- Lighting ----------
    const ambient = new THREE.AmbientLight(0xbfd4ff, 0.55)
    scene.add(ambient)
    const hemi = new THREE.HemisphereLight(0xffffff, 0x443322, 0.35)
    scene.add(hemi)
    const sun = new THREE.DirectionalLight(0xfff2d1, 1.05)
    sun.position.set(60, 90, 30)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.camera.left = -60
    sun.shadow.camera.right = 60
    sun.shadow.camera.top = 60
    sun.shadow.camera.bottom = -60
    sun.shadow.camera.near = 0.5
    sun.shadow.camera.far = 200
    sun.shadow.bias = -0.0005
    scene.add(sun)

    // ---------- Voxel world (InstancedMesh per block type) ----------
    const BLOCK = 1
    const WORLD_SIZE = 72 // half-size — bigger map for mountains
    const HEIGHT_MAX = 22 // taller for peaks

    const blockKey = (x: number, y: number, z: number) => `${x},${y},${z}`
    function parseKey(k: string): [number, number, number] {
      const [a, b, c] = k.split(',')
      return [parseInt(a, 10), parseInt(b, 10), parseInt(c, 10)]
    }

    // Block types / palette
    const BLOCK_TYPES = {
      grass: { color: 0x66bb6a },
      dirt: { color: 0x8d6e63 },
      stone: { color: 0x9e9e9e },
      sand: { color: 0xf4e4a1 },
      wood: { color: 0x8d6e63 },
      log: { color: 0x5d4037 },
      leaves: { color: 0x2e7d32, transparent: true, opacity: 0.9 },
      plank: { color: 0xc49a6c },
      glass: { color: 0x9be7ff, transparent: true, opacity: 0.45 },
      stripe: { color: 0x424242 },
    } as const
    type BlockType = keyof typeof BLOCK_TYPES

    const geo = new THREE.BoxGeometry(BLOCK, BLOCK, BLOCK)
    const materials: Record<string, THREE.Material> = {}
    for (const [k, v] of Object.entries(BLOCK_TYPES)) {
      const any = v as { color: number; transparent?: boolean; opacity?: number }
      materials[k] = new THREE.MeshLambertMaterial({
        color: any.color,
        transparent: !!any.transparent,
        opacity: any.opacity ?? 1,
      })
    }

    const worldGroup = new THREE.Group()
    scene.add(worldGroup)

    interface TypeBucket {
      type: BlockType
      mesh: THREE.InstancedMesh
      capacity: number
      count: number
      keys: (string | null)[]
    }
    const buckets = new Map<BlockType, TypeBucket>()
    const blockIndex = new Map<string, { type: BlockType; index: number }>()
    const tmpMat = new THREE.Matrix4()
    const INITIAL_CAP = 2048

    function makeBucket(type: BlockType, capacity: number): TypeBucket {
      const mesh = new THREE.InstancedMesh(geo, materials[type], capacity)
      mesh.count = 0
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.type = type
      worldGroup.add(mesh)
      return { type, mesh, capacity, count: 0, keys: new Array(capacity).fill(null) }
    }

    function ensureBucket(type: BlockType): TypeBucket {
      let b = buckets.get(type)
      if (!b) {
        b = makeBucket(type, INITIAL_CAP)
        buckets.set(type, b)
      }
      return b
    }

    function growBucket(b: TypeBucket) {
      const newCap = b.capacity * 2
      const next = makeBucket(b.type, newCap)
      for (let i = 0; i < b.count; i++) {
        b.mesh.getMatrixAt(i, tmpMat)
        next.mesh.setMatrixAt(i, tmpMat)
        next.keys[i] = b.keys[i]
      }
      next.count = b.count
      next.mesh.count = b.count
      next.mesh.instanceMatrix.needsUpdate = true
      worldGroup.remove(b.mesh)
      b.mesh.dispose()
      buckets.set(b.type, next)
    }

    function addBlock(x: number, y: number, z: number, type: BlockType) {
      const key = blockKey(x, y, z)
      if (blockIndex.has(key)) return
      let b = ensureBucket(type)
      if (b.count >= b.capacity) {
        growBucket(b)
        b = buckets.get(type)!
      }
      const idx = b.count
      tmpMat.makeTranslation(x + 0.5, y + 0.5, z + 0.5)
      b.mesh.setMatrixAt(idx, tmpMat)
      b.mesh.instanceMatrix.needsUpdate = true
      b.keys[idx] = key
      b.count++
      b.mesh.count = b.count
      blockIndex.set(key, { type, index: idx })
    }

    function removeBlock(key: string) {
      const info = blockIndex.get(key)
      if (!info) return
      const b = buckets.get(info.type)!
      const index = info.index
      const lastIdx = b.count - 1
      if (index !== lastIdx) {
        b.mesh.getMatrixAt(lastIdx, tmpMat)
        b.mesh.setMatrixAt(index, tmpMat)
        const lastKey = b.keys[lastIdx]!
        b.keys[index] = lastKey
        const lastInfo = blockIndex.get(lastKey)!
        lastInfo.index = index
      }
      b.keys[lastIdx] = null
      b.count--
      b.mesh.count = b.count
      b.mesh.instanceMatrix.needsUpdate = true
      blockIndex.delete(key)
    }

    function getBlockTypeAt(x: number, y: number, z: number): BlockType | null {
      const info = blockIndex.get(blockKey(x, y, z))
      return info ? info.type : null
    }

    // Terrain generation with smooth sine heightmap + biomes
    function hash(x: number, z: number) {
      let h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453
      return h - Math.floor(h)
    }

    function heightAt(x: number, z: number) {
      const h1 = Math.sin(x * 0.08) * 1.2 + Math.cos(z * 0.07) * 1.2
      const h2 = Math.sin((x + z) * 0.03) * 2.0
      const h3 = hash(Math.floor(x / 4), Math.floor(z / 4)) * 1.6
      return Math.max(0, Math.floor(1 + h1 + h2 + h3))
    }

    // Carve a flat clear spawn plateau so the player isn't inside any block on start
    const SPAWN_RADIUS = 6
    const SPAWN_Y = 2
    for (let x = -WORLD_SIZE; x < WORLD_SIZE; x++) {
      for (let z = -WORLD_SIZE; z < WORLD_SIZE; z++) {
        const insideSpawn = Math.abs(x) <= SPAWN_RADIUS && Math.abs(z) <= SPAWN_RADIUS
        const h = insideSpawn ? SPAWN_Y : Math.min(heightAt(x, z), HEIGHT_MAX)
        // only expose the top few layers — skip hidden interior for perf
        for (let y = h; y >= Math.max(0, h - 2); y--) {
          const t: BlockType = y === h ? 'grass' : y > h - 2 ? 'dirt' : 'stone'
          addBlock(x, y, z, t)
        }
      }
    }

    // Trees
    function placeTree(cx: number, cz: number) {
      const base = heightAt(cx, cz) + 1
      const trunkH = 4 + Math.floor(hash(cx, cz) * 2)
      for (let i = 0; i < trunkH; i++) addBlock(cx, base + i, cz, 'log')
      const top = base + trunkH
      for (let dx = -2; dx <= 2; dx++)
        for (let dz = -2; dz <= 2; dz++)
          for (let dy = 0; dy <= 2; dy++) {
            const dist = Math.abs(dx) + Math.abs(dz) + dy
            if (dist <= 3 && !(dx === 0 && dz === 0 && dy < 2)) {
              if (hash(cx + dx, cz + dz + dy * 3) > 0.15)
                addBlock(cx + dx, top - 1 + dy, cz + dz, 'leaves')
            }
          }
    }
    for (let i = 0; i < 40; i++) {
      const x = Math.floor((hash(i, 7) - 0.5) * WORLD_SIZE * 1.8)
      const z = Math.floor((hash(i + 3, 11) - 0.5) * WORLD_SIZE * 1.8)
      if (Math.abs(x) < 8 && Math.abs(z) < 8) continue // keep spawn clear
      placeTree(x, z)
    }

    // Mountains — conical stone piles with "snowy" grass peaks
    function placeMountain(cx: number, cz: number, peakHeight: number, baseRadius: number) {
      const baseY = 1
      for (let y = 0; y < peakHeight; y++) {
        const t = y / peakHeight
        const radius = Math.max(1, Math.round(baseRadius * (1 - t * 0.95)))
        for (let dx = -radius; dx <= radius; dx++) {
          for (let dz = -radius; dz <= radius; dz++) {
            const dist = Math.sqrt(dx * dx + dz * dz)
            if (dist > radius + 0.4) continue
            // Mostly stone; peak gets snow-ish (use 'stone' lighter via 'sand')
            const type: BlockType = y > peakHeight - 3 ? 'sand' : 'stone'
            addBlock(cx + dx, baseY + y, cz + dz, type)
          }
        }
      }
    }
    for (let i = 0; i < 9; i++) {
      const mx = Math.floor((hash(i + 50, 7) - 0.5) * WORLD_SIZE * 1.7)
      const mz = Math.floor((hash(i + 60, 11) - 0.5) * WORLD_SIZE * 1.7)
      if (Math.abs(mx) < 22 && Math.abs(mz) < 22) continue // keep spawn/houses clear
      const h = 10 + Math.floor(hash(i + 70, 13) * 12) // 10..21 tall
      const r = 4 + Math.floor(hash(i + 80, 17) * 5) // 4..8 wide
      placeMountain(mx, mz, h, r)
    }

    // ---------- Houses (each contains one gun pickup) ----------
    interface Pickup {
      gun: GunKey
      mesh: THREE.Group
      position: THREE.Vector3
      taken: boolean
    }
    const pickups: Pickup[] = []

    function buildHouse(cx: number, cz: number, gun: GunKey) {
      const baseY = heightAt(cx, cz) + 1
      const w = 5,
        d = 5,
        h = 4
      // Floor: planks
      for (let x = cx - w; x <= cx + w; x++)
        for (let z = cz - d; z <= cz + d; z++) addBlock(x, baseY, z, 'plank')
      // Walls
      for (let y = baseY + 1; y < baseY + h; y++) {
        for (let x = cx - w; x <= cx + w; x++) {
          addBlock(x, y, cz - d, 'wood')
          addBlock(x, y, cz + d, 'wood')
        }
        for (let z = cz - d; z <= cz + d; z++) {
          addBlock(cx - w, y, z, 'wood')
          addBlock(cx + w, y, z, 'wood')
        }
      }
      // Window holes
      const winY = baseY + 2
      removeBlock(blockKey(cx, winY, cz - d))
      removeBlock(blockKey(cx + 1, winY, cz - d))
      removeBlock(blockKey(cx - 1, winY, cz - d))
      addBlock(cx, winY, cz - d, 'glass')
      addBlock(cx + 1, winY, cz - d, 'glass')
      addBlock(cx - 1, winY, cz - d, 'glass')
      removeBlock(blockKey(cx, winY, cz + d))
      addBlock(cx, winY, cz + d, 'glass')
      // Door
      removeBlock(blockKey(cx, baseY + 1, cz - d))
      removeBlock(blockKey(cx, baseY + 2, cz - d))
      // Roof (pitched-ish with stripes)
      for (let x = cx - w - 1; x <= cx + w + 1; x++)
        for (let z = cz - d - 1; z <= cz + d + 1; z++) addBlock(x, baseY + h, z, 'stripe')
      // Chimney
      for (let y = baseY + h; y < baseY + h + 2; y++)
        addBlock(cx + w - 1, y, cz + d - 1, 'stone')

      // Gun pickup floating inside
      const spec = GUNS[gun]
      const group = new THREE.Group()
      // simple gun model: body + barrel + grip
      const bodyMat = new THREE.MeshStandardMaterial({ color: spec.color, metalness: 0.6, roughness: 0.3 })
      const barrelMat = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.9, roughness: 0.2 })
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.25, 0.25), bodyMat)
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.12), barrelMat)
      barrel.position.set(0.6, 0, 0)
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.4, 0.18), barrelMat)
      grip.position.set(-0.15, -0.3, 0)
      group.add(body, barrel, grip)
      // scale per gun
      if (gun === 'shotgun') {
        body.scale.set(1.4, 1.1, 1.2)
        barrel.scale.set(1.2, 1.2, 1.4)
      } else if (gun === 'rifle') {
        body.scale.set(1.6, 1, 1)
        barrel.scale.set(1.8, 1, 1)
      }
      group.position.set(cx + 0.5, baseY + 1.5, cz + 0.5)
      group.castShadow = true
      scene.add(group)

      // small glowing podium
      const podium = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.2, 1.4),
        new THREE.MeshStandardMaterial({ color: 0xffeb3b, emissive: 0xffaa00, emissiveIntensity: 0.6 })
      )
      podium.position.set(cx + 0.5, baseY + 1.1, cz + 0.5)
      scene.add(podium)

      // (Per-house point lights removed for perf — podium already looks emissive)

      pickups.push({ gun, mesh: group, position: group.position.clone(), taken: false })
    }

    // Place 3 houses in a triangle around spawn
    buildHouse(18, 12, 'pistol')
    buildHouse(-20, 15, 'shotgun')
    buildHouse(5, -25, 'rifle')
    // bonus ammo crate houses
    buildHouse(28, -18, 'pistol')
    buildHouse(-25, -22, 'rifle')
    // Bazooka house — close to spawn with a tall pillar beacon so you can't miss it
    buildHouse(16, 18, 'bazooka')
    // Add a second one on the other side just in case
    buildHouse(-14, -16, 'bazooka')
    // Minigun house — blue beacon
    buildHouse(-22, 5, 'minigun')
    // Bumper house — pink beacon
    buildHouse(12, -20, 'bumper')
    // Beacon pillars: bright glowing columns rising high above each bazooka house
    function bazookaBeacon(cx: number, cz: number) {
      const baseY = heightAt(cx, cz) + 6
      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0xff8c00,
        emissive: 0xff6600,
        emissiveIntensity: 1.4,
      })
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 14, 0.6), beaconMat)
      pillar.position.set(cx + 0.5, baseY + 7, cz + 0.5)
      scene.add(pillar)
      // glow orb on top
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.9, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xff9900 })
      )
      orb.position.set(cx + 0.5, baseY + 15, cz + 0.5)
      scene.add(orb)
      // actual light so it's visible at night-ish / in shadow
      const l = new THREE.PointLight(0xff9900, 2.2, 40, 1.6)
      l.position.set(cx + 0.5, baseY + 15, cz + 0.5)
      scene.add(l)
    }
    bazookaBeacon(16, 18)
    bazookaBeacon(-14, -16)
    function beacon(cx: number, cz: number, color: number) {
      const baseY = heightAt(cx, cz) + 6
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 1.4,
      })
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 14, 0.6), mat)
      pillar.position.set(cx + 0.5, baseY + 7, cz + 0.5)
      scene.add(pillar)
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(0.9, 12, 10),
        new THREE.MeshBasicMaterial({ color })
      )
      orb.position.set(cx + 0.5, baseY + 15, cz + 0.5)
      scene.add(orb)
      const l = new THREE.PointLight(color, 2, 38, 1.6)
      l.position.set(cx + 0.5, baseY + 15, cz + 0.5)
      scene.add(l)
    }
    beacon(-22, 5, 0x40a0ff) // minigun beacon
    beacon(12, -20, 0xff69b4) // bumper beacon

    // ---------- Friendly Castle with 2 turrets ----------
    // Built on the plateau edge — 8×8 stone fort with battlements and two
    // auto-turrets on the front corners that help suppress enemies.
    function buildCastle(cx: number, cz: number) {
      const baseY = heightAt(cx, cz) + 1
      const w = 4,
        d = 4,
        wallH = 4
      // Floor (stone)
      for (let x = cx - w; x <= cx + w; x++) {
        for (let z = cz - d; z <= cz + d; z++) {
          addBlock(x, baseY, z, 'stone')
        }
      }
      // Walls (stone) with door opening on south side
      for (let y = baseY + 1; y < baseY + wallH; y++) {
        for (let x = cx - w; x <= cx + w; x++) {
          if (!(y <= baseY + 2 && x >= cx - 1 && x <= cx + 1)) {
            addBlock(x, y, cz - d, 'stone')
          }
          addBlock(x, y, cz + d, 'stone')
        }
        for (let z = cz - d + 1; z <= cz + d - 1; z++) {
          addBlock(cx - w, y, z, 'stone')
          addBlock(cx + w, y, z, 'stone')
        }
      }
      // Battlements (crenellations) on top — alternating blocks
      for (let x = cx - w; x <= cx + w; x += 2) {
        addBlock(x, baseY + wallH, cz - d, 'stone')
        addBlock(x, baseY + wallH, cz + d, 'stone')
      }
      for (let z = cz - d; z <= cz + d; z += 2) {
        addBlock(cx - w, baseY + wallH, z, 'stone')
        addBlock(cx + w, baseY + wallH, z, 'stone')
      }
      // Flags
      const flagMat = new THREE.MeshStandardMaterial({ color: 0x3366ff, emissive: 0x113388, emissiveIntensity: 0.5 })
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3, 0.1), new THREE.MeshStandardMaterial({ color: 0x5a4030 }))
      pole.position.set(cx + 0.5, baseY + wallH + 1.6, cz + 0.5)
      scene.add(pole)
      const flag = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 0.05), flagMat)
      flag.position.set(cx + 1.1, baseY + wallH + 2.2, cz + 0.5)
      scene.add(flag)

      // Two turrets on the front corners (toward -z = south)
      spawnTurret(cx - w + 0.5, baseY + wallH + 0.8, cz - d - 0.3)
      spawnTurret(cx + w + 0.5, baseY + wallH + 0.8, cz - d - 0.3)
    }

    // Turrets ---------------------------------------------------------------
    interface Turret {
      base: THREE.Group
      head: THREE.Group
      barrel: THREE.Mesh
      pos: THREE.Vector3
      range: number
      fireCooldown: number
      rate: number
      damage: number
      recoil: number
    }
    const turrets: Turret[] = []
    function spawnTurret(x: number, y: number, z: number) {
      const group = new THREE.Group()
      group.position.set(x, y, z)
      // Stone base
      const baseMat = new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.7 })
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.9), baseMat)
      base.position.y = 0
      group.add(base)
      // Rotating head
      const headGroup = new THREE.Group()
      headGroup.position.y = 0.45
      const headMat = new THREE.MeshStandardMaterial({ color: 0x333340, metalness: 0.7, roughness: 0.3 })
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.5), headMat)
      headGroup.add(head)
      const barrelMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.9 })
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1.0), barrelMat)
      barrel.position.set(0, 0.02, -0.5)
      headGroup.add(barrel)
      // small glowing eye on top
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0x44ddff })
      )
      eye.position.set(0, 0.3, -0.18)
      headGroup.add(eye)
      group.add(headGroup)
      group.castShadow = true
      scene.add(group)
      turrets.push({
        base: group,
        head: headGroup,
        barrel,
        pos: new THREE.Vector3(x, y + 0.45, z),
        range: 35,
        fireCooldown: Math.random() * 0.5,
        rate: 0.55, // fires every 0.55s
        damage: 6, // LOW damage — assists only
        recoil: 0,
      })
    }

    function updateTurrets(dt: number) {
      for (const t of turrets) {
        // Find the nearest live enemy within range
        let best: Enemy | null = null
        let bestDist = t.range
        for (const e of enemies) {
          if (!e.alive) continue
          const ec = e.group.position.clone()
          ec.y += 1.0
          const d = ec.distanceTo(t.pos)
          if (d < bestDist) {
            best = e
            bestDist = d
          }
        }
        if (best) {
          const ec = best.group.position.clone()
          ec.y += 1.0
          const to = ec.clone().sub(t.pos)
          // Aim head yaw + pitch
          const yaw = Math.atan2(to.x, to.z) + Math.PI
          const horiz = Math.sqrt(to.x * to.x + to.z * to.z)
          const pitch = Math.atan2(to.y, horiz)
          t.head.rotation.y = yaw
          t.head.rotation.x = -pitch
          t.fireCooldown -= dt
          if (t.fireCooldown <= 0) {
            t.fireCooldown = t.rate
            damageEnemy(best, t.damage, to.clone().normalize(), ec)
            tracer(t.pos.clone(), ec.clone(), 0x88ddff)
            t.recoil = 0.15
          }
        }
        // Barrel recoil
        t.recoil = Math.max(0, t.recoil - dt * 2)
        t.barrel.position.z = -0.5 + t.recoil * 0.3
      }
    }

    // Build the castle near spawn on the north side
    buildCastle(0, 20)

    // Ammo crates (just simple glowing cubes)
    interface AmmoCrate {
      gun: GunKey
      mesh: THREE.Mesh
      taken: boolean
    }
    const crates: AmmoCrate[] = []
    function spawnCrate(x: number, z: number, gun: GunKey) {
      const y = heightAt(x, z) + 1.3
      const mat = new THREE.MeshStandardMaterial({
        color: GUNS[gun].color,
        emissive: GUNS[gun].color,
        emissiveIntensity: 0.45,
      })
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), mat)
      m.position.set(x + 0.5, y, z + 0.5)
      scene.add(m)
      crates.push({ gun, mesh: m, taken: false })
    }
    for (let i = 0; i < 8; i++) {
      const gx = Math.floor((hash(i, 23) - 0.5) * 80)
      const gz = Math.floor((hash(i, 41) - 0.5) * 80)
      const g: GunKey = i % 3 === 0 ? 'pistol' : i % 3 === 1 ? 'shotgun' : 'rifle'
      spawnCrate(gx, gz, g)
    }

    // ---------- Enemy drops (health + ammo + gun) ----------
    type DropKind = 'health' | 'ammo' | 'gun'
    interface Drop {
      kind: DropKind
      gun?: GunKey
      amount: number // HP restored, or rounds given
      mesh: THREE.Group
      pos: THREE.Vector3
      life: number // auto-cleanup after some time
      taken: boolean
    }
    const drops: Drop[] = []

    function buildHealthDrop(): THREE.Group {
      const g = new THREE.Group()
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.55, 0.55),
        new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x551111, emissiveIntensity: 0.4 })
      )
      const crossMat = new THREE.MeshBasicMaterial({ color: 0xff2222 })
      const cV = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.55, 0.01), crossMat)
      const cH = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.15, 0.01), crossMat)
      cV.position.z = 0.29
      cH.position.z = 0.29
      const cV2 = cV.clone(); cV2.position.z = -0.29
      const cH2 = cH.clone(); cH2.position.z = -0.29
      g.add(body, cV, cH, cV2, cH2)
      return g
    }

    function buildAmmoDrop(color: number): THREE.Group {
      const g = new THREE.Group()
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.35, 0.5),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.5,
          metalness: 0.4,
          roughness: 0.4,
        })
      )
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.1, 0.36),
        new THREE.MeshStandardMaterial({ color: 0x222222 })
      )
      cap.position.y = 0.22
      g.add(body, cap)
      return g
    }

    function buildGunDrop(gun: GunKey): THREE.Group {
      // Small floating gun model on a glowing pedestal
      const g = new THREE.Group()
      const spec = GUNS[gun]
      const bodyMat = new THREE.MeshStandardMaterial({ color: spec.color, metalness: 0.6, roughness: 0.35 })
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.9, roughness: 0.2 })
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.18), bodyMat)
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.1), darkMat)
      barrel.position.x = 0.45
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.14), darkMat)
      grip.position.set(-0.1, -0.22, 0)
      g.add(body, barrel, grip)
      // glowing ring beneath to mark it
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.45, 0.06, 6, 16),
        new THREE.MeshBasicMaterial({ color: spec.color })
      )
      ring.position.y = -0.35
      ring.rotation.x = Math.PI / 2
      g.add(ring)
      return g
    }

    function spawnDrop(kind: DropKind, pos: THREE.Vector3, gun?: GunKey) {
      const y = Math.max(pos.y + 0.6, topSolidY(Math.floor(pos.x), Math.floor(pos.z)) + 1.4)
      const group =
        kind === 'health'
          ? buildHealthDrop()
          : kind === 'gun' && gun
          ? buildGunDrop(gun)
          : buildAmmoDrop(gun ? GUNS[gun].color : 0xffeb3b)
      group.position.set(pos.x, y, pos.z)
      scene.add(group)
      const drop: Drop = {
        kind,
        gun,
        amount: kind === 'health' ? 25 : gun ? GUNS[gun].magazine * 2 : 20,
        mesh: group,
        pos: group.position.clone(),
        life: kind === 'gun' ? 45 : 25, // guns persist a bit longer
        taken: false,
      }
      drops.push(drop)
    }

    // Pick a random drop for a kill
    function rollEnemyDrops(at: THREE.Vector3, rolls = 1, big = false) {
      for (let r = 0; r < rolls; r++) {
        const roll = Math.random()
        // Big enemies ALWAYS drop something; normals ~55% chance
        if (!big && roll > 0.55) continue
        const pick = Math.random()
        // 35% health, 50% ammo, 15% gun drop (bigger on giants)
        if (pick < 0.35) {
          spawnDrop('health', at.clone())
        } else if (pick < 0.85 || big) {
          // Ammo for a gun — prefer equipped, else random
          const pool: GunKey[] = []
          for (const g of ['pistol', 'shotgun', 'rifle', 'bazooka', 'minigun', 'bumper'] as GunKey[]) {
            if (stateRef.owned[g]) pool.push(g)
          }
          const gun = stateRef.gun && stateRef.owned[stateRef.gun]
            ? stateRef.gun
            : pool.length
            ? pool[Math.floor(Math.random() * pool.length)]
            : 'pistol'
          spawnDrop('ammo', at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 0, (Math.random() - 0.5) * 1.5)), gun)
        } else {
          // Weapon drop — pick a random unowned gun; if all owned, drop a random one
          const unowned: GunKey[] = []
          const all: GunKey[] = ['pistol', 'shotgun', 'rifle', 'bazooka', 'minigun', 'bumper']
          for (const g of all) if (!stateRef.owned[g]) unowned.push(g)
          const gun = unowned.length
            ? unowned[Math.floor(Math.random() * unowned.length)]
            : all[Math.floor(Math.random() * all.length)]
          spawnDrop('gun', at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 0, (Math.random() - 0.5) * 1.5)), gun)
        }
      }
    }

    // ---------- Player / controls ----------
    // Spawn plateau top is at y = SPAWN_Y + 1 (top of the grass block).
    // Player pos is the top of the capsule (camera height), so y = plateauTop + playerHeight.
    const player = {
      pos: new THREE.Vector3(0, SPAWN_Y + 1 + 1.7, 0),
      vel: new THREE.Vector3(),
      onGround: false,
      yaw: 0,
      pitch: 0,
      height: 1.7,
      radius: 0.3,
      health: 100,
      blocks: 80,
    }
    camera.position.copy(player.pos)

    const keys: Record<string, boolean> = {}
    const canvas = renderer.domElement
    canvas.tabIndex = 0
    canvas.style.outline = 'none'
    setTimeout(() => canvas.focus(), 50)

    const PREVENT_KEYS = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD',
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'Space', 'KeyR', 'KeyB',
      'ShiftLeft', 'ShiftRight',
    ])

    function onKeyDown(e: KeyboardEvent) {
      if (PREVENT_KEYS.has(e.code)) e.preventDefault()
      keys[e.code] = true
      // Fallback by key char (layout-agnostic safety net)
      if (e.key) keys[e.key.toLowerCase()] = true
      if (e.code === 'Digit1' && stateRef.owned.pistol) equip('pistol')
      if (e.code === 'Digit2' && stateRef.owned.shotgun) equip('shotgun')
      if (e.code === 'Digit3' && stateRef.owned.rifle) equip('rifle')
      if (e.code === 'Digit4' && stateRef.owned.bazooka) equip('bazooka')
      if (e.code === 'Digit5' && stateRef.owned.minigun) equip('minigun')
      if (e.code === 'Digit6' && stateRef.owned.bumper) equip('bumper')
      if (e.code === 'KeyB') equip(null)
      if (e.code === 'KeyR') startReload()
    }
    function onKeyUp(e: KeyboardEvent) {
      if (PREVENT_KEYS.has(e.code)) e.preventDefault()
      keys[e.code] = false
      if (e.key) keys[e.key.toLowerCase()] = false
    }
    function onBlur() {
      // Clear stuck keys if window loses focus
      for (const k in keys) keys[k] = false
    }
    // Attach in capture phase to beat any conflicting handlers
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)

    // Pointer lock
    let isLocked = false
    const MOUSE_SENS = 0.0066 // 3x the previous 0.0022
    function onMouseMove(e: MouseEvent) {
      if (!isLocked) return
      player.yaw -= e.movementX * MOUSE_SENS
      player.pitch -= e.movementY * MOUSE_SENS
      player.pitch = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, player.pitch))
    }
    document.addEventListener('mousemove', onMouseMove)

    function onLockChange() {
      isLocked = document.pointerLockElement === canvas
      setLocked(isLocked)
    }
    document.addEventListener('pointerlockchange', onLockChange)

    canvas.addEventListener('click', () => {
      if (!isLocked) canvas.requestPointerLock()
    })

    // ---------- Mutable state bag (shared with HUD closures) ----------
    const stateRef = {
      gun: null as GunKey | null,
      ammo: { pistol: 0, shotgun: 0, rifle: 0, bazooka: 0, minigun: 0, bumper: 0 } as Record<GunKey, number>,
      reserves: { pistol: 0, shotgun: 0, rifle: 0, bazooka: 0, minigun: 0, bumper: 0 } as Record<GunKey, number>,
      owned: { pistol: false, shotgun: false, rifle: false, bazooka: false, minigun: false, bumper: false } as Record<GunKey, boolean>,
      reloading: false,
      reloadTimer: 0,
      fireCooldown: 0,
      kills: 0,
      wave: 1,
      health: 100,
      blocks: 80,
      alive: true,
      message: '',
      messageT: 0,
      recoilK: 0,
      swingT: 0, // hammer swing animation 1 → 0
      swingHitApplied: false,
    }

    const HAMMER = {
      damage: 60,
      cooldown: 0.55,
      range: 2.8,
      coneCos: Math.cos(0.7), // ~40° half-angle
    }

    function flashMessage(m: string, dur = 2.2) {
      stateRef.message = m
      stateRef.messageT = dur
    }

    function pushHud() {
      setHud({
        health: Math.round(stateRef.health),
        blocks: stateRef.blocks,
        gun: stateRef.gun,
        ammo: { ...stateRef.ammo },
        reserves: { ...stateRef.reserves },
        owned: { ...stateRef.owned },
        reloading: stateRef.reloading,
        kills: stateRef.kills,
        wave: stateRef.wave,
        message: stateRef.messageT > 0 ? stateRef.message : '',
        alive: stateRef.alive,
      })
    }

    function equip(g: GunKey | null) {
      if (g && !stateRef.owned[g]) return
      stateRef.gun = g
      stateRef.reloading = false
      stateRef.reloadTimer = 0
      pushHud()
    }

    function startReload() {
      const g = stateRef.gun
      if (!g) return
      if (stateRef.reloading) return
      if (stateRef.ammo[g] >= GUNS[g].magazine) return
      if (stateRef.reserves[g] <= 0) return
      stateRef.reloading = true
      stateRef.reloadTimer = GUNS[g].reloadTime
      pushHud()
    }

    // ---------- View gun (first-person model) ----------
    const viewGun = new THREE.Group()
    camera.add(viewGun)
    scene.add(camera)

    function buildViewGun(g: GunKey | null) {
      while (viewGun.children.length) viewGun.remove(viewGun.children[0])
      if (!g) {
        // Hammer — default melee weapon
        const handleMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.85 })
        const headMat = new THREE.MeshStandardMaterial({
          color: 0x5a5a5a,
          metalness: 0.6,
          roughness: 0.35,
        })
        const hammerGroup = new THREE.Group()
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.65, 0.08), handleMat)
        handle.position.set(0, -0.25, 0)
        const headB = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.22, 0.22), headMat)
        headB.position.set(0, 0.1, 0)
        const peen = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.12, 0.12), headMat)
        peen.position.set(-0.22, 0.1, 0)
        hammerGroup.add(handle, headB, peen)
        hammerGroup.position.set(0.4, -0.4, -0.55)
        hammerGroup.rotation.set(-0.3, 0, -0.4)
        hammerGroup.name = 'hammer'
        viewGun.add(hammerGroup)
        return
      }
      const spec = GUNS[g]
      const bodyMat = new THREE.MeshStandardMaterial({ color: spec.color, metalness: 0.6, roughness: 0.35 })
      const barrelMat = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.9, roughness: 0.2 })
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.12, 0.55), bodyMat)
      body.position.set(0.35, -0.3, -0.6)
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.5), barrelMat)
      barrel.position.set(0.35, -0.3, -1.05)
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 0.11), barrelMat)
      grip.position.set(0.35, -0.48, -0.45)
      viewGun.add(body, barrel, grip)

      if (g === 'shotgun') {
        body.scale.set(1.2, 1.3, 1.2)
        barrel.scale.set(1.6, 1.6, 1.1)
      } else if (g === 'rifle') {
        body.scale.set(1.1, 1, 1.3)
        barrel.scale.set(1, 1, 1.5)
        const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.3), bodyMat)
        stock.position.set(0.35, -0.3, -0.25)
        viewGun.add(stock)
      } else if (g === 'minigun') {
        // Remove the default model pieces and build a chunky 6-barrel minigun
        viewGun.remove(body, barrel, grip)
        const chassisMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, metalness: 0.6, roughness: 0.35 })
        const barrelMat2 = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.85, roughness: 0.25 })
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.55), chassisMat)
        chassis.position.set(0.35, -0.3, -0.55)
        const barrelsGroup = new THREE.Group()
        barrelsGroup.position.set(0.35, -0.3, -1.05)
        barrelsGroup.name = 'miniBarrels'
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.7), barrelMat2)
          b.position.set(Math.cos(ang) * 0.12, Math.sin(ang) * 0.12, 0)
          barrelsGroup.add(b)
        }
        const gripM = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.14), barrelMat2)
        gripM.position.set(0.35, -0.5, -0.4)
        const ammoBox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.22), chassisMat)
        ammoBox.position.set(0.35, -0.48, -0.72)
        viewGun.add(chassis, barrelsGroup, gripM, ammoBox)
      } else if (g === 'bumper') {
        // Pink funnel gun — wide fat barrel with a ring nozzle
        viewGun.remove(body, barrel, grip)
        const pinkMat = new THREE.MeshStandardMaterial({ color: 0xff69b4, metalness: 0.4, roughness: 0.4 })
        const ringMat = new THREE.MeshStandardMaterial({ color: 0xffb6df, emissive: 0xff69b4, emissiveIntensity: 0.7 })
        const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.5), pinkMat)
        b1.position.set(0.35, -0.3, -0.55)
        const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.2), pinkMat)
        b2.position.set(0.35, -0.3, -0.95)
        const ring = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.48, 0.08), ringMat)
        ring.position.set(0.35, -0.3, -1.08)
        const gripP = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.14), pinkMat)
        gripP.position.set(0.35, -0.5, -0.4)
        viewGun.add(b1, b2, ring, gripP)
      } else if (g === 'bazooka') {
        // Replace slim body with a chunky tube
        viewGun.remove(body, barrel, grip)
        const tubeMat = new THREE.MeshStandardMaterial({ color: 0x3a5f0b, metalness: 0.5, roughness: 0.4 })
        const rimMat = new THREE.MeshStandardMaterial({ color: 0x1f1f1f, metalness: 0.9, roughness: 0.2 })
        const tube = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 1.3), tubeMat)
        tube.position.set(0.35, -0.25, -0.75)
        const frontRim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.1), rimMat)
        frontRim.position.set(0.35, -0.25, -1.35)
        const backRim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.38, 0.1), rimMat)
        backRim.position.set(0.35, -0.25, -0.16)
        const sight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.06), rimMat)
        sight.position.set(0.35, -0.05, -1.0)
        const gripB = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.12), rimMat)
        gripB.position.set(0.35, -0.48, -0.45)
        viewGun.add(tube, frontRim, backRim, sight, gripB)
      }
    }
    buildViewGun(null)

    // muzzle flash
    const flash = new THREE.PointLight(0xffee88, 0, 7, 2)
    camera.add(flash)
    flash.position.set(0.35, -0.3, -1.3)

    // ---------- Blood particles ----------
    interface Blood {
      mesh: THREE.Mesh
      vel: THREE.Vector3
      life: number
      maxLife: number
    }
    const bloods: Blood[] = []
    const bloodGeo = new THREE.SphereGeometry(0.09, 5, 4)
    const bloodMat = new THREE.MeshBasicMaterial({ color: 0xaa0a0a })
    const bloodMatDark = new THREE.MeshBasicMaterial({ color: 0x660505 })

    function spawnBlood(pos: THREE.Vector3, dir: THREE.Vector3, count = 10, speed = 3.5) {
      for (let i = 0; i < count; i++) {
        const mat = Math.random() < 0.5 ? bloodMat : bloodMatDark
        const m = new THREE.Mesh(bloodGeo, mat)
        m.position.copy(pos)
        const v = dir.clone().multiplyScalar(speed * (0.6 + Math.random() * 0.8))
        v.x += (Math.random() - 0.5) * 4
        v.y += Math.random() * 3 + 1
        v.z += (Math.random() - 0.5) * 4
        scene.add(m)
        bloods.push({ mesh: m, vel: v, life: 1.4, maxLife: 1.4 })
      }
    }

    // Persistent blood splats left on the ground
    const splats: THREE.Mesh[] = []
    const splatGeo = new THREE.CircleGeometry(0.5, 10)
    function spawnSplat(pos: THREE.Vector3) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x880000,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
      })
      const m = new THREE.Mesh(splatGeo, mat)
      m.rotation.x = -Math.PI / 2
      m.position.copy(pos)
      m.position.y += 0.02
      m.scale.set(0.5 + Math.random(), 0.5 + Math.random(), 1)
      scene.add(m)
      splats.push(m)
      // cap to 40 for perf
      if (splats.length > 40) {
        const old = splats.shift()!
        scene.remove(old)
        ;(old.material as THREE.Material).dispose()
      }
    }

    // ---------- Detached limbs (falling gore) ----------
    interface FallingPart {
      mesh: THREE.Mesh
      vel: THREE.Vector3
      angVel: THREE.Vector3
      life: number
    }
    const fallingParts: FallingPart[] = []

    // ---------- Enemies ----------
    interface Enemy {
      group: THREE.Group
      pos: THREE.Vector3
      vel: THREE.Vector3
      health: number
      maxHealth: number
      speed: number
      attackCooldown: number
      alive: boolean
      // per-enemy materials for flash effect
      mats: THREE.MeshStandardMaterial[]
      flashT: number
      // removable limbs
      limbs: { mesh: THREE.Mesh; key: string }[]
      hasHead: boolean
      melee: boolean // melee-only: never shoots, rushes and bites
      big: boolean // giant brute variant
    }
    const enemies: Enemy[] = []

    function buildEnemy(melee: boolean, big = false): Enemy {
      const group = new THREE.Group()
      // Melee variants look uglier — green/black with red accents
      const bodyColor = melee ? 0x2a4020 : 0x4a1e1e
      const headColor = melee ? 0x556b2f : 0x8a1e1e
      const limbColor = melee ? 0x1a2810 : 0x2a0e0e
      const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.8 })
      const headMat = new THREE.MeshStandardMaterial({
        color: headColor,
        roughness: 0.7,
        emissive: melee ? 0x221100 : 0x330000,
      })
      const limbMat = new THREE.MeshStandardMaterial({ color: limbColor })
      const mats = [bodyMat, headMat, limbMat]
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, 0.4), bodyMat)
      torso.position.y = 0.9
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), headMat)
      head.position.y = 1.7
      // glowing eyes
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2222 })
      const eL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), eyeMat)
      const eR = eL.clone()
      eL.position.set(-0.12, 1.7, 0.26)
      eR.position.set(0.12, 1.7, 0.26)
      head.add(eL, eR)
      eL.position.set(-0.12, 0, 0.26)
      eR.position.set(0.12, 0, 0.26)
      const armL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.8, 0.2), limbMat)
      armL.position.set(-0.45, 0.9, 0)
      const armR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.8, 0.2), limbMat)
      armR.position.set(0.45, 0.9, 0)
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.8, 0.25), limbMat)
      legL.position.set(-0.2, 0.2, 0)
      const legR = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.8, 0.25), limbMat)
      legR.position.set(0.2, 0.2, 0)
      group.add(torso, head, armL, armR, legL, legR)
      group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          ;(o as THREE.Mesh).castShadow = true
        }
      })
      group.userData.armL = armL
      group.userData.armR = armR
      group.userData.legL = legL
      group.userData.legR = legR
      if (big) {
        group.scale.set(3.5, 3.5, 3.5)
      }
      // 0.75 LESS health across the board (0.25x of previous)
      const baseHp = Math.round((melee ? 45 : 60) * 0.25)
      const bigHp = Math.round(480 * 0.25)
      return {
        group,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        health: big ? bigHp : baseHp,
        maxHealth: big ? bigHp : baseHp,
        // Big ones are slow and heavy; melee variants sprint
        speed: big ? 2.0 : melee ? 3.8 + Math.random() * 0.9 : 2.3 + Math.random() * 0.8,
        attackCooldown: 0,
        alive: true,
        mats,
        flashT: 0,
        limbs: [
          { mesh: armL, key: 'armL' },
          { mesh: armR, key: 'armR' },
          { mesh: head, key: 'head' },
        ],
        hasHead: true,
        melee,
        big,
      }
    }

    // Damage an enemy: flash, blood, maybe limb pop, kill gore
    function damageEnemy(e: Enemy, amount: number, hitDir: THREE.Vector3, hitPos: THREE.Vector3) {
      if (!e.alive) return
      e.health -= amount
      e.flashT = 0.18
      spawnBlood(hitPos, hitDir, Math.min(4 + Math.floor(amount * 0.4), 14))
      // chance to pop a limb — higher at low HP and high damage
      const hpFrac = e.health / e.maxHealth
      const popChance = (amount / 80) + (1 - hpFrac) * 0.35
      if (e.limbs.length > 0 && Math.random() < popChance) {
        detachLimb(e, hitDir)
      }
      if (e.health <= 0) {
        e.alive = false
        const bodyCentre = e.group.position.clone()
        bodyCentre.y += 1.0
        spawnBlood(bodyCentre, hitDir, 22, 5)
        spawnSplat(new THREE.Vector3(e.pos.x, e.pos.y - 0.05, e.pos.z))
        // fling all remaining limbs off
        while (e.limbs.length) {
          const dir = hitDir
            .clone()
            .add(new THREE.Vector3((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2))
            .normalize()
          detachLimb(e, dir)
        }
        scene.remove(e.group)
        stateRef.kills++
        stateRef.blocks += 2
        // Drops: higher chance on big enemies, guaranteed at least one
        rollEnemyDrops(e.pos.clone(), e.big ? 3 : 1, e.big)
        pushHud()
      }
    }

    function detachLimb(e: Enemy, dir: THREE.Vector3) {
      if (e.limbs.length === 0) return
      const idx = Math.floor(Math.random() * e.limbs.length)
      const limb = e.limbs.splice(idx, 1)[0]
      if (limb.key === 'head') e.hasHead = false
      if (limb.key === 'armL') (e.group.userData.armL as THREE.Mesh | undefined) && delete e.group.userData.armL
      if (limb.key === 'armR') (e.group.userData.armR as THREE.Mesh | undefined) && delete e.group.userData.armR
      const worldPos = new THREE.Vector3()
      limb.mesh.getWorldPosition(worldPos)
      const worldQuat = new THREE.Quaternion()
      limb.mesh.getWorldQuaternion(worldQuat)
      e.group.remove(limb.mesh)
      limb.mesh.position.copy(worldPos)
      limb.mesh.quaternion.copy(worldQuat)
      scene.add(limb.mesh)
      const fling = dir.clone().multiplyScalar(4).add(new THREE.Vector3(0, 5 + Math.random() * 2, 0))
      fallingParts.push({
        mesh: limb.mesh,
        vel: fling,
        angVel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
        life: 10,
      })
      spawnBlood(worldPos, dir, 14, 4)
    }

    function spawnEnemy() {
      // ~55% melee-only, 45% ranged
      const melee = Math.random() < 0.55
      // Giants can appear from wave 2, rising chance each wave
      const big = stateRef.wave >= 2 && Math.random() < Math.min(0.4, 0.1 + stateRef.wave * 0.05)
      const e = buildEnemy(big ? true : melee, big)
      const angle = Math.random() * Math.PI * 2
      const dist = 30 + Math.random() * 20
      const x = Math.cos(angle) * dist
      const z = Math.sin(angle) * dist
      const y = heightAt(Math.floor(x), Math.floor(z)) + 1
      e.pos.set(x, y, z)
      e.group.position.copy(e.pos)
      scene.add(e.group)
      enemies.push(e)
    }

    function spawnWave(n: number) {
      stateRef.wave = n
      const count = 3 + n
      for (let i = 0; i < count; i++) spawnEnemy()
      flashMessage(`Wave ${n} — ${count} enemies!`, 2.5)
    }
    spawnWave(1)

    // ---------- Bullets / tracers ----------
    interface Tracer {
      line: THREE.Line
      life: number
    }
    const tracers: Tracer[] = []

    function tracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xfff0aa) {
      const g = new THREE.BufferGeometry().setFromPoints([from, to])
      const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 })
      const l = new THREE.Line(g, m)
      scene.add(l)
      tracers.push({ line: l, life: 0.1 })
    }

    // Enemy projectiles (slow glowing orbs so you can dodge)
    interface Projectile {
      mesh: THREE.Mesh
      vel: THREE.Vector3
      life: number
    }
    const projectiles: Projectile[] = []
    function enemyShoot(from: THREE.Vector3, toward: THREE.Vector3) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff4444 })
      )
      m.position.copy(from)
      const v = toward.clone().sub(from).normalize().multiplyScalar(22)
      scene.add(m)
      projectiles.push({ mesh: m, vel: v, life: 3 })
    }

    // ---------- Rockets ----------
    interface Rocket {
      mesh: THREE.Mesh
      vel: THREE.Vector3
      life: number
      dir: THREE.Vector3
      lastTrail: number
    }
    const rockets: Rocket[] = []

    function spawnRocket(from: THREE.Vector3, dir: THREE.Vector3) {
      const group = new THREE.Group()
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2f3d0f, metalness: 0.4, roughness: 0.5 })
      const tipMat = new THREE.MeshStandardMaterial({ color: 0xff5722, emissive: 0xff4400, emissiveIntensity: 0.7 })
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.6), bodyMat)
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.18), tipMat)
      tip.position.z = -0.4
      const fin1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.18), bodyMat)
      fin1.position.set(0, 0.14, 0.22)
      const fin2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.18), bodyMat)
      fin2.position.set(0, 0, 0.22)
      group.add(body, tip, fin1, fin2)
      group.position.copy(from)
      // orient toward dir
      const yaw = Math.atan2(dir.x, dir.z)
      const pitch = Math.asin(-dir.y)
      group.rotation.set(pitch, yaw + Math.PI, 0, 'YXZ')
      scene.add(group)
      rockets.push({
        mesh: group as unknown as THREE.Mesh,
        vel: dir.clone().multiplyScalar(BAZOOKA.rocketSpeed),
        life: 5,
        dir: dir.clone(),
        lastTrail: performance.now(),
      })
    }

    function explode(center: THREE.Vector3) {
      // Damage enemies within splash radius
      for (const e of enemies) {
        if (!e.alive) continue
        const ec = e.group.position.clone()
        ec.y += 1.0
        const d = ec.distanceTo(center)
        if (d < BAZOOKA.splashRadius) {
          const falloff = 1 - d / BAZOOKA.splashRadius
          const dmg = BAZOOKA.splashDamage * falloff
          const dir = ec.clone().sub(center).normalize()
          e.vel.add(dir.clone().multiplyScalar(6))
          damageEnemy(e, dmg, dir, ec)
        }
      }
      // Destroy blocks in sphere
      const r = Math.ceil(BAZOOKA.blockBlastRadius)
      const cx = Math.floor(center.x)
      const cy = Math.floor(center.y)
      const cz = Math.floor(center.z)
      const keysToRemove: string[] = []
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dz = -r; dz <= r; dz++) {
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
            if (d > BAZOOKA.blockBlastRadius) continue
            const k = blockKey(cx + dx, cy + dy, cz + dz)
            if (blockIndex.has(k)) keysToRemove.push(k)
          }
        }
      }
      for (const k of keysToRemove) removeBlock(k)
      // Big blood burst (for display even without enemies — orange-ish smoke)
      for (let i = 0; i < 24; i++) {
        const dir = new THREE.Vector3(
          (Math.random() - 0.5) * 2,
          Math.random(),
          (Math.random() - 0.5) * 2
        ).normalize()
        spawnBlood(center, dir, 1, 6)
      }
      // Camera shake (reuse recoil)
      stateRef.recoilK = Math.max(stateRef.recoilK, 1.3)
      // Self-damage if too close
      const selfDist = center.distanceTo(camera.position)
      if (selfDist < BAZOOKA.splashRadius * 0.6) {
        hurt(Math.round(10 * (1 - selfDist / (BAZOOKA.splashRadius * 0.6))))
      }
    }

    // ---------- Bumper shock grenades ----------
    interface ShockGrenade {
      mesh: THREE.Mesh
      vel: THREE.Vector3
      life: number
    }
    const grenades: ShockGrenade[] = []
    function spawnShockGrenade(from: THREE.Vector3, dir: THREE.Vector3) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.25, 10, 8),
        new THREE.MeshStandardMaterial({
          color: 0xff69b4,
          emissive: 0xff2a7a,
          emissiveIntensity: 0.9,
        })
      )
      m.position.copy(from)
      const v = dir.clone().multiplyScalar(BUMPER.grenadeSpeed)
      v.y += 3 // slight upward arc
      scene.add(m)
      grenades.push({ mesh: m, vel: v, life: 2.5 })
    }
    function shockwave(center: THREE.Vector3, incomingDir?: THREE.Vector3) {
      // Visual ring of pink particles
      for (let i = 0; i < 36; i++) {
        const ang = (i / 36) * Math.PI * 2
        const dir = new THREE.Vector3(Math.cos(ang), 0.3, Math.sin(ang)).normalize()
        spawnBlood(center, dir, 1, 8)
      }
      // Knockback + damage enemies in radius
      for (const e of enemies) {
        if (!e.alive) continue
        const ec = e.group.position.clone()
        ec.y += 1.0
        const d = ec.distanceTo(center)
        if (d < BUMPER.pushRadius) {
          const falloff = 1 - d / BUMPER.pushRadius
          let dir = ec.clone().sub(center)
          if (dir.lengthSq() < 0.001) {
            // Direct hit: use the grenade's travel direction so the enemy
            // gets punched AWAY from the player instead of sideways
            dir = incomingDir ? incomingDir.clone() : new THREE.Vector3(1, 0, 0)
          }
          dir.normalize()
          // Direct hit = 1.6x push. Bystanders get normal radial push.
          const directHit = d < 1.2
          const pushMult = directHit ? 1.6 : 1.0
          e.vel.x += dir.x * BUMPER.pushForce * falloff * pushMult
          e.vel.z += dir.z * BUMPER.pushForce * falloff * pushMult
          e.vel.y = Math.max(e.vel.y, (directHit ? 10 : 6) * falloff)
          damageEnemy(e, BUMPER.damage * falloff, dir, ec)
        }
      }
      // Knockback falling limbs + existing parts for extra chaos
      for (const p of fallingParts) {
        const d = p.mesh.position.distanceTo(center)
        if (d < BUMPER.pushRadius) {
          const fall = 1 - d / BUMPER.pushRadius
          const dir = p.mesh.position.clone().sub(center).normalize()
          p.vel.add(dir.multiplyScalar(BUMPER.pushForce * fall * 0.6))
          p.vel.y += 5 * fall
        }
      }
      // Player knockback if close (rocket-jump style)
      const selfDist = center.distanceTo(camera.position)
      if (selfDist < BUMPER.pushRadius) {
        const dir = camera.position.clone().sub(center).normalize()
        const falloff = 1 - selfDist / BUMPER.pushRadius
        player.vel.add(dir.multiplyScalar(BUMPER.pushForce * falloff * 0.7))
        player.vel.y = Math.max(player.vel.y, 10 * falloff)
      }
      stateRef.recoilK = Math.max(stateRef.recoilK, 1.0)
    }

    function updateShockGrenades(dt: number) {
      for (let i = grenades.length - 1; i >= 0; i--) {
        const gr = grenades[i]
        gr.vel.y -= 18 * dt // gravity
        gr.mesh.position.addScaledVector(gr.vel, dt)
        gr.life -= dt
        const pos = gr.mesh.position
        let hit = false
        if (blockIndex.has(blockKey(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)))) hit = true
        if (!hit) {
          for (const e of enemies) {
            if (!e.alive) continue
            const box = new THREE.Box3().setFromObject(e.group)
            box.expandByScalar(0.3)
            if (box.containsPoint(pos)) { hit = true; break }
          }
        }
        if (hit || gr.life <= 0) {
          const travelDir = gr.vel.clone().normalize()
          shockwave(pos.clone(), travelDir)
          scene.remove(gr.mesh)
          grenades.splice(i, 1)
        }
      }
    }

    function updateRockets(dt: number) {
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i]
        const prev = r.mesh.position.clone()
        r.mesh.position.addScaledVector(r.vel, dt)
        r.life -= dt
        // smoke trail
        const now = performance.now()
        if (now - r.lastTrail > 25) {
          r.lastTrail = now
          const puff = new THREE.Mesh(
            new THREE.SphereGeometry(0.2, 6, 5),
            new THREE.MeshBasicMaterial({ color: 0xaaaaaa, transparent: true, opacity: 0.6 })
          )
          puff.position.copy(prev)
          scene.add(puff)
          tracers.push({
            line: puff as unknown as THREE.Line, // reuse tracers cleanup
            life: 0.4,
          })
        }
        // collide: block or enemy
        const pos = r.mesh.position
        let hit = false
        if (blockIndex.has(blockKey(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)))) {
          hit = true
        } else {
          for (const e of enemies) {
            if (!e.alive) continue
            // Use bounding-box test so giant brutes (3.5x scale) are properly hit
            const box = new THREE.Box3().setFromObject(e.group)
            // expand slightly so glancing rockets still detonate
            box.expandByScalar(0.3)
            if (box.containsPoint(pos)) {
              hit = true
              break
            }
          }
        }
        if (hit || r.life <= 0) {
          explode(r.mesh.position.clone())
          scene.remove(r.mesh)
          rockets.splice(i, 1)
        }
      }
    }

    // ---------- Raycasting helpers ----------
    const raycaster = new THREE.Raycaster()
    raycaster.far = 10

    function getLookDir(): THREE.Vector3 {
      const d = new THREE.Vector3(0, 0, -1)
      const e = new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ')
      d.applyEuler(e)
      return d
    }

    interface BlockPick {
      key: string
      type: BlockType
      pos: [number, number, number]
      face: THREE.Vector3
      point: THREE.Vector3
    }

    function pickTargetBlock(maxDist = 6): BlockPick | null {
      raycaster.far = maxDist
      raycaster.set(camera.position, getLookDir())
      const targets: THREE.Object3D[] = []
      for (const b of buckets.values()) targets.push(b.mesh)
      const hits = raycaster.intersectObjects(targets, false)
      if (!hits.length) return null
      const hit = hits[0]
      const mesh = hit.object as THREE.InstancedMesh
      const id = hit.instanceId
      if (id == null) return null
      const type = mesh.userData.type as BlockType
      const bucket = buckets.get(type)
      if (!bucket) return null
      const key = bucket.keys[id]
      if (!key) return null
      const pos = parseKey(key)
      return {
        key,
        type,
        pos,
        face: hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0),
        point: hit.point.clone(),
      }
    }

    // ---------- Mouse actions ----------
    let fireHeld = false
    let placeHeld = false
    let placeCooldown = 0
    const PLACE_INTERVAL = 0.04 // rapid-fire block placement
    function onMouseDown(e: MouseEvent) {
      if (!isLocked) return
      if (e.button === 0) {
        fireHeld = true
        tryFire()
      } else if (e.button === 2) {
        placeHeld = true
        tryPlaceBlock()
        placeCooldown = PLACE_INTERVAL
      }
    }
    function onMouseUp(e: MouseEvent) {
      if (e.button === 0) fireHeld = false
      if (e.button === 2) placeHeld = false
    }
    canvas.addEventListener('mousedown', onMouseDown)
    canvas.addEventListener('mouseup', onMouseUp)
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())

    function tryPlaceBlock() {
      if (stateRef.blocks <= 0) return
      const pick = pickTargetBlock()
      if (!pick) return
      // Always stack on top of the target block
      const [bx, by, bz] = pick.pos
      const nx = bx
      const ny = by + 1
      const nz = bz
      // don't place inside the player
      const cx = nx + 0.5,
        cy = ny + 0.5,
        cz = nz + 0.5
      const dx = cx - camera.position.x
      const dy = cy - camera.position.y + 0.5
      const dz = cz - camera.position.z
      if (Math.abs(dx) < 0.75 && Math.abs(dz) < 0.75 && Math.abs(dy) < 1.5) return
      addBlock(nx, ny, nz, 'plank')
      stateRef.blocks--
      pushHud()
    }

    function tryFire() {
      if (!stateRef.alive) return
      const g = stateRef.gun
      if (!g) {
        // Hammer swing
        if (stateRef.fireCooldown > 0) return
        stateRef.fireCooldown = HAMMER.cooldown
        stateRef.swingT = 1
        stateRef.swingHitApplied = false
        return
      }
      if (stateRef.reloading) return
      if (stateRef.fireCooldown > 0) return
      if (stateRef.ammo[g] <= 0) {
        startReload()
        return
      }
      const spec = GUNS[g]
      stateRef.fireCooldown = spec.fireRate
      stateRef.ammo[g]--
      stateRef.recoilK = 1
      flash.intensity = 3.5

      // Bazooka fires a rocket instead of hitscan
      if (g === 'bazooka') {
        const origin = camera.position.clone().add(getLookDir().clone().multiplyScalar(1.2))
        spawnRocket(origin, getLookDir())
        pushHud()
        return
      }
      // Bumper fires a pink shock grenade
      if (g === 'bumper') {
        const origin = camera.position.clone().add(getLookDir().clone().multiplyScalar(1.2))
        spawnShockGrenade(origin, getLookDir())
        pushHud()
        return
      }

      const origin = camera.position.clone()
      const baseDir = getLookDir()

      for (let i = 0; i < spec.pellets; i++) {
        const d = baseDir.clone()
        if (spec.pellets > 1 || spec.spread > 0) {
          const yaw = (Math.random() - 0.5) * spec.spread
          const pitch = (Math.random() - 0.5) * spec.spread
          const e = new THREE.Euler(player.pitch + pitch, player.yaw + yaw, 0, 'YXZ')
          d.set(0, 0, -1).applyEuler(e)
        }
        raycaster.far = spec.range
        raycaster.set(origin, d)
        // Intersect enemies first
        const enemyHits: { enemy: Enemy; dist: number }[] = []
        for (const enemy of enemies) {
          if (!enemy.alive) continue
          // approximate with bounding box
          const box = new THREE.Box3().setFromObject(enemy.group)
          const t = raycaster.ray.intersectBox(box, new THREE.Vector3())
          if (t) enemyHits.push({ enemy, dist: origin.distanceTo(t) })
        }
        // intersect world (all instanced bucket meshes)
        const worldTargets: THREE.Object3D[] = []
        for (const bk of buckets.values()) worldTargets.push(bk.mesh)
        const worldHits = raycaster.intersectObjects(worldTargets, false)
        const worldDist = worldHits[0] ? origin.distanceTo(worldHits[0].point) : Infinity

        enemyHits.sort((a, b) => a.dist - b.dist)
        const end = d.clone().multiplyScalar(spec.range).add(origin)
        let hitEnd = end
        if (enemyHits[0] && enemyHits[0].dist < worldDist) {
          const e = enemyHits[0].enemy
          const hitPoint = origin.clone().add(d.clone().multiplyScalar(enemyHits[0].dist))
          hitEnd = hitPoint
          // knockback
          // small per-bullet knockback so hits feel kinetic (stacks for shotgun pellets)
          e.vel.add(d.clone().multiplyScalar(4))
          damageEnemy(e, spec.damage, d.clone(), hitPoint)
        } else if (worldHits[0]) {
          hitEnd = worldHits[0].point
        }
        tracer(origin.clone().add(d.clone().multiplyScalar(0.7)), hitEnd)
      }

      pushHud()

      if (spec.auto && fireHeld) {
        // handled in loop via fireCooldown
      }
    }

    // ---------- Pickup logic ----------
    function tryPickups(dt: number) {
      for (const p of pickups) {
        if (p.taken) continue
        p.mesh.rotation.y += dt * 1.2
        p.mesh.position.y = p.position.y + Math.sin(performance.now() * 0.003) * 0.1
        if (p.mesh.position.distanceTo(camera.position) < 1.6) {
          p.taken = true
          scene.remove(p.mesh)
          stateRef.owned[p.gun] = true
          stateRef.ammo[p.gun] = GUNS[p.gun].magazine
          stateRef.reserves[p.gun] = GUNS[p.gun].magazine * 3
          equip(p.gun)
          const slotNumMap: Record<GunKey, number> = {
            pistol: 1, shotgun: 2, rifle: 3, bazooka: 4, minigun: 5, bumper: 6,
          }
          flashMessage(`Picked up ${GUNS[p.gun].name}! Press ${slotNumMap[p.gun]} to switch`, 3)
        }
      }
      for (const c of crates) {
        if (c.taken) continue
        c.mesh.rotation.y += dt * 1.8
        c.mesh.rotation.x += dt * 1.4
        if (c.mesh.position.distanceTo(camera.position) < 1.4) {
          c.taken = true
          scene.remove(c.mesh)
          stateRef.reserves[c.gun] += GUNS[c.gun].magazine * 2
          stateRef.blocks += 5
          flashMessage(`+${GUNS[c.gun].magazine * 2} ${GUNS[c.gun].name} ammo, +5 blocks`, 1.8)
          pushHud()
        }
      }
      // Enemy drops — health kits and ammo boxes
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i]
        if (d.taken) continue
        d.life -= dt
        // bobbing + spin
        d.mesh.rotation.y += dt * 2
        d.mesh.position.y = d.pos.y + Math.sin(performance.now() * 0.004 + i) * 0.18
        if (d.mesh.position.distanceTo(camera.position) < 1.8) {
          d.taken = true
          scene.remove(d.mesh)
          if (d.kind === 'health') {
            stateRef.health = Math.min(100, stateRef.health + d.amount)
            flashMessage(`+${d.amount} HP`, 1.4)
          } else if (d.kind === 'gun' && d.gun) {
            const first = !stateRef.owned[d.gun]
            stateRef.owned[d.gun] = true
            if (first) {
              stateRef.ammo[d.gun] = GUNS[d.gun].magazine
              stateRef.reserves[d.gun] = GUNS[d.gun].magazine * 3
              equip(d.gun)
              flashMessage(`🔫 Picked up ${GUNS[d.gun].name}!`, 2.2)
            } else {
              // Already owned — convert to ammo
              stateRef.reserves[d.gun] += GUNS[d.gun].magazine * 2
              flashMessage(`+${GUNS[d.gun].magazine * 2} ${GUNS[d.gun].name} ammo (already owned)`, 1.8)
            }
          } else if (d.gun) {
            stateRef.reserves[d.gun] += d.amount
            flashMessage(`+${d.amount} ${GUNS[d.gun].name} ammo`, 1.4)
          }
          pushHud()
          drops.splice(i, 1)
          continue
        }
        if (d.life <= 0) {
          scene.remove(d.mesh)
          drops.splice(i, 1)
        }
      }
    }

    // ---------- Physics ----------
    function solidAt(x: number, y: number, z: number) {
      const key = blockKey(Math.floor(x), Math.floor(y), Math.floor(z))
      return blockIndex.has(key)
    }

    // Find the Y of the top solid block in an (x,z) column. Returns the block's y
    // (so the surface to stand on is y+1). Used by enemy AI so built towers count.
    function topSolidY(x: number, z: number): number {
      // Search from a high ceiling downward. We're bounded by HEIGHT_MAX + mountains.
      for (let y = HEIGHT_MAX + 24; y >= -1; y--) {
        if (blockIndex.has(blockKey(x, y, z))) return y
      }
      return -1
    }

    function collide(pos: THREE.Vector3, r: number, h: number) {
      // Check a small set of sample points around the capsule
      for (let dy = 0; dy <= h; dy += 0.9) {
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2
          const px = pos.x + Math.cos(ang) * r
          const pz = pos.z + Math.sin(ang) * r
          if (solidAt(px, pos.y - h + dy, pz)) return true
        }
      }
      return false
    }

    function movePlayer(dt: number) {
      if (!stateRef.alive) return
      // Hold Shift to sprint — 1.7× movement speed
      const sprinting = !!(keys['ShiftLeft'] || keys['ShiftRight'] || keys['shift'])
      const speed = sprinting ? 18.7 : 11
      const forward = keys['KeyW'] || keys['ArrowUp'] || keys['w']
      const back = keys['KeyS'] || keys['ArrowDown'] || keys['s']
      const left = keys['KeyA'] || keys['ArrowLeft'] || keys['a']
      const right = keys['KeyD'] || keys['ArrowRight'] || keys['d']
      const dir = new THREE.Vector3()
      if (forward) dir.z -= 1
      if (back) dir.z += 1
      if (left) dir.x -= 1
      if (right) dir.x += 1
      if (dir.lengthSq() > 0) {
        dir.normalize()
        const e = new THREE.Euler(0, player.yaw, 0, 'YXZ')
        dir.applyEuler(e)
      }
      // horizontal
      const horiz = dir.multiplyScalar(speed)
      player.vel.x = horiz.x
      player.vel.z = horiz.z

      // gravity
      player.vel.y -= 22 * dt
      if ((keys['Space'] || keys[' ']) && player.onGround) {
        player.vel.y = 8.5
        player.onGround = false
      }

      // Integrate with axis-separated collision
      const next = player.pos.clone()
      next.x += player.vel.x * dt
      if (collide(next, player.radius, player.height)) {
        next.x = player.pos.x
        player.vel.x = 0
      }
      next.z += player.vel.z * dt
      if (collide(next, player.radius, player.height)) {
        next.z = player.pos.z
        player.vel.z = 0
      }
      next.y += player.vel.y * dt
      if (collide(next, player.radius, player.height)) {
        if (player.vel.y <= 0) {
          player.onGround = true
        }
        next.y = player.pos.y
        player.vel.y = 0
      } else {
        player.onGround = false
      }
      player.pos.copy(next)
      // Clamp to world
      if (player.pos.y < -20) {
        hurt(100)
      }
      camera.position.copy(player.pos)
      // apply yaw / pitch
      camera.rotation.order = 'YXZ'
      camera.rotation.set(player.pitch, player.yaw, 0)
    }

    function hurt(n: number) {
      if (!stateRef.alive) return
      stateRef.health -= n
      if (stateRef.health <= 0) {
        stateRef.health = 0
        stateRef.alive = false
        flashMessage('You died! Press Exit to return.', 10)
      }
      pushHud()
    }

    // ---------- Enemy AI ----------
    function updateEnemies(dt: number) {
      const target = camera.position
      for (const e of enemies) {
        if (!e.alive) continue
        const toP = new THREE.Vector3().subVectors(target, e.pos)
        const dist = toP.length()
        toP.y = 0
        const dirN = toP.clone().normalize()
        const moving = dist > 2.5 && dist < 45
        if (moving) {
          e.vel.x = dirN.x * e.speed
          e.vel.z = dirN.z * e.speed
        } else {
          e.vel.x *= 0.9
          e.vel.z *= 0.9
        }
        // gravity
        e.vel.y -= 22 * dt
        // step
        // Enemies respect ALL blocks (including player-placed) by looking up the
        // actual top solid block in the column rather than trusting heightAt.
        const np = e.pos.clone()
        // Try horizontal move first with wall-check
        const tryX = np.x + e.vel.x * dt
        const tryZ = np.z + e.vel.z * dt
        // Stand height at destination, based on the real block world
        const destColY = topSolidY(Math.floor(tryX), Math.floor(tryZ))
        const destStand = destColY + 1
        // If stepping UP more than 1 block, it's a wall — block it
        const currentStand = Math.floor(np.y + 0.01)
        if (destStand - currentStand > 1) {
          // blocked by a wall — don't move horizontally this frame
        } else {
          np.x = tryX
          np.z = tryZ
        }
        np.y += e.vel.y * dt
        // Ground check: respect blocks AND other enemies (so zombies can stack
        // on each other to climb up onto rooftops).
        // Only smaller (non-big) zombies stack — giants are too heavy.
        let standY = topSolidY(Math.floor(np.x), Math.floor(np.z)) + 1
        if (!e.big) {
          for (const other of enemies) {
            if (other === e || !other.alive) continue
            const odx = other.pos.x - np.x
            const odz = other.pos.z - np.z
            // horizontal overlap — bigger footprint for big enemies
            const rOther = other.big ? 1.6 : 0.55
            if (Math.abs(odx) < rOther && Math.abs(odz) < rOther) {
              // Top of the other enemy: scale determines height
              const otherHeight = other.big ? 6.3 : 1.8
              const otherTop = other.pos.y + otherHeight
              if (otherTop > standY) standY = otherTop
            }
          }
        }
        if (np.y < standY) {
          np.y = standY
          e.vel.y = 0
          // Hop if the player is above us or we're stuck — helps pile grow
          const playerHigher = target.y > np.y + 1.5
          const horizBlocked = Math.abs(tryX - np.x) < 0.001 && Math.abs(tryZ - np.z) < 0.001
          if ((playerHigher || horizBlocked) && !e.big && Math.random() < 0.08) {
            e.vel.y = 6
          }
        }
        e.pos.copy(np)
        e.group.position.copy(e.pos)
        // face player
        const yaw = Math.atan2(dirN.x, dirN.z)
        e.group.rotation.y = yaw

        // animate limbs
        const t = performance.now() * 0.006
        const swing = Math.sin(t + e.pos.x) * 0.6
        const aL = e.group.userData.armL as THREE.Mesh | undefined
        const aR = e.group.userData.armR as THREE.Mesh | undefined
        const lL = e.group.userData.legL as THREE.Mesh | undefined
        const lR = e.group.userData.legR as THREE.Mesh | undefined
        if (aL && aL.parent === e.group) aL.rotation.x = swing
        if (aR && aR.parent === e.group) aR.rotation.x = -swing
        if (lL && lL.parent === e.group) lL.rotation.x = -swing
        if (lR && lR.parent === e.group) lR.rotation.x = swing

        // attack
        e.attackCooldown -= dt
        if (e.melee) {
          // Melee bite / slam when close
          const reach = e.big ? 5.5 : 2.0
          const cd = e.big ? 1.5 : 0.9
          const dmg = e.big ? 6 : 1
          if (dist < reach && e.attackCooldown <= 0) {
            e.attackCooldown = cd
            hurt(dmg)
            const arm = e.group.userData.armR as THREE.Mesh | undefined
            if (arm && arm.parent === e.group) arm.rotation.x = -1.3
          }
        } else {
          if (dist < 30 && e.attackCooldown <= 0) {
            e.attackCooldown = 1.4 + Math.random() * 0.8
            const from = e.pos.clone()
            from.y += 1.5
            enemyShoot(from, target)
          }
        }
      }
      // purge dead
      for (let i = enemies.length - 1; i >= 0; i--) if (!enemies[i].alive) enemies.splice(i, 1)

      // Clearing a wave immediately starts the next
      if (enemies.length === 0) {
        spawnWave(stateRef.wave + 1)
        waveClock = 0
      }
    }

    // Auto-overlap: force a new wave every N seconds even if current not cleared
    const WAVE_OVERLAP_INTERVAL = 12 // seconds
    let waveClock = 0
    function tickWaveOverlap(dt: number) {
      if (!stateRef.alive) return
      waveClock += dt
      if (waveClock >= WAVE_OVERLAP_INTERVAL) {
        waveClock = 0
        spawnWave(stateRef.wave + 1)
      }
    }

    function updateProjectiles(dt: number) {
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i]
        p.mesh.position.addScaledVector(p.vel, dt)
        p.life -= dt
        const d = p.mesh.position.distanceTo(camera.position)
        if (d < 0.6) {
          hurt(1)
          scene.remove(p.mesh)
          projectiles.splice(i, 1)
          continue
        }
        // collide with world
        const x = p.mesh.position.x,
          y = p.mesh.position.y,
          z = p.mesh.position.z
        if (solidAt(x, y, z) || p.life <= 0) {
          scene.remove(p.mesh)
          projectiles.splice(i, 1)
        }
      }
    }

    function updateTracers(dt: number) {
      for (let i = tracers.length - 1; i >= 0; i--) {
        const t = tracers[i]
        t.life -= dt
        const mat = t.line.material as THREE.LineBasicMaterial
        mat.opacity = Math.max(0, t.life / 0.1)
        if (t.life <= 0) {
          scene.remove(t.line)
          tracers.splice(i, 1)
        }
      }
    }

    function updateBloodAndParts(dt: number) {
      // Blood droplets
      for (let i = bloods.length - 1; i >= 0; i--) {
        const b = bloods[i]
        b.vel.y -= 14 * dt
        b.mesh.position.addScaledVector(b.vel, dt)
        b.life -= dt
        // land on ground-ish
        if (b.mesh.position.y < -2 || b.life <= 0) {
          // leave a tiny splat when a droplet lands
          if (b.mesh.position.y < 0.5 && Math.random() < 0.05) {
            const gx = Math.floor(b.mesh.position.x)
            const gz = Math.floor(b.mesh.position.z)
            const gy = heightAt(gx, gz) + 1
            spawnSplat(new THREE.Vector3(gx + 0.5, gy, gz + 0.5))
          }
          scene.remove(b.mesh)
          bloods.splice(i, 1)
        }
      }
      // Falling limb parts
      for (let i = fallingParts.length - 1; i >= 0; i--) {
        const p = fallingParts[i]
        p.vel.y -= 22 * dt
        p.mesh.position.addScaledVector(p.vel, dt)
        p.mesh.rotation.x += p.angVel.x * dt
        p.mesh.rotation.y += p.angVel.y * dt
        p.mesh.rotation.z += p.angVel.z * dt
        p.life -= dt
        // settle on ground
        const gx = Math.floor(p.mesh.position.x)
        const gz = Math.floor(p.mesh.position.z)
        const gy = heightAt(gx, gz) + 1.1
        if (p.mesh.position.y < gy) {
          p.mesh.position.y = gy
          p.vel.multiplyScalar(0.35)
          p.angVel.multiplyScalar(0.6)
          p.vel.y = Math.max(0, p.vel.y)
        }
        if (p.life <= 0) {
          // leave on the ground forever (don't remove) — but stop updating
          fallingParts.splice(i, 1)
        }
      }
      // Enemy flash decay
      for (const e of enemies) {
        if (!e.alive) continue
        if (e.flashT > 0) {
          e.flashT = Math.max(0, e.flashT - dt)
          const k = e.flashT / 0.18
          for (const m of e.mats) {
            m.emissive.setRGB(0.9 * k, 0.05 * k, 0.05 * k)
            m.emissiveIntensity = 1
          }
        } else {
          for (const m of e.mats) m.emissive.setRGB(0, 0, 0)
        }
      }
    }

    function updateGun(dt: number) {
      stateRef.fireCooldown = Math.max(0, stateRef.fireCooldown - dt)
      if (stateRef.reloading) {
        stateRef.reloadTimer -= dt
        if (stateRef.reloadTimer <= 0) {
          const g = stateRef.gun!
          const need = GUNS[g].magazine - stateRef.ammo[g]
          const take = Math.min(need, stateRef.reserves[g])
          stateRef.ammo[g] += take
          stateRef.reserves[g] -= take
          stateRef.reloading = false
          pushHud()
        }
      }
      // recoil decay
      stateRef.recoilK = Math.max(0, stateRef.recoilK - dt * 4)
      flash.intensity = Math.max(0, flash.intensity - dt * 25)

      // Swing (hammer) animation + hit resolution
      if (stateRef.gun === null) {
        if (stateRef.swingT > 0) {
          stateRef.swingT = Math.max(0, stateRef.swingT - dt / 0.35)
          const s = stateRef.swingT
          // hammer arcs down: inverted sine for a punchy feel
          const swingAngle = Math.sin((1 - s) * Math.PI) * 1.6
          viewGun.rotation.x = -swingAngle
          viewGun.rotation.z = swingAngle * 0.3
          viewGun.position.z = 0
          // apply hit at peak of swing
          if (!stateRef.swingHitApplied && s < 0.55) {
            stateRef.swingHitApplied = true
            resolveHammerHit()
          }
        } else {
          viewGun.rotation.x = 0
          viewGun.rotation.z = 0
          viewGun.position.z = 0
        }
      } else if (stateRef.reloading) {
        // 🤡 Funny reload animation — gun drops, spins 720°, and flips back
        const g = stateRef.gun
        const total = GUNS[g].reloadTime
        const progress = 1 - Math.max(0, stateRef.reloadTimer) / total // 0 → 1
        viewGun.position.y = -Math.sin(progress * Math.PI) * 0.45
        viewGun.position.z = -Math.sin(progress * Math.PI) * 0.2
        viewGun.rotation.z = progress * Math.PI * 4 // two full spins
        viewGun.rotation.x = Math.sin(progress * Math.PI * 2) * 0.4
      } else {
        // gun recoil
        viewGun.position.z = stateRef.recoilK * 0.15
        viewGun.position.y = 0
        viewGun.rotation.x = stateRef.recoilK * 0.25
        viewGun.rotation.z = 0
      }

      // Spin minigun barrels while firing / reloading (cosmetic)
      if (stateRef.gun === 'minigun') {
        const barrels = viewGun.getObjectByName('miniBarrels') as THREE.Object3D | undefined
        if (barrels) {
          const spinning = fireHeld || stateRef.reloading
          barrels.rotation.z += (spinning ? 20 : 0) * dt
        }
      }

      // auto-fire
      if (fireHeld && stateRef.gun && GUNS[stateRef.gun].auto && stateRef.fireCooldown === 0) {
        tryFire()
      }

      // auto-place while right mouse held
      placeCooldown -= dt
      if (placeHeld && placeCooldown <= 0) {
        tryPlaceBlock()
        placeCooldown = PLACE_INTERVAL
      }

      // rebuild view gun model when switching (cheap check)
      if (viewGun.userData.currentGun !== stateRef.gun) {
        buildViewGun(stateRef.gun)
        viewGun.userData.currentGun = stateRef.gun
      }
    }

    function resolveHammerHit() {
      const origin = camera.position.clone()
      const dir = getLookDir()
      // 1) Try to hit an enemy in a cone in front
      let best: { e: Enemy; dist: number; point: THREE.Vector3 } | null = null
      for (const e of enemies) {
        if (!e.alive) continue
        const center = e.group.position.clone()
        center.y += 1.0 // torso centre
        const to = center.clone().sub(origin)
        const dist = to.length()
        if (dist > HAMMER.range + 0.5) continue
        to.normalize()
        if (to.dot(dir) < HAMMER.coneCos) continue
        if (!best || dist < best.dist) best = { e, dist, point: center }
      }
      if (best) {
        best.e.vel.add(dir.clone().multiplyScalar(5))
        damageEnemy(best.e, HAMMER.damage, dir.clone(), best.point)
        // screen-shake feel: small recoil
        stateRef.recoilK = 0.6
        return
      }
      // 2) If no enemy, break block in front (short range)
      const pick = pickTargetBlock(3)
      if (pick) {
        const type = pick.type
        if (
          type === 'stripe' ||
          type === 'plank' ||
          type === 'wood' ||
          type === 'log' ||
          type === 'glass' ||
          type === 'leaves'
        ) {
          stateRef.blocks++
        }
        removeBlock(pick.key)
        pushHud()
      }
    }

    // HUD ticker
    let hudAccum = 0
    function tickMessage(dt: number) {
      if (stateRef.messageT > 0) {
        stateRef.messageT -= dt
        if (stateRef.messageT <= 0) {
          stateRef.message = ''
          pushHud()
        }
      }
      hudAccum += dt
      if (hudAccum > 0.2) {
        hudAccum = 0
        pushHud()
      }
    }

    // ---------- Loop ----------
    // Two-driver strategy: requestAnimationFrame (smooth at 60fps when tab is visible)
    // AND a setInterval fallback so the game still ticks when rAF is throttled
    // (e.g. tab backgrounded). The `lastStep` timestamp guards against double-stepping.
    let lastStep = performance.now()
    let rafId = 0
    function step(now: number) {
      const dt = Math.min(0.05, (now - lastStep) / 1000)
      if (dt < 0.001) return // skip if another driver just ran
      lastStep = now

      movePlayer(dt)
      updateEnemies(dt)
      updateTurrets(dt)
      tickWaveOverlap(dt)
      updateProjectiles(dt)
      updateRockets(dt)
      updateShockGrenades(dt)
      updateTracers(dt)
      updateBloodAndParts(dt)
      updateGun(dt)
      tryPickups(dt)
      tickMessage(dt)

      renderer.render(scene, camera)
    }
    function rafLoop(now: number) {
      rafId = requestAnimationFrame(rafLoop)
      step(now)
    }
    rafId = requestAnimationFrame(rafLoop)
    const intervalId = window.setInterval(() => step(performance.now()), 33)

    function onResize() {
      camera.aspect = window.innerWidth / window.innerHeight
      camera.updateProjectionMatrix()
      renderer.setSize(window.innerWidth, window.innerHeight)
    }
    window.addEventListener('resize', onResize)

    // Initial HUD push
    pushHud()

    return () => {
      cancelAnimationFrame(rafId)
      clearInterval(intervalId)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('pointerlockchange', onLockChange)
      window.removeEventListener('resize', onResize)
      canvas.removeEventListener('mousedown', onMouseDown)
      canvas.removeEventListener('mouseup', onMouseUp)
      if (document.pointerLockElement === canvas) document.exitPointerLock()
      renderer.dispose()
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas)
      // Dispose geometries/materials
      geo.dispose()
      for (const m of Object.values(materials)) m.dispose()
    }
  }, [])

  const equippedSpec = hud.gun ? GUNS[hud.gun] : null

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: '#000',
        overflow: 'hidden',
        color: '#fff',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />

      {/* Crosshair */}
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          width: 16,
          height: 16,
          marginLeft: -8,
          marginTop: -8,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: 7,
            left: 0,
            width: 16,
            height: 2,
            background: 'rgba(255,255,255,0.9)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 7,
            top: 0,
            width: 2,
            height: 16,
            background: 'rgba(255,255,255,0.9)',
          }}
        />
      </div>

      {/* Click-to-lock overlay */}
      {!locked && hud.alive && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0,0,0,0.55)',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              padding: '30px 40px',
              border: '2px solid rgba(255,255,255,0.3)',
              borderRadius: 12,
              background: 'rgba(0,0,0,0.4)',
              textAlign: 'center',
              maxWidth: 560,
            }}
          >
            <h2 style={{ margin: '0 0 12px', fontSize: 28 }}>BLOCK SHOOTER</h2>
            <p style={{ margin: '4px 0', opacity: 0.85 }}>Click to play</p>
            <div style={{ marginTop: 14, fontSize: 13, lineHeight: 1.7, opacity: 0.85 }}>
              <div>
                <b>WASD</b> move · <b>Shift</b> sprint · <b>Space</b> jump · <b>Mouse</b> look
              </div>
              <div>
                <b>L-click</b> shoot / break · <b>R-click</b> place block
              </div>
              <div>
                <b>1–6</b> swap gun · <b>B</b> hammer · <b>R</b> reload · <b>Esc</b> release
              </div>
              <div style={{ marginTop: 8, color: '#ffeb3b' }}>
                Start with a hammer — find houses for guns. Survive the waves!
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Top-right exit */}
      <button
        onClick={() => {
          if (document.pointerLockElement) document.exitPointerLock()
          onExit()
        }}
        style={{
          position: 'absolute',
          top: 12,
          right: 12,
          padding: '8px 14px',
          background: 'rgba(0,0,0,0.55)',
          color: '#fff',
          border: '1px solid rgba(255,255,255,0.3)',
          borderRadius: 6,
          cursor: 'pointer',
          fontSize: 13,
        }}
      >
        Exit
      </button>

      {/* HUD: health + blocks + gun info */}
      <div
        style={{
          position: 'absolute',
          left: 18,
          bottom: 18,
          padding: '14px 18px',
          background: 'rgba(0,0,0,0.55)',
          border: '1px solid rgba(255,255,255,0.2)',
          borderRadius: 8,
          minWidth: 260,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 12, opacity: 0.7 }}>HP</span>
          <div
            style={{
              flex: 1,
              height: 10,
              background: '#333',
              borderRadius: 4,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${hud.health}%`,
                height: '100%',
                background:
                  hud.health > 50 ? '#4caf50' : hud.health > 25 ? '#ff9800' : '#f44336',
                transition: 'width 0.2s',
              }}
            />
          </div>
          <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{hud.health}</span>
        </div>
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
          <span>🧱 Blocks: <b>{hud.blocks}</b></span>
          <span>💀 Kills: <b>{hud.kills}</b></span>
          <span>🌊 Wave: <b>{hud.wave}</b></span>
        </div>
      </div>

      {/* Ammo HUD bottom-right */}
      <div
        style={{
          position: 'absolute',
          right: 18,
          bottom: 18,
          padding: '14px 18px',
          background: 'rgba(0,0,0,0.55)',
          border: '1px solid rgba(255,255,255,0.2)',
          borderRadius: 8,
          minWidth: 220,
          textAlign: 'right',
        }}
      >
        {equippedSpec ? (
          <>
            <div style={{ fontSize: 12, opacity: 0.7 }}>{equippedSpec.name.toUpperCase()}</div>
            <div style={{ fontSize: 28, fontVariantNumeric: 'tabular-nums' }}>
              {hud.ammo[hud.gun!]}{' '}
              <span style={{ fontSize: 16, opacity: 0.6 }}>/ {hud.reserves[hud.gun!]}</span>
            </div>
            {hud.reloading && <div style={{ color: '#ffeb3b', fontSize: 12 }}>reloading...</div>}
          </>
        ) : (
          <>
            <div style={{ fontSize: 12, opacity: 0.7 }}>HAMMER</div>
            <div style={{ fontSize: 14 }}>L-click bash / break · R-click place</div>
          </>
        )}
      </div>

      {/* Weapon slots */}
      <div
        style={{
          position: 'absolute',
          bottom: 18,
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          gap: 10,
        }}
      >
        {/* Hammer slot — always owned, selected when gun=null */}
        {(() => {
          const active = hud.gun === null
          return (
            <div
              key="hammer"
              style={{
                padding: '8px 14px',
                minWidth: 90,
                textAlign: 'center',
                background: active ? 'rgba(255,235,59,0.25)' : 'rgba(0,0,0,0.55)',
                border: active ? '2px solid #ffeb3b' : '1px solid rgba(255,255,255,0.2)',
                borderRadius: 8,
                fontSize: 12,
              }}
            >
              <div style={{ fontSize: 11, opacity: 0.7 }}>B</div>
              <div style={{ fontWeight: 600 }}>🔨 Hammer</div>
              <div style={{ fontSize: 10, opacity: 0.6 }}>melee</div>
            </div>
          )
        })()}
        {(['pistol', 'shotgun', 'rifle', 'bazooka', 'minigun', 'bumper'] as GunKey[]).map((k, i) => {
          const owned = hud.owned[k]
          const active = hud.gun === k
          return (
            <div
              key={k}
              style={{
                padding: '8px 14px',
                minWidth: 90,
                textAlign: 'center',
                background: active
                  ? 'rgba(255,235,59,0.25)'
                  : owned
                  ? 'rgba(0,0,0,0.55)'
                  : 'rgba(0,0,0,0.3)',
                border: active
                  ? '2px solid #ffeb3b'
                  : '1px solid rgba(255,255,255,0.2)',
                borderRadius: 8,
                opacity: owned ? 1 : 0.35,
                fontSize: 12,
              }}
            >
              <div style={{ fontSize: 11, opacity: 0.7 }}>{i + 1}</div>
              <div style={{ fontWeight: 600 }}>{GUNS[k].name}</div>
              <div style={{ fontSize: 10, opacity: 0.6 }}>
                {owned ? `${hud.ammo[k]}/${hud.reserves[k]}` : 'not owned'}
              </div>
            </div>
          )
        })}
      </div>

      {/* Big persistent wave overlay (top-center) */}
      {hud.alive && (
        <div
          style={{
            position: 'absolute',
            top: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '10px 26px',
            background: 'rgba(0,0,0,0.55)',
            border: '2px solid rgba(255,80,40,0.85)',
            borderRadius: 10,
            fontSize: 22,
            fontWeight: 700,
            letterSpacing: 2,
            color: '#ff8040',
            pointerEvents: 'none',
            textShadow: '0 0 12px rgba(255,80,40,0.8)',
          }}
        >
          🌊 WAVE {hud.wave}
        </div>
      )}

      {/* Flash message */}
      {hud.message && (
        <div
          style={{
            position: 'absolute',
            top: '18%',
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '12px 22px',
            background: 'rgba(0,0,0,0.7)',
            border: '1px solid rgba(255,235,59,0.6)',
            borderRadius: 6,
            fontSize: 15,
            color: '#ffeb3b',
            pointerEvents: 'none',
            maxWidth: '80%',
            textAlign: 'center',
          }}
        >
          {hud.message}
        </div>
      )}

      {/* Death */}
      {!hud.alive && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(80,0,0,0.55)',
            flexDirection: 'column',
            gap: 20,
          }}
        >
          <h1 style={{ fontSize: 64, margin: 0, color: '#ff5252' }}>YOU DIED</h1>
          <div style={{ fontSize: 18 }}>
            Survived {hud.wave} wave{hud.wave === 1 ? '' : 's'} · {hud.kills} kills
          </div>
          <button
            onClick={() => {
              if (document.pointerLockElement) document.exitPointerLock()
              onExit()
            }}
            style={{
              padding: '12px 28px',
              background: '#fff',
              color: '#000',
              border: 'none',
              borderRadius: 8,
              cursor: 'pointer',
              fontSize: 16,
              fontWeight: 600,
            }}
          >
            Exit to Menu
          </button>
        </div>
      )}
    </div>
  )
}
