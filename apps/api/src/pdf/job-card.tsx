import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import QRCode from 'qrcode';

/* Printable job card (spec "Job card"): shop name, garment, order and work IDs, active stage, QR,
   worker responsibilities, special instructions and stage history. Shop details come from settings. */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Card = Record<string, any>;

const s = StyleSheet.create({
  page: { padding: 28, fontSize: 9, fontFamily: 'Helvetica', color: '#1e293b' },
  header: { flexDirection: 'row', justifyContent: 'space-between', borderBottom: '2 solid #2563eb', paddingBottom: 10, marginBottom: 12 },
  shop: { fontSize: 15, fontFamily: 'Helvetica-Bold', color: '#1e3a8a' },
  muted: { color: '#64748b' },
  title: { fontSize: 11, fontFamily: 'Helvetica-Bold', letterSpacing: 2, color: '#2563eb', marginTop: 4 },
  garment: { fontSize: 14, fontFamily: 'Helvetica-Bold', marginBottom: 2 },
  row: { flexDirection: 'row', gap: 12 },
  box: { border: '1 solid #e2e8f0', borderRadius: 6, padding: 8, marginBottom: 10 },
  label: { fontSize: 7, color: '#64748b', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 2 },
  value: { fontSize: 10, fontFamily: 'Helvetica-Bold' },
  section: { fontSize: 9, fontFamily: 'Helvetica-Bold', color: '#1e3a8a', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 },
  tr: { flexDirection: 'row', borderBottom: '1 solid #f1f5f9', paddingVertical: 4 },
  badge: { fontSize: 8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
});

const stateStyle = (st: string) =>
  st === 'completed' ? { backgroundColor: '#dcfce7', color: '#166534' } : st === 'active' ? { backgroundColor: '#dbeafe', color: '#1d4ed8' } : { backgroundColor: '#f1f5f9', color: '#475569' };

const fmtDate = (d: string | null | undefined) =>
  d ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(d)) : '-';

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.label}>{label}</Text>
      <Text style={s.value}>{value || '-'}</Text>
    </View>
  );
}

function JobCardDocument({ card, qr, logo }: { card: Card; qr: string; logo: string | null }) {
  const stages: Card[] = card.stages ?? [];
  const measurements = ((card.measurementList ?? []) as { key: string; label: string; unit: string; value: string | number }[]).map((m) => [m.label, `${m.value} ${m.unit ?? ''}`.trim()] as const);
  const done = stages.filter((x) => x.state === 'completed');
  return (
    <Document title={`Job card ${card.code}`}>
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            {logo ? <Image src={logo} style={{ width: 40, height: 40, objectFit: 'contain' }} /> : null}
            <View>
              <Text style={s.shop}>{card.shop?.name ?? ''}</Text>
              {card.shop?.address ? <Text style={s.muted}>{card.shop.address}</Text> : null}
              {card.shop?.phone ? <Text style={s.muted}>{card.shop.phone}</Text> : null}
              <Text style={s.title}>JOB CARD</Text>
            </View>
          </View>
          <View style={{ alignItems: 'center' }}>
            <Image src={qr} style={{ width: 96, height: 96 }} />
            <Text style={[s.muted, { fontSize: 7 }]}>Scan to advance</Text>
          </View>
        </View>

        <Text style={s.garment}>{card.garmentName}</Text>
        <Text style={[s.muted, { marginBottom: 10 }]}>
          Order #{card.orderCode} · Work ID {card.code} · {card.customerName}
        </Text>

        <View style={[s.box, s.row]}>
          <Field label="Active stage" value={card.currentStageLabel} />
          <Field label="Due date" value={fmtDate(card.estimatedDelivery ?? card.deliveryDate)} />
          <Field label="Priority" value={String(card.priority ?? 'normal').toUpperCase()} />
          <Field label="Status" value={card.overallStatus === 'completed' ? 'Completed' : 'Open'} />
        </View>
        <View style={[s.box, s.row]}>
          <Field label="Category" value={card.categoryName ?? ''} />
          <Field label="Item" value={card.itemName ?? ''} />
          <Field label="Quantity" value={String(card.quantity ?? 1)} />
          <Field label="Fabric" value={card.fabricSource === 'shop' ? `${card.fabricName ?? 'Shop'} ${card.fabricMeters ?? ''}m` : `Customer ${card.fabricMeters ? card.fabricMeters + 'm' : ''}`} />
        </View>

        <View style={s.box}>
          <Text style={s.section}>Worker responsibilities</Text>
          {stages.map((st) => (
            <View key={st.id} style={s.tr}>
              <Text style={{ width: 20 }}>{st.position}.</Text>
              <Text style={{ flex: 2, fontFamily: 'Helvetica-Bold' }}>{st.label}</Text>
              <Text style={{ flex: 2 }}>{st.personName ?? 'Unassigned'}</Text>
              <Text style={{ flex: 1.5 }}>{st.personType ? String(st.personType).replace('_', ' ') : ''}</Text>
              <Text style={[s.badge, stateStyle(st.state)]}>{st.state === 'completed' ? 'DONE' : st.state.toUpperCase()}</Text>
            </View>
          ))}
        </View>

        {measurements.length ? (
          <View style={s.box}>
            <Text style={s.section}>Measurements{card.templateName ? ` (${card.templateName})` : ''}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {measurements.map(([k, v]) => (
                <Text key={k} style={{ width: '25%', marginBottom: 3 }}>
                  {k}: <Text style={{ fontFamily: 'Helvetica-Bold' }}>{String(v)}</Text>
                </Text>
              ))}
            </View>
          </View>
        ) : null}

        {card.additionalInfo ? (
          <View style={s.box}>
            <Text style={s.section}>Special instructions</Text>
            <Text>{card.additionalInfo}</Text>
          </View>
        ) : null}

        {done.length ? (
          <View style={s.box}>
            <Text style={s.section}>Stage history</Text>
            {done.map((st) => (
              <View key={st.id} style={s.tr}>
                <Text style={{ flex: 2 }}>{st.label}</Text>
                <Text style={{ flex: 2 }}>{st.completedByName ?? ''}</Text>
                <Text style={{ flex: 2 }}>
                  {st.completedAt ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(st.completedAt)) : ''}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </Page>
    </Document>
  );
}

export async function renderJobCardPdf(card: Card, logo: string | null): Promise<Buffer> {
  const qr = await QRCode.toDataURL(card.qrUrl, { margin: 1, width: 300 });
  return renderToBuffer(<JobCardDocument card={card} qr={qr} logo={logo} />);
}
