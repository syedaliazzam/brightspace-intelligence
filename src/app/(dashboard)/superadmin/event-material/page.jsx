import { redirect } from "next/navigation";
import EventMaterialPageShell from "@/components/shared/EventMaterialPageShell";
import { auth, roleToDashboard } from "@/lib/auth";

const ALLOWED_ROLES = new Set(["superadmin"]);

export default async function SuperAdminEventMaterialPage() {
  const session = await auth();
  const role = String(session?.user?.role || "").toLowerCase();

  if (!session?.user || !ALLOWED_ROLES.has(role)) {
    redirect(session?.user ? roleToDashboard[role] || "/login" : "/login");
  }

  return (
    <EventMaterialPageShell
      portalLabel="Super Admin portal"
      title="Add Event Links"
      description="Add event material details and attach multiple resource links for easy access."
      portalTargetId="superadmin-event-material-page-root"
    />
  );
}
