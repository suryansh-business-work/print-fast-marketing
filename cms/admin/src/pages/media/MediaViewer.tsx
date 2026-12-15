import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  Divider,
  IconButton,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import type { MediaFile } from '../../types';
import { absoluteUrl, formatBytes, formatDateTime } from '../../utils/format';
import { errorMessage } from '../../api/client';
import { KIND_META, kindOf, fileName } from './mediaUtils';

export interface MediaViewerProps {
  files: MediaFile[];
  index: number | null;
  folderName: string;
  onIndex: (i: number) => void;
  onClose: () => void;
  onCopyUrl: (f: MediaFile) => void;
  onRename: (f: MediaFile, name: string) => Promise<unknown>;
  onDelete: (f: MediaFile) => void;
}

function Preview({ file, zoom, onZoom }: { file: MediaFile; zoom: boolean; onZoom: () => void }) {
  const kind = kindOf(file);
  const name = fileName(file);
  if (kind === 'image') {
    return (
      <Box sx={{ width: '100%', height: '100%', overflow: zoom ? 'auto' : 'hidden', display: 'flex', alignItems: zoom ? 'flex-start' : 'center', justifyContent: zoom ? 'flex-start' : 'center' }}>
        <Box
          component="img"
          src={file.url}
          alt={name}
          onClick={onZoom}
          sx={{
            display: 'block',
            maxWidth: zoom ? 'none' : '100%',
            maxHeight: zoom ? 'none' : '100%',
            objectFit: 'contain',
            cursor: zoom ? 'zoom-out' : 'zoom-in',
            m: zoom ? 0 : 'auto',
          }}
        />
      </Box>
    );
  }
  if (kind === 'audio') {
    const Icon = KIND_META.audio.Icon;
    return (
      <Stack spacing={3} sx={{ alignItems: 'center', justifyContent: 'center', height: '100%', p: 3, color: '#fff', textAlign: 'center' }}>
        <Icon sx={{ fontSize: 96, opacity: 0.85 }} />
        <Typography variant="h6" component="p" sx={{ wordBreak: 'break-word' }}>
          {name}
        </Typography>
        <Box component="audio" controls preload="metadata" src={file.url} aria-label={`Play ${name}`} sx={{ width: 'min(520px, 100%)' }}>
          Your browser cannot play this audio. Use Download instead.
        </Box>
      </Stack>
    );
  }
  if (kind === 'video') {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', height: '100%', p: { xs: 0, sm: 2 } }}>
        <Box component="video" controls playsInline preload="metadata" src={file.url} aria-label={name} sx={{ maxWidth: '100%', maxHeight: '80vh', bgcolor: '#000' }}>
          Your browser cannot play this video. Use Download instead.
        </Box>
      </Box>
    );
  }
  return (
    <Box sx={{ width: '100%', height: '100%', bgcolor: '#fff' }}>
      <Box component="object" data={file.url} type="application/pdf" aria-label={name} sx={{ width: '100%', height: '100%', minHeight: '60vh', display: 'block' }}>
        <Box sx={{ p: 4, textAlign: 'center' }}>
          <Typography sx={{ mb: 2 }}>This browser cannot show the PDF here.</Typography>
          <Button variant="contained" href={file.url} download={name} startIcon={<DownloadOutlinedIcon />}>
            Download PDF
          </Button>
        </Box>
      </Box>
    </Box>
  );
}

