import { useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { ScrollControls, Scroll, Preload } from '@react-three/drei'
import { EffectComposer, Bloom, ChromaticAberration, Vignette } from '@react-three/postprocessing'
import { BlendFunction } from 'postprocessing'
import { Vector2 } from 'three'
import Scene from './Scene'
import Overlay from './Overlay'
import GameHud from './GameHud'
import BlockShooter from './BlockShooter'
import './App.css'

export default function App() {
  const [gameMode, setGameMode] = useState(false)
  const [gameOver, setGameOver] = useState(false)
  const [score, setScore] = useState(0)
  const [shooterMode, setShooterMode] = useState(false)
  const bestRef = useRef(0)

  const handleEnterGame = () => {
    if (!gameMode) setGameMode(true)
  }
  const handleDeath = (s: number) => {
    bestRef.current = Math.max(bestRef.current, s)
    setScore(s)
    setGameOver(true)
  }
  const handleRetry = () => {
    setGameOver(false)
    setScore(0)
    // Force a re-activation cycle so Game resets
    setGameMode(false)
    requestAnimationFrame(() => setGameMode(true))
  }
  const handleExit = () => {
    setGameOver(false)
    setGameMode(false)
    setScore(0)
    // Scroll back up so the game-trigger threshold doesn't immediately re-fire
    requestAnimationFrame(() => {
      const scrollable = document.querySelector<HTMLElement>('[data-scroll-root], .scroll')
      // ScrollControls renders a scroll container; find the scrollable div
      const divs = Array.from(document.querySelectorAll<HTMLDivElement>('div'))
      const scroller = divs.find((d) => {
        const s = getComputedStyle(d)
        return (s.overflowY === 'auto' || s.overflowY === 'scroll') && d.scrollHeight > d.clientHeight
      })
      if (scroller) scroller.scrollTop = 0
      if (scrollable) scrollable.scrollTop = 0
    })
  }

  if (shooterMode) {
    return <BlockShooter onExit={() => setShooterMode(false)} />
  }

  return (
    <div className={gameMode ? 'app game-active' : 'app'}>
      <Canvas
        camera={{ position: [0, 0, 7], fov: 55, near: 0.1, far: 200 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        dpr={[1, 2]}
      >
        <color attach="background" args={['#05030b']} />
        <fog attach="fog" args={['#05030b', 14, 48]} />
        <ambientLight intensity={0.25} />
        <directionalLight position={[6, 10, 4]} intensity={0.6} color="#ffd4ff" />
        <pointLight position={[-8, 4, 2]} intensity={1.2} color="#ff3ea5" distance={30} decay={1.4} />
        <pointLight position={[8, -4, 2]} intensity={1.2} color="#3ef0ff" distance={30} decay={1.4} />

        <ScrollControls pages={5} damping={0.25} enabled={!gameMode}>
          <Scene
            gameMode={gameMode}
            onEnterGame={handleEnterGame}
            onDeath={handleDeath}
            onScoreTick={setScore}
          />
          <Scroll html style={{ width: '100%' }}>
            <Overlay />
          </Scroll>
        </ScrollControls>

        <Preload all />

        <EffectComposer multisampling={4}>
          <Bloom
            intensity={1.1}
            luminanceThreshold={0.25}
            luminanceSmoothing={0.85}
            mipmapBlur
          />
          <ChromaticAberration
            offset={new Vector2(0.0008, 0.0008)}
            radialModulation={false}
            modulationOffset={0}
            blendFunction={BlendFunction.NORMAL}
          />
          <Vignette eskil={false} offset={0.2} darkness={0.85} />
        </EffectComposer>
      </Canvas>

      <GameHud
        visible={gameMode}
        gameOver={gameOver}
        score={score}
        best={bestRef.current}
        onRetry={handleRetry}
        onExit={handleExit}
      />

      {!gameMode && (
        <button
          onClick={() => setShooterMode(true)}
          style={{
            position: 'fixed',
            top: 16,
            right: 16,
            zIndex: 50,
            padding: '10px 18px',
            background: 'linear-gradient(135deg, #ff3ea5, #3ef0ff)',
            color: '#fff',
            border: 'none',
            borderRadius: 8,
            cursor: 'pointer',
            fontSize: 13,
            fontWeight: 700,
            letterSpacing: 1,
            boxShadow: '0 4px 20px rgba(255,62,165,0.4)',
          }}
        >
          🎮 PLAY BLOCK SHOOTER
        </button>
      )}
    </div>
  )
}
