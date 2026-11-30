import { useDomain } from "../hooks/useDomain";
import { useToast } from "../hooks/useToast";

const ACTIONS = [
  { action: "issue", label: "Issue receipt", note: "Requires the confirmed receipt permission." },
  { action: "payment", label: "Record payment", note: "Requires the proposed payment permission." },
  { action: "cancel", label: "Cancel receipt", note: "Requires the proposed cancellation permission." },
] as const;

export function ReceiptsPage() {
  const { prepareReceipt } = useDomain();
  const { pushToast } = useToast();

  function attempt(action: (typeof ACTIONS)[number]["action"], label: string) {
    try {
      prepareReceipt(action);
      pushToast(`${label} is allowed for this account. The receipt form is not in this prototype yet.`);
    } catch (caught) {
      pushToast(caught instanceof Error ? caught.message : "That action was refused.", "error");
    }
  }

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Receipt Management</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Receipt documents are not built yet. These actions still check the account permission in the service before
          anything can be recorded.
        </p>
      </header>
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-900">Permission checks</h2>
        <ul className="mt-4 space-y-3">
          {ACTIONS.map((item) => (
            <li key={item.action} className="flex flex-col gap-2 border-b border-slate-100 pb-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-slate-600">{item.note}</p>
              <button
                type="button"
                className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500"
                onClick={() => attempt(item.action, item.label)}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
