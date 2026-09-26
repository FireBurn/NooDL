import type {
  AccountStatus,
  BADGE_LABELS,
  ClientPlatform,
  DistanceBand,
  EncounterStage,
  Feature,
  FirstContactPolicy,
  HealthService,
  ImagePolicy,
  Intent,
  ReportCategory,
  VerificationCheck,
  VerificationState,
  Visibility,
} from '@noodl/shared';

export interface Me {
  id: string;
  email: string;
  status: AccountStatus;
  age: number | null;
  country: { code: string; name: string; emergencyNumber: string };
  emailConfirmed: boolean;
  suspendedUntil: string | null;
  verification: { checks: CheckSummary[]; requiredForActivation: VerificationCheck[] };
  features: Record<Feature, boolean>;
  platform: ClientPlatform;
}

export interface CheckSummary {
  check: VerificationCheck;
  state: VerificationState;
  decidedAt: string | null;
  expiresAt: string | null;
}

export interface VerificationStatus {
  checks: (CheckSummary & {
    description: string;
    outcomeCode: string | null;
    method: 'human' | 'assisted' | null;
  })[];
  notice: string;
}

export interface LivenessChallenge {
  id: string;
  expiresAt: string;
  prompts: { id: string; text: string; alternative: string }[];
}

export interface Field<T> {
  value: T;
  visibility: Visibility;
}

export interface OwnProfile {
  nickname: string;
  intents: Intent[];
  fields: {
    bio?: Field<string>;
    pronouns?: Field<string>;
    genders?: Field<{ options: string[]; selfDescribed: string[] }>;
    orientations?: Field<{ options: string[]; selfDescribed: string[] }>;
    relationshipStyle?: Field<string | null>;
    interests?: Field<string[]>;
    heightCm?: Field<number | null>;
    ethnicity?: Field<string | null>;
    lookingFor?: Field<string>;
    hair?: Field<string | null>;
    eyes?: Field<string | null>;
    build?: Field<string | null>;
    weightKg?: Field<number | null>;
  };
  discoverable: boolean;
  updatedAt: string;
}

export interface Badge {
  check: VerificationCheck;
  label: (typeof BADGE_LABELS)[VerificationCheck];
  checkedOn: string;
}

export interface PublicProfile {
  id: string;
  nickname: string;
  age: number | null;
  intents: Intent[];
  fields: {
    bio?: string;
    pronouns?: string;
    genders?: { options: string[]; selfDescribed: string[] };
    orientations?: { options: string[]; selfDescribed: string[] };
    relationshipStyle?: string | null;
    interests?: string[];
    heightCm?: number | null;
    ethnicity?: string | null;
    lookingFor?: string;
    hair?: string | null;
    eyes?: string | null;
    build?: string | null;
    weightKg?: number | null;
  };
  badges: Badge[];
  distance: DistanceBand | null;
  photos: { id: string }[];
  matched: boolean;
  contact: { acceptsRequests: boolean; requiresFacePhoto: boolean; requiresPhotoCheck: boolean };
  vouches: { label: string; count: number }[];
}

export interface Suggestion extends PublicProfile {
  reasons: string[];
}

export interface MatchPreferences {
  interestedInGenders: string[];
  preferredAgeMin: number;
  preferredAgeMax: number;
}

export interface ContactPreferences {
  firstContact: FirstContactPolicy;
  requireFacePhotoForRequests: boolean;
  images: ImagePolicy;
  explicitText: boolean;
  readReceipts: boolean;
  showOnlineStatus: boolean;
  notifications: 'generic' | 'off';
}

export interface LocationState {
  mode: 'hidden' | 'nearby' | 'travel';
  cell: string | null;
}

export interface Photo {
  id: string;
  status: 'processing' | 'pending_review' | 'ready' | 'rejected' | 'removed';
  visibility: Visibility | null;
  position?: number | null;
}

export interface ChatRequest {
  id: string;
  message: string;
  createdAt: string;
  sender: PublicProfile | null;
  facePhoto: { id: string; status: 'available' } | { status: 'being_checked' } | null;
}

export interface Message {
  id: string;
  senderId: string;
  mine: boolean;
  createdAt: string;
  kind: 'text' | 'image' | 'withheld';
  body?: string | null;
  mediaId?: string;
  notDelivered?: boolean;
  availableOnWeb?: boolean;
  /** Delivered with consent; shown blurred until tapped. */
  intimate?: boolean;
  withheldReason?: string;
}

export interface ConversationSummary {
  id: string;
  other: { id: string; nickname: string };
  open: boolean;
  muted: boolean;
  intimateConsent: boolean;
  lastMessage: Message | null;
  unread: number;
  /** Shown only when both people share activity. */
  activity: 'now' | 'today' | 'this_week' | null;
}

export interface StageState {
  stage: EncounterStage;
  myAnswer: 'confirmed' | 'declined' | 'none' | null;
  feedbackOpen: boolean;
  feedbackGiven: boolean;
}

export interface SessionInfo {
  id: string;
  deviceLabel: string | null;
  platform: ClientPlatform;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

export interface Notice {
  id: string;
  kind: string;
  notice: string;
  createdAt: string;
  expiresAt: string | null;
  reversed: boolean;
  appeal: { status: string; createdAt: string } | null;
}

export interface Reminder {
  enabled: boolean;
  intervalDays: number;
  nextDueOn: string;
  label: string;
}

export type { HealthService, ReportCategory };

export interface ConsentState {
  current: Record<
    'terms' | 'location' | 'intimate_images' | 'health_reminders' | 'notifications',
    boolean
  >;
  history: { purpose: string; granted: boolean; version: string | null; at: string }[];
}
