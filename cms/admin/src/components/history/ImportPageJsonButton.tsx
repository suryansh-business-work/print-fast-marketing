import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, CircularProgress } from '@mui/material';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import { api, errorMessage } from '../../api/client';
import { useNotify } from '../Notify';
import { useFeature } from '../../features/FeaturesContext';

/** Pages list: create a new draft page from a JSON export (Export as JSON in an editor). */
export default function ImportPageJsonButton() {
  const jsonOn = useFeature('pages.importExport');
  const createOn = useFeature('pages.create');
  const on = jsonOn && createOn;
  const notify = useNotify();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  if (!on) return null;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const data = JSON.parse(await file.text()) as unknown;
      const res = await api.post<{ page: { id: string; slug: string } }>('/pages/import-json', { data }, { 'X-PF-Editor': 'json-import' });
      notify(`Imported as a new draft at /${res.page.slug}/`);
      navigate(`/pages/${res.page.id}`);
    } catch (err) {
      notify(err instanceof SyntaxError ? 'That file is not valid JSON' : errorMessage(err), 'error');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <>
      <Button variant="outlined" color="secondary" disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <FileUploadOutlinedIcon />} onClick={() => fileRef.current?.click()}>
        Import JSON
      </Button>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void pick(e.target.files?.[0])} aria-label="Page JSON file to import" />
    </>
  );
}
