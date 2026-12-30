import { addDays, daysBetween } from './dates';

/** A reference working day, in hours (live "8h reference day"). */
export const DEFAULT_CAPACITY_HOURS = 8;

/** Departments shown on Tasks and Check availability. A person can belong to more than one. */
export type Department = 'embroidery' | 'cutting' | 'sewing' | 'finishes' | 'marking' | 'aari';

export const DEPARTMENT_LABEL: Record<Department, string> = {
  embroidery: 'Embroidery',
  cutting: 'Cutting',
  sewing: 'Sewing',
  finishes: 'Finishes',
  marking: 'Marking',
  aari: 'Aari work',
};

/** Which departments a staff type can take work in (live departmentFromRole, widened for our staff types). */
export function departmentsForType(type: string): Department[] {
  switch (type) {
    case 'cutting_master': return ['cutting'];
    case 'tailor': return ['sewing'];
    case 'embroidery': return ['embroidery'];
    case 'aari': return ['aari', 'marking'];
    case 'helper':
    case 'staff': return ['finishes'];
    default: return [];
  }
}

export interface WorkingCalendar {
  /** Days of the week that are off (0 = Sunday). */
  weeklyOffs: number[];
  holidays: string[];
}

/** Working dates from `from` to `to`, both included. */
export function workingDates(from: string, to: string, cal: (date: string) => WorkingCalendar): string[] {
  const out: string[] = [];
  const n = daysBetween(from, to);
  for (let i = 0; i <= n; i++) {
    const d = addDays(from, i);
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    const c = cal(d);
    if (!c.weeklyOffs.includes(dow) && !c.holidays.includes(d)) out.push(d);
  }
  return out;
}

export interface PlanStaff {
  id: string;
  name: string;
  departments: Department[];
  /** Hours this person can work before the delivery date (working days minus approved leave, times the day length). */
  capacityHours: number;
  /** Hours already taken by work assigned to them. */
  existingHours: number;
}

export interface PlanTask {
  id: string;
  department: Department;
  /** Estimated plus overtime hours. */
  hours: number;
  /** 1 (low) to 3 (high); higher priority tasks are placed first. */
  priority: number;
  splittable: boolean;
}

export type LoadStatus = 'available' | 'partial' | 'overloaded';

export interface PlanAssignment {
  taskId: string;
  department: Department;
  hours: number;
  split: boolean;
  /** Empty when nobody in the department can take the work. */
  assignees: { personId: string; name: string; hours: number }[];
}

export interface PlanPerson {
  id: string;
  name: string;
  departments: Department[];
  capacityHours: number;
  existingHours: number;
  addedHours: number;
  totalHours: number;
  ratio: number;
  status: LoadStatus;
}

export interface Plan {
  assignments: PlanAssignment[];
  people: PlanPerson[];
  unstaffed: Department[];
  recommendations: string[];
  overall: LoadStatus;
  /** Highest load among people, as a share of their capacity. */
  maxRatio: number;
}

export function loadStatus(ratio: number): LoadStatus {
  if (ratio > 1) return 'overloaded';
  if (ratio >= 0.7) return 'partial';
  return 'available';
}

const ratioOf = (hours: number, capacity: number) => (capacity > 0 ? hours / capacity : hours > 0 ? Infinity : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Places the proposed tasks on the staff and reports who ends up how loaded.
 * Port of the live planner with three changes: capacity follows the real working days to the delivery date
 * (not one fixed day), people with no capacity are skipped, and a department nobody can cover is reported.
 */
export function planAvailability(staff: PlanStaff[], tasks: PlanTask[]): Plan {
  const added = new Map<string, number>(staff.map((s) => [s.id, 0]));
  const load = (s: PlanStaff) => s.existingHours + (added.get(s.id) ?? 0);
  const pickOrder = (a: PlanStaff, b: PlanStaff) => ratioOf(load(a), a.capacityHours) - ratioOf(load(b), b.capacityHours) || load(a) - load(b) || a.name.localeCompare(b.name);

  const assignments: PlanAssignment[] = [];
  const unstaffed = new Set<Department>();
  const ordered = tasks.map((t, i) => ({ t, i })).sort((a, b) => b.t.priority - a.t.priority || a.i - b.i);

  for (const { t } of ordered) {
    const pool = staff.filter((s) => s.capacityHours > 0 && s.departments.includes(t.department)).sort(pickOrder);
    if (pool.length === 0) {
      unstaffed.add(t.department);
      assignments.push({ taskId: t.id, department: t.department, hours: t.hours, split: false, assignees: [] });
      continue;
    }
    if (t.splittable && pool.length >= 2 && t.hours > 0) {
      const [a, b] = pool;
      const h1 = round2(t.hours / 2);
      const h2 = round2(t.hours - h1);
      added.set(a!.id, (added.get(a!.id) ?? 0) + h1);
      added.set(b!.id, (added.get(b!.id) ?? 0) + h2);
      assignments.push({ taskId: t.id, department: t.department, hours: t.hours, split: true, assignees: [{ personId: a!.id, name: a!.name, hours: h1 }, { personId: b!.id, name: b!.name, hours: h2 }] });
    } else {
      const p = pool[0]!;
      added.set(p.id, (added.get(p.id) ?? 0) + t.hours);
      assignments.push({ taskId: t.id, department: t.department, hours: t.hours, split: false, assignees: [{ personId: p.id, name: p.name, hours: t.hours }] });
    }
  }
  // Keep the order the tasks were entered in.
  assignments.sort((a, b) => tasks.findIndex((t) => t.id === a.taskId) - tasks.findIndex((t) => t.id === b.taskId));

  const people: PlanPerson[] = staff.map((s) => {
    const addedHours = round2(added.get(s.id) ?? 0);
    const totalHours = round2(s.existingHours + addedHours);
    const ratio = ratioOf(totalHours, s.capacityHours);
    return { id: s.id, name: s.name, departments: s.departments, capacityHours: s.capacityHours, existingHours: s.existingHours, addedHours, totalHours, ratio, status: loadStatus(ratio) };
  });

  const recommendations: string[] = [];
  for (const p of people.filter((x) => x.status === 'overloaded' && x.addedHours > 0)) {
    const peers = people
      .filter((q) => q.id !== p.id && q.capacityHours > 0 && q.departments.some((d) => p.departments.includes(d)))
      .sort((a, b) => a.ratio - b.ratio || a.name.localeCompare(b.name));
    const alt = peers[0];
    if (alt && alt.ratio < p.ratio) recommendations.push(`${p.name} is overloaded. Suggested employee: ${alt.name}`);
    else recommendations.push(`${p.name} is overloaded and nobody else in the team has more room. Move the delivery date later or share the work.`);
  }

  const used = people.filter((p) => p.addedHours > 0 || p.existingHours > 0);
  const maxRatio = Math.max(0, ...used.map((p) => (Number.isFinite(p.ratio) ? p.ratio : 99)));
  const overall: LoadStatus = unstaffed.size > 0 ? 'overloaded' : loadStatus(maxRatio);
  return { assignments, people, unstaffed: [...unstaffed], recommendations: [...new Set(recommendations)], overall, maxRatio };
}
