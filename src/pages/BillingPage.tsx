import { useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Receipt } from "lucide-react";
import { PdfButtons } from "../components/documents/PdfButtons";
import { InvoicePdf, ReceiptPdf } from "../components/documents/PdfDocuments";
import { EmptyState } from "../components/ui/EmptyState";
import { useAccess } from "../hooks/useAccess";
import { useDomain } from "../hooks/useDomain";
import { useSession } from "../hooks/useSession";
import { useToast } from "../hooks/useToast";
import {
  PAYMENT_METHODS,
  parseBahtToSatang,
  previewInvoice,
  receiptDiscrepancy,
  selectAvailablePrepaidSatang,
  selectBillingOverview,
  selectInvoiceOutstandingSatang,
  selectStudentCoursesMoney,
} from "../services/domain/billing";
import { buildInvoiceDocument, buildReceiptDocument } from "../services/documents/documentModels";
import type { Receipt as ReceiptRecord } from "../types/domain";
import { cn } from "../utils/cn";
import { displayName, formatDate, formatSatang, todayISO } from "../utils/format";

type TabId = "overview" | "outstanding" | "invoices" | "payments" | "receipts";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "outstanding", label: "Outstanding Payments" },
  { id: "invoices", label: "Invoices" },
  { id: "payments", label: "Payments" },
  { id: "receipts", label: "Receipts" },
];

const FIELD = "mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-500";
const BUTTON = "inline-flex h-10 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 outline-none hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500";

