import { useErp } from '../context/ErpContext';
import { ROLE_LABELS } from '../shared/rbac';

export function useAuthRole() {
  const {
    userRole,
    isCompanyOwner,
    tenantOwnerUid,
    disabledMembership,
    can,
  } = useErp();

  return {
    userRole,
    roleLabel: ROLE_LABELS[userRole],
    isCompanyOwner,
    tenantOwnerUid,
    disabledMembership,
    can,
  };
}
