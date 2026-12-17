import { Database, FlaskConical } from 'lucide-react';

export default function DemoBanner({ dataSource }) {
  const isDemo = dataSource !== 'supabase';

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-xs ${
        isDemo
          ? 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200'
          : 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200'
      }`}
    >
      <div className="flex items-center gap-2">
        {isDemo ? (
          <FlaskConical className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        ) : (
          <Database className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        )}
        <span>
          {isDemo ? (
            <>
              <strong>Synthetic Demo Data Mode:</strong> Displaying clearly labelled sample PHC inventory,
              expiry windows, and baseline consumption forecasts. Configure{' '}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/60">
                SUPABASE_URL
              </code>{' '}
              in backend{' '}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/60">
                .env
              </code>{' '}
              to connect live PostgreSQL.
            </>
          ) : (
            <>
              <strong>Connected to Supabase PostgreSQL:</strong> Live database mode active.
            </>
          )}
        </span>
      </div>
      <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-semibold shadow-sm dark:bg-slate-900/80 dark:text-slate-200">
        ENIGMA 2.0 • EN2-41
      </span>
    </div>
  );
}
