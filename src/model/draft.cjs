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
  const LIBRARY_KEY = 'gasplan3d:projects:v1';
  const ACTIVE_PROJECT_KEY = 'gasplan3d:active-project:v1';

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

  function readLibraryEnvelope(storage = globalThis.localStorage) {
    if (!storage) return {schema:1, entries:[]};
    const raw = storage.getItem(LIBRARY_KEY);
    if (!raw) return {schema:1, entries:[]};
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.schema !== 1 || !Array.isArray(parsed.entries)) {
      throw Error('La biblioteca local de proyectos tiene un formato no reconocido');
    }
    return {schema:1, entries:parsed.entries.filter(entry => entry && typeof entry.id === 'string' && entry.project)};
  }

  function writeLibraryEnvelope(entries, storage = globalThis.localStorage) {
    if (!storage) throw Error('El navegador no permite almacenamiento local');
    storage.setItem(LIBRARY_KEY, JSON.stringify({schema:1, entries}));
  }

  function summarizeProjectEntry(entry) {
    const project = entry.project || {};
    const segments = Array.isArray(project.segments) ? project.segments : [];
    const powerKw = segments.reduce((sum, seg) => sum + (seg?.applianceConnected ? Math.max(0, Number(seg.powerKw) || 0) : 0), 0);
    return {
      id: entry.id,
      name: String(project.name || 'Proyecto sin nombre'),
      address: String(project.sheet?.address || ''),
      gas: project.gas === 'GN' ? 'GN' : 'GLP',
      segmentCount: segments.length,
      powerKw,
      createdAt: entry.createdAt || entry.updatedAt || null,
      updatedAt: entry.updatedAt || entry.createdAt || null
    };
  }

  function generateProjectId(existingIds) {
    let candidate = '';
    do {
      candidate = 'proj-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    } while (existingIds.has(candidate));
    return candidate;
  }

  function listProjects(storage = globalThis.localStorage) {
    if (!storage) return [];
    const envelope = readLibraryEnvelope(storage);
    return envelope.entries
      .map(summarizeProjectEntry)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  function loadSavedProject(id, storage = globalThis.localStorage) {
    if (!storage || !id) return null;
    const envelope = readLibraryEnvelope(storage);
    const entry = envelope.entries.find(item => item.id === id);
    if (!entry) return null;
    return {
      id: entry.id,
      createdAt: entry.createdAt || entry.updatedAt || null,
      updatedAt: entry.updatedAt || entry.createdAt || null,
      project: projectApi.normalizeProject(entry.project)
    };
  }

  function saveProjectEntry(value, options = {}) {
    const {
      id = null,
      storage = globalThis.localStorage,
      now = new Date().toISOString()
    } = options;
    if (!storage) throw Error('El navegador no permite almacenamiento local');
    const normalized = projectApi.normalizeProject({...value, format:projectApi.FORMAT});
    const envelope = readLibraryEnvelope(storage);
    const entries = [...envelope.entries];
    const existingIndex = id ? entries.findIndex(item => item.id === id) : -1;
    const existingIds = new Set(entries.map(item => item.id));
    const entryId = existingIndex >= 0 ? entries[existingIndex].id : generateProjectId(existingIds);
    const createdAt = existingIndex >= 0 ? (entries[existingIndex].createdAt || now) : now;
    const nextEntry = {id:entryId, createdAt, updatedAt:now, project:normalized};
    if (existingIndex >= 0) entries[existingIndex] = nextEntry;
    else entries.unshift(nextEntry);
    writeLibraryEnvelope(entries, storage);
    return summarizeProjectEntry(nextEntry);
  }

  function deleteProjectEntry(id, storage = globalThis.localStorage) {
    if (!storage || !id) return false;
    const envelope = readLibraryEnvelope(storage);
    const filtered = envelope.entries.filter(item => item.id !== id);
    if (filtered.length === envelope.entries.length) return false;
    writeLibraryEnvelope(filtered, storage);
    if (getActiveProjectId(storage) === id) setActiveProjectId(null, storage);
    return true;
  }

  function getActiveProjectId(storage = globalThis.localStorage) {
    if (!storage) return null;
    const value = storage.getItem(ACTIVE_PROJECT_KEY);
    return value ? String(value) : null;
  }

  function setActiveProjectId(id, storage = globalThis.localStorage) {
    if (!storage) return null;
    if (id) storage.setItem(ACTIVE_PROJECT_KEY, String(id));
    else storage.removeItem(ACTIVE_PROJECT_KEY);
    return id ? String(id) : null;
  }

  return {
    STORAGE_KEY,
    LIBRARY_KEY,
    ACTIVE_PROJECT_KEY,
    loadDraft,
    saveDraft,
    listProjects,
    loadSavedProject,
    saveProjectEntry,
    deleteProjectEntry,
    getActiveProjectId,
    setActiveProjectId
  };
});
