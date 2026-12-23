// The skills: every idea the app teaches, how the ideas connect, and which
// existing practice material feeds each one. Pure data plus lookups, so the
// selftest can walk it without React.
import type { PCard } from './puzzles'

export type Family = 'openings' | 'tactics' | 'mates' | 'plans' | 'winning'

export const FAMILIES: { id: Family; name: string }[] = [
  { id: 'openings', name: 'Openings' },
  { id: 'tactics', name: 'Tactics' },
  { id: 'mates', name: 'Mates' },
  { id: 'plans', name: 'Plans' },
  { id: 'winning', name: 'Winning' },
]

export interface Skill {
  id: string
  family: Family
  name: string
  blurb: string // the idea in one sentence
  fen: string // the position that stands for it
  system?: string // practised through this repertoire system's lines
  traps?: boolean // practised through the trap cards
  decks?: string[] // practised through these puzzle decks...
  themes?: string[] // ...or puzzles carrying any of these lichess themes
  need?: number // recent results needed before it can be mastered
}

export const SKILLS: Skill[] = [
  { id: 'first-ten', family: 'openings', name: 'First ten moves',
    blurb: 'Take the center, bring out every piece, and castle before you attack.',
    fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQ1RK1 b kq - 0 5' },
  { id: 'italian', family: 'openings', name: 'Italian', system: 'Italian', decks: ['italian'],
    blurb: 'Your White opening. The bishop on c4 aims at f7 from move three.',
    fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4' },
  { id: 'caro-kann', family: 'openings', name: 'Caro-Kann', system: 'Caro-Kann', decks: ['caro-kann'],
    blurb: 'Your answer to 1.e4. A supported pawn on d5 and a bishop that gets out first.',
    fen: 'rnbqkbnr/pp2pppp/2p5/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 3' },
  { id: 'slav', family: 'openings', name: 'Slav', system: 'Slav', decks: ['slav'],
    blurb: 'Your answer to 1.d4. The same solid center as the Caro-Kann.',
    fen: 'rnbqkbnr/pp2pppp/2p5/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq - 0 3' },
  { id: 'bad-openings', family: 'openings', name: 'Punish bad openings', traps: true,
    blurb: 'Early queens and loose gambits lose to calm, exact replies.',
    fen: 'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2' },

  { id: 'forcing', family: 'tactics', name: 'Checks, captures, attacks', decks: ['mate1', 'mate2'],
    blurb: 'Look at the forcing moves first, for both sides, before every move.',
    fen: '6k1/5ppp/8/3r4/8/5Q2/5PPP/6K1 w - - 0 1' },
  { id: 'loose', family: 'tactics', name: 'Loose pieces', decks: ['hanging'],
    blurb: 'An undefended piece is a target. Find theirs and protect yours.',
    fen: '6k1/5ppp/8/n7/8/8/5PPP/3Q2K1 w - - 0 1' },
  { id: 'fork', family: 'tactics', name: 'Fork', decks: ['fork'], themes: ['fork'],
    blurb: 'One piece attacks two. Only one of them can leave.',
    fen: '3q1k2/6pp/4N3/8/8/8/5PPP/6K1 b - - 0 1' },
  { id: 'pin', family: 'tactics', name: 'Pin and skewer', decks: ['pin', 'skewer'], themes: ['pin', 'skewer'],
    blurb: 'Two pieces on one line. The front one cannot move, or must.',
    fen: '4k3/3q4/8/1B6/8/8/8/4K3 b - - 0 1' },
  { id: 'discovered', family: 'tactics', name: 'Discovered attack', decks: ['discovered'], themes: ['discoveredAttack', 'discoveredCheck'],
    blurb: 'Move one piece and another one behind it attacks as well.',
    fen: '4k3/8/8/8/q3B3/8/8/4R1K1 w - - 0 1' },
  { id: 'deflection', family: 'tactics', name: 'Deflection', themes: ['deflection', 'attraction', 'intermezzo'],
    blurb: 'Drag a piece off its job, or slip in a stronger move first.',
    fen: '2r3k1/3q1ppp/8/8/6Q1/8/5PPP/2R3K1 w - - 0 1' },

  { id: 'lone-king', family: 'mates', name: 'Mate a lone king', need: 3,
    blurb: 'Finish with two rooks, a queen or one rook, every time.',
    fen: '3k4/7R/6R1/8/8/8/8/6K1 w - - 0 1' },
  { id: 'back-rank', family: 'mates', name: 'Back rank', decks: ['backrank'], themes: ['backRankMate'],
    blurb: 'A king behind its own pawns has nowhere to go.',
    fen: '3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1' },
  { id: 'defender', family: 'mates', name: 'Remove the defender', themes: ['capturingDefender', 'deflection'],
    blurb: 'If one piece holds everything together, take it or chase it away.',
    fen: '5rk1/5ppp/5n2/6B1/8/3Q4/2B2PPP/6K1 w - - 0 1' },
  { id: 'pawn-cover', family: 'mates', name: 'Break the pawn cover', decks: ['f7'], themes: ['kingsideAttack', 'sacrifice'],
    blurb: 'Open the pawns in front of a castled king, then bring the queen.',
    fen: '5rk1/5p1p/5PpQ/8/8/8/5PPP/6K1 w - - 0 1' },

  { id: 'outposts', family: 'plans', name: 'Weak squares',
    blurb: 'A square no pawn can guard is a home for your knight.',
    fen: 'r4rk1/pp3p1p/3p2p1/3N4/4P3/8/PPP2PPP/R4RK1 w - - 0 1' },
  { id: 'structure', family: 'plans', name: 'Pawn structure',
    blurb: 'Pawns cannot go back. Know which are weak and where to break.',
    fen: '6k1/pp3ppp/8/3p4/3N4/4P3/PP3PPP/6K1 w - - 0 1' },
  { id: 'active', family: 'plans', name: 'Active pieces',
    blurb: 'Find your worst piece and give it a better square.',
    fen: '3r2k1/pp3ppp/8/8/8/8/PP1R1PPP/3R2K1 w - - 0 1' },
  { id: 'attack', family: 'plans', name: 'Attack the king', themes: ['kingsideAttack'],
    blurb: 'Bring more attackers than they have defenders, then open lines.',
    fen: 'r4rk1/ppp2ppp/8/6N1/8/3B4/PPP2PPP/R2Q2K1 w - - 0 1' },
  { id: 'defend', family: 'plans', name: 'Defend', // too few defensive puzzles in the current decks for a deal
    blurb: 'Meet the real threat, trade attackers, and make threats of your own.',
    fen: '5rk1/5ppp/5n2/8/7q/6P1/5P1P/3Q1RK1 w - - 0 1' },

  { id: 'trade', family: 'winning', name: 'Trade when ahead',
    blurb: 'Extra material counts for more as the other pieces come off.',
    fen: '2r3k1/5ppp/8/8/8/2R5/5PPP/2R3K1 w - - 0 1' },
  { id: 'king-pawn', family: 'winning', name: 'King and pawn', need: 3,
    blurb: 'Put your king in front of the pawn, then face the other king.',
    fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1' },
  { id: 'rook-endings', family: 'winning', name: 'Rook endings', need: 3,
    blurb: 'Build a bridge to win, or hold the third rank to draw.',
    fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1' },
  { id: 'masters', family: 'winning', name: 'Master games',
    blurb: 'Guess the move, then read why it was played.',
    fen: '1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17' },
]

// Each link is a real dependency or echo between two ideas, with the reason.
export const LINKS: [string, string, string][] = [
  ['first-ten', 'italian', 'the Italian is these rules in action'],
  ['first-ten', 'caro-kann', 'a center pawn with support behind it'],
  ['caro-kann', 'slav', 'the same pawn triangle against a different first move'],
  ['first-ten', 'bad-openings', 'most bad openings break one of these rules'],
  ['italian', 'forcing', 'the c4 bishop makes forcing moves on f7 early'],
  ['bad-openings', 'deflection', 'many traps drag the king or queen out'],
  ['slav', 'structure', 'the c6, d5 and e6 pawns decide your plans'],
  ['slav', 'outposts', 'solid pawns leave squares to fight over'],
  ['forcing', 'loose', 'captures start with pieces nobody guards'],
  ['forcing', 'deflection', 'a forcing move is how you drag a piece away'],
  ['loose', 'fork', 'forks work best on loose pieces'],
  ['loose', 'discovered', 'the hidden attacker needs a target'],
  ['fork', 'pin', 'both attack two pieces at once'],
  ['pin', 'discovered', 'both depend on pieces sharing a line'],
  ['fork', 'back-rank', 'a check on the back rank often hits something else'],
  ['pin', 'pawn-cover', 'a pinned pawn protects nothing'],
  ['back-rank', 'lone-king', 'the edge of the board is what traps a king'],
  ['back-rank', 'defender', 'the last guard of the rank is the target'],
  ['defender', 'pawn-cover', 'the f6 knight is often the real cover'],
  ['pawn-cover', 'king-pawn', 'if the attack fails, the pawns you gave up matter'],
  ['structure', 'active', 'pawns decide which pieces are good'],
  ['outposts', 'active', 'an outpost is the best square a knight can get'],
  ['outposts', 'attack', 'a knight near the king starts attacks'],
  ['active', 'defend', 'active pieces defend better than passive ones'],
  ['attack', 'defend', 'every attack leaves something behind'],
  ['trade', 'king-pawn', 'trades lead here, so know which endings win'],
  ['king-pawn', 'rook-endings', 'the king leads the pawn here too'],
  ['trade', 'masters', 'watch strong players make a small lead count'],
  ['rook-endings', 'masters', 'see the technique inside a real game'],
]

export const skillById = (id: string): Skill | undefined => SKILLS.find((s) => s.id === id)

export const neighbours = (id: string): { skill: Skill; why: string }[] =>
  LINKS.flatMap(([a, b, why]) => {
    const other = a === id ? b : b === id ? a : null
    const skill = other ? skillById(other) : undefined
    return skill ? [{ skill, why }] : []
  })

export const feeds = (s: Skill, c: PCard): boolean =>
  !c.own &&
  ((!!c.deck && !!s.decks?.includes(c.deck)) || !!s.themes?.some((t) => c.themes?.includes(t)))

export const skillCards = (s: Skill, cards: PCard[]): PCard[] => cards.filter((c) => feeds(s, c))
