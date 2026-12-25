import { useEffect, useRef, useState, type ReactNode } from 'react'
import { parseGames, type Line } from './lib/pgn'
import { emptyHistory, loadHistory, type History } from './lib/history'
import { loadAnalyses, type FullGame } from './lib/analyze'
import { buildBook, trapsFor } from './lib/book'
import { lichessCards, loadPuzzles, ownCards, type PCard } from './lib/puzzles'
import { milestone, ratingHistory, type Milestone, type Pick } from './lib/recommend'
import { startSync } from './lib/sync'
import { resolveChessUsername } from './lib/account'
import { pushOfferable, subscribeToPush } from './lib/push'
import { emptyLearn, type LearnData } from './lib/learn'
import { emptyLessons, type LessonFile } from './lib/lessons'
import { nextSkill, progress } from './lib/mastery'
import { SKILLS, skillById, skillCards } from './lib/skills'
import { go, useRoute } from './lib/route'
import { CoachCard } from './components/CoachCard'
import { LineDrill } from './modes/LineDrill'
import { TrapCards } from './modes/TrapCards'
import { Puzzles } from './modes/Puzzles'
import { Analysis } from './modes/Analysis'
import { Spar } from './modes/Spar'
import { Ideas } from './modes/Ideas'
import { OpeningBook } from './modes/OpeningBook'
import { SkillPage } from './modes/SkillPage'
import { Lesson } from './modes/Lesson'
import { PlayOut } from './modes/PlayOut'
import { Games } from './modes/Games'
import { NextRung } from './modes/NextRung'
import { Selftest } from './modes/Selftest'
import { Discover } from './modes/Discover'
import { PlayLine } from './modes/PlayLine'
import { SiteNav } from './components/SiteNav'

const SELFTEST = new URLSearchParams(location.search).has('selftest')
// pages a mode was opened from, and so goes back to
const isHub = (route: string) => /^(|games|skill\/.*)$/.test(route)
type Toast = { id: number; text: string }

// when his games were last fetched — home screen only, no spinners (006)
function LastSynced({ at }: { at: number }) {
  const [, force] = useState(0)
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 30000)
    return () => clearInterval(t)
  }, [])
  if (!at) return <>fetching your games</>
  const min = Math.floor((Date.now() - at) / 60000)
  return <>games checked {min < 1 ? 'just now' : `${min} min ago`}</>
}

