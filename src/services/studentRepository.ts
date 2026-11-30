import { SEED_STUDENTS } from "../data/seedStudents";
import { browserStore, type KeyValueStore } from "./storage";
import { isLegacyStudentRow, type LegacyStudentRow } from "./domain/legacyStudents";

/**
 * Read-only access to the original student key.
 * Live student edits are stored in ssms.domain.v1.
 * This reader never writes, so an unreadable payload is left untouched.
 */
export const LEGACY_STUDENT_STORAGE_KEY = "ssms.students.v1";

export const studentRepository = {
  readLegacy(store: KeyValueStore = browserStore): LegacyStudentRow[] | null {
    const raw = store.getItem(LEGACY_STUDENT_STORAGE_KEY);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed) || !parsed.every(isLegacyStudentRow)) return null;
      return parsed;
    } catch {
      return null;
    }
  },

  seedRows(): LegacyStudentRow[] {
    return SEED_STUDENTS.map((student) => ({ ...student }));
  },
};
