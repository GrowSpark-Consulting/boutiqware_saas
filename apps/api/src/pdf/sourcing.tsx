import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { formatINR } from '@bw/domain';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const s = StyleSheet.create({
  page: { padding: 24, fontSize: 8, fontFamily: 'Helvetica', color: '#252d3c' },
  title: { fontSize: 14, fontFamily: 'Helvetica-Bold', color: '#1f3865' },
  th: { flexDirection: 'row', backgroundColor: '#f2f5fb', color: '#1f3865', paddingVertical: 5, fontFamily: 'Helvetica-Bold', marginTop: 10 },
  tr: { flexDirection: 'row', borderBottom: '1 solid #e1e5eb', paddingVertical: 4 },
});

const TYPE: Record<string, string> = { fabrics: 'Fabrics', trims: 'Trims', accessories: 'Accessories', embroidery: 'Embroidery' };
const STATUS: Record<string, string> = { to_start: 'To start', in_progress: 'In progress', ordered: 'Ordered', delivered: 'Delivered', delayed: 'Delayed' };
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const cols: [string, number, (r: Row) => string][] = [
  ['Client / Order', 1.6, (r) => [r.clientLabel || r.customerName, r.orderCode ? `#${r.orderCode}` : ''].filter(Boolean).join(' ')],
  ['Product', 1.8, (r) => r.productName],
  ['Type', 0.9, (r) => TYPE[r.type] ?? r.type],
  ['Qty', 0.6, (r) => `${r.quantity}${r.unit ? ' ' + r.unit : ''}`],
  ['Amount', 0.9, (r) => (r.amountPaise != null ? formatINR(Number(r.amountPaise)) : '-')],
  ['Status', 0.9, (r) => STATUS[r.status] ?? r.status],
  ['Priority', 0.7, (r) => cap(String(r.priority))],
  ['Supplier', 1.2, (r) => r.supplier ?? '-'],
  ['Delivery', 0.9, (r) => (r.deliveryDate ? String(r.deliveryDate).split('-').reverse().join('/') : '-')],
];

export function renderSourcingPdf(shop: string, rows: Row[]): Promise<Buffer> {
  const total = rows.reduce((a, r) => a + Number(r.amountPaise ?? 0), 0);
  return renderToBuffer(
    <Document title="Sourcing list">
      <Page size="A4" orientation="landscape" style={s.page}>
        <Text style={s.title}>{shop} · Sourcing list</Text>
        <Text style={{ color: '#636d80' }}>
          {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date())} · {rows.length} items · {formatINR(total)}
        </Text>
        <View style={s.th}>
          {cols.map(([h, w]) => (
            <Text key={h} style={{ flex: w, paddingHorizontal: 3 }}>{h}</Text>
          ))}
        </View>
        {rows.map((r) => (
          <View key={r.id} style={s.tr} wrap={false}>
            {cols.map(([h, w, f]) => (
              <Text key={h} style={{ flex: w, paddingHorizontal: 3 }}>{f(r)}</Text>
            ))}
          </View>
        ))}
      </Page>
    </Document>,
  );
}
