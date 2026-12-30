import { describe, expect, it } from 'vitest';
import {
  departmentsForType,
  planAvailability,
  workingDates,
  checkPayment,
  computeSegment,
  formatCustomerCode,
  formatJobCode,
  formatOrderCode,
  formatStaffCode,
  garmentBreakdown,
  invoiceTotals,
  loyaltyPoints,
  loyaltyTier,
  mapStageToOrderStatus,
  normalizeStageKey,
  orderTotals,
  paymentState,
  planCompleteStage,
  ScanConflict,
  shouldAdvanceOrderStatus,
  calculateSalary,
  tallyAttendance,
  salaryPaymentStatus,
  leaveDays,
  trialUsage,
  TRIAL_ORDER_LIMIT,
} from './index';

describe('pricing (paise)', () => {
  it('garment range = item range x qty + fabric x qty + additional - discount', () => {
    const b = garmentBreakdown({
      priceMinPaise: 1000_00,
      priceMaxPaise: 1500_00,
      fabricPricePaise: 200_00,
      additionalChargesPaise: 50_00,
      quantity: 2,
      discountType: 'percentage',
      discountValue: 10,
    });
    // raw min = 2000 + 400 + 50 = 2450 -> minus 245 = 2205
    expect(b.totalMin).toBe(2205_00);
    // raw max = 3000 + 400 + 50 = 3450 -> minus 345 = 3105
    expect(b.totalMax).toBe(3105_00);
  });

  it('custom range overrides item range; flat discount never goes negative', () => {
    const b = garmentBreakdown({
      priceMinPaise: 1000_00,
      priceMaxPaise: 1500_00,
      customMinPaise: 100_00,
      customMaxPaise: 100_00,
      discountType: 'flat',
      discountValue: 500_00,
    });
    expect(b.totalMin).toBe(0);
    expect(b.totalMax).toBe(0);
  });

  it('end-to-end example: Rs.1,100 blouse, Rs.600 advance leaves Rs.500', () => {
    const t = orderTotals([{ priceMinPaise: 1100_00, priceMaxPaise: 1100_00 }]);
    const first = checkPayment(t.totalMin, t.totalMax, 0, 600_00);
    expect(first).toMatchObject({ ok: true, type: 'advance', balanceMinAfter: 500_00 });
    const second = checkPayment(t.totalMin, t.totalMax, 600_00, 500_00);
    expect(second).toMatchObject({ ok: true, type: 'final_settlement', balanceMaxAfter: 0 });
    expect(checkPayment(t.totalMin, t.totalMax, 1100_00, 1_00)).toMatchObject({ ok: false, code: 'ALREADY_PAID' });
    expect(paymentState(t.totalMin, t.totalMax, 600_00).paymentStatus).toBe('partial');
  });

  it('first payment inside the range is full; above the max is rejected', () => {
    expect(checkPayment(1000_00, 1500_00, 0, 1200_00)).toMatchObject({ ok: true, type: 'full' });
    expect(checkPayment(1000_00, 1500_00, 0, 1600_00)).toMatchObject({ ok: false, code: 'EXCEEDS_BALANCE' });
  });

  it('invoice: discount before tax', () => {
    const t = invoiceTotals([{ pricePaise: 1000_00, qty: 2 }], 'flat', 200_00, 5);
    expect(t).toEqual({ subtotal: 2000_00, discount: 200_00, tax: 90_00, grandTotal: 1890_00 });
  });
});

describe('ids', () => {
  const d = new Date('2026-12-14T06:00:00Z'); // 11:30 IST
  it('formats codes like the live app', () => {
    expect(formatCustomerCode(2026, 583)).toBe('CUST-2026-00583');
    expect(formatOrderCode(d, 1)).toBe('14122026-0001');
    expect(formatJobCode('14122026-0001', 1)).toBe('14122026-0001.01');
    expect(formatStaffCode('tailor', d, 5)).toBe('TLR26120005');
  });
  it('uses the shop time zone for the date part', () => {
    // 20:00 UTC on 14 Dec is already 15 Dec in India
    expect(formatOrderCode(new Date('2026-12-14T20:00:00Z'), 2)).toBe('15122026-0002');
  });
});

