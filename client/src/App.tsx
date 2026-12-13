import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Award, Brain, Check, ChevronDown, Clock, Eye, Flame, Gamepad2, Gift, Layers, Lock, MapPin, Play, Sparkles, Star, Swords, Target, TrendingUp, Trophy, Volume2, VolumeX, X, Zap } from "lucide-react";
import { api, type State } from "./api";

type Session = State["sessions"][number];

const SUITS = [
  { s: "♠", name: "Spades", red: false },
  { s: "♥", name: "Hearts", red: true },
  { s: "♦", name: "Diamonds", red: true },
  { s: "♣", name: "Clubs", red: false },
] as const;
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
const DECK: string[] = SUITS.flatMap((su) => RANKS.map((r) => `${r}${su.s}`));
const LEVELS = [
  { level: 1, cards: 5, title: "First Impressions", focus: "Visualisation", lesson: "Make each card's image huge, moving and absurd — plain never sticks." },
  { level: 2, cards: 10, title: "The Palace Walk", focus: "Memory Palace", lesson: "One image per palace stop, in route order. Never jump around." },
  { level: 3, cards: 15, title: "The Absurd Story", focus: "Storytelling", lesson: "Chain the images into one ridiculous story, in chunks of 3–5." },
  { level: 4, cards: 26, title: "Half the Deck", focus: "Chunking + Speed", lesson: "Work in chunks, walk the route once backwards, trust first impressions." },
  { level: 5, cards: 52, title: "The Full Deck", focus: "PAO System", lesson: "PAO squeezes 3 cards into 1 scene — 52 cards become 18 pictures." },
];
const TECHNIQUES = [
  { name: "Memory Palace", sub: "Method of Loci", psych: "Your hippocampus evolved to remember places, not lists. Binding an image to a location borrows that machinery — which is why you never forget your childhood home but forget a shopping list.", steps: ["Pick a place you know perfectly and fix a route through it.", "One striking image per stop, in route order.", "To recall, walk the route in your mind. Never jump around."] },
  { name: "Visualisation", sub: "Make it move, make it absurd", psych: "The picture-superiority effect: images are encoded twice (visually and verbally), words only once. Exaggeration and motion add a third hook — emotion.", steps: ["Turn the card into a person or object, not a symbol.", "Make it huge, loud, ridiculous or rude.", "Add motion and one sense beyond sight — sound, smell, texture."] },
  { name: "Storytelling", sub: "Cause and effect chains", psych: "Narrative is the brain's native compression format. A chain of causes means recalling one link mechanically retrieves the next.", steps: ["Let each image do something to the next one.", "Keep one continuous story, not separate scenes.", "Retell it once, out loud, before the test."] },
  { name: "Chunking", sub: "Beat the 7±2 limit", psych: "Working memory holds about 4–7 chunks, not items. Grouping 52 cards into chunks of 3–5 turns an impossible list into ~13 groups.", steps: ["Group cards in 3s or 5s as you memorise.", "Give each group one combined scene.", "Recall group by group, in order."] },
  { name: "Association", sub: "Hook new to known", psych: "New memories survive by attaching to old ones. Every strong link is another retrieval path when the first one fails.", steps: ["Ask: what does this card already remind me of?", "Use people you actually know for face cards.", "Keep the same association forever — consistency compounds."] },
  { name: "PAO System", sub: "Person · Action · Object", psych: "PAO compresses 3 cards into 1 scene: card 1's person does card 2's action with card 3's object. 52 cards become 18 scenes — a palace walk, not a marathon.", steps: ["Assign every card a person, an action and an object.", "Read the deck in triples: P of 1, A of 2, O of 3.", "Build your cast in the My Deck tab — start with face cards."] },
];
const DEFAULT_LOCI = ["Front door", "Hallway mirror", "Bottom of the stairs", "Living-room sofa", "Coffee table", "Kitchen doorway", "Stove", "Fridge", "Dining table", "Window seat", "Bedroom door", "Your bed", "Wardrobe", "Bathroom mirror", "Balcony door"];

// ---------- Game engine: everything below is DERIVED from real play data
// (sessions, PAO images, palace stops) plus banked quest rewards, so a
// returning player keeps every point of credit automatically. ----------
function sessionXp(s: { correct: number; accuracy: number }): number {
  return s.correct * 10 + (s.accuracy >= 100 ? 50 : s.accuracy >= 80 ? 25 : 0);
}
function roundStars(accuracy: number): number {
  return accuracy >= 100 ? 3 : accuracy >= 80 ? 2 : accuracy >= 40 ? 1 : 0;
}
function levelStars(sessions: Session[], lvl: number): number {
  const mine = sessions.filter((s) => s.level === lvl);
  if (!mine.length) return 0;
  return Math.max(...mine.map((s) => roundStars(s.accuracy)));
}
const RANK_STEPS = [
  { xp: 0, rank: "Observer" }, { xp: 100, rank: "Noticer" }, { xp: 250, rank: "Listener" },
  { xp: 450, rank: "Pattern Spotter" }, { xp: 700, rank: "Story Weaver" }, { xp: 1000, rank: "Palace Keeper" },
  { xp: 1400, rank: "Mind Reader" }, { xp: 1900, rank: "Illusionist" }, { xp: 2500, rank: "Consultant" },
  { xp: 3200, rank: "Mentalist" },
] as const;
function playerRank(xp: number): { level: number; rank: string; cur: number; next: number | null; pct: number } {
  let idx = 0;
  for (let i = 0; i < RANK_STEPS.length; i++) if (xp >= RANK_STEPS[i]!.xp) idx = i;
  const cur = RANK_STEPS[idx]!.xp;
  const next = idx + 1 < RANK_STEPS.length ? RANK_STEPS[idx + 1]!.xp : null;
  return { level: idx + 1, rank: RANK_STEPS[idx]!.rank, cur, next, pct: next ? Math.min(100, Math.round(((xp - cur) / (next - cur)) * 100)) : 100 };
}
function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function todayKey(): string { return dayKey(new Date().toISOString()); }
function computeStreak(sessions: Session[]): number {
  const days = [...new Set(sessions.map((s) => dayKey(s.createdAt)))].sort().reverse();
  if (!days.length) return 0;
  const today = todayKey();
  const yesterday = dayKey(new Date(Date.now() - 86400000).toISOString());
  if (days[0] !== today && days[0] !== yesterday) return 0;
  let streak = 1;
  for (let i = 1; i < days.length; i++) {
    const prev = new Date(`${days[i - 1]}T00:00:00`).getTime();
    const cur = new Date(`${days[i]}T00:00:00`).getTime();
    if (prev - cur === 86400000) streak++; else break;
  }
  return streak;
}

type GameCtx = { sessions: Session[]; paoCount: number; lociCount: number; streak: number; bestByLevel: (lvl: number) => number };
type Achievement = { id: string; name: string; hint: string; icon: "play" | "star" | "flame" | "trophy" | "zap" | "layers" | "pin" | "eye" | "swords" | "brain"; test: (g: GameCtx) => boolean };
const ACHIEVEMENTS: Achievement[] = [
  { id: "first-round", name: "First Round", hint: "Finish any round", icon: "play", test: (g) => g.sessions.length >= 1 },
  { id: "clear-1", name: "Rising Star", hint: "Clear Level 1 (80%+)", icon: "star", test: (g) => g.bestByLevel(1) >= 80 },
  { id: "clear-2", name: "Palace Walker", hint: "Clear Level 2 (80%+)", icon: "pin", test: (g) => g.bestByLevel(2) >= 80 },
  { id: "clear-3", name: "Storyteller", hint: "Clear Level 3 (80%+)", icon: "brain", test: (g) => g.bestByLevel(3) >= 80 },
  { id: "clear-4", name: "Half-Deck Hero", hint: "Clear Level 4 (80%+)", icon: "layers", test: (g) => g.bestByLevel(4) >= 80 },
  { id: "clear-5", name: "Full-Deck Mentalist", hint: "Clear Level 5 (80%+)", icon: "trophy", test: (g) => g.bestByLevel(5) >= 80 },
  { id: "perfect", name: "Flawless", hint: "Score 100% in a round", icon: "eye", test: (g) => g.sessions.some((s) => s.accuracy >= 100) },
  { id: "speed", name: "Speed Reader", hint: "Memorise 10+ cards in under 60s at 80%+", icon: "zap", test: (g) => g.sessions.some((s) => s.totalCards >= 10 && s.memoriseMs < 60000 && s.accuracy >= 80) },
  { id: "rounds-10", name: "Regular", hint: "Play 10 rounds", icon: "swords", test: (g) => g.sessions.length >= 10 },
  { id: "streak-3", name: "On Fire", hint: "3-day streak", icon: "flame", test: (g) => g.streak >= 3 },
  { id: "streak-7", name: "Unstoppable", hint: "7-day streak", icon: "flame", test: (g) => g.streak >= 7 },
  { id: "pao-10", name: "Cast Director", hint: "Build PAO images for 10 cards", icon: "star", test: (g) => g.paoCount >= 10 },
  { id: "palace-5", name: "Palace Architect", hint: "Customise 5 palace stops", icon: "pin", test: (g) => g.lociCount >= 5 },
];
function achIcon(icon: Achievement["icon"], size = 20) {
  const p = { size, strokeWidth: 2.2 } as const;
  switch (icon) {
    case "play": return <Play {...p} />;
    case "star": return <Star {...p} />;
    case "flame": return <Flame {...p} />;
    case "trophy": return <Trophy {...p} />;
    case "zap": return <Zap {...p} />;
    case "layers": return <Layers {...p} />;
    case "pin": return <MapPin {...p} />;
    case "eye": return <Eye {...p} />;
    case "swords": return <Swords {...p} />;
    default: return <Brain {...p} />;
  }
}

type Quest = { id: string; name: string; xp: number; target: number; progress: (g: GameCtx) => number };
const QUESTS: Quest[] = [
  { id: "first-clear", name: "Clear your first level", xp: 30, target: 1, progress: (g) => Math.min(1, Math.max(0, ...LEVELS.map((l) => (g.bestByLevel(l.level) >= 80 ? 1 : 0)))) },
  { id: "rounds-5", name: "Play 5 rounds", xp: 40, target: 5, progress: (g) => g.sessions.length },
  { id: "rounds-25", name: "Play 25 rounds", xp: 100, target: 25, progress: (g) => g.sessions.length },
  { id: "pao-5", name: "Give 5 cards a PAO image", xp: 40, target: 5, progress: (g) => g.paoCount },
  { id: "pao-26", name: "Build half a PAO cast (26 cards)", xp: 120, target: 26, progress: (g) => g.paoCount },
  { id: "streak-3q", name: "Reach a 3-day streak", xp: 75, target: 3, progress: (g) => g.streak },
  { id: "full-deck", name: "Attempt the full 52-card deck", xp: 150, target: 1, progress: (g) => g.sessions.filter((s) => s.level === 5).length },
];
const DAILY_QUESTS = [
  { id: "play-2", name: "Play 2 rounds today", xp: 40, target: 2, progress: (ss: Session[]) => ss.length },
  { id: "sharp", name: "Score 80%+ in a round today", xp: 50, target: 1, progress: (ss: Session[]) => ss.filter((s) => s.accuracy >= 80).length },
  { id: "cards-15", name: "Memorise 15 cards today (any rounds)", xp: 40, target: 15, progress: (ss: Session[]) => ss.reduce((a, s) => a + s.totalCards, 0) },
  { id: "level-up", name: "Play a round at Level 2 or higher today", xp: 50, target: 1, progress: (ss: Session[]) => ss.filter((s) => s.level >= 2).length },
] as const;
function dailyQuestFor(date: Date): (typeof DAILY_QUESTS)[number] {
  const start = new Date(date.getFullYear(), 0, 0).getTime();
  const doy = Math.floor((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - start) / 86400000);
  return DAILY_QUESTS[doy % DAILY_QUESTS.length]!;
}

