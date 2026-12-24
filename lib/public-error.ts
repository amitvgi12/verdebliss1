/**
 * An error whose message was written for the visitor. Route handlers echo the
 * message of this class only; anything else (database, network, runtime) is
 * logged on the server and answered with a generic message.
 */
export class PublicError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PublicError'
  }
}

export function publicErrorMessage(error: unknown, fallback: string): string {
  return error instanceof PublicError ? error.message : fallback
}
