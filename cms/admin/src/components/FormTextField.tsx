import { Box } from '@mui/material';
import TextField, { type TextFieldProps } from '@mui/material/TextField';
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';

export type FormTextFieldProps<T extends FieldValues> = Omit<TextFieldProps, 'name' | 'value' | 'defaultValue'> & {
  name: FieldPath<T>;
  control: Control<T>;
  /** Shows a live "n / max" counter in the helper line. Validation is left to the schema. */
  counter?: number;
  /** Convert the field value for numeric inputs. */
  numeric?: boolean;
};

/** react-hook-form Controller + MUI TextField with inline error helper text. */
export default function FormTextField<T extends FieldValues>({
  name,
  control,
  counter,
  numeric,
  helperText,
  onBlur,
  onChange,
  ...rest
}: FormTextFieldProps<T>) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const value = field.value ?? '';
        const length = typeof value === 'string' ? value.length : 0;
        const message = fieldState.error?.message ?? helperText;
        const helper =
          counter !== undefined ? (
            <Box component="span" sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
              <span>{message}</span>
              <Box component="span" sx={{ flexShrink: 0, color: length > counter ? 'error.main' : undefined }}>
                {length} / {counter}
              </Box>
            </Box>
          ) : (
            message
          );
        return (
          <TextField
            fullWidth
            {...rest}
            name={field.name}
            inputRef={field.ref}
            value={value}
            onChange={(e) => {
              if (numeric) {
                const raw = e.target.value;
                field.onChange(raw === '' ? '' : Number(raw));
              } else {
                field.onChange(e);
              }
              onChange?.(e);
            }}
            onBlur={(e) => {
              field.onBlur();
              onBlur?.(e);
            }}
            error={!!fieldState.error}
            helperText={helper}
          />
        );
      }}
    />
  );
}