// Tiny optional sound blips (WebAudio, no assets). OFF unless the player
// turns sound on; the toggle lives on the Play screen.
let audioCtx: AudioContext | null = null;
function blip(freq: number, dur = 0.09, type: OscillatorType = "sine", gain = 0.06) {
  try {
    audioCtx ??= new AudioContext();
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + dur);
  } catch { /* audio unavailable */ }
}
const sfx = {
  right: () => { blip(660); setTimeout(() => blip(880), 70); },
  wrong: () => blip(160, 0.16, "sawtooth", 0.04),
  win: () => { blip(523); setTimeout(() => blip(659), 90); setTimeout(() => blip(784), 180); setTimeout(() => blip(1047, 0.18), 270); },
};

function useCountUp(value: number, dur = 900): number {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(value); return; }
    let raf = 0; const t0 = performance.now();
    const tick = (t: number) => { const p = Math.min(1, (t - t0) / dur); setShown(Math.round(value * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, dur]);
  return shown;
}

function Confetti() {
  const pieces = useMemo(() => Array.from({ length: 28 }, (_, i) => ({
    left: `${(i * 37) % 100}%`, delay: `${((i * 13) % 10) / 14}s`,
    size: 6 + ((i * 7) % 7), color: ["#b08d3e", "#c5a880", "#2e7d6b", "#b23a36", "#f2ead8"][i % 5]!,
    round: i % 3 === 0,
  })), []);
  return <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">{pieces.map((p, i) => <span key={i} className="confetti-piece" style={{ left: p.left, animationDelay: p.delay, width: p.size, height: p.size * (p.round ? 1 : 0.45), background: p.color, borderRadius: p.round ? "50%" : 2 }} />)}</div>;
}

function Stars({ n, size = 16 }: { n: number; size?: number }) {
  return <span className="inline-flex gap-0.5" role="img" aria-label={`${n} of 3 stars`}>{[1, 2, 3].map((i) => <Star key={i} size={size} className={i <= n ? "fill-[var(--gold)] text-[var(--gold)]" : "text-[var(--border)]"} />)}</span>;
}

function XpBar({ xp, compact }: { xp: number; compact?: boolean }) {
  const r = playerRank(xp);
  return (
    <div className={compact ? "" : "w-full"}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-extrabold uppercase tracking-widest text-[var(--gold)]">Lv {r.level} · {r.rank}</p>
        <p className="text-xs font-bold text-[var(--dim)]">{xp} XP{r.next ? ` · ${r.next - xp} to Lv ${r.level + 1}` : " · max rank"}</p>
      </div>
      <div className="mt-1.5 h-3 rounded-full bg-[var(--surface2)] overflow-hidden relative" role="progressbar" aria-valuenow={r.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Experience progress to level ${r.level + 1}`}>
        <div className="xp-bar-fill h-full rounded-full bg-gradient-to-r from-[var(--gold)] to-[var(--accent)] relative overflow-hidden" style={{ width: `${Math.max(4, r.pct)}%` }}>
          <span aria-hidden className="absolute inset-y-0 w-1/3 bg-white/25" style={{ animation: "xpShine 2.6s ease-in-out infinite" }} />
        </div>
      </div>
    </div>
  );
}

function shuffle(n: number): string[] {
  const d = [...DECK];
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j]!, d[i]!]; }
  return d.slice(0, n);
}
function fmtMs(ms: number): string {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}
function isRed(card: string): boolean { return card.includes("♥") || card.includes("♦"); }

type AccountSession = { accessToken: string; refreshToken: string; userId: string; email: string; name?: string };
const SESSION_STORAGE_KEY = "pj-account-session";
function loadAccountSession(): AccountSession | null {
  try {
    const v = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!v) return null;
    const p = JSON.parse(v) as Partial<AccountSession>;
    return p.accessToken && p.refreshToken ? { accessToken: p.accessToken, refreshToken: p.refreshToken, userId: p.userId ?? "", email: p.email ?? "" } : null;
  } catch { return null; }
}
function storeAccountSession(s: AccountSession | null) {
  try { if (s) localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_STORAGE_KEY); } catch { /* storage unavailable */ }
}


const pickStr = (o: unknown, k: string): string => (o && typeof o === "object" && typeof (o as Record<string, unknown>)[k] === "string" ? (o as Record<string, string>)[k]! : "");
// Where the account service should send the player back to after email
// confirmation, password recovery or Google sign-in: this exact origin.
// The owner must allow-list it in the account dashboard, or the service
// falls back to its configured site URL and the player never lands back.
function authRedirect(): string { return `${window.location.origin}/`; }
type PendingProfile = { name: string; palaceName: string; email: string };
const PENDING_PROFILE_KEY = "pj-pending-profile";
function stashPendingProfile(p: PendingProfile) { try { localStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify(p)); } catch { /* storage unavailable */ } }
function loadPendingProfile(): PendingProfile | null {
  try { const v = localStorage.getItem(PENDING_PROFILE_KEY); if (!v) return null; const p = JSON.parse(v) as Partial<PendingProfile>; return { name: p.name ?? "", palaceName: p.palaceName ?? "", email: p.email ?? "" }; } catch { return null; }
}
type AuthReturn = { session: AccountSession | null; type: string; error: string };
// Email-confirmation, recovery and Google (implicit-flow) returns land back
// here with tokens — or an error — in the URL hash. Nothing read them
// before, so a confirmed player came back to a login screen with no session.
function parseAuthReturn(): AuthReturn {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  const get = (k: string) => hash.get(k) ?? query.get(k) ?? "";
  const rawError = get("error_description") || get("error");
  const accessToken = get("access_token"); const refreshToken = get("refresh_token");
  if (!rawError && !accessToken) return { session: null, type: "", error: "" };
  // Clean the tokens/error out of the address bar either way.
  window.history.replaceState(null, "", window.location.pathname);
  if (rawError) {
    const friendly = /unsupported provider|provider is not enabled/i.test(rawError)
      ? "Google sign-in isn't switched on for this project yet — use email below for now."
      : /expired|invalid.*link|otp_expired/i.test(rawError)
        ? "That link has expired. Sign in below, or resend the confirmation email."
        : rawError.replace(/\+/g, " ");
    return { session: null, type: get("type"), error: friendly };
  }
  return { session: { accessToken, refreshToken, userId: "", email: "" }, type: get("type"), error: "" };
}

// Account calls are made directly from the browser. The player's own
// access token authorises data writes, and row-level security decides
// what those writes may touch.
type AuthResult = { status: "signed_in" | "confirm_email" | "error"; code?: string; message: string; session: AccountSession | null };

type AuthMeta = { name?: string; palaceName?: string };
async function accountAuth(mode: "in" | "up", base: string, key: string, rawEmail: string, password: string, meta?: AuthMeta): Promise<AuthResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!base || !key) return { status: "error", code: "not_connected", message: "Accounts aren't connected yet — play on this device for now.", session: null };
  // Sign-up must carry redirect_to, or the confirmation email points at
  // the service's configured site URL and the player never lands back.
  const path = mode === "in"
    ? "/auth/v1/token?grant_type=password"
    : `/auth/v1/signup?redirect_to=${encodeURIComponent(authRedirect())}`;
  const body = mode === "in"
    ? { email, password }
    : { email, password, data: { name: meta?.name ?? "", full_name: meta?.name ?? "", palace_name: meta?.palaceName ?? "" } };
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch { return { status: "error", code: "unreachable", message: "Couldn't reach the account service. Check your connection and try again.", session: null }; }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const raw = pickStr(data, "msg") || pickStr(data, "error_description") || pickStr(data, "message");
    const code = pickStr(data, "error_code") || (res.status === 429 ? "rate_limited" : "");
    const message =
      code === "email_not_confirmed" || /not confirmed/i.test(raw)
        ? "Email not confirmed yet — tap the link we emailed you, or resend it below."
        : code === "invalid_credentials" || /invalid login/i.test(raw)
          ? "Email or password doesn't match. Just created the account? Confirm your email first."
          : code === "user_already_exists" || /already registered|already exists/i.test(raw)
            ? "Account already exists — sign in, or resend confirmation below."
            : code === "weak_password" || /password.*(at least|too short|weak)/i.test(raw)
              ? "That password is too weak — use at least 6 characters."
              : code === "rate_limited" || /rate limit|too many/i.test(raw)
                ? "Too many emails just now. Wait a minute, then try again."
                : code === "validation_failed" || /invalid email/i.test(raw)
                  ? "That email address doesn't look valid. Check it and try again."
                  : (raw || (mode === "in" ? "Sign-in failed. Try again." : "Couldn't create the account. Check the email and password, then try again."));
    return { status: "error", code, message, session: null };
  }
  const user = (typeof data.user === "object" && data.user ? data.user : data) as Record<string, unknown>;
  const identities = user.identities;
  if (mode === "up" && Array.isArray(identities) && identities.length === 0) {
    return { status: "error", code: "user_already_exists", message: "An account with this email already exists. Sign in instead — or resend confirmation / reset your password below.", session: null };
  }
  const sessionObj = (typeof data.session === "object" && data.session ? data.session : data) as Record<string, unknown>;
  const accessToken = pickStr(sessionObj, "access_token"); const refreshToken = pickStr(sessionObj, "refresh_token");
  const userMeta = (typeof user.user_metadata === "object" && user.user_metadata ? user.user_metadata : {}) as Record<string, unknown>;
  if (accessToken && refreshToken) {
    return {
      status: "signed_in",
      message: mode === "in" ? "Signed in. Your progress will now sync." : "Account created and signed in. Your progress will now sync.",
      session: { accessToken, refreshToken, userId: pickStr(user, "id"), email: pickStr(user, "email") || email, name: pickStr(userMeta, "full_name") || pickStr(userMeta, "name") },
    };
  }
  return { status: "confirm_email", code: "confirm_email", message: "Account created — check your email and tap the confirmation link. It brings you straight back here, signed in.", session: null };
}

async function accountEmailAction(kind: "resend" | "recover", base: string, key: string, rawEmail: string): Promise<{ ok: boolean; message: string }> {
  const email = rawEmail.trim().toLowerCase();
  if (!base || !key) return { ok: false, message: "Accounts aren't connected yet — play on this device for now." };
  const path = kind === "resend"
    ? `/auth/v1/resend?redirect_to=${encodeURIComponent(authRedirect())}`
    : `/auth/v1/recover?redirect_to=${encodeURIComponent(authRedirect())}`;
  const body = kind === "resend" ? { type: "signup", email } : { email };
  try {
    const res = await fetch(`${base}${path}`, {
      method: "POST", headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
    });
    if (res.ok) return { ok: true, message: kind === "resend" ? "Confirmation email sent again — tap its link to come back here signed in." : "Password-reset email sent — tap its link to come back here and set a new password." };
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const raw = pickStr(data, "msg") || pickStr(data, "message");
    if (res.status === 429 || /rate limit|too many/i.test(raw)) return { ok: false, message: "Too many emails just now. Wait a minute, then try again." };
    return { ok: false, message: raw || "That email couldn't be sent. Check the address and try again." };
  } catch { return { ok: false, message: "Couldn't reach the account service. Check your connection and try again." }; }
}

async function accountUpdatePassword(base: string, key: string, session: AccountSession, password: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(`${base}/auth/v1/user`, {
      method: "PUT",
      headers: { apikey: key, Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ password }), signal: AbortSignal.timeout(20000),
    });
    if (res.ok) return { ok: true, message: "Password updated. You're signed in." };
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: false, message: pickStr(data, "msg") || pickStr(data, "message") || "Couldn't update the password. Try a longer one." };
  } catch { return { ok: false, message: "Couldn't reach the account service. Try again." }; }
}

// Google sign-in. The provider must be enabled by the site owner in the
// account dashboard; code alone cannot switch it on. Returns land on
// authRedirect() with hash tokens, which parseAuthReturn() picks up.
function googleSignInUrl(base: string): string {
  return `${base}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(authRedirect())}`;
}

// Check before navigating: if Google is not enabled by the site owner,
// the authorize endpoint strands the player on a raw error page. Stay in
// the app and say so in one short line instead.
async function startGoogleSignIn(base: string, key: string): Promise<string> {
  if (!base || !key) return "Accounts aren't connected yet — play on this device for now.";
  try {
    const res = await fetch(`${base}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(10000) });
    const data = (await res.json().catch(() => ({}))) as { external?: { google?: boolean } };
    if (!res.ok || data.external?.google !== true) return "Google sign-in isn't switched on yet — use email below.";
  } catch { return "Couldn't check Google sign-in — use email below."; }
  window.location.assign(googleSignInUrl(base));
  return "";
}
function useGoogleEnabled(base: string, key: string): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (!base || !key) { setEnabled(false); return; }
    let live = true;
    fetch(`${base}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(10000) })
      .then(async (res) => { const data = (await res.json().catch(() => ({}))) as { external?: { google?: boolean } }; if (live) setEnabled(res.ok && data.external?.google === true); })
      .catch(() => { if (live) setEnabled(false); });
    return () => { live = false; };
  }, [base, key]);
  return enabled;
}

async function fetchAccountUser(base: string, key: string, session: AccountSession): Promise<AccountSession> {
  try {
    const res = await fetch(`${base}/auth/v1/user`, {
      headers: { apikey: key, Authorization: `Bearer ${session.accessToken}` }, signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return session;
    const u = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const meta = (typeof u.user_metadata === "object" && u.user_metadata ? u.user_metadata : {}) as Record<string, unknown>;
    return {
      ...session,
      userId: pickStr(u, "id") || session.userId,
      email: pickStr(u, "email") || session.email,
      name: pickStr(meta, "full_name") || pickStr(meta, "name") || session.name,
    };
  } catch { return session; }
}

async function fetchRemoteProfile(base: string, key: string, session: AccountSession): Promise<{ name: string; palaceName: string } | null> {
  if (!session.userId) return null;
  try {
    const res = await fetch(`${base}/rest/v1/profiles?id=eq.${encodeURIComponent(session.userId)}&select=name,palace_name`, {
      headers: { apikey: key, Authorization: `Bearer ${session.accessToken}` }, signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const rows = (await res.json().catch(() => [])) as unknown;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const row = rows[0] as Record<string, unknown>;
    return { name: pickStr(row, "name"), palaceName: pickStr(row, "palace_name") };
  } catch { return null; }
}

async function refreshAccountSession(base: string, key: string, refreshToken: string): Promise<AccountSession | null> {
  try {
    const res = await fetch(`${base}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const pick = (o: unknown, k: string): string => (o && typeof o === "object" && typeof (o as Record<string, unknown>)[k] === "string" ? (o as Record<string, string>)[k]! : "");
    const accessToken = pick(data, "access_token");
    if (!accessToken) return null;
    const user = (typeof data.user === "object" && data.user ? data.user : {}) as Record<string, unknown>;
    return { accessToken, refreshToken: pick(data, "refresh_token") || refreshToken, userId: pick(user, "id"), email: pick(user, "email") };
  } catch { return null; }
}

