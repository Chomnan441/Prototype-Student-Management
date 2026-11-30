import type { StudentCodeSettings } from "../../types/domain";

/**
 * The prefix and the sequence are stored as configured values.
 * The digits are not given a meaning here.
 */
export const DEFAULT_STUDENT_CODE_SETTINGS: StudentCodeSettings = {
  prefix: "P",
  sequenceWidth: 7,
  nextSequence: 5469059,
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isInternalStudentId(id: string): boolean {
  return UUID_PATTERN.test(id);
}

export function legacyStudentUuid(legacyId: string): string {
  const digits = legacyId.replace(/\D/g, "").slice(-12).padStart(12, "0");
  return `00000000-0000-4000-8000-${digits}`;
}

/** Known synthetic codes for the original STU roster. Other numbers are not interpreted. */
export function legacyStudentCode(legacyId: string): string | null {
  const match = /^STU-(\d+)$/.exec(legacyId);
  if (!match) return null;
  const sequence = Number(match[1]);
  if (sequence === 1) return "P5468001";
  if (sequence >= 2 && sequence <= 31) return `P5468${String(sequence).padStart(3, "0")}`;
  if (sequence === 32) return "P5469058";
  return null;
}

export function canonicalStudentId(id: string): string {
  if (isInternalStudentId(id)) return id;
  if (/^STU-\d+$/.test(id)) return legacyStudentUuid(id);
  return id;
}

export function formatStudentCode(settings: StudentCodeSettings, sequence: number): string {
  return `${settings.prefix}${String(sequence).padStart(settings.sequenceWidth, "0")}`;
}

export function sequenceFromCode(code: string, settings: StudentCodeSettings): number | null {
  if (!code.startsWith(settings.prefix)) return null;
  const rest = code.slice(settings.prefix.length);
  if (!/^\d+$/.test(rest)) return null;
  return Number(rest);
}

export function peekNextStudentCode(settings: StudentCodeSettings, existingCodes: string[]): string {
  let sequence = settings.nextSequence;
  for (const code of existingCodes) {
    const parsed = sequenceFromCode(code, settings);
    if (parsed !== null && parsed >= sequence) sequence = parsed + 1;
  }
  return formatStudentCode(settings, sequence);
}

export function claimStudentCode(
  settings: StudentCodeSettings,
  existingCodes: string[],
  requested: string,
): { settings: StudentCodeSettings; studentCode: string } {
  const trimmed = requested.trim();
  const studentCode = trimmed || peekNextStudentCode(settings, existingCodes);
  if (!studentCode) throw new Error("Student code is required.");
  const duplicate = existingCodes.some((code) => code.toLowerCase() === studentCode.toLowerCase());
  if (duplicate) throw new Error("That student code is already in use.");
  const parsed = sequenceFromCode(studentCode, settings);
  let nextSequence = settings.nextSequence;
  if (parsed !== null && parsed >= nextSequence) nextSequence = parsed + 1;
  if (!trimmed) {
    const issued = sequenceFromCode(studentCode, settings);
    if (issued !== null) nextSequence = Math.max(nextSequence, issued + 1);
  }
  return { studentCode, settings: { ...settings, nextSequence } };
}
