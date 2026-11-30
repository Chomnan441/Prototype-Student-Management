import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useDomain } from "../../hooks/useDomain";
import { useToast } from "../../hooks/useToast";
import type { ClassTypeCode, Group2ChargeMode, MultipleTeacherPricingRule, PricingRateLine, TeacherType } from "../../types/domain";
import { formatSatang, todayISO } from "../../utils/format";
import { adminCard, adminErrorMessage, adminField, adminPrimary } from "./adminStyles";

const CLASS_LABEL: Record<ClassTypeCode, string> = {
  private: "Private",
  group: "Group",
  pri_g: "Pri. G.",
};

interface LineDraft {
  key: string;
  classType: ClassTypeCode;
  teacherType: TeacherType;
  registeredStudentCount: string;
  group1: string;
  group2: string;
  surcharge: string;
}

function money(satang: number): string {
  return (satang / 100).toFixed(2);
}

function toSatang(value: string, label: string): number {
  const amount = Number(value);
  if (!Number.isFinite(amount)) throw new Error(`Enter ${label}.`);
  const satang = Math.round(amount * 100);
  if (Math.abs(amount * 100 - satang) > 0.001) throw new Error(`${label} can use at most two decimal places.`);
  return satang;
}

export function AdminPricingPanel() {
  const { snapshot, createPricingVersion } = useDomain();
  const { pushToast } = useToast();
  const current = useMemo(
    () =>
      [...snapshot.pricingVersions]
        .filter((version) => version.deletedAt === null)
        .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))[0],
    [snapshot.pricingVersions],
  );
  const [effectiveFrom, setEffectiveFrom] = useState(todayISO());
  const [label, setLabel] = useState(current ? `${current.label} revision` : "Sample rates for demonstration");
  const [sample, setSample] = useState(current?.sample ?? true);
  const [group2Mode, setGroup2Mode] = useState<Group2ChargeMode>(current?.group2Mode ?? "separate_rate");
  const [multipleTeacherRule, setMultipleTeacherRule] = useState<MultipleTeacherPricingRule>(current?.multipleTeacherRule ?? "unconfirmed");
  const [lines, setLines] = useState<LineDraft[]>(() =>
    (current?.lines ?? []).map((line) => ({
      key: line.id,
      classType: line.classType,
      teacherType: line.teacherType,
      registeredStudentCount: line.registeredStudentCount === null ? "" : String(line.registeredStudentCount),
      group1: money(line.group1PricePerHourSatang),
      group2: money(line.group2PricePerHourSatang),
      surcharge: money(line.group2SurchargePerHourSatang),
    })),
  );
  const [error, setError] = useState("");

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLines((currentLines) => currentLines.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const priced: PricingRateLine[] = lines.map((line) => ({
        id: line.key,
        classType: line.classType,
        teacherType: line.teacherType,
        registeredStudentCount: line.classType === "pri_g" ? Number(line.registeredStudentCount) : null,
        group1PricePerHourSatang: toSatang(line.group1, "the Group 1 rate"),
        group2PricePerHourSatang: toSatang(line.group2, "the Group 2 rate"),
        group2SurchargePerHourSatang: toSatang(line.surcharge, "the Group 2 surcharge"),
      }));
      createPricingVersion({ effectiveFrom, label, sample, group2Mode, multipleTeacherRule, lines: priced });
      setError("");
      pushToast("New rate version saved. Earlier versions and recorded prices were left unchanged.");
    } catch (caught) {
      const message = adminErrorMessage(caught);
      setError(message);
      pushToast(message, "error");
    }
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit}>
      <section className={adminCard}>
        <h2 className="text-base font-semibold text-slate-900">Pricing</h2>
        <div className="mt-2 space-y-2 text-sm leading-6 text-slate-600">
          <p>Class types are Private, Group, and Pri. G. Online and On-site use the same rate. Attendance count does not change the rate.</p>
          <p>Pri. G. uses the registered student count. Group 2 costs more than Group 1, either as its own rate or as a surcharge. Group 3 is free.</p>
          <p>The numbers below are sample rates for demonstration. Saving creates a new version and does not rewrite a course that already has a rate.</p>
          {current?.sample ? (
            <p>Current version: {current.label}. Group 1 private Thai sample is {formatSatang(current.lines.find((line) => line.id === "LINE-PRIV-TH")?.group1PricePerHourSatang ?? current.lines[0]?.group1PricePerHourSatang ?? 0)} THB per hour.</p>
          ) : null}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Version name
            <input className={adminField} value={label} onChange={(event) => setLabel(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Effective date
            <input className={adminField} type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Group 2 charge
            <select className={adminField} value={group2Mode} onChange={(event) => setGroup2Mode(event.target.value as Group2ChargeMode)}>
              <option value="separate_rate">Separate rate</option>
              <option value="surcharge">Surcharge on Group 1</option>
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Multiple-teacher rule
            <select
              className={adminField}
              value={multipleTeacherRule}
              onChange={(event) => setMultipleTeacherRule(event.target.value as MultipleTeacherPricingRule)}
            >
              <option value="unconfirmed">Unconfirmed</option>
              <option value="higher_teacher_type">Proposed: use the higher teacher type</option>
              <option value="sum_of_rates">Proposed: add the teacher rates</option>
            </select>
          </label>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={sample} onChange={(event) => setSample(event.target.checked)} />
          Label this version as sample rates
        </label>
        <p className="mt-2 text-xs text-slate-500">The multiple-teacher choices are proposed samples. Unconfirmed means a combined price is not invented.</p>
      </section>
      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-[860px] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Class</th>
              <th scope="col" className="px-4 py-3 font-medium">Teacher</th>
              <th scope="col" className="px-4 py-3 font-medium">Registered count</th>
              <th scope="col" className="px-4 py-3 font-medium">Group 1 THB</th>
              <th scope="col" className="px-4 py-3 font-medium">Group 2 THB</th>
              <th scope="col" className="px-4 py-3 font-medium">Surcharge THB</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.key} className="border-b border-slate-100 last:border-b-0">
                <td className="px-4 py-3">{CLASS_LABEL[line.classType]}</td>
                <td className="px-4 py-3 capitalize">{line.teacherType}</td>
                <td className="px-4 py-3">
                  {line.classType === "pri_g" ? (
                    <input
                      className="h-9 w-20 rounded-lg border border-slate-300 px-2"
                      inputMode="numeric"
                      aria-label={`Registered count for ${CLASS_LABEL[line.classType]} ${line.teacherType}`}
                      value={line.registeredStudentCount}
                      onChange={(event) => updateLine(line.key, { registeredStudentCount: event.target.value })}
                    />
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-4 py-3">
                  <input className="h-9 w-24 rounded-lg border border-slate-300 px-2" inputMode="decimal" aria-label={`Group 1 ${CLASS_LABEL[line.classType]} ${line.teacherType}`} value={line.group1} onChange={(event) => updateLine(line.key, { group1: event.target.value })} />
                </td>
                <td className="px-4 py-3">
                  <input className="h-9 w-24 rounded-lg border border-slate-300 px-2" inputMode="decimal" aria-label={`Group 2 ${CLASS_LABEL[line.classType]} ${line.teacherType}`} value={line.group2} onChange={(event) => updateLine(line.key, { group2: event.target.value })} />
                </td>
                <td className="px-4 py-3">
                  <input className="h-9 w-24 rounded-lg border border-slate-300 px-2" inputMode="decimal" aria-label={`Surcharge ${CLASS_LABEL[line.classType]} ${line.teacherType}`} value={line.surcharge} onChange={(event) => updateLine(line.key, { surcharge: event.target.value })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {error ? <p className="text-sm text-rose-700" role="alert">{error}</p> : null}
      <button type="submit" className={adminPrimary}>Save as a new rate version</button>
    </form>
  );
}
