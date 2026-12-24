import Link from "next/link";
import SettlementForm from "@/components/settlement-form";
import { toSettlementForm } from "@/lib/settlement-form";
import { createClient } from "@/utils/supabase/server";

export default async function EditDashboardEntryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  // Row level security limits this to the signed-in user's own entries.
  const { data: settlement } = await supabase
    .from("settlements")
    .select("*")
    .eq("sheet_id", id)
    .maybeSingle();

  if (!settlement)
    return (
      <section className="flex flex-col items-center gap-4 py-6">
        <p role="alert">This entry could not be loaded.</p>
        <Link className="underline" href="/protected/dashboard">
          Back to dashboard
        </Link>
      </section>
    );

  return (
    <SettlementForm
      title="Edit Job Entry"
      description="Correct this entry or fill in anything missing."
      initialValues={toSettlementForm(settlement)}
      settlementId={settlement.sheet_id}
    />
  );
}
