import { useCallback, useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  ListItemIcon,
  Menu,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ForwardToInboxOutlinedIcon from '@mui/icons-material/ForwardToInboxOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import WorkspacePremiumOutlinedIcon from '@mui/icons-material/WorkspacePremiumOutlined';
import FormTextField from '../../components/FormTextField';
import StatusChip from '../../components/StatusChip';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { ALL_PERMISSIONS, type AdminUser, type Permission } from '../../types';
import { timeAgo } from '../../utils/format';
import { applyServerErrors, FORM_MODES } from '../../utils/forms';
import { brand } from '../../theme';
import PermissionPicker, { PERMISSION_LABELS } from './PermissionPicker';

interface InviteValues {
  email: string;
  name: string;
  permissions: Permission[];
}

const permissionsRule = yup
  .array(yup.mixed<Permission>().oneOf(ALL_PERMISSIONS).defined())
  .defined()
  .min(1, 'Pick at least one permission');

const inviteSchema: yup.ObjectSchema<InviteValues> = yup.object({
  email: yup.string().trim().required('Email is required').email('Enter a valid email address'),
  name: yup.string().trim().defined().max(80, 'Keep it under 80 characters'),
  permissions: permissionsRule,
});

interface EditValues {
  name: string;
  permissions: Permission[];
}
const editSchema: yup.ObjectSchema<EditValues> = yup.object({
  name: yup.string().trim().required('Name is required').max(80, 'Keep it under 80 characters'),
  permissions: permissionsRule,
});

function InviteDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const notify = useNotify();
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<InviteValues>({
    ...FORM_MODES,
    resolver: yupResolver(inviteSchema),
    defaultValues: { email: '', name: '', permissions: ['blogs'] },
  });

  useEffect(() => {
    if (open) {
      reset({ email: '', name: '', permissions: ['blogs'] });
      setError(null);
    }
  }, [open, reset]);

  const onSubmit = async (v: InviteValues) => {
    setError(null);
    try {
      await api.post('/admins/invite', { email: v.email.trim(), name: v.name.trim() || undefined, permissions: v.permissions });
      notify(`Invitation sent to ${v.email.trim()}`);
      onDone();
      onClose();
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['email', 'name', 'permissions'])) setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={open} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth>
      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle>Invite an admin</DialogTitle>
        <DialogContent>
          <Stack spacing={2.25} sx={{ pt: 1 }}>
            <Typography color="text.secondary">They will get an email with a link to set their name and password.</Typography>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField control={control} name="email" label="Email" type="email" autoFocus />
            <FormTextField control={control} name="name" label="Name (optional)" />
            <Controller
              control={control}
              name="permissions"
              render={({ field, fieldState }) => <PermissionPicker value={field.value} onChange={field.onChange} error={fieldState.error?.message} />}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button color="inherit" onClick={onClose} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            Send invite
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function EditDialog({ admin, onClose, onDone }: { admin: AdminUser | null; onClose: () => void; onDone: () => void }) {
  const notify = useNotify();
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<EditValues>({
    ...FORM_MODES,
    resolver: yupResolver(editSchema),
    defaultValues: { name: '', permissions: [] },
  });

  useEffect(() => {
    if (admin) {
      reset({ name: admin.name, permissions: admin.permissions });
      setError(null);
    }
  }, [admin, reset]);

  const onSubmit = async (v: EditValues) => {
    if (!admin) return;
    setError(null);
    try {
      await api.patch(`/admins/${admin.id}`, { name: v.name.trim(), permissions: v.permissions });
      notify('Admin updated');
      onDone();
      onClose();
    } catch (err) {
      if (!applyServerErrors(err, setFieldError, ['name', 'permissions'])) setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={!!admin} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth>
      <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
        <DialogTitle>Edit {admin?.email}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.25} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <FormTextField control={control} name="name" label="Name" />
            <Controller
              control={control}
              name="permissions"
              render={({ field, fieldState }) => <PermissionPicker value={field.value} onChange={field.onChange} error={fieldState.error?.message} />}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button color="inherit" onClick={onClose} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            Save
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export default function AdminsTab() {
  const notify = useNotify();
  const { user: me } = useAuth();
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; admin: AdminUser } | null>(null);
  const [toDelete, setToDelete] = useState<AdminUser | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { items } = await api.get<{ items: AdminUser[] }>('/admins');
      setAdmins(items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = async (a: AdminUser, status: 'active' | 'disabled') => {
    setMenu(null);
    try {
      await api.patch(`/admins/${a.id}`, { status });
      notify(status === 'disabled' ? `${a.email} disabled` : `${a.email} enabled`);
      void load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const resend = async (a: AdminUser) => {
    setMenu(null);
    try {
      await api.post(`/admins/${a.id}/resend-invite`);
      notify(`Invite re-sent to ${a.email}`);
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    try {
      await api.del(`/admins/${toDelete.id}`);
      notify('Admin removed');
      setToDelete(null);
      void load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const menuAdmin = menu?.admin;

  return (
    <Card>
      <Box sx={{ p: 2.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h6">Admin users</Typography>
          <Typography variant="body2" color="text.secondary">
            People who can sign in to this portal, and what they can manage.
          </Typography>
        </Box>
        <Button variant="contained" startIcon={<PersonAddAltOutlinedIcon />} onClick={() => setInviteOpen(true)}>
          Invite admin
        </Button>
      </Box>
      {loading && <LinearProgress sx={{ borderRadius: 0, height: 3 }} />}
      {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
      <TableContainer tabIndex={0} role="region" aria-label="Admin users">
        <Table sx={{ minWidth: 820 }}>
          <TableHead>
            <TableRow>
              <TableCell>Admin</TableCell>
              <TableCell>Role</TableCell>
              <TableCell>Permissions</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Last login</TableCell>
              <TableCell align="right" />
            </TableRow>
          </TableHead>
          <TableBody>
            {admins.map((a) => {
              const isOwner = a.role === 'owner';
              const isMe = a.id === me?.id;
              const perms = isOwner ? ALL_PERMISSIONS : a.permissions;
              return (
                <TableRow key={a.id} hover>
                  <TableCell>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                      <Avatar sx={{ width: 36, height: 36, bgcolor: isOwner ? brand.redDark : brand.navy, color: '#fff', fontSize: 14, fontWeight: 700 }}>
                        {(a.name || a.email).slice(0, 1).toUpperCase()}
                      </Avatar>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography component="div" sx={{ fontWeight: 600 }} noWrap>
                          {a.name || '—'} {isMe && <Chip label="You" size="small" sx={{ ml: 0.5, height: 20 }} />}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" noWrap>
                          {a.email}
                        </Typography>
                      </Box>
                    </Box>
                  </TableCell>
                  <TableCell>
                    {isOwner ? (
                      <Chip icon={<WorkspacePremiumOutlinedIcon />} label="Owner" size="small" color="primary" variant="outlined" />
                    ) : (
                      <Chip label="Admin" size="small" variant="outlined" />
                    )}
                  </TableCell>
                  <TableCell sx={{ maxWidth: 320 }}>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                      {perms.length === ALL_PERMISSIONS.length ? (
                        <Chip label="All access" size="small" color="secondary" />
                      ) : perms.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                          None
                        </Typography>
                      ) : (
                        perms.map((p) => <Chip key={p} label={PERMISSION_LABELS[p]?.label ?? p} size="small" />)
                      )}
                    </Box>
                  </TableCell>
                  <TableCell>
                    <StatusChip status={a.status} />
                    {a.status === 'invited' && a.invitedBy && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        by {a.invitedBy}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{a.lastLoginAt ? timeAgo(a.lastLoginAt) : 'Never'}</TableCell>
                  <TableCell align="right">
                    {isOwner ? (
                      <Tooltip title="The owner account cannot be changed here">
                        <Typography variant="caption" color="text.secondary">
                          Read-only
                        </Typography>
                      </Tooltip>
                    ) : (
                      <IconButton size="small" onClick={(e) => setMenu({ anchor: e.currentTarget, admin: a })} aria-label={`Actions for ${a.name || a.email}`}>
                        <MoreVertIcon fontSize="small" />
                      </IconButton>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <Menu anchorEl={menu?.anchor} open={!!menu} onClose={() => setMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <MenuItem
          onClick={() => {
            setEditing(menuAdmin ?? null);
            setMenu(null);
          }}
        >
          <ListItemIcon>
            <TuneOutlinedIcon fontSize="small" />
          </ListItemIcon>
          Edit name & permissions
        </MenuItem>
        {menuAdmin?.status === 'invited' && (
          <MenuItem onClick={() => menuAdmin && resend(menuAdmin)}>
            <ListItemIcon>
              <ForwardToInboxOutlinedIcon fontSize="small" />
            </ListItemIcon>
            Resend invite
          </MenuItem>
        )}
        {menuAdmin?.status === 'disabled' ? (
          <MenuItem onClick={() => menuAdmin && setStatus(menuAdmin, 'active')}>
            <ListItemIcon>
              <CheckCircleOutlineIcon fontSize="small" />
            </ListItemIcon>
            Enable
          </MenuItem>
        ) : (
          menuAdmin?.id !== me?.id && (
            <MenuItem onClick={() => menuAdmin && setStatus(menuAdmin, 'disabled')}>
              <ListItemIcon>
                <BlockOutlinedIcon fontSize="small" />
              </ListItemIcon>
              Disable
            </MenuItem>
          )
        )}
        {menuAdmin?.id !== me?.id && (
          <MenuItem
            onClick={() => {
              setToDelete(menuAdmin ?? null);
              setMenu(null);
            }}
            sx={{ color: 'primary.main' }}
          >
            <ListItemIcon>
              <DeleteOutlineIcon fontSize="small" color="primary" />
            </ListItemIcon>
            Delete
          </MenuItem>
        )}
      </Menu>

      <InviteDialog open={inviteOpen} onClose={() => setInviteOpen(false)} onDone={load} />
      <EditDialog admin={editing} onClose={() => setEditing(null)} onDone={load} />
      <ConfirmDialog
        open={!!toDelete}
        title="Delete admin?"
        message={
          <>
            <strong>{toDelete?.email}</strong> will lose access immediately. This cannot be undone.
          </>
        }
        confirmLabel="Delete"
        onClose={() => setToDelete(null)}
        onConfirm={remove}
      />
    </Card>
  );
}
