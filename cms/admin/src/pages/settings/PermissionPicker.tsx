import { Box, Checkbox, Divider, FormControlLabel, FormHelperText, Typography } from '@mui/material';
import { ALL_PERMISSIONS, type Permission } from '../../types';

export const PERMISSION_LABELS: Record<Permission, { label: string; help: string }> = {
  blogs: { label: 'Blog management', help: 'Write, publish, import and export posts; manage categories and tags; upload media' },
  pages: { label: 'Website pages', help: 'Create and edit pages built from sections' },
  forms: { label: 'Form submissions', help: 'View, export and manage enquiries' },
  settings: { label: 'Settings', help: 'General, SMTP and server settings' },
  admins: { label: 'Admin users', help: 'Invite, edit and remove admins' },
};

export default function PermissionPicker({
  value,
  onChange,
  error,
}: {
  value: Permission[];
  onChange: (next: Permission[]) => void;
  error?: string;
}) {
  const all = ALL_PERMISSIONS.every((p) => value.includes(p));
  const some = value.length > 0 && !all;
  const toggle = (p: Permission) => onChange(value.includes(p) ? value.filter((x) => x !== p) : ALL_PERMISSIONS.filter((x) => x === p || value.includes(x)));

  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
        Permissions
      </Typography>
      <Box sx={{ border: 1, borderColor: error ? 'error.main' : 'divider', borderRadius: 2.5, px: 1.5, py: 0.5 }}>
        <FormControlLabel
          control={<Checkbox checked={all} indeterminate={some} onChange={() => onChange(all ? [] : [...ALL_PERMISSIONS])} />}
          label={<Typography sx={{ fontWeight: 700 }}>All access</Typography>}
        />
        <Divider />
        {ALL_PERMISSIONS.map((p) => (
          <FormControlLabel
            key={p}
            sx={{ display: 'flex', alignItems: 'flex-start', my: 0.5, ml: 1 }}
            control={<Checkbox checked={value.includes(p)} onChange={() => toggle(p)} sx={{ pt: 0.5 }} />}
            label={
              <Box>
                <Typography sx={{ fontWeight: 600 }}>{PERMISSION_LABELS[p].label}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {PERMISSION_LABELS[p].help}
                </Typography>
              </Box>
            }
          />
        ))}
      </Box>
      {error && <FormHelperText error>{error}</FormHelperText>}
    </Box>
  );
}
