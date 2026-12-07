import { useEffect, useMemo, useRef, useState } from 'react'

const IMAGE_ROOT = '/images/'
const SEGMENT_SIZE = 360 / 7
const snowflakes = Array.from({ length: 34 }, (_, index) => ({
  id: index,
  left: (index * 29 + 7) % 100,
  size: 3 + ((index * 7) % 8),
  duration: 5.5 + ((index * 11) % 45) / 10,
  delay: -((index * 17) % 90) / 10,
  drift: -26 + ((index * 13) % 52),
}))

const confettiPieces = Array.from({ length: 48 }, (_, index) => {
  const angle = (index / 48) * Math.PI * 2
  const distance = 115 + ((index * 19) % 145)
  return {
    id: index,
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance - 52,
    rotation: (index * 137) % 720 - 360,
    delay: (index % 8) * 0.025,
    color: ['#ffbe18', '#ef3434', '#55c6c3', '#fff0c6', '#2b8b4a', '#ff826e'][index % 6],
  }
})

async function apiRequest(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(payload.error || 'Bir şeyler ters gitti. Tekrar dene.')
    error.status = response.status
    throw error
  }
  return payload
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return reduced
}

function BackgroundMusic() {
  const audioRef = useRef(null)
  const [isPlaying, setIsPlaying] = useState(false)

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return undefined
    audio.volume = 0.35

    const activationEvents = ['touchend', 'pointerup', 'click', 'keydown']
    const resumeOnInteraction = (event) => {
      if (event.target instanceof Element && event.target.closest('.music-toggle')) return
      if (audio.paused) audio.play().catch(() => {})
    }
    const stopListening = () => {
      for (const type of activationEvents) {
        window.removeEventListener(type, resumeOnInteraction, true)
      }
    }

    // A mobile tap activates playback on release, not on pointerdown.
    for (const type of activationEvents) {
      window.addEventListener(type, resumeOnInteraction, { capture: true, passive: true })
    }
    audio.addEventListener('play', stopListening, { once: true })
    if (audio.paused) audio.play().catch(() => {})
    else stopListening()

    return () => {
      stopListening()
      audio.removeEventListener('play', stopListening)
    }
  }, [])

  const toggle = () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      audio.play().catch(() => {})
    } else {
      audio.pause()
      setIsPlaying(false)
    }
  }

  return (
    <>
      <audio
        ref={audioRef}
        src="/audio/song.mp3"
        loop
        autoPlay
        preload="auto"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />
      <button
        className="music-toggle"
        type="button"
        onClick={toggle}
        aria-label={isPlaying ? 'Müziği duraklat' : 'Müziği çal'}
        title={isPlaying ? 'Müziği duraklat' : 'Müziği çal'}
      >
        <span aria-hidden="true">{isPlaying ? '♫' : '♪'}</span>
      </button>
    </>
  )
}

function Snowfall() {
  return (
    <div className="snowfall" aria-hidden="true">
      {snowflakes.map((flake) => (
        <span
          className="snowflake"
          key={flake.id}
          style={{
            '--snow-left': `${flake.left}%`,
            '--snow-size': `${flake.size}px`,
            '--snow-duration': `${flake.duration}s`,
            '--snow-delay': `${flake.delay}s`,
            '--snow-drift': `${flake.drift}px`,
          }}
        />
      ))}
    </div>
  )
}

function ConfettiBurst() {
  return (
    <div className="confetti-burst" aria-hidden="true">
      <span className="confetti-flash" />
      {confettiPieces.map((piece) => (
        <span
          className="confetti-piece"
          key={piece.id}
          style={{
            '--confetti-x': `${piece.x}px`,
            '--confetti-y': `${piece.y}px`,
            '--confetti-rotation': `${piece.rotation}deg`,
            '--confetti-delay': `${piece.delay}s`,
            '--confetti-color': piece.color,
          }}
        />
      ))}
    </div>
  )
}

function FestiveLights() {
  const glows = [
    { left: '12.5%', top: '50%', color: '#ff514b', delay: '-.4s' },
    { left: '29%', top: '35%', color: '#ffc23f', delay: '-1.7s' },
    { left: '42%', top: '43%', color: '#77ddb1', delay: '-2.5s' },
    { left: '58%', top: '34%', color: '#ff5754', delay: '-.9s' },
    { left: '75%', top: '34%', color: '#49bdf7', delay: '-2.1s' },
    { left: '91%', top: '48%', color: '#ffc23f', delay: '-1.3s' },
  ]

  return (
    <div className="festive-lights" aria-hidden="true">
      <img src={`${IMAGE_ROOT}lights.png`} alt="" />
      {glows.map((glow, index) => (
        <span
          className="bulb-glow"
          key={index}
          style={{ '--left': glow.left, '--top': glow.top, '--color': glow.color, '--delay': glow.delay }}
        />
      ))}
    </div>
  )
}