async function syncNow(base: string, key: string, session: AccountSession, data: State): Promise<{ status: string; message: string }> {
  const authHeaders = { apikey: key, Authorization: `Bearer ${session.accessToken}` };
  let userId = session.userId; let userEmail = session.email;
  try {
    const ures = await fetch(`${base}/auth/v1/user`, { headers: authHeaders, signal: AbortSignal.timeout(20000) });
    if (ures.status === 401 || ures.status === 403) return { status: "unauthorized", message: "Your session has expired — sign in again to sync." };
    const u = (await ures.json().catch(() => ({}))) as { id?: string; email?: string };
    if (!u.id) return { status: "unauthorized", message: "Couldn't verify your session — sign in again to sync." };
    userId = u.id; userEmail = u.email ?? userEmail;
  } catch { return { status: "unreachable", message: "Couldn't reach the account service. Your progress is safe on this device — try syncing again when you're back online." }; }

  const pg = async (path: string, init: RequestInit): Promise<{ ok: boolean; status: number; body: unknown }> => {
    const res = await fetch(`${base}/rest/v1/${path}`, {
      ...init,
      headers: { ...authHeaders, "Content-Type": "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20000),
    });
    const body: unknown = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  };
  const missing = (b: unknown) => !!b && typeof b === "object" && (b as { code?: string }).code === "PGRST205";
  const denied = (b: unknown) => !!b && typeof b === "object" && (b as { code?: string }).code === "42501";
  const pgMsg = (b: unknown, fb: string) => { const m = (b as { message?: unknown } | null)?.message; return typeof m === "string" && m ? m : fb; };
  const tablesMsg = "Sync isn't set up yet — nothing was written and your progress is safe on this device.";
  const grantsMsg = "Sync was refused — nothing was written and your progress is safe on this device.";

  const probe = await pg("profiles?select=id&limit=1", { method: "GET" });
  if (missing(probe.body)) return { status: "tables_missing", message: tablesMsg };
  if (denied(probe.body)) return { status: "grants_missing", message: grantsMsg };
  if (!probe.ok) return { status: "error", message: `Sync check failed: ${pgMsg(probe.body, `status ${probe.status}`)}` };

  const profile = data.profile;
  if (profile) {
    const r = await pg("profiles", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ id: userId, name: profile.name, email: profile.email || userEmail, palace_name: profile.palaceName }),
    });
    if (missing(r.body)) return { status: "tables_missing", message: tablesMsg };
    if (denied(r.body)) return { status: "grants_missing", message: grantsMsg };
    if (!r.ok) return { status: "error", message: `Couldn't sync your profile: ${pgMsg(r.body, `status ${r.status}`)}` };
  }

  const sessions = [...data.sessions].sort((a, b) => a.id - b.id);
  const bestFor = (lvl: number) => Math.max(0, ...sessions.filter((s) => s.level === lvl).map((s) => s.accuracy));
  let currentLevel = 1;
  for (let lvl = 2; lvl <= 5; lvl++) { if (bestFor(lvl - 1) >= 80) currentLevel = lvl; else break; }
  const daySet = [...new Set(sessions.map((s) => s.createdAt.slice(0, 10)))].sort().reverse();
  let streak = 0;
  for (let i = 0; i < daySet.length; i++) {
    if (i === 0) { streak = 1; continue; }
    const prev = new Date(`${daySet[i - 1]}T00:00:00Z`).getTime();
    const cur = new Date(`${daySet[i]}T00:00:00Z`).getTime();
    if (prev - cur === 86400000) streak++; else break;
  }
  const pr = await pg("progress", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      user_id: userId, current_level: currentLevel,
      best_accuracy: sessions.length ? Math.max(...sessions.map((s) => s.accuracy)) : 0,
      total_attempts: sessions.length, streak_days: streak,
      last_played_on: daySet[0] ?? null, updated_at: new Date().toISOString(),
    }),
  });
  if (missing(pr.body)) return { status: "tables_missing", message: tablesMsg };
  if (denied(pr.body)) return { status: "grants_missing", message: grantsMsg };
  if (!pr.ok) return { status: "error", message: `Couldn't sync your progress summary: ${pgMsg(pr.body, `status ${pr.status}`)}` };

  let syncedIds: number[] = [];
  try { const v: unknown = JSON.parse(localStorage.getItem("pj-synced-attempt-ids") ?? "[]"); if (Array.isArray(v)) syncedIds = v.filter((x): x is number => typeof x === "number"); } catch { syncedIds = []; }
  const unsynced = sessions.filter((s) => !syncedIds.includes(s.id));
  if (unsynced.length > 0) {
    const r = await pg("attempts", {
      method: "POST", headers: { Prefer: "return=minimal" },
      body: JSON.stringify(unsynced.map((s) => ({
        user_id: userId, level: s.level, total_cards: s.totalCards, correct: s.correct,
        accuracy: s.accuracy, memorise_ms: s.memoriseMs, deck: s.deck, recall: s.recall, created_at: s.createdAt,
      }))),
    });
    if (missing(r.body)) return { status: "tables_missing", message: tablesMsg };
    if (denied(r.body)) return { status: "grants_missing", message: grantsMsg };
    if (!r.ok) return { status: "error", message: `Couldn't sync your attempts: ${pgMsg(r.body, `status ${r.status}`)}` };
    try { localStorage.setItem("pj-synced-attempt-ids", JSON.stringify([...syncedIds, ...unsynced.map((s) => s.id)])); } catch { /* storage unavailable */ }
  }

  if (data.cardImages.length > 0) {
    const r = await pg("card_images?on_conflict=user_id,card_code", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(data.cardImages.map((i) => ({ user_id: userId, card_code: i.cardCode, person: i.person, action_text: i.actionText, object_text: i.objectText, image_note: i.imageNote }))),
    });
    if (missing(r.body)) return { status: "tables_missing", message: tablesMsg };
    if (denied(r.body)) return { status: "grants_missing", message: grantsMsg };
    if (!r.ok) return { status: "error", message: `Couldn't sync your card images: ${pgMsg(r.body, `status ${r.status}`)}` };
  }
  if (data.loci.length > 0) {
    const r = await pg("palace_loci?on_conflict=user_id,position", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(data.loci.map((l) => ({ user_id: userId, position: l.position, name: l.name, note: l.note }))),
    });
    if (missing(r.body)) return { status: "tables_missing", message: tablesMsg };
    if (denied(r.body)) return { status: "grants_missing", message: grantsMsg };
    if (!r.ok) return { status: "error", message: `Couldn't sync your palace stops: ${pgMsg(r.body, `status ${r.status}`)}` };
  }

  return { status: "synced", message: "Synced — your progress is saved to your account." };
}

function PlayingCard({ card, small, dim, wrong }: { card: string; small?: boolean; dim?: boolean; wrong?: boolean }) {
  const rank = card.slice(0, -1); const suit = card.slice(-1);
  return (
    <div aria-label={`Card ${card}`} className={`${small ? "w-11 h-16 rounded-md" : "w-[4.6rem] h-[6.6rem] sm:w-24 sm:h-36 rounded-xl"} relative shrink-0 bg-[#fffdf6] shadow-[0_10px_24px_rgba(0,0,0,.35)] border ${wrong ? "border-[var(--red)] ring-2 ring-[var(--red)]" : "border-black/10"} ${dim ? "opacity-40" : ""} flex flex-col justify-between p-1.5 sm:p-2`} style={{ color: isRed(card) ? "#b23a36" : "#1d1a13" }}>
      <div className={`${small ? "text-xs" : "text-lg sm:text-2xl"} font-display font-bold leading-none`}>{rank}<div>{suit}</div></div>
      <div className={`${small ? "text-base" : "text-3xl sm:text-5xl"} self-center leading-none`}>{suit}</div>
      <div className={`${small ? "text-xs" : "text-lg sm:text-2xl"} font-display font-bold leading-none self-end rotate-180`}>{rank}<div>{suit}</div></div>
    </div>
  );
}
function CardBack({ small }: { small?: boolean }) {
  return <div aria-label="Face-down card" className={`${small ? "w-11 h-16 rounded-md" : "w-[4.6rem] h-[6.6rem] sm:w-24 sm:h-36 rounded-xl"} shrink-0 shadow-[0_10px_24px_rgba(0,0,0,.35)] border border-[#c5a880]/50`} style={{ background: "repeating-linear-gradient(45deg,#232a38 0 8px,#1a2130 8px 16px)" }} />;
}

type Phase = "intro" | "memorise" | "recall" | "result";
type Tab = "train" | "quests" | "deck" | "palace" | "progress";

