import Link from "next/link";
import { requireUser } from "@/lib/session";
import { SignOut } from "./sign-out";
import { FlyoutMenu } from "@/components/flyout-menu";
import { WorkspaceNavigation } from "@/components/workspace-navigation";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return <div className="app-shell">
    <div className="main-wrap"><header className="topbar"><div className="topbar-left"><FlyoutMenu><aside className="sidebar">
      <Link href="/dashboard" className="brand"><span className="brand-mark">R</span><span>RentEase<small>PROPERTY MANAGER</small></span></Link>
      <div className="nav-caption">WORKSPACE</div>
      <WorkspaceNavigation />
      <div className="sidebar-bottom"><div className="profile"><span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span><div><strong>{user.name}</strong><small>Landlord · {user.currency}</small></div></div><SignOut /></div>
    </aside></FlyoutMenu><Link href="/dashboard" className="workspace-brand"><span className="brand-mark" aria-hidden="true">R</span><span>RentEase<small>Your rental workspace</small></span></Link></div><span className="topbar-right">Secure workspace</span></header><main className="main">{children}</main></div>
  </div>;
}
