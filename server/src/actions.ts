import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const sessionShape = z.object({
  id: z.number(), level: z.number(), totalCards: z.number(), correct: z.number(),
  accuracy: z.number(), memoriseMs: z.number(),
  deck: z.array(z.string()), recall: z.array(z.string()), createdAt: z.string(),
});

// The user's own Supabase project, provided by the user on 2026-12-13.
// The publishable (anon) key is designed for client use; the service-role /
// secret key must never be stored here.
const SUPABASE_URL_DEFAULT = ""; // set via Connection & sync settings
const SUPABASE_KEY_DEFAULT = ""; // publishable key only, set via settings

function configFrom(rows: { key: string; value: string }[]): { url: string; key: string } {
  const get = (k: string) => rows.find((c) => c.key === k)?.value ?? "";
  return { url: get("supabase_url") || SUPABASE_URL_DEFAULT, key: get("supabase_anon_key") || SUPABASE_KEY_DEFAULT };
}

function isMissingTable(body: unknown): boolean {
  return !!body && typeof body === "object" && (body as { code?: string }).code === "PGRST205";
}

function pgErrorCode(body: unknown): string {
  return !!body && typeof body === "object" && typeof (body as { code?: unknown }).code === "string" ? (body as { code: string }).code : "";
}

// grantsMissing: the anonymous probe was refused with Postgres 42501
// "permission denied for table ..." — that only happens when the table
// EXISTS but the querying role has no table privilege (GRANT) on it.
// PostgREST reports a missing table as PGRST205 instead, so 42501 is a
// reliable "tables exist, grants missing" signal. Note the anon role is
// deliberately never granted access to user data, so after the fix this
// probe can still see 42501; the signed-in sync in the client is the
// ground truth and overrides the status once it succeeds.
async function probeSupabase(url: string, key: string): Promise<{ reachable: boolean; tablesExist: boolean | null; grantsMissing: boolean | null }> {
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


export const Actions = {
  getState: defineAction({
    description: "Returns the signed-in profile, all training sessions, PAO card images, palace loci, and Supabase connection config.",
    request: z.object({}),
    response: z.object({
      profile: z.object({ name: z.string(), email: z.string(), palaceName: z.string() }).nullable(),
      sessions: z.array(sessionShape),
      cardImages: z.array(z.object({ cardCode: z.string(), person: z.string(), actionText: z.string(), objectText: z.string(), imageNote: z.string() })),
      loci: z.array(z.object({ position: z.number(), name: z.string(), note: z.string() })),
      game: z.object({ bonusXp: z.number(), claimedKeys: z.array(z.string()) }),
      supabase: z.object({ url: z.string(), anonKey: z.string(), anonKeySet: z.boolean(), status: z.string(), tablesExist: z.boolean().nullable(), grantsMissing: z.boolean().nullable() }),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [profile] = await db.select().from(schema.profiles).limit(1);
      const rows = await db.select().from(schema.sessions).orderBy(desc(schema.sessions.id)).limit(200);
      const imgs = await db.select().from(schema.cardImages);
      const loci = await db.select().from(schema.palaceLoci).orderBy(asc(schema.palaceLoci.position));
      const events = await db.select().from(schema.gameEvents);
      const cfg = await db.select().from(schema.appConfig);
      const get = (k: string) => cfg.find((c) => c.key === k)?.value ?? "";
      const sb = configFrom(cfg);
      const probe = await probeSupabase(sb.url, sb.key);
      const sbStatus = !probe.reachable
        ? (get("supabase_status") || "not_connected")
        : probe.tablesExist === false ? "tables_missing"
        : probe.grantsMissing === true ? "grants_missing"
        : probe.tablesExist === true ? "connected"
        : (get("supabase_status") || "reachable");
      return {
        profile: profile ? { name: profile.name, email: profile.email, palaceName: profile.palaceName } : null,
        sessions: rows.map((r) => ({
          id: r.id, level: r.level, totalCards: r.totalCards, correct: r.correct, accuracy: r.accuracy,
          memoriseMs: r.memoriseMs,
          deck: safeParse(r.deckJson), recall: safeParse(r.recallJson),
          createdAt: r.createdAt.toISOString(),
        })),
        cardImages: imgs.map((i) => ({ cardCode: i.cardCode, person: i.person, actionText: i.actionText, objectText: i.objectText, imageNote: i.imageNote })),
        loci: loci.map((l) => ({ position: l.position, name: l.name, note: l.note })),
        game: { bonusXp: events.reduce((a, e) => a + e.xp, 0), claimedKeys: events.map((e) => e.key) },
        supabase: { url: sb.url, anonKey: sb.key, anonKeySet: sb.key.length > 0, status: sbStatus, tablesExist: probe.tablesExist, grantsMissing: probe.grantsMissing },
      };
    },
  }),

  saveProfile: defineAction({
    description: "Creates or updates the trainee profile used as the login identity.",
    request: z.object({ name: z.string().trim().min(1).max(60), email: z.string().trim().min(3).max(120), palaceName: z.string().trim().max(80).default("My Memory Palace") }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.profiles).limit(1);
      if (existing) {
        await db.update(schema.profiles).set({ name: args.name, email: args.email, palaceName: args.palaceName || "My Memory Palace" }).where(eq(schema.profiles.id, existing.id));
      } else {
        await db.insert(schema.profiles).values({ name: args.name, email: args.email, palaceName: args.palaceName || "My Memory Palace" });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveSession: defineAction({
    description: "Saves one completed recall test: level, deck, the user's recall, accuracy and memorise time.",
    request: z.object({
      level: z.number().int().min(1).max(5), totalCards: z.number().int().min(1).max(52),
      correct: z.number().int().min(0).max(52), accuracy: z.number().min(0).max(100),
      memoriseMs: z.number().int().min(0).max(3600000),
      deck: z.array(z.string().max(3)).max(52), recall: z.array(z.string().max(3)).max(52),
    }),
    response: z.object({ ok: z.literal(true), id: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; id: number }> {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.sessions).values({
        level: args.level, totalCards: args.totalCards, correct: args.correct, accuracy: args.accuracy,
        memoriseMs: args.memoriseMs, deckJson: JSON.stringify(args.deck), recallJson: JSON.stringify(args.recall),
      }).returning();
      ctx.invalidateQueries();
      return { ok: true, id: row?.id ?? 0 };
    },
  }),

  saveCardImage: defineAction({
    description: "Saves the user's Person-Action-Object image for one playing card.",
    request: z.object({
      cardCode: z.string().trim().min(2).max(3),
      person: z.string().trim().max(80).default(""), actionText: z.string().trim().max(80).default(""),
      objectText: z.string().trim().max(80).default(""), imageNote: z.string().trim().max(300).default(""),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.cardImages).where(eq(schema.cardImages.cardCode, args.cardCode)).limit(1);
      if (existing) {
        await db.update(schema.cardImages).set({ person: args.person, actionText: args.actionText, objectText: args.objectText, imageNote: args.imageNote }).where(eq(schema.cardImages.id, existing.id));
      } else {
        await db.insert(schema.cardImages).values({ cardCode: args.cardCode, person: args.person, actionText: args.actionText, objectText: args.objectText, imageNote: args.imageNote });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveLocus: defineAction({
    description: "Saves one memory-palace location at a route position.",
    request: z.object({ position: z.number().int().min(1).max(52), name: z.string().trim().min(1).max(80), note: z.string().trim().max(200).default("") }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.palaceLoci).where(eq(schema.palaceLoci.position, args.position)).limit(1);
      if (existing) {
        await db.update(schema.palaceLoci).set({ name: args.name, note: args.note }).where(eq(schema.palaceLoci.id, existing.id));
      } else {
        await db.insert(schema.palaceLoci).values({ position: args.position, name: args.name, note: args.note });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  claimReward: defineAction({
    description: "Banks a quest reward's bonus XP exactly once, keyed by the quest instance key (daily date + quest id, or a one-time quest id).",
    request: z.object({ key: z.string().trim().min(3).max(80), xp: z.number().int().min(1).max(200) }),
    response: z.object({ ok: z.literal(true), alreadyClaimed: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: true; alreadyClaimed: boolean }> {
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.gameEvents).where(eq(schema.gameEvents.key, args.key)).limit(1);
      if (existing) return { ok: true, alreadyClaimed: true };
      await db.insert(schema.gameEvents).values({ key: args.key, xp: args.xp });
      ctx.invalidateQueries();
      return { ok: true, alreadyClaimed: false };
    },
  }),

  saveSupabaseConfig: defineAction({
    description: "Saves the user's Supabase project URL and anon/publishable key (defaulting to the project the user already provided), probes the project, and reports whether the sync tables exist yet. Never invents credentials and never accepts a service-role key knowingly.",
    request: z.object({ url: z.string().trim().max(300), anonKey: z.string().trim().max(2000) }),
    response: z.object({ ok: z.literal(true), reachable: z.boolean(), tablesExist: z.boolean().nullable(), message: z.string() }),
    async handler(ctx, args): Promise<{ ok: true; reachable: boolean; tablesExist: boolean | null; message: string }> {
      const db = ctx.db<typeof schema>();
      const upsert = async (key: string, value: string) => {
        const [ex] = await db.select().from(schema.appConfig).where(eq(schema.appConfig.key, key)).limit(1);
        if (ex) await db.update(schema.appConfig).set({ value }).where(eq(schema.appConfig.id, ex.id));
        else await db.insert(schema.appConfig).values({ key, value });
      };
      const cfgRows = await db.select().from(schema.appConfig);
      const stored = configFrom(cfgRows);
      const url = (args.url || stored.url).replace(/\/+$/, "");
      const key = args.anonKey || stored.key;
      const probe = await probeSupabase(url, key);
      let message: string;
      let status: string;
      if (!probe.reachable) {
        status = "not_connected";
        message = "Could not reach that Supabase project. Check the project URL and your connection — progress stays saved locally meanwhile.";
      } else if (probe.tablesExist === false) {
        status = "tables_missing";
        message = "Connected to your Supabase project — but the tables don't exist yet. Copy the SQL below, run it in the Supabase SQL Editor, and progress sync will switch on.";
      } else if (probe.grantsMissing === true) {
        status = "grants_missing";
        message = "Your Supabase tables exist — but the table permissions (GRANTs) are missing, so signed-in sync would be refused with 'permission denied' (42501). Copy the short grant SQL in the Supabase tab, run it in the SQL Editor, then sign in and sync.";
      } else if (probe.tablesExist === true) {
        status = "connected";
        message = "Connected — your Supabase tables are in place. Sign in with your Supabase account and your progress will sync.";
      } else {
        status = "reachable";
        message = "Supabase project is reachable. If sync reports missing tables, run the SQL schema in the setup panel.";
      }
      await upsert("supabase_url", url);
      if (key) await upsert("supabase_anon_key", key);
      await upsert("supabase_status", status);
      ctx.invalidateQueries();
      return { ok: true, reachable: probe.reachable, tablesExist: probe.tablesExist, message };
    },
  }),

} satisfies ActionsModule;

function safeParse(json: string): string[] {
  try { const v: unknown = JSON.parse(json); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; }
  catch { return []; }
}
