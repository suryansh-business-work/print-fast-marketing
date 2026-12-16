import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import HistoryIcon from '@mui/icons-material/History';
import RestoreIcon from '@mui/icons-material/Restore';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlineOutlined';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import { api, errorMessage } from '../../api/client';
import { useNotify } from '../Notify';
import ConfirmDialog from '../ConfirmDialog';
import { formatDateTime, timeAgo } from '../../utils/format';
import { brand } from '../../theme';

// Version history of a page or blog post: the newest 20 saves, who made each
// one and how (signed in, an AI app over MCP, an API token, OpenAI), with
// preview, per-section live view (pages) and restore. Server: lib/revisions.ts.

export interface RevisionMeta {
  id: string;
  version: number;
  action: string;
  title: string;
  status: string;
  summary: string;
  changedSections: string[];
  by: { id: string | null; name: string; email: string };
  via: 'admin' | 'mcp' | 'api' | 'system';
  client: string;
  editor: string;
  createdAt: string;
}

interface SnapshotSection {
  id: string;
  type: string;
  hidden?: boolean;
  heading?: string;
  label?: string;
  locked?: boolean;
}

interface RevisionFull extends RevisionMeta {
  snapshot: Record<string, unknown> & { sections?: SnapshotSection[] };
}

const EDITOR_LABEL: Record<string, string> = {
  legacy: 'Legacy editor',
  live: 'Live editor',
  ai: 'OpenAI',
  import: 'Imported from website',
  'json-import': 'JSON import',
  restore: 'Restore',
  'post-editor': 'Post editor',
};

const ACTION_LABEL: Record<string, string> = {
  created: 'Created',
  updated: 'Updated',
  published: 'Published',
  unpublished: 'Unpublished',
  restored: 'Restored',
  imported: 'Imported',
  ai: 'Edited with AI',
};

/** "Claude via MCP", "Signed in", ... with an icon, for one revision. */
export function SourceChip({ r }: { r: Pick<RevisionMeta, 'via' | 'client' | 'editor'> }) {
  if (r.via === 'mcp') {
    return <Chip size="small" icon={<SmartToyOutlinedIcon />} label={`MCP${r.client ? ` · ${r.client}` : ''}`} sx={{ bgcolor: '#ede9fe', color: '#5b21b6', '& .MuiChip-icon': { color: '#5b21b6' } }} />;
  }
  if (r.via === 'api') return <Chip size="small" icon={<KeyOutlinedIcon />} label={`API token${r.client ? ` · ${r.client}` : ''}`} sx={{ bgcolor: '#fef3c7', color: '#92400e', '& .MuiChip-icon': { color: '#92400e' } }} />;
  if (r.editor === 'ai') return <Chip size="small" icon={<AutoAwesomeOutlinedIcon />} label="User · OpenAI" sx={{ bgcolor: '#dcfce7', color: '#166534', '& .MuiChip-icon': { color: '#166534' } }} />;
  if (r.via === 'system') return <Chip size="small" label="System" />;
  return <Chip size="small" icon={<PersonOutlineIcon />} label={`User${r.editor && EDITOR_LABEL[r.editor] ? ` · ${EDITOR_LABEL[r.editor]}` : ''}`} sx={{ bgcolor: brand.ink100, color: brand.navy, '& .MuiChip-icon': { color: brand.navy } }} />;
}

