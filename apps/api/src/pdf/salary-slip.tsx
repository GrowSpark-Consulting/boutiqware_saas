import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';

/* A4 salary slip: shop header from settings, employee, attendance, earnings, deductions, payments. */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

// Helvetica has no rupee glyph, so amounts print as "Rs." in the PDF.
const rs = (p: number | null | undefined) =>
  'Rs. ' + (Number(p ?? 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const d = (v: string | Date | null | undefined) =>
  v ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(v)) : '-';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const s = StyleSheet.create({
  page: { padding: 32, fontSize: 9, fontFamily: 'Helvetica', color: '#1e293b' },
  head: { flexDirection: 'row', justifyContent: 'space-between', borderBottom: '2 solid #2563eb', paddingBottom: 12, marginBottom: 14 },
  shop: { fontSize: 16, fontFamily: 'Helvetica-Bold', color: '#1e3a8a' },
  muted: { color: '#64748b' },
  h: { fontSize: 16, fontFamily: 'Helvetica-Bold', color: '#2563eb', textAlign: 'right' },
  box: { border: '1 solid #e2e8f0', borderRadius: 4, padding: 8, marginBottom: 10 },
  label: { color: '#64748b', fontSize: 8 },
  bold: { fontFamily: 'Helvetica-Bold' },
  th: { flexDirection: 'row', backgroundColor: '#eff6ff', padding: 6, fontFamily: 'Helvetica-Bold' },
  tr: { flexDirection: 'row', padding: 6, borderBottom: '1 solid #f1f5f9' },
  net: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#1e3a8a', color: '#ffffff', padding: 10, borderRadius: 4, marginTop: 6 },
});

function Field({ k, v }: { k: string; v: string | number }) {
  return (
    <View style={{ width: '33%', marginBottom: 6 }}>
      <Text style={s.label}>{k}</Text>
      <Text style={s.bold}>{String(v)}</Text>
    </View>
  );
}

export function renderSalarySlipPdf(slip: Row): Promise<Buffer> {
  const { employee: e, company: c, payroll: p, attendance: a } = slip;
  return renderToBuffer(
    <Document title={`Salary slip ${e.code} ${MONTHS[p.month - 1]} ${p.year}`}>
      <Page size="A4" style={s.page}>
        <View style={s.head}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {c.logoUrl ? <Image src={c.logoUrl} style={{ width: 44, height: 44, objectFit: 'contain' }} /> : null}
            <View>
              <Text style={s.shop}>{c.name}</Text>
              {c.address ? <Text style={s.muted}>{c.address}</Text> : null}
              <Text style={s.muted}>{[c.phone, c.email].filter(Boolean).join(' · ')}</Text>
              {c.gstin ? <Text style={s.muted}>GSTIN {c.gstin}</Text> : null}
            </View>
          </View>
          <View>
            <Text style={s.h}>SALARY SLIP</Text>
            <Text style={[s.muted, { textAlign: 'right' }]}>{MONTHS[p.month - 1]} {p.year}</Text>
            <Text style={[s.muted, { textAlign: 'right' }]}>{slip.slipRefNumber}</Text>
          </View>
        </View>

        <View style={[s.box, { flexDirection: 'row', flexWrap: 'wrap' }]}>
          <Field k="Employee" v={e.name} />
          <Field k="Employee ID" v={e.code} />
          <Field k="Department" v={e.department} />
          <Field k="Phone" v={e.phone || '-'} />
          <Field k="Joining date" v={d(e.joiningDate)} />
          <Field k="Payable days" v={p.payableDays} />
        </View>

        <View style={[s.box, { flexDirection: 'row', flexWrap: 'wrap' }]}>
          <Field k="Present" v={a.present} />
          <Field k="Absent" v={a.absent} />
          <Field k="Leave" v={a.leave} />
          <Field k="Half days" v={a.halfDay} />
          <Field k="Work hours" v={a.workHours} />
          <Field k="Overtime hours" v={a.overtime} />
        </View>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <View style={s.th}>
              <Text style={{ flex: 1 }}>Earnings</Text>
              <Text>Amount</Text>
            </View>
            {slip.earnings.map((x: Row) => (
              <View key={x.label} style={s.tr}>
                <Text style={{ flex: 1 }}>{x.label}</Text>
                <Text>{rs(x.amountPaise)}</Text>
              </View>
            ))}
            <View style={[s.tr, s.bold]}>
              <Text style={{ flex: 1 }}>Gross earnings</Text>
              <Text>{rs(slip.grossEarningsPaise)}</Text>
            </View>
          </View>
          <View style={{ flex: 1 }}>
            <View style={s.th}>
              <Text style={{ flex: 1 }}>Deductions</Text>
              <Text>Amount</Text>
            </View>
            {slip.deductions.length ? (
              slip.deductions.map((x: Row) => (
                <View key={x.label} style={s.tr}>
                  <Text style={{ flex: 1 }}>{x.label}</Text>
                  <Text>{rs(x.amountPaise)}</Text>
                </View>
              ))
            ) : (
              <View style={s.tr}>
                <Text style={s.muted}>No deductions</Text>
              </View>
            )}
            <View style={[s.tr, s.bold]}>
              <Text style={{ flex: 1 }}>Total deductions</Text>
              <Text>{rs(slip.totalDeductionsPaise)}</Text>
            </View>
          </View>
        </View>

        <View style={s.net}>
          <Text style={s.bold}>Net payable</Text>
          <Text style={s.bold}>{rs(slip.netPayablePaise)}</Text>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
          <Text>Paid: {rs(p.paidPaise)}</Text>
          <Text>Balance: {rs(p.remainingPaise)}</Text>
          <Text>Status: {String(p.paymentStatus).toUpperCase()}{p.isLocked ? ' · LOCKED' : ''}</Text>
        </View>

        {slip.transactions.length ? (
          <View style={{ marginTop: 14 }}>
            <View style={s.th}>
              <Text style={{ flex: 1.2 }}>Date</Text>
              <Text style={{ flex: 1.4 }}>Type</Text>
              <Text style={{ flex: 1 }}>Method</Text>
              <Text style={{ flex: 2 }}>Reference</Text>
              <Text style={{ flex: 1, textAlign: 'right' }}>Amount</Text>
            </View>
            {slip.transactions.map((t: Row) => (
              <View key={t.id} style={s.tr}>
                <Text style={{ flex: 1.2 }}>{d(t.paidAt)}</Text>
                <Text style={{ flex: 1.4 }}>{t.typeLabel}</Text>
                <Text style={{ flex: 1 }}>{String(t.method).replace('_', ' ')}</Text>
                <Text style={{ flex: 2 }}>{t.refNumber}</Text>
                <Text style={{ flex: 1, textAlign: 'right' }}>{rs(t.amountPaise)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={[s.muted, { position: 'absolute', bottom: 24, left: 32, right: 32, textAlign: 'center', fontSize: 7 }]}>
          Computer generated salary slip · {d(slip.generatedAt)}
        </Text>
      </Page>
    </Document>,
  );
}
