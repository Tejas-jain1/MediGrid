import { Sparkles, X, CheckCircle2, Cpu } from 'lucide-react';

export default function AiInsightModal({ open, onClose, loading, insight, error }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-teal-50 p-2 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                MediGrid AI Operational Explanation
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Administrative inventory & supply-chain decision support
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5">
          {loading && (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
              <p className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-300">
                Analyzing inventory context via backend AI service...
              </p>
            </div>
          )}

          {error && !loading && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
              {error}
            </div>
          )}

          {insight && !loading && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                    insight.provider === 'gemini'
                      ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <Cpu className="h-3.5 w-3.5" />
                  {insight.provider === 'gemini'
                    ? `Gemini API (${insight.model})`
                    : 'Rule-Based Decision Fallback'}
                </span>
              </div>

              <div>
                <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {insight.headline}
                </h4>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {insight.summary}
                </p>
              </div>

              {insight.actionSteps?.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Recommended Administrative Steps
                  </p>
                  <ul className="space-y-2">
                    {insight.actionSteps.map((step, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200"
                      >
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {insight.note && (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">{insight.note}</p>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-100 px-5 py-3 dark:border-slate-800">
          <button
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
