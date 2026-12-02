import React from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';

interface MetricCardProps {
  title: string;
  value: React.ReactNode;
  subtitle?: string;
  icon?: React.ReactNode;
  trend?: {
    value: number;
    label: string;
    isPositive?: boolean;
  };
  variant?: 'brand' | 'green' | 'orange' | 'danger' | 'info' | 'blue' | 'cyan' | 'purple' | 'red';
  loading?: boolean;
  className?: string;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  subtitle,
  icon,
  trend,
  variant = 'brand',
  loading = false,
  className = '',
}) => {
  const iconBgClasses: Record<string, string> = {
    brand: 'bg-[#FFF1F2] dark:bg-red-950/40 text-[#E31B23] border border-[#FECDD3] dark:border-red-900/40',
    red: 'bg-[#FFF1F2] dark:bg-red-950/40 text-[#E31B23] border border-[#FECDD3] dark:border-red-900/40',
    green: 'bg-[#ECFDF5] dark:bg-emerald-950/40 text-[#059669] border border-emerald-200/60 dark:border-emerald-900/40',
    orange: 'bg-[#FFFBEB] dark:bg-amber-950/40 text-[#D97706] border border-amber-200/60 dark:border-amber-900/40',
    danger: 'bg-[#FFF1F2] dark:bg-red-950/40 text-[#DC2626] border border-[#FECDD3] dark:border-red-900/40',
    info: 'bg-sky-50 dark:bg-sky-950/40 text-[#0284C7] dark:text-sky-400 border border-sky-200/70 dark:border-sky-900/40',
    blue: 'bg-sky-50 dark:bg-sky-950/40 text-[#0284C7] dark:text-sky-400 border border-sky-200/70 dark:border-sky-900/40',
    cyan: 'bg-[#ECFEFF] dark:bg-cyan-950/40 text-[#0891B2] border border-cyan-200/60 dark:border-cyan-900/40',
    purple: 'bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-400 border border-teal-200/70 dark:border-teal-900/40',
  };

  return (
    <div className={`saas-card bg-white dark:bg-[#171717] border border-[#E5E7EB] dark:border-[#2A2A2A] rounded-2xl p-5 relative flex flex-col justify-between transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 min-h-[110px] ${className}`}>
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-[#525252] dark:text-[#A3A3A3]">{title}</p>
          {loading ? (
            <div className="h-8 w-24 skeleton-shimmer rounded-lg mt-1.5" />
          ) : (
            <div className="text-2xl sm:text-3xl font-black text-[#111111] dark:text-white mt-1 tracking-tight">{value}</div>
          )}
        </div>

        {icon && (
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-2xs ${iconBgClasses[variant] || iconBgClasses.brand}`}>
            {icon}
          </div>
        )}
      </div>

      {(subtitle || trend) && (
        <div className="flex items-center justify-between text-xs pt-2.5 border-t border-[#F1F5F9] dark:border-[#262626]">
          {loading ? (
            <div className="h-3.5 w-28 skeleton-shimmer rounded" />
          ) : (
            <>
              {subtitle && <span className="font-semibold text-[#737373] dark:text-[#737373]">{subtitle}</span>}
              {trend && (
                <span
                  className={`inline-flex items-center gap-1 font-bold px-2.5 py-0.5 rounded-full text-xs ${
                    trend.isPositive
                      ? 'bg-[#ECFDF5] text-[#059669] border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-900'
                      : 'bg-[#FFF1F2] text-[#DC2626] border border-[#FECDD3] dark:bg-red-950/40 dark:text-red-400 dark:border-red-900'
                  }`}
                >
                  {trend.isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  <span>{trend.value}% {trend.label}</span>
                </span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
