import { useState } from "react";
import type { FormEvent } from "react";
import { formatDocumentNumber } from "../../services/domain/adminCatalog";
import { formatStudentCode } from "../../services/domain/studentCodes";
import { useDomain } from "../../hooks/useDomain";
import { useToast } from "../../hooks/useToast";
import { TARGET_HOURS, type ClassTypeCode, type TargetHours } from "../../types/domain";
import { adminArea, adminCard, adminErrorMessage, adminField, adminPrimary } from "./adminStyles";

const CLASS_LABEL: Record<ClassTypeCode, string> = {
  private: "Private",
  group: "Group",
  pri_g: "Pri. G.",
};

export function AdminSettingsPanel() {
  const { snapshot, saveAdminSettings } = useDomain();
  const { pushToast } = useToast();
  const config = snapshot.systemConfiguration;
  const code = snapshot.studentCodeSettings;
  const [defaultHours, setDefaultHours] = useState<TargetHours>(config.defaultTargetHours);
  const [available, setAvailable] = useState<TargetHours[]>(config.availableTargetHours);
  const [expiry, setExpiry] = useState(String(config.courseExpiryCalendarMonths));
  const [prefix, setPrefix] = useState(code.prefix);
  const [sequenceWidth, setSequenceWidth] = useState(String(code.sequenceWidth));
  const [nextSequence, setNextSequence] = useState(String(code.nextSequence));
  const [invoicePrefix, setInvoicePrefix] = useState(config.numbering.invoicePrefix);
  const [invoiceNext, setInvoiceNext] = useState(String(config.numbering.invoiceNext));
  const [invoiceWidth, setInvoiceWidth] = useState(String(config.numbering.invoiceWidth));
  const [receiptPrefix, setReceiptPrefix] = useState(config.numbering.receiptPrefix);
  const [receiptNext, setReceiptNext] = useState(String(config.numbering.receiptNext));
  const [receiptWidth, setReceiptWidth] = useState(String(config.numbering.receiptWidth));
  const [institutionName, setInstitutionName] = useState(config.institution.name);
  const [issuerName, setIssuerName] = useState(config.institution.issuerName);
  const [issuerTitle, setIssuerTitle] = useState(config.institution.issuerTitle);
  const [paymentInstructions, setPaymentInstructions] = useState(config.institution.paymentInstructions ?? "");
  const [logoDataUrl, setLogoDataUrl] = useState(config.institution.logoDataUrl ?? "");
  const [nearMinutes, setNearMinutes] = useState(String(config.notificationThresholds?.nearCompletionRemainingMinutes ?? 120));
  const [expiryDays, setExpiryDays] = useState(String(config.notificationThresholds?.expiryWarningDays ?? 30));
  const [capacities, setCapacities] = useState(config.capacityReferences.map((row) => ({ ...row, value: row.referenceCapacity === null ? "" : String(row.referenceCapacity) })));
  const [error, setError] = useState("");

  function toggleHours(hours: TargetHours) {
    const next = available.includes(hours)
      ? available.filter((item) => item !== hours)
      : [...available, hours].sort((left, right) => left - right);
    setAvailable(next);
    if (!next.includes(defaultHours) && next[0]) setDefaultHours(next[0]);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      saveAdminSettings(
        {
          prefix,
          sequenceWidth: Number(sequenceWidth),
          nextSequence: Number(nextSequence),
        },
        {
        defaultTargetHours: defaultHours,
        availableTargetHours: available,
        courseExpiryCalendarMonths: Number(expiry),
        numbering: {
          invoicePrefix,
          invoiceNext: Number(invoiceNext),
          invoiceWidth: Number(invoiceWidth),
          receiptPrefix,
          receiptNext: Number(receiptNext),
          receiptWidth: Number(receiptWidth),
        },
        institution: { name: institutionName, issuerName, issuerTitle, paymentInstructions, logoDataUrl },
        capacityReferences: capacities.map((row) => ({
          id: row.id,
          classType: row.classType,
          referenceCapacity: row.value.trim() === "" ? null : Number(row.value),
          note: row.note,
        })),
        notificationThresholds: {
          nearCompletionRemainingMinutes: Number(nearMinutes),
          expiryWarningDays: Number(expiryDays),
        },
      });
      setError("");
      pushToast("System settings saved.");
    } catch (caught) {
      const message = adminErrorMessage(caught);
      setError(message);
      pushToast(message, "error");
    }
  }

  const nextStudent = formatStudentCode(
    { prefix: prefix || code.prefix, sequenceWidth: Number(sequenceWidth) || code.sequenceWidth, nextSequence: Number(nextSequence) || code.nextSequence },
    Number(nextSequence) || code.nextSequence,
  );

  return (
    <form className="space-y-4" onSubmit={onSubmit}>
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Course hours and expiry</h2>
        <p className="mt-1 text-sm text-slate-500">The default length is 20 hours. The available lengths are 10, 20, 30, and 40. Expiry is measured in calendar months and starts at 5.</p>
        <fieldset className="mt-4">
          <legend className="text-sm font-medium text-slate-700">Available course hours</legend>
          <div className="mt-2 flex flex-wrap gap-3">
            {TARGET_HOURS.map((hours) => (
              <label key={hours} className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={available.includes(hours)} onChange={() => toggleHours(hours)} />
                {hours}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Default course hours
            <select className={adminField} value={defaultHours} onChange={(event) => setDefaultHours(Number(event.target.value) as TargetHours)}>
              {available.map((hours) => (
                <option key={hours} value={hours}>{hours}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Course expiry in calendar months
            <input className={adminField} inputMode="numeric" value={expiry} onChange={(event) => setExpiry(event.target.value)} />
          </label>
        </div>
      </section>
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Student code</h2>
        <p className="mt-1 text-sm text-slate-500">The prefix and sequence are configuration. The digits are not given a meaning. Next code: {nextStudent}.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="block text-sm font-medium text-slate-700">Prefix<input className={adminField} value={prefix} onChange={(event) => setPrefix(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Width<input className={adminField} inputMode="numeric" value={sequenceWidth} onChange={(event) => setSequenceWidth(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Next sequence<input className={adminField} inputMode="numeric" value={nextSequence} onChange={(event) => setNextSequence(event.target.value)} /></label>
        </div>
      </section>
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Invoice and receipt numbers</h2>
        <p className="mt-1 text-sm text-slate-500">
          Next invoice {formatDocumentNumber(invoicePrefix || "INV", Number(invoiceNext) || 1, Number(invoiceWidth) || 4)}. Next receipt {formatDocumentNumber(receiptPrefix || "RCPT", Number(receiptNext) || 1, Number(receiptWidth) || 4)}. Existing documents keep their numbers.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="block text-sm font-medium text-slate-700">Invoice prefix<input className={adminField} value={invoicePrefix} onChange={(event) => setInvoicePrefix(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Invoice next<input className={adminField} inputMode="numeric" value={invoiceNext} onChange={(event) => setInvoiceNext(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Invoice width<input className={adminField} inputMode="numeric" value={invoiceWidth} onChange={(event) => setInvoiceWidth(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Receipt prefix<input className={adminField} value={receiptPrefix} onChange={(event) => setReceiptPrefix(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Receipt next<input className={adminField} inputMode="numeric" value={receiptNext} onChange={(event) => setReceiptNext(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Receipt width<input className={adminField} inputMode="numeric" value={receiptWidth} onChange={(event) => setReceiptWidth(event.target.value)} /></label>
        </div>
      </section>
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Institution and document issuer</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="block text-sm font-medium text-slate-700">Institution<input className={adminField} value={institutionName} onChange={(event) => setInstitutionName(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Issuer name<input className={adminField} value={issuerName} onChange={(event) => setIssuerName(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Issuer title<input className={adminField} value={issuerTitle} onChange={(event) => setIssuerTitle(event.target.value)} placeholder="Not set" /></label>
        </div>
        <label className="mt-4 block text-sm font-medium text-slate-700">Payment instructions
          <textarea className={adminArea} value={paymentInstructions} onChange={(event) => setPaymentInstructions(event.target.value)} placeholder="Shown on an invoice when saved" />
        </label>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="text-sm font-medium text-slate-700">Logo
            <input
              className="mt-1 block text-sm"
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                if (file.size > 120000) {
                  setError("The logo image must be 120 KB or smaller.");
                  return;
                }
                const reader = new FileReader();
                reader.onload = () => setLogoDataUrl(typeof reader.result === "string" ? reader.result : "");
                reader.readAsDataURL(file);
              }}
            />
          </label>
          {logoDataUrl ? <button type="button" className="h-10 rounded-lg border border-slate-300 px-3 text-sm" onClick={() => setLogoDataUrl("")}>Remove logo</button> : <p className="text-sm text-slate-500">No logo. PDFs show the institution name only.</p>}
        </div>
      </section>
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Class capacity references</h2>
        <p className="mt-1 text-sm text-slate-500">These numbers are optional references. They are not hard limits and do not block a class. Near completion and expiry notices are prototype defaults.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">Near completion, remaining minutes<input className={adminField} inputMode="numeric" value={nearMinutes} onChange={(event) => setNearMinutes(event.target.value)} /></label>
          <label className="block text-sm font-medium text-slate-700">Expiry notice, days ahead<input className={adminField} inputMode="numeric" value={expiryDays} onChange={(event) => setExpiryDays(event.target.value)} /></label>
        </div>
        <ul className="mt-4 space-y-3">
          {capacities.map((row) => (
            <li key={row.id} className="grid gap-2 sm:grid-cols-[8rem_8rem_1fr] sm:items-center">
              <span className="text-sm font-medium text-slate-700">{CLASS_LABEL[row.classType]}</span>
              <input
                className={adminField}
                inputMode="numeric"
                aria-label={`${CLASS_LABEL[row.classType]} capacity reference`}
                value={row.value}
                placeholder="Blank"
                onChange={(event) => setCapacities((current) => current.map((item) => item.id === row.id ? { ...item, value: event.target.value } : item))}
              />
              <span className="text-xs text-slate-500">{row.note}</span>
            </li>
          ))}
        </ul>
      </section>
      {error ? <p className="text-sm text-rose-700" role="alert">{error}</p> : null}
      <button type="submit" className={adminPrimary}>Save system settings</button>
    </form>
  );
}