export function BillingPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const active: TabId = TABS.some((tab) => tab.id === requested) ? (requested as TabId) : "overview";
  const { snapshot, createInvoice, recordPayment, issueReceipt, cancelReceipt, replaceReceipt } = useDomain();
  const { can } = useAccess();
  const { user } = useSession();
  const { pushToast } = useToast();
  const canInvoice = user?.role === "admin" && user.accountStatus === "active";
  const canPay = can("payments.record");
  const canIssue = can("receipts.issue");
  const canCancel = can("receipts.cancel");
  const studentId = params.get("student") ?? "";

  function selectTab(tab: TabId) {
    const next = new URLSearchParams(params);
    next.set("tab", tab);
    setParams(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = TABS.findIndex((tab) => tab.id === active);
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
    const next = TABS[nextIndex];
    if (!next) return;
    selectTab(next.id);
    document.getElementById(`billing-tab-${next.id}`)?.focus();
  }

  function run(action: () => void): boolean {
    try {
      action();
      return true;
    } catch (caught) {
      pushToast(caught instanceof Error ? caught.message : "That change was refused.", "error");
      return false;
    }
  }

  return (
    <div className="space-y-6 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Billing & Receipts</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Payments are recorded after the money is received outside this portal. Cancelling a receipt does not refund that money.
        </p>
      </header>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div role="tablist" aria-label="Billing sections" className="flex gap-1 overflow-x-auto border-b border-slate-200 px-2" onKeyDown={onKeyDown}>
          {TABS.map((tab) => {
            const selected = tab.id === active;
            return (
              <button
                key={tab.id}
                id={`billing-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`billing-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                className={cn(
                  "shrink-0 border-b-2 px-3 py-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                  selected ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800",
                )}
                onClick={() => selectTab(tab.id)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <div id={`billing-panel-${active}`} role="tabpanel" aria-labelledby={`billing-tab-${active}`} className="p-5">
          {active === "overview" ? <OverviewPanel /> : null}
          {active === "outstanding" ? <OutstandingPanel snapshot={snapshot} /> : null}
          {active === "invoices" ? (
            <InvoicePanel
              snapshot={snapshot}
              studentId={studentId}
              canInvoice={canInvoice}
              onCreate={(input) => run(() => { createInvoice(input); pushToast("Invoice issued."); })}
            />
          ) : null}
          {active === "payments" ? (
            <PaymentPanel
              snapshot={snapshot}
              studentId={studentId}
              canPay={canPay}
              onRecord={(input) => run(() => { recordPayment(input); pushToast("Payment recorded."); })}
            />
          ) : null}
          {active === "receipts" ? (
            <ReceiptPanel
              snapshot={snapshot}
              canIssue={canIssue}
              canCancel={canCancel}
              onIssue={(paymentId) => run(() => { issueReceipt(paymentId); pushToast("Receipt issued."); })}
              onCancel={(receiptId, reason) => run(() => { cancelReceipt(receiptId, reason); pushToast("Receipt cancelled. The payment was kept."); })}
              onReplace={(receiptId, reason) => run(() => { replaceReceipt(receiptId, reason); pushToast("Replacement receipt issued."); })}
            />
          ) : null}
        </div>
      </section>
    </div>
  );
}

function OverviewPanel() {
  const { snapshot } = useDomain();
  const overview = selectBillingOverview(snapshot);
  const cards = [
    ["Outstanding", overview.outstandingSatang],
    ["Prepaid credit", overview.prepaidSatang],
  ];
  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(([label, amount]) => (
          <div key={String(label)} className="rounded-lg border border-slate-200 px-4 py-3">
            <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900">{formatSatang(Number(amount))} THB</dd>
          </div>
        ))}
        <div className="rounded-lg border border-slate-200 px-4 py-3">
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Documents</dt>
          <dd className="mt-1 text-sm text-slate-700">{overview.invoiceCount} invoices · {overview.paymentCount} payments · {overview.activeReceiptCount} issued receipts</dd>
        </div>
      </dl>
      {overview.discrepancyCount > 0 ? <p className="text-sm text-amber-800">{overview.discrepancyCount} receipt{overview.discrepancyCount === 1 ? "" : "s"} flagged. Issued documents were not edited.</p> : null}
    </div>
  );
}

function OutstandingPanel({ snapshot }: { snapshot: ReturnType<typeof useDomain>["snapshot"] }) {
  const rows = snapshot.students
    .filter((student) => student.deletedAt === null)
    .map((student) => ({ student, outstanding: selectInvoiceOutstandingSatang(snapshot, student.id), prepaid: selectAvailablePrepaidSatang(snapshot, student.id) }))
    .filter((row) => row.outstanding > 0);
  if (rows.length === 0) return <EmptyState icon={Receipt} title="No outstanding payments" description="Issued invoices that are not fully allocated will appear here." />;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-[640px] w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="py-2 pr-4 font-medium" scope="col">Student</th>
            <th className="py-2 pr-4 font-medium" scope="col">Outstanding</th>
            <th className="py-2 font-medium" scope="col">Prepaid credit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.student.id}>
              <td className="py-3 pr-4 font-medium text-slate-900">{displayName(row.student.nickname, row.student.firstName)} · {row.student.studentCode}</td>
              <td className="py-3 pr-4">{formatSatang(row.outstanding)} THB</td>
              <td className="py-3">{formatSatang(row.prepaid)} THB</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InvoicePanel({
  snapshot,
  studentId,
  canInvoice,
  onCreate,
}: {
  snapshot: ReturnType<typeof useDomain>["snapshot"];
  studentId: string;
  canInvoice: boolean;
  onCreate: (input: { studentId: string; courseIds: string[]; discountId: string | null; notes: string; issuedOn: string }) => boolean;
}) {
  const students = snapshot.students.filter((student) => student.deletedAt === null);
  const [selectedStudent, setSelectedStudent] = useState(studentId || students[0]?.id || "");
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [discountId, setDiscountId] = useState("");
  const [issuedOn, setIssuedOn] = useState(todayISO());
  const [notes, setNotes] = useState("");
  const courses = selectStudentCoursesMoney(snapshot, selectedStudent);
  const discounts = snapshot.discounts.filter((discount) => discount.deletedAt === null && (!discount.studentId || discount.studentId === selectedStudent));
  const preview = useMemo(() => {
    if (courseIds.length === 0) return null;
    try {
      return previewInvoice(snapshot, selectedStudent, courseIds, discountId || null);
    } catch (caught) {
      return caught instanceof Error ? caught.message : "The preview could not be built.";
    }
  }, [snapshot, selectedStudent, courseIds, discountId]);
  const invoices = snapshot.invoices.filter((invoice) => invoice.deletedAt === null).slice().reverse();
  return (
    <div className="space-y-6">
      {canInvoice ? (
        <form
          className="grid gap-3 md:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            const saved = onCreate({ studentId: selectedStudent, courseIds, discountId: discountId || null, notes, issuedOn });
            if (saved) setCourseIds([]);
          }}
        >
          <label className="text-sm font-medium text-slate-700">Student
            <select className={FIELD} value={selectedStudent} onChange={(event) => { setSelectedStudent(event.target.value); setCourseIds([]); }}>
              {students.map((student) => <option key={student.id} value={student.id}>{displayName(student.nickname, student.firstName)} · {student.studentCode}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">Invoice date
            <input className={FIELD} type="date" value={issuedOn} onChange={(event) => setIssuedOn(event.target.value)} required />
          </label>
          <fieldset className="md:col-span-2">
            <legend className="text-sm font-medium text-slate-700">Course charges</legend>
            <div className="mt-2 space-y-2">
              {courses.filter((course) => course.unbilledSatang > 0).map((course) => (
                <label key={course.course.id} className="flex items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={courseIds.includes(course.course.id)}
                    onChange={(event) => setCourseIds((current) => event.target.checked ? [...current, course.course.id] : current.filter((id) => id !== course.course.id))}
                  />
                  <span>{course.subjectName} course {course.course.courseNumber} · unbilled {formatSatang(course.unbilledSatang)} THB · {course.course.lifecycleStatus}</span>
                </label>
              ))}
              {courses.every((course) => course.unbilledSatang <= 0) ? <p className="text-sm text-slate-500">This student has no unbilled course charge.</p> : null}
            </div>
          </fieldset>
          <label className="text-sm font-medium text-slate-700">Discount
            <select className={FIELD} value={discountId} onChange={(event) => setDiscountId(event.target.value)}>
              <option value="">No discount</option>
              {discounts.map((discount) => <option key={discount.id} value={discount.id}>{discount.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">Notes
            <input className={FIELD} value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
          {preview && typeof preview !== "string" ? (
            <div className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700 md:col-span-2">
              <p>Tuition {formatSatang(preview.tuitionSatang)} · Additional {formatSatang(preview.additionalSatang)} · Discount {formatSatang(preview.discountSatang)}</p>
              <p>Invoice total {formatSatang(preview.totalSatang)} THB · Prior allocations {formatSatang(preview.priorAllocatedSatang)} · Outstanding {formatSatang(preview.outstandingSatang)}</p>
              {preview.notes.map((note) => <p key={note} className="text-amber-800">{note}</p>)}
            </div>
          ) : null}
          {typeof preview === "string" ? <p className="text-sm text-rose-700 md:col-span-2">{preview}</p> : null}
          <button className={BUTTON} type="submit">Create invoice</button>
        </form>
      ) : <p className="text-sm text-slate-500">Only an admin can create invoices. Tuition and payment figures stay visible.</p>}
      <InvoiceTable snapshot={snapshot} invoices={invoices} />
    </div>
  );
}

function InvoiceTable({ snapshot, invoices }: { snapshot: ReturnType<typeof useDomain>["snapshot"]; invoices: typeof snapshot.invoices }) {
  if (invoices.length === 0) return <EmptyState icon={Receipt} title="No invoices" description="Issued invoices will stay here with their original numbers." />;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-[720px] w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="py-2 pr-4 font-medium" scope="col">Number</th>
            <th className="py-2 pr-4 font-medium" scope="col">Student</th>
            <th className="py-2 pr-4 font-medium" scope="col">Date</th>
            <th className="py-2 pr-4 font-medium" scope="col">Total</th>
            <th className="py-2 font-medium" scope="col">PDF</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {invoices.map((invoice) => {
            const student = snapshot.students.find((row) => row.id === invoice.studentId);
            const total = snapshot.invoiceItems.filter((item) => item.deletedAt === null && item.invoiceId === invoice.id).reduce((sum, item) => sum + item.amountSatang, 0);
            return (
              <tr key={invoice.id}>
                <td className="py-3 pr-4 font-medium text-slate-900">{invoice.documentNumber ?? invoice.id}</td>
                <td className="py-3 pr-4">{invoice.studentNameSnapshot || (student ? displayName(student.nickname, student.firstName) : "Student")}</td>
                <td className="py-3 pr-4">{formatDate(invoice.issuedAt.slice(0, 10))}</td>
                <td className="py-3 pr-4">{formatSatang(total)} THB</td>
                <td className="py-3"><InvoicePdfButton snapshot={snapshot} invoiceId={invoice.id} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PaymentPanel({
  snapshot,
  studentId,
  canPay,
  onRecord,
}: {
  snapshot: ReturnType<typeof useDomain>["snapshot"];
  studentId: string;
  canPay: boolean;
  onRecord: (input: Parameters<ReturnType<typeof useDomain>["recordPayment"]>[0]) => boolean;
}) {
  const students = snapshot.students.filter((student) => student.deletedAt === null);
  const [selectedStudent, setSelectedStudent] = useState(studentId || students[0]?.id || "");
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayISO());
  const [method, setMethod] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [mode, setMode] = useState<"auto" | "manual">("auto");
  const [credit, setCredit] = useState("0");
  const [manual, setManual] = useState<Record<string, string>>({});
  const courses = selectStudentCoursesMoney(snapshot, selectedStudent).filter((course) => course.outstandingSatang > 0);
  const payments = snapshot.payments.filter((payment) => payment.deletedAt === null).slice().reverse();
  const { pushToast } = useToast();
  return (
    <div className="space-y-6">
      {canPay ? (
        <form
          className="grid gap-3 md:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            try {
            const saved = onRecord({
              studentId: selectedStudent,
              amountSatang: parseBahtToSatang(amount || "0", "The amount received"),
              paidOn,
              method: method || null,
              reference,
              notes,
              mode,
              creditSatang: parseBahtToSatang(credit || "0", "The prepaid credit"),
              allocations: courses.map((course) => ({ studentCourseId: course.course.id, amountSatang: parseBahtToSatang(manual[course.course.id] || "0", "An allocation") })),
            });
            if (!saved) return;
            setAmount("");
            setManual({});
            } catch (caught) {
              pushToast(caught instanceof Error ? caught.message : "That payment was refused.", "error");
            }
          }}
        >
          <label className="text-sm font-medium text-slate-700">Student
            <select className={FIELD} value={selectedStudent} onChange={(event) => setSelectedStudent(event.target.value)}>
              {students.map((student) => <option key={student.id} value={student.id}>{displayName(student.nickname, student.firstName)} · {student.studentCode}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">Amount received (THB)
            <input className={FIELD} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />
          </label>
          <label className="text-sm font-medium text-slate-700">Payment date
            <input className={FIELD} type="date" value={paidOn} onChange={(event) => setPaidOn(event.target.value)} required />
          </label>
          <label className="text-sm font-medium text-slate-700">Method
            <select className={FIELD} value={method} onChange={(event) => setMethod(event.target.value)}>
              {PAYMENT_METHODS.map((item) => <option key={item.label} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">Reference
            <input className={FIELD} value={reference} onChange={(event) => setReference(event.target.value)} />
          </label>
          <label className="text-sm font-medium text-slate-700">Notes
            <input className={FIELD} value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
          <fieldset className="md:col-span-2">
            <legend className="text-sm font-medium text-slate-700">Allocation</legend>
            <div className="mt-2 flex flex-wrap gap-4 text-sm">
              <label><input type="radio" name="allocation-mode" checked={mode === "auto"} onChange={() => setMode("auto")} /> Auto, oldest charge first</label>
              <label><input type="radio" name="allocation-mode" checked={mode === "manual"} onChange={() => setMode("manual")} /> Manual</label>
            </div>
          </fieldset>
          <label className="text-sm font-medium text-slate-700">Prepaid credit to use (THB)
            <input className={FIELD} inputMode="decimal" value={credit} onChange={(event) => setCredit(event.target.value)} />
          </label>
          <p className="self-end text-sm text-slate-500">Available credit {formatSatang(selectAvailablePrepaidSatang(snapshot, selectedStudent))} THB. Leftover money stays as prepaid credit.</p>
          {mode === "manual" ? (
            <div className="space-y-2 md:col-span-2">
              {courses.length === 0 ? <p className="text-sm text-slate-500">No outstanding course charge.</p> : courses.map((course) => (
                <label key={course.course.id} className="grid gap-2 text-sm sm:grid-cols-[1fr_10rem] sm:items-center">
                  <span>{course.subjectName} course {course.course.courseNumber} · outstanding {formatSatang(course.outstandingSatang)} THB · {statusLabel(course.paymentStatus)}</span>
                  <input className={FIELD} inputMode="decimal" aria-label={`Allocation for ${course.subjectName} course ${course.course.courseNumber}`} value={manual[course.course.id] ?? ""} onChange={(event) => setManual((current) => ({ ...current, [course.course.id]: event.target.value }))} />
                </label>
              ))}
            </div>
          ) : null}
          <button className={BUTTON} type="submit">Record payment</button>
        </form>
      ) : <p className="text-sm text-slate-500">This account can view payments. Recording a payment needs the payment permission.</p>}
      <div className="overflow-x-auto">
        <table className="min-w-[760px] w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="py-2 pr-4 font-medium" scope="col">Date</th>
              <th className="py-2 pr-4 font-medium" scope="col">Student</th>
              <th className="py-2 pr-4 font-medium" scope="col">Received</th>
              <th className="py-2 font-medium" scope="col">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {payments.map((payment) => {
              const student = snapshot.students.find((row) => row.id === payment.studentId);
              return (
                <tr key={payment.id}>
                  <td className="py-3 pr-4">{formatDate(payment.paidAt.slice(0, 10))}</td>
                  <td className="py-3 pr-4">{student ? displayName(student.nickname, student.firstName) : "Student"}</td>
                  <td className="py-3 pr-4">{formatSatang(payment.amountSatang)} THB</td>
                  <td className="py-3">{payment.funding === "prepaid_credit" ? "Prepaid credit" : payment.method || "Received"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReceiptPanel({
  snapshot,
  canIssue,
  canCancel,
  onIssue,
  onCancel,
  onReplace,
}: {
  snapshot: ReturnType<typeof useDomain>["snapshot"];
  canIssue: boolean;
  canCancel: boolean;
  onIssue: (paymentId: string) => void;
  onCancel: (receiptId: string, reason: string) => void;
  onReplace: (receiptId: string, reason: string) => void;
}) {
  const openPayments = snapshot.payments.filter((payment) => payment.deletedAt === null && (payment.funding ?? "received") === "received" && !snapshot.receipts.some((receipt) => receipt.deletedAt === null && receipt.paymentId === payment.id && !receipt.cancelledAt));
  const [paymentId, setPaymentId] = useState(openPayments[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const receipts = snapshot.receipts.filter((receipt) => receipt.deletedAt === null).slice().reverse();
  return (
    <div className="space-y-6">
      {canIssue ? (
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(event) => { event.preventDefault(); if (paymentId) onIssue(paymentId); }}>
          <label className="grow text-sm font-medium text-slate-700">Payment without an issued receipt
            <select className={FIELD} value={paymentId} onChange={(event) => setPaymentId(event.target.value)}>
              {openPayments.length === 0 ? <option value="">No payment is waiting</option> : null}
              {openPayments.map((payment) => <option key={payment.id} value={payment.id}>{formatDate(payment.paidAt.slice(0, 10))} · {formatSatang(payment.amountSatang)} THB</option>)}
            </select>
          </label>
          <button className={BUTTON} type="submit" disabled={!paymentId}>Issue receipt</button>
        </form>
      ) : <p className="text-sm text-slate-500">Issuing a receipt needs the receipt permission.</p>}
      {receipts.length === 0 ? <EmptyState icon={Receipt} title="No receipts" description="A receipt is issued only after a payment is recorded." /> : (
        <ul className="space-y-3">
          {receipts.map((receipt) => <ReceiptCard key={receipt.id} receipt={receipt} canCancel={canCancel} canIssue={canIssue} reason={reason} onReason={setReason} onCancel={onCancel} onReplace={onReplace} snapshot={snapshot} />)}
        </ul>
      )}
    </div>
  );
}

function ReceiptCard({
  receipt,
  snapshot,
  canCancel,
  canIssue,
  reason,
  onReason,
  onCancel,
  onReplace,
}: {
  receipt: ReceiptRecord;
  snapshot: ReturnType<typeof useDomain>["snapshot"];
  canCancel: boolean;
  canIssue: boolean;
  reason: string;
  onReason: (value: string) => void;
  onCancel: (receiptId: string, reason: string) => void;
  onReplace: (receiptId: string, reason: string) => void;
}) {
  const warning = receiptDiscrepancy(snapshot, receipt);
  const cancelled = Boolean(receipt.cancelledAt);
  return (
    <li className="rounded-xl border border-slate-200 p-4">
      <h2 className="font-semibold text-slate-900">{receipt.receiptCode}</h2>
      <p className="mt-1 text-sm text-slate-600">{receipt.studentNameSnapshot} · {formatSatang(receipt.amountSatang)} THB · {formatDate(receipt.issuedAt.slice(0, 10))}</p>
      <p className="mt-1 text-sm text-slate-600">{receipt.summarySnapshot}</p>
      <p className="mt-1 text-sm text-slate-500">{receipt.institutionNameSnapshot || snapshot.systemConfiguration?.institution.name} · {receipt.issuerNameSnapshot || snapshot.systemConfiguration?.institution.issuerName}</p>
      {cancelled ? <p className="mt-2 text-sm text-rose-700">Cancelled. {receipt.cancellationReason} The payment was not refunded.</p> : null}
      {warning ? <p className="mt-2 text-sm text-amber-800">{warning}</p> : null}
      <div className="mt-3">
        <ReceiptPdfButton snapshot={snapshot} receiptId={receipt.id} />
        {canCancel && !cancelled ? (
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="flex min-w-56 flex-1 flex-col text-sm text-slate-700">Reason
              <input className={FIELD} value={reason} onChange={(event) => onReason(event.target.value)} />
            </label>
            <button type="button" className={`${BUTTON} shrink-0`} onClick={() => onCancel(receipt.id, reason)}>Cancel receipt</button>
            {canIssue ? <button type="button" className={`${BUTTON} shrink-0`} onClick={() => onReplace(receipt.id, reason)}>Replace receipt</button> : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function InvoicePdfButton({ snapshot, invoiceId }: { snapshot: ReturnType<typeof useDomain>["snapshot"]; invoiceId: string }) {
  const model = buildInvoiceDocument(snapshot, invoiceId);
  if (!model) return null;
  return <PdfButtons filename={`${model.number}.pdf`} title={model.number} document={<InvoicePdf model={model} />} downloadLabel="Download" compact />;
}

function ReceiptPdfButton({ snapshot, receiptId }: { snapshot: ReturnType<typeof useDomain>["snapshot"]; receiptId: string }) {
  const model = buildReceiptDocument(snapshot, receiptId);
  if (!model) return null;
  return <PdfButtons filename={`${model.number}.pdf`} title={model.number} document={<ReceiptPdf model={model} />} downloadLabel="Download original" />;
}

function statusLabel(status: string): string {
  if (status === "partial") return "Partially paid";
  if (status === "paid") return "Paid";
  if (status === "unpaid") return "Unpaid";
  return "No invoice";
}
