#!/usr/bin/env node
// Check public/data/lessons.json with chess.js and Stockfish:
//   - every position and move is legal, and a "#" really is mate
//   - every find-the-move answer is the engine's choice, clearly ahead of the
//     second-best move, so a good alternative is never marked wrong
//   - every play-out can really be won, or held
//     node scripts/validate-lessons.mjs
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Chess } from 'chess.js'

const MS = 250 // engine time per position
const CLEAR = 150 // centipawns between the answer and the next best move

const file = JSON.parse(readFileSync(new URL('../public/data/lessons.json', import.meta.url), 'utf8'))
let failures = 0
let checked = 0
const fail = (m) => (failures++, console.log('FAIL ' + m))

const sf = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-18-lite-single.js'])
const waiting = []
let buf = []
createInterface({ input: sf.stdout }).on('line', (l) => {
  buf.push(l)
  if (waiting.length && waiting[0].until(l)) {
    const w = waiting.shift()
    w.resolve(buf)
    buf = []
  }
})
const ask = (cmd, until) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Stockfish did not answer: ' + cmd)), 15000)
    waiting.push({ until, resolve: (b) => (clearTimeout(t), resolve(b)) })
    sf.stdin.write(cmd + '\n')
  })
await ask('uci', (l) => l === 'uciok')
await ask('setoption name MultiPV value 2\nisready', (l) => l === 'readyok')

// The side that just moved must not still be in check: Stockfish refuses to
// search such a position, and chess.js doesn't object to it.
function impossible(fen) {
  const [board, turn] = fen.split(' ')
  try {
    return new Chess(`${board} ${turn === 'w' ? 'b' : 'w'} - - 0 1`).inCheck()
  } catch {
    return true
  }
}

async function top2(fen) {
  const out = await ask(`position fen ${fen}\ngo movetime ${MS}`, (l) => l.startsWith('bestmove'))
  const slot = {}
  for (const l of out) {
    const m = l.match(/multipv (\d+).* score (cp|mate) (-?\d+).* pv (\S+)/)
    if (m) slot[m[1]] = { mv: m[4], cp: m[2] === 'cp' ? +m[3] : Math.sign(+m[3] || -1) * (10000 - Math.abs(+m[3])) }
  }
  return [slot[1], slot[2]]
}

for (const [id, steps] of Object.entries(file.lessons))
  for (const [i, s] of steps.entries()) {
    const at = `${id} step ${i + 1}`
    let c
    try {
      c = new Chess(s.fen)
    } catch (e) {
      fail(`${at}: bad position, ${e.message}`)
      continue
    }
    if (impossible(s.fen)) {
      fail(`${at}: the side not to move is in check`)
      continue
    }
    if ((c.turn() === 'w' ? 'White' : 'Black') !== s.as) fail(`${at}: it is not ${s.as} to move`)
    if (s.kind === 'choose') {
      if (s.options.filter((o) => o.ok).length !== 1) fail(`${at}: needs exactly one right option`)
      if (s.options.some((o) => !o.why)) fail(`${at}: an option has no reason`)
      checked++
      continue
    }
    if (s.moves.length % 2 === 0) fail(`${at}: must end on his own move`)
    for (const [k, san] of s.moves.entries()) {
      if (s.kind === 'find' && k % 2 === 0) {
        const [a, b] = await top2(c.fen())
        const best = new Chess(c.fen()).move({ from: a.mv.slice(0, 2), to: a.mv.slice(2, 4), promotion: a.mv[4] })
        // two mates at different speeds are 1-2 points apart; the faster one is still the answer
        const mates = a.cp > 9000 && b && b.cp > 9000
        if (best.san !== san) fail(`${at}: answer ${san}, but Stockfish plays ${best.san} (${a.cp})`)
        else if (b && !mates && a.cp - b.cp < CLEAR) fail(`${at}: ${san} is only ${a.cp - b.cp} better than ${b.mv}`)
        else if (mates && a.cp === b.cp) fail(`${at}: ${san} and ${b.mv} mate equally fast`)
      }
      try {
        const m = c.move(san)
        if (m.san !== san) fail(`${at}: ${san} should be written ${m.san}`)
      } catch {
        fail(`${at}: ${san} is not legal`)
        break
      }
    }
    checked++
  }

for (const [id, list] of Object.entries(file.playouts))
  for (const p of list) {
    if (impossible(p.fen)) {
      fail(`${id} / ${p.name}: the side not to move is in check`)
      continue
    }
    const [a] = await top2(p.fen)
    const mine = (p.fen.split(' ')[1] === 'w' ? 'White' : 'Black') === p.as ? a.cp : -a.cp
    if (p.goal === 'win' ? mine < 400 : Math.abs(mine) > 60) fail(`${id} / ${p.name}: goal is ${p.goal}, engine says ${mine}`)
    checked++
  }

sf.kill()
console.log(`${checked} steps and play-outs checked, ${failures} failing`)
process.exit(failures ? 1 : 0)
