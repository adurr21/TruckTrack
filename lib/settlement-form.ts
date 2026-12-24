import type { Settlement, SettlementInsert } from "@/types/database";

export const SETTLEMENT_FIELDS = [
  ["date", "Date"],
  ["truck_num", "Truck #"],
  ["dollie_num", "Dollie #"],
  ["to", "To"],
  ["from", "From"],
  ["pro_no", "Pro No"],
  ["trailer_num", "Trailer #"],
  ["paysheet_num", "Pay Sheet #"],
  ["pay", "Gross Pay"],
] as const;

export type SettlementField = (typeof SETTLEMENT_FIELDS)[number][0];
export type SettlementFormValues = Record<SettlementField, string>;
export type SettlementFormErrors = Partial<Record<SettlementField, string>>;

export const OPTIONAL_FIELDS: readonly SettlementField[] = [
  "dollie_num",
  "pay",
];
const MAX_LENGTH = 100;
const MAX_PAY = 9_999_999_999.99;

export const EMPTY_SETTLEMENT_FORM: SettlementFormValues = {
  date: "",
  truck_num: "",
  dollie_num: "",
  to: "",
  from: "",
  pro_no: "",
  trailer_num: "",
  paysheet_num: "",
  pay: "",
};

export function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function validateSettlement(
  values: SettlementFormValues,
): SettlementFormErrors {
  const errors: SettlementFormErrors = {};
  for (const [name, label] of SETTLEMENT_FIELDS) {
    const value = values[name].trim();
    if (!value) {
      if (!OPTIONAL_FIELDS.includes(name)) errors[name] = `Enter ${label}.`;
    } else if (name === "date") {
      if (!isIsoDate(value)) errors.date = "Enter a valid date.";
    } else if (name === "pay") {
      const pay = Number(value);
      if (!Number.isFinite(pay) || pay < 0 || pay > MAX_PAY)
        errors.pay = "Enter an amount of 0 or more.";
    } else if (value.length > MAX_LENGTH) {
      errors[name] = `Use ${MAX_LENGTH} characters or fewer.`;
    }
  }
  return errors;
}

export function toSettlementPayload(
  values: SettlementFormValues,
): Omit<SettlementInsert, "user_id"> {
  const pay = values.pay.trim();
  return {
    date: values.date.trim(),
    truck_num: values.truck_num.trim(),
    dollie_num: values.dollie_num.trim(),
    to: values.to.trim(),
    from: values.from.trim(),
    pro_no: values.pro_no.trim(),
    trailer_num: values.trailer_num.trim(),
    paysheet_num: values.paysheet_num.trim(),
    pay: pay === "" ? null : Number(pay),
  };
}

export function toSettlementForm(row: Settlement): SettlementFormValues {
  return {
    date: row.date,
    truck_num: row.truck_num,
    dollie_num: row.dollie_num,
    to: row.to,
    from: row.from,
    pro_no: row.pro_no,
    trailer_num: row.trailer_num,
    paysheet_num: row.paysheet_num,
    pay: row.pay == null ? "" : String(row.pay),
  };
}
