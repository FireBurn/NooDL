import type {
  AppealPreferences,
  ClientPlatform,
  ContactPreferencesUpdate,
  LocationUpdate,
  MatchPreferencesUpdate,
  ProfileUpdate,
  ReportRequest,
} from '@noodl/shared';
import type {
  ChatRequest,
  ConsentState,
  ContactPreferences,
  ConversationSummary,
  HealthService,
  LivenessChallenge,
  LocationState,
  MatchPreferences,
  Me,
  Message,
  Notice,
  OwnProfile,
  Photo,
  PublicProfile,
  Reminder,
  SessionInfo,
  StageState,
  Suggestion,
  VerificationStatus,
} from './types.js';

export * from './types.js';

/** An error response from the API. `message` is written for people and safe to display. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** A file to upload. On React Native this is the `{ uri, name, type }` object FormData accepts. */
export type UploadFile = Blob | { uri: string; name: string; type: string };

export interface ClientOptions {
  baseUrl: string;
  platform: ClientPlatform;
  /** Bearer token for native clients. Web clients use the session cookie instead. */
  getToken?: () => Promise<string | null>;
  fetch?: typeof fetch;
}

export class NoodlClient {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: ClientOptions) {
    this.fetchImpl = options.fetch ?? fetch.bind(globalThis);
  }

  get baseUrl(): string {
    return this.options.baseUrl;
  }

  private async headers(json: boolean): Promise<Record<string, string>> {
    const headers: Record<string, string> = { 'x-noodl-platform': this.options.platform };
    if (json) headers['content-type'] = 'application/json';
    const token = await this.options.getToken?.();
    if (token) headers.authorization = `Bearer ${token}`;
    else headers['x-noodl-csrf'] = '1';
    return headers;
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.options.baseUrl}${path}`, {
        method,
        headers: await this.headers(body !== undefined),
        credentials: 'include',
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new ApiError(
        0,
        'network',
        'NooDL could not be reached. Check your connection and try again.',
        {},
      );
    }
    return this.parse<T>(response);
  }

  async upload<T>(path: string, file: UploadFile, fields: Record<string, string> = {}): Promise<T> {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    form.append('file', file as Blob);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.options.baseUrl}${path}`, {
        method: 'POST',
        headers: await this.headers(false),
        credentials: 'include',
        body: form,
      });
    } catch {
      throw new ApiError(
        0,
        'network',
        'The upload did not finish. Check your connection and try again.',
        {},
      );
    }
    return this.parse<T>(response);
  }

  private async parse<T>(response: Response): Promise<T> {
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    const data: unknown = text ? JSON.parse(text) : undefined;
    if (!response.ok) {
      const error = (
        data as
          | { error?: { code?: string; message?: string; fields?: Record<string, string> } }
          | undefined
      )?.error;
      throw new ApiError(
        response.status,
        error?.code ?? 'unknown',
        error?.message ?? 'Something went wrong.',
        error?.fields ?? {},
      );
    }
    return data as T;
  }

  // Accounts
  register = (body: {
    email: string;
    password: string;
    dateOfBirth: string;
    country: string;
    acceptedTerms: true;
  }) => this.request<{ status: 'check_email' }>('POST', '/v1/auth/register', body);
  login = (body: { email: string; password: string; deviceLabel?: string }) =>
    this.request<{ status: string; token?: string }>('POST', '/v1/auth/login', body);
  logout = () => this.request<void>('POST', '/v1/auth/logout');
  logoutEverywhere = () => this.request<void>('POST', '/v1/auth/logout-everywhere');
  confirmEmail = (token: string) =>
    this.request<{ status: 'confirmed' }>('POST', '/v1/auth/confirm-email', { token });
  resendConfirmation = () =>
    this.request<{ status: 'sent' }>('POST', '/v1/auth/resend-confirmation');
  requestPasswordReset = (email: string) =>
    this.request<{ status: string }>('POST', '/v1/auth/password-reset', { email });
  requestRecovery = (email: string, newEmail: string, details: string) =>
    this.request<{ status: string }>('POST', '/v1/auth/recovery', { email, newEmail, details });
  resetPassword = (token: string, password: string) =>
    this.request<{ status: string }>('POST', '/v1/auth/password-reset/confirm', {
      token,
      password,
    });
  changePassword = (currentPassword: string, newPassword: string) =>
    this.request<{ status: string }>('POST', '/v1/auth/password', { currentPassword, newPassword });
  passkeyRegistrationOptions = () =>
    this.request<{ challengeId: string; options: Record<string, unknown> }>(
      'POST',
      '/v1/auth/passkeys/register/options',
    );
  verifyPasskeyRegistration = (challengeId: string, response: unknown, label: string) =>
    this.request<{ id: string }>('POST', '/v1/auth/passkeys/register/verify', {
      challengeId,
      response,
      label,
    });
  passkeyLoginOptions = () =>
    this.request<{ challengeId: string; options: Record<string, unknown> }>(
      'POST',
      '/v1/auth/passkeys/login/options',
    );
  verifyPasskeyLogin = (challengeId: string, response: unknown) =>
    this.request<{ status: string; token?: string }>('POST', '/v1/auth/passkeys/login/verify', {
      challengeId,
      response,
    });
  passkeys = () =>
    this.request<{
      passkeys: { id: string; label: string; createdAt: string; lastUsedAt: string | null }[];
    }>('GET', '/v1/auth/passkeys');
  deletePasskey = (id: string) =>
    this.request<void>('DELETE', `/v1/auth/passkeys/${encodeURIComponent(id)}`);
  sessions = () => this.request<{ sessions: SessionInfo[] }>('GET', '/v1/auth/sessions');
  revokeSession = (id: string) => this.request<void>('DELETE', `/v1/auth/sessions/${id}`);
  me = () => this.request<Me>('GET', '/v1/me');
  deleteAccount = (password: string) =>
    this.request<{ status: string; erasedWithinDays: number }>('POST', '/v1/account/delete', {
      password,
    });
  exportData = () => this.request<Record<string, unknown>>('GET', '/v1/account/export');
  consents = () => this.request<ConsentState>('GET', '/v1/account/consents');
  requestDateOfBirthChange = (dateOfBirth: string, reason: string) =>
    this.request<{ status: string }>('POST', '/v1/account/date-of-birth', { dateOfBirth, reason });
  notices = () => this.request<{ notices: Notice[] }>('GET', '/v1/account/notices');
  appeal = (sanctionId: string, statement: string) =>
    this.request<{ id: string }>('POST', '/v1/appeals', { sanctionId, statement });

  // Profile and preferences
  ownProfile = () => this.request<{ profile: OwnProfile | null }>('GET', '/v1/profile');
  saveProfile = (update: ProfileUpdate) =>
    this.request<{ status: string }>('PUT', '/v1/profile', update);
  setDiscoverable = (discoverable: boolean) =>
    this.request<{ discoverable: boolean }>('PUT', '/v1/profile/discoverable', { discoverable });
  matchPreferences = () => this.request<MatchPreferences>('GET', '/v1/preferences/match');
  saveMatchPreferences = (prefs: MatchPreferencesUpdate) =>
    this.request<MatchPreferences>('PUT', '/v1/preferences/match', prefs);
  appealPreferences = () => this.request<AppealPreferences>('GET', '/v1/preferences/appeal');
  saveAppealPreferences = (prefs: AppealPreferences) =>
    this.request<AppealPreferences>('PUT', '/v1/preferences/appeal', prefs);
  learning = () =>
    this.request<{ enabled: boolean; interests: Record<string, number> }>(
      'GET',
      '/v1/preferences/learning',
    );
  setLearning = (enabled: boolean) =>
    this.request<{ enabled: boolean; interests: Record<string, number> }>(
      'PUT',
      '/v1/preferences/learning',
      { enabled },
    );
  resetLearning = () =>
    this.request<{ enabled: boolean; interests: Record<string, number> }>(
      'DELETE',
      '/v1/preferences/learning',
    );
  contactPreferences = () => this.request<ContactPreferences>('GET', '/v1/preferences/contact');
  saveContactPreferences = (prefs: ContactPreferencesUpdate) =>
    this.request<ContactPreferences>('PUT', '/v1/preferences/contact', prefs);
  location = () => this.request<LocationState>('GET', '/v1/location');
  setLocation = (update: LocationUpdate) =>
    this.request<LocationState>('PUT', '/v1/location', update);
  photos = () => this.request<{ photos: Photo[] }>('GET', '/v1/photos');
  uploadPhoto = (file: UploadFile, visibility: string) =>
    this.upload<Photo>('/v1/photos', file, { visibility });
  updatePhoto = (id: string, update: { visibility?: string; position?: number }) =>
    this.request<Photo>('PATCH', `/v1/photos/${id}`, update);
  deletePhoto = (id: string) => this.request<void>('DELETE', `/v1/photos/${id}`);
  mediaUrl = (id: string) =>
    this.request<{ url: string; expiresAt: string }>('GET', `/v1/media/${id}/url`);
  previewProfile = (as: 'everyone' | 'matches' | 'chosen') =>
    this.request<PublicProfile>('GET', `/v1/profile/preview?as=${as}`);
  profile = (id: string) => this.request<PublicProfile>('GET', `/v1/profiles/${id}`);

  registerPushToken = (token: string) =>
    this.request<void>('PUT', '/v1/notifications/token', { token });
  removePushToken = () => this.request<void>('DELETE', '/v1/notifications/token');

  // Discovery
  discover = (mode: 'nearby' | 'anywhere', limit = 20, interest?: string) =>
    this.request<{ people: Suggestion[] }>(
      'GET',
      `/v1/discovery?mode=${mode}&limit=${limit}${interest ? `&interest=${encodeURIComponent(interest)}` : ''}`,
    );
  like = (userId: string) =>
    this.request<{ matched: boolean; conversationId?: string }>('POST', '/v1/likes', { userId });
  pass = (userId: string) => this.request<void>('POST', '/v1/passes', { userId });
  undoPass = () => this.request<{ restored: string }>('DELETE', '/v1/passes/last');

  // Requests and conversations
  sendChatRequest = (recipientId: string, message: string, facePhotoId?: string) =>
    this.request<{ id: string }>('POST', '/v1/chat-requests', {
      recipientId,
      message,
      ...(facePhotoId ? { facePhotoId } : {}),
    });
  uploadRequestPhoto = (file: UploadFile) => this.upload<Photo>('/v1/request-photos', file);
  incomingRequests = () =>
    this.request<{ requests: ChatRequest[] }>('GET', '/v1/chat-requests/incoming');
  acceptRequest = (id: string) =>
    this.request<{ conversationId: string }>('POST', `/v1/chat-requests/${id}/accept`);
  declineRequest = (id: string) =>
    this.request<{ status: string }>('POST', `/v1/chat-requests/${id}/decline`);
  conversations = () =>
    this.request<{ conversations: ConversationSummary[] }>('GET', '/v1/conversations');
  messages = (id: string, before?: string) =>
    this.request<{ messages: Message[]; otherReadUpTo: string | null; hasMore: boolean }>(
      'GET',
      `/v1/conversations/${id}/messages${before ? `?before=${encodeURIComponent(before)}` : ''}`,
    );
  sendMessage = (id: string, body: string, clientId: string) =>
    this.request<Message>('POST', `/v1/conversations/${id}/messages`, { body, clientId });
  sendImage = (id: string, file: UploadFile, explicit: boolean) =>
    this.upload<Message>(`/v1/conversations/${id}/images`, file, { explicit: String(explicit) });
  revealMessage = (id: string, messageId: string) =>
    this.request<Message>('POST', `/v1/conversations/${id}/messages/${messageId}/reveal`);
  markRead = (id: string) => this.request<void>('POST', `/v1/conversations/${id}/read`);
  setIntimateConsent = (id: string, granted: boolean) =>
    this.request<{ granted: boolean }>('PUT', `/v1/conversations/${id}/intimate-consent`, {
      granted,
    });
  mute = (id: string, muted: boolean) =>
    this.request<{ muted: boolean }>('PUT', `/v1/conversations/${id}/mute`, { muted });
  leave = (id: string) => this.request<void>('POST', `/v1/conversations/${id}/leave`);
  deleteConversation = (id: string) => this.request<void>('DELETE', `/v1/conversations/${id}`);
  stages = (id: string) =>
    this.request<{ stages: StageState[] }>('GET', `/v1/conversations/${id}/stages`);
  answerStage = (id: string, stage: 'met' | 'hooked_up', answer: 'confirm' | 'decline') =>
    this.request<{ myAnswer: string }>('POST', `/v1/conversations/${id}/stages/${stage}/${answer}`);
  withdrawStage = (id: string, stage: 'met' | 'hooked_up') =>
    this.request<{ myAnswer: string }>('DELETE', `/v1/conversations/${id}/stages/${stage}/confirm`);
  giveFeedback = (
    id: string,
    stage: string,
    feedback: {
      respectfulCommunication: 'yes' | 'mixed' | 'no';
      identityConsistent?: 'yes' | 'unsure' | 'no';
      photosAccurate?: 'yes' | 'unsure' | 'no';
      note?: string;
    },
  ) =>
    this.request<{ status: string }>(
      'POST',
      `/v1/conversations/${id}/stages/${stage}/feedback`,
      feedback,
    );

  vouch = (id: string, kind: string, interest?: string) =>
    this.request<{ status: string }>('POST', `/v1/conversations/${id}/vouches`, {
      kind,
      ...(interest ? { interest } : {}),
    });
  myVouches = () =>
    this.request<{
      vouches: {
        id: string;
        kind: string;
        interest: string | null;
        status: string;
        nickname: string | null;
        createdAt: string;
      }[];
      shown: { label: string; count: number }[];
    }>('GET', '/v1/vouches');
  setVouchStatus = (id: string, status: 'accepted' | 'hidden') =>
    this.request<{ status: string }>('PUT', `/v1/vouches/${id}`, { status });

  // Safety
  block = (userId: string) => this.request<void>('POST', '/v1/blocks', { userId });
  blocks = () =>
    this.request<{ blocks: { userId: string; nickname: string | null; blockedAt: string }[] }>(
      'GET',
      '/v1/blocks',
    );
  unblock = (userId: string) => this.request<void>('DELETE', `/v1/blocks/${userId}`);
  report = (report: ReportRequest) =>
    this.request<{ status: string }>('POST', '/v1/reports', report);
  myReports = () =>
    this.request<{
      reports: { id: string; category: string; status: string; createdAt: string }[];
    }>('GET', '/v1/reports');

  // Verification
  verification = () => this.request<VerificationStatus>('GET', '/v1/verification');
  livenessChallenge = () =>
    this.request<LivenessChallenge>('POST', '/v1/verification/liveness/challenge');
  livenessFrame = (challengeId: string, index: number, file: UploadFile) =>
    this.upload<{ received: number; of: number; submitted: boolean }>(
      `/v1/verification/liveness/${challengeId}/frames/${index}`,
      file,
    );
  submitAgeDocument = (file: UploadFile, alsoIdentity: boolean) =>
    this.upload<{ status: string }>('/v1/verification/age', file, {
      identity: String(alsoIdentity),
    });
  requestPhotoCheck = () => this.request<{ status: string }>('POST', '/v1/verification/photo');
  requestAssisted = (check: 'liveness' | 'age', needs: string) =>
    this.request<{ status: string }>('POST', '/v1/verification/assisted', { check, needs });
  withdrawCheck = (check: string) => this.request<void>('DELETE', `/v1/verification/${check}`);

  // Health
  healthNudges = () =>
    this.request<{
      nudges: { id: string; receivedOn: string; text: string }[];
      services: HealthService[];
    }>('GET', '/v1/health/nudges');
  sendHealthNudges = (conversationIds: string[]) =>
    this.request<{ status: string }>('POST', '/v1/health/nudges', { conversationIds });
  diary = () =>
    this.request<{ entries: { id: string; occurredOn: string; note: string }[] }>(
      'GET',
      '/v1/diary',
    );
  addDiaryEntry = (occurredOn: string, note: string) =>
    this.request<{ id: string }>('POST', '/v1/diary', { occurredOn, note });
  deleteDiaryEntry = (id: string) => this.request<void>('DELETE', `/v1/diary/${id}`);
  healthServices = () => this.request<{ services: HealthService[] }>('GET', '/v1/health/services');
  reminder = () => this.request<{ reminder: Reminder | null }>('GET', '/v1/health/reminder');
  saveReminder = (reminder: Reminder) =>
    this.request<{ reminder: Reminder }>('PUT', '/v1/health/reminder', reminder);
  deleteReminder = () => this.request<void>('DELETE', '/v1/health/reminder');
}
