'use client';

import { useState, type ReactNode } from 'react';
import { AlertCircle, BookOpen, Building, Calendar, Globe, Hash, Home, Mail, MapPin, Phone, Save, User } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

export interface CustomerFormValues {
  salutation: string;
  firstName: string;
  lastName: string;
  dob: string;
  phone: string;
  whatsapp: string;
  email: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  notes: string;
}

export const EMPTY_CUSTOMER: CustomerFormValues = {
  salutation: 'Mr.', firstName: '', lastName: '', dob: '', phone: '', whatsapp: '', email: '',
  addressLine1: '', addressLine2: '', city: '', state: '', pincode: '', notes: '',
};

const SALUTATIONS = ['Mr.', 'Mrs.', 'Ms.', 'Dr.'];
type Errors = Partial<Record<keyof CustomerFormValues, string>>;

/** Live AddCustomer validation: name, 10-digit phone and WhatsApp, address line 1; optional email and 6-digit pincode. */
function validate(f: CustomerFormValues): Errors {
  const e: Errors = {};
  if (!f.firstName.trim()) e.firstName = 'First name is required';
  if (!f.phone) e.phone = 'Phone number is required';
  else if (f.phone.length !== 10) e.phone = 'Phone number must be 10 digits';
  if (!f.whatsapp) e.whatsapp = 'WhatsApp number is required';
  else if (f.whatsapp.length !== 10) e.whatsapp = 'WhatsApp number must be 10 digits';
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) e.email = 'Enter a valid email address';
  if (!f.addressLine1.trim()) e.addressLine1 = 'Address is required';
  if (f.pincode && f.pincode.length !== 6) e.pincode = 'Pincode must be 6 digits';
  return e;
}

/** Body for POST /customers and PATCH /customers/:id. */
export function customerPayload(f: CustomerFormValues) {
  const opt = (v: string) => v.trim() || null;
  return {
    salutation: f.salutation,
    firstName: f.firstName.trim(),
    lastName: opt(f.lastName),
    dob: f.dob || null,
    phone: f.phone,
    whatsapp: f.whatsapp || null,
    email: opt(f.email),
    addressLine1: opt(f.addressLine1),
    addressLine2: opt(f.addressLine2),
    city: opt(f.city),
    state: opt(f.state),
    pincode: f.pincode || null,
    notes: opt(f.notes),
  };
}

const label = 'block text-[10px] sm:text-xs font-bold uppercase text-ink-500 mb-1 sm:mb-2 tracking-wider';
const input = (err?: string, icon = true) =>
  cn(
    'w-full py-3 sm:py-4 bg-ink-50 border rounded-lg sm:rounded-xl focus:ring-2 sm:focus:ring-4 focus:ring-primary-500/10 focus:border-primary-500 outline-none transition-all font-medium text-sm sm:text-base',
    icon ? 'pl-9 sm:pl-12 pr-3 sm:pr-5' : 'px-3 sm:px-5',
    err ? 'border-danger-300 bg-danger-50' : 'border-ink-200',
  );

function Err({ msg }: { msg?: string }) {
  if (!msg) return null;
  return (
    <p className="text-danger-500 text-[10px] sm:text-xs mt-1 flex items-center gap-1">
      <AlertCircle size={10} /> {msg}
    </p>
  );
}

function Icon({ children }: { children: ReactNode }) {
  return <span className="absolute left-3 sm:left-4 top-3.5 sm:top-[18px] text-ink-500 pointer-events-none">{children}</span>;
}

/**
 * Live AddCustomer form (also used for editing). `onSubmit` may throw an ApiError; a duplicate
 * phone number is shown under the phone field.
 */
