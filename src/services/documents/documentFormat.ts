import { addDays, displayName, formatDate, formatSatang } from "../../utils/format";

export function formatHours(minutes: number): string {
  const sign = minutes < 0 ? "-" : "";
  const absolute = Math.abs(minutes);
  const hours = Math.floor(absolute / 60);
  const rest = absolute % 60;
  if (rest === 0) return `${sign}${hours} h`;
  if (hours === 0) return `${sign}${rest} min`;
  return `${sign}${hours} h ${rest} min`;
}

export function formatMoney(satang: number): string {
  return `${formatSatang(satang)} THB`;
}

export function personName(nickname: string, firstName: string, lastName = ""): string {
  const preferred = displayName(nickname, firstName);
  return lastName.trim() ? `${preferred} ${lastName.trim()}` : preferred;
}

export function weekLabel(weekStart: string): string {
  return `${formatDate(weekStart)} – ${formatDate(addDays(weekStart, 6))}`;
}

export function modeLabel(mode: string): string {
  if (mode === "online") return "Online";
  if (mode === "in_room") return "On-site";
  return "Not recorded";
}

export function inDateRange(date: string, from: string, to: string): boolean {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

export function logoSource(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^data:image\/(png|jpeg|gif|webp);base64,/i.test(value) ? value : null;
}
