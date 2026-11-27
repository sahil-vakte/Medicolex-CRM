import Shell, { type NavItem } from './Shell';
import { get } from '@/lib/db';
import { STAFF_ROLES, type User } from '@/lib/auth';

function count(sql: string, p: unknown[] = []) { return get<{ n: number }>(sql, p)?.n || 0; }

export function navFor(u: User): { nav: NavItem[]; portal: string } {
  if (STAFF_ROLES.includes(u.role)) {
    return {
      portal: 'Admin console',
      nav: [
        { href: '/admin', label: 'Dashboard' },
        { href: '/admin/cases', label: 'Cases' },
        { href: '/admin/allocation', label: 'Allocation queue', badge: count(`SELECT COUNT(*) n FROM cases WHERE status = 'awaiting_allocation'`) },
        { href: '/admin/qa', label: 'QA and release', badge: count(`SELECT COUNT(*) n FROM reports WHERE status IN ('in_qa','signed')`) },
        { href: '/admin/requests', label: 'Post-report requests', badge: count(`SELECT COUNT(*) n FROM post_requests WHERE status = 'submitted'`) },
        { href: '/admin/calendar', label: 'Calendar and availability' },
        { href: '/admin/messages', label: 'Messages', badge: unreadThreads(u) },
        { href: '/admin/firms', label: 'Solicitor firms', badge: count(`SELECT COUNT(*) n FROM firms WHERE status = 'pending'`) },
        { href: '/admin/doctors', label: 'Doctors' },
        { href: '/admin/invoices', label: 'Invoices' },
        { href: '/admin/doctor-fees', label: 'Doctor fees' },
        { href: '/admin/reports', label: 'Dashboards and exports' },
        { href: '/admin/notifications', label: 'Notification outbox' },
        { href: '/admin/audit', label: 'Audit log' },
        { href: '/admin/settings', label: 'Settings' },
      ],
    };
  }
  if (u.role === 'doctor') {
    return {
      portal: 'Expert portal',
      nav: [
        { href: '/doctor', label: 'Dashboard' },
        { href: '/doctor/offers', label: 'Case offers', badge: count(`SELECT COUNT(*) n FROM offers WHERE doctor_id = ? AND status = 'pending'`, [u.id]) },
        { href: '/doctor/cases', label: 'My cases' },
        { href: '/doctor/availability', label: 'Availability' },
        { href: '/doctor/messages', label: 'Messages', badge: unreadThreads(u) },
        { href: '/doctor/statements', label: 'Fee statements' },
        { href: '/doctor/profile', label: 'Profile and documents' },
      ],
    };
  }
  const items: NavItem[] = [
    { href: '/solicitor', label: 'Dashboard' },
    { href: '/solicitor/cases/new', label: 'New instruction' },
    { href: '/solicitor/cases', label: 'Cases' },
    { href: '/solicitor/messages', label: 'Messages', badge: unreadThreads(u) },
    { href: '/solicitor/invoices', label: 'Invoices' },
  ];
  if (u.role === 'firm_admin') items.push({ href: '/solicitor/firm', label: 'Firm and users' });
  return { portal: 'Solicitor portal', nav: items };
}

export function unreadThreads(u: User): number {
  const scope = STAFF_ROLES.includes(u.role) ? `1=1`
    : u.role === 'doctor' ? `t.type = 'doctor' AND c.doctor_id = ${Number(u.id)}`
    : u.role === 'firm_admin' ? `t.type = 'solicitor' AND c.firm_id = ${Number(u.firm_id)}`
    : `t.type = 'solicitor' AND c.firm_id = ${Number(u.firm_id)} AND (c.fee_earner_id = ${Number(u.id)} OR c.shared_with_firm = 1)`;
  return count(`SELECT COUNT(DISTINCT t.id) n FROM threads t JOIN cases c ON c.id = t.case_id
    JOIN messages m ON m.thread_id = t.id
    LEFT JOIN thread_reads r ON r.thread_id = t.id AND r.user_id = ?
    WHERE ${scope} AND m.id > IFNULL(r.last_read_id, 0) AND IFNULL(m.sender_id, 0) != ?`, [u.id, u.id]);
}

export default function RoleShell({ user, children }: { user: User; children: React.ReactNode }) {
  const { nav, portal } = navFor(user);
  return <Shell user={user} nav={nav} portal={portal}>{children}</Shell>;
}
