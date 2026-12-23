(function (root) {
  'use strict';
  const stages = [
    { phase: 'ban', round: 1, players: [1, 2, 1, 2] },
    { phase: 'pick', round: 1, players: [1, 2, 2, 1, 1, 2, 2, 1, 1, 2] },
    { phase: 'ban', round: 2, players: [2, 1, 1, 2] },
    { phase: 'pick', round: 2, players: [2, 1, 1, 2, 2, 1, 1, 2] },
  ];
  const picks = players => players.map((player, index) => ({
    phase: 'pick', player, round: Math.floor(index / 6) + 1,
  }));
  const sequences = {
    ban_pick: stages.flatMap(({ phase, round, players }) => players.map(player => ({ phase, player, round }))),
    decider_p1first: picks([1,1,1,2,2,2,1,1,1,2,2,2,1,1,1,2,2,2]),
  };
  function normalizeMode(mode) {
    if (mode === 'decider' || mode === 'decider_p1first' || mode === 'decider_p2first') return 'decider_p1first';
    return 'ban_pick';
  }
  function isDeciderMode(mode) {
    return normalizeMode(mode) === 'decider_p1first';
  }
  function sequenceFor(mode) {
    return sequences[normalizeMode(mode)];
  }
  function stageBoundaries(mode) {
    const normalized = normalizeMode(mode);
    const turns = sequences[normalized];
    if (normalized === 'decider_p1first') return [3, 6, 9, 12, 15];
    return turns.flatMap((turn, index) => {
      const previous = turns[index - 1];
      return previous && (turn.phase !== previous.phase || turn.round !== previous.round) ? [index] : [];
    });
  }
  const api = { sequenceFor, stageBoundaries, normalizeMode, isDeciderMode };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JiuyuBPRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
