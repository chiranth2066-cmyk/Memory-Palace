// Client-side data layer. Progress is stored on this device and, when
// signed in, synced to the player's account directly from the browser.
// Account configuration comes only from build-time environment variables
// set by the site owner in the hosting dashboard. There is deliberately
// no in-app configuration screen and nothing account-related is shown
// to visitors beyond sign-in itself.

export type Profile = { name: string; email: string; palaceName: string };
export type Session = {
  id: number; level: number; totalCards: number; correct: number;
  accuracy: number; memoriseMs: number;
  deck: string[]; recall: string[]; createdAt: string;
};
export type CardImage = { cardCode: string; person: string; actionText: string; objectText: string; imageNote: string };
export type Locus = { position: number; name: string; note: string };
export type AccountState = { url: string; key: string; connected: boolean };
export type State = {
  profile: Profile | null;
  sessions: Session[];
  cardImages: CardImage[];
  loci: Locus[];
  game: { bonusXp: number; claimedKeys: string[] };
  account: AccountState;
};

type Stored = {
  profile: Profile | null;
  sessions: Session[];
  cardImages: CardImage[];
  loci: Locus[];
  gameEvents: { key: string; xp: number }[];
  nextSessionId: number;
};

const STORAGE_KEY = "memory-palace-state-v1";
const ACCOUNT_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, "") ?? "";
const ACCOUNT_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";

function emptyStored(): Stored {
  return { profile: null, sessions: [], cardImages: [], loci: [], gameEvents: [], nextSessionId: 1 };
}
function load(): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStored();
    const p = JSON.parse(raw) as Partial<Stored> & { config?: unknown };
    const stored: Stored = {
      profile: p.profile ?? null,
      sessions: Array.isArray(p.sessions) ? p.sessions : [],
      cardImages: Array.isArray(p.cardImages) ? p.cardImages : [],
      loci: Array.isArray(p.loci) ? p.loci : [],
      gameEvents: Array.isArray(p.gameEvents) ? p.gameEvents : [],
      nextSessionId: typeof p.nextSessionId === "number" && p.nextSessionId > 0
        ? p.nextSessionId
        : (Array.isArray(p.sessions) ? Math.max(0, ...p.sessions.map((s) => s.id)) + 1 : 1),
    };
    // Earlier builds let visitors override account settings on-device and
    // stored those values here. That override is gone: scrub any leftover
    // values so the site always uses the owner's configured account.
    if (p.config) save(stored);
    return stored;
  } catch { return emptyStored(); }
}
function save(stored: Stored): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(stored)); } catch { /* storage unavailable/full */ }
}
const trim = (s: string, max: number) => s.trim().slice(0, max);

export const api = {
  async getState(_args: Record<string, never>): Promise<State> {
    const stored = load();
    return {
      profile: stored.profile,
      sessions: [...stored.sessions].sort((a, b) => b.id - a.id).slice(0, 200),
      cardImages: stored.cardImages,
      loci: [...stored.loci].sort((a, b) => a.position - b.position),
      game: { bonusXp: stored.gameEvents.reduce((a, e) => a + e.xp, 0), claimedKeys: stored.gameEvents.map((e) => e.key) },
      account: { url: ACCOUNT_URL, key: ACCOUNT_KEY, connected: Boolean(ACCOUNT_URL && ACCOUNT_KEY) },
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
};
