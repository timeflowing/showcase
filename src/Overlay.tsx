export default function Overlay() {
  return (
    <>
      <section className="page page-hero">
        <div className="hero-stack">
          <h1 className="title">
            <span className="glitch" data-text="ABSOLUTE">ABSOLUTE</span>
            <span className="subline">SKILL · SHOWCASE</span>
          </h1>
          <p className="scroll-hint">scroll ↓</p>
        </div>
      </section>

      <section className="page page-about">
        <div className="panel left">
          <h2>WHO</h2>
          <p>
            Creative developer fluent in pixels, shaders, and caffeine.
            I build things that shouldn&rsquo;t be possible in a browser.
          </p>
        </div>
      </section>

      <section className="page page-skills">
        <div className="panel right">
          <h2>WHAT</h2>
          <ul className="skills">
            <li>WebGL · GLSL</li>
            <li>React · TypeScript</li>
            <li>Three.js · R3F</li>
            <li>Motion · Interaction</li>
            <li>Design systems</li>
          </ul>
        </div>
      </section>

      <section className="page page-projects">
        <div className="panel center">
          <h2>WORKS</h2>
          <p>Five orbiting artifacts. Each one a universe.</p>
        </div>
      </section>

      <section className="page page-contact">
        <div className="panel center">
          <h2>ENTER THE PORTAL</h2>
          <p className="lead">
            keep scrolling <span className="arrow">▾</span> to fall through it
          </p>
          <p className="contact">
            <a href="mailto:hello@example.com">hello@example.com</a>
          </p>
          <p className="tiny">made with three.js · shaders · vibes</p>
        </div>
      </section>
    </>
  )
}
