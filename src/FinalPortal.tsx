import { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, ShaderMaterial, Color } from 'three'

type Props = { position?: [number, number, number] }

const vert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const frag = /* glsl */ `
  uniform float uTime;
  uniform vec3 uA;
  uniform vec3 uB;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv - 0.5;
    float r = length(p);
    float a = atan(p.y, p.x);
    float swirl = sin(a * 6.0 + uTime * 2.0 - r * 14.0);
    float rings = sin(r * 40.0 - uTime * 3.0) * 0.5 + 0.5;
    vec3 col = mix(uA, uB, swirl * 0.5 + 0.5);
    col *= rings;
    float edge = smoothstep(0.5, 0.0, r);
    col *= edge * 2.5;
    gl_FragColor = vec4(col, edge);
  }
`

export default function FinalPortal({ position = [0, 0, 0] }: Props) {
  const group = useRef<Group>(null!)
  const mat = useRef<ShaderMaterial>(null!)

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uA: { value: new Color('#ff00ff') },
      uB: { value: new Color('#00ffff') },
    }),
    []
  )

  useFrame((state) => {
    if (mat.current) mat.current.uniforms.uTime.value = state.clock.elapsedTime
    if (group.current) {
      group.current.rotation.z = state.clock.elapsedTime * 0.2
    }
  })

  return (
    <group ref={group} position={position}>
      <mesh>
        <circleGeometry args={[6, 96]} />
        <shaderMaterial
          ref={mat}
          uniforms={uniforms}
          vertexShader={vert}
          fragmentShader={frag}
          transparent
          depthWrite={false}
        />
      </mesh>
      {/* Subtle outer glow rim */}
      <mesh position={[0, 0, -0.05]}>
        <ringGeometry args={[5.9, 6.3, 96]} />
        <meshBasicMaterial color="#ff80ff" transparent opacity={0.35} toneMapped={false} />
      </mesh>
    </group>
  )
}
