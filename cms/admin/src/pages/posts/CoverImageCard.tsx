import { useEffect, useRef, useState } from 'react';
import { useWatch, type Control, type UseFormGetValues, type UseFormSetValue } from 'react-hook-form';
import { Alert, Box, Button, ButtonBase, CircularProgress, Stack, Typography } from '@mui/material';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import FormTextField from '../../components/FormTextField';
import { useNotify } from '../../components/Notify';
import { uploadMedia } from '../../api/media';
import { errorMessage } from '../../api/client';
import { formatBytes } from '../../utils/format';
import { brand } from '../../theme';
import type { PostForm } from './postForm';

const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif';
const MIN_WIDTH = 1200;
const TARGET_RATIO = 16 / 9;
const MAX_BYTES = 500 * 1024;

export const COVER_GUIDANCE =
  'Recommended 1600×900 px (16:9), at least 1200×630 px. JPG or WebP under 500 KB. Keep text and faces away from the edges; cards crop to 16:9 and social previews to 1.91:1.';

/** Natural size of an image URL (null while loading or when it cannot be read). */
function useImageSize(url: string | null) {
  const [size, setSize] = useState<{ url: string; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!url) return;
    let active = true;
    const img = new Image();
    img.onload = () => active && setSize({ url, w: img.naturalWidth, h: img.naturalHeight });
    img.src = url;
    return () => {
      active = false;
    };
  }, [url]);
  return size && size.url === url ? size : null;
}

function Crop({ src, ratio, label }: { src: string; ratio: string; label: string }) {
  return (
    <Box component="figure" sx={{ m: 0, flex: 1, minWidth: 0 }}>
      <Box component="img" src={src} alt="" sx={{ display: 'block', width: '100%', aspectRatio: ratio, objectFit: 'cover', borderRadius: 2, border: `1px solid ${brand.ink100}`, bgcolor: brand.ink50 }} />
      <Typography component="figcaption" variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
        {label}
      </Typography>
    </Box>
  );
}

export default function CoverImageCard({
  control,
  setValue,
  getValues,
}: {
  control: Control<PostForm>;
  setValue: UseFormSetValue<PostForm>;
  getValues: UseFormGetValues<PostForm>;
}) {
  const notify = useNotify();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  // File size is only known for files uploaded in this session.
  const [uploaded, setUploaded] = useState<{ url: string; size: number } | null>(null);
  const coverImage = useWatch({ control, name: 'coverImage' });
  const dims = useImageSize(coverImage);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const media = await uploadMedia(file);
      setUploaded({ url: media.url, size: media.size });
      setValue('coverImage', media.url, { shouldDirty: true, shouldValidate: true });
      if (!getValues('coverImageAlt')) {
        setValue('coverImageAlt', getValues('title') || media.originalName.replace(/\.[^.]+$/, ''), { shouldDirty: true, shouldValidate: true });
      }
    } catch (err) {
      notify(errorMessage(err, 'Cover upload failed'), 'error');
    } finally {
      setUploading(false);
    }
  };

  const warnings: string[] = [];
  if (coverImage && dims) {
    if (dims.w < MIN_WIDTH) warnings.push(`This image is ${dims.w}×${dims.h} px. Use one at least ${MIN_WIDTH} px wide so it stays sharp.`);
    const ratio = dims.w / dims.h;
    if (Math.abs(ratio / TARGET_RATIO - 1) > 0.1) {
      warnings.push(`This image is ${ratio.toFixed(2)}:1 rather than 16:9 (1.78:1), so cards will crop part of it. Check the previews below.`);
    }
  }
  if (coverImage && uploaded?.url === coverImage && uploaded.size > MAX_BYTES) {
    warnings.push(`This file is ${formatBytes(uploaded.size)}. Under 500 KB keeps the page fast; try a compressed JPG or WebP.`);
  }

  return (
    <Stack spacing={2}>
      <input
        ref={inputRef}
        hidden
        type="file"
        accept={ACCEPT}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {coverImage ? (
        <>
          <Box sx={{ position: 'relative', borderRadius: 3, overflow: 'hidden', border: `1px solid ${brand.ink100}`, bgcolor: brand.ink50 }}>
            <Box component="img" src={coverImage} alt="" sx={{ display: 'block', width: '100%', maxHeight: 260, objectFit: 'contain' }} />
            {uploading && (
              <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', bgcolor: 'rgba(255,255,255,0.7)' }}>
                <CircularProgress aria-label="Uploading cover image" />
              </Box>
            )}
          </Box>
          <Typography variant="body2" color="text.secondary">
            {dims ? `${dims.w} × ${dims.h} px` : 'Reading image size…'}
            {uploaded?.url === coverImage ? ` · ${formatBytes(uploaded.size)}` : ''}
          </Typography>
          <Box sx={{ display: 'flex', gap: 1.5 }} aria-label="How the cover will be cropped" role="group">
            <Crop src={coverImage} ratio="16 / 9" label="Cards (16:9)" />
            <Crop src={coverImage} ratio="1.91 / 1" label="Social previews (1.91:1)" />
          </Box>
        </>
      ) : (
        <ButtonBase
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          sx={{
            display: 'grid',
            placeItems: 'center',
            width: '100%',
            aspectRatio: '16 / 9',
            borderRadius: 3,
            border: `2px dashed ${brand.ink200}`,
            bgcolor: brand.ink50,
            color: 'text.secondary',
            textAlign: 'center',
            '&:hover': { borderColor: 'primary.main', color: 'primary.main' },
            '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
          }}
        >
          {uploading ? (
            <CircularProgress aria-label="Uploading cover image" />
          ) : (
            <Box>
              <AddPhotoAlternateOutlinedIcon sx={{ fontSize: 36 }} />
              <Typography sx={{ fontWeight: 600 }}>Upload cover image</Typography>
              <Typography variant="body2">JPG, PNG, WebP, GIF or AVIF · max 10 MB</Typography>
            </Box>
          )}
        </ButtonBase>
      )}

      <Typography variant="body2" color="text.secondary">
        {COVER_GUIDANCE}
      </Typography>

      {warnings.length > 0 && (
        <Alert severity="warning" role="status">
          {warnings.length === 1 ? (
            warnings[0]
          ) : (
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </Box>
          )}
        </Alert>
      )}

      {coverImage && (
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button size="small" startIcon={<SwapHorizIcon />} disabled={uploading} onClick={() => inputRef.current?.click()}>
            Replace
          </Button>
          <Button
            size="small"
            color="inherit"
            startIcon={<DeleteOutlineIcon />}
            onClick={() => {
              setValue('coverImage', null, { shouldDirty: true, shouldValidate: true });
              setValue('coverImageAlt', '', { shouldDirty: true, shouldValidate: true });
              setUploaded(null);
            }}
          >
            Remove
          </Button>
        </Box>
      )}
      <FormTextField
        control={control}
        name="coverImageAlt"
        label="Alt text"
        required={!!coverImage}
        disabled={!coverImage}
        counter={200}
        placeholder="What the image shows"
        helperText={coverImage ? 'Describe the image for screen readers and search engines' : 'Add a cover image first'}
      />
    </Stack>
  );
}
