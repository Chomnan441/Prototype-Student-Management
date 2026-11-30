import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useSession } from "../hooks/useSession";
import { domainRepository, type LoadedDomain } from "../services/domain/repository";
import type { ExistingStudentExtras } from "../services/domain/existingStudent";
import { selectDeletedStudents, selectStudent, selectVisibleStudents } from "../services/domain/selectors";
import type { AttendanceDraft, DiscountDraft, PricingVersionDraft, SystemConfigurationDraft } from "../services/domain/adminCatalog";
import type { PermissionCode } from "../services/domain/access";
import type { AccountStatus, Student, StudentDraft, StudentStatus } from "../types";
import type { DomainSnapshot, LearningMode, StaffUserRecord, StudentCodeSettings, TargetHours, TeacherType } from "../types/domain";
import type { ClassDraft } from "../services/domain/schedule";
import type { RecordPaymentInput } from "../services/domain/billing";

interface DomainContextValue {
  snapshot: DomainSnapshot;
  persistenceWarning: string | null;
  students: Student[];
  deletedStudents: Student[];
  addStudent: (draft: StudentDraft) => Student;
  addExistingStudent: (draft: StudentDraft, extras: ExistingStudentExtras) => Student;
  updateStudent: (draft: StudentDraft) => void;
  setStudentStatus: (id: string, status: StudentStatus) => void;
  deleteStudent: (id: string) => void;
  createNextCourse: (studentId: string, subjectId: string, targetHours: TargetHours) => void;
  updatePlannedCourse: (courseId: string, targetHours: TargetHours) => void;
  resolveExpiredCourse: (courseId: string, finalChargeSatang: number, reason: string) => void;
  deleteCourse: (courseId: string) => void;
  saveClass: (draft: ClassDraft) => string[];
  copyPreviousWeek: (weekStart: string) => string[];
  finalizeSession: (sessionId: string) => string[];
  createMakeup: (
    absenceRecordId: string,
    input: { date: string; startTime: string; endTime: string; staffUserIds: string[]; learningMode: LearningMode },
  ) => string[];
  restoreStudent: (id: string) => void;
  updateStudentCodeSettings: (settings: StudentCodeSettings) => void;
  registerStaff: (input: { name: string; email: string }) => StaffUserRecord;
  setAccountStatus: (staffUserId: string, status: AccountStatus) => void;
  setStaffPermission: (staffUserId: string, code: PermissionCode, granted: boolean) => void;
  setTeacherType: (staffUserId: string, teacherType: TeacherType | null) => void;
  saveSubject: (input: { id: string; name: string }) => void;
  deactivateSubject: (subjectId: string) => void;
  saveAttendanceStatus: (draft: AttendanceDraft) => void;
  createPricingVersion: (draft: PricingVersionDraft) => void;
  createCoursePricingOverride: (input: { studentCourseId: string; appliesFromDate: string; registeredStudentCount: number; note: string }) => void;
  saveDiscount: (draft: DiscountDraft) => void;
  deactivateDiscount: (discountId: string) => void;
  saveSystemConfiguration: (draft: SystemConfigurationDraft) => void;
  saveAdminSettings: (settings: StudentCodeSettings, draft: SystemConfigurationDraft) => void;
  prepareReceipt: (action: "issue" | "payment" | "cancel") => void;
  createInvoice: (input: { studentId: string; courseIds: string[]; discountId: string | null; notes: string; issuedOn: string }) => void;
  recordPayment: (input: RecordPaymentInput) => void;
  issueReceipt: (paymentId: string) => void;
  cancelReceipt: (receiptId: string, reason: string) => void;
  replaceReceipt: (receiptId: string, reason: string) => void;
  resetDemoData: () => void;
  getStudent: (id: string) => Student | undefined;
}

const DomainContext = createContext<DomainContextValue | null>(null);

