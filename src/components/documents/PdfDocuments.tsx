import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { InvoiceDocumentModel, LearningReportModel, ReceiptDocumentModel, ReportDocumentModel, WeeklyScheduleModel } from "../../services/documents/documentModels";

const styles = StyleSheet.create({
  page: { fontFamily: "Sarabun", fontSize: 10, paddingTop: 32, paddingBottom: 48, paddingHorizontal: 32, color: "#0f172a" },
  header: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  logo: { width: 42, height: 42, marginRight: 10 },
  institution: { fontSize: 11, color: "#334155" },
  title: { fontSize: 16, fontWeight: 700, marginTop: 2 },
  muted: { fontSize: 9, color: "#475569", marginTop: 2 },
  section: { marginTop: 12, fontSize: 12, fontWeight: 700 },
  line: { marginTop: 3, fontSize: 10 },
  card: { marginTop: 8, padding: 8, borderWidth: 0.6, borderColor: "#cbd5e1", borderRadius: 4 },
  headerRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#0f172a", paddingBottom: 3, marginTop: 8 },
  row: { flexDirection: "row", borderBottomWidth: 0.4, borderBottomColor: "#e2e8f0", paddingVertical: 3 },
  cell: { paddingRight: 4, fontSize: 8 },
  head: { paddingRight: 4, fontSize: 8, fontWeight: 700 },
  empty: { marginTop: 10, fontSize: 10, color: "#475569" },
  footer: { position: "absolute", bottom: 20, left: 32, right: 32, fontSize: 8, color: "#64748b" },
  signature: { marginTop: 26, width: 220 },
  signLine: { marginTop: 26, borderBottomWidth: 1, borderBottomColor: "#0f172a" },
  warning: { marginTop: 6, color: "#9f1239" },
});

