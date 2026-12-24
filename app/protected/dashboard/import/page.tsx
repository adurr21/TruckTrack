import { connection } from "next/server";
import ImportPaySheet from "@/components/import-pay-sheet";
import { getHandwritingConfig } from "@/utils/handwriting-model";

export default async function ImportPaySheetPage() {
  // Read the setting when the page is requested, not when the image is built.
  await connection();
  return <ImportPaySheet readsHandwriting={getHandwritingConfig() !== null} />;
}
