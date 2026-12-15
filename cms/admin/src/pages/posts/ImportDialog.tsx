import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  Stack,
  Typography,
} from '@mui/material';
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined';
import { api, errorMessage } from '../../api/client';
import type { ImportResult } from '../../types';
import { formatBytes } from '../../utils/format';
import { brand } from '../../theme';

export default function ImportDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'merge' | 'skip'>('skip');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const close = () => {
    if (busy) return;
    setFile(null);
    setError(null);
    setResult(null);
    setMode('skip');
    onClose();
  };

  const submit = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.uploadFile<ImportResult>('/posts/import', file, { mode });
      setResult(res);
      onImported();
    } catch (err) {
      setError(errorMessage(err, 'Import failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} maxWidth="sm" fullWidth>
      <DialogTitle>Import posts</DialogTitle>
      <DialogContent>
        {result ? (
          <Stack spacing={2}>
            <Alert severity="success">Import finished.</Alert>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1.5 }}>
              {(
                [
                  ['Created', result.created],
                  ['Updated', result.updated],
                  ['Skipped', result.skipped],
                  ['Media files', result.media],
                ] as const
              ).map(([label, n]) => (
                <Box key={label} sx={{ p: 2, borderRadius: 2.5, bgcolor: brand.ink50, textAlign: 'center' }}>
                  <Typography variant="h5">{n}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {label}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Stack>
        ) : (
          <Stack spacing={2.5} sx={{ pt: 0.5 }}>
            <Typography color="text.secondary">
              Upload a .zip exported from this CMS (posts.json + media). Posts are matched by slug and images are restored into the media library.
            </Typography>
            <Box
              component="label"
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 2,
                p: 2.5,
                borderRadius: 3,
                border: `2px dashed ${file ? brand.red : brand.ink200}`,
                bgcolor: file ? brand.redTint : brand.ink50,
                cursor: 'pointer',
              }}
            >
              <UploadFileOutlinedIcon color={file ? 'primary' : 'action'} />
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600 }} noWrap>
                  {file ? file.name : 'Choose a .zip file'}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {file ? formatBytes(file.size) : 'Click to browse'}
                </Typography>
              </Box>
              <input
                hidden
                type="file"
                accept=".zip,application/zip,application/x-zip-compressed"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
              />
            </Box>
            <FormControl>
              <FormLabel sx={{ fontWeight: 600, color: 'text.primary' }}>When a post with the same slug already exists</FormLabel>
              <RadioGroup value={mode} onChange={(e) => setMode(e.target.value as 'merge' | 'skip')}>
                <FormControlLabel value="skip" control={<Radio />} label="Skip it (keep the existing post)" />
                <FormControlLabel value="merge" control={<Radio />} label="Merge (overwrite the existing post with the imported one)" />
              </RadioGroup>
            </FormControl>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={close} color="inherit" disabled={busy}>
          {result ? 'Close' : 'Cancel'}
        </Button>
        {!result && (
          <Button variant="contained" onClick={submit} disabled={!file || busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>
            Import
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
