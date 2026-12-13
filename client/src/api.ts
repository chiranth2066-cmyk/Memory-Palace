// Client-side data layer for the Vercel build.
//
// This replaces the Muse artifact's server actions (SQLite via
// @hatch/space-sdk) with an identical interface backed by localStorage.
// Return shapes match the old server actions exactly, so the UI is
// unchanged. Supabase remains the real backend: email auth and progress
// sync happen directly from the browser (see App.tsx), and everything
// stored here is the on-device copy / fallback.
//
// Supabase defaults come from build-time env vars
// (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY — set them in Vercel).
// The in-app Connection settings can override them per device. No
// project URL or key is hardcoded in this repo.

export type Profile = { name: string; email: string; palaceName: string };
export type Session = {
  id: number; level: number; totalCards: number; correct: number;
  accuracy: number; memoriseMs: number;
  deck: string[]; recall: string[]; createdAt: string;
};
export type CardImage = { cardCode: string; person: string; actionText: string; objectText: string; imageNote: string };
export type Locus = { position: number; name: string; note: string };
export type SupabaseState = {
  url: string; anonKey: string; anonKeySet: boolean;
  status: string; tablesExist: boolean | null; grantsMissing: boolean | null;
};
export type State = {
  profile: Profile | null;
  sessions: Session[];
  cardImages: CardImage[];
  loci: Locus[];
  game: { bonusXp: number; claimedKeys: string[] };
  supabase: SupabaseState;
};

type Stored = {
  profile: Profile | null;
  sessions: Session[];
  cardImages: CardImage[];
  loci: Locus[];
  gameEvents: { key: string; xp: number }[];
  config: { supabase_url?: string; supabase_anon_key?: string; supabase_status?: string };
  nextSessionId: number;
};

const STORAGE_KEY = "memory-palace-state-v1";
const ENV_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const ENV_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";

