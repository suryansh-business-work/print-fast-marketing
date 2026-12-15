import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  Card,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  InputAdornment,
  LinearProgress,
  Link,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Pagination,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import CreateNewFolderOutlinedIcon from '@mui/icons-material/CreateNewFolderOutlined';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';
import FolderOpenOutlinedIcon from '@mui/icons-material/FolderOpenOutlined';
import SearchIcon from '@mui/icons-material/Search';
import GridViewOutlinedIcon from '@mui/icons-material/GridViewOutlined';
import ViewListOutlinedIcon from '@mui/icons-material/ViewListOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import DriveFileMoveOutlinedIcon from '@mui/icons-material/DriveFileMoveOutlined';
import FileCopyOutlinedIcon from '@mui/icons-material/FileCopyOutlined';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import LinkIcon from '@mui/icons-material/Link';
import DriveFileRenameOutlineOutlinedIcon from '@mui/icons-material/DriveFileRenameOutlineOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import CloseIcon from '@mui/icons-material/Close';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import PhotoLibraryOutlinedIcon from '@mui/icons-material/PhotoLibraryOutlined';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import PageHeader from '../../components/PageHeader';
import { useNotify } from '../../components/Notify';
import { api, ApiError, errorMessage } from '../../api/client';
import { uploadToLibrary } from '../../api/media';
import type { MediaFile, MediaFolder, MediaListing, MediaStorage, MediaUsage } from '../../types';
import { absoluteUrl, formatBytes, formatDate } from '../../utils/format';
import { useDebounced } from '../../utils/useDebounced';
import { brand } from '../../theme';
import StorageBar from './StorageBar';
import FolderPickerDialog, { SEARCH_RESULTS } from './FolderPickerDialog';
import NameDialog from './NameDialog';
import MediaViewer from './MediaViewer';
import {
  countText,
  DRAG_TYPE,
  fileKey,
  fileName,
  flattenTree,
  folderKey,
  KIND_META,
  kindOf,
  LIBRARY_ACCEPT,
  LIMITS_TEXT,
  plural,
  splitKeys,
} from './mediaUtils';

const LIMIT = 60;
const VIEW_KEY = 'pf-media-view';
const UPLOAD_CONCURRENCY = 3;

type View = 'grid' | 'list';

interface Entry {
  key: string;
  type: 'folder' | 'file';
  name: string;
  folder?: MediaFolder;
  file?: MediaFile;
}

interface UploadItem {
  id: number;
  name: string;
  size: number;
  progress: number;
  status: 'queued' | 'uploading' | 'done' | 'error';
  error?: string;
}

interface DeleteState {
  keys: string[];
  usedBy?: MediaUsage[];
  fileCount?: number;
}

const visuallyHidden = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;

