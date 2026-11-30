/** Size limits shared by the server's validation and the web app (kept free of zod so the client bundle stays small). */
export const LIMITS = {
  fieldChars: 60_000,
  referenceChars: 200_000,
  totalReferenceChars: 400_000,
  references: 20,
  documentChars: 500_000,
  instructionChars: 8_000,
};