export function StudentProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const [loaded, setLoaded] = useState<LoadedDomain>(() => domainRepository.load());
  const actorId = user?.id ?? "system";

  const value = useMemo<DomainContextValue>(() => {
    function commit(snapshot: DomainSnapshot) {
      if (loaded.canPersist) domainRepository.save(snapshot);
      setLoaded({ snapshot, warning: loaded.warning, canPersist: loaded.canPersist });
    }

    return {
      snapshot: loaded.snapshot,
      persistenceWarning: loaded.warning,
      students: selectVisibleStudents(loaded.snapshot),
      deletedStudents: selectDeletedStudents(loaded.snapshot),
      addStudent: (draft) => {
        const result = domainRepository.createStudent(loaded.snapshot, draft, actorId);
        commit(result.snapshot);
        return result.student;
      },
      addExistingStudent: (draft, extras) => {
        const result = domainRepository.createExistingStudent(loaded.snapshot, draft, extras, actorId);
        commit(result.snapshot);
        return result.student;
      },
      updateStudent: (draft) => {
        commit(domainRepository.updateStudent(loaded.snapshot, draft, actorId));
      },
      setStudentStatus: (id, status) => {
        commit(domainRepository.setStudentStatus(loaded.snapshot, id, status, actorId));
      },
      deleteStudent: (id) => {
        commit(domainRepository.deleteStudent(loaded.snapshot, id, actorId));
      },
      createNextCourse: (studentId, subjectId, targetHours) => {
        commit(domainRepository.createNextCourse(loaded.snapshot, studentId, subjectId, targetHours, actorId));
      },
      updatePlannedCourse: (courseId, targetHours) => {
        commit(domainRepository.updatePlannedCourse(loaded.snapshot, courseId, targetHours, actorId));
      },
      resolveExpiredCourse: (courseId, finalChargeSatang, reason) => {
        commit(domainRepository.resolveExpiredCourse(loaded.snapshot, courseId, finalChargeSatang, reason, actorId));
      },
      deleteCourse: (courseId) => {
        commit(domainRepository.deleteCourse(loaded.snapshot, courseId, actorId));
      },
      saveClass: (draft) => {
        const result = domainRepository.saveClass(loaded.snapshot, draft, actorId);
        commit(result.snapshot);
        return result.warnings;
      },
      copyPreviousWeek: (weekStart) => {
        const result = domainRepository.copyPreviousWeek(loaded.snapshot, weekStart, actorId);
        commit(result.snapshot);
        return result.warnings;
      },
      finalizeSession: (sessionId) => {
        const result = domainRepository.finalizeSession(loaded.snapshot, sessionId, actorId);
        commit(result.snapshot);
        return result.warnings;
      },
      createMakeup: (absenceRecordId, input) => {
        const result = domainRepository.createMakeup(loaded.snapshot, absenceRecordId, input, actorId);
        commit(result.snapshot);
        return result.warnings;
      },
      restoreStudent: (id) => {
        commit(domainRepository.restoreStudent(loaded.snapshot, id, actorId));
      },
      updateStudentCodeSettings: (settings) => {
        commit(domainRepository.updateStudentCodeSettings(loaded.snapshot, settings, actorId));
      },
      registerStaff: (input) => {
        const result = domainRepository.registerStaff(loaded.snapshot, input);
        commit(result.snapshot);
        return result.staffUser;
      },
      setAccountStatus: (staffUserId, status) => {
        commit(domainRepository.setAccountStatus(loaded.snapshot, staffUserId, status, actorId));
      },
      setStaffPermission: (staffUserId, code, granted) => {
        commit(domainRepository.setStaffPermission(loaded.snapshot, staffUserId, code, granted, actorId));
      },
      setTeacherType: (staffUserId, teacherType) => {
        commit(domainRepository.setTeacherType(loaded.snapshot, staffUserId, teacherType, actorId));
      },
      saveSubject: (input) => {
        commit(domainRepository.saveSubject(loaded.snapshot, input, actorId));
      },
      deactivateSubject: (subjectId) => {
        commit(domainRepository.deactivateSubject(loaded.snapshot, subjectId, actorId));
      },
      saveAttendanceStatus: (draft) => {
        commit(domainRepository.saveAttendanceStatus(loaded.snapshot, draft, actorId));
      },
      createPricingVersion: (draft) => {
        commit(domainRepository.createPricingVersion(loaded.snapshot, draft, actorId));
      },
      createCoursePricingOverride: (input) => {
        commit(domainRepository.createCoursePricingOverride(loaded.snapshot, input, actorId));
      },
      saveDiscount: (draft) => {
        commit(domainRepository.saveDiscount(loaded.snapshot, draft, actorId));
      },
      deactivateDiscount: (discountId) => {
        commit(domainRepository.deactivateDiscount(loaded.snapshot, discountId, actorId));
      },
      saveSystemConfiguration: (draft) => {
        commit(domainRepository.saveSystemConfiguration(loaded.snapshot, draft, actorId));
      },
      saveAdminSettings: (settings, draft) => {
        commit(domainRepository.saveAdminSettings(loaded.snapshot, settings, draft, actorId));
      },
      prepareReceipt: (action) => {
        domainRepository.prepareReceipt(loaded.snapshot, actorId, action);
      },
      createInvoice: (input) => {
        commit(domainRepository.createInvoice(loaded.snapshot, input, actorId));
      },
      recordPayment: (input) => {
        commit(domainRepository.recordPayment(loaded.snapshot, input, actorId));
      },
      issueReceipt: (paymentId) => {
        commit(domainRepository.issueReceipt(loaded.snapshot, paymentId, actorId));
      },
      cancelReceipt: (receiptId, reason) => {
        commit(domainRepository.cancelReceipt(loaded.snapshot, receiptId, reason, actorId));
      },
      replaceReceipt: (receiptId, reason) => {
        commit(domainRepository.replaceReceipt(loaded.snapshot, receiptId, reason, actorId));
      },
      resetDemoData: () => {
        setLoaded({ snapshot: domainRepository.reset(), warning: null, canPersist: true });
      },
      getStudent: (id) => selectStudent(loaded.snapshot, id),
    };
  }, [actorId, loaded]);

  return <DomainContext.Provider value={value}>{children}</DomainContext.Provider>;
}

export function useDomain(): DomainContextValue {
  const context = useContext(DomainContext);
  if (!context) throw new Error("useDomain must be used within StudentProvider");
  return context;
}

export function useStudents(): Pick<
  DomainContextValue,
  | "students"
  | "deletedStudents"
  | "addStudent"
  | "addExistingStudent"
  | "updateStudent"
  | "setStudentStatus"
  | "deleteStudent"
  | "restoreStudent"
  | "resetDemoData"
  | "getStudent"
> {
  const domain = useDomain();
  return {
    students: domain.students,
    deletedStudents: domain.deletedStudents,
    addStudent: domain.addStudent,
    addExistingStudent: domain.addExistingStudent,
    updateStudent: domain.updateStudent,
    setStudentStatus: domain.setStudentStatus,
    deleteStudent: domain.deleteStudent,
    restoreStudent: domain.restoreStudent,
    resetDemoData: domain.resetDemoData,
    getStudent: domain.getStudent,
  };
}
