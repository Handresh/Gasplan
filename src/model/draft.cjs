(function (root, factory) {
  const project = typeof module === 'object' && module.exports
    ? require('./project.cjs')
    : root.GasPlan3D.project;
  const api = factory(project);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.draft = api;
  }
})(globalThis, function (projectApi) {
  'use strict';

  const STORAGE_KEY = 'gasplan3d:draft:v1';

  function loadDraft(storage = globalThis.localStorage) {
    if (!storage) return null;
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const envelope = JSON.parse(raw);
    if (envelope.schema !== 1 || !envelope.project) throw Error('El borrador guardado tiene un formato no reconocido');
    return {project:projectApi.normalizeProject(envelope.project), savedAt:envelope.savedAt || null};
  }

  function saveDraft(value, storage = globalThis.localStorage, now = new Date().toISOString()) {
    if (!storage) throw Error('El navegador no permite almacenamiento local');
    const normalized = projectApi.normalizeProject({...value,format:projectApi.FORMAT});
    storage.setItem(STORAGE_KEY, JSON.stringify({schema:1,savedAt:now,project:normalized}));
    return now;
  }

  return {STORAGE_KEY, loadDraft, saveDraft};
});