describe('workflow and scan', () => {
  it('maps stages to order status like workflowSync', () => {
    expect(mapStageToOrderStatus('marking')).toBe('confirmed');
    expect(mapStageToOrderStatus('cutting')).toBe('cutting');
    expect(mapStageToOrderStatus('sewing')).toBe('stitching');
    expect(mapStageToOrderStatus('final_finishing')).toBe('ready-to-delivery');
    expect(mapStageToOrderStatus('ironing_packing')).toBe('ready-to-delivery');
    expect(mapStageToOrderStatus('delivered')).toBe('ready-to-delivery');
    expect(mapStageToOrderStatus('aari_started')).toBe('in-progress');
    expect(mapStageToOrderStatus('purchase')).toBe('in-progress');
  });

  it('normalizes stage keys', () => {
    expect(normalizeStageKey('Aari Work')).toBe('aari');
    expect(normalizeStageKey('Sewing')).toBe('stitching');
    expect(normalizeStageKey('Final Finishing')).toBe('final_finishing');
  });

  it('never moves an order backwards', () => {
    expect(shouldAdvanceOrderStatus('trial', 'cutting')).toBe(false);
    expect(shouldAdvanceOrderStatus('cutting', 'trial')).toBe(true);
    expect(shouldAdvanceOrderStatus('ready-to-delivery', 'ready-to-delivery')).toBe(true);
    expect(shouldAdvanceOrderStatus('delivered', 'ready-to-delivery')).toBe(false);
  });

  const stages = [
    { stageKey: 'cutting', position: 1, state: 'completed' as const, personName: 'Mahesh' },
    { stageKey: 'stitching', position: 2, state: 'active' as const, personName: 'Kumar' },
    { stageKey: 'trial', position: 3, state: 'pending' as const, personName: null },
  ];

  it('completes the active stage and credits the assigned worker', () => {
    const plan = planCompleteStage({ overallStatus: 'open' }, stages, 'stitching', 'QR Scanner');
    expect(plan.active.stageKey).toBe('stitching');
    expect(plan.next?.stageKey).toBe('trial');
    expect(plan.orderStatus).toBe('trial');
    expect(plan.completedByName).toBe('Kumar');
  });

  it('rejects a stale scan with STAGE_ALREADY_COMPLETED', () => {
    expect(() => planCompleteStage({ overallStatus: 'open' }, stages, 'cutting', 'QR Scanner')).toThrow(ScanConflict);
  });

  it('last stage sets ready-to-delivery; completed jobs cannot be scanned', () => {
    const last = [
      { stageKey: 'cutting', position: 1, state: 'completed' as const },
      { stageKey: 'alteration', position: 2, state: 'active' as const },
    ];
    const plan = planCompleteStage({ overallStatus: 'open' }, last, undefined, 'QR Scanner');
    expect(plan.isLast).toBe(true);
    expect(plan.orderStatus).toBe('ready-to-delivery');
    expect(plan.completedByName).toBe('QR Scanner');
    expect(() => planCompleteStage({ overallStatus: 'completed' }, last, undefined, 'x')).toThrow(/already completed/);
  });
});

describe('crm', () => {
  const now = new Date('2026-12-14T00:00:00Z');
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
  it('applies the segment rules in order', () => {
    const base = { totalOrders: 1, deliveredOrders: 0, deliveredLast30d: 0, totalSpentPaise: 0, firstOrderAt: daysAgo(5), lastOrderAt: daysAgo(5) };
    expect(computeSegment(base, {}, now)).toBe('New');
    expect(computeSegment({ ...base, lastOrderAt: daysAgo(120) }, {}, now)).toBe('Inactive');
    expect(computeSegment({ ...base, deliveredLast30d: 3, deliveredOrders: 3, totalOrders: 3 }, {}, now)).toBe('VIP');
    expect(computeSegment({ ...base, totalSpentPaise: 50_000_00 }, {}, now)).toBe('VIP');
    expect(computeSegment({ ...base, totalSpentPaise: 30_000_00 }, {}, now)).toBe('High value');
    expect(computeSegment({ ...base, totalOrders: 2, deliveredOrders: 2, firstOrderAt: daysAgo(60) }, {}, now)).toBe('Regular');
    // never ordered = Inactive (live classifyCustomer uses 9999 days when there is no purchase)
    expect(computeSegment({ ...base, totalOrders: 0, firstOrderAt: null, lastOrderAt: null }, {}, now)).toBe('Inactive');
  });
  it('loyalty: 1 point per Rs.500 delivered; tiers at 100 and 250', () => {
    expect(loyaltyPoints(1100_00)).toBe(2);
    expect(loyaltyTier(99)).toBe('Member');
    expect(loyaltyTier(100)).toBe('Silver');
    expect(loyaltyTier(250)).toBe('Gold');
  });
});

