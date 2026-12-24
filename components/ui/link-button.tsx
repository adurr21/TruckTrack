"use client";

import { Button, type ButtonProps } from "@heroui/react";
import Link from "next/link";

export function LinkButton({
  href,
  ...props
}: Omit<ButtonProps, "as" | "href"> & { href: string }) {
  return <Button as={Link} href={href} {...props} />;
}
