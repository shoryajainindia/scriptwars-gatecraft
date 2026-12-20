'use strict';

window.GateCraft = window.GateCraft || {};

(function (GC) {
  /**
   * Branching Undo/Redo history stack storing compact deep-cloned graph snapshots.
   * Any new edit clears the redo stack so history stays consistent.
   */
  function createHistory(limit) {
    const maxSize = limit || 60;
    let undoStack = [];
    let redoStack = [];

    function push(snapshot) {
      undoStack.push(snapshot);
      if (undoStack.length > maxSize) {
        undoStack.shift();
      }
      redoStack = [];
    }

    function undo(currentSnapshot) {
      if (undoStack.length === 0) return null;
      redoStack.push(currentSnapshot);
      return undoStack.pop();
    }

    function redo(currentSnapshot) {
      if (redoStack.length === 0) return null;
      undoStack.push(currentSnapshot);
      return redoStack.pop();
    }

    function clear() {
      undoStack = [];
      redoStack = [];
    }

    function status() {
      return {
        canUndo: undoStack.length > 0,
        canRedo: redoStack.length > 0,
        undoCount: undoStack.length,
        redoCount: redoStack.length
      };
    }

    return { push, undo, redo, clear, status };
  }

  GC.history = { createHistory };
})(window.GateCraft);
