import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';

/* A4 invoice with shop header from settings, garments, totals, payments and balance. */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

// Helvetica has no rupee glyph, so amounts print as "Rs." in the PDF.
const rs = (p: number | null | undefined) =>
  'Rs. ' + (Number(p ?? 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const d = (v: string | Date | null | undefined) =>
  v ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(v)) : '-';

const s = StyleSheet.create({
  page: { padding: 32, fontSize: 9, fontFamily: 'Helvetica', color: '#1e293b' },
  head: { flexDirection: 'row', justifyContent: 'space-between', borderBottom: '2 solid #2563eb', paddingBottom: 12, marginBottom: 14 },
  shop: { fontSize: 16, fontFamily: 'Helvetica-Bold', color: '#1e3a8a' },
  muted: { color: '#64748b' },
  h: { fontSize: 18, fontFamily: 'Helvetica-Bold', color: '#2563eb', textAlign: 'right' },
  th: { flexDirection: 'row', backgroundColor: '#eff6ff', padding: 6, fontFamily: 'Helvetica-Bold' },
  tr: { flexDirection: 'row', padding: 6, borderBottom: '1 solid #f1f5f9' },
  tot: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  stamp: { fontSize: 10, fontFamily: 'Helvetica-Bold', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4, alignSelf: 'flex-end', marginTop: 4 },
});

export function renderInvoicePdf(data: { inv: Row; shop: Row; cust: Row }): Promise<Buffer> {
  const { inv, shop, cust } = data;
  const address = [cust.addressLine1, cust.addressLine2, cust.city, cust.state, cust.pincode].filter(Boolean).join(', ');
  const stamp =
    inv.status === 'paid' ? { backgroundColor: '#dcfce7', color: '#166534' } : inv.status === 'cancelled' ? { backgroundColor: '#fee2e2', color: '#991b1b' } : { backgroundColor: '#dbeafe', color: '#1d4ed8' };
  return renderToBuffer(
    <Document title={`Invoice ${inv.number}`}>
      <Page size="A4" style={s.page}>
        <View style={s.head}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {shop.logo ? <Image src={shop.logo} style={{ width: 46, height: 46, objectFit: 'contain' }} /> : null}
            <View>
              <Text style={s.shop}>{shop.name}</Text>
              {shop.address ? <Text style={s.muted}>{shop.address}</Text> : null}
              <Text style={s.muted}>{[shop.phone, shop.email].filter(Boolean).join(' · ')}</Text>
              {shop.gstin ? <Text style={s.muted}>GSTIN: {shop.gstin}</Text> : null}
            </View>
          </View>
          <View>
            <Text style={s.h}>INVOICE</Text>
            <Text style={{ textAlign: 'right' }}>{inv.number}</Text>
            <Text style={[s.muted, { textAlign: 'right' }]}>Date: {d(inv.issuedAt ?? inv.createdAt)}</Text>
            <Text style={[s.muted, { textAlign: 'right' }]}>Order #{inv.orderCode}</Text>
            <Text style={[s.stamp, stamp]}>{String(inv.status).toUpperCase()}</Text>
          </View>
        </View>

        <View style={{ marginBottom: 12 }}>
          <Text style={[s.muted, { fontSize: 8 }]}>BILL TO</Text>
          <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 11 }}>{cust.name}</Text>
          <Text>{cust.phone}</Text>
          {address ? <Text style={s.muted}>{address}</Text> : null}
        </View>

        <View style={s.th}>
          <Text style={{ width: 24 }}>#</Text>
          <Text style={{ flex: 4 }}>Description</Text>
          <Text style={{ flex: 1, textAlign: 'right' }}>Qty</Text>
          <Text style={{ flex: 2, textAlign: 'right' }}>Rate</Text>
          <Text style={{ flex: 2, textAlign: 'right' }}>Amount</Text>
        </View>
        {(inv.items as Row[]).map((it, i) => (
          <View key={it.id} style={s.tr}>
            <Text style={{ width: 24 }}>{i + 1}</Text>
            <Text style={{ flex: 4 }}>{it.description}</Text>
            <Text style={{ flex: 1, textAlign: 'right' }}>{it.qty}</Text>
            <Text style={{ flex: 2, textAlign: 'right' }}>{rs(it.unitPricePaise)}</Text>
            <Text style={{ flex: 2, textAlign: 'right' }}>{rs(it.amountPaise)}</Text>
          </View>
        ))}

        <View style={{ flexDirection: 'row', marginTop: 12 }}>
          <View style={{ flex: 1, paddingRight: 20 }}>
            {(inv.payments as Row[]).length ? <Text style={[s.muted, { fontSize: 8, marginBottom: 4 }]}>PAYMENTS RECEIVED</Text> : null}
            {(inv.payments as Row[]).map((p) => (
              <Text key={p.id}>
                {d(p.paidAt)} · {String(p.method).replace('_', ' ').toUpperCase()} · {rs(p.amountPaise)}
              </Text>
            ))}
            {inv.notes ? <Text style={[s.muted, { marginTop: 8 }]}>Notes: {inv.notes}</Text> : null}
          </View>
          <View style={{ width: 220 }}>
            <View style={s.tot}><Text>Subtotal</Text><Text>{rs(inv.subtotalPaise)}</Text></View>
            {Number(inv.discountPaise) ? <View style={s.tot}><Text>Discount</Text><Text>- {rs(inv.discountPaise)}</Text></View> : null}
            {Number(inv.taxPaise) ? <View style={s.tot}><Text>Tax ({inv.taxPercent}%)</Text><Text>{rs(inv.taxPaise)}</Text></View> : null}
            <View style={[s.tot, { borderTop: '1 solid #cbd5e1', marginTop: 4, paddingTop: 6 }]}>
              <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 11 }}>Grand total</Text>
              <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 11 }}>{rs(inv.grandTotalPaise)}</Text>
            </View>
            <View style={s.tot}><Text>Paid</Text><Text>{rs(inv.paidPaise)}</Text></View>
            <View style={s.tot}><Text style={{ fontFamily: 'Helvetica-Bold' }}>Balance due</Text><Text style={{ fontFamily: 'Helvetica-Bold', color: Number(inv.duePaise) ? '#dc2626' : '#166534' }}>{rs(inv.duePaise)}</Text></View>
          </View>
        </View>

        <Text style={[s.muted, { position: 'absolute', bottom: 28, left: 32, right: 32, textAlign: 'center', fontSize: 8 }]}>
          {shop.invoiceFooter || 'Thank you for your business.'}
        </Text>
      </Page>
    </Document>,
  );
}