function CornerBranches({ dense = false }) {
  return (
    <div className={`corner-branches ${dense ? 'corner-branches--dense' : ''}`} aria-hidden="true">
      <img className="branch branch--left" src={`${IMAGE_ROOT}branch.png`} alt="" />
      <img className="branch branch--right" src={`${IMAGE_ROOT}branch.png`} alt="" />
    </div>
  )
}

function FireplaceScene() {
  return (
    <div className="fireplace-scene" aria-label="Yılbaşı süsleriyle dekore edilmiş şömine">
      <img className="mantle-decor" src={`${IMAGE_ROOT}mantle-decor.png`} alt="" />
      <img className="fireplace" src={`${IMAGE_ROOT}fireplace.png`} alt="" />
      <div className="firebox" aria-hidden="true">
        <img className="fire" src={`${IMAGE_ROOT}fire.png`} alt="" />
        <span className="spark spark--one" />
        <span className="spark spark--two" />
        <span className="spark spark--three" />
        <span className="spark spark--four" />
        <span className="spark spark--five" />
        <span className="spark spark--six" />
        <span className="spark spark--seven" />
        <span className="spark spark--eight" />
      </div>
      <img className="stocking stocking--red" src={`${IMAGE_ROOT}stocking-red.png`} alt="" />
      <img className="stocking stocking--green" src={`${IMAGE_ROOT}stocking-green.png`} alt="" />
    </div>
  )
}

function LoginScreen({ onLogin }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const inputRef = useRef(null)

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (isSubmitting) return
    setError('')
    setIsSubmitting(true)
    try {
      await onLogin(code.trim())
    } catch (requestError) {
      setError(requestError.message)
      inputRef.current?.focus()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="screen login-screen">
      <FestiveLights />
      <Snowfall />
      <CornerBranches dense />
      <div className="login-content">
        <h1 className="display-title login-title">Lut Kavmi<br />Hediyeleşme<br />2027</h1>
        <FireplaceScene />
        <form className="code-card" onSubmit={handleSubmit} noValidate>
          <label htmlFor="personal-code">Kişisel kodun</label>
          <input
            ref={inputRef}
            id="personal-code"
            name="personal-code"
            type="text"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Kodunu gir"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck="false"
            enterKeyHint="go"
            disabled={isSubmitting}
            aria-describedby={error ? 'code-error' : undefined}
            aria-invalid={Boolean(error)}
          />
          <p className={`form-message ${error ? 'form-message--visible' : ''}`} id="code-error" role="alert">
            {error || '\u00a0'}
          </p>
          <button className="primary-button" type="submit" disabled={isSubmitting || !code.trim()}>
            {isSubmitting ? 'Kontrol ediliyor…' : 'Çekilişe gir'}
          </button>
        </form>
      </div>
    </main>
  )
}

function Wheel({ participants, rotation, duration, onTransitionEnd }) {
  const facePositions = useMemo(() => participants.map((participant, index) => {
    const angle = index * SEGMENT_SIZE - 90
    const radians = (angle * Math.PI) / 180
    const radius = 33.5
    return {
      ...participant,
      left: 50 + Math.cos(radians) * radius,
      top: 50 + Math.sin(radians) * radius,
    }
  }), [participants])

  return (
    <div className="wheel-stage">
      <div className="wheel-shadow" aria-hidden="true" />
      <div
        className="wheel-rotor"
        style={{ '--rotation': `${rotation}deg`, '--spin-duration': `${duration}ms` }}
        onTransitionEnd={onTransitionEnd}
      >
        <div className="wheel-colors" />
        {facePositions.map((participant) => (
          <div
            className="face-frame"
            key={participant.name}
            style={{ '--face-left': `${participant.left}%`, '--face-top': `${participant.top}%` }}
          >
            <img src={`${IMAGE_ROOT}${participant.image}`} alt={participant.name} />
          </div>
        ))}
      </div>
      <img className="wood-ring" src={`${IMAGE_ROOT}wheel-ring.png`} alt="" aria-hidden="true" />
      <img className="wheel-hub" src={`${IMAGE_ROOT}wheel-hub.png`} alt="" aria-hidden="true" />
      <img className="wheel-pointer" src={`${IMAGE_ROOT}wheel-pointer.png`} alt="" aria-hidden="true" />
    </div>
  )
}