function emptyStored(): Stored {
  return { profile: null, sessions: [], cardImages: [], loci: [], gameEvents: [], config: {}, nextSessionId: 1 };
}
function load(): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStored();
    const p = JSON.parse(raw) as Partial<Stored>;
    return {
      profile: p.profile ?? null,
      sessions: Array.isArray(p.sessions) ? p.sessions : [],
      cardImages: Array.isArray(p.cardImages) ? p.cardImages : [],
      loci: Array.isArray(p.loci) ? p.loci : [],
      gameEvents: Array.isArray(p.gameEvents) ? p.gameEvents : [],
      config: p.config && typeof p.config === "object" ? p.config : {},
      nextSessionId: typeof p.nextSessionId === "number" && p.nextSessionId > 0
        ? p.nextSessionId
        : (Array.isArray(p.sessions) ? Math.max(0, ...p.sessions.map((s) => s.id)) + 1 : 1),
    };
  } catch { return emptyStored(); }
}
function save(stored: Stored): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(stored)); } catch { /* storage unavailable/full */ }
}
function configFrom(stored: Stored): { url: string; key: string } {
  return {
    url: (stored.config.supabase_url || ENV_URL).replace(/\/+$/, ""),
    key: stored.config.supabase_anon_key || ENV_KEY,
  };
}
function isMissingTable(body: unknown): boolean {
  return !!body && typeof body === "object" && (body as { code?: string }).code === "PGRST205";
}
function pgErrorCode(body: unknown): string {
  return !!body && typeof body === "object" && typeof (body as { code?: unknown }).code === "string" ? (body as { code: string }).code : "";
}
// 42501 from the anon probe = tables exist but no GRANT for the querying
// role (anon is deliberately never granted user data); a missing table is
// PGRST205. Signed-in sync success in the UI overrides grants_missing.
async function probeSupabase(url: string, key: string): Promise<{ reachable: boolean; tablesExist: boolean | null; grantsMissing: boolean | null }> {
  if (!url || !key) return { reachable: false, tablesExist: null, grantsMissing: null };
  try {
    const settings = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(6000) });
    if (settings.status >= 500) return { reachable: false, tablesExist: null, grantsMissing: null };
  } catch { return { reachable: false, tablesExist: null, grantsMissing: null }; }
  try {
    const res = await fetch(`${url}/rest/v1/profiles?select=id&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(6000),
    });
    const body: unknown = await res.json().catch(() => null);
    if (isMissingTable(body)) return { reachable: true, tablesExist: false, grantsMissing: null };
    if (pgErrorCode(body) === "42501") return { reachable: true, tablesExist: true, grantsMissing: true };
    if (Array.isArray(body)) return { reachable: true, tablesExist: true, grantsMissing: false };
    return { reachable: true, tablesExist: null, grantsMissing: null };
  } catch { return { reachable: true, tablesExist: null, grantsMissing: null }; }
}
const trim = (s: string, max: number) => s.trim().slice(0, max);

export const api = {
  async getState(_args: Record<string, never>): Promise<State> {
    const stored = load();
    const sb = configFrom(stored);
    const probe = await probeSupabase(sb.url, sb.key);
    const status = !sb.url || !sb.key ? "not_connected"
      : !probe.reachable ? (stored.config.supabase_status || "not_connected")
      : probe.tablesExist === false ? "tables_missing"
      : probe.grantsMissing === true ? "grants_missing"
      : probe.tablesExist === true ? "connected"
      : (stored.config.supabase_status || "reachable");
    return {
      profile: stored.profile,
      sessions: [...stored.sessions].sort((a, b) => b.id - a.id).slice(0, 200),
      cardImages: stored.cardImages,
      loci: [...stored.loci].sort((a, b) => a.position - b.position),
      game: { bonusXp: stored.gameEvents.reduce((a, e) => a + e.xp, 0), claimedKeys: stored.gameEvents.map((e) => e.key) },
      supabase: { url: sb.url, anonKey: sb.key, anonKeySet: sb.key.length > 0, status, tablesExist: probe.tablesExist, grantsMissing: probe.grantsMissing },
    };
  },
  async saveProfile(args: { name: string; email: string; palaceName: string }): Promise<{ ok: true }> {
    const stored = load();
    stored.profile = { name: trim(args.name, 60), email: trim(args.email, 120), palaceName: trim(args.palaceName ?? "", 80) || "My Memory Palace" };
    save(stored);
    return { ok: true };
  },
  async saveSession(args: { level: number; totalCards: number; correct: number; accuracy: number; memoriseMs: number; deck: string[]; recall: string[] }): Promise<{ ok: true; id: number }> {
    const stored = load();
    const id = stored.nextSessionId;
    stored.nextSessionId = id + 1;
    stored.sessions.push({
      id, level: args.level, totalCards: args.totalCards, correct: args.correct,
      accuracy: args.accuracy, memoriseMs: args.memoriseMs,
      deck: args.deck.slice(0, 52), recall: args.recall.slice(0, 52),
      createdAt: new Date().toISOString(),
    });
    save(stored);
    return { ok: true, id };
  },
  async saveCardImage(args: { cardCode: string; person: string; actionText: string; objectText: string; imageNote: string }): Promise<{ ok: true }> {
    const stored = load();
    const row: CardImage = {
      cardCode: trim(args.cardCode, 3), person: trim(args.person ?? "", 80),
      actionText: trim(args.actionText ?? "", 80), objectText: trim(args.objectText ?? "", 80),
      imageNote: trim(args.imageNote ?? "", 300),
    };
    const i = stored.cardImages.findIndex((c) => c.cardCode === row.cardCode);
    if (i >= 0) stored.cardImages[i] = row; else stored.cardImages.push(row);
    save(stored);
    return { ok: true };
  },
  async saveLocus(args: { position: number; name: string; note: string }): Promise<{ ok: true }> {
    const stored = load();
    const row: Locus = { position: args.position, name: trim(args.name, 80), note: trim(args.note ?? "", 200) };
    const i = stored.loci.findIndex((l) => l.position === row.position);
    if (i >= 0) stored.loci[i] = row; else stored.loci.push(row);
    save(stored);
    return { ok: true };
  },
  async claimReward(args: { key: string; xp: number }): Promise<{ ok: true; alreadyClaimed: boolean }> {
    const stored = load();
    const key = trim(args.key, 80);
    if (stored.gameEvents.some((e) => e.key === key)) return { ok: true, alreadyClaimed: true };
    stored.gameEvents.push({ key, xp: args.xp });
    save(stored);
    return { ok: true, alreadyClaimed: false };
  },
  async saveSupabaseConfig(args: { url: string; anonKey: string }): Promise<{ ok: true; reachable: boolean; tablesExist: boolean | null; message: string }> {
    const stored = load();
    const current = configFrom(stored);
    const url = (trim(args.url, 300) || current.url).replace(/\/+$/, "");
    const key = trim(args.anonKey, 2000) || current.key;
    const probe = await probeSupabase(url, key);
    let message: string; let status: string;
    if (!probe.reachable) {
      status = "not_connected";
      message = "Could not reach that Supabase project. Check the project URL and your connection — progress stays saved locally meanwhile.";
    } else if (probe.tablesExist === false) {
      status = "tables_missing";
      message = "Connected to your Supabase project — but the tables don't exist yet. Copy the SQL below, run it in the Supabase SQL Editor, and progress sync will switch on.";
    } else if (probe.grantsMissing === true) {
      status = "grants_missing";
      message = "Your Supabase tables exist — but the table permissions (GRANTs) are missing, so signed-in sync would be refused with 'permission denied' (42501). Copy the short grant SQL in the settings below, run it in the SQL Editor, then sign in and sync.";
    } else if (probe.tablesExist === true) {
      status = "connected";
      message = "Connected — your Supabase tables are in place. Sign in with your Supabase account and your progress will sync.";
    } else {
      status = "reachable";
      message = "Supabase project is reachable. If sync reports missing tables, run the SQL schema in the setup panel.";
    }
    if (args.url.trim()) stored.config.supabase_url = url;
    if (args.anonKey.trim()) stored.config.supabase_anon_key = key;
    stored.config.supabase_status = status;
    save(stored);
    return { ok: true, reachable: probe.reachable, tablesExist: probe.tablesExist, message };
  },
};
