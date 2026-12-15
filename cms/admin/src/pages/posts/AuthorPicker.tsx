import { useEffect, useState } from 'react';
import { Autocomplete, Avatar, Box, Chip, CircularProgress, createFilterOptions, TextField, Typography } from '@mui/material';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import { api, errorMessage } from '../../api/client';
import { useNotify } from '../../components/Notify';
import type { Author, PostAuthor } from '../../types';
import { brand } from '../../theme';
import { initialsOf } from '../authors/authorForm';

type Option = PostAuthor & { create?: string };

const filter = createFilterOptions<Option>({ stringify: (o) => `${o.name} ${o.role ?? ''}` });

/** Multi-author picker: existing authors, plus "Add “name” as a new author". */
export default function AuthorPicker({
  value,
  onChange,
  onBlur,
  inputRef,
  error,
  max = 5,
  defaultName,
  onDefault,
}: {
  value: PostAuthor[];
  onChange: (next: PostAuthor[]) => void;
  onBlur?: () => void;
  inputRef?: React.Ref<HTMLInputElement>;
  error?: string;
  max?: number;
  /** Selected automatically on a new post when an author with this name exists. */
  defaultName?: string;
  /** Receives that default (so the form can treat it as unchanged); falls back to onChange. */
  onDefault?: (next: PostAuthor[]) => void;
}) {
  const notify = useNotify();
  const [options, setOptions] = useState<PostAuthor[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [input, setInput] = useState('');

  useEffect(() => {
    api
      .get<{ items: Author[] }>('/authors')
      .then((r) => setOptions(r.items.map(({ id, name, slug, avatar, role }) => ({ id, name, slug, avatar, role }))))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  // New post: pre-select the signed-in admin when they are already an author.
  useEffect(() => {
    if (!defaultName || value.length || !options.length) return;
    const me = options.find((o) => o.name.toLowerCase() === defaultName.toLowerCase());
    if (me) (onDefault ?? onChange)([me]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, defaultName]);

  const create = async (name: string) => {
    setCreating(true);
    try {
      const { author } = await api.post<{ author: Author }>('/authors', { name });
      const card: PostAuthor = { id: author.id, name: author.name, slug: author.slug, avatar: author.avatar, role: author.role };
      setOptions((prev) => [...prev, card].sort((a, b) => a.name.localeCompare(b.name)));
      onChange([...value, card]);
      notify(`Author “${author.name}” added`);
    } catch (err) {
      notify(errorMessage(err, 'Could not add the author'), 'error');
    } finally {
      setCreating(false);
      setInput('');
    }
  };

  const full = value.length >= max;

  return (
    <Autocomplete<Option, true, false, false>
      multiple
      filterSelectedOptions
      options={options}
      loading={loading}
      value={value}
      inputValue={input}
      onInputChange={(_, v, reason) => reason !== 'reset' && setInput(v)}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionLabel={(o) => o.name}
      getOptionDisabled={() => full}
      filterOptions={(opts, state) => {
        const found = filter(opts, state);
        const typed = state.inputValue.trim();
        const exists = [...opts, ...value].some((o) => o.name.toLowerCase() === typed.toLowerCase());
        if (typed && !exists && !full) found.push({ id: `__create__${typed}`, name: typed, slug: '', avatar: '', role: '', create: typed });
        return found;
      }}
      onChange={(_, next) => {
        const pending = next.find((o) => o.create);
        const kept = next.filter((o) => !o.create).slice(0, max) as PostAuthor[];
        if (pending?.create) {
          onChange(kept);
          void create(pending.create);
        } else {
          onChange(kept);
        }
      }}
      onBlur={onBlur}
      renderOption={({ key, ...props }, o) => (
        <Box component="li" key={key} {...props} sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
          {o.create ? (
            <>
              <PersonAddAltOutlinedIcon fontSize="small" sx={{ color: 'primary.main', mx: 0.5 }} />
              <Typography>
                Add “<strong>{o.create}</strong>” as a new author
              </Typography>
            </>
          ) : (
            <>
              <Avatar src={o.avatar || undefined} alt="" sx={{ width: 28, height: 28, fontSize: 12, bgcolor: brand.navy }}>
                {initialsOf(o.name)}
              </Avatar>
              <Box sx={{ minWidth: 0 }}>
                <Typography noWrap>{o.name}</Typography>
                {o.role && (
                  <Typography variant="body2" color="text.secondary" noWrap>
                    {o.role}
                  </Typography>
                )}
              </Box>
            </>
          )}
        </Box>
      )}
      renderValue={(selected, getItemProps) =>
        selected.map((o, index) => {
          const { key, ...itemProps } = getItemProps({ index });
          return (
            <Chip
              key={key}
              {...itemProps}
              size="small"
              label={o.name}
              avatar={
                <Avatar src={o.avatar || undefined} alt="" sx={{ bgcolor: brand.navy, color: '#fff !important' }}>
                  {initialsOf(o.name)}
                </Avatar>
              }
            />
          );
        })
      }
      renderInput={(params) => (
        <TextField
          {...params}
          inputRef={inputRef}
          label="Authors"
          placeholder={full ? '' : value.length ? 'Add another' : 'Search or add an author'}
          error={!!error}
          helperText={error ?? (full ? `Up to ${max} authors` : 'First author is shown first on the post')}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              endAdornment: (
                <>
                  {creating && <CircularProgress size={18} aria-label="Adding author" />}
                  {params.slotProps.input.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  );
}
