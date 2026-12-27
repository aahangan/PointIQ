// PointIQ Cloud client. When the app is served by the PointIQ server (/api/cloud answers),
// coaches sign in, their team data syncs to the server, and plans come from billing.
// Anywhere else (a static host, a file preview) the app runs as a local demo.

const TOKEN_KEY = 'pointiq.token';
const TEAM_KEY = 'pointiq.team';
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } };

export const cloud = {
  enabled: false, billing: false, addon: false, trialDays: 14,
  token: read(TOKEN_KEY), me: null, orgId: null, teamId: null, version: 0, role: null,
  status: 'idle', // idle | saving | saved | offline | conflict
};

export async function detect() {
  if (/[?&]demo\b/.test(location.search)) return false; // explicit offline demo
  try {
    const r = await fetch('api/cloud', { headers: { Accept: 'application/json' } });
    if (!r.ok) return false;
    const d = await r.json();
    Object.assign(cloud, { enabled: !!d.cloud, billing: !!d.billing, addon: !!d.addon, trialDays: d.trial_days || 14 });
  } catch { cloud.enabled = false; }
  return cloud.enabled;
}

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cloud.token) headers.Authorization = `Bearer ${cloud.token}`;
  let res;
  try { res = await fetch(path.replace(/^\//, ''), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { const e = new Error('Can’t reach PointIQ. Check your connection.'); e.offline = true; throw e; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || `Request failed (${res.status})`); e.status = res.status; e.data = data; throw e; }
  return data;
}

function setSession(d) {
  if (d.token) { cloud.token = d.token; write(TOKEN_KEY, d.token); }
  cloud.me = { user: d.user, orgs: d.orgs };
  const saved = Number(read(TEAM_KEY));
  const org = d.orgs.find((o) => o.teams.some((t) => t.id === saved)) || d.orgs[0];
  cloud.orgId = org?.id ?? null;
  cloud.teamId = org?.teams.find((t) => t.id === saved)?.id ?? org?.teams[0]?.id ?? null;
}

export const currentOrg = () => cloud.me?.orgs.find((o) => o.id === cloud.orgId) || null;
export const canWrite = () => ['owner', 'coach', 'analyst'].includes(currentOrg()?.role);
export const isOwner = () => currentOrg()?.role === 'owner';

export async function refreshMe() {
  if (!cloud.token) return null;
  try { setSession(await api('/api/me')); return cloud.me; }
  catch (e) { if (e.status === 401) { cloud.token = null; write(TOKEN_KEY, null); cloud.me = null; } throw e; }
}

export async function login(email, password) { setSession(await api('/api/auth/login', { method: 'POST', body: { email, password } })); }
export async function signup(fields) { setSession(await api('/api/auth/signup', { method: 'POST', body: fields })); }
export async function logout() {
  try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch { /* already signed out */ }
  cloud.token = null; cloud.me = null; write(TOKEN_KEY, null);
}

export async function loadTeam(teamId = cloud.teamId) {
  const d = await api(`/api/teams/${teamId}`);
  cloud.teamId = d.id; cloud.version = d.version; cloud.role = d.role;
  write(TEAM_KEY, String(d.id));
  const org = cloud.me?.orgs.find((o) => o.teams.some((t) => t.id === d.id));
  if (org) cloud.orgId = org.id;
  return d.state;
}

// Debounced save. On a version conflict the newer server copy wins and the app reloads it.
let timer = null, pending = null, inflight = false;
const listeners = new Set();
export const onSync = (fn) => listeners.add(fn);
const emit = (extra = {}) => listeners.forEach((fn) => fn({ status: cloud.status, ...extra }));

export function scheduleSave(state) {
  if (!cloud.enabled || !cloud.me || !cloud.teamId || !canWrite()) return;
  pending = state;
  clearTimeout(timer);
  timer = setTimeout(flush, 1200);
}

async function flush() {
  if (inflight || !pending) return;
  inflight = true;
  const body = { state: pending, version: cloud.version };
  pending = null;
  cloud.status = 'saving'; emit();
  try {
    const r = await api(`/api/teams/${cloud.teamId}`, { method: 'PUT', body });
    cloud.version = r.version; cloud.status = 'saved'; emit();
  } catch (e) {
    if (e.status === 409) { cloud.version = e.data.version; cloud.status = 'conflict'; emit({ remote: e.data.state }); }
    else { cloud.status = 'offline'; pending ||= body.state; emit(); setTimeout(flush, 5000); }
  } finally {
    inflight = false;
    if (pending) { clearTimeout(timer); timer = setTimeout(flush, 300); }
  }
}

export const hasFeature = (feature) => !!currentOrg()?.features.includes(feature);

export async function checkout(plan, interval, extraTeams = 0) {
  const d = await api('/api/billing/checkout', { method: 'POST', body: { org_id: cloud.orgId, plan, interval, extra_teams: extraTeams } });
  location.href = d.url;
}
export async function billingPortal() { location.href = (await api('/api/billing/portal', { method: 'POST', body: { org_id: cloud.orgId } })).url; }

export async function share(kind, title, payload) {
  return api('/api/shares', { method: 'POST', body: { team_id: cloud.teamId, kind, title, payload } });
}