describe('payroll', () => {
  it('pays earned days plus overtime minus penalties and tax', () => {
    const s = calculateSalary(30_000_00, { present: 28, late: 2, halfDay: 0, leave: 2, absent: 0, overtimeHours: 4 }, { overtimeRatePaise: 100_00, latePenaltyPaise: 50_00, taxPercent: 0 }, 11, 2026);
    // November has 30 days -> 1000/day; 30 payable days = 30000; OT 400; late 100
    expect(s.grossPaise).toBe(30_400_00);
    expect(s.netPaise).toBe(30_300_00);
  });
  it('matches live rupee rounding on an uneven month', () => {
    // Live: 15000/31 per day; payable 20 + 2 leave + 2 half days = 23 -> 11129.03; OT 3.5h x 100 = 350
    // gross Math.round(11479.03) = 11479; net Math.round(11479.03 - 100) = 11379
    const stats = tallyAttendance([
      ...Array(18).fill({ status: 'present' }),
      { status: 'late', overtimeHours: 2 },
      { status: 'late', overtimeHours: 1.5 },
      { status: 'leave' },
      { status: 'leave' },
      { status: 'half_day' },
      { status: 'half_day' },
      ...Array(5).fill({ status: 'absent' }),
    ]);
    expect(stats).toMatchObject({ present: 20, late: 2, leave: 2, halfDay: 2, absent: 5, overtimeHours: 3.5 });
    const cfg = { overtimeRatePaise: 100_00, latePenaltyPaise: 50_00, taxPercent: 0 };
    const s = calculateSalary(15_000_00, stats, cfg, 12, 2026);
    expect(s.payableDays).toBe(23);
    expect(s.grossPaise).toBe(11_479_00);
    expect(s.netPaise).toBe(11_379_00);
    expect(s.perDayPaise).toBe(48_387);
    // with 2% tax: Math.round(11479.032 - 100 - 229.58) = 11149
    expect(calculateSalary(15_000_00, stats, { ...cfg, taxPercent: 2 }, 12, 2026).netPaise).toBe(11_149_00);
  });
  it('never pays below zero and reports payment status as live', () => {
    const s = calculateSalary(1_000_00, { present: 1, late: 1, halfDay: 0, leave: 0, absent: 0, overtimeHours: 0 }, { overtimeRatePaise: 0, latePenaltyPaise: 500_00, taxPercent: 0 }, 2, 2026);
    expect(s.netPaise).toBe(0);
    expect(salaryPaymentStatus(10_000_00, 0)).toBe('unpaid');
    expect(salaryPaymentStatus(10_000_00, 4_000_00)).toBe('partial');
    expect(salaryPaymentStatus(10_000_00, 10_000_00)).toBe('paid');
    expect(leaveDays('2026-12-30', '2027-01-02')).toBe(4);
  });
});

import { formatDateIN, orderShareMessage, renderTemplate, templatePlaceholders, toE164, whatsappChatUrl } from './messaging';

describe('WhatsApp messages', () => {
  it('fills placeholders and drops unknown ones', () => {
    expect(renderTemplate('Hi {{customerName}}, #{{ orderCode }} {{missing}}!', { customerName: 'Abi', orderCode: '14122026-0001' })).toBe(
      'Hi Abi, #14122026-0001 !',
    );
    expect(templatePlaceholders('{{a}} {{b}} {{a}}')).toEqual(['a', 'b']);
  });
  it('formats phone numbers like live', () => {
    expect(toE164('98765 43210')).toBe('+919876543210');
    expect(toE164('919876543210')).toBe('+919876543210');
    expect(toE164('09876543210')).toBe('+919876543210');
    expect(toE164('+1 415 523 8886')).toBe('+14155238886');
    expect(toE164('12345')).toBeNull();
    expect(toE164('')).toBeNull();
  });
  it('shows dates as DD/MM/YYYY', () => {
    expect(formatDateIN('2026-12-20')).toBe('20/12/2026');
    expect(formatDateIN(null)).toBe('');
  });
});

describe('WhatsApp click-to-chat', () => {
  it('builds wa.me links with the number and an encoded message', () => {
    expect(whatsappChatUrl('98765 43210')).toBe('https://wa.me/919876543210');
    expect(whatsappChatUrl('9876543210', 'Hi & welcome\nOrder #1')).toBe('https://wa.me/919876543210?text=Hi%20%26%20welcome%0AOrder%20%231');
    expect(whatsappChatUrl('+44 7700 900123', '  ')).toBe('https://wa.me/447700900123');
    expect(whatsappChatUrl('123')).toBeNull();
    expect(whatsappChatUrl(null, 'x')).toBeNull();
  });
  it('writes the order summary with the shop name', () => {
    const m = orderShareMessage({ shopName: 'Asha Boutique', orderCode: '14122026-0001', customerName: 'Abi', phone: '9876543210', amountPaid: '₹600', deliveryDate: '2026-12-20', statusLabel: 'Confirmed', orderCardUrl: 'https://x/order-card/t' });
    expect(m.split('\n')[0]).toBe('Asha Boutique');
    expect(m).toContain('Delivery Date: 20 Dec 2026');
    expect(m).toContain('Order Card:\nhttps://x/order-card/t');
    expect(m).not.toContain('Invoice:');
    expect(m.endsWith('Thank you for choosing Asha Boutique.')).toBe(true);
  });
});

