import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../../config.mjs';

const DIR = path.join(paths.root, 'assets/materials');
const INDEX = path.join(DIR, 'index.json');

let cache = null;

export function loadMaterials() {
  if (cache) return cache;
  if (!fs.existsSync(INDEX)) {
    cache = { version: 1, materials: [] };
    return cache;
  }
  const raw = JSON.parse(fs.readFileSync(INDEX, 'utf8').replace(/^\uFEFF/, ''));
  cache = {
    version: raw.version || 1,
    materials: (raw.materials || []).map((m) => ({
      ...m,
      path: `assets/materials/${m.file}`,
      abs: path.join(DIR, m.file),
    })),
  };
  return cache;
}

function usable(m, now = Date.now()) {
  if (m.status && m.status !== 'active') return false;
  if (m.license && m.license.commercial === false) return false;
  if (m.license?.expiresAt && new Date(m.license.expiresAt).getTime() < now) return false;
  if (!fs.existsSync(m.abs)) return false;
  return true;
}

export function listMaterials({ role = null, category = null } = {}) {
  const all = loadMaterials().materials;
  return all
    .filter((m) => usable(m))
    .filter((m) => (role ? m.role === role : true))
    .filter((m) => (category ? !m.categoryScope || m.categoryScope.includes(category) : true))
    .map(({ abs, ...rest }) => rest);
}

export function findMaterial(id) {
  const all = loadMaterials().materials;
  const m = all.find((x) => x.id === id);
  if (!m) return null;
  if (!usable(m)) return { ...m, blocked: true };
  return m;
}

export function materialRoles() {
  const roles = new Set();
  for (const m of listMaterials()) roles.add(m.role);
  return [...roles];
}
