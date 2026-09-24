import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  AccountStatus,
  AppealPreferences,
  ClientPlatform,
  EncounterStage,
  FirstContactPolicy,
  ImagePolicy,
  Intent,
  ReportCategory,
  Sanction,
  StaffRole,
  VerificationCheck,
  VerificationState,
  Visibility,
  VouchKind,
} from '@noodl/shared';

const id = () =>
  uuid('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`);
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const tstz = (name: string) => timestamp(name, { withTimezone: true });

// Accounts ------------------------------------------------------------------

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    status: text('status').$type<AccountStatus>().notNull().default('pending_email'),
    /** Private. Only age is ever shown. */
    dateOfBirth: date('date_of_birth', { mode: 'string' }).notNull(),
    country: text('country').notNull(),
    emailConfirmedAt: tstz('email_confirmed_at'),
    suspendedUntil: tstz('suspended_until'),
    deletionRequestedAt: tstz('deletion_requested_at'),
    createdAt: createdAt(),
    lastActiveAt: tstz('last_active_at'),
  },
  (t) => [uniqueIndex('users_email_key').on(t.email)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    deviceLabel: text('device_label'),
    platform: text('platform').$type<ClientPlatform>().notNull(),
    createdAt: createdAt(),
    lastSeenAt: tstz('last_seen_at').notNull().defaultNow(),
    expiresAt: tstz('expires_at').notNull(),
    revokedAt: tstz('revoked_at'),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_key').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
  ],
);

export const accountTokens = pgTable(
  'account_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose').$type<'confirm_email' | 'reset_password'>().notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: tstz('expires_at').notNull(),
    usedAt: tstz('used_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('account_tokens_hash_key').on(t.tokenHash)],
);

/**
 * Requests to recover an account whose email address is no longer
 * reachable. Reviewed by a person; never automatic.
 */
export const recoveryRequests = pgTable('recovery_requests', {
  id: id(),
  /** Null when no account matched; kept so the response never reveals which. */
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  newEmail: text('new_email').notNull(),
  details: text('details').notNull(),
  status: text('status').$type<'open' | 'approved' | 'refused'>().notNull().default('open'),
  reviewerId: uuid('reviewer_id'),
  createdAt: createdAt(),
  decidedAt: tstz('decided_at'),
});

/** WebAuthn passkeys. Only public keys are stored. */
export const passkeys = pgTable(
  'passkeys',
  {
    /** Credential ID, base64url. */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull().default(0),
    transports: text('transports')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    label: text('label').notNull(),
    createdAt: createdAt(),
    lastUsedAt: tstz('last_used_at'),
  },
  (t) => [index('passkeys_user_idx').on(t.userId)],
);

/** Single-use WebAuthn challenges. */
export const webauthnChallenges = pgTable('webauthn_challenges', {
  id: id(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  purpose: text('purpose').$type<'register' | 'login'>().notNull(),
  challenge: text('challenge').notNull(),
  expiresAt: tstz('expires_at').notNull(),
  usedAt: tstz('used_at'),
});

/** Development substitute for an email provider. Never enabled in production. */
export const devOutbox = pgTable('dev_outbox', {
  id: id(),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  createdAt: createdAt(),
});

/**
 * Keyed hashes of emails belonging to permanently banned accounts, kept after
 * erasure so the same address cannot simply register again. Not a device
 * fingerprint; mistakes are corrected through appeals.
 */
export const restrictedIdentifiers = pgTable('restricted_identifiers', {
  identifierHash: text('identifier_hash').primaryKey(),
  reason: text('reason').$type<'permanent_ban'>().notNull(),
  createdAt: createdAt(),
});

// Verification --------------------------------------------------------------

export const verificationChecks = pgTable(
  'verification_checks',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    check: text('check').$type<VerificationCheck>().notNull(),
    state: text('state').$type<VerificationState>().notNull().default('submitted'),
    /** `human` until an assessed automated method exists (decision D5). */
    method: text('method').$type<'human' | 'assisted'>().notNull().default('human'),
    submittedAt: tstz('submitted_at').notNull().defaultNow(),
    reviewerId: uuid('reviewer_id'),
    decidedAt: tstz('decided_at'),
    expiresAt: tstz('expires_at'),
    /** Reason code shown to the user on failure. Free-text notes stay in the audit log. */
    outcomeCode: text('outcome_code'),
    /** Advice from an automated assessor, shown to the reviewer; never decides the check. */
    assessorAdvice: jsonb('assessor_advice').$type<{
      outcome: string;
      tool: string;
      reason?: string;
    }>(),
    /** Assisted route: what the person needs, in their own words. Deleted with the evidence. */
    assistanceNote: text('assistance_note'),
    /** For age checks: the date of birth on the evidence matched the stated one. */
    dateOfBirthMatched: boolean('date_of_birth_matched'),
  },
  (t) => [index('verification_checks_user_idx').on(t.userId, t.check)],
);

