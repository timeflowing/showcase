import { useRef, useMemo, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { Text, Float } from '@react-three/drei'
import { Color, MathUtils, Mesh, Vector3 } from 'three'

type Props = {
  text: string
  position: [number, number, number]
  rotation?: [number, number, number]
  fontSize?: number
  /** Accent color when lit — defaults to hot magenta */
  litColor?: string
  /** The orb whose proximity brightens the text */
  orbRef: RefObject<Mesh | null>
  /** Max distance at which the text is fully lit */
  reach?: number
  /** Z-axis distance weight (lower = more forgiving on depth) */
  zWeight?: number
  /** How much the text floats/bobs (0 to disable) */
  floatIntensity?: number
}

/**
 * 3D text that sits in world space and brightens as the cursor-halo orb passes it.
 * Uses meshStandardMaterial so the orb's point light can also reflect realistically,
 * plus a proximity-driven emissive boost so it feels magical.
 */
export default function JourneyText({
  text,
  position,
  rotation = [0, 0, 0],
  fontSize = 1.4,
  litColor = '#ffaaff',
  orbRef,
  reach = 9,
  zWeight = 0.35,
  floatIntensity = 0.4,
}: Props) {
  const ref = useRef<any>(null!)
  const base = useMemo(() => new Color('#150a28'), [])
  const lit = useMemo(() => new Color(litColor), [litColor])
  const tmp = useMemo(() => new Color(), [])
  const worldPos = useMemo(() => new Vector3(), [])

  useFrame(() => {
    const orb = orbRef.current
    const m = ref.current
    if (!orb || !m || !m.material) return
    m.getWorldPosition(worldPos)
    // Weighted distance — depth is forgiving so the orb can light text even if in front/behind
    const dx = worldPos.x - orb.position.x
    const dy = worldPos.y - orb.position.y
    const dz = (worldPos.z - orb.position.z) * zWeight
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    const proximity = MathUtils.clamp(1 - d / reach, 0, 1)
    const eased = proximity * proximity // quadratic ease-in for a sharper falloff
    tmp.copy(base).lerp(lit, eased)
    m.material.emissive = tmp
    m.material.emissiveIntensity = 0.15 + eased * 4.2
    m.material.color.copy(tmp)
  })

  const textNode = (
    <Text
      ref={ref}
      position={position}
      rotation={rotation}
      fontSize={fontSize}
      letterSpacing={0.06}
      anchorX="center"
      anchorY="middle"
      outlineWidth={0}
    >
      {text}
      <meshStandardMaterial
        attach="material"
        color={base}
        emissive={base}
        emissiveIntensity={0.15}
        roughness={0.5}
        metalness={0.35}
        toneMapped={false}
      />
    </Text>
  )

  if (floatIntensity <= 0) return textNode
  return (
    <Float speed={1.1} rotationIntensity={0.25} floatIntensity={floatIntensity}>
      {textNode}
    </Float>
  )
}
