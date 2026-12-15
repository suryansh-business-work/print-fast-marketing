import { Box, Button, Divider, Drawer, IconButton, Link, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import UnarchiveOutlinedIcon from '@mui/icons-material/UnarchiveOutlined';
import MarkEmailUnreadOutlinedIcon from '@mui/icons-material/MarkEmailUnreadOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import StatusChip from '../../components/StatusChip';
import type { Submission, SubmissionStatus } from '../../types';
import { formatDateTime, humanizeKey } from '../../utils/format';
import { formLabel } from '../../utils/submissions';
import { brand } from '../../theme';

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Box sx={{ py: 1.25 }}>
      <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        {label}
      </Typography>
      <Typography component="div" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        {value || <Box component="span" sx={{ color: 'text.secondary' }}>—</Box>}
      </Typography>
    </Box>
  );
}

function linkify(value: string) {
  const v = value.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return <Link href={`mailto:${v}`}>{v}</Link>;
  if (/^\+?[\d\s().-]{7,}$/.test(v)) return <Link href={`tel:${v.replace(/[^\d+]/g, '')}`}>{v}</Link>;
  if (/^https?:\/\//i.test(v)) return <Link href={v} target="_blank" rel="noopener noreferrer">{v}</Link>;
  return value;
}

export default function SubmissionDrawer({
  submission,
  onClose,
  onStatus,
  onDelete,
}: {
  submission: Submission | null;
  onClose: () => void;
  onStatus: (s: Submission, status: SubmissionStatus) => void;
  onDelete: (s: Submission) => void;
}) {
  const s = submission;
  return (
    <Drawer anchor="right" open={!!s} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 } } } }}>
      {s && (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
          <Box sx={{ p: 2.5, display: 'flex', alignItems: 'flex-start', gap: 1, bgcolor: brand.navy, color: '#fff' }}>
            <Box sx={{ flex: 1 }}>
              <Typography variant="h6">{formLabel(s.form)} submission</Typography>
              <Typography variant="body2" sx={{ opacity: 0.75 }}>
                {formatDateTime(s.createdAt)}
              </Typography>
            </Box>
            <StatusChip status={s.status} />
            <IconButton onClick={onClose} sx={{ color: '#fff' }} aria-label="Close">
              <CloseIcon />
            </IconButton>
          </Box>
          <Box sx={{ flex: 1, overflowY: 'auto', px: 2.5, py: 1 }}>
            {Object.entries(s.fields || {}).map(([key, value]) => (
              <Box key={key}>
                <Row label={humanizeKey(key)} value={typeof value === 'string' ? linkify(value) : String(value ?? '')} />
                <Divider />
              </Box>
            ))}
            <Typography variant="subtitle2" sx={{ mt: 3, mb: 0.5, color: 'text.secondary' }}>
              Technical details
            </Typography>
            <Box sx={{ px: 2, borderRadius: 2.5, bgcolor: brand.ink50 }}>
              <Row label="Page URL" value={s.pageUrl ? linkify(s.pageUrl) : ''} />
              <Row label="Referrer" value={s.referrer ? linkify(s.referrer) : ''} />
              <Row label="IP address" value={s.ip} />
              <Row label="User agent" value={<Box component="span" sx={{ fontSize: 13 }}>{s.userAgent}</Box>} />
            </Box>
          </Box>
          <Divider />
          <Stack direction="row" spacing={1} sx={{ p: 2, flexWrap: 'wrap' }}>
            {s.status === 'archived' ? (
              <Button startIcon={<UnarchiveOutlinedIcon />} onClick={() => onStatus(s, 'read')} color="secondary" variant="outlined">
                Unarchive
              </Button>
            ) : (
              <Button startIcon={<ArchiveOutlinedIcon />} onClick={() => onStatus(s, 'archived')} color="secondary" variant="outlined">
                Archive
              </Button>
            )}
            {s.status !== 'new' && (
              <Button startIcon={<MarkEmailUnreadOutlinedIcon />} onClick={() => onStatus(s, 'new')} color="secondary">
                Mark unread
              </Button>
            )}
            <Box sx={{ flex: 1 }} />
            <Button startIcon={<DeleteOutlineIcon />} onClick={() => onDelete(s)} color="primary">
              Delete
            </Button>
          </Stack>
        </Box>
      )}
    </Drawer>
  );
}
