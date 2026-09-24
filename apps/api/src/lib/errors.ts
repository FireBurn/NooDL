/**
 * Errors thrown by route handlers. `message` is shown to the person using the
 * app, so it must be plain, helpful and free of internal or personal detail.
 */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const errors = {
  validation: (fields: Record<string, string>) =>
    new AppError(400, 'validation_failed', 'Some details need correcting.', fields),
  badRequest: (code: string, message: string) => new AppError(400, code, message),
  unauthenticated: () => new AppError(401, 'unauthenticated', 'Please sign in to continue.'),
  forbidden: (code = 'not_allowed', message = 'You cannot do that.') =>
    new AppError(403, code, message),
  /** Also used where revealing existence would leak information, such as blocked profiles. */
  notFound: (message = 'That could not be found.') => new AppError(404, 'not_found', message),
  conflict: (code: string, message: string) => new AppError(409, code, message),
  gone: (code: string, message: string) => new AppError(410, code, message),
  tooLarge: (message: string) => new AppError(413, 'too_large', message),
  unsupported: (message: string) => new AppError(415, 'unsupported_media', message),
  unavailable: (code: string, message: string) => new AppError(451, code, message),
};
