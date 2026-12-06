import { AnimatePresence, motion, type Transition } from 'motion/react'
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

/**
 * Safe reduced-motion media-query hook that gracefully handles environments
 * where window.matchMedia is missing or partially stubbed.
 */
export function useSafeReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
    return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)')?.matches)
  })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (!query) return
    setReduced(Boolean(query.matches))
    const onChange = (event: MediaQueryListEvent) => setReduced(Boolean(event.matches))
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    }
    if (typeof query.addListener === 'function') {
      query.addListener(onChange)
      return () => query.removeListener(onChange)
    }
  }, [])

  return reduced
}

/**
 * Tactile Carbon motion grammar for Muse Web.
 * Critically damped springs and exponential deceleration — zero playful bounce,
 * immediate physical responsiveness, exits always brisker than entrances.
 */
export const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const
export const EASE_IN_OUT_SMOOTH = [0.65, 0, 0.35, 1] as const
export const EASE_EXIT = [0.4, 0, 1, 1] as const

export const SPRING_PILL: Transition = {
  type: 'spring',
  stiffness: 480,
  damping: 38,
  mass: 0.82,
}

export const SPRING_CONTROL: Transition = {
  type: 'spring',
  stiffness: 540,
  damping: 40,
  mass: 0.75,
}

export const SPRING_LAYOUT: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 38,
  mass: 0.9,
}

export const SPRING_POPOVER: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 36,
  mass: 0.72,
}

export const VIEW_TRANSITION: Transition = {
  duration: 0.24,
  ease: EASE_OUT_EXPO,
}

export const ITEM_STAGGER_STEP = 0.028
export const ITEM_STAGGER_CAP = 0.17

export function itemStaggerDelay(index: number): number {
  return Math.min(index * ITEM_STAGGER_STEP, ITEM_STAGGER_CAP)
}

/**
 * Tracks pointer coordinates inside a matte carbon surface via CSS custom properties
 * (--mx, --my, --sheen) without triggering React re-renders.
 */
export function useCarbonSheen<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const frame = useRef(0)

  const onPointerMove = useCallback((event: ReactPointerEvent<T>) => {
    if (event.pointerType !== 'mouse') return
    const node = ref.current
    if (!node) return
    const clientX = event.clientX
    const clientY = event.clientY
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const rect = node.getBoundingClientRect()
      const x = clientX - rect.left
      const y = clientY - rect.top
      node.style.setProperty('--mx', `${x.toFixed(1)}px`)
      node.style.setProperty('--my', `${y.toFixed(1)}px`)
      node.style.setProperty('--sheen', '1')
    })
  }, [])

  const onPointerLeave = useCallback(() => {
    cancelAnimationFrame(frame.current)
    ref.current?.style.setProperty('--sheen', '0')
  }, [])

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  return {
    ref,
    sheenProps: {
      onPointerMove,
      onPointerLeave,
    },
  }
}

const rollingVariants = {
  enter: (dir: 1 | -1) => ({
    y: dir > 0 ? '62%' : '-62%',
    opacity: 0,
    filter: 'blur(2px)',
  }),
  center: {
    y: '0%',
    opacity: 1,
    filter: 'blur(0px)',
  },
  exit: (dir: 1 | -1) => ({
    y: dir > 0 ? '-62%' : '62%',
    opacity: 0,
    filter: 'blur(2px)',
  }),
}

/**
 * Mechanical odometer-style vertical digit roll for live numeric readouts.
 * Renders only active characters in the DOM so textContent stays exact and accessible.
 */
export function RollingDigits({
  value,
  direction = 1,
  className,
}: {
  value: string
  direction?: 1 | -1
  className?: string
}) {
  const reduced = useSafeReducedMotion()
  const [track, setTrack] = useState<{ prev: string; dir: 1 | -1 }>({ prev: value, dir: direction })

  if (track.prev !== value) {
    const prevNum = Number(track.prev.replace(/[^0-9.-]/g, ''))
    const nextNum = Number(value.replace(/[^0-9.-]/g, ''))
    const nextDir: 1 | -1 =
      Number.isFinite(prevNum) && Number.isFinite(nextNum) && prevNum !== nextNum
        ? (nextNum > prevNum ? 1 : -1)
        : direction
    setTrack({ prev: value, dir: nextDir })
  }

  const chars = Array.from(value)
  const dir = track.dir

  if (reduced) {
    return <span className={className}>{value}</span>
  }

  return (
    <span className={`rolling-digits ${className ?? ''}`}>
      {chars.map((char, index) => {
        // Right-aligned slot index keeps tens/ones columns aligned when digit count changes
        const slot = chars.length - index
        const isDigit = char >= '0' && char <= '9'
        if (!isDigit) {
          return (
            <span key={`sep-${slot}-${char}`} className="rolling-char">
              {char}
            </span>
          )
        }
        return (
          <span key={`slot-${slot}`} className="rolling-slot">
            <AnimatePresence mode="popLayout" initial={false} custom={dir}>
              <motion.span
                key={char}
                custom={dir}
                className="rolling-char"
                variants={rollingVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.24, ease: EASE_OUT_EXPO }}
              >
                {char}
              </motion.span>
            </AnimatePresence>
          </span>
        )
      })}
    </span>
  )
}
