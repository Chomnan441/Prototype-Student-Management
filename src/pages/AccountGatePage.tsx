import { GraduationCap } from "lucide-react";
import { useSession } from "../hooks/useSession";
import type { AccountStatus } from "../types";

export function AccountGatePage({ status }: { status: AccountStatus }) {
  const { user, signOut } = useSession();
  const copy =
    status === "pending"
      ? "An admin still needs to approve this registration. Pending accounts cannot open student records."
      : status === "rejected"
        ? "An admin rejected this registration. This account cannot open student records."
        : "An admin disabled this account. It cannot open student records until it is enabled again.";
  const title = status === "pending" ? "Waiting for approval" : status === "rejected" ? "Registration rejected" : "Account disabled";

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <GraduationCap className="size-5" aria-hidden="true" />
          </span>
          <p className="text-sm font-semibold text-slate-900">BrightMind Academy</p>
        </div>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">{copy}</p>
        <p className="mt-4 text-sm text-slate-700">
          Signed in as <span className="font-medium">{user?.name}</span>
        </p>
        <button
          type="button"
          className="mt-6 inline-flex h-10 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500"
          onClick={signOut}
        >
          Sign out
        </button>
      </section>
    </main>
  );
}
