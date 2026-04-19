import { useRef, useMemo, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { Float } from '@react-three/drei'
import { Group, Mesh, Color, MathUtils } from 'three'

type Props = { position?: [number, number, number] }

const projects = [
  { label: 'PROJECT 01', color: '#ff3ea5' },
  { label: 'PROJECT 02', color: '#3ef0ff' },
  { label: 'PROJECT 03', color: '#c8ff3e' },
  { label: 'PROJECT 04', color: '#ff8c3e' },
  { label: 'PROJECT 05', color: '#b43eff' },
]

type Shape = {
  label: string
  color: string
  x: number
  y: number
  z: number
  geom: number
  col: Color
}

function ProjectShape({ s }: { s: Shape }) {
  const mesh = useRef<Mesh>(null!)
  const [hovered, setHovered] = useState(false)
  const [clicked, setClicked] = useState(false)

  useFrame(() => {
    if (!mesh.current) return
    const target = clicked ? 2.2 : hovered ? 1.55 : 1
    mesh.current.scale.setScalar(
      MathUtils.lerp(mesh.current.scale.x, target, 0.18)
    )
  })

  const onOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    setHovered(true)
    document.body.style.cursor = 'pointer'
  }
  const onOut = () => {
    setHovered(false)
    document.body.style.cursor = 'crosshair'
  }
  const onDown = () => setClicked((c) => !c)

  return (
    <Float speed={2} rotationIntensity={2} floatIntensity={1.5}>
      <mesh
        ref={mesh}
        position={[s.x, s.y, s.z]}
        onPointerOver={onOver}
        onPointerOut={onOut}
        onPointerDown={onDown}
      >
        {s.geom === 0 ? (
          <octahedronGeometry args={[0.8, 0]} />
        ) : s.geom === 1 ? (
          <dodecahedronGeometry args={[0.8, 0]} />
        ) : (
          <tetrahedronGeometry args={[0.95, 0]} />
        )}
        <meshStandardMaterial
          color={s.col}
          emissive={s.col}
          emissiveIntensity={hovered ? 3.2 : 1.2}
          roughness={0.15}
          metalness={0.85}
          toneMapped={false}
        />
      </mesh>
    </Float>
  )
}

export default function FloatingProjects({ position = [0, 0, 0] }: Props) {
  const group = useRef<Group>(null!)

  const shapes = useMemo<Shape[]>(
    () =>
      projects.map((p, i) => {
        const angle = (i / projects.length) * Math.PI * 2
        return {
          ...p,
          x: Math.cos(angle) * 3.4,
          y: Math.sin(angle * 1.3) * 1.1,
          z: Math.sin(angle) * 3.4,
          geom: i % 3,
          col: new Color(p.color),
        }
      }),
    []
  )

  useFrame((state) => {
    if (!group.current) return
    // Rotate orbit, slightly biased by pointer x
    group.current.rotation.y = state.clock.elapsedTime * 0.15 + state.pointer.x * 0.4
    group.current.rotation.x = state.pointer.y * 0.2
  })

  return (
    <group ref={group} position={position}>
      {shapes.map((s, i) => (
        <ProjectShape key={i} s={s} />
      ))}
    </group>
  )
}
