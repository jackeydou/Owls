// The few lines only the home page's scenes need. The rest of its copy is in
// en.mjs, which llms-full.txt and the structured data share.
export default {
  handOver: 'Hand it to the Router',
  takeBack: 'Take it all back',
  nightTitle: ['Night falls.', 'Everyone', 'gets to work.'],
  nightText:
    'Pick a request. The Router splits it up and sends each part to an owl. When one needs your OK, it waits for you.',
  legend: 'Lantern lit: working. Star: done.',
  you: 'You',
  waiting: 'Waiting for your OK',
  timer: 'Press ⌥ Space, or click the clock.',
  timerPaused: 'Paused',
  timerLabel: 'Start or pause the focus timer'
}

// Which wave of workers stops to ask, per scenario in `t.demo.scenarios`.
export const APPROVAL_WAVE = [1, 2, 1]