export function CustomerForm({
  initial = EMPTY_CUSTOMER,
  submitLabel,
  busyLabel,
  onSubmit,
  onCancel,
  showPreview = true,
}: {
  initial?: CustomerFormValues;
  submitLabel: string;
  busyLabel: string;
  onSubmit: (v: CustomerFormValues) => Promise<void>;
  onCancel: () => void;
  showPreview?: boolean;
}) {
  const [f, setF] = useState<CustomerFormValues>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const set = (name: keyof CustomerFormValues, raw: string) => {
    let value = raw;
    if (name === 'phone' || name === 'whatsapp' || name === 'pincode') value = raw.replace(/\D/g, '').slice(0, name === 'pincode' ? 6 : 10);
    setF((p) => ({ ...p, [name]: value }));
    if (errors[name]) setErrors((p) => ({ ...p, [name]: undefined }));
  };
  const bind = (name: keyof CustomerFormValues) => ({ name, value: f[name], onChange: (e: { target: { value: string } }) => set(name, e.target.value) });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errs = validate(f);
    setErrors(errs);
    if (Object.keys(errs).length) {
      setFormError('Please fix the errors in the form');
      return;
    }
    setBusy(true);
    try {
      await onSubmit(f);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DUPLICATE_PHONE') setErrors((p) => ({ ...p, phone: err.message }));
      else setFormError(err instanceof Error ? err.message : 'Could not save the customer.');
    } finally {
      setBusy(false);
    }
  };

  const fullName = `${f.salutation} ${f.firstName} ${f.lastName}`.replace(/\s+/g, ' ').trim();

  return (
    <>
      {showPreview && f.firstName && (
        <div className="bg-primary-50 border border-primary-200 rounded-xl p-3 sm:p-4 flex items-center gap-3 mb-4">
          <User size={18} className="text-primary-600 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="text-[10px] sm:text-xs text-primary-600 font-semibold">Preview</span>
            <p className="text-base sm:text-lg font-bold text-ink-800 truncate">{fullName}</p>
          </div>
        </div>
      )}
      {showPreview && f.firstName && f.phone && (
        <div className="bg-secondary-50 border border-secondary-200 rounded-xl p-3 sm:p-4 flex items-center gap-3 mb-4">
          <Hash size={18} className="text-secondary-600 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="text-[10px] sm:text-xs text-secondary-600 font-semibold">Customer ID</span>
            <p className="text-sm sm:text-base font-mono font-bold text-secondary-800 truncate">CUST-{new Date().getFullYear()}-#####</p>
            <p className="text-[10px] sm:text-xs text-secondary-500 mt-1">Auto-generated on save</p>
          </div>
        </div>
      )}

      <form onSubmit={submit} noValidate className="bg-white rounded-xl sm:rounded-2xl shadow-sm border border-ink-100 overflow-hidden">
        <div className="p-4 sm:p-6 lg:p-8 border-b border-ink-100">
          <h2 className="text-base sm:text-lg font-bold text-ink-800 mb-4 sm:mb-6 flex items-center gap-2">
            <div className="w-6 h-6 sm:w-8 sm:h-8 bg-primary-100 rounded-lg flex items-center justify-center">
              <User size={14} className="text-primary-600" />
            </div>
            Customer Details
          </h2>
          <div className="space-y-4 sm:space-y-6">
            <div>
              <span className={cn(label, 'sm:mb-3')}>Salutation <span className="text-danger-500">*</span></span>
              <div className="flex flex-wrap gap-3 sm:gap-4">
                {SALUTATIONS.map((s) => (
                  <label key={s} className="flex items-center gap-1.5 sm:gap-2 cursor-pointer group">
                    <input type="radio" name="salutation" value={s} checked={f.salutation === s} onChange={() => set('salutation', s)}
                      className="w-3 h-3 sm:w-4 sm:h-4 text-primary-600 border-ink-300 focus:ring-primary-500" />
                    <span className="text-xs sm:text-sm font-medium text-ink-700 group-hover:text-primary-600 transition-colors">{s}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
              <div>
                <label className={label} htmlFor="firstName">First Name <span className="text-danger-500">*</span></label>
                <input id="firstName" type="text" placeholder="Enter first name" maxLength={80} {...bind('firstName')} className={input(errors.firstName, false)} />
                <Err msg={errors.firstName} />
              </div>
              <div>
                <label className={label} htmlFor="lastName">Last Name</label>
                <input id="lastName" type="text" placeholder="Enter last name" maxLength={80} {...bind('lastName')} className={input(undefined, false)} />
              </div>
            </div>
            <div>
              <label className={label} htmlFor="dob">Date of Birth</label>
              <div className="relative">
                <Icon><Calendar size={16} /></Icon>
                <input id="dob" type="date" max={new Date().toISOString().slice(0, 10)} {...bind('dob')} className={input()} />
              </div>
            </div>
            <div>
              <label className={label} htmlFor="phone">Phone Number <span className="text-danger-500">*</span></label>
              <div className="relative">
                <Icon><Phone size={16} /></Icon>
                <input id="phone" type="tel" inputMode="numeric" placeholder="Enter 10-digit mobile number" {...bind('phone')} className={input(errors.phone)} />
              </div>
              <Err msg={errors.phone} />
            </div>
            <div>
              <label className={label} htmlFor="whatsapp">WhatsApp Number <span className="text-danger-500">*</span></label>
              <div className="relative">
                <Icon><Phone size={16} /></Icon>
                <input id="whatsapp" type="tel" inputMode="numeric" placeholder="Enter WhatsApp number" {...bind('whatsapp')} className={input(errors.whatsapp)} />
              </div>
              {!f.whatsapp && f.phone.length === 10 && (
                <button type="button" onClick={() => set('whatsapp', f.phone)} className="mt-1 text-[10px] sm:text-xs font-bold text-primary-600 hover:underline">
                  Same as phone number
                </button>
              )}
              <Err msg={errors.whatsapp} />
            </div>
            <div>
              <label className={label} htmlFor="email">Email Address</label>
              <div className="relative">
                <Icon><Mail size={16} /></Icon>
                <input id="email" type="email" placeholder="Enter email address (optional)" {...bind('email')} className={input(errors.email)} />
              </div>
              <Err msg={errors.email} />
            </div>
            <div>
              <label className={label} htmlFor="addressLine1">Address Line 1 <span className="text-danger-500">*</span></label>
              <div className="relative">
                <Icon><Home size={16} /></Icon>
                <input id="addressLine1" type="text" placeholder="House no., Building, Street" maxLength={200} {...bind('addressLine1')} className={input(errors.addressLine1)} />
              </div>
              <Err msg={errors.addressLine1} />
            </div>
            <div>
              <label className={label} htmlFor="addressLine2">Address Line 2</label>
              <div className="relative">
                <Icon><Building size={16} /></Icon>
                <input id="addressLine2" type="text" placeholder="Area, Locality (optional)" maxLength={200} {...bind('addressLine2')} className={input()} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              <div>
                <label className={label} htmlFor="city">City</label>
                <div className="relative">
                  <Icon><MapPin size={14} /></Icon>
                  <input id="city" type="text" placeholder="City" maxLength={80} {...bind('city')} className={input()} />
                </div>
              </div>
              <div>
                <label className={label} htmlFor="state">State</label>
                <div className="relative">
                  <Icon><Globe size={14} /></Icon>
                  <input id="state" type="text" placeholder="State" maxLength={80} {...bind('state')} className={input()} />
                </div>
              </div>
              <div className="sm:col-span-2 lg:col-span-1">
                <label className={label} htmlFor="pincode">Pincode</label>
                <input id="pincode" type="text" inputMode="numeric" placeholder="Pincode" {...bind('pincode')} className={input(errors.pincode, false)} />
                <Err msg={errors.pincode} />
              </div>
            </div>
            <div>
              <label className={label} htmlFor="notes">Additional Notes</label>
              <div className="relative">
                <Icon><BookOpen size={16} /></Icon>
                <textarea id="notes" rows={3} maxLength={2000} placeholder="Any special instructions or notes about this customer..." {...bind('notes')} className={cn(input(), 'resize-none')} />
              </div>
            </div>
          </div>
        </div>
        {formError && <div className="mx-4 sm:mx-6 mt-4 rounded-xl border border-danger-200 bg-danger-50 p-3 text-sm font-semibold text-danger-700">{formError}</div>}
        <div className="p-4 sm:p-6 bg-ink-50 flex flex-col sm:flex-row items-center justify-end gap-3 sm:gap-4">
          <button type="button" onClick={onCancel}
            className="w-full sm:w-auto px-6 sm:px-8 py-3 sm:py-4 bg-white border-2 border-ink-200 hover:border-ink-300 text-ink-700 rounded-xl font-semibold transition-all hover:bg-ink-50 text-sm sm:text-base">
            Cancel
          </button>
          <button type="submit" disabled={busy}
            className="w-full sm:w-auto px-6 sm:px-8 py-3 sm:py-4 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-semibold shadow-lg transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 text-sm sm:text-base">
            {busy ? (
              <>
                <div className="w-4 h-4 sm:w-5 sm:h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span className="text-xs sm:text-sm">{busyLabel}</span>
              </>
            ) : (
              <>
                <Save size={16} /> <span>{submitLabel}</span>
              </>
            )}
          </button>
        </div>
      </form>

      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between text-[10px] sm:text-xs text-ink-500 px-2 mt-4 gap-2">
        <div><span className="text-danger-500">*</span> Required fields</div>
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <span className="flex items-center gap-1"><Phone size={10} /> Phone numbers must be unique</span>
          <span className="flex items-center gap-1"><MapPin size={10} /> Complete address helps delivery</span>
        </div>
      </div>
    </>
  );
}