import { formatINR } from './money';

describe('formatINR', () => {
  it('puts the minus sign before the rupee symbol', () => {
    expect(formatINR(-715400)).toBe('-₹7,154');
    expect(formatINR(12345678)).toBe('₹1,23,456.78');
    expect(formatINR(0)).toBe('₹0');
  });
});


describe('capacity planner', () => {
  const staff = [
    { id: 'a', name: 'Asha', departments: ['sewing' as const], capacityHours: 40, existingHours: 0 },
    { id: 'b', name: 'Bala', departments: ['sewing' as const], capacityHours: 40, existingHours: 20 },
    { id: 'c', name: 'Chitra', departments: ['cutting' as const], capacityHours: 0, existingHours: 0 },
  ];
  const task = (id: string, department: 'sewing' | 'cutting' | 'marking', hours: number, priority = 2, splittable = false) => ({ id, department, hours, priority, splittable });

  it('gives the task to the least loaded person in the department', () => {
    const plan = planAvailability(staff, [task('t1', 'sewing', 10)]);
    expect(plan.assignments[0]!.assignees).toEqual([{ personId: 'a', name: 'Asha', hours: 10 }]);
    expect(plan.overall).toBe('available');
  });

  it('splits a splittable task between the two least loaded people', () => {
    const plan = planAvailability(staff, [task('t1', 'sewing', 11, 2, true)]);
    expect(plan.assignments[0]!.split).toBe(true);
    expect(plan.assignments[0]!.assignees.map((x) => x.hours)).toEqual([5.5, 5.5]);
  });

  it('places higher priority first and reports the load status', () => {
    const plan = planAvailability(staff, [task('low', 'sewing', 30, 1), task('high', 'sewing', 30, 3)]);
    expect(plan.assignments.find((x) => x.taskId === 'high')!.assignees[0]!.name).toBe('Asha');
    expect(plan.assignments.find((x) => x.taskId === 'low')!.assignees[0]!.name).toBe('Bala');
    expect(plan.people.find((p) => p.id === 'b')!.status).toBe('overloaded');
    expect(plan.overall).toBe('overloaded');
    expect(plan.recommendations[0]).toContain('Bala is overloaded');
  });

  it('skips people with no capacity and reports departments nobody can cover', () => {
    const plan = planAvailability(staff, [task('t1', 'cutting', 4), task('t2', 'marking', 2)]);
    expect(plan.assignments.every((x) => x.assignees.length === 0)).toBe(true);
    expect(plan.unstaffed.sort()).toEqual(['cutting', 'marking']);
    expect(plan.overall).toBe('overloaded');
  });

  it('counts working days without weekly offs and holidays', () => {
    // 2026-12-14 is a Monday. Sunday off, 25 Dec a holiday.
    const days = workingDates('2026-12-14', '2026-12-27', () => ({ weeklyOffs: [0], holidays: ['2026-12-25'] }));
    expect(days).toHaveLength(11);
    expect(days).not.toContain('2026-12-20');
    expect(days).not.toContain('2026-12-25');
  });

  it('maps staff types to departments', () => {
    expect(departmentsForType('tailor')).toEqual(['sewing']);
    expect(departmentsForType('aari')).toEqual(['aari', 'marking']);
    expect(departmentsForType('store_keeper')).toEqual([]);
  });
});

describe('trial usage', () => {
  it('counts down to the order limit and ends at it', () => {
    expect(trialUsage(0)).toEqual({ orderLimit: TRIAL_ORDER_LIMIT, ordersUsed: 0, ordersLeft: TRIAL_ORDER_LIMIT, ended: false });
    expect(trialUsage(TRIAL_ORDER_LIMIT - 1).ended).toBe(false);
    expect(trialUsage(TRIAL_ORDER_LIMIT).ended).toBe(true);
    expect(trialUsage(TRIAL_ORDER_LIMIT + 5).ordersLeft).toBe(0);
  });
});
