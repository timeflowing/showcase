import { useRef, useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Text } from '@react-three/drei'
import {
  Group,
  Mesh,
  MathUtils,
  Color,
  AdditiveBlending,
  PointLight,
} from 'three'

type Props = {
  active: boolean
  onDeath: (score: number) => void
  onScoreTick: (score: number) => void
}

// --- Game constants ---
// Game group is positioned at (0, 0, GAME_Z). Coordinates below are relative to that.
const GAME_Z = -32
const PLAYER_Z = -4 // orb sits this far in front of camera

// Obstacles rise from below the view up past the camera.
const SPAWN_Y_MIN = -9
const SPAWN_Y_STAGGER = 6 // random range below SPAWN_Y_MIN
const DESPAWN_Y = 8
const SPAWN_Z_NEAR = -2.5 // closest to camera
const SPAWN_Z_FAR = -11
const PLAY_WIDTH = 4.5
const PLAY_HEIGHT = 2.8

const POOL_SIZE = 32
const LIT_TEXTS = ['FALL', 'DODGE', 'SURVIVE', 'DEEPER', '∞', 'FASTER', 'VOID'] as const

type ObstacleState = {
  x: number
  y: number
  z: number
  kind: 0 | 1 | 2
  color: Color
  spin: number
  spinSpeed: number
  alive: boolean
}

function randomizeObstacle(o: ObstacleState) {
  o.x = (Math.random() - 0.5) * 9
  o.y = SPAWN_Y_MIN - Math.random() * SPAWN_Y_STAGGER
  o.z = SPAWN_Z_FAR + Math.random() * (SPAWN_Z_NEAR - SPAWN_Z_FAR)
  o.kind = Math.floor(Math.random() * 3) as 0 | 1 | 2
  o.color.setHSL(Math.random(), 1, 0.58)
  o.spin = Math.random() * Math.PI * 2
  o.spinSpeed = (Math.random() - 0.5) * 3.2
  o.alive = true
}

function Obstacle({
  state,
  index,
}: {
  state: React.MutableRefObject<ObstacleState[]>
  index: number
}) {
  const ref = useRef<Mesh>(null!)
  useFrame(() => {
    const o = state.current[index]
    const m = ref.current
    if (!m || !o) return
    m.position.set(o.x, o.y, o.z)
    m.rotation.x = o.spin * 0.8
    m.rotation.y = o.spin
    m.visible = o.alive
  })
  const kind = state.current[index]?.kind ?? 0
  const color = state.current[index]?.color ?? new Color('#fff')
  return (
    <mesh ref={ref}>
      {kind === 0 ? (
        <icosahedronGeometry args={[0.55, 0]} />
      ) : kind === 1 ? (
        <torusGeometry args={[0.55, 0.14, 14, 32]} />
      ) : (
        <octahedronGeometry args={[0.62, 0]} />
      )}
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.9}
        roughness={0.3}
        metalness={0.7}
        toneMapped={false}
      />
    </mesh>
  )
}

function LitText({
  text,
  position,
  orbRef,
}: {
  text: string
  position: [number, number, number]
  orbRef: React.MutableRefObject<Mesh | null>
}) {
  const textRef = useRef<any>(null!)
  const base = useMemo(() => new Color('#2a1a40'), [])
  const lit = useMemo(() => new Color('#ff80ff'), [])
  const tmp = useMemo(() => new Color(), [])

  useFrame(() => {
    const orb = orbRef.current
    const m = textRef.current
    if (!orb || !m?.material) return
    // Both in game-group local space → distance works directly
    const dx = m.position.x - orb.position.x
    const dy = m.position.y - orb.position.y
    const dz = m.position.z - orb.position.z
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    const proximity = MathUtils.clamp(1 - d / 7, 0, 1)
    tmp.copy(base).lerp(lit, proximity)
    m.material.emissive = tmp
    m.material.emissiveIntensity = 0.25 + proximity * 3.6
    m.material.color = tmp
  })

  return (
    <Text
      ref={textRef}
      position={position}
      fontSize={0.85}
      letterSpacing={0.08}
      anchorX="center"
      anchorY="middle"
      outlineWidth={0}
    >
      {text}
      <meshStandardMaterial
        attach="material"
        color={base}
        emissive={base}
        emissiveIntensity={0.25}
        roughness={0.6}
        metalness={0.15}
        toneMapped={false}
      />
    </Text>
  )
}

