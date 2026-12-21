import React from 'react';

interface VentureLedgerLogoProps {
  compact?: boolean;
  showSubtitle?: boolean;
}

export const VentureLedgerLogo: React.FC<VentureLedgerLogoProps> = ({
  compact = false,
  showSubtitle = true,
}) => {
  return (
    <div className="flex items-center gap-3 shrink-0">
      <svg
        width={compact ? 30 : 36}
        height={compact ? 30 : 36}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <path d="M12 20H32L55 64L45 82L12 20Z" fill="#38BDF8" />
        <path d="M45 82L55 64L78 20H92L55 88L45 82Z" fill="#2563EB" />
        <path d="M44 20H62L52 40L44 20Z" fill="#0284C7" />
      </svg>
      <div className="leading-tight">
        <div
          className={`font-bold tracking-tight text-white whitespace-nowrap ${
            compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
          }`}
        >
          VentureLedger ERP
        </div>
        {showSubtitle && (
          <div className="text-[11px] text-slate-400 font-medium whitespace-nowrap">
            by VentureAM Group
          </div>
        )}
      </div>
    </div>
  );
};
