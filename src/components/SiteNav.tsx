const PAGES = [
  { href: '', name: 'Learn', has: /^(|skill|lesson|playout|practice|lines|traps)$/ },
  { href: 'play', name: 'Play a line', has: /^play$/ },
  { href: 'puzzles', name: 'Tactics', has: /^puzzles$/ },
  { href: 'games', name: 'Your games', has: /^(games|analysis|spar|nextrung|discover)$/ },
]

// The way around, on every page. On a phone the links sit at the bottom of the
// screen, where a thumb reaches them.
export function SiteNav({ page }: { page: string }) {
  return (
    <header className="sitenav">
      <a className="brand" href="#/">Chess Master</a>
      <nav aria-label="Main">
        {PAGES.map((p) => (
          <a key={p.name} href={'#/' + p.href} aria-current={p.has.test(page) ? 'page' : undefined}>{p.name}</a>
        ))}
      </nav>
    </header>
  )
}