export default function Game({ active, onDeath, onScoreTick }: Props) {
  const { camera } = useThree()
  const groupRef = useRef<Group>(null!)
  const orbRef = useRef<Mesh>(null!)
  const orbGlowRef = useRef<Mesh>(null!)
  const orbLightRef = useRef<PointLight>(null!)

  const obstacles = useRef<ObstacleState[]>(
    Array.from({ length: POOL_SIZE }, () => ({
      x: 0,
      y: 999,
      z: 0,
      kind: 0,
      color: new Color(0xffffff),
      spin: 0,
      spinSpeed: 0,
      alive: false,
    }))
  )

  const speedRef = useRef(10)
  const survivalRef = useRef(0)
  const scoreTickRef = useRef(0)
  const deadRef = useRef(false)
  const spawnTimerRef = useRef(0)

  // Scattered 3D texts — positioned throughout the vertical play column
  const texts = useMemo(() => {
    return Array.from({ length: 14 }, (_, i) => {
      const txt = LIT_TEXTS[i % LIT_TEXTS.length]
      // spread across x and z, y distributed across the rising column
      const x = (Math.random() - 0.5) * 8
      const y = -10 + (i / 14) * 24 + (Math.random() - 0.5) * 2
      const z = -3 - Math.random() * 9
      return { text: txt, position: [x, y, z] as [number, number, number], key: i }
    })
  }, [])

  useEffect(() => {
    if (active) {
      deadRef.current = false
      survivalRef.current = 0
      speedRef.current = 10
      spawnTimerRef.current = 0
      for (const o of obstacles.current) o.alive = false
      onScoreTick(0)
    }
  }, [active, onScoreTick])

  useFrame((state, delta) => {
    if (!active) return
    const px = state.pointer.x
    const py = state.pointer.y
    const t = state.clock.elapsedTime

    // Camera settles at game position, looking forward
    camera.position.x = MathUtils.damp(camera.position.x, 0, 3, delta)
    camera.position.y = MathUtils.damp(camera.position.y, 0, 3, delta)
    camera.position.z = MathUtils.damp(camera.position.z, GAME_Z, 2.2, delta)
    camera.lookAt(0, 0, GAME_Z - 10)

    if (groupRef.current) {
      // Group origin at camera position (x=0, y=0, z=GAME_Z)
      groupRef.current.position.set(0, 0, GAME_Z)
    }

    // Orb: mouse x/y inside play-area bounds
    const tx = px * PLAY_WIDTH
    const ty = py * PLAY_HEIGHT
    if (orbRef.current) {
      orbRef.current.position.x = MathUtils.damp(orbRef.current.position.x, tx, 12, delta)
      orbRef.current.position.y = MathUtils.damp(
        orbRef.current.position.y,
        ty + Math.sin(t * 2.3) * 0.04,
        12,
        delta
      )
      orbRef.current.position.z = PLAYER_Z
      orbRef.current.scale.setScalar(0.18 + Math.sin(t * 6) * 0.015)
    }
    if (orbGlowRef.current && orbRef.current) {
      orbGlowRef.current.position.copy(orbRef.current.position)
      orbGlowRef.current.scale.setScalar(0.55 + Math.sin(t * 4) * 0.06)
    }
    if (orbLightRef.current && orbRef.current) {
      orbLightRef.current.position.copy(orbRef.current.position)
    }

    if (deadRef.current) return

    // Difficulty: rise speed scales with survival time
    speedRef.current = Math.min(28, 10 + survivalRef.current * 0.55)
    survivalRef.current += delta

    scoreTickRef.current += delta
    if (scoreTickRef.current > 0.1) {
      scoreTickRef.current = 0
      onScoreTick(survivalRef.current)
    }

    // Spawn
    const spawnInterval = Math.max(0.10, 0.32 - survivalRef.current * 0.004)
    spawnTimerRef.current += delta
    while (spawnTimerRef.current > spawnInterval) {
      spawnTimerRef.current -= spawnInterval
      const free = obstacles.current.find((o) => !o.alive)
      if (free) randomizeObstacle(free)
    }

    // Update obstacles — rise bottom→top, check collision with orb
    const orbPos = orbRef.current?.position
    let hit = false
    for (const o of obstacles.current) {
      if (!o.alive) continue
      o.y += speedRef.current * delta
      o.spin += o.spinSpeed * delta
      if (o.y > DESPAWN_Y) {
        o.alive = false
        continue
      }
      if (orbPos) {
        const dy = Math.abs(o.y - orbPos.y)
        if (dy < 0.55) {
          const dz = Math.abs(o.z - orbPos.z)
          if (dz < 1.3) {
            const dx = Math.abs(o.x - orbPos.x)
            if (dx < 0.85) hit = true
          }
        }
      }
    }

    if (hit) {
      deadRef.current = true
      onDeath(survivalRef.current)
    }
  })

  return (
    <group ref={groupRef}>
      {/* Player orb: bright core + soft halo + point light */}
      <mesh ref={orbRef}>
        <sphereGeometry args={[1, 24, 24]} />
        <meshBasicMaterial color="#ffffff" toneMapped={false} />
      </mesh>
      <mesh ref={orbGlowRef}>
        <sphereGeometry args={[1, 24, 24]} />
        <meshBasicMaterial
          color="#ff80ff"
          transparent
          opacity={0.35}
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <pointLight ref={orbLightRef} intensity={8} distance={14} decay={1.6} color="#ff9aff" />

      {/* 3D texts scattered across the rising column, lit by the orb */}
      {texts.map((t) => (
        <LitText key={t.key} text={t.text} position={t.position} orbRef={orbRef} />
      ))}

      {/* Obstacle pool */}
      {obstacles.current.map((_, i) => (
        <Obstacle key={i} state={obstacles} index={i} />
      ))}
    </group>
  )
}
