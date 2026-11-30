import { displayName, formatSatang } from "../../utils/format";
import type { StudentProfileView } from "../domain/studentProfile";
import { downloadPdf } from "./simplePdf";

export function downloadStudentSummary(profile: StudentProfileView, includeFinance: boolean): void {
  const lines = [
    `${displayName(profile.student.nickname, profile.student.firstName)} ${profile.student.studentCode}`,
    `Status ${profile.student.status}`,
    `Active courses ${profile.currentCourses.length}`,
    ...profile.currentCourses.map((course) => `${course.subjectName} course ${course.course.courseNumber}: ${(course.facts.completedMainMinutes / 60).toFixed(1)} of ${course.course.targetHours} h`),
  ];
  if (includeFinance) {
    lines.push(`Outstanding opening ${profile.outstandingOpeningSatang === null ? "Not recorded" : `${formatSatang(profile.outstandingOpeningSatang)} THB`}`);
    lines.push(`Prepaid credit ${profile.prepaidCreditSatang === null ? "Not recorded" : `${formatSatang(profile.prepaidCreditSatang)} THB`}`);
  }
  downloadPdf(`${profile.student.studentCode}-profile.pdf`, "Student profile", lines);
}
