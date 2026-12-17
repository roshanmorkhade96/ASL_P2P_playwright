// Single-series horizontal bar chart (dataviz skill specs): bars <= 24px with a 4px rounded data end, square at the
// baseline; hairline solid grid; one value at each bar tip; hover tooltip; and a table view for every chart.
import { BarChart3, TableIcon } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, Table, Td, Th } from './ui/primitives';

export interface BarDatum {
  label: string;
  value: number;
  /** Extra line for the tooltip and the table (e.g. "12 of 15 eligible"). */
  detail?: string;
  onSelect?: () => void;
}

interface Props {
  data: BarDatum[];
  valueLabel: string; // column header in the table view and the tooltip
  format?: (v: number) => string;
  domainMax?: number; // e.g. 100 for percentages
  labelWidth?: number;
  ariaLabel: string;
}

function ChartTooltip({
  active,
  payload,
  valueLabel,
  format,
}: {
  active?: boolean;
  payload?: { payload: BarDatum }[];
  valueLabel: string;
  format: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-ink">{d.label}</p>
      <p className="mt-0.5 text-ink-2">
        {valueLabel}: <span className="font-medium text-ink tabular-nums">{format(d.value)}</span>
      </p>
      {d.detail && <p className="text-ink-2">{d.detail}</p>}
      {d.onSelect && <p className="mt-1 text-ink-3">Click to open</p>}
    </div>
  );
}

export function HBarChart({
  data,
  valueLabel,
  format = (v) => v.toLocaleString(),
  domainMax,
  labelWidth = 140,
  ariaLabel,
}: Props) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const height = Math.max(80, data.length * 30 + 28);

  return (
    <div>
      <div className="mb-1 flex justify-end">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setView(view === 'chart' ? 'table' : 'chart')}
          aria-pressed={view === 'table'}
          aria-label={view === 'chart' ? `Show ${ariaLabel} as a table` : `Show ${ariaLabel} as a chart`}
        >
          {view === 'chart' ? (
            <TableIcon className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <BarChart3 className="h-3.5 w-3.5" aria-hidden />
          )}
          {view === 'chart' ? 'Table' : 'Chart'}
        </Button>
      </div>
      {view === 'table' ? (
        <Table aria-label={ariaLabel}>
          <thead>
            <tr>
              <Th>Item</Th>
              <Th className="text-right">{valueLabel}</Th>
              {data.some((d) => d.detail) && <Th>Detail</Th>}
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label}>
                <Td>
                  {d.onSelect ? (
                    <button className="cursor-pointer text-accent hover:underline" onClick={d.onSelect}>
                      {d.label}
                    </button>
                  ) : (
                    d.label
                  )}
                </Td>
                <Td className="text-right tabular-nums">{format(d.value)}</Td>
                {data.some((x) => x.detail) && <Td className="text-ink-2">{d.detail ?? ''}</Td>}
              </tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <div role="img" aria-label={`${ariaLabel} (bar chart; a table view is available)`} style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 0, right: 48, bottom: 0, left: 0 }}
              barCategoryGap={6}
            >
              <CartesianGrid horizontal={false} stroke="var(--grid)" strokeWidth={1} />
              <XAxis
                type="number"
                domain={[0, domainMax ?? 'auto']}
                tick={{ fill: 'var(--ink-2)', fontSize: 11 }}
                tickFormatter={(v: number) => format(v)}
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={labelWidth}
                tick={{ fill: 'var(--ink)', fontSize: 12 }}
                axisLine={{ stroke: 'var(--grid)' }}
                tickLine={false}
                interval={0}
              />
              <Tooltip
                cursor={{ fill: 'var(--surface-2)' }}
                content={<ChartTooltip valueLabel={valueLabel} format={format} />}
                isAnimationActive={false}
              />
              <Bar
                dataKey="value"
                fill="var(--series-1)"
                barSize={16}
                radius={[0, 4, 4, 0]}
                isAnimationActive={false}
                cursor={data.some((d) => d.onSelect) ? 'pointer' : undefined}
                onClick={(_entry: unknown, index: number) => data[index]?.onSelect?.()}
              >
                <LabelList
                  dataKey="value"
                  position="right"
                  formatter={(v: unknown) => format(Number(v))}
                  style={{ fill: 'var(--ink)', fontSize: 12 }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