export function App() {
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["state"] });
  const [tab, setTab] = useState<Tab>("train");
  const [showAccount, setShowAccount] = useState(false);
  const data = state.data;
  const [accountSession, setAccountSession] = useState<AccountSession | null>(() => loadAccountSession());
  const [syncMsg, setSyncMsg] = useState("");
  const [syncing, setSyncing] = useState(false);
  // A successful signed-in sync is the ground truth that sync works.
  const [syncOk, setSyncOk] = useState(false);
  const syncSigRef = useRef("");

  const applySession = (s: AccountSession | null) => { storeAccountSession(s); setAccountSession(s); if (!s) setSyncOk(false); };
  const [authNotice, setAuthNotice] = useState("");
  const [recovery, setRecovery] = useState(false);
  const authReturnRef = useRef(false);
  // Landings from email-confirmation / password-recovery / Google links, and
  // a stored session with no local profile yet (new device, cleared data):
  // adopt the session and create the local profile so play just starts.
  useEffect(() => {
    if (!data || authReturnRef.current) return;
    authReturnRef.current = true;
    void (async () => {
      const ret = parseAuthReturn();
      if (ret.error) { setAuthNotice(ret.error); return; }
      let sess = ret.session ?? accountSession;
      if (!sess || data.profile) {
        if (ret.session) applySession(ret.session);
        if (ret.type === "recovery" && ret.session) setRecovery(true);
        return;
      }
      const base = data.account.url; const key = data.account.key;
      if (base && key) sess = await fetchAccountUser(base, key, sess);
      applySession(sess);
      if (ret.type === "recovery") { setRecovery(true); return; }
      const remote = base && key ? await fetchRemoteProfile(base, key, sess) : null;
      const pending = loadPendingProfile();
      const email = sess.email || pending?.email || "";
      await api.saveProfile({
        name: remote?.name || pending?.name || sess.name || email.split("@")[0] || "Trainee",
        email,
        palaceName: remote?.palaceName || pending?.palaceName || "My Memory Palace",
      }).catch(() => undefined);
      invalidate();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const doSync = async (sess: AccountSession): Promise<string> => {
    if (!data) return "";
    setSyncing(true);
    try {
      let s = sess;
      let r = await syncNow(data.account.url, data.account.key, s, data);
      if (r.status === "unauthorized" && s.refreshToken) {
        const refreshed = await refreshAccountSession(data.account.url, data.account.key, s.refreshToken);
        if (refreshed) {
          s = { ...refreshed, userId: refreshed.userId || s.userId, email: refreshed.email || s.email };
          applySession(s);
          r = await syncNow(data.account.url, data.account.key, s, data);
        }
      }
      setSyncMsg(r.message);
      setSyncOk(r.status === "synced");
      return r.message;
    } catch {
      const m = "Sync couldn't run just now — your progress is safe on this device.";
      setSyncMsg(m);
      return m;
    } finally { setSyncing(false); }
  };

  const dataSig = data ? `${data.sessions.length}|${data.cardImages.length}|${data.loci.length}|${data.profile?.email ?? ""}` : "";
  useEffect(() => {
    if (!accountSession || !data || !dataSig) return;
    if (syncSigRef.current === dataSig) return;
    syncSigRef.current = dataSig;
    void doSync(accountSession);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountSession, dataSig]);

  if (state.isPending) return <div className="min-h-screen bg-[var(--bg)] grain flex items-center justify-center"><p className="font-display text-2xl text-[var(--text)] italic">Shuffling the deck…</p></div>;
  if (state.error || !data) return <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-6"><p className="text-[var(--text)]">The deck couldn't be dealt. <button type="button" className="underline" onClick={() => state.refetch()}>Try again</button></p></div>;
  if (recovery && accountSession) return <ResetPassword session={accountSession} accountUrl={data.account.url} accountKey={data.account.key} onDone={() => { setRecovery(false); if (!data.profile) invalidate(); }} />;
  if (!data.profile) return <Login onDone={invalidate} onAccountSession={applySession} accountUrl={data.account.url} accountKey={data.account.key} initialNotice={authNotice} />;

  const best = (lvl: number) => Math.max(0, ...data.sessions.filter((s) => s.level === lvl).map((s) => s.accuracy));
  const unlocked = (lvl: number) => lvl === 1 || best(lvl - 1) >= 80;
  const gameCtx: GameCtx = {
    sessions: data.sessions,
    paoCount: data.cardImages.filter((i) => i.person || i.imageNote).length,
    lociCount: data.loci.length,
    streak: computeStreak(data.sessions),
    bestByLevel: best,
  };
  const totalXp = data.sessions.reduce((a, s) => a + sessionXp(s), 0) + data.game.bonusXp;
  const rank = playerRank(totalXp);
  const firstName = data.profile.name.split(" ")[0] ?? data.profile.name;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] grain">
      <div aria-hidden className="pt-safe" />
      <header className="px-4 sm:px-8 pt-4 pb-3 max-w-6xl mx-auto">
        <div className="flex items-center gap-3">
          <div aria-hidden className="w-12 h-12 shrink-0 rounded-2xl bg-[var(--accent)] text-[var(--on-accent)] font-display font-black text-xl flex items-center justify-center shadow-lg">{(firstName[0] ?? "P").toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-xl font-black leading-tight truncate">{firstName} · {rank.rank}</p>
            <XpBar xp={totalXp} compact />
          </div>
          <div className="shrink-0 flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5" role="img" aria-label={`${gameCtx.streak} day streak`}>
            <Flame size={18} className={gameCtx.streak > 0 ? "fill-orange-400 text-orange-500" : "text-[var(--dim)]"} />
            <span className="font-extrabold text-sm">{gameCtx.streak}</span>
          </div>
        </div>
        {accountSession && syncMsg && !syncOk && <p role="status" className="text-xs text-[var(--dim)] mt-2">Sync didn't complete — progress is safe on this device. <button type="button" aria-label="Retry sync" disabled={syncing} onClick={() => { syncSigRef.current = ""; void doSync(accountSession); }} className="underline font-bold text-[var(--gold)] disabled:opacity-50">{syncing ? "Syncing…" : "Retry"}</button></p>}
      </header>

      <nav aria-label="Sections" className="px-4 sm:px-8 max-w-6xl mx-auto flex gap-2 overflow-x-auto pb-2">
        {([["train", "Play", Gamepad2], ["quests", "Quests", Swords], ["deck", "Deck · PAO", Layers], ["palace", "Palace", MapPin], ["progress", "Profile", Trophy]] as [Tab, string, typeof Play][]).map(([t, label, Icon]) => (
          <button key={t} type="button" aria-label={`Open ${label}`} onClick={() => setTab(t)} className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold border inline-flex items-center gap-1.5 ${tab === t ? "bg-[var(--accent)] text-[var(--on-accent)] border-transparent" : "border-[var(--border)] text-[var(--dim)]"}`}><Icon size={16} />{label}</button>
        ))}
      </nav>

      <main className="px-4 sm:px-8 pb-28 max-w-6xl mx-auto">
        {tab === "train" && <TrainTab data={data} best={best} unlocked={unlocked} gameCtx={gameCtx} onSaved={invalidate} goQuests={() => setTab("quests")} />}
        {tab === "quests" && <QuestsTab data={data} gameCtx={gameCtx} onSaved={invalidate} />}
        {tab === "deck" && <DeckTab data={data} onSaved={invalidate} />}
        {tab === "palace" && <PalaceTab data={data} onSaved={invalidate} />}
        {tab === "progress" && <ProgressTab data={data} gameCtx={gameCtx} totalXp={totalXp} />}
      </main>

      <footer className="px-4 sm:px-8 pb-10 max-w-6xl mx-auto">
        <div className="border-t border-[var(--border)] pt-4">
          {accountSession ? (
            <p className="text-xs text-[var(--dim)]">
              Signed in{accountSession.email ? ` as ${accountSession.email}` : ""}{syncOk ? " · Synced" : ""}
              <button type="button" aria-label="Sync now" disabled={syncing} onClick={() => { syncSigRef.current = dataSig; void doSync(accountSession); }} className="font-bold text-[var(--gold)] underline ml-3 disabled:opacity-50">{syncing ? "Syncing…" : "Sync now"}</button>
              <button type="button" aria-label="Sign out" onClick={() => { applySession(null); setSyncMsg(""); setSyncOk(false); syncSigRef.current = ""; }} className="font-bold text-[var(--gold)] underline ml-3">Sign out</button>
            </p>
          ) : (
            <p className="text-xs text-[var(--dim)]">
              Progress saved on this device.
              <button type="button" aria-label="Sign in to sync" aria-expanded={showAccount} onClick={() => setShowAccount((v) => !v)} className="font-bold text-[var(--gold)] underline ml-2">{showAccount ? "Hide sign-in" : "Sign in to sync"}</button>
            </p>
          )}
          {!accountSession && showAccount && <AccountSignIn accountUrl={data.account.url} accountKey={data.account.key} initialEmail={data.profile.email} onAccountSession={applySession} />}
        </div>
      </footer>
    </div>
  );
}

function ResetPassword({ session, accountUrl, accountKey, onDone }: { session: AccountSession; accountUrl: string; accountKey: string; onDone: () => void }) {
  const [password, setPassword] = useState(""); const [err, setErr] = useState("");
  const mut = useMutation({
    mutationFn: () => accountUpdatePassword(accountUrl, accountKey, session, password),
    onSuccess: (r) => { if (r.ok) onDone(); else setErr(r.message); },
    onError: () => setErr("Couldn't update the password. Try again."),
  });
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] grain flex flex-col">
      <div aria-hidden className="pt-safe" />
      <form className="flex-1 flex flex-col justify-center px-6 py-10 max-w-xl mx-auto w-full space-y-3" onSubmit={(e) => { e.preventDefault(); if (password.length < 6) { setErr("Use at least 6 characters."); return; } setErr(""); mut.mutate(); }}>
        <h1 className="font-display text-4xl font-black text-center">Set a new password</h1>
        <div>
          <label htmlFor="reset-password" className="text-sm font-bold">New password</label>
          <input id="reset-password" type="password" autoComplete="new-password" maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3" />
        </div>
        {err && <p role="alert" className="text-sm text-[var(--red)]">{err}</p>}
        <button type="submit" disabled={mut.isPending} className="w-full rounded-xl bg-[var(--accent)] text-[var(--on-accent)] font-extrabold py-3 glow">{mut.isPending ? "Saving…" : "Save password & play"}</button>
      </form>
    </div>
  );
}


// Sign-in for players already playing on this device. Account settings
// themselves are never shown: configuration comes from the site owner.
function AccountSignIn({ accountUrl, accountKey, initialEmail, onAccountSession }: {
  accountUrl: string; accountKey: string; initialEmail: string;
  onAccountSession: (s: AccountSession | null) => void;
}) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState(initialEmail ?? "");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState(""); const [notice, setNotice] = useState("");
  const googleEnabled = useGoogleEnabled(accountUrl, accountKey);
  const [googleBusy, setGoogleBusy] = useState(false);
  const authMut = useMutation({
    mutationFn: async (m: "in" | "up") => accountAuth(m, accountUrl, accountKey, email, password, {}),
    onSuccess: async (r) => {
      if (r.status === "error") { setErr(r.message); setNotice(""); if (r.code === "user_already_exists") setMode("in"); return; }
      if (r.status === "confirm_email") { setNotice(r.message); setErr(""); return; }
      if (r.session) { onAccountSession(await fetchAccountUser(accountUrl, accountKey, r.session)); setErr(""); setNotice("Signed in — syncing your progress."); }
    },
    onError: () => setErr("Sign-in didn't work. Try again."),
  });
  const emailMut = useMutation({
    mutationFn: async (kind: "resend" | "recover") => accountEmailAction(kind, accountUrl, accountKey, email),
    onSuccess: (r) => { if (r.ok) { setNotice(r.message); setErr(""); } else { setErr(r.message); setNotice(""); } },
    onError: () => setErr("That email couldn't be sent. Try again."),
  });
  const validEmail = () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const submit = () => {
    if (!validEmail()) { setErr("That email doesn't look right."); return; }
    if (password.length < 6) { setErr("Passwords need at least 6 characters."); return; }
    setErr(""); setNotice(""); authMut.mutate(mode);
  };
  const emailAction = (kind: "resend" | "recover") => {
    if (!validEmail()) { setErr("That email doesn't look right."); return; }
    setErr(""); setNotice(""); emailMut.mutate(kind);
  };
  const google = async () => {
    setErr(""); setNotice(""); setGoogleBusy(true);
    const problem = await startGoogleSignIn(accountUrl, accountKey);
    if (problem) { setErr(problem); setGoogleBusy(false); }
  };
  const busy = authMut.isPending || emailMut.isPending || googleBusy;
  return (
    <div className="mt-4 max-w-md space-y-3">
      <button type="button" disabled={busy} onClick={() => void google()} className="w-full rounded-xl bg-[var(--surface)] border border-[var(--border)] font-extrabold py-3 disabled:opacity-50">Continue with Google</button>
      {googleEnabled === false && <p role="status" className="text-xs text-[var(--dim)]">Google isn’t switched on yet — email below works.</p>}
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1" role="tablist" aria-label="Sign in or create account">
        {([["in", "Sign in"], ["up", "Create account"]] as const).map(([m, label]) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setErr(""); setNotice(""); }} className={`rounded-lg py-2 font-extrabold text-sm ${mode === m ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}>{label}</button>
        ))}
      </div>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div><label htmlFor="account-email" className="text-sm font-bold">Email</label>
          <input id="account-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3" /></div>
        <div><label htmlFor="account-password" className="text-sm font-bold">Password</label>
          <input id="account-password" type="password" autoComplete={mode === "up" ? "new-password" : "current-password"} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === "up" ? "At least 6 characters" : "Your password"} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3" /></div>
        {err && <p role="alert" className="text-sm text-[var(--red)]">{err}</p>}
        {notice && <p role="status" className="text-sm rounded-xl border border-[var(--gold)] bg-[var(--surface)] px-4 py-3 font-semibold">📧 {notice}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-[var(--accent)] text-[var(--on-accent)] font-extrabold py-3 disabled:opacity-50">{authMut.isPending ? "One moment…" : mode === "up" ? "Create account" : "Sign in"}</button>
        <p className="text-sm text-[var(--dim)]">
          <button type="button" disabled={busy} onClick={() => emailAction("recover")} className="underline font-bold text-[var(--gold)]">Forgot password?</button>
          <span aria-hidden> · </span>
          <button type="button" disabled={busy} onClick={() => emailAction("resend")} className="underline font-bold text-[var(--gold)]">Resend confirmation email</button>
        </p>
      </form>
    </div>
  );
}

function Login({ onDone, onAccountSession, accountUrl, accountKey, initialNotice }: { onDone: () => void; onAccountSession: (s: AccountSession | null) => void; accountUrl: string; accountKey: string; initialNotice?: string }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [palace, setPalace] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState(""); const [notice, setNotice] = useState(initialNotice ?? "");
  const [showHelp, setShowHelp] = useState(false);
  const googleEnabled = useGoogleEnabled(accountUrl, accountKey);
  const [googleBusy, setGoogleBusy] = useState(false);
  const finishSignedIn = async (sess: AccountSession) => {
    const full = accountUrl && accountKey ? await fetchAccountUser(accountUrl, accountKey, sess) : sess;
    onAccountSession(full);
    const remote = accountUrl && accountKey ? await fetchRemoteProfile(accountUrl, accountKey, full) : null;
    await api.saveProfile({
      name: remote?.name || name.trim() || full.name || full.email.split("@")[0] || "Trainee",
      email: full.email,
      palaceName: remote?.palaceName || palace.trim() || "My Memory Palace",
    });
    onDone();
  };
  const save = useMutation({
    mutationFn: () => api.saveProfile({ name: name.trim() || email.trim().split("@")[0] || "Trainee", email: email.trim(), palaceName: palace.trim() || "My Memory Palace" }),
    onSuccess: onDone,
    onError: (e) => setErr(e instanceof Error ? e.message : "Couldn't start. Try again."),
  });
  const accountAuthMut = useMutation({
    mutationFn: async (m: "in" | "up") => accountAuth(m, accountUrl, accountKey, email, password, { name: name.trim(), palaceName: palace.trim() }),
    onSuccess: async (r) => {
      if (r.status === "error") {
        setErr(r.message); setNotice("");
        setShowHelp(["invalid_credentials", "email_not_confirmed", "user_already_exists"].includes(r.code ?? ""));
        if (r.code === "user_already_exists") setMode("in");
        return;
      }
      if (r.status === "confirm_email") { setNotice(r.message); setErr(""); setShowHelp(true); return; }
      if (!r.session) return;
      try { await finishSignedIn(r.session); }
      catch (e) { setErr(e instanceof Error ? e.message : "Signed in, but your profile couldn't be saved on this device."); }
    },
    onError: (e) => setErr(e instanceof Error ? e.message : "Sign-in didn't work. Try again."),
  });
  const emailActionMut = useMutation({
    mutationFn: async (kind: "resend" | "recover") => accountEmailAction(kind, accountUrl, accountKey, email),
    onSuccess: (r) => { if (r.ok) { setNotice(r.message); setErr(""); } else { setErr(r.message); setNotice(""); } },
    onError: () => setErr("That email couldn't be sent. Try again."),
  });
  const validEmail = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setErr("That email doesn't look right."); return false; }
    return true;
  };
  const submit = () => {
    if (!validEmail()) return;
    if (password.length < 6) { setErr("Passwords need at least 6 characters."); return; }
    setErr(""); setNotice("");
    stashPendingProfile({ name: name.trim(), palaceName: palace.trim(), email: email.trim().toLowerCase() });
    accountAuthMut.mutate(mode);
  };
  const emailAction = (kind: "resend" | "recover") => {
    if (!validEmail()) return;
    setErr(""); setNotice("");
    emailActionMut.mutate(kind);
  };
  const google = async () => {
    setErr(""); setNotice(""); setGoogleBusy(true);
    stashPendingProfile({ name: name.trim(), palaceName: palace.trim(), email: email.trim().toLowerCase() });
    const problem = await startGoogleSignIn(accountUrl, accountKey);
    if (problem) { setErr(problem); setGoogleBusy(false); }
  };
  const busy = accountAuthMut.isPending || emailActionMut.isPending;
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] grain flex flex-col">
      <div aria-hidden className="pt-safe" />
      <div className="flex-1 flex flex-col justify-center px-6 py-10 max-w-xl mx-auto w-full">
        <div className="flex gap-2 mb-8 justify-center" aria-hidden>
          {["A♠", "K♥", "Q♦"].map((c, i) => <div key={c} className="deal-in" style={{ animationDelay: `${i * 120}ms`, transform: `rotate(${(i - 1) * 7}deg)` }}><PlayingCard card={c} /></div>)}
        </div>
        <p className="text-center text-xs tracking-[.3em] uppercase text-[var(--gold)] font-bold">Memory Palace</p>
        <h1 className="font-display text-5xl sm:text-6xl font-black text-center leading-[1.02] mt-3">Memorise a deck.<br /><em className="font-medium">Card by card.</em></h1>
        <p className="text-center text-[var(--dim)] mt-4 max-w-md mx-auto">Train like Patrick Jane. 5 cards today — 52 when you've earned them.</p>
        <div className="mt-8 space-y-3">
          <button type="button" disabled={googleBusy} onClick={() => void google()} className="w-full rounded-xl bg-[var(--surface)] border border-[var(--border)] font-extrabold py-3.5 inline-flex items-center justify-center gap-2.5 disabled:opacity-50">
            <span aria-hidden className="font-black text-lg leading-none"><span className="text-[#4285f4]">G</span></span> Continue with Google
          </button>
          {googleEnabled === false && <p role="status" className="text-xs text-center text-[var(--dim)]">Google isn’t switched on yet — email below works.</p>}
          <div className="flex items-center gap-3 text-[var(--dim)]"><span className="h-px flex-1 bg-[var(--border)]" /><span className="text-xs font-bold uppercase tracking-widest">or with email</span><span className="h-px flex-1 bg-[var(--border)]" /></div>
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1" role="tablist" aria-label="Sign in or create account">
            {([["in", "Sign in"], ["up", "Create account"]] as const).map(([m, label]) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setErr(""); setNotice(""); setShowHelp(false); }} className={`rounded-lg py-2.5 font-extrabold ${mode === m ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}>{label}</button>
            ))}
          </div>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            {mode === "up" && (
              <>
                <div>
                  <label htmlFor="login-name" className="text-sm font-bold">Your name</label>
                  <input id="login-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chiranth" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3" />
                </div>
                <div>
                  <label htmlFor="login-palace" className="text-sm font-bold">Name your memory palace <span className="text-[var(--dim)] font-normal">(optional — a place you know perfectly)</span></label>
                  <input id="login-palace" value={palace} onChange={(e) => setPalace(e.target.value)} placeholder="My childhood home" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3" />
                </div>
              </>
            )}
            <div>
              <label htmlFor="login-email" className="text-sm font-bold">Email</label>
              <input id="login-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3" />
            </div>
            <div>
              <label htmlFor="login-password" className="text-sm font-bold">Password</label>
              <input id="login-password" type="password" autoComplete={mode === "up" ? "new-password" : "current-password"} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === "up" ? "At least 6 characters" : "Your password"} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3" />
            </div>
            {err && <p role="alert" className="text-sm text-[var(--red)]">{err}</p>}
            {notice && <p role="status" className="text-sm rounded-xl border border-[var(--gold)] bg-[var(--surface)] px-4 py-3 font-semibold">📧 {notice}</p>}
            <button type="submit" disabled={busy} className="w-full rounded-xl bg-[var(--accent)] text-[var(--on-accent)] font-extrabold py-3.5 glow disabled:opacity-50">{accountAuthMut.isPending ? "One moment…" : mode === "up" ? "Create account" : "Sign in"}</button>
            {mode === "up" && <p className="text-xs text-center text-[var(--dim)]">We'll email you a confirmation link — tap it and you land back here, signed in.</p>}
            {(mode === "in" || showHelp) && (
              <p className="text-sm text-center text-[var(--dim)]">
                <button type="button" disabled={busy} onClick={() => emailAction("recover")} className="underline font-bold text-[var(--gold)]">Forgot password?</button>
                <span aria-hidden> · </span>
                <button type="button" disabled={busy} onClick={() => emailAction("resend")} className="underline font-bold text-[var(--gold)]">Resend confirmation email</button>
              </p>
            )}
          </form>
          <div className="flex items-center gap-3 text-[var(--dim)]"><span className="h-px flex-1 bg-[var(--border)]" /><span className="text-xs font-bold uppercase tracking-widest">or</span><span className="h-px flex-1 bg-[var(--border)]" /></div>
          <button type="button" disabled={save.isPending} onClick={() => { setErr(""); save.mutate(); }} className="w-full rounded-xl border border-[var(--border)] font-extrabold py-3 text-base">Just play on this device →</button>
        </div>
      </div>
    </div>
  );
}

function ResultPanel({ result, deck, recall, bestCombo, newBadges, onAgain, onMap, onNext, goQuests }: {
  result: Session; deck: string[]; recall: string[]; bestCombo: number; newBadges: Achievement[];
  onAgain: () => void; onMap: () => void; onNext: (() => void) | null; goQuests: () => void;
}) {
  const xp = sessionXp(result);
  const shownXp = useCountUp(xp);
  const shownAcc = useCountUp(result.accuracy);
  const stars = roundStars(result.accuracy);
  const celebrate = result.accuracy >= 80 || newBadges.length > 0;
  const wrongIdx = deck.map((c, i) => (recall[i] !== c ? i : -1)).filter((i) => i >= 0);
  return (
    <div className="rounded-3xl bg-[var(--surface)] border border-[var(--border)] p-6 sm:p-8 text-center relative overflow-hidden">
      {celebrate && <Confetti />}
      <div className="flex justify-center gap-1.5" aria-label={`${stars} of 3 stars earned`}>
        {[1, 2, 3].map((i) => <span key={i} className={i <= stars ? "star-pop" : ""} style={{ animationDelay: `${0.15 + i * 0.18}s` }}><Star size={44} className={i <= stars ? "fill-[var(--gold)] text-[var(--gold)] drop-shadow" : "text-[var(--border)]"} /></span>)}
      </div>
      <p className="font-display text-6xl font-black mt-3">{shownAcc}%</p>
      <p className="text-[var(--dim)] font-semibold mt-1">{result.correct} of {result.totalCards} exact · {fmtMs(result.memoriseMs)} · best combo ×{bestCombo}</p>
      <p className="pop-in inline-flex items-center gap-1.5 mt-4 rounded-full bg-[var(--gold)] text-[#171208] font-black px-4 py-2 text-lg" role="status"><Zap size={18} className="fill-current" /> +{shownXp} XP</p>
      <p className="mt-4 font-display text-xl font-bold">{result.accuracy === 100 ? "Flawless walk." : result.accuracy >= 80 ? "Level cleared!" : result.accuracy >= 40 ? "Good reps. Check the red cards, go again." : "Every miss is a map pin. Look, rebuild, retry."}</p>

      {newBadges.length > 0 && (
        <div className="mt-5 space-y-2 text-left" role="status" aria-label="New achievements unlocked">
          {newBadges.map((a, i) => (
            <div key={a.id} className="pop-in flex items-center gap-3 rounded-2xl border-2 border-[var(--gold)] bg-[var(--surface2)] px-4 py-3" style={{ animationDelay: `${0.3 + i * 0.15}s` }}>
              <span className="w-10 h-10 rounded-full bg-[var(--gold)] text-[#171208] flex items-center justify-center shrink-0">{achIcon(a.icon)}</span>
              <div className="flex-1 min-w-0"><p className="text-xs font-extrabold uppercase tracking-widest text-[var(--gold)]">Badge unlocked</p><p className="font-extrabold leading-tight">{a.name}</p></div>
              <Sparkles size={20} className="text-[var(--gold)] shrink-0" />
            </div>
          ))}
        </div>
      )}

      {wrongIdx.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-extrabold uppercase tracking-widest text-[var(--dim)]">Where the walk broke</p>
          <div className="mt-2 flex flex-wrap gap-3 justify-center">
            {wrongIdx.map((i) => (
              <div key={i} className="text-center">
                <PlayingCard card={deck[i]!} small wrong />
                <p className="text-[11px] mt-1 text-[var(--red)] font-bold">you said {recall[i] ?? "—"}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-2 mt-6 flex-wrap justify-center">
        <button type="button" onClick={onAgain} className="rounded-2xl bg-[var(--accent)] text-[var(--on-accent)] px-6 py-3 font-extrabold inline-flex items-center gap-2"><Play size={18} className="fill-current" /> Play again</button>
        {onNext && <button type="button" onClick={onNext} className="pop-in rounded-2xl bg-[var(--gold)] text-[#171208] px-6 py-3 font-extrabold">Next level →</button>}
        <button type="button" onClick={onMap} className="rounded-2xl border border-[var(--border)] px-5 py-3 font-bold">Level map</button>
        {newBadges.length > 0 && <button type="button" onClick={goQuests} className="rounded-2xl border border-[var(--gold)] text-[var(--gold)] px-5 py-3 font-bold">See quests</button>}
      </div>
    </div>
  );
}

function TrainTab({ data, best, unlocked, gameCtx, onSaved, goQuests }: { data: State; best: (n: number) => number; unlocked: (n: number) => boolean; gameCtx: GameCtx; onSaved: () => void; goQuests: () => void }) {
  const [level, setLevel] = useState(1);
  const [phase, setPhase] = useState<Phase>("intro");
  const [deck, setDeck] = useState<string[]>([]);
  const [recall, setRecall] = useState<string[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const startedAtRef = useRef(0);
  const [result, setResult] = useState<Session | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [lastPick, setLastPick] = useState<{ pos: number; ok: boolean } | null>(null);
  const [newBadges, setNewBadges] = useState<Achievement[]>([]);
  const [soundOn, setSoundOn] = useState(false);
  const [tipIdx, setTipIdx] = useState<number | null>(null);
  const [whyOpen, setWhyOpen] = useState(false);
  const achBeforeRef = useRef<Set<string>>(new Set());
  const cfg = LEVELS[level - 1]!;
  const imgFor = (code: string) => data.cardImages.find((i) => i.cardCode === code);
  const locusFor = (pos: number) => data.loci.find((l) => l.position === pos)?.name ?? DEFAULT_LOCI[(pos - 1) % DEFAULT_LOCI.length]!;

  const achIdsFor = (sessions: Session[]): Set<string> => {
    const g: GameCtx = {
      sessions, paoCount: gameCtx.paoCount, lociCount: gameCtx.lociCount,
      streak: computeStreak(sessions),
      bestByLevel: (lvl) => Math.max(0, ...sessions.filter((s) => s.level === lvl).map((s) => s.accuracy)),
    };
    return new Set(ACHIEVEMENTS.filter((a) => a.test(g)).map((a) => a.id));
  };

  const save = useMutation({
    mutationFn: (s: { correct: number; accuracy: number; ms: number }) => api.saveSession({ level, totalCards: deck.length, correct: s.correct, accuracy: s.accuracy, memoriseMs: s.ms, deck, recall }),
    onSuccess: (_r, s) => {
      const sess: Session = { id: 0, level, totalCards: deck.length, correct: s.correct, accuracy: s.accuracy, memoriseMs: s.ms, deck, recall, createdAt: new Date().toISOString() };
      setResult(sess);
      const after = achIdsFor([...data.sessions, sess]);
      setNewBadges(ACHIEVEMENTS.filter((a) => after.has(a.id) && !achBeforeRef.current.has(a.id)));
      if (soundOn && (s.accuracy >= 80)) sfx.win();
      onSaved();
    },
    onError: () => {},
  });

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const startMemorise = () => {
    achBeforeRef.current = achIdsFor(data.sessions);
    setDeck(shuffle(cfg.cards)); setRecall([]); setResult(null); setElapsed(0); setCombo(0); setBestCombo(0); setLastPick(null); setNewBadges([]); setPhase("memorise");
    startedAtRef.current = Date.now();
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => setElapsed(Date.now() - startedAtRef.current), 250);
  };
  const hideCards = () => { if (timer.current) clearInterval(timer.current); setPhase("recall"); };
  const pick = (code: string) => {
    const pos = recall.length;
    const ok = deck[pos] === code;
    setLastPick({ pos, ok });
    if (ok) { const c = combo + 1; setCombo(c); setBestCombo((b) => Math.max(b, c)); if (soundOn) sfx.right(); }
    else { setCombo(0); if (soundOn) sfx.wrong(); }
    setRecall((p) => [...p, code]);
  };
  const undo = () => {
    setRecall((p) => {
      const next = p.slice(0, -1);
      let c = 0;
      for (let i = next.length - 1; i >= 0; i--) { if (next[i] === deck[i]) c++; else break; }
      setCombo(c);
      return next;
    });
    setLastPick(null);
  };
  const submit = () => {
    const correct = deck.filter((c, i) => recall[i] === c).length;
    const accuracy = Math.round((correct / deck.length) * 100);
    save.mutate({ correct, accuracy, ms: elapsed || Date.now() - startedAtRef.current });
    setPhase("result");
  };

  const todaySessions = data.sessions.filter((s) => dayKey(s.createdAt) === todayKey());
  const dq = dailyQuestFor(new Date());
  const dqDone = Math.min(dq.target, dq.progress(todaySessions));
  const dqClaimed = data.game.claimedKeys.includes(`daily:${todayKey()}:${dq.id}`);
  const claimDaily = useMutation({
    mutationFn: () => api.claimReward({ key: `daily:${todayKey()}:${dq.id}`, xp: dq.xp }),
    onSuccess: onSaved, onError: () => {},
  });

  return (
    <section aria-label="Play">
      {/* Level map: a path of nodes, 5 → 52 cards */}
      <div className="py-4" role="list" aria-label="Level map">
        <div className="relative flex items-start justify-between max-w-xl mx-auto px-1">
          <div aria-hidden className="absolute left-6 right-6 top-6 h-1 rounded bg-[var(--surface2)]" />
          <div aria-hidden className="absolute left-6 top-6 h-1 rounded bg-[var(--gold)]" style={{ width: `${(LEVELS.filter((l) => best(l.level) >= 80).length / (LEVELS.length - 1)) * 88}%` }} />
          {LEVELS.map((l) => {
            const open = unlocked(l.level); const stars = levelStars(data.sessions, l.level); const cleared = best(l.level) >= 80;
            return (
              <div key={l.level} className="relative flex flex-col items-center w-14" role="listitem">
                <button type="button" disabled={!open} aria-label={`Level ${l.level}: ${l.cards} cards${open ? "" : " (locked — clear the previous level to unlock)"}`} onClick={() => { setLevel(l.level); setPhase("intro"); setResult(null); }}
                  className={`w-12 h-12 rounded-full border-2 font-display font-black text-lg flex items-center justify-center z-10 ${level === l.level && phase === "intro" ? "node-pulse" : ""} ${cleared ? "bg-[var(--gold)] text-[#171208] border-[var(--gold)]" : open ? "bg-[var(--surface)] border-[var(--gold)] text-[var(--text)]" : "bg-[var(--surface2)] border-[var(--border)] text-[var(--dim)]"}`}>
                  {open ? l.cards : <Lock size={18} />}
                </button>
                <span className="mt-1.5"><Stars n={stars} size={11} /></span>
                <span className="text-[10px] font-bold text-[var(--dim)]">Lv {l.level}</span>
              </div>
            );
          })}
        </div>
      </div>

      {phase === "intro" && (
        <div className="space-y-3">
          <div className="rounded-3xl bg-[var(--surface)] border border-[var(--border)] p-6 text-center relative overflow-hidden">
            <p className="text-xs uppercase tracking-[.25em] text-[var(--gold)] font-bold">Level {cfg.level} · {cfg.focus}</p>
            <h2 className="font-display text-3xl sm:text-4xl font-black mt-1.5">{cfg.title}</h2>
            <div className="mt-2 flex justify-center"><Stars n={levelStars(data.sessions, cfg.level)} size={22} /></div>
            <p className="mt-2 text-sm text-[var(--dim)]">{best(cfg.level) > 0 ? `Best: ${best(cfg.level)}%` : "Not played yet"} · {cfg.cards * 10}+ XP up for grabs</p>
            <button type="button" onClick={startMemorise} aria-label={`Play level ${cfg.level} with ${cfg.cards} cards`} className="mt-5 w-full sm:w-auto rounded-2xl bg-[var(--accent)] text-[var(--on-accent)] font-extrabold px-10 py-4 text-lg inline-flex items-center justify-center gap-2 glow"><Play size={22} className="fill-current" /> Play · {cfg.cards} cards</button>
            <p className="mt-3 text-sm text-[var(--dim)]">One tip: {cfg.lesson}</p>
            <button type="button" aria-label="Toggle sound effects" aria-pressed={soundOn} onClick={() => setSoundOn((v) => !v)} className="absolute top-3 right-3 rounded-full border border-[var(--border)] p-2 text-[var(--dim)]">{soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}</button>
          </div>

          {/* Daily quest strip */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-[var(--surface2)] flex items-center justify-center text-[var(--gold)] shrink-0"><Target size={18} /></span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-extrabold leading-snug">Daily quest · {dq.name}</p>
              <div className="mt-1 h-2 rounded-full bg-[var(--surface2)] overflow-hidden"><div className="xp-bar-fill h-full bg-[var(--gold)] rounded-full" style={{ width: `${(dqDone / dq.target) * 100}%` }} /></div>
            </div>
            {dqClaimed
              ? <span className="inline-flex items-center gap-1 text-sm font-extrabold text-[var(--green)] shrink-0"><Check size={16} /> +{dq.xp} XP</span>
              : dqDone >= dq.target
                ? <button type="button" aria-label={`Claim daily quest reward of ${dq.xp} XP`} disabled={claimDaily.isPending} onClick={() => claimDaily.mutate()} className="pop-in shrink-0 rounded-xl bg-[var(--gold)] text-[#171208] font-extrabold px-3.5 py-2 text-sm inline-flex items-center gap-1"><Gift size={16} /> Claim {dq.xp} XP</button>
                : <span className="text-sm font-bold text-[var(--dim)] shrink-0">{dqDone}/{dq.target}</span>}
          </div>

          {/* Technique chips: one line each, depth on tap */}
          <div>
            <div className="flex gap-1.5 overflow-x-auto pb-1" role="list" aria-label="Techniques">
              {TECHNIQUES.map((t, i) => (
                <button key={t.name} type="button" aria-label={`Technique: ${t.name}`} aria-pressed={tipIdx === i} onClick={() => { setTipIdx(tipIdx === i ? null : i); setWhyOpen(false); }} className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold border ${tipIdx === i ? "bg-[var(--surface2)] border-[var(--gold)] text-[var(--text)]" : "border-[var(--border)] text-[var(--dim)]"}`}>{t.name}</button>
              ))}
            </div>
            {tipIdx !== null && TECHNIQUES[tipIdx] && (
              <div className="float-up mt-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                <p className="text-sm"><strong>{TECHNIQUES[tipIdx]!.name}:</strong> {TECHNIQUES[tipIdx]!.steps[0]}</p>
                <button type="button" aria-label="Toggle why this technique works" aria-expanded={whyOpen} onClick={() => setWhyOpen((v) => !v)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-extrabold text-[var(--gold)]">Why it works <ChevronDown size={14} className={whyOpen ? "rotate-180 transition-transform" : "transition-transform"} /></button>
                {whyOpen && <p className="mt-1.5 text-sm text-[var(--dim)] leading-relaxed">{TECHNIQUES[tipIdx]!.psych}</p>}
              </div>
            )}
          </div>
        </div>
      )}

      {phase === "memorise" && (
        <div className="rounded-3xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-8">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="font-display text-2xl font-black">Place each card. Make it weird.</h2>
            <div className="flex items-center gap-2.5">
              <svg width="52" height="52" viewBox="0 0 52 52" role="img" aria-label={`Memorising time ${fmtMs(elapsed)}, par ${fmtMs(cfg.cards * 12000)}`} className="-rotate-90">
                <circle cx="26" cy="26" r="22" fill="none" stroke="var(--surface2)" strokeWidth="5" />
                <circle cx="26" cy="26" r="22" fill="none" stroke={elapsed > cfg.cards * 12000 ? "var(--red)" : "var(--gold)"} strokeWidth="5" strokeLinecap="round" strokeDasharray={138.2} strokeDashoffset={138.2 * (1 - Math.min(1, elapsed / (cfg.cards * 12000)))} style={{ transition: "stroke-dashoffset .3s linear" }} />
              </svg>
              <div>
                <p className="font-display text-2xl font-bold text-[var(--gold)] leading-none">{fmtMs(elapsed)}</p>
                <p className="text-[11px] text-[var(--dim)] font-bold mt-0.5">par {fmtMs(cfg.cards * 12000)}</p>
              </div>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            {deck.map((c, i) => {
              const img = imgFor(c);
              return (
                <div key={`${c}-${i}`} className="deal-in" style={{ animationDelay: `${i * 70}ms` }}>
                  <PlayingCard card={c} small={deck.length > 15} />
                  <p className="text-[11px] text-center mt-1.5 font-bold text-[var(--gold)] max-w-[5.5rem]">{i + 1}. {locusFor(i + 1)}</p>
                  {img && (img.person || img.imageNote) && <p className="text-[11px] text-center text-[var(--dim)] max-w-[5.5rem]">{img.person || img.imageNote}</p>}
                </div>
              );
            })}
          </div>
          <button type="button" onClick={hideCards} className="mt-5 w-full sm:w-auto rounded-2xl bg-[var(--accent)] text-[var(--on-accent)] font-extrabold px-8 py-3.5 text-base">Hide cards — test me</button>
        </div>
      )}

      {phase === "recall" && (
        <div className="rounded-3xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-8">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="font-display text-2xl font-black">Walk the palace. Tap each card.</h2>
            <div className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-extrabold text-sm ${combo >= 2 ? "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300 pop-in" : "bg-[var(--surface2)] text-[var(--dim)]"}`} key={combo} role="status" aria-label={`Combo ${combo} in a row`}>
              <Flame size={16} className={combo >= 2 ? "fill-orange-400 text-orange-500" : ""} /> Combo ×{combo}
            </div>
          </div>
          <div className="mt-3 flex gap-1" aria-hidden>{deck.map((_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < recall.length ? (recall[i] === deck[i] ? "bg-[var(--green)]" : "bg-[var(--red)]") : "bg-[var(--surface2)]"}`} />)}</div>
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Your recall so far">
            {deck.map((_, i) => recall[i] ? (
              <div key={i} className={`relative ${lastPick?.pos === i && !lastPick.ok ? "shake" : lastPick?.pos === i ? "pop-in" : ""}`}>
                <PlayingCard card={recall[i]!} small wrong={recall[i] !== deck[i]} />
                <span aria-hidden className={`absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center text-white shadow ${recall[i] === deck[i] ? "bg-[var(--green)]" : "bg-[var(--red)]"}`}>{recall[i] === deck[i] ? <Check size={12} strokeWidth={3.5} /> : <X size={12} strokeWidth={3.5} />}</span>
                <span className="sr-only">{recall[i] === deck[i] ? "Correct" : `Wrong — the card there was ${deck[i]}`}</span>
              </div>
            ) : <CardBack key={i} small />)}
          </div>
          <p className="text-sm mt-3 font-semibold" role="status">{recall.length < deck.length ? <>Stop {recall.length + 1} of {deck.length} — <span className="text-[var(--gold)]">{locusFor(recall.length + 1)}</span>. What lives there?</> : "All placed. Score it!"}</p>
          <div className="mt-4 space-y-3">
            {SUITS.map((su) => (
              <div key={su.name} className="flex flex-wrap gap-1.5" aria-label={su.name}>
                {RANKS.map((r) => {
                  const code = `${r}${su.s}`; const used = recall.includes(code);
                  return <button key={code} type="button" disabled={used} aria-label={`Pick ${code}`} onClick={() => pick(code)} className={`rounded-lg border px-2.5 py-1.5 font-display font-bold active:scale-90 transition-transform ${used ? "opacity-25" : "bg-[var(--surface2)]"}`} style={{ color: su.red ? "var(--red)" : "var(--text)", borderColor: "var(--border)" }}>{code}</button>;
                })}
              </div>
            ))}
          </div>
          <div className="flex gap-2 mt-5 flex-wrap">
            <button type="button" onClick={undo} disabled={!recall.length} className="rounded-xl border border-[var(--border)] px-4 py-2.5 font-bold disabled:opacity-40">← Undo</button>
            <button type="button" onClick={submit} disabled={recall.length !== deck.length || save.isPending} className="rounded-xl bg-[var(--accent)] text-[var(--on-accent)] px-5 py-2.5 font-extrabold disabled:opacity-40">Score my recall</button>
          </div>
        </div>
      )}

      {phase === "result" && result && (
        <ResultPanel result={result} deck={deck} recall={recall} bestCombo={bestCombo} newBadges={newBadges}
          onAgain={startMemorise} onMap={() => setPhase("intro")} goQuests={goQuests}
          onNext={result.accuracy >= 80 && level < 5 ? () => { setLevel(level + 1); setPhase("intro"); } : null} />
      )}
    </section>
  );
}