export const verificationChallenges = pgTable('verification_challenges', {
  id: id(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  prompts: jsonb('prompts').$type<string[]>().notNull(),
  expiresAt: tstz('expires_at').notNull(),
  usedAt: tstz('used_at'),
  createdAt: createdAt(),
});

export const verificationEvidence = pgTable('verification_evidence', {
  id: id(),
  checkId: uuid('check_id')
    .notNull()
    .references(() => verificationChecks.id, { onDelete: 'cascade' }),
  kind: text('kind')
    .$type<'liveness_frame' | 'document_front' | 'document_back' | 'selfie'>()
    .notNull(),
  storageKey: text('storage_key').notNull(),
  /** Data key wrapped by the key-encryption key; never stored unwrapped. */
  wrappedKey: text('wrapped_key').notNull(),
  mimeType: text('mime_type').notNull(),
  deleteAfter: tstz('delete_after').notNull(),
  deletedAt: tstz('deleted_at'),
  createdAt: createdAt(),
});

/**
 * Requests to correct a date of birth. Never applied directly: a reviewer
 * decides, and an approved change requires a fresh age check.
 */
export const dateOfBirthChanges = pgTable('date_of_birth_changes', {
  id: id(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  requestedDateOfBirth: date('requested_date_of_birth', { mode: 'string' }).notNull(),
  reason: text('reason').notNull(),
  status: text('status').$type<'open' | 'approved' | 'refused'>().notNull().default('open'),
  reviewerId: uuid('reviewer_id'),
  createdAt: createdAt(),
  decidedAt: tstz('decided_at'),
});

// Profiles ------------------------------------------------------------------

export interface ProfileField<T> {
  value: T;
  visibility: Visibility;
}

export interface ProfileFields {
  bio?: ProfileField<string>;
  pronouns?: ProfileField<string>;
  genders?: ProfileField<{ options: string[]; selfDescribed: string[] }>;
  orientations?: ProfileField<{ options: string[]; selfDescribed: string[] }>;
  relationshipStyle?: ProfileField<string | null>;
  interests?: ProfileField<string[]>;
  heightCm?: ProfileField<number | null>;
  ethnicity?: ProfileField<string | null>;
  lookingFor?: ProfileField<string>;
  hair?: ProfileField<string | null>;
  eyes?: ProfileField<string | null>;
  build?: ProfileField<string | null>;
  weightKg?: ProfileField<number | null>;
}

export const profiles = pgTable('profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  nickname: text('nickname').notNull(),
  intents: text('intents')
    .array()
    .$type<Intent[]>()
    .notNull()
    .default(sql`'{}'::text[]`),
  fields: jsonb('fields').$type<ProfileFields>().notNull().default({}),
  /** Gender options used for eligibility, regardless of display visibility. */
  matchGenders: text('match_genders')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  interestedInGenders: text('interested_in_genders')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  preferredAgeMin: integer('preferred_age_min').notNull().default(18),
  preferredAgeMax: integer('preferred_age_max').notNull().default(99),
  discoverable: boolean('discoverable').notNull().default(true),
  /**
   * Opt-in learning: interest counts from people this person liked, using only
   * interests those people show to everyone. Visible to the owner and resettable.
   */
  learning: jsonb('learning')
    .$type<{ enabled: boolean; interests: Record<string, number> }>()
    .notNull()
    .default({ enabled: false, interests: {} }),
  /** Private. Raises matching people in suggestions; never hides anyone. */
  appeal: jsonb('appeal')
    .$type<AppealPreferences>()
    .notNull()
    .default({ interests: [], hair: [], eyes: [], builds: [] }),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
});

export const chosenViewers = pgTable(
  'chosen_viewers',
  {
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    viewerId: uuid('viewer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.viewerId] })],
);

export const contactPreferences = pgTable('contact_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  firstContact: text('first_contact').$type<FirstContactPolicy>().notNull().default('matches_only'),
  requireFacePhotoForRequests: boolean('require_face_photo_for_requests').notNull().default(false),
  images: text('images').$type<ImagePolicy>().notNull().default('non_explicit_only'),
  explicitText: boolean('explicit_text').notNull().default(false),
  readReceipts: boolean('read_receipts').notNull().default(false),
  showOnlineStatus: boolean('show_online_status').notNull().default(false),
  /** Push notifications: generic wording only, or none. */
  notifications: text('notifications').$type<'generic' | 'off'>().notNull().default('generic'),
});

export const locations = pgTable(
  'locations',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    mode: text('mode').$type<'hidden' | 'nearby' | 'travel'>().notNull().default('hidden'),
    /** Geohash cell at `LOCATION_PRECISION`. Never finer. */
    cell: text('cell'),
    updatedAt: tstz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('locations_cell_idx').on(t.cell),
    check('locations_cell_precision', sql`${t.cell} is null or char_length(${t.cell}) = 5`),
  ],
);

// Media ---------------------------------------------------------------------

export const media = pgTable(
  'media',
  {
    id: id(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose').$type<'profile' | 'request_face' | 'message'>().notNull(),
    storageKey: text('storage_key').notNull(),
    status: text('status')
      /** `pending_review`: not yet shown to anyone but the owner because no classifier could check it. */
      .$type<'processing' | 'pending_review' | 'ready' | 'rejected' | 'removed'>()
      .notNull()
      .default('processing'),
    mimeType: text('mime_type').notNull(),
    width: integer('width'),
    height: integer('height'),
    declaredExplicit: boolean('declared_explicit').notNull().default(false),
    classifierVerdict: text('classifier_verdict')
      .$type<'safe' | 'explicit' | 'unknown'>()
      .notNull()
      .default('unknown'),
    /** Profile photos only. */
    visibility: text('visibility').$type<Visibility>(),
    position: integer('position'),
    createdAt: createdAt(),
    deleteAfter: tstz('delete_after'),
  },
  (t) => [index('media_owner_idx').on(t.ownerId, t.purpose)],
);

// Discovery -----------------------------------------------------------------

export const likes = pgTable(
  'likes',
  {
    fromUserId: uuid('from_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toUserId: uuid('to_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.fromUserId, t.toUserId] }),
    index('likes_to_idx').on(t.toUserId),
  ],
);