function Thumb({ entry, size = 'large' }: { entry: Entry; size?: 'large' | 'small' }) {
  const small = size === 'small';
  if (entry.type === 'folder') {
    return <FolderOutlinedIcon sx={{ fontSize: small ? 22 : 56, color: brand.navy }} />;
  }
  const file = entry.file!;
  const kind = kindOf(file);
  if (kind === 'image') {
    return (
      <Box
        component="img"
        src={file.url}
        alt=""
        loading="lazy"
        draggable={false}
        sx={small ? { width: 36, height: 28, objectFit: 'cover', borderRadius: 1, display: 'block' } : { width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      />
    );
  }
  const { Icon, color } = KIND_META[kind];
  return <Icon sx={{ fontSize: small ? 22 : 48, color }} />;
}

export default function MediaPage() {
  const notify = useNotify();
  const [params, setParams] = useSearchParams();
  const folderId = params.get('folder') || null;

  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'));
  const q = useDebounced(search);

  const [data, setData] = useState<MediaListing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [storage, setStorage] = useState<MediaStorage | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [allFolders, setAllFolders] = useState<MediaFolder[]>([]);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [menu, setMenu] = useState<{ keys: string[]; el?: HTMLElement; pos?: { top: number; left: number } } | null>(null);
  const [picker, setPicker] = useState<{ mode: 'move' | 'copy'; keys: string[] } | null>(null);
  const [nameDialog, setNameDialog] = useState<{ mode: 'new' } | { mode: 'rename'; key: string } | null>(null);
  const [del, setDel] = useState<DeleteState | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [fileDrag, setFileDrag] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const dragDepth = useRef(0);
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploadSeq = useRef(0);

  // ---------------------------------------------------------------- loading
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<MediaListing>('/media', { folder: folderId ?? 'root', search: q, kind, sort, page, limit: LIMIT });
      setData(res);
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError && err.status === 404 && folderId) setParams({}, { replace: true });
    } finally {
      setLoading(false);
    }
  }, [folderId, q, kind, sort, page, setParams]);

  const loadStorage = useCallback(() => {
    api
      .get<MediaStorage>('/media/storage')
      .then((s) => {
        setStorage(s);
        setStorageError(null);
      })
      .catch((err) => setStorageError(errorMessage(err)));
  }, []);

  const loadFolders = useCallback(() => {
    api
      .get<{ items: MediaFolder[] }>('/media/folders')
      .then((r) => setAllFolders(r.items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    loadStorage();
    loadFolders();
  }, [loadStorage, loadFolders]);
  useEffect(() => setPage(1), [folderId, q, kind, sort]);
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
  }, [folderId, q, kind, sort, page]);
  useEffect(() => localStorage.setItem(VIEW_KEY, view), [view]);

  const refreshAll = () => {
    void load();
    loadStorage();
    loadFolders();
  };

  // ---------------------------------------------------------------- entries & selection
  const entries = useMemo<Entry[]>(
    () => [
      ...(data?.folders ?? []).map((f) => ({ key: folderKey(f.id), type: 'folder' as const, name: f.name, folder: f })),
      ...(data?.items ?? []).map((f) => ({ key: fileKey(f.id), type: 'file' as const, name: fileName(f), file: f })),
    ],
    [data],
  );
  const byKey = useMemo(() => new Map(entries.map((e) => [e.key, e])), [entries]);
  const files = data?.items ?? [];
  const folderPaths = useMemo(() => new Map(flattenTree(allFolders).map((n) => [n.id, n.path])), [allFolders]);
  const searching = !!q;
  const currentName = data?.breadcrumbs.length ? data.breadcrumbs[data.breadcrumbs.length - 1].name : 'Media library';

  const select = (key: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    const toggle = e.ctrlKey || e.metaKey;
    if (e.shiftKey && anchor.current && byKey.has(anchor.current)) {
      const a = entries.findIndex((x) => x.key === anchor.current);
      const b = entries.findIndex((x) => x.key === key);
      const range = entries.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.key);
      setSelected((prev) => new Set(toggle ? [...prev, ...range] : range));
      return;
    }
    anchor.current = key;
    if (toggle) {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    } else {
      setSelected(new Set([key]));
    }
  };

  const toggleOne = (key: string, shiftKey = false) => {
    if (shiftKey) return select(key, { shiftKey: true, ctrlKey: true, metaKey: false });
    anchor.current = key;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allSelected = entries.length > 0 && entries.every((e) => selected.has(e.key));
  const someSelected = selected.size > 0 && !allSelected;
  const selectedKeys = entries.filter((e) => selected.has(e.key)).map((e) => e.key);
  /** Actions on an item act on the whole selection when the item is part of it. */
  const targetKeys = (key: string) => (selected.has(key) ? selectedKeys : [key]);

  // ---------------------------------------------------------------- navigation
  const openFolder = (id: string | null) => {
    setSearch('');
    setParams(id ? { folder: id } : {});
  };

  const open = (key: string) => {
    const entry = byKey.get(key);
    if (!entry) return;
    if (entry.type === 'folder') openFolder(entry.folder!.id);
    else setViewer(files.findIndex((f) => f.id === entry.file!.id));
  };

  // ---------------------------------------------------------------- actions
  const copyUrl = async (file: MediaFile) => {
    try {
      await navigator.clipboard.writeText(absoluteUrl(file.url));
      notify('URL copied to clipboard');
    } catch {
      notify('Could not access the clipboard', 'error');
    }
  };

  const bulk = async (mode: 'move' | 'copy', keys: string[], targetFolderId: string | null) => {
    const { fileIds, folderIds } = splitKeys(keys);
    try {
      const res = await api.post<Record<string, number>>('/media/bulk', { action: mode, fileIds, folderIds, targetFolderId });
      const where = targetFolderId ? (folderPaths.get(targetFolderId) ?? 'the folder') : 'Media library';
      notify(
        mode === 'move'
          ? `Moved ${countText(res.movedFiles ?? 0, res.movedFolders ?? 0)} to ${where}`
          : `Copied ${countText(res.copiedFiles ?? 0, res.copiedFolders ?? 0)} to ${where}`,
      );
      setPicker(null);
      setSelected(new Set());
      refreshAll();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const runDelete = async (force: boolean) => {
    if (!del) return;
    const { fileIds, folderIds } = splitKeys(del.keys);
    setDeleting(true);
    try {
      const res = await api.post<{ deletedFiles: number; deletedFolders: number }>('/media/bulk', { action: 'delete', fileIds, folderIds, force });
      notify(`Deleted ${countText(res.deletedFiles, res.deletedFolders)}`);
      setDel(null);
      setSelected(new Set());
      setViewer(null);
      refreshAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && Array.isArray(err.body?.usedBy)) {
        setDel({ ...del, usedBy: err.body.usedBy as MediaUsage[], fileCount: Number(err.body.fileCount) || undefined });
      } else {
        notify(errorMessage(err), 'error');
      }
    } finally {
      setDeleting(false);
    }
  };

  const rename = async (key: string, name: string) => {
    const entry = byKey.get(key);
    if (!entry) return;
    if (entry.type === 'folder') await api.patch(`/media/folders/${entry.folder!.id}`, { name });
    else await api.patch(`/media/${entry.file!.id}`, { name });
    notify(`Renamed to “${name}”`);
    void load();
    if (entry.type === 'folder') loadFolders();
  };

  const download = (file: MediaFile) => {
    const a = document.createElement('a');
    a.href = file.url;
    a.download = fileName(file);
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // ---------------------------------------------------------------- uploads
  const upload = async (list: File[]) => {
    if (!list.length) return;
    const target = searching ? null : folderId;
    const queued: UploadItem[] = list.map((f) => ({ id: ++uploadSeq.current, name: f.name, size: f.size, progress: 0, status: 'queued' }));
    setUploads((prev) => [...prev.filter((u) => u.status === 'uploading' || u.status === 'queued'), ...queued]);
    const patch = (id: number, p: Partial<UploadItem>) => setUploads((prev) => prev.map((u) => (u.id === id ? { ...u, ...p } : u)));
    let ok = 0;
    let failed = 0;
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const i = next++;
        const item = queued[i];
        patch(item.id, { status: 'uploading' });
        try {
          const res = await uploadToLibrary(list[i], { folderId: target, onProgress: (r) => patch(item.id, { progress: r }) });
          if (res.failed.length) {
            failed++;
            patch(item.id, { status: 'error', error: res.failed[0].error, progress: 1 });
          } else {
            ok++;
            patch(item.id, { status: 'done', progress: 1 });
          }
        } catch (err) {
          failed++;
          patch(item.id, { status: 'error', error: errorMessage(err, 'Upload failed') });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, list.length) }, worker));
    if (ok) notify(`Uploaded ${plural(ok, 'file')}${failed ? ` · ${failed} failed` : ''}`, failed ? 'warning' : 'success');
    else if (failed) notify(`${plural(failed, 'upload')} failed`, 'error');
    if (searching) setSearch('');
    refreshAll();
  };

  const uploading = uploads.some((u) => u.status === 'uploading' || u.status === 'queued');

  // ---------------------------------------------------------------- drag & drop
  const dragKeys = (e: React.DragEvent): string[] | null => {
    try {
      const raw = e.dataTransfer.getData(DRAG_TYPE);
      return raw ? (JSON.parse(raw) as string[]) : null;
    } catch {
      return null;
    }
  };

  /** Props that make a folder card / breadcrumb accept dragged items. */
  const dropProps = (targetId: string | null, dropKey: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      if (dropTarget !== dropKey) setDropTarget(dropKey);
    },
    onDragLeave: () => setDropTarget((t) => (t === dropKey ? null : t)),
    onDrop: (e: React.DragEvent) => {
      const keys = dragKeys(e);
      setDropTarget(null);
      if (!keys) return;
      e.preventDefault();
      e.stopPropagation();
      if (targetId && keys.includes(folderKey(targetId))) return;
      if (targetId === folderId && !searching) return;
      void bulk('move', keys, targetId);
    },
  });

  const itemDragProps = (key: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(targetKeys(key)));
      e.dataTransfer.effectAllowed = 'move';
    },
    onDragEnd: () => setDropTarget(null),
  });

  // ---------------------------------------------------------------- item handlers
  const itemHandlers = (entry: Entry) => ({
    onClick: (e: React.MouseEvent) => select(entry.key, e),
    onDoubleClick: () => open(entry.key),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      if (!selected.has(entry.key)) {
        anchor.current = entry.key;
        setSelected(new Set([entry.key]));
      }
      setMenu({ keys: targetKeys(entry.key), pos: { top: e.clientY, left: e.clientX } });
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        open(entry.key);
      } else if (e.key === ' ') {
        e.preventDefault();
        toggleOne(entry.key, e.shiftKey);
      } else if (e.key === 'Delete') {
        e.preventDefault();
        setDel({ keys: targetKeys(entry.key) });
      } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault();
        setMenu({ keys: targetKeys(entry.key), el: e.currentTarget });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelected(new Set(entries.map((x) => x.key)));
      }
    },
  });

  const describe = (entry: Entry) =>
    entry.type === 'folder'
      ? `${entry.name}, folder, ${countText(entry.folder!.fileCount, entry.folder!.folderCount)}`
      : `${entry.name}, ${KIND_META[kindOf(entry.file!)].label.toLowerCase()}, ${formatBytes(entry.file!.size)}`;

  // ---------------------------------------------------------------- menu actions
  const actionsFor = (keys: string[]) => {
    const single = keys.length === 1 ? byKey.get(keys[0]) : undefined;
    const file = single?.type === 'file' ? single.file : undefined;
    return { single, file };
  };

  const menuInfo = menu ? actionsFor(menu.keys) : null;
  const closeMenu = () => setMenu(null);

  const selectionInfo = actionsFor(selectedKeys);
  const deleteCounts = del ? splitKeys(del.keys) : null;
  const pickerCounts = picker ? splitKeys(picker.keys) : null;
  const pages = data ? Math.max(1, Math.ceil(data.total / LIMIT)) : 1;
  const empty = !loading && !error && entries.length === 0;
  const renameEntry = nameDialog?.mode === 'rename' ? byKey.get(nameDialog.key) : undefined;

  // ---------------------------------------------------------------- render pieces
  const itemMenuButton = (entry: Entry) => (
    <Tooltip title="Actions">
      <IconButton
        size="small"
        aria-label={`Actions for ${entry.name}`}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          setMenu({ keys: targetKeys(entry.key), el: e.currentTarget });
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <MoreVertIcon fontSize="small" />
      </IconButton>
    </Tooltip>
  );

  const itemCheckbox = (entry: Entry, sx?: object) => (
    <Checkbox
      size="small"
      checked={selected.has(entry.key)}
      onClick={(e) => {
        e.stopPropagation();
        toggleOne(entry.key, e.shiftKey);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      slotProps={{ input: { 'aria-label': `Select ${entry.name}` } }}
      sx={sx}
    />
  );

  const gridView = (
    <Box role="list" aria-label={`Contents of ${currentName}`} sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(auto-fill, minmax(168px, 1fr))' }, gap: { xs: 1.5, sm: 2 } }}>
      {entries.map((entry) => {
        const isSel = selected.has(entry.key);
        const isDrop = dropTarget === entry.key;
        const isFolder = entry.type === 'folder';
        const sub = isFolder
          ? countText(entry.folder!.fileCount, entry.folder!.folderCount).replace('nothing', 'Empty')
          : `${formatBytes(entry.file!.size)}${searching && entry.file!.folderId ? ` · ${folderPaths.get(entry.file!.folderId) ?? ''}` : ''}`;
        return (
          <Box key={entry.key} role="listitem" sx={{ position: 'relative', minWidth: 0 }} {...(isFolder ? dropProps(entry.folder!.id, entry.key) : {})}>
            <Box
              role="button"
              tabIndex={0}
              aria-pressed={isSel}
              aria-describedby="media-item-help"
              {...itemHandlers(entry)}
              {...itemDragProps(entry.key)}
              sx={{
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                borderRadius: 3,
                overflow: 'hidden',
                cursor: 'pointer',
                userSelect: 'none',
                bgcolor: isSel || isDrop ? brand.redTint : 'background.paper',
                border: '1px solid',
                borderColor: isSel || isDrop ? 'primary.main' : brand.ink100,
                outline: isDrop ? '2px dashed' : undefined,
                outlineColor: 'primary.main',
                '&:hover': { borderColor: isSel ? 'primary.main' : brand.ink200 },
                '&:focus-visible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: 2 },
              }}
            >
              <Box sx={{ aspectRatio: '4 / 3', display: 'grid', placeItems: 'center', bgcolor: isFolder ? 'transparent' : brand.ink50, borderBottom: `1px solid ${brand.ink100}`, overflow: 'hidden' }}>
                <Thumb entry={entry} />
              </Box>
              <Box sx={{ px: 1.25, py: 1, minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap title={entry.name}>
                  {entry.name}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                  {sub}
                </Typography>
              </Box>
            </Box>
            {itemCheckbox(entry, { position: 'absolute', top: 4, left: 4, bgcolor: 'rgba(255,255,255,0.92)', borderRadius: 1.5, p: 0.5, '&:hover': { bgcolor: '#fff' } })}
            <Box sx={{ position: 'absolute', top: 4, right: 4, bgcolor: 'rgba(255,255,255,0.92)', borderRadius: 1.5 }}>{itemMenuButton(entry)}</Box>
          </Box>
        );
      })}
    </Box>
  );

  const listView = (
    <TableContainer tabIndex={0} role="region" aria-label={`Contents of ${currentName}`} sx={{ border: `1px solid ${brand.ink100}`, borderRadius: 3 }}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell padding="checkbox">
              <Box component="span" sx={visuallyHidden}>
                Select
              </Box>
            </TableCell>
            <TableCell>Name</TableCell>
            <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Type</TableCell>
            <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Size</TableCell>
            <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Added</TableCell>
            <TableCell align="right">
              <Box component="span" sx={visuallyHidden}>
                Actions
              </Box>
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {entries.map((entry) => {
            const isSel = selected.has(entry.key);
            const isFolder = entry.type === 'folder';
            return (
              <TableRow
                key={entry.key}
                hover
                selected={isSel || dropTarget === entry.key}
                {...(isFolder ? dropProps(entry.folder!.id, entry.key) : {})}
                onClick={(e) => select(entry.key, e)}
                onDoubleClick={() => open(entry.key)}
                onContextMenu={itemHandlers(entry).onContextMenu}
                {...itemDragProps(entry.key)}
                sx={{ cursor: 'pointer', userSelect: 'none' }}
              >
                <TableCell padding="checkbox">{itemCheckbox(entry)}</TableCell>
                <TableCell sx={{ maxWidth: { xs: 180, sm: 420 } }}>
                  <Box
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSel}
                    aria-label={describe(entry)}
                    aria-describedby="media-item-help"
                    onKeyDown={itemHandlers(entry).onKeyDown}
                    sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0, borderRadius: 1, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 } }}
                  >
                    <Box sx={{ width: 36, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                      <Thumb entry={entry} size="small" />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                        {entry.name}
                      </Typography>
                      {searching && entry.file?.folderId && (
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                          in {folderPaths.get(entry.file.folderId) ?? 'a folder'}
                        </Typography>
                      )}
                    </Box>
                  </Box>
                </TableCell>
                <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, whiteSpace: 'nowrap' }}>{isFolder ? 'Folder' : KIND_META[kindOf(entry.file!)].label}</TableCell>
                <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, whiteSpace: 'nowrap' }}>
                  {isFolder ? countText(entry.folder!.fileCount, entry.folder!.folderCount).replace('nothing', 'Empty') : formatBytes(entry.file!.size)}
                </TableCell>
                <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, whiteSpace: 'nowrap' }}>{formatDate(isFolder ? entry.folder!.createdAt : entry.file!.createdAt)}</TableCell>
                <TableCell align="right">{itemMenuButton(entry)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );

  const skeleton =
    view === 'grid' ? (
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(auto-fill, minmax(168px, 1fr))' }, gap: 2 }}>
        {Array.from({ length: 8 }, (_, i) => (
          <Box key={i}>
            <Skeleton variant="rounded" sx={{ aspectRatio: '4 / 3', height: 'auto' }} />
            <Skeleton width="80%" />
            <Skeleton width="40%" />
          </Box>
        ))}
      </Box>
    ) : (
      <Stack spacing={1}>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} variant="rounded" height={44} />
        ))}
      </Stack>
    );

  return (
    <Box
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        dragDepth.current++;
        setFileDrag(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setFileDrag(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepth.current = 0;
        setFileDrag(false);
        void upload(Array.from(e.dataTransfer.files));
      }}
      sx={{ position: 'relative', minHeight: '60vh' }}
    >
      <PageHeader
        title="Media library"
        subtitle="Images, audio, video and PDFs for the website. Drag files anywhere on this page to upload."
        actions={
          <>
            <Button variant="outlined" color="secondary" startIcon={<CreateNewFolderOutlinedIcon />} onClick={() => setNameDialog({ mode: 'new' })} disabled={searching}>
              New folder
            </Button>
            <Button
              variant="contained"
              startIcon={uploading ? <CircularProgress size={16} color="inherit" /> : <CloudUploadOutlinedIcon />}
              onClick={() => uploadInput.current?.click()}
            >
              Upload
            </Button>
            <input
              ref={uploadInput}
              hidden
              type="file"
              multiple
              accept={LIBRARY_ACCEPT}
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </>
        }
      />

      <StorageBar storage={storage} error={storageError} />

      {uploads.length > 0 && (
        <Card sx={{ p: 2, mb: 3 }} component="section" aria-labelledby="uploads-title">
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
            <Typography id="uploads-title" variant="subtitle1" component="h2">
              Uploads
            </Typography>
            <Button size="small" color="inherit" disabled={uploading} onClick={() => setUploads([])} startIcon={<CloseIcon fontSize="small" />}>
              Clear
            </Button>
          </Box>
          <Stack spacing={1.25} component="ul" sx={{ listStyle: 'none', p: 0, m: 0, maxHeight: 260, overflow: 'auto' }}>
            {uploads.map((u) => (
              <Box component="li" key={u.id}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  {u.status === 'done' && <CheckCircleOutlineIcon fontSize="small" sx={{ color: 'success.main' }} />}
                  {u.status === 'error' && <ErrorOutlineIcon fontSize="small" color="error" />}
                  {(u.status === 'uploading' || u.status === 'queued') && <CloudUploadOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />}
                  <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }} noWrap>
                    {u.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                    {u.status === 'queued' ? 'Waiting' : u.status === 'uploading' ? `${Math.round(u.progress * 100)}%` : u.status === 'done' ? 'Done' : 'Failed'} · {formatBytes(u.size)}
                  </Typography>
                </Box>
                {(u.status === 'uploading' || u.status === 'queued') && (
                  <LinearProgress variant="determinate" value={u.progress * 100} aria-label={`Uploading ${u.name}`} sx={{ mt: 0.5, height: 4, borderRadius: 2 }} />
                )}
                {u.error && (
                  <Typography variant="body2" color="error" sx={{ mt: 0.25 }}>
                    {u.error}
                  </Typography>
                )}
              </Box>
            ))}
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            {LIMITS_TEXT}
          </Typography>
        </Card>
      )}

      <Card>
        {/* Breadcrumbs */}
        <Box sx={{ px: 2, pt: 2 }}>
          {searching ? (
            <Typography sx={{ fontWeight: 600 }}>Search results in all folders</Typography>
          ) : (
            <Breadcrumbs aria-label="Folder path" separator={<NavigateNextIcon fontSize="small" />} sx={{ '& ol': { flexWrap: 'wrap' } }}>
              {[{ id: null as string | null, name: 'Media library' }, ...(data?.breadcrumbs ?? [])].map((crumb, i, arr) => {
                const last = i === arr.length - 1;
                const key = `crumb:${crumb.id ?? 'root'}`;
                const highlight = dropTarget === key;
                return last ? (
                  <Typography key={key} aria-current="page" sx={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    {i === 0 ? <PhotoLibraryOutlinedIcon fontSize="small" /> : <FolderOpenOutlinedIcon fontSize="small" />}
                    {crumb.name}
                  </Typography>
                ) : (
                  <Link
                    key={key}
                    component="button"
                    type="button"
                    underline="hover"
                    color="inherit"
                    onClick={() => openFolder(crumb.id)}
                    {...dropProps(crumb.id, key)}
                    sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontWeight: 600, px: 0.5, borderRadius: 1, bgcolor: highlight ? brand.redTint : undefined, outline: highlight ? '2px dashed' : undefined, outlineColor: 'primary.main' }}
                  >
                    {i === 0 && <PhotoLibraryOutlinedIcon fontSize="small" />}
                    {crumb.name}
                  </Link>
                );
              })}
            </Breadcrumbs>
          )}
        </Box>

        {/* Toolbar */}
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2, alignItems: { md: 'center' } }}>
          <TextField
            size="small"
            placeholder="Search all files and folders"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ flex: 1 }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
                endAdornment: search ? (
                  <InputAdornment position="end">
                    <IconButton size="small" aria-label="Clear search" onClick={() => setSearch('')} edge="end">
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : undefined,
              },
              htmlInput: { 'aria-label': 'Search media' },
            }}
          />
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <TextField select size="small" label="Type" value={kind} onChange={(e) => setKind(e.target.value)} sx={{ minWidth: 130, flex: { xs: 1, md: 'none' } }}>
              <MenuItem value="">All types</MenuItem>
              <MenuItem value="image">Images</MenuItem>
              <MenuItem value="audio">Audio</MenuItem>
              <MenuItem value="video">Video</MenuItem>
              <MenuItem value="document">PDFs</MenuItem>
            </TextField>
            <TextField select size="small" label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} sx={{ minWidth: 130, flex: { xs: 1, md: 'none' } }}>
              <MenuItem value="newest">Newest first</MenuItem>
              <MenuItem value="oldest">Oldest first</MenuItem>
              <MenuItem value="name">Name A–Z</MenuItem>
              <MenuItem value="size">Largest first</MenuItem>
            </TextField>
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v: View | null) => v && setView(v)} aria-label="View">
              <ToggleButton value="grid" aria-label="Grid view">
                <GridViewOutlinedIcon fontSize="small" />
              </ToggleButton>
              <ToggleButton value="list" aria-label="List view">
                <ViewListOutlinedIcon fontSize="small" />
              </ToggleButton>
            </ToggleButtonGroup>
          </Stack>
        </Stack>

        {/* Selection bar */}
        <Box
          sx={{
            px: 2,
            py: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            flexWrap: 'wrap',
            minHeight: 52,
            borderTop: `1px solid ${brand.ink100}`,
            borderBottom: `1px solid ${brand.ink100}`,
            bgcolor: selected.size ? brand.redTint : brand.ink50,
            position: 'sticky',
            top: { xs: 56, sm: 64 },
            zIndex: 2,
          }}
        >
          <FormControlLabel
            sx={{ mr: 1 }}
            control={
              <Checkbox
                size="small"
                checked={allSelected}
                indeterminate={someSelected}
                disabled={!entries.length}
                onChange={() => setSelected(allSelected ? new Set() : new Set(entries.map((e) => e.key)))}
              />
            }
            label={
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {selected.size ? `${selectedKeys.length} selected` : 'Select all'}
              </Typography>
            }
          />
          {selected.size > 0 && (
            <>
              <Button size="small" startIcon={<DriveFileMoveOutlinedIcon />} onClick={() => setPicker({ mode: 'move', keys: selectedKeys })}>
                Move to…
              </Button>
              <Button size="small" startIcon={<FileCopyOutlinedIcon />} onClick={() => setPicker({ mode: 'copy', keys: selectedKeys })}>
                Copy to…
              </Button>
              {selectionInfo.file && (
                <>
                  <Button size="small" startIcon={<DownloadOutlinedIcon />} onClick={() => download(selectionInfo.file!)}>
                    Download
                  </Button>
                  <Button size="small" startIcon={<LinkIcon />} onClick={() => copyUrl(selectionInfo.file!)}>
                    Copy URL
                  </Button>
                </>
              )}
              {selectionInfo.single && (
                <Button size="small" startIcon={<DriveFileRenameOutlineOutlinedIcon />} onClick={() => setNameDialog({ mode: 'rename', key: selectionInfo.single!.key })}>
                  Rename
                </Button>
              )}
              <Button size="small" startIcon={<DeleteOutlineIcon />} onClick={() => setDel({ keys: selectedKeys })}>
                Delete
              </Button>
              <Box sx={{ flex: 1 }} />
              <Button size="small" color="inherit" onClick={() => setSelected(new Set())}>
                Clear selection
              </Button>
            </>
          )}
        </Box>

        {loading && data && <LinearProgress sx={{ borderRadius: 0, height: 3 }} />}
        <Box sx={{ p: 2 }}>
          <Typography id="media-item-help" sx={visuallyHidden}>
            Enter opens, Space selects, Delete removes, Shift plus F10 shows more actions.
          </Typography>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          {loading && !data && skeleton}
          {empty && (
            <Box sx={{ py: 7, px: 2, textAlign: 'center', color: 'text.secondary', border: `2px dashed ${brand.ink200}`, borderRadius: 4 }}>
              {searching || kind ? (
                <>
                  <SearchIcon sx={{ fontSize: 44 }} />
                  <Typography variant="h6" component="p" color="text.primary" sx={{ mt: 1 }}>
                    Nothing found
                  </Typography>
                  <Typography sx={{ mt: 0.5, mb: 2 }}>{searching ? `No files or folders match “${q}”.` : 'No files of this type here.'}</Typography>
                  <Button
                    color="secondary"
                    onClick={() => {
                      setSearch('');
                      setKind('');
                    }}
                  >
                    Clear filters
                  </Button>
                </>
              ) : (
                <>
                  <CloudUploadOutlinedIcon sx={{ fontSize: 48 }} />
                  <Typography variant="h6" component="p" color="text.primary" sx={{ mt: 1 }}>
                    {folderId ? 'This folder is empty' : 'No files yet'}
                  </Typography>
                  <Typography sx={{ mt: 0.5, mb: 2 }}>Drop files here, or use the buttons below.</Typography>
                  <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', flexWrap: 'wrap' }}>
                    <Button variant="contained" startIcon={<CloudUploadOutlinedIcon />} onClick={() => uploadInput.current?.click()}>
                      Upload files
                    </Button>
                    <Button variant="outlined" color="secondary" startIcon={<CreateNewFolderOutlinedIcon />} onClick={() => setNameDialog({ mode: 'new' })}>
                      New folder
                    </Button>
                  </Box>
                  <Typography variant="caption" sx={{ display: 'block', mt: 2 }}>
                    {LIMITS_TEXT}
                  </Typography>
                </>
              )}
            </Box>
          )}
          {entries.length > 0 && (view === 'grid' ? gridView : listView)}
          {pages > 1 && (
            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
              <Pagination count={pages} page={page} onChange={(_, p) => setPage(p)} color="primary" shape="rounded" />
            </Box>
          )}
          {data && data.total > 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              {plural(data.total, 'file')}
              {data.folders.length ? ` · ${plural(data.folders.length, 'folder')}` : ''}
            </Typography>
          )}
        </Box>
      </Card>

      {fileDrag && (
        <Box
          aria-hidden
          sx={{
            position: 'absolute',
            inset: -8,
            borderRadius: 4,
            border: `3px dashed ${brand.red}`,
            bgcolor: 'rgba(253,232,233,0.9)',
            display: 'grid',
            placeItems: 'center',
            pointerEvents: 'none',
            zIndex: 5,
            textAlign: 'center',
          }}
        >
          <Box>
            <CloudUploadOutlinedIcon color="primary" sx={{ fontSize: 56 }} />
            <Typography variant="h5" color="primary">
              Drop files to upload to {searching ? 'Media library' : currentName}
            </Typography>
            <Typography color="text.secondary">{LIMITS_TEXT}</Typography>
          </Box>
        </Box>
      )}

      {/* Context menu (right-click and ⋮) */}
      <Menu
        open={!!menu}
        onClose={closeMenu}
        anchorEl={menu?.el}
        anchorReference={menu?.pos ? 'anchorPosition' : 'anchorEl'}
        anchorPosition={menu?.pos}
      >
        {menuInfo?.single && (
          <MenuItem
            onClick={() => {
              const key = menuInfo.single!.key;
              closeMenu();
              open(key);
            }}
          >
            <ListItemIcon>{menuInfo.single.type === 'folder' ? <FolderOpenOutlinedIcon fontSize="small" /> : <OpenInFullIcon fontSize="small" />}</ListItemIcon>
            <ListItemText>Open</ListItemText>
          </MenuItem>
        )}
        {menuInfo?.single && (
          <MenuItem
            onClick={() => {
              const key = menuInfo.single!.key;
              closeMenu();
              setNameDialog({ mode: 'rename', key });
            }}
          >
            <ListItemIcon>
              <DriveFileRenameOutlineOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Rename</ListItemText>
          </MenuItem>
        )}
        <MenuItem
          onClick={() => {
            const keys = menu!.keys;
            closeMenu();
            setPicker({ mode: 'move', keys });
          }}
        >
          <ListItemIcon>
            <DriveFileMoveOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Move to…</ListItemText>
        </MenuItem>
        <MenuItem
          onClick={() => {
            const keys = menu!.keys;
            closeMenu();
            setPicker({ mode: 'copy', keys });
          }}
        >
          <ListItemIcon>
            <FileCopyOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Copy to…</ListItemText>
        </MenuItem>
        {menuInfo?.file && (
          <MenuItem
            onClick={() => {
              const f = menuInfo.file!;
              closeMenu();
              void copyUrl(f);
            }}
          >
            <ListItemIcon>
              <LinkIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Copy URL</ListItemText>
          </MenuItem>
        )}
        {menuInfo?.file && (
          <MenuItem
            onClick={() => {
              const f = menuInfo.file!;
              closeMenu();
              download(f);
            }}
          >
            <ListItemIcon>
              <DownloadOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText>Download</ListItemText>
          </MenuItem>
        )}
        <Divider />
        <MenuItem
          onClick={() => {
            const keys = menu!.keys;
            closeMenu();
            setDel({ keys });
          }}
        >
          <ListItemIcon>
            <DeleteOutlineIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{menu && menu.keys.length > 1 ? `Delete ${menu.keys.length} items` : 'Delete'}</ListItemText>
        </MenuItem>
      </Menu>

      <FolderPickerDialog
        open={!!picker}
        mode={picker?.mode ?? 'move'}
        what={pickerCounts ? countText(pickerCounts.fileIds.length, pickerCounts.folderIds.length) : ''}
        sourceFolderIds={pickerCounts?.folderIds ?? []}
        currentFolderId={searching ? SEARCH_RESULTS : folderId}
        onClose={() => setPicker(null)}
        onConfirm={(target) => picker && bulk(picker.mode, picker.keys, target)}
      />

      <NameDialog
        open={!!nameDialog}
        title={nameDialog?.mode === 'rename' ? `Rename ${renameEntry?.type === 'folder' ? 'folder' : 'file'}` : 'New folder'}
        label={nameDialog?.mode === 'rename' ? 'Name' : 'Folder name'}
        submitLabel={nameDialog?.mode === 'rename' ? 'Rename' : 'Create folder'}
        initial={renameEntry?.name ?? ''}
        onClose={() => setNameDialog(null)}
        onSubmit={async (name) => {
          if (nameDialog?.mode === 'rename') {
            await rename(nameDialog.key, name);
          } else {
            await api.post<{ folder: MediaFolder }>('/media/folders', { name, parentId: folderId });
            notify(`Folder “${name}” created`);
            refreshAll();
          }
          setNameDialog(null);
        }}
      />

      <Dialog open={!!del} onClose={deleting ? undefined : () => setDel(null)} maxWidth="sm" fullWidth aria-labelledby="media-delete-title">
        <DialogTitle id="media-delete-title">{del?.usedBy ? 'These files are still in use' : `Delete ${deleteCounts ? countText(deleteCounts.fileIds.length, deleteCounts.folderIds.length) : ''}?`}</DialogTitle>
        <DialogContent>
          {del?.usedBy ? (
            <>
              <DialogContentText component="div">
                {del.fileCount ? `Some of the ${plural(del.fileCount, 'file')} being deleted are` : 'This file is'} still used on the website. Deleting anyway will
                leave broken images or links in:
              </DialogContentText>
              <Box component="ul" sx={{ mt: 1.5, mb: 0, pl: 2.5 }}>
                {del.usedBy.map((u) => (
                  <li key={`${u.type}:${u.id}`}>
                    <Link component={RouterLink} to={u.type === 'post' ? `/posts/${u.id}` : `/pages/${u.id}`} target="_blank" rel="noopener">
                      {u.title || '(untitled)'}
                    </Link>{' '}
                    <Typography component="span" variant="body2" color="text.secondary">
                      ({u.type === 'post' ? 'blog post' : 'page'}, opens in a new tab)
                    </Typography>
                  </li>
                ))}
              </Box>
            </>
          ) : (
            <DialogContentText component="div">
              {deleteCounts && deleteCounts.folderIds.length > 0
                ? 'Folders are deleted together with everything inside them. '
                : ''}
              Deleted files are removed from the server and cannot be restored.
            </DialogContentText>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button color="inherit" onClick={() => setDel(null)} disabled={deleting}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => void runDelete(!!del?.usedBy)}
            disabled={deleting}
            startIcon={deleting ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {del?.usedBy ? 'Delete anyway' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>

      <MediaViewer
        files={files}
        index={viewer !== null && viewer >= 0 ? viewer : null}
        folderName={(() => {
          const f = viewer !== null ? files[viewer] : undefined;
          if (!f) return '';
          return f.folderId ? (folderPaths.get(f.folderId) ?? currentName) : 'Media library';
        })()}
        onIndex={setViewer}
        onClose={() => setViewer(null)}
        onCopyUrl={copyUrl}
        onRename={async (f, name) => {
          await api.patch(`/media/${f.id}`, { name });
          notify(`Renamed to “${name}”`);
          await load();
        }}
        onDelete={(f) => setDel({ keys: [fileKey(f.id)] })}
      />
    </Box>
  );
}