function QuestRow({ name, xp, target, progress, claimed, onClaim, pending }: { name: string; xp: number; target: number; progress: number; claimed: boolean; onClaim: () => void; pending: boolean }) {
  const done = Math.min(target, progress);
  const complete = done >= target;
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 flex items-center gap-3">
      <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${complete || claimed ? "bg-[var(--gold)] text-[#171208]" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>{claimed || complete ? <Check size={19} strokeWidth={3} /> : <Target size={19} />}</span>
      <div className="flex-1 min-w-0">
        <p className="font-extrabold leading-tight">{name}</p>
        <div className="mt-1.5 h-2 rounded-full bg-[var(--surface2)] overflow-hidden"><div className="xp-bar-fill h-full bg-[var(--gold)] rounded-full" style={{ width: `${(done / target) * 100}%` }} /></div>
        <p className="text-xs text-[var(--dim)] font-bold mt-1">{done}/{target}</p>
      </div>
      {claimed
        ? <span className="text-sm font-extrabold text-[var(--green)] shrink-0">+{xp} XP banked</span>
        : complete
          ? <button type="button" aria-label={`Claim ${xp} XP for quest: ${name}`} disabled={pending} onClick={onClaim} className="pop-in shrink-0 rounded-xl bg-[var(--gold)] text-[#171208] font-extrabold px-3.5 py-2 text-sm inline-flex items-center gap-1"><Gift size={16} /> {xp} XP</button>
          : <span className="text-sm font-bold text-[var(--dim)] shrink-0 inline-flex items-center gap-1"><Zap size={14} /> {xp}</span>}
    </div>
  );
}

