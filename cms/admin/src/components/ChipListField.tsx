import { useState } from 'react';
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { Autocomplete, Chip, TextField } from '@mui/material';

export interface ChipListFieldProps<T extends FieldValues> {
  control: Control<T>;
  /** A string[] field. */
  name: FieldPath<T>;
  label: string;
  placeholder?: string;
  helperText?: React.ReactNode;
  /** Most entries allowed. */
  max?: number;
  /** Suggestions shown in the dropdown. */
  options?: string[];
  /** Return a message to reject an entry before it is added. */
  check?: (value: string) => string | undefined;
  disabled?: boolean;
}

/** Free-text chips for a string[] field: type, press Enter or comma; paste several separated by commas or new lines. */
export default function ChipListField<T extends FieldValues>({ control, name, label, placeholder, helperText, max, options = [], check, disabled }: ChipListFieldProps<T>) {
  const [input, setInput] = useState('');
  const [rejected, setRejected] = useState<string | null>(null);

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const value: string[] = Array.isArray(field.value) ? field.value : [];
        const errs = fieldState.error as unknown as { message?: string } | Array<{ message?: string } | undefined> | undefined;
        const itemErrors = Array.isArray(errs) ? errs : [];
        const message = rejected ?? (Array.isArray(errs) ? errs.find(Boolean)?.message : errs?.message);
        const full = max !== undefined && value.length >= max;

        const add = (raw: string[]) => {
          const next = [...value];
          for (const part of raw.flatMap((r) => r.split(/[\n,]+/)).map((p) => p.trim()).filter(Boolean)) {
            if (next.includes(part)) continue;
            if (max !== undefined && next.length >= max) {
              setRejected(`Use at most ${max} entries`);
              break;
            }
            const problem = check?.(part);
            if (problem) {
              setRejected(`“${part}”: ${problem}`);
              setInput(part);
              field.onChange(next);
              return;
            }
            next.push(part);
          }
          setRejected(null);
          setInput('');
          field.onChange(next);
        };

        return (
          <Autocomplete
            multiple
            freeSolo
            disabled={disabled}
            options={options.filter((o) => !value.includes(o))}
            value={value}
            inputValue={input}
            onInputChange={(_, v, reason) => {
              if (reason === 'reset') return;
              if (/[,\n]/.test(v)) add([v]);
              else {
                setInput(v);
                if (rejected) setRejected(null);
              }
            }}
            onChange={(_, next, reason) => {
              if (reason === 'createOption' || reason === 'selectOption') {
                const added = (next as string[]).filter((v) => !value.includes(v));
                add(added);
              } else {
                setRejected(null);
                field.onChange(next as string[]);
              }
            }}
            onBlur={() => {
              if (input.trim()) add([input]);
              field.onBlur();
            }}
            renderValue={(items, getItemProps) =>
              items.map((item, index) => {
                const { key, ...rest } = getItemProps({ index });
                const bad = !!itemErrors[index];
                return <Chip key={key} {...rest} size="small" label={item} color={bad ? 'error' : 'default'} variant={bad ? 'outlined' : 'filled'} />;
              })
            }
            renderInput={(params) => (
              <TextField
                {...params}
                inputRef={field.ref}
                label={label}
                placeholder={full ? '' : placeholder}
                error={!!message}
                helperText={message ?? helperText}
              />
            )}
          />
        );
      }}
    />
  );
}
