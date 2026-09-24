/**
 * Fills a development database with fictitious people. Refuses to run in
 * production. Every account uses the password below and an example.test email.
 */
import { encodeGeohash, type Intent } from '@noodl/shared';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import * as OTPAuth from 'otpauth';
import { loadConfig } from './config.js';
import { openDatabase } from './db/client.js';
import {
  contactPreferences,
  conversations,
  messages,
  locations,
  media,
  profiles,
  staff,
  users,
  verificationChecks,
} from './db/schema.js';
import { hashPassword } from './lib/passwords.js';
import { sealTotpSecret, totpFor } from './modules/staff/auth.js';
import { runtimeDeps } from './runtime.js';
import { newStorageKey } from './modules/media/process.js';
import { ensureConversation } from './modules/messaging/conversations.js';

export const SEED_PASSWORD = 'noodl development password';

interface Person {
  nickname: string;
  dob: string;
  genders: string[];
  interestedIn: string[];
  intents: Intent[];
  interests: string[];
  bio: string;
  pronouns: string;
  colour: string;
  near: [number, number];
}

const PEOPLE: Person[] = [
  {
    nickname: 'Robin',
    dob: '1994-03-12',
    genders: ['non_binary'],
    interestedIn: [],
    intents: ['friends', 'chat'],
    interests: ['board games', 'hiking', 'baking'],
    bio: 'New to the city and looking for people to walk and play games with.',
    pronouns: 'they/them',
    colour: '#5CC8B8',
    near: [51.515, -0.09],
  },
  {
    nickname: 'Priya',
    dob: '1990-07-02',
    genders: ['woman'],
    interestedIn: ['woman', 'non_binary'],
    intents: ['dates', 'relationship'],
    interests: ['climbing', 'jazz', 'cooking'],
    bio: 'Climber, bad pianist, good cook.',
    pronouns: 'she/her',
    colour: '#FF9A7F',
    near: [51.52, -0.1],
  },
  {
    nickname: 'Sam',
    dob: '1988-11-23',
    genders: ['man'],
    interestedIn: ['man'],
    intents: ['dates', 'hookups'],
    interests: ['cycling', 'films', 'coffee'],
    bio: 'Weekend cyclist. Will talk about films for hours.',
    pronouns: 'he/him',
    colour: '#B9A7C9',
    near: [51.505, -0.12],
  },
  {
    nickname: 'Jo',
    dob: '1997-01-30',
    genders: ['woman', 'trans_woman'],
    interestedIn: [],
    intents: ['friends', 'dates'],
    interests: ['gaming', 'hiking', 'drawing'],
    bio: 'Mostly here to find people to game with. Open to more.',
    pronouns: 'she/her',
    colour: '#FFC94D',
    near: [51.51, -0.08],
  },
  {
    nickname: 'Alex',
    dob: '1985-05-17',
    genders: ['man'],
    interestedIn: ['woman'],
    intents: ['relationship'],
    interests: ['running', 'reading', 'gardening'],
    bio: 'Looking for something steady. Allotment owner.',
    pronouns: 'he/him',
    colour: '#5CC8B8',
    near: [51.48, -0.2],
  },
  {
    nickname: 'Kai',
    dob: '1999-09-09',
    genders: ['genderfluid'],
    interestedIn: [],
    intents: ['chat', 'hookups'],
    interests: ['music', 'clubbing', 'gaming'],
    bio: 'Night owl. Music first.',
    pronouns: 'they/he',
    colour: '#FF9A7F',
    near: [51.53, -0.07],
  },
  {
    nickname: 'Morgan',
    dob: '1979-02-14',
    genders: ['woman'],
    interestedIn: ['man', 'woman'],
    intents: ['dates', 'friends'],
    interests: ['theatre', 'hiking', 'wine'],
    bio: 'Theatre lover, happy walker.',
    pronouns: 'she/her',
    colour: '#B9A7C9',
    near: [51.46, -0.3],
  },
  {
    nickname: 'Dev',
    dob: '1992-06-21',
    genders: ['man'],
    interestedIn: ['woman', 'non_binary'],
    intents: ['dates', 'chat'],
    interests: ['gaming', 'football', 'cooking'],
    bio: 'Cook for friends most weekends.',
    pronouns: 'he/him',
    colour: '#FFC94D',
    near: [51.5, -0.1],
  },
  {
    nickname: 'Ash',
    dob: '1995-12-01',
    genders: ['agender'],
    interestedIn: [],
    intents: ['friends'],
    interests: ['photography', 'hiking', 'podcasts'],
    bio: 'Friendship only, please.',
    pronouns: 'they/them',
    colour: '#5CC8B8',
    near: [51.52, -0.05],
  },
  {
    nickname: 'Lee',
    dob: '1987-04-04',
    genders: ['man', 'trans_man'],
    interestedIn: [],
    intents: ['hookups', 'dates'],
    interests: ['gym', 'films', 'travel'],
    bio: 'Direct and friendly.',
    pronouns: 'he/him',
    colour: '#FF9A7F',
    near: [51.49, -0.11],
  },
  {
    nickname: 'Nia',
    dob: '2000-08-15',
    genders: ['woman'],
    interestedIn: [],
    intents: ['friends', 'chat'],
    interests: ['gaming', 'anime', 'baking'],
    bio: 'Looking for a gaming group.',
    pronouns: 'she/her',
    colour: '#B9A7C9',
    near: [53.48, -2.24],
  },
  {
    nickname: 'Charlie',
    dob: '1993-10-10',
    genders: ['non_binary'],
    interestedIn: [],
    intents: ['dates', 'relationship', 'friends'],
    interests: ['hiking', 'folk music', 'books'],
    bio: 'Bookish walker.',
    pronouns: 'they/them',
    colour: '#FFC94D',
    near: [55.95, -3.19],
  },
];

