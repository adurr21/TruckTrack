import { signOutAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
import { createClient } from "@/utils/supabase/server";

export default async function AuthButton() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = user
    ? await supabase
        .from("users")
        .select("name")
        .eq("id", user.id)
        .maybeSingle()
    : { data: null };

  return user ? (
    <div className="flex items-center gap-4">
      Hey, {profile?.name || user.email || "there"}!
      <form action={signOutAction}>
        <Button type="submit" color="primary" variant="solid" isLoading={false}>
          Sign out
        </Button>
      </form>
    </div>
  ) : (
    <div className="flex gap-2">
      <LinkButton href="/sign-in" color="primary" variant="solid">
        Sign in
      </LinkButton>
      <LinkButton href="/sign-up" color="primary" variant="solid">
        Sign up
      </LinkButton>
    </div>
  );
}
