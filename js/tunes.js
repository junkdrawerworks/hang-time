// The walls Free hang has ready, packed as js/code.js does it, with a time between balls of their own. tools/tune.mjs found
// them and measured them, and nobody has picked them by ear. The last number is the seconds between two beats, which is for
// that and for the tests: every knock lands on one, or as good as.
export const TUNES = [
  ['First wall', '3.5|9,16.2|||w35d00,w65404,w38n0,w08502,w2c003,w9df00,w7ec0|', 0.2],
  ['Slow walk', '1.5|1,16.2|||w35f03,w46a02,w76704,w2e003||2.4', 0.4],
  ['Tape drum', '1.5|10,16.2|||w3bf00,t5b30,w89802,wa7f0,wb9603|', 0.2],
  ['Waltz', '3|4,16.2|||w18j03,w4430,w9990,e5801,w6a700||1.5', 0.25],
  ['Rush hour', '2.5|5.5,16.2|||w34g00,w57d02,w88h0,w5bg0,wabb00,w3em00,w7em02||0.9', 0.15],
];
export const tuneOf = wall => TUNES.findIndex(t => t[1] === wall); // which of them a wall is, just as it came, or -1
