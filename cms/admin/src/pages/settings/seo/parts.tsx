import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { Box, Card, CardContent, FormControlLabel, Switch, Typography } from '@mui/material';

export function SettingsSection({ id, title, description, children }: { id: string; title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card id={id} component="section" aria-labelledby={`${id}-title`} sx={{ scrollMarginTop: 88 }}>
      <CardContent sx={{ p: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
        <Typography id={`${id}-title`} variant="h6" component="h2">
          {title}
        </Typography>
        {description && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 820 }}>
            {description}
          </Typography>
        )}
        <Box sx={{ mt: 2.5 }}>{children}</Box>
      </CardContent>
    </Card>
  );
}

export function SwitchRow<T extends FieldValues>({ control, name, title, description }: { control: Control<T>; name: FieldPath<T>; title: string; description?: React.ReactNode }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <FormControlLabel
          sx={{ alignItems: 'flex-start', ml: 0, gap: 1 }}
          control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} onBlur={field.onBlur} sx={{ mt: -0.5 }} />}
          label={
            <Box>
              <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
              {description && (
                <Typography variant="body2" color="text.secondary">
                  {description}
                </Typography>
              )}
            </Box>
          }
        />
      )}
    />
  );
}
