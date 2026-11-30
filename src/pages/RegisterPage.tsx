import { useState } from "react";
import type { FormEvent } from "react";
import { GraduationCap } from "lucide-react";
import { Link } from "react-router-dom";
import { useDomain } from "../hooks/useDomain";
import { useSession } from "../hooks/useSession";

export function RegisterPage() {
  const { registerStaff } = useDomain();
  const { signIn } = useSession();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    try {
      const account = registerStaff({ name, email });
      signIn(account.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Registration could not be saved.");
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <GraduationCap className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold text-slate-900">BrightMind Academy</p>
            <p className="text-xs text-slate-500">Staff registration</p>
          </div>
        </div>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-slate-900">Create a staff account</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          New accounts stay pending until an admin approves them. You cannot register yourself as an admin. No password
          is stored. This registration is simulated and is not production security.
        </p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="register-name">
              Full name
            </label>
            <input
              id="register-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="register-email">
              Email
            </label>
            <input
              id="register-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              required
            />
          </div>
          {error ? <p className="text-sm text-rose-600">{error}</p> : null}
          <button
            type="submit"
            className="inline-flex h-10 items-center rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white outline-none hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Submit registration
          </button>
        </form>
        <p className="mt-6 text-sm text-slate-600">
          <Link to="/login" className="font-medium text-indigo-700 outline-none hover:text-indigo-800 focus-visible:ring-2 focus-visible:ring-indigo-500">
            Back to sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
