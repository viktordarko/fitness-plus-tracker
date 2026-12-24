/** A failed query as an Error. As its `cause`, the database error keeps its code, details and hint in the server log. */
export function dbError(error: { message: string }, what?: string): Error {
  return new Error(what ? `${what}: ${error.message}` : error.message, { cause: error });
}