export default function MediaViewer({ files, index, folderName, onIndex, onClose, onCopyUrl, onRename, onDelete }: MediaViewerProps) {
  const theme = useTheme();
  const small = useMediaQuery(theme.breakpoints.down('md'));
  const file = index !== null ? files[index] : undefined;
  const [zoom, setZoom] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setZoom(false);
    setEditing(false);
    setNameError(null);
    setName(file ? fileName(file) : '');
  }, [file]);

  if (!file || index === null) return <Dialog open={false} />;

  const kind = kindOf(file);
  const hasPrev = index > 0;
  const hasNext = index < files.length - 1;

  const onKeyDown = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest('input, textarea, audio, video, object, [contenteditable="true"]')) return;
    if (e.key === 'ArrowLeft' && hasPrev) {
      e.preventDefault();
      onIndex(index - 1);
    } else if (e.key === 'ArrowRight' && hasNext) {
      e.preventDefault();
      onIndex(index + 1);
    }
  };

  const saveName = async () => {
    const v = name.trim();
    if (!v) return setNameError('Name is required');
    if (v.length > 80) return setNameError('Keep the name under 80 characters');
    if (/[/\\:*?"<>|]/.test(v)) return setNameError('Names cannot contain / \\ : * ? " < > |');
    setSaving(true);
    try {
      await onRename(file, v);
      setEditing(false);
      setNameError(null);
    } catch (err) {
      setNameError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const navButton = (dir: 'prev' | 'next') => {
    const enabled = dir === 'prev' ? hasPrev : hasNext;
    return (
      <Tooltip title={dir === 'prev' ? 'Previous (←)' : 'Next (→)'}>
        <span>
          <IconButton
            aria-label={dir === 'prev' ? 'Previous file' : 'Next file'}
            disabled={!enabled}
            onClick={() => onIndex(dir === 'prev' ? index - 1 : index + 1)}
            sx={{ color: '#fff', bgcolor: 'rgba(0,0,0,0.45)', '&:hover': { bgcolor: 'rgba(0,0,0,0.65)' }, '&.Mui-disabled': { color: 'rgba(255,255,255,0.35)' } }}
          >
            {dir === 'prev' ? <ChevronLeftIcon /> : <ChevronRightIcon />}
          </IconButton>
        </span>
      </Tooltip>
    );
  };

  const detail = (label: string, value: React.ReactNode) => (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>
        {value}
      </Typography>
    </Box>
  );

  return (
    <Dialog
      open
      onClose={onClose}
      fullScreen={small}
      maxWidth={false}
      onKeyDown={onKeyDown}
      aria-labelledby="media-viewer-title"
      slotProps={{ paper: { sx: { width: { md: 'min(1280px, 94vw)' }, height: { md: '90vh' }, overflow: 'hidden', m: { md: 2 } } } }}
    >
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, height: '100%', minHeight: 0 }}>
        <Box sx={{ position: 'relative', flex: 1, minHeight: { xs: '45vh', md: 0 }, bgcolor: kind === 'document' ? '#525659' : '#0b1626', display: 'flex' }}>
          <Box sx={{ flex: 1, minWidth: 0, minHeight: 0, p: kind === 'image' && !zoom ? { xs: 1, sm: 3 } : 0 }}>
            <Preview file={file} zoom={zoom} onZoom={() => setZoom((z) => !z)} />
          </Box>
          <Box sx={{ position: 'absolute', top: '50%', left: 8, transform: 'translateY(-50%)' }}>{navButton('prev')}</Box>
          <Box sx={{ position: 'absolute', top: '50%', right: 8, transform: 'translateY(-50%)' }}>{navButton('next')}</Box>
          {kind === 'image' && (
            <Box sx={{ position: 'absolute', bottom: 8, right: 8 }}>
              <Tooltip title={zoom ? 'Fit to screen' : 'Actual size'}>
                <IconButton
                  aria-label={zoom ? 'Fit image to screen' : 'Show image at actual size'}
                  aria-pressed={zoom}
                  onClick={() => setZoom((z) => !z)}
                  sx={{ color: '#fff', bgcolor: 'rgba(0,0,0,0.45)', '&:hover': { bgcolor: 'rgba(0,0,0,0.65)' } }}
                >
                  {zoom ? <ZoomOutIcon /> : <ZoomInIcon />}
                </IconButton>
              </Tooltip>
            </Box>
          )}
        </Box>

        <Box component="aside" aria-label="File details" sx={{ width: { md: 340 }, flexShrink: 0, display: 'flex', flexDirection: 'column', borderLeft: { md: 1 }, borderTop: { xs: 1, md: 0 }, borderColor: 'divider', overflow: 'auto', bgcolor: 'background.paper' }}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, p: 2, pb: 1 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="caption" color="text.secondary">
                {index + 1} of {files.length}
              </Typography>
              {editing ? (
                <Box
                  component="form"
                  noValidate
                  onSubmit={(e: React.FormEvent) => {
                    e.preventDefault();
                    void saveName();
                  }}
                  sx={{ mt: 0.5 }}
                >
                  <TextField
                    size="small"
                    label="File name"
                    value={name}
                    autoFocus
                    fullWidth
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setEditing(false);
                        setName(fileName(file));
                        setNameError(null);
                      }
                    }}
                    error={!!nameError}
                    helperText={nameError ?? 'Only changes the name shown here; the URL stays the same.'}
                  />
                  <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
                    <Button type="submit" size="small" variant="contained" disabled={saving} startIcon={saving ? <CircularProgress size={14} color="inherit" /> : undefined}>
                      Save
                    </Button>
                    <Button size="small" color="inherit" onClick={() => setEditing(false)} disabled={saving}>
                      Cancel
                    </Button>
                  </Box>
                </Box>
              ) : (
                <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
                  <Typography id="media-viewer-title" variant="h6" component="h2" sx={{ wordBreak: 'break-word', flex: 1 }}>
                    {fileName(file)}
                  </Typography>
                  <Tooltip title="Rename">
                    <IconButton size="small" aria-label="Rename file" onClick={() => setEditing(true)}>
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Box>
              )}
            </Box>
            <IconButton aria-label="Close viewer" onClick={onClose} edge="end">
              <CloseIcon />
            </IconButton>
          </Box>
          <Divider />
          <Stack spacing={1.5} sx={{ p: 2 }}>
            {detail('Type', `${KIND_META[kind].label} · ${file.mime}`)}
            {detail('Size', formatBytes(file.size))}
            {detail('Uploaded', formatDateTime(file.createdAt))}
            {detail('Folder', folderName)}
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                URL
              </Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Typography variant="body2" sx={{ flex: 1, minWidth: 0, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5, wordBreak: 'break-all' }}>
                  {absoluteUrl(file.url)}
                </Typography>
                <Tooltip title="Copy URL">
                  <IconButton size="small" aria-label="Copy URL" onClick={() => onCopyUrl(file)}>
                    <ContentCopyOutlinedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </Box>
            </Box>
          </Stack>
          <Box sx={{ mt: 'auto', p: 2, display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            <Button variant="contained" startIcon={<DownloadOutlinedIcon />} href={file.url} download={fileName(file)}>
              Download
            </Button>
            <Button color="secondary" endIcon={<OpenInNewIcon />} href={file.url} target="_blank" rel="noopener">
              Open
              <Box component="span" sx={visuallyHidden}>
                (opens in a new tab)
              </Box>
            </Button>
            <Button color="inherit" startIcon={<DeleteOutlineIcon />} onClick={() => onDelete(file)} sx={{ '&:hover': { color: 'primary.main' } }}>
              Delete
            </Button>
          </Box>
        </Box>
      </Box>
    </Dialog>
  );
}

const visuallyHidden = { border: 0, clip: 'rect(0 0 0 0)', height: '1px', margin: '-1px', overflow: 'hidden', padding: 0, position: 'absolute', whiteSpace: 'nowrap', width: '1px' } as const;