function Header({ name, logo, title, subtitle }: { name: string; logo: string | null; title: string; subtitle?: string }) {
  return (
    <View style={styles.header}>
      {logo ? <Image src={logo} style={styles.logo} /> : null}
      <View>
        <Text style={styles.institution}>{name || "Institution"}</Text>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

function Footer({ label }: { label: string }) {
  return <Text fixed style={styles.footer} render={({ pageNumber, totalPages }) => `${label} · Page ${pageNumber} of ${totalPages}`} />;
}

function Lines({ rows }: { rows: { description: string; amount: string }[] }) {
  if (rows.length === 0) return <Text style={styles.empty}>None</Text>;
  return (
    <View>
      {rows.map((row) => (
        <View key={`${row.description}-${row.amount}`} wrap={false} style={styles.row}>
          <Text style={[styles.cell, { width: "75%", fontSize: 10 }]}>{row.description}</Text>
          <Text style={[styles.cell, { width: "25%", fontSize: 10, textAlign: "right" }]}>{row.amount}</Text>
        </View>
      ))}
    </View>
  );
}

function Grid({ columns, rows, empty }: { columns: string[]; rows: string[][]; empty: string }) {
  if (rows.length === 0) return <Text style={styles.empty}>{empty}</Text>;
  const width = `${100 / columns.length}%`;
  return (
    <View>
      <View style={styles.headerRow}>
        {columns.map((column, index) => <Text key={`${column}-${index}`} style={[styles.head, { width }]}>{column}</Text>)}
      </View>
      {rows.map((row, rowIndex) => (
        <View key={`${rowIndex}-${row.join("|")}`} wrap={false} style={styles.row}>
          {row.map((cell, cellIndex) => <Text key={`${rowIndex}-${cellIndex}`} style={[styles.cell, { width }]}>{cell}</Text>)}
        </View>
      ))}
    </View>
  );
}

export function WeeklySchedulePdf({ model }: { model: WeeklyScheduleModel }) {
  return (
    <Document title={`Weekly schedule ${model.studentCode}`}>
      <Page size="A4" style={styles.page}>
        <Header name={model.institutionName} logo={model.logoDataUrl} title="Weekly schedule" subtitle={`${model.studentName} · ${model.studentCode}`} />
        <Text style={styles.line}>Week {model.week}</Text>
        <Grid columns={["Date", "Time", "Subject", "Teacher", "Online / On-site", "Location", "Hours"]} rows={model.rows.map((row) => [row.date, row.time, row.subject, row.teacher, row.mode, row.location, row.hours])} empty="No classes in this week." />
        <Text style={styles.section}>Total scheduled hours {model.totalHours}</Text>
        <Footer label={model.studentCode} />
      </Page>
    </Document>
  );
}

export function LearningReportPdf({ model }: { model: LearningReportModel }) {
  return (
    <Document title={`Learning report ${model.studentCode}`}>
      <Page size="A4" style={styles.page}>
        <Header name={model.institutionName} logo={model.logoDataUrl} title="Student learning report" subtitle={`${model.studentName} · ${model.studentCode}`} />
        {model.lines.map((line) => <Text key={line} style={styles.line}>{line}</Text>)}
        <Text style={styles.section}>Courses</Text>
        {model.courses.length === 0 ? <Text style={styles.empty}>No courses.</Text> : model.courses.map((course) => (
          <View key={course.title} wrap={false} style={styles.card}>
            <Text style={{ fontWeight: 700 }}>{course.title}</Text>
            {course.lines.map((line) => <Text key={line} style={styles.line}>{line}</Text>)}
          </View>
        ))}
        <Text style={styles.section}>Absence and make-up</Text>
        {model.absenceNotes.length === 0 ? <Text style={styles.empty}>No absence or make-up records with a parent label.</Text> : model.absenceNotes.map((note) => <Text key={note} style={styles.line}>{note}</Text>)}
        <Text style={styles.section}>Learning history</Text>
        <Grid columns={["Date", "Time", "Subject", "Course", "Status", "Mode", "Duration"]} rows={model.history.map((row) => [row.date, row.time, row.subject, row.course, row.status, row.mode, row.duration])} empty="No learning history with a parent-facing status." />
        <Footer label={model.studentCode} />
      </Page>
    </Document>
  );
}

export function InvoicePdf({ model }: { model: InvoiceDocumentModel }) {
  return (
    <Document title={model.number}>
      <Page size="A4" style={styles.page}>
        <Header name={model.institutionName} logo={model.logoDataUrl} title="Invoice" subtitle={`${model.number} · ${model.date}`} />
        <Text style={styles.line}>Issuer {model.issuerName}{model.issuerTitle ? ` · ${model.issuerTitle}` : ""}</Text>
        <Text style={styles.line}>Student {model.studentName}{model.studentCode ? ` · ${model.studentCode}` : ""}</Text>
        <Text style={styles.line}>Payer {model.payerName}</Text>
        <Text style={styles.section}>Main tuition</Text>
        <Lines rows={model.tuition} />
        <Text style={styles.section}>Additional fees</Text>
        <Lines rows={model.additional} />
        <Text style={styles.section}>Discounts</Text>
        <Lines rows={model.discounts} />
        {model.other.length > 0 ? <Text style={styles.section}>Other stored charges</Text> : null}
        {model.other.length > 0 ? <Lines rows={model.other} /> : null}
        <Text style={styles.section}>Payments applied</Text>
        <Lines rows={model.payments} />
        <Text style={styles.section}>Credits applied</Text>
        <Lines rows={model.credits} />
        <Text style={styles.section}>Invoice total {model.total}</Text>
        <Text style={styles.line}>Outstanding on these courses {model.outstanding}</Text>
        {model.paymentInstructions ? <Text style={styles.line}>Payment instructions: {model.paymentInstructions}</Text> : null}
        <Footer label={model.number} />
      </Page>
    </Document>
  );
}

export function ReceiptPdf({ model }: { model: ReceiptDocumentModel }) {
  return (
    <Document title={model.number}>
      <Page size="A4" style={styles.page}>
        <Header name={model.institutionName} logo={model.logoDataUrl} title="Receipt" subtitle={`${model.number} · ${model.date}`} />
        <Text style={styles.line}>Issuer {model.issuerName}{model.issuerTitle ? ` · ${model.issuerTitle}` : ""}</Text>
        <Text style={styles.line}>Received from {model.studentName}{model.studentCode ? ` · ${model.studentCode}` : ""}</Text>
        <Text style={styles.line}>Method {model.method}{model.reference ? ` · Reference ${model.reference}` : ""}</Text>
        {model.status !== "Issued" ? <Text style={styles.warning}>{model.status}</Text> : null}
        {model.linkedReceipt ? <Text style={styles.line}>{model.linkedReceipt}</Text> : null}
        <Text style={styles.section}>Courses and allocated amounts</Text>
        <Lines rows={model.lines} />
        <Text style={styles.section}>Amount received {model.total}</Text>
        <View wrap={false} style={styles.signature}>
          <Text style={styles.muted}>Authorized signature</Text>
          <View style={styles.signLine} />
          <Text style={styles.line}>{model.issuerName}</Text>
          {model.issuerTitle ? <Text style={styles.muted}>{model.issuerTitle}</Text> : null}
        </View>
        <Footer label={model.number} />
      </Page>
    </Document>
  );
}

export function ReportPdf({ model }: { model: ReportDocumentModel }) {
  return (
    <Document title={model.title}>
      <Page size="A4" orientation={model.columns.length > 8 ? "landscape" : "portrait"} style={styles.page}>
        <Header name={model.institutionName} logo={model.logoDataUrl} title={model.title} subtitle={model.filterLine} />
        <Grid columns={model.columns} rows={model.rows} empty={model.empty} />
        <Footer label={model.title} />
      </Page>
    </Document>
  );
}
