"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, CardBody, CardHeader, Input } from "@heroui/react";
import { createClient } from "@/utils/supabase/client";
import {
  EMPTY_SETTLEMENT_FORM,
  OPTIONAL_FIELDS,
  SETTLEMENT_FIELDS,
  toSettlementPayload,
  validateSettlement,
  type SettlementFormErrors,
  type SettlementFormValues,
} from "@/lib/settlement-form";

type Props = {
  title: string;
  description: string;
  initialValues?: SettlementFormValues;
  /** The entry to update. Leave out to create a new one. */
  settlementId?: string;
};

export default function SettlementForm({
  title,
  description,
  initialValues = EMPTY_SETTLEMENT_FORM,
  settlementId,
}: Props) {
  const router = useRouter();
  const [form, setForm] = useState(initialValues);
  const [errors, setErrors] = useState<SettlementFormErrors>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    const found = validateSettlement(form);
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    const supabase = createClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) {
      setSaving(false);
      setError("You must be signed in to save an entry.");
      return;
    }
    const payload = toSettlementPayload(form);
    const { data: saved, error: saveError } = settlementId
      ? await supabase
          .from("settlements")
          .update(payload)
          .eq("sheet_id", settlementId)
          .eq("user_id", auth.user.id)
          .select("sheet_id")
      : await supabase
          .from("settlements")
          .insert({ ...payload, user_id: auth.user.id })
          .select("sheet_id");
    if (saveError || !saved?.length) {
      setSaving(false);
      setError(saveError?.message || "This entry no longer exists.");
      return;
    }
    router.push("/protected/dashboard");
    router.refresh();
  };

  return (
    <section className="mx-auto w-full max-w-2xl py-6">
      <Card shadow="sm" className="border border-default-200">
        <CardHeader className="flex flex-col items-start gap-1 px-6 pt-6">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-sm text-foreground/70">{description}</p>
        </CardHeader>
        <CardBody className="px-6 pb-6">
          <form
            noValidate
            onSubmit={handleSubmit}
            className="flex flex-col gap-4"
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {SETTLEMENT_FIELDS.map(([name, label]) => (
                <Input
                  key={name}
                  type={
                    name === "date"
                      ? "date"
                      : name === "pay"
                        ? "number"
                        : "text"
                  }
                  label={
                    OPTIONAL_FIELDS.includes(name)
                      ? `${label} (optional)`
                      : label
                  }
                  name={name}
                  value={form[name]}
                  onValueChange={(value) =>
                    setForm((current) => ({ ...current, [name]: value }))
                  }
                  isInvalid={Boolean(errors[name])}
                  errorMessage={errors[name]}
                  step={name === "pay" ? "0.01" : undefined}
                  min={name === "pay" ? 0 : undefined}
                />
              ))}
            </div>
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
            <div className="flex items-center justify-end gap-3 pt-2">
              <Button as={Link} href="/protected/dashboard" variant="light">
                Cancel
              </Button>
              <Button type="submit" color="primary" isLoading={saving}>
                {settlementId ? "Save Changes" : "Save Entry"}
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
    </section>
  );
}
