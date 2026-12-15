import { redirect } from "next/navigation";

/**
 * Alerts is hidden for now (ADR-082): its menu entries and buttons are gone, the members' alerts are kept, and an old
 * link lands on the Overview. The page itself is in alerts-view.tsx.
 */
export default function AlertsPage(): never {
  redirect("/app");
}
