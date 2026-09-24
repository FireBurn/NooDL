import { hash, verify } from '@node-rs/argon2';

/**
 * Argon2id with the library defaults (19 MiB memory, 2 iterations, 1 lane),
 * which meet the OWASP password storage minimum.
 */
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch (error) {
    // A malformed stored hash is a data fault, not a wrong password; surface it.
    throw new Error('Stored password hash could not be verified', { cause: error });
  }
}

let dummyHash: Promise<string> | undefined;

/** Spend the same effort as a real check so that response time does not reveal whether an account exists. */
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hash('not-a-real-password-used-for-timing-only');
  await verify(await dummyHash, password);
}
