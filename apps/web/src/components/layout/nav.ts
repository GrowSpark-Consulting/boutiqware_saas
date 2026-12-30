import {
  Bell,
  Briefcase,
  Calendar,
  ClipboardList,
  Clock,
  Factory,
  Gauge,
  HardHat,
  Landmark,
  LayoutDashboard,
  type LucideIcon,
  Package,
  PackageSearch,
  Palette,
  Receipt,
  Scissors,
  Settings,
  Shield,
  ShoppingCart,
  Store,
  TrendingUp,
  Truck,
  UserCircle,
  UserCog,
  Users,
  Wallet,
  Wand2,
  BarChart3,
  FileText,
  PieChart,
} from 'lucide-react';

export interface NavLink {
  id: string;
  label: string;
  icon: LucideIcon;
  href: string;
}

export interface NavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  items: NavLink[];
  /** Employee Management: the nested "Production Staff" list. */
  nested?: { id: string; label: string; icon: LucideIcon; items: NavLink[] };
}

export type NavEntry = ({ kind: 'link' } & NavLink) | ({ kind: 'group' } & NavGroup);

/**
 * Sidebar in the live order (owner view). Approved changes: Appointments removed, the cutting
 * master portal becomes Production, Reports, Activity Log and Settings are listed, and
 * Measurements opens from the Customers module (header and row buttons), not the sidebar.
 */
export const NAV: NavEntry[] = [
  { kind: 'link', id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, href: '/app/dashboard' },
  { kind: 'link', id: 'customers', label: 'Customers', icon: Users, href: '/app/customers' },
  {
    kind: 'group',
    id: 'ordersOutsourcing',
    label: 'Orders & Outsourcing',
    icon: ShoppingCart,
    items: [
      { id: 'orders-sub', label: 'Orders', icon: ShoppingCart, href: '/app/orders' },
      { id: 'outsourcing-sub', label: 'Outsourcing', icon: Truck, href: '/app/outsourcing' },
      { id: 'vendors-sub', label: 'Vendors', icon: Users, href: '/app/vendors' },
    ],
  },
  { kind: 'link', id: 'tasks', label: 'Tasks', icon: ClipboardList, href: '/app/tasks' },
  { kind: 'link', id: 'production', label: 'Production', icon: Factory, href: '/app/production' },
  { kind: 'link', id: 'check-availability', label: 'Check availability', icon: Gauge, href: '/app/availability' },
  { kind: 'link', id: 'sourcing', label: 'Sourcing', icon: PackageSearch, href: '/app/sourcing' },
  { kind: 'link', id: 'products', label: 'Products', icon: Package, href: '/app/products' },
  {
    kind: 'group',
    id: 'banking',
    label: 'Banking',
    icon: Landmark,
    items: [
      { id: 'overview', label: 'Overview', icon: Wallet, href: '/app/banking/overview' },
      { id: 'income', label: 'Income', icon: TrendingUp, href: '/app/banking/income' },
      { id: 'expense', label: 'Expenses', icon: Receipt, href: '/app/banking/expense' },
    ],
  },
  {
    kind: 'group',
    id: 'employeeManagement',
    label: 'Employee Management',
    icon: UserCircle,
    items: [
      { id: 'employees-sub', label: 'Employees', icon: UserCircle, href: '/app/staff' },
      { id: 'attendance-sub', label: 'Attendance', icon: Clock, href: '/app/attendance' },
      { id: 'leave-sub', label: 'Leave Management', icon: Calendar, href: '/app/leave' },
      { id: 'salary-sub', label: 'Payroll & Salary', icon: Wallet, href: '/app/payroll' },
    ],
    nested: {
      id: 'productionStaff',
      label: 'Production Staff',
      icon: Briefcase,
      items: [
        { id: 'tailors-sub', label: 'Tailors', icon: Scissors, href: '/app/staff/tailors' },
        { id: 'cutting-masters-sub', label: 'Cutting Masters', icon: HardHat, href: '/app/staff/cutting-masters' },
        { id: 'aari-workers-sub', label: 'Aari Workers', icon: Wand2, href: '/app/staff/aari-workers' },
        { id: 'embroidery-workers-sub', label: 'Embroidery Workers', icon: Palette, href: '/app/staff/embroidery-workers' },
        { id: 'helpers-sub', label: 'Helpers', icon: UserCog, href: '/app/staff/helpers' },
        { id: 'store-keepers-sub', label: 'Store Keepers', icon: Store, href: '/app/staff/store-keepers' },
      ],
    },
  },
  { kind: 'link', id: 'billing', label: 'Billing & Invoicing', icon: Receipt, href: '/app/billing' },
  {
    kind: 'group',
    id: 'reports',
    label: 'Reports',
    icon: BarChart3,
    items: [
      { id: 'sales', label: 'Sales Report', icon: TrendingUp, href: '/app/reports/sales' },
      { id: 'financial', label: 'Financial Report', icon: FileText, href: '/app/reports/financial' },
      { id: 'production-report', label: 'Production Report', icon: Briefcase, href: '/app/reports/production' },
      { id: 'staff-performance', label: 'Staff Performance', icon: UserCog, href: '/app/reports/staff-performance' },
      { id: 'customer-analytics', label: 'Customer Analytics', icon: PieChart, href: '/app/reports/customer-analytics' },
      { id: 'inventory', label: 'Inventory Report', icon: Package, href: '/app/reports/inventory' },
    ],
  },
  { kind: 'link', id: 'activityLog', label: 'Activity Log', icon: Shield, href: '/app/activity-log' },
  { kind: 'link', id: 'notifications', label: 'Notifications', icon: Bell, href: '/app/notifications' },
  { kind: 'link', id: 'settings', label: 'Settings', icon: Settings, href: '/app/settings' },
];

/** Live isActive(): the path contains the item's path. Exact or nested match here, so /app/staff/tailors does not light up Employees. */
export function isActivePath(pathname: string, href: string, exactChildren: string[] = []): boolean {
  if (exactChildren.some((c) => pathname === c || pathname.startsWith(c + '/'))) return false;
  return pathname === href || pathname.startsWith(href + '/');
}