export const passes = pgTable(
  'passes',
  {
    fromUserId: uuid('from_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toUserId: uuid('to_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.fromUserId, t.toUserId] })],
);

export const blocks = pgTable(
  'blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index('blocks_blocked_idx').on(t.blockedId),
  ],
);

// Messaging -----------------------------------------------------------------

export const chatRequests = pgTable(
  'chat_requests',
  {
    id: id(),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text('message').notNull(),
    facePhotoId: uuid('face_photo_id').references(() => media.id, { onDelete: 'set null' }),
    status: text('status')
      .$type<'pending' | 'accepted' | 'declined' | 'withdrawn'>()
      .notNull()
      .default('pending'),
    createdAt: createdAt(),
    respondedAt: tstz('responded_at'),
  },
  (t) => [
    index('chat_requests_recipient_idx').on(t.recipientId, t.status),
    uniqueIndex('chat_requests_one_pending')
      .on(t.senderId, t.recipientId)
      .where(sql`status = 'pending'`),
  ],
);

export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    /** The two members, ordered so that `userA < userB`. */
    userA: uuid('user_a')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userB: uuid('user_b')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    origin: text('origin').$type<'match' | 'request'>().notNull(),
    /** Set when either person unmatches or leaves. The conversation then accepts no new messages. */
    closedAt: tstz('closed_at'),
    createdAt: createdAt(),
    lastMessageAt: tstz('last_message_at'),
  },
  (t) => [
    uniqueIndex('conversations_pair_open')
      .on(t.userA, t.userB)
      .where(sql`closed_at is null`),
    check('conversations_ordered', sql`${t.userA} < ${t.userB}`),
  ],
);

