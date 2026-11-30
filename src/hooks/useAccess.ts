import { can, type PermissionCode } from "../services/domain/access";
import { useDomain } from "./useDomain";
import { useSession } from "./useSession";

export function useAccess() {
  const { user } = useSession();
  const { snapshot } = useDomain();

  return {
    can: (code: PermissionCode) => (user ? can(snapshot, user.id, code) : false),
  };
}
