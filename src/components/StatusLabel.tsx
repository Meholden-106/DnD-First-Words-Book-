import { CheckCircle2, CircleDashed, Clock, Upload } from 'lucide-react';
import { AssetStatus } from '../types/book';

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  uploaded: 'Uploaded',
  approved: 'Approved',
};

interface StatusLabelProps {
  status: AssetStatus;
  className?: string;
}

export function StatusLabel({ status, className = '' }: StatusLabelProps) {
  const config: Record<AssetStatus, { color: string; Icon: typeof CircleDashed }> = {
    not_started: {
      color: 'text-[#6B706B]',
      Icon: CircleDashed,
    },
    in_progress: {
      color: 'text-[#9A6B16]',
      Icon: Clock,
    },
    uploaded: {
      color: 'text-[#245C45]',
      Icon: Upload,
    },
    approved: {
      color: 'text-[#1B3B2B] font-semibold',
      Icon: CheckCircle2,
    },
  };

  const { color, Icon } = config[status];

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${color} ${className}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{ASSET_STATUS_LABELS[status]}</span>
    </span>
  );
}
