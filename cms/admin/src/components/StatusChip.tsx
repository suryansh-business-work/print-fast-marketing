import { Chip, type ChipProps } from '@mui/material';

const MAP: Record<string, { label: string; color: ChipProps['color'] }> = {
  published: { label: 'Published', color: 'success' },
  draft: { label: 'Draft', color: 'default' },
  scheduled: { label: 'Scheduled', color: 'info' },
  new: { label: 'New', color: 'primary' },
  read: { label: 'Read', color: 'default' },
  archived: { label: 'Archived', color: 'secondary' },
  active: { label: 'Active', color: 'success' },
  invited: { label: 'Invited', color: 'warning' },
  disabled: { label: 'Disabled', color: 'default' },
};

export default function StatusChip({ status, size = 'small' }: { status: string; size?: ChipProps['size'] }) {
  const entry = MAP[status] ?? { label: status, color: 'default' as const };
  return <Chip size={size} label={entry.label} color={entry.color} variant={entry.color === 'default' ? 'outlined' : 'filled'} />;
}
