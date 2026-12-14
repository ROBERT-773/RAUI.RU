import type { ReactNode } from 'react';
import '../../components/admin-demo/admin.css';
import '../../components/admin-demo/screens.css';
import '../../components/admin-demo/chat.css';
import '../../components/admin-demo/reports.css';
import '../../components/admin-demo/staff-workspace.css';
import { StaffPortal } from '../../components/admin-demo/staff-workspace';

export default function Layout({ children }: { children: ReactNode }) {
  return <StaffPortal>{children}</StaffPortal>;
}
