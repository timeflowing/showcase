import { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useScroll, Float, Stars } from '@react-three/drei'
import { Group, Mesh, MathUtils, Color, PointLight, Vector3, AdditiveBlending } from 'three'
import PsychedelicBlob from './PsychedelicBlob'
import TunnelRings from './TunnelRings'
import FloatingProjects from './FloatingProjects'
import FinalPortal from './FinalPortal'
import Game from './Game'
import JourneyText from './JourneyText'

// --- journey layout (y-axis top→bottom) ---
// Camera drops down on y; each section sits at its own y-level with depth on z.
const CAM_Z = 7 // camera stays at this z the whole journey
const Y_START = 0
const Y_END = -22

const Y_HERO = 0
const Y_TUNNEL = -7
const Y_PROJECTS = -14
const Y_PORTAL = -21

const GAME_TRIGGER_OFFSET = 0.985

type Props = {
  gameMode: boolean
  onEnterGame: () => void
  onDeath: (score: number) => void
  onScoreTick: (score: number) => void
}

export default function Scene({ gameMode, onEnterGame, onDeath, onScoreTick }: Props) {
  const scroll = useScroll()
  const group = useRef<Group>(null!)
  const blob = useRef<Mesh>(null!)
  const cursorLight = useRef<PointLight>(null!)
  const cursorHaloInner = useRef<Mesh>(null!)
  const cursorHaloOuter = useRef<Mesh>(null!)
  const journeyGroupRef = useRef<Group>(null!)

  const palette = useMemo(
    () => [new Color('#ff3ea5'), new Color('#3ef0ff'), new Color('#b580ff'), new Color('#ffc93e')],
    []
  )

  const cursorTarget = useMemo(() => new Vector3(), [])
  const lookTarget = useMemo(() => new Vector3(), [])

  // Game-trigger "arming" — only fires once per scroll-to-bottom event.
  // Prevents re-triggering while the scroll offset damps down after exit.
  const triggerArmedRef = useRef(false)

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime
    const s = scroll.offset
    const px = state.pointer.x
    const py = state.pointer.y

    // Arm the trigger whenever scroll is well away from the bottom
    if (s < 0.9) triggerArmedRef.current = true

    // Auto-trigger game at the very end — only when armed
    if (!gameMode && s >= GAME_TRIGGER_OFFSET && triggerArmedRef.current) {
      triggerArmedRef.current = false
      onEnterGame()
    }

    if (!gameMode) {
      // --- CAMERA: drop down y-axis, fixed z, gentle pointer parallax ---
      const targetY = MathUtils.lerp(Y_START, Y_END, s)
      state.camera.position.y = MathUtils.damp(state.camera.position.y, targetY + py * 0.35, 6, delta)
      state.camera.position.x = MathUtils.damp(state.camera.position.x, px * 0.9, 4, delta)
      state.camera.position.z = MathUtils.damp(state.camera.position.z, CAM_Z, 4, delta)

      // Look forward at the current y-level, with subtle pointer aim
      lookTarget.set(px * 0.4, targetY + py * 0.2, 0)
      state.camera.lookAt(lookTarget)

      if (group.current) {
        group.current.rotation.y = MathUtils.damp(group.current.rotation.y, px * 0.06, 3, delta)
        group.current.rotation.x = MathUtils.damp(group.current.rotation.x, -py * 0.04, 3, delta)
      }

      // Journey cursor halo — floats just in front of current camera view
      cursorTarget.set(
        state.camera.position.x + px * 2.2,
        state.camera.position.y + py * 1.4,
        2.5
      )
      if (cursorLight.current) cursorLight.current.position.lerp(cursorTarget, 0.22)
      if (cursorHaloInner.current) {
        cursorHaloInner.current.position.lerp(cursorTarget, 0.22)
        const pulse = 0.07 + Math.sin(t * 5) * 0.008
        cursorHaloInner.current.scale.setScalar(pulse)
      }
      if (cursorHaloOuter.current) {
        cursorHaloOuter.current.position.lerp(cursorTarget, 0.18)
        const pulse = 0.22 + Math.sin(t * 3) * 0.025
        cursorHaloOuter.current.scale.setScalar(pulse)
      }
    }

    // Fade journey content when game mode activates
    if (journeyGroupRef.current) {
      const targetVisible = gameMode ? 0 : 1
      journeyGroupRef.current.traverse((obj: any) => {
        if (obj.material && 'opacity' in obj.material) {
          obj.material.transparent = true
          obj.material.opacity = MathUtils.damp(obj.material.opacity ?? 1, targetVisible, 3, delta)
        }
      })
    }

    // Palette cycling on fog + halo tint (runs in both modes)
    const idx = Math.floor(s * palette.length) % palette.length
    const nextIdx = (idx + 1) % palette.length
    const mixed = palette[idx].clone().lerp(palette[nextIdx], (s * palette.length) % 1)
    if (state.scene.fog) {
      ;(state.scene.fog as any).color.lerp(mixed.clone().multiplyScalar(0.06), 0.03)
    }
    if (cursorLight.current && !gameMode) {
      cursorLight.current.color.lerp(mixed, 0.04)
    }
  })

  return (
    <group ref={group}>
      <Stars radius={80} depth={50} count={3500} factor={3.5} saturation={0.9} fade speed={0.4} />

      {/* Journey content (hidden in game mode) */}
      <group ref={journeyGroupRef} visible={!gameMode}>
        <pointLight ref={cursorLight} intensity={5.5} distance={16} decay={1.4} color="#ff8aff" />
        <mesh ref={cursorHaloInner}>
          <sphereGeometry args={[1, 24, 24]} />
          <meshBasicMaterial
            color="#ffffff"
            transparent
            opacity={0.55}
            blending={AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        <mesh ref={cursorHaloOuter}>
          <sphereGeometry args={[1, 24, 24]} />
          <meshBasicMaterial
            color="#ff9ae8"
            transparent
            opacity={0.18}
            blending={AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>

        <Float speed={1.2} rotationIntensity={0.9} floatIntensity={1.1}>
          <PsychedelicBlob ref={blob} position={[2.1, Y_HERO + 0.4, -1.5]} scale={0.8} />
        </Float>

        {/* Tunnel: stacked in z at section y-level, camera sees it recede when it descends to Y_TUNNEL */}
        <group position={[0, Y_TUNNEL, 0]}>
          <TunnelRings zStart={1.5} zEnd={-11} count={22} />
        </group>

        <FloatingProjects position={[0, Y_PROJECTS, -2]} />
        <FinalPortal position={[0, Y_PORTAL, -3]} />

        {/* 3D text scattered through the scroll journey — lit by the cursor-halo orb */}
        {/* Hero region (y ≈ 0) */}
        <JourneyText
          text="CREATE"
          position={[-3.6, Y_HERO - 0.2, -0.5]}
          fontSize={1.3}
          orbRef={cursorHaloInner}
          litColor="#ff3ea5"
        />
        <JourneyText
          text="DREAM"
          position={[-2.4, Y_HERO - 2.6, -1.2]}
          fontSize={1.0}
          orbRef={cursorHaloInner}
          litColor="#ffc93e"
        />

        {/* Between hero and tunnel */}
        <JourneyText
          text="DEEPER"
          position={[2.2, Y_HERO - 4.4, -0.8]}
          fontSize={1.1}
          orbRef={cursorHaloInner}
          litColor="#3ef0ff"
        />

        {/* Tunnel region (y ≈ -7) */}
        <JourneyText
          text="INTO"
          position={[-3.2, Y_TUNNEL + 1.5, 2]}
          fontSize={0.85}
          orbRef={cursorHaloInner}
          litColor="#b580ff"
          floatIntensity={0.2}
        />
        <JourneyText
          text="THE"
          position={[3.2, Y_TUNNEL, 2]}
          fontSize={0.8}
          orbRef={cursorHaloInner}
          litColor="#ff80c6"
          floatIntensity={0.2}
        />
        <JourneyText
          text="VOID"
          position={[-2.8, Y_TUNNEL - 1.8, 2]}
          fontSize={0.95}
          orbRef={cursorHaloInner}
          litColor="#80ffd0"
          floatIntensity={0.2}
        />

        {/* Between tunnel and projects */}
        <JourneyText
          text="BUILD"
          position={[3.2, (Y_TUNNEL + Y_PROJECTS) / 2 + 1, -0.6]}
          fontSize={1.0}
          orbRef={cursorHaloInner}
          litColor="#ffc93e"
        />
        <JourneyText
          text="INFINITE"
          position={[-3.2, (Y_TUNNEL + Y_PROJECTS) / 2 - 1.5, -0.8]}
          fontSize={0.95}
          orbRef={cursorHaloInner}
          litColor="#3ef0ff"
        />

        {/* Projects region (y ≈ -14) — text behind orbiting shapes */}
        <JourneyText
          text="WORKS"
          position={[-3.8, Y_PROJECTS + 1.2, -4]}
          fontSize={1.2}
          orbRef={cursorHaloInner}
          litColor="#ff3ea5"
          floatIntensity={0.25}
        />
        <JourneyText
          text="FIVE"
          position={[3.6, Y_PROJECTS - 1.2, -4]}
          fontSize={0.9}
          orbRef={cursorHaloInner}
          litColor="#ffc93e"
          floatIntensity={0.25}
        />

        {/* Between projects and portal */}
        <JourneyText
          text="FALL"
          position={[-2.8, (Y_PROJECTS + Y_PORTAL) / 2, -1]}
          fontSize={1.4}
          orbRef={cursorHaloInner}
          litColor="#ff80ff"
        />
        <JourneyText
          text="THROUGH"
          position={[2.6, (Y_PROJECTS + Y_PORTAL) / 2 - 1.6, -1.2]}
          fontSize={1.0}
          orbRef={cursorHaloInner}
          litColor="#3ef0ff"
        />

        {/* Portal region — faint words orbiting the gateway */}
        <JourneyText
          text="BEYOND"
          position={[-4, Y_PORTAL + 1.2, -1.5]}
          fontSize={0.9}
          orbRef={cursorHaloInner}
          litColor="#b580ff"
          floatIntensity={0.3}
        />
        <JourneyText
          text="ENTER"
          position={[4, Y_PORTAL - 0.8, -1.5]}
          fontSize={1.0}
          orbRef={cursorHaloInner}
          litColor="#ff3ea5"
          floatIntensity={0.3}
        />
      </group>

      {/* Game — rendered only when active */}
      {gameMode && <Game active={gameMode} onDeath={onDeath} onScoreTick={onScoreTick} />}
    </group>
  )
}
