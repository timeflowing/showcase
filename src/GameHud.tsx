type Props = {
  visible: boolean
  gameOver: boolean
  score: number
  best: number
  onRetry: () => void
  onExit: () => void
}

export default function GameHud({ visible, gameOver, score, best, onRetry, onExit }: Props) {
  if (!visible) return null

  return (
    <div className="hud">
      <div className="hud-top">
        <div className="hud-score">
          <span className="hud-label">SURVIVED</span>
          <span className="hud-value">{score.toFixed(2)}s</span>
        </div>
        {best > 0 && (
          <div className="hud-best">
            BEST <b>{best.toFixed(2)}s</b>
          </div>
        )}
      </div>

      {!gameOver && (
        <div className="hud-hint">move with mouse · dodge the obstacles</div>
      )}

      {gameOver && (
        <div className="hud-gameover">
          <div className="go-panel">
            <h2 className="go-title">SIGNAL LOST</h2>
            <div className="go-stat">
              <span>YOU SURVIVED</span>
              <strong>{score.toFixed(2)}s</strong>
            </div>
            {best > 0 && (
              <div className="go-stat subtle">
                <span>BEST</span>
                <strong>{best.toFixed(2)}s</strong>
              </div>
            )}
            <div className="go-actions">
              <button className="go-btn primary" onClick={onRetry}>
                FALL AGAIN
              </button>
              <button className="go-btn" onClick={onExit}>
                EXIT
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
