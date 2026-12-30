/** An error the user should read. Pass the failure behind it as `cause`, and the server logs it. */
export class Problem extends Error {
  constructor(public status: number, message: string, options?: ErrorOptions) { super(message, options); }
}
