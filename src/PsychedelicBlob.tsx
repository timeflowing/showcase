import { forwardRef, useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Mesh, ShaderMaterial, IcosahedronGeometry, Color } from 'three'

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uDistort;
  varying vec3 vNormal;
  varying vec3 vPosition;

  // classic simplex noise (3D) - Ashima
  vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
  vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}

  float snoise(vec3 v){
    const vec2 C = vec2(1.0/6.0, 1.0/3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + 2.0*C.xxx;
    vec3 x3 = x0 - D.yyy;
    i = mod(i, 289.0);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 1.0/7.0;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z *ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ *ns.x + ns.yyyy;
    vec4 y = y_ *ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0)*2.0 + 1.0;
    vec4 s1 = floor(b1)*2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
  }

  void main() {
    vNormal = normal;
    float n = snoise(normal * 1.5 + uTime * 0.4);
    float displacement = n * uDistort;
    vec3 newPos = position + normal * displacement;
    vPosition = newPos;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(newPos, 1.0);
  }
`

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;
  varying vec3 vNormal;
  varying vec3 vPosition;

  void main() {
    float n = sin(vPosition.x * 2.0 + uTime) * 0.5 + 0.5;
    float m = cos(vPosition.y * 2.0 - uTime * 0.7) * 0.5 + 0.5;
    vec3 col = mix(uColorA, uColorB, n);
    col = mix(col, uColorC, m);
    // Fresnel rim
    float fres = pow(1.0 - abs(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0))), 2.0);
    col += fres * vec3(1.0, 0.6, 1.0) * 1.2;
    gl_FragColor = vec4(col, 1.0);
  }
`

type Props = {
  position?: [number, number, number]
  scale?: number
}

const PsychedelicBlob = forwardRef<Mesh, Props>(({ position = [0, 0, 0], scale = 1 }, ref) => {
  const matRef = useRef<ShaderMaterial>(null!)

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uDistort: { value: 0.45 },
      uColorA: { value: new Color('#ff00aa') },
      uColorB: { value: new Color('#00eaff') },
      uColorC: { value: new Color('#ffee00') },
    }),
    []
  )

  const geom = useMemo(() => new IcosahedronGeometry(1.4, 64), [])

  useFrame((state) => {
    const t = state.clock.elapsedTime
    const px = state.pointer.x
    const py = state.pointer.y
    const pointerMag = Math.min(1, Math.hypot(px, py))

    if (matRef.current) {
      matRef.current.uniforms.uTime.value = t
      // base breathing distort + pointer adds chaos
      matRef.current.uniforms.uDistort.value =
        0.35 + Math.sin(t * 0.5) * 0.2 + pointerMag * 0.35
    }

    // Mesh looks toward cursor + mild wobble
    const mesh = (ref as any)?.current
    if (mesh) {
      mesh.rotation.y += (px * 0.8 - mesh.rotation.y) * 0.05
      mesh.rotation.x += (-py * 0.6 - mesh.rotation.x) * 0.05
    }
  })

  return (
    <mesh ref={ref} position={position} scale={scale} geometry={geom}>
      <shaderMaterial
        ref={matRef}
        uniforms={uniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
      />
    </mesh>
  )
})

export default PsychedelicBlob
