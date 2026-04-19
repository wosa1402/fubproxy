import { clearAdminSessionCookie } from "../_lib/security";

export const onRequestPost: PagesFunction = () =>
  new Response(null, {
    status: 303,
    headers: {
      location: "/",
      "set-cookie": clearAdminSessionCookie(),
    },
  });
