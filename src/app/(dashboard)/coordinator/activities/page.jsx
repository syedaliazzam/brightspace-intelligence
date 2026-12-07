import { redirect } from "next/navigation";
import ActivitiesPageShell from "@/components/shared/ActivitiesPageShell";
import { auth, roleToDashboard } from "@/lib/auth";

const ALLOWED_ROLES = new Set(["coordinator"]);

export default async function CoordinatorActivitiesPage() {
  const session = await auth();
  const role = String(session?.user?.role || "").toLowerCase();

  if (!session?.user || !ALLOWED_ROLES.has(role)) {
    redirect(session?.user ? roleToDashboard[role] || "/login" : "/login");
  }

  return (
    <ActivitiesPageShell
      portalLabel="Coordinator portal"
      title="Add Activities"
      description="Add activity details and upload multiple activity images or videos."
      portalTargetId="coordinator-page-portal-root"
    />
  );
}
