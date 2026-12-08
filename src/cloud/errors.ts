/** Thrown when authentication fails (bad app or user credentials, or persistent 401). */
export class CloudAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CloudAuthError';
  }
}

/** Thrown when a cloud request fails with a non-401 error. */
export class CloudRequestError extends Error {
  public status: number;
  public path: string;

  constructor(status: number, path: string, message: string) {
    super(message);
    this.name = 'CloudRequestError';
    this.status = status;
    this.path = path;
  }
}
