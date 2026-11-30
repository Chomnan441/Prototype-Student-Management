/**
 * Stores only the selected staff id.
 * This is a simulated prototype session. It is not production authentication,
 * and it does not store a password.
 */
const STORAGE_KEY = "ssms.session.v1";
const SIGNED_OUT = "signed-out";

export const sessionRepository = {
  readUserId(): string | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null || raw === SIGNED_OUT || raw.trim() === "") return null;
      return raw;
    } catch {
      return null;
    }
  },

  writeUserId(userId: string | null): void {
    localStorage.setItem(STORAGE_KEY, userId ?? SIGNED_OUT);
  },
};
