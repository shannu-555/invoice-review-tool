import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import AccessForm from "@/components/AccessForm";
import {
  ACCESS_COOKIE_NAME,
  isAccessGateEnabled,
  sanitizeNextPath,
  verifyAccessCookie,
} from "@/lib/auth";

export default async function AccessPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  if (!isAccessGateEnabled()) {
    redirect("/");
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(ACCESS_COOKIE_NAME)?.value;
  if (await verifyAccessCookie(token)) {
    const sp = await searchParams;
    redirect(sanitizeNextPath(sp.next));
  }

  const sp = await searchParams;
  const nextPath = sanitizeNextPath(sp.next);

  return (
    <div className="mx-auto max-w-md py-10">
      <AccessForm nextPath={nextPath} />
    </div>
  );
}
