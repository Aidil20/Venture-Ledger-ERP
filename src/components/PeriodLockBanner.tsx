import React from 'react';
import { Lock } from 'lucide-react';
import type { LockedPeriodRecord } from '../shared/erp-types';
import { PERIOD_LOCK_ERROR_MESSAGE } from '../shared/period-lock';

interface PeriodLockBannerProps {
  lockedPeriod: LockedPeriodRecord | null;
  className?: string;
}

export const PeriodLockBanner: React.FC<PeriodLockBannerProps> = ({
  lockedPeriod,
  className = '',
}) => {
  if (!lockedPeriod) return null;
  return (
    <div
      role="alert"
      className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-md border border-amber-300 bg-amber-50 text-amber-950 text-xs ${className}`}
    >
      <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
      <div className="min-w-0 leading-relaxed">
        <span className="font-semibold">{PERIOD_LOCK_ERROR_MESSAGE}</span>{' '}
        <span className="text-amber-800">
          (Terkunci: <strong className="font-mono">{lockedPeriod.label}</strong>
          {lockedPeriod.reason ? ` · ${lockedPeriod.reason}` : ''})
        </span>
      </div>
    </div>
  );
};
