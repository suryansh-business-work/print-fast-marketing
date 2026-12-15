import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import * as yup from 'yup';
import { ApiError } from '../api/client';

/** Shared react-hook-form options for every form in the portal. */
export const FORM_MODES = { mode: 'onTouched', reValidateMode: 'onChange' } as const;

/**
 * Map an ApiError's `details` onto form fields. Returns true when at least one
 * field error was applied (so the caller can skip a generic alert).
 */
export function applyServerErrors<T extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<T>,
  fields: readonly string[],
): boolean {
  if (!(err instanceof ApiError) || !err.details) return false;
  let applied = false;
  for (const [key, message] of Object.entries(err.details)) {
    if (fields.includes(key)) {
      setError(key as Path<T>, { type: 'server', message }, { shouldFocus: !applied });
      applied = true;
    }
  }
  return applied;
}

export const passwordRule = yup
  .string()
  .required('Password is required')
  .min(8, 'Use at least 8 characters')
  .matches(/[A-Za-z]/, 'Include at least one letter')
  .matches(/[0-9]/, 'Include at least one number');

export const confirmRule = (ref: string) =>
  yup
    .string()
    .required('Please confirm the password')
    .oneOf([yup.ref(ref)], 'Passwords do not match');

export const emailRule = yup.string().trim().required('Email is required').email('Enter a valid email address');