const initials = (name: string, email: string) => (name || email || '?').split(/\s+|@/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join('');

export interface RevisionsDrawerProps {
  open: boolean;
  onClose: () => void;
  entity: 'page' | 'post';
  id: string;
  /** Called with the restored document after a successful restore. */
  onRestored: (doc: unknown) => void;
  /** Bumped by the editor after each save, to refresh the list. */
  refreshKey?: unknown;
  /** True when the editor has unsaved changes: restoring would discard them. */
  dirty?: boolean;
}

export default function RevisionsDrawer({ open, onClose, entity, id, onRestored, refreshKey, dirty }: RevisionsDrawerProps) {
  const notify = useNotify();
  const base = entity === 'page' ? `/pages/${id}` : `/posts/${id}`;
  const [items, setItems] = useState<RevisionMeta[] | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<RevisionFull | null>(null);
  const [loadingOne, setLoadingOne] = useState('');
  const [restoreOf, setRestoreOf] = useState<RevisionMeta | null>(null);
  const [sectionView, setSectionView] = useState<{ rev: RevisionMeta; section: SnapshotSection } | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await api.get<{ items: RevisionMeta[] }>(`${base}/revisions`);
      setItems(r.items);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the history.'));
      setItems([]);
    }
  }, [base]);

  useEffect(() => {
    if (open) void load();
  }, [open, load, refreshKey]);

  const openRevision = async (r: RevisionMeta) => {
    if (selected?.id === r.id) return setSelected(null);
    setLoadingOne(r.id);
    try {
      const res = await api.get<{ revision: RevisionFull }>(`${base}/revisions/${r.id}`);
      setSelected(res.revision);
    } catch (err) {
      notify(errorMessage(err), 'error');
    } finally {
      setLoadingOne('');
    }
  };

  const restore = async () => {
    if (!restoreOf) return;
    try {
      const res = await api.post<{ page?: unknown; post?: unknown; restoredVersion: number }>(`${base}/revisions/${restoreOf.id}/restore`, undefined, { 'X-PF-Editor': 'restore' });
      notify(`Version ${res.restoredVersion} restored`);
      setRestoreOf(null);
      setSelected(null);
      onRestored(res.page ?? res.post);
      await load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const previewUrl = (r: RevisionMeta, sectionId?: string) =>
    `/admin/preview/${id}?rev=${encodeURIComponent(r.id)}${sectionId ? `&section=${encodeURIComponent(sectionId)}` : ''}`;

  const latest = items?.[0]?.id;

  return (
    <>
      <Drawer anchor="right" open={open} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 460 } } } }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2.5, py: 2, borderBottom: `1px solid ${brand.ink100}` }}>
          <HistoryIcon sx={{ color: brand.navy }} />
          <Box sx={{ flex: 1 }}>
            <Typography variant="h6" component="h2">
              Version history
            </Typography>
            <Typography variant="body2" color="text.secondary">
              The newest 20 saves are kept.
            </Typography>
          </Box>
          <IconButton onClick={onClose} aria-label="Close version history">
            <CloseIcon />
          </IconButton>
        </Stack>

        <Box sx={{ overflowY: 'auto', flex: 1 }}>
          {error && (
            <Alert severity="error" sx={{ m: 2 }}>
              {error}
            </Alert>
          )}
          {!items && (
            <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}>
              <CircularProgress size={28} aria-label="Loading history" />
            </Box>
          )}
          {items && !items.length && !error && (
            <Typography color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>
              No saved versions yet. Every save from now on is listed here.
            </Typography>
          )}
          <List disablePadding aria-label="Saved versions">
            {items?.map((r) => {
              const isOpen = selected?.id === r.id;
              return (
                <Box key={r.id} component="li" sx={{ listStyle: 'none', borderBottom: `1px solid ${brand.ink100}` }}>
                  <ListItemButton onClick={() => openRevision(r)} aria-expanded={isOpen} sx={{ alignItems: 'flex-start', gap: 1.5, py: 1.5 }}>
                    <Avatar sx={{ width: 34, height: 34, fontSize: 13, fontWeight: 700, bgcolor: r.via === 'mcp' ? '#7c3aed' : r.via === 'api' ? '#b45309' : brand.navy }}>
                      {r.via === 'mcp' ? <SmartToyOutlinedIcon fontSize="small" /> : initials(r.by.name, r.by.email)}
                    </Avatar>
                    <ListItemText
                      disableTypography
                      primary={
                        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                          <Typography sx={{ fontWeight: 700 }}>v{r.version}</Typography>
                          <Typography sx={{ fontWeight: 600 }}>{ACTION_LABEL[r.action] ?? r.action}</Typography>
                          {r.id === latest && <Chip size="small" color="success" label="Current" />}
                        </Stack>
                      }
                      secondary={
                        <Box sx={{ mt: 0.5 }}>
                          <Typography variant="body2" color="text.secondary">
                            {r.by.name || r.by.email || 'Unknown'} ·{' '}
                            <Tooltip title={formatDateTime(r.createdAt)}>
                              <span>{timeAgo(r.createdAt)}</span>
                            </Tooltip>
                          </Typography>
                          <Box sx={{ mt: 0.75, display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                            <SourceChip r={r} />
                          </Box>
                          <Typography variant="body2" sx={{ mt: 0.75 }}>
                            {r.summary}
                          </Typography>
                        </Box>
                      }
                    />
                    {loadingOne === r.id && <CircularProgress size={18} />}
                  </ListItemButton>

                  {isOpen && selected && (
                    <Box sx={{ px: 2.5, pb: 2 }}>
                      <Stack direction="row" spacing={1} useFlexGap sx={{ mb: 1.5, flexWrap: 'wrap' }}>
                        {entity === 'page' && (
                          <Button size="small" variant="outlined" startIcon={<VisibilityOutlinedIcon />} href={previewUrl(r)} target="_blank" rel="noopener">
                            Preview this version
                          </Button>
                        )}
                        {r.id !== latest && (
                          <Button size="small" variant="contained" startIcon={<RestoreIcon />} onClick={() => setRestoreOf(r)}>
                            Restore
                          </Button>
                        )}
                      </Stack>
                      {entity === 'page' && (
                        <>
                          <Typography variant="overline" color="text.secondary">
                            Sections in this version
                          </Typography>
                          <List dense disablePadding>
                            {(selected.snapshot.sections ?? []).map((s, i) => {
                              const changed = r.changedSections.includes(s.id);
                              return (
                                <ListItemButton key={s.id} onClick={() => setSectionView({ rev: r, section: s })} sx={{ borderRadius: 1.5 }} aria-label={`Live view of section ${i + 1}`}>
                                  <ListItemText
                                    primary={`${i + 1}. ${s.heading || s.label || s.type}`}
                                    secondary={[s.type, s.hidden ? 'hidden' : '', s.locked ? 'interactive' : ''].filter(Boolean).join(' · ')}
                                  />
                                  {changed && <Chip size="small" label="Changed" color="warning" variant="outlined" sx={{ mr: 1 }} />}
                                  <VisibilityOutlinedIcon fontSize="small" color="action" />
                                </ListItemButton>
                              );
                            })}
                          </List>
                        </>
                      )}
                      {entity === 'post' && (
                        <Box sx={{ border: `1px solid ${brand.ink100}`, borderRadius: 2, p: 2, maxHeight: 360, overflow: 'auto' }}>
                          <Typography sx={{ mb: 1, fontWeight: 700 }}>
                            {String(selected.snapshot.title ?? '')}
                          </Typography>
                          <Box sx={{ fontSize: 14, '& img': { maxWidth: '100%' } }} dangerouslySetInnerHTML={{ __html: String(selected.snapshot.content ?? '') }} />
                        </Box>
                      )}
                    </Box>
                  )}
                </Box>
              );
            })}
          </List>
        </Box>
      </Drawer>

      <ConfirmDialog
        open={!!restoreOf}
        title={`Restore version ${restoreOf?.version ?? ''}?`}
        danger={false}
        confirmLabel="Restore"
        message={
          <>
            The content of this version replaces the current one, and the restore is saved as a new version, so nothing is lost.
            {entity === 'page' ? ' The address and published status stay as they are.' : ' Whether the post is published stays as it is.'}
            {dirty && (
              <Alert severity="warning" sx={{ mt: 2 }}>
                You have unsaved changes in the editor. They will be lost.
              </Alert>
            )}
          </>
        }
        onClose={() => setRestoreOf(null)}
        onConfirm={restore}
      />

      <Dialog open={!!sectionView} onClose={() => setSectionView(null)} maxWidth="lg" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ flex: 1 }}>
            Section live view · v{sectionView?.rev.version}
            <Typography variant="body2" color="text.secondary">
              {sectionView?.section.heading || sectionView?.section.label || sectionView?.section.type}
            </Typography>
          </Box>
          {sectionView && (
            <Button size="small" href={previewUrl(sectionView.rev, sectionView.section.id)} target="_blank" rel="noopener">
              Open in a tab
            </Button>
          )}
          <IconButton onClick={() => setSectionView(null)} aria-label="Close live view">
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <Divider />
        <DialogContent sx={{ p: 0, height: '70vh' }}>
          {sectionView && (
            <Box component="iframe" title="Section live view" src={previewUrl(sectionView.rev, sectionView.section.id)} sx={{ border: 0, width: '100%', height: '100%', display: 'block' }} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