export const conversationMembers = pgTable(
  'conversation_members',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    muted: boolean('muted').notNull().default(false),
    hiddenAt: tstz('hidden_at'),
    /** Per-conversation opt-in to intimate images (decision D7). */
    intimateConsentAt: tstz('intimate_consent_at'),
    lastReadAt: tstz('last_read_at'),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    index('conversation_members_user_idx').on(t.userId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: id(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'text' | 'image'>().notNull(),
    body: text('body'),
    mediaId: uuid('media_id').references(() => media.id, { onDelete: 'set null' }),
    /** `held` messages are never shown to the recipient; see decision D7. */
    delivery: text('delivery').$type<'delivered' | 'held'>().notNull().default('delivered'),
    heldReason: text('held_reason'),
    /** Delivered as intimate: viewable only on platforms and in countries where intimate media is enabled. */
    intimate: boolean('intimate').notNull().default(false),
    clientId: text('client_id'),
    createdAt: createdAt(),
    removedAt: tstz('removed_at'),
  },
  (t) => [
    index('messages_conversation_idx').on(t.conversationId, t.createdAt),
    uniqueIndex('messages_client_id_key').on(t.senderId, t.clientId),
  ],
);

// Safety and moderation -----------------------------------------------------

export const reports = pgTable(
  'reports',
  {
    id: id(),
    reporterId: uuid('reporter_id').references(() => users.id, { onDelete: 'set null' }),
    subjectId: uuid('subject_id').references(() => users.id, { onDelete: 'set null' }),
    category: text('category').$type<ReportCategory>().notNull(),
    details: text('details'),
    /** Copies of reported messages, retained under the evidence policy even if the conversation is deleted. */
    evidence: jsonb('evidence').$type<ReportEvidence>().notNull().default({ messages: [] }),
    context: jsonb('context').$type<{
      sharedIntents: Intent[];
      nonSexualContext: boolean;
      possibleRetaliation?: boolean;
    }>(),
    priority: text('priority').$type<'urgent' | 'normal'>().notNull(),
    status: text('status')
      .$type<'open' | 'in_review' | 'actioned' | 'dismissed'>()
      .notNull()
      .default('open'),
    assignedTo: uuid('assigned_to'),
    createdAt: createdAt(),
    closedAt: tstz('closed_at'),
    evidenceDeleteAfter: tstz('evidence_delete_after'),
    /** Legal hold: evidence, related messages and the reported account are preserved until released. */
    legalHoldAt: tstz('legal_hold_at'),
    legalHoldBy: uuid('legal_hold_by'),
  },
  (t) => [
    index('reports_queue_idx').on(t.status, t.priority, t.createdAt),
    index('reports_subject_idx').on(t.subjectId),
  ],
);

export interface ReportEvidence {
  messages: {
    id: string;
    senderId: string;
    kind: string;
    body: string | null;
    mediaId: string | null;
    createdAt: string;
  }[];
}

export const sanctions = pgTable(
  'sanctions',
  {
    id: id(),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reportId: uuid('report_id').references(() => reports.id, { onDelete: 'set null' }),
    staffId: uuid('staff_id').notNull(),
    kind: text('kind').$type<Sanction>().notNull(),
    reasonCode: text('reason_code').notNull(),
    /** Shown to the affected person. Must not identify the reporter. */
    notice: text('notice').notNull(),
    expiresAt: tstz('expires_at'),
    createdAt: createdAt(),
    reversedAt: tstz('reversed_at'),
    reversedBy: uuid('reversed_by'),
  },
  (t) => [index('sanctions_subject_idx').on(t.subjectId)],
);

export const appeals = pgTable('appeals', {
  id: id(),
  sanctionId: uuid('sanction_id')
    .notNull()
    .references(() => sanctions.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  statement: text('statement').notNull(),
  status: text('status').$type<'open' | 'upheld' | 'overturned'>().notNull().default('open'),
  reviewerId: uuid('reviewer_id'),
  createdAt: createdAt(),
  decidedAt: tstz('decided_at'),
});

export const staff = pgTable(
  'staff',
  {
    id: id(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    /** TOTP secret wrapped by the key-encryption key. */
    totpSecret: text('totp_secret'),
    /** Last accepted TOTP time step; codes from this step or earlier are refused, so a code cannot be replayed. */
    totpLastStep: integer('totp_last_step'),
    roles: text('roles').array().$type<StaffRole[]>().notNull(),
    createdAt: createdAt(),
    disabledAt: tstz('disabled_at'),
  },
  (t) => [uniqueIndex('staff_email_key').on(t.email)],
);

export const staffSessions = pgTable('staff_sessions', {
  id: id(),
  staffId: uuid('staff_id')
    .notNull()
    .references(() => staff.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: createdAt(),
  expiresAt: tstz('expires_at').notNull(),
  revokedAt: tstz('revoked_at'),
});

/** Append-only record of staff reads and actions. Details must not contain message text or evidence. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    staffId: uuid('staff_id'),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    detail: jsonb('detail')
      .$type<Record<string, string | number | boolean | null>>()
      .notNull()
      .default({}),
    createdAt: createdAt(),
  },
  (t) => [index('audit_log_target_idx').on(t.targetType, t.targetId)],
);

// Encounters and feedback ---------------------------------------------------

export const encounterStages = pgTable(
  'encounter_stages',
  {
    id: id(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    stage: text('stage').$type<EncounterStage>().notNull(),
    userA: uuid('user_a').notNull(),
    userB: uuid('user_b').notNull(),
    /** Each person's own answer. Never revealed to the other person. */
    aConfirmedAt: tstz('a_confirmed_at'),
    bConfirmedAt: tstz('b_confirmed_at'),
    aDeclinedAt: tstz('a_declined_at'),
    bDeclinedAt: tstz('b_declined_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('encounter_stages_key').on(t.conversationId, t.stage)],
);

export const privateFeedback = pgTable(
  'private_feedback',
  {
    id: id(),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => encounterStages.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').notNull(),
    subjectId: uuid('subject_id').notNull(),
    respectfulCommunication: text('respectful_communication').$type<'yes' | 'mixed' | 'no'>(),
    identityConsistent: text('identity_consistent').$type<'yes' | 'unsure' | 'no'>(),
    photosAccurate: text('photos_accurate').$type<'yes' | 'unsure' | 'no'>(),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('private_feedback_once').on(t.stageId, t.authorId)],
);

/**
 * Vouches (best guess for DECISIONS.md Q1). Given only after a mutually
 * confirmed meeting in a friendship or chat connection; shown only if the
 * subject accepts them, and only as counts above a threshold.
 */
export const vouches = pgTable(
  'vouches',
  {
    id: id(),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => encounterStages.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<VouchKind>().notNull(),
    /** For `shared_interest`: one of the subject's public interests. */
    interest: text('interest'),
    status: text('status').$type<'pending' | 'accepted' | 'hidden'>().notNull().default('pending'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('vouches_once').on(t.stageId, t.authorId, t.kind),
    index('vouches_subject_idx').on(t.subjectId, t.status),
  ],
);

// Health --------------------------------------------------------------------

export const healthReminders = pgTable('health_reminders', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  intervalDays: integer('interval_days').notNull(),
  nextDueOn: date('next_due_on', { mode: 'string' }).notNull(),
  /** Text shown in notifications. Discreet by default. */
  label: text('label').notNull().default('Personal reminder'),
  enabled: boolean('enabled').notNull().default(true),
  updatedAt: tstz('updated_at').notNull().defaultNow(),
});

/**
 * Private encounter diary: the person's own recollection, never shared or
 * linked to another account. The note is encrypted with its own data key.
 */
export const diaryEntries = pgTable(
  'diary_entries',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
    noteCiphertext: text('note_ciphertext').notNull(),
    wrappedKey: text('wrapped_key').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('diary_entries_user_idx').on(t.userId, t.occurredOn)],
);

// Consent -------------------------------------------------------------------

export const CONSENT_PURPOSES = [
  'terms',
  'location',
  'intimate_images',
  'health_reminders',
  'notifications',
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/** Append-only record of consents given and withdrawn, for accountability. */
export const consentRecords = pgTable(
  'consent_records',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose').$type<ConsentPurpose>().notNull(),
    granted: boolean('granted').notNull(),
    /** Version of the wording the person agreed to, where there is one. */
    version: text('version'),
    createdAt: createdAt(),
  },
  (t) => [index('consent_records_user_idx').on(t.userId, t.purpose)],
);

/**
 * Exposure nudges (model C in docs/EXPOSURE_NOTIFICATIONS.md): a generic
 * suggestion to consider a sexual-health check. The recipient's record never
 * says who sent it; the sender's record never says to whom.
 */
export const healthNudges = pgTable('health_nudges', {
  id: id(),
  recipientId: uuid('recipient_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
  readAt: tstz('read_at'),
});

/** When someone last sent nudges, for rate limiting only. No recipients are recorded. */
export const nudgeSends = pgTable('nudge_sends', {
  id: id(),
  senderId: uuid('sender_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
});

// Infrastructure ------------------------------------------------------------

/** One push token per signed-in session; revoked with the session. */
export const pushTokens = pgTable(
  'push_tokens',
  {
    id: id(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('push_tokens_session_key').on(t.sessionId),
    index('push_tokens_user_idx').on(t.userId),
  ],
);

/** Development substitute for a push provider: what would have been sent. */
export const devNotifications = pgTable('dev_notifications', {
  id: id(),
  userId: uuid('user_id').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  createdAt: createdAt(),
});

/** Shared rate-limit counters, so limits hold across several API instances. Keys hold no personal data beyond an IP-derived key. */
export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  resetAt: tstz('reset_at').notNull(),
});

export const jobs = pgTable(
  'jobs',
  {
    id: id(),
    kind: text('kind').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    runAt: tstz('run_at').notNull().defaultNow(),
    attempts: integer('attempts').notNull().default(0),
    lockedAt: tstz('locked_at'),
    completedAt: tstz('completed_at'),
    lastError: text('last_error'),
    createdAt: createdAt(),
  },
  (t) => [
    index('jobs_due_idx')
      .on(t.runAt)
      .where(sql`completed_at is null`),
  ],
);
