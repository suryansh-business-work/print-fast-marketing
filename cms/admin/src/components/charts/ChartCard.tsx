import { useState } from 'react';
import { Box, Card, CardContent, IconButton, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';

export interface ChartTable {
  head: string[];
  rows: Array<Array<string | number>>;
}

/** A titled card around one chart, with a "view as a table" switch: every value stays reachable without hover or colour. */
export default function ChartCard({
  title,
  subtitle,
  table,
  children,
  empty,
  action,
}: {
  title: string;
  subtitle?: React.ReactNode;
  table?: ChartTable;
  children: React.ReactNode;
  /** Shown instead of the chart when there is nothing to plot. */
  empty?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ p: { xs: 2, sm: 2.5 }, height: '100%', display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, mb: 1.5 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h2" sx={{ fontSize: '1rem' }}>
              {title}
            </Typography>
            {subtitle && (
              <Typography variant="body2" color="text.secondary">
                {subtitle}
              </Typography>
            )}
          </Box>
          {action}
          {table && !empty && (
            <Tooltip title={asTable ? 'View as chart' : 'View as table'}>
              <IconButton size="small" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable} aria-label={asTable ? `Show ${title} as a chart` : `Show ${title} as a table`}>
                {asTable ? <BarChartOutlinedIcon fontSize="small" /> : <TableChartOutlinedIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
          )}
        </Box>
        <Box sx={{ flex: 1, minHeight: 0 }}>
          {empty ? (
            <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
              {empty}
            </Typography>
          ) : asTable && table ? (
            <TableContainer sx={{ maxHeight: 280 }}>
              <Table size="small" stickyHeader aria-label={`${title}, as a table`}>
                <TableHead>
                  <TableRow>
                    {table.head.map((h, i) => (
                      <TableCell key={h} align={i === 0 ? 'left' : 'right'}>
                        {h}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {table.rows.map((r) => (
                    <TableRow key={String(r[0])}>
                      {r.map((c, i) => (
                        <TableCell key={i} align={i === 0 ? 'left' : 'right'} sx={{ fontVariantNumeric: i === 0 ? undefined : 'tabular-nums' }}>
                          {c}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            children
          )}
        </Box>
      </CardContent>
    </Card>
  );
}