function WheelScreen({ participant, participants, onReveal, onResult }) {
  const reducedMotion = useReducedMotion()
  const [rotation, setRotation] = useState(0)
  const [duration, setDuration] = useState(3600)
  const [phase, setPhase] = useState('idle')
  const [error, setError] = useState('')
  const pendingResult = useRef(null)

  const spin = async () => {
    if (phase !== 'idle') return
    setError('')
    setPhase('requesting')
    try {
      const result = await onReveal()
      const selectedIndex = participants.findIndex((item) => item.name === result.name)
      if (selectedIndex === -1) throw new Error('Sonuç çarkta bulunamadı.')
      pendingResult.current = result
      const targetMod = ((-selectedIndex * SEGMENT_SIZE) % 360 + 360) % 360
      const nextDuration = reducedMotion ? 80 : 3600
      setDuration(nextDuration)
      setPhase('spinning')
      setRotation((current) => {
        const currentMod = ((current % 360) + 360) % 360
        const adjustment = (targetMod - currentMod + 360) % 360
        return current + (reducedMotion ? 0 : 5 * 360) + adjustment
      })
      if (reducedMotion) window.setTimeout(() => onResult(result), nextDuration + 30)
    } catch (requestError) {
      setError(requestError.message)
      setPhase('idle')
    }
  }

  const finishSpin = () => {
    if (phase !== 'spinning' || reducedMotion || !pendingResult.current) return
    onResult(pendingResult.current)
  }

  const buttonLabel = phase === 'requesting'
    ? 'Hazırlanıyor…'
    : phase === 'spinning'
      ? 'Dönüyor…'
      : 'Çarkı çevir'

  return (
    <main className="screen wheel-screen">
      <FestiveLights />
      <Snowfall />
      <CornerBranches />
      <div className="wheel-content">
        <h1 className="display-title wheel-title">Hazır mısın, {participant.name}?</h1>
        <p className="wheel-kicker">Hediye alacağın kişiyi keşfet</p>
        <Wheel participants={participants} rotation={rotation} duration={duration} onTransitionEnd={finishSpin} />
        <button className="primary-button spin-button" type="button" onClick={spin} disabled={phase !== 'idle'}>
          {buttonLabel}
        </button>
        <p className={`spin-error ${error ? 'spin-error--visible' : ''}`} role="alert">
          {error || '\u00a0'}
        </p>
        <div className="gift-wrap" aria-hidden="true">
          <img src={`${IMAGE_ROOT}gifts.png`} alt="" />
        </div>
      </div>
    </main>
  )
}

function ResultScreen({ result, onLogout }) {
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const logout = async () => {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      await onLogout()
    } finally {
      setIsLoggingOut(false)
    }
  }

  return (
    <main className="screen result-screen">
      <FestiveLights />
      <CornerBranches />
      <ConfettiBurst />
      <div className="result-content">
        <h1 className="display-title result-title">Hediye alacağın kişi</h1>
        <section className="recipient-card" aria-label={`Hediye alacağın kişi: ${result.name}`}>
          <div className="recipient-photo-wrap">
            <img className="recipient-photo" src={`${IMAGE_ROOT}${result.image}`} alt={result.name} />
          </div>
          <p className="recipient-name">{result.name}</p>
        </section>
        <button className="logout-button" type="button" onClick={logout} disabled={isLoggingOut}>
          {isLoggingOut ? 'Çıkış yapılıyor…' : 'Çıkış yap'}
        </button>
        <div className="gift-wrap result-gifts" aria-hidden="true">
          <img src={`${IMAGE_ROOT}gifts.png`} alt="" />
        </div>
      </div>
    </main>
  )
}

function LoadingScreen() {
  return (
    <main className="screen wheel-screen loading-screen" aria-busy="true">
      <FestiveLights />
      <CornerBranches />
      <p>Hediyeleşme hazırlanıyor…</p>
    </main>
  )
}

export default function App() {
  const [view, setView] = useState('loading')
  const [session, setSession] = useState(null)
  const [result, setResult] = useState(null)

  const applySession = (payload) => {
    setSession(payload)
    if (payload.revealed && payload.result) {
      setResult(payload.result)
      setView('result')
    } else {
      setResult(null)
      setView('wheel')
    }
  }

  useEffect(() => {
    let active = true
    apiRequest('/api/session')
      .then((payload) => { if (active) applySession(payload) })
      .catch(() => { if (active) setView('login') })
    return () => { active = false }
  }, [])

  const login = async (code) => {
    const payload = await apiRequest('/api/login', { method: 'POST', body: { code } })
    applySession(payload)
  }

  const reveal = async () => {
    const payload = await apiRequest('/api/reveal', { method: 'POST' })
    return payload.result
  }

  const showResult = (revealedResult) => {
    setResult(revealedResult)
    setView('result')
  }

  const logout = async () => {
    await apiRequest('/api/logout', { method: 'POST' })
    setSession(null)
    setResult(null)
    setView('login')
  }

  return (
    <div className="app-shell">
      <BackgroundMusic />
      {view === 'loading' && <LoadingScreen />}
      {view === 'login' && <LoginScreen onLogin={login} />}
      {view === 'wheel' && session && (
        <WheelScreen
          participant={session.participant}
          participants={session.wheel}
          onReveal={reveal}
          onResult={showResult}
        />
      )}
      {view === 'result' && result && <ResultScreen result={result} onLogout={logout} />}
    </div>
  )
}
