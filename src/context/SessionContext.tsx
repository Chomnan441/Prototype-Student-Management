import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { DEMO_SWITCH_IDS } from "../data/staffUsers";
import { domainRepository } from "../services/domain/repository";
import { subscribeDomainChanges } from "../services/domain/events";
import { sessionRepository } from "../services/sessionRepository";
import type { StaffUser } from "../types";

interface SessionContextValue {
  user: StaffUser | null;
  signIn: (userId: string) => void;
  signOut: () => void;
  /** Development-only switch between the seeded admin and the seeded staff account. */
  switchDemoAccount: (userId: string) => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function accountFor(userId: string | null): StaffUser | null {
  if (!userId) return null;
  const loaded = domainRepository.load();
  const account = loaded.snapshot.staffUsers.find((staff) => staff.id === userId && staff.deletedAt === null);
  if (!account) return null;
  return {
    id: account.id,
    name: account.name,
    role: account.role,
    email: account.email,
    accountStatus: account.accountStatus,
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>(() => sessionRepository.readUserId());
  const [directoryVersion, setDirectoryVersion] = useState(0);

  useEffect(() => subscribeDomainChanges(() => setDirectoryVersion((version) => version + 1)), []);

  const user = directoryVersion >= 0 ? accountFor(userId) : null;

  const value = useMemo<SessionContextValue>(() => {
    return {
      user,
      signIn: (nextUserId: string) => {
        if (!accountFor(nextUserId)) return;
        sessionRepository.writeUserId(nextUserId);
        setUserId(nextUserId);
      },
      signOut: () => {
        sessionRepository.writeUserId(null);
        setUserId(null);
      },
      switchDemoAccount: (nextUserId: string) => {
        if (!DEMO_SWITCH_IDS.includes(nextUserId as (typeof DEMO_SWITCH_IDS)[number])) return;
        const account = accountFor(nextUserId);
        if (!account || account.accountStatus !== "active") return;
        sessionRepository.writeUserId(nextUserId);
        setUserId(nextUserId);
      },
    };
  }, [user]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used within SessionProvider");
  return context;
}
