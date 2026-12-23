const ROLE: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }

// A printed diagram: a still position, no chessground instance behind it. The
// piece art is chessground's own stylesheet, so it matches the real board.
export function Diagram({ fen, flip = false }: { fen: string; flip?: boolean }) {
  const pieces = fen
    .split(' ')[0]
    .split('/')
    .flatMap((row, r) => {
      let f = 0
      const out: { ch: string; f: number; r: number }[] = []
      for (const ch of row) {
        if (/\d/.test(ch)) f += +ch
        else out.push({ ch, f: f++, r })
      }
      return out
    })
  // <piece> is chessground's own tag, which React doesn't know, so it goes in as
  // markup. Everything in it is a role, a colour and two numbers worked out here.
  const html = pieces
    .map((p) => {
      const at = (n: number) => (flip ? 7 - n : n) * 12.5
      const colour = p.ch === p.ch.toUpperCase() ? 'white' : 'black'
      return `<piece class="${ROLE[p.ch.toLowerCase()]} ${colour}" style="left:${at(p.f)}%;top:${at(p.r)}%"></piece>`
    })
    .join('')
  return <span className="cg-wrap diagram" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />
}
