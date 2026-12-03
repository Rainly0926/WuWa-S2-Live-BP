(function (root) {
  'use strict';
  const stages = [
    { phase: 'ban', round: 1, players: [1, 2, 2, 1] },
    { phase: 'pick', round: 1, players: [1, 2, 2, 1, 1, 2, 2, 1] },
    { phase: 'ban', round: 2, players: [1, 2, 2, 1] },
    { phase: 'pick', round: 2, players: [1, 2, 2, 1, 1, 2, 2, 1, 1, 2] },
  ];
  const picks = players => players.map((player, index) => ({
    phase: 'pick', player, round: Math.floor(index / 6) + 1,
  }));
  const sequences = {
    ban_pick: stages.flatMap(({ phase, round, players }) => players.map(player => ({ phase, player, round }))),
    pick_only: picks([2,1,2,2,1,1,1,2,2,1,1,2,2,1,1,2,2,1]),
    decider_p1first: picks([1,1,1,2,2,2,1,1,1,2,2,2,1,1,1,2,2,2]),
    decider_p2first: picks([2,2,2,1,1,1,2,2,2,1,1,1,2,2,2,1,1,1]),
  };
  function sequenceFor(mode) {
    return Object.hasOwn(sequences, mode) ? sequences[mode] : sequences.ban_pick;
  }
  function stageBoundaries(mode) {
    const turns = sequenceFor(mode);
    if (mode === 'decider_p1first' || mode === 'decider_p2first') return [3, 6, 9, 12, 15];
    return turns.flatMap((turn, index) => {
      const previous = turns[index - 1];
      return previous && (turn.phase !== previous.phase || turn.round !== previous.round) ? [index] : [];
    });
  }
  const api = { sequenceFor, stageBoundaries };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JiuyuBPRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
