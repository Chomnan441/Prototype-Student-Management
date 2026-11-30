import { Eye, MoreHorizontal, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import type { Student } from "../../types";
import type { StudentListFacts } from "../../services/domain/selectors";
import { displayName, displayValue, formatDate, formatSatang } from "../../utils/format";
import { Menu, MenuItem } from "../ui/Menu";
import { StudentAvatar } from "./StudentAvatar";
import { StudentStatusBadge } from "./StudentStatusBadge";

interface StudentTableProps {
  students: Student[];
  facts: Record<string, StudentListFacts>;
  staffNames: Record<string, string>;
  canUpdate: boolean;
  canDelete: boolean;
  onEdit: (student: Student) => void;
  onChangeStatus: (student: Student) => void;
  onDelete: (student: Student) => void;
}

export function StudentTable({
  students,
  facts,
  staffNames,
  canUpdate,
  canDelete,
  onEdit,
  onChangeStatus,
  onDelete,
}: StudentTableProps) {
  const navigate = useNavigate();

  return (
    <div className="overflow-x-auto">
      <table className="min-w-[1080px] w-full border-collapse text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Student ID</th>
            <th scope="col" className="px-4 py-3 font-medium">Student Name</th>
            <th scope="col" className="px-4 py-3 font-medium">Parent Name</th>
            <th scope="col" className="px-4 py-3 font-medium">Phone Number</th>
            <th scope="col" className="px-4 py-3 font-medium">Registration Date</th>
            <th scope="col" className="px-4 py-3 font-medium">Courses / Payments</th>
            <th scope="col" className="px-4 py-3 font-medium">Updated</th>
            <th scope="col" className="px-4 py-3 font-medium">Status</th>
            <th scope="col" className="px-4 py-3 font-medium">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {students.map((student) => {
            const name = displayName(student.nickname, student.firstName);
            const fact = facts[student.id];
            const summary = describeFacts(fact);
            const updatedName = staffNames[student.updatedBy] ?? student.updatedBy;
            return (
              <tr key={student.id} className="hover:bg-slate-50/80">
                <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-700">{student.studentCode}</td>
                <td className="px-4 py-3">
                  <Link
                    to={`/students/${student.id}`}
                    className="inline-flex items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    <StudentAvatar
                      id={student.id}
                      firstName={student.firstName}
                      lastName={student.lastName}
                      nickname={student.nickname}
                    />
                    <span className="font-medium text-slate-900 hover:text-indigo-700">{name}</span>
                  </Link>
                </td>
                <td className="px-4 py-3 text-slate-600">{displayValue(student.parentName)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">{displayValue(student.phone)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDate(student.registrationDate)}</td>
                <td className="px-4 py-3 text-slate-600">{summary}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                  <span className="block">{formatDate(student.updatedAt.slice(0, 10))}</span>
                  <span className="block text-xs text-slate-400">{updatedName}</span>
                </td>
                <td className="px-4 py-3">
                  <StudentStatusBadge status={student.status} />
                </td>
                <td className="px-4 py-3">
                  <Menu
                    label={`Actions for ${name}`}
                    trigger={<MoreHorizontal className="size-4" aria-hidden="true" />}
                    triggerClassName="inline-flex size-9 items-center justify-center rounded-lg text-slate-500 outline-none hover:bg-slate-100 hover:text-slate-800 focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    <MenuItem
                      icon={<Eye className="size-4" aria-hidden="true" />}
                      onClick={() => navigate(`/students/${student.id}`)}
                    >
                      View Profile
                    </MenuItem>
                    {canUpdate ? (
                      <MenuItem icon={<Pencil className="size-4" aria-hidden="true" />} onClick={() => onEdit(student)}>
                        Edit Student
                      </MenuItem>
                    ) : null}
                    {canUpdate ? (
                      <MenuItem
                        icon={<RefreshCw className="size-4" aria-hidden="true" />}
                        onClick={() => onChangeStatus(student)}
                      >
                        Change Status
                      </MenuItem>
                    ) : null}
                    {canDelete ? (
                      <MenuItem icon={<Trash2 className="size-4" aria-hidden="true" />} onClick={() => onDelete(student)}>
                        Delete Student
                      </MenuItem>
                    ) : null}
                  </Menu>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function describeFacts(fact: StudentListFacts | undefined): string {
  if (!fact || (fact.courseCount === 0 && fact.paymentCount === 0 && fact.outstandingBalanceSatang === null)) return "—";
  const parts = [
    `${fact.courseCount} ${fact.courseCount === 1 ? "course" : "courses"}`,
    `${fact.paymentCount} ${fact.paymentCount === 1 ? "payment" : "payments"}`,
  ];
  if (fact.outstandingBalanceSatang !== null) parts.push(`Outstanding ${formatSatang(fact.outstandingBalanceSatang)}`);
  return parts.join(" · ");
}
