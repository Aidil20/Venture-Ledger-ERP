import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { OperationType, handleFirestoreError } from '../lib/firestore-errors';
import type { CompanySubscription, SubscriptionStatus } from '../shared/erp-types';
import { evaluateSubscriptionState } from '../shared/subscription';

export interface SubscriptionHookState {
  isProActive: boolean;
  isTrial: boolean;
  daysLeft: number;
  isExpiringSoon: boolean;
  status: SubscriptionStatus;
  expiresAtIso: string | null;
  lastOrderId: string;
  loading: boolean;
  missingField: boolean;
}

export function useSubscription(
  uid?: string | null,
  companyId?: string | null,
  options?: {
    isDemo?: boolean;
    fallbackSubscription?: CompanySubscription;
  },
): SubscriptionHookState {
  const isDemo = Boolean(options?.isDemo);
  const fallbackSub = options?.fallbackSubscription;

  const [state, setState] = useState<SubscriptionHookState>(() => {
    if (isDemo) {
      if (fallbackSub) {
        return {
          ...evaluateSubscriptionState(fallbackSub),
          loading: false,
          missingField: false,
        };
      }
      return {
        isProActive: true,
        isTrial: true,
        daysLeft: 14,
        isExpiringSoon: false,
        status: 'TRIAL',
        expiresAtIso: null,
        lastOrderId: '',
        loading: false,
        missingField: false,
      };
    }
    const evaluated = evaluateSubscriptionState(fallbackSub);
    return {
      ...evaluated,
      loading: Boolean(uid && companyId && !fallbackSub),
      missingField: false,
    };
  });

  useEffect(() => {
    if (isDemo) {
      if (fallbackSub) {
        setState({
          ...evaluateSubscriptionState(fallbackSub),
          loading: false,
          missingField: false,
        });
      } else {
        setState({
          isProActive: true,
          isTrial: true,
          daysLeft: 14,
          isExpiringSoon: false,
          status: 'TRIAL',
          expiresAtIso: null,
          lastOrderId: '',
          loading: false,
          missingField: false,
        });
      }
      return;
    }

    if (!uid || !companyId) {
      setState({
        isProActive: false,
        isTrial: false,
        daysLeft: 0,
        isExpiringSoon: false,
        status: 'EXPIRED',
        expiresAtIso: null,
        lastOrderId: '',
        loading: false,
        missingField: false,
      });
      return;
    }

    const path = `users/${uid}/companies/${companyId}`;
    const unsub = onSnapshot(
      doc(db, path),
      (snap) => {
        if (!snap.exists()) {
          setState((prev) => ({ ...prev, loading: false, missingField: false }));
          return;
        }
        const rawSub = snap.data()?.subscription as
          | {
              plan?: 'PRO';
              status?: SubscriptionStatus;
              expiresAt?: { toDate?: () => Date } | string;
              lastOrderId?: string;
            }
          | undefined;

        if (!rawSub) {
          if (fallbackSub?.status === 'ACTIVE' && fallbackSub.expiresAt) {
            setState({
              ...evaluateSubscriptionState(fallbackSub),
              loading: false,
              missingField: false,
            });
            return;
          }
          // Legacy entity before subscription field rollout -> signal server trial backfill
          setState({
            isProActive: true,
            isTrial: true,
            daysLeft: 14,
            isExpiringSoon: false,
            status: 'TRIAL',
            expiresAtIso: null,
            lastOrderId: '',
            loading: false,
            missingField: true,
          });
          return;
        }

        const expiresIso =
          rawSub.expiresAt && typeof (rawSub.expiresAt as { toDate?: () => Date }).toDate === 'function'
            ? (rawSub.expiresAt as { toDate: () => Date }).toDate().toISOString()
            : typeof rawSub.expiresAt === 'string'
            ? rawSub.expiresAt
            : '';

        const remoteEvaluated = evaluateSubscriptionState({
          plan: 'PRO',
          status: rawSub.status ?? 'EXPIRED',
          expiresAt: expiresIso,
          lastOrderId: rawSub.lastOrderId ?? '',
        });

        const fallbackMs = fallbackSub?.expiresAt ? new Date(fallbackSub.expiresAt).getTime() : 0;
        const remoteMs = remoteEvaluated.expiresAtIso
          ? new Date(remoteEvaluated.expiresAtIso).getTime()
          : 0;
        if (
          fallbackSub?.status === 'ACTIVE' &&
          Boolean(fallbackSub.lastOrderId) &&
          fallbackMs > remoteMs
        ) {
          setState({
            ...evaluateSubscriptionState(fallbackSub),
            loading: false,
            missingField: false,
          });
          return;
        }

        setState({
          ...remoteEvaluated,
          loading: false,
          missingField: false,
        });
      },
      (err) => {
        console.error('useSubscription snapshot error:', err);
        setState((prev) => ({ ...prev, loading: false }));
        if (String(err?.message ?? '').toLowerCase().includes('permission')) {
          try {
            handleFirestoreError(err, OperationType.GET, path);
          } catch {
            // logged cleanly via handleFirestoreError
          }
        }
      },
    );

    return () => unsub();
  }, [isDemo, uid, companyId, fallbackSub]);

  return state;
}
