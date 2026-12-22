import { useCallback, useEffect, useState } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  FormControl,
  FormControlLabel,
  FormHelperText,
  FormLabel,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloudOutlinedIcon from '@mui/icons-material/CloudOutlined';
import DnsOutlinedIcon from '@mui/icons-material/DnsOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import LoadingScreen from '../../components/LoadingScreen';
import { useNotify } from '../../components/Notify';
import { api, errorMessage } from '../../api/client';
import { FORM_MODES } from '../../utils/forms';
import { useFeatures } from '../../features/FeaturesContext';
import { brand } from '../../theme';
import { SettingsSection, SwitchRow } from './seo/parts';
import { applyNestedServerErrors } from './seo/seoSettingsForm';

// Server: cms/server/src/lib/storage.ts (same rules), routes/storage.ts (/settings/storage).
interface Values {
  provider: 'vps' | 'imagekit';
  mcpProvider: 'same' | 'vps' | 'imagekit';
  imagekit: { privateKey: string; urlEndpoint: string; folder: string; deleteRemote: boolean };
}

interface Response {
  storage: { provider: Values['provider']; mcpProvider: Values['mcpProvider']; imagekit: { hasKey: boolean; urlEndpoint: string; folder: string; deleteRemote: boolean } };
  counts: { vps: number; imagekit: number };
}

const schema = yup.object({
  provider: yup.string().oneOf(['vps', 'imagekit']).defined(),
  mcpProvider: yup.string().oneOf(['same', 'vps', 'imagekit']).defined(),
  imagekit: yup.object({
    privateKey: yup.string().trim().max(200).defined(),
    urlEndpoint: yup.string().trim().max(200).test('url', 'Use a link like https://ik.imagekit.io/your_id', (v) => !v || /^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(v)).defined(),
    folder: yup.string().trim().max(120).test('folder', 'Use letters, numbers, dashes and slashes, like /printfast', (v) => !v || /^\/?[\w-]+(\/[\w-]+)*\/?$/.test(v)).defined(),
    deleteRemote: yup.boolean().defined(),
  }),
});

const toValues = (r: Response): Values => ({
  provider: r.storage.provider,
  mcpProvider: r.storage.mcpProvider,
  imagekit: { privateKey: '', urlEndpoint: r.storage.imagekit.urlEndpoint, folder: r.storage.imagekit.folder, deleteRemote: r.storage.imagekit.deleteRemote },
});

function Choice({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start', py: 0.5 }}>
      <Box aria-hidden sx={{ color: 'text.secondary', mt: 0.25, display: 'flex' }}>{icon}</Box>
      <Box>
        <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary">{text}</Typography>
      </Box>
    </Box>
  );
}

