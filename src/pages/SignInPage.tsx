import { useState } from "react";
import type { FormEvent } from "react";
import { GraduationCap } from "lucide-react";
import { Link } from "react-router-dom";
import { useDomain } from "../hooks/useDomain";
import { useSession } from "../hooks/useSession";
import type { AccountStatus } from "../types";
import { avatarClass, initials } from "../utils/format";
import { cn } from "../utils/cn";

const STATUS_LABEL: Record<AccountStatus, string> = {
  pending: "Pending",
  active: "Active",
  disabled: "Disabled",
  rejected: "Rejected",
};

export function SignInPage() {
  const { signIn } = useSession();
  const { snapshot } = useDomain();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const accounts = snapshot.staffUsers.filter((staff) => staff.deletedAt === null);

  function continueWithEmail(event: FormEvent) {
    event.preventDefault();
    const match = accounts.find((staff) => staff.email.toLowerCase() === email.trim().toLowerCase());
    if (!match) {
      setError("No staff account uses that email.");
      return;
    }
    signIn(match.id);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <GraduationCap className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold text-slate-900">BrightMind Academy</p>
            <p className="text-xs text-slate-500">Internal staff portal</p>
          </div>
        </div>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-slate-900">Sign in</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          This sign-in is simulated for the prototype. The browser stores only a staff id in LocalStorage. It does not
          store a password, and it is not production security.
        </p>
        <ul className="mt-6 space-y-3">
          {accounts.map((account) => {
            const [first = "", last = ""] = account.name.split(" ");
            return (
              <li key={account.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left outline-none hover:border-indigo-200 hover:bg-indigo-50/40 focus-visible:ring-2 focus-visible:ring-indigo-500"
                  onClick={() => signIn(account.id)}
                >
                  <span
                    className={cn(
                      "inline-flex size-10 items-center justify-center rounded-full text-sm font-semibold",
                      avatarClass(account.id),
                    )}
                    aria-hidden="true"
                  >
                    {initials(first, last)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{account.name}</span>
                    <span className="block truncate text-xs text-slate-500">{account.email}</span>
                  </span>
                  <span className="text-right">
                    <span
                      className={cn(
                        "block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                        account.role === "admin" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600",
                      )}
                    >
                      {account.role === "admin" ? "Admin" : "Staff"}
                    </span>
                    <span className="mt-1 block text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      {STATUS_LABEL[account.accountStatus]}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <form className="mt-6 space-y-3 border-t border-slate-100 pt-6" onSubmit={continueWithEmail}>
          <label className="block text-sm font-medium text-slate-700" htmlFor="sign-in-email">
            Or continue with a registered email
          </label>
          <input
            id="sign-in-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError("");
            }}
            className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            placeholder="name@brightmind.academy"
          />
          {error ? <p className="text-sm text-rose-600">{error}</p> : null}
          <button
            type="submit"
            className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Continue
          </button>
        </form>
        <p className="mt-6 text-sm text-slate-600">
          New staff member?{" "}
          <Link to="/register" className="font-medium text-indigo-700 outline-none hover:text-indigo-800 focus-visible:ring-2 focus-visible:ring-indigo-500">
            Create a staff account
          </Link>
        </p>
      </section>
    </main>
  );
}
