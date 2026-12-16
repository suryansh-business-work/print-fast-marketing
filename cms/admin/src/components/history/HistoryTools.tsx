import { useRef, useState } from 'react';
import { Alert, Button, Divider, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from '@mui/material';
import HistoryIcon from '@mui/icons-material/History';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import { api, errorMessage } from '../../api/client';
import { useNotify } from '../Notify';
import ConfirmDialog from '../ConfirmDialog';
import { useFeature } from '../../features/FeaturesContext';
import RevisionsDrawer from './RevisionsDrawer';

// Header buttons for an editor: "History" (version drawer) and, for pages,
// a menu with JSON export / import. Used by the legacy and live page editors
// and the post editor.

export interface HistoryToolsProps {
  entity: 'page' | 'post';
  /** Saved document id; nothing renders for an unsaved document. */
  id: string | null | undefined;
  dirty?: boolean;
  /** Bump after each save so an open drawer refreshes. */
  refreshKey?: unknown;
  /** A restore or JSON import replaced the document on the server. */
  onReplaced: (doc: unknown) => void;
}

export default function HistoryTools({ entity, id, dirty, refreshKey, onReplaced }: HistoryToolsProps) {
  const notify = useNotify();
  const historyOn = useFeature(entity === 'page' ? 'pages.revisions' : 'blog.posts.revisions');
  const jsonFeature = useFeature('pages.importExport');
  const jsonOn = jsonFeature && entity === 'page';
  const [open, setOpen] = useState(false);
  const [menuEl, setMenuEl] = useState<HTMLElement | null>(null);
  const [pending, setPending] = useState<{ name: string; data: unknown } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!id || (!historyOn && !jsonOn)) return null;

  const exportJson = async () => {
    setMenuEl(null);
    try {
      await api.download(`/pages/${id}/export`, undefined, 'page.json');
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as unknown;
      setPending({ name: file.name, data });
    } catch {
      notify('That file is not valid JSON', 'error');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const importJson = async () => {
    if (!pending) return;
    try {
      const res = await api.post<{ page: unknown }>('/pages/import-json', { data: pending.data, targetId: id }, { 'X-PF-Editor': 'json-import' });
      notify('Page content replaced from the JSON file');
      setPending(null);
      onReplaced(res.page);
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  return (
    <>
      {historyOn && (
        <Tooltip title="Saved versions, who changed what, and restore">
          <Button color="secondary" variant="outlined" startIcon={<HistoryIcon />} onClick={() => setOpen(true)}>
            History
          </Button>
        </Tooltip>
      )}
      {jsonOn && (
        <>
          <Button color="secondary" variant="outlined" onClick={(e) => setMenuEl(e.currentTarget)} aria-label="More page actions" aria-haspopup="menu" aria-expanded={!!menuEl} sx={{ minWidth: 0, px: 1.25 }}>
            <MoreVertIcon />
          </Button>
          <Menu anchorEl={menuEl} open={!!menuEl} onClose={() => setMenuEl(null)}>
            <MenuItem onClick={exportJson}>
              <ListItemIcon>
                <FileDownloadOutlinedIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText primary="Export as JSON" secondary="Title, SEO and all sections" />
            </MenuItem>
            <Divider />
            <MenuItem
              onClick={() => {
                setMenuEl(null);
                fileRef.current?.click();
              }}
            >
              <ListItemIcon>
                <FileUploadOutlinedIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText primary="Import JSON into this page" secondary="Replaces the content, keeps the address" />
            </MenuItem>
          </Menu>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void pickFile(e.target.files?.[0])} aria-label="JSON file to import" />
        </>
      )}

      {historyOn && <RevisionsDrawer open={open} onClose={() => setOpen(false)} entity={entity} id={id} onRestored={onReplaced} refreshKey={refreshKey} dirty={dirty} />}

      <ConfirmDialog
        open={!!pending}
        title="Replace this page's content?"
        confirmLabel="Import"
        danger={false}
        message={
          <>
            The title, SEO and sections from <strong>{pending?.name}</strong> replace the current content. The page keeps its address and published status,
            and the current version stays in History.
            {dirty && (
              <Alert severity="warning" sx={{ mt: 2 }}>
                Unsaved changes in the editor will be lost.
              </Alert>
            )}
          </>
        }
        onClose={() => setPending(null)}
        onConfirm={importJson}
      />
    </>
  );
}
