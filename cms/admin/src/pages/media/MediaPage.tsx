import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActions,
  CardMedia,
  CircularProgress,
  Grid,
  IconButton,
  InputAdornment,
  LinearProgress,
  Pagination,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import SearchIcon from '@mui/icons-material/Search';
import PageHeader from '../../components/PageHeader';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { uploadMedia } from '../../api/media';
import type { MediaFile, Paginated } from '../../types';
import { absoluteUrl, formatBytes, formatDate } from '../../utils/format';
import { useDebounced } from '../../utils/useDebounced';
import { brand } from '../../theme';

const LIMIT = 24;

export default function MediaPage() {
  const notify = useNotify();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<Paginated<MediaFile> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const [toDelete, setToDelete] = useState<MediaFile | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const q = useDebounced(search);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get<Paginated<MediaFile>>('/media', { page, limit: LIMIT, search: q }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, q]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [q]);

  const upload = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length < files.length) notify('Only image files can be uploaded', 'warning');
    if (!images.length) return;
    setUploading(images.length);
    let ok = 0;
    for (const file of images) {
      try {
        await uploadMedia(file);
        ok += 1;
      } catch (err) {
        notify(`${file.name}: ${errorMessage(err, 'upload failed')}`, 'error');
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (ok) {
      notify(`Uploaded ${ok} file${ok > 1 ? 's' : ''}`);
      if (page !== 1) setPage(1);
      else void load();
    }
  };

  const copy = async (file: MediaFile) => {
    try {
      await navigator.clipboard.writeText(absoluteUrl(file.url));
      notify('URL copied to clipboard');
    } catch {
      notify('Could not access the clipboard', 'error');
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    try {
      await api.del(`/media/${toDelete.id}`);
      notify('File deleted');
      setToDelete(null);
      void load();
    } catch (err) {
      notify(errorMessage(err), 'error');
    }
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / LIMIT)) : 1;

  return (
    <Box
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void upload(Array.from(e.dataTransfer.files));
      }}
      sx={{ position: 'relative', minHeight: '60vh' }}
    >
      <PageHeader
        title="Media library"
        subtitle={data ? `${data.total} file${data.total === 1 ? '' : 's'} · drag images anywhere on this page to upload` : 'Images used in posts and across the site.'}
        actions={
          <Button
            component="label"
            variant="contained"
            startIcon={uploading ? <CircularProgress size={16} color="inherit" /> : <CloudUploadOutlinedIcon />}
            disabled={uploading > 0}
          >
            {uploading ? `Uploading ${uploading}…` : 'Upload images'}
            <input
              hidden
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </Button>
        }
      />

      <TextField
        size="small"
        placeholder="Search by file name"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        sx={{ mb: 2.5, width: { xs: '100%', sm: 360 } }}
        slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
      />

      {loading && <LinearProgress sx={{ mb: 2 }} />}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {!loading && data && data.items.length === 0 && (
        <Box sx={{ py: 8, textAlign: 'center', color: 'text.secondary', border: `2px dashed ${brand.ink200}`, borderRadius: 4 }}>
          <CloudUploadOutlinedIcon sx={{ fontSize: 48 }} />
          <Typography sx={{ mt: 1 }}>{q ? 'No files match your search.' : 'No uploads yet. Drop images here or use the upload button.'}</Typography>
        </Box>
      )}

      <Grid container spacing={2}>
        {data?.items.map((file) => (
          <Grid key={file.id} size={{ xs: 6, sm: 4, md: 3, xl: 2 }}>
            <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
              <CardMedia
                component="img"
                image={file.url}
                alt={file.originalName}
                loading="lazy"
                sx={{ aspectRatio: '4 / 3', objectFit: 'cover', bgcolor: brand.ink50, borderBottom: `1px solid ${brand.ink100}` }}
              />
              <Box sx={{ px: 1.5, pt: 1.25, flex: 1, minWidth: 0 }}>
                <Tooltip title={file.originalName}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                    {file.originalName || file.filename}
                  </Typography>
                </Tooltip>
                <Typography variant="caption" color="text.secondary">
                  {formatBytes(file.size)} · {formatDate(file.createdAt)}
                </Typography>
              </Box>
              <CardActions sx={{ pt: 0.5, px: 1 }}>
                <Tooltip title="Copy URL">
                  <IconButton size="small" onClick={() => copy(file)}>
                    <ContentCopyOutlinedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Open">
                  <IconButton size="small" href={file.url} target="_blank" rel="noopener">
                    <OpenInNewIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Box sx={{ flex: 1 }} />
                <Tooltip title="Delete">
                  <IconButton size="small" onClick={() => setToDelete(file)} sx={{ '&:hover': { color: 'primary.main' } }}>
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </CardActions>
            </Card>
          </Grid>
        ))}
      </Grid>

      {pages > 1 && (
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
          <Pagination count={pages} page={page} onChange={(_, p) => setPage(p)} color="primary" shape="rounded" />
        </Box>
      )}

      {dragOver && (
        <Box
          sx={{
            position: 'absolute',
            inset: -8,
            borderRadius: 4,
            border: `3px dashed ${brand.red}`,
            bgcolor: 'rgba(253,232,233,0.85)',
            display: 'grid',
            placeItems: 'center',
            pointerEvents: 'none',
            zIndex: 5,
          }}
        >
          <Typography variant="h5" color="primary">
            Drop images to upload
          </Typography>
        </Box>
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete file?"
        message={
          <>
            <strong>{toDelete?.originalName}</strong> will be removed from the server. Posts that still use it will show a broken image.
          </>
        }
        confirmLabel="Delete"
        onClose={() => setToDelete(null)}
        onConfirm={remove}
      />
    </Box>
  );
}