function QuestsTab({ data, gameCtx, onSaved }: { data: State; gameCtx: GameCtx; onSaved: () => void }) {
  const claim = useMutation({
    mutationFn: async (q: { key: string; xp: number }) => api.claimReward({ key: q.key, xp: q.xp }),
    onSuccess: onSaved, onError: () => {},
  });
  const todaySessions = data.sessions.filter((s) => dayKey(s.createdAt) === todayKey());
  const dq = dailyQuestFor(new Date());
  const claimed = (k: string) => data.game.claimedKeys.includes(k);
  return (
    <section aria-label="Quests" className="py-4">
      <h2 className="font-display text-3xl font-black flex items-center gap-2"><Swords className="text-[var(--gold)]" /> Quests</h2>
      <p className="text-[var(--dim)] mt-1">Small missions. Real XP.</p>

      <h3 className="mt-6 mb-2 text-xs font-extrabold uppercase tracking-widest text-[var(--gold)] flex items-center gap-1.5"><Clock size={14} /> Today's quest</h3>
      <QuestRow name={dq.name} xp={dq.xp} target={dq.target} progress={dq.progress(todaySessions)} claimed={claimed(`daily:${todayKey()}:${dq.id}`)} pending={claim.isPending} onClaim={() => claim.mutate({ key: `daily:${todayKey()}:${dq.id}`, xp: dq.xp })} />

      <h3 className="mt-7 mb-2 text-xs font-extrabold uppercase tracking-widest text-[var(--gold)] flex items-center gap-1.5"><Target size={14} /> Missions</h3>
      <div className="space-y-2.5">
        {QUESTS.map((q) => (
          <QuestRow key={q.id} name={q.name} xp={q.xp} target={q.target} progress={q.progress(gameCtx)} claimed={claimed(`quest:${q.id}`)} pending={claim.isPending} onClaim={() => claim.mutate({ key: `quest:${q.id}`, xp: q.xp })} />
        ))}
      </div>

      <h3 className="mt-7 mb-2 text-xs font-extrabold uppercase tracking-widest text-[var(--gold)] flex items-center gap-1.5"><Award size={14} /> Badges · {ACHIEVEMENTS.filter((a) => a.test(gameCtx)).length}/{ACHIEVEMENTS.length}</h3>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
        {ACHIEVEMENTS.map((a) => {
          const got = a.test(gameCtx);
          return (
            <div key={a.id} className={`rounded-2xl border p-3 text-center ${got ? "border-[var(--gold)] bg-[var(--surface)]" : "border-[var(--border)] bg-[var(--surface)] opacity-55"}`} title={a.hint}>
              <span className={`mx-auto w-11 h-11 rounded-full flex items-center justify-center ${got ? "bg-[var(--gold)] text-[#171208]" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>{got ? achIcon(a.icon) : <Lock size={18} />}</span>
              <p className="text-xs font-extrabold mt-2 leading-tight">{a.name}</p>
              <p className="text-[11px] text-[var(--dim)] leading-tight mt-0.5">{a.hint}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function DeckTab({ data, onSaved }: { data: State; onSaved: () => void }) {
  const [sel, setSel] = useState("A♠");
  const cur = data.cardImages.find((i) => i.cardCode === sel);
  const [person, setPerson] = useState(""); const [act, setAct] = useState(""); const [obj, setObj] = useState(""); const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => { setPerson(cur?.person ?? ""); setAct(cur?.actionText ?? ""); setObj(cur?.objectText ?? ""); setNote(cur?.imageNote ?? ""); setMsg(""); }, [sel, data]);
  const save = useMutation({
    mutationFn: () => api.saveCardImage({ cardCode: sel, person: person.trim(), actionText: act.trim(), objectText: obj.trim(), imageNote: note.trim() }),
    onSuccess: () => { setMsg(`Saved your image for ${sel}.`); onSaved(); },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Couldn't save."),
  });
  const done = data.cardImages.filter((i) => i.person || i.imageNote).length;
  return (
    <section aria-label="My deck PAO" className="py-4">
      <h2 className="font-display text-3xl font-black">Your cast of 52</h2>
      <p className="text-[var(--dim)] mt-1">One Person · Action · Object per card. Same image, every time. {done} of 52 built.</p>
      <div className="mt-4 h-2 rounded-full bg-[var(--surface2)] overflow-hidden" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={52} aria-label="Cards with images built"><div className="h-full bg-[var(--gold)]" style={{ width: `${(done / 52) * 100}%` }} /></div>
      <div className="grid lg:grid-cols-[1fr_22rem] gap-5 mt-5 items-start">
        <div className="flex flex-wrap gap-2">
          {DECK.map((c) => {
            const has = data.cardImages.some((i) => i.cardCode === c && (i.person || i.imageNote));
            return <button key={c} type="button" aria-label={`Edit image for ${c}`} onClick={() => setSel(c)} className={`rounded-lg border px-2.5 py-1.5 font-display font-bold ${sel === c ? "ring-2 ring-[var(--gold)]" : ""}`} style={{ color: isRed(c) ? "var(--red)" : "var(--text)", borderColor: "var(--border)", background: has ? "var(--surface2)" : "transparent" }}>{c}{has ? " •" : ""}</button>;
          })}
        </div>
        <form className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <div className="flex items-center gap-3"><PlayingCard card={sel} small /><h3 className="font-display text-xl font-bold">{sel} — its permanent image</h3></div>
          <div><label htmlFor="pao-person" className="text-sm font-bold">Person</label><input id="pao-person" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="e.g. Sherlock Holmes" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2" /></div>
          <div><label htmlFor="pao-action" className="text-sm font-bold">Action</label><input id="pao-action" value={act} onChange={(e) => setAct(e.target.value)} placeholder="e.g. deducing at a crime scene" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2" /></div>
          <div><label htmlFor="pao-object" className="text-sm font-bold">Object</label><input id="pao-object" value={obj} onChange={(e) => setObj(e.target.value)} placeholder="e.g. a magnifying glass" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2" /></div>
          <div><label htmlFor="pao-note" className="text-sm font-bold">Vivid scene note</label><textarea id="pao-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Make it move, make it absurd…" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2" /></div>
          {msg && <p role="status" className="text-sm text-[var(--green)]">{msg}</p>}
          <button type="submit" disabled={save.isPending} className="w-full rounded-xl bg-[var(--accent)] text-[var(--on-accent)] font-extrabold py-2.5">Save this card's image</button>
        </form>
      </div>
    </section>
  );
}

function PalaceTab({ data, onSaved }: { data: State; onSaved: () => void }) {
  const [pos, setPos] = useState(1); const [name, setName] = useState(""); const [note, setNote] = useState(""); const [msg, setMsg] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveLocus({ position: pos, name: name.trim(), note: note.trim() }),
    onSuccess: () => { setMsg(`Stop ${pos} saved.`); setName(""); setNote(""); onSaved(); },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Couldn't save."),
  });
  const rows = Array.from({ length: 15 }, (_, i) => i + 1).map((p) => ({ p, l: data.loci.find((x) => x.position === p) }));
  return (
    <section aria-label="Memory palace" className="py-4">
      <h2 className="font-display text-3xl font-black">{data.profile?.palaceName ?? "Your palace"}</h2>
      <p className="text-[var(--dim)] mt-1">One fixed route, same order every time. Grey stops are suggestions — tap Edit to make them yours.</p>
      <div className="grid lg:grid-cols-[1fr_20rem] gap-5 mt-5 items-start">
        <ol className="space-y-2">
          {rows.map(({ p, l }) => (
            <li key={p} className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
              <span className="font-display font-black text-[var(--gold)] w-7">{p}</span>
              <span className={l ? "font-semibold" : "text-[var(--dim)]"}>{l?.name ?? DEFAULT_LOCI[p - 1]} {l ? "" : <span className="text-xs">(suggested)</span>}</span>
              {l?.note && <span className="text-sm text-[var(--dim)]">— {l.note}</span>}
              <button type="button" aria-label={`Edit palace stop ${p}`} onClick={() => { setPos(p); setName(l?.name ?? ""); setNote(l?.note ?? ""); }} className="ml-auto text-sm font-bold text-[var(--gold)] px-2">Edit</button>
            </li>
          ))}
        </ol>
        <form className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) { setMsg("Give this stop a name."); return; } save.mutate(); }}>
          <h3 className="font-display text-xl font-bold">Stop {pos}</h3>
          <div><label htmlFor="locus-pos" className="text-sm font-bold">Route position (1–52)</label><input id="locus-pos" value={pos} onChange={(e) => setPos(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2" /></div>
          <div><label htmlFor="locus-name" className="text-sm font-bold">Place</label><input id="locus-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Grandmother's porch swing" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2" /></div>
          <div><label htmlFor="locus-note" className="text-sm font-bold">Sensory detail</label><input id="locus-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. smells of rain and tea" className="mt-1 w-full rounded-lg border border-[var(--border)] bg-transparent px-3 py-2" /></div>
          {msg && <p role="status" className="text-sm text-[var(--green)]">{msg}</p>}
          <button type="submit" disabled={save.isPending} className="w-full rounded-xl bg-[var(--accent)] text-[var(--on-accent)] font-extrabold py-2.5">Save this stop</button>
        </form>
      </div>
    </section>
  );
}

function ProgressTab({ data, gameCtx, totalXp }: { data: State; gameCtx: GameCtx; totalXp: number }) {
  const sessions = [...data.sessions].reverse();
  const avg = data.sessions.length ? Math.round(data.sessions.reduce((a, s) => a + s.accuracy, 0) / data.sessions.length) : 0;
  const chart = useMemo(() => sessions.slice(-14).map((s, i) => ({ n: `#${i + 1}`, accuracy: s.accuracy, cards: s.totalCards })), [sessions]);
  const mistakeCards = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of data.sessions) s.deck.forEach((c, i) => { if (s.recall[i] !== c) counts.set(c, (counts.get(c) ?? 0) + 1); });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [data.sessions]);
  const days = useMemo(() => new Set(data.sessions.map((s) => dayKey(s.createdAt))).size, [data.sessions]);
  const rank = playerRank(totalXp);
  const badges = ACHIEVEMENTS.filter((a) => a.test(gameCtx));
  return (
    <section aria-label="Player profile" className="py-4">
      <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex items-center gap-4">
          <div aria-hidden className="w-16 h-16 shrink-0 rounded-3xl bg-[var(--accent)] text-[var(--on-accent)] font-display font-black text-3xl flex items-center justify-center shadow-lg">{(data.profile?.name[0] ?? "P").toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-2xl font-black leading-tight truncate">{data.profile?.name}</p>
            <p className="text-sm font-bold text-[var(--gold)] flex items-center gap-1.5"><Trophy size={15} /> Rank: {rank.rank} · Player Lv {rank.level}</p>
          </div>
          <div className="shrink-0 text-center">
            <p className="flex items-center gap-1 font-display text-2xl font-black"><Flame size={20} className={gameCtx.streak > 0 ? "fill-orange-400 text-orange-500" : "text-[var(--dim)]"} />{gameCtx.streak}</p>
            <p className="text-[10px] uppercase tracking-widest text-[var(--dim)] font-bold">day streak</p>
          </div>
        </div>
        <div className="mt-4"><XpBar xp={totalXp} /></div>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
          {LEVELS.map((l) => (
            <span key={l.level} className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dim)]">Lv {l.level} · {l.cards} <Stars n={levelStars(data.sessions, l.level)} size={12} /></span>
          ))}
        </div>
        {badges.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Your badges">
            {badges.map((a) => <span key={a.id} title={a.hint} className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface2)] border border-[var(--gold)] px-2.5 py-1 text-xs font-extrabold"><span className="text-[var(--gold)]">{achIcon(a.icon, 13)}</span>{a.name}</span>)}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
        {([["Rounds played", String(data.sessions.length)], ["Average accuracy", `${avg}%`], ["Cards memorised", String(data.sessions.reduce((a, s) => a + s.totalCards, 0))], ["Training days", String(days)]] as const).map(([k, v]) => (
          <div key={k} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"><p className="font-display text-3xl font-black text-[var(--gold)]">{v}</p><p className="text-xs uppercase tracking-widest text-[var(--dim)] font-bold mt-1">{k}</p></div>
        ))}
      </div>
      {chart.length > 1 && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 mt-4" aria-label="Accuracy over recent rounds">
          <p className="font-bold mb-2 flex items-center gap-1.5"><TrendingUp size={16} className="text-[var(--gold)]" /> Accuracy — last {chart.length} rounds</p>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={chart}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="n" stroke="var(--dim)" fontSize={12} /><YAxis domain={[0, 100]} stroke="var(--dim)" fontSize={12} /><Tooltip /><Bar dataKey="accuracy" fill="#c5a880" radius={[6, 6, 0, 0]} /></BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {mistakeCards.length > 0 && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 mt-4">
          <p className="font-bold">Cards that keep escaping you</p>
          <p className="text-sm text-[var(--dim)]">Rebuild them in Deck · PAO — bigger, stranger, louder.</p>
          <div className="flex flex-wrap gap-2 mt-3">{mistakeCards.map(([c, n]) => <span key={c} className="rounded-full border border-[var(--border)] px-3 py-1.5 font-display font-bold" style={{ color: isRed(c) ? "var(--red)" : "var(--text)" }}>{c} · missed {n}×</span>)}</div>
        </div>
      )}
      <div className="mt-4 space-y-2">
        {data.sessions.length === 0 && <p className="text-[var(--dim)]">No rounds yet — hit Play and your history lands here.</p>}
        {data.sessions.map((s) => (
          <div key={s.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 flex flex-wrap gap-x-4 gap-y-1 items-center">
            <span className="font-display font-black">Level {s.level} · {s.totalCards} cards</span>
            <span style={{ color: s.accuracy >= 80 ? "var(--green)" : "var(--red)" }} className="font-bold">{s.accuracy}%</span>
            <span className="text-sm text-[var(--dim)]">{s.correct}/{s.totalCards} exact · memorised in {fmtMs(s.memoriseMs)}</span>
            <span className="text-sm text-[var(--dim)] ml-auto">{new Date(s.createdAt).toLocaleString()}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