async function avatar(colour: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="600"><rect width="480" height="600" fill="#FFF6EA"/><path d="M 90 600 C 70 380 150 170 240 164 C 330 158 410 380 390 600 Z" fill="${colour}"/><circle cx="205" cy="300" r="12" fill="#1A0F24"/><circle cx="275" cy="300" r="12" fill="#1A0F24"/><path d="M 208 345 Q 240 370 272 345" fill="none" stroke="#1A0F24" stroke-width="10" stroke-linecap="round"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

const config = loadConfig();
if (config.env === 'production') throw new Error('Refusing to seed a production database');
const handle = openDatabase(config);
const deps = runtimeDeps(config, handle);
await handle.migrate();
const { db } = deps;
const now = new Date();
const passwordHash = await hashPassword(SEED_PASSWORD);
const ids: string[] = [];

for (const [i, p] of PEOPLE.entries()) {
  const email = `${p.nickname.toLowerCase()}@example.test`;
  const [user] = await db
    .insert(users)
    .values({
      email,
      passwordHash,
      dateOfBirth: p.dob,
      country: 'GB',
      status: 'active',
      emailConfirmedAt: now,
      lastActiveAt: new Date(now.getTime() - i * 3_600_000),
    })
    .onConflictDoNothing()
    .returning({ id: users.id });
  if (!user) {
    process.stdout.write(`Skipping ${email}: already present\n`);
    continue;
  }
  ids.push(user.id);
  await db
    .insert(contactPreferences)
    .values({ userId: user.id, firstContact: i % 3 === 0 ? 'anyone_eligible' : 'matches_only' });
  await db.insert(profiles).values({
    userId: user.id,
    nickname: p.nickname,
    intents: p.intents,
    matchGenders: p.genders,
    interestedInGenders: p.interestedIn,
    fields: {
      bio: { value: p.bio, visibility: 'public' },
      pronouns: { value: p.pronouns, visibility: 'public' },
      genders: { value: { options: p.genders, selfDescribed: [] }, visibility: 'public' },
      interests: { value: p.interests, visibility: 'public' },
    },
  });
  await db
    .insert(locations)
    .values({ userId: user.id, mode: 'nearby', cell: encodeGeohash(p.near[0], p.near[1], 5) });
  for (const check of ['age', 'liveness'] as const) {
    await db.insert(verificationChecks).values({
      userId: user.id,
      check,
      state: 'passed',
      decidedAt: now,
      expiresAt: new Date(now.getTime() + 365 * 86_400_000),
    });
  }
  const key = newStorageKey(user.id);
  await deps.storage.put('profile-media', key, await avatar(p.colour));
  await db.insert(media).values({
    ownerId: user.id,
    purpose: 'profile',
    storageKey: key,
    status: 'ready',
    mimeType: 'image/jpeg',
    width: 480,
    height: 600,
    classifierVerdict: 'safe',
    visibility: 'public',
    position: 0,
  });
}

if (ids[0] && ids[3]) {
  // A short fictitious conversation, including an image that was held back because it could not be checked.
  const conversationId = await ensureConversation(db, ids[0], ids[3], 'match');
  const [robin, jo] = [ids[0], ids[3]];
  const script: [string, string][] = [
    [jo, 'Hi Robin! I saw you like board games. Have you played Wingspan?'],
    [robin, 'Yes, it is one of my favourites. Are you looking for a games group?'],
    [jo, 'I am. There is a café near me that runs a Thursday night.'],
  ];
  for (const [i, [sender, body]] of script.entries()) {
    await db
      .insert(messages)
      .values({
        conversationId,
        senderId: sender,
        kind: 'text',
        body,
        createdAt: new Date(now.getTime() - (10 - i) * 60_000),
      });
  }
  await db.insert(messages).values({
    conversationId,
    senderId: jo,
    kind: 'image',
    delivery: 'held',
    heldReason: 'not_checked',
    createdAt: new Date(now.getTime() - 5 * 60_000),
  });
  await db
    .update(conversations)
    .set({ lastMessageAt: now })
    .where(eq(conversations.id, conversationId));
}

const secret = new OTPAuth.Secret({ size: 20 }).base32;
const staffEmail = 'moderator@noodl.test';
const inserted = await db
  .insert(staff)
  .values({
    email: staffEmail,
    displayName: 'Development moderator',
    passwordHash: await hashPassword(SEED_PASSWORD),
    totpSecret: await sealTotpSecret(deps.keys, secret),
    roles: ['moderator', 'senior_moderator', 'verification_reviewer', 'auditor', 'administrator'],
  })
  .onConflictDoNothing()
  .returning({ id: staff.id });
process.stdout.write(`Seeded ${ids.length} fictitious members. Password: "${SEED_PASSWORD}"\n`);
if (inserted.length > 0) {
  process.stdout.write(
    `Staff: ${staffEmail}. Add this TOTP secret to an authenticator app: ${totpFor(secret, staffEmail).toString()}\n`,
  );
}
await handle.close();
