export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const badRequest = (message: string, details?: Record<string, unknown>) =>
  new ApiError(400, 'VALIDATION_ERROR', message, details);

export const unauthorized = (code = 'AUTH_UNAUTHORIZED', message = 'Unauthorized') =>
  new ApiError(401, code, message);

export const notFound = (message = 'Not found') => new ApiError(404, 'DOC_NOT_FOUND', message);

export const conflict = (currentRevision: number, current?: unknown) =>
  new ApiError(409, 'DOC_CONFLICT', 'Document revision conflict', {
    currentRevision,
    ...(current ? { current } : {}),
  });
