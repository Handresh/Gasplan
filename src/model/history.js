(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.history = api;
  }
})(globalThis, function () {
  'use strict';

  function createHistory(initialState, options = {}) {
    const maxEntries = Math.max(2, Math.floor(Number(options.maxEntries) || 40));
    let entries = [JSON.stringify(initialState)];
    let index = 0;

    function push(state) {
      const serialized = JSON.stringify(state);
      if (serialized === entries[index]) return false;
      entries = entries.slice(0, index + 1);
      entries.push(serialized);
      if (entries.length > maxEntries) {
        entries.shift();
      }
      index = entries.length - 1;
      return true;
    }

    function undo() {
      if (index <= 0) return null;
      index -= 1;
      return JSON.parse(entries[index]);
    }

    function redo() {
      if (index >= entries.length - 1) return null;
      index += 1;
      return JSON.parse(entries[index]);
    }

    function reset(state) {
      entries = [JSON.stringify(state)];
      index = 0;
    }

    return {
      push,
      undo,
      redo,
      reset,
      canUndo: () => index > 0,
      canRedo: () => index < entries.length - 1,
      size: () => entries.length,
      index: () => index
    };
  }

  return { createHistory };
});
