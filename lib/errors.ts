/**
 * Typed errors whose message is safe to show to API clients. Anything else
 * thrown in the data layer (PostgREST errors, etc.) must be logged
 * server-side and replaced with a generic message — see lib/httpErrors.ts.
 */

export class PublicError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "PublicError";
    this.status = status;
  }
}

export class PostNotFoundError extends PublicError {
  constructor() {
    super(404, "Post not found");
    this.name = "PostNotFoundError";
  }
}

export class UserBannedError extends PublicError {
  constructor() {
    super(403, "Your account is suspended.");
    this.name = "UserBannedError";
  }
}

export class ForbiddenError extends PublicError {
  constructor(message = "Forbidden") {
    super(403, message);
    this.name = "ForbiddenError";
  }
}
