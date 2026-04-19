import { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, Color, MathUtils } from 'three'

type Props = {
  zStart: number
  zEnd: number
  count?: number
}

export default function TunnelRings({ zStart, zEnd, count = 22 }: Props) {
  const group = useRef<Group>(null!)

  const rings = useMemo(() => {
    return Array.from({ length: count }, (_, i) => {
      const t = i / (count - 1)
      const z = MathUtils.lerp(zStart, zEnd, t)
      // rainbow along z
      const color = new Color().setHSL((t * 1.1) % 1, 0.95, 0.55)
      return {
        key: i,
        z,
        color,
        rot: Math.random() * Math.PI * 2,
        radius: 2.2 + Math.sin(i * 0.6) * 0.25,
      }
    })
  }, [zStart, zEnd, count])

  useFrame((state) => {
    if (!group.current) return
    const t = state.clock.elapsedTime
    const px = state.pointer.x
    const py = state.pointer.y

    group.current.children.forEach((child, i) => {
      const r = rings[i]
      if (!r) return
      child.rotation.z = r.rot + t * (0.2 + i * 0.015)
      const wave = Math.sin(t * 1.5 + i * 0.35) * 0.08
      const pointerPulse = Math.hypot(px, py) * 0.15
      child.scale.setScalar(1 + wave + pointerPulse)
    })

    // Gentle sway of whole tunnel toward pointer
    group.current.rotation.x = MathUtils.lerp(group.current.rotation.x, -py * 0.12, 0.06)
    group.current.rotation.y = MathUtils.lerp(group.current.rotation.y, px * 0.12, 0.06)
  })

  return (
    <group ref={group}>
      {rings.map((r) => (
        <mesh key={r.key} position={[0, 0, r.z]}>
          <torusGeometry args={[r.radius, 0.07, 20, 120]} />
          <meshStandardMaterial
            color={r.color}
            emissive={r.color}
            emissiveIntensity={1.8}
            roughness={0.35}
            metalness={0.6}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  )
}
