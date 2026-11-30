import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useSession } from "../hooks/useSession";
import { domainRepository, type LoadedDomain } from "../services/domain/repository";
import { selectStudent, selectVisibleStudents } from "../services/domain/selectors";
import type { PermissionCode } from "../services/domain/access";
import type { AccountStatus, Student, StudentDraft, StudentStatus } from "../types";
import type { DomainSnapshot, StaffUserRecord } from "../types/domain";

interface DomainContextValue {
  snapshot: DomainSnapshot;
  persistenceWarning: string | null;
  students: Student[];
  addStudent: (draft: StudentDraft) => Student;
  updateStudent: (draft: StudentDraft) => void;
  setStudentStatus: (id: string, status: StudentStatus) => void;
  deleteStudent: (id: string) => void;
  registerStaff: (input: { name: string; email: string }) => StaffUserRecord;
  setAccountStatus: (staffUserId: string, status: AccountStatus) => void;
  setStaffPermission: (staffUserId: string, code: PermissionCode, granted: boolean) => void;
  prepareReceipt: (action: "issue" | "payment" | "cancel") => void;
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
      addStudent: (draft) => {
        const result = domainRepository.createStudent(loaded.snapshot, draft, actorId);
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
      prepareReceipt: (action) => {
        domainRepository.prepareReceipt(loaded.snapshot, actorId, action);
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
  "students" | "addStudent" | "updateStudent" | "setStudentStatus" | "deleteStudent" | "resetDemoData" | "getStudent"
> {
  const domain = useDomain();
  return {
    students: domain.students,
    addStudent: domain.addStudent,
    updateStudent: domain.updateStudent,
    setStudentStatus: domain.setStudentStatus,
    deleteStudent: domain.deleteStudent,
    resetDemoData: domain.resetDemoData,
    getStudent: domain.getStudent,
  };
}
