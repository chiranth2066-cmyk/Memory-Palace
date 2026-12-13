import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Mirrors the Supabase Postgres model shipped in the app (profiles / attempts /
// card_images / palace_loci keyed to auth.users). Locally the single profile
// row plays the role of the signed-in user until a Supabase project is linked.
export const profiles = sqliteTable("profiles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  email: text("email").notNull(),
  palaceName: text("palace_name").notNull().default("My Memory Palace"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  level: integer("level").notNull(),
  totalCards: integer("total_cards").notNull(),
  correct: integer("correct").notNull(),
  accuracy: real("accuracy").notNull(),
  memoriseMs: integer("memorise_ms").notNull(),
  deckJson: text("deck_json").notNull(),
  recallJson: text("recall_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const cardImages = sqliteTable("card_images", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  cardCode: text("card_code").notNull().unique(),
  person: text("person").notNull().default(""),
  actionText: text("action_text").notNull().default(""),
  objectText: text("object_text").notNull().default(""),
  imageNote: text("image_note").notNull().default(""),
});

export const palaceLoci = sqliteTable("palace_loci", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  position: integer("position").notNull().unique(),
  name: text("name").notNull(),
  note: text("note").notNull().default(""),
});

// One row per claimed quest reward. The key is unique (e.g.
// "daily:2026-12-13:play-2" or "quest:first-clear"), so a reward can only
// ever be banked once. XP, stars, streaks and achievements themselves are
// derived from sessions/card_images/palace_loci and need no storage.
export const gameEvents = sqliteTable("game_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  xp: integer("xp").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const appConfig = sqliteTable("app_config", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
});