export default function App() {
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading')
  const [lines, setLines] = useState<Line[]>([])
  const [traps, setTraps] = useState<Line[]>([])
  const [learn, setLearn] = useState<LearnData>(emptyLearn())
  const historyRef = useRef<History>(emptyHistory())
  const [lessons, setLessons] = useState<LessonFile>(emptyLessons())
  const route = useRoute()
  const hub = useRef('')
  if (isHub(route)) hub.current = route
  const [toasts, setToasts] = useState<Toast[]>([])
  const [syncedAt, setSyncedAt] = useState(0)
  const [unseenN, setUnseenN] = useState(0)
  const [focus, setFocus] = useState<string | undefined>() // coach deep-link: drill this line first
  const [tactics, setTactics] = useState<PCard[]>([])
  const [own, setOwn] = useState<PCard[]>([])
  const [analysedN, setAnalysedN] = useState(0)
  const [rung, setRung] = useState(0) // sparring ladder, see Spar.tsx — localStorage
  const [ms, setMs] = useState<Milestone | null>(null) // real rating off the archives
  const [games, setGames] = useState<FullGame[]>([]) // every synced game, for the rating and the opening book
  const [chessUser, setChessUser] = useState('') // this account's chess.com username
  const [pushable, setPushable] = useState(false) // show the "notify me" link (026)
  const toastId = useRef(0)

  useEffect(() => setPushable(pushOfferable()), [])

  // Rating ladder from the synced archives — read once the account's username
  // is known, shown in the home header and reused by the coach's pitch, so
  // neither refetches it. Gated on chessUser: ratingHistory needs to know whose
  // side of each game to read, and before 028's fix this raced that resolution.
  useEffect(() => {
    if (!chessUser) return
    ;(async () => {
      const months: string[] = await fetch('/api/data/archives')
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => [])
      const games: FullGame[] = (
        await Promise.all(
          months.map((m) =>
            fetch(`/api/data/archives/${m}`)
              .then((r) => (r.ok ? r.json() : { games: [] }))
              .catch(() => ({ games: [] })),
          ),
        )
      ).flatMap((a) => a.games ?? [])
      setGames(games)
      setMs(milestone(ratingHistory(games, chessUser)))
    })()
  }, [chessUser])

  // home-card "N new" count and his own tactics cards — both refreshed each time
  // we land on a hub page, so a game analyzed this session is dealable straight after
  useEffect(() => {
    if (!isHub(route)) return
    fetch('/api/data/sync-state')
      .then((r) => (r.ok ? r.json() : {}))
      .then((s: { unseen?: string[] }) => setUnseenN(s.unseen?.length ?? 0))
      .catch(() => {})
    loadAnalyses().then((s) => {
      const games = Object.values(s.games)
      setOwn(ownCards(games))
      setAnalysedN(games.length)
    })
    setRung(+(localStorage.getItem('cm.rung') ?? 0) || 0)
  }, [route])

  // Multi-account: this login's chess.com username (prompted once, then
  // stored) has to resolve before sync knows whose games to pull.
  useEffect(() => {
    let stop: (() => void) | undefined
    let cancelled = false
    void resolveChessUsername().then((name) => {
      if (cancelled) return
      setChessUser(name)
      stop = startSync(name, {
        onArrivals: (msgs) =>
          setToasts((t) => [...t, ...msgs.map((text) => ({ id: ++toastId.current, text }))]),
        onSynced: setSyncedAt,
      })
    })
    return () => {
      cancelled = true
      stop?.()
    }
  }, [])

  useEffect(() => {
    ;(async () => {
      try {
        const [rep, trp, hist, puz, lrn, les] = await Promise.all([
          fetch('/data/repertoire.pgn').then((r) => r.text()),
          fetch('/data/traps.pgn').then((r) => r.text()),
          loadHistory(),
          loadPuzzles(),
          fetch('/data/learn.json').then((r) => r.json()),
          fetch('/data/lessons.json').then((r) => r.json()),
        ])
        setLines(parseGames(rep))
        setTraps(parseGames(trp))
        setTactics(lichessCards(puz))
        setLearn(lrn)
        setLessons(les)
        historyRef.current = hist
        setState('ready')
      } catch (e) {
        console.error(e)
        setState('error')
      }
    })()
  }, [])

  if (state === 'loading') return <div className="center dim">Setting up the board…</div>
  if (state === 'error')
    return (
      <div className="center bad">The lessons and lines didn’t load. Check your connection, then reload the page.</div>
    )

  const h = historyRef.current
  // coach and next-rung picks name a mode; a line to deal first rides beside it
  const goPick = (m: Pick['mode'], focusLine?: string, only?: boolean, system?: string) => {
    setFocus(focusLine)
    go(only ? 'puzzles/own' : system ? `${m}/${system}` : m)
  }
  const open = (r: string) => {
    setFocus(undefined)
    go(r)
  }
  const exit = () => go(hub.current)

  const [page, arg = '', arg2 = ''] = route.split('/')

  // Toasts float over every mode — non-blocking, stay until clicked (006)
  const toastStack = (
    <div className="toasts">
      {toasts.map((t) => (
        <button
          key={t.id}
          className="toast"
          onClick={() => setToasts((ts) => ts.filter((x) => x.id !== t.id))}
        >
          {t.text} <span className="dim">Dismiss</span>
        </button>
      ))}
    </div>
  )
  const wrap = (view: ReactNode) => (
    <>
      <SiteNav page={page} />
      <main>{view}</main>
      {toastStack}
    </>
  )
  const skill = skillById(arg)
  if (SELFTEST)
    return wrap(<Selftest lines={lines} traps={traps} tactics={tactics} learn={learn} lessons={lessons} />)
  if (page === 'lines') {
    // the drill indexes into its own list, so a single system's lines renumber
    const some = arg ? lines.filter((l) => l.system === arg).map((l, idx) => ({ ...l, idx })) : lines
    if (some.length)
      return wrap(<LineDrill key={route} lines={some} history={h} learn={learn} focus={focus} onExit={exit} />)
  }
  const systemLines = (s?: string) => lines.filter((l) => l.system === s)
  if (page === 'traps') {
    const some = skill?.system ? trapsFor(buildBook(systemLines(skill.system)), traps) : traps
    return wrap(<TrapCards key={route} traps={some} history={h} onExit={exit} />)
  }
  if (page === 'puzzles')
    return wrap(
      <Puzzles key={route} lichess={tactics} own={own} history={h} ownOnly={arg === 'own'} onExit={exit} />,
    )
  if (page === 'practice' && skill)
    return wrap(
      <Puzzles key={route} lichess={skillCards(skill, tactics)} own={[]} history={h} skill={skill} onExit={exit} />,
    )
  if (page === 'lesson' && skill && lessons.lessons[skill.id])
    return wrap(<Lesson key={route} skill={skill} steps={lessons.lessons[skill.id]} history={h} onExit={() => go('skill/' + skill.id)} />)
  if (page === 'playout' && skill && lessons.playouts[skill.id]?.[+arg2])
    return wrap(<PlayOut key={route} skill={skill} setup={lessons.playouts[skill.id][+arg2]} history={h} onExit={() => go('skill/' + skill.id)} />)
  if (page === 'analysis') return wrap(<Analysis lines={lines} user={chessUser} onExit={exit} />)
  if (page === 'spar') return wrap(<Spar lines={lines} user={chessUser} onExit={exit} />)
  if (page === 'nextrung')
    return wrap(<NextRung lines={lines} ms={ms} user={chessUser} onGo={goPick} onExit={exit} />)
  if (page === 'play' && lines.length)
    return wrap(
      <PlayLine key={route} lines={lines} history={h} learn={learn} user={chessUser} first={arg ? lines[+arg] : undefined} onOpen={open} onExit={exit} />,
    )
  if (page === 'discover') return wrap(<Discover lines={lines} user={chessUser} onExit={exit} />)
  if (page === 'games')
    return wrap(
      <Games ms={ms} unseen={unseenN} analysed={analysedN} own={own.length} rung={rung} tactics={tactics.length} onOpen={open} onExit={() => go('')} />,
    )

  const hasLesson = (id: string) => !!lessons.lessons[id]
  const states = Object.fromEntries(SKILLS.map((s) => [s.id, progress(s, h, lines, traps, hasLesson(s.id))]))
  if (page === 'skill' && skill?.system && systemLines(skill.system).length)
    return wrap(
      <OpeningBook
        key={route}
        skill={skill}
        prog={states[skill.id]}
        all={lines}
        lines={systemLines(skill.system)}
        traps={traps}
        games={games}
        user={chessUser}
        history={h}
        learn={learn}
        cards={skillCards(skill, tactics).length}
        onDrill={(line) => goPick('lines', line, false, skill.system)}
        onOpen={open}
        onExit={() => go('')}
      />,
    )
  if (page === 'skill' && skill)
    return wrap(
      <SkillPage
        key={route}
        skill={skill}
        prog={states[skill.id]}
        lessons={lessons}
        cards={skillCards(skill, tactics).length}
        onOpen={open}
        onExit={() => go('')}
      />,
    )

  const mastered = Object.values(states).filter((s) => s.state === 'mastered').length
  return wrap(
    <div className="home">
      <header className="title">
        <div>
          <h1>{ms ? `You are ${ms.rating} in ${ms.timeClass}. The next stop is ${ms.next}.` : 'Learn an idea, practise it, then find it in your own games.'}</h1>
          <p className="who">
            {mastered} of {SKILLS.length} ideas mastered.
            {chessUser && <> Playing as {chessUser}, <LastSynced at={syncedAt} />.</>}
          </p>
        </div>
        <CoachCard history={h} unseen={unseenN} lines={lines} ms={ms} onGo={goPick} />
      </header>
      <Ideas
        states={states}
        next={nextSkill(states, hasLesson)}
        games={unseenN ? `${unseenN} to review` : ms ? `${ms.next - ms.rating} points to ${ms.next}` : 'analysis and sparring'}
        onOpen={open}
      />
      <footer className="homefoot">
        <span>
          Ideas drawn from Capablanca, Chernev, Fischer and Rozman, taught here in our own words and positions.
        </span>
        {pushable && (
          <button className="tiny" onClick={() => void subscribeToPush().then((ok) => ok && setPushable(false))}>
            Notify me if I go quiet
          </button>
        )}
      </footer>
    </div>,
  )
}
