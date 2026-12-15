import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Skeleton,
} from '@mui/material';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';
import PhotoLibraryOutlinedIcon from '@mui/icons-material/PhotoLibraryOutlined';
import CreateNewFolderOutlinedIcon from '@mui/icons-material/CreateNewFolderOutlined';
import { api, errorMessage } from '../../api/client';
import type { MediaFolder } from '../../types';
import { flattenTree, withDescendants } from './mediaUtils';
import NameDialog from './NameDialog';

export interface FolderPickerDialogProps {
  open: boolean;
  mode: 'move' | 'copy';
  /** What is being moved/copied, e.g. "3 files and 1 folder". */
  what: string;
  /** Folders being moved/copied: they and their descendants cannot be the target. */
  sourceFolderIds: string[];
  /** Folder the items are in now (null = root). */
  currentFolderId: string | null;
  onClose: () => void;
  onConfirm: (targetFolderId: string | null) => Promise<unknown> | unknown;
}

const ROOT = '__root__';
/** Pass as currentFolderId when the items come from search results across folders. */
export const SEARCH_RESULTS = '__search__';

export default function FolderPickerDialog({ open, mode, what, sourceFolderIds, currentFolderId, onClose, onConfirm }: FolderPickerDialogProps) {
  const [folders, setFolders] = useState<MediaFolder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<string>(ROOT);
  const [busy, setBusy] = useState(false);
  const [newOpen, setNewOpen] = useState(false);

  const load = async (select?: string) => {
    setError(null);
    try {
      const res = await api.get<{ items: MediaFolder[] }>('/media/folders');
      setFolders(res.items);
      if (select) setTarget(select);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  useEffect(() => {
    if (!open) return;
    setFolders(null);
    setTarget(currentFolderId && currentFolderId !== SEARCH_RESULTS ? currentFolderId : ROOT);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const nodes = useMemo(() => flattenTree(folders ?? []), [folders]);
  const blocked = useMemo(() => withDescendants(folders ?? [], sourceFolderIds), [folders, sourceFolderIds]);
  const targetId = target === ROOT ? null : target;
  const sameFolder = mode === 'move' && targetId === currentFolderId;
  const verb = mode === 'move' ? 'Move' : 'Copy';

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm(targetId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="folder-picker-title">
        <DialogTitle id="folder-picker-title">
          {verb} {what} to…
        </DialogTitle>
        <DialogContent dividers sx={{ p: 1, minHeight: 260 }}>
          {error && <Alert severity="error" sx={{ m: 1 }}>{error}</Alert>}
          {!folders && !error && (
            <Box sx={{ p: 1 }}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} height={44} />
              ))}
            </Box>
          )}
          {folders && (
            <List aria-label="Destination folder" role="listbox" dense>
              <ListItemButton role="option" aria-selected={target === ROOT} selected={target === ROOT} onClick={() => setTarget(ROOT)} sx={{ borderRadius: 2 }}>
                <ListItemIcon sx={{ minWidth: 36 }}>
                  <PhotoLibraryOutlinedIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText primary="Media library" secondary={currentFolderId === null ? 'Current folder' : 'Top level'} slotProps={{ primary: { sx: { fontWeight: 600 } } }} />
              </ListItemButton>
              {nodes.map((n) => {
                const disabled = blocked.has(n.id);
                return (
                  <ListItemButton
                    key={n.id}
                    role="option"
                    aria-selected={target === n.id}
                    aria-label={`${n.path}${disabled ? ` (cannot ${mode} into itself)` : ''}`}
                    selected={target === n.id}
                    disabled={disabled}
                    onClick={() => setTarget(n.id)}
                    sx={{ borderRadius: 2, pl: 2 + (n.depth + 1) * 2 }}
                  >
                    <ListItemIcon sx={{ minWidth: 36 }}>
                      <FolderOutlinedIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary={n.name} secondary={n.id === currentFolderId ? 'Current folder' : disabled ? 'Being moved' : undefined} />
                  </ListItemButton>
                );
              })}
            </List>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2, flexWrap: 'wrap', gap: 1 }}>
          <Button startIcon={<CreateNewFolderOutlinedIcon />} onClick={() => setNewOpen(true)} disabled={!folders || busy} sx={{ mr: 'auto' }}>
            New folder here
          </Button>
          <Button color="inherit" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={confirm}
            disabled={busy || !folders || sameFolder}
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {verb} here
          </Button>
        </DialogActions>
      </Dialog>
      <NameDialog
        open={newOpen}
        title="New folder"
        label="Folder name"
        submitLabel="Create folder"
        onClose={() => setNewOpen(false)}
        onSubmit={async (name) => {
          const { folder } = await api.post<{ folder: MediaFolder }>('/media/folders', { name, parentId: targetId });
          setNewOpen(false);
          await load(folder.id);
        }}
      />
    </>
  );
}
