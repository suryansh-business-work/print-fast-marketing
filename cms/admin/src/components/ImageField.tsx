import { useId, useRef, useState } from 'react';
import { useController, type Control, type FieldPath, type FieldValues, type PathValue } from 'react-hook-form';
import { Box, Button, ButtonBase, CircularProgress, FormHelperText, Typography } from '@mui/material';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import FormTextField from './FormTextField';
import { useNotify } from './Notify';
import { uploadMedia } from '../api/media';
import { errorMessage } from '../api/client';
import { brand } from '../theme';

const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif';

export interface ImageFieldProps<T extends FieldValues> {
  control: Control<T>;
  /** Field holding the image URL ('' = none). */
  name: FieldPath<T>;
  /** Optional field for the alt text, shown under the preview. */
  altName?: FieldPath<T>;
  label: string;
  /** Used as the alt text when the user has not written one yet. */
  defaultAlt?: () => string;
  aspectRatio?: string;
  required?: boolean;
  disabled?: boolean;
  /** Smaller drop zone for repeaters. */
  compact?: boolean;
}

/** Image URL field with upload, preview, replace, remove and alt text (same pattern as the post cover image). */
export default function ImageField<T extends FieldValues>({
  control,
  name,
  altName,
  label,
  defaultAlt,
  aspectRatio = '16 / 9',
  required,
  disabled,
  compact,
}: ImageFieldProps<T>) {
  const notify = useNotify();
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const { field, fieldState } = useController({ control, name });
  const alt = useController({ control, name: (altName ?? name) as FieldPath<T> });
  const url = (field.value as string) || '';

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      field.onChange(uploaded.url as PathValue<T, FieldPath<T>>);
      if (altName && !alt.field.value) {
        alt.field.onChange((defaultAlt?.() || uploaded.originalName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')) as PathValue<T, FieldPath<T>>);
      }
    } catch (err) {
      notify(errorMessage(err, 'Image upload failed'), 'error');
    } finally {
      setUploading(false);
      field.onBlur();
    }
  };

  const browse = () => inputRef.current?.click();

  return (
    <Box role="group" aria-labelledby={labelId}>
      <input
        ref={inputRef}
        hidden
        type="file"
        accept={ACCEPT}
        disabled={disabled || uploading}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Typography id={labelId} variant="subtitle2" sx={{ mb: 1 }}>
        {label}
        {required && (
          <Box component="span" aria-hidden sx={{ color: 'error.main' }}>
            {' '}
            *
          </Box>
        )}
      </Typography>
      {url ? (
        <Box sx={{ position: 'relative', borderRadius: 3, overflow: 'hidden', border: `1px solid ${brand.ink100}`, maxWidth: compact ? 320 : undefined }}>
          <Box component="img" src={url} alt="" sx={{ display: 'block', width: '100%', aspectRatio, objectFit: 'cover', bgcolor: brand.ink50 }} />
          {uploading && (
            <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', bgcolor: 'rgba(255,255,255,0.7)' }}>
              <CircularProgress aria-label="Uploading image" />
            </Box>
          )}
        </Box>
      ) : (
        <ButtonBase
          ref={field.ref}
          onClick={browse}
          disabled={disabled || uploading}
          aria-invalid={!!fieldState.error || undefined}
          sx={{
            display: 'grid',
            placeItems: 'center',
            width: '100%',
            aspectRatio: compact ? undefined : aspectRatio,
            minHeight: compact ? 96 : undefined,
            p: 2,
            borderRadius: 3,
            border: '2px dashed',
            borderColor: fieldState.error ? 'error.main' : brand.ink200,
            bgcolor: brand.ink50,
            color: fieldState.error ? 'error.main' : 'text.secondary',
            textAlign: 'center',
            '&:hover': { borderColor: 'primary.main', color: 'primary.main' },
            '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
          }}
        >
          {uploading ? (
            <CircularProgress aria-label="Uploading image" />
          ) : (
            <Box>
              <AddPhotoAlternateOutlinedIcon sx={{ fontSize: compact ? 28 : 36 }} />
              <Typography sx={{ fontWeight: 600 }}>Upload image</Typography>
              {!compact && <Typography variant="body2">JPG, PNG, WebP, GIF or AVIF · max 10 MB</Typography>}
            </Box>
          )}
        </ButtonBase>
      )}
      {fieldState.error?.message && <FormHelperText error>{fieldState.error.message}</FormHelperText>}
      {url && (
        <Box sx={{ display: 'flex', gap: 1, mt: 1, flexWrap: 'wrap' }}>
          <Button size="small" startIcon={<SwapHorizIcon />} disabled={disabled || uploading} onClick={browse}>
            Replace
          </Button>
          <Button
            size="small"
            color="inherit"
            startIcon={<DeleteOutlineIcon />}
            disabled={disabled || uploading}
            onClick={() => {
              field.onChange('' as PathValue<T, FieldPath<T>>);
              if (altName) alt.field.onChange('' as PathValue<T, FieldPath<T>>);
            }}
          >
            Remove
          </Button>
        </Box>
      )}
      {altName && (
        <Box sx={{ mt: 1.5 }}>
          <FormTextField control={control} name={altName} label="Alt text" size="small" disabled={!url} placeholder="What the image shows" helperText="Describes the image for screen readers and search engines" />
        </Box>
      )}
    </Box>
  );
}