export default function MediaStorageTab() {
  const { on } = useFeatures();
  const ikOn = on('media.storage.imagekit');
  const mcpOn = on('media.storage.mcp');
  const notify = useNotify();
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testNote, setTestNote] = useState<{ ok: boolean; text: string } | null>(null);

  const { control, handleSubmit, reset, setError: setFieldError, formState } = useForm<Values>({
    ...FORM_MODES,
    resolver: yupResolver(schema) as unknown as Resolver<Values>,
  });

  const load = useCallback(async () => {
    try {
      const r = await api.get<Response>('/settings/storage');
      setData(r);
      reset(toValues(r));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [reset]);
  useEffect(() => void load(), [load]);

  const provider = useWatch({ control, name: 'provider' });
  const mcpProvider = useWatch({ control, name: 'mcpProvider' });
  const typedKey = useWatch({ control, name: 'imagekit.privateKey' });
  const usesImagekit = provider === 'imagekit' || mcpProvider === 'imagekit';

  const onSubmit = async (values: Values) => {
    setError(null);
    try {
      const r = await api.put<Pick<Response, 'storage'>>('/settings/storage', values);
      const next = { ...(data as Response), storage: r.storage };
      setData(next);
      reset(toValues(next));
      setTestNote(null);
      notify('Media storage saved');
    } catch (err) {
      if (!applyNestedServerErrors(err, setFieldError)) setError(errorMessage(err));
    }
  };

  const test = async () => {
    setTesting(true);
    setTestNote(null);
    try {
      await api.post('/settings/storage/imagekit/test', { privateKey: typedKey });
      setTestNote({ ok: true, text: 'ImageKit accepted this key.' });
    } catch (err) {
      setTestNote({ ok: false, text: errorMessage(err) });
    } finally {
      setTesting(false);
    }
  };

  if (!data) return error ? <Alert severity="error">{error}</Alert> : <LoadingScreen />;
  const hasKey = data.storage.imagekit.hasKey;

  return (
    <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)} sx={{ maxWidth: 860 }}>
      <Stack spacing={3}>
        {error && <Alert severity="error">{error}</Alert>}

        <SettingsSection id="storage-default" title="Where new uploads are kept" description="Applies to files you upload in the Media library and in post and page editors. Files already uploaded stay where they are.">
          <Controller
            control={control}
            name="provider"
            render={({ field, fieldState }) => (
              <FormControl error={!!fieldState.error} component="fieldset">
                <FormLabel component="legend" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Default storage</FormLabel>
                <RadioGroup {...field}>
                  <FormControlLabel value="vps" control={<Radio />} sx={{ alignItems: 'flex-start', m: 0, py: 0.5 }} label={<Choice icon={<DnsOutlinedIcon />} title="This server (VPS)" text={`Files are kept on the server and served from print-fast.com/media. ${data.counts.vps} ${data.counts.vps === 1 ? 'file is' : 'files are'} here now.`} />} />
                  {ikOn && (
                    <FormControlLabel value="imagekit" control={<Radio />} sx={{ alignItems: 'flex-start', m: 0, py: 0.5 }} label={<Choice icon={<CloudOutlinedIcon />} title="ImageKit (CDN)" text={`Files are sent to your ImageKit account and served from its fast CDN, so the server stays light. ${data.counts.imagekit} ${data.counts.imagekit === 1 ? 'file is' : 'files are'} there now.`} />} />
                  )}
                </RadioGroup>
                {fieldState.error && <FormHelperText>{fieldState.error.message}</FormHelperText>}
              </FormControl>
            )}
          />
        </SettingsSection>

        {ikOn && (
          <SettingsSection id="storage-imagekit" title="ImageKit connection" description="Find these in your ImageKit dashboard under Developer options.">
            <Stack spacing={2.5}>
              {!usesImagekit && !hasKey && <Alert severity="info">ImageKit is not used yet. Add the key here when you want to switch.</Alert>}
              <Controller control={control} name="imagekit.privateKey" render={({ field, fieldState }) => (
                <TextField
                  {...field}
                  type="password"
                  autoComplete="off"
                  label="Private key"
                  placeholder={hasKey ? '•••••••• saved. Paste a new one to replace it' : 'private_…'}
                  error={!!fieldState.error}
                  helperText={fieldState.error?.message ?? 'Stored encrypted and never shown again. Use the private key, not the public one.'}
                />
              )} />
              <Controller control={control} name="imagekit.urlEndpoint" render={({ field, fieldState }) => (
                <TextField {...field} label="URL endpoint (optional)" placeholder="https://ik.imagekit.io/your_id" error={!!fieldState.error} helperText={fieldState.error?.message ?? 'Needed only if you serve ImageKit from your own domain, so copied files can be read back.'} />
              )} />
              <Controller control={control} name="imagekit.folder" render={({ field, fieldState }) => (
                <TextField {...field} label="Folder in ImageKit" placeholder="/printfast" error={!!fieldState.error} helperText={fieldState.error?.message ?? 'Uploads go into this folder. It is created if it does not exist.'} />
              )} />
              <SwitchRow control={control} name="imagekit.deleteRemote" title="Also delete the file at ImageKit" description="When you delete a file in the Media library, remove it from ImageKit too. Off: it stays in your ImageKit account." />
              <Box>
                <Button variant="outlined" color="secondary" onClick={test} disabled={testing || (!typedKey && !hasKey)} startIcon={testing ? <CircularProgress size={16} color="inherit" /> : <CheckCircleOutlineIcon />}>
                  Test the connection
                </Button>
                <Box aria-live="polite">
                  {testNote && <Alert severity={testNote.ok ? 'success' : 'error'} sx={{ mt: 1.5, wordBreak: 'break-word' }}>{testNote.text}</Alert>}
                </Box>
              </Box>
            </Stack>
          </SettingsSection>
        )}

        {ikOn && mcpOn && (
          <SettingsSection id="storage-mcp" title="Uploads from AI apps" description="Claude, ChatGPT and other apps connected under AI connections can upload images and files from a chat, or from a link. Choose where those go.">
            <Controller
              control={control}
              name="mcpProvider"
              render={({ field }) => (
                <FormControl component="fieldset">
                  <FormLabel component="legend" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Storage for uploads from AI apps</FormLabel>
                  <RadioGroup {...field}>
                    <FormControlLabel value="same" control={<Radio />} label="Same as above" />
                    <FormControlLabel value="vps" control={<Radio />} label="Always this server (VPS)" />
                    <FormControlLabel value="imagekit" control={<Radio />} label="Always ImageKit" />
                  </RadioGroup>
                  <FormHelperText>An AI app can still ask for a specific place in a single upload.</FormHelperText>
                </FormControl>
              )}
            />
          </SettingsSection>
        )}

        <Box>
          <Button type="submit" variant="contained" disabled={formState.isSubmitting || !formState.isDirty} startIcon={formState.isSubmitting ? <CircularProgress size={16} color="inherit" /> : undefined}>
            Save settings
          </Button>
          <Typography variant="caption" sx={{ display: 'block', mt: 1, color: brand.ink500 }}>
            Switching storage never moves or breaks files that are already in use.
          </Typography>
        </Box>
      </Stack>
    </Box>
  );
}
